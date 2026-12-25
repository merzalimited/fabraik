// coordinator-runtime.test.mjs: the coordinator command's runtime cases: the versioned native Codex install, the Bash guard hook, Codex job launch and resume,
// and a resumed session's transcript.
// Fixtures shared with the other coordinator test files are in coordinator-fixtures.mjs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, join, win32 } from 'node:path';
import { spawnSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { leanBoardPage } from './board-fixtures.mjs';
import { jobPrompt } from './coordinator.mjs';
import * as coordinatorModule from './coordinator.mjs';
import { treeSettings } from './runtimes.mjs';
import { SCRIPTS, COMMAND, OFF_LINUX, settingsText, gitFor, ROOT, space, withCoordinator, SESSION, RUN_AT, KEPT_SESSION, KEPT_RUN, keptLabels,
  keptTerminal, pinGit, pinMark, WORKFLOW_CAPABILITIES, BOUND_CAPABILITIES, liveRecord, wireFixture, WIRE_COORDINATOR_GET, ENROLLED_OWNER,
  homeListing, writeHomeList, codexProcessProof, issue, JOB_PROMPT, jobFixture, READY_BOARD, jobRunArgs, fabraikRepository, addKept,
  launchesReplacement, unresumable, resumeFixture, resumeOptions, workflowLabels, codexExecutable, CODEX_PREFLIGHT_FIXTURE, codexJobRunArgs, advanceMain,
  nativeArgv, codex, pinnedProject, codexJobFixture, WINDOWS_RUNNING, lockFolder, enrolledIssue, enrolledBoardPage } from './coordinator-fixtures.mjs';

// Card 5's job underway: its branch job/5 exists and its card is In progress, with no comment and no draft pull request.
const CARD_5_UNDERWAY = {
  repository: { branches: [5], worktrees: [] },
  tracker: { nodes: [issue(5, { status: 'In progress' })], comments: {}, drafts: [] },
  listing: (name, folder) => ({ spaces: [withCoordinator(space('spproject1', name, [['tb1', '1'], ['tbjob5', 'job 5']], null, folder))] }),
};

test('929 admits only a known versioned native Codex install', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const requireVersionedCodex = Reflect.get(await import('./coordinator.mjs'), 'requireVersionedCodex');
  assert.equal(typeof requireVersionedCodex, 'function', 'version-addressed mise Codex installation verifier is unavailable');

  const root = realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-mise-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const release = '0.173.0-alpha.4';
  const installs = join(root, 'mise', 'installs', 'codex');
  const releaseDir = join(installs, release);
  const makeCodex = (folder) => {
    const executable = join(folder, 'bin', 'codex');
    mkdirSync(dirname(executable), { recursive: true });
    writeFileSync(executable, '', { mode: 0o755 });
    return executable;
  };
  const executable = makeCodex(releaseDir);
  const lookedUp = [];
  assert.equal(requireVersionedCodex(executable, (requestedRelease) => {
    lookedUp.push(requestedRelease);
    return releaseDir;
  }), release);
  assert.deepEqual(lookedUp, [release], 'mise must be asked for the concrete release');

  const fixed = makeCodex(join(root, 'fixed'));
  const foreign = makeCodex(join(root, 'foreign', release));
  const otherRelease = join(installs, '0.173.0-alpha.3');
  makeCodex(otherRelease);
  const alias = join(root, 'alias', release);
  mkdirSync(dirname(alias));
  symlinkSync(releaseDir, alias);
  const missing = join(root, 'missing', release);
  const unavailable = /version-addressed mise Codex installation/;
  assert.throws(() => requireVersionedCodex(fixed, () => releaseDir), unavailable, 'fixed path');
  assert.throws(() => requireVersionedCodex(foreign, () => releaseDir), unavailable, 'same release at a foreign path');
  assert.throws(() => requireVersionedCodex(executable, () => otherRelease), unavailable, 'lookup reports a different release');
  assert.throws(() => requireVersionedCodex(join(alias, 'bin', 'codex'), () => releaseDir), unavailable, 'symlink release path');
  assert.throws(() => requireVersionedCodex(executable, () => alias), unavailable, 'lookup reports a symlink release directory');
  assert.throws(() => requireVersionedCodex(join(missing, 'bin', 'codex'), () => missing), unavailable, 'nonexistent install');
  assert.throws(() => requireVersionedCodex(executable, () => { throw new Error('release unavailable'); }), unavailable, 'missing lookup');
});

// new behaviour; declared failure `Codex selector is unavailable`: the runnable interface would run the machine's root-owned pacman against its real database.
test('307 selects a mise Codex first and queries the package only when mise selects none', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const selectCodex = Reflect.get(await import('./coordinator.mjs'), 'selectCodex');
  assert.equal(typeof selectCodex, 'function', 'Codex selector is unavailable');

  const root = realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-select-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const release = '0.173.0-alpha.4';
  const releaseDir = join(root, 'mise', 'installs', 'codex', release);
  const executable = join(releaseDir, 'bin', 'codex');
  mkdirSync(dirname(executable), { recursive: true });
  writeFileSync(executable, '', { mode: 0o755 });
  const packaged = { executable: '/usr/lib/openai-codex/bin/codex', release: '0.177.3' };
  /** @type {(which: string | null, queryPackage?: { executable: string, release: string } | Error) => { run: () => unknown, queried: string[], looked: string[] }} */
  const choose = (which, queryPackage = packaged) => {
    const queried = [];
    const looked = [];
    const run = () => selectCodex({ which: () => which, findRelease: (requested) => (looked.push(requested), releaseDir),
      queryPackage: () => { queried.push('query'); if (queryPackage instanceof Error) throw queryPackage; return queryPackage; } });
    return { run, queried, looked };
  };

  const valid = choose(executable);
  assert.deepEqual(valid.run(), { executable, release });
  assert.deepEqual(valid.looked, [release], 'mise is asked for the concrete release');
  assert.deepEqual(valid.queried, [], 'a valid mise Codex never queries the package');

  const invalid = choose(join(root, 'fixed', 'codex'));
  assert.throws(invalid.run, /version-addressed mise Codex installation/);
  assert.deepEqual(invalid.queried, [], 'an invalid mise Codex never falls through to the package');

  const none = choose(null);
  assert.deepEqual(none.run(), packaged);
  assert.deepEqual(none.queried, ['query']);

  const refused = choose(null, new Error('package query is not trustworthy: /usr/bin/pacman is not owned by root'));
  assert.throws(refused.run, { message: 'no Codex installation the preflight can verify: mise selects none for the integration root, '
    + 'and package query is not trustworthy: /usr/bin/pacman is not owned by root' });
});

// new behaviour; declared failure `native Codex executable pin is unavailable`
test('307 refuses a launcher wrapper as the native Codex app-server', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const coordinator = await import('./coordinator.mjs');
  const pinCodexExecutable = Reflect.get(coordinator, 'pinCodexExecutable');
  const requireResponderIdentity = Reflect.get(coordinator, 'requireResponderIdentity');
  assert.equal(typeof pinCodexExecutable, 'function', 'native Codex executable pin is unavailable');
  assert.equal(typeof requireResponderIdentity, 'function', 'native Codex executable pin is unavailable');

  const executable = '/fixture/mise/installs/codex/0.171.0/bin/codex';
  const release = '0.171.0';
  const client = 'fabraik-hook-inspection';
  const answer = { pid: 4242, executable, release, client, userAgent: `${client}/${release} (fixture)` };
  const evidence = ({ children = ['', ''], cmdline = [executable, 'app-server', '--listen', 'stdio://'], threads = ['4242', '4243'] } = {}) => ({
    list: (path) => {
      assert.equal(path, '/proc/4242/task');
      return threads;
    },
    read: (path) => {
      const child = /^\/proc\/4242\/task\/(\d+)\/children$/.exec(path);
      if (child) return children[threads.indexOf(child[1])];
      assert.equal(path, '/proc/4242/cmdline');
      return `${cmdline.join('\0')}\0`;
    },
  });
  const pinned = 'native Codex app-server is not the pinned executable: ';
  assert.equal(requireResponderIdentity(answer, evidence()), undefined, 'the matching responder passes');
  assert.throws(() => requireResponderIdentity(answer, evidence({ children: ['', '4300 '] })), { message: `${pinned}it has child processes` });
  assert.throws(() => requireResponderIdentity(answer, evidence({ cmdline: ['/usr/bin/node', executable, 'app-server', '--listen', 'stdio://'] })),
    { message: `${pinned}its command line differs from its start` });
  assert.throws(() => requireResponderIdentity(answer, evidence({ children: ['4300', ''], cmdline: ['/bin/sh', executable] })),
    { message: `${pinned}it has child processes` }, 'children are checked before the command line');
  assert.throws(() => requireResponderIdentity({ ...answer, userAgent: `${client}/0.177.3 (fixture)` }, evidence()),
    { message: `${pinned}it reports ${client}/0.177.3 (fixture), not ${client}/0.171.0` });
  assert.throws(() => requireResponderIdentity({ ...answer, userAgent: `${client}/0.171.01 (fixture)` }, evidence()),
    { message: `${pinned}it reports ${client}/0.171.01 (fixture), not ${client}/0.171.0` }, 'the release ends at a space');
  const denied = Object.assign(new Error('permission denied'), { code: 'EACCES' });
  assert.throws(() => requireResponderIdentity(answer, { ...evidence(), read: () => { throw denied; } }),
    { message: `${pinned}its process evidence is unreadable (EACCES)` });
  assert.throws(() => requireResponderIdentity(answer, { ...evidence(), list: () => { throw new Error('gone'); } }),
    { message: `${pinned}its process evidence is unreadable (gone)` });

  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-pin-')));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const native = join(folder, 'native', 'codex');
  const script = join(folder, 'script', 'codex');
  const link = join(folder, 'link', 'codex');
  for (const file of [native, script, link]) mkdirSync(dirname(file));
  writeFileSync(native, Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0]), { mode: 0o755 });
  writeFileSync(script, '#!/bin/sh\nexec "$0.real" "$@"\n', { mode: 0o755 });
  symlinkSync(native, link);

  const pin = pinCodexExecutable(native, release);
  assert.equal(pin.executable, native);
  assert.equal(pin.release, release);
  assert.equal(pin.verifyExecutable(), undefined, 'a native executable verifies');
  const wrapper = pinCodexExecutable(script, release);
  assert.throws(wrapper.verifyExecutable, { message: `native Codex executable ${script} is not a native executable` });
  assert.throws(() => pinCodexExecutable(link, release), { message: `native Codex executable ${link} is not a canonical regular file` });
});

// new behaviour; declared failure `native Codex executable pin is unavailable`
test('307 refuses a changed native Codex executable generation', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const pinCodexExecutable = Reflect.get(await import('./coordinator.mjs'), 'pinCodexExecutable');
  assert.equal(typeof pinCodexExecutable, 'function', 'native Codex executable pin is unavailable');

  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-generation-')));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const elf = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0]);
  const changed = (executable) => ({ message: `native Codex executable ${executable} changed since the preflight` });
  const place = (name) => {
    const executable = join(folder, name, 'codex');
    mkdirSync(dirname(executable));
    writeFileSync(executable, elf, { mode: 0o755 });
    return executable;
  };

  const replaced = place('replaced');
  const pin = pinCodexExecutable(replaced, '0.171.0');
  assert.equal(pin.verifyExecutable(), undefined, 'the pinned file verifies before any replacement');
  writeFileSync(`${replaced}.new`, elf, { mode: 0o755 });
  renameSync(`${replaced}.new`, replaced);
  assert.throws(pin.verifyExecutable, changed(replaced), 'a native file renamed over the pinned path is another generation');

  const removed = place('removed');
  const gone = pinCodexExecutable(removed, '0.171.0');
  unlinkSync(removed);
  assert.throws(gone.verifyExecutable, changed(removed), 'a removed file');

  const linked = place('linked');
  const other = place('other');
  const swapped = pinCodexExecutable(linked, '0.171.0');
  unlinkSync(linked);
  symlinkSync(other, linked);
  assert.throws(swapped.verifyExecutable, changed(linked), 'a symbolic link to another native file');
});

// new behaviour
test('307 refuses a native Codex executable rewritten in place since the preflight', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const pinCodexExecutable = Reflect.get(coordinatorModule, 'pinCodexExecutable');
  const executable = '/opt/codex/bin/codex';
  const changed = { message: `native Codex executable ${executable} changed since the preflight` };
  // The pinned file as a bigint `lstat` reports it: the same device and inode throughout, its change time and size given.
  const file = (ctimeMs, size) => ({ dev: 1n, ino: 7n, size, ctimeMs, ctimeNs: ctimeMs * 1000000n, isFile: () => true });
  const rewritten = (later) => {
    let current = file(1795090122648n, 4096n);
    const lstat = /** @type {typeof import('node:fs').lstatSync} */ (/** @type {unknown} */ (() => current));
    const pin = pinCodexExecutable(executable, '0.177.3', { lstat, realpath: (path) => path, native: () => true });
    assert.equal(pin.verifyExecutable(), undefined, 'the pinned file verifies before it is rewritten');
    current = later;
    return pin;
  };
  assert.throws(rewritten(file(1795090122649n, 4096n)).verifyExecutable, changed, 'the same device and inode with a later change time');
  assert.throws(rewritten(file(1795090122648n, 8192n)).verifyExecutable, changed, 'the same device and inode with another size');
});

