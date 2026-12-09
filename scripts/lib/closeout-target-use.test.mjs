import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  UNREADABLE_MOUNT_TABLE,
  UNSUPPORTED_PLATFORM_REASON,
  findMountAtOrBelow,
  inspectListenerUse,
  inspectTargetUse,
  namesPath,
  readMountPoints,
} from './closeout-target-use.mjs';

const SKIP_POSIX = process.platform === 'win32' && 'closeout target-use inspection uses POSIX paths and tools; Windows has no in-use check';

const PS_ARGS = ['-ww', '-A', '-o', 'pid=', '-o', 'ppid=', '-o', 'pgid=', '-o', 'tpgid=', '-o', 'tty=', '-o', 'args='];

const ok = (stdout = '', stderr = '') => ({ status: 0, stdout, stderr });
const psRow = (pid, ppid, pgid, tpgid, tty, args) =>
  `${String(pid).padStart(5)} ${String(ppid).padStart(5)} ${String(pgid).padStart(5)} ${String(tpgid).padStart(5)} ${tty.padEnd(8)} ${args}`;

test('inspectTargetUse distinguishes busy processes, idle shells, child-holding shells, and argument-naming processes', { skip: SKIP_POSIX }, () => {
  const target = '/tmp/work/job-23';
  const canonical = '/private/tmp/work/job-23';
  const forms = [target, canonical];

  // Non-shell process on a directory target holds as inUse without calling ps.
  {
    const calls = [];
    const notes = [];
    const result = inspectTargetUse({
      path: target,
      forms,
      directory: true,
      pid: 900,
      note: (message) => notes.push(message),
      run: (command, args) => {
        calls.push({ command, args });
        return ok(`p201\ncnode\nfcwd\nn${target}\n`);
      },
    });
    assert.deepEqual(result, { reason: 'pid 201 (node) uses it', inUse: true });
    assert.deepEqual(calls, [{ command: 'lsof', args: ['-nP', '-Fpcfn', '-x', 'f', '+D', target] }]);
    assert.deepEqual(notes, []);
  }

  // Non-cwd fd on a shell (on a file target) also holds immediately without calling ps.
  {
    const calls = [];
    const result = inspectTargetUse({
      path: `${target}/script.sh`,
      forms: [`${target}/script.sh`],
      directory: false,
      pid: 900,
      note: () => {},
      run: (command, args) => {
        calls.push({ command, args });
        return ok(`p202\ncbash\nfcwd\nn${target}\nf3\nn${target}/script.sh\n`);
      },
    });
    assert.deepEqual(result, { reason: 'pid 202 (bash) uses it', inUse: true });
    assert.deepEqual(calls, [{ command: 'lsof', args: ['-nP', '-Fpcfn', `${target}/script.sh`] }]);
  }

  // Idle login and interactive shells pass with notes emitted for each shell.
  {
    const calls = [];
    const notes = [];
    const lsofOut = [
      'p301', 'cbash', 'fcwd', `n${target}`,
      'p302', 'c-zsh', 'fcwd', `n${target}`,
      'p303', 'csh', 'fcwd', `n${target}`,
      'p304', 'cbash', 'fcwd', `n${target}`,
      '',
    ].join('\n');
    const psOut = [
      psRow(1, 0, 1, -1, '?', '/sbin/init'),
      psRow(301, 1, 301, 301, 'pts/0', 'bash'),
      psRow(302, 1, 302, 302, 'pts/1', '-zsh'),
      psRow(303, 1, 303, 303, 'pts/2', '/bin/sh -i'),
      psRow(304, 1, 304, 304, 'pts/3', '/usr/bin/bash --login'),
      psRow(900, 1, 900, -1, '?', 'node scripts/closeout-cleanup.mjs'),
      '',
    ].join('\n');
    const result = inspectTargetUse({
      path: target,
      forms,
      directory: true,
      pid: 900,
      note: (message) => notes.push(message),
      run: (command, args) => {
        calls.push({ command, args });
        return command === 'lsof' ? ok(lsofOut) : ok(psOut);
      },
    });
    assert.equal(result, null);
    assert.deepEqual(calls, [
      { command: 'lsof', args: ['-nP', '-Fpcfn', '-x', 'f', '+D', target] },
      { command: 'ps', args: PS_ARGS },
    ]);
    assert.deepEqual(notes, [
      `idle shell pid 301 (bash) in ${target} is not a hold`,
      `idle shell pid 302 (-zsh) in ${target} is not a hold`,
      `idle shell pid 303 (sh) in ${target} is not a hold`,
      `idle shell pid 304 (bash) in ${target} is not a hold`,
    ]);
  }

  // Sitting shell with a child process holds as busy.
  {
    const notes = [];
    const result = inspectTargetUse({
      path: target,
      forms,
      directory: true,
      pid: 900,
      note: (message) => notes.push(message),
      run: (command) => command === 'lsof'
        ? ok(`p310\ncbash\nfcwd\nn${target}\n`)
        : ok([
          psRow(310, 1, 310, 310, 'pts/0', 'bash'),
          psRow(311, 310, 311, 311, 'pts/0', 'sleep 60'),
          '',
        ].join('\n')),
    });
    assert.deepEqual(result, { reason: 'pid 310 (bash) uses it', inUse: true });
    assert.deepEqual(notes, []);
  }

  // Sitting shell not leading foreground (tpgid !== pid, tty === '?', tty === '??') or missing from ps holds.
  for (const [label, psRows] of /** @type {const} */ ([
    ['tpgid mismatch', [psRow(312, 1, 312, 999, 'pts/0', 'bash')]],
    ['unknown tty ?', [psRow(312, 1, 312, 312, '?', 'bash')]],
    ['unknown tty ??', [psRow(312, 1, 312, 312, '??', 'bash')]],
    ['missing from ps', [psRow(1, 0, 1, -1, '?', '/sbin/init')]],
  ])) {
    const result = inspectTargetUse({
      path: target,
      forms,
      directory: true,
      pid: 900,
      note: () => {},
      run: (command) => command === 'lsof'
        ? ok(`p312\ncbash\nfcwd\nn${target}\n`)
        : ok(`${psRows.join('\n')}\n`),
    });
    assert.deepEqual(result, { reason: 'pid 312 (bash) uses it', inUse: true }, label);
  }

  // Sitting shell started with -c (non-plain interactive start) holds as busy.
  {
    const result = inspectTargetUse({
      path: target,
      forms,
      directory: true,
      pid: 900,
      note: () => {},
      run: (command) => command === 'lsof'
        ? ok(`p316\ncbash\nfcwd\nn${target}\n`)
        : ok(`${psRow(316, 1, 316, 316, 'pts/0', 'bash -c "sleep 60"')}\n`),
    });
    assert.deepEqual(result, { reason: 'pid 316 (bash) uses it', inUse: true });
  }

  // Sitting shell naming target in args holds via processRetention before plainInteractiveStart and never echoes secrets.
  {
    const result = inspectTargetUse({
      path: target,
      forms,
      directory: true,
      pid: 900,
      note: () => {},
      run: (command) => command === 'lsof'
        ? ok(`p317\ncbash\nfcwd\nn${target}\n`)
        : ok(`${psRow(317, 1, 317, 317, 'pts/0', `bash --rcfile ${target}/.bashrc --secret=top`)}\n`),
    });
    assert.deepEqual(result, { reason: 'pid 317 names it in its arguments', inUse: true });
    assert.equal(result.reason.includes('secret'), false);
  }

  // Ancestor-chain processes naming the target are exempt; a non-ancestor naming any target form holds.
  {
    const psOut = [
      psRow(700, 1, 700, 700, 'pts/4', `bash -c "node cleanup --scratch ${target}"`),
      psRow(800, 700, 800, 800, 'pts/4', `node runner ${canonical}`),
      psRow(900, 800, 900, 900, 'pts/4', `node scripts/closeout-cleanup.mjs --scratch ${target}`),
      '',
    ].join('\n');
    const clean = inspectTargetUse({
      path: target,
      forms,
      directory: true,
      pid: 900,
      note: () => {},
      run: (command) => command === 'lsof' ? { status: 1, stdout: '', stderr: '' } : ok(psOut),
    });
    assert.equal(clean, null);

    const held = inspectTargetUse({
      path: target,
      forms,
      directory: true,
      pid: 900,
      note: () => {},
      run: (command) => command === 'lsof'
        ? { status: 1, stdout: '', stderr: '' }
        : ok(`${psOut}${psRow(450, 1, 450, -1, '?', `tail -f ${canonical}/app.log --token=topsecret`)}\n`),
    });
    assert.deepEqual(held, { reason: 'pid 450 names it in its arguments', inUse: true });
    assert.equal(held.reason.includes('topsecret'), false);
  }
});

