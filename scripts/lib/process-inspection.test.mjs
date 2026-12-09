import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, sep } from 'node:path';
import {
  atOrBelow,
  classifyLsofStderr,
  parseLsof,
  parseMountinfo,
  parsePs,
  pathRelation,
  relates,
} from './process-inspection.mjs';

test('pathRelation, atOrBelow, and relates compare paths on component boundaries', () => {
  const root = sep;
  const worktrees = join(root, 'repo', 'worktrees');
  const job23 = join(worktrees, 'job-23');
  const job230 = join(worktrees, 'job-230');
  const nested = join(job23, 'src', 'index.mjs');
  const other = join(root, 'other', 'dir');

  assert.equal(pathRelation(job23, job23), 'equal');
  assert.equal(pathRelation(nested, job23), 'below');
  assert.equal(pathRelation(job23, nested), 'above');
  assert.equal(pathRelation(other, job23), 'unrelated');

  // Sibling-prefix trap: job-230 shares a string prefix with job-23 without being below it.
  assert.equal(pathRelation(job230, job23), 'unrelated');
  assert.equal(pathRelation(job23, job230), 'unrelated');

  // Root boundary: a root ending in sep contains every path beneath it without doubling sep.
  assert.equal(pathRelation(root, root), 'equal');
  assert.equal(pathRelation(job23, root), 'below');
  assert.equal(pathRelation(root, job23), 'above');

  assert.equal(atOrBelow(job23, job23), true);
  assert.equal(atOrBelow(nested, job23), true);
  assert.equal(atOrBelow(job23, root), true);
  assert.equal(atOrBelow(job23, nested), false);
  assert.equal(atOrBelow(root, job23), false);
  assert.equal(atOrBelow(job230, job23), false);
  assert.equal(atOrBelow(job23, job230), false);
  assert.equal(atOrBelow(other, job23), false);

  assert.equal(relates([other, nested], [job230, job23], ['equal', 'below']), true);
  assert.equal(relates([worktrees], [job230, job23], ['above']), true);
  assert.equal(relates([other, job230], [job23], ['equal', 'below', 'above']), false);
  assert.equal(relates([nested], [job23], ['equal', 'above']), false);
  assert.equal(relates([], [job23], ['equal', 'below']), false);
  assert.equal(relates([job23], [], ['equal', 'below']), false);
});

test('parseLsof parses valid records and rejects unknown fields, orphan entries, and invalid pids', () => {
  assert.deepEqual(parseLsof(''), []);

  const multiProcess = [
    'p101',
    'cnode',
    'fcwd',
    'n/tmp/work/job-23',
    'f4',
    'n/tmp/work/job-23/log.txt',
    'p202',
    'cbash',
    'f0',
    'n/dev/pts/1',
    '',
  ].join('\n');
  assert.deepEqual(parseLsof(multiProcess), [
    {
      pid: '101',
      command: 'node',
      files: [
        { fd: 'cwd', name: '/tmp/work/job-23' },
        { fd: '4', name: '/tmp/work/job-23/log.txt' },
      ],
    },
    {
      pid: '202',
      command: 'bash',
      files: [{ fd: '0', name: '/dev/pts/1' }],
    },
  ]);

  // `-d cwd -Fpn` omits `f` lines; `n` without a preceding unnamed `f` records `fd: null`.
  const cwdOnly = 'p303\nn/tmp/work/job-23\nn/tmp/work/extra\n';
  assert.deepEqual(parseLsof(cwdOnly), [
    {
      pid: '303',
      command: '',
      files: [
        { fd: null, name: '/tmp/work/job-23' },
        { fd: null, name: '/tmp/work/extra' },
      ],
    },
  ]);

  // Escaped byte sequences printed by lsof in `n` stay verbatim.
  const escaped = 'p404\ncvim\nf3\nn/tmp/dir\\x0a/file\\x00name\n';
  assert.deepEqual(parseLsof(escaped), [
    {
      pid: '404',
      command: 'vim',
      files: [{ fd: '3', name: '/tmp/dir\\x0a/file\\x00name' }],
    },
  ]);

  for (const corrupt of [
    'cnode\n',
    'fcwd\n',
    'n/tmp/orphan\n',
    'p101\ncnode\ntREG\n',
    'p101\nu1000\n',
    'p0\ncnode\n',
    'p01\ncnode\n',
    'p-1\ncnode\n',
    'pabc\ncnode\n',
    'p\ncnode\n',
    'p101\ncnode\np0\n',
  ]) {
    assert.equal(parseLsof(corrupt), null, `expected null for ${JSON.stringify(corrupt)}`);
  }
});