// The installed openai-codex package as a fake `lstat` sees it, so no test reads the machine's own pacman or Codex.
const codexPackageFixture = () => {
  const TYPE = { file: 0o100000, directory: 0o040000, link: 0o120000, fifo: 0o010000 };
  let inode = 0;
  const node = (kind, uid, permission) => ({ uid, mode: TYPE[kind] | permission, dev: 1, ino: ++inode,
    isFile: () => kind === 'file', isDirectory: () => kind === 'directory', isSymbolicLink: () => kind === 'link', isFIFO: () => kind === 'fifo' });
  const full = '1:0.177.3-2';
  const entry = `/var/lib/pacman/local/openai-codex-${full}`;
  const library = '/usr/lib/openai-codex/bin/codex';
  /** The packaged world as root leaves it; each case changes one node. */
  const world = (changes = {}) => {
    const nodes = {};
    for (const folder of ['/', '/usr', '/usr/bin', '/usr/lib', '/usr/lib/openai-codex', '/usr/lib/openai-codex/bin', '/etc', '/var', '/var/lib',
      '/var/lib/pacman', '/var/lib/pacman/local', entry]) nodes[folder] = node('directory', 0, 0o755);
    for (const [file, permission] of [['/usr/bin/pacman', 0o755], ['/etc/pacman.conf', 0o644], ['/usr/bin/codex', 0o755], [library, 0o755],
      [`${entry}/files`, 0o644]]) nodes[file] = node('file', 0, permission);
    Object.assign(nodes, changes);
    return { nodes, lstat: (path) => {
      if (!(path in nodes)) throw Object.assign(new Error(`no ${path}`), { code: 'ENOENT' });
      return nodes[path];
    } };
  };
  return { node, full, entry, library, world };
};

// new behaviour; declared failure `packaged Codex verifier is unavailable`
test('307 admits only a native codex the openai-codex package records and only root can write', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const coordinator = await import('./coordinator.mjs');
  const queryCodexPackage = Reflect.get(coordinator, 'queryCodexPackage');
  const requirePackagedCodex = Reflect.get(coordinator, 'requirePackagedCodex');
  assert.equal(typeof queryCodexPackage, 'function', 'packaged Codex verifier is unavailable');
  assert.equal(typeof requirePackagedCodex, 'function', 'packaged Codex verifier is unavailable');

  const { node, full, entry, library, world } = codexPackageFixture();
  const listed = ['/usr/', '/usr/bin/', '/usr/bin/codex', '/usr/lib/', '/usr/lib/openai-codex/', '/usr/lib/openai-codex/bin/', library];
  const nativeFiles = (...paths) => { const seen = []; return { seen, native: (path) => (seen.push(path), paths.includes(path)) }; };
  const isRefusal = (error) => error instanceof Error && error.constructor === Error && error.message !== '';

  const calls = [];
  const queried = queryCodexPackage({ lstat: world().lstat, run: (file, args, options) => {
    calls.push({ file, args, options });
    return args.at(-2) === '-Qlq' ? `${listed.join('\n')}\n` : `openai-codex ${full}\n`;
  } });
  assert.deepEqual(queried, { files: listed, query: `openai-codex ${full}` });
  const pacman = (action) => ({ file: '/usr/bin/pacman', args: ['--root', '/', '--config', '/etc/pacman.conf', '--dbpath', '/var/lib/pacman/', action, 'openai-codex'],
    options: { env: { LC_ALL: 'C', PATH: '/usr/bin' }, timeout: 5000, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 } });
  assert.deepEqual(calls.sort((a, b) => a.args.at(-2).localeCompare(b.args.at(-2))), [pacman('-Q'), pacman('-Qlq')]);

  for (const [label, changes] of /** @type {[string, Record<string, object>][]} */ ([
    ['a program owned by another user', { '/usr/bin/pacman': node('file', 1000, 0o755) }],
    ['a database writable by group and others', { '/var/lib/pacman/local': node('directory', 0, 0o775) }],
  ])) {
    const ran = [];
    assert.throws(() => queryCodexPackage({ lstat: world(changes).lstat, run: () => ran.push('run') }),
      { message: /^package query is not trustworthy: \/\S+ / }, label);
    assert.deepEqual(ran, [], `${label}: nothing runs`);
  }
  assert.throws(() => queryCodexPackage({ lstat: world({ [entry]: node('directory', 1000, 0o755) }).lstat,
    run: (file, args) => (args.at(-2) === '-Qlq' ? `${library}\n` : `openai-codex ${full}\n`) }), isRefusal, 'a package entry another user owns');
  assert.throws(() => queryCodexPackage({ lstat: world({ [`${entry}/files`]: node('file', 1000, 0o644) }).lstat,
    run: (file, args) => (args.at(-2) === '-Qlq' ? `${library}\n` : `openai-codex ${full}\n`) }), isRefusal, 'a files record another user owns');
  assert.throws(() => queryCodexPackage({ lstat: world().lstat, run: (file, args) => (args.at(-2) === '-Qlq' ? `${library}\n` : 'openai-codex-other 1-1\n') }),
    isRefusal, 'a query that is not the package');

  const admitted = nativeFiles(library);
  assert.deepEqual(requirePackagedCodex(listed, `openai-codex ${full}`, { lstat: world().lstat, native: admitted.native }),
    { executable: library, release: '0.177.3' });
  assert.deepEqual(requirePackagedCodex(listed, 'openai-codex 0.177.3-1', { lstat: world().lstat, native: nativeFiles(library).native }),
    { executable: library, release: '0.177.3' });

  for (const [label, changes] of /** @type {[string, Record<string, object>][]} */ ([
    ['a file another user owns, with native bytes', { [library]: node('file', 1000, 0o755) }],
    ['a group-writable file', { [library]: node('file', 0, 0o775) }],
    ['an ancestor another user owns', { '/usr/lib/openai-codex': node('directory', 1000, 0o755) }],
    ['an other-writable ancestor', { '/usr/lib/openai-codex/bin': node('directory', 0, 0o757) }],
    ['a symbolic link ancestor', { '/usr/lib/openai-codex': node('link', 0, 0o755) }],
    ['a listed codex that is a pipe', { [library]: node('fifo', 0, 0o755) }],
  ])) {
    const natives = nativeFiles(library);
    assert.throws(() => requirePackagedCodex(listed, `openai-codex ${full}`, { lstat: world(changes).lstat, native: natives.native }), isRefusal, label);
    assert.deepEqual(natives.seen, [], `${label}: no byte is read before trust`);
  }
  assert.throws(() => requirePackagedCodex(['/usr/', '/usr/share/', '/usr/share/doc/openai-codex/README'], `openai-codex ${full}`,
    { lstat: world().lstat, native: nativeFiles(library).native }), isRefusal, 'a root-owned codex the package does not list');
  assert.throws(() => requirePackagedCodex(['/usr/bin/codex'], `openai-codex ${full}`, { lstat: world().lstat, native: nativeFiles(library).native }),
    isRefusal, 'only the launcher script is listed');
  assert.throws(() => requirePackagedCodex(listed, 'openai-codex 0.177.3alpha1-1', { lstat: world().lstat, native: nativeFiles(library).native }),
    isRefusal, 'a package version that is not a Codex release');
});

// new behaviour: `pacman -Qlq` lists a folder with a trailing `/`, so a folder named codex is no candidate executable.
test('307 ignores a folder named codex in the openai-codex package list', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { full, library, world } = codexPackageFixture();
  const listed = ['/usr/', '/usr/lib/', '/usr/lib/openai-codex/', '/usr/lib/openai-codex/bin/', library, '/usr/share/', '/usr/share/doc/', '/usr/share/doc/codex/'];
  assert.deepEqual(coordinatorModule.requirePackagedCodex(listed, `openai-codex ${full}`, { lstat: world().lstat, native: (path) => path === library }),
    { executable: library, release: '0.177.3' });
});

function codexHookWireFixture(t) {
  const bash = 'node "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.codex/hooks/block-unsafe-git.mjs"';
  const question = 'node "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.codex/hooks/owner-menu.mjs"';
  const questionMatcher = '^request_user_input$';
  const hookConfig = '.codex/hooks.json';
  const rows = (root) => {
    const projectSource = join(root, hookConfig);
    return [
      { key: `${projectSource}:pre_tool_use:0:0`, eventName: 'preToolUse', command: bash, matcher: 'Bash', sourcePath: projectSource,
        source: 'project', timeoutSec: 600, currentHash: 'sha256:0fec215ff240b47cd1bbb60855b6aa0d637329ec0ba48b01696af90fa5d615bc' },
      { key: projectSource + ':pre_tool_use:2:0', eventName: 'preToolUse', command: question, matcher: questionMatcher, sourcePath: projectSource,
        source: 'project', timeoutSec: 86_400, currentHash: 'sha256:' + 'a'.repeat(64) },
    ].map((hook, displayOrder) => ({ ...hook, handlerType: 'command', async: false, statusMessage: null, additionalContextLimit: null,
      pluginId: null, environmentId: null, displayOrder, enabled: true, isManaged: false, trustStatus: 'trusted' }));
  };
  // With `home`, the fixture's root is a Home coordinating the enrolled project at its projects/enrolled, whose card 5 is Ready.
  /** @param {(root: string) => unknown} [result] @param {{ parent?: string, openJobTab?: boolean, home?: boolean, accountHome?: string, reportedCodexHome?: string }} [options] */
  const fixture = (result = (root) => ({ data: [{ cwd: root, hooks: rows(root), errors: [] }] }), { parent = 'codex', openJobTab = true, home = false, accountHome, reportedCodexHome } = {}) => {
    const hc = { ls: JSON.stringify({ hidden_finished: 0, machines: [], terminals: [] }), run: JSON.stringify({ address: 't10' }) };
    const made = wireFixture(t, { hc, codexHooks: result, accountHome, reportedCodexHome, text: settingsText({ runtimes: ['claude', 'codex'], coordinator: { runtime: 'claude' } }),
      tracker: { nodes: [issue(5)], comments: {}, drafts: [], ...(home ? { boards: { [ENROLLED_OWNER]: enrolledBoardPage([enrolledIssue(5)]) } } : {}) },
      ...(home ? { projects: ['enrolled'], enrolled: true } : {}),
      listing: (name, root, enrolled) => {
        hc['get:t0:--json'] = JSON.stringify({ ...liveRecord({ foreground: parent,
          argv: parent === 'codex' ? ['/usr/bin/env', 'codex', '--no-daemon'] : ['/usr/bin/env', 'claude'], foregroundPid: 100 }), address: 't0', cwd: root,
          status: { app: parent === 'codex' ? 'codex' : 'claude-code', state: 'working' } });
        return home ? homeListing(name, root, enrolled) : { spaces: [withCoordinator(space('spproject1', name, openJobTab ? [['tbjob5', 'job 5']] : [], null, root))] };
      } });
    if (home) writeHomeList(made.root, true);
    const files = {
      [hookConfig]: JSON.stringify({ hooks: { PreToolUse: [
        { matcher: 'Bash', hooks: [{ type: 'command', command: bash }] },
        { hooks: [{ type: 'command', command: 'node .codex/hooks/check-builder-handoff.mjs' }] },
        { matcher: questionMatcher, hooks: [{ type: 'command', command: question, timeout: 86_400 }] },
      ] } }),
      '.codex/hooks/block-unsafe-git.mjs': 'export {};\n',
      '.codex/hooks/owner-menu.mjs': 'export {};\n',
    };
    const entries = Object.entries(files).map(([path, contents]) => {
      const file = join(made.root, path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, contents);
      return { path, sha256: createHash('sha256').update(contents).digest('hex') };
    });
    mkdirSync(join(made.root, '.agents'), { recursive: true });
    writeFileSync(join(made.root, '.agents', 'factory-manifest.json'), JSON.stringify({ canonical: 'example-owner/example-repo', entries }));
    return made;
  };
  const start = (made, ...choice) => made.run(['start', '5', '--login', 'octocat', ...choice], { HC_TERMINAL_ID: 't0' });
  const isGitHubRead = (args) => args.join(' ') === 'api rate_limit' || args.join(' ') === 'api user --jq .login'
    || args.join(' ') === `repo view --json id,nameWithOwner,defaultBranchRef -- https://github.com/${ENROLLED_OWNER}/enrolled.git`
    || args.join(' ') === `api users/${ENROLLED_OWNER} --jq .type`
    || (args[0] === 'pr' && args[1] === 'list')
    || (args[0] === 'api' && args[1] === 'graphql' && args.some((arg) => /^query=query[ (]/.test(arg)));
  const isMutation = ({ tool, args }) => (tool === 'herdr-app' && args[0] !== 'ls')
    || (tool === 'hc' && !['ls', 'get'].includes(args[0]))
    || (tool === 'gh' && !isGitHubRead(args));
  const callsOfInterest = (made) => made.calls().filter((call) => ['codex', 'codex-rpc'].includes(call.tool) || isMutation(call));
  // The app-server starts under `codexHome`, the folder the run's HOME names unless the switcher or the environment picks another.
  const assertRead = (made, calls, label, codexHome = join(dirname(made.root), '.codex')) => {
    const [launch, initialize, initialized, list] = calls;
    assert.deepEqual(launch, { tool: 'codex', args: ['app-server', '--listen', 'stdio://'], cwd: made.root, codexHome }, label);
    assert.ok(!launch.args.some((arg) => /request_user_input|fabraik-codex-delivery|hooks\.(?:Pre|Post)ToolUse/.test(arg)), `${label}: no delivery hook flag`);
    assert.deepEqual([initialize, initialized, list].map((call) => call?.message?.method), ['initialize', 'initialized', 'hooks/list'], label);
    assert.match(initialize.message.params.clientInfo.name, /^fabraik\b/i, label);
    assert.equal(initialize.message.params.capabilities.experimentalApi, true, label);
    assert.equal(initialized.message.id, undefined, label);
    assert.deepEqual(made.calls().filter(({ tool }) => tool === 'codex-decoy'), [], `${label}: the codex on PATH never runs`);
    assert.deepEqual(list.message.params, { cwds: [made.root] }, label);
  };
  const report = (change) => (root) => ({ data: [{ cwd: root, hooks: change(rows(root)), errors: [] }] });
  return { fixture, start, callsOfInterest, assertRead, report, rows };
}

const nativeCodexIdentityRefusal = /native Codex app-server is not the pinned executable: its command line differs from its start/;

// existing behaviour
test('967 holds real Codex child launch until the Bash guard is verified', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { fixture, start, callsOfInterest, assertRead, report, rows } = codexHookWireFixture(t);

  const trusted = fixture();
  const held = start(trusted);
  const calls = callsOfInterest(trusted);
  assertRead(trusted, calls, 'the native hook inventory is read with no delivery hook flag');
  const output = held.stdout + held.stderr;
  assert.equal(held.status, 1, output);
  // The fixture executable is a script. Its responding process runs Node, so its command line differs from its start.
  assert.match(output, nativeCodexIdentityRefusal);
  assert.deepEqual(calls.slice(4), [], 'trusted registrations hold before any Herdr or GitHub mutation');

  // Each cause names only its own refusal, so none can pass on the later executable identity refusal.
  /** @type {[string, (root: string) => unknown, RegExp][]} */
  const rejected = [
    ['missing Bash guard', report(([, question]) => [question]), /hooks\/list reported 0 registrations for the project Bash guard/],
    ['untrusted Bash guard', report(([guard, question]) => [{ ...guard, trustStatus: 'untrusted' }, question]), /\bis untrusted\b/],
    // Only the guard's own check refuses an enabled managed guard; the prompting check passes a managed registration.
    ['managed Bash guard', report(([guard, question]) => [{ ...guard, trustStatus: 'managed' }, question]), /the project Bash guard is managed\b/],
    // Only the prompting check refuses the required trusted registrations beside an enabled registration awaiting review.
    ['modified second registration', report(([guard, question]) => [guard, question, {
      ...guard, key: guard.key.replace(':pre_tool_use:', ':post_tool_use:'), eventName: 'postToolUse', displayOrder: 2, trustStatus: 'modified',
    }]), /enabled registration [^\n]*:post_tool_use:0:0 is modified\b/],
    ['malformed hook row', report(([guard, question]) => [{ ...guard, async: null }, question]), /the project Bash guard differs from the required registration/],
    ['foreign project result', (root) => ({ data: [{ cwd: dirname(root), hooks: rows(root), errors: [] }] }),
      /hooks\/list did not report exactly the integration root/],
    ['app-server process failure', () => null, /app-server exited with code 1/],
  ];
  for (const [label, result, cause] of rejected) {
    const refused = fixture(result);
    const held = start(refused);
    assert.equal(held.status, 1, `${label}: ${held.stdout}${held.stderr}`);
    assert.match(held.stdout + held.stderr, cause, label);
    assert.doesNotMatch(held.stdout + held.stderr, nativeCodexIdentityRefusal, `${label}: not the responder refusal`);
    assert.doesNotMatch(held.stdout + held.stderr, /is not a native executable/, `${label}: not the file refusal`);
    const calls = callsOfInterest(refused);
    assertRead(refused, calls, label);
    assert.deepEqual(calls.slice(4), [], `${label} holds before any Herdr or GitHub mutation`);
  }
});