test('inspectTargetUse fails closed as unverifiable on incomplete or hostile lsof and ps observations', { skip: SKIP_POSIX }, () => {
  const target = '/tmp/work/job-23';
  const forms = [target];
  const warningFor = (mount) =>
    `lsof: WARNING: can't stat() fuse.gvfsd-fuse file system ${mount}\n      Output information may be incomplete.\n`;

  for (const [label, lsofResult, expectedReason] of /** @type {const} */ ([
    ['lsof absent', { absent: true }, 'no in-use check: lsof is not installed'],
    ['lsof failed', { failed: 'ETIMEDOUT' }, 'lsof failed: ETIMEDOUT'],
    [
      'lsof unrecognised stderr',
      { status: 1, stdout: '', stderr: 'lsof: status error on /tmp/work/job-23: Permission denied\nmore details\n' },
      'lsof reported: lsof: status error on /tmp/work/job-23: Permission denied',
    ],
    [
      'lsof warning on equal mount',
      { status: 1, stdout: '', stderr: warningFor(target) },
      `lookup incomplete: lsof could not stat the file system at ${target}`,
    ],
    [
      'lsof warning on below mount',
      { status: 1, stdout: '', stderr: warningFor(`${target}/sub`) },
      `lookup incomplete: lsof could not stat the file system at ${target}/sub`,
    ],
    [
      'lsof warning on above mount',
      { status: 1, stdout: '', stderr: warningFor('/tmp/work') },
      'lookup incomplete: lsof could not stat the file system at /tmp/work',
    ],
    [
      'lsof malformed stdout field',
      { status: 0, stdout: 'p101\ncnode\ntREG\n', stderr: '' },
      'lsof printed a field it was not asked for',
    ],
  ])) {
    const result = inspectTargetUse({
      path: target,
      forms,
      directory: true,
      pid: 900,
      note: () => {},
      run: () => lsofResult,
    });
    assert.deepEqual(result, { reason: expectedReason, inUse: false }, label);
  }

  // An lsof warning on an unrelated mount is ignored.
  {
    const result = inspectTargetUse({
      path: target,
      forms,
      directory: true,
      pid: 900,
      note: () => {},
      run: (command) => command === 'lsof'
        ? { status: 1, stdout: '', stderr: warningFor('/run/user/1000/gvfs') }
        : ok(`${psRow(900, 1, 900, -1, '?', 'node cleanup')}\n`),
    });
    assert.equal(result, null);
  }

  for (const [label, psResult, expectedReason] of /** @type {const} */ ([
    ['ps absent', { absent: true }, 'no process check: ps is not installed'],
    ['ps failed', { failed: 'SIGKILL' }, 'ps failed: SIGKILL'],
    ['ps non-zero empty stderr', { status: 2, stdout: '', stderr: '' }, 'ps failed: exit status 2'],
    [
      'ps non-zero with stderr',
      { status: 1, stdout: '', stderr: 'ps: invalid option\nusage\n' },
      'ps failed: ps: invalid option',
    ],
    [
      'ps unreadable row containing secret',
      { status: 0, stdout: 'SECRET_TOKEN=never-echo-me\n', stderr: '' },
      'ps printed a row that could not be read',
    ],
  ])) {
    const result = inspectTargetUse({
      path: target,
      forms,
      directory: true,
      pid: 900,
      note: () => {},
      run: (command) => command === 'lsof' ? { status: 1, stdout: '', stderr: '' } : psResult,
    });
    assert.deepEqual(result, { reason: expectedReason, inUse: false }, label);
    assert.equal(result.reason.includes('SECRET_TOKEN'), false, label);
    assert.equal(result.reason.includes('never-echo-me'), false, label);
  }
});

