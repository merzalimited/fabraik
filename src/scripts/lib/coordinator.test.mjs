// coordinator.test.mjs: the coordinator command's root follow, wake and relay of job questions, Windows launcher and unfinished-job reads,
// Antigravity and Codex coordinator launches, and the cap lock and short-name cases the workflows select by title.
// Fixtures shared with the other coordinator test files are in coordinator-fixtures.mjs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chmodSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync,
  writeFileSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { basename, dirname, join, win32 } from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import { main as settingsCommand } from '../settings.mjs';
import { leanBoardPage } from './board-fixtures.mjs';
import { followMain, openCoordinator, relayToCoordinator, wakeCoordinator, windowsSettlementPath } from './coordinator.mjs';
import { coordinatorTerminals } from './herdr-roster.mjs';
import { aclGrantsOthers, capLock, lockLeadFile, lockMachineCap } from './cap-lock.mjs';
import { readCap } from './settings-state.mjs';
import { gitEnvironment } from './factory-sync.mjs';
import { repairWorkflowSnapshot, verifyWorkflowSnapshot } from './workflow-pin.mjs';
import { shortAlias } from './board-toolkit-copy.mjs';
import { OFF_LINUX, settingsText, gitFor, ROOT, space, withCoordinator, SESSION, RUN_AT, KEPT_SESSION, keptLabels, keptTerminal, pinGit,
  LANE_CONTRACT, writable, pinnedRoot, pinMark, BOUND_CAPABILITIES, liveRecord, agyRecord, CAP_LOCK_URL, wireFixture, ENROLLED_OWNER,
  codexProcessProof, CAPTURED_RECORDS, capturedName, prompt, argvFor, herdrAppFor, flagsOf, hcFor, opened, issue, jobFixture, READY_BOARD,
  jobRunArgs, fabraikRepository, addKept, launchesReplacement, unresumable, resumeFixture, resumeOptions, workflowRepository, advanceMain,
  retainedArgv, workflowLabels, addRetained, pinnedFixture, ROOT_ADVANCED, assertRootFollowReport, settledJobFollow, coordinatorListing, listed,
  newTabs, WINDOWS_ROOT, WINDOWS_NODE, WINDOWS_RUNNING, WINDOWS_RESTORED, launched, NODE_REPL, NODE_REPL_PID, CODE_MODE_HOST_PID, lockFolder, enrolledRepository, enrolledHome, homeJobFixture } from './coordinator-fixtures.mjs';

// A real repository standing for the root checkout a coordinator starts jobs from, so version selection, the snapshot
// store and drift run on git itself. It holds the shared contracts drift compares, and its main and origin/main start at
// one commit; git, never the coordinator, says which commit each ref names.
// The root write: the fast-forward that runs without hooks or automatic housekeeping and never overwrites an ignored file.
const isFastForward = (args) => isDeepStrictEqual(args.slice(0, 7),
  ['-c', 'core.hooksPath=', '-c', 'gc.auto=0', 'merge', '--ff-only', '--no-overwrite-ignore']);

// The workflow root marks between /usr/bin/env and claude, and the fabraik.workflow labels, of one `hc run`.
function launchedPin(run) {
  const command = run.slice(run.indexOf('--json') + 2);
  return { marks: command.slice(0, command.indexOf('claude')).filter((word) => word.startsWith('FABRAIK_WORKFLOW_ROOT=')),
    labels: run.filter((word, i) => run[i - 1] === '--label' && word.startsWith('fabraik.workflow=')) };
}

const launchedUnder = (root, commit) => ({ marks: [pinMark(root, commit)], labels: [`fabraik.workflow=${commit}`] });

const endsLaunchesOrRemoves = (job) => job.calls.filter(([kind]) => ['kill', 'run', 'rm'].includes(kind));

// Everything a start told the coordinator or the job: its printed lines, the launched prompts and any text sent.
const toldOf = (job) => [...job.lines, ...job.runs().map((run) => run.at(-1)),
  ...job.calls.filter(([kind]) => kind === 'send').map((args) => args.slice(2).join(' '))].join('\n');