// new behaviour; declared failure `Codex home chooser is unavailable`
test('307 runs the Codex app-server under the account folder its switcher picks', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const chooseCodexHome = Reflect.get(await import('./coordinator.mjs'), 'chooseCodexHome');
  assert.equal(typeof chooseCodexHome, 'function', 'Codex home chooser is unavailable');

  // Wire: the switcher prints an existing account folder, which the app-server runs under and reports back.
  const { fixture, start, callsOfInterest, assertRead } = codexHookWireFixture(t);
  const parent = mkdtempSync(join(tmpdir(), 'coordinator-account-'));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const account = join(realpathSync(parent), 'accounts', 'codex-b');
  mkdirSync(account, { recursive: true });
  const made = fixture(undefined, { accountHome: account });
  const held = start(made);
  const calls = callsOfInterest(made);
  assertRead(made, calls, 'the switcher folder reaches the app-server', account);
  assert.equal(held.status, 1, held.stdout + held.stderr);
  assert.match(held.stdout + held.stderr, nativeCodexIdentityRefusal);
  assert.deepEqual(made.calls().filter(({ tool }) => tool === 'omarchy-agent-account-home').map(({ args }) => args), [['codex']],
    'the switcher is asked for the codex account');

  // Pure: the environment wins, then the switcher, then the default folder.
  const home = join(realpathSync(parent), 'user');
  const environment = join(realpathSync(parent), 'env', 'home');
  for (const folder of [join(home, '.codex'), environment]) mkdirSync(folder, { recursive: true });
  const spelled = `${account}/../${basename(account)}`;
  assert.equal(chooseCodexHome({ CODEX_HOME: environment }, home, () => account), environment, 'the environment wins');
  assert.equal(chooseCodexHome({ CODEX_HOME: '' }, home, () => account), account, 'an empty environment value falls to the switcher');
  assert.equal(chooseCodexHome({}, home, () => account), account, 'the switcher folder');
  assert.equal(chooseCodexHome({}, home, () => ''), join(home, '.codex'), 'an empty output is the default folder');
  assert.equal(chooseCodexHome({}, home, () => null), join(home, '.codex'), 'no switcher is the default folder');
  for (const output of ['accounts/codex-b', join(parent, 'accounts', 'missing'), spelled]) {
    assert.throws(() => chooseCodexHome({}, home, () => output),
      { message: `Codex home chooser printed ${output}, not an existing absolute folder` }, output);
  }
  assert.throws(() => chooseCodexHome({}, home, () => { throw new Error('switcher exploded'); }),
    { message: 'Codex home chooser failed: switcher exploded' });
});

// new behaviour
test('307 runs a Codex job under the physical path of its Codex home', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { chooseCodexHome } = coordinatorModule;
  const parent = realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-codex-home-')));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const folder = join(parent, 'accounts', 'codex-a');
  const link = join(parent, 'linked');
  const home = join(parent, 'user');
  for (const made of [folder, join(home, '.codex')]) mkdirSync(made, { recursive: true });
  symlinkSync(folder, link);
  const noSwitcher = () => null;

  assert.equal(chooseCodexHome({ CODEX_HOME: link }, home, noSwitcher), folder, 'a linked environment folder');
  assert.equal(chooseCodexHome({}, home, () => link), folder, 'a linked switcher folder');
  assert.equal(chooseCodexHome({ CODEX_HOME: `${folder}/` }, home, noSwitcher), folder, 'a trailing slash');
  assert.equal(chooseCodexHome({ CODEX_HOME: folder }, home, noSwitcher), folder, 'a physical folder');
  assert.throws(() => chooseCodexHome({ CODEX_HOME: 'relative' }, home, noSwitcher), { message: 'CODEX_HOME relative is not an absolute path' });
  const missing = join(parent, 'missing');
  assert.throws(() => chooseCodexHome({ CODEX_HOME: missing }, home, noSwitcher), { message: `Codex home ${missing} is not an existing folder` });
});

// new behaviour
test('307 refuses a Codex app-server that reports another Codex home', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { fixture, start, callsOfInterest } = codexHookWireFixture(t);
  const made = fixture(undefined, { reportedCodexHome: '/elsewhere/.codex' });
  const held = start(made);
  const output = held.stdout + held.stderr;
  assert.equal(held.status, 1, output);
  assert.match(output, /app-server used Codex home \/elsewhere\/\.codex, not /);
  const methods = callsOfInterest(made).filter(({ tool }) => tool === 'codex-rpc').map(({ message }) => message.method);
  assert.ok(!methods.includes('hooks/list'), `no hook inventory is requested from it: ${methods.join(' ')}`);
});

// new behaviour
test('1126 Codex jobs require the exact trusted question hook', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { fixture, start, callsOfInterest, assertRead, report } = codexHookWireFixture(t);
  const exactQuestion = /project (?:Codex )?question hook\b/i;
  const cases = {
    trusted: fixture(),
    disabled: fixture(report(([guard, question]) => [guard, { ...question, enabled: false }])),
    missing: fixture(report(([guard]) => [guard])),
    'wrong timeout': fixture(report(([guard, question]) => [guard, { ...question, timeoutSec: 600 }])),
    untrusted: fixture(report(([guard, question]) => [guard, { ...question, trustStatus: 'untrusted' }])),
  };
  const observed = Object.fromEntries(Object.entries(cases).map(([name, made]) => {
    const held = start(made);
    const output = held.stdout + held.stderr;
    const calls = callsOfInterest(made);
    assert.equal(held.status, 1, output);
    assertRead(made, calls, name);
    assert.deepEqual(calls.slice(4), [], name + ' stops before any Herdr or GitHub mutation');
    return [name, {
      identity: nativeCodexIdentityRefusal.test(output),
      question: exactQuestion.test(output),
    }];
  }));
  const beforeIdentity = { identity: false, question: true };
  assert.deepEqual(observed, {
    trusted: { identity: true, question: false },
    disabled: beforeIdentity,
    missing: beforeIdentity,
    'wrong timeout': beforeIdentity,
    untrusted: beforeIdentity,
  });
});

// new behaviour: the PATH decoy exits 1, so a start that spawned the PATH codex would reach an app-server failure instead.
test('307 refuses a selected mise Codex that is not version-addressed before any app-server', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { fixture, start } = codexHookWireFixture(t);
  const made = fixture();
  made.fake('mise', `process.stdout.write(args[0] === 'which' ? 'codex' : '');`, false);
  const held = start(made);
  const output = held.stdout + held.stderr;
  assert.equal(held.status, 1, output);
  assert.match(output, /does not match a version-addressed mise Codex installation/);
  assert.deepEqual(made.calls().filter(({ tool }) => ['codex', 'codex-rpc', 'codex-decoy'].includes(tool)), [], 'no Codex process starts');
});

// What mise 2026.12.7 prints, exiting 1, for a configuration file it does not trust.
const UNTRUSTED_MISE = 'mise ERROR error parsing config file: /fixture/mise.toml\nmise ERROR Config files in /fixture/mise.toml are not trusted.\n'
  + 'Trust them with `mise trust`. See https://mise.jdx.dev/cli/trust.html for more information.\nmise ERROR Version: 2026.12.7 linux-x64 (2026-12-12)\n'
  + 'mise ERROR Run with --verbose or MISE_VERBOSE=1 for more information\n';

// What mise 2026.12.7 prints, exiting 1, for a trusted mise.toml that is not valid TOML and holds a credential.
const INVALID_MISE = 'mise WARN  Error loading settings file /fixture/mise.toml: TOML parse error at line 2, column 38\n  |\n'
  + '2 | API_TOKEN = "fixture-secret-value-123\n  |                                      ^\ninvalid basic string, expected `"`\n\n'
  + 'mise::config::parse_error\n\n  \u00d7 Invalid TOML in config file\n   \u256d\u2500[/fixture/mise.toml:2:38]\n'
  + ' 1 \u2502 [env]\n 2 \u2502 API_TOKEN = "fixture-secret-value-123\n'
  + '   \u00b7                                      \u2572\n   \u00b7                                      \u2570\u2500\u2500 invalid basic string, expected `"`\n'
  + '   \u2570\u2500\u2500\u2500\u2500\n';