test('inspectListenerUse detects listening servers inside targets and unreadable listener cwds', { skip: SKIP_POSIX }, () => {
  const targets = ['/tmp/work/job-23', '/private/tmp/work/job-23'];
  const warningFor = (mount) =>
    `lsof: WARNING: can't stat() fuse.gvfsd-fuse file system ${mount}\n      Output information may be incomplete.\n`;

  // No listeners: returns null and skips the second lsof call.
  {
    const calls = [];
    const result = inspectListenerUse((command, args) => {
      calls.push({ command, args });
      return { status: 1, stdout: '', stderr: '' };
    }, targets);
    assert.equal(result, null);
    assert.deepEqual(calls, [{ command: 'lsof', args: ['-nP', '-iTCP', '-sTCP:LISTEN', '-Fpc'] }]);
  }

  // Listener with cwd at or below a target holds as serving it; outside listeners return null.
  {
    const calls = [];
    const outside = inspectListenerUse((command, args) => {
      calls.push({ command, args });
      return calls.length === 1
        ? ok('p501\ncnode\np502\ncpython3\n')
        : ok('p501\nn/var/www/app\np502\nn/tmp/work/job-230\n');
    }, targets);
    assert.equal(outside, null);
    assert.deepEqual(calls, [
      { command: 'lsof', args: ['-nP', '-iTCP', '-sTCP:LISTEN', '-Fpc'] },
      { command: 'lsof', args: ['-nP', '-a', '-p', '501,502', '-d', 'cwd', '-Fpn'] },
    ]);

    let step = 0;
    const nested = inspectListenerUse(() => {
      step += 1;
      return step === 1
        ? ok('p501\ncnode\np502\ncvite\n')
        : ok('p501\nn/var/www/app\np502\nn/private/tmp/work/job-23/web\n');
    }, targets);
    assert.equal(nested, 'pid 502 (vite) serves it');
  }

  // Listener with unreadable cwd retains with the unreadable-cwd reason.
  {
    let step = 0;
    const missing = inspectListenerUse(() => {
      step += 1;
      return step === 1 ? ok('p503\ncpython3\n') : ok('');
    }, targets);
    assert.equal(missing, 'pid 503 (python3) listens, and its working directory could not be read');
  }

  // lsof absent, failed, and related-mount warnings retain with exact messages.
  assert.equal(inspectListenerUse(() => ({ absent: true }), targets), 'no in-use check: lsof is not installed');
  assert.equal(inspectListenerUse(() => ({ failed: 'ETIMEDOUT' }), targets), 'lsof failed: ETIMEDOUT');
  assert.equal(
    inspectListenerUse(() => ({ status: 1, stdout: '', stderr: warningFor('/tmp/work/job-23/mnt') }), targets),
    'lookup incomplete: lsof could not stat the file system at /tmp/work/job-23/mnt',
  );
  {
    let step = 0;
    const secondWarning = inspectListenerUse(() => {
      step += 1;
      return step === 1
        ? ok('p504\ncnode\n')
        : { status: 1, stdout: '', stderr: warningFor('/tmp/work') };
    }, targets);
    assert.equal(secondWarning, 'lookup incomplete: lsof could not stat the file system at /tmp/work');
  }
});