test('coordinator keeps the root while a project job runs and catches up when idle', async (t) => {
  const root = workflowRepository(t);
  pinGit(root, 'config', 'core.autocrlf', 'false');
  const notes = join(root, 'notes.txt');
  const workflowPin = join(root, 'scripts', 'lib', 'workflow-pin.mjs');
  const localOid = pinGit(root, 'rev-parse', 'refs/heads/main');
  const fetchedOid = advanceMain(root, 'M2');
  const fetchedNotes = readFileSync(notes);
  pinGit(root, 'reset', '--hard', localOid);
  const otherRoot = dirname(root);
  const job = jobFixture({ root, spaces: [
    space('spproject1', basename(root), [], null, root),
    space('spother', 'Other project', [], null, otherRoot),
  ], pages: [] });
  const posix = process.platform !== 'win32';
  const pidFor = (address) => 1000 + 2 * Number(address.slice(1));
  const nativeRoots = new Map();
  const holderPid = 80;
  const callerPid = 101;
  const socket = '/tmp/fixture-herdr.sock';
  const created = Date.parse('2026-11-27T10:00:00Z');
  if (posix) {
    job.details.t1 = { ...job.details.t0, address: 't1', pid: pidFor('t1'), created_ms: created };
    job.coordinatorAddresses = ['t1'];
    job.terminals.push({ address: 't1', cwd: root, state: 'live' });
  }
  /** @param {string} address @param {string} cwd @param {string[]} [terminalArgv] @param {string} [executable] */
  const setNative = (address, cwd, terminalArgv, executable) => {
    const pid = pidFor(address);
    const foregroundPid = terminalArgv ? pid : pid + 1;
    nativeRoots.set(pid, { address, cwd, foregroundPid, terminalArgv, executable });
  };
  if (posix) setNative('t1', root, ['/bin/bash', '-i'], '/bin/bash');
  const processes = () => [
    { pid: holderPid, parent: 1, group: holderPid, fg: -1, tty: '?', session: holderPid, device: 0, tick: 100, time: '09:59:59' },
    { pid: callerPid, parent: pidFor('t1'), group: callerPid, fg: -1, tty: '?', session: callerPid, device: 0, tick: 300, time: '10:00:01' },
    ...[...nativeRoots].flatMap(([pid, { foregroundPid }]) => {
      const terminal = { pid, parent: holderPid, group: pid, fg: foregroundPid, tty: `pts/${pid}`,
        session: pid, device: 34816 + pid, tick: 200, time: '10:00:00' };
      return foregroundPid === pid ? [terminal] : [terminal, { ...terminal, pid: foregroundPid, parent: pid,
        group: foregroundPid, tick: 300, time: '10:00:01' }];
    }),
  ];
  const manualProcessOps = {
    socket, callerPid,
    run(tool, argv) {
      if (tool !== 'ps') throw new Error('unexpected native process tool');
      const fields = 'pid= ppid= pgid= tpgid= tty= lstart=';
      const global = argv.join(' ') === '-ww -A -o pid= -o ppid= -o pgid= -o tpgid= -o tty= -o lstart=';
      const scoped = argv[0] === '-ww' && argv[1] === '-p' && argv.filter((_, index) => index > 3 && index % 2 === 0).join(' ') === fields;
      if (!global && !scoped) throw new Error('unexpected native process arguments');
      const requested = new Set(scoped ? argv[2].split(',').map(Number) : []);
      const stdout = processes().filter(({ pid }) => global || requested.has(pid)).map(({ pid, parent, group, fg, tty, time }) =>
        `${pid} ${parent} ${group} ${fg} ${tty} Fri Nov 27 ${time} 2026\n`).join('');
      return { status: 0, stdout, stderr: '' };
    },
    openProcess(pid) {
      if (!processes().some((entry) => entry.pid === pid)) throw new Error('unexpected native process');
      return {
        readFile(field) {
          const row = processes().find((entry) => entry.pid === pid);
          if (!row) throw new Error('native identity disappeared');
          if (field === 'stat') {
            const stat = ['S', row.parent, row.group, row.session, row.device, row.fg, ...Array(13).fill(0), row.tick];
            return Buffer.from(`${pid} (command) ${stat.join(' ')}\n`);
          }
          const terminal = nativeRoots.get(pid);
          if (field === 'environ' && terminal) return Buffer.from(`HC_TERMINAL_ID=${terminal.address}\0HC_TERMINAL_SOCKET=${socket}\0`);
          if (field === 'cmdline' && terminal?.terminalArgv) return Buffer.from(`${terminal.terminalArgv.join('\0')}\0`);
          throw new Error('unexpected scoped process file read');
        },
        readLink(field) {
          const terminal = [...nativeRoots.values()].find(({ foregroundPid }) => foregroundPid === pid);
          if (field === 'cwd' && terminal) return terminal.cwd;
          if (field === 'exe' && terminal?.executable) return terminal.executable;
          throw new Error('unexpected scoped process link');
        },
        close() {},
      };
    },
  };
  const accountHome = win32.normalize(otherRoot);
  const interpreter = win32.join(accountHome, '.local', 'share', 'fabraik', 'root-observer', 'Scripts', 'python.exe');
  const windowsProcessOps = {
    accountHome: () => accountHome,
    resolveWindowsPath(path, kind) {
      if (kind === 'directory') return win32.normalize(realpathSync.native(path));
      assert.equal(win32.normalize(path), interpreter);
      return interpreter;
    },
    /** @param {string} tool @param {string[]} argv @param {string} [input] */
    run(tool, argv, input) {
      assert.equal(tool, interpreter);
      assert.deepEqual(argv.slice(0, 4), ['-I', '-B', '-S', '-c']);
      assert.equal(argv.length, 5);
      assert.ok(argv[4].trim());
      assert.ok(typeof input === 'string');
      const { holders, terminals } = JSON.parse(input);
      assert.deepEqual(holders, [holderPid]);
      const before = [];
      const roots = [];
      const directories = [];
      for (const { address, pid } of terminals) {
        const nativeRoot = nativeRoots.get(pid);
        assert.ok(nativeRoot?.address === address, 'unexpected native terminal root');
        const image = nativeRoot.executable ? win32.basename(nativeRoot.executable) : 'node.exe';
        const idle = image === 'powershell.exe';
        before.push({ rootPid: pid, pid, ppid: holderPid, birth: 200, image });
        roots.push({ pid, creatorPid: holderPid, creatorBirth: 100, verified: true, idle });
        if (!idle) directories.push({ pid, path: win32.normalize(nativeRoot.cwd) });
      }
      return { status: 0, stdout: JSON.stringify({ before, after: before, roots, directories, launches: [] }), stderr: '' };
    },
  };
  const hc = async (args) => args.join(' ') === 'server status --json'
    ? { code: 0, stdout: JSON.stringify({ holders: [{ pid: holderPid, instance: 'fixture-holder', current: true }] }), stderr: '' }
    : job.hc(args);
  const addLive = (address, cwd, labels = {}, state = 'working') => {
    job.terminals.push({ address, cwd, state: 'live' });
    const pid = pidFor(address);
    const record = liveRecord({ status: { state }, pid, foregroundPid: pid + 1 });
    const detail = { ...record, address, cwd, ...(posix ? { created_ms: created } : {}), foreground: { ...record.foreground, cwd }, labels };
    job.details[address] = detail;
    return detail;
  };
  const remove = (address) => {
    nativeRoots.delete(pidFor(address));
    job.terminals = job.terminals.filter((terminal) => terminal.address !== address);
    delete job.details[address];
  };
  const active = /\b(?:running|live|active|blocked)\b.*\b(?:job|terminal|holder)\b|\b(?:job|terminal|holder|worktree)\b.*\b(?:running|live|active|blocked|in use)\b/i;
  /** @param {number} code @param {RegExp} reason @param {{ target?: string, recordedLocalOid?: string, beforeLock?: () => void }} [options] */
  const expect = async (code, reason, { target = fetchedOid, recordedLocalOid, beforeLock = () => {} } = {}) => {
    const mainBefore = pinGit(root, 'rev-parse', 'refs/heads/main');
    const fetchedBefore = pinGit(root, 'rev-parse', 'refs/remotes/origin/main');
    const statusBefore = pinGit(root, 'status', '--porcelain');
    const notesBefore = readFileSync(notes);
    const pinBefore = readFileSync(workflowPin);
    const lines = [];
    const mergeLockStates = [];
    let locked = false;
    const capLock = async (work) => {
      beforeLock();
      locked = true;
      try {
        return await work();
      } finally {
        locked = false;
      }
    };
    const git = (args) => {
      if (isFastForward(args)) mergeLockStates.push(locked);
      return execFileSync('git', args, { cwd: root, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
    };
    const result = await followMain({
      root, herdrApp: job.herdrApp, hc, parent: posix ? 't1' : 't0', capLock, git, print: (line) => lines.push(line),
      platform: posix ? 'linux' : process.platform, localOid: recordedLocalOid ?? mainBefore, fetchedOid: target,
      manualProcessOps: posix ? manualProcessOps : windowsProcessOps,
    });
    assert.equal(result, code, lines.join('\n'));
    assert.equal(lines.length, 1);
    assertRootFollowReport(lines[0], reason);
    assert.deepEqual(mergeLockStates, code === 0 ? [true] : [], 'merge only on advance and while the cap lock is held');
    assert.equal(pinGit(root, 'rev-parse', 'refs/heads/main'), code === 0 ? target : mainBefore);
    assert.equal(pinGit(root, 'rev-parse', 'refs/remotes/origin/main'), fetchedBefore);
    assert.equal(pinGit(root, 'status', '--porcelain'), code === 0 ? '' : statusBefore);
    assert.deepEqual(readFileSync(notes), code === 0 ? fetchedNotes : notesBefore);
    assert.deepEqual(readFileSync(workflowPin), pinBefore);
  };

  addLive('t6', otherRoot, { ...keptLabels(6), 'fabraik.space': 'spother', 'herdr.space': 'spother' });
  setNative('t6', otherRoot);
  // A plain running pre-pin job: a workflow label without a root mark would be an unreadable claim instead.
  addLive('t5', root, keptLabels(5), 'blocked');
  await expect(7, active);
  remove('t5');
  await expect(0, ROOT_ADVANCED);
  await expect(7, /\b(?:stale|moved|changed)\b|no longer match/i, { recordedLocalOid: localOid });
  pinGit(root, 'reset', '--hard', localOid);

  job.replies.ls = { code: 0, stdout: '{"terminals":null}', stderr: '' };
  await expect(1, /\bunavailable\b|\bunreadable\b|\b(?:could not|cannot) (?:read|list)\b/i);
  delete job.replies.ls;

  const worktree = realpathSync.native(mkdtempSync(join(tmpdir(), 'coordinator-follow-job-')));
  t.after(() => rmSync(worktree, { recursive: true, force: true }));
  pinGit(root, 'worktree', 'add', '-b', 'job/9', worktree);
  const jobFolder = join(worktree, 'scripts');
  addLive('t9', jobFolder);
  setNative('t9', jobFolder);
  await expect(7, active);
  remove('t9');
  // A holder appears at lock entry, after any unlocked observation would have seen an idle project.
  await expect(7, active, {
    beforeLock: () => {
      addLive('t7', jobFolder);
      setNative('t7', jobFolder);
    },
  });
  remove('t7');

  const restoreAfter = (child, address) => {
    child.after(() => {
      remove(address);
      pinGit(root, 'reset', '--hard', localOid);
    });
  };
  await t.test('a foreground holder entering the worktree under the lock holds main', async (child) => {
    restoreAfter(child, 't7');
    await expect(7, active, {
      beforeLock: () => {
        const holder = addLive('t7', otherRoot);
        holder.foreground.cwd = jobFolder;
        setNative('t7', jobFolder);
      },
    });
  });

  await t.test('a worktree command with the terminal PID holds main but an idle shell allows catch-up', async (child) => {
    restoreAfter(child, 't8');
    const holder = addLive('t8', jobFolder);
    const command = [process.execPath, 'task.mjs'];
    setNative('t8', jobFolder, command, process.execPath);
    Object.assign(holder, {
      argv: command, status: null,
      foreground: { name: basename(process.execPath), pid: holder.pid, cwd: jobFolder, argv: command },
    });
    try {
      await expect(7, active);
    } finally {
      // A failed hold can advance main, so the idle shell still needs the original tip.
      pinGit(root, 'reset', '--hard', localOid);
      const shell = posix ? ['/bin/bash', '-i'] : ['powershell.exe', '-NoExit'];
      setNative('t8', jobFolder, shell, shell[0]);
      Object.assign(holder, {
        argv: shell,
        foreground: { ...holder.foreground, name: basename(shell[0]), argv: shell },
      });
      await expect(0, ROOT_ADVANCED);
    }
  });

  // The Coordinator's own record with only its program changed: its address, process and creation fields stay the fixture's.
  const coordinatorAddress = posix ? 't1' : 't0';
  const asCoordinator = (child, foreground, status) => {
    const original = job.details[coordinatorAddress];
    child.after(() => {
      job.details[coordinatorAddress] = original;
      pinGit(root, 'reset', '--hard', localOid);
    });
    job.details[coordinatorAddress] = { ...original, argv: ['/usr/bin/env', foreground], foreground: { ...original.foreground, name: foreground }, status };
  };
  await t.test('1211 an idle root advances beside an Antigravity Coordinator', async (child) => {
    asCoordinator(child, 'agy', { app: 'antigravity', state: 'idle' });
    await expect(0, ROOT_ADVANCED);
  });
  await t.test('1211 a running Coordinator terminal of an unrecognised program changes nothing', async (child) => {
    asCoordinator(child, 'python', { state: 'idle' });
    await expect(1, /^Root update unavailable: the sole Coordinator could not be verified for this terminal\.$/);
  });

  writeFileSync(notes, 'local changes\n');
  await expect(7, /\b(?:dirty|uncommitted)\b|local changes|not clean/i);
  pinGit(root, 'commit', '-am', 'Local changes');
  await expect(7, /\bdiverg(?:e[ds]?|ent|ence)\b|not (?:an? )?ancestor/i);
  pinGit(root, 'reset', '--hard', localOid);

  pinGit(root, 'update-ref', 'refs/remotes/origin/main', localOid);
  await expect(7, /\b(?:stale|moved|changed)\b|no longer match/i);

  writeFileSync(workflowPin, '// changed pin contract\n');
  pinGit(root, 'commit', '-am', 'Change the pin contract');
  const pinTarget = pinGit(root, 'rev-parse', 'refs/heads/main');
  pinGit(root, 'update-ref', 'refs/remotes/origin/main', pinTarget);
  pinGit(root, 'reset', '--hard', localOid);
  const retained = keptTerminal('t5', 5, 'finished', workflowLabels(localOid));
  job.terminals.push({ ...retained.entry, cwd: root });
  job.details.t5 = { ...retained.record, pid: pidFor('t5'), cwd: root, argv: retainedArgv([pinMark(root, localOid)]) };
  await expect(7, /\b(?:retained|kept|finished)\b.*\b(?:job|terminal|record)\b|\b(?:job|terminal|record)\b.*\b(?:retained|kept|finished)\b/i,
    { target: pinTarget });
});

// new behaviour: manual worktree activity is decided by the native foreground observed at the write.
test('coordinator holds main for an uncached POSIX worktree command', async (t) => {
  if (process.platform === 'win32') return t.skip('requires a POSIX fixture host');
  const root = workflowRepository(t);
  const localOid = pinGit(root, 'rev-parse', 'refs/heads/main');
  const fetchedOid = advanceMain(root, 'M2');
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-manual-')));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const worktree = join(scratch, 'job');
  writeFileSync(join(scratch, 'note'), '');
  symlinkSync(join(worktree, 'gone'), join(scratch, 'dangling'));
  symlinkSync(worktree, join(scratch, 'worktree-link'));
  pinGit(root, 'branch', 'job/9', localOid);
  const address = 't9';
  const coordinatorPid = 100;
  const holderPid = 80;
  const callerPid = 101;
  const shell = ['/bin/bash', '-i'];
  const shellPid = 4100;
  const commandPid = 4101;
  const shellLink = `/proc/${shellPid}/cwd`;
  const commandLink = `/proc/${commandPid}/cwd`;
  const socket = '/tmp/fixture-herdr.sock';
  const created = Date.parse('2026-11-27T10:00:00Z');
  const metadataFields = ['pid=', 'ppid=', 'pgid=', 'tpgid=', 'tty=', 'lstart='];
  const metadata = ['-ww', '-A', ...metadataFields.flatMap((field) => ['-o', field])];
  const shellImage = ['-ww', '-p', String(shellPid), '-o', 'pid=', '-o', 'ucomm='];
  const shellArgs = ['-ww', '-p', String(shellPid), '-o', 'pid=', '-o', 'args='];
  const sentinel = 'token=fixture-private-manual-probe-123';
  const unavailable = /^Root update unavailable: .+/;
  const stageRefusal = (stage, detail) => new RegExp(`^Root update unavailable: terminal worktree activity could not be verified \\(stage: ${stage}${
    detail ? `; terminal: ${detail.terminal}; pid: ${detail.pid}; errno: ${detail.errno}` : ''}\\)\\.$`);
  const sampleComparison = stageRefusal('sample comparison');
  const processTable = stageRefusal('process table');
  const attributed = (pid, errno = 'none') => ({ terminal: 't9', pid, errno });
  const terminalMarkers = stageRefusal('terminal markers', attributed(4100));
  const identityRefusals = [stageRefusal('process identity', attributed(4100)), stageRefusal('process identity', attributed(4102)),
    stageRefusal('process identity', { terminal: 'none', pid: 80, errno: 'none' })];
  const [identityReplaced, identityZombie, identityHolder] = identityRefusals;
  const nondumpableRefusal = stageRefusal('working directories', attributed(4103, 'EACCES'));
  const workingDirectories = stageRefusal('working directories');
  // Card #331 scope item 2: the job terminal the inventory cannot read is named with its cause.
  const jobInventory = /^Root update unavailable: terminal worktree activity could not be verified \(stage: job inventory; terminal: t10; cause: record unreadable\)\.$/;
  const herdrServerList = stageRefusal('Herdr server list');
  const shellDetection = stageRefusal('shell detection', attributed(4100));
  const holder = /\bterminal t9\b/i;
  const cases = [
    { name: 'stable foreground changes from outside to the worktree', code: 1, reason: sampleComparison, cwdChanges: true },
    { name: 'same process runs a command after its first idle sample', code: 1, reason: sampleComparison, idleChanges: true },
    { name: 'active executable carries a shell-shaped title', code: 7, reason: holder, falseShell: true },
    { name: 'local terminal PID has a different native holder', code: 1, reason: processTable, wrongHolder: true, noPrivate: true },
    { name: 'Coordinator-only inventory omits a native holder terminal', code: 1, reason: processTable, coordinatorOnly: true, noPrivate: true },
    { name: 'holder child carries the wrong terminal marker', code: 1, reason: terminalMarkers, wrongMarker: true },
    { name: 'Linux process identity changes between census and descriptor reads', code: 1, reason: identityReplaced, linuxReplaced: true, noPrivate: true },
    { name: 'verified idle shell has an unreadable directory', code: 0, reason: ROOT_ADVANCED, idle: true, missingCwd: true },
    { name: 'active command has an unreadable directory', code: 1, reason: stageRefusal('working directories', attributed(4101)), missingCwd: true },
    { name: 'active command has a non-dumpable child', code: 1, reason: nondumpableRefusal, outside: true, nondumpableChild: true },
    { name: 'Darwin verifies a live foreground with a shell title and a different image', code: 7, reason: /^Root update held: .+/, darwin: true, falseShell: true },
    { name: 'Darwin holder has an unlisted native terminal', code: 1, reason: processTable, darwin: true, extraRoot: true, noPrivate: true },
    { name: 'Darwin private read would target a changed native process', code: 1, reason: workingDirectories, darwin: true, falseShell: true, darwinReplaced: true },
    { name: 'Darwin second inventory reveals a pending newly registered root', code: 1, reason: jobInventory, darwin: true, pendingRoot: true, noPrivate: true },
    { name: 'Darwin caller belongs outside the excluded Coordinator ancestry', code: 1, reason: processTable, darwin: true, wrongCaller: true, noPrivate: true },
    { name: 'early project inventory failure stays private', code: 1, reason: unavailable, earlyFailure: 'app' },
    { name: 'early terminal list failure stays private', code: 1, reason: unavailable, earlyFailure: 'ls' },
    { name: 'early terminal detail failure stays private', code: 1, reason: unavailable, earlyFailure: 'get' },
    { name: 'cached outside while a command enters the worktree', code: 7, reason: holder },
    { name: 'terminal and worktree appear at ancestry completion', code: 7, reason: holder, newCandidate: true },
    { name: 'cached inside after the command ends', code: 0, reason: ROOT_ADVANCED, idle: true },
    { name: 'idle shell executable unreadable', code: 1, reason: shellDetection, idle: true, unreadableShellExe: true },
    { name: 'ANTI-REGRESSION: an interactive shell with an empty command name names its terminal, PID, stage and errno', code: 1, reason: shellDetection, idle: true, emptyShellName: true },
    { name: 'live command stays outside', code: 0, reason: ROOT_ADVANCED, outside: true },
    { name: 'outside command changes birth identity', code: 1, reason: stageRefusal('process recheck', attributed(4100)), outside: true, changedBirth: true },
    { name: 'native observer fails', code: 1, reason: processTable, probeFails: true },
    { name: 'Herdr server list unreadable', code: 1, reason: herdrServerList, unreadableHolders: true },
    { name: 'registered worktree folder missing', code: 1, reason: workingDirectories, missingWorktree: true },
    { name: 'foreground member exits between samples', code: 1, reason: stageRefusal('process recheck', attributed(4102)), outside: true, zombie: { before: 'S', state: 'Z', threads: 1 } },
    { name: 'stable one-thread zombie beside a live outside command', code: 0, reason: ROOT_ADVANCED, outside: true, zombie: { state: 'Z', threads: 1 }, zombieCwdUnread: true },
    { name: 'stable zombie beside a live command in the worktree', code: 7, reason: holder, zombie: { state: 'Z', threads: 1 } },
    { name: 'idle shell with a zombie in its own foreground group', code: 0, reason: ROOT_ADVANCED, idle: true, zombie: { state: 'Z', threads: 1 }, zombieCwdUnread: true },
    { name: 'foreground group of only exited zombies', code: 1, reason: identityReplaced, outside: true, zombie: { state: 'Z', threads: 1, only: true } },
    { name: 'zombie with surviving threads', code: 1, reason: identityZombie, outside: true, zombie: { state: 'Z', threads: 2 } },
    // existing behaviour: a Herdr server or terminal leader that exited keeps refusing the write.
    { name: 'exited Herdr server stays unavailable', code: 1, reason: identityHolder, outside: true, exited: 'holder' },
    { name: 'exited terminal leader stays unavailable', code: 1, reason: identityReplaced, outside: true, exited: 'leader' },
    // existing behaviour: a launch folder that fails to resolve for a reason other than being missing keeps refusing the write.
    { name: 'launch folder resolves through a file', code: 1, reason: workingDirectories, outside: true, launch: join(scratch, 'note', 'job') },
    // new behaviour: a deleted launch folder is judged by its nearest existing ancestor.
    { name: 'deleted launch folder outside every worktree', code: 0, reason: ROOT_ADVANCED, outside: true, launch: join(scratch, 'removed-job', 'src') },
    { name: 'deleted launch folder inside the worktree', code: 7, reason: holder, outside: true, launch: join(worktree, 'removed', 'src') },
    { name: 'deleted launch folder through a link into the worktree', code: 7, reason: holder, outside: true, launch: join(scratch, 'worktree-link', 'removed', 'src') },
    { name: 'launch folder is a dangling link',code: 1, reason: workingDirectories, outside: true, launch: join(scratch, 'dangling', 'src') },
  ];
  const zombiePid = 4102;
  const nondumpablePid = 4103;
  const rootState = () => ({
    local: pinGit(root, 'rev-parse', 'refs/heads/main'),
    fetched: pinGit(root, 'rev-parse', 'refs/remotes/origin/main'),
    status: pinGit(root, 'status', '--porcelain'),
  });
  const snapshots = [];
  for (const scenario of cases) {
    pinGit(root, 'reset', '--hard', localOid);
    const job = jobFixture({ root, spaces: [space('spproject1', basename(root), [], null, root)], pages: [] });
    const noReply = { code: 1, stdout: '', stderr: sentinel };
    job.details.t1 = { ...job.details.t0, address: 't1', created_ms: created };
    job.coordinatorAddresses = ['t1'];
    job.terminals.push({ address: 't1', cwd: root, state: 'live' });
    if (scenario.earlyFailure === 'app') job.replies['app ls'] = noReply;
    if (scenario.earlyFailure === 'get') job.replies.t1 = noReply;
    if (scenario.earlyFailure === 'ls') job.replies.ls = noReply;

    const addCandidate = () => {
      pinGit(root, 'worktree', 'add', worktree, 'job/9');
      if (scenario.coordinatorOnly) return;
      job.terminals.push({ address, cwd: scenario.launch ?? scratch, state: 'live' });
      const detail = liveRecord({ foreground: 'bash', argv: shell, pid: shellPid, foregroundPid: shellPid, status: null });
      const foreground = scenario.idle
        ? { name: basename(process.execPath), pid: commandPid, cwd: worktree, argv: [process.execPath, 'task.mjs'] }
        : { ...detail.foreground, cwd: scratch, argv: shell };
      job.details[address] = { ...detail, address, created_ms: created, cwd: scenario.launch ?? scratch, foreground, labels: {} };
    };
    if (!scenario.newCandidate) addCandidate();
    if (scenario.missingWorktree) rmSync(worktree, { recursive: true });

    let locked = false;
    let metadataReads = 0;
    let cwdReads = 0;
    let zombieStatReads = 0;
    let argumentReads = 0;
    let darwinImageRead = false;
    const selfForeground = scenario.idle || scenario.idleChanges || scenario.falseShell;
    const events = [];
    const record = (kind) => events.push({ kind, locked });
    const capLock = async (work) => {
      locked = true;
      try {
        return await work();
      } finally {
        locked = false;
      }
    };
    const git = (args) => {
      if (isFastForward(args)) record('merge');
      const stdout = execFileSync('git', args, { cwd: root, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
      if (args[0] === 'merge-base' && args[1] === '--is-ancestor') {
        record('ancestry');
        if (scenario.newCandidate) addCandidate();
      }
      if (args[0] === 'worktree' && args[1] === 'list' && stdout.includes('refs/heads/job/9')) record('registered worktree');
      return stdout;
    };
    const hc = async (args) => {
      if (args.join(' ') === 'server status --json') {
        record('holder census');
        const holders = scenario.unreadableHolders
          ? [{ pid: holderPid, instance: 'fixture-holder' }, { pid: holderPid + 1, instance: 'fixture-holder' }]
          : [{ pid: holderPid, instance: 'fixture-holder', current: true }];
        return { code: 0, stdout: JSON.stringify({ holders }), stderr: '' };
      }
      if (scenario.pendingRoot && args[0] === 'ls' && !args.includes('--label') && metadataReads > 0 && !job.details.t10) {
        record('pending root appears');
        job.terminals.push({ address: 't10', cwd: worktree, state: 'live' });
        job.details.t10 = { ...job.details[address], address: 't10', pid: null, cwd: worktree };
      }
      const reply = await job.hc(args);
      if (args[0] === 'ls' && reply.code === 0 && JSON.parse(reply.stdout).terminals.some((terminal) => terminal.address === address)) record('candidate census');
      if (args[0] === 'get' && args[1] === address) record('candidate detail');
      return reply;
    };
    const zombieState = () => (scenario.zombie?.before && zombieStatReads <= 1 ? scenario.zombie.before : scenario.zombie?.state);
    const processes = () => {
      const terminal = scenario.darwin ? 'ttys007' : 'pts/7';
      const coordinatorTerminal = scenario.darwin ? 'ttys005' : 'pts/5';
      const shellParent = scenario.wrongHolder ? 1 : holderPid;
      const shellGroup = selfForeground ? shellPid : commandPid;
      const changedBirth = (scenario.changedBirth && metadataReads > 1) || (scenario.darwinReplaced && darwinImageRead);
      const rows = [
        { pid: holderPid, parent: 1, group: holderPid, fg: -1, tty: '?', session: holderPid, device: 0, tick: 100, time: '09:59:59',
          ...(scenario.exited === 'holder' && { state: 'Z', threads: 1 }) },
        { pid: coordinatorPid, parent: holderPid, group: coordinatorPid, fg: coordinatorPid, tty: coordinatorTerminal,
          session: coordinatorPid, device: 34821, tick: 200, time: '10:00:00' },
        { pid: callerPid, parent: scenario.wrongCaller ? 1 : coordinatorPid, group: callerPid, fg: -1, tty: '?',
          session: callerPid, device: 0, tick: 300, time: '10:00:01' },
        { pid: shellPid, parent: shellParent, group: shellPid, fg: shellGroup, tty: terminal,
          session: shellPid, device: 34823, tick: changedBirth ? 400 : 200, time: changedBirth && selfForeground ? '10:00:02' : '10:00:00',
          ...(scenario.exited === 'leader' && { state: 'Z', threads: 1 }) },
      ];
      if (scenario.zombie) rows.push({ pid: zombiePid, parent: selfForeground ? shellPid : commandPid, group: shellGroup, fg: shellGroup, tty: terminal,
        session: shellPid, device: 34823, tick: 300, time: '10:00:01', state: zombieState(), threads: scenario.zombie.threads });
      if (!selfForeground && !scenario.zombie?.only) rows.push({ pid: commandPid, parent: shellPid, group: commandPid, fg: commandPid, tty: terminal,
        session: shellPid, device: 34823, tick: changedBirth ? 400 : 300, time: changedBirth ? '10:00:02' : '10:00:01' });
      if (scenario.nondumpableChild) rows.push({ pid: nondumpablePid, parent: commandPid, group: commandPid, fg: commandPid, tty: terminal,
        session: shellPid, device: 34823, tick: 300, time: '10:00:01' });
      if (scenario.extraRoot) rows.push({ pid: 4200, parent: holderPid, group: 4200, fg: 4200, tty: 'ttys008',
        session: 4200, device: 34824, tick: 300, time: '10:00:01' });
      return rows;
    };
    const readCwd = (pid) => {
      record(`/proc/${pid}/cwd`);
      if (scenario.missingCwd) throw new Error(sentinel);
      if (pid === shellPid) return selfForeground ? worktree : scratch;
      if (pid === nondumpablePid) throw Object.assign(new Error(sentinel), { code: 'EACCES' });
      if (pid === zombiePid) {
        if (zombieState() === 'Z') throw new Error(sentinel);
        return scratch;
      }
      if (pid === commandPid) {
        cwdReads += 1;
        return scenario.outside || (scenario.cwdChanges && cwdReads === 1) ? scratch : worktree;
      }
      throw new Error('unexpected native directory read');
    };
    const readShellArgs = () => {
      record('native shell arguments');
      argumentReads += 1;
      if (scenario.emptyShellName) return [''];
      return scenario.idleChanges && argumentReads > 1 ? ['/bin/bash', '-c', 'task'] : shell;
    };
    const reply = (stdout) => ({ status: 0, stdout, stderr: '' });
    const manualProcessOps = {
      socket,
      callerPid,
      run(tool, argv) {
        if (scenario.darwin && tool === 'lsof') {
          record('native macOS directory');
          const target = selfForeground ? shellPid : commandPid;
          assert.deepEqual(argv, ['-nP', '-a', '-p', String(target), '-d', 'cwd', '-Fpcfn']);
          return reply(`p${target}\ncnode\nfcwd\nn${worktree}\n`);
        }
        if (tool !== 'ps') throw new Error('unexpected native process tool');
        const global = argv.join(' ') === metadata.join(' ');
        const scoped = argv[0] === '-ww' && argv[1] === '-p' && argv.filter((_, index) => index > 3 && index % 2 === 0).join(' ') === metadataFields.join(' ');
        if (global || scoped) {
          record('native metadata');
          metadataReads += 1;
          if (scenario.probeFails) return { status: 1, stdout: '', stderr: sentinel };
          const requested = new Set(scoped ? argv[2].split(',').map(Number) : []);
          return reply(processes().filter(({ pid }) => global || requested.has(pid)).map(({ pid, parent, group, fg, tty, time }) =>
            `${pid} ${parent} ${group} ${fg} ${tty} Fri Nov 27 ${time} 2026\n`).join(''));
        }
        if (argv.join(' ') === shellImage.join(' ') && scenario.darwin) {
          record('native shell executable');
          darwinImageRead = true;
          return reply(`${shellPid} ${scenario.falseShell ? 'node' : 'bash'}\n`);
        }
        if (argv.join(' ') === shellArgs.join(' ')) return reply(`${shellPid} ${readShellArgs().join(' ')}\n`);
        throw new Error('unexpected native process arguments');
      },
      openProcess(pidValue) {
        const pid = Number(pidValue);
        if (!processes().some((entry) => entry.pid === pid)) throw new Error('unexpected native process');
        record(`open process ${pid}`);
        return {
          readFile(field) {
            if (field === 'stat') {
              if (pid === zombiePid) zombieStatReads += 1;
              const row = processes().find((entry) => entry.pid === pid);
              if (!row) throw new Error('native identity disappeared');
              const parent = scenario.linuxReplaced && pid === shellPid ? 1 : row.parent;
              const stat = [row.state ?? 'S', parent, row.group, row.session, row.device, row.fg, ...Array(11).fill(0), row.threads ?? 0, 0, row.tick];
              return Buffer.from(`${pid} (command name (with parentheses)) ${stat.join(' ')}\n`);
            }
            if (field === 'environ' && [coordinatorPid, shellPid].includes(pid)) {
              record(`environment ${pid}`);
              const marker = pid === coordinatorPid ? 't1' : scenario.wrongMarker ? 't10' : address;
              return Buffer.from(`HC_TERMINAL_ID=${marker}\0HC_TERMINAL_SOCKET=${socket}\0PRIVATE=${sentinel}\0`);
            }
            if (field === 'cmdline' && pid === shellPid) return Buffer.from(`${readShellArgs().join('\0')}\0`);
            throw new Error('unexpected scoped process file read');
          },
          readLink(field) {
            if (field === 'cwd') return readCwd(pid);
            if (field === 'exe' && pid === shellPid) {
              if (scenario.unreadableShellExe) throw new Error('shell executable unreadable');
              record('native shell executable');
              return scenario.falseShell ? process.execPath : '/bin/bash';
            }
            throw new Error('unexpected scoped process link');
          },
          close() {
            record(`close process ${pid}`);
          },
        };
      },
    };
    const options = {
      root, herdrApp: job.herdrApp, hc, parent: 't1', capLock, git, print: (line) => job.lines.push(line),
      platform: /** @type {NodeJS.Platform} */ (scenario.darwin ? 'darwin' : 'linux'), localOid, fetchedOid, manualProcessOps,
    };
    const result = await followMain(options);
    snapshots.push({ scenario, result, root: rootState(), events, lines: job.lines });
    pinGit(root, 'worktree', ...(scenario.missingWorktree ? ['prune'] : ['remove', worktree]));
  }

  // Capture all cases before asserting so the first failure still leaves the complete baseline observation.
  for (const { scenario, result, root: observedRoot, events } of snapshots) {
    const tip = observedRoot.local === localOid ? 'local' : observedRoot.local === fetchedOid ? 'fetched' : 'unexpected';
    t.diagnostic(`${scenario.name}: status ${result}, merges ${events.filter(({ kind }) => kind === 'merge').length}, tip ${tip}`);
  }
  for (const { scenario, result, root: observedRoot, events, lines } of snapshots) {
    const { name, code, reason } = scenario;
    assert.equal(result, code, name);
    assert.equal(lines.length, 1, name);
    assertRootFollowReport(lines[0], reason);
    assert.ok(lines[0].length <= 300, name);
    const merges = events.filter(({ kind }) => kind === 'merge');
    assert.deepEqual(merges, code === 0 ? [{ kind: 'merge', locked: true }] : [], name);
    assert.deepEqual(observedRoot, { local: code === 0 ? fetchedOid : localOid, fetched: fetchedOid, status: '' }, name);
    if (scenario.probeFails) assert.ok(!lines[0].includes(sentinel), 'native observer output stays private');
    assert.ok(!lines[0].includes(sentinel), `${name}: private process or Herdr data stays private`);

    const ancestry = events.findIndex(({ kind }) => kind === 'ancestry');
    const native = events.findIndex(({ kind }) => kind === 'native metadata');
    if (scenario.earlyFailure) {
      assert.equal(ancestry, -1, name);
      assert.equal(native, -1, name);
      continue;
    }
    if (scenario.unreadableHolders) {
      assert.ok(ancestry >= 0 && events[ancestry].locked, name);
      assert.equal(native, -1, name);
      continue;
    }
    if (scenario.missingWorktree) {
      assert.ok(ancestry >= 0 && events[ancestry].locked, name);
      assert.ok(!events.some(({ kind }) => kind.startsWith('/proc/') || kind.startsWith('environment ')), `${name}: refuse before private reads`);
      continue;
    }
    assert.ok(ancestry >= 0 && native > ancestry && events[ancestry].locked, name);
    assert.ok(events.slice(native).every(({ locked }) => locked), name);
    const beforeNative = ['registered worktree', 'holder census'];
    if (!scenario.coordinatorOnly) beforeNative.push('candidate census', 'candidate detail');
    for (const kind of beforeNative) {
      assert.ok(events.slice(ancestry + 1, native).some((event) => event.kind === kind && event.locked), `${name}: fresh ${kind}`);
    }

    const reads = events.map(({ kind }) => kind);
    const privateReads = reads.filter((kind) => kind.startsWith('/proc/') || kind.startsWith('environment ') || kind.startsWith('native shell ') || kind === 'native macOS directory');
    if (scenario.noPrivate) assert.deepEqual(privateReads, [], `${name}: reject before private reads`);
    if (scenario.wrongMarker) {
      assert.equal(privateReads.filter((kind) => kind === `environment ${shellPid}`).length, 1, `${name}: discover bad marker on the scoped root`);
      assert.ok(privateReads.every((kind) => kind === `environment ${shellPid}` || kind === `environment ${coordinatorPid}`), `${name}: no arguments or directory after bad marker`);
    }
    if (scenario.zombieCwdUnread) assert.ok(!reads.includes(`/proc/${zombiePid}/cwd`), `${name}: an exited member's directory is never read`);
    if (scenario.pendingRoot) assert.ok(reads.includes('pending root appears'), name);
    if (scenario.darwinReplaced) {
      assert.ok(reads.includes('native shell executable'), name);
      assert.ok(!reads.includes('native macOS directory'), `${name}: recheck identity before targeted directory read`);
    }
    if (scenario.darwin && code === 7) {
      assert.ok(reads.indexOf('native shell executable') > native, name);
      assert.ok(reads.indexOf('native macOS directory') > reads.indexOf('native shell executable'), name);
      assert.doesNotMatch(lines[0], /\bterminal t9\b/i, name);
    }
    if (scenario.idle && !scenario.unreadableShellExe) {
      assert.ok(events.slice(native + 1, events.indexOf(merges[0])).some(({ kind }) => kind === 'native shell arguments'), name);
      assert.ok(!reads.includes(shellLink), `${name}: verified idle never needs its directory`);
    }
    if (scenario.idleChanges) assert.ok(reads.filter((kind) => kind === 'native shell arguments').length >= 2, name);
    if (scenario.cwdChanges) assert.ok(reads.filter((kind) => kind === commandLink).length >= 2, name);
    if ((!scenario.darwin && code === 7) || (scenario.outside && !identityRefusals.includes(reason))) {
      const cwdRead = events.findIndex(({ kind }) => kind === (scenario.falseShell ? shellLink : commandLink));
      assert.ok(cwdRead > native, name);
      if (scenario.outside && reason !== workingDirectories && reason !== nondumpableRefusal) {
        const lastRead = events.findLastIndex(({ kind }) => kind === 'native metadata');
        assert.ok(lastRead > cwdRead && (code !== 0 || events.indexOf(merges[0]) > lastRead), name);
      }
    }
    const handles = reads.filter((kind) => kind.startsWith('open process ')).map((kind) => kind.slice('open process '.length));
    const closed = reads.filter((kind) => kind.startsWith('close process ')).map((kind) => kind.slice('close process '.length));
    assert.deepEqual(closed.sort(), handles.sort(), `${name}: close every acquired process descriptor`);
  }
});

// new behaviour: a terminal's whole process tree decides worktree activity, except the Coordinator's own.
test('ANTI-REGRESSION: a detached worktree command under a root terminal holds main, and the Coordinator\'s own detached caller does not', async (t) => {
  if (process.platform === 'win32') return t.skip('requires a POSIX fixture host');
  const root = workflowRepository(t);
  const localOid = pinGit(root, 'rev-parse', 'refs/heads/main');
  const fetchedOid = advanceMain(root, 'M2');
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-detached-')));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const worktree = join(scratch, 'job');
  pinGit(root, 'branch', 'job/9', localOid);
  const address = 't9';
  const coordinatorPid = 100;
  const holderPid = 80;
  const callerPid = 101;
  const shell = ['/bin/bash', '-i'];
  const shellPid = 4100;
  const commandPid = 4101;
  const detachedPid = 4103;
  const socket = '/tmp/fixture-herdr.sock';
  const created = Date.parse('2026-11-27T10:00:00Z');
  const metadataFields = ['pid=', 'ppid=', 'pgid=', 'tpgid=', 'tty=', 'lstart='];
  const metadata = ['-ww', '-A', ...metadataFields.flatMap((field) => ['-o', field])];

  // The root terminal's foreground command stays at the root; only `detached` adds its own-session child in the worktree.
  const observe = async ({ detached }) => {
    pinGit(root, 'reset', '--hard', localOid);
    const job = jobFixture({ root, spaces: [space('spproject1', basename(root), [], null, root)], pages: [] });
    job.details.t1 = { ...job.details.t0, address: 't1', created_ms: created };
    job.coordinatorAddresses = ['t1'];
    job.terminals.push({ address: 't1', cwd: root, state: 'live' });
    pinGit(root, 'worktree', 'add', worktree, 'job/9');
    job.terminals.push({ address, cwd: root, state: 'live' });
    const detail = liveRecord({ foreground: 'bash', argv: shell, pid: shellPid, foregroundPid: shellPid, status: null });
    job.details[address] = { ...detail, address, created_ms: created, cwd: root, foreground: { ...detail.foreground, cwd: root, argv: shell }, labels: {} };

    const rows = [
      { pid: holderPid, parent: 1, group: holderPid, fg: -1, tty: '?', session: holderPid, device: 0, tick: 100, time: '09:59:59' },
      { pid: coordinatorPid, parent: holderPid, group: coordinatorPid, fg: coordinatorPid, tty: 'pts/5',
        session: coordinatorPid, device: 34821, tick: 200, time: '10:00:00' },
      { pid: callerPid, parent: coordinatorPid, group: callerPid, fg: -1, tty: '?',
        session: callerPid, device: 0, tick: 300, time: '10:00:01' },
      { pid: shellPid, parent: holderPid, group: shellPid, fg: commandPid, tty: 'pts/7',
        session: shellPid, device: 34823, tick: 200, time: '10:00:00' },
      { pid: commandPid, parent: shellPid, group: commandPid, fg: commandPid, tty: 'pts/7',
        session: shellPid, device: 34823, tick: 300, time: '10:00:01' },
    ];
    if (detached) rows.push({ pid: detachedPid, parent: commandPid, group: detachedPid, fg: -1, tty: '?',
      session: detachedPid, device: 0, tick: 400, time: '10:00:02' });
    // The Coordinator's caller and the detached child work in the worktree; the root terminal's foreground does not.
    const directories = new Map([[commandPid, root], [detachedPid, worktree], [callerPid, worktree]]);

    const hc = async (args) => (args.join(' ') === 'server status --json'
      ? { code: 0, stdout: JSON.stringify({ holders: [{ pid: holderPid, instance: 'fixture-holder', current: true }] }), stderr: '' }
      : job.hc(args));
    const git = (args) => execFileSync('git', args, { cwd: root, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
    const manualProcessOps = {
      socket,
      callerPid,
      run(tool, argv) {
        if (tool !== 'ps') throw new Error('unexpected native process tool');
        const global = argv.join(' ') === metadata.join(' ');
        const scoped = argv[0] === '-ww' && argv[1] === '-p' && argv.filter((_, index) => index > 3 && index % 2 === 0).join(' ') === metadataFields.join(' ');
        if (!global && !scoped) throw new Error('unexpected native process arguments');
        const requested = new Set(scoped ? argv[2].split(',').map(Number) : []);
        return { status: 0, stderr: '', stdout: rows.filter(({ pid }) => global || requested.has(pid)).map(({ pid, parent, group, fg, tty, time }) =>
          `${pid} ${parent} ${group} ${fg} ${tty} Fri Nov 27 ${time} 2026\n`).join('') };
      },
      openProcess(pidValue) {
        const pid = Number(pidValue);
        const row = rows.find((entry) => entry.pid === pid);
        if (!row) throw new Error('unexpected native process');
        return {
          readFile(field) {
            if (field === 'stat') {
              const stat = ['S', row.parent, row.group, row.session, row.device, row.fg, ...Array(11).fill(0), 1, 0, row.tick];
              return Buffer.from(`${pid} (command name) ${stat.join(' ')}\n`);
            }
            if (field === 'environ' && [coordinatorPid, shellPid].includes(pid)) {
              return Buffer.from(`HC_TERMINAL_ID=${pid === coordinatorPid ? 't1' : address}\0HC_TERMINAL_SOCKET=${socket}\0`);
            }
            throw new Error('unexpected scoped process file read');
          },
          readLink(field) {
            const directory = directories.get(pid);
            if (field === 'cwd' && directory) return directory;
            throw new Error('unexpected scoped process link');
          },
          close() {},
        };
      },
    };
    const code = await followMain({
      root, herdrApp: job.herdrApp, hc, parent: 't1', capLock: (work) => work(), git, print: (line) => job.lines.push(line),
      platform: 'linux', localOid, fetchedOid, manualProcessOps,
    });
    const tip = pinGit(root, 'rev-parse', 'refs/heads/main');
    pinGit(root, 'worktree', 'remove', worktree);
    return { code, tip: tip === localOid ? 'local' : tip === fetchedOid ? 'fetched' : 'unexpected', lines: job.lines };
  };

  const detachedWorktree = await observe({ detached: true });
  const coordinatorCaller = await observe({ detached: false });
  t.diagnostic(`detached worktree: ${detachedWorktree.lines.join(' | ')}`);
  t.diagnostic(`Coordinator caller: ${coordinatorCaller.lines.join(' | ')}`);
  assert.deepStrictEqual(
    { detachedWorktree: { code: detachedWorktree.code, tip: detachedWorktree.tip }, coordinatorCaller: { code: coordinatorCaller.code, tip: coordinatorCaller.tip } },
    { detachedWorktree: { code: 7, tip: 'local' }, coordinatorCaller: { code: 0, tip: 'fetched' } },
  );
});

// existing behaviour: the Coordinator's own process churn between process reads never holds or breaks the root update.
test('a Coordinator child that appears between process reads neither holds main nor breaks the scope comparison', async (t) => {
  if (process.platform === 'win32') return t.skip('requires a POSIX fixture host');
  const root = workflowRepository(t);
  const localOid = pinGit(root, 'rev-parse', 'refs/heads/main');
  const fetchedOid = advanceMain(root, 'M2');
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-churn-')));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const worktree = join(scratch, 'job');
  pinGit(root, 'branch', 'job/9', localOid);
  const address = 't9';
  const coordinatorPid = 100;
  const holderPid = 80;
  const callerPid = 101;
  const lateChildPid = 102;
  const shell = ['/bin/bash', '-i'];
  const shellPid = 4100;
  const commandPid = 4101;
  const socket = '/tmp/fixture-herdr.sock';
  const created = Date.parse('2026-11-27T10:00:00Z');
  const metadataFields = ['pid=', 'ppid=', 'pgid=', 'tpgid=', 'tty=', 'lstart='];
  const metadata = ['-ww', '-A', ...metadataFields.flatMap((field) => ['-o', field])];

  pinGit(root, 'reset', '--hard', localOid);
  const job = jobFixture({ root, spaces: [space('spproject1', basename(root), [], null, root)], pages: [] });
  job.details.t1 = { ...job.details.t0, address: 't1', created_ms: created };
  job.coordinatorAddresses = ['t1'];
  job.terminals.push({ address: 't1', cwd: root, state: 'live' });
  pinGit(root, 'worktree', 'add', worktree, 'job/9');
  job.terminals.push({ address, cwd: root, state: 'live' });
  const detail = liveRecord({ foreground: 'bash', argv: shell, pid: shellPid, foregroundPid: shellPid, status: null });
  job.details[address] = { ...detail, address, created_ms: created, cwd: root, foreground: { ...detail.foreground, cwd: root, argv: shell }, labels: {} };

  const rows = [
    { pid: holderPid, parent: 1, group: holderPid, fg: -1, tty: '?', session: holderPid, device: 0, tick: 100, time: '09:59:59' },
    { pid: coordinatorPid, parent: holderPid, group: coordinatorPid, fg: coordinatorPid, tty: 'pts/5',
      session: coordinatorPid, device: 34821, tick: 200, time: '10:00:00' },
    { pid: callerPid, parent: coordinatorPid, group: callerPid, fg: -1, tty: '?',
      session: callerPid, device: 0, tick: 300, time: '10:00:01' },
    { pid: shellPid, parent: holderPid, group: shellPid, fg: commandPid, tty: 'pts/7',
      session: shellPid, device: 34823, tick: 200, time: '10:00:00' },
    { pid: commandPid, parent: shellPid, group: commandPid, fg: commandPid, tty: 'pts/7',
      session: shellPid, device: 34823, tick: 300, time: '10:00:01' },
  ];
  // Nothing works in the job worktree: the root terminal's foreground command stays at the root.
  const directories = new Map([[commandPid, root]]);
  let tableReads = 0;

  const hc = async (args) => (args.join(' ') === 'server status --json'
    ? { code: 0, stdout: JSON.stringify({ holders: [{ pid: holderPid, instance: 'fixture-holder', current: true }] }), stderr: '' }
    : job.hc(args));
  const git = (args) => execFileSync('git', args, { cwd: root, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
  const manualProcessOps = {
    socket,
    callerPid,
    run(tool, argv) {
      if (tool !== 'ps') throw new Error('unexpected native process tool');
      const global = argv.join(' ') === metadata.join(' ');
      const scoped = argv[0] === '-ww' && argv[1] === '-p' && argv.filter((_, index) => index > 3 && index % 2 === 0).join(' ') === metadataFields.join(' ');
      if (!global && !scoped) throw new Error('unexpected native process arguments');
      const requested = new Set(scoped ? argv[2].split(',').map(Number) : []);
      const output = rows.filter(({ pid }) => global || requested.has(pid)).map(({ pid, parent, group, fg, tty, time }) =>
        `${pid} ${parent} ${group} ${fg} ${tty} Fri Nov 27 ${time} 2026\n`).join('');
      // The Coordinator starts a short-lived detached child of its own after the first full process table read.
      if (global && ++tableReads === 1) rows.push({ pid: lateChildPid, parent: coordinatorPid, group: lateChildPid, fg: -1, tty: '?',
        session: lateChildPid, device: 0, tick: 400, time: '10:00:02' });
      return { status: 0, stderr: '', stdout: output };
    },
    openProcess(pidValue) {
      const pid = Number(pidValue);
      const row = rows.find((entry) => entry.pid === pid);
      if (!row) throw new Error('unexpected native process');
      return {
        readFile(field) {
          if (field === 'stat') {
            const stat = ['S', row.parent, row.group, row.session, row.device, row.fg, ...Array(11).fill(0), 1, 0, row.tick];
            return Buffer.from(`${pid} (command name) ${stat.join(' ')}\n`);
          }
          if (field === 'environ' && [coordinatorPid, shellPid].includes(pid)) {
            return Buffer.from(`HC_TERMINAL_ID=${pid === coordinatorPid ? 't1' : address}\0HC_TERMINAL_SOCKET=${socket}\0`);
          }
          throw new Error('unexpected scoped process file read');
        },
        readLink(field) {
          const directory = directories.get(pid);
          if (field === 'cwd' && directory) return directory;
          throw new Error('unexpected scoped process link');
        },
        close() {},
      };
    },
  };
  const code = await followMain({
    root, herdrApp: job.herdrApp, hc, parent: 't1', capLock: (work) => work(), git, print: (line) => job.lines.push(line),
    platform: 'linux', localOid, fetchedOid, manualProcessOps,
  });
  const tip = pinGit(root, 'rev-parse', 'refs/heads/main');
  pinGit(root, 'worktree', 'remove', worktree);
  t.diagnostic(job.lines.join(' | '));
  assert.deepStrictEqual(
    { code, tip: tip === fetchedOid ? 'fetched' : tip === localOid ? 'local' : 'unexpected', childSeenByLaterReads: tableReads > 1 },
    { code: 0, tip: 'fetched', childSeenByLaterReads: true },
  );
});

// ── a pinned Claude job settled in its own worktree ──────────────────────────
// The expected outcomes come from the plan: on Linux a Claude job is settled only when its retained launch mark and label
// name the canonical store copy of a commit whose marker file lists settled-root-advance, its live process environment
// holds that mark, and every live process of its terminal works in the worktree registered for its card in this root.
// Every other pinned job holds with the plan's named reason. A pinned Codex job is judged by card #607's predicate, below.
const SETTLED_HOLDS = ['not yet settled in its worktree', 'its workflow version predates settled root updates',
  'its live process is not bound to its recorded workflow version', 'Codex jobs hold the root in this release',
  'settled root updates are verified only on Linux and Windows in this release'];

// The named hold reason a report line carries, or the whole line where it carries none.
const settledHold = (line) => SETTLED_HOLDS.find((reason) => line.includes(reason)) ?? line;

// new behaviour: a pinned job holds the root with a named reason until every condition of settlement is proven
test('ANTI-REGRESSION: a pinned Claude job holds main until it is settled in its own worktree', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const rows = {
    startup: { worktree: 'none' },
    closeout: { processesAt: 'root' },
    leaderAtRootBehindForegroundChild: { processesAt: 'leaderAtRoot', foreground: 'child' },
    noMarker: { marker: null },
    codex: { runtime: 'codex' },
    unregisteredWorktree: { worktree: 'other-card' },
    otherCardsWorktree: { worktree: 'both' },
    labelOnlyRestoredShell: { record: 'label-only' },
    // Herdr names Claude Code's status app claude-code while a restored shell's foreground is Claude's subcommand.
    restoredShellRunningSubcommand: { record: 'label-only', foreground: 'child', processesAt: 'root' },
    markOutsideStore: { mark: 'outside' },
    environNamesAnotherRoot: { environ: 'other-root' },
    macOS: { platform: 'darwin' },
    malformedMarker: { marker: '{"capabilities":["settled-root-advance"]\n' },
    symlinkedMarker: { marker: 'symlink' },
  };
  const observed = {};
  const reports = [];
  for (const [row, options] of Object.entries(rows)) {
    const { code, line } = await settledJobFollow(t, /** @type {Parameters<typeof settledJobFollow>[1]} */ (options));
    observed[row] = row.endsWith('Marker') && row !== 'noMarker' ? { code } : { code, reason: settledHold(line) };
    reports.push(`${row}: ${line}`);
  }
  const held = (reason) => ({ code: 7, reason });
  assert.deepStrictEqual(observed, {
    startup: held('not yet settled in its worktree'),
    closeout: held('not yet settled in its worktree'),
    leaderAtRootBehindForegroundChild: held('not yet settled in its worktree'),
    noMarker: held('its workflow version predates settled root updates'),
    codex: held('its workflow version predates settled root updates'),
    unregisteredWorktree: held('not yet settled in its worktree'),
    otherCardsWorktree: held('not yet settled in its worktree'),
    labelOnlyRestoredShell: held('its live process is not bound to its recorded workflow version'),
    restoredShellRunningSubcommand: held('its live process is not bound to its recorded workflow version'),
    markOutsideStore: held('its live process is not bound to its recorded workflow version'),
    environNamesAnotherRoot: held('its live process is not bound to its recorded workflow version'),
    macOS: held('settled root updates are verified only on Linux and Windows in this release'),
    malformedMarker: { code: 1 },
    symlinkedMarker: { code: 1 },
  }, reports.join('\n'));
});

// new behaviour: a settled pinned job no longer holds a non-contract root update
test('follow-main advances past a settled pinned Claude job', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { code, line, tip } = await settledJobFollow(t);
  assert.deepStrictEqual({ code, tip }, { code: 0, tip: 'fetched' }, line);
});

// ── a pinned Codex job settled in its own worktree ───────────────────────────
// The expected outcomes come from card #607's plan. On Linux a Codex job is settled only when its version declares
// settled-root-advance and codex-hook-dispatch, its stored copy verifies, its binding, launch and process prove it, its
// checkout witness is the record of this terminal, thread and worktree, and every process but Codex itself and a passive
// helper of it works in the worktree.
const CODEX_NOT_BOUND = 'its live process is not bound to its recorded workflow version';
const CODEX_NOT_SETTLED = 'not yet settled in its worktree';
const CODEX_WITNESS = 'its checkout witness is missing or does not match; run its HEAD check again';
const codexHeld = (reason) => ({ code: 7, line: `Root update held: the live job in terminal t5 is running: ${reason}.`, tip: 'local' });

// Follows main once for each row of the settled standalone Codex job and compares them together, so one run shows every
// row. The unmodified job is always the first row and must advance, which leaves a hold only its own row's fact as cause.
/** @param {import('node:test').TestContext} t @param {Record<string, { options: Parameters<typeof settledJobFollow>[1], expected: { code: number, line: string, tip: string } }>} rows */
async function assertCodexFollows(t, rows) {
  const control = await settledJobFollow(t, { codex: {} });
  /** @type {Record<string, object>} */
  const observed = { control: { code: control.code, tip: control.tip } };
  /** @type {Record<string, object>} */
  const expected = { control: { code: 0, tip: 'fetched' } };
  const reports = [`control: ${control.line}`];
  for (const [row, { options, expected: outcome }] of Object.entries(rows)) {
    const { code, line, tip } = await settledJobFollow(t, options);
    observed[row] = { code, line, tip };
    expected[row] = outcome;
    reports.push(`${row}: ${line}`);
  }
  assert.deepStrictEqual(observed, expected, reports.join('\n'));
}

// new behaviour: a proven Codex job at its launch root, with its two helpers there and its tool in the worktree, no longer
// holds a non-contract root update. existing behaviour: `node_repl` may also run with no argument. Recurring cost: two settled
// follow-main fixtures in process, no network.
test('607 follow-main advances past a settled pinned standalone Codex job with its two helpers at the root', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const both = await settledJobFollow(t, { codex: {} });
  const bare = await settledJobFollow(t, { codex: { processes: () => [{ pid: NODE_REPL_PID, argv: [NODE_REPL] }] } });
  assert.deepStrictEqual({ both: { code: both.code, tip: both.tip }, bare: { code: bare.code, tip: bare.tip } },
    { both: { code: 0, tip: 'fetched' }, bare: { code: 0, tip: 'fetched' } }, `both: ${both.line}\nbare: ${bare.line}`);
});

// new behaviour: each fact of a Codex job's settlement but its process tree's holds the root by itself, with its own reason.
// existing behaviour: a witness in a folder others can open holds. Recurring cost: 15 settled follow-main fixtures in process,
// no network.
test('ANTI-REGRESSION: 607 a pinned Codex job holds main until its version, process, checkout witness and process tree are all proven', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const predates = codexHeld('its workflow version predates settled root updates');
  const refusedProof = () => { throw new Error('the native Codex process could not be proven'); };
  await assertCodexFollows(t, {
    unpinned: { options: { codex: { unpinned: true } }, expected: predates },
    noHookDispatch: { options: { codex: {}, marker: BOUND_CAPABILITIES }, expected: predates },
    storedCopyDamaged: { options: { codex: { copy: 'damaged' } }, expected: codexHeld('its stored workflow version could not be verified') },
    bindingMissing: { options: { codex: { binding: 'missing' } }, expected: codexHeld(CODEX_NOT_BOUND) },
    bindingForAnotherWorkflow: { options: { codex: { binding: 'other-workflow' } }, expected: codexHeld(CODEX_NOT_BOUND) },
    launchCardDiffers: { options: { codex: { launchCard: 9 } }, expected: codexHeld(CODEX_NOT_BOUND) },
    processProofThrows: { options: { codex: {}, prove: refusedProof }, expected: codexHeld(CODEX_NOT_BOUND) },
    witnessMissing: { options: { codex: { witness: 'missing' } }, expected: codexHeld(CODEX_WITNESS) },
    witnessForAnotherThread: { options: { codex: { witness: 'other-thread' } }, expected: codexHeld(CODEX_WITNESS) },
    witnessSymlink: { options: { codex: { witness: 'symlink' } }, expected: codexHeld(CODEX_WITNESS) },
    witnessFolderOpenToOthers: { options: { codex: { witness: 'open-folder' } }, expected: codexHeld(CODEX_WITNESS) },
    // The job works in the same folder, which is then registered for card 9 and not for its own card.
    noRegisteredWorktree: { options: { codex: {}, worktree: 'other-card' }, expected: codexHeld(CODEX_NOT_SETTLED) },
    environNamesAnotherRoot: { options: { codex: {}, environ: 'other-root' }, expected: codexHeld(CODEX_NOT_BOUND) },
    // existing behaviour: only Linux settles a Codex job.
    macOS: { options: { codex: {}, platform: 'darwin' }, expected: codexHeld('Codex jobs hold the root in this release') },
  });
});

// new behaviour: a process at the root holds it unless it is exactly one of the two helpers, started by Codex, childless,
// unaltered and with no file open in the root. existing behaviour: an image only others can write, and the root itself held
// open, hold too. Recurring cost: 13 settled follow-main fixtures in process, no network.
test('ANTI-REGRESSION: 607 only an exact, childless, passive Codex helper of the proven process may stay at the root', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const extraPid = 4120;
  const shell = { exe: '/usr/bin/bash', argv: ['/usr/bin/bash'] };
  const renamed = `${NODE_REPL}-next`;
  const elsewhere = '/usr/lib/other/bin/codex-code-mode-host';
  /** @type {Record<string, NonNullable<NonNullable<Parameters<typeof settledJobFollow>[1]>['codex']>['processes']>} */
  const rows = {
    shellAtRoot: () => [{ pid: extraPid, ...shell }],
    renamedImage: () => [{ pid: NODE_REPL_PID, exe: renamed, argv: [renamed] }],
    userOwnedImage: () => [{ pid: NODE_REPL_PID, uid: 1000 }],
    groupWritableImage: () => [{ pid: NODE_REPL_PID, mode: 0o100775 }],
    otherWritableImage: () => [{ pid: NODE_REPL_PID, mode: 0o100757 }],
    extraArgument: () => [{ pid: NODE_REPL_PID, argv: [NODE_REPL, '--require-browser-access', '--extra'] }],
    helperWithChildInWorktree: ({ worktree }) => [{ pid: extraPid, parent: NODE_REPL_PID, cwd: worktree, ...shell }],
    // The tool shell is Codex's own child and works in the worktree.
    helperUnderShellInWorktree: () => [{ pid: NODE_REPL_PID, parent: 4101 }],
    codeModeHostFromAnotherFolder: () => [{ pid: CODE_MODE_HOST_PID, exe: elsewhere, argv: [elsewhere, '--listen', 'grpc+stdio://'] }],
    helperInRootSubfolder: ({ launchRoot }) => [{ pid: NODE_REPL_PID, cwd: join(launchRoot, 'scripts') }],
    helperWithOpenRootFile: ({ launchRoot }) => [{ pid: NODE_REPL_PID, openFiles: ['/dev/null', join(launchRoot, 'notes.txt')] }],
    helperWithRootItselfOpen: ({ launchRoot }) => [{ pid: NODE_REPL_PID, openFiles: ['/dev/null', launchRoot] }],
  };
  await assertCodexFollows(t, Object.fromEntries(Object.entries(rows).map(([row, processes]) =>
    [row, { options: { codex: { processes } }, expected: codexHeld(CODEX_NOT_SETTLED) }])));
});

// new behaviour: what was proven before the process observation is proven again after it, and a helper is judged in both of
// its samples; a change leaves the update unavailable. existing behaviour: a binding rewritten after its first read, and a
// helper whose open files cannot be read, leave it unavailable too. Recurring cost: six settled follow-main fixtures in
// process, no network.
test('ANTI-REGRESSION: 607 a Codex proof or helper that changes during the observation leaves main untouched', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const unavailable = (stage) => ({ code: 1, tip: 'local',
    line: `Root update unavailable: terminal worktree activity could not be verified (stage: ${stage}).` });
  // The proof and the re-verifier it returned both throw once the process has gone.
  let gone = false;
  const verify = () => { if (gone) throw new Error('the proven Codex process has gone'); };
  await assertCodexFollows(t, {
    processProofFailsOnRecheck: { expected: unavailable('Codex job recheck'), options: {
      prove: () => { verify(); return verify; }, codex: { change: { at: 'observation', apply: () => { gone = true; } } } } },
    witnessReplaced: { expected: unavailable('Codex job recheck'), options: { codex: { change: { at: 'observation', apply: ({ witness }) => {
      const record = JSON.parse(readFileSync(witness, 'utf8'));
      writeFileSync(witness, `${JSON.stringify({ ...record, sessionId: '7c1e2a90-5b3d-4f6e-8a21-000000000000' })}\n`);
    } } } } },
    // Nothing else about a standalone job reads the binding's repository ID, so only comparing the whole record sees it.
    bindingReplaced: { expected: unavailable('Codex job recheck'), options: { codex: { change: { at: 'observation', apply: ({ binding }) => {
      const record = JSON.parse(readFileSync(binding, 'utf8'));
      writeFileSync(binding, JSON.stringify({ ...record, repositoryId: 'R_replaced' }));
    } } } } },
    helperOpensRootFile: { expected: unavailable('sample comparison'), options: { codex: { change: { at: 'between-samples', apply: ({ launchRoot, rows }) => {
      rows.find(({ pid }) => pid === NODE_REPL_PID)?.openFiles?.push(join(launchRoot, 'notes.txt'));
    } } } } },
    descriptorUnreadable: { options: { codex: { processes: () => [{ pid: NODE_REPL_PID, openFilesError: 'EACCES' }] } }, expected: { code: 1, tip: 'local',
      line: `Root update unavailable: terminal worktree activity could not be verified (stage: working directories; terminal: t5; pid: ${NODE_REPL_PID}; errno: EACCES).` } },
  });
});

// new behaviour: the Linux process reader reports the running image's own metadata, not that of the /proc link to it, and the
// path of every open file. Oracle: the image Node names as its own and a file this test holds open. Recurring cost: none.
test('607 the Linux process reader reports the owner, mode and open files of a running process', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  /** @type {Record<string, unknown>} */
  const module = await import('./coordinator.mjs');
  assert.equal(typeof module.openLinuxProcess, 'function', 'coordinator.mjs exports openLinuxProcess');
  const open = /** @type {(pid: number) => { imageStat: () => { uid: number, mode: number, file: boolean }, openFiles: () => string[], close: () => void }} */ (module.openLinuxProcess);
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-open-files-')));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const path = join(folder, 'held.txt');
  const held = openSync(path, 'w');
  t.after(() => closeSync(held));
  const reader = open(process.pid);
  t.after(() => reader.close());
  const { uid, mode, file } = reader.imageStat();
  const image = statSync(process.execPath);
  assert.deepStrictEqual({ uid, permissions: mode & 0o7777, file }, { uid: image.uid, permissions: image.mode & 0o7777, file: true });
  assert.ok(reader.openFiles().includes(path), 'the open file is listed by its path');
});

// new behaviour: only the settled job's own wait timer, `sleep` under its exact name and parent in its worktree, is exempt.
// existing behaviour: the same holds for a settled Codex job. Recurring cost: four settled follow-main fixtures in process, no
// network.
test("ANTI-REGRESSION: a settled job's wait timer does not hold main, but a same-parent -wait terminal running real work does", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const timer = await settledJobFollow(t, { wait: 'timer' });
  const realWork = await settledJobFollow(t, { wait: 'work' });
  const codexTimer = await settledJobFollow(t, { codex: {}, wait: 'timer' });
  const codexRealWork = await settledJobFollow(t, { codex: {}, wait: 'work' });
  assert.deepStrictEqual({ timer: timer.code, realWork: realWork.code, codexTimer: codexTimer.code, codexRealWork: codexRealWork.code },
    { timer: 0, realWork: 7, codexTimer: 0, codexRealWork: 7 },
    `timer: ${timer.line}\nreal work: ${realWork.line}\nCodex timer: ${codexTimer.line}\nCodex real work: ${codexRealWork.line}`);
});