// new behaviour: a mise that cannot read its configuration refuses the start with a code-owned reason, never mise's excerpt.
test("331 refuses a start whose mise cannot read its configuration with mise's reason before any Codex process", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { fixture, start } = codexHookWireFixture(t);
  for (const [stderr, reason] of [[UNTRUSTED_MISE, 'mise configuration is not trusted'], [INVALID_MISE, 'mise configuration is invalid']]) {
    const made = fixture();
    made.fake('mise', `process.stderr.write(${JSON.stringify(stderr)});\nprocess.exit(1);`, false);
    const held = start(made);
    const output = held.stdout + held.stderr;
    assert.equal(held.status, 1, output);
    assert.ok(output.includes(`mise which codex failed: ${reason}`), output);
    assert.ok(!output.includes('fixture-secret-value-123'), output);
    assert.deepEqual(made.calls().filter(({ tool }) => ['codex', 'codex-rpc', 'codex-decoy'].includes(tool)), [], 'no Codex process starts');
  }
});

// existing behaviour: a mise that selects no Codex falls back to the package query at the command boundary. A preload makes
// only /usr/bin/pacman unreadable, so the start never runs the machine's own pacman or Codex.
test('331 a start whose mise selects no Codex falls back to the package query instead of refusing with mise', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { fixture } = codexHookWireFixture(t);
  const made = fixture();
  made.fake('mise', `if (args[0] === 'which') {
  process.stderr.write('mise ERROR codex is not a mise bin. Perhaps you need to install it first.\\n');
  process.exit(1);
}
process.stdout.write('[]');`);
  const preload = join(dirname(made.root), 'no-pacman.mjs');
  writeFileSync(preload, `import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const lstat = fs.lstatSync;
fs.lstatSync = (path, ...args) => {
  if (path === '/usr/bin/pacman') throw Object.assign(new Error("ENOENT: no such file or directory, lstat '/usr/bin/pacman'"), { code: 'ENOENT', path });
  return lstat(path, ...args);
};
syncBuiltinESMExports();
`);
  const held = made.run(['start', '5', '--login', 'octocat'], { HC_TERMINAL_ID: 't0', NODE_OPTIONS: `--import=${preload}` });
  const output = held.stdout + held.stderr;
  assert.equal(held.status, 1, output);
  assert.ok(output.includes('mise selects none for the integration root, and package query is not trustworthy: /usr/bin/pacman is unreadable (ENOENT)'), output);
  assert.ok(!output.includes('Config files in'), output);
  assert.deepEqual(made.calls().filter(({ tool }) => tool === 'mise').map(({ args }) => args), [['which', 'codex'], ['ls', '--current', '--json', 'codex']],
    'mise is asked exactly these, in this order');
  assert.deepEqual(made.calls().filter(({ tool }) => ['codex', 'codex-rpc', 'codex-decoy'].includes(tool)), [], 'no Codex process starts');
});

// new behaviour; declared failure `mise Codex reader is unavailable`
test('307 reports a mise lookup that did not finish instead of reading it as no mise Codex', async () => {
  const readMiseCodex = Reflect.get(await import('./coordinator.mjs'), 'readMiseCodex');
  assert.equal(typeof readMiseCodex, 'function', 'mise Codex reader is unavailable');

  const executable = '/fixture/mise/installs/codex/0.171.0/bin/codex';
  const asked = [];
  assert.equal(readMiseCodex((args) => (asked.push(args), ` ${executable}\n`)), executable, 'the output, trimmed');
  assert.deepEqual(asked, [['which', 'codex']]);
  assert.equal(readMiseCodex(() => '\n'), null, 'an empty output selects none');
  // The error shapes execFileSync throws: a missing program, a signal, a timeout and an oversized reply.
  const failing = (shape) => () => { throw Object.assign(new Error('Command failed: mise which codex'), shape); };
  assert.equal(readMiseCodex(failing({ code: 'ENOENT' })), null, 'no mise selects none');
  for (const [shape, cause] of /** @type {[object, string][]} */ ([
    [{ status: null, signal: 'SIGKILL' }, 'SIGKILL'],
    [{ code: 'ETIMEDOUT', signal: 'SIGKILL' }, 'SIGKILL'],
    [{ code: 'ENOBUFS' }, 'ENOBUFS'],
  ])) {
    assert.throws(() => readMiseCodex(failing(shape)), { message: `mise which codex failed: ${cause}` }, JSON.stringify(shape));
  }
});

// new behaviour
test("331 a mise lookup that cannot read its configuration refuses with mise's cause, while mise selecting no Codex falls back", async () => {
  const { readMiseCodex, selectCodex } = coordinatorModule;

  const packaged = { executable: '/usr/bin/codex', release: '0.177.4' };
  const notABin = 'mise ERROR codex is not a mise bin. Perhaps you need to install it first.\n';
  const failure = (stderr) => Object.assign(new Error('Command failed: mise'), { status: 1, stderr });
  // existing behaviour: a fake mise that records each argv it is asked and answers only two: `which codex` throws `which`;
  // `ls --current --json codex` returns `ls` or throws it when it is an Error. Any other argv throws.
  const lookup = (which, ls) => {
    const queried = [];
    const asked = [];
    const run = (args) => {
      asked.push(args);
      const answer = isDeepStrictEqual(args, ['which', 'codex']) ? which
        : isDeepStrictEqual(args, ['ls', '--current', '--json', 'codex']) ? ls : new Error(`fake mise: unexpected ${args.join(' ')}`);
      if (answer instanceof Error) throw answer;
      return answer;
    };
    const select = () => selectCodex({ which: () => readMiseCodex(run), findRelease: () => { throw new Error('no release lookup'); },
      queryPackage: () => (queried.push('query'), packaged) });
    return { select, queried, asked };
  };

  const none = lookup(failure(notABin), '[]');
  assert.deepEqual(none.select(), packaged, 'mise selecting no Codex falls back to the package');
  assert.deepEqual(none.queried, ['query']);
  assert.deepEqual(none.asked, [['which', 'codex'], ['ls', '--current', '--json', 'codex']], 'mise is asked exactly these, in this order');

  for (const [label, which, ls, cause] of /** @type {[string, Error, string | Error, string][]} */ ([
    // new behaviour: a configuration mise does not trust, or cannot parse, refuses with a fixed reason, never mise's excerpt.
    ['configuration error', failure(UNTRUSTED_MISE), failure('same'), 'mise configuration is not trusted'],
    ['a warning before the error', failure(`mise WARN deprecated setting: experimental is ignored\n${UNTRUSTED_MISE}`), failure('same'),
      'mise configuration is not trusted'],
    ['invalid configuration with a credential', failure(INVALID_MISE), failure('same'), 'mise configuration is invalid'],
    // new behaviour: configuration text mise quotes never selects the trust reason.
    ['invalid configuration quoting the trust words', failure(INVALID_MISE.replaceAll('fixture-secret-value-123', 'Config files in /fixture/mise.toml are not trusted')),
      failure('same'), 'mise configuration is invalid'],
    // existing behaviour: any other failure keeps mise's first line.
    ['a selected Codex that is not installed', failure(notABin), '[{"version":"0.1.0","installed":false}]',
      'mise ERROR codex is not a mise bin. Perhaps you need to install it first.'],
    // existing behaviour: control and line-separator characters, a U+2028 among them, print as single spaces; only the first line stays.
    ['hostile stderr', failure('\u001b[31mmise ERROR bad\u2028fake line token=abc123\u0007\r\nsecond'), failure('same'),
      '[31mmise ERROR bad fake line token=[redacted]'],
    ['empty stderr', failure(''), failure('same'), 'exit status 1'],
  ])) {
    const refused = lookup(which, ls);
    assert.throws(refused.select, { message: `mise which codex failed: ${cause}` }, label);
    assert.deepEqual(refused.queried, [], `${label} never queries the package`);
  }
});

// new behaviour
test('1127 the start command checks the requested runtime before launching', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { fixture, start, callsOfInterest, assertRead, report } = codexHookWireFixture(t);
  const claude = wireFixture(t, { ...CARD_5_UNDERWAY,
    text: settingsText({ runtimes: ['claude', 'codex'], coordinator: { runtime: 'codex' } }),
    hc: { 'get:t0:--json': JSON.stringify({ ...codex, address: 't0' }),
      ls: JSON.stringify({ hidden_finished: 0, machines: [], terminals: [] }), run: JSON.stringify({ address: 't10' }) } });

  for (const flags of [['--runtime', 'unknown'], ['--runtime', 'claude', '--runtime', 'codex']]) {
    const invalid = start(claude, ...flags);
    assert.equal(invalid.status, 2, invalid.stdout + invalid.stderr);
    assert.deepEqual(claude.calls(), [], flags.join(' '));
  }

  const launched = start(claude, '--runtime', 'claude');
  assert.equal(launched.status, 0, launched.stdout + launched.stderr);
  const ran = callsOfInterest(claude).filter(({ tool, args }) => tool === 'hc' && args[0] === 'run');
  assert.equal(ran.length, 1);
  assert.equal(nativeArgv(ran[0].args).slice(1).find((word) => !/^\w+=/.test(word)), 'claude');
  assert.ok(ran[0].args.includes('herdr.tab=tbjob5'));

  const before = callsOfInterest(claude).length;
  pinGit(claude.root, 'commit', '--allow-empty', '-m', 'Unreviewed local main');
  const unreviewed = pinGit(claude.root, 'rev-parse', 'refs/heads/main');
  const denied = start(claude, '--runtime', 'claude');
  const denial = denied.stdout + denied.stderr;
  assert.equal(denied.status, 1, denial);
  assert.ok(denial.includes('local main ' + unreviewed + ' is not on origin/main'), denial);
  assert.deepEqual(callsOfInterest(claude).slice(before), [], 'unreviewed Claude workflow changes nothing');

  const untrusted = fixture(report(([guard, question]) => [{ ...guard, trustStatus: 'untrusted' }, question]),
    { parent: 'claude', openJobTab: false });
  const held = start(untrusted, '--runtime', 'codex');
  const refusal = held.stdout + held.stderr;
  assert.equal(held.status, 1, refusal);
  assert.match(refusal, /\bproject Bash guard is untrusted\b/);
  const calls = callsOfInterest(untrusted);
  assertRead(untrusted, calls, 'the requested Codex runtime reads the required registrations');
  assert.deepEqual(calls.slice(4), [], 'untrusted Codex registration changes nothing');
});

// new behaviour: an enrolled project's Codex job runs the Home's hooks, so the real start checks the Home's installed Bash
// guard against the Home's manifest and refuses a changed one before any Herdr or GitHub mutation.
test('89 refuses an enrolled Codex start on a tampered Home hook before any mutation', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { fixture, callsOfInterest } = codexHookWireFixture(t);
  const made = fixture(undefined, { parent: 'claude', home: true });
  // The Home owns the job's workflow version, which declares project-bound publication on its fetched main.
  mkdirSync(dirname(join(made.root, WORKFLOW_CAPABILITIES)), { recursive: true });
  writeFileSync(join(made.root, WORKFLOW_CAPABILITIES), BOUND_CAPABILITIES);
  pinGit(made.root, 'add', WORKFLOW_CAPABILITIES);
  pinGit(made.root, 'commit', '-m', 'Workflow capabilities');
  pinGit(made.root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  writeFileSync(join(made.root, '.codex', 'hooks', 'block-unsafe-git.mjs'), 'export const tampered = true;\n');
  const held = made.run(['start', '--project', 'enrolled', '5', '--login', 'octocat', '--runtime', 'codex'], { HC_TERMINAL_ID: 't0' });
  const output = held.stdout + held.stderr;
  assert.equal(held.status, 1, output);
  assert.ok(output.includes('Codex native hook preflight failed. .codex/hooks/block-unsafe-git.mjs differs from .agents/factory-manifest.json.'), output);
  assert.deepEqual(callsOfInterest(made).filter(({ tool }) => !['codex', 'codex-rpc'].includes(tool)), [], 'a tampered Home hook changes nothing');
});

test('coordinator command starts an unfinished job through the hc on PATH under its run mark', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, main, calls, run } = wireFixture(t, { ...CARD_5_UNDERWAY,
    hc: { ...WIRE_COORDINATOR_GET, ls: JSON.stringify({ hidden_finished: 0, machines: [], terminals: [] }), run: JSON.stringify({ address: 't10' }) } });
  const started = run(['start', '5', '--login', 'owner'], { HC_TERMINAL_ID: 't0' });
  assert.equal(started.status, 0, started.stdout + started.stderr);
  const hcCalls = calls().filter(({ tool }) => tool === 'hc').map(({ args }) => args[0]);
  assert.ok(hcCalls.indexOf('ls') !== -1 && hcCalls.indexOf('ls') < hcCalls.indexOf('run'), `hc ls precedes hc run: ${hcCalls}`);
  const runs = calls().filter(({ tool, args }) => tool === 'hc' && args[0] === 'run');
  assert.equal(runs.length, 1);
  const { args } = runs[0];
  const labels = Object.fromEntries(args.flatMap((word, i) => (args[i - 1] === '--label' ? [word.split('=')] : [])));
  const runStart = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
  assert.match(labels['fabraik.runstart'], runStart);
  assert.match(labels['fabraik.session'], /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(args[args.indexOf('--session-id') + 1], labels['fabraik.session']);
  assert.equal(labels['fabraik.card'], '5');
  assert.equal(labels['herdr.tab'], 'tbjob5');
  assert.equal(labels['fabraik.workflow'], main);
  const command = args.slice(args.indexOf('--') + 1);
  assert.deepEqual(command.slice(0, command.indexOf('claude')), ['/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${labels['fabraik.runstart']}`, 'PRE_APPROVED_RUN_CARD=5',
    'FABRAIK_COORDINATED_JOB=1', pinMark(root, main), 'ANTHROPIC_MODEL=sonnet', 'CLAUDE_CODE_EFFORT_LEVEL=high']);
  assert.equal(command.at(-1), JOB_PROMPT(5));
  assert.ok(args.includes('--keep'), 'the session is kept');
});