test('readMountPoints and findMountAtOrBelow detect equal and nested mounts on Linux, report unreadable tables, and skip off-Linux', { skip: SKIP_POSIX }, () => {
  assert.equal(UNSUPPORTED_PLATFORM_REASON, 'no in-use check on this platform');
  assert.equal(UNREADABLE_MOUNT_TABLE, 'could not read the mount table');

  // Off-Linux skips reading mountinfo with zero run calls.
  for (const platform of ['darwin', 'win32']) {
    let calls = 0;
    assert.deepEqual(readMountPoints(() => {
      calls += 1;
      return ok('');
    }, platform), []);
    assert.equal(calls, 0, platform);
  }

  // Linux reads /proc/self/mountinfo with LC_ALL=C and decodes mount paths.
  const calls = [];
  const table = [
    '36 35 98:0 / / rw,relatime shared:1 - ext4 /dev/sda1 rw',
    '37 36 8:2 / /tmp/work rw - ext4 /dev/sdb1 rw',
    '38 36 8:3 / /tmp/work/job-23/my\\040mount rw - ext4 /dev/sdc1 rw',
    '39 36 8:4 / /tmp/work/job-230 rw - ext4 /dev/sdd1 rw',
    '',
  ].join('\n');
  const mounts = readMountPoints((command, args, options) => {
    calls.push({ command, args, options });
    return ok(table);
  }, 'linux');
  assert.deepEqual(mounts, ['/', '/tmp/work', '/tmp/work/job-23/my mount', '/tmp/work/job-230']);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].command, 'cat');
  assert.deepEqual(calls[0].args, ['/proc/self/mountinfo']);
  assert.equal(calls[0].options?.env?.LC_ALL, 'C');
  if (process.env.PATH !== undefined) assert.equal(calls[0].options?.env?.PATH, process.env.PATH);

  // findMountAtOrBelow matches equal and nested mounts and ignores above/unrelated mounts.
  assert.equal(findMountAtOrBelow(mounts, ['/tmp/work/job-23']), '/tmp/work/job-23/my mount');
  assert.equal(findMountAtOrBelow(mounts, ['/tmp/work/job-230']), '/tmp/work/job-230');
  assert.equal(findMountAtOrBelow(mounts, ['/tmp/work/job-24']), null);

  // Unreadable or truncated mountinfo returns null.
  for (const [label, result] of /** @type {const} */ ([
    ['absent', { absent: true }],
    ['failed', { failed: 'EACCES' }],
    ['non-zero status', { status: 1, stdout: '', stderr: '' }],
    ['non-empty stderr', { status: 0, stdout: table, stderr: 'warning\n' }],
    ['truncated mountinfo', { status: 0, stdout: '36 35 98:0 / / rw - ext4 /dev/sda1 rw', stderr: '' }],
  ])) {
    assert.equal(readMountPoints(() => result, 'linux'), null, label);
  }
});

test('namesPath matches path tokens on boundary characters and rejects sibling prefixes', () => {
  const path = '/tmp/job-23';
  for (const text of [
    'node /tmp/job-23',
    'node /tmp/job-23 --watch',
    'node /tmp/job-23/scripts/run.mjs',
    'node "/tmp/job-23"',
    "node '/tmp/job-23'",
    'WORK=/tmp/job-23:extra',
    'diff /tmp/job-230 /tmp/job-23',
  ]) {
    assert.equal(namesPath(text, path), true, `expected match in ${JSON.stringify(text)}`);
  }

  for (const text of [
    'node /tmp/job-230',
    'node /tmp/job-23.bak',
    'node /tmp/job-23_copy',
    'node /tmp/job-23-next',
    'node /tmp/other',
  ]) {
    assert.equal(namesPath(text, path), false, `expected no match in ${JSON.stringify(text)}`);
  }
});