// The line follow-main prints when it cannot read job terminal t5 of the job inventory, for `cause`.
const unreadJob = (cause) => `Root update unavailable: terminal worktree activity could not be verified (stage: job inventory; terminal: t5; cause: ${cause}).`;

// new behaviour: Codex 0.177 shows a live job with no foreground; only its proven process makes it the job that holds the root
test('331 a root update holds on a live Codex job Herdr shows with no foreground only on its proven process', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const proven = await settledJobFollow(t, { runtime: 'codex', foreground: 'none', prove: codexProcessProof().prove });
  assert.deepStrictEqual({ code: proven.code, line: proven.line },
    { code: 7, line: 'Root update held: the live job in terminal t5 is running: its workflow version predates settled root updates.' });
  const unproven = await settledJobFollow(t, { runtime: 'codex', foreground: 'none', prove: codexProcessProof(0).prove });
  assert.deepStrictEqual({ code: unproven.code, line: unproven.line }, { code: 1, line: unreadJob('Codex process unproven') });
});

// existing behaviour: the root update holds on every captured Codex record, working, idle or done, since none of them
// is pinned to a workflow version. Oracle: the settlement predicate of card #607, whose first fact is the pin. Recurring cost: one settled follow-main fixture per captured Codex record, no network.
test('443 a root update holds on a live Codex 0.177 job as Herdr prints it, working or done', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const CODEX_HELD = { code: 7, line: 'Root update held: the live job in terminal t5 is running: its workflow version predates settled root updates.' };
  const ROOT_UPDATE = { 'codex working': CODEX_HELD, 'codex idle': CODEX_HELD, 'codex done': CODEX_HELD };
  for (const entry of CAPTURED_RECORDS.filter((captured) => captured.runtime === 'codex')) {
    const name = capturedName(entry);
    const expected = ROOT_UPDATE[`${entry.runtime} ${entry.detail.status.state}`];
    assert.ok(expected, `${name}: no expected root-update outcome`);
    assert.equal('foreground' in entry.detail, false, name);
    const { code, line } = await settledJobFollow(t, { runtime: 'codex', foreground: 'none', prove: codexProcessProof().prove, native: { detail: entry.detail, row: entry.row } });
    assert.deepStrictEqual({ code, line }, expected, name);
  }
});

// new behaviour: a job terminal the root update cannot read, or that the two listings disagree about, is named with its cause
test('331 a root update names the job terminal it cannot read and why', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // A Codex record with no foreground whose argv is not the launch form cannot be read as a job.
  /** @type {Parameters<typeof settledJobFollow>[1]} */
  const bare = { runtime: 'codex', foreground: 'none', record: 'label-only', prove: codexProcessProof().prove };
  /** @type {[string, Parameters<typeof settledJobFollow>[1], string][]} */
  const rows = [
    ['launch form missing', bare, 'record unreadable'],
    ['launch form missing in an enrolled project', { ...bare, home: true }, 'record unreadable'],
    ['listings disagree', { inventory: 'disagree' }, 'listings disagree'],
    // new behaviour: a job-labelled row with an address but a repeated entry or no folder is named with its cause.
    ['repeated row', { inventory: 'duplicate' }, 'duplicate record'],
    ['row with no folder', { inventory: 'no-folder' }, 'record unreadable'],
  ];
  for (const [row, options, cause] of rows) {
    const { code, line } = await settledJobFollow(t, options);
    assert.deepStrictEqual({ code, line }, { code: 1, line: unreadJob(cause) }, row);
  }
  // An address outside Herdr's plain form is printed as `unprintable`, never as given.
  const { code, line } = await settledJobFollow(t, { inventory: 'unprintable' });
  assert.deepStrictEqual({ code, line }, { code: 1, line: unreadJob('listings disagree').replace('terminal: t5', 'terminal: unprintable') },
    'an address with an escape character and a space');
});

// The report and tip of a follow-main that a live Windows job t5 holds with the named `reason`.
const windowsJobHeld = (reason) => ({ code: 7, line: `Root update held: the live job in terminal t5 is running: ${reason}.`, tip: 'local' });

// new behaviour: on Windows a pinned job holds the root with a named reason until its launcher and Claude child are bound to
// its pin and settle in its own worktree; an unreadable claim or native observation leaves the update unavailable.
test('ANTI-REGRESSION: on Windows a pinned Claude job holds main until its launcher and Claude child are bound and settled in its own worktree', async (t) => {
  /** @type {Record<string, Parameters<typeof settledJobFollow>[1]>} */
  const rows = {
    rootScriptLauncher: { windows: { script: 'root' } },
    noncanonicalMark: { mark: 'case' },
    markOutsideStore: { mark: 'outside' },
    labelOnlyRestored: { record: 'label-only' },
    nativeArgvDiffers: { windows: { argv: 'stale' } },
    imageDiffersFromNode: { windows: { node: 'portable' } },
    foreignImage: { windows: { image: 'foreign' } },
    twoChildren: { windows: { children: 'two' } },
    childNotClaude: { windows: { children: 'not-claude' } },
    childEnvOtherRoot: { environ: 'other-root' },
    childEnvTwoMarks: { environ: 'two-marks' },
    claudeAtRoot: { windows: { claudeAt: 'root' } },
    toolAtRoot: { windows: { toolAt: 'root' } },
    caseOnlySibling: { windows: { claudeAt: 'case-sibling' } },
    otherCardsWorktree: { worktree: 'both', windows: { claudeAt: 'other-card' } },
    launcherInOtherCardsWorktree: { worktree: 'both', windows: { launcherAt: 'other-card' } },
    launcherInProjectSubfolder: { windows: { launcherAt: 'subfolder' } },
    // The worktree is chosen by the card the verified launch names; a terminal label that disagrees holds.
    // The launch's card is read only from its leading environment words, and its text must be the label's own.
    launchCardOnlyInClaudeArguments: { windows: { launchCard: 'claude-argument-only' } },
    launchCardNoncanonical: { windows: { launchCard: 'noncanonical' } },
    launchCardDiffersFromLabel: { worktree: 'both', windows: { labelCard: 9, claudeAt: 'other-card', launcherAt: 'other-card' } },
    labelCardNoncanonical: { windows: { labelCard: '05' } },
    // A registered worktree that resolves to the project root never settles a job.
    worktreeResolvesToRoot: { windows: { junction: true, claudeAt: 'root', toolAt: 'root' } },
    // A stale record's network program is never resolved: the argv comparison fails first.
    staleRecordNetworkProgram: { windows: { node: 'network', argv: 'stale', longPath: (path) => {
      if (path.startsWith('\\\\')) throw new Error('network access');
      return win32.normalize(path);
    } } },
    startup: { worktree: 'none' },
    noMarker: { marker: null },
    codex: { runtime: 'codex' },
    macOS: { platform: 'darwin' },
    wrongPin: { record: 'wrong-pin' },
    deniedProbe: { windows: { probe: 'denied' } },
    malformedLaunches: { windows: { probe: 'malformed-launches' } },
    duplicateLaunch: { windows: { probe: 'duplicate-launch' } },
    changedSample: { windows: { probe: 'changed-sample' } },
  };
  const observed = {};
  let wrongPin = { mark: '', label: '' };
  for (const [row, options] of Object.entries(rows)) {
    const { code, line, tip, mark, label } = await settledJobFollow(t, { platform: 'win32', ...options });
    observed[row] = { code, line, tip };
    if (row === 'wrongPin') wrongPin = { mark, label };
  }
  const notBound = windowsJobHeld('its live process is not bound to its recorded workflow version');
  const notSettled = windowsJobHeld('not yet settled in its worktree');
  const unavailable = { code: 1, line: 'Root update unavailable: terminal worktree activity could not be verified (stage: native process observation).', tip: 'local' };
  assert.deepStrictEqual(observed, {
    rootScriptLauncher: notBound,
    noncanonicalMark: notBound,
    markOutsideStore: notBound,
    labelOnlyRestored: notBound,
    nativeArgvDiffers: notBound,
    imageDiffersFromNode: notBound,
    foreignImage: notBound,
    twoChildren: notBound,
    childNotClaude: notBound,
    childEnvOtherRoot: notBound,
    childEnvTwoMarks: notBound,
    claudeAtRoot: notSettled,
    toolAtRoot: notSettled,
    caseOnlySibling: notSettled,
    otherCardsWorktree: notSettled,
    launcherInOtherCardsWorktree: notSettled,
    launcherInProjectSubfolder: notSettled,
    launchCardOnlyInClaudeArguments: notSettled,
    launchCardNoncanonical: notSettled,
    launchCardDiffersFromLabel: notSettled,
    labelCardNoncanonical: notSettled,
    worktreeResolvesToRoot: notSettled,
    staleRecordNetworkProgram: notBound,
    startup: notSettled,
    noMarker: windowsJobHeld('its workflow version predates settled root updates'),
    codex: windowsJobHeld('Codex jobs hold the root in this release'),
    macOS: windowsJobHeld('settled root updates are verified only on Linux and Windows in this release'),
    // follow-main prints each report line cut to its 300-character report cap, which a long checkout path reaches.
    wrongPin: { code: 1, tip: 'local',
      line: `Root update unavailable: its record t5 carries the workflow root mark ${wrongPin.mark} but the fabraik.workflow label ${wrongPin.label}.`.slice(0, 300) },
    deniedProbe: unavailable,
    malformedLaunches: unavailable,
    duplicateLaunch: unavailable,
    changedSample: unavailable,
  });
});