// new behaviour
test('the coordinator command honours the cap the settings command saved, refusing at 1 and starting at off', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Card 11's running job terminal, in the shapes `hc ls` and `hc get` give it, is seen only by the machine-wide count.
  const running = jobFixture({ spaces: [], pages: READY_BOARD() });
  running.addJob('t11', 11, 'claude', 'working');
  const listing = (terminals) => JSON.stringify({ hidden_finished: 0, machines: [], terminals });
  const { root, calls, run } = wireFixture(t, { ...CARD_5_UNDERWAY,
    hc: { ...WIRE_COORDINATOR_GET, ls: listing([]), run: JSON.stringify({ address: 't10' }),
      'ls:--label:fabraik.role=job:--json': listing(running.terminals),
      'ls:--label:fabraik.role=job:--label:fabraik.space=spproject1:--label:fabraik.card=5:--all:--json': listing([]),
      'get:t11:--json': JSON.stringify(running.details.t11) } });
  const XDG_CONFIG_HOME = join(dirname(root), 'config');
  const XDG_STATE_HOME = lockFolder(t);
  assert.equal(treeSettings(dirname(SCRIPTS)).herdr, true, 'the settings command runs from a tree with Herdr on');
  const save = (value) => spawnSync(process.execPath, [join(SCRIPTS, 'settings.mjs'), 'machine', `cap=${value}`],
    { encoding: 'utf8', env: { ...process.env, XDG_CONFIG_HOME, XDG_STATE_HOME } });
  const start = () => run(['start', '5', '--login', 'owner'], { HC_TERMINAL_ID: 't0', XDG_CONFIG_HOME, XDG_STATE_HOME });
  const runs = () => calls().filter(({ tool, args }) => tool === 'hc' && args[0] === 'run');

  const one = save('1');
  assert.equal(one.status, 0, one.stdout + one.stderr);
  const refused = start();
  assert.equal(refused.status, 1, refused.stdout + refused.stderr);
  assert.ok((refused.stdout + refused.stderr).includes('1 of 1 running places are taken'), refused.stdout + refused.stderr);
  assert.equal(runs().length, 0);

  const off = save('off');
  assert.equal(off.status, 0, off.stdout + off.stderr);
  const started = start();
  assert.equal(started.status, 0, started.stdout + started.stderr);
  assert.equal(runs().length, 1);
});

test('coordinator command starts the job at the settings model and effort whatever its environment holds', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const hc = { ...WIRE_COORDINATOR_GET, ls: JSON.stringify({ hidden_finished: 0, machines: [], terminals: [] }), run: JSON.stringify({ address: 't10' }) };
  const modelOf = (calls) => calls().find(({ tool, args }) => tool === 'hc' && args[0] === 'run').args.filter((word) => /^(ANTHROPIC_MODEL|CLAUDE_CODE_EFFORT_LEVEL)=/.test(word));

  // The settings name sonnet at high: a coordinator environment of haiku at low changes nothing.
  const named = wireFixture(t, { ...CARD_5_UNDERWAY, hc });
  const overridden = named.run(['start', '5', '--login', 'owner'], { HC_TERMINAL_ID: 't0', ANTHROPIC_MODEL: 'haiku', CLAUDE_CODE_EFFORT_LEVEL: 'low' });
  assert.equal(overridden.status, 0, overridden.stdout + overridden.stderr);
  assert.deepEqual(modelOf(named.calls), ['ANTHROPIC_MODEL=sonnet', 'CLAUDE_CODE_EFFORT_LEVEL=high']);

  // The settings name no coordinator and the environment holds neither variable: the default opus at medium starts.
  const bare = wireFixture(t, { ...CARD_5_UNDERWAY, hc, text: settingsText() });
  const defaulted = bare.run(['start', '5', '--login', 'owner'], { HC_TERMINAL_ID: 't0' });
  assert.equal(defaulted.status, 0, defaulted.stdout + defaulted.stderr);
  assert.deepEqual(modelOf(bare.calls), ['ANTHROPIC_MODEL=opus', 'CLAUDE_CODE_EFFORT_LEVEL=medium']);
});

// new behaviour
test('1159 start runs a fresh Claude job on the named model and effort and labels it', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const hc = { ...WIRE_COORDINATOR_GET, ls: JSON.stringify({ hidden_finished: 0, machines: [], terminals: [] }), run: JSON.stringify({ address: 't10' }) };
  // The settings name sonnet at high; the named choice fable at low wins.
  const named = wireFixture(t, { ...CARD_5_UNDERWAY, hc });
  const started = named.run(['start', '5', '--login', 'owner', '--model', 'fable', '--effort', 'low'], { HC_TERMINAL_ID: 't0' });
  assert.equal(started.status, 0, started.stdout + started.stderr);
  const { args } = named.calls().find(({ tool, args: argv }) => tool === 'hc' && argv[0] === 'run');
  assert.deepEqual(args.filter((word) => /^(ANTHROPIC_MODEL|CLAUDE_CODE_EFFORT_LEVEL)=/.test(word)), ['ANTHROPIC_MODEL=fable', 'CLAUDE_CODE_EFFORT_LEVEL=low']);
  const labels = args.filter((_, i) => args[i - 1] === '--label');
  assert.ok(labels.includes('fabraik.model=fable'), labels.join(' '));
  assert.ok(labels.includes('fabraik.effort=low'), labels.join(' '));
});

// new behaviour
test('1159 start refuses an unknown model or effort with its cause and starts nothing', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const hc = { ...WIRE_COORDINATOR_GET, ls: JSON.stringify({ hidden_finished: 0, machines: [], terminals: [] }), run: JSON.stringify({ address: 't10' }) };
  for (const [model, effort, cause] of [
    ['opsu', 'low', 'unknown model opsu (known: opus, sonnet, haiku, fable, gpt-6-astra, gpt-6-sol, gpt-6.1-sol, gpt-6.1-terra, gpt-6-luna, gpt-6.2-sol, gpt-6.3-astra)'],
    ['fable', 'extreme', 'unknown effort extreme (known: low, medium, high, xhigh, max)'],
  ]) {
    const { calls, run } = wireFixture(t, { ...CARD_5_UNDERWAY, hc });
    const refused = run(['start', '5', '--login', 'owner', '--model', model, '--effort', effort], { HC_TERMINAL_ID: 't0' });
    assert.equal(refused.status, 2, refused.stdout + refused.stderr);
    assert.ok(refused.stdout.includes(cause), `${cause}: ${refused.stdout}`);
    assert.ok(!calls().some(({ tool, args }) => (tool === 'hc' && args[0] === 'run') || (tool === 'herdr-app' && args[1] === 'tab.new')), 'nothing is opened');
  }
});

// existing behaviour
test('1159 start with only one of --model and --effort is a usage error and starts nothing', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const hc = { ...WIRE_COORDINATOR_GET, ls: JSON.stringify({ hidden_finished: 0, machines: [], terminals: [] }), run: JSON.stringify({ address: 't10' }) };
  for (const choice of [['--model', 'fable'], ['--effort', 'low'], ['--runtime', 'claude', '--model', 'fable']]) {
    const { calls, run } = wireFixture(t, { ...CARD_5_UNDERWAY, hc });
    const refused = run(['start', '5', '--login', 'owner', ...choice], { HC_TERMINAL_ID: 't0' });
    assert.equal(refused.status, 2, `${choice.join(' ')}: ${refused.stdout + refused.stderr}`);
    assert.ok(refused.stderr.includes('usage: node scripts/coordinator.mjs'), `${choice.join(' ')}: ${refused.stderr}`);
    assert.ok(!calls().some(({ tool, args }) => (tool === 'hc' && args[0] === 'run') || (tool === 'herdr-app' && args[1] === 'tab.new')), 'nothing is opened');
  }
});

// new behaviour
test('1159 a stopped job told to carry on with a named choice says it keeps its own model and effort', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const job = jobFixture({ spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)], pages: [leanBoardPage([issue(11, { status: 'In progress' })])], branches: [11] });
  job.addJob('t11', 11, 'claude', 'done', { 'fabraik.stopped': 'context' });
  assert.equal(await job.start(11, { cap: () => 1, jobChoice: { model: 'fable', effort: 'low', runtime: 'claude' } }), 0, job.lines.join('\n'));
  assert.deepEqual(job.lines.filter((line) => line.startsWith('Card 11')), [
    "Card 11's stopped job t11 was told to carry on.",
    'Card 11 keeps the model and effort it started on; a named choice applies only to a job that starts fresh.',
  ]);
});

// new behaviour
test('1159 a model of the other runtime is refused before anything starts', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const project = space('spproject1', 'fabraik', [['tbjob5', 'job 5']], null, root);
  const refuse = async (options, cause) => {
    const job = jobFixture({ root, spaces: [space('spother', 'elsewhere'), project], pages: READY_BOARD() });
    const code = await job.start(5, { git: gitFor(settingsText({ runtimes: ['claude', 'codex'], coordinator: { runtime: 'claude', model: 'sonnet', effort: 'high' } }), [], { root }), ...options });
    assert.equal(code, 1, job.lines.join('\n'));
    assert.ok(job.lines.join('\n').includes(cause), job.lines.join('\n'));
    assert.deepEqual(job.runs(), [], 'no job is launched');
  };
  await refuse({
    checkCodexHooks: async () => ({ status: 'ready', ...CODEX_PREFLIGHT_FIXTURE, executable: codexExecutable, verifyExecutable: () => {} }),
    readCodexBinding: () => null,
    runtimeOverride: 'codex',
    jobChoice: { model: 'fable', effort: 'low', runtime: 'claude' },
  }, 'the model fable runs only a Claude Code job, not this Codex job');
  await refuse({
    runtimeOverride: 'claude',
    jobChoice: { model: 'gpt-6.1-terra', effort: 'high', runtime: 'codex' },
  }, 'the model gpt-6.1-terra runs only a Codex job, not this Claude Code job');
});

// new behaviour
test('1159 a fresh Codex job runs on the named model and effort and labels it', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const pin = pinnedProject(t);
  const choice = { model: 'gpt-6.1-terra', effort: 'xhigh', runtime: 'codex' };
  const fresh = codexJobFixture(false, undefined, pin);
  fresh.launch('t14g', 't90', RUN_AT);
  assert.equal(await fresh.start({ jobChoice: choice }), 0, fresh.job.lines.join('\n'));
  assert.deepEqual(fresh.job.runs(), [codexJobRunArgs('t90', RUN_AT, undefined, codexExecutable, choice, pin)]);
  assert.ok(fresh.job.lines.includes("Card 5's Codex job session fabraik-job-5 is starting in tab job 5, requesting model gpt-6.1-terra at effort xhigh: hc get fabraik-job-5 --json shows it."), fresh.job.lines.join('\n'));
});

// new behaviour
test('1159 a resumed Codex job relaunches on its recorded model and effort, not a named choice', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const pin = pinnedProject(t);
  const recorded = { model: 'gpt-6.1-terra', effort: 'high' };
  const resumed = codexJobFixture(true, undefined, pin);
  Object.assign(resumed.job.details.t10.labels, { 'fabraik.model': recorded.model, 'fabraik.effort': recorded.effort });
  resumed.job.details.t10.argv = nativeArgv(codexJobRunArgs('t90', KEPT_RUN, undefined, 'codex', recorded));
  resumed.launch('t14h', 't90', KEPT_RUN, undefined, { 'fabraik.model': recorded.model, 'fabraik.effort': recorded.effort });
  assert.equal(await resumed.start({ jobChoice: { model: 'gpt-6.2-sol', effort: 'low', runtime: 'codex' } }), 0, resumed.job.lines.join('\n'));
  assert.deepEqual(resumed.job.runs(), [codexJobRunArgs('t90', KEPT_RUN, KEPT_SESSION, codexExecutable, recorded, pin)]);
  assert.ok(resumed.job.calls.some(([kind, address]) => kind === 'rm' && address === 't10'), 'the stopped predecessor is removed');
  assert.ok(resumed.job.lines.includes('Card 5 keeps the model and effort it started on; a named choice applies only to a job that starts fresh.'), resumed.job.lines.join('\n'));
});