test('parsePs parses Linux, macOS, and lstart rows and rejects malformed lines', () => {
  assert.deepEqual(parsePs(''), []);

  const rows = [
    '    1     0     1    -1 ?       ',
    '   42     1    42     0 ??       /usr/libexec/daemon',
    '  412     1   412    -1 ?        Mon Apr 20 12:34:56 2026',
    ' 1234   500  1234  1234 pts/3    node --test "scripts/my file.test.mjs" --flag=1',
    '',
  ].join('\n');

  assert.deepEqual(parsePs(rows), [
    { pid: '1', ppid: '0', pgid: '1', tpgid: '-1', tty: '?', args: '' },
    { pid: '42', ppid: '1', pgid: '42', tpgid: '0', tty: '??', args: '/usr/libexec/daemon' },
    { pid: '412', ppid: '1', pgid: '412', tpgid: '-1', tty: '?', args: 'Mon Apr 20 12:34:56 2026' },
    {
      pid: '1234',
      ppid: '500',
      pgid: '1234',
      tpgid: '1234',
      tty: 'pts/3',
      args: 'node --test "scripts/my file.test.mjs" --flag=1',
    },
  ]);

  for (const malformed of [
    '  100     1   100    -1\n',
    '  abc     1   100    -1 ?        cmd\n',
    '  100   abc   100    -1 ?        cmd\n',
    '  100     1   abc    -1 ?        cmd\n',
    '  100     1   100   abc ?        cmd\n',
    '   -1     1   100    -1 ?        cmd\n',
    '  PID  PPID  PGID TPGID TT       ARGS\n',
    'SECRET_TOKEN=not-a-ps-row\n',
  ]) {
    assert.equal(parsePs(malformed), null, `expected null for ${JSON.stringify(malformed)}`);
  }
});

test('classifyLsofStderr extracts stat warning mounts and flags unrecognised stderr', () => {
  assert.deepEqual(classifyLsofStderr(''), { mounts: [] });

  const singleWarning = [
    "lsof: WARNING: can't stat() fuse.gvfsd-fuse file system /run/user/1000/gvfs",
    '      Output information may be incomplete.',
    '',
  ].join('\n');
  assert.deepEqual(classifyLsofStderr(singleWarning), { mounts: ['/run/user/1000/gvfs'] });

  const multipleWarnings = [
    "lsof: WARNING: can't stat() fuse.gvfsd-fuse file system /run/user/1000/gvfs",
    '      Output information may be incomplete.',
    "lsof: WARNING: can't stat() nfs4 file system /mnt/remote share",
    '      Output information may be incomplete.',
    '',
  ].join('\n');
  assert.deepEqual(classifyLsofStderr(multipleWarnings), {
    mounts: ['/run/user/1000/gvfs', '/mnt/remote share'],
  });

  // Truncated warning without continuation line.
  assert.deepEqual(
    classifyLsofStderr("lsof: WARNING: can't stat() fuse.gvfsd-fuse file system /run/user/1000/gvfs\n"),
    { unrecognised: "lsof: WARNING: can't stat() fuse.gvfsd-fuse file system /run/user/1000/gvfs" },
  );

  // Altered continuation line (wrong indentation or text).
  assert.deepEqual(
    classifyLsofStderr([
      "lsof: WARNING: can't stat() fuse.gvfsd-fuse file system /run/user/1000/gvfs",
      '     Output information may be incomplete.',
      '',
    ].join('\n')),
    { unrecognised: "lsof: WARNING: can't stat() fuse.gvfsd-fuse file system /run/user/1000/gvfs" },
  );

  // Relative mount path without a leading slash.
  assert.deepEqual(
    classifyLsofStderr([
      "lsof: WARNING: can't stat() fuse file system relative/mount",
      '      Output information may be incomplete.',
      '',
    ].join('\n')),
    { unrecognised: "lsof: WARNING: can't stat() fuse file system relative/mount" },
  );

  // Permission or status error.
  assert.deepEqual(
    classifyLsofStderr('lsof: status error on /tmp/worktree: Permission denied\n'),
    { unrecognised: 'lsof: status error on /tmp/worktree: Permission denied' },
  );

  // Extra trailing blank line after a valid warning pair.
  assert.deepEqual(
    classifyLsofStderr(`${singleWarning}\n`),
    { unrecognised: '' },
  );
});

test('parseMountinfo decodes octal escapes and rejects truncated or malformed mount tables', () => {
  assert.deepEqual(parseMountinfo(''), []);

  const validTable = [
    '36 35 98:0 / / rw,relatime shared:1 - ext4 /dev/sda1 rw',
    '37 36 0:25 / /proc rw,nosuid,nodev,noexec - proc proc rw',
    '38 36 8:2 / /mnt/my\\040dir\\011tab\\134slash rw shared:2 master:1 - ext4 /dev/sdb1 rw',
    '',
  ].join('\n');
  assert.deepEqual(parseMountinfo(validTable), [
    '/',
    '/proc',
    '/mnt/my dir\ttab\\slash',
  ]);

  for (const malformed of [
    // Missing trailing newline.
    '36 35 98:0 / / rw,relatime shared:1 - ext4 /dev/sda1 rw',
    // Missing `-` separator.
    '36 35 98:0 / / rw,relatime ext4 /dev/sda1 rw\n',
    // Fewer than 5 fields before `-`.
    '36 35 98:0 /mnt - ext4 /dev/sda1 rw\n',
    // Fewer than 3 fields after `-`.
    '36 35 98:0 / /mnt rw - ext4 /dev/sda1\n',
    // Embedded blank line.
    '36 35 98:0 / / rw - ext4 /dev/sda1 rw\n\n37 36 0:25 / /proc rw - proc proc rw\n',
    // Standalone blank line.
    '\n',
  ]) {
    assert.equal(parseMountinfo(malformed), null, `expected null for ${JSON.stringify(malformed)}`);
  }
});