// new behaviour: a settled Windows job no longer holds a non-contract root update, whether Herdr reports its launcher waiting
// at the project root or its Claude as the foreground, and a home advances past one in its enrolled project.
test('on Windows follow-main advances past a settled pinned Claude job whichever of its launcher or Claude Herdr reports as the foreground', async (t) => {
  /** @type {Record<string, Parameters<typeof settledJobFollow>[1]>} */
  const rows = {
    launcherForeground: { windows: { node: 'alias' } },
    claudeForeground: { windows: { launcherAt: 'worktree', foreground: 'claude' } },
    enrolledProject: { home: true },
    cardWordAmongClaudeArguments: { windows: { launchCard: 'repeated-in-claude' } },
  };
  const observed = {};
  const reports = [];
  for (const [row, options] of Object.entries(rows)) {
    const { code, line, tip } = await settledJobFollow(t, { platform: 'win32', ...options });
    observed[row] = { code, tip };
    reports.push(`${row}: ${line}`);
  }
  const advanced = { code: 0, tip: 'fetched' };
  assert.deepStrictEqual(observed, { launcherForeground: advanced, claudeForeground: advanced, enrolledProject: advanced, cardWordAmongClaudeArguments: advanced }, reports.join('\n'));

  const held = await settledJobFollow(t, { platform: 'win32', home: true, windows: { script: 'root' } });
  assert.deepStrictEqual({ code: held.code, line: held.line, tip: held.tip }, {
    code: 7, tip: 'local',
    line: 'Root update held: a live job of project enrolled is running in terminal t5: its live process is not bound to its recorded workflow version.',
  });
});

// new behaviour: Claude's working folder spelt by its worktree's 8.3 alias resolves to that worktree, so the job settles,
// while a real sibling folder outside the worktree still holds.
test('short name: on Windows a settled pinned Claude job reached through its worktree\'s 8.3 alias advances main and a foreign path holds',
  { skip: process.platform !== 'win32' && 'only Windows gives a folder an 8.3 short name' }, async (t) => {
    const volume = realpathSync.native(mkdtempSync(join(tmpdir(), 'coordinator-short-name-')));
    t.after(() => rmSync(volume, { recursive: true, force: true }));
    if (shortAlias(t, volume) === undefined) return;
    const longPath = (path) => windowsSettlementPath(path);
    const shortAliasWorktree = await settledJobFollow(t, { platform: 'win32', windows: { claudeAt: 'alias', longPath } });
    const foreignPath = await settledJobFollow(t, { platform: 'win32', windows: { claudeAt: 'foreign', longPath } });
    assert.deepStrictEqual({
      shortAliasWorktree: { code: shortAliasWorktree.code, tip: shortAliasWorktree.tip },
      foreignPath: { code: foreignPath.code, line: foreignPath.line, tip: foreignPath.tip },
    }, {
      shortAliasWorktree: { code: 0, tip: 'fetched' },
      foreignPath: windowsJobHeld('not yet settled in its worktree'),
    }, `short alias: ${shortAliasWorktree.line}`);
  });