// new behaviour: a resumed Codex job's replacement that Herdr shows with no foreground is accepted on its proven native Codex
// process, proven again before its predecessor is removed, and a replacement that already exited is refused. Oracle: the
// injected process proof, which passes or throws.
test('307 resumes a Codex job whose replacement Herdr shows with no foreground on its proven process', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const pin = pinnedProject(t);
  const recorded = { model: 'gpt-6.1-terra', effort: 'high' };
  const resume = async (proof, state) => {
    const resumed = codexJobFixture(true, undefined, pin);
    Object.assign(resumed.job.details.t10.labels, { 'fabraik.model': recorded.model, 'fabraik.effort': recorded.effort });
    resumed.job.details.t10.argv = nativeArgv(codexJobRunArgs('t90', KEPT_RUN, undefined, 'codex', recorded));
    resumed.launch('t14h', 't90', KEPT_RUN, (receipt) => {
      delete resumed.job.details.t14h.foreground;
      if (state !== undefined) {
        Object.assign(resumed.job.details.t14h, { state });
        Object.assign(resumed.job.terminals.find(({ address }) => address === 't14h') ?? {}, { state });
      }
      return receipt;
    }, { 'fabraik.model': recorded.model, 'fabraik.effort': recorded.effort });
    const code = await resumed.start({ proveCodexProcess: proof.prove });
    return { code, job: resumed.job, said: resumed.job.lines.join('\n') };
  };
  const removed = (job) => job.calls.some(([kind, address]) => kind === 'rm' && address === 't10');

  const proven = codexProcessProof();
  const accepted = await resume(proven);
  assert.equal(accepted.code, 0, accepted.said);
  assert.ok(removed(accepted.job), 'the stopped predecessor is removed');
  assert.ok(proven.calls.length >= 2, `the process is proven at the bind and again before the predecessor is removed: ${JSON.stringify(proven.calls)}`);
  for (const call of proven.calls) {
    assert.deepEqual(call, { address: 't14h', thread: KEPT_SESSION, codexHome: CODEX_PREFLIGHT_FIXTURE.codexHome }, JSON.stringify(proven.calls));
  }

  const changed = await resume(codexProcessProof(1));
  assert.equal(changed.code, 1, changed.said);
  assert.ok(!removed(changed.job), 'the predecessor is kept');
  assert.ok(changed.said.includes('lacks its proven native Codex process'), changed.said);

  const exited = await resume(codexProcessProof(), 'finished');
  assert.equal(exited.code, 1, exited.said);
  assert.ok(!removed(exited.job), 'the predecessor is kept');
  assert.ok(exited.said.includes('lacks its expected native Codex launch'), exited.said);
});

// new behaviour
test('307 keeps a Codex predecessor whose replacement\'s proven process changes before the predecessor is removed', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const pin = pinnedProject(t);
  const recorded = { model: 'gpt-6.1-terra', effort: 'high' };
  const resumed = codexJobFixture(true, undefined, pin);
  Object.assign(resumed.job.details.t10.labels, { 'fabraik.model': recorded.model, 'fabraik.effort': recorded.effort });
  resumed.job.details.t10.argv = nativeArgv(codexJobRunArgs('t90', KEPT_RUN, undefined, 'codex', recorded));
  resumed.launch('t14h', 't90', KEPT_RUN, undefined, { 'fabraik.model': recorded.model, 'fabraik.effort': recorded.effort });
  // Every proof of the replacement passes; the re-verifier each returns finds its process changed.
  const proven = [];
  const prove = ({ native }) => {
    proven.push(native?.address);
    return () => { throw new Error('the Codex job process, launch file or thread writer lock changed'); };
  };
  const code = await resumed.start({ proveCodexProcess: prove });
  const said = resumed.job.lines.join('\n');
  assert.ok(proven.includes('t14h'), `the replacement's process was proven: ${JSON.stringify(proven)}`);
  assert.equal(code, 1, said);
  assert.ok(!resumed.job.calls.some(([kind, address]) => kind === 'rm' && address === 't10'), 'the predecessor is kept');
  assert.ok(said.includes("Card 5's Codex replacement t14h could not be confirmed: ")
    && said.includes('the Codex job process, launch file or thread writer lock changed; the previous record t10 was kept.'), said);
});

// new behaviour: a retained Codex job that records no workflow version resumes its own thread and run on the reviewed local main
// and keeps that commit from then on; a replacement bound without a version, or at another reviewed commit, never replaces its
// record. Oracle: the exact launch and the kept or removed record. Recurring cost: one repository and three starts in process.
test('25 a retained version 1 Codex job resumes its thread as version 3 and refuses any other replacement', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, commit: other } = pinnedProject(t);
  const commit = advanceMain(root, 'M2');
  const resume = async (alter) => {
    const { job, launch, start } = codexJobFixture(true, undefined, { root });
    launch('t14h', 't90', KEPT_RUN, (receipt) => alter(receipt, job.details.t14h.labels));
    const code = await start();
    return { code, runs: job.runs(), removed: job.calls.some(([kind, address]) => kind === 'rm' && address === 't10'),
      kept: job.lines.some((line) => line.startsWith("Card 5's Codex replacement t14h could not be confirmed: ") && line.endsWith('; the previous record t10 was kept.')),
      told: job.lines.includes(`Card 5's Codex job had no recorded workflow version and now keeps ${commit}.`), said: job.lines.join('\n') };
  };
  const rows = {
    adopted: await resume((receipt) => receipt),
    unversioned: await resume(({ workflow: _workflow, ...receipt }, labels) => {
      delete labels['fabraik.workflow'];
      return { ...receipt, version: 1 };
    }),
    otherCommit: await resume((receipt, labels) => {
      labels['fabraik.workflow'] = other;
      return { ...receipt, version: 3, workflow: other };
    }),
  };
  const runs = [codexJobRunArgs('t90', KEPT_RUN, KEPT_SESSION, undefined, undefined, { root, commit })];
  assert.deepStrictEqual(Object.fromEntries(Object.entries(rows).map(([row, { said: _said, told, ...seen }]) => [row, row === 'adopted' ? { ...seen, told } : seen])), {
    adopted: { code: 0, runs, removed: true, kept: false, told: true },
    unversioned: { code: 1, runs, removed: false, kept: true },
    otherCommit: { code: 1, runs, removed: false, kept: true },
  }, Object.entries(rows).map(([row, { said }]) => `${row}: ${said}`).join('\n'));
});

// new behaviour: a retained Codex record bound without a workflow version that still carries a claim to one is refused and kept,
// never adopted at local main. The launch mark row is existing behaviour: a launch the record's version never makes is refused.
// Oracle: the launches, the kept or removed record and the printed cause. Recurring cost: one repository and three starts in process.
test('25 a version 1 Codex record that carries a workflow claim is not resumed', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const pin = pinnedProject(t);
  const resume = async (claim) => {
    const { job, launch, start } = codexJobFixture(true, undefined, { root: pin.root });
    claim(job.details.t10);
    launch('t14h', 't90', KEPT_RUN);
    const code = await start();
    return { code, runs: job.runs().length, removed: job.calls.some(([kind, address]) => kind === 'rm' && address === 't10'),
      adopted: job.lines.some((line) => line.includes('had no recorded workflow version')), said: job.lines.join('\n') };
  };
  const rows = {
    unclaimed: await resume(() => {}),
    marked: await resume(({ argv }) => argv.splice(argv.indexOf('FABRAIK_COORDINATED_JOB=1') + 1, 0, pinMark(pin.root, pin.commit))),
    labelled: await resume(({ labels }) => { labels['fabraik.workflow'] = pin.commit; }),
  };
  const refused = { code: 1, runs: 0, removed: false, adopted: false };
  assert.deepStrictEqual(Object.fromEntries(Object.entries(rows).map(([row, { said: _said, ...seen }]) => [row, seen])), {
    unclaimed: { code: 0, runs: 1, removed: true, adopted: true },
    marked: refused,
    labelled: refused,
  }, Object.entries(rows).map(([row, { said }]) => `${row}: ${said}`).join('\n'));
  assert.ok(rows.marked.said.includes('t10'), rows.marked.said);
  assert.ok(rows.labelled.said.includes('t10') && rows.labelled.said.includes('workflow version'), rows.labelled.said);
});

// new behaviour
test('1159 a labelled Codex job whose terminal Herdr restored as a shell resumes on its labels', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const pin = pinnedProject(t);
  const recorded = { model: 'gpt-6.1-terra', effort: 'high' };
  const resumed = codexJobFixture(true, undefined, pin);
  Object.assign(resumed.job.details.t10.labels, { 'fabraik.model': recorded.model, 'fabraik.effort': recorded.effort });
  resumed.job.details.t10.argv = ['/bin/bash'];
  resumed.launch('t14h', 't90', KEPT_RUN, undefined, { 'fabraik.model': recorded.model, 'fabraik.effort': recorded.effort });
  assert.equal(await resumed.start(), 0, resumed.job.lines.join('\n'));
  assert.deepEqual(resumed.job.runs(), [codexJobRunArgs('t90', KEPT_RUN, KEPT_SESSION, codexExecutable, recorded, pin)]);
  assert.ok(resumed.job.calls.some(([kind, address]) => kind === 'rm' && address === 't10'), 'the stopped predecessor is removed');
});

// new behaviour
test('307 refuses to resume a restored Codex shell under another Codex home', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const pin = pinnedProject(t);
  const labelled = '/accounts/a';
  const restored = async (codexHome) => {
    const resumed = codexJobFixture(true, undefined, pin);
    resumed.job.details.t10.labels['fabraik.codexhome'] = labelled;
    resumed.job.details.t10.argv = ['/bin/bash'];
    resumed.launch('t14h', 't90', KEPT_RUN);
    const code = await resumed.start({ checkCodexHooks: async () => ({ status: 'ready', ...CODEX_PREFLIGHT_FIXTURE, codexHome,
      executable: codexExecutable, verifyExecutable: () => {} }) });
    return { code, job: resumed.job, said: resumed.job.lines.join('\n') };
  };

  const other = await restored('/accounts/b');
  assert.equal(other.code, 1, other.said);
  assert.ok(other.said.includes('the Codex job at t10 ran under Codex home /accounts/a, not the selected /accounts/b'), other.said);
  assert.deepEqual(other.job.runs(), [], 'no job is launched');
  assert.ok(!other.job.calls.some(([kind, address]) => kind === 'rm' && address === 't10'), 'the predecessor is kept');

  const same = await restored(labelled);
  assert.equal(same.code, 0, same.said);
  assert.deepEqual(same.job.runs(), [codexJobRunArgs('t90', KEPT_RUN, KEPT_SESSION, undefined, undefined, pin)
    .map((word) => word.replace(CODEX_PREFLIGHT_FIXTURE.codexHome, labelled))], 'the resumed job runs and is labelled under its own home');

  const fresh = codexJobFixture(false, undefined, pin);
  fresh.launch('t14g', 't90', RUN_AT);
  assert.equal(await fresh.start(), 0, fresh.job.lines.join('\n'));
  const [run] = fresh.job.runs();
  assert.equal(run[run.indexOf(`fabraik.codexhome=${CODEX_PREFLIGHT_FIXTURE.codexHome}`) - 1], '--label', run.join(' '));
});

// new behaviour
test('1159 a resumed Codex job given a Claude Code model keeps its own model and effort', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const pin = pinnedProject(t);
  const recorded = { model: 'gpt-6.1-terra', effort: 'high' };
  const resumed = codexJobFixture(true, undefined, pin);
  Object.assign(resumed.job.details.t10.labels, { 'fabraik.model': recorded.model, 'fabraik.effort': recorded.effort });
  resumed.job.details.t10.argv = nativeArgv(codexJobRunArgs('t90', KEPT_RUN, undefined, 'codex', recorded));
  resumed.launch('t14h', 't90', KEPT_RUN, undefined, { 'fabraik.model': recorded.model, 'fabraik.effort': recorded.effort });
  assert.equal(await resumed.start({ jobChoice: { model: 'fable', effort: 'low', runtime: 'claude' } }), 0, resumed.job.lines.join('\n'));
  assert.deepEqual(resumed.job.runs(), [codexJobRunArgs('t90', KEPT_RUN, KEPT_SESSION, codexExecutable, recorded, pin)]);
  assert.ok(resumed.job.lines.includes('Card 5 keeps the model and effort it started on; a named choice applies only to a job that starts fresh.'), resumed.job.lines.join('\n'));
});

// new behaviour
test('307 refuses a Codex replacement that does not carry its Codex home label', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const pin = pinnedProject(t);
  const { codexHome } = CODEX_PREFLIGHT_FIXTURE;
  const resumed = codexJobFixture(true, undefined, pin);
  Object.assign(resumed.job.details.t10.labels, { 'fabraik.codexhome': codexHome, 'fabraik.model': 'gpt-6.1-terra', 'fabraik.effort': 'high' });
  resumed.job.details.t10.argv = nativeArgv(codexJobRunArgs('t90', KEPT_RUN, undefined, 'codex', { model: 'gpt-6.1-terra', effort: 'high' }));
  resumed.launch('t14h', 't90', KEPT_RUN, undefined, { 'fabraik.model': 'gpt-6.1-terra', 'fabraik.effort': 'high', 'fabraik.codexhome': undefined });
  assert.equal(await resumed.start(), 1, resumed.job.lines.join('\n'));
  assert.ok(resumed.job.lines.join('\n').includes(`the replacement at t14h does not carry the fabraik.codexhome label ${codexHome}`), resumed.job.lines.join('\n'));
  assert.ok(!resumed.job.calls.some(([kind, address]) => kind === 'rm' && address === 't10'), 'the predecessor is kept');
});