// new behaviour: a late Windows observation overrides stale Herdr foreground activity.
test('coordinator holds main for an uncached Windows worktree command', async (t) => {
  const root = workflowRepository(t);
  const localOid = pinGit(root, 'rev-parse', 'refs/heads/main');
  const fetchedOid = advanceMain(root, 'M2');
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-windows-manual-')));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const worktree = join(scratch, 'job');
  const sibling = join(scratch, 'job-copy');
  const home = join(scratch, 'account');
  mkdirSync(sibling);
  mkdirSync(home);
  pinGit(root, 'branch', 'job/9', localOid);

  // Git still acts on the host paths. Only Windows-facing folder observations need projection.
  const windowsPath = (path) => process.platform === 'win32' ? path : win32.normalize('C:' + path);
  const projectRoot = windowsPath(root);
  const outside = windowsPath(scratch);
  const worktreeFolder = windowsPath(worktree);
  const commandFolder = windowsPath(join(worktree, 'scripts'));
  const siblingFolder = windowsPath(sibling);
  const accountHome = windowsPath(home);
  const interpreter = win32.join(accountHome, '.local', 'share', 'fabraik', 'root-observer', 'Scripts', 'python.exe');
  const redirectedInterpreter = win32.join(outside, 'python.exe');

  const address = 't9';
  const creatorPid = 4000;
  const shellPid = 4100;
  const wrapperPid = 4101;
  const commandPid = 4102;
  const birth = 1795725665;
  const image = 'powershell.exe';
  const promptArgv = WINDOWS_RESTORED.foreground.argv;
  const arbitraryCommand = 'Start-Sleep -Seconds 30';
  const arbitraryArgv = [...promptArgv.slice(0, 3), arbitraryCommand];
  const malformedSecret = 'fixture-private-malformed-output-4102';
  const protectedSecret = 'fixture-private-native-argv-4100';
  const held = /\bterminal t9\b/i;
  const unavailable = /^Root update unavailable: terminal worktree activity could not be verified \(stage: native process observation\)\.$/;
  const setupUnavailable = /^Root update unavailable: .+/;
  const cases = [
    { name: 'retained labelled prompt with cached child after the verified prompt returns', kind: 'retained idle', code: 0, reason: ROOT_ADVANCED },
    { name: 'cached outside when a native command enters the worktree', kind: 'late command', code: 7, reason: held },
    { name: 'cached inside after the verified prompt returns', kind: 'idle', code: 0, reason: ROOT_ADVANCED },
    { name: 'arbitrary same-process PowerShell command in the worktree', kind: 'arbitrary command', code: 7, reason: held },
    { name: 'active command in an unrelated sibling with the same path prefix', kind: 'outside', code: 0, reason: ROOT_ADVANCED },
    { name: 'both snapshots agree on a creator absent from the holder inventory', kind: 'wrong creator', code: 1, reason: unavailable },
    { name: 'native command birth changes between snapshots', kind: 'changed birth', code: 1, reason: unavailable },
    { name: 'reachable intermediate process lacks required identity', kind: 'incomplete ancestry', code: 1, reason: unavailable },
    { name: 'scoped command directory is missing', kind: 'missing directory', code: 1, reason: unavailable },
    { name: 'interpreter is missing', kind: 'missing provider', code: 1, reason: setupUnavailable },
    { name: 'interpreter resolves outside its fixed location', kind: 'redirected provider', code: 1, reason: setupUnavailable },
    { name: 'native process probe fails', kind: 'failed provider', code: 1, reason: unavailable },
    { name: 'native output is malformed', kind: 'malformed output', code: 1, reason: unavailable },
    { name: 'native output contains a protected field', kind: 'protected field', code: 1, reason: unavailable },
    { name: 'branch changes after native probe', kind: 'idle', late: 'branch', code: 7, reason: /root is not attached to main/ },
    { name: 'local tip changes after native probe', kind: 'idle', late: 'local', code: 7, reason: /recorded main refs no longer match/ },
    { name: 'tracking tip changes after native probe', kind: 'idle', late: 'tracking', code: 7, reason: /recorded main refs no longer match/ },
    { name: 'root becomes dirty after native probe', kind: 'idle', late: 'dirty', code: 7, reason: /root checkout is dirty/ },
    // existing behaviour: a launch folder that cannot be read for a reason other than being missing keeps refusing the write.
    { name: 'launch folder cannot be read', kind: 'outside', launch: win32.join(outside, 'locked'), code: 1, reason: unavailable },
    // new behaviour: a deleted launch folder is judged by its nearest existing ancestor.
    { name: 'deleted launch folder outside every worktree', kind: 'outside', launch: win32.join(outside, 'removed-job', 'src'), code: 0, reason: ROOT_ADVANCED },
    { name: 'deleted launch folder inside the worktree', kind: 'outside', launch: win32.join(worktreeFolder, 'removed', 'src'), code: 7, reason: held },
  ];

  const observations = [];
  for (const scenario of cases) {
    const { kind } = scenario;
    pinGit(root, 'reset', '--hard', localOid);
    pinGit(root, 'worktree', 'add', worktree, 'job/9');
    const job = jobFixture({ root: projectRoot, spaces: [space('spproject1', basename(root), [], null, projectRoot)], pages: [] });
    job.details.t0 = { ...WINDOWS_RUNNING, address: 't0', cwd: projectRoot };
    const launchFolder = scenario.launch ?? (kind === 'idle' || kind === 'retained idle' ? worktreeFolder : outside);
    const cachedForeground = kind === 'idle' || kind === 'retained idle'
      ? { name: 'node.exe', pid: commandPid, cwd: commandFolder, argv: [WINDOWS_NODE, 'task.mjs'] }
      : { name: image, pid: shellPid, cwd: outside, argv: promptArgv };
    job.terminals.push({ address, cwd: launchFolder, state: 'live' });
    job.details[address] = {
      ...WINDOWS_RESTORED, address, pid: shellPid, cwd: launchFolder, labels: kind === 'retained idle' ? workflowLabels(localOid) : {},
      argv: kind === 'arbitrary command' ? arbitraryArgv : WINDOWS_RESTORED.argv, foreground: cachedForeground,
    };

    let locked = false;
    let ancestryComplete = false;
    const events = [];
    const launches = [];
    const record = (name) => events.push({ name, locked });
    const capLock = async (work) => {
      locked = true;
      try {
        return await work();
      } finally {
        locked = false;
      }
    };
    const git = (args) => {
      if (isFastForward(args)) {
        record('merge');
        if (scenario.late) throw new Error('test fixture blocked late-state merge');
      }
      const stdout = execFileSync('git', args, { cwd: root, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
      if (scenario.late && events.some(({ name }) => name === 'native probe')) {
        const command = args.join(' ');
        if (scenario.late === 'branch' && command === 'symbolic-ref --quiet --no-recurse HEAD') return 'refs/heads/job/9\n';
        if (scenario.late === 'local' && command === 'rev-parse --verify refs/heads/main') return fetchedOid + '\n';
        if (scenario.late === 'tracking' && command === 'rev-parse --verify refs/remotes/origin/main') return localOid + '\n';
        if (scenario.late === 'dirty' && command === 'status --porcelain --untracked-files=all --ignore-submodules=none') return '?? synthetic\n';
      }
      if (args[0] === 'merge-base' && args[1] === '--is-ancestor') {
        record('ancestry');
        ancestryComplete = true;
      }
      if (args[0] === 'worktree' && args[1] === 'list') {
        if (stdout.includes('refs/heads/job/9')) record('registered worktree');
        return process.platform === 'win32' ? stdout : stdout.replace(/(^|\0)worktree ([^\0]+)/g,
          (_, start, path) => start + 'worktree ' + windowsPath(path));
      }
      if (process.platform !== 'win32' && args.join(' ') === 'rev-parse --show-toplevel') return windowsPath(stdout.trimEnd()) + '\n';
      return stdout;
    };
    const hc = async (args) => {
      if (args.join(' ') === 'server status --json') {
        record('holder inventory');
        const holders = [{ pid: creatorPid, current: false, instance: 'fixture-holder', terminals: 1 }];
        return { code: 0, stdout: JSON.stringify({ holder: null, holders }), stderr: '' };
      }
      const reply = await job.hc(args);
      if (args[0] === 'ls' && JSON.parse(reply.stdout).terminals.some((terminal) => terminal.address === address)) record('candidate census');
      if (args[0] === 'get' && args[1] === address) record('candidate detail');
      return reply;
    };
    const manualProcessOps = {
      accountHome: () => accountHome,
      resolveWindowsPath(path, pathKind) {
        const absolute = win32.normalize(path);
        if (pathKind === 'file' && absolute === interpreter) {
          record('interpreter resolution');
          if (kind === 'missing provider') throw Object.assign(new Error(malformedSecret), { code: 'ENOENT' });
          return kind === 'redirected provider' ? redirectedInterpreter : interpreter;
        }
        if (pathKind === 'directory' && absolute === commandFolder) record('command directory');
        if (pathKind === 'directory' && absolute === win32.join(outside, 'locked')) throw Object.assign(new Error(malformedSecret), { code: 'EACCES' });
        const missing = [win32.join(outside, 'removed-job', 'src'), win32.join(outside, 'removed-job'),
          win32.join(worktreeFolder, 'removed', 'src'), win32.join(worktreeFolder, 'removed')];
        if (pathKind === 'directory' && missing.includes(absolute)) throw Object.assign(new Error(malformedSecret), { code: 'ENOENT' });
        if (pathKind === 'directory' && [projectRoot, outside, worktreeFolder, commandFolder, siblingFolder, accountHome].includes(absolute)) return absolute;
        throw new Error('unexpected native path resolution');
      },
      /** @param {string} tool @param {string[]} argv @param {string} [input] */
      run(tool, argv, input) {
        record('native probe');
        launches.push({ tool, argv, input });
        if (kind === 'failed provider') return { status: 1, stdout: '', stderr: malformedSecret };
        if (kind === 'malformed output') return { status: 0, stdout: '{"error":"' + malformedSecret, stderr: '' };

        const idle = kind === 'idle' || kind === 'retained idle' ? ancestryComplete : kind === 'late command' && !ancestryComplete;
        const observedCreator = kind === 'wrong creator' ? creatorPid + 1 : creatorPid;
        const roots = [{ pid: shellPid, creatorPid: observedCreator, creatorBirth: birth - 1, verified: true, idle }];
        /** @type {{rootPid: number, pid: number, ppid: number, birth?: number, image: string}[]} */
        const before = [{ rootPid: shellPid, pid: shellPid, ppid: observedCreator, birth, image }];
        const directories = [];
        if (!idle) {
          directories.push({ pid: shellPid, path: kind === 'arbitrary command' ? commandFolder : outside });
          if (kind !== 'arbitrary command') {
            before.push({ rootPid: shellPid, pid: wrapperPid, ppid: shellPid,
              birth: kind === 'incomplete ancestry' ? undefined : birth + 1, image: 'cmd.exe' });
            before.push({ rootPid: shellPid, pid: commandPid, ppid: wrapperPid, birth: birth + 2, image: 'node.exe' });
            directories.push({ pid: wrapperPid, path: outside });
            if (kind !== 'missing directory') directories.push({ pid: commandPid, path: kind === 'outside' ? siblingFolder : commandFolder });
          }
        }
        if (kind === 'protected field') Object.assign(before[0], { argv: [...promptArgv, protectedSecret] });
        const after = structuredClone(before);
        if (kind === 'changed birth') after[2].birth = birth + 3;
        return { status: 0, stdout: JSON.stringify({ before, after, roots, directories, launches: [] }), stderr: '' };
      },
    };
    const result = await followMain({
      root: projectRoot, herdrApp: job.herdrApp, hc, parent: 't0', capLock, git, print: (line) => job.lines.push(line),
      platform: 'win32', localOid, fetchedOid, manualProcessOps,
    });
    const state = (path) => ({ head: pinGit(path, 'rev-parse', 'HEAD'), status: pinGit(path, 'status', '--porcelain') });
    observations.push({
      scenario, result, events, launches, lines: job.lines, rootState: state(root), worktreeState: state(worktree),
      branch: pinGit(root, 'symbolic-ref', '--quiet', '--no-recurse', 'HEAD'),
      main: pinGit(root, 'rev-parse', 'refs/heads/main'), originMain: pinGit(root, 'rev-parse', 'refs/remotes/origin/main'),
    });
    pinGit(root, 'worktree', 'remove', '--force', worktree);
  }

  // Preserve the full baseline observation even when the first stale-foreground assertion fails.
  for (const { scenario, result, events, main } of observations) {
    t.diagnostic(scenario.name + ': status ' + result + ', merges ' + events.filter(({ name }) => name === 'merge').length
      + ', main ' + (main === localOid ? 'original' : main === fetchedOid ? 'fetched' : main));
  }
  for (const { scenario, result, events, launches, lines, rootState, worktreeState, branch, main, originMain } of observations) {
    const { name, kind, code, reason } = scenario;
    assert.equal(result, code, name);
    assert.equal(lines.length, 1, name);
    assertRootFollowReport(lines[0], reason);
    assert.ok(lines[0].length <= 300, name);
    for (const privateValue of [malformedSecret, protectedSecret, commandFolder, siblingFolder, arbitraryCommand, promptArgv[3], interpreter]) {
      assert.ok(!lines[0].includes(privateValue), name + ': private native evidence stays out of the result');
    }
    const rootTip = code === 0 ? fetchedOid : localOid;
    assert.deepEqual(rootState, { head: rootTip, status: '' }, name);
    assert.deepEqual(worktreeState, { head: localOid, status: '' }, name);
    assert.equal(branch, 'refs/heads/main', name);
    assert.equal(main, rootTip, name);
    assert.equal(originMain, fetchedOid, name);
    const merges = events.filter((event) => event.name === 'merge');
    assert.deepEqual(merges, code === 0 ? [{ name: 'merge', locked: true }] : [], name);

    const ancestry = events.findIndex((event) => event.name === 'ancestry');
    const holderStatus = events.findIndex((event) => event.name === 'holder inventory');
    const resolution = events.findIndex((event) => event.name === 'interpreter resolution');
    assert.ok(ancestry >= 0 && resolution > ancestry, name);
    assert.ok(events.slice(ancestry).every((event) => event.locked), name);
    const censusEnd = holderStatus < 0 ? resolution : holderStatus;
    for (const fresh of ['registered worktree', 'candidate census', 'candidate detail']) {
      assert.ok(events.slice(ancestry + 1, censusEnd).some((event) => event.name === fresh), name + ': fresh ' + fresh);
    }
    if (kind === 'missing provider' || kind === 'redirected provider') {
      assert.equal(launches.length, 0, name);
      continue;
    }
    assert.equal(launches.length, 1, name);
    const [{ tool, argv, input }] = launches;
    assert.equal(tool, interpreter, name);
    assert.deepEqual(argv.slice(0, 4), ['-I', '-B', '-S', '-c'], name);
    assert.equal(argv.length, 5, name);
    assert.ok(typeof argv[4] === 'string' && argv[4].trim().length > 0, name);
    assert.ok(typeof input === 'string', name);
    assert.deepEqual(JSON.parse(input), { holders: [creatorPid], terminals: [{ address, pid: shellPid }], launches: [] }, name);
    const probe = events.findIndex((event) => event.name === 'native probe');
    assert.ok(holderStatus > ancestry && probe > holderStatus && probe > resolution, name);
    if (code === 0) assert.ok(events.indexOf(merges[0]) > probe, name);
    if (kind === 'wrong creator') assert.ok(!events.slice(probe + 1).some((event) => event.name === 'command directory'), name);
  }
});

// Python that loads the embedded Windows observer's definitions into `scope` without invoking its command-line entry point.
const OBSERVER_HARNESS = String.raw`
import ast
import sys

probe = ast.parse(sys.stdin.read())
assert isinstance(probe.body[-1], ast.Try)
probe.body.pop()
scope = {"__name__": "fixture"}
exec(compile(probe, "<embedded Windows observer>", "exec"), scope)
`;

// Python for the fake Windows kernel the observer tests share: three synthetic processes, their creation times and
// handles, and `install_kernel(image)`, which installs it with the test's own native image query.
const OBSERVER_KERNEL = String.raw`
import ctypes
from ctypes import wintypes
import io
import json
import os
from types import SimpleNamespace

events = []
epochs = {90: 1_700_000_000, 91: 1_700_000_001, 92: 1_700_000_002}
filetimes = {90: 133_444_736_000_000_000, 91: 133_444_736_010_000_000, 92: 133_444_736_020_000_000}
handles = {}

def open_process(rights, inherit, pid):
    assert rights == 0x101000 and not inherit and pid in epochs
    handle = pid + 1000
    assert handle not in handles
    handles[handle] = pid
    events.append(("open", pid))
    return handle

def wait(handle, interval):
    assert handle in handles and interval == 0
    events.append(("live", handles[handle]))
    return 258

def times(handle, creation, *_unused):
    value = filetimes[handles[handle]]
    created = ctypes.cast(creation, ctypes.POINTER(wintypes.FILETIME)).contents
    created.dwLowDateTime = value & 0xffffffff
    created.dwHighDateTime = value >> 32
    return True

def close(handle):
    events.append(("close", handles.pop(handle)))
    return True

class Call:
    def __init__(self, function):
        self.function = function

    def __call__(self, *args):
        return self.function(*args)

def install_kernel(image):
    kernel = SimpleNamespace(OpenProcess=Call(open_process), WaitForSingleObject=Call(wait), GetProcessTimes=Call(times),
                             QueryFullProcessImageNameW=Call(image), CloseHandle=Call(close))
    ctypes.WinDLL = lambda *_args, **_kwargs: kernel

sys.platform = "win32"
os.environ["HC_TERMINAL_SOCKET"] = "fixture"
`;

/**
 * Runs `fixture` in the scope of the embedded Windows observer under the account's Python, undefined where it is missing.
 * @param {string} fixture
 */
function runWindowsObserver(fixture) {
  const coordinatorSource = readFileSync(new URL('./coordinator.mjs', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const probe = coordinatorSource.split('const WINDOWS_MANUAL_PROBE = String.raw`\n', 2)[1]?.split('\n`;', 1)[0];
  assert.ok(probe, 'the embedded Windows observer must be present');
  const interpreter = process.platform === 'win32'
    ? join(userInfo().homedir, '.local', 'share', 'fabraik', 'root-observer', 'Scripts', 'python.exe')
    : 'python3';
  const result = spawnSync(interpreter, ['-I', '-B', '-S', '-c', OBSERVER_HARNESS + fixture], {
    input: probe, encoding: 'utf8', timeout: 15_000, windowsHide: true,
  });
  return /** @type {NodeJS.ErrnoException | undefined} */ (result.error)?.code === 'ENOENT' ? undefined : result;
}

test('Windows observer uses verified package files and synthetic process identities', async (t) => {
  const run = (name, fixture) => t.test(name, (subtest) => {
    const result = runWindowsObserver(fixture);
    if (!result) {
      subtest.skip('Python interpreter for the Windows observer fixture is missing');
      return;
    }
    if (result.stdout) subtest.diagnostic(result.stdout.trimEnd());
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
  });

  await run('loads only the verified package and refuses redirected package children', String.raw`
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

with TemporaryDirectory(prefix="observer-package-") as tmp:
    root = Path(tmp).resolve()
    sys.executable = str(root / "Scripts" / "python.exe")
    Path(sys.executable).parent.mkdir()
    Path(sys.executable).touch()
    (root / "pyvenv.cfg").write_text("include-system-site-packages = false\n", encoding="utf-8")
    package = root / "Lib" / "site-packages" / "psutil"
    package.mkdir(parents=True)
    marker = root / "initialized"
    (package / "__init__.py").write_text(
        f"from pathlib import Path\nPath({str(marker)!r}).touch()\nfrom .version import __version__\n",
        encoding="utf-8",
    )
    (package / "version.py").write_text('__version__ = "7.2.2"\n', encoding="utf-8")
    entry = package / "unused.txt"
    entry.write_text("package fixture", encoding="utf-8")
    destination = root / "data.txt"
    destination.write_text("redirect fixture", encoding="utf-8")

    sys.platform = "win32"
    original_path = sys.path[:]
    assert scope["load_psutil"]().__version__ == "7.2.2", "The package must support its relative import"
    assert sys.path == original_path, "Loading the verified package must leave sys.path unchanged"
    marker.unlink()
    sys.modules.pop("psutil.version", None)
    sys.modules.pop("psutil", None)

    original_resolve = Path.resolve

    def resolve(path, *args, **kwargs):
        if path == entry:
            return destination
        return original_resolve(path, *args, **kwargs)

    with patch.object(Path, "resolve", resolve):
        try:
            scope["load_psutil"]()
        except OSError:
            pass
        else:
            raise AssertionError("The loader must reject a package child that resolves elsewhere")
    assert not marker.exists(), "The initializer must not run before rejecting a redirected package child"
`);

  await run('confirms synthetic process identities and keeps their handles through final verification', OBSERVER_KERNEL + String.raw`
class FakeProcess:
    def __init__(self, pid):
        assert pid in epochs
        self.pid = pid

    def create_time(self):
        return epochs[self.pid]

    def environ(self):
        events.append(("read", self.pid, "terminal tag"))
        return {"HC_TERMINAL_ID": "t1", "HC_TERMINAL_SOCKET": "fixture"}

    def cwd(self):
        events.append(("read", self.pid, "working directory"))
        return r"C:\example\project"

    def cmdline(self):
        events.append(("read", self.pid, "argv"))
        return ["node.exe"]

def table():
    events.append(("snapshot",))
    return {90: (80, "holder.exe"), 91: (90, "node.exe"), 92: (91, "worker.exe")}

def image(handle, flags, buffer, size):
    path = ctypes.create_unicode_buffer(r"C:\Program Files\nodejs\node.exe")
    ctypes.memmove(buffer, path, ctypes.sizeof(path))
    ctypes.cast(size, ctypes.POINTER(wintypes.DWORD)).contents.value = len(path) - 1
    return True

install_kernel(image)
scope["process_table"] = table
scope["load_psutil"] = lambda: SimpleNamespace(Process=FakeProcess)
request = json.dumps({"holders": [90], "terminals": [{"pid": 91, "address": "t1"}], "launches": []})
sys.stdin = io.StringIO(request)
sample = scope["observe"]()

assert sample["before"] == sample["after"] and [row["pid"] for row in sample["before"]] == [91, 92]
assert [row["pid"] for row in sample["directories"]] == [91, 92]
first_read = next(index for index, event in enumerate(events) if event[0] == "read")
before_activity = events[:first_read]
assert before_activity.count(("snapshot",)) >= 2, "Confirm the scoped tree before observing activity"
assert {event[1] for event in before_activity if event[0] == "open"} == set(epochs), "Hold all scoped handles before activity"
last_snapshot = max(index for index, event in enumerate(events) if event[0] == "snapshot")
first_close = next(index for index, event in enumerate(events) if event[0] == "close")
assert first_close > last_snapshot, "Keep the handles through the final metadata snapshot"
assert {event[1] for event in events[last_snapshot + 1:first_close] if event[0] == "live"} == set(epochs), (
    "Confirm each scoped identity after the final snapshot and before releasing the handles"
)
assert not handles, "Close all scoped handles when observation completes"

epochs[91] += 5
sys.stdin = io.StringIO(request)
events.clear()
try:
    scope["observe"]()
except OSError:
    pass
else:
    raise AssertionError("The observer must reject a mismatched process birth")
assert not any(event[0] == "read" for event in events), "Reject a mismatched birth before reading activity"
assert not handles, "Close all scoped handles when observation rejects a mismatched birth"
`);
});

// new behaviour: the observer reads a settling launcher's native image and argv, and each direct child's raw workflow root
// entries, each under the held handle with its creation time confirmed around the read, and compares them across both reads.
test('Windows observer binds a settling launcher and its Claude child under the handle and creation checks', (t) => {
  const fixture = OBSERVER_KERNEL + String.raw`
IMAGE = r"C:\Program Files\nodejs\node.exe"
MARK = r"C:\r\.git\fabraik-workflow\0123456789abcdef0123456789abcdef01234567"
ARGV = [IMAGE, MARK + r"\scripts\coordinator.mjs", "launch-job", "FABRAIK_WORKFLOW_ROOT=" + MARK, "claude"]
ONE_MARK = "FABRAIK_WORKFLOW_ROOT=" + MARK + "\0PATH=C:\\Windows\0"

faults = set()
blocks = {92: ONE_MARK}
argv_reads = []

class FakeProcess:
    def __init__(self, pid):
        assert pid in epochs
        self.pid = pid

    def create_time(self):
        return epochs[self.pid]

    def environ(self):
        events.append(("read", self.pid, "environ"))
        if self.pid == 91:
            return {"HC_TERMINAL_ID": "t1", "HC_TERMINAL_SOCKET": "fixture"}
        # psutil's dictionary keeps one upper-cased entry per name.
        return {"FABRAIK_WORKFLOW_ROOT": MARK}

    def cwd(self):
        events.append(("read", self.pid, "working directory"))
        return r"C:\example\project"

    def cmdline(self):
        events.append(("read", self.pid, "argv"))
        argv_reads.append(self.pid)
        if "bump" in faults:
            faults.discard("bump")
            epochs[self.pid] += 5
        if "drift" in faults and len(argv_reads) > 1:
            return ARGV + ["--later"]
        return list(ARGV)

def raw_environ(pid):
    events.append(("read", pid, "raw environ"))
    return blocks[pid]

def table():
    events.append(("snapshot",))
    return {90: (80, "holder.exe"), 91: (90, "node.exe"), 92: (91, "claude.exe")}

def image(handle, flags, buffer, size):
    events.append(("read", handles[handle], "image"))
    if "zero image" in faults:
        return 0
    length = ctypes.cast(size, ctypes.POINTER(wintypes.DWORD)).contents
    path = ctypes.create_unicode_buffer(IMAGE)
    assert length.value >= len(path)
    ctypes.memmove(buffer, path, ctypes.sizeof(path))
    length.value = len(IMAGE)
    return True

install_kernel(image)
scope["process_table"] = table
psutil = SimpleNamespace(Process=FakeProcess, _psplatform=SimpleNamespace(cext=SimpleNamespace(proc_environ=raw_environ)))
scope["load_psutil"] = lambda: psutil
request = json.dumps({"holders": [90], "terminals": [{"pid": 91, "address": "t1"}], "launches": [91]})

def observe():
    events.clear()
    argv_reads.clear()
    sys.stdin = io.StringIO(request)
    return scope["observe"]()

def refused(fault, message):
    faults.add(fault)
    try:
        observe()
    except OSError:
        pass
    else:
        raise AssertionError(message)
    finally:
        faults.discard(fault)
    assert not handles, "Close all scoped handles when observation refuses: " + fault

sample = observe()
assert sample.get("launches") == [{"pid": 91, "image": IMAGE, "argv": ARGV, "children": [{"pid": 92, "workflow": [MARK]}]}], (
    "Report the launcher's native image and argv and its child's workflow root entries: " + repr(sample.get("launches"))
)
for read in [("read", 91, "image"), ("read", 91, "argv"), ("read", 92, "raw environ")]:
    assert read in events, "Read " + repr(read)
    own = [event for event in events if len(event) > 1 and event[1] == read[1]]
    for index, event in enumerate(own):
        if event == read:
            assert 0 < index < len(own) - 1 and own[index - 1] == own[index + 1] == ("live", read[1]), (
                "Confirm the creation time of the process around " + repr(read)
            )
for index, event in enumerate(events):
    if event == ("read", 91, "image"):
        # The creator's check that follows the next read would otherwise stand in for the launcher's own check.
        assert events[index - 1] == events[index + 1] == ("live", 91), (
            "Confirm the launcher's creation time immediately before and after its native image read: " + repr(events[index - 1:index + 2])
        )
assert not handles, "Close all scoped handles when observation completes"

refused("bump", "Refuse a launcher whose process changes inside its own argv read")
bumped = events.index(("read", 91, "argv"))
assert all(event == ("live", 91) for event in events[bumped + 1:] if event[0] != "close"), (
    "Refuse the changed launcher at its own argv read, before any later check or read"
)
epochs[91] -= 5

refused("zero image", "Refuse a launcher whose native image cannot be read, never falling back to its argv")
assert ("read", 91, "image") in events, "Read the native image of the launcher"

blocks[92] = "FABRAIK_WORKFLOW_ROOT=" + MARK + "\0fabraik_workflow_root=" + MARK + "\0"
assert len(observe()["launches"][0]["children"][0]["workflow"]) == 2, "Keep every workflow root entry of the raw block"

# Like psutil's parse_environ_block, read entries only up to the first empty one.
blocks[92] = "A=1\0FABRAIK_WORKFLOW_ROOT=" + MARK + "\0\0FABRAIK_WORKFLOW_ROOT=" + r"C:\stale" + "\0"
after_empty = observe()["launches"][0]["children"][0]["workflow"]
blocks[92] = "A=1\0\0FABRAIK_WORKFLOW_ROOT=" + MARK + "\0"
after_first = observe()["launches"][0]["children"][0]["workflow"]
blocks[92] = ONE_MARK
assert (after_empty, after_first) == ([MARK], []), (
    "Read entries only up to the first empty one: " + repr((after_empty, after_first))
)

refused("drift", "Refuse a launch fact that changes between the two reads")
`;
  const result = runWindowsObserver(fixture);
  if (!result) {
    t.skip('Python interpreter for the Windows observer fixture is missing');
    return;
  }
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
});

async function assertWindowsJobLauncherHoldsMain(t, executable) {
  const root = workflowRepository(t);
  const localOid = pinGit(root, 'rev-parse', 'refs/heads/main');
  const fetchedOid = advanceMain(root, 'M2');
  pinGit(root, 'reset', '--hard', localOid);

  const tab = 'tbjob5';
  const project = space('spproject1', basename(root), [[tab, 'job 5']], null, root);
  const job = jobFixture({ root, spaces: [project], pages: [] });
  job.details.t0 = { ...WINDOWS_RUNNING, address: 't0' };

  const address = 't5';
  const labels = { ...keptLabels(5, { session: SESSION, runStart: RUN_AT }), 'fabraik.workflow': localOid };
  const { entry, record } = keptTerminal(address, 5, 'live', labels);
  const launch = jobRunArgs(record.name, 5, tab, root);
  const name = win32.basename(executable);
  const argv = [executable, win32.join(root, 'scripts', 'coordinator.mjs'), 'launch-job', ...launch.slice(launch.indexOf('/usr/bin/env') + 1)];
  const cwd = win32.normalize(root);
  job.terminals.push({ ...entry, cwd, agent: name });
  job.details[address] = { ...record, cwd, argv, foreground: { name, pid: record.pid, cwd, argv } };

  let merges = 0;
  const git = (args) => {
    if (isFastForward(args)) merges += 1;
    return execFileSync('git', args, { cwd: root, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
  };
  const rootState = () => ({
    local: pinGit(root, 'rev-parse', 'refs/heads/main'),
    fetched: pinGit(root, 'rev-parse', 'refs/remotes/origin/main'),
    status: pinGit(root, 'status', '--porcelain'),
  });
  const follow = () => followMain({
    root, herdrApp: job.herdrApp, hc: job.hc, parent: 't0', capLock: (work) => work(), git, print: (line) => job.lines.push(line),
    platform: 'win32', localOid, fetchedOid,
  });

  assert.equal(await follow(), 7, job.lines.join('\n'));
  assert.equal(job.lines.length, 1);
  assertRootFollowReport(job.lines[0], /\bterminal t5\b/i);
  assert.equal(merges, 0);
  assert.deepEqual(rootState(), { local: localOid, fetched: fetchedOid, status: '' });

  assert.equal((await job.hc(['kill', address])).code, 0);
  job.lines.length = 0;
  assert.equal(await follow(), 0, job.lines.join('\n'));
  assert.equal(job.lines.length, 1);
  assertRootFollowReport(job.lines[0], ROOT_ADVANCED);
  assert.equal(merges, 1);
  assert.deepEqual(rootState(), { local: fetchedOid, fetched: fetchedOid, status: '' });
}

// new behaviour: Windows can expose the Node wrapper as the live foreground while its Claude child runs.
test('coordinator holds main for a live Windows job launcher before its worktree exists', (t) =>
  assertWindowsJobLauncherHoldsMain(t, WINDOWS_NODE));

// new behaviour: a portable Node executable can have a different Windows process image name.
test('coordinator holds main for a live Windows job launcher using portable Node', (t) =>
  assertWindowsJobLauncherHoldsMain(t, 'C:\\Tools\\Node\\node-portable.exe'));

test('ANTI-REGRESSION: a resumed Herdr job keeps its recorded workflow version', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);

  await t.test('a fresh start records local main in its argv mark and label', async (t) => {
    const root = workflowRepository(t);
    const main = pinGit(root, 'rev-parse', 'refs/heads/main');
    // origin/main is one reviewed commit ahead, with the newest snapshot in the store; local main stays the version.
    const ahead = advanceMain(root, 'ahead');
    pinGit(root, 'reset', '--hard', main);
    repairWorkflowSnapshot({ cwd: root, commit: ahead });
    const job = jobFixture({ root, spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, root)], pages: READY_BOARD() });
    assert.equal(await job.start(5), 0, job.lines.join('\n'));
    assert.equal(job.runs().length, 1);
    assert.deepEqual(launchedPin(job.runs()[0]), launchedUnder(root, main));
    verifyWorkflowSnapshot({ cwd: root, commit: main, dir: pinnedRoot(root, main) });
  });

  await t.test('a resume after main moved keeps the recorded commit', async (t) => {
    const root = workflowRepository(t);
    const recorded = pinGit(root, 'rev-parse', 'refs/heads/main');
    repairWorkflowSnapshot({ cwd: root, commit: recorded });
    const moved = advanceMain(root, 'moved');
    assert.notEqual(moved, recorded);
    const job = pinnedFixture(root);
    addRetained(job, 't11', retainedArgv([pinMark(root, recorded)]), workflowLabels(recorded));
    launchesReplacement(job, 't20', workflowLabels(recorded));
    assert.equal(await job.start(5, resumeOptions('file')), 0, job.lines.join('\n'));
    assert.equal(job.runs().length, 1);
    assert.deepEqual(launchedPin(job.runs()[0]), launchedUnder(root, recorded));
  });

  await t.test('an argv mark and label that disagree are refused', async (t) => {
    const root = workflowRepository(t);
    const marked = pinGit(root, 'rev-parse', 'refs/heads/main');
    const labelled = advanceMain(root, 'labelled');
    for (const commit of [marked, labelled]) repairWorkflowSnapshot({ cwd: root, commit });
    const job = pinnedFixture(root);
    addRetained(job, 't11', retainedArgv([pinMark(root, marked)]), workflowLabels(labelled));
    launchesReplacement(job, 't20', workflowLabels(labelled));
    assert.equal(await job.start(5, resumeOptions('file')), 1, job.lines.join('\n'));
    assert.equal(job.lines.length, 1, job.lines.join('\n'));
    const [, cause] = job.lines[0].match(unresumable(5, KEPT_SESSION, 't11')) ?? [];
    assert.ok(cause, `the refusal line: ${job.lines[0]}`);
    assert.match(cause, /workflow/i);
    assert.deepEqual(endsLaunchesOrRemoves(job), []);
  });

  await t.test('a replacement carrying another workflow label is removed and its predecessor left untouched', async (t) => {
    const root = workflowRepository(t);
    const recorded = pinGit(root, 'rev-parse', 'refs/heads/main');
    repairWorkflowSnapshot({ cwd: root, commit: recorded });
    const job = pinnedFixture(root);
    addRetained(job, 't11', retainedArgv([pinMark(root, recorded)]), workflowLabels(recorded));
    launchesReplacement(job, 't20', workflowLabels('b'.repeat(40)));
    assert.equal(await job.start(5, resumeOptions('file')), 1, job.lines.join('\n'));
    const said = job.lines.join('\n');
    assert.ok(said.startsWith(`Card 5's session ${KEPT_SESSION} could not be resumed: `), said);
    assert.match(said, /fabraik\.workflow/);
    assert.deepEqual(job.calls.filter(([kind]) => kind === 'kill' || kind === 'rm').map(([kind, target]) => `${kind} ${target}`), ['kill t20', 'rm t20']);
    assert.ok(job.terminals.some(({ address }) => address === 't11'), 'the predecessor record is kept');
  });

  await t.test('a restored shell with an agreeing label resumes under it, and a lost label beside a pin mark is refused', async (t) => {
    const root = workflowRepository(t);
    const recorded = pinGit(root, 'rev-parse', 'refs/heads/main');
    repairWorkflowSnapshot({ cwd: root, commit: recorded });
    advanceMain(root, 'moved');
    const restored = pinnedFixture(root);
    addKept(restored, 't11', 5, 'live', workflowLabels(recorded));
    launchesReplacement(restored, 't20', workflowLabels(recorded));
    assert.equal(await restored.start(5, resumeOptions('file')), 0, restored.lines.join('\n'));
    assert.deepEqual(launchedPin(restored.runs()[0]), launchedUnder(root, recorded));

    const lost = pinnedFixture(root);
    addRetained(lost, 't11', retainedArgv([pinMark(root, recorded)]), keptLabels(5));
    assert.equal(await lost.start(5, resumeOptions('file')), 1, lost.lines.join('\n'));
    assert.equal(lost.lines.length, 1, lost.lines.join('\n'));
    assert.match(lost.lines[0], unresumable(5, KEPT_SESSION, 't11'));
    assert.deepEqual(endsLaunchesOrRemoves(lost), []);
  });

  await t.test('a recorded commit that is not on the reviewed main is refused, and nothing is materialized or launched', async (t) => {
    const root = workflowRepository(t);
    // A readable commit on no branch: a child of main that origin/main never reached.
    const unreviewed = pinGit(root, 'commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'unreviewed');
    const job = pinnedFixture(root);
    addKept(job, 't11', 5, 'live', workflowLabels(unreviewed));
    launchesReplacement(job, 't20', workflowLabels(unreviewed));
    assert.equal(await job.start(5, resumeOptions('file')), 1, job.lines.join('\n'));
    const said = job.lines.join('\n');
    assert.ok(said.startsWith(`Card 5's session ${KEPT_SESSION} could not be resumed: `), said);
    assert.ok(said.includes(unreviewed) && said.includes('origin/main') && said.includes('nothing was started'), said);
    assert.deepEqual(endsLaunchesOrRemoves(job), []);
    assert.equal(existsSync(pinnedRoot(root, unreviewed)), false, 'no snapshot of the unreviewed commit is materialized');
  });

  await t.test('a proven pre-pin record records current main and says so', async (t) => {
    const root = workflowRepository(t);
    const main = advanceMain(root, 'current');
    const job = pinnedFixture(root);
    addRetained(job, 't11', retainedArgv([]), keptLabels(5));
    launchesReplacement(job, 't20', workflowLabels(main));
    assert.equal(await job.start(5, resumeOptions('file')), 0, job.lines.join('\n'));
    assert.deepEqual(launchedPin(job.runs()[0]), launchedUnder(root, main));
    verifyWorkflowSnapshot({ cwd: root, commit: main, dir: pinnedRoot(root, main) });
    assert.ok(job.lines.some((line) => line.includes(main) && /workflow version/i.test(line)), `a line names the recorded main: ${job.lines.join('\n')}`);
  });

  await t.test('drift keeps the version and sends the recovery notice', async (t) => {
    const root = workflowRepository(t);
    const recorded = pinGit(root, 'rev-parse', 'refs/heads/main');
    repairWorkflowSnapshot({ cwd: root, commit: recorded });
    writeFileSync(join(root, LANE_CONTRACT), '// a changed lane\n');
    const job = pinnedFixture(root);
    addRetained(job, 't11', retainedArgv([pinMark(root, recorded)]), workflowLabels(recorded));
    launchesReplacement(job, 't20', workflowLabels(recorded));
    assert.equal(await job.start(5, resumeOptions('file')), 0, job.lines.join('\n'));
    assert.deepEqual(launchedPin(job.runs()[0]), launchedUnder(root, recorded));
    const told = toldOf(job);
    assert.ok(told.split('\n').some((line) => line.includes(LANE_CONTRACT) && line.includes(recorded)), `the notice names the drifted contract and the kept version: ${told}`);
    // The withdrawal applies only while the pull request is still open: its step, from the sentence or clause that
    // names it up to the cleanup command, states a condition on the pull request being open.
    const notice = told.split('\n').find((line) => line.includes('Workflow drift') && line.includes('--undo')) ?? '';
    const withdraw = notice.indexOf('--undo');
    const withdrawStep = notice.slice(Math.max(notice.lastIndexOf(';', withdraw), notice.lastIndexOf('. ', withdraw)) + 1, notice.indexOf('merge-watch.mjs', withdraw));
    assert.ok(withdraw >= 0 && /\b(if|while|only|when)\b/i.test(withdrawStep) && /\bopen\b/i.test(withdrawStep), `the withdrawal is conditional on an open pull request: ${withdrawStep || told}`);
  });

  await t.test('a damaged or deleted snapshot is repaired before relaunch, and an unreadable commit is refused with the owner route', async (t) => {
    const logged = [];
    t.mock.method(console, 'log', (...words) => { logged.push(words.join(' ')); });
    for (const harm of ['damaged', 'deleted']) {
      const root = workflowRepository(t);
      const recorded = pinGit(root, 'rev-parse', 'refs/heads/main');
      repairWorkflowSnapshot({ cwd: root, commit: recorded });
      const canonical = pinnedRoot(root, recorded);
      writable(canonical);
      if (harm === 'damaged') {
        chmodSync(join(canonical, 'notes.txt'), 0o644);
        writeFileSync(join(canonical, 'notes.txt'), 'tampered\n');
      } else {
        rmSync(canonical, { recursive: true, force: true });
      }
      logged.length = 0;
      let intactAtLaunch;
      const job = pinnedFixture(root, () => {
        try {
          verifyWorkflowSnapshot({ cwd: root, commit: recorded, dir: canonical });
          intactAtLaunch = true;
        } catch (error) {
          intactAtLaunch = /** @type {Error} */ (error).message;
        }
      });
      addRetained(job, 't11', retainedArgv([pinMark(root, recorded)]), workflowLabels(recorded));
      launchesReplacement(job, 't20', workflowLabels(recorded));
      assert.equal(await job.start(5, resumeOptions('file')), 0, `${harm}: ${job.lines.join('\n')}`);
      assert.equal(intactAtLaunch, true, `${harm}: the snapshot verifies when the job relaunches`);
      assert.deepEqual(launchedPin(job.runs()[0]), launchedUnder(root, recorded), harm);
      const printed = [...logged, ...job.lines].join('\n');
      assert.ok(printed.includes(canonical), `${harm}: the repaired path is printed: ${printed}`);
      if (harm === 'damaged') {
        assert.ok(existsSync(`${canonical}.damaged-1`), 'the damaged copy is kept');
        assert.ok(printed.includes(`${canonical}.damaged-1`), `the kept path is printed: ${printed}`);
      }
    }

    const root = workflowRepository(t);
    const unreadable = 'f'.repeat(40);
    const job = pinnedFixture(root);
    addRetained(job, 't11', retainedArgv([pinMark(root, unreadable)]), workflowLabels(unreadable));
    launchesReplacement(job, 't20', workflowLabels(unreadable));
    assert.equal(await job.start(5, resumeOptions('file')), 1, job.lines.join('\n'));
    const said = job.lines.join('\n');
    assert.ok(said.includes(unreadable), `the refusal names the commit: ${said}`);
    assert.match(said, /draft/i, 'the owner route converts the pull request to draft');
    assert.match(said, /auto-merge/i, 'the owner route turns off auto-merge');
    assert.deepEqual(endsLaunchesOrRemoves(job), []);
    assert.ok(!existsSync(pinnedRoot(root, unreadable)), 'no snapshot is written for an unreadable commit');
  });
});

// new behaviour: a Home job's waits are judged in its Home job worktree through its project, so its resumed prompt names
// both; a job of a repository's own coordinator keeps the plain --waits line.
test('ANTI-REGRESSION: coordinator home: a resumed Home job\'s prompt reads its waits through --project and its Home job worktree, and a non-Home job keeps today\'s prompt', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // A non-Home job: card 5's kept session resumes under its recorded workflow version.
  const root = workflowRepository(t);
  const recorded = pinGit(root, 'rev-parse', 'refs/heads/main');
  repairWorkflowSnapshot({ cwd: root, commit: recorded });
  const plain = pinnedFixture(root);
  addKept(plain, 't11', 5, 'live', workflowLabels(recorded));
  launchesReplacement(plain, 't20', workflowLabels(recorded));
  assert.equal(await plain.start(5, resumeOptions('file')), 0, plain.lines.join('\n'));
  const [plainRun, ...plainMore] = plain.runs();
  assert.deepEqual(plainMore, [], plain.lines.join('\n'));
  assert.ok(plainRun.includes('--resume') && plainRun.includes(KEPT_SESSION), plainRun.join(' '));
  assert.equal(plainRun.at(-1), 'Your session was resumed after a restart. If you were waiting on the owner, first re-run node scripts/board.mjs '
    + '--waits 5 --herdr; if it still names show-me-first, ask again through your question menu with the answer I removed the marker. '
    + 'If it names settings or check, follow the merge route in .agents/skills/resume/references/herdr-job.md, whose verdict for your delivery phase decides whether to ask that question again. '
    + 'Otherwise carry on with card #5.');

  // A Home job: card 5's finished session of the enrolled project, bound to its repository, resumes from the Home.
  const enrolled = enrolledRepository(t, 'enrolled');
  const home = enrolledHome([enrolled]);
  const main = pinGit(home, 'rev-parse', 'refs/heads/main');
  const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled), branches: [5] });
  const scope = { 'fabraik.space': 'spenrolled', 'herdr.space': 'spenrolled', 'herdr.tab': 'tbprojjob5' };
  addKept(job, 't11', 5, 'finished', { ...keptLabels(5), ...scope, 'fabraik.repository': 'R_enrolled' });
  Object.assign(job.terminals[0], { cwd: enrolled, name: 'enrolled-job-5' });
  Object.assign(job.details.t11, { cwd: enrolled, name: 'enrolled-job-5' });
  launchesReplacement(job, 't20', { ...workflowLabels(main), ...scope, 'fabraik.repository': 'R_enrolled' });
  assert.equal(await job.start(5, { coordinatorRoot: home, repository: `${ENROLLED_OWNER}/enrolled`, ...resumeOptions('file') }), 0, job.lines.join('\n'));
  const [run, ...more] = job.runs();
  assert.deepEqual(more, [], job.lines.join('\n'));
  assert.ok(run.includes('--resume') && run.includes(KEPT_SESSION), run.join(' '));
  // The clone's own workflow contracts differ from the Home's version the job keeps, so the start appends its drift notice
  // after the prompt; the prompt is the text before it.
  const [prompt] = run.at(-1).split(' Workflow drift: ');
  assert.equal(prompt, 'Your session was resumed after a restart. If you were waiting on the owner, first re-run node scripts/board.mjs '
    + `--project enrolled --waits 5 --worktree ${join(home, 'worktrees', 'enrolled', 'job-5')} --herdr; if it still names show-me-first, `
    + 'ask again through your question menu with the answer I removed the marker. '
    + 'If it names settings or check, follow the merge route in .agents/skills/resume/references/herdr-job.md, whose verdict for your delivery phase decides whether to ask that question again. '
    + 'Otherwise carry on with card #5.');
});

// new behaviour: a Home under a folder whose name holds a space reaches board.mjs as one --worktree argument.
test('ANTI-REGRESSION: coordinator home: a resumed Home job\'s prompt quotes a worktree path the shell would split', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const enrolled = enrolledRepository(t, 'enrolled', BOUND_CAPABILITIES, join('home with space', 'projects', 'enrolled'));
  const home = enrolledHome([enrolled]);
  const main = pinGit(home, 'rev-parse', 'refs/heads/main');
  const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled), branches: [5] });
  const scope = { 'fabraik.space': 'spenrolled', 'herdr.space': 'spenrolled', 'herdr.tab': 'tbprojjob5' };
  addKept(job, 't11', 5, 'finished', { ...keptLabels(5), ...scope, 'fabraik.repository': 'R_enrolled' });
  Object.assign(job.terminals[0], { cwd: enrolled, name: 'enrolled-job-5' });
  Object.assign(job.details.t11, { cwd: enrolled, name: 'enrolled-job-5' });
  launchesReplacement(job, 't20', { ...workflowLabels(main), ...scope, 'fabraik.repository': 'R_enrolled' });
  assert.equal(await job.start(5, { coordinatorRoot: home, repository: `${ENROLLED_OWNER}/enrolled`, ...resumeOptions('file') }), 0, job.lines.join('\n'));
  const [run, ...more] = job.runs();
  assert.deepEqual(more, [], job.lines.join('\n'));
  const [prompt] = run.at(-1).split(' Workflow drift: ');
  assert.ok(home.includes(' '), home);
  assert.ok(prompt.includes(` --worktree '${join(home, 'worktrees', 'enrolled', 'job-5')}' --herdr`), prompt);
});

test('ANTI-REGRESSION: a job whose session cannot be resumed is reported with its cause and no session starts', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Each failed check refuses before any kill or launch, naming the session, its cause and the record to remove.
  /** @type {[string, (job: ReturnType<typeof jobFixture>) => void, string | undefined, string, string, RegExp][]} */
  const checks = [
    ['a missing transcript', (job) => addKept(job, 't11', 5, 'finished'), undefined, KEPT_SESSION, 't11', /transcript/i],
    ['a session label that is no v4 UUID', (job) => addKept(job, 't11', 5, 'live', keptLabels(5, { session: '11111111-1111-1111-8111-111111111111' })),
      'file', '11111111-1111-1111-8111-111111111111', 't11', /session/i],
    ['a session label that is a path', (job) => addKept(job, 't11', 5, 'live', keptLabels(5, { session: '../../../tmp/x' })), 'file', '../../../tmp/x', 't11', /session/i],
    ['a run start not in the RUN_START form', (job) => addKept(job, 't11', 5, 'live', keptLabels(5, { runStart: '2026-11-19T12:06:00.000Z' })),
      'file', KEPT_SESSION, 't11', /run ?start/i],
    ['a transcript that is a link', (job) => addKept(job, 't11', 5, 'live'), 'link', KEPT_SESSION, 't11', /link/i],
  ];
  for (const [label, arrange, transcript, id, address, cause] of checks) {
    const job = resumeFixture();
    arrange(job);
    assert.equal(await job.start(5, resumeOptions(transcript)), 1, `${label}: ${job.lines.join('\n')}`);
    assert.equal(job.lines.length, 1, `${label}: ${job.lines.join('\n')}`);
    const [, said] = job.lines[0].match(unresumable(5, id, address)) ?? [];
    assert.ok(said, `${label} prints the refusal line: ${job.lines[0]}`);
    assert.match(said, cause, `${label} names its cause`);
    assert.deepEqual(job.calls.filter(([kind]) => ['kill', 'run', 'rm'].includes(kind)), [], `${label} ends, launches and removes nothing`);
  }

  // Records of card 5 carrying different sessions refuse, naming each record.
  const twins = resumeFixture();
  addKept(twins, 't11', 5, 'live');
  addKept(twins, 't12', 5, 'finished', keptLabels(5, { session: 'bbbbbbbb-bbbb-4bbb-9bbb-bbbbbbbbbbbb' }));
  assert.equal(await twins.start(5, resumeOptions('file')), 1, twins.lines.join('\n'));
  assert.equal(twins.lines.length, 1, twins.lines.join('\n'));
  assert.match(twins.lines[0], /^Card 5's session .+ could not be resumed: .+; nothing was started\. hc rm .+ lets start begin card 5 as a new session\.$/);
  assert.match(twins.lines[0], /\bt11\b/);
  assert.match(twins.lines[0], /\bt12\b/);
  assert.deepEqual(twins.calls.filter(([kind]) => ['kill', 'run', 'rm'].includes(kind)), []);

  // A launch that fails, or a replacement whose labels differ, removes only the replacement and keeps the old record so a
  // later start tries again; nothing falls back to a fresh session.
  /** @type {[string, (job: ReturnType<typeof jobFixture>) => void, string[], RegExp][]} */
  const launches = [
    ['hc run failing', (job) => { job.launch = { code: 1, stdout: '', stderr: 'name_taken: fabraik-job-5' }; }, [], /name_taken/],
    ['a replacement whose labels differ', (job) => launchesReplacement(job, 't20', keptLabels(5, { runStart: '2026-11-19T13:00:00Z' })), ['t20'], /./],
  ];
  const root = fabraikRepository(t);
  for (const [label, arrange, removed, cause] of launches) {
    const job = resumeFixture(root);
    addKept(job, 't11', 5, 'live');
    arrange(job);
    assert.equal(await job.start(5, resumeOptions('file')), 1, `${label}: ${job.lines.join('\n')}`);
    const said = job.lines.join('\n');
    assert.ok(said.startsWith(`Card 5's session ${KEPT_SESSION} could not be resumed: `), `${label}: ${said}`);
    assert.match(said, cause, `${label} names its cause`);
    assert.deepEqual(job.calls.filter(([kind]) => kind === 'rm').map(([, target]) => target), removed, `${label} removes only the replacement`);
    assert.ok(job.terminals.some(({ address }) => address === 't11'), `${label} keeps the old record`);
    assert.equal(job.runs().length, 1, `${label} launches once`);
    assert.ok(job.runs().every((run) => run.includes('--resume') && !run.includes('--session-id')), `${label} starts no fresh session`);
    assert.doesNotMatch(said, /\bresuming\b/i);
  }
});

// One wake over `listing` and the `hc get` records `records` by address; its exit code, output and the calls of both fakes.
async function woke({ listing, records = {}, jobQuestion = false }) {
  const app = [];
  const hcCalls = [];
  const lines = [];
  const code = await wakeCoordinator({ root: ROOT, ...{ jobQuestion }, herdrApp: herdrAppFor(listing, app), hc: hcFor(records, hcCalls), print: (line) => lines.push(line) });
  return { code, hcCalls, sends: hcCalls.filter(([kind]) => kind === 'send'), said: lines.join('\n') };
}

test('1126 a published job question wakes only its local Coordinator', async () => {
  const active = (state) => ({ ...liveRecord({
    foreground: 'codex', argv: ['/usr/bin/env', 'codex', '--no-daemon'], foregroundPid: 100, status: { state },
  }), cwd: ROOT });
  // t8 was the original coordinator. A working replacement t9 is still the sole local recipient.
  const local = coordinatorListing(listed('t8', 't9'));
  const another = { ...withCoordinator(space('spother', 'other', [], null, '/srv/projects/other'), ['t20']),
    tabs: [{ id: 'tbother', name: 'Coordinator', terminals: listed('t20') }] };
  const remote = { id: 'spremote', name: 'remote', machine: 'laptop', folder: ROOT,
    tabs: [{ id: 'tbremote', name: 'Coordinator', terminals: listed('t30') }] };
  const listing = { spaces: [...local.spaces, another, remote] };
  const notify = (replacement, original = liveRecord({ state: 'finished' })) => woke({
    listing, jobQuestion: true, records: { t8: original, t9: replacement, t20: active('working'), t30: active('working') },
  });

  const sent = await notify(active('working'));
  assert.deepEqual(sent.sends, [['send', 't9', 'A job is waiting for an answer in the queue.']], sent.said);
  for (const result of [await notify(active('blocked')), await notify(active('working'), active('working'))]) {
    assert.deepEqual(result.sends, [], 'blocked or ambiguous targets get no input: ' + result.said);
  }
});

test('coordinator wake types the fixed line into an idle Claude coordinator without force', async () => {
  const woken = await woke({ listing: coordinatorListing(listed('t9')), records: { t9: liveRecord() } });
  assert.equal(woken.code, 0, woken.said);
  assert.deepEqual(woken.sends, [['send', 't9', 'A card moved to Ready.']]);
});

test('929 wakes a Codex coordinator only when it can receive the notice', async () => {
  const codex = (state) => liveRecord({
    foreground: 'codex', argv: ['/usr/bin/env', 'codex', '--no-daemon'], foregroundPid: 100,
    status: state === null ? null : { state },
  });
  const notice = 'A card moved to Ready.';
  const wakeOne = (state) => woke({ listing: coordinatorListing(listed('t9')), records: { t9: codex(state) } });
  for (const state of ['idle', 'done', 'working']) {
    const result = await wakeOne(state);
    assert.equal(result.code, 0, `${state}: ${result.said}`);
    assert.deepEqual(result.sends, [['send', 't9', notice]], state);
  }
  const refusedStates = [
    { state: null, cause: /still starting/ },
    { state: 'blocked', cause: /asking the owner/ },
    { state: 'error', cause: /\berror\b/ },
    { state: 'unknown-status', cause: /\bunknown-status\b/ },
  ];
  for (const { state, cause } of refusedStates) {
    const result = await wakeOne(state);
    assert.deepEqual(result.sends, [], result.said);
    assert.match(result.said, cause);
  }

  const wakePair = (other) => woke({ listing: coordinatorListing(listed('t9', 't8')), records: { t9: codex('done'), t8: other } });
  const starting = liveRecord({ foreground: 'env', status: null, foregroundPid: 100 });
  for (const other of [codex('idle'), starting]) {
    const ambiguous = await wakePair(other);
    assert.deepEqual(ambiguous.sends, [], ambiguous.said);
    assert.match(ambiguous.said, /ambiguous|more than one/i);
  }

  const claude = await wakePair(liveRecord());
  assert.equal(claude.code, 0, claude.said);
  assert.deepEqual(claude.sends, [['send', 't8', notice]]);
  const blockedClaude = await wakePair(liveRecord({ status: { state: 'blocked' } }));
  assert.equal(blockedClaude.code, 4, blockedClaude.said);
  assert.deepEqual(blockedClaude.sends, []);
  assert.match(blockedClaude.said, /t8 is asking the owner/);
});

test('coordinator wake sends nothing to a coordinator asking the owner', async () => {
  const woken = await woke({ listing: coordinatorListing(listed('t9')), records: { t9: liveRecord({ status: { state: 'blocked' } }) } });
  assert.equal(woken.code, 4);
  assert.deepEqual(woken.sends, []);
  assert.match(woken.said, /asking the owner/);
});

test('coordinator wake sends nothing to a coordinator still starting', async () => {
  const starting = liveRecord({ foreground: 'env', status: null, foregroundPid: 100 });
  const woken = await woke({ listing: coordinatorListing(listed('t9')), records: { t9: starting } });
  assert.equal(woken.code, 4);
  assert.deepEqual(woken.sends, []);
  assert.match(woken.said, /still starting/);
});

test('coordinator wake sends nothing to a tab that holds only a shell', async () => {
  const shell = liveRecord({ foreground: 'bash', argv: ['/usr/bin/bash'], status: null, foregroundPid: 100 });
  const woken = await woke({ listing: coordinatorListing(listed('t9')), records: { t9: shell } });
  assert.equal(woken.code, 4);
  assert.deepEqual(woken.sends, []);
  assert.match(woken.said, /No coordinator is running Claude/);
});

test('coordinator wake exits 4 where the project has no Coordinator tab', async () => {
  const woken = await woke({ listing: { spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)] } });
  assert.equal(woken.code, 4);
  assert.deepEqual(woken.hcCalls, []);
});

test('coordinator wake exits 1 and sends nothing where the Coordinator tab lists terminals it cannot read', async () => {
  const woken = await woke({ listing: coordinatorListing({}) });
  assert.equal(woken.code, 1);
  assert.deepEqual(woken.sends, []);
  assert.match(woken.said, /terminals this command does not read/);
});

// One relay of the panel line over `listing` and the `hc get` records `records` by address: its result and the sends.
/** @param {{ listing: object, records?: Record<string, unknown> }} scene */
async function relayed({ listing, records = {} }) {
  const hcCalls = [];
  const result = await relayToCoordinator({ root: ROOT, herdrApp: herdrAppFor(listing, []), hc: hcFor(records, hcCalls), line: PANEL_LINE });
  return { ...result, sends: hcCalls.filter(([kind]) => kind === 'send') };
}

const PANEL_LINE = `Queue panel answer for card #27: job/27 at ${'a'.repeat(40)} ${'b'.repeat(40)}: yes`;

test('relay sends the panel line only to the one receptive coordinator terminal and sends nothing to a blocked, starting, missing or doubled coordinator', async () => {
  const codex = (state) => liveRecord({ foreground: 'codex', argv: ['/usr/bin/env', 'codex', '--no-daemon'], foregroundPid: 100, status: state === null ? null : { state } });
  const starting = liveRecord({ foreground: 'env', status: null, foregroundPid: 100 });
  const shell = liveRecord({ foreground: 'bash', argv: ['/usr/bin/bash'], status: null, foregroundPid: 100 });
  const one = (record) => ({ listing: coordinatorListing(listed('t9')), records: { t9: record } });
  const two = (first, second) => ({ listing: coordinatorListing(listed('t9', 't8')), records: { t9: first, t8: second } });
  for (const [why, scene] of /** @type {[string, { listing: object, records?: Record<string, unknown> }][]} */ ([
    ['an idle Claude Code coordinator', one(liveRecord())],
    ['an idle Codex coordinator', one(codex('idle'))],
    ['a Codex coordinator that is done', one(codex('done'))],
  ])) {
    const result = await relayed(scene);
    assert.equal(result.code, 0, `${why}: ${result.message}`);
    assert.deepEqual(result.sends, [['send', 't9', PANEL_LINE]], `${why}: the one line is sent to it`);
  }
  for (const [why, scene] of /** @type {[string, { listing: object, records?: Record<string, unknown> }][]} */ ([
    ['a Claude Code coordinator asking the owner', one(liveRecord({ status: { state: 'blocked' } }))],
    ['a working Codex coordinator', one(codex('working'))],
    ['a Codex coordinator still starting', one(codex(null))],
    ['a coordinator still starting', one(starting)],
    ['a Coordinator tab holding only a shell', one(shell)],
    ['a project with no Coordinator tab', { listing: { spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)] } }],
    ['two idle Claude Code coordinators', two(liveRecord(), liveRecord())],
    ['an idle Codex and an idle Claude Code coordinator', two(codex('idle'), liveRecord())],
  ])) {
    const result = await relayed(scene);
    assert.equal(result.code, 4, `${why}: ${result.message}`);
    assert.deepEqual(result.sends, [], `${why}: nothing is sent`);
    assert.match(result.message, /^[^\n]+$/, `${why}: one line says why`);
  }
});

// new behaviour: a mismatched terminal record cannot authorize a relay.
test('relay refuses a record for a different coordinator terminal', async () => {
  const result = await relayed({
    listing: coordinatorListing(listed('t9')),
    records: { t9: { ...liveRecord(), address: 't8' } },
  });
  assert.deepEqual(result.sends, []);
  assert.equal(result.code, 1);
  assert.match(result.message, /\bt9\b/);
  assert.match(result.message, /\bt8\b/);
});

// new behaviour: an agy started directly, whose foreground is the terminal's own process, is a running Coordinator
test('1211 a live agy Coordinator started directly counts as running and is never replaced', async () => {
  const direct = liveRecord({ foreground: 'agy', argv: ['agy', '--mode', 'auto', '--model', 'gemini-4-neon-high', '--effort', 'medium', '-i', 'prompt'],
    status: { app: 'antigravity', state: 'idle' }, pid: 100, foregroundPid: 100 });
  for (const text of [settingsText(), ANTIGRAVITY_SETTING]) {
    const there = await opened({ listing: coordinatorListing(listed('t9')), records: { t9: direct }, text });
    assert.equal(there.code, 5, there.said);
    assert.match(there.said, /tbc/);
    assert.deepEqual(there.app, [['ls']], 'no tab is opened or closed');
    assert.deepEqual(there.hcCalls.filter(([kind]) => kind !== 'get'), [], 'nothing is killed or sent');
  }
});

test('1211 wakes an Antigravity Coordinator only at the statuses it can receive', async () => {
  for (const jobQuestion of [false, true]) {
    const notice = jobQuestion ? 'A job is waiting for an answer in the queue.' : 'A card moved to Ready.';
    for (const state of ['idle', 'done', 'working']) {
      const result = await woke({ listing: coordinatorListing(listed('t9')), records: { t9: agyRecord(state) }, jobQuestion });
      assert.equal(result.code, 0, `${state}: ${result.said}`);
      assert.deepEqual(result.sends, [['send', 't9', notice]], state);
    }
    for (const state of ['blocked', null]) {
      const result = await woke({ listing: coordinatorListing(listed('t9')), records: { t9: agyRecord(state) }, jobQuestion });
      assert.equal(result.code, 4, `${state}: ${result.said}`);
      assert.deepEqual(result.sends, [], `${state}: nothing is sent`);
    }
    const starting = liveRecord({ foreground: 'env', status: null, foregroundPid: 100 });
    for (const other of [agyRecord('idle'), starting]) {
      const ambiguous = await woke({ listing: coordinatorListing(listed('t9', 't8')), records: { t9: agyRecord('done'), t8: other }, jobQuestion });
      assert.equal(ambiguous.code, 4, ambiguous.said);
      assert.deepEqual(ambiguous.sends, [], ambiguous.said);
      assert.match(ambiguous.said, /ambiguous|more than one/i);
    }
  }
});

test('1211 relays a panel answer to an idle or done Antigravity Coordinator only', async () => {
  for (const state of ['idle', 'done']) {
    const result = await relayed({ listing: coordinatorListing(listed('t9')), records: { t9: agyRecord(state) } });
    assert.equal(result.code, 0, `${state}: ${result.message}`);
    assert.deepEqual(result.sends, [['send', 't9', PANEL_LINE]], state);
  }
  for (const state of ['working', 'blocked']) {
    const result = await relayed({ listing: coordinatorListing(listed('t9')), records: { t9: agyRecord(state) } });
    assert.equal(result.code, 4, `${state}: ${result.message}`);
    assert.deepEqual(result.sends, [], `${state}: nothing is sent`);
    assert.match(result.message, /^[^\n]+$/, `${state}: one line says why`);
    assert.match(result.message, new RegExp(`its status is "${state}"`), `${state}: names its status, not a start`);
  }
});

test('1211 a Codex or Antigravity Coordinator whose Herdr status names another program takes no wake or answer', async () => {
  const mismatched = [
    ['an agy foreground with a Claude Code status', liveRecord({ foreground: 'agy', argv: ['/usr/bin/env', 'agy'], status: { app: 'claude-code', state: 'idle' } })],
    ['a codex foreground with an Antigravity status', liveRecord({ foreground: 'codex', argv: ['/usr/bin/env', 'codex', '--no-daemon'], foregroundPid: 100, status: { app: 'antigravity', state: 'idle' } })],
  ];
  for (const [why, record] of mismatched) {
    const scene = { listing: coordinatorListing(listed('t9')), records: { t9: record } };
    for (const jobQuestion of [false, true]) {
      const woken = await woke({ ...scene, jobQuestion });
      assert.equal(woken.code, 4, `${why}: ${woken.said}`);
      assert.deepEqual(woken.sends, [], `${why}: no wake is sent`);
    }
    const answered = await relayed(scene);
    assert.equal(answered.code, 4, `${why}: ${answered.message}`);
    assert.deepEqual(answered.sends, [], `${why}: no answer is sent`);
    assert.match(answered.message, /^[^\n]+$/, `${why}: one line says why`);
  }
});

test('1211 an Antigravity terminal that is not live is not running, and a Claude Coordinator is woken beside a running one', async () => {
  const stopped = liveRecord({ foreground: 'agy', argv: ['/usr/bin/env', 'agy'], status: { app: 'antigravity', state: 'idle' }, state: 'finished' });
  const replaced = await opened({ listing: coordinatorListing(listed('t9')), records: { t9: stopped }, text: ANTIGRAVITY_SETTING });
  assert.equal(replaced.code, 0, replaced.said);

  const both = await woke({ listing: coordinatorListing(listed('t8', 't9')), records: { t8: liveRecord({ status: { state: 'idle' } }), t9: agyRecord('idle') } });
  assert.equal(both.code, 0, both.said);
  assert.deepEqual(both.sends, [['send', 't8', 'A card moved to Ready.']]);
});

const closes = (app) => app.filter(([kind, command]) => kind === 'do' && command === 'tab.close');

test('coordinator open replaces a Coordinator tab in which nothing runs', async () => {
  const shell = liveRecord({ foreground: 'bash', argv: ['/usr/bin/bash'], status: null, foregroundPid: 100 });
  const replaced = await opened({ listing: coordinatorListing(listed('t8', 't9')), records: { t8: liveRecord({ state: 'finished' }), t9: shell } });
  assert.equal(replaced.code, 0, replaced.said);
  assert.deepEqual(replaced.app.filter(([kind]) => kind === 'do').map((args) => args.slice(0, 2)), [['do', 'tab.close'], ['do', 'tab.new']]);
  assert.deepEqual(flagsOf(closes(replaced.app)[0]), { id: 'tbc' });
  assert.equal(flagsOf(newTabs(replaced.app)[0]).name, 'Coordinator');
  assert.match(replaced.said, /Replaced the Coordinator tab tbc, in which nothing ran\./);
});

test('929 reopens a sole stopped Coordinator tab in its existing space', async () => {
  const codexArgv = ['/usr/bin/env', 'FABRAIK_COORDINATED_COORDINATOR=1', 'codex', '--no-daemon', '--enable', 'default_mode_request_user_input', '--', prompt('owner')];
  for (const outcome of ['replaced', 'launch failed', 'close failed', 'old tab changed', 'old terminal running']) {
    const listing = withCoordinator(space('spproject1', 'fabraik', [], null, ROOT));
    const shell = liveRecord({ foreground: 'bash', argv: ['/usr/bin/bash', '-i'], status: null, foregroundPid: 100 });
    const records = { t0: shell, t1: shell };
    const app = [];
    const lines = [];
    const herdrApp = async (args) => {
      app.push(args);
      if (args[0] === 'ls') return { code: 0, stdout: JSON.stringify({ spaces: [listing] }), stderr: '' };
      if (args[1] === 'tab.new') {
        if (outcome === 'launch failed') return { code: 1, stdout: '', stderr: 'native launch failed' };
        const { argv } = flagsOf(args);
        listing.tabs.push({ id: 'tbnew', name: 'Coordinator', terminals: listed('tnew') });
        records.tnew = liveRecord({ foreground: 'codex', argv, foregroundPid: 100, status: null });
        if (outcome === 'old tab changed') listing.tabs[0].terminals = listed('t1');
        if (outcome === 'old terminal running') records.t0 = liveRecord();
        return { code: 0, stdout: '{"space":"spproject1","tab":"tbnew","terminal":"tnew"}', stderr: '' };
      }
      assert.equal(args[1], 'tab.close');
      // In Herdr a last-tab close delegates to space.close and needs confirmation.
      if (listing.tabs.length === 1) return { code: 1, stdout: '', stderr: 'space.close needs confirmation' };
      if (outcome === 'close failed') return { code: 1, stdout: '', stderr: 'native close failed' };
      listing.tabs = listing.tabs.filter(({ id }) => id !== flagsOf(args).id);
      return { code: 0, stdout: '{}', stderr: '' };
    };
    const code = await openCoordinator({ root: ROOT, login: 'owner', runtimeOverride: 'codex', platform: 'linux',
      git: gitFor(settingsText({ runtimes: ['claude', 'codex'], coordinator: { runtime: 'claude' } }), []),
      herdrApp, hc: hcFor(records, []), capLock: (work) => work(), print: (line) => lines.push(line) });

    const said = lines.join('\n');
    assert.equal(code, outcome === 'replaced' ? 0 : 1, `${outcome}: ${said}`);
    assert.deepEqual(newTabs(app).map(flagsOf), [{ space: 'spproject1', name: 'Coordinator', folder: ROOT, argv: codexArgv }], outcome);
    const shouldClose = outcome === 'replaced' || outcome === 'close failed';
    assert.deepEqual(closes(app).map(flagsOf), shouldClose ? [{ id: 'tbc' }] : [], outcome);
    assert.deepEqual(app.filter(([kind]) => kind === 'do').map(([, command]) => command),
      shouldClose ? ['tab.new', 'tab.close'] : ['tab.new'], outcome);
    assert.deepEqual(listing.tabs.map(({ id }) => id),
      outcome === 'replaced' ? ['tbnew'] : outcome === 'launch failed' ? ['tbc'] : ['tbc', 'tbnew'], outcome);
    if (shouldClose) {
      const created = app.indexOf(newTabs(app)[0]);
      const closing = app.indexOf(closes(app)[0]);
      assert.ok(app.slice(created + 1, closing).some(([kind]) => kind === 'ls'), 'read back the same space before closing');
    }
    if (outcome === 'launch failed') {
      assert.match(said, /native launch failed/);
    } else if (outcome !== 'replaced') {
      assert.match(said, /\bopened\b/i, outcome);
      assert.doesNotMatch(said, /\bnot opened\b/i, outcome);
      assert.match(said, /\btbc\b/, outcome);
      if (outcome === 'close failed') assert.match(said, /native close failed/);
    }
  }
});

test('929 recognizes the stopped native Herdr Coordinator shell', async () => {
  // Herdr keeps its original launch argv after the wrapper execs an interactive shell at the same PID.
  const bash = '/usr/bin/bash';
  const launchArgv = [bash, '-ic', '"$@"; exec "$0" -i', bash, ...argvFor('opus', 'medium', 'owner')];
  const wrapper = liveRecord({ foreground: 'bash', argv: launchArgv, status: null, foregroundPid: 100 });
  const shell = { ...wrapper, foreground: { ...wrapper.foreground, argv: [bash, '-i'] } };
  const listing = coordinatorListing(listed('t9'));
  const replaced = await opened({ listing, records: { t9: shell } });
  assert.equal(replaced.code, 0, replaced.said);
  assert.deepEqual(closes(replaced.app).map(flagsOf), [{ id: 'tbc' }]);
  assert.equal(newTabs(replaced.app).length, 1);

  for (const { kind, record } of [
    { kind: 'wrapper still running', record: { ...wrapper, foreground: { ...wrapper.foreground, argv: launchArgv } } },
    { kind: 'child process', record: { ...shell, foreground: { ...shell.foreground, pid: 101 } } },
    { kind: 'active status', record: { ...shell, status: { state: 'working' } } },
    { kind: 'different live task', record: { ...shell, foreground: { ...shell.foreground, argv: [bash, '-c', 'other-task'] } } },
    { kind: 'unreadable foreground', record: { ...shell, foreground: { ...shell.foreground, argv: [] } } },
  ]) {
    const kept = await opened({ listing, records: { t9: record } });
    assert.notEqual(kept.code, 0, kind);
    assert.deepEqual(kept.app, [['ls']], kind);
    if (kind === 'unreadable foreground') assert.match(kept.said, /hc get t9/);
  }
});

const windowsSpace = (folder = WINDOWS_ROOT) => ({ spaces: [space('spproject1', 'r', [['tb1', '1']], null, folder)] });

const windowsListing = (terminals) => {
  const listing = coordinatorListing(terminals);
  listing.spaces[0].folder = WINDOWS_ROOT;
  return listing;
};

const WINDOWS_EXITED = JSON.parse(String.raw`{"address":"t6","argv":["powershell.exe","-NoExit","-Command","& 'node' 'C:\\r\\scripts\\coordinator.mjs' 'launch' '--runtime' 'claude' '--login' 'owner'"],"cols":120,"created_ms":1795726203733,"cwd":"C:\\Users\\tester","die_with_parent":false,"exit_code":null,"finished_ms":null,"foreground":{"argv":["C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe","-NoExit","-Command","& 'node' 'C:\\r\\scripts\\coordinator.mjs' 'launch' '--runtime' 'claude' '--login' 'owner'"],"cwd":"C:\\Users\\tester","name":"powershell.exe","pid":3220},"identity":"ghostty","keep":true,"labels":{"herdr.seen":"0","herdr.space":"spproject1","herdr.tab":"tbc","where":"~ / probe-exited"},"name":null,"notify":true,"parent":null,"pid":3220,"reason":null,"reported":false,"rm":false,"rows":33,"screen":"exact","signal":null,"state":"live","status":null,"status_ms":null,"template":null,"title":"Administrator: C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe","turn":0}`);

// new behaviour: on Windows the Coordinator tab runs this Node through the coordinator command's launch, with no prompt in its argv
test('on Windows the coordinator opens a tab that runs the launch command with the settings model and effort', async () => {
  const listing = windowsSpace();
  const claude = await opened({ listing, root: WINDOWS_ROOT, platform: 'win32', node: WINDOWS_NODE,
    text: settingsText({ coordinator: { model: 'sonnet', effort: 'high' } }) });
  assert.equal(claude.code, 0, claude.said);
  assert.deepEqual(newTabs(claude.app).map(flagsOf), [{ space: 'spproject1', name: 'Coordinator', folder: 'C:\\r',
    argv: ['C:\\Program Files\\nodejs\\node.exe', 'C:\\r\\scripts\\coordinator.mjs', 'launch', '--runtime', 'claude', '--login', 'owner',
      '--model', 'sonnet', '--effort', 'high'] }]);

  const codex = await opened({ listing, root: WINDOWS_ROOT, platform: 'win32', node: WINDOWS_NODE,
    text: settingsText({ runtimes: ['codex'], coordinator: { runtime: 'codex' } }) });
  assert.equal(codex.code, 0, codex.said);
  assert.deepEqual(newTabs(codex.app).map((args) => flagsOf(args).argv),
    [['C:\\Program Files\\nodejs\\node.exe', 'C:\\r\\scripts\\coordinator.mjs', 'launch', '--runtime', 'codex', '--login', 'owner']]);
});