// new behaviour
test('307 a coordinator start refuses a card whose live Codex job Herdr shows with no foreground', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // A labelled Codex job on its launch form, which Herdr cannot dump a foreground for, still runs its card.
  const codex = jobFixture({ spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)], pages: READY_BOARD() });
  codex.addJob('t71', 5, 'codex', 'working', { 'fabraik.runtime': 'codex' });
  codex.details.t71.argv = nativeArgv(codexJobRunArgs('t0', RUN_AT, undefined, codexExecutable));
  delete codex.details.t71.foreground;
  assert.equal(await codex.start(5), 1, codex.lines.join('\n'));
  assert.match(codex.lines.join('\n'), /^Card 5 not started: .*\bt71\b.* is still running a program for it/);
  assert.deepEqual(codex.calls.filter(([kind]) => ['kill', 'run'].includes(kind)), [], 'a refused start kills and runs nothing');

  // Any other job Herdr shows with no foreground is refused by name.
  const hand = jobFixture({ spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)], pages: READY_BOARD() });
  hand.addJob('t70', 5, 'claude');
  delete hand.details.t70.foreground;
  assert.equal(await hand.start(5), 1, hand.lines.join('\n'));
  assert.deepEqual(hand.calls.filter(([kind]) => ['kill', 'run'].includes(kind)), [], 'a refused start kills and runs nothing');
  assert.equal(hand.lines.at(-1),
    'Card 5 not started: terminal t70 is live but Herdr does not show its process; hc get t70 --json shows its record');
});

// new behaviour
test('307 a coordinator start reads a labelled Codex job with a malformed foreground as unreadable', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Only an omitted or null foreground is Herdr's no-foreground record; any other value that is no foreground is malformed.
  for (const [label, foreground, refusal] of /** @type {[string, unknown, RegExp][]} */ ([
    ['false', false, /^Card 5 not started: .*\bt71\b.*unreadable reply/],
    ['0', 0, /^Card 5 not started: .*\bt71\b.*unreadable reply/],
    ['an empty string', '', /^Card 5 not started: .*\bt71\b.*unreadable reply/],
    ['null', null, /^Card 5 not started: .*\bt71\b.* is still running a program for it/],
  ])) {
    const codex = jobFixture({ spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)], pages: READY_BOARD() });
    codex.addJob('t71', 5, 'codex', 'working', { 'fabraik.runtime': 'codex' });
    codex.details.t71.argv = nativeArgv(codexJobRunArgs('t0', RUN_AT, undefined, codexExecutable));
    codex.details.t71.foreground = foreground;
    const code = await codex.start(5);
    const said = `${label}: ${codex.lines.join('\n')}`;
    assert.equal(code, 1, said);
    assert.match(codex.lines.join('\n'), refusal, said);
    assert.deepEqual(codex.calls.filter(([kind]) => ['kill', 'run'].includes(kind)), [], `${label}: a refused start kills and runs nothing`);
  }
});

// new behaviour
test('1159 a Codex replacement without its predecessor\'s model and effort labels is refused and the predecessor kept', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const pin = pinnedProject(t);
  const resumed = codexJobFixture(true, undefined, pin);
  Object.assign(resumed.job.details.t10.labels, { 'fabraik.model': 'gpt-6.1-terra', 'fabraik.effort': 'high' });
  resumed.job.details.t10.argv = nativeArgv(codexJobRunArgs('t90', KEPT_RUN, undefined, 'codex', { model: 'gpt-6.1-terra', effort: 'high' }));
  resumed.launch('t14h', 't90', KEPT_RUN);
  assert.equal(await resumed.start(), 1, resumed.job.lines.join('\n'));
  const said = resumed.job.lines.join('\n');
  assert.ok(said.includes('could not be confirmed') && said.includes("does not carry its predecessor's fabraik.model and fabraik.effort labels"), said);
  assert.ok(!resumed.job.calls.some(([kind, address]) => kind === 'rm' && address === 't10'), 'the predecessor is kept');
});

// new behaviour
test('1159 a Codex replacement whose effort label differs from its predecessor\'s is refused and the predecessor kept', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const pin = pinnedProject(t);
  const resumed = codexJobFixture(true, undefined, pin);
  Object.assign(resumed.job.details.t10.labels, { 'fabraik.model': 'gpt-6.1-terra', 'fabraik.effort': 'high' });
  resumed.job.details.t10.argv = nativeArgv(codexJobRunArgs('t90', KEPT_RUN, undefined, 'codex', { model: 'gpt-6.1-terra', effort: 'high' }));
  resumed.launch('t14h', 't90', KEPT_RUN, undefined, { 'fabraik.model': 'gpt-6.1-terra', 'fabraik.effort': 'low' });
  assert.equal(await resumed.start(), 1, resumed.job.lines.join('\n'));
  const said = resumed.job.lines.join('\n');
  assert.ok(said.includes('could not be confirmed') && said.includes("does not carry its predecessor's fabraik.model and fabraik.effort labels"), said);
  assert.ok(!resumed.job.calls.some(([kind, address]) => kind === 'rm' && address === 't10'), 'the predecessor is kept');
});

// new behaviour
test('1159 a Codex resume whose labels are not a Codex model and effort is refused and its record kept', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  for (const labels of [
    { 'fabraik.model': 'fable', 'fabraik.effort': 'high' },
    { 'fabraik.model': 'gpt-6.1-terra' },
    { 'fabraik.model': 'gpt-6.1-terra', 'fabraik.effort': 'extreme' },
  ]) {
    const refused = codexJobFixture(true);
    Object.assign(refused.job.details.t10.labels, labels);
    refused.launch('t14h', 't90', KEPT_RUN);
    const label = JSON.stringify(labels);
    assert.equal(await refused.start(), 1, `${label}: ${refused.job.lines.join('\n')}`);
    const cause = 'fabraik.effort' in labels ? `its fabraik.model and fabraik.effort labels ${labels['fabraik.model']} and ${labels['fabraik.effort']} are not a Codex model and effort; its record was kept`
      : 'its record carries fabraik.model but no fabraik.effort; its record was kept';
    assert.ok(refused.job.lines.join('\n').includes(cause), `${label}: ${refused.job.lines.join('\n')}`);
    assert.deepEqual(refused.job.runs(), [], label);
    assert.deepEqual(refused.job.calls.filter(([kind]) => ['kill', 'rm'].includes(kind)), [], label);
  }
});

// new behaviour
test('1159 a Codex resume whose labels disagree with its own launch arguments is refused and its record kept', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const labelled = { 'fabraik.model': 'gpt-6.1-terra', 'fabraik.effort': 'high' };
  const launched = { model: 'gpt-6.1-terra', effort: 'medium' };
  for (const { labels, argv, cause } of [
    { labels: labelled, argv: launched,
      cause: 'its fabraik.model and fabraik.effort labels gpt-6.1-terra and high disagree with its launch arguments gpt-6.1-terra and medium; its record was kept' },
    { labels: {}, argv: launched,
      cause: 'its launch arguments carry gpt-6.1-terra and medium but its record has no fabraik.model and fabraik.effort labels; its record was kept' },
    { labels: labelled, argv: undefined,
      cause: 'its fabraik.model and fabraik.effort labels gpt-6.1-terra and high disagree with its launch arguments, which carry none; its record was kept' },
  ]) {
    const refused = codexJobFixture(true);
    Object.assign(refused.job.details.t10.labels, labels);
    refused.job.details.t10.argv = nativeArgv(codexJobRunArgs('t90', KEPT_RUN, undefined, 'codex', argv));
    refused.launch('t14h', 't90', KEPT_RUN);
    assert.equal(await refused.start(), 1, `${cause}: ${refused.job.lines.join('\n')}`);
    assert.ok(refused.job.lines.join('\n').includes(cause), `${cause}: ${refused.job.lines.join('\n')}`);
    assert.deepEqual(refused.job.runs(), [], cause);
    assert.deepEqual(refused.job.calls.filter(([kind]) => ['kill', 'rm'].includes(kind)), [], cause);
  }
});

// new behaviour
test('1159 a Codex record whose launch sets its model twice is refused and kept', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const refused = codexJobFixture(true);
  Object.assign(refused.job.details.t10.labels, { 'fabraik.model': 'gpt-6.1-terra', 'fabraik.effort': 'high' });
  const argv = nativeArgv(codexJobRunArgs('t90', KEPT_RUN, undefined, 'codex', { model: 'gpt-6.1-terra', effort: 'high' }));
  argv.splice(argv.indexOf('--'), 0, '-m', 'gpt-6.2-sol');
  refused.job.details.t10.argv = argv;
  refused.launch('t14h', 't90', KEPT_RUN, undefined, { 'fabraik.model': 'gpt-6.1-terra', 'fabraik.effort': 'high' });
  const cause = ', not the one -m <model> -c model_reasoning_effort=<effort> a start writes; its record was kept';
  assert.equal(await refused.start(), 1, refused.job.lines.join('\n'));
  assert.ok(refused.job.lines.join('\n').includes(cause), refused.job.lines.join('\n'));
  assert.deepEqual(refused.job.runs(), [], cause);
  assert.deepEqual(refused.job.calls.filter(([kind]) => ['kill', 'rm'].includes(kind)), [], cause);
});

// new behaviour
test('1159 a Codex record whose launch carries its effort without -c is refused and kept', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const refused = codexJobFixture(true);
  Object.assign(refused.job.details.t10.labels, { 'fabraik.model': 'gpt-6.1-terra', 'fabraik.effort': 'high' });
  const argv = nativeArgv(codexJobRunArgs('t90', KEPT_RUN, undefined, 'codex', { model: 'gpt-6.1-terra', effort: 'high' }));
  argv.splice(argv.indexOf('model_reasoning_effort=high') - 1, 1);
  refused.job.details.t10.argv = argv;
  refused.launch('t14h', 't90', KEPT_RUN, undefined, { 'fabraik.model': 'gpt-6.1-terra', 'fabraik.effort': 'high' });
  const cause = ', not the one -m <model> -c model_reasoning_effort=<effort> a start writes; its record was kept';
  assert.equal(await refused.start(), 1, refused.job.lines.join('\n'));
  assert.ok(refused.job.lines.join('\n').includes(cause), refused.job.lines.join('\n'));
  assert.deepEqual(refused.job.runs(), [], cause);
  assert.deepEqual(refused.job.calls.filter(([kind]) => ['kill', 'rm'].includes(kind)), [], cause);
});

// new behaviour
test('1159 a Codex record whose launch carries -m without a model is refused and kept', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const refused = codexJobFixture(true);
  const argv = nativeArgv(codexJobRunArgs('t90', KEPT_RUN, undefined, 'codex'));
  argv.splice(argv.indexOf('--'), 0, '-m');
  refused.job.details.t10.argv = argv;
  refused.launch('t14h', 't90', KEPT_RUN);
  const cause = 'its launch arguments carry -m, not the one -m <model> -c model_reasoning_effort=<effort> a start writes; its record was kept';
  assert.equal(await refused.start(), 1, refused.job.lines.join('\n'));
  assert.ok(refused.job.lines.join('\n').includes(cause), refused.job.lines.join('\n'));
  assert.deepEqual(refused.job.runs(), [], cause);
  assert.deepEqual(refused.job.calls.filter(([kind]) => ['kill', 'rm'].includes(kind)), [], cause);
});

// new behaviour
test('1159 a Codex record whose launch sets its effort again in another form is refused and kept', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const refused = codexJobFixture(true);
  Object.assign(refused.job.details.t10.labels, { 'fabraik.model': 'gpt-6.1-terra', 'fabraik.effort': 'high' });
  const argv = nativeArgv(codexJobRunArgs('t90', KEPT_RUN, undefined, 'codex', { model: 'gpt-6.1-terra', effort: 'high' }));
  argv.splice(argv.indexOf('--'), 0, '--config=model_reasoning_effort=low');
  refused.job.details.t10.argv = argv;
  refused.launch('t14h', 't90', KEPT_RUN, undefined, { 'fabraik.model': 'gpt-6.1-terra', 'fabraik.effort': 'high' });
  const cause = 'its launch arguments carry -m gpt-6.1-terra -c model_reasoning_effort=high --config=model_reasoning_effort=low, not the one -m <model> -c model_reasoning_effort=<effort> a start writes; its record was kept';
  assert.equal(await refused.start(), 1, refused.job.lines.join('\n'));
  assert.ok(refused.job.lines.join('\n').includes(cause), refused.job.lines.join('\n'));
  assert.deepEqual(refused.job.runs(), [], cause);
  assert.deepEqual(refused.job.calls.filter(([kind]) => ['kill', 'rm'].includes(kind)), [], cause);
});