// new behaviour: Herdr lists a Windows space's folder with forward slashes, which is still the project's folder
test("on Windows the coordinator opens its tab in the project's space where Herdr lists that space's folder with forward slashes", async () => {
  const opens = await opened({ listing: windowsSpace('C:/r'), root: WINDOWS_ROOT, platform: 'win32', node: WINDOWS_NODE });
  assert.equal(opens.code, 0, opens.said);
  assert.deepEqual(opens.app.filter(([kind]) => kind === 'do').map((args) => args.slice(0, 2)), [['do', 'tab.new']]);
  assert.equal(flagsOf(newTabs(opens.app)[0]).space, 'spproject1');
});

test("on Windows the coordinator reads the Coordinator tab of the project's space that Herdr lists with forward slashes", async () => {
  const listing = withCoordinator(space('spproject1', 'r', [['tb1', '1']], null, 'C:/r'), ['t5']);
  const read = await coordinatorTerminals({ root: WINDOWS_ROOT, platform: 'win32', herdrApp: herdrAppFor({ spaces: [listing] }, []),
    hc: hcFor({ t5: WINDOWS_RUNNING }, []) });
  assert.equal(read.space?.id, 'spproject1');
  assert.deepEqual(read.terminals.map(({ address, running }) => ({ address, running })), [{ address: 't5', running: true }]);
});

// A Windows project whose git prints its worktrees with forward slashes: the main worktree and the detached job worktrees at `paths`.
const forwardSlashJobs = (paths, cards) => {
  const windowsRoot = 'C:\\ft\\repo';
  const job = jobFixture({ root: windowsRoot, spaces: [space('spproject1', 'repo', [['tb1', '1']], null, windowsRoot)],
    pages: [leanBoardPage(cards.map((card) => issue(card, { status: 'In progress' })))] });
  const git = gitFor(settingsText(), [], { root: 'C:/ft/repo', registered: paths.map((path) => ({ path })) });
  return { job, unfinished: () => job.unfinished({ root: windowsRoot, platform: 'win32', git }) };
};

test("on Windows the unfinished jobs check reads git's forward-slash worktree paths in both job layouts", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { job, unfinished } = forwardSlashJobs(['C:/ft/repo/.claude/worktrees/job-7', 'C:/ft/jobs/8'], [7, 8]);
  assert.equal(await unfinished(), 0, job.lines.join('\n'));
  assert.equal(job.lines.length, 2, job.lines.join('\n'));
  assert.match(job.lines[0], /^#7 continue: /);
  assert.match(job.lines[1], /^#8 continue: /);
});

test('on Windows a job terminal whose Herdr folder uses forward slashes is matched to its backslash worktree', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { job, unfinished } = forwardSlashJobs(['C:/ft/jobs/8'], [8]);
  job.addJob('t8', 8, 'claude', 'working');
  job.terminals[0].cwd = 'C:/FT/jobs/8/src';
  job.details.t8.cwd = 'C:/FT/jobs/8/src';
  job.details.t8.labels = {};
  assert.equal(await unfinished(), 0, job.lines.join('\n'));
  assert.equal(job.lines.length, 1, job.lines.join('\n'));
  assert.match(job.lines[0], /^#8 running: terminal t8$/);
});

test("on Windows the unfinished-jobs list reads job tabs of the project's space that Herdr lists with forward slashes", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const job = jobFixture({ spaces: [space('spproject1', 'r', [['tb1', '1']], null, 'C:/r')], pages: [leanBoardPage([issue(6, { status: 'In progress' })])], branches: [6] });
  job.addJob('t6', 6, 'claude', 'working');
  assert.equal(await job.unfinished({ root: WINDOWS_ROOT, platform: 'win32' }), 0, job.lines.join('\n'));
  assert.equal(job.lines.length, 1, job.lines.join('\n'));
  assert.match(job.lines[0], /^#6 running: terminal t6$/);
});

// new behaviour: an empty or relative folder is resolved against no directory, so it is no project's root, however the command's
// working directory sits against the root
test('on Windows the coordinator matches no space whose listed folder is empty, relative or the current directory', async () => {
  const here = process.cwd();
  for (const [folder, root] of [['', here], ['.', here], ['sub', `${here}/sub`], ['..\\r', `${here}/../r`]]) {
    const listing = withCoordinator(space('spproject1', 'r', [['tb1', '1']], null, folder), ['t5']);
    const read = await coordinatorTerminals({ root, platform: 'win32', herdrApp: herdrAppFor({ spaces: [listing] }, []), hc: hcFor({ t5: WINDOWS_RUNNING }, []) });
    assert.equal(read.space, undefined, `${JSON.stringify(folder)} against ${root}`);
    assert.deepEqual(read.terminals, [], JSON.stringify(folder));
  }
});

test('on Linux the coordinator matches a project space only by its exact folder', async () => {
  const listing = space('spproject1', 'r', [['tb1', '1']], null, '/srv//r');
  const read = await coordinatorTerminals({ root: '/srv/r', platform: 'linux', herdrApp: herdrAppFor({ spaces: [withCoordinator(listing, ['t5'])] }, []), hc: hcFor({ t5: liveRecord() }, []) });
  assert.equal(read.space, undefined);
  assert.deepEqual(read.terminals, []);
});

// new behaviour: Herdr wraps a Windows tab's argv in single-quoted PowerShell, so a path holding a single quote is refused before any tab
test('on Windows the coordinator refuses a Node or project path holding a single quote before opening any tab', async () => {
  const quotedRoot = "C:\\o'r";
  const byRoot = await opened({ listing: windowsSpace(quotedRoot), root: quotedRoot, platform: 'win32', node: WINDOWS_NODE });
  assert.equal(byRoot.code, 1, byRoot.said);
  assert.equal(byRoot.said, "Coordinator not opened: C:\\o'r holds a single quote, which a Windows Herdr tab cannot pass.");
  assert.deepEqual(byRoot.app.filter(([kind]) => kind === 'do'), []);

  const quotedNode = "C:\\it's\\node.exe";
  const byNode = await opened({ listing: windowsSpace(), root: WINDOWS_ROOT, platform: 'win32', node: quotedNode });
  assert.equal(byNode.code, 1, byNode.said);
  assert.equal(byNode.said, "Coordinator not opened: C:\\it's\\node.exe holds a single quote, which a Windows Herdr tab cannot pass.");
  assert.deepEqual(byNode.app.filter(([kind]) => kind === 'do'), []);
});

// new behaviour: a coordinator running through Herdr's PowerShell wrapper is kept
test('on Windows a Coordinator tab whose wrapper runs the coordinator is kept', async () => {
  const kept = await opened({ listing: windowsListing(listed('t5')), records: { t5: WINDOWS_RUNNING }, root: WINDOWS_ROOT, platform: 'win32',
    node: WINDOWS_NODE });
  assert.equal(kept.code, 5, kept.said);
  assert.equal(kept.said, 'The Coordinator tab tbc is already open in space spproject1; use it.');
  assert.deepEqual(kept.app, [['ls']]);
});

// new behaviour: the wrapper's -NoExit shell left after the coordinator exits, and a tab Herdr restored after a restart, are stopped
test('on Windows a Coordinator tab left at its PowerShell prompt or restored after a restart is replaced', async () => {
  for (const [address, record] of [['t6', WINDOWS_EXITED], ['t1', WINDOWS_RESTORED]]) {
    const replaced = await opened({ listing: windowsListing(listed(address)), records: { [address]: record }, root: WINDOWS_ROOT, platform: 'win32',
      node: WINDOWS_NODE });
    assert.equal(replaced.code, 0, `${address}: ${replaced.said}`);
    assert.deepEqual(replaced.app.filter(([kind]) => kind === 'do').map((args) => args.slice(0, 2)), [['do', 'tab.close'], ['do', 'tab.new']], address);
    assert.deepEqual(flagsOf(closes(replaced.app)[0]), { id: 'tbc' }, address);
    assert.equal(replaced.said, 'Replaced the Coordinator tab tbc, in which nothing ran.\nCoordinator opened in space spproject1.', address);
  }
});

test('on Windows a Coordinator tab whose PowerShell wrapper lacks -NoExit is not read as a stopped coordinator', async () => {
  const [program, , ...command] = WINDOWS_EXITED.argv;
  const unread = await opened({ listing: windowsListing(listed('t6')), records: { t6: { ...WINDOWS_EXITED, argv: [program, '-NoLogo', ...command] } },
    root: WINDOWS_ROOT, platform: 'win32', node: WINDOWS_NODE });
  assert.equal(unread.code, 1, unread.said);
  assert.deepEqual(unread.app, [['ls']]);
  assert.match(unread.said, /hc get t6/);
});

// new behaviour: a program the wrapper's shell started that is not Node is no coordinator, whatever its process id
test('on Windows a Coordinator tab whose foreground is another program than node.exe is not read as a coordinator or as a stopped one', async () => {
  for (const [name, argv, pid] of /** @type {[string, string[], number][]} */ ([['ping.exe', ['C:\\WINDOWS\\System32\\PING.EXE', 'localhost'], 4242],
    ['powershell.exe', ['C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', '-NoProfile'], 4243]])) {
    const record = { ...WINDOWS_EXITED, foreground: { ...WINDOWS_EXITED.foreground, name, argv, pid } };
    const unread = await opened({ listing: windowsListing(listed('t6')), records: { t6: record }, root: WINDOWS_ROOT, platform: 'win32', node: WINDOWS_NODE });
    assert.equal(unread.code, 1, `${name}: ${unread.said}`);
    assert.deepEqual(unread.app, [['ls']], name);
    assert.match(unread.said, /hc get t6/, name);
  }
});

// new behaviour: only a node.exe running this project's launch command is a coordinator; another Node program is neither it nor a stopped tab
const WINDOWS_LAUNCHER = [WINDOWS_NODE, 'C:\\r\\scripts\\coordinator.mjs', 'launch', '--runtime', 'claude', '--login', 'owner', '--model', 'opus', '--effort', 'medium'];

const withNodeForeground = (argv) => ({ ...WINDOWS_RUNNING, foreground: { ...WINDOWS_RUNNING.foreground, name: 'node.exe', argv } });

test('on Windows a Coordinator tab whose foreground node.exe runs the coordinator launch command is kept', async () => {
  const kept = await opened({ listing: windowsListing(listed('t5')), records: { t5: withNodeForeground(WINDOWS_LAUNCHER) }, root: WINDOWS_ROOT,
    platform: 'win32', node: WINDOWS_NODE });
  assert.equal(kept.code, 5, kept.said);
  assert.deepEqual(kept.app, [['ls']]);
});

// new behaviour: on Windows the relay and the wake reach a coordinator running under the launcher once Herdr reports its status, by the Linux rules
test('on Windows the relay and the wake reach a launcher coordinator by its status', async () => {
  const listing = windowsListing(listed('t5'));
  const scene = async (status) => {
    const records = { t5: { ...withNodeForeground(WINDOWS_LAUNCHER), status } };
    const relayCalls = [];
    const relay = await relayToCoordinator({ root: WINDOWS_ROOT, platform: 'win32', herdrApp: herdrAppFor(listing, []), hc: hcFor(records, relayCalls), line: PANEL_LINE });
    const wakeCalls = [];
    const wakeLines = [];
    const wakeCode = await wakeCoordinator({ root: WINDOWS_ROOT, platform: 'win32', herdrApp: herdrAppFor(listing, []), hc: hcFor(records, wakeCalls), print: (line) => wakeLines.push(line) });
    return { relay, relaySends: relayCalls.filter(([kind]) => kind === 'send'), wakeCode, wakeSends: wakeCalls.filter(([kind]) => kind === 'send'), said: wakeLines.join('\n') };
  };

  const done = await scene({ app: 'claude-code', state: 'done' });
  assert.equal(done.relay.code, 0, done.relay.message);
  assert.deepEqual(done.relaySends, [['send', 't5', PANEL_LINE]]);
  assert.equal(done.wakeCode, 0, done.said);
  assert.deepEqual(done.wakeSends, [['send', 't5', 'A card moved to Ready.']]);

  const blocked = await scene({ app: 'claude-code', state: 'blocked' });
  assert.equal(blocked.relay.code, 4, blocked.relay.message);
  assert.deepEqual(blocked.relaySends, []);
  assert.equal(blocked.wakeCode, 4, blocked.said);
  assert.deepEqual(blocked.wakeSends, []);
  assert.match(blocked.said, /is asking the owner/);
});

test('on Linux the relay and the wake never call a running Coordinator terminal whose foreground is named node.exe the Windows launcher', async () => {
  const listing = coordinatorListing(listed('t9'));
  const records = { t9: liveRecord({ foreground: 'node.exe', status: null, foregroundPid: 100 }) };

  const relayCalls = [];
  const relay = await relayToCoordinator({ root: ROOT, platform: 'linux', herdrApp: herdrAppFor(listing, []), hc: hcFor(records, relayCalls), line: PANEL_LINE });
  assert.equal(relay.code, 4, relay.message);
  assert.deepEqual(relayCalls.filter(([kind]) => kind === 'send'), []);
  assert.doesNotMatch(relay.message, /Windows launcher/);

  const wakeCalls = [];
  const wakeLines = [];
  const wakeCode = await wakeCoordinator({ root: ROOT, platform: 'linux', herdrApp: herdrAppFor(listing, []), hc: hcFor(records, wakeCalls), print: (line) => wakeLines.push(line) });
  const said = wakeLines.join('\n');
  assert.equal(wakeCode, 4, said);
  assert.deepEqual(wakeCalls.filter(([kind]) => kind === 'send'), []);
  assert.doesNotMatch(said, /Windows launcher/);
});

test('on Windows a Coordinator tab whose foreground node.exe runs another program is not read as a coordinator or as a stopped one', async () => {
  for (const [kind, argv] of /** @type {[string, string[]][]} */ ([['another script', [WINDOWS_NODE, 'C:\\tools\\build.mjs']],
    ['the Node interactive shell', [WINDOWS_NODE]], ['launch of another script', [WINDOWS_NODE, 'C:\\tools\\other.mjs', 'launch']]])) {
    const unread = await opened({ listing: windowsListing(listed('t5')), records: { t5: withNodeForeground(argv) }, root: WINDOWS_ROOT, platform: 'win32',
      node: WINDOWS_NODE });
    assert.equal(unread.code, 1, `${kind}: ${unread.said}`);
    assert.deepEqual(unread.app, [['ls']], kind);
    assert.match(unread.said, /hc get t5/, kind);
  }
});

test('on Windows a Coordinator tab whose foreground node.exe runs coordinator.mjs with another command than launch is not read as a coordinator or as a stopped one', async () => {
  const unread = await opened({ listing: windowsListing(listed('t5')), records: { t5: withNodeForeground([WINDOWS_NODE, 'C:\\r\\scripts\\coordinator.mjs', 'status']) },
    root: WINDOWS_ROOT, platform: 'win32', node: WINDOWS_NODE });
  assert.equal(unread.code, 1, unread.said);
  assert.deepEqual(unread.app, [['ls']]);
  assert.match(unread.said, /hc get t5/);
});

test('on Windows a Coordinator tab whose foreground node.exe runs another script given the coordinator launch as arguments is not read as a coordinator or as a stopped one', async () => {
  const unread = await opened({ listing: windowsListing(listed('t5')),
    records: { t5: withNodeForeground([WINDOWS_NODE, 'C:\\tools\\watch.mjs', 'C:\\r\\scripts\\coordinator.mjs', 'launch', '--runtime', 'claude', '--login', 'owner']) },
    root: WINDOWS_ROOT, platform: 'win32', node: WINDOWS_NODE });
  assert.equal(unread.code, 1, unread.said);
  assert.deepEqual(unread.app, [['ls']]);
  assert.match(unread.said, /hc get t5/);
});

test('on Windows a Coordinator tab whose foreground node.exe takes a Node option naming coordinator.mjs is not read as a coordinator or as a stopped one', async () => {
  const unread = await opened({ listing: windowsListing(listed('t5')),
    records: { t5: withNodeForeground([WINDOWS_NODE, '--import=file:///C:/tools/coordinator.mjs', 'launch']) },
    root: WINDOWS_ROOT, platform: 'win32', node: WINDOWS_NODE });
  assert.equal(unread.code, 1, unread.said);
  assert.deepEqual(unread.app, [['ls']]);
  assert.match(unread.said, /hc get t5/);
});

// new behaviour: Herdr's spelling of a Windows folder may differ from the project's in the drive letter's case, a trailing separator or case
test("on Windows the coordinator reads the Coordinator tab of the project's space that Herdr lists with another drive letter case or a trailing separator", async () => {
  for (const [folder, root] of [['c:/r', WINDOWS_ROOT], ['C:/r/', WINDOWS_ROOT], ['c:/R/', WINDOWS_ROOT], ['C:/r', 'C:\\r\\']]) {
    const listing = withCoordinator(space('spproject1', 'r', [['tb1', '1']], null, folder), ['t5']);
    const read = await coordinatorTerminals({ root, platform: 'win32', herdrApp: herdrAppFor({ spaces: [listing] }, []), hc: hcFor({ t5: WINDOWS_RUNNING }, []) });
    assert.equal(read.space?.id, 'spproject1', `${folder} against ${root}`);
  }
});

test('on Windows the coordinator opens a new space named for the last folder of the project path', async () => {
  const root = 'C:\\work\\proj';
  const opens = await opened({ listing: windowsSpace(), root, platform: 'win32', node: WINDOWS_NODE });
  assert.equal(opens.code, 0, opens.said);
  assert.deepEqual(opens.app.map((args) => args.slice(0, 2)), [['ls'], ['do', 'space.new']]);
  assert.equal(flagsOf(opens.app[1]).name, 'proj');
  assert.equal(flagsOf(opens.app[1]).folder, root);
});

test('on Windows the sole stopped Coordinator tab is closed only after its replacement is verified against the Windows terminal record', async () => {
  const listing = withCoordinator(space('spproject1', 'r', [], null, WINDOWS_ROOT), ['t6']);
  const app = [];
  const herdrApp = async (args) => {
    app.push(args);
    if (args[0] === 'ls') return { code: 0, stdout: JSON.stringify({ spaces: [listing] }), stderr: '' };
    if (args[1] === 'tab.new') {
      listing.tabs.push({ id: 'tbnew', name: 'Coordinator', terminals: listed('tnew') });
      return { code: 0, stdout: '{"space":"spproject1","tab":"tbnew","terminal":"tnew"}', stderr: '' };
    }
    listing.tabs = listing.tabs.filter(({ id }) => id !== flagsOf(args).id);
    return { code: 0, stdout: '{}', stderr: '' };
  };
  const lines = [];
  const code = await openCoordinator({ root: WINDOWS_ROOT, login: 'owner', git: gitFor(settingsText(), []), herdrApp, hc: hcFor({ t6: WINDOWS_EXITED }, []),
    capLock: (work) => work(), platform: 'win32', node: WINDOWS_NODE, print: (line) => lines.push(line) });
  assert.equal(code, 0, lines.join('\n'));
  assert.deepEqual(app.filter(([kind]) => kind === 'do').map(([, command]) => command), ['tab.new', 'tab.close']);
  assert.deepEqual(listing.tabs.map(({ id }) => id), ['tbnew']);
});

// new behaviour: only Windows takes the launch form; macOS opens the same tab argv as Linux
test('on macOS the coordinator opens the same tab argv as on Linux', async () => {
  const listing = { spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)] };
  const mac = await opened({ listing, platform: 'darwin', node: '/usr/local/bin/node' });
  assert.equal(mac.code, 0, mac.said);
  assert.deepEqual(newTabs(mac.app).map((args) => flagsOf(args).argv), [argvFor('opus', 'medium', 'owner')]);
});

// new behaviour: the launch passes the prompt as one argument, so its double quotes reach the runtime intact
test('the coordinator launch starts Claude with the prompt intact and the model and effort in its environment, and Codex with neither', async () => {
  const coordinatorPromptText = 'Coordinate this project from its Herdr space: read .agents/skills/resume/references/herdr-lead.md whole and follow its "Coordinator" section.\n{"login":"owner"}';
  const claude = await launched({ runtime: 'claude', login: 'owner', model: 'sonnet', effort: 'high' });
  assert.equal(claude.code, 0, claude.said);
  assert.deepEqual(claude.calls, [{ program: 'claude', args: ['--permission-mode', 'auto', '--', coordinatorPromptText], stdio: 'inherit',
    env: { PATH: 'C:\\bin', ANTHROPIC_MODEL: 'sonnet', CLAUDE_CODE_EFFORT_LEVEL: 'high', FABRAIK_COORDINATED_COORDINATOR: '1' } }]);

  const codex = await launched({ runtime: 'codex', login: 'owner' }, { status: 3, signal: null });
  assert.equal(codex.code, 3, codex.said);
  assert.deepEqual(codex.calls, [{ program: 'codex', args: ['--no-daemon', '--enable', 'default_mode_request_user_input', '--', coordinatorPromptText],
    stdio: 'inherit', env: { PATH: 'C:\\bin', FABRAIK_COORDINATED_COORDINATOR: '1' } }]);
});

test('1126 the Codex Coordinator launches with the question role on POSIX and Windows', async () => {
  const listing = { spaces: [space('spproject1', 'fabraik', [], null, ROOT)] };
  const text = settingsText({ runtimes: ['codex'], coordinator: { runtime: 'codex' } });
  const posix = await opened({ listing, text });
  const winTab = await opened({ listing: windowsSpace(), root: WINDOWS_ROOT, platform: 'win32', node: WINDOWS_NODE, text });
  const winChild = await launched({ runtime: 'codex', login: 'owner' });
  assert.equal(posix.code, 0, posix.said);
  assert.equal(winTab.code, 0, winTab.said);
  assert.equal(winChild.code, 0, winChild.said);
  assert.deepEqual(newTabs(winTab.app).map((args) => flagsOf(args).argv), [
    ['C:\\Program Files\\nodejs\\node.exe', 'C:\\r\\scripts\\coordinator.mjs', 'launch', '--runtime', 'codex', '--login', 'owner'],
  ]);
  const promptText = 'Coordinate this project from its Herdr space: read .agents/skills/resume/references/herdr-lead.md whole and follow its "Coordinator" section.\n{"login":"owner"}';
  const args = ['--no-daemon', '--enable', 'default_mode_request_user_input', '--', promptText];
  assert.deepEqual({ posix: flagsOf(newTabs(posix.app)[0]).argv, windows: winChild.calls }, {
    posix: ['/usr/bin/env', 'FABRAIK_COORDINATED_COORDINATOR=1', 'codex', ...args],
    windows: [{ program: 'codex', args, stdio: 'inherit', env: { PATH: 'C:\\bin', FABRAIK_COORDINATED_COORDINATOR: '1' } }],
  });
});

const ANTIGRAVITY_SETTING = settingsText({ coordinator: { runtime: 'antigravity' } });

const agyArgs = (model, effort, login = 'owner') => ['--mode', 'auto', '--model', model, '--effort', effort, '-i', prompt(login)];

// new behaviour: an Antigravity Coordinator opens only where fetched main saves it, in auto mode with no permission flag
test('1211 opens an Antigravity Coordinator only where the settings opt in, as agy in auto mode with the settings model and effort', async () => {
  const listing = { spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)] };
  for (const [why, text, runtime, argv] of /** @type {[string, string, string | undefined, string[]][]} */ ([
    ['the saved default', ANTIGRAVITY_SETTING, undefined, ['/usr/bin/env', 'FABRAIK_COORDINATED_COORDINATOR=1', 'agy', ...agyArgs('gemini-4-neon-high', 'medium')]],
    ['a chosen Antigravity open', ANTIGRAVITY_SETTING, 'antigravity', ['/usr/bin/env', 'FABRAIK_COORDINATED_COORDINATOR=1', 'agy', ...agyArgs('gemini-4-neon-high', 'medium')]],
    ['a named model and effort', settingsText({ coordinator: { runtime: 'antigravity', model: 'gemini-4-neon-low', effort: 'high' } }), undefined,
      ['/usr/bin/env', 'FABRAIK_COORDINATED_COORDINATOR=1', 'agy', ...agyArgs('gemini-4-neon-low', 'high')]],
  ])) {
    const opens = await opened({ listing, text, runtime });
    assert.equal(opens.code, 0, `${why}: ${opens.said}`);
    assert.deepEqual(newTabs(opens.app).map((args) => flagsOf(args).argv), [argv], why);
  }

  const refused = await opened({ listing, runtime: 'antigravity' });
  assert.equal(refused.code, 1, refused.said);
  assert.match(refused.said, /antigravity/);
  assert.deepEqual(refused.app.filter(([kind]) => kind === 'do'), [], 'nothing is started');
});

test('1211 the Windows Coordinator launch runs agy in auto mode with the model and effort and no permission flag', async () => {
  const winTab = await opened({ listing: windowsSpace(), root: WINDOWS_ROOT, platform: 'win32', node: WINDOWS_NODE, text: ANTIGRAVITY_SETTING });
  assert.equal(winTab.code, 0, winTab.said);
  assert.deepEqual(newTabs(winTab.app).map((args) => flagsOf(args).argv), [
    ['C:\\Program Files\\nodejs\\node.exe', 'C:\\r\\scripts\\coordinator.mjs', 'launch', '--runtime', 'antigravity', '--login', 'owner',
      '--model', 'gemini-4-neon-high', '--effort', 'medium'],
  ]);
  const winChild = await launched({ runtime: 'antigravity', login: 'owner', model: 'gemini-4-neon-low', effort: 'high' });
  assert.equal(winChild.code, 0, winChild.said);
  assert.deepEqual(winChild.calls, [{ program: 'agy', args: agyArgs('gemini-4-neon-low', 'high'), stdio: 'inherit', env: { PATH: 'C:\\bin', FABRAIK_COORDINATED_COORDINATOR: '1' } }]);
});

test('1211 a one-off Claude Code open under a saved Antigravity setting launches opus at medium', async () => {
  const named = settingsText({ coordinator: { runtime: 'antigravity', model: 'gemini-4-neon-low', effort: 'high' } });
  for (const text of [ANTIGRAVITY_SETTING, named]) {
    const posix = await opened({ listing: { spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)] }, text, runtime: 'claude' });
    assert.equal(posix.code, 0, posix.said);
    assert.deepEqual(newTabs(posix.app).map((args) => flagsOf(args).argv), [argvFor('opus', 'medium', 'owner')]);
    const winTab = await opened({ listing: windowsSpace(), root: WINDOWS_ROOT, platform: 'win32', node: WINDOWS_NODE, text, runtime: 'claude' });
    assert.equal(winTab.code, 0, winTab.said);
    assert.deepEqual(newTabs(winTab.app).map((args) => flagsOf(args).argv), [
      ['C:\\Program Files\\nodejs\\node.exe', 'C:\\r\\scripts\\coordinator.mjs', 'launch', '--runtime', 'claude', '--login', 'owner', '--model', 'opus', '--effort', 'medium'],
    ]);
  }
});

test('1211 the command line accepts an Antigravity open and launch and still refuses an Antigravity start', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const listing = (name, root) => ({ spaces: [space('spproject1', name, [], null, root)] });
  const opens = wireFixture(t, { listing, text: ANTIGRAVITY_SETTING });
  for (const args of [['open', '--runtime', 'antigravity'], ['open', '--login', 'owner', '--runtime', 'antigravity']]) {
    const done = opens.run(args);
    assert.equal(done.status, 0, args.join(' ') + done.stdout + done.stderr);
  }
  const agy = (login) => ['/usr/bin/env', 'FABRAIK_COORDINATED_COORDINATOR=1', 'agy', ...agyArgs('gemini-4-neon-high', 'medium', login)];
  assert.deepEqual(newTabs(opens.calls().filter(({ tool }) => tool === 'herdr-app').map(({ args }) => args)).map((args) => flagsOf(args).argv),
    [agy('octocat'), agy('owner')]);

  const wire = wireFixture(t, { listing, text: ANTIGRAVITY_SETTING });
  const launch = wire.run(['launch', '--runtime', 'antigravity', '--login', 'owner', '--model', 'gemini-4-neon-low', '--effort', 'high']);
  assert.doesNotMatch(launch.stderr, /^usage: /, 'the launch parses');
  const refused = wire.run(['start', '5', '--login', 'owner', '--runtime', 'antigravity']);
  assert.equal(refused.status, 2, refused.stdout + refused.stderr);
  assert.match(refused.stderr, /^usage: node scripts\/coordinator\.mjs /);
});

// new behaviour: a runtime that cannot be started is named with its cause
test('the coordinator launch prints why the runtime did not run and exits 1', async () => {
  const failed = await launched({ runtime: 'claude', login: 'owner', model: 'opus', effort: 'medium' },
    { error: new Error('spawnSync claude ENOENT'), status: null, signal: null });
  assert.equal(failed.code, 1);
  assert.equal(failed.said, 'Coordinator not started: claude did not run: spawnSync claude ENOENT');
});

test('the coordinator launch exits 1 where a signal ended the runtime', async () => {
  const ended = await launched({ runtime: 'claude', login: 'owner', model: 'opus', effort: 'medium' }, { status: null, signal: 'SIGTERM', error: undefined });
  assert.equal(ended.code, 1, ended.said);
});

test('the coordinator cap reader defaults to 5 and accepts a whole number from 1 or off', (t) => {
  const state = mkdtempSync(join(tmpdir(), 'coordinator-cap-'));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  const path = join(state, 'lead.json');
  const whole = (cap) => `${path} must set cap to a whole number from 1, or "off", not ${JSON.stringify(cap)}`;

  assert.equal(readCap(path), 5);
  for (const text of ['{}', '{"other":1}']) {
    writeFileSync(path, text);
    assert.equal(readCap(path), 5, text);
  }
  for (const cap of [1, 17, 9007199254740991, 'off']) {
    writeFileSync(path, JSON.stringify({ cap }));
    assert.equal(readCap(path), cap);
  }
  for (const cap of [0, -1, 2.5, '4', 'OFF', null]) {
    writeFileSync(path, JSON.stringify({ cap }));
    assert.throws(() => readCap(path), { message: whole(cap) }, JSON.stringify(cap));
  }
  writeFileSync(path, '{"cap":9007199254740992}');
  assert.throws(() => readCap(path), { message: `${path} sets cap too large to store exactly; the largest is 9007199254740991` });
  writeFileSync(path, '{"cap": 1e309}');
  assert.throws(() => readCap(path), { message: `${path} sets cap too large to store exactly; the largest is 9007199254740991` });
  writeFileSync(path, '{"cap": -1e309}');
  assert.throws(() => readCap(path), { message: `${path} must set cap to a whole number from 1, or "off", not -Infinity` });
  for (const root of ['[]', 'null', '"x"']) {
    writeFileSync(path, root);
    assert.throws(() => readCap(path), { message: `${path} must hold a JSON object` }, root);
  }
  for (const text of ['{', '{"token":"sk-SECRET-789"']) {
    writeFileSync(path, text);
    assert.throws(() => readCap(path), (error) => {
      assert.equal(/** @type {Error} */ (error).message, `${path} is not JSON`);
      assert.ok(!/** @type {Error} */ (error).message.includes('sk-SECRET'));
      return true;
    }, text);
  }
});

test('two coordinator opens racing leave one Coordinator tab, and the second closes no starting coordinator', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const state = mkdtempSync(join(tmpdir(), 'coordinator-race-'));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  const spaces = [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)];
  const app = [];
  const herdrApp = async (args) => {
    app.push(args);
    if (args[0] === 'ls') return { code: 0, stdout: JSON.stringify({ spaces }), stderr: '' };
    if (args[1] === 'tab.new') spaces[0].tabs.push(/** @type {{ id: string, name: string }} */ ({ id: 'tbnew', name: 'Coordinator', terminals: [{ terminal: 'tnew' }] }));
    return { code: 0, stdout: '{}', stderr: '' };
  };
  const starting = liveRecord({ foreground: 'env', status: null, foregroundPid: 100 });
  const open = () => openCoordinator({ root: ROOT, login: 'owner', git: gitFor(settingsText(), []), herdrApp, hc: hcFor({ tnew: starting }, []),
    capLock: (work) => capLock(state, work), print: () => {} });
  const codes = await Promise.all([open(), open()]);
  assert.deepEqual([...codes].sort(), [0, 5]);
  assert.equal(newTabs(app).length, 1, 'one Coordinator tab is made');
  assert.deepEqual(closes(app), [], 'the starting coordinator is not closed');
});

// Whether this machine lets an unprivileged process create a file symlink. Copied from factory-sync.test.mjs, which no test file imports from.
function fileSymlinksAvailable() {
  const dir = mkdtempSync(join(tmpdir(), 'coordinator-symlink-probe-'));
  try {
    writeFileSync(join(dir, 'target'), '');
    symlinkSync('target', join(dir, 'link'), 'file');
    return true;
  } catch (error) {
    if (process.platform === 'win32' && /** @type {NodeJS.ErrnoException} */ (error).code === 'EPERM') return false;
    throw error;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const FILE_SYMLINKS = fileSymlinksAvailable();

const NEEDS_FILE_SYMLINK = { skip: !FILE_SYMLINKS && 'creating a file symlink on Windows needs Developer Mode or administrator rights' };

// A child process that holds `lockLeadFile(path)` exclusively, or `capLock` over `path`'s folder when `viaCap`, prints `held`
// and stays alive until `stop` kills it.
async function lockHolder(path, viaCap = false) {
  const code = `import { capLock, lockLeadFile } from ${JSON.stringify(CAP_LOCK_URL)};
    const hold = () => { console.log('held'); return new Promise(() => setInterval(() => {}, 1e6)); };
    ${viaCap ? `await capLock(${JSON.stringify(dirname(path))}, hold);` : `await lockLeadFile(${JSON.stringify(path)}); await hold();`}`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
  const closed = once(child, 'close');
  const first = await Promise.race([once(child.stdout, 'data').then(([chunk]) => String(chunk).trim()), closed.then(([code, signal]) => `exited with ${code ?? signal} before holding the lock`)]);
  assert.equal(first, 'held');
  return { running: () => child.exitCode === null, stop: async () => { child.kill('SIGKILL'); await closed; } };
}

// existing behaviour: the cap lock makes the count and the launch one step across coordinators
test('cap lock: two coordinator starts at a cap of one launch one job and refuse the other', async (t) => {
  const state = lockFolder(t);
  const cardOf = (fixture) => fixture.runs().at(-1).find((arg, index, args) => args[index - 1] === '--label' && arg.startsWith('fabraik.card=')).slice('fabraik.card='.length);
  const rootA = workflowRepository(t);
  const first = jobFixture({ root: rootA, spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, rootA)], pages: READY_BOARD(),
    onLaunch: () => first.addJob('t10', cardOf(first), 'env', null) });
  const rootB = workflowRepository(t);
  const second = jobFixture({ root: rootB, spaces: [space('spproject2', 'fabraik2', [['tb1', '1']], null, rootB)], pages: READY_BOARD(),
    onLaunch: () => second.addJob('t20', cardOf(second), 'env', null, { 'fabraik.space': 'spproject2' }) });
  second.coordinatorAddresses = ['t1'];
  second.details.t1 = { ...liveRecord({ foregroundPid: 101 }), address: 't1', cwd: rootB };
  delete second.details.t0;
  second.launch = { code: 0, stdout: JSON.stringify({ address: 't20' }), stderr: '' };

  // Each contender lists the jobs of both fixtures, waiting up to 1 s for the other to reach its own listing first.
  const listed = [];
  const arrived = Promise.withResolvers();
  let arrivals = 0;
  const machine = (own, other) => async (args) => {
    if (args.join(' ') === 'ls --label fabraik.role=job --json') {
      if (++arrivals === 2) arrived.resolve(undefined);
      const timer = setTimeout(() => arrived.resolve(undefined), 1000);
      await arrived.promise;
      clearTimeout(timer);
      const terminals = (await Promise.all([own.hc(args), other.hc(args)])).flatMap((reply) => JSON.parse(reply.stdout).terminals);
      listed.push(terminals.length);
      return { code: 0, stdout: JSON.stringify({ hidden_finished: 0, machines: [], terminals }), stderr: '' };
    }
    const reply = await own.hc(args);
    return args[0] === 'get' && reply.code !== 0 ? other.hc(args) : reply;
  };
  const options = (own, other) => ({ cap: () => 1, capLock: (work) => capLock(state, work), hc: machine(own, other) });
  const codes = await Promise.all([first.start(5, { ...options(first, second), parent: 't0' }), second.start(6, { ...options(second, first), parent: 't1' })]);
  assert.deepEqual([...codes].sort(), [0, 1]);
  assert.equal(first.runs().length + second.runs().length, 1);
  assert.deepEqual(listed, [0, 1], 'the second count saw the first launch');
  const [[winner], [loser, refused]] = codes[0] === 0 ? [[5, first], [6, second]] : [[6, second], [5, first]];
  assert.deepEqual(refused.lines, [`Card ${loser} not started: 1 of 1 running places are taken (cards ${winner}); a job waiting on the owner takes none.`]);
});

// existing behaviour: a lock lives as long as its holding process and no longer
test('cap lock: a live holder in another process keeps the lock and a dead one frees it', async (t) => {
  const state = lockFolder(t);
  const path = join(state, 'cap.lock');
  const holder = await lockHolder(path, true);
  try {
    assert.equal(await lockLeadFile(path, { waitMs: 0 }), undefined, 'a live holder keeps the lock');
    assert.equal(holder.running(), true, 'the holder is still alive after the busy check');
  } finally {
    await holder.stop();
  }
  assert.equal(await capLock(state, () => 'worked'), 'worked', 'a killed holder frees the lock');
});

// the wait budget runs on the monotonic clock: a wall clock that stands still must not keep a waiter waiting
test('cap lock: the wait budget ignores a wall clock that stands still', { timeout: 5000 }, async (t) => {
  const path = join(lockFolder(t), 'cap.lock');
  const holder = await lockHolder(path);
  try {
    t.mock.timers.enable({ apis: ['Date'] });
    assert.equal(await lockLeadFile(path, { waitMs: 200 }), undefined, 'the waiter gave up on a stopped wall clock');
  } finally {
    t.mock.timers.reset();
    await holder.stop();
  }
});

// existing behaviour: shared probes wait for no one but an exclusive holder
test('cap lock: shared probes see an exclusive holder and do not block each other', async (t) => {
  const state = lockFolder(t);
  const path = join(state, 'cap.lock');
  const holder = await lockHolder(path);
  try {
    assert.equal(await lockLeadFile(path, { shared: true, waitMs: 0, create: false }), undefined, 'an exclusive holder is seen');
  } finally {
    await holder.stop();
  }
  const one = await lockLeadFile(path, { shared: true, waitMs: 0, create: false });
  const two = await lockLeadFile(path, { shared: true, waitMs: 0, create: false });
  try {
    assert.notEqual(one, undefined);
    assert.notEqual(two, undefined, 'a second shared probe is not blocked');
    assert.equal(await lockLeadFile(path, { waitMs: 0 }), undefined, 'shared holders keep an exclusive lock out');
  } finally {
    for (const lock of [one, two]) lock?.release();
  }
  const gone = join(state, 'gone.lock');
  await assert.rejects(lockLeadFile(gone, { create: false, shared: true, waitMs: 0 }));
  assert.equal(existsSync(gone), false, 'a read-only probe creates no file');
});

// existing behaviour: a symbolic link is never opened as a lock file
test('cap lock: a symbolic link in place of a lock file is refused', NEEDS_FILE_SYMLINK, async (t) => {
  const state = lockFolder(t);
  writeFileSync(join(state, 'target.lock'), '', { mode: 0o600 });
  symlinkSync('target.lock', join(state, 'cap.lock'), 'file');
  await assert.rejects(lockLeadFile(join(state, 'cap.lock')), (/** @type {Error} */ error) => /symbolic link/.test(error.message) && !/while it was being locked/.test(error.message));
});

// The error a lock refuses with, after checking that the work it guards never ran; `take` locks and runs the work it is given.
async function refusal(take) {
  let ran = false;
  const error = await take(() => { ran = true; }).then(() => undefined, (/** @type {Error} */ failure) => failure);
  assert.equal(ran, false, 'the work never runs');
  assert.ok(error instanceof Error, 'the lock is refused');
  return error;
}

// Runs work under an exclusive `lockLeadFile(path, options)` as `capLock` runs its work, releasing the lock after.
const underLock = (path, options) => async (work) => {
  const lock = await lockLeadFile(path, options);
  assert.ok(lock, 'the lock is acquired');
  try {
    return work();
  } finally {
    lock.release();
  }
};

// The lock's own way of opening a file, which an injected `open` calls once it has changed the file.
const openDefault = (path, options) => new DatabaseSync(path, options);

// new behaviour: a lock file holding data is not a lock file
test('cap lock: a lock file holding data is refused', async (t) => {
  const state = lockFolder(t);
  const path = join(state, 'cap.lock');
  writeFileSync(path, 'not a lock', { mode: 0o600 });
  assert.match((await refusal((work) => capLock(state, work))).message, /is not a lock file/);
  await assert.rejects(lockLeadFile(path, { shared: true, waitMs: 0 }), /is not a lock file/);
});

// new behaviour: a lock file is refused while a SQLite journal sits beside it
test('cap lock: a lock file with a SQLite journal beside it is refused', async (t) => {
  const state = lockFolder(t);
  writeFileSync(join(state, 'cap.lock'), '', { mode: 0o600 });
  writeFileSync(join(state, 'cap.lock-journal'), '', { mode: 0o600 });
  assert.match((await refusal((work) => capLock(state, work))).message, /a SQLite journal is beside it/);
});

// new behaviour: a lock folder others can read is refused, naming the folder, and a private one is used
test('cap lock: a lock folder not private to this account is refused', { skip: process.platform === 'win32' && 'Windows has no folder modes' }, async (t) => {
  const state = lockFolder(t);
  chmodSync(state, 0o755);
  const { message } = await refusal((work) => capLock(state, work));
  assert.ok(message.startsWith(`${state} must be `), message);
  chmodSync(state, 0o700);
  assert.equal(await capLock(state, () => 'worked'), 'worked');

  // A private folder under a parent another account can change is refused too.
  const parent = lockFolder(t);
  const folder = join(parent, 'state');
  mkdirSync(folder, { mode: 0o700 });
  chmodSync(parent, 0o770);
  const ancestor = await refusal((work) => capLock(folder, work));
  assert.equal(ancestor.message, `${folder} has an ancestor ${parent} that another account can change`);
  chmodSync(parent, 0o700);
  assert.equal(await capLock(folder, () => 'worked'), 'worked');

  // On macOS an access control list lets another account change a 0700 parent's entries.
  if (process.platform === 'darwin') {
    execFileSync('/bin/chmod', ['+a', 'group:everyone allow add_subdirectory,delete_child', parent]);
    const listed = await refusal((work) => capLock(folder, work));
    assert.equal(listed.message, `${folder} has an ancestor ${parent} that another account can change`);
    execFileSync('/bin/chmod', ['-N', parent]);
    assert.equal(await capLock(folder, () => 'worked'), 'worked');

    // An inherit-only entry on the lock folder reaches the lock files it holds.
    execFileSync('/bin/chmod', ['+a', 'group:everyone allow add_file,file_inherit,only_inherit', folder]);
    const own = await refusal((work) => capLock(folder, work));
    assert.equal(own.message, `${folder} has an access control list that lets another account change it`);
    execFileSync('/bin/chmod', ['-N', folder]);
    assert.equal(await capLock(folder, () => 'worked'), 'worked');
  }
});

// new behaviour: a macOS access control list entry that lets another account change entries is a grant
test('cap lock: an access control list that lets another account change entries is a grant', () => {
  const head = 'drwx------+ 3 me  staff  96 Nov 26 10:00 /tmp/x';
  const listing = (...entries) => [head, ...entries].join('\n');
  const owner = ' 0: user:me allow add_subdirectory,delete_child';
  const denied = ' 0: group:everyone deny delete';
  const staff = ' 0: group:staff inherited allow list,add_subdirectory';
  const root = ' 0: user:root allow delete_child';
  const other = ' 1: user:other allow writesecurity';
  const spaced = ' 0: group:Domain Users allow add_subdirectory,delete_child';
  const inheritOnly = ' 0: group:staff allow delete,file_inherit,only_inherit';
  assert.equal(aclGrantsOthers(listing(owner), 'me'), undefined);
  assert.equal(aclGrantsOthers(listing(denied), 'me'), undefined);
  assert.equal(aclGrantsOthers(listing(staff), 'me'), staff);
  assert.equal(aclGrantsOthers(listing(root), 'me'), undefined);
  assert.equal(aclGrantsOthers(head, 'me'), undefined);
  assert.equal(aclGrantsOthers(listing(owner, other), 'me'), other);
  assert.equal(aclGrantsOthers(listing(spaced), 'me'), spaced);
  assert.equal(aclGrantsOthers(listing(inheritOnly), 'me'), undefined);
  assert.equal(aclGrantsOthers(listing(inheritOnly), 'me', true), inheritOnly);
});

// new behaviour: on Windows the lock refuses a folder outside the user profile, whose default permissions it relies on
test('cap lock: on Windows a lock folder outside the user profile is refused', { skip: process.platform !== 'win32' && 'the user profile boundary applies on Windows only' }, async (t) => {
  const state = lockFolder(t);
  const elsewhere = lockFolder(t);
  const code = `import { capLock } from ${JSON.stringify(CAP_LOCK_URL)};
    console.log(await capLock(${JSON.stringify(state)}, () => 'worked'));`;
  const run = (profile) => spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', env: { ...process.env, USERPROFILE: profile } });
  const outside = run(elsewhere);
  assert.notEqual(outside.status, 0, outside.stdout);
  assert.match(outside.stderr, /must be inside the user profile/);
  const inside = run(dirname(state));
  assert.equal(inside.status, 0, inside.stderr);
  assert.equal(inside.stdout.trim(), 'worked');
});

// new behaviour: a held lock whose file another takes the place of fails its check
test('cap lock: a held lock whose file is replaced fails its check', { skip: process.platform === 'win32' && 'a held file cannot be renamed on Windows' }, async (t) => {
  const state = lockFolder(t);
  const path = join(state, 'cap.lock');
  const lock = await lockLeadFile(path);
  assert.ok(lock, 'the lock is acquired');
  t.after(() => lock.release());
  writeFileSync(join(state, 'fresh.lock'), '', { mode: 0o600 });
  renameSync(join(state, 'fresh.lock'), path);
  assert.throws(() => lock.check(), /changed while locked: another file took its place/);
});

// new behaviour: a lock file swapped for another between its admission and its lock is refused
test('cap lock: a lock file replaced before it is locked is refused', async (t) => {
  const state = lockFolder(t);
  const path = join(state, 'cap.lock');
  const fresh = join(state, 'fresh.lock');
  const open = (file, options) => {
    writeFileSync(fresh, '', { mode: 0o600 });
    renameSync(fresh, file);
    return openDefault(file, options);
  };
  const { message } = await refusal(underLock(path, { open }));
  assert.match(message, /changed while it was being locked: another file took its place/);
});

// new behaviour: a busy answer from a file swapped in before the lock is refused rather than reported as busy
test('cap lock: a busy lock file replaced before it is locked is refused', { skip: process.platform === 'win32' && 'a held file cannot be renamed on Windows' }, async (t) => {
  const state = lockFolder(t);
  const path = join(state, 'cap.lock');
  const other = join(state, 'other.lock');
  const holder = await lockHolder(other);
  try {
    const open = (file, options) => {
      renameSync(other, file);
      return openDefault(file, options);
    };
    await assert.rejects(lockLeadFile(path, { waitMs: 0, open }), /changed while it was being locked: another file took its place/);
  } finally {
    await holder.stop();
  }
});

// new behaviour: a probe never creates the lock file it reads, even when the file vanishes after admission
test('cap lock: a probe whose lock file vanishes before it opens creates no file', async (t) => {
  const state = lockFolder(t);
  const gone = join(state, 'gone.lock');
  writeFileSync(gone, '', { mode: 0o600 });
  const open = (file, options) => {
    unlinkSync(file);
    return openDefault(file, options);
  };
  await assert.rejects(lockLeadFile(gone, { shared: true, waitMs: 0, create: false, open }));
  assert.equal(existsSync(gone), false, 'the probe creates no file');
});

// new behaviour: a lock file whose properties stop qualifying while it is locked is refused
test('cap lock: a lock file that stops qualifying while it is being locked is refused', { skip: process.platform === 'win32' && 'Windows has no file modes' }, async (t) => {
  const state = lockFolder(t);
  const path = join(state, 'cap.lock');
  const open = (file, options) => {
    chmodSync(file, 0o644);
    return openDefault(file, options);
  };
  const { message } = await refusal(underLock(path, { open }));
  assert.match(message, /changed while it was being locked: .*mode 0644/);
});

// new behaviour: a SQLite database swapped in at the lock path keeps its journal mode, because the lock refuses a file with pages before its pragma
test('cap lock: a SQLite database swapped in before it is locked keeps its journal mode', async (t) => {
  const state = lockFolder(t);
  const path = join(state, 'cap.lock');
  const staged = join(state, 'staged.db');
  const database = new DatabaseSync(staged);
  database.exec("PRAGMA journal_mode = WAL; CREATE TABLE kept (value TEXT); INSERT INTO kept VALUES ('row')");
  database.close();
  const journalMode = (file) => [...readFileSync(file).subarray(18, 20)];
  assert.deepEqual(journalMode(staged), [2, 2]);
  const open = (file, options) => {
    renameSync(staged, file);
    return openDefault(file, options);
  };
  const { message } = await refusal(underLock(path, { open }));
  assert.deepEqual(journalMode(path), [2, 2]);
  const swapped = new DatabaseSync(path);
  try {
    assert.equal(swapped.prepare('SELECT value FROM kept').get()?.value, 'row');
  } finally {
    swapped.close();
  }
  assert.equal(message, `${path} is not a lock file: is not empty`);
});

// new behaviour
test('cap lock: a cap save writes inside a held cap lock and keeps other keys', async (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-cap-save-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, '.agents'));
  writeFileSync(join(root, '.agents', 'factory-settings.json'), '{"version":1,"seats":{},"herdr":true}');
  const state = lockFolder(t);
  mkdirSync(join(state, 'fabraik-lead'), { mode: 0o700 });
  const path = join(state, 'fabraik-lead', 'cap.lock');
  const config = join(root, 'config');
  const lead = join(config, 'fabraik', 'lead.json');
  mkdirSync(dirname(lead), { recursive: true });
  writeFileSync(lead, '{"cap":3,"keep":"x"}');
  const holder = await lockHolder(path, true);
  t.after(() => holder.stop());

  const attempted = Promise.withResolvers();
  // Set before the holder is stopped, so work that runs while the holder still holds the lock sees it false.
  let released = false;
  let recorded;
  const loadCapLock = async () => ({
    lockMachineCap: (work, env) => {
      attempted.resolve(undefined);
      return lockMachineCap(async () => {
        assert.equal(released, true, 'the save waited for the holder to exit');
        const probe = await lockLeadFile(path, { shared: true, waitMs: 0, create: false });
        probe?.release();
        assert.equal(probe, undefined, 'the save holds the cap lock while it writes');
        const result = await work();
        recorded = readFileSync(lead, 'utf8');
        return result;
      }, env);
    },
  });
  const printed = [];
  const errors = [];
  const saving = settingsCommand(['machine', 'cap=7'], { root, env: { XDG_CONFIG_HOME: config, XDG_STATE_HOME: state },
    print: (line) => printed.push(line), printError: (line) => errors.push(line), loadCapLock });
  await Promise.race([attempted.promise, saving.then(() => { throw new Error('saved without taking the cap lock'); })]);
  assert.equal(readFileSync(lead, 'utf8'), '{"cap":3,"keep":"x"}');
  assert.equal(holder.running(), true, 'the holder still holds the cap lock');
  released = true;
  await holder.stop();
  assert.equal(await saving, 0, [...printed, ...errors].join('\n'));
  assert.deepEqual(JSON.parse(recorded), { cap: 7, keep: 'x' });
  assert.deepEqual(printed, ['Saved on this machine. Applies at once.']);
});

test('ANTI-REGRESSION: coordinator open closes nothing it cannot prove stopped', async () => {
  const running = await opened({ listing: coordinatorListing(listed('t9')), records: { t9: liveRecord() } });
  assert.equal(running.code, 5);
  assert.deepEqual(closes(running.app), []);
  assert.deepEqual(newTabs(running.app), []);

  const unreadable = await opened({ listing: coordinatorListing(listed('t9')) });
  assert.equal(unreadable.code, 1);
  assert.match(unreadable.said, /hc get t9/);
  assert.deepEqual(closes(unreadable.app), []);
  assert.deepEqual(newTabs(unreadable.app), []);

  const unknown = await opened({ listing: coordinatorListing(listed('t9')), records: { t9: liveRecord({ state: 'unknown' }) } });
  assert.equal(unknown.code, 1);
  assert.deepEqual(closes(unknown.app), []);
  assert.deepEqual(newTabs(unknown.app), []);
});

test('coordinator open refuses a space holding more than one Coordinator tab', async () => {
  const listing = { spaces: [{ ...space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT),
    tabs: [{ id: 'tb1', name: '1', terminals: [] }, { id: 'tbc1', name: 'Coordinator', terminals: listed('t8') }, { id: 'tbc2', name: 'Coordinator', terminals: listed('t9') }] }] };
  const refused = await opened({ listing, records: { t8: liveRecord({ state: 'finished' }), t9: liveRecord() } });
  assert.equal(refused.code, 1);
  assert.deepEqual(closes(refused.app), []);
  assert.deepEqual(newTabs(refused.app), []);
  assert.match(refused.said, /tbc1/);
  assert.match(refused.said, /tbc2/);
});