// new behaviour
test('1159 a Codex record whose launch resumes something other than its bound thread is refused and kept', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const refused = codexJobFixture(true);
  const argv = nativeArgv(codexJobRunArgs('t90', KEPT_RUN, undefined, 'codex'));
  argv.splice(argv.indexOf('--'), 0, 'resume', SESSION);
  refused.job.details.t10.argv = argv;
  refused.launch('t14h', 't90', KEPT_RUN);
  const cause = `its launch arguments carry resume ${SESSION}, not the one -m <model> -c model_reasoning_effort=<effort> a start writes; its record was kept`;
  assert.equal(await refused.start(), 1, refused.job.lines.join('\n'));
  assert.ok(refused.job.lines.join('\n').includes(cause), refused.job.lines.join('\n'));
  assert.deepEqual(refused.job.runs(), [], cause);
  assert.deepEqual(refused.job.calls.filter(([kind]) => ['kill', 'rm'].includes(kind)), [], cause);
});

// new behaviour
test('1159 a fresh start naming only a model runs on that model\'s runtime', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  /** @type {[string, { model: string, effort: string, runtime: 'claude' | 'codex' }, string][]} */
  const cases = [
    ['claude', { model: 'gpt-6.1-terra', effort: 'high', runtime: 'codex' }, codexExecutable],
    ['codex', { model: 'fable', effort: 'medium', runtime: 'claude' }, 'claude'],
  ];
  for (const [parentRuntime, choice, executable] of cases) {
    const job = jobFixture({ root, spaces: [space('spother', 'elsewhere'), space('spproject1', 'fabraik', [['tbjob5', 'job 5']], null, root)], pages: READY_BOARD() });
    if (parentRuntime === 'codex') job.details.t0 = { ...codex, status: { app: 'codex', state: 'working' }, address: 't0', cwd: root };
    const git = gitFor(settingsText({ runtimes: ['claude', 'codex'], coordinator: { runtime: parentRuntime, model: 'sonnet', effort: 'high' } }), [], { root });
    const code = await job.start(5, { git, jobChoice: choice, checkCodexHooks: async () => ({ status: 'ready', ...CODEX_PREFLIGHT_FIXTURE, executable: codexExecutable, verifyExecutable: () => {} }), readCodexBinding: () => null });
    assert.equal(code, 0, `${choice.model}: ${job.lines.join('\n')}`);
    const [run] = job.runs();
    assert.ok(run, `${choice.model}: a job launched`);
    const command = nativeArgv(run);
    assert.equal(command.slice(1).find((word) => !/^\w+=/.test(word)), executable, `${choice.model}: ${run.join(' ')}`);
    const labels = run.filter((_, i) => run[i - 1] === '--label');
    assert.ok(labels.includes(`fabraik.model=${choice.model}`) && labels.includes(`fabraik.effort=${choice.effort}`), `${choice.model}: ${labels.join(' ')}`);
    if (choice.runtime === 'codex') {
      assert.ok(command.join(' ').includes(`-m ${choice.model} -c model_reasoning_effort=${choice.effort}`), command.join(' '));
    } else {
      assert.ok(command.includes(`ANTHROPIC_MODEL=${choice.model}`) && command.includes(`CLAUDE_CODE_EFFORT_LEVEL=${choice.effort}`), command.join(' '));
    }
  }
});

// new behaviour
test('1159 a legacy resume with no recoverable model and effort says it resumes on the settings', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const root = fabraikRepository(t);
  const main = pinGit(root, 'rev-parse', 'refs/heads/main');
  const job = resumeFixture(root);
  addKept(job, 't11', 5, 'live', keptLabels(5));
  launchesReplacement(job, 't20', workflowLabels(main));
  assert.equal(await job.start(5, { cap: () => 1, ...resumeOptions('file') }), 0, job.lines.join('\n'));
  const said = job.lines.join('\n');
  assert.ok(said.includes('Card 5 started before its model and effort were recorded, so it resumes on sonnet at effort high.'), said);
});

// new behaviour
test('1159 a resumed Codex job with no recorded model and effort given a named choice says Codex chooses them', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const pin = pinnedProject(t);
  const resumed = codexJobFixture(true, undefined, pin);
  resumed.launch('t14h', 't90', KEPT_RUN);
  assert.equal(await resumed.start({ jobChoice: { model: 'gpt-6.2-sol', effort: 'low', runtime: 'codex' } }), 0, resumed.job.lines.join('\n'));
  assert.deepEqual(resumed.job.runs(), [codexJobRunArgs('t90', KEPT_RUN, KEPT_SESSION, codexExecutable, undefined, pin)]);
  const said = resumed.job.lines.join('\n');
  assert.ok(said.includes("Card 5's Codex job has no recorded model and effort, so Codex chooses them as it resumes; a named choice applies only to a job that starts fresh."), said);
  assert.ok(!said.includes('keeps the model and effort it started on'), said);
});

test('coordinator command refuses a start whose coordinator setting cannot be read, names the fault and opens nothing', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { calls, run } = wireFixture(t, { listing: (name, folder) => ({ spaces: [space('spproject1', name, [['tb1', '1']], null, folder)] }),
    text: settingsText({ coordinator: { model: 'sonnet', effort: 'extreme' } }) });
  const refused = run(['start', '5', '--login', 'owner'], { HC_TERMINAL_ID: 't0' });
  assert.equal(refused.status, 1, refused.stdout + refused.stderr);
  assert.match(refused.stdout, /Card 5 not started: .*coordinator\.effort/);
  assert.ok(!calls().some(({ tool, args }) => (tool === 'hc' && args[0] === 'run') || (tool === 'herdr-app' && args[1] === 'tab.new')), 'nothing is opened');
});

test('coordinator command refuses a job whose session cannot be resumed and starts nothing', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Card 5's resume failed (S1, v); its record keeps good labels, but the fixture's home holds no transcript of its session.
  const { entry, record } = keptTerminal('t11', 5, 'finished');
  const { calls, run } = wireFixture(t, { ...CARD_5_UNDERWAY,
    hc: { ...WIRE_COORDINATOR_GET, ls: JSON.stringify({ hidden_finished: 0, machines: [], terminals: [entry] }), get: JSON.stringify(record), run: JSON.stringify({ address: 't20' }) } });
  const refused = run(['start', '5', '--login', 'owner'], { HC_TERMINAL_ID: 't0' });
  assert.equal(refused.status, 1, refused.stdout + refused.stderr);
  const [, cause] = refused.stdout.trim().match(unresumable(5, KEPT_SESSION, 't11')) ?? [];
  assert.ok(cause, `the refusal line: ${refused.stdout}`);
  assert.match(cause, /transcript/i);
  assert.deepEqual(calls().filter(({ tool, args }) => tool === 'hc' && ['kill', 'run', 'rm'].includes(args[0])), [], 'nothing is ended, launched or removed');
});

test('coordinator command resumes a session whose transcript is a regular file and refuses one that is a symbolic link', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // The real transcript lookup reads {CLAUDE_CONFIG_DIR}/projects/*/{session}.jsonl; the fixture's recovered record holds only a shell.
  /** @type {[string, boolean, boolean][]} */
  const transcripts = [['a regular file', false, true], ['a symbolic link', true, false]];
  for (const [label, link, resumed] of transcripts) {
    const { entry, record } = keptTerminal('t11', 5, 'live');
    const { calls, run } = wireFixture(t, { ...CARD_5_UNDERWAY,
      // Its replacement t20 carries the record's labels and local main as its workflow version.
      hc: (main) => ({ ...WIRE_COORDINATOR_GET, ls: JSON.stringify({ hidden_finished: 0, machines: [], terminals: [entry] }), get: JSON.stringify(record),
        'get:t20:--json': JSON.stringify({ ...record, address: 't20', labels: workflowLabels(main) }), run: JSON.stringify({ address: 't20' }) }) });
    const config = mkdtempSync(join(tmpdir(), 'coordinator-config-'));
    t.after(() => rmSync(config, { recursive: true, force: true }));
    const project = join(config, 'projects', 'any-project');
    mkdirSync(project, { recursive: true });
    const transcript = join(project, `${KEPT_SESSION}.jsonl`);
    if (link) {
      writeFileSync(join(config, 'elsewhere.jsonl'), '{}\n');
      symlinkSync(join(config, 'elsewhere.jsonl'), transcript);
    } else {
      writeFileSync(transcript, '{}\n');
    }
    const started = run(['start', '5', '--login', 'owner'], { HC_TERMINAL_ID: 't0', CLAUDE_CONFIG_DIR: config });
    const runs = calls().filter(({ tool, args }) => tool === 'hc' && args[0] === 'run');
    if (resumed) {
      assert.equal(started.status, 0, `${label}: ${started.stdout}${started.stderr}`);
      assert.equal(runs.length, 1, label);
      assert.equal(runs[0].args[runs[0].args.indexOf('--resume') + 1], KEPT_SESSION, `${label} resumes the recorded session`);
      assert.match(started.stdout, /is resuming session/, label);
    } else {
      assert.equal(started.status, 1, `${label}: ${started.stdout}${started.stderr}`);
      const [, cause] = started.stdout.trim().match(unresumable(5, KEPT_SESSION, 't11')) ?? [];
      assert.ok(cause, `${label} prints the refusal line: ${started.stdout}`);
      assert.match(cause, /symbolic link/i, `${label} names its cause`);
      assert.deepEqual(runs, [], `${label} launches nothing`);
    }
  }
});

test('the resume skill names the job prompt the coordinator sends', () => {
  const skill = readFileSync(join(SCRIPTS, '..', '.agents', 'skills', 'resume', 'SKILL.md'), 'utf8');
  assert.ok(skill.includes(`\`${jobPrompt('<N>')}\``), `SKILL.md names the job prompt ${jobPrompt('<N>')} in backticks`);
  const homePrompt = coordinatorModule.homeJobPrompt('<N>', '<name>');
  assert.ok(skill.includes(`\`${homePrompt}\``), `SKILL.md names the Home job prompt ${homePrompt} in backticks`);
});

// new behaviour: Windows has no /usr/bin/env, so the job tab runs the coordinator command's launch-job with the same marks and claude arguments
test('on Windows a job starts in a tab that runs the launch-job command with the job marks', async (t) => {
  const root = fabraikRepository(t);
  const project = withCoordinator(space('spproject1', 'fabraik', [['tb1', '1']], null, `${root.toUpperCase()}/`));
  const job = jobFixture({ root, spaces: [project], pages: READY_BOARD() });
  job.details.t0 = { ...WINDOWS_RUNNING, address: 't0' };
  assert.equal(await job.start(5, { platform: 'win32' }), 0, job.lines.join('\n'));
  // Git prints the profile's long name where the temporary folder may hold its 8.3 short one, and the pinned root is built from git's.
  const common = pinGit(root, 'rev-parse', '--path-format=absolute', '--git-common-dir');
  const pin = join(common, 'fabraik-workflow', pinGit(root, 'rev-parse', 'refs/heads/main'));
  const linux = jobRunArgs('fabraik-job-5', 5, 'tb-job-5', root).map((word) => word.startsWith('FABRAIK_WORKFLOW_ROOT=')
    ? `FABRAIK_WORKFLOW_ROOT=${pin}` : word);
  const env = linux.indexOf('/usr/bin/env');
  assert.deepEqual(job.runs(), [[...linux.slice(0, env), process.execPath, win32.join(pin, 'scripts', 'coordinator.mjs'), 'launch-job', ...linux.slice(env + 1)]]);
  assert.equal(job.helpPanes.size, 0);
});

// new behaviour: the Windows job tab runs the coordinator of the job's pinned workflow version, never the root's live copy
test("on Windows a pinned job's launcher runs the pinned coordinator", async (t) => {
  const root = fabraikRepository(t);
  const project = withCoordinator(space('spproject1', 'fabraik', [['tb1', '1']], null, `${root.toUpperCase()}/`));
  const job = jobFixture({ root, spaces: [project], pages: READY_BOARD() });
  job.details.t0 = { ...WINDOWS_RUNNING, address: 't0' };
  assert.equal(await job.start(5, { platform: 'win32' }), 0, job.lines.join('\n'));
  const common = pinGit(root, 'rev-parse', '--path-format=absolute', '--git-common-dir');
  const pin = join(common, 'fabraik-workflow', pinGit(root, 'rev-parse', 'refs/heads/main'));
  const launched = job.runs().map((run) => ({ script: run[run.indexOf('--json') + 3] }));
  assert.deepStrictEqual(launched, [{ script: win32.join(pin, 'scripts', 'coordinator.mjs') }], JSON.stringify(job.runs()));
});

test('the launch-job command starts claude with the job marks in its environment', { skip: process.platform === 'win32' && 'the fake claude is a POSIX shell script' }, (t) => {
  const bin = mkdtempSync(join(tmpdir(), 'launch-job-'));
  t.after(() => rmSync(bin, { recursive: true, force: true }));
  writeFileSync(join(bin, 'claude'), '#!/bin/sh\necho "A=$A B=$B"\necho "args=$*"\nexit 7\n');
  chmodSync(join(bin, 'claude'), 0o755);
  const run = spawnSync(process.execPath, [COMMAND, 'launch-job', 'A=1', 'B=2', 'claude', '--x', 'y'], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` } });
  assert.equal(run.stdout, 'A=1 B=2\nargs=--x y\n', run.stderr);
  assert.equal(run.status, 7);
});
