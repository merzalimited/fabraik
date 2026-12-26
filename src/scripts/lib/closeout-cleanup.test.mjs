// closeout-cleanup.test.mjs: the closeout cleanup command removes a job's containers, run folders, named scratch, worktree, the
// empty folder Codex made around the worktree and branch only when every check passes, and retains each target a check or a refusal holds back, with its reason.
//
// In-process cases run `main` with a fake `run` that answers only the command's own argument vectors over small
// temporary trees; the runner proofs start real processes, and the CLI proofs run the command against real git.
//
// Recurring cost: small in-process native-observation cases, representative real-Git CLI fixtures, one live
// Unix listener each on Linux and macOS, private lock observers, and two short child Node processes carrying no_new_privs. No daemon, image or
// network service is started. Remove with the cleanup boundary.

import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import {
  chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { basename, delimiter, dirname, join, parse, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { GITHUB_TEST_CONFIG, copyToolkit } from './board-toolkit-copy.mjs';
import { runCommand } from './closeout-cleanup.mjs';
import { dockerSnapshot } from './closeout-docker.mjs';
import { installFakeGh } from './fake-gh.mjs';
import { parseJobHistory } from './job-history.mjs';
import { parseWorktreeList, sameFolder } from './job-cards.mjs';
import { gitEnvironment, longRealpath } from './factory-sync.mjs';
import { main } from '../closeout-cleanup.mjs';
import { runFolderPrefix } from './run-folder.mjs';

const USAGE = 'usage: node scripts/closeout-cleanup.mjs <issue> [--scratch <absolute path>]...';
const GIT = { command: 'git', env: { GIT_TERMINAL_PROMPT: '0' } };
const HEAD = '1'.repeat(40);
const MERGE = '2'.repeat(40);
const MAIN = '3'.repeat(40);
// A commit made in the job after its pull request merged, outside fetched main.
const AFTER = '4'.repeat(40);
const PR_URL = 'https://github.com/example/workflow/pull/42';
const NOT_MERGED = "error: the branch 'job/23' is not fully merged\nhint: If you are sure you want to delete it, run 'git branch -D job/23'\nhint: Disable this message with \"git config set advice.forceDeleteBranch false\"\n";
const ordinaryBranchDeleteOptions = (job) => ['-c', `branch.${job}.remote=.`, '-c', `branch.${job}.merge=refs/remotes/origin/main`];
const ordinaryBranchDeleteKey = (job) => [...ordinaryBranchDeleteOptions(job), 'branch', '-d', '--', job].join(' ');
const mergedPr = () => ({ state: 'MERGED', mergedAt: '2026-10-18T10:00:00Z', mergeCommit: { oid: MERGE },
  headRefName: 'job/23', headRefOid: HEAD, isCrossRepository: false, baseRefName: 'main', url: PR_URL });
const reply = (status, stdout = '', stderr = '') => ({ status, stdout, stderr });
// What `gh issue view 23 --json state` answers for the job's card.
const CARD_CLOSED = reply(0, '{"state":"CLOSED"}\n');
const CARD_OPEN = reply(0, '{"state":"OPEN"}\n');
// The fields the sweep reads of a card, and of each merged pull request `gh pr list` finds for the job branch.
const CARD_FIELDS = ['state', 'stateReason'];
const LISTED_PR_FIELDS = ['url', 'number', 'state', 'headRefName', 'headRefOid', 'mergeCommit', 'isCrossRepository', 'baseRefName', 'mergedAt', 'body'];
// One receipt line copied whole from a real run log, so a merged pull request's body publishes its checks.
const RECEIPT = '- 2026-12-03T10:13:43.514Z | job-cards | `["node","--test","scripts/lib/coordinator.test.mjs","scripts/lib/example.test.mjs"]` | exit 0 | completed=2026-12-03T10:14:51.141Z | elapsedMs=67626.25972 | rerunReason=`null` | temp=empty | tests=`%7B"pass":307,"skip":1,"todo":0,"cancelled":0,"fail":0,"nested":24,"notPassed":[["scripts%2Flib%2Fcoordinator.test.mjs","cap%20lock:%20on%20Windows%20a%20lock%20folder%20outside%20the%20user%20profile%20is%20refused",0,"skip"]]%7D` | scope=root | head=b52a05635c722577f3b88e4786182737b665827f tree=dirty diff=6e4fc0cda26a1197';
const PUSHED_CHECKS = 'npm run lint (pre-push hook on the pushed commit)';
const listedPr = (change = {}) => ({ ...mergedPr(), number: 42, body: `## Verification\n\n${RECEIPT}\n`, ...change });
// How a one-card sweep frames its cleanup lines, which end in its summary: the card's line, naming the worktree,
// or the branch when there is none, the lines indented beneath it, then the sweep's summary and its complete or
// incomplete line. A job with neither has no card line. `held` is the card's reason for holding it; a removal names
// its proof.
const SWEEP_CLASSES = ['open', 'merged-pr', 'direct', 'nothing-own', 'unmerged', 'unknown'];
const NOTHING_OWN = 'no commits of its own outside fetched main';
/** @param {string[]} lines @param {{ cls?: string, proof?: string, held?: string }} [frame] */
function framed(lines, { cls = 'nothing-own', proof = NOTHING_OWN, held } = {}) {
  const worktree = lines.map((line) => line.match(/^(?:removed|retained) worktree (.+?)(?:: |$)/)?.[1]).find(Boolean);
  const present = worktree || !lines.includes('absent branch job/23');
  const retained = Number(lines.at(-1)?.match(/(\d+) retained$/)?.[1] ?? 0);
  const verdict = retained ? `held: ${worktree ?? 'job/23'}: ${held ? `${held}; clears when the sweep can complete the cleanup check` : `${retained} target(s) retained`}` : `removed: ${worktree ?? 'job/23'}: ${proof}`;
  return [
    ...(present ? [`sweep #23 ${cls}: ${verdict}`] : []),
    ...lines.map((line) => `  ${line}`),
    `cleanup sweep: ${present ? 1 : 0} job(s): ${SWEEP_CLASSES.map((name) => `${present && name === cls ? 1 : 0} ${name}`).join(', ')}; 0 outer folder(s)`,
    retained ? 'cleanup sweep: incomplete, 1 finished job(s) left' : 'cleanup sweep: complete, 0 finished jobs left',
  ];
}
// A one-card sweep's indented cleanup lines without their framing.
const inner = (out) => out.filter((line) => line.startsWith('  ')).map((line) => line.slice(2));
// A fixture a case configures: null stands for the command not installed, which such a case never sets.
/** @template T @param {T | null} fixture @returns {T} */
const present = (fixture) => {
  assert.ok(fixture);
  return fixture;
};
// What the fake `run` answers: a finished command's reply, or a command not installed or failed to finish.
/** @typedef {{ status: number, stdout: string, stderr: string } | { absent: true } | { failed: string }} Reply */
// A docker inspect record as the fake prints it: the fields it reads, and any others a case sets, malformed ones included.
/** @typedef {{ Id: string, State: { Status?: string, Running?: boolean }, [field: string]: unknown }} ContainerFixture */
/**
 * @typedef {{ containers: ContainerFixture[], vanished: string[], ls?: Reply, inspect?: Reply,
 *   volumes?: Record<string, Reply>, refuse?: Record<string, string> }} DockerFixture
 */
/**
 * @typedef {{ listeners: Array<{ pid: number, command: string, cwd?: string }>,
 *   open: Array<{ pid: number, command: string, name: string }>,
 *   l1?: Reply, l2Stderr?: string, l3?: Reply, l3Target?: string, l3Stderr?: string }} LsofFixture
 */
/** @typedef {{ pid: number, ppid: number, pgid?: number, tpgid?: number, tty?: string, args: string }} ProcessFixture */
/** @typedef {{ pid: number, ppid: number, started: string, args: string }} TableRow */

const PROOF_HOST = 'unix:///fixture/proof.sock';
const PROOF_SS = 'u_str LISTEN 0 4096 /fixture/proof.sock 700 * 0 users:(("dockerd",pid=71,fd=3)) <-> ino:90 dev:0/5 peers:\n';
const PROOF_STAT = [
  '100:90:0:5:socket', '10:700:0:10:socket',
  '40:1000:0:40:regular empty file', '40:1000:0:40:regular empty file',
  '50:2:0:50:directory', '50:2:0:50:directory',
  '60:80:0:60:regular file', '60:80:0:60:regular file', '',
].join('\n');
const PROOF_VECTORS = {
  readlink: ['-e', '--', '/fixture/proof.sock'],
  sh: ['-c', 'command -v dockerd'],
  ss: ['-H', '-xlnpe', 'src', '/fixture/proof.sock'],
  stat: ['-L', '-c', '%d:%i:%Hd:%Ld:%F', '--', '/fixture/proof.sock', '/proc/71/fd/3',
    '/proc/self/ns/mnt', '/proc/71/ns/mnt', '/', '/proc/71/root', '/usr/bin/dockerd', '/proc/71/exe'],
};
const PROOF_REPLIES = {
  readlink: reply(0, '/fixture/proof.sock\n'), sh: reply(0, '/usr/bin/dockerd\n'),
  ss: reply(0, PROOF_SS), stat: reply(0, PROOF_STAT),
};

// Hand-worked procfs tuples: both owners share socket 700, namespace 1000 and root 2;
// systemd's executable inode 81 is distinct from dockerd's inode 80.
const SYSTEMD_STAT = [
  '100:90:0:5:socket', '10:700:0:10:socket',
  '40:1000:0:40:regular empty file', '40:1000:0:40:regular empty file',
  '50:2:0:50:directory', '50:2:0:50:directory',
  '60:81:0:60:regular file', '60:81:0:60:regular file', '',
].join('\n');
const CALLER_STAT = '100:90:0:5:socket\n40:1000:0:40:regular empty file\n50:2:0:50:directory\n60:80:0:60:regular file\n';
const SYSTEMD_CALLER_STAT = '100:90:0:5:socket\n40:1000:0:40:regular empty file\n50:2:0:50:directory\n60:81:0:60:regular file\n';
const DAEMON_PROC_STAT = '10:700:0:10:socket\n40:1000:0:40:regular empty file\n50:2:0:50:directory\n60:80:0:60:regular file\n';
const SYSTEMD_PROC_STAT = '10:700:0:10:socket\n40:1000:0:40:regular empty file\n50:2:0:50:directory\n60:81:0:60:regular file\n';
const ACTIVATED_SS = PROOF_SS.replace('fd=3))', 'fd=3),("systemd",pid=1,fd=9))');
const OWNERLESS_SS = PROOF_SS.replace('users:(("dockerd",pid=71,fd=3)) ', '');
const SYSTEMD_VECTOR = ['-L', '-c', '%d:%i:%Hd:%Ld:%F', '--', '/fixture/proof.sock', '/proc/1/fd/9',
  '/proc/self/ns/mnt', '/proc/1/ns/mnt', '/', '/proc/1/root', '/usr/lib/systemd/systemd', '/proc/1/exe'];
const CALLER_VECTOR = ['-L', '-c', '%d:%i:%Hd:%Ld:%F', '--', '/fixture/proof.sock', '/proc/self/ns/mnt', '/', '/usr/bin/dockerd'];
const SYSTEMD_CALLER_VECTOR = [...CALLER_VECTOR.slice(0, -1), '/usr/lib/systemd/systemd'];
const DAEMON_PROC_VECTOR = ['-L', '-c', '%d:%i:%Hd:%Ld:%F', '--', '/proc/71/fd/3', '/proc/71/ns/mnt', '/proc/71/root', '/proc/71/exe'];
const SYSTEMD_PROC_VECTOR = ['-L', '-c', '%d:%i:%Hd:%Ld:%F', '--', '/proc/1/fd/9', '/proc/1/ns/mnt', '/proc/1/root', '/proc/1/exe'];
const SUDO_PREFIX = ['-kn', '-u', 'root', '-g', 'root', '--'];
// The process status names real user 4242 apart from its effective, saved and filesystem users, so a route taking
// any other user fails.
const PROCESS_STATUS = 'Name:\tnode\nUid:\t4242\t4343\t4444\t4545\nGid:\t4242\t4242\t4242\t4242\nNoNewPrivs:\t0\nSeccomp:\t0\n';
const NO_NEW_PRIVS_STATUS = PROCESS_STATUS.replace('NoNewPrivs:\t0', 'NoNewPrivs:\t1');
// A /proc/self/mountinfo line as proc(5) writes it: ids, device and root, the mount point, its options, the optional
// fields up to the lone `-`, then the file system type, source and super options. A space in the mount point is `\040`.
const mountinfoLine = (mountPoint, optional = []) =>
  ['36 35 98:0 /mnt1', mountPoint, 'rw,noatime', ...optional, '- ext3 /dev/root rw,errors=continue'].join(' ');
const mountinfo = (...lines) => reply(0, `${lines.join('\n')}\n`);
const ROOT_MOUNT = mountinfoLine('/', ['shared:1']);
const ROUTE_PREFIX = ['--user', '--pipe', '--wait', '--quiet', '--collect', '--no-ask-password',
  '--service-type=oneshot', '--setenv=LC_ALL=C', '--', '/usr/bin/sudo'];
const NO_NEW_PRIVS_CAUSE = 'no_new_privs blocks sudo in this process and the user service manager route did not complete';

// Fake Docker selection cannot inherit or permanently alter the caller's selection; a returned promise keeps it cleared
// until it settles.
function withoutDockerSelection(invoke) {
  const names = ['DOCKER_HOST', 'DOCKER_CONTEXT'];
  const original = names.map((name) => process.env[name]);
  const restore = () => {
    for (const [index, name] of names.entries()) {
      if (original[index] === undefined) delete process.env[name];
      else process.env[name] = original[index];
    }
  };
  let result;
  try {
    for (const name of names) delete process.env[name];
    result = invoke();
  } catch (error) {
    restore();
    throw error;
  }
  if (result instanceof Promise) return result.finally(restore);
  restore();
  return result;
}

// A job worktree at <root>/wt on job/23 beside a main checkout at <root>/main, and a fake `run` answering only the
// command's argument vectors from `state`: `docker` or `lsof` set to null is not installed, and any other call is
// recorded in `unexpected` and answers status 99. The fake worktree removal deletes the directory, as git does;
// `tracked` lists each worktree's tracked paths, `lsof.open` the files processes hold and `processes` the ps rows, pgid defaulting to the pid and tpgid to -1, no terminal,
// and tty to `pts/0` when tpgid is positive and `?` (a terminal ps cannot name) otherwise;
// `processStatus` is the status of this process (no no_new_privs flag unless set), `mountinfo` the mount table (only
// the root mount unless set) and `privileged` answers both the
// direct sudo and the user service manager route. `host` is the endpoint docker selects, PROOF_HOST unless set, and
// `desktop` holds the replies to the macOS observations: `id`, `stat` and the daemon's `version`.
// `card` (closed unless set) and `prs` (none unless set) answer the sweep's card read and merged pull request list, in
// `repository` (example/workflow unless set); `issue` answers the card read whole when set, and `onPrList` runs as the list is read, which answers `prList` instead when set; `branchTip` is job/23's tip, HEAD unless set.
// The sweep's other cards are `jobs`, keyed by number: `tip` is the branch's commit (no branch unless set), and `card`,
// `prs`, `issue` and `prList` answer as job/23's do; `commits` answers a listed commit's ancestry in fetched main
// (`inMain`) and its message; `branchList` answers the job branch listing whole; a record's own `head` is its HEAD and
// its `status` what git status prints in it (nothing unless set); and `clones` are a home's coordinated clones, each
// `{ root, repository, records, tips, jobs, preflight, preflightAt }`.
// `table` is the process table the sweep reads, rows `{ pid, ppid, started, args }` (none unless set), and `onTable`
// runs before each read with the read's count; `hooks` are the repository's hook list pages (one empty page unless set),
// which `gh api` lists and a DELETE removes from, answering `hookList` or `hookDelete` instead when set. `watchStateDir` is a private
// merge watch state directory holding no record.
/** @typedef {ReturnType<typeof scenario>} Scenario */
function scenario(t, worktreeParts = ['wt'], mainDirectory = 'main') {
  const capturedPath = { ...process.env }.PATH;
  const nativeEnv = { ...(capturedPath === undefined ? {} : { PATH: capturedPath }), LC_ALL: 'C' };
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'closeout-cleanup-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const mainDir = join(root, mainDirectory);
  const worktree = join(root, ...worktreeParts);
  mkdirSync(mainDir);
  mkdirSync(worktree, { recursive: true });
  const state = {
    records: /** @type {Array<{ path: string, branch?: string, prunable?: boolean, head?: string, status?: string }>} */ (
      [{ path: mainDir, branch: 'refs/heads/main' }, { path: worktree, branch: 'refs/heads/job/23' }]),
    branch: true,
    status: '',
    index: /** @type {Reply} */ (reply(0, 'H kept.txt\0')),
    docker: /** @type {DockerFixture | null} */ ({ containers: [], vanished: [] }),
    native: {},
    lsof: /** @type {LsofFixture | null} */ ({ listeners: [], open: [] }),
    tracked: {},
    processes: /** @type {ProcessFixture[]} */ ([{ pid: 1, ppid: 0, args: '/sbin/init splash' }]),
    table: /** @type {TableRow[]} */ ([]),
    tableReads: 0,
    hooks: /** @type {Array<Array<{ id: number, name: string, active: boolean, created_at: string }>>} */ ([[]]),
  };
  const watchStateDir = join(root, 'merge-watch-state');
  mkdirSync(watchStateDir);
  chmodSync(watchStateDir, 0o700);
  const calls = [];
  const executions = [];
  const unexpected = [];
  const privilegedAnswer = (sudoArgs) => {
    assert.deepEqual(sudoArgs.slice(0, 6), SUDO_PREFIX);
    const binary = sudoArgs[6];
    assert.ok(['/usr/bin/ss', '/usr/bin/stat'].includes(binary));
    const operands = sudoArgs.slice(7);
    if (binary === '/usr/bin/ss') assert.deepEqual(operands, PROOF_VECTORS.ss);
    else assert.ok([DAEMON_PROC_VECTOR, SYSTEMD_PROC_VECTOR, SYSTEMD_PROC_VECTOR.with(4, '/proc/1/fd/10')].some((vector) => JSON.stringify(vector) === JSON.stringify(operands)));
    const result = state.privileged?.[binary === '/usr/bin/ss' ? 'ss' : 'stat'] ?? { absent: true };
    return typeof result === 'function' ? result(operands) : result;
  };
  // The sweep's reads of the repository's other jobs, `state.jobs` keyed by card and `state.commits` by commit, and of
  // any registered worktree besides the main checkout and job/23's; undefined leaves the call to job/23's answers.
  const otherJob = (args) => {
    const key = args.join(' ');
    if (key === 'for-each-ref --format=%(refname) refs/heads/job/') {
      const cards = [...(state.branch ? ['23'] : []), ...Object.entries(state.jobs ?? {}).filter(([, job]) => job.tip).map(([card]) => card)];
      return state.branchList ?? reply(0, cards.map((card) => `refs/heads/job/${card}\n`).join(''));
    }
    if (key === 'rev-parse --path-format=absolute --git-common-dir') return reply(0, `${join(mainDir, '.git')}\n`);
    if (args[0] === 'merge-base' && args[1] === '--is-ancestor' && args[3] === MAIN && state.commits?.[args[2]]) return state.commits[args[2]].inMain;
    if (key.startsWith('log -1 --format=%B ') && state.commits?.[args.at(-1)]) return state.commits[args.at(-1)].message ?? reply(0, 'job changes\n');
    const card = /(?:^|\/)job\/([1-9]\d*)$/.exec(args.at(-1) ?? '')?.[1];
    const job = card && state.jobs?.[card];
    if (job) {
      if (key === `rev-parse --verify --quiet refs/heads/job/${card}`) return job.tip ? reply(0, `${job.tip}\n`) : reply(1);
      if (key === `rev-parse --verify refs/heads/job/${card}`) return job.tip ? reply(0, `${job.tip}\n`) : reply(128, '', 'fatal: Needed a single revision\n');
      if (key === `branch -d job/${card}`) return reply(1, '', NOT_MERGED.replaceAll('job/23', `job/${card}`));
      if (key === `branch -D -- job/${card}` || key === ordinaryBranchDeleteKey(`job/${card}`)) {
        job.tip = null;
        return reply(0);
      }
    }
    const record = args[0] === '-C' && args[1] !== worktree && state.records.find(({ path }, index) => index > 0 && path === args[1]);
    if (record) {
      const rest = args.slice(2).join(' ');
      if (args[2] === 'rev-parse' && args.at(-1) === 'HEAD') return reply(0, `${record.head ?? HEAD}\n`);
      if (rest === 'status --porcelain -z --untracked-files=normal --ignored=matching') return reply(0, record.status ?? '');
      if (rest === 'ls-files -v -z') return reply(0, 'H kept.txt\0');
    }
    const removed = /^worktree remove (?:--force )?(.+)$/.exec(key)?.[1];
    const target = removed !== worktree && state.records.find(({ path }, index) => index > 0 && path === removed);
    if (target) {
      rmSync(target.path, { recursive: true });
      state.records = state.records.filter((entry) => entry !== target);
      return reply(0);
    }
    return undefined;
  };
  const defaultCleanupSettings = (key) => {
    if (key === 'rev-parse --verify --quiet refs/remotes/origin/main^{commit}') return reply(0, `${MAIN}\n`);
    if (key === `ls-tree --full-tree --format=%(objectmode) ${MAIN} -- .agents/factory-settings.json`) return reply(0);
    return undefined;
  };
  // A home's coordinated clone, `state.clones`, at `at` (the clone or one of its registered worktrees): the six preflight
  // reads, absent unless `preflightAt[at]`, else `preflight`, names a read's last argument, then the clone's own
  // inventory and fetched main.
  const cloneAnswer = (clone, at, rest) => {
    if (rest[0] === '-C') return cloneAnswer(clone, rest[1], rest.slice(2));
    const key = rest.join(' ');
    if (rest[0] === 'config' && rest.includes('--show-origin')) return clone.preflightAt?.[at]?.[rest.at(-1)] ?? clone.preflight?.[rest.at(-1)] ?? reply(1);
    if (key === 'rev-parse --path-format=absolute --git-path hooks' || key === 'rev-parse --path-format=absolute --git-path modules') {
      return reply(0, `${join(at, '.git', rest.at(-1))}\n`);
    }
    if (key === 'ls-files --stage -z') return reply(0, '');
    if (at !== clone.root) {
      const record = clone.records.find(({ path }) => path === at);
      if (rest[0] === 'rev-parse' && rest.at(-1) === 'HEAD') return reply(0, `${record.head}\n`);
      if (key === 'status --porcelain -z --untracked-files=normal --ignored=matching') return reply(0, '');
      return key === 'ls-files -v -z' ? reply(0, 'H kept.txt\0') : undefined;
    }
    // A removal of one of the clone's registered worktrees deletes its folder and record, and a forced branch delete its tip.
    const removed = /^worktree remove (?:--force )?(.+)$/.exec(key)?.[1];
    const target = clone.records.find(({ path }) => path === removed);
    if (target) {
      rmSync(target.path, { recursive: true });
      clone.records = clone.records.filter((entry) => entry !== target);
      return reply(0);
    }
    const job = /^branch -d job\/([1-9]\d*)$/.exec(key)?.[1];
    if (job) return reply(1, '', NOT_MERGED.replaceAll('job/23', `job/${job}`));
    const forced = /^branch -D -- job\/([1-9]\d*)$/.exec(key)?.[1]
      ?? /^-c branch\.job\/([1-9]\d*)\.remote=\. -c branch\.job\/\1\.merge=refs\/remotes\/origin\/main branch -d -- job\/\1$/.exec(key)?.[1];
    if (forced) {
      delete clone.tips[forced];
      return reply(0);
    }
    if (key === 'config --get remote.origin.url' || key === 'remote get-url origin') return reply(0, `https://github.com/${clone.repository}.git\n`);
    if (key === 'worktree list --porcelain -z') return reply(0, worktreeListing([{ path: clone.root, branch: 'refs/heads/main' }, ...clone.records]));
    if (key === 'for-each-ref --format=%(refname) refs/heads/job/') {
      return reply(0, Object.keys(clone.tips ?? {}).map((card) => `refs/heads/job/${card}\n`).join(''));
    }
    const card = /^rev-parse --verify --quiet refs\/heads\/job\/([1-9]\d*)$/.exec(key)?.[1];
    if (card) return clone.tips?.[card] ? reply(0, `${clone.tips[card]}\n`) : reply(1);
    const tipped = /^rev-parse --verify refs\/heads\/job\/([1-9]\d*)$/.exec(key)?.[1];
    if (tipped) return clone.tips?.[tipped] ? reply(0, `${clone.tips[tipped]}\n`) : reply(128, '', 'fatal: Needed a single revision\n');
    if (key === 'rev-parse --verify --quiet refs/remotes/origin/main') return reply(0, `${MAIN}\n`);
    if (key === 'rev-parse --path-format=absolute --git-common-dir') return reply(0, `${join(clone.root, '.git')}\n`);
    if (key === `merge-base --is-ancestor ${AFTER} ${MAIN}`) return reply(1);
    if (rest[0] === 'merge-base' && rest[1] === '--is-ancestor' && rest[3] === MAIN && state.commits?.[rest[2]]) return state.commits[rest[2]].inMain;
    if (key.startsWith('log -1 --format=%B ') && state.commits?.[rest.at(-1)]) return state.commits[rest.at(-1)].message ?? reply(0, 'job changes\n');
    return defaultCleanupSettings(key);
  };
  // The card read and merged pull request list of a card other than job/23's, in the repository or a home's clone.
  const otherGh = (args, options) => {
    const issue = args[0] === 'issue';
    const flags = issue ? ghFlags(args, ['issue', 'view', args[2]], ['--json', '--repo'])
      : ghFlags(args, ['pr', 'list'], ['--head', '--json', '--repo', '--state']);
    const card = issue ? args[2] : /^job\/([1-9]\d*)$/.exec(flags['--head'])?.[1];
    const clone = state.clones?.find(({ repository }) => flags['--repo'] === `github.com/${repository}`);
    const job = clone ? clone.jobs?.[card] : flags['--repo'] === `github.com/${state.repository ?? 'example/workflow'}` && state.jobs?.[card];
    if (!job) return undefined;
    assert.equal(options.env.GH_PROMPT_DISABLED, '1');
    if (issue) return job.issue ?? reply(0, `${JSON.stringify(requested(job.card ?? { state: 'CLOSED', stateReason: 'COMPLETED' }, flags['--json'], CARD_FIELDS))}\n`);
    assert.equal(flags['--state'], 'merged');
    return job.prList ?? reply(0, `${JSON.stringify((job.prs ?? []).map((pr) => requested(pr, flags['--json'], LISTED_PR_FIELDS)))}\n`);
  };
  const answer = (name, args, options) => {
    const key = args.join(' ');
    if (name === 'git') {
      // A merged pull request's branch is deleted in the C locale.
      if (/^(?:-C \S+ )?branch -d job\/[1-9]\d*$/.test(key)) assert.deepEqual(options.env, { ...GIT.env, LC_ALL: 'C' });
      else assert.equal(options.env, GIT.env, `git ran without the seam's environment: ${key}`);
      if (/^(?:-C .* )?config --null --get-all branch\.job\/[1-9]\d*\.merge$/.test(key)) return reply(1);
      if (args[0] === '-C' && state.clones) {
        const clone = state.clones.find(({ root: path, records }) => path === args[1] || records.some((record) => record.path === args[1]));
        if (clone) return cloneAnswer(clone, args[1], args.slice(2));
      }
      const extra = otherJob(args);
      if (extra) return extra;
      if (key === 'remote get-url origin') return state.origin ?? reply(0, 'https://github.com/example/workflow.git\n');
      if (key === `merge-base --is-ancestor ${MERGE} ${MAIN}`) return state.ancestor ?? reply(0);
      if (key === 'rev-parse --verify refs/heads/job/23') return state.tip?.() ?? reply(0, `${state.branchTip ?? HEAD}\n`);
      if (key === 'branch -D -- job/23') {
        if (state.force) return state.force;
        state.branch = false;
        return reply(0);
      }
      if (key === ordinaryBranchDeleteKey('job/23')) {
        state.branch = false;
        return reply(0);
      }
      if (key === 'rev-parse --verify --quiet refs/remotes/origin/main') return state.main ?? reply(0, `${MAIN}\n`);
      // HEAD is in fetched main unless a case says otherwise, so a job with no commits of its own is nothing-own.
      if (key === `merge-base --is-ancestor ${HEAD} ${MAIN}`) return state.headAncestor ?? reply(0);
      if (key === `merge-base --is-ancestor ${AFTER} ${MAIN}`) return reply(1);
      if (key === `log -1 --format=%B ${HEAD}`) return state.message ?? reply(0, 'job changes\n');
      if (key === 'worktree list --porcelain -z') return state.worktreeList ?? reply(0, worktreeListing(state.records, state.head?.()));
      // The job worktree's own HEAD, which `state.head` can move partway through a run.
      if (args[0] === '-C' && args[1] === worktree && args[2] === 'rev-parse' && args.at(-1) === 'HEAD') return reply(0, `${state.head?.() ?? HEAD}\n`);
      if (key === 'rev-parse --verify --quiet refs/heads/job/23') return state.branch ? reply(0, `${state.branchTip ?? HEAD}\n`) : reply(1);
      if (key === `-C ${worktree} status --porcelain -z --untracked-files=normal --ignored=matching`) {
        state.onStatus?.();
        return reply(0, state.status);
      }
      if (key === `-C ${worktree} ls-files -v -z`) {
        assert.deepEqual(args, ['-C', worktree, 'ls-files', '-v', '-z']);
        state.onIndex?.();
        return state.index;
      }
      if (args.length === 7 && args[0] === '--literal-pathspecs' && args[1] === '-C' &&
        state.records.some(({ path }) => path === args[2]) && args.slice(3, 6).join(' ') === 'ls-files -z --') {
        const listed = (state.tracked[args[2]] ?? []).filter((path) => path === args[6] || path.startsWith(`${args[6]}/`));
        return reply(0, listed.map((path) => `${path}\0`).join(''));
      }
      if (key === `worktree remove ${worktree}` || key === `worktree remove --force ${worktree}`) {
        if (state.removeRefusal) return reply(128, '', state.removeRefusal);
        rmSync(worktree, { recursive: true });
        state.records = state.records.filter((record) => record.path !== worktree);
        state.onWorktreeRemoved?.();
        return reply(0);
      }
      if (key === 'branch -d job/23') {
        if (state.deletion) return state.deletion;
        if (state.branchRefusal) return reply(1, '', state.branchRefusal);
        state.branch = false;
        return reply(0, 'Deleted branch job/23 (was 1111111).\n');
      }
      const settings = defaultCleanupSettings(key);
      if (settings) return settings;
    }
    // The sweep's reads of the card and the job branch's merged pull requests, in the repository origin names.
    const repository = `github.com/${state.repository ?? 'example/workflow'}`;
    if (name === 'gh' && (args[0] === 'issue' || (args[0] === 'pr' && args[1] === 'list'))) {
      const other = otherGh(args, options);
      if (other) return other;
    }
    if (name === 'gh' && args[0] === 'issue') {
      const flags = ghFlags(args, ['issue', 'view', '23'], ['--json', '--repo']);
      assert.equal(flags['--repo'], repository);
      assert.equal(options.env.GH_PROMPT_DISABLED, '1');
      if (state.issue) return state.issue;
      return reply(0, `${JSON.stringify(requested(state.card ?? { state: 'CLOSED', stateReason: 'COMPLETED' }, flags['--json'], CARD_FIELDS))}\n`);
    }
    if (name === 'gh' && args[0] === 'pr' && args[1] === 'list') {
      const flags = ghFlags(args, ['pr', 'list'], ['--head', '--json', '--repo', '--state']);
      assert.deepEqual([flags['--repo'], flags['--head'], flags['--state']], [repository, 'job/23', 'merged']);
      state.onPrList?.();
      if (state.prList) return state.prList;
      return reply(0, `${JSON.stringify((state.prs ?? []).map((pr) => requested(pr, flags['--json'], LISTED_PR_FIELDS)))}\n`);
    }
    // The repository's hook list and the DELETE of one hook, each through github.com.
    if (name === 'gh' && args[0] === 'api') {
      assert.equal(options.env?.GH_HOST, 'github.com');
      const hooks = `repos/${state.repository ?? 'example/workflow'}/hooks`;
      if (key === `api --paginate --slurp ${hooks}?per_page=100`) return state.hookList ?? reply(0, JSON.stringify(state.hooks));
      const id = args.length === 4 && key.startsWith(`api -X DELETE ${hooks}/`) && Number(args[3].slice(hooks.length + 1));
      if (id) {
        if (state.hookDelete) return state.hookDelete;
        state.hooks = state.hooks.map((page) => page.filter((hook) => hook.id !== id));
        return reply(0);
      }
    }
    if (name === 'docker') {
      assert.equal(options.env.DOCKER_HOST, undefined);
      assert.equal(options.env.DOCKER_CONTEXT, undefined);
      if (key === 'context inspect --format {{json .Endpoints.docker}}') {
        if (!state.docker) return { absent: true };
        return typeof state.metadata === 'function' ? state.metadata() : state.metadata ?? reply(0, JSON.stringify({ Host: state.host ?? PROOF_HOST }));
      }
      assert.deepEqual(args.slice(0, 2), ['--host', state.host ?? PROOF_HOST]);
      if (state.desktop && args[2] === 'version') {
        assert.deepEqual(args.slice(3), ['--format', '{{json .Server.Platform.Name}}']);
        return state.desktop.version;
      }
      const result = dockerAnswer(state.docker, args.slice(2));
      state.onDocker?.(args.slice(2));
      return result;
    }
    if (name === 'systemd-run') {
      assert.deepEqual(options.env, { ...nativeEnv, XDG_RUNTIME_DIR: '/run/user/4242' });
      assert.deepEqual(args.slice(0, ROUTE_PREFIX.length), ROUTE_PREFIX);
      return privilegedAnswer(args.slice(ROUTE_PREFIX.length));
    }
    if (name === 'cat') {
      if (key === '/proc/self/mountinfo') {
        const path = process.env.PATH;
        assert.deepEqual(options.env, { ...(path === undefined ? {} : { PATH: path }), LC_ALL: 'C' });
        return state.mountinfo ?? mountinfo(ROOT_MOUNT);
      }
      assert.deepEqual(options.env, nativeEnv);
      assert.deepEqual(args, ['/proc/self/status']);
      return state.processStatus ?? reply(0, PROCESS_STATUS);
    }
    if (state.desktop && (name === 'id' || name === 'stat')) {
      assert.deepEqual(options.env, nativeEnv);
      const docker = join(root, '.docker');
      assert.deepEqual(args, name === 'id' ? ['-u']
        : ['-f', '%HT:%u:%d:%i', '--', docker, join(docker, 'run'), join(docker, 'run', 'docker.sock')]);
      const result = state.desktop[name];
      return typeof result === 'function' ? result() : result;
    }
    if (name === 'sudo' || name in PROOF_VECTORS) {
      assert.deepEqual(options.env, nativeEnv);
      if (name === 'sudo') return privilegedAnswer(args);
      let fallback = PROOF_REPLIES[name];
      if (name === 'stat') {
        const vectors = /** @type {Array<[string[], string]>} */ ([[PROOF_VECTORS.stat, PROOF_STAT], [SYSTEMD_VECTOR, SYSTEMD_STAT],
          [CALLER_VECTOR, CALLER_STAT], [SYSTEMD_CALLER_VECTOR, SYSTEMD_CALLER_STAT]]);
        const vector = vectors.find(([expected]) => JSON.stringify(expected) === JSON.stringify(args));
        assert.ok(vector, `unexpected native stat: ${args.join(' ')}`);
        fallback = reply(0, vector[1]);
      } else assert.deepEqual(args, PROOF_VECTORS[name]);
      const result = state.native[name] ?? fallback;
      return typeof result === 'function' ? result(args) : result;
    }
    if (name === 'lsof' && state.lsof) {
      const { listeners } = state.lsof;
      if (key === '-nP -iTCP -sTCP:LISTEN -Fpc') {
        return state.lsof.l1 ?? reply(listeners.length ? 0 : 1, listeners.map(({ pid, command }) => `p${pid}\nc${command}\n`).join(''));
      }
      if (listeners.length && key === `-nP -a -p ${listeners.map(({ pid }) => pid).join(',')} -d cwd -Fpn`) {
        const rows = listeners.filter(({ cwd }) => cwd).map(({ pid, cwd }) => `p${pid}\nn${cwd}\n`).join('');
        return reply(0, rows, state.lsof.l2Stderr ?? '');
      }
      const target = lsofTarget(args);
      if (target) {
        const raw = !state.lsof.l3Target || state.lsof.l3Target === target;
        if (raw && state.lsof.l3) return state.lsof.l3;
        const rows = state.lsof.open.filter(({ name: open }) => open === target || open.startsWith(`${target}/`));
        const fields = rows.map(({ pid, command, name: open }) => `p${pid}\nc${command}\nf3\nn${open}\n`).join('');
        return reply(rows.length ? 0 : 1, fields, raw ? state.lsof.l3Stderr ?? '' : '');
      }
    }
    if (name === 'lsof' && (key === '-nP -iTCP -sTCP:LISTEN -Fpc' || lsofTarget(args))) return { absent: true };
    if (name === 'ps' && key === '-ww -A -o pid= -o ppid= -o pgid= -o tpgid= -o tty= -o args=') {
      state.onPs?.();
      const rows = state.processes.map(({ pid, ppid, pgid = pid, tpgid = -1, tty = tpgid > 0 ? 'pts/0' : '?', args: line }) =>
        `${[pid, ppid, pgid, tpgid].map((n) => String(n).padStart(7)).join(' ')} ${tty} ${line}\n`);
      return state.ps ?? reply(0, rows.join(''));
    }
    return undefined;
  };
  const run = (command, args, options = {}) => {
    const name = parse(command).name;
    calls.push([name, ...args]);
    executions.push({ command, args, env: options.env });
    const result = answer(name, args, options);
    if (result) return result;
    unexpected.push([name, ...args]);
    return reply(99);
  };
  const fixtureTmpdir = join(root, 'fixture-tmp');
  mkdirSync(fixtureTmpdir);
  const kill = (pid, signal) => { throw new Error(`unexpected signal ${signal} to pid ${pid}`); };
  const dependencies = {
    run, platform: 'linux', cwd: mainDir, home: root, codexHome: '', pid: process.pid,
    scriptPath: join(mainDir, 'scripts', 'closeout-cleanup.mjs'), git: GIT, tmpdir: fixtureTmpdir, kill,
    watchStateDir,
    processTable: () => {
      state.tableReads += 1;
      state.onTable?.(state.tableReads);
      return state.table.map((row) => ({ ...row }));
    },
  };
  const cleanup = async (args = ['23'], seams = {}) => {
    const out = [];
    const err = [];
    const output = { log: (line) => out.push(line), error: (line) => err.push(line) };
    const exitCode = await withoutDockerSelection(() => main(args, { output, ...dependencies, ...seams }));
    return { exitCode, out, err };
  };
  return { root, mainDir, worktree, watchStateDir, state, calls, executions, unexpected, run, cleanup };
}

// The flags of a gh read after its leading words: each named flag once, as `--name value`, and no other.
function ghFlags(args, words, names) {
  assert.deepEqual(args.slice(0, words.length), words);
  const pairs = args.slice(words.length);
  assert.equal(pairs.length, names.length * 2, args.join(' '));
  const flags = Object.fromEntries(names.map((_, index) => [pairs[index * 2], pairs[index * 2 + 1]]));
  assert.deepEqual(Object.keys(flags).sort(), names);
  return flags;
}

// A record as gh prints it for a --json list: exactly the requested fields, which must be the fields expected.
function requested(record, list, expected) {
  const fields = list.split(',');
  assert.deepEqual([...fields].sort(), [...expected].sort());
  return Object.fromEntries(fields.map((field) => [field, record[field]]));
}

// The path of an in-use lookup, `lsof -nP -Fpcfn [-x f +D] <path>`, when `-x f +D` is given exactly for a directory.
function lsofTarget(args) {
  const directory = args.length === 6 && args.slice(2, 5).join(' ') === '-x f +D';
  if (args[0] !== '-nP' || args[1] !== '-Fpcfn' || args.length !== (directory ? 6 : 3)) return null;
  const path = args.at(-1);
  return (lstatSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false) === directory ? path : null;
}

function worktreeListing(records, head = HEAD) {
  return records.map(({ path, branch, prunable, head: own }) => [
    `worktree ${path}`, `HEAD ${own ?? head}`, branch ? `branch ${branch}` : 'detached',
    ...(prunable ? ['prunable gitdir file points to non-existent location'] : []), '',
  ].join('\0') + '\0').join('');
}

// docker inspect prints one JSON line per found container and exits 1 naming each vanished one on stderr.
function dockerAnswer(docker, args) {
  const key = args.join(' ');
  const find = (id) => docker.containers.find((record) => record.Id === id);
  if (key === 'container ls --all --quiet --no-trunc') {
    return docker.ls ?? reply(0, [...docker.containers.map(({ Id }) => Id), ...docker.vanished].map((id) => `${id}\n`).join(''));
  }
  if (key.startsWith('inspect --type container --format {{json .}} ')) {
    if (docker.inspect) return docker.inspect;
    const ids = args.slice(5);
    const missing = ids.filter((id) => !find(id));
    const stdout = ids.filter(find).map((id) => `${JSON.stringify(find(id))}\n`).join('');
    return reply(missing.length ? 1 : 0, stdout, missing.map((id) => `Error response from daemon: No such container: ${id}\n`).join(''));
  }
  // The recheck of stopped containers' state before a removal: one State line per found container, in id order.
  if (key.startsWith('inspect --type container --format {{json .State}} ')) {
    const ids = args.slice(5);
    const missing = ids.filter((id) => !find(id));
    const stdout = ids.filter(find).map((id) => `${JSON.stringify(find(id)?.State)}\n`).join('');
    return reply(missing.length ? 1 : 0, stdout, missing.map((id) => `Error response from daemon: No such container: ${id}\n`).join(''));
  }
  if (args.length === 5 && args.slice(0, 4).join(' ') === 'volume inspect --format {{json .}}') {
    return docker.volumes?.[args[4]] ?? reply(1, '', `Error response from daemon: get ${args[4]}: no such volume\n`);
  }
  if ((args[0] === 'stop' || args[0] === 'rm') && args.length === 2 && find(args[1])) {
    if (docker.refuse?.[args[0]]) return reply(1, '', docker.refuse[args[0]]);
    if (args[0] === 'stop') Object.assign(find(args[1]).State, { Running: false, Status: 'exited' });
    else docker.containers = docker.containers.filter(({ Id }) => Id !== args[1]);
    return reply(0, `${args[1]}\n`);
  }
  return undefined;
}

// A container record with the keys docker inspect prints; HostConfig.Mounts is omitted when unset, as docker does.
/**
 * @param {string} id
 * @param {{ running?: boolean, mounts?: unknown[], binds?: unknown[] | null, hostMounts?: unknown[] }} [options]
 */
function containerRecord(id, { running = false, mounts = [], binds = null, hostMounts } = {}) {
  return {
    Id: id, Created: '2026-10-14T10:00:00.000000000Z', Path: 'sh', Args: [],
    State: { Status: running ? 'running' : 'exited', Running: running }, Image: `sha256:${'f'.repeat(64)}`,
    Name: `/job-${id.slice(0, 4)}`, HostConfig: { Binds: binds, ...(hostMounts ? { Mounts: hostMounts } : {}) },
    Mounts: mounts, Config: { Labels: {}, WorkingDir: '' },
  };
}

const bindMount = (source) => ({ Type: 'bind', Source: source, Destination: '/work', Mode: '', RW: true, Propagation: 'rprivate' });
const volumeMount = (name) => ({
  Type: 'volume', Name: name, Source: `/var/lib/docker/volumes/${name}/_data`, Destination: '/data', Driver: 'local', Mode: 'z', RW: true, Propagation: '',
});
// docker volume inspect's reply for a named volume: the keys it prints, Options as given.
const volumeInspect = (name, Options, Driver = 'local') => reply(0, `${JSON.stringify({
  CreatedAt: '2026-10-14T10:00:00Z', Driver, Labels: null, Mountpoint: `/var/lib/docker/volumes/${name}/_data`, Name: name, Options, Scope: 'local',
})}\n`);
const bindOptions = (device, o = 'bind') => ({ type: 'none', o, device });
const SKIP_POSIX = process.platform === 'win32' && 'the command removes nothing on Windows, which has no in-use check';

test('runCommand reports a command that is not installed as absent', () => {
  assert.deepEqual(runCommand('closeout-cleanup-no-such-command', []), { absent: true });
});

test('runCommand returns the exit status, stdout and stderr of a finished command', () => {
  const script = "process.stdout.write('out'); process.stderr.write('err'); process.exit(3)";
  assert.deepEqual(runCommand(process.execPath, ['-e', script]), { status: 3, stdout: 'out', stderr: 'err' });
});

test('runCommand reports a child killed by a signal as failed', { skip: process.platform === 'win32' && 'Windows has no POSIX signals' }, () => {
  assert.deepEqual(runCommand(process.execPath, ['-e', "process.kill(process.pid, 'SIGKILL')"]), { failed: 'SIGKILL' });
});

test('each invalid argument exits 2 with usage and no external call', async (t) => {
  const s = scenario(t);
  const invalid = [
    [], ['0'], ['023'], ['abc'], ['eng-1'], ['ENG-0'], ['ENG-1'],
    ['9007199254740993'], ['23', '24'], ['23', '--force'], ['23', '--scratch'],
    ['23', '--scratch', 'relative/path'], ['23', '--scratch', '/fixture/x/'], ['23', '--scratch', '/fixture/../x'],
    ['23', '--scratch', '/fixture/a\nb'], ['23', '--outer-folder'], ['23', '--outer-folder', 'relative/path'],
    ['23', '--record'], ['23', '--record', 'relative/path'], ['23', '--record', '/fixture/x/'], ['23', '--record', '/fixture/../x'],
    ['23', '--record', '/fixture/a\nb'], ['23', '--record', '/fixture/a', '--record', '/fixture/b'],
    ['--retry', '23'], ['23', '--retry'], ['--retry', '--retry'], ['--retry=yes'], ['--retry', 'x'],
    ['--retry', '--scratch', '/fixture/x'], ['--retry', '--pr', PR_URL],
    ['--retry', '--outer-folder', '/fixture/x'], ['--retry', '--record', '/fixture/x'],
  ];
  for (const args of invalid) {
    const { exitCode, out, err } = await s.cleanup(args);
    assert.equal(exitCode, 2, JSON.stringify(args));
    assert.deepEqual(out, [], JSON.stringify(args));
    assert.equal(err.at(-1), USAGE, JSON.stringify(args));
  }
  assert.deepEqual(s.calls, []);

  const usage = (line = '') => line.startsWith('usage: node scripts/closeout-cleanup.mjs ');
  const observed = [];
  s.state.card = { state: 'OPEN', stateReason: null };
  for (const [flag, value] of [['--pr', PR_URL], ['--outer-folder', s.worktree], ['--record', join(s.root, 'record.txt')]]) {
    const { exitCode, out, err } = await s.cleanup(['23', flag, value]);
    observed.push({ flag, exitCode, normalOutput: out.length > 0, usage: usage(err.at(-1)), calls: s.calls.splice(0) });
  }
  assert.deepEqual(observed, ['--pr', '--outer-folder', '--record'].map((flag) => ({
    flag, exitCode: 2, normalOutput: false, usage: true, calls: [],
  })), observed.map((result) => JSON.stringify(result)).join('\n'));
});

test('parseWorktreeList reads Windows drive paths on win32 and refuses a non-absolute path', () => {
  const listing = 'worktree C:/ft/repo\0HEAD 1111\0branch refs/heads/main\0\0worktree C:/ft/repo/.claude/worktrees/job-9\0HEAD 2222\0branch refs/heads/job/9\0\0';
  assert.deepEqual(parseWorktreeList(listing, 'win32'), [
    { path: 'C:/ft/repo', HEAD: '1111', branch: 'refs/heads/main' },
    { path: 'C:/ft/repo/.claude/worktrees/job-9', HEAD: '2222', branch: 'refs/heads/job/9' },
  ]);
  assert.equal(parseWorktreeList('worktree ft/repo\0HEAD 1111\0\0', 'win32'), null);
});

test('an unreadable worktree list exits 1 having done nothing', async (t) => {
  const s = scenario(t);
  for (const [worktreeList, message] of [
    [reply(128, '', 'fatal: not a git repository\n'), 'closeout-cleanup: could not read the worktree list: fatal: not a git repository'],
    [reply(0, 'worktree relative\0\0'), 'closeout-cleanup: could not read the worktree list: an unreadable record'],
  ]) {
    s.state.worktreeList = worktreeList;
    const { exitCode, out, err } = await s.cleanup();
    assert.equal(exitCode, 1);
    assert.deepEqual(out, []);
    assert.deepEqual(err, [message]);
  }
  assert.deepEqual(s.calls, [['git', 'worktree', 'list', '--porcelain', '-z'], ['git', 'worktree', 'list', '--porcelain', '-z']]);
  assert.deepEqual(s.unexpected, []);
});

test('nothing present exits 3', async (t) => {
  const s = scenario(t);
  s.state.records = s.state.records.slice(0, 1);
  s.state.branch = false;
  assert.deepEqual(await s.cleanup(), {
    exitCode: 3,
    out: framed(['absent worktree job/23', 'absent branch job/23', 'closeout-cleanup: nothing to do']),
    err: [],
  });
  assert.deepEqual(s.unexpected, []);
});

test('docker not installed skips containers and still removes the worktree and the branch', { skip: SKIP_POSIX }, async (t) => {
  for (const [name, stdout] of [
    ['empty index', ''],
    ['ordinary filenames with spaces and newlines', 'H kept.txt\0H spaced name.txt\0H line\nbreak.txt\0'],
  ]) {
    await t.test(name, async (t) => {
      const s = scenario(t);
      s.state.docker = null;
      s.state.index = reply(0, stdout);
      assert.deepEqual(await s.cleanup(), {
        exitCode: 0,
        out: framed(['skipped containers: docker is not installed', `removed worktree ${s.worktree}`, 'removed branch job/23', 'closeout-cleanup: 2 removed, 0 retained']),
        err: [],
      });
      assert.equal(existsSync(s.worktree), false);
      // A job with no commits of its own loses its branch only through the exact removal, and nothing is forced.
      assert.ok(!s.calls.some((call) => call.includes('--force')));
      const deletions = s.calls.filter(([name, ...args]) => name === 'git' && args.includes('branch'));
      assert.equal(deletions.length, 1, JSON.stringify(deletions));
      const [args] = deletions;
      assert.ok(args.includes('-d') && !args.includes('-D') && args.at(-1) === 'job/23',
        `expected ordinary Git branch deletion of job/23, received ${JSON.stringify(args)}`);
      assert.deepEqual(s.unexpected, []);
    });
  }
});

const ID_A = 'a'.repeat(64);
const ID_B = 'b'.repeat(64);
const ID_C = 'c'.repeat(64);
const dockerCalls = (s, verb) => s.calls
  .filter(([name, flag, host, first]) => name === 'docker' && flag === '--host' && host === (s.state.host ?? PROOF_HOST) && first === verb)
  .map(([name, , , ...args]) => [name, ...args]);

test('a container bound below the worktree is stopped and removed, then the worktree and the branch', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  present(s.state.docker).containers = [
    containerRecord(ID_A, { running: true, mounts: [bindMount(join(s.worktree, 'site'))] }),
    containerRecord(ID_B, { binds: [`${s.worktree}:/work:rw`] }),
    containerRecord(ID_C, { hostMounts: [bindMount(join(s.worktree, 'data'))] }),
  ];
  assert.deepEqual(await s.cleanup(), {
    exitCode: 0,
    out: framed([
      'removed container aaaaaaaaaaaa', 'removed container bbbbbbbbbbbb', 'removed container cccccccccccc',
      `removed worktree ${s.worktree}`, 'removed branch job/23', 'closeout-cleanup: 5 removed, 0 retained',
    ]),
    err: [],
  });
  assert.deepEqual(dockerCalls(s, 'stop'), [['docker', 'stop', ID_A]]);
  assert.deepEqual(dockerCalls(s, 'rm'), [['docker', 'rm', ID_A], ['docker', 'rm', ID_B], ['docker', 'rm', ID_C]]);
  assert.deepEqual(present(s.state.docker).containers, []);
  assert.deepEqual(s.unexpected, []);
});

test('ANTI-REGRESSION: a running container bound above the worktree retains it and the branch and is not stopped', { skip: SKIP_POSIX }, async (t) => {
  for (const [name, record, reason] of /** @type {Array<[string, (s: Scenario) => ContainerFixture, string]>} */ ([
    ['running', (s) => containerRecord(ID_A, { running: true, mounts: [bindMount(s.root)] }), 'binds a parent folder of it'],
    // An unreadable state leaves it unverifiable (card #946 AC1).
    ['State: {}', (s) => ({ ...containerRecord(ID_A, { mounts: [bindMount(s.root)] }), State: {} }), 'has a state that could not be read'],
    ['bound above and at worktree/data', (s) => containerRecord(ID_A, {
      running: true, mounts: [bindMount(s.root), bindMount(join(s.worktree, 'data'))],
    }), 'binds a parent folder of it'],
  ])) {
    await t.test(name, async (t) => {
      const s = scenario(t);
      present(s.state.docker).containers = [record(s)];
      assertWorktreeRetained(s, await s.cleanup(), `container aaaaaaaaaaaa ${reason}`);
      assertWorktreeNotRemoved(s);
      assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
      assert.deepEqual(present(s.state.docker).containers.map(({ Id }) => Id), [ID_A]);
    });
  }
});

test('a stopped container bound above the worktree, or a running one only naming it, leaves the worktree removable', { skip: SKIP_POSIX }, async (t) => {
  for (const [name, record] of /** @type {Array<[string, (s: Scenario) => ContainerFixture]>} */ ([
    ['stopped, bound at s.root', (s) => containerRecord(ID_A, { mounts: [bindMount(s.root)] })],
    ['running, with label proof.output set to the worktree', (s) => ({
      ...containerRecord(ID_A, { running: true }), Config: { Labels: { 'proof.output': s.worktree }, WorkingDir: '' },
    })],
  ])) {
    await t.test(name, async (t) => {
      const s = scenario(t);
      present(s.state.docker).containers = [record(s)];
      assert.deepEqual(await s.cleanup(), {
        exitCode: 0,
        out: framed([`removed worktree ${s.worktree}`, 'removed branch job/23', 'closeout-cleanup: 2 removed, 0 retained']),
        err: [],
      });
      assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
      assert.deepEqual(s.unexpected, []);
    });
  }
});

test('a bind source in a symlink loop retains the worktree and reports the container', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  symlinkSync('loop', join(s.root, 'loop'));
  present(s.state.docker).containers = [containerRecord(ID_A, { mounts: [bindMount(join(s.root, 'loop', 'x'))] })];
  assert.deepEqual(await s.cleanup(), {
    exitCode: 4,
    out: framed([
      'retained container aaaaaaaaaaaa: a bind source could not be resolved: ELOOP',
      `retained worktree ${s.worktree}: container aaaaaaaaaaaa has a bind source that could not be resolved: ELOOP`,
      'retained branch job/23: its worktree is retained',
      'closeout-cleanup: 0 removed, 3 retained',
    ]),
    err: [],
  });
  assert.ok(existsSync(s.worktree));
  assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
  assert.deepEqual(s.unexpected, []);
});

test('a mount entry with no type retains the worktree and the branch and reports the container', { skip: SKIP_POSIX }, async (t) => {
  const untyped = [{}, { Type: '' }, { Type: 'invalid' }];
  for (const typing of untyped) {
    const s = scenario(t);
    present(s.state.docker).containers = [containerRecord(ID_A, { mounts: [{ ...typing, Source: join(s.worktree, 'data') }] })];
    assert.deepEqual(await s.cleanup(), {
      exitCode: 4,
      out: framed([
        'retained container aaaaaaaaaaaa: a bind source could not be resolved: not a normalized absolute path',
        `retained worktree ${s.worktree}: container aaaaaaaaaaaa has a bind source that could not be resolved: not a normalized absolute path`,
        'retained branch job/23: its worktree is retained',
        'closeout-cleanup: 0 removed, 3 retained',
      ]),
      err: [],
    });
    assert.ok(existsSync(s.worktree));
    assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
    assert.deepEqual(s.unexpected, []);
  }
});

test('a recognised non-bind mount type is ignored and the worktree is removed', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const mounts = ['volume', 'tmpfs', 'npipe', 'cluster', 'image'].map((Type) => ({
    Type, Source: join(s.worktree, 'data'), ...(Type === 'volume' ? { Name: 'plain' } : {}),
  }));
  const docker = present(s.state.docker);
  docker.volumes = { plain: volumeInspect('plain', {}) };
  docker.containers = [containerRecord(ID_A, { mounts })];
  assert.deepEqual(await s.cleanup(), {
    exitCode: 0,
    out: framed([`removed worktree ${s.worktree}`, 'removed branch job/23', 'closeout-cleanup: 2 removed, 0 retained']),
    err: [],
  });
  assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
  assert.deepEqual(s.unexpected, []);
});

test('an unreachable docker daemon retains the worktree and the branch', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const refusal = 'Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?';
  present(s.state.docker).ls = reply(1, '', `${refusal}\n`);
  assert.deepEqual(await s.cleanup(), {
    exitCode: 4,
    out: framed([
      `retained worktree ${s.worktree}: docker failed: ${refusal}`,
      'retained branch job/23: its worktree is retained',
      'closeout-cleanup: 0 removed, 2 retained',
    ]),
    err: [],
  });
  assert.ok(existsSync(s.worktree));
  assert.ok(!s.calls.some(([name, ...args]) => name === 'git' && ['remove', '-d'].some((word) => args.includes(word))));
  assert.deepEqual(s.unexpected, []);
});

test('a container that vanished before inspection is read as gone', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const docker = present(s.state.docker);
  docker.containers = [containerRecord(ID_A, { mounts: [bindMount(s.mainDir)] })];
  docker.vanished = [ID_B];
  assert.deepEqual(await s.cleanup(), {
    exitCode: 0,
    out: framed([`removed worktree ${s.worktree}`, 'removed branch job/23', 'closeout-cleanup: 2 removed, 0 retained']),
    err: [],
  });
  assert.deepEqual(dockerCalls(s, 'inspect'), [['docker', 'inspect', '--type', 'container', '--format', '{{json .}}', ID_A, ID_B]]);
  assert.deepEqual(s.unexpected, []);
});

test('a "No such container" reply naming another container retains the worktree', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const refusal = `Error response from daemon: No such container: ${ID_B}`;
  const docker = present(s.state.docker);
  docker.containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(join(s.worktree, 'site'))] })];
  docker.refuse = { stop: `${refusal}\n` };
  assert.deepEqual(await s.cleanup(), {
    exitCode: 4,
    out: framed([
      `retained container aaaaaaaaaaaa: docker stop failed: ${refusal}`,
      `retained worktree ${s.worktree}: container aaaaaaaaaaaa could not be removed`,
      'retained branch job/23: its worktree is retained',
      'closeout-cleanup: 0 removed, 3 retained',
    ]),
    err: [],
  });
  assert.ok(existsSync(s.worktree));
  assert.deepEqual(dockerCalls(s, 'rm'), []);
  assert.deepEqual(s.unexpected, []);
});

test('a stop reply naming the container itself as no such container reports it absent and removes the worktree and branch', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const refusal = `Error response from daemon: No such container: ${ID_A}`;
  const docker = present(s.state.docker);
  docker.containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(join(s.worktree, 'site'))] })];
  docker.refuse = { stop: `${refusal}\n` };
  assert.deepEqual(await s.cleanup(), {
    exitCode: 0,
    out: framed([
      'absent container aaaaaaaaaaaa', `removed worktree ${s.worktree}`, 'removed branch job/23', 'closeout-cleanup: 2 removed, 0 retained',
    ]),
    err: [],
  });
  assert.equal(existsSync(s.worktree), false);
  assert.deepEqual(dockerCalls(s, 'stop'), [['docker', 'stop', ID_A]]);
  assert.deepEqual(dockerCalls(s, 'rm'), []);
  assert.deepEqual(s.unexpected, []);
});

// The worktree and its branch are both retained for the reason, nothing is removed and the directory survives; `frame`
// names the card's class when it is not nothing-own.
function assertWorktreeRetained(s, result, reason, frame) {
  assert.deepEqual(result, {
    exitCode: 4,
    out: framed([`retained worktree ${s.worktree}: ${reason}`, 'retained branch job/23: its worktree is retained', 'closeout-cleanup: 0 removed, 2 retained'], frame),
    err: [],
  });
  assert.ok(existsSync(s.worktree));
  assert.deepEqual(s.unexpected, []);
}

function assertWorktreeNotRemoved(s) {
  assert.equal(s.state.branch, true);
  assert.deepEqual(s.calls.filter(([name, ...args]) => name === 'git' &&
    (args[0] === 'branch' || args[0] === 'worktree' && args[1] === 'remove')), []);
}

// lsof's warnings for file systems it cannot stat, as lsof 4.99.7 prints them.
const LSOF_WARNINGS = [
  "lsof: WARNING: can't stat() nsfs file system /run/docker/netns/default",
  '      Output information may be incomplete.',
  "lsof: WARNING: can't stat() overlay file system /var/lib/docker/rootfs/overlayfs/dd64fc883c08",
  '      Output information may be incomplete.',
  '',
].join('\n');

test('a non-listening process using the worktree retains it and the branch', { skip: SKIP_POSIX }, async (t) => {
  for (const use of ['open file', 'arguments']) {
    const s = scenario(t);
    let reason;
    if (use === 'open file') {
      const path = placeFile(join(s.worktree, 'logs', 'output.log'));
      present(s.state.lsof).open = [{ pid: 31337, command: 'tail', name: path }];
      reason = 'pid 31337 (tail) uses it';
    } else {
      s.state.processes.push({ pid: 5150, ppid: 1, args: `node ${s.worktree}/worker.js --secret=private` });
      reason = 'pid 5150 names it in its arguments';
    }
    assertWorktreeRetained(s, await s.cleanup(['23'], { pid: 4242 }), reason);
    assertWorktreeNotRemoved(s);
  }
});

test('ANTI-REGRESSION: an idle shell sitting in a target does not hold it, a busy shell or any other use does', { skip: SKIP_POSIX }, async (t) => {
  const lines = (...fields) => `${fields.join('\n')}\n`;
  const leader = (args = 'zsh') => ({ pid: 4242, ppid: 1000, pgid: 4242, tpgid: 4242, args });
  // An idle shell lsof lists before the pid under test, so a check that judged only the first listed process would pass.
  const idleFirst = (w) => lines('p4200', 'cbash', 'fcwd', `n${w}`);
  const idleRow = { pid: 4200, ppid: 1000, pgid: 4200, tpgid: 4200, args: 'bash' };
  // Each case: its name, the lsof listing for the worktree, the extra ps rows (null: unreadable ps) and the retention reason.
  const retained = /** @type {Array<[string, (w: string) => string, ProcessFixture[] | ((w: string) => ProcessFixture[]) | null, string]>} */ ([
    ['busy', (w) => idleFirst(w) + lines('p4242', 'cbash', 'fcwd', `n${w}`),
      [idleRow, leader('bash'), { pid: 4300, ppid: 4242, pgid: 4300, tpgid: 4242, args: 'claude' }], 'pid 4242 (bash) uses it'],
    ['file open', (w) => idleFirst(w) + lines('p4242', 'czsh', 'fcwd', `n${w}`, 'f3', `n${w}/notes.md`), [idleRow, leader()], 'pid 4242 (zsh) uses it'],
    ['non-shell', (w) => idleFirst(w) + lines('p4242', 'cvim', 'fcwd', `n${w}`), [idleRow, leader('vim')], 'pid 4242 (vim) uses it'],
    ['renamed program', (w) => lines('p4242', 'cnode', 'fcwd', `n${w}`), [leader('bash')], 'pid 4242 (node) uses it'],
    ['shell name, other program', (w) => lines('p4242', 'cbash', 'fcwd', `n${w}`), [leader('python3 -i')], 'pid 4242 (bash) uses it'],
    ['script', (w) => lines('p4242', 'cbash', 'fcwd', `n${w}`), [leader('bash /home/owner/run.sh')], 'pid 4242 (bash) uses it'],
    ['command string', (w) => idleFirst(w) + lines('p4242', 'cbash', 'fcwd', `n${w}`), [idleRow, leader('bash -c read answer')],
      'pid 4242 (bash) uses it'],
    ['arguments', (w) => lines('p4242', 'cbash', 'fcwd', `n${w}`), (w) => [leader(`bash --rcfile ${w}/.bashrc`)],
      'pid 4242 names it in its arguments'],
    ['fd unknown', (w) => lines('p4242', 'czsh', `n${w}`), [leader()], 'pid 4242 (zsh) uses it'],
    ['no files', () => lines('p4242', 'czsh'), [leader()], 'pid 4242 (zsh) uses it'],
    ['ps unreadable', (w) => lines('p4242', 'czsh', 'fcwd', `n${w}`), null, 'ps printed a row that could not be read'],
    ['no terminal', (w) => idleFirst(w) + lines('p4242', 'cbash', 'fcwd', `n${w}`),
      [idleRow, { pid: 4242, ppid: 1, pgid: 4242, tpgid: -1, args: 'bash' }], 'pid 4242 (bash) uses it'],
    ['no terminal, macOS form', (w) => lines('p4242', 'czsh', 'fcwd', `n${w}`), [{ pid: 4242, ppid: 1, pgid: 4242, tpgid: 0, args: 'zsh' }],
      'pid 4242 (zsh) uses it'],
    ['unnamed terminal', (w) => idleFirst(w) + lines('p4242', 'cbash', 'fcwd', `n${w}`),
      [idleRow, { pid: 4242, ppid: 1000, pgid: 4242, tpgid: 4242, tty: '?', args: 'bash' }], 'pid 4242 (bash) uses it'],
    ['unnamed terminal, macOS form', (w) => lines('p4242', 'czsh', 'fcwd', `n${w}`),
      [{ pid: 4242, ppid: 1000, pgid: 4242, tpgid: 4242, tty: '??', args: 'zsh' }], 'pid 4242 (zsh) uses it'],
    ['no ps row', (w) => lines('p4242', 'czsh', 'fcwd', `n${w}`), [], 'pid 4242 (zsh) uses it'],
    ['detached subshell', (w) => idleFirst(w) + lines('p4242', 'cbash', 'fcwd', `n${w}`),
      [idleRow, { pid: 4250, ppid: 1000, pgid: 4250, tpgid: 4250, args: 'bash' }, { pid: 4242, ppid: 4250, pgid: 4242, tpgid: 4250, args: 'bash' }],
      'pid 4242 (bash) uses it'],
    ['shell name, not the group leader', (w) => idleFirst(w) + lines('p4242', 'cbash', 'fcwd', `n${w}`),
      [idleRow, { pid: 4250, ppid: 1000, pgid: 4250, tpgid: 4300, args: 'bash' }, { pid: 4300, ppid: 4250, pgid: 4300, tpgid: 4300, args: 'npm run dev' },
        { pid: 4242, ppid: 4300, pgid: 4300, tpgid: 4300, args: 'bash' }],
      'pid 4242 (bash) uses it'],
  ]);

  const idle = scenario(t);
  const idleLsof = present(idle.state.lsof);
  idleLsof.l3Target = idle.worktree;
  idleLsof.l3 = reply(0, lines('p4242', 'c-zsh', 'fcwd', `n${idle.worktree}`, 'p4243', 'cbash', 'fcwd', `n${idle.worktree}/src`));
  idle.state.processes.push(
    { pid: 1000, ppid: 1, args: 'alacritty' }, leader('-zsh'), { pid: 4243, ppid: 1000, pgid: 4243, tpgid: 4243, args: '/usr/bin/bash -l' },
  );
  assert.deepEqual(await idle.cleanup(), {
    exitCode: 0,
    out: framed([
      `idle shell pid 4242 (-zsh) in ${idle.worktree} is not a hold`,
      `idle shell pid 4243 (bash) in ${idle.worktree} is not a hold`,
      ...jobRemoved(idle), 'closeout-cleanup: 2 removed, 0 retained',
    ]),
    err: [],
  });
  assert.equal(existsSync(idle.worktree), false);
  assert.deepEqual(idle.unexpected, []);

  for (const [, listing, processes, reason] of retained) {
    const s = scenario(t);
    const lsof = present(s.state.lsof);
    lsof.l3Target = s.worktree;
    lsof.l3 = reply(0, listing(s.worktree));
    if (processes === null) s.state.ps = reply(0, 'unreadable process row\n');
    else s.state.processes.push(...(typeof processes === 'function' ? processes(s.worktree) : processes));
    assertWorktreeRetained(s, await s.cleanup(), reason);
    assertWorktreeNotRemoved(s);
  }

  const s = scenario(t);
  const folder = dirname(placeFile(join(s.root, 'scratch', 'notes.md')));
  const lsof = present(s.state.lsof);
  lsof.l3Target = folder;
  lsof.l3 = reply(0, lines('p612', 'czsh', 'fcwd', `n${folder}`));
  s.state.processes.push(
    { pid: 1, ppid: 0, pgid: 1, tpgid: 0, tty: '??', args: '/sbin/launchd' },
    { pid: 600, ppid: 1, pgid: 600, tpgid: 0, tty: '??', args: '/System/Applications/Utilities/Terminal.app/Contents/MacOS/Terminal' },
    { pid: 611, ppid: 600, pgid: 611, tpgid: 612, tty: 'ttys000', args: 'login -pf owner' },
    { pid: 612, ppid: 611, pgid: 612, tpgid: 612, tty: 'ttys000', args: '-zsh' },
  );
  assert.deepEqual(await s.cleanup(['--check', folder]), {
    exitCode: 0,
    out: [`unused path ${folder}: idle shell pid 612 (zsh) in ${folder} is not a hold`, SUMMARY(1, 0, 0, 0)],
    err: [],
  });
  assertNothingChanged(s);
});

test('unavailable worktree use observations retain it and the branch', { skip: SKIP_POSIX }, async (t) => {
  for (const observation of ['directory lookup timeout', 'absent ps']) {
    const s = scenario(t);
    let reason;
    if (observation === 'directory lookup timeout') {
      const lsof = present(s.state.lsof);
      lsof.l3Target = s.worktree;
      lsof.l3 = { failed: 'ETIMEDOUT' };
      reason = 'lsof failed: ETIMEDOUT';
    } else {
      s.state.ps = { absent: true };
      reason = 'no process check: ps is not installed';
    }
    assertWorktreeRetained(s, await s.cleanup(), reason);
    assertWorktreeNotRemoved(s);
  }
});

test('malformed worktree use observations retain it and the branch', { skip: SKIP_POSIX }, async (t) => {
  for (const observation of ['unexpected lsof field', 'unreadable ps row']) {
    const s = scenario(t);
    let reason;
    if (observation === 'unexpected lsof field') {
      const lsof = present(s.state.lsof);
      lsof.l3Target = s.worktree;
      lsof.l3 = reply(0, `p4242\ncvim\nf3\ntREG\nn${s.worktree}/notes.md\n`);
      reason = 'lsof printed a field it was not asked for';
    } else {
      s.state.ps = reply(0, 'unreadable process row --secret=private\n');
      reason = 'ps printed a row that could not be read';
    }
    assertWorktreeRetained(s, await s.cleanup(), reason);
    assertWorktreeNotRemoved(s);
  }
});

test('only the cleanup process and its ancestors naming the worktree allow cleanup', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  s.state.processes = [
    { pid: 1, ppid: 0, args: '/sbin/init splash' },
    { pid: 4100, ppid: 1, args: `bash -c node ${s.worktree}/scripts/closeout-cleanup.mjs 23` },
    { pid: 4242, ppid: 4100, args: `node ${s.worktree}/scripts/closeout-cleanup.mjs 23` },
  ];
  assert.deepEqual(await s.cleanup(['23'], { pid: 4242 }), {
    exitCode: 0,
    out: framed([...jobRemoved(s), 'closeout-cleanup: 2 removed, 0 retained']),
    err: [],
  });
  assert.equal(existsSync(s.worktree), false);
  assert.equal(s.state.branch, false);
  assert.deepEqual(s.unexpected, []);
});

test('a server listening from inside the worktree retains it and the branch', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  present(s.state.lsof).listeners = [
    { pid: 2927820, command: 'python3', cwd: s.mainDir },
    { pid: 2468002, command: 'node', cwd: join(s.worktree, 'site') },
  ];
  assertWorktreeRetained(s, await s.cleanup(), 'pid 2468002 (node) serves it');
});

test('a listener whose working directory cannot be read retains the worktree', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const lsof = present(s.state.lsof);
  lsof.listeners = [{ pid: 2927820, command: 'python3', cwd: s.mainDir }, { pid: 1, command: 'systemd' }];
  lsof.l2Stderr = LSOF_WARNINGS;
  assertWorktreeRetained(s, await s.cleanup(), 'pid 1 (systemd) listens, and its working directory could not be read');
});

test('lsof not installed retains the worktree', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  s.state.lsof = null;
  assertWorktreeRetained(s, await s.cleanup(), 'no in-use check: lsof is not installed');
});

test('a listener lookup that timed out retains the worktree', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  present(s.state.lsof).l1 = { failed: 'ETIMEDOUT' };
  assertWorktreeRetained(s, await s.cleanup(), 'lsof failed: ETIMEDOUT');
});

test('a modified, an untracked or an unnamed ignored entry retains the worktree', { skip: SKIP_POSIX }, async (t) => {
  for (const [status, listed] of [[' M tracked.txt\0', ' M tracked.txt'], ['?? new.txt\0', '?? new.txt'], ['!! .env\0', '!! .env']]) {
    // An ignored entry holds the worktree off Linux, where no mount table is read.
    const s = listed === '!! .env' ? desktopScenario(t) : scenario(t);
    s.state.status = status;
    if (listed === '!! .env') placeFile(join(s.worktree, '.env'));
    assertWorktreeRetained(s, await s.cleanup(['23']), `git status lists "${listed}"`);
  }
});

test('ANTI-REGRESSION: unsafe index observations retain the worktree and branch', { skip: SKIP_POSIX }, async (t) => {
  const rejected = 'git index flags are hidden or unreadable; inspect git ls-files -v, resolve index flags and review local changes before retrying';
  for (const [name, index, reason] of /** @type {Array<[string, Reply, string]>} */ ([
    ['absent executable', { absent: true }, 'could not read git index flags: not installed'],
    ['timeout', { failed: 'ETIMEDOUT' }, 'could not read git index flags: failed: ETIMEDOUT'],
    ['nonzero exit', reply(128, '', 'fatal: index unavailable\n'), 'could not read git index flags: fatal: index unavailable'],
    ['successful stderr', reply(0, 'H kept.txt\0', 'warning: incomplete index\n'), rejected],
    ['missing terminal NUL', reply(0, 'H kept.txt'), rejected],
    ['empty filename', reply(0, 'H \0'), rejected],
    ['interior empty record', reply(0, 'H kept.txt\0\0H other.txt\0'), rejected],
    ['unknown tag', reply(0, 'X kept.txt\0'), rejected],
    ['ordinary record followed by hidden record', reply(0, 'H kept.txt\0S hidden.txt\0'), rejected],
  ])) {
    await t.test(name, async (t) => {
      const s = scenario(t);
      s.state.index = index;
      assertWorktreeRetained(s, await s.cleanup(), reason);
      assertWorktreeNotRemoved(s);
    });
  }
});

const worktreeRemovals = (s) => s.calls.filter(([name, verb, sub]) => name === 'git' && verb === 'worktree' && sub === 'remove');

// A merged job's own files: an untracked file, an ignored file and an ignored folder holding a file.
function placeJobFiles(s) {
  placeFile(join(s.worktree, 'new.txt'));
  placeFile(join(s.worktree, '.env'));
  placeFile(join(s.worktree, '.claude', 'worklog', 'job.md'));
  s.state.status = '?? new.txt\0!! .env\0!! .claude/worklog/\0';
}

// The worktree goes by one forced removal, which never overrides a lock, and its branch goes with it.
function assertMergedJobRemoved(s, result) {
  assert.equal(result.exitCode, 0, JSON.stringify(result));
  assert.equal(inner(result.out)[0], `removed worktree ${s.worktree}`);
  assert.equal(inner(result.out).at(-1), 'closeout-cleanup: 2 removed, 0 retained');
  assert.deepEqual(result.err, []);
  assert.equal(existsSync(s.worktree), false);
  assert.equal(s.state.branch, false);
  assert.deepEqual(worktreeRemovals(s), [['git', 'worktree', 'remove', '--force', s.worktree]]);
  assert.deepEqual(s.unexpected, []);
}

const mergedProof = (s) => {
  s.state.prs = [listedPr()];
  s.state.branchRefusal = NOT_MERGED;
};

test('with a verified merged pull request, untracked and ignored files no longer keep the worktree or branch', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  const s = scenario(t);
  placeJobFiles(s);
  mergedProof(s);
  const result = await s.cleanup(['23']);
  assertMergedJobRemoved(s, result);
  assert.match(result.out.join('\n'), /verified merged PR exception/);
});

test('with a direct push naming Closes #23 in origin/main, untracked files no longer keep the worktree', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  const s = scenario(t);
  placeJobFiles(s);
  s.state.headAncestor = reply(0);
  s.state.message = reply(0, `Deliver the job\n\n${RECEIPT}\nPushed checks: ${PUSHED_CHECKS}\n\nCloses #23\n`);
  s.state.issue = CARD_CLOSED;
  assertMergedJobRemoved(s, await s.cleanup());

  await t.test('#1286 review: direct delivery from a detached checkout leaves a separate unpublished branch intact', async (t) => {
    const detached = scenario(t, ['main', '.claude', 'worktrees', 'job-23']);
    delete detached.state.records[1].branch;
    detached.state.branchTip = AFTER;
    detached.state.message = s.state.message;
    const result = await detached.cleanup(['--sweep']);
    assert.equal(result.exitCode, 4, JSON.stringify(result));
    assert.equal(detached.state.branch, true, JSON.stringify(result));
    assert.equal(detached.state.branchTip, AFTER);
    assert.ok(existsSync(detached.worktree), JSON.stringify(result));
    assert.deepEqual(sweepItems(result.out), [
      `sweep #23 unmerged: held: branch job/23 at ${AFTER} and worktree ${detached.worktree} at ${HEAD}; keep: git branch -m job/23 kept/23 && git -C ${detached.worktree} switch -c kept/23-detached | drop: git worktree remove ${detached.worktree} && git branch -D job/23`,
    ], JSON.stringify(result));
    assertWorktreeNotRemoved(detached);
    assert.deepEqual(detached.unexpected, []);
  });

  await t.test('#1286 review: an unreadable direct delivery message holds an otherwise disposable checkout and its receipts', async (t) => {
    const unreadable = scenario(t);
    const receipt = placeFile(join(unreadable.worktree, '.claude', 'worklog', 'job.md'));
    writeFileSync(receipt, RECEIPT);
    unreadable.state.status = '!! .claude/worklog/\0';
    unreadable.state.message = reply(128, '', 'fatal: could not read commit message\n');
    const result = await unreadable.cleanup(['23']);
    assert.equal(result.exitCode, 4, JSON.stringify(result));
    assert.ok(inner(result.out).some((line) => line.startsWith(`retained worktree ${unreadable.worktree}: `) && line.includes('commit message')),
      JSON.stringify(result));
    assert.equal(readFileSync(receipt, 'utf8'), RECEIPT);
    assertWorktreeNotRemoved(unreadable);
    assert.deepEqual(unreadable.unexpected, []);
  });
});

test('ANTI-REGRESSION: with merged proof an unreadable mount table still retains the worktree', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  const s = scenario(t);
  placeJobFiles(s);
  mergedProof(s);
  s.state.mountinfo = reply(1, '', 'cat: /proc/self/mountinfo: No such file or directory\n');
  assertWorktreeRetained(s, await s.cleanup(['23']), 'could not read the mount table', { cls: 'merged-pr' });
  assertWorktreeNotRemoved(s);
});

test('ANTI-REGRESSION: with merged proof an unsafe ignored link still retains the worktree', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  const s = scenario(t);
  placeJobFiles(s);
  mergedProof(s);
  symlinkSync(join(s.root, 'missing'), join(s.worktree, 'link'));
  s.state.status += '!! link\0';
  assertWorktreeRetained(s, await s.cleanup(['23']), 'ignored entry link: could not resolve its target: ENOENT', { cls: 'merged-pr' });
  assertWorktreeNotRemoved(s);
});

test('with a verified merged pull request gh runs once per job run', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  const s = scenario(t);
  placeJobFiles(s);
  mergedProof(s);
  assertMergedJobRemoved(s, await s.cleanup(['23']));
  // The card and the job branch's merged pull requests, each read once.
  assert.deepEqual(s.calls.filter(([name]) => name === 'gh').map(([, ...args]) => args.slice(0, 2)), [['issue', 'view'], ['pr', 'list']]);
});

test('ANTI-REGRESSION: without merged proof an untracked file still retains the worktree', { skip: SKIP_POSIX }, async (t) => { // existing behaviour
  for (const [name, args, configure] of /** @type {Array<[string, string[], (s: Scenario) => void]>} */ ([
    ['no proof', ['23'], () => {}],
    ['pull request head is not the worktree HEAD', ['23'], (s) => {
      s.state.prs = [listedPr({ headRefOid: MAIN })];
    }],
    ['HEAD in origin/main without the exact Closes line', ['23'], (s) => {
      s.state.headAncestor = reply(0);
      s.state.message = reply(0, 'Deliver the job\n\nCloses #230\nRefs #23 Closes #23\n');
      s.state.issue = CARD_CLOSED;
    }],
    ['Closes line on a HEAD outside origin/main', ['23'], (s) => {
      s.state.headAncestor = reply(1);
      s.state.message = reply(0, 'Deliver the job\n\nCloses #23\n');
      s.state.issue = CARD_CLOSED;
    }],
  ])) {
    await t.test(name, async (t) => {
      const s = scenario(t);
      placeFile(join(s.worktree, 'new.txt'));
      s.state.status = '?? new.txt\0';
      configure(s);
      const result = await s.cleanup(args);
      // A HEAD outside fetched main is the job's own commit: the card is unmerged and every target is held for it.
      if (name === 'Closes line on a HEAD outside origin/main') {
        const unmerged = 'it has commits outside fetched main';
        assert.deepEqual(result, {
          exitCode: 4,
          out: framed([`retained worktree ${s.worktree}: ${unmerged}`, `retained branch job/23: ${unmerged}`, 'closeout-cleanup: 0 removed, 2 retained'], { cls: 'unmerged' })
            .with(0, `sweep #23 unmerged: held: branch job/23 at ${HEAD} and worktree ${s.worktree} at ${HEAD}; keep: git -C ${s.worktree} branch -m job/23 kept/23 | drop: git worktree remove ${s.worktree} && git branch -D job/23`),
          err: [],
        });
      } else assertWorktreeRetained(s, result, 'git status lists "?? new.txt"');
      assertWorktreeNotRemoved(s);
      assert.equal(readFileSync(join(s.worktree, 'new.txt'), 'utf8'), 'scratch\n');
    });
  }
});

test('ANTI-REGRESSION: with merged proof a tracked change or index flag no longer retains the worktree; a mount under it still does', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  for (const [name, configure] of /** @type {Array<[string, (s: Scenario) => void]>} */ ([
    ['tracked change', (s) => { s.state.status = ' M kept.txt\0'; }],
    ['index flag', (s) => { s.state.index = reply(0, 'S kept.txt\0'); }],
  ])) {
    await t.test(name, async (t) => {
      const s = scenario(t);
      placeFile(join(s.worktree, 'kept.txt'));
      mergedProof(s);
      configure(s);
      assertMergedJobRemoved(s, await s.cleanup(['23']));
    });
  }
  for (const [name, mounted] of [['mount at the worktree', ''], ['mount below the worktree', 'data']]) {
    await t.test(name, async (t) => {
      const s = scenario(t);
      const file = placeFile(join(s.worktree, 'data', 'db.bin'));
      s.state.status = '?? data/\0';
      s.state.mountinfo = mountinfo(ROOT_MOUNT, mountinfoLine(join(s.worktree, mounted)));
      mergedProof(s);
      const result = await s.cleanup(['23']);
      assert.equal(result.exitCode, 4, JSON.stringify(result));
      assert.ok(inner(result.out)[0].startsWith(`retained worktree ${s.worktree}: `), JSON.stringify(result));
      assert.match(inner(result.out)[0], /mount/);
      assert.ok(inner(result.out).includes('retained branch job/23: its worktree is retained'), JSON.stringify(result));
      assertWorktreeNotRemoved(s);
      assert.equal(readFileSync(file, 'utf8'), 'scratch\n');
      assert.deepEqual(s.unexpected, []);
    });
  }
});

test('ANTI-REGRESSION: with merged proof another registered worktree at or below the job worktree retains it', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  const s = scenario(t);
  placeJobFiles(s);
  const nested = join(s.worktree, 'nested');
  mkdirSync(nested);
  s.state.records.push({ path: nested, branch: 'refs/heads/job/24' });
  s.state.status += '?? nested/\0';
  mergedProof(s);
  const result = await s.cleanup(['23']);
  assert.equal(result.exitCode, 4, JSON.stringify(result));
  assert.ok(inner(result.out)[0].startsWith(`retained worktree ${s.worktree}: `) && inner(result.out)[0].includes(nested), JSON.stringify(result));
  assert.ok(inner(result.out).includes('retained branch job/23: its worktree is retained'), JSON.stringify(result));
  assert.deepEqual(worktreeRemovals(s), []);
  assertWorktreeNotRemoved(s);
  assert.ok(existsSync(nested));
  assert.deepEqual(s.unexpected, []);
});

test('ANTI-REGRESSION: with merged proof a platform with no mount table still retains an untracked entry', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  const s = desktopScenario(t);
  placeFile(join(s.worktree, 'new.txt'));
  s.state.status = '?? new.txt\0';
  mergedProof(s);
  assertWorktreeRetained(s, await s.cleanup(['23']), 'git status lists "?? new.txt"', { cls: 'merged-pr' });
  assertWorktreeNotRemoved(s);
  assert.deepEqual(worktreeRemovals(s), []);
  // A populated ignored directory holds the worktree there too, merged proof or not.
  const ignored = desktopScenario(t);
  const worklog = placeFile(join(ignored.worktree, 'worklog', 'notes.txt'));
  ignored.state.status = '!! worklog/\0';
  mergedProof(ignored);
  assertWorktreeRetained(ignored, await ignored.cleanup(['23']), 'git status lists "!! worklog/"', { cls: 'merged-pr' });
  assertWorktreeNotRemoved(ignored);
  assert.deepEqual(worktreeRemovals(ignored), []);
  assert.equal(readFileSync(worklog, 'utf8'), 'scratch\n');
});

test('ANTI-REGRESSION: a closed card with no commits of its own keeps its worktree for an untracked file, a tracked change or a hidden index flag', { skip: SKIP_POSIX }, async (t) => { // existing behaviour
  for (const [name, configure, reason] of /** @type {Array<[string, (s: Scenario) => void, string]>} */ ([
    ['untracked file', (s) => { placeFile(join(s.worktree, 'new.txt')); s.state.status = '?? new.txt\0'; }, 'git status lists "?? new.txt"'],
    ['tracked change', (s) => { s.state.status = ' M kept.txt\0'; }, 'git status lists " M kept.txt"'],
    ['hidden index flag', (s) => { s.state.index = reply(0, 'S kept.txt\0'); },
      'git index flags are hidden or unreadable; inspect git ls-files -v, resolve index flags and review local changes before retrying'],
  ])) {
    await t.test(name, async (t) => {
      const s = scenario(t);
      s.state.issue = CARD_CLOSED;
      s.state.headAncestor = reply(0);
      configure(s);
      assertWorktreeRetained(s, await s.cleanup(), reason);
      assertWorktreeNotRemoved(s);
    });
  }
});

test('ANTI-REGRESSION: direct-route proof with the card still open retains an untracked entry', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  const s = scenario(t);
  placeFile(join(s.worktree, 'new.txt'));
  s.state.status = '?? new.txt\0';
  s.state.headAncestor = reply(0);
  s.state.message = reply(0, 'Deliver the job\n\nCloses #23\n');
  s.state.issue = CARD_OPEN;
  // An open card's job is left untouched, whatever its HEAD.
  assert.deepEqual(await s.cleanup(), {
    exitCode: 0,
    out: [
      `sweep #23 open: untouched: ${s.worktree}: its card is open`,
      'cleanup sweep: 1 job(s): 1 open, 0 merged-pr, 0 direct, 0 nothing-own, 0 unmerged, 0 unknown; 0 outer folder(s)',
      'cleanup sweep: complete, 0 finished jobs left',
    ],
    err: [],
  });
  assertWorktreeNotRemoved(s);
  assert.deepEqual(s.unexpected, []);
  assert.equal(readFileSync(join(s.worktree, 'new.txt'), 'utf8'), 'scratch\n');
});

test('the merged pull request lookup runs before the last in-use check', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  const ordered = scenario(t);
  placeJobFiles(ordered);
  mergedProof(ordered);
  assert.equal((await ordered.cleanup(['23'])).exitCode, 0);
  const lookup = ordered.calls.findIndex(([name]) => name === 'gh');
  const lastUse = ordered.calls.findLastIndex(([name]) => name === 'lsof' || name === 'ps');
  assert.ok(lookup >= 0 && lastUse >= 0 && lookup < lastUse, `gh at call ${lookup}, last lsof or ps at call ${lastUse}`);
});

test('a worktree HEAD that moved after the merged pull request lookup retains the worktree', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  const moved = scenario(t);
  placeJobFiles(moved);
  mergedProof(moved);
  let looked = false;
  moved.state.onPrList = () => {
    looked = true;
  };
  moved.state.head = () => (looked ? MAIN : HEAD);
  const result = await moved.cleanup(['23']);
  assert.equal(result.exitCode, 4, JSON.stringify(result));
  assert.ok(inner(result.out)[0].startsWith(`retained worktree ${moved.worktree}: `), JSON.stringify(result));
  assert.deepEqual(worktreeRemovals(moved), []);
  assertWorktreeNotRemoved(moved);
  assert.ok(existsSync(moved.worktree));
  assert.deepEqual(moved.unexpected, []);
});

// A squash-merged job the sweep derives for itself: the card closed as completed, and one merged pull request for
// job/23 whose head is the worktree HEAD and the branch tip, which git refuses to delete as not fully merged.
function derivedProof(s, prs = [listedPr()]) {
  s.state.card = { state: 'CLOSED', stateReason: 'COMPLETED' };
  s.state.prs = prs;
  s.state.branchRefusal = NOT_MERGED;
}

const sweepLines = (lines, kind) => lines.filter((line) => line.startsWith(`sweep #23 ${kind}: `));

test('ANTI-REGRESSION: sweep: a squash-merged job whose card is closed is removed with its branch, with no pull request named', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  const s = scenario(t);
  derivedProof(s);
  const result = await s.cleanup(['23']);
  assert.equal(s.state.branch, false, JSON.stringify(result));
  assert.equal(existsSync(s.worktree), false, JSON.stringify(result));
  assert.deepEqual(worktreeRemovals(s), [['git', 'worktree', 'remove', '--force', s.worktree]]);
  assert.deepEqual(s.calls.filter(([name, command]) => name === 'git' && command === 'branch'), [
    ['git', 'branch', '-d', 'job/23'], ['git', 'branch', '-D', '--', 'job/23'],
  ]);
  assert.deepEqual(s.calls.filter(([name]) => name === 'gh').map(([, ...args]) => args.slice(0, 2)), [['issue', 'view'], ['pr', 'list']]);
  const removed = sweepLines(result.out, 'merged-pr');
  assert.equal(removed.length, 1, JSON.stringify(result));
  assert.ok(removed[0].startsWith('sweep #23 merged-pr: removed') && removed[0].includes(PR_URL), JSON.stringify(result));
  assert.ok(result.out.includes('cleanup sweep: complete, 0 finished jobs left'), JSON.stringify(result));
  assert.equal(result.exitCode, 0);
  assert.deepEqual(result.err, []);
  assert.deepEqual(s.unexpected, []);
});

// A merged job's delivery record must carry a run-log receipt the reader can see: outside comments and fences.
const FENCE = '```';
test('ANTI-REGRESSION: sweep: a merged pull request whose body has no run-log receipt outside comments and fences keeps the worktree', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  for (const [name, body] of [
    ['no receipt', '## Verification\n\nChecks ran.\n'],
    ['receipt in an HTML comment', `## Verification\n\n<!--\n${RECEIPT}\n-->\n`],
    ['receipt in a fenced block', `## Verification\n\n${FENCE}\n${RECEIPT}\n${FENCE}\n`],
  ]) {
    await t.test(name, async (t) => {
      const s = scenario(t);
      derivedProof(s, [listedPr({ body })]);
      const result = await s.cleanup(['23']);
      assert.ok(existsSync(s.worktree), JSON.stringify(result));
      assertWorktreeNotRemoved(s);
      assert.ok(result.out.includes(`sweep #23 merged-pr: held: ${s.worktree}: no test receipts in the published record; clears when its published record carries the test receipts`), JSON.stringify(result));
      assert.equal(result.exitCode, 4, JSON.stringify(result));
      assert.deepEqual(s.unexpected, []);
    });
  }
  await t.test('#1286 review: explicit scratch in a merged checkout keeps its worklog with no run-log receipt', async (t) => {
    const s = scenario(t);
    derivedProof(s, [listedPr({ body: '## Verification\n\nChecks ran.\n' })]);
    const worklog = join(s.worktree, '.claude', 'worklog');
    const receipt = join(worklog, 'local-check.log');
    mkdirSync(worklog, { recursive: true });
    writeFileSync(receipt, RECEIPT);
    s.state.status = '!! .claude/worklog/\0';

    const result = await s.cleanup(['23', '--scratch', worklog]);

    assert.ok(existsSync(receipt), JSON.stringify(result));
    assert.equal(readFileSync(receipt, 'utf8'), RECEIPT);
    assertWorktreeNotRemoved(s);
    assert.equal(result.exitCode, 4, JSON.stringify(result));
    assert.ok(result.out.some((line) => line.includes(`retained scratch ${worklog}:`) && line.includes('receipt')), JSON.stringify(result));
    assert.deepEqual(s.unexpected, []);
  });
});

test('ANTI-REGRESSION: sweep: a direct push whose message has a Pushed checks line but no run-log receipt keeps the worktree', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  const s = scenario(t);
  s.state.card = { state: 'CLOSED', stateReason: 'COMPLETED' };
  s.state.prs = [];
  s.state.headAncestor = reply(0);
  s.state.message = reply(0, `Deliver the job\n\nPushed checks: ${PUSHED_CHECKS}\n\nCloses #23\n`);
  const result = await s.cleanup(['23']);
  assert.ok(existsSync(s.worktree), JSON.stringify(result));
  assertWorktreeNotRemoved(s);
  assert.ok(result.out.includes(`sweep #23 direct: held: ${s.worktree}: no test receipts in the published record; clears when its published record carries the test receipts`), JSON.stringify(result));
  assert.equal(result.exitCode, 4, JSON.stringify(result));
  assert.deepEqual(s.unexpected, []);
});

test('ANTI-REGRESSION: sweep: a commit made after the merge classes the job unmerged, removes nothing and prints one keep-or-drop line', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  const s = scenario(t);
  derivedProof(s);
  s.state.head = () => AFTER;
  s.state.branchTip = AFTER;
  const result = await s.cleanup(['23']);
  assert.ok(existsSync(s.worktree), JSON.stringify(result));
  assertWorktreeNotRemoved(s);
  const held = sweepLines(result.out, 'unmerged');
  assert.equal(held.length, 1, JSON.stringify(result));
  const [line] = held;
  const keep = `; keep: git -C ${s.worktree} branch -m job/23 kept/23 | drop: `;
  assert.ok(line.startsWith('sweep #23 unmerged: held: ') && line.includes(keep), line);
  const [identities, drop] = line.slice('sweep #23 unmerged: held: '.length).split(keep);
  assert.ok(identities.includes(`branch job/23 at ${AFTER}`) && identities.includes(`worktree ${s.worktree} at ${AFTER}`), line);
  assert.ok(drop.startsWith(`git worktree remove ${s.worktree}`) && drop.endsWith('git branch -D job/23'), line);
  assert.deepEqual(s.unexpected, []);

  await t.test('#1286 review: the keep-or-drop line preserves single path operands containing spaces and apostrophes', async (t) => {
    const s = emptyScenario(t, "Home's checkout");
    const [alpha] = homeClones(s, ['alpha'], ["Main's checkout"]);
    const detached = join(s.mainDir, 'worktrees', 'alpha', 'job-31');
    mkdirSync(detached, { recursive: true });
    alpha.records.push({ path: detached, head: AFTER });
    alpha.jobs = { 31: { prs: [] } };
    const quotedRoot = `'${s.root}/clones/Main'\\''s checkout'`;
    const quotedWorktree = `'${s.root}/Home'\\''s checkout/worktrees/alpha/job-31'`;

    const result = await s.cleanup(['--sweep']);

    assert.equal(result.exitCode, 4, JSON.stringify(result));
    assert.ok(existsSync(detached));
    assert.deepEqual(worktreeRemovals(s), []);
    assert.deepEqual(s.unexpected, []);
    assert.deepEqual(sweepItems(result.out), [
      `sweep #31 unmerged: held: worktree ${detached} at ${AFTER}; keep: git -C ${quotedWorktree} switch -c kept/31 | ` +
        `drop: git -C ${quotedRoot} worktree remove ${quotedWorktree}`,
    ], JSON.stringify(result));
  });
});

test('ANTI-REGRESSION: sweep: two merged pull requests, a cross-repository one, or one whose link names another repository class the job unknown and keep everything', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  for (const [name, configure] of /** @type {Array<[string, (s: Scenario) => void]>} */ ([
    ['two merged pull requests', (s) => { s.state.prs = [listedPr(), listedPr({ number: 43, url: 'https://github.com/example/workflow/pull/43' })]; }],
    ['cross repository', (s) => { s.state.prs = [listedPr({ isCrossRepository: true })]; }],
    ['foreign link', (s) => { s.state.prs = [listedPr({ url: 'https://github.com/other/repo/pull/42' })]; }],
    ['wrong origin', (s) => {
      s.state.origin = reply(0, 'https://github.com/other/workflow.git\n');
      s.state.repository = 'other/workflow';
    }],
  ])) {
    await t.test(name, async (t) => {
      const s = scenario(t);
      derivedProof(s);
      configure(s);
      const result = await s.cleanup(['23']);
      assert.equal(sweepLines(result.out, 'unknown').length, 1, JSON.stringify(result));
      assert.ok(existsSync(s.worktree), JSON.stringify(result));
      assertWorktreeNotRemoved(s);
      assert.deepEqual(s.unexpected, []);
    });
  }
});

test('ANTI-REGRESSION: sweep: a worktree or branch that changed after the inventory keeps every target, its containers and run folders untouched', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  for (const [name, change] of /** @type {Array<[string, (s: Scenario) => void]>} */ ([
    ['worktree HEAD moved', (s) => { s.state.head = () => AFTER; }],
    ['branch tip moved', (s) => { s.state.branchTip = AFTER; }],
  ])) {
    await t.test(name, async (t) => {
      const s = runFolderScenario(t);
      derivedProof(s);
      // A replacement at the same path: its running container and its run folder's process.
      present(s.state.docker).containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(join(s.worktree, 'site'))] })];
      const own = s.runFolder(s.worktree, 'a1b2c3');
      s.carry('4242', `TMPDIR=${own}`);
      s.state.onPrList = () => change(s);
      const { lines } = await s.sweep();
      assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], [], lines.join('\n'));
      assert.deepEqual(present(s.state.docker).containers.map(({ Id }) => Id), [ID_A]);
      assert.deepEqual(s.kills, []);
      assert.ok(existsSync(own), lines.join('\n'));
      assert.ok(existsSync(s.worktree), lines.join('\n'));
      assertWorktreeNotRemoved(s);
      assert.ok(lines.some((line) => line.includes('changed since the sweep read it')), lines.join('\n'));
      assert.deepEqual(s.unexpected, []);
    });
  }
});

test('ANTI-REGRESSION: sweep: an open card\'s job is untouched and counted open, even while its pull request read fails', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  const s = runFolderScenario(t);
  s.state.card = { state: 'OPEN', stateReason: null };
  s.state.prs = [];
  s.state.prList = reply(1, '', 'HTTP 502: Bad Gateway\n');
  // Its tip and HEAD are in fetched main, so without the card read the job would read as finished.
  s.state.headAncestor = reply(0);
  const own = s.runFolder(s.worktree, 'a1b2c3');
  s.carry('4242', `TMPDIR=${own}`);
  const { lines, exitCode } = await s.sweep();
  assert.ok(existsSync(s.worktree), lines.join('\n'));
  assertWorktreeNotRemoved(s);
  assert.ok(existsSync(own), lines.join('\n'));
  assert.deepEqual(s.kills, []);
  assert.equal(sweepLines(lines, 'open').length, 1, lines.join('\n'));
  assert.ok(sweepLines(lines, 'open')[0].startsWith('sweep #23 open: untouched'), lines.join('\n'));
  assert.ok(lines.some((line) => line.startsWith('cleanup sweep: 1 job(s): 1 open, 0 merged-pr, 0 direct, 0 nothing-own, 0 unmerged, 0 unknown;')), lines.join('\n'));
  assert.ok(lines.includes('cleanup sweep: complete, 0 finished jobs left'), lines.join('\n'));
  assert.equal(exitCode, 0);
  assert.deepEqual(s.unexpected, []);
});

test('ANTI-REGRESSION: sweep: a closed card with no commits of its own and only ignored entries is removed without --force', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  const s = scenario(t);
  s.state.card = { state: 'CLOSED', stateReason: 'COMPLETED' };
  s.state.prs = [];
  // Tip and HEAD are in fetched main; the worktree holds only a populated ignored directory.
  s.state.headAncestor = reply(0);
  const ignored = placeFile(join(s.worktree, 'node_modules', 'pkg', 'index.js'));
  s.state.status = '!! node_modules/\0';
  const result = await s.cleanup(['23']);
  assert.equal(existsSync(s.worktree), false, JSON.stringify(result));
  assert.equal(existsSync(ignored), false, JSON.stringify(result));
  assert.deepEqual(worktreeRemovals(s), [['git', 'worktree', 'remove', s.worktree]]);
  assert.equal(s.state.branch, false, JSON.stringify(result));
  assert.deepEqual(s.calls.filter((call) => call.includes('--force')), []);
  const removed = sweepLines(result.out, 'nothing-own');
  assert.equal(removed.length, 1, JSON.stringify(result));
  assert.ok(removed[0].startsWith('sweep #23 nothing-own: removed'), JSON.stringify(result));
  assert.ok(result.out.includes('cleanup sweep: complete, 0 finished jobs left'), JSON.stringify(result));
  assert.equal(result.exitCode, 0);
  assert.deepEqual(result.err, []);
  assert.deepEqual(s.unexpected, []);
});

test('ANTI-REGRESSION: unsafe ignored-link observations retain the worktree',{ skip: SKIP_POSIX }, async (t) => {
  for (const name of ['absent', 'dangling', 'looping', 'inside target', 'symlink parent', 'unresolvable other checkout']) {
    await t.test(name, async (t) => {
      const s = scenario(t);
      const sentinel = placeFile(join(s.root, 'outside', 'sentinel'));
      let path = 'link';
      let reason;
      if (name === 'absent') reason = 'could not be read: ENOENT';
      else if (name === 'dangling') {
        symlinkSync(join(s.root, 'missing'), join(s.worktree, path));
        reason = 'could not resolve its target: ENOENT';
      } else if (name === 'looping') {
        symlinkSync('link', join(s.worktree, path));
        reason = 'could not resolve its target: ELOOP';
      } else if (name === 'inside target') {
        const inside = placeFile(join(s.worktree, 'inside'));
        symlinkSync(inside, join(s.worktree, path));
        reason = 'points inside its worktree';
      } else if (name === 'symlink parent') {
        symlinkSync(dirname(sentinel), join(s.worktree, 'alias'), 'dir');
        path = 'alias/link';
        symlinkSync(sentinel, join(s.worktree, path));
        reason = 'has a symbolic-link parent';
      } else {
        const other = join(s.root, 'other-checkout');
        symlinkSync('other-checkout', other, 'dir');
        s.state.records.push({ path: other });
        symlinkSync(sentinel, join(s.worktree, path));
        reason = `could not resolve another linked worktree ${other}: ELOOP`;
      }
      s.state.status = `!! ${path}\0`;
      assertWorktreeRetained(s, await s.cleanup(), `ignored entry ${path}: ${reason}`);
      assertWorktreeNotRemoved(s);
      assert.equal(readFileSync(sentinel, 'utf8'), 'scratch\n');
      if (name === 'inside target') assert.equal(readFileSync(join(s.worktree, 'inside'), 'utf8'), 'scratch\n');
    });
  }
});

test('ANTI-REGRESSION: changed ignored links retain the worktree', { skip: SKIP_POSIX }, async (t) => {
  for (const name of ['replaced leaf', 'retargeted intermediate alias']) {
    await t.test(name, async (t) => {
      const s = scenario(t);
      const first = placeFile(join(s.root, 'first', 'sentinel'));
      const second = placeFile(join(s.root, 'second', 'sentinel'));
      const alias = join(s.root, 'alias');
      const link = join(s.worktree, 'link');
      symlinkSync(dirname(first), alias, 'dir');
      symlinkSync(join(alias, 'sentinel'), link);
      s.state.status = '!! link\0';
      s.state.onIndex = () => {
        if (name === 'replaced leaf') {
          rmSync(link);
          writeFileSync(link, 'replacement\n');
        } else {
          rmSync(alias);
          symlinkSync(dirname(second), alias, 'dir');
        }
      };
      assertWorktreeRetained(s, await s.cleanup(), 'ignored link link: changed during the checks');
      assertWorktreeNotRemoved(s);
      assert.equal(readFileSync(first, 'utf8'), 'scratch\n');
      assert.equal(readFileSync(second, 'utf8'), 'scratch\n');
      if (name === 'replaced leaf') assert.equal(readFileSync(link, 'utf8'), 'replacement\n');
      else assert.equal(lstatSync(link).isSymbolicLink(), true);
    });
  }
});

test('ANTI-REGRESSION: an ignored real directory holding no file does not hold the worktree', { skip: SKIP_POSIX }, async (t) => {
  for (const [name, directory] of /** @type {Array<[string, string[]]>} */ ([['empty', ['.claude', 'worklog']], ['only nested empty directories', ['.claude', 'worklog', 'deep', 'deeper']]])) {
    await t.test(name, async (t) => {
      const s = scenario(t);
      mkdirSync(join(s.worktree, ...directory), { recursive: true });
      s.state.status = '!! .claude/worklog/\0';
      assert.deepEqual(await s.cleanup(), {
        exitCode: 0, out: framed([...jobRemoved(s), 'closeout-cleanup: 2 removed, 0 retained']), err: [],
      });
      assert.equal(existsSync(s.worktree), false);
      assert.equal(s.state.branch, false);
      assert.deepEqual(s.unexpected, []);
    });
  }
});

test('ANTI-REGRESSION: a mount at or inside an ignored directory holding no file retains the worktree', { skip: SKIP_POSIX }, async (t) => {
  for (const [name, mounted, made, optional] of /** @type {Array<[string, string, string, string[]]>} */ ([
    ['mount at the row', '.claude/worklog', '.claude/worklog', []],
    ['mount on a nested directory', '.claude/worklog/deep', '.claude/worklog/deep', ['shared:1']],
    ['mount path containing a space', '.claude/worklog/has\\040space', '.claude/worklog/has space', ['shared:2', 'master:1']],
  ])) {
    await t.test(name, async (t) => {
      const s = scenario(t);
      mkdirSync(join(s.worktree, made), { recursive: true });
      s.state.status = '!! .claude/worklog/\0';
      s.state.mountinfo = mountinfo(ROOT_MOUNT, mountinfoLine(join(s.worktree, mounted), optional));
      assertWorktreeRetained(s, await s.cleanup(), `mount ${join(s.worktree, made)} is at or below it`);
      assertWorktreeNotRemoved(s);
      assert.equal(lstatSync(join(s.worktree, made)).isDirectory(), true);
    });
  }
  await t.test('mount appearing during the checks', async (t) => {
    const s = scenario(t);
    const worklog = join(s.worktree, '.claude', 'worklog');
    mkdirSync(worklog, { recursive: true });
    s.state.status = '!! .claude/worklog/\0';
    s.state.onIndex = () => {
      s.state.mountinfo = mountinfo(ROOT_MOUNT, mountinfoLine(worklog));
    };
    assertWorktreeRetained(s, await s.cleanup(), `mount ${worklog} is at or below it`);
    assertWorktreeNotRemoved(s);
    assert.equal(lstatSync(worklog).isDirectory(), true);
  });
});

test('ANTI-REGRESSION: an unreadable mount table retains an ignored directory holding no file', { skip: SKIP_POSIX }, async (t) => {
  for (const [name, table] of /** @type {Array<[string, Reply]>} */ ([
    ['cat exits nonzero', reply(1, '', 'cat: /proc/self/mountinfo: No such file or directory\n')],
    ['a line with no separator and too few fields', mountinfo(ROOT_MOUNT, '36 35 98:0 /mnt1 /mnt rw')],
  ])) {
    await t.test(name, async (t) => {
      const s = scenario(t);
      const worklog = join(s.worktree, '.claude', 'worklog');
      mkdirSync(worklog, { recursive: true });
      s.state.status = '!! .claude/worklog/\0';
      s.state.mountinfo = table;
      assertWorktreeRetained(s, await s.cleanup(), 'could not read the mount table');
      assertWorktreeNotRemoved(s);
      assert.equal(lstatSync(worklog).isDirectory(), true);
    });
  }
});

test('ANTI-REGRESSION: ordinary removal checks a clean worktree for mounts', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  await t.test('#1286 review: ordinary removal holds a clean worktree with a mounted directory', async (t) => {
    const s = scenario(t);
    const mount = join(s.worktree, 'mounted');
    const survivor = placeFile(join(mount, 'outside-checkout.txt'));
    s.state.mountinfo = mountinfo(ROOT_MOUNT, mountinfoLine(mount));

    const result = await s.cleanup();

    assert.deepEqual(worktreeRemovals(s), [], JSON.stringify(result));
    assert.equal(readFileSync(survivor, 'utf8'), 'scratch\n');
    assertWorktreeRetained(s, result, `mount ${mount} is at or below it`);
    assert.equal(s.state.branch, true);
  });
});

test('a refused worktree removal keeps the branch', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  s.state.removeRefusal = `fatal: '${s.worktree}' contains modified or untracked files, use --force to delete it\n`;
  assertWorktreeRetained(s, await s.cleanup(), `fatal: '${s.worktree}' contains modified or untracked files, use --force to delete it`);
  assert.ok(!s.calls.some(([name, verb]) => name === 'git' && verb === 'branch'));
});

// Job history is on where the main checkout's settings file says so, and the state root is a folder of the scenario. The
// caller's session variables are dropped, so no line carries a runtime or a session.
function jobHistory(s) {
  mkdirSync(join(s.mainDir, '.agents'));
  writeFileSync(join(s.mainDir, '.agents', 'factory-settings.json'), '{"version":1,"seats":{},"jobHistory":true}\n');
  const state = join(s.root, 'history-state');
  mkdirSync(state);
  /** @type {NodeJS.ProcessEnv} */
  const env = { ...process.env, XDG_STATE_HOME: state };
  delete env.CLAUDE_CODE_SESSION_ID;
  delete env.CODEX_THREAD_ID;
  const file = (issue) => join(state, 'fabraik', 'job-history', 'github.com', 'example', 'workflow', `${issue}.jsonl`);
  // The one closeout record of a card, without its clock. The repository is read from the origin the cleanup observed.
  const closeout = (issue) => {
    assert.ok(existsSync(file(issue)), `no history file at ${file(issue)}`);
    const { records, problems } = parseJobHistory(readFileSync(file(issue), 'utf8'));
    assert.deepEqual(problems, []);
    assert.equal(records.length, 1, JSON.stringify(records));
    const { at, repository, ...fields } = /** @type {Record<string, any>} */ (records[0]); // any because a parsed record's fields are read by name
    assert.equal(at.source, 'observed');
    assert.match(at.value, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    assert.deepEqual(repository, { value: 'example/workflow', source: 'observed' });
    return fields;
  };
  return { env, state, closeout };
}
const closeoutRecord = (issue) => ({ schema: 1, event: { value: 'closeout', source: 'observed' }, issue: { value: issue, source: 'declared' } });

test('a completed single-card cleanup records closeout', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  derivedProof(s);
  const h = jobHistory(s);
  const result = await s.cleanup(['23'], { env: h.env });
  assert.equal(result.exitCode, 0, JSON.stringify(result));
  assert.equal(existsSync(s.worktree), false, JSON.stringify(result));
  assert.equal(s.state.branch, false, JSON.stringify(result));
  assert.deepEqual(h.closeout(23), closeoutRecord(23));
});

test('a retained cleanup records nothing', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  s.state.removeRefusal = `fatal: '${s.worktree}' contains modified or untracked files, use --force to delete it\n`;
  const h = jobHistory(s);
  await s.cleanup(['23'], { env: h.env });
  assert.equal(existsSync(s.worktree), true);
  assert.equal(s.state.branch, true);
  assert.deepEqual(readdirSync(h.state), []);
});

test('a cleanup that removes the worktree but retains the branch records nothing', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  s.state.prs = [listedPr()];
  s.state.branchRefusal = "error: the branch 'job/23' is not fully merged.\nhint: If you are sure you want to delete it, run 'git branch -D job/23'\n";
  const h = jobHistory(s);
  const result = await s.cleanup(['23'], { env: h.env });
  assert.equal(result.exitCode, 4, JSON.stringify(result));
  assert.equal(existsSync(s.worktree), false);
  assert.equal(s.state.branch, true);
  assert.deepEqual(readdirSync(h.state), []);
});

test('a branch-only cleanup records nothing', { skip: SKIP_POSIX }, async (t) => { // existing behaviour
  const s = emptyScenario(t);
  derivedProof(s);
  const own = '7'.repeat(40);
  s.state.jobs = { 24: { tip: own, prs: [] } };
  s.state.commits = { [own]: { inMain: reply(0) } };
  const h = jobHistory(s);
  const result = await s.cleanup(['--sweep'], { env: h.env });
  const report = JSON.stringify(result);
  assert.equal(result.exitCode, 0, report);
  assert.equal(s.state.jobs[24].tip, null, report);
  assert.deepEqual(readdirSync(h.state), []);
});

test('a sweep records closeout for each removed card',{ skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  derivedProof(s);
  const own = '7'.repeat(40);
  const second = join(s.root, 'wt24');
  mkdirSync(second);
  s.state.records.push({ path: second, branch: 'refs/heads/job/24', head: own });
  s.state.jobs = { 24: { tip: own, prs: [] } };
  s.state.commits = { [own]: { inMain: reply(0) } };
  const h = jobHistory(s);
  const result = await s.cleanup(['--sweep'], { env: h.env });
  const report = JSON.stringify(result);
  assert.equal(result.exitCode, 0, report);
  assert.equal(existsSync(s.worktree), false, report);
  assert.equal(existsSync(second), false, report);
  assert.equal(s.state.branch, false, report);
  assert.equal(s.state.jobs[24].tip, null, report);
  assert.deepEqual(h.closeout(23), closeoutRecord(23));
  assert.deepEqual(h.closeout(24), closeoutRecord(24));
});

test('a refused branch delete is reported and never forced',{ skip: SKIP_POSIX }, async (t) => {
  // A merged pull request's branch is the one deleted with `branch -d`; a refusal that is not git's not-merged advice
  // stops it there.
  const s = scenario(t);
  s.state.prs = [listedPr()];
  s.state.branchRefusal = "error: the branch 'job/23' is not fully merged.\nhint: If you are sure you want to delete it, run 'git branch -D job/23'\n";
  assert.deepEqual(await s.cleanup(), {
    exitCode: 4,
    out: framed([`removed worktree ${s.worktree}`, "retained branch job/23: error: the branch 'job/23' is not fully merged.", 'closeout-cleanup: 1 removed, 1 retained'], { cls: 'merged-pr' }),
    err: [],
  });
  assert.deepEqual(s.calls.filter(([name, verb]) => name === 'git' && verb === 'branch'), [['git', 'branch', '-d', 'job/23']]);
  assert.deepEqual(s.unexpected, []);
});

test('ANTI-REGRESSION: merged PR cleanup authorizes the exact job branch', { skip: SKIP_POSIX }, async (t) => {
  // Released C-locale messages: git/git v2.42.0 and v2.43.0 builtin/branch.c;
  // v2.44.0 builtin/branch.c + advice.c; v2.50.1 advice.c.
  const releasedRefusals = [
    ['Git 2.42 two-line refusal', "error: The branch 'job/23' is not fully merged.\nIf you are sure you want to delete it, run 'git branch -D job/23'.\n"],
    ['Git 2.43 two-line refusal', "error: the branch 'job/23' is not fully merged.\nIf you are sure you want to delete it, run 'git branch -D job/23'\n"],
    ['Git 2.44 default advice', "error: the branch 'job/23' is not fully merged\nhint: If you are sure you want to delete it, run 'git branch -D job/23'\nhint: Disable this message with \"git config advice.forceDeleteBranch false\"\n"],
    ['modern default advice with config set', NOT_MERGED],
    ['modern advice explicitly enabled', "error: the branch 'job/23' is not fully merged\nhint: If you are sure you want to delete it, run 'git branch -D job/23'\n"],
    ['modern advice disabled', "error: the branch 'job/23' is not fully merged\n"],
  ];
  for (const [name, origin, absent, refusal = NOT_MERGED] of /** @type {Array<[string, string, boolean, string?]>} */ ([
    ['HTTPS origin', 'https://github.com/example/workflow.git', false],
    ['scp SSH origin', 'git@github.com:example/workflow.git', false],
    ['SSH URL origin', 'ssh://git@github.com/example/workflow', false],
    ['absent worktree', 'https://github.com/example/workflow', true],
    ...releasedRefusals.map(([name, refusal]) => [name, 'https://github.com/example/workflow.git', false, refusal]),
  ])) {
    await t.test(name, async (t) => {
      const s = scenario(t);
      s.state.prs = [listedPr()];
      s.state.origin = reply(0, `${origin}\n`);
      s.state.branchRefusal = refusal;
      if (absent) s.state.records.pop();
      const result = await s.cleanup(['23']);
      assert.equal(result.exitCode, 0, JSON.stringify(result));
      assert.equal(s.state.branch, false);
      assert.deepEqual(s.calls.filter(([name, command]) => name === 'git' && command === 'branch'), [
        ['git', 'branch', '-d', 'job/23'], ['git', 'branch', '-D', '--', 'job/23'],
      ]);
      assert.match(result.out.join('\n'), /verified merged PR exception/);
      assert.equal(inner(result.out).at(-1), `closeout-cleanup: ${absent ? 1 : 2} removed, 0 retained`);
      assert.deepEqual(s.unexpected, []);
    });
  }

  await t.test('#1286 review: ordinary merged pull request deletion preserves a replacement branch appearing after worktree removal', async (t) => {
    const s = scenario(t);
    s.state.prs = [listedPr()];
    // The new tip is fetched main itself, so ordinary Git deletion can succeed despite the change of tip.
    s.state.onWorktreeRemoved = () => { s.state.branchTip = MAIN; };
    const result = await s.cleanup(['23']);
    assert.equal(result.exitCode, 4, JSON.stringify(result));
    assert.equal(existsSync(s.worktree), false, JSON.stringify(result));
    assert.equal(s.state.branch, true, JSON.stringify(result));
    assert.equal(s.state.branchTip, MAIN);
    assert.ok(inner(result.out).some((line) => line.startsWith('retained branch job/23: ')), JSON.stringify(result));
    assert.deepEqual(s.calls.filter(([command, ...args]) => command === 'git' && args.includes('branch') &&
      (args.includes('-d') || args.includes('-D'))), []);
    assert.deepEqual(s.unexpected, []);
  });
});

test('ANTI-REGRESSION: merged PR cleanup rejects invalid proof', { skip: SKIP_POSIX }, async (t) => {
  const invalidUrls = [
    'http://github.com/example/workflow/pull/42', 'https://elsewhere.invalid/example/workflow/pull/42',
    'https://user@github.com/example/workflow/pull/42', 'https://user:secret@github.com/example/workflow/pull/42',
    'https://github.com:443/example/workflow/pull/42', `${PR_URL}?x=1`, `${PR_URL}#x`, `${PR_URL}/`,
    'https://github.com/example/workflow/pull/0', 'https://github.com/example/workflow/pull/042',
    'https://github.com/example/workflow/issues/42', 'https://github.com/example/../workflow/pull/42',
    'https://github.com/example/work%66low/pull/42', 'https://GITHUB.COM/example/workflow/pull/42',
  ];
  const metadata = /** @type {Array<[string, object, ((s: Scenario) => void)?]>} */ ([
    ['missing URL', { url: undefined }], ['foreign URL', { url: 'https://github.com/other/repo/pull/42' }],
    ...invalidUrls.map((url, index) => [`invalid provider URL ${index + 1}`, { url }]),
    ['open PR', { state: 'OPEN' }], ['cross repository', { isCrossRepository: true }],
    ['missing repository kind', { isCrossRepository: undefined }], ['wrong branch', { headRefName: 'job/24' }],
    ['wrong base', { baseRefName: 'develop' }], ['wrong head', { headRefOid: MAIN }, (s) => { s.state.headAncestor = reply(1); }],
    ['short head', { headRefOid: '1111111' }], ['nonstring head', { headRefOid: 111 }],
    ['missing merge commit', { mergeCommit: null }], ['short merge commit', { mergeCommit: { oid: '2222222' } }],
    ['nonstring merge commit', { mergeCommit: { oid: 222 } }], ['missing timestamp', { mergedAt: null }],
    ['unparseable timestamp', { mergedAt: 'not a date' }], ['invalid calendar timestamp', { mergedAt: '2026-02-30T10:00:00Z' }],
    ['nonstring state', { state: { MERGED: true } }], ['nonboolean repository kind', { isCrossRepository: 'false' }],
  ]).map(([name, change, outside = () => {}]) => [name, (s) => { s.state.prs = [listedPr(change)]; outside(s); }]);
  const cases = /** @type {Array<[string, (s: Scenario & { args: string[], sentinel: string }) => void, boolean?]>} */ ([
    // No merged pull request lists the branch and its HEAD is outside fetched main.
    ['no merged pull request', (s) => { s.state.prs = []; s.state.headAncestor = reply(1); }],
    ['wrong origin', (s) => { s.state.origin = reply(0, 'https://github.com/other/workflow.git\n'); s.state.repository = 'other/workflow'; }],
    ['unsupported origin', (s) => { s.state.origin = reply(0, 'file:///fixture/workflow\n'); }],
    ['blank origin', (s) => { s.state.origin = reply(0, '\n'); }],
    ['multiple origins', (s) => { s.state.origin = reply(0, 'https://github.com/example/workflow\nhttps://github.com/other/repo\n'); }],
    ['origin unavailable', (s) => { s.state.origin = reply(1); }],
    ['origin warning', (s) => { s.state.origin = reply(0, 'https://github.com/example/workflow\n', 'warning\n'); }],
    ['malformed JSON', (s) => { s.state.prList = reply(0, '{secret'); }],
    ['array metadata', (s) => { s.state.prList = reply(0, '[[]]'); }],
    ['null metadata', (s) => { s.state.prList = reply(0, 'null'); }],
    ['gh absent', (s) => { s.state.prList = { absent: true }; }],
    ['gh failure', (s) => { s.state.prList = reply(1, '', 'secret'); }],
    ['gh warning', (s) => { s.state.prList = reply(0, JSON.stringify([listedPr()]), 'secret'); }],
    ['missing main', (s) => { s.state.main = reply(1); }],
    ['malformed main', (s) => { s.state.main = reply(0, 'short\n'); }],
    ['nonancestor merge', (s) => { s.state.ancestor = reply(1); }],
    ['ancestry warning', (s) => { s.state.ancestor = reply(0, '', 'warning'); }],
    ['other deletion refusal', (s) => { s.state.branchRefusal = 'error: permission denied\n'; }],
    ['invented lowercase advice with final period', (s) => { s.state.branchRefusal = "error: the branch 'job/23' is not fully merged.\nIf you are sure you want to delete it, run 'git branch -D job/23'.\n"; }],
    ['invented period before hinted advice', (s) => { s.state.branchRefusal = "error: the branch 'job/23' is not fully merged.\nhint: If you are sure you want to delete it, run 'git branch -D job/23'\n"; }],
    ['extra deletion error', (s) => { s.state.branchRefusal = `${NOT_MERGED}error: another failure\n`; }],
    ['deletion output', (s) => { s.state.deletion = reply(1, 'unexpected', NOT_MERGED); }],
    ['initial tip mismatch', (s) => { s.state.tip = () => reply(0, `${MAIN}\n`); }],
    ['reread tip mismatch', (s) => { let reads = 0; s.state.tip = () => reply(0, `${++reads === 1 ? HEAD : MAIN}\n`); }],
    ['occupied branch', (s) => { s.state.onPrList = () => { s.state.records.push({ path: s.root, branch: 'refs/heads/job/23' }); }; }],
    ['unreadable occupancy', (s) => { s.state.onPrList = () => { s.state.worktreeList = reply(0, 'unreadable'); }; }],
    ['Docker proof changed', (s) => { s.state.onPrList = () => { s.state.native.stat = reply(1); }; }],
    ['Docker failure', (s) => { s.state.metadata = reply(1); }],
    ['process retention', (s) => { s.state.processes.push({ pid: 999, ppid: 1, args: `server ${s.worktree}` }); }],
    ['scratch retention', (s) => { s.args.push('--scratch', s.sentinel); s.state.processes.push({ pid: 999, ppid: 1, args: `tail ${s.sentinel}` }); }],
    ['worktree retention', (s) => { s.state.removeRefusal = 'error: worktree is locked\n'; }],
    ['failed force', (s) => { s.state.force = reply(1); }, true],
    ['absence readback fails', (s) => { s.state.force = reply(0); }, true],
    ...metadata,
  ]);
  for (const [name, configure, force = false] of cases) {
    await t.test(name, async (t) => {
      const base = scenario(t);
      const s = Object.assign(base, { args: ['23'], sentinel: placeFile(join(base.root, 'sentinel')) });
      s.state.prs = [listedPr()];
      s.state.branchRefusal = NOT_MERGED;
      configure(s);
      const result = await s.cleanup(s.args);
      assert.equal(result.exitCode, 4, JSON.stringify(result));
      assert.match(result.out.join('\n'), /retained branch job\/23: \S/);
      assert.doesNotMatch(result.out.join('\n'), /secret/);
      assert.equal(s.calls.filter((call) => call.join(' ') === 'git branch -D -- job/23').length, force ? 1 : 0);
      assert.equal(s.state.branch, true);
      assert.equal(readFileSync(s.sentinel, 'utf8'), 'scratch\n');
      assert.deepEqual(s.unexpected, []);
    });
  }
});

const onlyStepOne = [['git', 'worktree', 'list', '--porcelain', '-z'], ['git', 'rev-parse', '--verify', '--quiet', 'refs/heads/job/23']];

test('a working directory inside the worktree retains it and the branch but removes its containers', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  present(s.state.docker).containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(s.worktree)] })];
  assert.deepEqual(await s.cleanup(['23'], { cwd: join(s.worktree, 'scripts') }), {
    exitCode: 4,
    out: framed([
      'removed container aaaaaaaaaaaa',
      `retained worktree ${s.worktree}: the command runs inside it`,
      'retained branch job/23: its worktree is retained',
      'closeout-cleanup: 1 removed, 2 retained',
    ]),
    err: [],
  });
  assert.deepEqual(present(s.state.docker).containers, []);
  assert.ok(existsSync(s.worktree));
  assert.deepEqual(s.unexpected, []);
});

test("the job worktree's own copy of the command retains everything with no docker call", { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  present(s.state.docker).containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(s.worktree)] })];
  const reason = "this is the job worktree's copy of the command; run the verifier checkout's copy";
  assert.deepEqual(await s.cleanup(['23'], { scriptPath: join(s.worktree, 'scripts', 'closeout-cleanup.mjs') }), {
    exitCode: 4,
    out: framed([`retained worktree ${s.worktree}: ${reason}`, `retained branch job/23: ${reason}`, 'closeout-cleanup: 0 removed, 2 retained'], { cls: 'unknown', held: reason }),
    err: [],
  });
  assert.deepEqual(s.calls, onlyStepOne);
});

test('the job branch checked out in the main worktree retains everything', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  s.state.records = [{ path: s.mainDir, branch: 'refs/heads/job/23' }];
  assert.deepEqual(await s.cleanup(), {
    exitCode: 4,
    out: framed([`retained branch job/23: job/23 is checked out in the main worktree ${s.mainDir}`, 'closeout-cleanup: 0 removed, 1 retained'],
      { cls: 'unknown', held: `job/23 is checked out in the main worktree ${s.mainDir}` }),
    err: [],
  });
  assert.deepEqual(s.calls, onlyStepOne);
});

test('a prunable worktree record retains the worktree', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  s.state.records[1].prunable = true;
  rmSync(s.worktree, { recursive: true });
  assert.deepEqual(await s.cleanup(), {
    exitCode: 4,
    out: framed([
      `retained worktree ${s.worktree}: run \`git worktree prune\`, then this command again`,
      'retained branch job/23: its worktree is retained',
      'closeout-cleanup: 0 removed, 2 retained',
    ]),
    err: [],
  });
  assert.deepEqual(s.unexpected, []);
});

test('on Windows every target is retained with no docker, lsof or ps call', async (t) => {
  const s = scenario(t);
  const reason = 'no in-use check on this platform';
  assert.deepEqual(await s.cleanup(['23'], { platform: 'win32' }), {
    exitCode: 4,
    out: framed([`retained worktree ${s.worktree}: ${reason}`, `retained branch job/23: ${reason}`, 'closeout-cleanup: 0 removed, 2 retained'], { cls: 'unknown', held: reason }),
    err: [],
  });
  assert.deepEqual(s.calls, onlyStepOne);
});

test('malformed docker inspect output retains the worktree', { skip: SKIP_POSIX }, async (t) => {
  const malformed = (s) => [
    reply(0, 'not json\n'),
    reply(0, '[]\n'),
    reply(0, `${JSON.stringify({ Id: ID_C })}\n`),
    reply(0, ''),
    reply(1, '', `Error response from daemon: No such container: ${ID_C}\n`),
    reply(1, `${JSON.stringify(present(s.state.docker).containers[0])}\n`, 'Error: something else\n'),
  ];
  for (let index = 0; index < 6; index += 1) {
    const s = scenario(t);
    const docker = present(s.state.docker);
    docker.containers = [containerRecord(ID_A, { mounts: [bindMount(s.mainDir)] })];
    docker.inspect = malformed(s)[index];
    const { exitCode, out } = await s.cleanup();
    assert.equal(exitCode, 4, `case ${index}`);
    assert.match(inner(out)[0], new RegExp(`^retained worktree ${s.worktree}: docker failed: `), `case ${index}`);
    assert.deepEqual(inner(out).slice(1), ['retained branch job/23: its worktree is retained', 'closeout-cleanup: 0 removed, 2 retained']);
    assert.ok(existsSync(s.worktree), `case ${index}`);
    assert.deepEqual(s.unexpected, []);
  }
});

// A file at the path, its directories made.
function placeFile(path) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, 'scratch\n');
  return path;
}

const jobRemoved = (s) => [`removed worktree ${s.worktree}`, 'removed branch job/23'];

// The one scratch target is retained for the reason and survives, while the worktree and the branch are removed.
function assertScratchRetained(s, result, target, reason) {
  assert.deepEqual(result, {
    exitCode: 4,
    out: framed([`retained scratch ${target}: ${reason}`, ...jobRemoved(s), 'closeout-cleanup: 2 removed, 1 retained']),
    err: [],
  });
  assert.ok(existsSync(target));
  assert.deepEqual(s.unexpected, []);
}

test('an absent scratch target is reported absent', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const target = join(s.root, 'scratch', 'gone.md');
  assert.deepEqual(await s.cleanup(['23', '--scratch', target]), {
    exitCode: 0,
    out: framed([`absent scratch ${target}`, ...jobRemoved(s), 'closeout-cleanup: 2 removed, 0 retained']),
    err: [],
  });
  assert.deepEqual(s.unexpected, []);
});

test('a scratch file, directory and symlink are removed and the symlink target survives', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const file = placeFile(join(s.root, 'scratch', 'notes.md'));
  const directory = dirname(placeFile(join(s.root, 'scratch', 'report', 'page.md')));
  const kept = dirname(placeFile(join(s.root, 'kept', 'data.txt')));
  const link = join(s.root, 'scratch', 'link');
  symlinkSync(kept, link);
  assert.deepEqual(await s.cleanup(['23', '--scratch', file, '--scratch', directory, '--scratch', link]), {
    exitCode: 0,
    out: framed([
      `removed scratch ${file}`, `removed scratch ${directory}`, `removed scratch ${link}`, ...jobRemoved(s),
      'closeout-cleanup: 5 removed, 0 retained',
    ]),
    err: [],
  });
  assert.deepEqual([file, directory, link].map((path) => lstatSync(path, { throwIfNoEntry: false })), [undefined, undefined, undefined]);
  assert.ok(existsSync(join(kept, 'data.txt')));
  assert.deepEqual(s.unexpected, []);
});

test('a scratch target below a symlink loop is retained', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  symlinkSync('loop', join(s.root, 'loop'));
  const target = join(s.root, 'loop', 'notes.md');
  assert.deepEqual(await s.cleanup(['23', '--scratch', target]), {
    exitCode: 4,
    out: framed([`retained scratch ${target}: could not be read: ELOOP`, ...jobRemoved(s), 'closeout-cleanup: 2 removed, 1 retained']),
    err: [],
  });
  assert.deepEqual(s.unexpected, []);
});

test('a scratch target at or above the home or the working directory is retained', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const home = join(s.root, 'home');
  const work = join(s.root, 'scratch', 'work');
  mkdirSync(home);
  mkdirSync(join(work, 'sub'), { recursive: true });
  assert.deepEqual(await s.cleanup(['23', '--scratch', home, '--scratch', work], { home, cwd: join(work, 'sub') }), {
    exitCode: 4,
    out: framed([
      `retained scratch ${home}: holds the home directory`, `retained scratch ${work}: holds the working directory`,
      ...jobRemoved(s), 'closeout-cleanup: 2 removed, 2 retained',
    ]),
    err: [],
  });
  assert.ok(existsSync(home) && existsSync(work));
  assert.deepEqual(s.unexpected, []);
});

test('a scratch target holding a registered worktree is retained', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const other = join(s.root, 'other');
  mkdirSync(join(other, 'wt2'), { recursive: true });
  s.state.records.push({ path: join(other, 'wt2'), branch: 'refs/heads/job/24' });
  assertScratchRetained(s, await s.cleanup(['23', '--scratch', other]), other, `holds the registered worktree ${join(other, 'wt2')}`);
});

test('a scratch target holding a tracked file is retained', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const target = placeFile(join(s.mainDir, 'build', 'out.txt'));
  s.state.tracked[s.mainDir] = ['build/out.txt'];
  assertScratchRetained(s, await s.cleanup(['23', '--scratch', target]), target, 'holds tracked files');
  assert.deepEqual(
    s.calls.filter(([name, first]) => name === 'git' && first === '--literal-pathspecs'),
    [['git', '--literal-pathspecs', '-C', s.mainDir, 'ls-files', '-z', '--', 'build/out.txt']],
  );
});

test('outside scratch is retained by a container bound at, below or above it, or naming it in a label or working directory', { skip: SKIP_POSIX }, async (t) => {
  const cases = /** @type {Array<[(target: string) => ContainerFixture, string]>} */ ([
    [(target) => containerRecord(ID_A, { running: true, mounts: [bindMount(target)] }), 'binds it'],
    [(target) => containerRecord(ID_A, { running: true, binds: [`${join(target, 'site')}:/site:ro`] }), 'binds it'],
    [(target) => containerRecord(ID_A, { running: true, hostMounts: [bindMount(dirname(target))] }), 'binds it'],
    [(target) => ({ ...containerRecord(ID_A, { running: true }), Config: { Labels: { 'proof.output': target }, WorkingDir: '' } }), 'names it'],
    [(target) => ({ ...containerRecord(ID_A, { running: true }), Config: { Labels: {}, WorkingDir: `${target}/run` } }), 'names it'],
  ]);
  for (const [record, reason] of cases) {
    const s = scenario(t);
    const target = dirname(placeFile(join(s.root, 'scratch', 'out', 'log.txt')));
    present(s.state.docker).containers = [record(target)];
    assertScratchRetained(s, await s.cleanup(['23', '--scratch', target]), target, `container aaaaaaaaaaaa ${reason}`);
    assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
  }
});

// A container of the given State bound at the scratch target's own folder; Running follows Status as docker prints it.
const stateRecord = (target, Status) => ({
  ...containerRecord(ID_A, { mounts: [bindMount(target)] }), State: { Status, Running: Status === 'running' },
});

test('a stopped container binding the shared folder of a scratch target holds nothing and the scratch is removed', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  for (const status of ['created', 'exited', 'dead']) {
    const s = scenario(t);
    const target = dirname(placeFile(join(s.root, 'scratch', 'out', 'log.txt')));
    present(s.state.docker).containers = [stateRecord(dirname(target), status)];
    assert.deepEqual(await s.cleanup(['23', '--scratch', target]), {
      exitCode: 0,
      out: framed([`removed scratch ${target}`, ...jobRemoved(s), 'closeout-cleanup: 3 removed, 0 retained']),
      err: [],
    }, status);
    assert.equal(existsSync(target), false, status);
    assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], [], status);
    assert.deepEqual(s.unexpected, [], status);
  }
});

test('a stopped container whose bind source cannot be resolved holds no scratch target', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  const s = scenario(t);
  const target = placeFile(join(s.root, 'scratch', 'out', 'log.txt'));
  symlinkSync('loop', join(s.root, 'loop'));
  present(s.state.docker).containers = [containerRecord(ID_A, { mounts: [bindMount(join(s.root, 'loop', 'x'))] })];
  const result = await s.cleanup(['23', '--scratch', target]);
  assert.ok(inner(result.out).includes(`removed scratch ${target}`), JSON.stringify(result));
  assert.equal(existsSync(target), false);
  assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
  assert.deepEqual(s.unexpected, []);
});

test('a running, paused or restarting container binding a scratch target retains it naming the container', { skip: SKIP_POSIX }, async (t) => { // existing behaviour
  for (const status of ['running', 'paused', 'restarting']) {
    const s = scenario(t);
    const target = dirname(placeFile(join(s.root, 'scratch', 'out', 'log.txt')));
    present(s.state.docker).containers = [stateRecord(dirname(target), status)];
    assertScratchRetained(s, await s.cleanup(['23', '--scratch', target]), target, 'container aaaaaaaaaaaa binds it');
    assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], [], status);
  }
});

test('an unreadable container state leaves a bound scratch target unverifiable', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  const states = /** @type {Array<ContainerFixture['State']>} */ ([{}, { Status: /** @type {string} */ (/** @type {unknown} */ (3)) }, { Status: 'removing', Running: false }, { Status: 'unknown', Running: false }]);
  for (const state of states) {
    const s = scenario(t);
    const target = dirname(placeFile(join(s.root, 'scratch', 'out', 'log.txt')));
    present(s.state.docker).containers = [{ ...stateRecord(dirname(target), 'exited'), State: state }];
    const { exitCode, out } = await s.cleanup(['--check', target]);
    assert.equal(exitCode, 4, JSON.stringify(state));
    assert.match(out[0], new RegExp(`^unverifiable path ${target}: `), JSON.stringify(state));
    assert.equal(out[1], SUMMARY(0, 0, 0, 1), JSON.stringify(state));
    assert.ok(existsSync(target));
    assertNothingChanged(s);
  }
});

// new behaviour
test('a stopped container binding a scratch target that runs again before the removal retains it naming the container', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const target = dirname(placeFile(join(s.root, 'scratch', 'out', 'log.txt')));
  const docker = present(s.state.docker);
  docker.containers = [stateRecord(dirname(target), 'exited')];
  // The first full inspect reads it exited; it is running by the time the removal reads its state again.
  s.state.onDocker = (args) => {
    if (args[0] === 'inspect' && args[4] === '{{json .}}') docker.containers[0].State = { Status: 'running', Running: true };
  };
  assertScratchRetained(s, await s.cleanup(['23', '--scratch', target]), target, 'container aaaaaaaaaaaa binds it');
  assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
});

// existing behaviour: guards the review-round-2 repair that reads a stopped container's state again before the removal (T3)
test('a stopped container binding a scratch target whose state cannot be read at the removal retains it as unreadable', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const target = dirname(placeFile(join(s.root, 'scratch', 'out', 'log.txt')));
  const docker = present(s.state.docker);
  docker.containers = [stateRecord(dirname(target), 'exited')];
  // The first full inspect reads it exited; its state has no status by the time the removal reads it again.
  s.state.onDocker = (args) => {
    if (args[0] === 'inspect' && args[4] === '{{json .}}') docker.containers[0].State = {};
  };
  assertScratchRetained(s, await s.cleanup(['23', '--scratch', target]), target, 'container aaaaaaaaaaaa has a state that could not be read');
  assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
});

// existing behaviour: guards the review-round-2 repair that reads a stopped container's state again before the removal (T4)
test('a stopped container that is gone by the removal holds nothing and the scratch target is removed', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const target = dirname(placeFile(join(s.root, 'scratch', 'out', 'log.txt')));
  const docker = present(s.state.docker);
  docker.containers = [stateRecord(dirname(target), 'exited')];
  // The first full inspect reads it exited; docker reports "No such container" for it when the removal reads it again.
  s.state.onDocker = (args) => {
    if (args[0] === 'inspect' && args[4] === '{{json .}}') docker.containers = [];
  };
  assert.deepEqual(await s.cleanup(['23', '--scratch', target]), {
    exitCode: 0,
    out: framed([`removed scratch ${target}`, ...jobRemoved(s), 'closeout-cleanup: 3 removed, 0 retained']),
    err: [],
  });
  assert.equal(existsSync(target), false);
  assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
  assert.deepEqual(s.unexpected, []);
});

// The first full inspect reads the containers as the fixture placed them; the first is running by the time the removal
// reads its state again.
const runsAgainAfterSnapshot = (s) => {
  s.state.onDocker = (args) => {
    if (args[0] === 'inspect' && args[4] === '{{json .}}') present(s.state.docker).containers[0].State = { Status: 'running', Running: true };
  };
};

// new behaviour
test('a stopped container bound above the worktree that runs again before the removal retains it, ordinary and forced', { skip: SKIP_POSIX }, async (t) => {
  for (const [name, prepare, args, cls] of /** @type {Array<[string, (s: Scenario) => void, string[], string]>} */ ([
    ['ordinary removal', () => {}, ['23'], 'nothing-own'],
    ['forced removal of a merged job', (s) => { placeJobFiles(s); mergedProof(s); }, ['23'], 'merged-pr'],
  ])) {
    await t.test(name, async (t) => {
      const s = scenario(t);
      prepare(s);
      present(s.state.docker).containers = [containerRecord(ID_A, { mounts: [bindMount(s.root)] })];
      runsAgainAfterSnapshot(s);
      assertWorktreeRetained(s, await s.cleanup(args), 'container aaaaaaaaaaaa binds a parent folder of it', { cls });
      assertWorktreeNotRemoved(s);
      assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
    });
  }
});

// new behaviour
test('a stopped container with an unresolved bind source that runs again before the removal retains a scratch target', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const target = placeFile(join(s.root, 'scratch', 'out', 'log.txt'));
  symlinkSync('loop', join(s.root, 'loop'));
  present(s.state.docker).containers = [containerRecord(ID_A, { mounts: [bindMount(join(s.root, 'loop', 'x'))] })];
  runsAgainAfterSnapshot(s);
  const result = await s.cleanup(['23', '--scratch', target]);
  assert.equal(result.exitCode, 4, JSON.stringify(result));
  assert.ok(inner(result.out).includes(`retained scratch ${target}: container aaaaaaaaaaaa has a bind source that could not be resolved: ELOOP`), JSON.stringify(result));
  assert.ok(existsSync(target));
  assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
  assert.deepEqual(s.unexpected, []);
});

test('ANTI-REGRESSION: a running container bound above the worktree retains inside scratch', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const target = dirname(placeFile(join(s.worktree, '_site', 'page.md')));
  present(s.state.docker).containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(s.root)] })];
  assert.deepEqual(await s.cleanup(['23', '--scratch', target]), {
    exitCode: 4,
    out: framed([
      `retained scratch ${target}: container aaaaaaaaaaaa binds a parent folder of it`,
      `retained worktree ${s.worktree}: holds retained scratch ${target}`,
      'retained branch job/23: its worktree is retained',
      'closeout-cleanup: 0 removed, 3 retained',
    ]),
    err: [],
  });
  assert.ok(existsSync(target));
  assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
  assert.deepEqual(s.unexpected, []);
});

test('inside scratch is retained when a container bound in the worktree could not be removed', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const target = dirname(placeFile(join(s.worktree, '_site', 'page.md')));
  const refusal = 'Error response from daemon: removal of container aaaaaaaaaaaa is already in progress';
  const docker = present(s.state.docker);
  docker.containers = [containerRecord(ID_A, { mounts: [bindMount(join(s.worktree, 'data'))] })];
  docker.refuse = { rm: refusal };
  assert.deepEqual(await s.cleanup(['23', '--scratch', target]), {
    exitCode: 4,
    out: framed([
      `retained container aaaaaaaaaaaa: docker rm failed: ${refusal}`,
      `retained scratch ${target}: a container bound in the job worktree was not removed`,
      `retained worktree ${s.worktree}: container aaaaaaaaaaaa could not be removed`,
      'retained branch job/23: its worktree is retained',
      'closeout-cleanup: 0 removed, 4 retained',
    ]),
    err: [],
  });
  assert.ok(existsSync(target));
  assert.deepEqual(s.unexpected, []);
});

test('a process holding a file in the scratch target retains it', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const target = dirname(placeFile(join(s.root, 'scratch', 'out', 'log.txt')));
  present(s.state.lsof).open = [{ pid: 31337, command: 'tail', name: join(target, 'log.txt') }];
  assertScratchRetained(s, await s.cleanup(['23', '--scratch', target]), target, 'pid 31337 (tail) uses it');
});

test('an lsof row whose name lsof escaped still retains the scratch target', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const target = dirname(placeFile(join(s.root, 'résumé', 'report.log')));
  // lsof prints a name's non-ASCII bytes as \xNN escapes, so the name it prints differs from the path it matched.
  const lsof = present(s.state.lsof);
  lsof.l3Target = target;
  lsof.l3 = reply(0, `p4242\ncless\nf3\nn${s.root}/r\\xc3\\xa9sum\\xc3\\xa9/report.log\n`);
  assertScratchRetained(s, await s.cleanup(['23', '--scratch', target]), target, 'pid 4242 (less) uses it');
});

test('an lsof warning on the mount holding the scratch target retains it', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const target = dirname(placeFile(join(s.root, 'scratch', 'out', 'log.txt')));
  const mount = join(s.root, 'scratch');
  const lsof = present(s.state.lsof);
  lsof.l3Target = target;
  lsof.l3Stderr = `lsof: WARNING: can't stat() overlay file system ${mount}\n      Output information may be incomplete.\n`;
  assertScratchRetained(s, await s.cleanup(['23', '--scratch', target]), target, `lookup incomplete: lsof could not stat the file system at ${mount}`);
});

test('an lsof warning on a mount below the scratch directory retains it', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const target = dirname(placeFile(join(s.root, 'scratch', 'out', 'log.txt')));
  const mount = join(target, 'cache');
  mkdirSync(mount);
  const lsof = present(s.state.lsof);
  lsof.l3Target = target;
  lsof.l3Stderr = `lsof: WARNING: can't stat() fuse.sshfs file system ${mount}\n      Output information may be incomplete.\n`;
  assertScratchRetained(s, await s.cleanup(['23', '--scratch', target]), target, `lookup incomplete: lsof could not stat the file system at ${mount}`);
});

test('an lsof warning on an unrelated mount is ignored and the scratch target removed', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const target = dirname(placeFile(join(s.root, 'scratch', 'out', 'log.txt')));
  const lsof = present(s.state.lsof);
  lsof.l3Target = target;
  lsof.l3Stderr = LSOF_WARNINGS;
  assert.deepEqual(await s.cleanup(['23', '--scratch', target]), {
    exitCode: 0,
    out: framed([`removed scratch ${target}`, ...jobRemoved(s), 'closeout-cleanup: 3 removed, 0 retained']),
    err: [],
  });
  assert.equal(existsSync(target), false);
  assert.deepEqual(s.unexpected, []);
});

test('unrecognised lsof stderr retains the scratch target', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const target = placeFile(join(s.root, 'scratch', 'notes.md'));
  const lsof = present(s.state.lsof);
  lsof.l3Target = target;
  lsof.l3Stderr = `lsof: status error on ${target}: Permission denied\n`;
  assertScratchRetained(s, await s.cleanup(['23', '--scratch', target]), target, `lsof reported: lsof: status error on ${target}: Permission denied`);
});

test('an lsof field the command did not ask for retains the scratch target', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const target = placeFile(join(s.root, 'scratch', 'notes.md'));
  const lsof = present(s.state.lsof);
  lsof.l3Target = target;
  lsof.l3 = reply(0, `p4242\ncvim\nf3\ntREG\nn${target}\n`);
  assertScratchRetained(s, await s.cleanup(['23', '--scratch', target]), target, 'lsof printed a field it was not asked for');
});

test('a process outside the ancestor chain naming the scratch target retains it, an ancestor does not', { skip: SKIP_POSIX }, async (t) => {
  const ancestors = (target) => [
    { pid: 1, ppid: 0, args: '/sbin/init splash' },
    { pid: 4100, ppid: 1, args: `bash -c node scripts/closeout-cleanup.mjs 23 --scratch ${target}` },
    { pid: 4242, ppid: 4100, args: `node scripts/closeout-cleanup.mjs 23 --scratch ${target}` },
  ];
  const named = scenario(t);
  const target = placeFile(join(named.root, 'scratch', 'notes.md'));
  named.state.processes = [...ancestors(target), { pid: 5150, ppid: 1, args: `less ${target}` }];
  assertScratchRetained(named, await named.cleanup(['23', '--scratch', target], { pid: 4242 }), target, 'pid 5150 names it in its arguments');
  const own = scenario(t);
  const ownTarget = placeFile(join(own.root, 'scratch', 'notes.md'));
  own.state.processes = ancestors(ownTarget);
  assert.deepEqual(await own.cleanup(['23', '--scratch', ownTarget], { pid: 4242 }), {
    exitCode: 0,
    out: framed([`removed scratch ${ownTarget}`, ...jobRemoved(own), 'closeout-cleanup: 3 removed, 0 retained']),
    err: [],
  });
  assert.deepEqual(own.unexpected, []);
});

test('a ps run exiting non-zero with empty output retains the scratch target', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const target = placeFile(join(s.root, 'scratch', 'notes.md'));
  s.state.ps = reply(1);
  assert.deepEqual(await s.cleanup(['23', '--scratch', target]), {
    exitCode: 4,
    out: framed([
      `retained scratch ${target}: ps failed: exit status 1`,
      `retained worktree ${s.worktree}: ps failed: exit status 1`,
      'retained branch job/23: its worktree is retained',
      'closeout-cleanup: 0 removed, 3 retained',
    ]),
    err: [],
  });
  assert.ok(existsSync(target));
  assert.ok(existsSync(s.worktree));
  assertWorktreeNotRemoved(s);
  assert.deepEqual(s.unexpected, []);
});

test('a scratch target replaced during the checks is retained', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const target = placeFile(join(s.root, 'scratch', 'notes.md'));
  s.state.onPs = () => renameSync(placeFile(join(s.root, 'scratch', 'replacement.md')), target);
  assertScratchRetained(s, await s.cleanup(['23', '--scratch', target]), target, 'it changed during the checks');
});

test('a retained scratch file inside the worktree retains the worktree and its branch with no status read, removal or branch delete', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const target = placeFile(join(s.worktree, '_site', 'proof.log'));
  s.state.status = '!! _site/\0';
  present(s.state.lsof).open = [{ pid: 31337, command: 'tail', name: target }];
  assert.deepEqual(await s.cleanup(['23', '--scratch', target]), {
    exitCode: 4,
    out: framed([
      `retained scratch ${target}: pid 31337 (tail) uses it`,
      `retained worktree ${s.worktree}: holds retained scratch ${target}`,
      'retained branch job/23: its worktree is retained',
      'closeout-cleanup: 0 removed, 3 retained',
    ]),
    err: [],
  });
  assert.ok(existsSync(target));
  assert.deepEqual(s.calls.filter(([name, ...args]) => name === 'git' && ['status', 'remove', 'branch'].some((word) => args.includes(word))), []);
  assert.deepEqual(s.unexpected, []);
});

const CHECK_USAGE = 'usage: node scripts/closeout-cleanup.mjs --check <absolute path> [--check <absolute path>]...';
const SUMMARY = (unused, absent, inUse, unverifiable) =>
  `closeout-cleanup: ${unused} unused, ${absent} absent, ${inUse} in use, ${unverifiable} unverifiable`;

// A check run reads docker, lsof and ps alone: no git call, no container stopped or removed, no undeclared call.
function assertNothingChanged(s) {
  assert.deepEqual(s.calls.filter(([name]) => name === 'git'), []);
  assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
  assert.deepEqual(s.unexpected, []);
}

test('each invalid --check argument exits 2 with the check usage and no external call', async (t) => {
  const s = scenario(t);
  const invalid = [
    ['--check'], ['--check', 'relative/path'], ['--check', '/fixture/x/'], ['--check', '/fixture/../x'], ['--check', '/fixture/a\nb'],
    ['23', '--check', '/fixture'], ['--check', '/fixture', '23'], ['--check', '/fixture', '--scratch', '/fixture/x'],
    ['--check', '/fixture', '--outer-folder', '/fixture/x'],
    ['--check', '/fixture', '--record', '/fixture/x'], ['--check', '/fixture', '--retry'], ['--retry', '--check', '/fixture'],
  ];
  for (const args of invalid) {
    const { exitCode, out, err } = await s.cleanup(args);
    assert.equal(exitCode, 2, JSON.stringify(args));
    assert.deepEqual(out, [], JSON.stringify(args));
    assert.equal(err.at(-1), CHECK_USAGE, JSON.stringify(args));
  }
  assert.deepEqual(s.calls, []);
});

test('a checked path nothing uses is reported unused and left in place', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const target = placeFile(join(s.root, 'scratch', 'notes.md'));
  assert.deepEqual(await s.cleanup(['--check', target]), { exitCode: 0, out: [`unused path ${target}`, SUMMARY(1, 0, 0, 0)], err: [] });
  assert.ok(existsSync(target));
  assertNothingChanged(s);
});

test('a checked path an lsof row holds is reported in use', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const target = placeFile(join(s.root, 'scratch', 'notes.md'));
  present(s.state.lsof).open = [{ pid: 31337, command: 'tail', name: target }];
  assert.deepEqual(await s.cleanup(['--check', target]), {
    exitCode: 4,
    out: [`in use path ${target}: pid 31337 (tail) uses it`, SUMMARY(0, 0, 1, 0)],
    err: [],
  });
  assert.ok(existsSync(target));
  assertNothingChanged(s);
});

test('a checked path under a bind source of a container is reported in use', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const target = placeFile(join(s.root, 'scratch', 'notes.md'));
  present(s.state.docker).containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(s.root)] })];
  assert.deepEqual(await s.cleanup(['--check', target]), {
    exitCode: 4,
    out: [`in use path ${target}: container aaaaaaaaaaaa binds it`, SUMMARY(0, 0, 1, 0)],
    err: [],
  });
  assert.ok(existsSync(target));
  assertNothingChanged(s);
});

// ID_A, running, mounting each named volume of `volumes` (the replies docker volume inspect gives by name).
function mountVolumes(s, volumes, extra = {}) {
  const docker = present(s.state.docker);
  docker.volumes = volumes;
  docker.containers = [containerRecord(ID_A, { running: true, mounts: Object.keys(volumes).map(volumeMount), ...extra })];
}

// The one container, the worktree and the branch are retained for an unresolved bind source, with nothing stopped or removed.
function assertUnresolvedSource(s, result, reason) {
  assert.deepEqual(result, {
    exitCode: 4,
    out: framed([
      `retained container aaaaaaaaaaaa: a bind source could not be resolved: ${reason}`,
      `retained worktree ${s.worktree}: container aaaaaaaaaaaa has a bind source that could not be resolved: ${reason}`,
      'retained branch job/23: its worktree is retained',
      'closeout-cleanup: 0 removed, 3 retained',
    ]),
    err: [],
  });
  assert.ok(existsSync(s.worktree));
  assertWorktreeNotRemoved(s);
  assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
  assert.deepEqual(present(s.state.docker).containers.map(({ Id }) => Id), [ID_A]);
  assert.deepEqual(s.unexpected, []);
}

const NO_SUCH_VOLUME = 'Error response from daemon: get v: no such volume';
const missingVolume = reply(1, '', `${NO_SUCH_VOLUME}\n`);

test('a container mounting a named volume bound inside the worktree is stopped and removed before the worktree', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  present(s.state.docker).volumes = {
    'a-site': volumeInspect('a-site', bindOptions(join(s.worktree, 'site'))),
    'b-work': volumeInspect('b-work', bindOptions(s.worktree, 'rw,rbind')),
    'c-data': volumeInspect('c-data', bindOptions(join(s.worktree, 'data'))),
  };
  present(s.state.docker).containers = [
    containerRecord(ID_A, { running: true, mounts: [volumeMount('a-site')] }),
    containerRecord(ID_B, { binds: ['b-work:/work:rw'] }),
    containerRecord(ID_C, { hostMounts: [{ Type: 'volume', Source: 'c-data', Target: '/data' }] }),
  ];
  assert.deepEqual(await s.cleanup(), {
    exitCode: 0,
    out: framed([
      'removed container aaaaaaaaaaaa', 'removed container bbbbbbbbbbbb', 'removed container cccccccccccc',
      `removed worktree ${s.worktree}`, 'removed branch job/23', 'closeout-cleanup: 5 removed, 0 retained',
    ]),
    err: [],
  });
  assert.deepEqual(dockerCalls(s, 'stop'), [['docker', 'stop', ID_A]]);
  assert.deepEqual(dockerCalls(s, 'rm'), [['docker', 'rm', ID_A], ['docker', 'rm', ID_B], ['docker', 'rm', ID_C]]);
  assert.deepEqual(present(s.state.docker).containers, []);
  assert.deepEqual(s.unexpected, []);

  const refused = scenario(t);
  const refusal = 'Error response from daemon: cannot stop container: permission denied';
  mountVolumes(refused, { 'a-site': volumeInspect('a-site', bindOptions(join(refused.worktree, 'site'))) });
  present(refused.state.docker).refuse = { stop: `${refusal}\n` };
  assert.deepEqual(await refused.cleanup(), {
    exitCode: 4,
    out: framed([
      `retained container aaaaaaaaaaaa: docker stop failed: ${refusal}`,
      `retained worktree ${refused.worktree}: container aaaaaaaaaaaa could not be removed`,
      'retained branch job/23: its worktree is retained',
      'closeout-cleanup: 0 removed, 3 retained',
    ]),
    err: [],
  });
  assert.ok(existsSync(refused.worktree));
  assert.deepEqual(dockerCalls(refused, 'rm'), []);
  assert.deepEqual(refused.unexpected, []);
});

test('ANTI-REGRESSION: a running container mounting a named volume bound above the worktree retains it and is not stopped', { skip: SKIP_POSIX }, async (t) => {
  for (const [name, volumes] of /** @type {Array<[string, (s: Scenario) => Record<string, Reply>]>} */ ([
    ['bound at s.root', (s) => ({ above: volumeInspect('above', bindOptions(s.root)) })],
    ['bound at s.root and a second volume inside the worktree', (s) => ({
      above: volumeInspect('above', bindOptions(s.root)), inside: volumeInspect('inside', bindOptions(join(s.worktree, 'data'))),
    })],
  ])) {
    const s = scenario(t);
    mountVolumes(s, volumes(s));
    assertWorktreeRetained(s, await s.cleanup(), 'container aaaaaaaaaaaa binds a parent folder of it');
    assertWorktreeNotRemoved(s);
    assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], [], name);
    assert.deepEqual(present(s.state.docker).containers.map(({ Id }) => Id), [ID_A], name);
  }
});

test('a named volume with no bind device or one outside the target changes no result', { skip: SKIP_POSIX }, async (t) => {
  for (const [index, volume] of [
    () => volumeInspect('v', null),
    () => volumeInspect('v', {}),
    () => volumeInspect('v', { type: 'tmpfs', device: 'tmpfs', o: 'size=100m,uid=1000' }),
    () => volumeInspect('v', { type: 'nfs', o: 'addr=192.168.1.1,rw', device: ':/path/to/dir' }),
    () => volumeInspect('v', { type: 'nfs', o: 'addr=bind.example.com,rw', device: ':/x' }),
    (s) => volumeInspect('v', { type: 'ext4', device: join(s.worktree, 'data') }),
    (s) => volumeInspect('v', bindOptions(s.mainDir)),
    () => volumeInspect('v', { type: 'x' }, 'acme'),
  ].entries()) {
    const s = scenario(t);
    mountVolumes(s, { v: volume(s) });
    assert.deepEqual(await s.cleanup(), {
      exitCode: 0,
      out: framed([...jobRemoved(s), 'closeout-cleanup: 2 removed, 0 retained']),
      err: [],
    }, `case ${index}`);
    assert.deepEqual(dockerCalls(s, 'volume'), [['docker', 'volume', 'inspect', '--format', '{{json .}}', 'v']], `case ${index}`);
    assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], [], `case ${index}`);
    assert.deepEqual(s.unexpected, [], `case ${index}`);
  }
  // An anonymous volume has no source in HostConfig.Mounts; its generated name is read once from Mounts.
  const anonymous = scenario(t);
  mountVolumes(anonymous, { '0f3a': volumeInspect('0f3a', null) }, { hostMounts: [{ Type: 'volume', Target: '/data' }] });
  assert.deepEqual(await anonymous.cleanup(), {
    exitCode: 0,
    out: framed([...jobRemoved(anonymous), 'closeout-cleanup: 2 removed, 0 retained']),
    err: [],
  });
  assert.deepEqual(dockerCalls(anonymous, 'volume'), [['docker', 'volume', 'inspect', '--format', '{{json .}}', '0f3a']]);
  assert.deepEqual([...dockerCalls(anonymous, 'stop'), ...dockerCalls(anonymous, 'rm')], []);
  assert.deepEqual(anonymous.unexpected, []);
  // A HostConfig.Mounts volume with an empty Source names no volume to read.
  const unnamed = scenario(t);
  present(unnamed.state.docker).containers = [
    containerRecord(ID_A, { running: true, hostMounts: [{ Type: 'volume', Source: '', Target: '/data' }] }),
  ];
  assert.deepEqual(await unnamed.cleanup(), {
    exitCode: 0,
    out: framed([...jobRemoved(unnamed), 'closeout-cleanup: 2 removed, 0 retained']),
    err: [],
  });
  assert.deepEqual(dockerCalls(unnamed, 'volume'), []);
  assert.deepEqual([...dockerCalls(unnamed, 'stop'), ...dockerCalls(unnamed, 'rm')], []);
  assert.deepEqual(unnamed.unexpected, []);
});

test('ANTI-REGRESSION: a volume whose options cannot be read retains the worktree and names the reason', { skip: SKIP_POSIX }, async (t) => {
  const cannotRead = (why) => `volume v options could not be read: ${why}`;
  for (const [volume, reason] of /** @type {Array<[(s: Scenario) => Reply, string]>} */ ([
    [() => missingVolume, cannotRead(NO_SUCH_VOLUME)],
    [() => ({ failed: 'ETIMEDOUT' }), cannotRead('failed: ETIMEDOUT')],
    [() => reply(0, 'nonsense\n'), cannotRead('docker printed no readable record')],
    [() => volumeInspect('other', {}), cannotRead('docker printed no readable record')],
    [() => volumeInspect('v', undefined), cannotRead('docker printed no readable record')],
    [() => volumeInspect('v', []), cannotRead('docker printed no readable record')],
    [() => volumeInspect('v', { o: 3, type: 'none', device: '/x' }), cannotRead('docker printed no readable record')],
    [() => reply(0, '3\n'), cannotRead('docker printed no readable record')],
    [() => reply(0, 'null\n'), cannotRead('docker printed no readable record')],
    [() => reply(0, `${JSON.stringify({ Name: 'v', Options: { type: 'x' } })}\n`), cannotRead('docker printed no readable record')],
    [() => volumeInspect('v', { type: 'x' }, ' '), cannotRead('docker printed no readable record')],
    [(s) => volumeInspect('v', bindOptions(join(s.worktree, 'site')), 'acme'), 'volume v uses driver acme, whose bind options cannot be trusted'],
  ])) {
    const s = scenario(t);
    mountVolumes(s, { v: volume(s) });
    assertUnresolvedSource(s, await s.cleanup(), reason);
  }
  // A readable volume bound inside the worktree does not let the container be stopped while another volume is unreadable.
  const mixed = scenario(t);
  mountVolumes(mixed, { ok: volumeInspect('ok', bindOptions(join(mixed.worktree, 'site'))), v: missingVolume });
  assertUnresolvedSource(mixed, await mixed.cleanup(), cannotRead(NO_SUCH_VOLUME));
  for (const [field, extra] of /** @type {Array<[string, { mounts?: unknown[], binds?: unknown[], hostMounts?: unknown[] }]>} */ ([
    ['a volume mount with no Name', { mounts: [{ Type: 'volume' }] }],
    ['an empty Name', { mounts: [volumeMount('')] }],
    ['a relative HostConfig.Binds name', { binds: ['relative/data:/x'] }],
    ['a HostConfig.Binds name spelling a flag', { binds: ['--format=x:/x'] }],
    ['a HostConfig.Mounts source spelling a flag', { hostMounts: [{ Type: 'volume', Source: '--flag', Target: '/data' }] }],
  ])) {
    const s = scenario(t);
    present(s.state.docker).containers = [containerRecord(ID_A, { running: true, ...extra })];
    assertUnresolvedSource(s, await s.cleanup(), 'a volume name is unreadable');
    assert.deepEqual(dockerCalls(s, 'volume'), [], field);
  }
  for (const [field, record] of /** @type {Array<[string, ContainerFixture]>} */ ([
    ['a null entry of Mounts', containerRecord(ID_A, { running: true, mounts: [null] })],
    ['a non-string entry of HostConfig.Binds', containerRecord(ID_A, { running: true, binds: [3] })],
    ['a null entry of HostConfig.Mounts', containerRecord(ID_A, { running: true, hostMounts: [null] })],
    ['a Mounts that is not a list', { ...containerRecord(ID_A, { running: true }), Mounts: 'x' }],
  ])) {
    const s = scenario(t);
    present(s.state.docker).containers = [record];
    assertUnresolvedSource(s, await s.cleanup(), 'not a normalized absolute path');
    assert.deepEqual(dockerCalls(s, 'volume'), [], field);
  }
});

test('a bind device that is not a normalized absolute path retains the worktree with its reason', { skip: SKIP_POSIX }, async (t) => {
  for (const options of [bindOptions('relative/path'), bindOptions(3), { type: 'none', o: 'bind' }]) {
    const s = scenario(t);
    mountVolumes(s, { v: volumeInspect('v', options) });
    assertUnresolvedSource(s, await s.cleanup(), 'not a normalized absolute path');
  }
});

test('check mode gives the same finding as cleanup for a named volume', { skip: SKIP_POSIX }, async (t) => {
  const fixture = (volumes) => {
    const s = scenario(t);
    const target = dirname(placeFile(join(s.root, 'scratch', 'out', 'log.txt')));
    mountVolumes(s, volumes(target));
    return { s, target };
  };
  for (const device of [(target) => target, (target) => join(target, 'sub'), (target) => dirname(target)]) {
    const { s, target } = fixture((path) => ({ v: volumeInspect('v', bindOptions(device(path))) }));
    assert.deepEqual(await s.cleanup(['--check', target]), {
      exitCode: 4,
      out: [`in use path ${target}: container aaaaaaaaaaaa binds it`, SUMMARY(0, 0, 1, 0)],
      err: [],
    });
    assertNothingChanged(s);
    assertScratchRetained(s, await s.cleanup(['23', '--scratch', target]), target, 'container aaaaaaaaaaaa binds it');
  }
  const cause = `volume v options could not be read: ${NO_SUCH_VOLUME}`;
  const reason = `container aaaaaaaaaaaa has a bind source that could not be resolved: ${cause}`;
  for (const volumes of [
    () => ({ v: missingVolume }),
    (target) => ({ ok: volumeInspect('ok', bindOptions(target)), v: missingVolume }),
  ]) {
    const { s, target } = fixture(volumes);
    assert.deepEqual(await s.cleanup(['--check', target]), {
      exitCode: 4,
      out: [`unverifiable path ${target}: ${reason}`, SUMMARY(0, 0, 0, 1)],
      err: [],
    });
    assertNothingChanged(s);
    assert.deepEqual(await s.cleanup(['--check', s.worktree]), {
      exitCode: 4,
      out: [`unverifiable path ${s.worktree}: ${reason}`, SUMMARY(0, 0, 0, 1)],
      err: [],
    });
    assertNothingChanged(s);
    assert.deepEqual(await s.cleanup(['23', '--scratch', target]), {
      exitCode: 4,
      out: framed([
        `retained container aaaaaaaaaaaa: a bind source could not be resolved: ${cause}`,
        `retained scratch ${target}: ${reason}`,
        `retained worktree ${s.worktree}: ${reason}`,
        'retained branch job/23: its worktree is retained',
        'closeout-cleanup: 0 removed, 4 retained',
      ]),
      err: [],
    });
    assert.ok(existsSync(target));
    assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
    assert.deepEqual(s.unexpected, []);
  }
  // A scratch folder inside the worktree gives the same finding, not the worktree's own container retention.
  const inside = scenario(t);
  const folder = dirname(placeFile(join(inside.worktree, 'out', 'log.txt')));
  mountVolumes(inside, { v: missingVolume });
  assert.deepEqual(await inside.cleanup(['--check', folder]), {
    exitCode: 4,
    out: [`unverifiable path ${folder}: ${reason}`, SUMMARY(0, 0, 0, 1)],
    err: [],
  });
  assertNothingChanged(inside);
  const scratch = await inside.cleanup(['23', '--scratch', folder]);
  assert.ok(inner(scratch.out).includes(`retained scratch ${folder}: ${reason}`), inner(scratch.out).join('\n'));
  assert.ok(existsSync(folder));
  assert.deepEqual([...dockerCalls(inside, 'stop'), ...dockerCalls(inside, 'rm')], []);
  assert.deepEqual(inside.unexpected, []);
  const { s, target } = fixture(() => ({ v: volumeInspect('v', null) }));
  assert.deepEqual(await s.cleanup(['--check', target]), { exitCode: 0, out: [`unused path ${target}`, SUMMARY(1, 0, 0, 0)], err: [] });
  assertNothingChanged(s);
  assert.deepEqual(await s.cleanup(['23', '--scratch', target]), {
    exitCode: 0,
    out: framed([`removed scratch ${target}`, ...jobRemoved(s), 'closeout-cleanup: 3 removed, 0 retained']),
    err: [],
  });
  assert.deepEqual(s.unexpected, []);
});

test('a checked path is unverifiable, never unused, when lsof is not installed', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const target = placeFile(join(s.root, 'scratch', 'notes.md'));
  s.state.lsof = null;
  assert.deepEqual(await s.cleanup(['--check', target]), {
    exitCode: 4,
    out: [`unverifiable path ${target}: no in-use check: lsof is not installed`, SUMMARY(0, 0, 0, 1)],
    err: [],
  });
  assert.ok(existsSync(target));
  assertNothingChanged(s);
});

test('on Windows a checked path is unverifiable with no docker, lsof or ps call', async (t) => {
  const s = scenario(t);
  const target = placeFile(join(s.root, 'scratch', 'notes.md'));
  assert.deepEqual(await s.cleanup(['--check', target], { platform: 'win32' }), {
    exitCode: 4,
    out: [`unverifiable path ${target}: no in-use check on this platform`, SUMMARY(0, 0, 0, 1)],
    err: [],
  });
  assert.ok(existsSync(target));
  assert.deepEqual(s.calls, []);
});

test('an absent checked path is reported absent with no external call', async (t) => {
  const s = scenario(t);
  const target = join(s.root, 'scratch', 'gone.md');
  assert.deepEqual(await s.cleanup(['--check', target]), { exitCode: 0, out: [`absent path ${target}`, SUMMARY(0, 1, 0, 0)], err: [] });
  assert.deepEqual(s.calls, []);
});

test('a check of several paths reports each on its own line and exits 4 when one is in use', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t);
  const free = placeFile(join(s.root, 'scratch', 'free.md'));
  const gone = join(s.root, 'scratch', 'gone.md');
  const busy = placeFile(join(s.root, 'scratch', 'busy.md'));
  present(s.state.lsof).open = [{ pid: 31337, command: 'tail', name: busy }];
  assert.deepEqual(await s.cleanup(['--check', free, '--check', gone, '--check', busy, '--check', free]), {
    exitCode: 4,
    out: [`unused path ${free}`, `absent path ${gone}`, `in use path ${busy}: pid 31337 (tail) uses it`, SUMMARY(1, 1, 1, 0)],
    err: [],
  });
  assert.ok(existsSync(free) && existsSync(busy));
  assertNothingChanged(s);
});

const CLI = fileURLToPath(new URL('../closeout-cleanup.mjs', import.meta.url));
const DAEMON_DOWN = 'Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?';
const DOCKER_LOCAL = `
if [ "$*" = 'context inspect --format {{json .Endpoints.docker}}' ]; then
  printf '%s\\n' '{"Host":"unix:///fixture/proof.sock","SkipTLSVerify":false}'
  exit 0
fi
[ -z "\${DOCKER_HOST+x}" ] && [ -z "\${DOCKER_CONTEXT+x}" ] || exit 98
[ "$1" = '--host' ] && [ "$2" = 'unix:///fixture/proof.sock' ] || exit 97
shift 2
`;
const DOCKER_EMPTY = `${DOCKER_LOCAL}[ "$*" = "container ls --all --quiet --no-trunc" ] && exit 0\necho "unexpected docker call: $*" >&2\nexit 99\n`;
const DOCKER_DOWN = `${DOCKER_LOCAL}echo '${DAEMON_DOWN}' >&2\nexit 1\n`;
// lsof prints nothing and exits 1 when nothing matches; any other call prints a line the command retains on.
const LSOF_FAKE = 'case "$*" in\n  "-nP -iTCP -sTCP:LISTEN -Fpc"|"-nP -Fpcfn /"*|"-nP -Fpcfn -x f +D /"*) exit 1 ;;\nesac\necho "unexpected lsof call: $*" >&2\nexit 1\n';
// An lsof that reports one process with `folder` open, and otherwise answers as LSOF_FAKE.
const usedFolderLsof = (/** @type {string} */ folder) =>
  `#!/bin/sh\ncase "$*" in *' ${folder}') printf 'p4242\\ncbash\\nf3\\nn%s\\n' '${folder}'; exit 0 ;; esac\n${LSOF_FAKE}`;
// gh answers the sweep's card read and merged pull request list from files beside it, and nothing else.
const GH_FAKE = `[ "$GH_PROMPT_DISABLED" = 1 ] || exit 98
case "$*" in
  'issue view 23 --repo github.com/example/workflow --json state,stateReason') cat "$0-card.json" ;;
  'pr list --repo github.com/example/workflow --head job/23 --state merged --json ${LISTED_PR_FIELDS.join(',')}') cat "$0-pulls.json" ;;
  *) echo "unexpected gh call: $*" >&2; exit 97 ;;
esac
`;
// ps answers the sweep's process-table read with an empty table and the process listing with init alone.
const PS_FAKE = '[ "$*" = "-A -o pid=,ppid=,lstart=,args=" ] && exit 0\n[ "$*" = "-ww -A -o pid= -o ppid= -o pgid= -o tpgid= -o tty= -o args=" ] || exit 99\necho \'      1       0       1      -1 ? /sbin/init splash\'\n';

// A real repository with job/23 checked out in a linked worktree that holds an ignored node_modules, an outside
// scratch file, sh fakes for docker, lsof and ps first on PATH, and GIT_DIR naming a decoy repository the command's
// git calls must not read. Its origin names example/workflow on GitHub and fetched main is the baseline commit, so
// job/23 has no commits of its own; the gh fake answers card 23 closed and the merged pull requests `pulls` writes,
// none unless set.
function cliFixture(t, docker, overrides = {}, worktreeParts = ['job-23'], isolated = false, repositoryParts = ['repository']) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'closeout-cleanup-cli-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  // Every subprocess's temporary folder is an empty one of the fixture's own, so no sweep reads the machine's.
  const temporary = join(root, 'tmp');
  mkdirSync(temporary);
  const repository = join(root, ...repositoryParts);
  const worktree = join(root, ...worktreeParts);
  /** @type {NodeJS.ProcessEnv} */
  const env = {
    ...gitEnvironment(),
    GIT_AUTHOR_NAME: 'Closeout Cleanup Test',
    GIT_AUTHOR_EMAIL: 'closeout-cleanup-test@workflow.invalid',
    GIT_COMMITTER_NAME: 'Closeout Cleanup Test',
    GIT_COMMITTER_EMAIL: 'closeout-cleanup-test@workflow.invalid',
    // Hostile ambient signing config keeps the command-local `commit.gpgsign=false` override load-bearing.
    GIT_CONFIG_COUNT: '3',
    GIT_CONFIG_KEY_0: 'commit.gpgSign',
    GIT_CONFIG_VALUE_0: 'true',
    GIT_CONFIG_KEY_1: 'gpg.format',
    GIT_CONFIG_VALUE_1: 'openpgp',
    GIT_CONFIG_KEY_2: 'user.signingKey',
    GIT_CONFIG_VALUE_2: 'closeout-cleanup-test-missing-key',
    TMPDIR: temporary,
  };
  if (isolated) {
    for (const key of Object.keys(env).filter((key) => key.startsWith('GIT_CONFIG_') && key !== 'GIT_CONFIG_COUNT'
        && !/^GIT_CONFIG_(?:KEY|VALUE)_[012]$/.test(key))) delete env[key];
    const home = join(root, 'home');
    mkdirSync(home);
    Object.assign(env, { HOME: home, USERPROFILE: home, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_ALLOW_PROTOCOL: 'file' });
  }
  const git = (args) => spawnSync('git', args, { cwd: root, env, encoding: 'utf8' });
  const ok = (result, what) => assert.equal(result.status, 0, `${what} failed: ${result.stderr}`);
  ok(git(['init', '-q', repository]), 'git init');
  writeFileSync(join(repository, 'kept.txt'), 'committed\n');
  ok(git(['-C', repository, 'add', '--', 'kept.txt']), 'track kept.txt');
  ok(git(['-C', repository, '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'fixture baseline']), 'baseline commit');
  mkdirSync(dirname(worktree), { recursive: true });
  ok(git(['-C', repository, 'worktree', 'add', '-q', '-b', 'job/23', worktree]), 'job worktree');
  ok(git(['-C', repository, 'remote', 'add', 'origin', 'https://github.com/example/workflow.git']), 'origin');
  ok(git(['-C', repository, 'update-ref', 'refs/remotes/origin/main', 'HEAD']), 'fetched main');
  placeFile(join(worktree, 'node_modules', 'left-pad', 'index.js'));
  writeFileSync(join(worktree, 'node_modules', '.gitignore'), '*\n');
  ok(git(['init', '-q', join(root, 'decoy')]), 'decoy git init');
  const scratch = placeFile(join(root, 'scratch', 'notes.md'));
  const bin = join(root, 'bin');
  mkdirSync(bin);
  const dockerLog = join(root, 'docker.log');
  const pulls = (list) => writeFileSync(join(bin, 'gh-pulls.json'), JSON.stringify(list));
  writeFileSync(join(bin, 'gh-card.json'), JSON.stringify({ state: 'CLOSED', stateReason: 'COMPLETED' }));
  pulls([]);
  for (const [name, body] of [['docker', `printf '%s\\n' "$*" >> "$FIXTURE_DOCKER_LOG"\n${docker}`], ['lsof', LSOF_FAKE], ['ps', PS_FAKE], ['gh', GH_FAKE],
    ...Object.entries(PROOF_VECTORS).map(([name, args]) => [name,
      `[ "$*" = '${args.join(' ')}' ] || exit 96\nprintf '%s' '${PROOF_REPLIES[name].stdout}'\n`])]) {
    writeFileSync(join(bin, name), `#!/bin/sh\n${body}`, { mode: 0o755 });
  }
  const commandOptions = (extraEnv = {}) => ({
    cwd: repository,
    env: { ...env, PATH: `${bin}${delimiter}${env.PATH}`, GIT_DIR: join(root, 'decoy', '.git'),
      FIXTURE_DOCKER_LOG: dockerLog, DOCKER_HOST: '', DOCKER_CONTEXT: '', DOCKER_CONFIG: join(root, 'docker-config'),
      CODEX_HOME: join(root, 'codex-home'), XDG_STATE_HOME: join(root, 'state'), ...overrides, ...extraEnv },
  });
  const command = (args, extraEnv = {}) => spawnSync(process.execPath, [CLI, ...args], { ...commandOptions(extraEnv), encoding: 'utf8' });
  const cleanup = (extraEnv = {}, extraArgs = []) => command(['23', '--scratch', scratch, ...extraArgs], extraEnv);
  const branchStatus = () => git(['-C', repository, 'rev-parse', '--verify', '--quiet', 'refs/heads/job/23']).status;
  const worktreeIdentity = longRealpath(worktree);
  const registered = () => {
    const listing = git(['-C', repository, 'worktree', 'list', '--porcelain', '-z']);
    ok(listing, 'worktree list');
    const records = parseWorktreeList(listing.stdout);
    assert.ok(records, 'worktree list must be readable');
    return records.some(({ path }) => sameFolder(path, worktreeIdentity, process.platform)
      || (existsSync(path) && sameFolder(longRealpath(path), worktreeIdentity, process.platform)));
  };
  const dockerCalls = () => readFileSync(dockerLog, 'utf8').trim().split('\n');
  return { repository, worktree, scratch, command, commandOptions, cleanup, branchStatus, registered, dockerCalls, git, bin, pulls };
}

// new behaviour
test('ANTI-REGRESSION: cleanup rejects standalone --retry before external work', (t) => {
  const f = cliFixture(t, DOCKER_EMPTY);
  const root = dirname(f.repository);
  const temporary = join(root, 'tmp');
  // No search hits means the legacy route has no records to retry.
  const fake = installFakeGh('closeout-retired-retry-', `
const args = process.argv.slice(2);
require('node:fs').appendFileSync(process.env.FAKE_GH_CALLS, JSON.stringify(['gh', ...args]) + '\\n');
if (args.slice(0, 6).join(' ') !== 'api -X GET --paginate --slurp search/issues') process.exit(99);
process.stdout.write('[{"incomplete_results":false,"total_count":0,"items":[]}]');
`);
  t.after(fake.cleanup);
  const trace = fake.newCallsFile();
  const { BOARD_TOOLKIT_GH } = fake.env();
  const targets = () => ({
    worktree: existsSync(f.worktree),
    registered: f.registered(),
    branch: f.git(['-C', f.repository, 'rev-parse', '--verify', '--quiet', 'refs/heads/job/23']).stdout.trim(),
    scratch: existsSync(f.scratch) ? readFileSync(f.scratch, 'utf8') : null,
  });
  const before = targets();
  assert.ok(before.worktree && before.registered && before.branch, JSON.stringify(before));
  assert.equal(before.scratch, 'scratch\n');

  const retry = f.command(['--retry'], {
    BOARD_TOOLKIT_GH, FAKE_GH_CALLS: trace, PATH: f.bin, HOME: root, USERPROFILE: root,
    TMPDIR: temporary, TMP: temporary, TEMP: temporary,
  });
  const usage = retry.stderr?.split(/\r?\n/).filter((line) => line.startsWith('usage: node scripts/closeout-cleanup.mjs ')) ?? [];
  const observed = {
    exitCode: retry.status,
    stdout: retry.stdout,
    argumentError: retry.stderr?.startsWith('closeout-cleanup: ') === true,
    usage: usage.length > 0,
    advertisesRetry: usage.some((line) => line.includes('--retry')),
    calls: existsSync(trace) ? readFileSync(trace, 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line)) : [],
    after: targets(),
    dockerCalled: existsSync(join(root, 'docker.log')),
  };
  assert.deepEqual(observed, {
    exitCode: 2, stdout: '', argumentError: true, usage: true, advertisesRetry: false, calls: [],
    after: before, dockerCalled: false,
  }, JSON.stringify({ ...observed, stderr: retry.stderr, before }));
});

// The CLI's whole output for a one-card sweep with these cleanup lines.
const cliFramed = (lines, frame) => `${framed(lines, frame).join('\n')}\n`;

test('ANTI-REGRESSION: merged PR cleanup crosses the CLI boundary', { skip: process.platform !== 'linux' && 'real Git fixture uses native Linux command fakes' }, async (t) => {
  for (const mismatch of [false, true]) {
    await t.test(mismatch ? 'mismatched head retains ref and sentinel' : 'squash head deletes only the authorized ref', (t) => {
      const f = cliFixture(t, DOCKER_EMPTY);
      const git = (...args) => {
        const result = f.git(['-C', f.repository, ...args]);
        assert.equal(result.status, 0, result.stderr);
        return result.stdout.trim();
      };
      git('branch', '-M', 'main');
      writeFileSync(join(f.worktree, 'kept.txt'), 'delivered squash content\n');
      git('-C', f.worktree, 'add', '--', 'kept.txt');
      git('-C', f.worktree, '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'job changes');
      const head = git('rev-parse', 'refs/heads/job/23');
      git('merge', '--squash', 'job/23');
      git('-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'squash delivery');
      const merged = git('rev-parse', 'main');
      assert.equal(f.git(['-C', f.repository, 'merge-base', '--is-ancestor', head, merged]).status, 1);
      git('remote', 'set-url', 'origin', 'https://github.com/example/workflow.git');
      git('update-ref', 'refs/remotes/origin/main', merged);
      // With no merged pull request listed, the squashed head is the job's own commit outside fetched main.
      const ordinary = f.cleanup();
      assert.equal(ordinary.status, 4, ordinary.stdout + ordinary.stderr);
      assert.match(ordinary.stdout, /^sweep #23 unmerged: held: branch job\/23 at /m);
      assert.equal(f.branchStatus(), 0);
      assert.equal(f.registered(), true);
      const sentinel = placeFile(join(f.repository, 'sentinel'));
      // Only GitHub metadata is fake here; branch tips, ancestry and ordinary refusal come from real Git.
      f.pulls([listedPr({ headRefOid: mismatch ? merged : head, mergeCommit: { oid: merged } })]);
      const result = f.cleanup({ GH_REPO: 'hostile/other', GH_HOST: 'elsewhere.invalid' });
      assert.equal(result.status, mismatch ? 4 : 0, result.stdout + result.stderr);
      assert.equal(f.branchStatus(), mismatch ? 0 : 1);
      assert.equal(readFileSync(sentinel, 'utf8'), 'scratch\n');
      if (mismatch) assert.equal(git('rev-parse', 'refs/heads/job/23'), head);
      else assert.match(result.stdout, /verified merged PR exception/);
      assert.equal(result.stderr, '');
    });
  }
});

test("ANTI-REGRESSION: a merged job's ignored and untracked files are removed with its worktree across the CLI boundary", { skip: process.platform !== 'linux' && 'real Git fixture uses native Linux command fakes' }, (t) => { // new behaviour
  const f = cliFixture(t, DOCKER_EMPTY);
  const git = (...args) => {
    const result = f.git(['-C', f.repository, ...args]);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  git('branch', '-M', 'main');
  writeFileSync(join(f.worktree, 'kept.txt'), 'delivered squash content\n');
  git('-C', f.worktree, 'add', '--', 'kept.txt');
  git('-C', f.worktree, '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'job changes');
  const head = git('rev-parse', 'refs/heads/job/23');
  git('merge', '--squash', 'job/23');
  git('-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'squash delivery');
  const merged = git('rev-parse', 'main');
  git('remote', 'set-url', 'origin', 'https://github.com/example/workflow.git');
  git('update-ref', 'refs/remotes/origin/main', merged);
  writeFileSync(join(f.repository, '.git', 'info', 'exclude'), '.env\n.claude/*\n');
  const jobFiles = [
    placeFile(join(f.worktree, 'notes.txt')), placeFile(join(f.worktree, '.env')),
    placeFile(join(f.worktree, '.claude', 'worklog', 'job.md')),
  ];
  const status = f.git(['-C', f.worktree, 'status', '--porcelain', '-z', '--untracked-files=normal', '--ignored=matching']);
  assert.equal(status.status, 0, status.stderr);
  assert.deepEqual(status.stdout.split('\0').sort(), [
    '', '!! .claude/worklog/', '!! .env', '!! node_modules/.gitignore', '!! node_modules/left-pad/', '?? notes.txt',
  ]);
  const sentinel = placeFile(join(f.repository, 'sentinel'));
  // Only GitHub metadata is fake here; the files, the branch tip and the removal come from real Git.
  f.pulls([listedPr({ headRefOid: head, mergeCommit: { oid: merged } })]);
  const run = f.cleanup();
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.equal(run.stderr, '');
  assert.ok(run.stdout.includes(`removed worktree ${f.worktree}\n`), run.stdout);
  assert.match(run.stdout, /verified merged PR exception/);
  for (const file of jobFiles) assert.equal(existsSync(file), false, file);
  assert.equal(existsSync(f.worktree), false);
  assert.equal(f.registered(), false);
  assert.equal(f.branchStatus(), 1);
  assert.equal(readFileSync(sentinel, 'utf8'), 'scratch\n');
});

test('the CLI removes an outside scratch file, the worktree with its ignored directory and the branch through real git',{ skip: process.platform !== 'linux' && 'Docker-present CLI proof requires native Linux' }, (t) => {
  const f = cliFixture(t, DOCKER_EMPTY);
  const status = f.git(['-C', f.worktree, 'status', '--porcelain', '-z', '--untracked-files=normal', '--ignored=matching']);
  assert.equal(status.status, 0, status.stderr);
  assert.deepEqual(status.stdout.split('\0').sort(), ['', '!! node_modules/.gitignore', '!! node_modules/left-pad/']);
  const run = f.cleanup();
  assert.equal(run.stderr, '');
  assert.equal(run.stdout, cliFramed([
    `removed scratch ${f.scratch}`, `removed worktree ${f.worktree}`, 'removed branch job/23', 'closeout-cleanup: 3 removed, 0 retained',
  ]));
  assert.equal(run.status, 0);
  assert.equal(existsSync(f.scratch), false);
  assert.equal(existsSync(f.worktree), false);
  assert.equal(f.branchStatus(), 1);
});

test('ANTI-REGRESSION: ordinary removal distinguishes ignored dependencies from an ignored independent checkout', { skip: process.platform !== 'linux' && 'real Git fixture uses native Linux command fakes' }, async (t) => { // new behaviour
  await t.test('#1286 review: ordinary removal holds an ignored directory containing a separate Git checkout', (t) => {
    const f = cliFixture(t, DOCKER_EMPTY, {}, ['job-23'], true);
    const nested = join(f.worktree, 'node_modules', 'left-pad');
    const git = (root, ...args) => {
      const run = f.git(['-C', root, ...args]);
      assert.equal(run.status, 0, run.stderr);
      return run.stdout.trim();
    };
    git(nested, 'init', '-q');
    git(nested, 'add', 'index.js');
    git(nested, '-c', 'commit.gpgsign=false', 'commit', '-qm', 'local commit');
    const local = git(nested, 'rev-parse', 'HEAD');
    const status = f.git(['-C', f.worktree, 'status', '--porcelain', '-z', '--untracked-files=normal', '--ignored=matching']);
    assert.equal(status.status, 0, status.stderr);
    assert.deepEqual(status.stdout.split('\0').sort(), ['', '!! node_modules/.gitignore', '!! node_modules/left-pad/']);
    symlinkSync('/bin/cat', join(f.bin, 'cat'));
    symlinkSync('/usr/bin/git', join(f.bin, 'git'));

    const run = f.command(['23'], { PATH: f.bin });
    const report = run.stdout + run.stderr;

    assert.ok(existsSync(join(nested, '.git')), report);
    assert.equal(git(nested, 'rev-parse', 'HEAD'), local);
    assert.equal(readFileSync(join(nested, 'index.js'), 'utf8'), 'scratch\n');
    assert.equal(f.registered(), true, report);
    assert.equal(f.branchStatus(), 0, report);
    assert.equal(run.status, 4, report);
  });
});

test('ANTI-REGRESSION: cleanup deletes a no-own branch without force when fetched main is ahead', { skip: process.platform !== 'linux' && 'real Git fixture uses native Linux command fakes' }, async (t) => { // new behaviour
  for (const { name, configuredUpstream } of [
    { name: 'without a configured upstream', configuredUpstream: false },
    { name: '#1286 review: ordinary Git uses fetched main despite a configured upstream', configuredUpstream: true },
  ]) {
    await t.test(name, (t) => {
      const f = cliFixture(t, DOCKER_EMPTY, {}, ['job-23'], true);
      const git = (...args) => {
        const result = f.git(['-C', f.repository, ...args]);
        assert.equal(result.status, 0, result.stderr);
        return result.stdout.trim();
      };
      git('branch', '-M', 'main');
      const main = git('rev-parse', 'HEAD');
      git('-C', f.worktree, '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'fetched tip');
      const tip = git('-C', f.worktree, 'rev-parse', 'HEAD');
      git('update-ref', 'refs/remotes/origin/main', tip);
      assert.notEqual(main, tip);
      assert.equal(git('rev-parse', 'HEAD', 'refs/remotes/origin/main^'), `${main}\n${main}`);
      const status = f.git(['-C', f.worktree, 'status', '--porcelain', '-z', '--untracked-files=normal', '--ignored=matching']);
      assert.equal(status.status, 0, status.stderr);
      assert.deepEqual(status.stdout.split('\0').sort(), ['', '!! node_modules/.gitignore', '!! node_modules/left-pad/']);
      const config = join(f.repository, '.git', 'config');
      const configBefore = readFileSync(config);
      if (configuredUpstream) {
        git('branch', 'old', main);
        git('config', '--local', 'branch.job/23.remote', '.');
        git('config', '--local', 'branch.job/23.merge', 'refs/heads/old');
        assert.equal(git('rev-parse', 'job/23@{upstream}'), main);
      }
      const log = join(dirname(f.repository), 'branch-deletions.log');
      writeFileSync(log, '');
      symlinkSync('/bin/cat', join(f.bin, 'cat'));
      writeFileSync(join(f.bin, 'git'), `#!/bin/sh
branch=
for arg; do
  case "$arg" in
    branch) branch=1 ;;
    -d|-D|--delete)
      if [ "$branch" = 1 ]; then
        printf '%s\\0' "$@" '' >> "$FIXTURE_BRANCH_DELETIONS"
        break
      fi ;;
  esac
done
exec /usr/bin/git "$@"
`, { mode: 0o755 });

      const run = f.command(['23'], { PATH: f.bin, FIXTURE_BRANCH_DELETIONS: log });
      assert.equal(run.status, 0, run.stdout + run.stderr);
      assert.equal(existsSync(f.worktree), false);
      assert.equal(f.registered(), false);
      assert.equal(f.branchStatus(), 1);
      assert.equal(git('symbolic-ref', 'HEAD'), 'refs/heads/main');
      assert.equal(git('rev-parse', 'HEAD', 'refs/remotes/origin/main'), `${main}\n${tip}`);
      assert.deepEqual(readFileSync(config), configBefore);
      const deletions = readFileSync(log, 'utf8').split('\0\0').filter(Boolean).map((call) => call.split('\0'));
      assert.equal(deletions.length, 1, JSON.stringify(deletions));
      const [args] = deletions;
      assert.ok(args.includes('-d') && !args.includes('-D') && !args.includes('--force'),
        `expected ordinary Git branch deletion, received ${JSON.stringify(args)}`);
    });
  }
});

test('the CLI retains a real worktree and branch while a process sits in it and removes them on a later run once it has gone', { skip: process.platform !== 'linux' && 'Docker-present CLI proof requires native Linux' }, (t) => {
  const f = cliFixture(t, DOCKER_EMPTY);
  const hold = join(f.bin, 'hold');
  writeFileSync(hold, '');
  writeFileSync(join(f.bin, 'lsof'), `#!/bin/sh\nif [ -e '${hold}' ] && [ "$*" = '-nP -Fpcfn -x f +D ${f.worktree}' ]; then\n  printf 'p4242\\ncvim\\nfcwd\\nn${f.worktree}\\n'\n  exit 0\nfi\n${LSOF_FAKE}`, { mode: 0o755 });
  const held = f.cleanup();
  assert.equal(held.status, 4, held.stdout + held.stderr);
  assert.equal(held.stderr, '');
  assert.ok(held.stdout.includes(`retained worktree ${f.worktree}: pid 4242 (vim) uses it`), held.stdout);
  assert.equal(f.registered(), true);
  assert.equal(f.branchStatus(), 0);
  rmSync(hold);
  const released = f.cleanup();
  assert.equal(released.status, 0, released.stdout + released.stderr);
  assert.equal(released.stderr, '');
  assert.ok(released.stdout.includes(`absent scratch ${f.scratch}`), released.stdout);
  assert.equal(existsSync(f.worktree), false);
  assert.equal(f.registered(), false);
  assert.equal(f.branchStatus(), 1);
});

test('ANTI-REGRESSION: ignored external links preserve targets during real Git cleanup', { skip: process.platform !== 'linux' && 'Docker-present CLI proof requires native Linux' }, (t) => {
  const f = cliFixture(t, DOCKER_EMPTY);
  const externalFile = placeFile(join(dirname(f.repository), 'external-file'));
  const externalDirectory = dirname(placeFile(join(dirname(f.repository), 'external-directory', 'sentinel')));
  const sharedInstall = dirname(placeFile(join(f.repository, 'shared-install', 'sentinel')));
  rmSync(join(f.worktree, 'node_modules'), { recursive: true });
  const links = [
    ['absolute-file', externalFile], ['relative-file', relative(f.worktree, externalFile)],
    ['absolute-directory', externalDirectory], ['relative-directory', relative(f.worktree, externalDirectory)],
    ['node_modules', sharedInstall],
  ];
  writeFileSync(join(f.repository, '.git', 'info', 'exclude'), links.map(([name]) => name).join('\n') + '\n');
  for (const [name, destination] of links) symlinkSync(destination, join(f.worktree, name));
  const status = f.git(['-C', f.worktree, 'status', '--porcelain', '-z', '--untracked-files=normal', '--ignored=matching']);
  assert.equal(status.status, 0, status.stderr);
  assert.deepEqual(status.stdout.split('\0').sort(), ['', ...links.map(([name]) => `!! ${name}`)].sort());
  const run = f.cleanup();
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.equal(run.stderr, '');
  assert.equal(existsSync(f.worktree), false);
  assert.equal(f.registered(), false);
  assert.equal(f.branchStatus(), 1);
  for (const sentinel of [externalFile, join(externalDirectory, 'sentinel'), join(sharedInstall, 'sentinel')]) {
    assert.equal(readFileSync(sentinel, 'utf8'), 'scratch\n');
  }
});

test('ANTI-REGRESSION: ignored links into another worktree retain both worktrees', { skip: process.platform !== 'linux' && 'Docker-present CLI proof requires native Linux' }, (t) => {
  const f = cliFixture(t, DOCKER_EMPTY);
  const other = join(dirname(f.repository), 'other-job');
  const added = f.git(['-C', f.repository, 'worktree', 'add', '-q', '--detach', other]);
  assert.equal(added.status, 0, added.stderr);
  const sentinel = placeFile(join(other, 'sentinel'));
  const alias = join(dirname(f.repository), 'other-alias');
  symlinkSync(other, alias, 'dir');
  rmSync(join(f.worktree, 'node_modules'), { recursive: true });
  symlinkSync(alias, join(f.worktree, 'node_modules'), 'dir');
  writeFileSync(join(f.repository, '.git', 'info', 'exclude'), 'node_modules\n');
  const status = f.git(['-C', f.worktree, 'status', '--porcelain', '-z', '--untracked-files=normal', '--ignored=matching']);
  assert.equal(status.status, 0, status.stderr);
  assert.equal(status.stdout, '!! node_modules\0');
  const run = f.cleanup();
  assert.equal(run.status, 4, run.stdout + run.stderr);
  assert.equal(run.stderr, '');
  assert.ok(run.stdout.includes(`ignored entry node_modules: points into another linked worktree ${other}`), run.stdout);
  assert.equal(f.registered(), true);
  assert.equal(f.branchStatus(), 0);
  assert.equal(lstatSync(join(f.worktree, 'node_modules')).isSymbolicLink(), true);
  const listing = f.git(['-C', f.repository, 'worktree', 'list', '--porcelain']);
  assert.equal(listing.status, 0, listing.stderr);
  assert.ok(listing.stdout.includes(`worktree ${other}\n`), listing.stdout);
  assert.equal(readFileSync(sentinel, 'utf8'), 'scratch\n');
});

test('ANTI-REGRESSION: the CLI removes a real worktree whose ignored scratch folder the run emptied', { skip: process.platform !== 'linux' && 'Docker-present CLI proof requires native Linux' }, (t) => {
  const f = cliFixture(t, DOCKER_EMPTY);
  writeFileSync(join(f.repository, '.git', 'info', 'exclude'), '.claude/*\n');
  const file = placeFile(join(f.worktree, '.claude', 'worklog', 'job.md'));
  const run = f.cleanup({}, ['--scratch', file]);
  assert.equal(run.stderr, '');
  assert.equal(run.stdout, cliFramed([
    `removed scratch ${f.scratch}`, `removed scratch ${file}`, `removed worktree ${f.worktree}`, 'removed branch job/23',
    'closeout-cleanup: 4 removed, 0 retained',
  ]));
  assert.equal(run.status, 0);
  assert.equal(existsSync(f.worktree), false);
  assert.equal(f.registered(), false);
  assert.equal(f.branchStatus(), 1);
  assert.equal(existsSync(dirname(f.scratch)), true);
});

test('ANTI-REGRESSION: the CLI retains tracked edits hidden by index flags', { skip: process.platform !== 'linux' && 'Docker-present CLI proof requires native Linux' }, async (t) => {
  for (const [mark, tag] of [['skip-worktree', 'S'], ['assume-unchanged', 'h']]) {
    await t.test(mark, (t) => {
      const f = cliFixture(t, DOCKER_EMPTY);
      const marked = f.git(['-C', f.worktree, 'update-index', `--${mark}`, '--', 'kept.txt']);
      assert.equal(marked.status, 0, marked.stderr);
      writeFileSync(join(f.worktree, 'kept.txt'), 'local edit\n');
      const status = f.git(['-C', f.worktree, 'status', '--porcelain']);
      assert.equal(status.status, 0, status.stderr);
      assert.equal(status.stdout, '');
      const flags = f.git(['-C', f.worktree, 'ls-files', '-v', '-z']);
      assert.equal(flags.status, 0, flags.stderr);
      assert.equal(flags.stdout, `${tag} kept.txt\0`);
      const run = f.cleanup();
      assert.equal(run.status, 4, run.stdout + run.stderr);
      assert.equal(run.stderr, '');
      assert.match(run.stdout, /retained worktree .*: git index flags are hidden or unreadable/);
      assert.match(run.stdout, /retained branch job\/23: its worktree is retained/);
      assert.equal(readFileSync(join(f.worktree, 'kept.txt'), 'utf8'), 'local edit\n');
      assert.equal(f.registered(), true);
      assert.equal(f.branchStatus(), 0);
      assert.equal(existsSync(f.scratch), false);
    });
  }
});

test('the CLI retains every target when the docker daemon is unreachable', { skip: process.platform !== 'linux' && 'Docker-present CLI proof requires native Linux' }, (t) => {
  const f = cliFixture(t, DOCKER_DOWN);
  const run = f.cleanup();
  assert.equal(run.stderr, '');
  assert.equal(run.stdout, cliFramed([
    `retained scratch ${f.scratch}: docker failed: ${DAEMON_DOWN}`,
    `retained worktree ${f.worktree}: docker failed: ${DAEMON_DOWN}`,
    'retained branch job/23: its worktree is retained',
    'closeout-cleanup: 0 removed, 3 retained',
  ]));
  assert.equal(run.status, 4);
  assert.ok(existsSync(f.scratch));
  assert.ok(existsSync(join(f.worktree, 'node_modules', 'left-pad', 'index.js')));
  assert.equal(f.branchStatus(), 0);
});

const REMOTE_DOCKER = `
if [ "$*" = 'context inspect --format {{json .Endpoints.docker}}' ]; then
  [ "\${DOCKER_HOST-}" = "$FIXTURE_EXPECT_HOST" ] && [ "\${DOCKER_CONTEXT-}" = "$FIXTURE_EXPECT_CONTEXT" ] || exit 98
  printf '%s\\n' '{"Host":"ssh://fixture-remote.invalid"}'
  exit 0
fi
# Retain exact old vectors so an explicit-selection regression still reaches the wrong cleanup.
if [ "$*" = '--host ssh://fixture-remote.invalid context inspect --format {{json .Endpoints.docker}}' ]; then
  printf '%s\\n' '{"Host":"ssh://fixture-remote.invalid"}'
  exit 0
fi
if [ "$*" = '--context fixture-local context inspect --format {{json .Endpoints.docker}}' ]; then
  printf '%s\\n' '{"Host":"unix:///fixture/proof.sock"}'
  exit 0
fi
if [ "$1" = "--host" ]; then shift 2; fi
case "$*" in
  'container ls --all --quiet --no-trunc') printf '%s\n' 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' ;;
  'inspect --type container --format {{json .}} aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')
    printf '%s\n' "$FIXTURE_RECORD" ;;
  'stop aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'|'rm aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa') exit 0 ;;
  *) echo "unexpected docker call: $*" >&2; exit 99 ;;
esac
`;
// The verified local endpoint, listing the one container FIXTURE_RECORD describes.
const DOCKER_ONE = `${DOCKER_LOCAL}${REMOTE_DOCKER.slice(REMOTE_DOCKER.indexOf('case "$*"'))}`;
// The verified local endpoint, listing the container IDs in the file `docker-ids` beside it, each described by the file
// `docker-<ID>`. A stop or a removal of one succeeds and leaves it listed.
const DOCKER_FILES = `${DOCKER_LOCAL}case "$*" in
  'container ls --all --quiet --no-trunc') cat "$0-ids" ;;
  'inspect --type container --format {{json .}} '*) shift 5; for id; do cat "$0-$id" || exit 1; done ;;
  'stop '*|'rm '*) [ -f "$0-$2" ] ;;
  *) echo "unexpected docker call: $*" >&2; exit 99 ;;
esac
`;

test('ANTI-REGRESSION: the CLI retains every target when a remote Docker bind matches the local worktree path', { skip: SKIP_POSIX }, async (t) => {
  for (const [name, environment] of /** @type {Array<[string, { DOCKER_HOST?: string, DOCKER_CONTEXT?: string }]>} */ ([
    ['host-selected SSH', { DOCKER_HOST: 'ssh://fixture-remote.invalid' }],
    ['both host and context selectors', { DOCKER_HOST: 'ssh://fixture-remote.invalid', DOCKER_CONTEXT: 'fixture-local' }],
    ['saved remote context', { DOCKER_HOST: undefined, DOCKER_CONTEXT: undefined }],
  ])) {
    await t.test(name, (t) => {
      const f = cliFixture(t, REMOTE_DOCKER, {
        ...environment, FIXTURE_EXPECT_HOST: environment.DOCKER_HOST ?? '', FIXTURE_EXPECT_CONTEXT: environment.DOCKER_CONTEXT ?? '',
      });
      // This real path is the remote daemon's bind spelling, never authority over the local worktree.
      const record = containerRecord('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', {
        running: true, mounts: [bindMount(f.worktree)],
      });
      const run = f.cleanup({ FIXTURE_RECORD: JSON.stringify(record) });
      const calls = f.dockerCalls();
      assert.deepEqual({
        exit: run.status, destructive: calls.filter((call) => /^(?:--host \S+ )?(?:stop|rm) /.test(call)),
        scratch: existsSync(f.scratch), ignored: existsSync(join(f.worktree, 'node_modules', 'left-pad', 'index.js')),
        registered: f.registered(), branch: f.branchStatus(),
      }, { exit: 4, destructive: [], scratch: true, ignored: true, registered: true, branch: 0 });
      assert.match(run.stdout, /Docker filesystem relationship is unverifiable: unsupported endpoint/);
      assert.equal(run.stderr, '');
      assert.doesNotMatch(run.stdout, /fixture-remote|ssh:\/\//);
      assert.deepEqual(calls, ['context inspect --format {{json .Endpoints.docker}}']);
    });
  }
});

function passwordlessProof(s, owners = ACTIVATED_SS) {
  s.state.native.ss = reply(0, OWNERLESS_SS);
  s.state.privileged = {
    ss: reply(0, owners),
    stat: (args) => reply(0, args[4].startsWith('/proc/1/fd/') ? SYSTEMD_PROC_STAT : DAEMON_PROC_STAT),
  };
}

// The same proof, with this process carrying no_new_privs, so the observations go through the user service manager.
function routedProof(s, owners = ACTIVATED_SS) {
  passwordlessProof(s, owners);
  s.state.processStatus = reply(0, NO_NEW_PRIVS_STATUS);
}

function proofTargets(s) {
  const scratch = placeFile(join(s.root, 'scratch', 'proof.txt'));
  present(s.state.docker).containers = [
    containerRecord(ID_A, { running: true, mounts: [bindMount(s.worktree)] }),
    containerRecord(ID_B, { running: true, mounts: [bindMount(s.mainDir)] }),
  ];
  return scratch;
}

function assertProofRetained(s, result, scratch) {
  assert.equal(result.exitCode, 4);
  assert.match(result.out.join('\n'), /Docker filesystem relationship is unverifiable: \S/);
  assert.doesNotMatch(result.out.join('\n'), /fixture-secret|fixture warning|removed (?:container|scratch|worktree|branch)/);
  assert.ok(existsSync(scratch));
  assert.ok(existsSync(s.worktree));
  assertWorktreeNotRemoved(s);
  assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
  assert.deepEqual(s.unexpected, []);
}

test('ANTI-REGRESSION: passwordless Docker proof verifies every socket activation owner', async (t) => {
  for (const [name, mode, owners] of [
    ['native singleton', 'native', PROOF_SS], ['native activated', 'native', ACTIVATED_SS],
    ['privileged singleton', 'privileged', PROOF_SS], ['privileged activated', 'privileged', ACTIVATED_SS],
    ['routed singleton', 'routed', PROOF_SS], ['routed activated', 'routed', ACTIVATED_SS],
    ['reversed display order', 'privileged', ACTIVATED_SS.replace('("dockerd",pid=71,fd=3),("systemd",pid=1,fd=9)',
      '("systemd",pid=1,fd=9),("dockerd",pid=71,fd=3)')],
  ]) {
    await t.test(name, async (t) => {
      const s = scenario(t);
      const scratch = proofTargets(s);
      if (mode === 'privileged') passwordlessProof(s, owners);
      else if (mode === 'routed') routedProof(s, owners);
      else s.state.native.ss = reply(0, owners);
      // A display-order-only change between rechecks must keep the same canonical identity.
      if (name === 'reversed display order') {
        let reads = 0;
        s.state.privileged.ss = () => reply(0, ++reads % 2 ? owners : ACTIVATED_SS);
      }
      const result = await s.cleanup(['23', '--scratch', scratch]);
      assert.equal(result.exitCode, 0, result.out.join('\n'));
      assert.equal(existsSync(scratch), false);
      assert.equal(existsSync(s.worktree), false);
      assert.equal(s.state.branch, false);
      assert.deepEqual(present(s.state.docker).containers.map(({ Id, State }) => [Id, State.Running]), [[ID_B, true]]);
      assert.deepEqual(dockerCalls(s, 'stop'), [['docker', 'stop', ID_A]]);
      assert.deepEqual(dockerCalls(s, 'rm'), [['docker', 'rm', ID_A]]);
      if (mode === 'routed') {
        assert.deepEqual(s.executions.filter(({ command }) => command === '/usr/bin/sudo'), []);
        assert.ok(s.executions.some(({ command }) => command === '/usr/bin/systemd-run'));
      }
      assert.deepEqual(s.unexpected, []);
    });
  }
  for (const [name, owners, stat, reason] of [
    ['systemd executable', ACTIVATED_SS, SYSTEMD_PROC_STAT.replace('60:81:', '60:82:'), 'systemd executable differs from resolved executable'],
    ['systemd namespace', ACTIVATED_SS, SYSTEMD_PROC_STAT.replace('40:1000:', '40:1001:'), 'systemd mount namespace differs from local process'],
    ['systemd root', ACTIVATED_SS, SYSTEMD_PROC_STAT.replace('50:2:', '50:3:'), 'systemd root differs from local root'],
    ['systemd descriptor', ACTIVATED_SS, SYSTEMD_PROC_STAT.replace('10:700:', '10:701:'), 'socket descriptor does not match listener'],
    ['non-PID-1 second owner', ACTIVATED_SS.replace('pid=1,', 'pid=2,'), undefined, 'listener ownership observation is missing, ambiguous or unsupported'],
    ['systemd alone', PROOF_SS.replace('("dockerd",pid=71,fd=3)', '("systemd",pid=1,fd=9)'), undefined, 'daemon executable differs from resolved executable'],
    ['duplicate PID', ACTIVATED_SS.replace('("dockerd",pid=71,fd=3)', '("systemd",pid=1,fd=10)'), undefined, 'listener ownership observation is missing, ambiguous or unsupported'],
    ['duplicate tuple', ACTIVATED_SS.replace('("systemd",pid=1,fd=9)', '("dockerd",pid=71,fd=3)'), undefined, 'listener ownership observation is missing, ambiguous or unsupported'],
    ['extra owner', ACTIVATED_SS.replace('fd=9))', 'fd=9),("other",pid=2,fd=4))'), undefined, 'listener ownership observation is missing, ambiguous or unsupported'],
    ['empty users', PROOF_SS.replace('("dockerd",pid=71,fd=3)', ''), undefined, 'listener ownership observation is missing, ambiguous or unsupported'],
    ['malformed owner', ACTIVATED_SS.replace('pid=1,fd=9', 'pid=1'), undefined, 'listener ownership observation is missing, ambiguous or unsupported'],
    ['truncated listener', ACTIVATED_SS.slice(0, -1), undefined, 'listener ownership observation is missing, ambiguous or unsupported'],
    ['oversized PID', ACTIVATED_SS.replace('pid=1,', 'pid=2147483648,'), undefined, 'listener ownership observation is missing, ambiguous or unsupported'],
    ['oversized FD', ACTIVATED_SS.replace('fd=9', 'fd=2147483648'), undefined, 'listener ownership observation is missing, ambiguous or unsupported'],
    ['partial stat', ACTIVATED_SS, SYSTEMD_PROC_STAT.split('\n').slice(0, 3).join('\n') + '\n', 'filesystem identity observation is unsupported or malformed'],
    ['truncated stat', ACTIVATED_SS, SYSTEMD_PROC_STAT.slice(0, -1), 'filesystem identity observation is unsupported or malformed'],
    ['malformed stat', ACTIVATED_SS, SYSTEMD_PROC_STAT.replace('40:1000:', '40:-1:'), 'filesystem identity observation is unsupported or malformed'],
  ]) {
    await t.test(name, async (t) => {
      const s = scenario(t);
      const scratch = proofTargets(s);
      passwordlessProof(s, owners);
      if (stat) s.state.privileged.stat = (args) => reply(0, args[4] === '/proc/1/fd/9' ? stat : DAEMON_PROC_STAT);
      const result = await s.cleanup(['23', '--scratch', scratch]);
      assertProofRetained(s, result, scratch);
      assert.equal(inner(result.out)[0], `retained scratch ${scratch}: docker failed: Docker filesystem relationship is unverifiable: ${reason}`);
    });
  }
});

test('ANTI-REGRESSION: passwordless Docker proof preserves caller identity and latches changes', async (t) => {
  for (const [name, caller, reason] of [
    ['caller namespace', SYSTEMD_CALLER_STAT.replace('40:1000:', '40:1001:'), 'systemd mount namespace differs from local process'],
    ['caller root', SYSTEMD_CALLER_STAT.replace('50:2:', '50:3:'), 'systemd root differs from local root'],
    ['caller executable', SYSTEMD_CALLER_STAT.replace('60:81:', '60:82:'), 'systemd executable differs from resolved executable'],
  ]) {
    await t.test(name, async (t) => {
      const s = scenario(t);
      const scratch = proofTargets(s);
      passwordlessProof(s);
      s.state.native.stat = (args) => reply(0, args.at(-1) === '/usr/lib/systemd/systemd' ? caller : CALLER_STAT);
      const result = await s.cleanup(['23', '--scratch', scratch]);
      assertProofRetained(s, result, scratch);
      assert.equal(inner(result.out)[0], `retained scratch ${scratch}: docker failed: Docker filesystem relationship is unverifiable: ${reason}`);
    });
  }
  for (const change of ['remove systemd', 'change systemd descriptor', 'change systemd identity', 'one failed recheck', 'one failed routed recheck']) {
    await t.test(change, async (t) => {
      const s = scenario(t);
      const scratch = proofTargets(s);
      if (change === 'one failed routed recheck') routedProof(s);
      else passwordlessProof(s);
      let failedReads = 0;
      s.state.onDocker = ([verb]) => {
        if (verb !== 'stop') return;
        if (change === 'remove systemd') s.state.privileged.ss = reply(0, PROOF_SS);
        if (change === 'change systemd descriptor') s.state.privileged.ss = reply(0, ACTIVATED_SS.replace('fd=9', 'fd=10'));
        if (change === 'change systemd identity') {
          s.state.native.stat = (args) => reply(0, args.at(-1) === '/usr/lib/systemd/systemd'
            ? SYSTEMD_CALLER_STAT.replace('60:81:', '60:82:') : CALLER_STAT);
          s.state.privileged.stat = (args) => reply(0, args[4] === '/proc/1/fd/9'
            ? SYSTEMD_PROC_STAT.replace('60:81:', '60:82:') : DAEMON_PROC_STAT);
        }
        if (change.startsWith('one failed')) s.state.privileged.ss = () => ++failedReads === 1 ? reply(1) : reply(0, ACTIVATED_SS);
      };
      const result = await s.cleanup(['23', '--scratch', scratch]);
      assert.equal(result.exitCode, 4);
      const reason = {
        'one failed recheck': 'native identity changed or became unreadable: passwordless listener observation was unavailable',
        'one failed routed recheck': `native identity changed or became unreadable: passwordless listener observation was unavailable: ${NO_NEW_PRIVS_CAUSE}`,
      }[change] ?? 'native identity changed since initial observation';
      assert.deepEqual(inner(result.out).filter((line) => line.startsWith('retained container ')), [
        `retained container aaaaaaaaaaaa: Docker filesystem relationship is unverifiable: ${reason}`,
      ]);
      assert.deepEqual(dockerCalls(s, 'stop'), [['docker', 'stop', ID_A]]);
      assert.deepEqual(dockerCalls(s, 'rm'), []);
      assert.ok(existsSync(scratch));
      assert.ok(existsSync(s.worktree));
      assertWorktreeNotRemoved(s);
      assert.equal(present(s.state.docker).containers[1].State.Running, true);
      if (change.startsWith('one failed')) assert.equal(failedReads, 1);
      assert.deepEqual(s.unexpected, []);
    });
  }
});

test('ANTI-REGRESSION: Docker privilege fallback is bounded and never prompts', async (t) => {
  for (const trigger of ['native success', 'ownerless', 'ownerless under no_new_privs']) {
    await t.test(trigger, async (t) => {
      const s = scenario(t);
      const scratch = proofTargets(s);
      if (trigger === 'ownerless') passwordlessProof(s);
      if (trigger === 'ownerless under no_new_privs') routedProof(s);
      const result = await s.cleanup(['23', '--scratch', scratch]);
      assert.equal(result.exitCode, 0, result.out.join('\n'));
      const sudo = s.executions.filter(({ command }) => command === '/usr/bin/sudo');
      const routes = s.executions.filter(({ command }) => command === '/usr/bin/systemd-run');
      const statuses = s.executions.filter(({ command, args }) => command === 'cat' && args[0] === '/proc/self/status');
      if (trigger === 'native success') assert.deepEqual([...sudo, ...routes, ...statuses], []);
      else {
        assert.equal(statuses.length, 1);
        const routed = trigger !== 'ownerless';
        assert.deepEqual(routed ? sudo : routes, []);
        for (const { args } of routes) assert.deepEqual(args.slice(0, ROUTE_PREFIX.length), ROUTE_PREFIX);
        // What sudo was asked to run: directly, or after the route's own flags.
        const asked = routed ? routes.map(({ args }) => args.slice(ROUTE_PREFIX.length)) : sudo.map(({ args }) => args);
        assert.ok(asked.length > 0);
        assert.deepEqual(asked[0], [...SUDO_PREFIX, '/usr/bin/ss', ...PROOF_VECTORS.ss]);
        for (const args of asked) {
          assert.deepEqual(args.slice(0, 6), SUDO_PREFIX);
          if (args[6] === '/usr/bin/stat') {
            assert.ok([DAEMON_PROC_VECTOR, SYSTEMD_PROC_VECTOR].some((vector) => JSON.stringify(vector) === JSON.stringify(args.slice(7))));
          }
        }
        assert.ok(s.executions.some(({ command, args }) => command === 'stat' && JSON.stringify(args) === JSON.stringify(CALLER_VECTOR)));
        assert.ok(s.executions.some(({ command, args }) => command === 'stat' && JSON.stringify(args) === JSON.stringify(SYSTEMD_CALLER_VECTOR)));
        const observations = s.executions.filter(({ command }) => command === 'ss');
        assert.equal(observations.length, 1, 'rechecks must pin privileged mode');
      }
      assert.deepEqual(s.unexpected, []);
    });
  }
  await t.test('native nonzero identity stat does not elevate', async (t) => {
    const s = scenario(t);
    const scratch = proofTargets(s);
    passwordlessProof(s);
    s.state.native.ss = PROOF_REPLIES.ss;
    s.state.native.stat = (args) => args.length === 12 ? reply(1)
      : reply(0, args.at(-1) === '/usr/lib/systemd/systemd' ? SYSTEMD_CALLER_STAT : CALLER_STAT);
    assertProofRetained(s, await s.cleanup(['23', '--scratch', scratch]), scratch);
    assert.deepEqual(s.executions.filter(({ command }) => command === '/usr/bin/sudo'), []);
    assert.deepEqual(s.executions.filter(({ command, args }) => command === 'stat' && args.length === 8), []);
  });
  for (const [name, native] of /** @type {Array<[string, Reply]>} */ ([
    ['absent native stat', { absent: true }], ['failed native execution', { failed: 'EACCES' }],
    ['malformed native stat', reply(0, 'partial\n')], ['native stderr', reply(0, PROOF_STAT, 'fixture warning')],
    ['native mismatch', reply(0, PROOF_STAT.replace('50:2:', '50:3:'))],
  ])) {
    await t.test(name, async (t) => {
      const s = scenario(t);
      const scratch = proofTargets(s);
      s.state.native.stat = native;
      assertProofRetained(s, await s.cleanup(['23', '--scratch', scratch]), scratch);
      assert.deepEqual(s.executions.filter(({ command }) => command === '/usr/bin/sudo'), []);
    });
  }
  for (const [name, result] of [
    ['absent', { absent: true }], ['denied', reply(1, '', 'fixture-secret')], ['failed', { failed: 'ETIMEDOUT' }],
    ['stderr', reply(0, ACTIVATED_SS, 'fixture warning')], ['partial', reply(0, 'u_str LISTEN\n')],
  ]) {
    for (const [mode, stage] of [['privileged', 'ss'], ['privileged', 'stat'], ['routed', 'ss'], ['routed', 'stat']]) {
      await t.test(`${mode} ${stage} ${name}`, async (t) => {
        const s = scenario(t);
        const scratch = proofTargets(s);
        if (mode === 'routed') routedProof(s);
        else passwordlessProof(s);
        s.state.privileged[stage] = stage === 'stat' && name === 'stderr' ? reply(0, DAEMON_PROC_STAT, 'fixture warning') : result;
        const observed = await s.cleanup(['23', '--scratch', scratch]);
        assertProofRetained(s, observed, scratch);
        const cause = mode === 'routed' ? `: ${NO_NEW_PRIVS_CAUSE}` : '';
        const reason = name === 'partial'
          ? stage === 'ss' ? 'listener ownership observation is missing, ambiguous or unsupported'
            : 'filesystem identity observation is unsupported or malformed'
          : stage === 'ss' ? `passwordless listener observation was unavailable${cause}`
            : `passwordless systemd filesystem identity observation was unavailable${cause}`;
        assert.equal(inner(observed.out)[0], `retained scratch ${scratch}: docker failed: Docker filesystem relationship is unverifiable: ${reason}`);
        if (mode === 'routed') assert.deepEqual(s.executions.filter(({ command }) => command === '/usr/bin/sudo'), []);
      });
    }
  }
  const UNFINISHED = 'process privilege status observation command did not complete cleanly';
  const MALFORMED = 'process privilege status observation is unsupported or malformed';
  for (const [name, status, reason] of [
    ['absent', { absent: true }, UNFINISHED], ['failed', { failed: 'EACCES' }, UNFINISHED], ['nonzero', reply(1), UNFINISHED],
    ['stderr', reply(0, PROCESS_STATUS, 'fixture warning'), UNFINISHED],
    ['missing flag', reply(0, PROCESS_STATUS.replace('NoNewPrivs:\t0\n', '')), MALFORMED],
    ['unknown flag value', reply(0, PROCESS_STATUS.replace('NoNewPrivs:\t0', 'NoNewPrivs:\t2')), MALFORMED],
    ['duplicate flag', reply(0, PROCESS_STATUS + 'NoNewPrivs:\t1\n'), MALFORMED],
    ['missing user', reply(0, PROCESS_STATUS.replace('Uid:\t4242\t4343\t4444\t4545\n', '')), MALFORMED],
    ['noncanonical user', reply(0, PROCESS_STATUS.replace('Uid:\t4242', 'Uid:\t04242')), MALFORMED],
    ['truncated', reply(0, PROCESS_STATUS.slice(0, -1)), MALFORMED],
  ]) {
    await t.test(`process status ${name}`, async (t) => {
      const s = scenario(t);
      const scratch = proofTargets(s);
      passwordlessProof(s);
      s.state.processStatus = status;
      const result = await s.cleanup(['23', '--scratch', scratch]);
      assertProofRetained(s, result, scratch);
      assert.equal(inner(result.out)[0], `retained scratch ${scratch}: docker failed: Docker filesystem relationship is unverifiable: ${reason}`);
      assert.deepEqual(s.executions.filter(({ command }) => ['/usr/bin/sudo', '/usr/bin/systemd-run'].includes(command)), []);
    });
  }
  for (const [name, baseline] of [['partial', reply(0, 'partial\n')], ['stderr', reply(0, CALLER_STAT, 'fixture warning')], ['nonzero', reply(1)]]) {
    await t.test(`privileged caller baseline ${name}`, async (t) => {
      const s = scenario(t);
      const scratch = proofTargets(s);
      passwordlessProof(s);
      s.state.native.stat = baseline;
      const result = await s.cleanup(['23', '--scratch', scratch]);
      assertProofRetained(s, result, scratch);
      const reason = name === 'partial' ? 'caller filesystem identity observation is unsupported or malformed'
        : 'caller filesystem identity observation command did not complete cleanly';
      assert.equal(inner(result.out)[0], `retained scratch ${scratch}: docker failed: Docker filesystem relationship is unverifiable: ${reason}`);
      assert.deepEqual(s.executions.filter(({ command }) => command === '/usr/bin/sudo').map(({ args }) => args),
        [[...SUDO_PREFIX, '/usr/bin/ss', ...PROOF_VECTORS.ss]]);
    });
  }
  await t.test('native mode never elevates a failed recheck', async (t) => {
    const s = scenario(t);
    const scratch = proofTargets(s);
    s.state.onDocker = ([verb]) => { if (verb === 'stop') s.state.native.stat = reply(1); };
    const result = await s.cleanup(['23', '--scratch', scratch]);
    assert.equal(result.exitCode, 4);
    assert.deepEqual(dockerCalls(s, 'stop'), [['docker', 'stop', ID_A]]);
    assert.deepEqual(dockerCalls(s, 'rm'), []);
    assert.ok(existsSync(scratch));
    assert.ok(existsSync(s.worktree));
    assertWorktreeNotRemoved(s);
    assert.deepEqual(s.executions.filter(({ command }) => command === '/usr/bin/sudo'), []);
  });
});

const nativeKey = (...argv) => JSON.stringify(argv);
const routedKey = (binary, operands) => nativeKey('/usr/bin/systemd-run', ...ROUTE_PREFIX, ...SUDO_PREFIX, binary, ...operands);
const ROUTED_SS = routedKey('/usr/bin/ss', PROOF_VECTORS.ss);
const ROUTED_STAT = routedKey('/usr/bin/stat', DAEMON_PROC_VECTOR);
// The child imports the command and answers every call from its reply table except a `cat` of its own process
// status, which runs for real so the kernel reports the flag; it prints what it saw as JSON.
const NO_NEW_PRIVS_CHILD = `
import { readFileSync } from 'node:fs';
const { target, replies, cli, lib } = JSON.parse(readFileSync(0, 'utf8'));
const { main } = await import(cli);
const { runCommand } = await import(lib);
const calls = [];
const unexpected = [];
const run = (command, args, options = {}) => {
  const key = JSON.stringify([command, ...args]);
  let result = key === JSON.stringify(['cat', '/proc/self/status']) ? runCommand(command, args, options) : replies[key];
  if (!result) {
    unexpected.push([command, ...args]);
    result = { status: 99, stdout: '', stderr: '' };
  }
  calls.push({ command, args, env: options.env, result });
  return result;
};
const out = [];
const exitCode = main(['--check', target], { run, output: { log: (line) => out.push(line), error: (line) => out.push(line) } });
process.stdout.write(JSON.stringify({ exitCode, out, calls, unexpected }));
`;

// `--check` of a fresh file in a child Node process that really carries no_new_privs, whose native listener shows no
// owner: { target, exitCode, out, calls, unexpected }, or undefined, after a skip, when no child can carry the flag.
function checkWithNoNewPrivs(t, overrides = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'closeout-cleanup-nnp-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const target = placeFile(join(root, 'scratch.txt'));
  const replies = {
    [nativeKey('docker', 'context', 'inspect', '--format', '{{json .Endpoints.docker}}')]: reply(0, JSON.stringify({ Host: PROOF_HOST })),
    [nativeKey('readlink', ...PROOF_VECTORS.readlink)]: PROOF_REPLIES.readlink,
    [nativeKey('sh', ...PROOF_VECTORS.sh)]: PROOF_REPLIES.sh,
    [nativeKey('ss', ...PROOF_VECTORS.ss)]: reply(0, OWNERLESS_SS),
    [nativeKey('stat', ...CALLER_VECTOR)]: reply(0, CALLER_STAT),
    [ROUTED_SS]: reply(0, PROOF_SS),
    [ROUTED_STAT]: reply(0, DAEMON_PROC_STAT),
    [nativeKey('docker', '--host', PROOF_HOST, 'container', 'ls', '--all', '--quiet', '--no-trunc')]: reply(0),
    [nativeKey('lsof', '-nP', '-Fpcfn', target)]: reply(1),
    [nativeKey('ps', '-ww', '-A', '-o', 'pid=', '-o', 'ppid=', '-o', 'pgid=', '-o', 'tpgid=', '-o', 'tty=', '-o', 'args=')]: reply(0, '      1       0       1      -1 ? /sbin/init\n'),
    ...overrides,
  };
  const request = {
    target, replies, cli: new URL('../closeout-cleanup.mjs', import.meta.url).href,
    lib: new URL('./closeout-cleanup.mjs', import.meta.url).href,
  };
  // The kernel hands the flag to every child, so a process that carries it needs no helper to pass it on.
  const carries = /^NoNewPrivs:\t1$/m.test(readFileSync('/proc/self/status', 'utf8'));
  const childArgs = ['--input-type=module', '-e', NO_NEW_PRIVS_CHILD];
  const child = spawnSync(carries ? process.execPath : 'setpriv', carries ? childArgs : ['--no-new-privs', process.execPath, ...childArgs], {
    input: JSON.stringify(request), env: { PATH: process.env.PATH }, encoding: 'utf8', timeout: 60_000,
  });
  if (/** @type {NodeJS.ErrnoException | undefined} */ (child.error)?.code === 'ENOENT') {
    t.skip('setpriv is not installed and this process lacks no_new_privs');
    return undefined;
  }
  assert.equal(child.status, 0, child.stderr);
  return { target, ...JSON.parse(child.stdout) };
}

// The kernel's own status line is the oracle that the child carried the flag, and the route never reaches sudo directly.
function assertRealFlagRoute(observed) {
  const status = observed.calls.find(({ command }) => command === 'cat');
  assert.equal(status.result.status, 0);
  assert.match(status.result.stdout, /^NoNewPrivs:\t1$/m);
  assert.deepEqual(observed.calls.filter(({ command }) => command === '/usr/bin/sudo'), []);
  for (const { env } of observed.calls.filter(({ command }) => command === '/usr/bin/systemd-run')) {
    assert.deepEqual(env, { PATH: process.env.PATH, LC_ALL: 'C', XDG_RUNTIME_DIR: `/run/user/${/** @type {() => number} */ (process.getuid)()}` });
  }
  assert.deepEqual(observed.unexpected, []);
}

const routedCalls = (observed) => observed.calls
  .filter(({ command }) => command === '/usr/bin/systemd-run').map(({ command, args }) => nativeKey(command, ...args));

test('ANTI-REGRESSION: real no_new_privs routes privileged Docker observation through the user service manager and names the flag when refused',
  { skip: process.platform !== 'linux' && 'no_new_privs is a Linux process flag' }, async (t) => {
    await t.test('routed observation clears the path', (t) => {
      const observed = checkWithNoNewPrivs(t);
      if (!observed) return;
      assert.equal(observed.exitCode, 0, observed.out.join('\n'));
      assert.deepEqual(observed.out, [`unused path ${observed.target}`, SUMMARY(1, 0, 0, 0)]);
      assert.deepEqual(routedCalls(observed), [ROUTED_SS, ROUTED_STAT, ROUTED_SS, ROUTED_STAT]);
      assertRealFlagRoute(observed);
    });
    await t.test('refused route names no_new_privs', (t) => {
      const observed = checkWithNoNewPrivs(t, {
        [ROUTED_SS]: reply(1, '', 'Failed to connect to user scope bus via local transport: No such file or directory\n'),
      });
      if (!observed) return;
      assert.equal(observed.exitCode, 4);
      assert.deepEqual(observed.out, [
        `unverifiable path ${observed.target}: docker failed: Docker filesystem relationship is unverifiable: passwordless listener observation was unavailable: ${NO_NEW_PRIVS_CAUSE}`,
        SUMMARY(0, 0, 0, 1),
      ]);
      assert.deepEqual(routedCalls(observed), [ROUTED_SS]);
      assertRealFlagRoute(observed);
    });
  });

test('Docker filesystem proof rejects incomplete, ambiguous or mismatched native observations', async (t) => {
  const cases = [];
  for (const [name, stage] of [
    ['readlink', 'socket path observation command did not complete cleanly'],
    ['sh', 'daemon executable lookup command did not complete cleanly'],
    ['ss', 'listener observation command did not complete cleanly'],
    ['stat', 'filesystem identity observation command did not complete cleanly'],
  ]) {
    for (const [kind, result] of [
      ['absent', { absent: true }], ['failed execution', { failed: 'EACCES' }],
      ['nonzero', reply(1)], ['stderr', reply(0, PROOF_REPLIES[name].stdout, 'fixture warning')],
    ]) cases.push([`${name} ${kind}`, (s) => { s.state.native[name] = result; }, stage]);
  }
  for (const [name, result, stage] of [
    ['failed context inspection', reply(1), 'endpoint inspection failed'], ['failed context execution', { failed: 'EACCES' }, 'endpoint inspection failed'],
    ['context stderr', reply(0, '{"Host":"unix:///fixture/proof.sock"}', 'warning'), 'endpoint inspection failed'],
    ['malformed JSON', reply(0, '{'), 'endpoint metadata is unreadable'], ['array metadata', reply(0, '[]'), 'endpoint metadata is unreadable'],
    ['null metadata', reply(0, 'null'), 'endpoint metadata is unreadable'], ['missing Host', reply(0, '{}'), 'endpoint metadata is unreadable'],
    ['non-string Host', reply(0, '{"Host":3}'), 'endpoint metadata is unreadable'], ['empty Host', reply(0, '{"Host":""}'), 'endpoint metadata is unreadable'],
    ['control-bearing Host', reply(0, JSON.stringify({ Host: 'unix:///fixture/proof.sock\n' })), 'endpoint metadata is unreadable'],
    ['credential-bearing remote endpoint', reply(0, '{"Host":"ssh://user:fixture-secret@remote.invalid"}'), 'unsupported endpoint'],
    ['TCP endpoint', reply(0, '{"Host":"tcp://127.0.0.1:2375"}'), 'unsupported endpoint'],
    ['abstract socket', reply(0, '{"Host":"unix://@abstract"}'), 'unsupported endpoint'],
    ['unnormalized socket', reply(0, '{"Host":"unix:///fixture/../proof.sock"}'), 'unsupported endpoint'],
    ['unsupported socket spelling', reply(0, '{"Host":"unix:///fixture/proof socket"}'), 'unsupported endpoint'],
  ]) cases.push([name, (s) => { s.state.metadata = result; }, stage]);
  for (const [name, stdout] of [
    ['missing listener', ''], ['duplicate listener', PROOF_SS + PROOF_SS],
    ['duplicate owner', PROOF_SS.replace('fd=3))', 'fd=3),("dockerd",pid=72,fd=4))')],
    ['missing owner', PROOF_SS.replace('users:(("dockerd",pid=71,fd=3)) ', '')],
    ['wrong local address', PROOF_SS.replace('/fixture/proof.sock', '/fixture/other.sock')],
    ['trailing field', PROOF_SS.replace('peers:', 'peers: extra:1')],
    ['truncated listener', PROOF_SS.slice(0, -1)],
    ['zero kernel inode', PROOF_SS.replace('700 *', '0 *')],
    ['zero filesystem inode', PROOF_SS.replace('ino:90', 'ino:0')],
    ['zero PID', PROOF_SS.replace('pid=71', 'pid=0')],
    ['oversized PID', PROOF_SS.replace('pid=71', 'pid=2147483648')],
    ['negative FD', PROOF_SS.replace('fd=3', 'fd=-1')],
    ['oversized FD', PROOF_SS.replace('fd=3', 'fd=2147483648')],
    ['duplicate identity', PROOF_SS.replace('peers:', 'ino:90 peers:')],
  ]) cases.push([name, (s) => { s.state.native.ss = reply(0, stdout); },
    name === 'missing owner' ? 'passwordless listener observation was unavailable' :
      'listener ownership observation is missing, ambiguous or unsupported']);
  for (const [name, stdout, stage] of [
    ['partial stat', PROOF_STAT.split('\n').slice(0, 7).join('\n') + '\n', 'filesystem identity observation is unsupported or malformed'],
    ['truncated stat', PROOF_STAT.slice(0, -1), 'filesystem identity observation is unsupported or malformed'],
    ['filesystem socket inode mismatch', PROOF_STAT.replace('100:90:', '100:91:'), 'filesystem socket inode does not match listener'],
    ['filesystem socket device mismatch', PROOF_STAT.replace('100:90:0:5', '100:90:0:6'), 'filesystem socket device does not match listener'],
    ['descriptor kernel-inode mismatch', PROOF_STAT.replace('10:700:', '10:90:'), 'socket descriptor does not match listener'],
    ['proxy named dockerd with different executed binary', PROOF_STAT.replace(/60:80:0:60:regular file\n$/, '60:81:0:60:regular file\n'), 'daemon executable differs from resolved executable'],
    ['different mount namespace', PROOF_STAT.replace('40:1000:', '40:1001:'), 'daemon mount namespace differs from local process'],
    ['different root', PROOF_STAT.replace('50:2:', '50:3:'), 'daemon root differs from local root'],
    ['wrong socket type', PROOF_STAT.replace('100:90:0:5:socket', '100:90:0:5:directory'), 'filesystem identity observation is unsupported or malformed'],
    ['unknown stat type', PROOF_STAT.replace('regular empty file', 'mystery'), 'filesystem identity observation is unsupported or malformed'],
    ['unsafe stat integer', PROOF_STAT.replace('100:90:', '100:-90:'), 'filesystem identity observation is unsupported or malformed'],
  ]) cases.push([name, (s) => { s.state.native.stat = reply(0, stdout); }, stage]);
  cases.push(['unresolved canonical path', (s) => { s.state.native.readlink = reply(0, '/fixture/../proof.sock\n'); }, 'socket path observation is unsupported or malformed']);
  cases.push(['multiple canonical paths', (s) => { s.state.native.readlink = reply(0, '/fixture/proof.sock\n/fixture/other.sock\n'); }, 'socket path observation is unsupported or malformed']);
  cases.push(['relative daemon executable', (s) => { s.state.native.sh = reply(0, 'dockerd\n'); }, 'daemon executable observation is unsupported or malformed']);
  cases.push(['Darwin Docker-present refusal', () => {}, 'unsupported endpoint', { platform: 'darwin' }]);
  for (const [name, configure, stage, seams] of cases) {
    await t.test(name, async (t) => {
      const s = scenario(t);
      const target = placeFile(join(s.root, 'scratch', 'proof.txt'));
      present(s.state.docker).containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(s.worktree)] })];
      configure(s);
      const result = await s.cleanup(['23', '--scratch', target], seams);
      assert.equal(result.exitCode, 4);
      const reason = `Docker filesystem relationship is unverifiable: ${stage}`;
      assert.deepEqual(result.out, framed([
        `retained scratch ${target}: docker failed: ${reason}`,
        `retained worktree ${s.worktree}: docker failed: ${reason}`,
        'retained branch job/23: its worktree is retained',
        'closeout-cleanup: 0 removed, 3 retained',
      ]));
      assert.doesNotMatch(result.out.join('\n'), /fixture-secret|remote\.invalid|fixture warning/);
      assert.ok(existsSync(target));
      assert.ok(existsSync(s.worktree));
      assertWorktreeNotRemoved(s);
      assert.equal(s.state.branch, true);
      assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
      assert.deepEqual(s.unexpected, []);
    });
  }
});

test('Docker cleanup pins its endpoint after selection', async (t) => {
  const s = scenario(t);
  const capturedPath = { ...process.env }.PATH;
  let selections = 0;
  s.state.metadata = () => reply(0, JSON.stringify({ Host: ++selections === 1 ? PROOF_HOST : 'ssh://changed.invalid' }));
  present(s.state.docker).containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(s.worktree)] })];
  const result = await s.cleanup();
  assert.equal(result.exitCode, 0);
  assert.equal(selections, 1);
  const actions = s.executions.filter(({ command, args }) => command === 'docker' && args[0] !== 'context');
  assert.deepEqual(actions.map(({ args }) => args), [
    ['--host', PROOF_HOST, 'container', 'ls', '--all', '--quiet', '--no-trunc'],
    ['--host', PROOF_HOST, 'inspect', '--type', 'container', '--format', '{{json .}}', ID_A],
    ['--host', PROOF_HOST, 'stop', ID_A], ['--host', PROOF_HOST, 'rm', ID_A],
  ]);
  for (const { env } of actions) {
    assert.equal(env.DOCKER_CONTEXT, undefined);
    assert.equal(env.DOCKER_HOST, undefined);
    assert.equal(env.DOCKER_CONFIG, process.env.DOCKER_CONFIG);
    assert.equal(env.PATH, capturedPath);
  }
  assert.deepEqual(s.unexpected, []);
});

test('Docker adapter decodes inventory and action replies', (t) => { // existing behaviour
  withoutDockerSelection(() => {
    const absent = scenario(t);
    absent.state.docker = null;
    const missing = dockerSnapshot({ run: absent.run, platform: 'linux', home: absent.root });
    assert.equal(missing.absent, true);
    assert.equal(missing.verify(), null);

    const s = scenario(t);
    const docker = present(s.state.docker);
    docker.ls = reply(1, '', 'daemon unavailable\n');
    assert.deepEqual(dockerSnapshot({ run: s.run, platform: 'linux', home: s.root }), { failure: 'daemon unavailable' });
    delete docker.ls;
    const record = containerRecord(ID_A, { running: true, mounts: [bindMount(s.worktree)] });
    docker.containers = [record];
    docker.vanished = [ID_B];
    const snapshot = dockerSnapshot({ run: s.run, platform: 'linux', home: s.root });
    assert.deepEqual(snapshot.records, [record]);
    docker.inspect = reply(0, 'not JSON\n');
    assert.deepEqual(dockerSnapshot({ run: s.run, platform: 'linux', home: s.root }), {
      failure: 'docker inspect printed a line that is not JSON',
    });
    delete docker.inspect;

    const desktop = desktopScenario(t);
    const device = '/host_mnt/fixture/site';
    mountVolumes(desktop, { v: volumeInspect('v', bindOptions(device)) });
    const translated = dockerSnapshot({ run: desktop.run, platform: 'darwin', home: desktop.root });
    assert.deepEqual(translated.sources(translated.records[0]), [{ hostPath: '/fixture/site' }]);
    assert.deepEqual(translated.volumeDevices(translated.records[0]), [device]);

    assert.deepEqual(snapshot.containerStep('stop', ID_A), { outcome: 'done' });
    assert.equal(snapshot.reinspectStopped([ID_A]), null);
    record.State.Status = 'running';
    assert.deepEqual(snapshot.reinspectStopped([ID_A]), { id: ID_A, liveness: 'live' });
    record.State.Status = 'exited';
    docker.refuse = { stop: 'permission denied\n' };
    assert.deepEqual(snapshot.containerStep('stop', ID_A), { outcome: 'failed', description: 'permission denied' });
    const override = (command, args, options) => {
      if (command === 'docker' && args.includes('{{json .State}}')) return reply(0, 'not JSON\n');
      if (command === 'docker' && args[2] === 'stop') return reply(1, '', `Error response from daemon: No such container: ${ID_A}\n`);
      return s.run(command, args, options);
    };
    const overridden = dockerSnapshot({ run: override, platform: 'linux', home: s.root });
    assert.deepEqual(overridden.containerStep('stop', ID_A), { outcome: 'vanished' });
    assert.deepEqual(overridden.reinspectStopped([ID_A]), { unverifiable: 'docker printed a state that is not JSON' });
    assert.deepEqual(s.unexpected, []);
    assert.deepEqual(desktop.unexpected, []);
  });
});

test('Docker adapter latches a changed filesystem identity', (t) => { // existing behaviour
  const s = scenario(t);
  withoutDockerSelection(() => {
    const snapshot = dockerSnapshot({ run: s.run, platform: 'linux', home: s.root });
    assert.deepEqual(snapshot.records, []);
    assert.equal(snapshot.verify(), null);
    s.state.native.ss = reply(0, PROOF_SS.replace('700 *', '701 *'));
    s.state.native.stat = reply(0, PROOF_STAT.replace('10:700:', '10:701:'));
    const reason = 'Docker filesystem relationship is unverifiable: native identity changed since initial observation';
    assert.equal(snapshot.verify(), reason);
    s.state.native.ss = PROOF_REPLIES.ss;
    s.state.native.stat = PROOF_REPLIES.stat;
    const observations = s.calls.filter(([name]) => name === 'ss' || name === 'stat').length;
    assert.equal(snapshot.verify(), reason);
    assert.equal(s.calls.filter(([name]) => name === 'ss' || name === 'stat').length, observations);
    assert.deepEqual(s.unexpected, []);
  });
});

test('Docker cleanup retains remaining targets when filesystem proof changes', async (t) => {
  await t.test('after a verified stop', async (t) => {
    const s = scenario(t);
    const scratch = placeFile(join(s.root, 'scratch', 'proof.txt'));
    present(s.state.docker).containers = [
      containerRecord(ID_A, { running: true, mounts: [bindMount(s.worktree)] }),
      containerRecord(ID_B, { running: true, mounts: [bindMount(s.mainDir)] }),
    ];
    s.state.onDocker = ([verb]) => {
      if (verb === 'stop') s.state.native.ss = reply(0, PROOF_SS.replace('700 *', '701 *'));
    };
    const result = await s.cleanup(['23', '--scratch', scratch]);
    assert.equal(result.exitCode, 4);
    assert.equal(dockerCalls(s, 'stop').length, 1);
    assert.deepEqual(dockerCalls(s, 'rm'), []);
    const docker = present(s.state.docker);
    assert.equal(docker.containers[0].State.Running, false);
    assert.equal(docker.containers[1].State.Running, true);
    const reason = 'Docker filesystem relationship is unverifiable: native identity changed or became unreadable: socket descriptor does not match listener';
    assert.deepEqual(inner(result.out).filter((line) => line.startsWith('retained container ')), [
      `retained container aaaaaaaaaaaa: ${reason}`,
    ]);
    assert.doesNotMatch(result.out.join('\n'), /bbbbbbbbbbbb/);
    assert.equal(inner(result.out).at(-1), 'closeout-cleanup: 0 removed, 4 retained');
    assert.deepEqual(inner(result.out).filter((line) => line.startsWith('unverifiable remaining container relationships:')), [
      `unverifiable remaining container relationships: ${reason}`,
    ]);
    assert.ok(existsSync(scratch));
    assert.ok(existsSync(s.worktree));
    assertWorktreeNotRemoved(s);
    assert.match(result.out.join('\n'), /native identity changed/);
    assert.doesNotMatch(result.out.join('\n'), /removed container|removed scratch|removed worktree|removed branch/);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test('valid changed fingerprint is retained', async (t) => {
    const s = scenario(t);
    const scratch = placeFile(join(s.root, 'scratch', 'proof.txt'));
    present(s.state.docker).containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(s.worktree)] })];
    s.state.onDocker = ([verb]) => {
      if (verb === 'stop') {
        s.state.native.ss = reply(0, PROOF_SS.replace('700 *', '701 *'));
        s.state.native.stat = reply(0, PROOF_STAT.replace('10:700:', '10:701:'));
      }
    };
    const result = await s.cleanup(['23', '--scratch', scratch]);
    const reason = 'Docker filesystem relationship is unverifiable: native identity changed since initial observation';
    assert.equal(result.exitCode, 4);
    assert.deepEqual(result.out, framed([
      `retained container aaaaaaaaaaaa: ${reason}`,
      `retained scratch ${scratch}: ${reason}`,
      `retained worktree ${s.worktree}: ${reason}`,
      'retained branch job/23: its worktree is retained',
      'closeout-cleanup: 0 removed, 4 retained',
    ]));
    assert.equal(dockerCalls(s, 'stop').length, 1);
    assert.deepEqual(dockerCalls(s, 'rm'), []);
    assert.equal(present(s.state.docker).containers[0].State.Running, false);
    assert.ok(existsSync(scratch));
    assert.ok(existsSync(s.worktree));
    assertWorktreeNotRemoved(s);
    assert.equal(s.state.branch, true);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test('first failed recheck stays latched', async (t) => {
    const s = scenario(t);
    const scratch = placeFile(join(s.root, 'scratch', 'proof.txt'));
    let observations = 0;
    present(s.state.docker).containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(s.worktree)] })];
    s.state.onDocker = ([verb]) => {
      if (verb === 'stop') {
        s.state.native.ss = () => ++observations === 1 ? reply(1, 'fixture-secret', 'fixture warning') : PROOF_REPLIES.ss;
      }
    };
    const result = await s.cleanup(['23', '--scratch', scratch]);
    const reason = 'Docker filesystem relationship is unverifiable: native identity changed or became unreadable: listener observation command did not complete cleanly';
    assert.equal(result.exitCode, 4);
    assert.equal(observations, 1);
    assert.deepEqual(result.out, framed([
      `retained container aaaaaaaaaaaa: ${reason}`,
      `retained scratch ${scratch}: ${reason}`,
      `retained worktree ${s.worktree}: ${reason}`,
      'retained branch job/23: its worktree is retained',
      'closeout-cleanup: 0 removed, 4 retained',
    ]));
    assert.equal(dockerCalls(s, 'stop').length, 1);
    assert.deepEqual(dockerCalls(s, 'rm'), []);
    assert.equal(present(s.state.docker).containers[0].State.Running, false);
    assert.ok(existsSync(scratch));
    assert.ok(existsSync(s.worktree));
    assertWorktreeNotRemoved(s);
    assert.equal(s.state.branch, true);
    assert.deepEqual(s.unexpected, []);
  });
  for (const boundary of ['scratch use check', 'worktree use check', 'worktree status', 'branch deletion']) {
    await t.test(boundary, async (t) => {
      const s = scenario(t);
      const scratch = placeFile(join(s.root, 'scratch', 'proof.txt'));
      const change = () => { s.state.native.stat = reply(0, PROOF_STAT.replace('50:2:', '50:3:')); };
      if (boundary.includes('use check')) s.state.onPs = change;
      if (boundary === 'worktree status') s.state.onStatus = change;
      if (boundary === 'branch deletion') s.state.onWorktreeRemoved = change;
      const result = await s.cleanup(boundary === 'scratch use check' ? ['23', '--scratch', scratch] : ['23']);
      assert.equal(result.exitCode, 4);
      const reason = 'Docker filesystem relationship is unverifiable: native identity changed or became unreadable: daemon root differs from local root';
      let subject = `worktree ${s.worktree}`;
      if (boundary === 'scratch use check') subject = `scratch ${scratch}`;
      if (boundary === 'branch deletion') subject = 'branch job/23';
      assert.ok(inner(result.out).includes(`retained ${subject}: ${reason}`));
      assert.equal(s.state.branch, true);
      if (boundary === 'scratch use check') assert.ok(existsSync(scratch));
      if (boundary === 'branch deletion') {
        assert.equal(existsSync(s.worktree), false);
        assert.ok(inner(result.out).includes(`removed worktree ${s.worktree}`));
      } else assertWorktreeNotRemoved(s);
      assert.deepEqual(s.unexpected, []);
    });
  }
});

test('check mode reports an unverified Docker filesystem relationship', async (t) => {
  const s = scenario(t);
  const target = placeFile(join(s.root, 'scratch', 'proof.txt'));
  s.state.native.stat = reply(0, PROOF_STAT.replace('50:2:', '50:3:'));
  const result = await s.cleanup(['--check', target]);
  assert.equal(result.exitCode, 4);
  assert.equal(result.out[0], `unverifiable path ${target}: docker failed: Docker filesystem relationship is unverifiable: daemon root differs from local root`);
  assert.equal(result.out.at(-1), SUMMARY(0, 0, 0, 1));
  assert.ok(existsSync(target));
  assertNothingChanged(s);
});

test('the CLI removes verified-local Docker containers and job targets through real git', { skip: process.platform !== 'linux' && 'Docker-present CLI proof requires native Linux' }, (t) => {
  const f = cliFixture(t, DOCKER_ONE);
  const record = containerRecord('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', {
    running: true, mounts: [bindMount(f.worktree)],
  });
  const result = f.cleanup({ FIXTURE_RECORD: JSON.stringify(record) });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(result.stderr, '');
  assert.equal(result.stdout, cliFramed([
    'removed container aaaaaaaaaaaa', `removed scratch ${f.scratch}`, `removed worktree ${f.worktree}`,
    'removed branch job/23', 'closeout-cleanup: 4 removed, 0 retained',
  ]));
  assert.deepEqual(f.dockerCalls().filter((call) => / (?:stop|rm) /.test(call)), [
    '--host unix:///fixture/proof.sock stop aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    '--host unix:///fixture/proof.sock rm aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  ]);
  assert.equal(existsSync(f.scratch), false);
  assert.equal(existsSync(f.worktree), false);
  assert.equal(f.registered(), false);
  assert.equal(f.branchStatus(), 1);
});

test('ANTI-REGRESSION: the CLI retains a real worktree and branch under a running container bound above it and does not stop it', { skip: process.platform !== 'linux' && 'Docker-present CLI proof requires native Linux' }, (t) => {
  const f = cliFixture(t, DOCKER_ONE);
  const record = containerRecord('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', {
    running: true, mounts: [bindMount(dirname(f.worktree))],
  });
  const result = f.cleanup({ FIXTURE_RECORD: JSON.stringify(record) });
  assert.equal(result.stderr, '');
  assert.equal(result.stdout, cliFramed([
    `retained scratch ${f.scratch}: container aaaaaaaaaaaa binds it`,
    `retained worktree ${f.worktree}: container aaaaaaaaaaaa binds a parent folder of it`,
    'retained branch job/23: its worktree is retained', 'closeout-cleanup: 0 removed, 3 retained',
  ]));
  assert.equal(result.status, 4);
  assert.deepEqual(f.dockerCalls().filter((call) => / (?:stop|rm) /.test(call)), []);
  assert.ok(existsSync(f.worktree));
  assert.equal(f.registered(), true);
  assert.equal(f.branchStatus(), 0);
});

test('native Linux socket observations bind a listener to its descriptor and filesystem view', { skip: process.platform !== 'linux' && 'native socket observations require Linux' }, async (t) => {
  // A long system temporary-directory path can exceed Unix socket limits.
  const root = realpathSync(mkdtempSync(join('/tmp', 'closeout-cleanup-native-')));
  const directory = join(root, 'real');
  const alias = join(root, 'alias');
  mkdirSync(directory);
  symlinkSync('real', alias, 'dir');
  const socket = join(alias, 'proof.sock');
  const canonicalSocket = join(directory, 'proof.sock');
  const target = placeFile(join(root, 'scratch.txt'));
  const server = createServer();
  await /** @type {Promise<void>} */ (new Promise((resolve, reject) => { server.once('error', reject); server.listen(socket, resolve); }));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    rmSync(root, { recursive: true, force: true });
  });
  let executable = process.execPath;
  const observations = [];
  const run = (command, args, options) => {
    if (command === 'docker') {
      if (args.join(' ') === 'context inspect --format {{json .Endpoints.docker}}') return reply(0, JSON.stringify({ Host: `unix://${socket}` }));
      assert.deepEqual(args, ['--host', `unix://${canonicalSocket}`, 'container', 'ls', '--all', '--quiet', '--no-trunc']);
      return reply(0);
    }
    if (command === 'sh') {
      assert.deepEqual(args, ['-c', 'command -v dockerd']);
      return reply(0, `${executable}\n`);
    }
    if (command === 'lsof') return reply(1);
    if (command === 'ps') return reply(0, '1 0 1 -1 /sbin/init\n');
    const result = runCommand(command, args, options);
    observations.push({ command, args, result });
    return result;
  };
  const invoke = () => {
    const out = [];
    const err = [];
    const exitCode = withoutDockerSelection(() => main(['--check', target], {
      run, platform: 'linux', output: { log: (line) => out.push(line), error: (line) => err.push(line) },
    }));
    return { exitCode, out, err };
  };
  const positive = invoke();
  const unavailable = observations.find(({ result }) => result.absent || result.failed || result.status !== 0 || result.stderr);
  if (unavailable) {
    t.skip(`native ${unavailable.command} tools/permissions unavailable`);
    return;
  }
  // Missing ownership is a permission limit; a different complete native shape must fail visibly, never skip.
  if (observations.some(({ command, result }) => command === 'ss' && result.stdout !== '' && !result.stdout.includes('users:'))) {
    t.skip('native socket ownership unavailable');
    return;
  }
  assert.deepEqual(positive, { exitCode: 0, out: [`unused path ${target}`, SUMMARY(1, 0, 0, 0)], err: [] },
    JSON.stringify(observations.map(({ command, result }) => ({
      command, status: result.status, absent: result.absent, failed: result.failed,
      stdoutFirst2048: result.stdout?.slice(0, 2048), stderrFirst512: result.stderr?.slice(0, 512),
    }))));
  for (const { args } of observations.filter(({ command }) => command === 'ss')) {
    assert.deepEqual(args, ['-H', '-xlnpe', '(', 'src', socket, 'or', 'src', canonicalSocket, ')']);
  }
  assert.ok(observations.some(({ command }) => command === 'stat'));
  const positiveStats = observations.filter(({ command }) => command === 'stat').length;
  executable = '/bin/sh';
  const negative = invoke();
  assert.equal(negative.exitCode, 4);
  assert.match(negative.out[0], /^unverifiable path .*Docker filesystem relationship is unverifiable/);
  assert.ok(observations.filter(({ command }) => command === 'stat').length > positiveStats);
  assert.ok(existsSync(target));
});


test('ANTI-REGRESSION: optional socket shutdown markers never replace filesystem identity', async (t) => {
  for (const [name, marker, admitted, foreignDescriptor] of /** @type {Array<[string, string, boolean, boolean]>} */ ([
    ['absent marker', '', true, false],
    ['bidirectional marker', '<->', true, false],
    ['left marker', '<--', true, false],
    ['right marker', '-->', true, false],
    ['closed marker', '---', true, false],
    ['unknown marker', '<?>', false, false],
    ['absent marker with foreign descriptor', '', false, true],
  ])) {
    await t.test(name, async (t) => {
      const s = scenario(t);
      const scratch = placeFile(join(s.root, 'scratch', 'proof.txt'));
      present(s.state.docker).containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(s.worktree)] })];
      s.state.native.ss = reply(0, PROOF_SS.replace('<-> ', marker ? `${marker} ` : ''));
      if (foreignDescriptor) {
        s.state.native.stat = reply(0, PROOF_STAT.replace('10:700:0:10:socket', '10:701:0:10:socket'));
      }
      const result = await s.cleanup(['23', '--scratch', scratch]);
      assert.deepEqual(result.err, []);
      if (admitted) {
        assert.equal(result.exitCode, 0);
        assert.deepEqual(dockerCalls(s, 'stop'), [['docker', 'stop', ID_A]]);
        assert.deepEqual(dockerCalls(s, 'rm'), [['docker', 'rm', ID_A]]);
        assert.equal(existsSync(scratch), false);
        assert.equal(existsSync(s.worktree), false);
        assert.equal(s.state.branch, false);
      } else {
        assert.equal(result.exitCode, 4);
        assert.match(result.out.join('\n'), /Docker filesystem relationship is unverifiable/);
        assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
        assert.ok(existsSync(scratch));
        assert.ok(existsSync(s.worktree));
        assertWorktreeNotRemoved(s);
      }
      assert.deepEqual(s.unexpected, []);
    });
  }
});


test('ANTI-REGRESSION: Docker socket device encodings preserve filesystem identity', async (t) => {
  for (const [name, printedDevice, socketRow, admitted] of /** @type {Array<[string, string, string, boolean]>} */ ([
    ['hosted physical device', '0/2049', '2049:95390:8:1:socket', true],
    ['high minor bit', '1/2048', '1050624:95390:8:256:socket', true],
    ['full 32-bit boundary', '4095/1048575', '4294967295:95390:4095:1048575:socket', true],
    ['foreign major', '0/2049', '2305:95390:9:1:socket', false],
    ['foreign minor', '0/2049', '2050:95390:8:2:socket', false],
    ['printed major overflow', '4096/2049', '2049:95390:8:1:socket', false],
    ['printed minor overflow', '0/1050625', '2049:95390:8:1:socket', false],
  ])) {
    await t.test(name, async (t) => {
      const s = scenario(t);
      const scratch = placeFile(join(s.root, 'scratch', 'proof.txt'));
      present(s.state.docker).containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(s.worktree)] })];
      s.state.native.ss = reply(0, PROOF_SS.replace('700 *', '17069 *')
        .replace('ino:90', 'ino:95390').replace('dev:0/5', `dev:${printedDevice}`));
      s.state.native.stat = reply(0, PROOF_STAT.replace('100:90:0:5:socket', socketRow)
        .replace('10:700:0:10:socket', '9:17069:0:9:socket'));
      const result = await s.cleanup(['23', '--scratch', scratch]);
      assert.deepEqual(result.err, []);
      assert.deepEqual(s.unexpected, []);
      if (admitted) {
        assert.equal(result.exitCode, 0, result.out.join('\n'));
        assert.deepEqual(dockerCalls(s, 'stop'), [['docker', 'stop', ID_A]]);
        assert.deepEqual(dockerCalls(s, 'rm'), [['docker', 'rm', ID_A]]);
        assert.ok(s.calls.findIndex(([name, , , verb]) => name === 'docker' && verb === 'stop') <
          s.calls.findIndex(([name, , , verb]) => name === 'docker' && verb === 'rm'));
        assert.equal(existsSync(scratch), false);
        assert.equal(existsSync(s.worktree), false);
        assert.equal(s.state.branch, false);
      } else {
        assert.equal(result.exitCode, 4);
        assert.match(result.out.join('\n'), /Docker filesystem relationship is unverifiable/);
        assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
        assert.ok(existsSync(scratch));
        assert.ok(existsSync(s.worktree));
        assertWorktreeNotRemoved(s);
      }
    });
  }
});

// Codex's desktop app puts a worktree at <root>/<name>/<repository> beside an empty marker in the outer <name> folder.
const CODEX_MARKER = '.codex-worktree-name';

function codexScenario(t, worktreeParts = ['.codex', 'worktrees', 'job-23', 'repository']) {
  const s = scenario(t, worktreeParts);
  const outer = dirname(s.worktree);
  const marker = join(outer, CODEX_MARKER);
  writeFileSync(marker, '');
  return { ...s, outer, marker };
}

// Runs `act` once, on the first process listing after the worktree is gone: the outer folder's own process check.
function afterWorktreeRemoved(s, act) {
  let done = false;
  s.state.onPs = () => {
    if (done || existsSync(s.worktree)) return;
    done = true;
    act();
  };
}

test('a removed Codex worktree takes its outer folder when only the empty marker is left', { skip: SKIP_POSIX }, async (t) => {
  const s = codexScenario(t);
  assert.deepEqual(await s.cleanup(), {
    exitCode: 0,
    out: framed([`removed worktree ${s.worktree}`, `removed outer folder ${s.outer}`, 'removed branch job/23', 'closeout-cleanup: 3 removed, 0 retained']),
    err: [],
  });
  assert.equal(existsSync(s.outer), false);
  assert.ok(existsSync(join(s.root, '.codex', 'worktrees')));
  assert.deepEqual(s.unexpected, []);
});

test('the CLI removes a real Codex worktree and its outer folder from the root CODEX_HOME names', { skip: process.platform !== 'linux' && 'Docker-present CLI proof requires native Linux' }, (t) => {
  const f = cliFixture(t, DOCKER_EMPTY, {}, ['codex-home', 'worktrees', 'job-23', 'repository']);
  const outer = dirname(f.worktree);
  writeFileSync(join(outer, CODEX_MARKER), '');
  const codexHome = join(dirname(f.repository), 'codex-home');
  const run = f.cleanup({ CODEX_HOME: codexHome });
  assert.equal(run.stderr, '');
  assert.equal(run.stdout, cliFramed([
    `removed scratch ${f.scratch}`, `removed worktree ${f.worktree}`, `removed outer folder ${outer}`, 'removed branch job/23',
    'closeout-cleanup: 4 removed, 0 retained',
  ]));
  assert.equal(run.status, 0);
  assert.equal(existsSync(outer), false);
  assert.ok(existsSync(join(codexHome, 'worktrees')));
  assert.equal(f.registered(), false);
  assert.equal(f.branchStatus(), 1);
});

test('ANTI-REGRESSION: a Codex outer folder holding anything but its empty marker is kept and reported', { skip: SKIP_POSIX }, async (t) => {
  const markerReason = `its ${CODEX_MARKER} is not an empty file`;
  const changed = 'it changed during the checks';
  const marked = (s) => assert.ok(existsSync(s.marker));
  const cases = [
    { name: 'a directory', reason: 'holds "other-repo"',
      place: (s) => mkdirSync(join(s.outer, 'other-repo')),
      check: (s) => assert.ok(lstatSync(join(s.outer, 'other-repo')).isDirectory()) },
    { name: 'two files', reason: 'holds "alpha.txt" and 1 more',
      place: (s) => { placeFile(join(s.outer, 'zeta.txt')); placeFile(join(s.outer, 'alpha.txt')); },
      check: (s) => { assert.ok(existsSync(join(s.outer, 'zeta.txt'))); assert.ok(existsSync(join(s.outer, 'alpha.txt'))); } },
    { name: 'a newline in a name', reason: 'holds "line\\nbreak"',
      place: (s) => placeFile(join(s.outer, 'line\nbreak')),
      check: (s) => assert.ok(existsSync(join(s.outer, 'line\nbreak'))) },
    { name: 'a marker holding text', reason: markerReason,
      place: (s) => writeFileSync(s.marker, 'x'),
      check: (s) => assert.equal(readFileSync(s.marker, 'utf8'), 'x') },
    { name: 'a marker that is a symbolic link', reason: markerReason,
      place: (s) => {
        const target = join(s.root, 'empty.txt');
        writeFileSync(target, '');
        rmSync(s.marker);
        symlinkSync(target, s.marker);
      },
      check: (s) => { assert.ok(lstatSync(s.marker).isSymbolicLink()); assert.ok(existsSync(join(s.root, 'empty.txt'))); } },
    { name: 'a marker that is an empty FIFO', reason: markerReason,
      place: (s) => {
        rmSync(s.marker);
        assert.equal(spawnSync('mkfifo', [s.marker]).status, 0);
      },
      check: (s) => assert.ok(lstatSync(s.marker).isFIFO()) },
    { name: 'a process using the folder', reason: 'pid 4242 (bash) uses it',
      place: (s) => { present(s.state.lsof).open = [{ pid: 4242, command: 'bash', name: s.outer }]; },
      check: marked },
    { name: 'the folder gone after the worktree is', reason: 'could not be read: ENOENT',
      place: (s) => { s.state.onWorktreeRemoved = () => rmSync(s.outer, { recursive: true }); },
      check: (s) => assert.equal(existsSync(s.outer), false) },
    { name: 'late: the folder renamed and its name linked to it', reason: changed,
      late: (s) => { renameSync(s.outer, join(s.root, 'elsewhere')); symlinkSync(join(s.root, 'elsewhere'), s.outer); },
      check: (s) => { assert.ok(existsSync(join(s.root, 'elsewhere', CODEX_MARKER))); assert.ok(lstatSync(s.outer).isSymbolicLink()); } },
    { name: 'late: the folder renamed and another made at its name', reason: changed,
      late: (s) => { renameSync(s.outer, join(s.root, 'elsewhere')); mkdirSync(s.outer); writeFileSync(s.marker, ''); },
      check: (s) => { assert.ok(existsSync(join(s.root, 'elsewhere', CODEX_MARKER))); marked(s); } },
    { name: 'late: text written into the marker', reason: markerReason,
      late: (s) => writeFileSync(s.marker, 'x'),
      check: (s) => assert.equal(readFileSync(s.marker, 'utf8'), 'x') },
    { name: 'late: another empty file renamed over the marker', reason: changed,
      late: (s) => { const next = join(s.outer, '.next'); writeFileSync(next, ''); renameSync(next, s.marker); },
      check: (s) => assert.equal(readFileSync(s.marker, 'utf8'), '') },
    { name: 'late: a file added', reason: 'holds "late.txt"',
      late: (s) => writeFileSync(join(s.outer, 'late.txt'), 'x'),
      check: (s) => { marked(s); assert.ok(existsSync(join(s.outer, 'late.txt'))); } },
  ];
  for (const { name, reason, place, late, check } of cases) {
    await t.test(name, async (t) => {
      const s = codexScenario(t);
      place?.(s);
      if (late) afterWorktreeRemoved(s, () => late(s));
      assert.deepEqual(await s.cleanup(), {
        exitCode: 4,
        out: framed([`removed worktree ${s.worktree}`, `retained outer folder ${s.outer}: ${reason}`, 'removed branch job/23', 'closeout-cleanup: 2 removed, 1 retained']),
        err: [],
      });
      check(s);
      assert.deepEqual(s.unexpected, []);
    });
  }
});

test('a retained Codex worktree leaves its outer folder untouched', { skip: SKIP_POSIX }, async (t) => {
  const s = codexScenario(t);
  s.state.status = '?? notes.txt\0';
  assertWorktreeRetained(s, await s.cleanup(), 'git status lists "?? notes.txt"');
  assert.equal(readFileSync(s.marker, 'utf8'), '');
});

test('ANTI-REGRESSION: a parent folder outside the Codex worktree root is untouched, stray marker and all', { skip: SKIP_POSIX }, async (t) => {
  const s = scenario(t, ['.claude', 'worktrees', 'job-23']);
  const outer = dirname(s.worktree);
  const marker = join(outer, CODEX_MARKER);
  writeFileSync(marker, '');
  assert.deepEqual(await s.cleanup(['23']), {
    exitCode: 0,
    out: framed([...jobRemoved(s), 'closeout-cleanup: 2 removed, 0 retained']),
    err: [],
  });
  assert.ok(existsSync(outer));
  assert.ok(existsSync(marker));
  assert.deepEqual(s.unexpected, []);
});

test('ANTI-REGRESSION: a failed Docker recheck keeps the Codex outer folder and the branch', { skip: SKIP_POSIX }, async (t) => {
  const reason = 'Docker filesystem relationship is unverifiable: native identity changed or became unreadable: daemon root differs from local root';
  for (const boundary of ['worktree removal', 'outer folder process check']) {
    await t.test(boundary, async (t) => {
      const s = codexScenario(t);
      const change = () => { s.state.native.stat = reply(0, PROOF_STAT.replace('50:2:', '50:3:')); };
      if (boundary === 'worktree removal') s.state.onWorktreeRemoved = change;
      else afterWorktreeRemoved(s, change);
      assert.deepEqual(await s.cleanup(), {
        exitCode: 4,
        out: framed([`removed worktree ${s.worktree}`, `retained outer folder ${s.outer}: ${reason}`, `retained branch job/23: ${reason}`, 'closeout-cleanup: 1 removed, 2 retained']),
        err: [],
      });
      assert.ok(existsSync(s.marker));
      assert.equal(s.state.branch, true);
      assert.deepEqual(s.unexpected, []);
    });
  }
  // Oracle: the claim R5.1 of card #514's plan.
  await t.test("another job's folder replaced at the outer folder process check", async (t) => { // new behaviour
    const s = codexScenario(t);
    const second = join(s.root, 'job-24');
    mkdirSync(second);
    s.state.records.push({ path: second, branch: 'refs/heads/job/24' });
    s.state.jobs = { 24: { tip: HEAD, prs: [] } };
    let replacements = 0;
    afterWorktreeRemoved(s, () => {
      replacements += 1;
      replaceFolder(s, second);
    });
    const result = await s.cleanup(['--sweep']);
    const report = JSON.stringify(result);
    assert.equal(replacements, 1, report);
    assert.ok(existsSync(s.marker), report);
    assert.deepEqual([s.state.branch, s.state.jobs[24].tip], [true, HEAD], report);
    assert.deepEqual(worktreeRemovals(s).map((call) => call.at(-1)), [s.worktree], report);
    assert.ok(existsSync(join(second, 'kept.txt')), report);
    const cause = `${second} was replaced since it was recorded`;
    assert.deepEqual(cardBlock(result.out, 23), [`removed worktree ${s.worktree}`, `retained outer folder ${s.outer}: ${cause}`,
      `retained branch job/23: ${cause}`, 'closeout-cleanup: 1 removed, 2 retained'], report);
    assert.deepEqual(result.out.filter((line) => line.startsWith('sweep #')), [
      `sweep #23 nothing-own: held: ${s.worktree}: ${cause}; clears when the next sweep records the current folder`,
      `sweep #24 unknown: held: ${second}: ${cause}; clears when the next sweep records the current folder`,
    ], report);
    assert.equal(result.exitCode, 4, report);
    assert.deepEqual(s.unexpected, []);
  });
  // Oracle: the plan's claim R6.1 of card #514. Recurring cost: four command runs. The orphan's row is existing behaviour.
  for (const orphan of [false, true]) {
    await t.test(`a process starts using ${orphan ? 'an orphan' : 'the'} outer folder during the last repository check before its removal`, CLEANUP_GATE_LINUX, async (t) => {
      const outer = (/** @type {CleanupGateFixture} */ f) => orphan ? join(f.root, '.codex', 'worktrees', 'orphan') : dirname(f.worktree);
      const { f, result } = await changeAtLastOriginRead(t, { backgroundWatch: false }, (f) => {
        if (orphan) markerFolder(f, 'orphan', true);
        else writeFileSync(join(outer(f), CODEX_MARKER), '');
      }, (f) => ({ outers }) => outers !== undefined && !outers.includes(basename(outer(f))),
      (f) => ({ path: join(f.bin, 'lsof'), text: usedFolderLsof(outer(f)) }));
      assert.ok(existsSync(join(outer(f), CODEX_MARKER)), result.report);
      assert.equal(f.targets().checkout, null, result.report);
      const lines = result.stdout.split('\n');
      if (orphan) assert.deepEqual(outerLines(lines), [`sweep outer folder ${outer(f)}: held: pid 4242 (bash) uses it`], result.report);
      else assert.ok(cardBlock(lines, 23).includes(`retained outer folder ${outer(f)}: pid 4242 (bash) uses it`), result.report);
      assert.equal(result.status, 4, result.report);
    });
  }
  // Oracle: the plan's claim R6.1 of card #514. existing behaviour. Card 24 is open, so its folder stays watched.
  await t.test("another job's folder replaced during an orphan outer folder's in-use check", async (t) => {
    const s = emptyScenario(t);
    const second = secondOrdinaryJob(s);
    s.state.jobs[24].card = { state: 'OPEN', stateReason: null };
    const outer = markerFolder(s, 'orphan', true);
    let replacements = 0;
    const run = runAfter(s, (name, args) => {
      if (name !== 'lsof' || args.at(-1) !== outer || replacements) return;
      replacements += 1;
      replaceFolder(s, second);
    });
    const result = await s.cleanup(['--sweep'], { run });
    const report = JSON.stringify(result);
    assert.equal(replacements, 1, report);
    assert.ok(existsSync(join(outer, CODEX_MARKER)), report);
    assert.ok(existsSync(join(second, 'kept.txt')), report);
    const cause = `${second} was replaced since it was recorded`;
    assert.deepEqual(outerLines(result.out), [`sweep outer folder ${outer}: held: ${cause}`], report);
    assert.deepEqual(result.out.filter((line) => line.startsWith('cleanup sweep: repository ')),
      [`cleanup sweep: repository ${s.mainDir}: held: ${cause}; clears when the next sweep records the current folder`], report);
    assert.equal(result.exitCode, 4, report);
    assert.deepEqual(s.unexpected, []);
  });
  // Oracle: the plan's R6 addition for card #514. existing behaviour. The outer folder is watched as the temporary folder's
  // entry holding card 23's worktree, so only forgetting it once removed lets the later checks hold.
  await t.test('an outer folder that is itself an entry of the temporary folder, and a later finished job', async (t) => {
    const s = codexScenario(t);
    homeClones(s, []);
    const second = secondOrdinaryJob(s);
    const result = await s.cleanup(['--sweep'], { tmpdir: dirname(s.outer) });
    const report = JSON.stringify(result);
    assert.deepEqual([s.outer, second].map((path) => existsSync(path)), [false, false], report);
    assert.deepEqual([s.state.branch, s.state.jobs[24].tip], [false, null], report);
    assert.ok(cardBlock(result.out, 23).includes(`removed outer folder ${s.outer}`), report);
    assert.deepEqual(sweepItems(result.out), [
      `sweep #23 nothing-own: removed: ${s.worktree}: ${NOTHING_OWN}`,
      `sweep #24 nothing-own: removed: ${second}: ${NOTHING_OWN}`,
    ], report);
    assert.equal(result.exitCode, 0, report);
    assert.deepEqual(s.unexpected, []);
  });
});

test('ANTI-REGRESSION: a kept Codex outer folder stops the merged PR branch exception', { skip: SKIP_POSIX }, async (t) => {
  const s = codexScenario(t);
  const notes = placeFile(join(s.outer, 'notes.txt'));
  s.state.prs = [listedPr()];
  s.state.branchRefusal = NOT_MERGED;
  assert.deepEqual(await s.cleanup(['23']), {
    exitCode: 4,
    out: framed([`removed worktree ${s.worktree}`, `retained outer folder ${s.outer}: holds "notes.txt"`,
      "retained branch job/23: error: the branch 'job/23' is not fully merged", 'closeout-cleanup: 1 removed, 2 retained'], { cls: 'merged-pr' }),
    err: [],
  });
  assert.ok(!s.calls.some((call) => call.join(' ') === 'git branch -D -- job/23'));
  assert.equal(s.state.branch, true);
  assert.equal(readFileSync(notes, 'utf8'), 'scratch\n');
  assert.deepEqual(s.unexpected, []);
});

// new behaviour
test("a removed Codex worktree's unmarked outer folder is passed over silently", { skip: SKIP_POSIX }, async (t) => {
  const own = codexScenario(t);
  rmSync(own.marker);
  assert.deepEqual(await own.cleanup(), { exitCode: 0, out: framed([...jobRemoved(own), 'closeout-cleanup: 2 removed, 0 retained']), err: [] });
  assert.ok(existsSync(own.outer));
  assert.deepEqual(own.unexpected, []);
});

// new behaviour
test('a stopped container binding an outer folder that runs again before sweep removal retains it', { skip: SKIP_POSIX }, async (t) => {
  const s = emptyScenario(t);
  const outer = markerFolder(s, 'orphan', true);
  present(s.state.docker).containers = [containerRecord(ID_A, { mounts: [bindMount(outer)] })];
  runsAgainAfterSnapshot(s);
  const result = await s.cleanup(['--sweep']);
  assert.deepEqual(outerLines(result.out), [`sweep outer folder ${outer}: held: container aaaaaaaaaaaa binds it`], JSON.stringify(result));
  assert.ok(existsSync(join(outer, CODEX_MARKER)));
  assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
  assert.deepEqual(s.unexpected, []);
});

test('one-card cleanup removes named scratch when the worktree registration and branch are gone', { skip: SKIP_POSIX }, async (t) => {
  const s = emptyScenario(t);
  const scratch = placeFile(join(s.root, 'scratch', 'notes.md'));
  assert.deepEqual(await s.cleanup(['23', '--scratch', scratch]), {
    exitCode: 0,
    out: framed([`removed scratch ${scratch}`, 'absent worktree job/23', 'absent branch job/23', 'closeout-cleanup: 1 removed, 0 retained']),
    err: [],
  });
  assert.deepEqual(s.unexpected, []);
});

// Codex's settings name the worktree root in the [desktop] table of the user-layer <CODEX_HOME>/config.toml; the scenario's
// CODEX_HOME is empty, so the file is <root>/.codex/config.toml.
const ROOT_KEY = 'git-worktree-root';

function codexConfig(s, text) {
  const path = join(s.root, '.codex', 'config.toml');
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  return path;
}

const rootSetting = (value) => `[desktop]\n${ROOT_KEY} = ${value}\n`;
const CUSTOM_PARTS = ['custom', 'job-23', 'repository'];

// The cleanup output when the worktree, its outer folder and the branch are removed, and when only the worktree and the branch are.
const outerRemoved = (s) => ({
  exitCode: 0,
  out: framed([`removed worktree ${s.worktree}`, `removed outer folder ${s.outer}`, 'removed branch job/23', 'closeout-cleanup: 3 removed, 0 retained']),
  err: [],
});
const outerUntouched = (s) => ({ exitCode: 0, out: framed([...jobRemoved(s), 'closeout-cleanup: 2 removed, 0 retained']), err: [] });

test("a Codex outer folder inside the worktree root Codex's settings name is removed", { skip: SKIP_POSIX }, async (t) => {
  const s = codexScenario(t, CUSTOM_PARTS);
  codexConfig(s, rootSetting(JSON.stringify(`  ${join(s.root, 'custom')}  `)));
  assert.deepEqual(await s.cleanup(), outerRemoved(s));
  assert.equal(existsSync(s.outer), false);
  assert.ok(existsSync(join(s.root, 'custom')));
  assert.deepEqual(s.unexpected, []);
});

test("ANTI-REGRESSION: with a worktree root in Codex's settings the default root no longer counts", { skip: SKIP_POSIX }, async (t) => {
  const s = codexScenario(t);
  codexConfig(s, rootSetting(JSON.stringify(`  ${join(s.root, 'custom')}  `)));
  assert.deepEqual(await s.cleanup(), outerUntouched(s));
  assert.ok(existsSync(s.marker));
  assert.deepEqual(s.unexpected, []);
});

test('ANTI-REGRESSION: an unusable Codex worktree root setting keeps the outer folder and says why, under the default root too', { skip: SKIP_POSIX }, async (t) => {
  const invalidToml = 'config.toml is not valid TOML';
  const notDesktopTable = 'desktop is not a table';
  const notAbsolute = 'its value is not a normalized absolute path';
  const custom = (s) => JSON.stringify(join(s.root, 'custom'));
  const cases = [
    { name: 'a table header left open', reason: invalidToml, place: (s) => codexConfig(s, '[desktop') },
    { name: 'a quoted value holding a raw 0xff byte', reason: invalidToml,
      place: (s) => codexConfig(s, Buffer.concat([Buffer.from(`[desktop]\n${ROOT_KEY} = "`), Buffer.from([0xff]), Buffer.from('"\n')])) },
    { name: 'desktop an integer', reason: notDesktopTable, place: (s) => codexConfig(s, 'desktop = 5\n') },
    { name: 'desktop an array of tables', reason: notDesktopTable, place: (s) => codexConfig(s, '[[desktop]]\n') },
    { name: 'desktop a date', reason: notDesktopTable, place: (s) => codexConfig(s, 'desktop = 1979-05-27\n') },
    { name: 'a root that is an integer', reason: 'its value is not a string', place: (s) => codexConfig(s, rootSetting('5')) },
    { name: 'a relative root', reason: notAbsolute, place: (s) => codexConfig(s, rootSetting(JSON.stringify('relative/wt'))) },
    { name: 'a root starting with a tilde', reason: notAbsolute, place: (s) => codexConfig(s, rootSetting(JSON.stringify('~/wt'))) },
    { name: 'a root that is not normalized', reason: notAbsolute, place: (s) => codexConfig(s, rootSetting(JSON.stringify(`${s.root}/x/../custom`))) },
    { name: 'a root holding a byte order mark escape', reason: notAbsolute, place: (s) => codexConfig(s, rootSetting('"\\uFEFF"')) },
    { name: 'a root that is a symbolic link to itself', reason: 'its value could not be resolved: ELOOP',
      place: (s) => {
        const loop = join(s.root, 'loop');
        symlinkSync(loop, loop);
        codexConfig(s, rootSetting(JSON.stringify(loop)));
      } },
    { name: 'config.toml a folder', reason: 'config.toml is not a regular file',
      place: (s) => mkdirSync(join(s.root, '.codex', 'config.toml'), { recursive: true }) },
    { name: 'config.toml a symbolic link to itself', reason: 'config.toml could not be read: ELOOP',
      place: (s) => {
        const path = join(s.root, '.codex', 'config.toml');
        mkdirSync(dirname(path), { recursive: true });
        symlinkSync(path, path);
      } },
    { name: 'config.toml a symbolic link to a missing file', reason: 'config.toml could not be read: ENOENT',
      place: (s) => {
        const path = join(s.root, '.codex', 'config.toml');
        mkdirSync(dirname(path), { recursive: true });
        symlinkSync(join(s.root, 'absent.toml'), path);
      } },
    { name: 'a parser path that is missing', reason: 'the TOML parser could not be loaded: MODULE_NOT_FOUND',
      place: (s) => codexConfig(s, rootSetting(custom(s))), seams: (s) => ({ tomlParserPath: join(s.root, 'missing.cjs') }) },
    { name: 'a parser file that throws', reason: 'the TOML parser could not be loaded: broken parser',
      place: (s) => {
        codexConfig(s, rootSetting(custom(s)));
        writeFileSync(join(s.root, 'broken.cjs'), "throw new Error('broken parser');\n");
      },
      seams: (s) => ({ tomlParserPath: join(s.root, 'broken.cjs') }) },
    { name: 'a CODEX_HOME that is not normalized', reason: 'CODEX_HOME is not a normalized absolute path', place: () => {},
      seams: (s) => ({ codexHome: `${s.root}/elsewhere/../.codex` }) },
    { name: 'a home folder that is not absolute while CODEX_HOME is empty', reason: 'the home folder is not a normalized absolute path', place: () => {},
      seams: () => ({ home: 'relative/home' }) },
    { name: 'a home folder that is not normalized while CODEX_HOME is empty', reason: 'the home folder is not a normalized absolute path', place: () => {},
      seams: (s) => ({ home: `${s.root}/x/..` }) },
    { name: 'a home folder ending in a slash while CODEX_HOME is empty', reason: 'the home folder is not a normalized absolute path', place: () => {},
      seams: (s) => ({ home: `${s.root}/` }) },
  ];
  for (const { name, reason, place, seams = () => ({}) } of cases) {
    for (const [placement, parts] of /** @type {Array<[string, string[] | undefined]>} */ ([['default placement', undefined], ['custom placement', CUSTOM_PARTS]])) {
      await t.test(`${name}, ${placement}`, async (t) => {
        const s = codexScenario(t, parts);
        place(s);
        assert.deepEqual(await s.cleanup(['23'], seams(s)), {
          exitCode: 4,
          out: framed([`removed worktree ${s.worktree}`, `retained outer folder ${s.outer}: Codex's worktree root setting is unusable: ${reason}`,
            'removed branch job/23', 'closeout-cleanup: 2 removed, 1 retained']),
          err: [],
        });
        assert.ok(existsSync(s.marker));
        assert.deepEqual(s.unexpected, []);
      });
    }
  }
});

test('ANTI-REGRESSION: a parent folder without the Codex marker is untouched with no line, even while the root setting is unusable', { skip: SKIP_POSIX }, async (t) => {
  for (const [name, build] of /** @type {Array<[string, (t: import('node:test').TestContext) => Scenario]>} */ ([
    ['a Claude Code worktree under an invalid config.toml', (t) => {
      const s = scenario(t, ['.claude', 'worktrees', 'job-23']);
      codexConfig(s, '[desktop');
      return s;
    }],
    ['an unmarked folder inside the default Codex root', (t) => {
      const s = codexScenario(t);
      rmSync(s.marker);
      return s;
    }],
  ])) {
    await t.test(name, async (t) => {
      const s = build(t);
      assert.deepEqual(await s.cleanup(), outerUntouched(s));
      assert.ok(existsSync(dirname(s.worktree)));
      assert.deepEqual(s.unexpected, []);
    });
  }
});

test("ANTI-REGRESSION: a worktree root in Codex's settings does not make a folder outside it removable", { skip: SKIP_POSIX }, async (t) => {
  for (const [name, parts] of /** @type {Array<[string, string[]]>} */ ([
    ['a folder beside the root', ['other', 'job-23', 'repository']],
    ['a folder two levels below the root', ['custom', 'job-23', 'deeper', 'repository']],
  ])) {
    await t.test(name, async (t) => {
      const s = codexScenario(t, parts);
      codexConfig(s, rootSetting(JSON.stringify(join(s.root, 'custom'))));
      assert.deepEqual(await s.cleanup(), outerUntouched(s));
      assert.ok(existsSync(s.outer));
      assert.ok(existsSync(s.marker));
      assert.deepEqual(s.unexpected, []);
    });
  }
});

test("with no effective worktree root in Codex's settings the default root applies, a blank value included", { skip: SKIP_POSIX }, async (t) => {
  const cases = [
    { name: 'an empty file', config: '' },
    { name: 'a desktop table alone', config: '[desktop]\n' },
    { name: 'the key in another table', config: (s) => `[other]\n${ROOT_KEY} = ${JSON.stringify(join(s.root, 'custom'))}\n` },
    { name: 'an empty string root', config: rootSetting('""') },
    { name: 'a root of a space and a tab', config: rootSetting(JSON.stringify(' \t')) },
    { name: 'a root of a next line character escape', config: rootSetting('"\\u0085"') },
    { name: 'no file and a parser that could not load', seams: (s) => ({ tomlParserPath: join(s.root, 'missing.cjs') }) },
  ];
  for (const { name, config, seams = () => ({}) } of cases) {
    await t.test(name, async (t) => {
      const s = codexScenario(t);
      if (config !== undefined) codexConfig(s, typeof config === 'function' ? config(s) : config);
      assert.deepEqual(await s.cleanup(['23'], seams(s)), outerRemoved(s));
      assert.equal(existsSync(s.outer), false);
      assert.deepEqual(s.unexpected, []);
    });
  }
  await t.test('a blank root leaves a folder under a custom folder untouched', async (t) => {
    const s = codexScenario(t, CUSTOM_PARTS);
    codexConfig(s, rootSetting(JSON.stringify('  ')));
    assert.deepEqual(await s.cleanup(), outerUntouched(s));
    assert.ok(existsSync(s.marker));
    assert.deepEqual(s.unexpected, []);
  });
});

// BSD stat rows and daemon names as Docker Desktop 4.96.0 printed them on a Mac, and Docker's documented example name.
const DESKTOP_DOT_DOCKER = 'Directory:501:16777234:296204636';
const DESKTOP_RUN = 'Directory:501:16777234:296204694';
const DESKTOP_SOCKET = 'Socket:501:16777234:543703623';
const DESKTOP_STAT = `${DESKTOP_DOT_DOCKER}\n${DESKTOP_RUN}\n${DESKTOP_SOCKET}\n`;
const DESKTOP_NAME = '"Docker Desktop 4.96.0 (243774)"\n';
const DOCUMENTED_DESKTOP_NAME = '"Docker Desktop 4.49.0 (12345)"\n';
const cleanStopReply = (socket) => `failed to connect to the docker API at unix://${socket}; check if the path is correct and if the daemon is running: dial unix ${socket}: connect: no such file or directory`;
const staleSocketReply = (socket) => `Cannot connect to the Docker daemon at unix://${socket}. Is the docker daemon running?`;
const missingSocket = (s) => `stat: ${s.socket}: stat: No such file or directory\n`;
const desktopReason = (stage) => `Docker filesystem relationship is unverifiable: ${stage}`;
const stoppedStage = (line) => `Docker Desktop daemon did not answer: ${line}; no stopped container's binds can be read without it, so run this again once it answers`;
const STOPPED_ENDING = 'so run this again once it answers';

// The stopped reason found in the text, naming the reply whole or bounded at the 200 characters the command prints of
// a reply line: a clean stop's reply is always longer than that, and either form names it.
const stoppedReasonIn = (text, line) => desktopReason(
  [line, line.slice(0, 200)].map(stoppedStage).find((stage) => text.includes(stage)) ?? stoppedStage(line),
);

// A job on a Mac whose Docker Desktop answers at <root>/.docker/run/docker.sock, with one scratch file; the worktree
// stands at <root>/<worktreeParts>.
/** @typedef {ReturnType<typeof desktopScenario>} DesktopScenario */
function desktopScenario(t, worktreeParts) {
  const s = scenario(t, worktreeParts);
  const socket = join(s.root, '.docker', 'run', 'docker.sock');
  s.state.host = `unix://${socket}`;
  s.state.desktop = { id: reply(0, '501\n'), stat: reply(0, DESKTOP_STAT), version: reply(0, DESKTOP_NAME) };
  return {
    ...s, socket, target: placeFile(join(s.root, 'scratch', 'proof.txt')),
    cleanup: (args, seams) => s.cleanup(args, { platform: 'darwin', ...seams }),
  };
}

// The observed replies of a cleanly stopped Desktop, whose socket file is gone; returns the daemon's reply line.
function stopDesktopCleanly(s) {
  s.state.desktop.stat = reply(1, `${DESKTOP_DOT_DOCKER}\n${DESKTOP_RUN}\n`, missingSocket(s));
  s.state.desktop.version = reply(1, '', `${cleanStopReply(s.socket)}\n`);
  return cleanStopReply(s.socket);
}

// The observed reply of a stopped Desktop that left its socket file behind; returns the daemon's reply line.
function leaveStaleSocket(s) {
  s.state.desktop.version = reply(1, '', `${staleSocketReply(s.socket)}\n`);
  return staleSocketReply(s.socket);
}

// Scratch, worktree and branch all retained for the reason, and the daemon asked for nothing but its version.
function assertEveryTargetRetained(s, result, reason) {
  assert.deepEqual(result, {
    exitCode: 4,
    out: framed([
      `retained scratch ${s.target}: docker failed: ${reason}`,
      `retained worktree ${s.worktree}: docker failed: ${reason}`,
      'retained branch job/23: its worktree is retained',
      'closeout-cleanup: 0 removed, 3 retained',
    ]),
    err: [],
  });
  assert.ok(existsSync(s.target));
  assert.ok(existsSync(s.worktree));
  assertWorktreeNotRemoved(s);
  assert.deepEqual(s.calls.filter(([name, flag, , first]) => name === 'docker' && flag === '--host' && first !== 'version'), []);
  assert.deepEqual(s.unexpected, []);
}

test('macOS Docker Desktop: a running daemon with no bound container removes the scratch, the worktree and the branch', { skip: SKIP_POSIX }, async (t) => {
  for (const [name, version] of [['observed name', DESKTOP_NAME], ['documented name', DOCUMENTED_DESKTOP_NAME]]) {
    await t.test(name, async (t) => {
      const s = desktopScenario(t);
      s.state.desktop.version = reply(0, version);
      assert.deepEqual(await s.cleanup(['23', '--scratch', s.target]), {
        exitCode: 0,
        out: framed([`removed scratch ${s.target}`, `removed worktree ${s.worktree}`, 'removed branch job/23', 'closeout-cleanup: 3 removed, 0 retained']),
        err: [],
      });
      assert.equal(existsSync(s.target), false);
      assert.equal(existsSync(s.worktree), false);
      assert.equal(s.state.branch, false);
      const observers = s.executions.filter(({ command }) => ['id', 'stat'].includes(parse(command).name));
      assert.deepEqual([...new Set(observers.map(({ command }) => command))].sort(), ['/usr/bin/id', '/usr/bin/stat']);
      assert.deepEqual(s.calls.filter(([command]) => ['ss', 'readlink', 'sudo', 'systemd-run', 'cat', 'sh'].includes(command)), []);
      assert.deepEqual(s.unexpected, []);
    });
  }
});

test('macOS Docker Desktop: containers bound in the worktree are stopped and removed first, or retain it with the reason', { skip: SKIP_POSIX }, async (t) => {
  await t.test('running gets stop then rm and stopped gets rm, before the worktree', async (t) => {
    const s = desktopScenario(t);
    present(s.state.docker).containers = [
      containerRecord(ID_A, { running: true, mounts: [bindMount(join(s.worktree, 'site'))] }),
      containerRecord(ID_B, { mounts: [bindMount(s.worktree)] }),
    ];
    assert.deepEqual(await s.cleanup(), {
      exitCode: 0,
      out: framed([
        'removed container aaaaaaaaaaaa', 'removed container bbbbbbbbbbbb',
        `removed worktree ${s.worktree}`, 'removed branch job/23', 'closeout-cleanup: 4 removed, 0 retained',
      ]),
      err: [],
    });
    assert.deepEqual(dockerCalls(s, 'stop'), [['docker', 'stop', ID_A]]);
    assert.deepEqual(dockerCalls(s, 'rm'), [['docker', 'rm', ID_A], ['docker', 'rm', ID_B]]);
    const steps = s.calls.flatMap(([name, ...args]) => {
      if (name === 'docker' && ['stop', 'rm'].includes(args[2])) return [args[2]];
      return name === 'git' && args[0] === 'worktree' && args[1] === 'remove' ? ['remove worktree'] : [];
    });
    assert.deepEqual(steps, ['stop', 'rm', 'rm', 'remove worktree']);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test('a refused stop retains the container, the worktree and the branch', async (t) => {
    const s = desktopScenario(t);
    const refusal = 'Error response from daemon: fixture refusal';
    const docker = present(s.state.docker);
    docker.containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(s.worktree)] })];
    docker.refuse = { stop: `${refusal}\n` };
    assert.deepEqual(await s.cleanup(), {
      exitCode: 4,
      out: framed([
        `retained container aaaaaaaaaaaa: docker stop failed: ${refusal}`,
        `retained worktree ${s.worktree}: container aaaaaaaaaaaa could not be removed`,
        'retained branch job/23: its worktree is retained',
        'closeout-cleanup: 0 removed, 3 retained',
      ]),
      err: [],
    });
    assert.ok(existsSync(s.worktree));
    assertWorktreeNotRemoved(s);
    assert.deepEqual(dockerCalls(s, 'rm'), []);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test('a running container bound above the worktree retains it and is not stopped', async (t) => {
    const s = desktopScenario(t);
    present(s.state.docker).containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(s.root)] })];
    assertWorktreeRetained(s, await s.cleanup(), 'container aaaaaaaaaaaa binds a parent folder of it');
    assertWorktreeNotRemoved(s);
    assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
  });
});

test('macOS Docker Desktop: an endpoint other than the local Desktop socket retains every target and makes no daemon call', { skip: SKIP_POSIX }, async (t) => {
  for (const [name, host] of /** @type {Array<[string, (s: DesktopScenario) => string]>} */ ([
    ['TCP', () => 'tcp://127.0.0.1:2375'],
    ['SSH', () => 'ssh://fixture.invalid'],
    ['the system socket', () => 'unix:///var/run/docker.sock'],
    ['the cloud socket', (s) => `unix://${join(s.root, '.docker', 'cloud', 'docker-cloud.sock')}`],
    ['another home', () => 'unix:///Users/someone-else/.docker/run/docker.sock'],
    ['an unnormalized path', (s) => `unix://${s.root}/.docker/run/../run/docker.sock`],
  ])) {
    await t.test(name, async (t) => {
      const s = desktopScenario(t);
      s.state.host = host(s);
      present(s.state.docker).containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(s.worktree)] })];
      assertEveryTargetRetained(s, await s.cleanup(['23', '--scratch', s.target]), desktopReason('unsupported endpoint'));
      assert.deepEqual(s.calls.filter(([command, flag]) => ['id', 'stat'].includes(command) || (command === 'docker' && flag === '--host')), []);
    });
  }
});

test('macOS Docker Desktop: a socket or daemon that fails identification retains every target with its reason', { skip: SKIP_POSIX }, async (t) => {
  const caller = 'caller identity observation did not complete cleanly';
  const unclean = 'Docker Desktop socket observation did not complete cleanly';
  const malformed = 'Docker Desktop socket observation is unsupported or malformed';
  const notOwned = 'Docker Desktop socket is not a socket this user owns in real directories';
  const daemonMalformed = 'daemon identity observation is unsupported or malformed';
  const notDesktop = 'daemon does not report itself as Docker Desktop';
  const rows = (...lines) => reply(0, `${lines.join('\n')}\n`);
  const LINK_DOT_DOCKER = 'Symbolic Link:501:16777234:296204636';
  const LINK_RUN = 'Symbolic Link:501:16777234:296204694';
  const cases = [];
  for (const [name, result] of [
    ['absent', { absent: true }], ['failed', { failed: 'EACCES' }], ['nonzero', reply(1)],
    ['stderr', reply(0, '501\n', 'fixture warning')], ['malformed', reply(0, 'not-a-user\n')],
  ]) cases.push([`id ${name}`, (s) => { s.state.desktop.id = result; }, caller]);
  for (const [name, result] of [
    ['absent', { absent: true }], ['failed', { failed: 'EACCES' }], ['nonzero', reply(1)],
    ['stderr', reply(0, DESKTOP_STAT, 'fixture warning')],
  ]) cases.push([`stat ${name}`, (s) => { s.state.desktop.stat = result; }, unclean]);
  for (const [name, result] of [
    ['two rows', rows(DESKTOP_DOT_DOCKER, DESKTOP_RUN)],
    ['four rows', rows(DESKTOP_DOT_DOCKER, DESKTOP_RUN, DESKTOP_SOCKET, DESKTOP_SOCKET)],
    ['a truncated listing', reply(0, DESKTOP_STAT.slice(0, -1))],
    ['a non-numeric owner', rows(DESKTOP_DOT_DOCKER, DESKTOP_RUN, 'Socket:abc:16777234:543703623')],
    ['a missing inode', rows(DESKTOP_DOT_DOCKER, DESKTOP_RUN, 'Socket:501:16777234:')],
  ]) cases.push([`stat ${name}`, (s) => { s.state.desktop.stat = result; }, malformed]);
  for (const [name, result] of [
    ['a link at .docker', rows(LINK_DOT_DOCKER, DESKTOP_RUN, DESKTOP_SOCKET)],
    ['a link at run', rows(DESKTOP_DOT_DOCKER, LINK_RUN, DESKTOP_SOCKET)],
    ['a link at the socket', rows(DESKTOP_DOT_DOCKER, DESKTOP_RUN, 'Symbolic Link:501:16777234:543703623')],
    ['a regular file at the socket', rows(DESKTOP_DOT_DOCKER, DESKTOP_RUN, 'Regular File:501:16777234:543703623')],
    ['a directory at the socket', rows(DESKTOP_DOT_DOCKER, DESKTOP_RUN, 'Directory:501:16777234:543703623')],
    ['another owner of .docker', rows('Directory:0:16777234:296204636', DESKTOP_RUN, DESKTOP_SOCKET)],
    ['another owner of run', rows(DESKTOP_DOT_DOCKER, 'Directory:0:16777234:296204694', DESKTOP_SOCKET)],
    ['another owner of the socket', rows(DESKTOP_DOT_DOCKER, DESKTOP_RUN, 'Socket:0:16777234:543703623')],
  ]) cases.push([`stat ${name}`, (s) => { s.state.desktop.stat = result; }, notOwned]);
  cases.push(['a different caller', (s) => { s.state.desktop.id = reply(0, '502\n'); }, notOwned]);
  // A missing socket settles nothing about a stopped daemon unless both directories above it are real and the caller's.
  for (const [name, listing, stage] of [
    ['a link at .docker', `${LINK_DOT_DOCKER}\n${DESKTOP_RUN}\n`, notOwned],
    ['a link at run', `${DESKTOP_DOT_DOCKER}\n${LINK_RUN}\n`, notOwned],
    ['a regular file at run', `${DESKTOP_DOT_DOCKER}\nRegular File:501:16777234:296204694\n`, notOwned],
    ['another owner of run', `${DESKTOP_DOT_DOCKER}\nDirectory:0:16777234:296204694\n`, notOwned],
    ['an unreadable row', `${DESKTOP_DOT_DOCKER}\nDirectory:abc:16777234:296204694\n`, malformed],
  ]) {
    cases.push([`missing socket under ${name}`, (s) => {
      stopDesktopCleanly(s);
      s.state.desktop.stat = reply(1, listing, missingSocket(s));
    }, stage]);
  }
  cases.push(['missing socket yet a daemon that answers', (s) => {
    s.state.desktop.stat = reply(1, `${DESKTOP_DOT_DOCKER}\n${DESKTOP_RUN}\n`, missingSocket(s));
    s.state.desktop.version = reply(0, DESKTOP_NAME);
  }, malformed]);
  cases.push(['an absent run directory', (s) => {
    stopDesktopCleanly(s);
    s.state.desktop.stat = reply(1, `${DESKTOP_DOT_DOCKER}\n`,
      `stat: ${dirname(s.socket)}: stat: No such file or directory\n${missingSocket(s)}`);
  }, malformed]);
  for (const [name, result] of [
    ['non-JSON', reply(0, 'Docker Desktop 4.96.0 (243774)\n')], ['null', reply(0, 'null\n')],
    ['a number', reply(0, '3\n')], ['two lines', reply(0, `${DESKTOP_NAME}${DESKTOP_NAME}`)],
    ['no final newline', reply(0, DESKTOP_NAME.slice(0, -1))], ['empty', reply(0)],
    ['stderr', reply(0, DESKTOP_NAME, 'fixture warning')],
  ]) cases.push([`version ${name}`, (s) => { s.state.desktop.version = result; }, daemonMalformed]);
  for (const name of ['Docker Engine - Community', 'Docker Desktop', 'Docker Desktopish 4.96.0']) {
    cases.push([`server named ${name}`, (s) => { s.state.desktop.version = reply(0, `${JSON.stringify(name)}\n`); }, notDesktop]);
  }
  for (const [name, result, line] of [
    ['absent', { absent: true }, 'not installed'], ['failed', { failed: 'EACCES' }, 'failed: EACCES'], ['silent nonzero', reply(1), 'exit status 1'],
  ]) cases.push([`version ${name}`, (s) => { s.state.desktop.version = result; }, stoppedStage(line)]);
  for (const [name, configure, stage] of cases) {
    await t.test(name, async (t) => {
      const s = desktopScenario(t);
      present(s.state.docker).containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(s.worktree)] })];
      configure(s);
      const result = await s.cleanup(['23', '--scratch', s.target]);
      assertEveryTargetRetained(s, result, desktopReason(stage));
      assert.doesNotMatch(result.out.join('\n'), /fixture warning/);
    });
  }
});

test('macOS Docker Desktop: a stopped daemon retains every target with its reason, a stopped bound container included', { skip: SKIP_POSIX }, async (t) => {
  for (const [name, stop] of /** @type {Array<[string, (s: DesktopScenario) => string]>} */ ([
    ['a clean stop, with no socket file', stopDesktopCleanly],
    ['a stale socket file that refuses', leaveStaleSocket],
    ['only the first line of a longer reply', (s) => {
      const line = leaveStaleSocket(s);
      s.state.desktop.version = reply(1, '', `${line}\nfixture second line\n`);
      return line;
    }],
  ])) {
    await t.test(name, async (t) => {
      const s = desktopScenario(t);
      present(s.state.docker).containers = [containerRecord(ID_A, { mounts: [bindMount(s.worktree)] })];
      const line = stop(s);
      const result = await s.cleanup(['23', '--scratch', s.target]);
      assertEveryTargetRetained(s, result, stoppedReasonIn(inner(result.out)[0] ?? '', line));
      assert.ok(inner(result.out)[0].endsWith(STOPPED_ENDING), inner(result.out)[0]);
      assert.deepEqual(present(s.state.docker).containers.map(({ Id }) => Id), [ID_A]);
    });
  }
});

test('macOS Docker Desktop: a changed socket or a daemon that stops answering latches retention', { skip: SKIP_POSIX }, async (t) => {
  const changed = /^Docker filesystem relationship is unverifiable: native identity changed since initial observation$/;
  const unreadable = /^Docker filesystem relationship is unverifiable: native identity changed or became unreadable: ./;
  for (const [name, change, expected] of /** @type {Array<[string, (s: DesktopScenario) => void, RegExp]>} */ ([
    ['a changed socket inode', (s) => { s.state.desktop.stat = reply(0, DESKTOP_STAT.replace(':543703623', ':543703624')); }, changed],
    ['a changed daemon name', (s) => { s.state.desktop.version = reply(0, '"Docker Desktop 4.97.0 (243775)"\n'); }, changed],
    ['a daemon that refuses, its socket file left behind', leaveStaleSocket, unreadable],
    ['a clean stop, its socket file gone', stopDesktopCleanly, unreadable],
  ])) {
    await t.test(name, async (t) => {
      const s = desktopScenario(t);
      present(s.state.docker).containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(s.worktree)] })];
      s.state.onDocker = ([verb]) => { if (verb === 'stop') change(s); };
      const result = await s.cleanup(['23', '--scratch', s.target]);
      const reason = inner(result.out)[0]?.slice('retained container aaaaaaaaaaaa: '.length);
      assert.match(reason ?? '', expected, result.out.join('\n'));
      assert.deepEqual(result, {
        exitCode: 4,
        out: framed([
          `retained container aaaaaaaaaaaa: ${reason}`,
          `retained scratch ${s.target}: ${reason}`,
          `retained worktree ${s.worktree}: ${reason}`,
          'retained branch job/23: its worktree is retained',
          'closeout-cleanup: 0 removed, 4 retained',
        ]),
        err: [],
      });
      assert.equal(dockerCalls(s, 'stop').length, 1);
      assert.deepEqual(dockerCalls(s, 'rm'), []);
      assert.ok(existsSync(s.target));
      assert.ok(existsSync(s.worktree));
      assertWorktreeNotRemoved(s);
      assert.deepEqual(s.unexpected, []);
    });
  }
  await t.test('the first failed recheck stays latched', async (t) => {
    const s = desktopScenario(t);
    let observations = 0;
    present(s.state.docker).containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(s.worktree)] })];
    s.state.onDocker = ([verb]) => {
      if (verb === 'stop') s.state.desktop.stat = () => (++observations === 1 ? reply(1, '', 'fixture warning') : reply(0, DESKTOP_STAT));
    };
    const reason = desktopReason('native identity changed or became unreadable: Docker Desktop socket observation did not complete cleanly');
    assert.deepEqual(await s.cleanup(['23', '--scratch', s.target]), {
      exitCode: 4,
      out: framed([
        `retained container aaaaaaaaaaaa: ${reason}`,
        `retained scratch ${s.target}: ${reason}`,
        `retained worktree ${s.worktree}: ${reason}`,
        'retained branch job/23: its worktree is retained',
        'closeout-cleanup: 0 removed, 4 retained',
      ]),
      err: [],
    });
    assert.equal(observations, 1);
    assert.deepEqual(dockerCalls(s, 'rm'), []);
    assertWorktreeNotRemoved(s);
    assert.deepEqual(s.unexpected, []);
  });
});

test("macOS Docker Desktop: check mode gives cleanup's answer for the same target", { skip: SKIP_POSIX }, async (t) => {
  await t.test('no container: unused, then removed', async (t) => {
    const s = desktopScenario(t);
    assert.deepEqual(await s.cleanup(['--check', s.target]), { exitCode: 0, out: [`unused path ${s.target}`, SUMMARY(1, 0, 0, 0)], err: [] });
    assert.ok(existsSync(s.target));
    assertNothingChanged(s);
    const { exitCode, out } = await s.cleanup(['23', '--scratch', s.target]);
    assert.equal(exitCode, 0);
    assert.equal(inner(out)[0], `removed scratch ${s.target}`);
    assert.equal(existsSync(s.target), false);
    assert.deepEqual(s.unexpected, []);
  });
  for (const [name, refuse] of /** @type {Array<[string, (s: DesktopScenario) => (text: string) => string]>} */ ([
    ['a remote endpoint', (s) => { s.state.host = 'tcp://127.0.0.1:2375'; return () => desktopReason('unsupported endpoint'); }],
    ['a cleanly stopped daemon', (s) => { const line = stopDesktopCleanly(s); return (text) => stoppedReasonIn(text, line); }],
    ['a stale socket file', (s) => { const line = leaveStaleSocket(s); return (text) => stoppedReasonIn(text, line); }],
  ])) {
    await t.test(`${name}: the identical reason`, async (t) => {
      const s = desktopScenario(t);
      const reasonIn = refuse(s);
      const checked = await s.cleanup(['--check', s.target]);
      const reason = reasonIn(checked.out[0] ?? '');
      assert.deepEqual(checked, { exitCode: 4, out: [`unverifiable path ${s.target}: docker failed: ${reason}`, SUMMARY(0, 0, 0, 1)], err: [] });
      assertNothingChanged(s);
      assertEveryTargetRetained(s, await s.cleanup(['23', '--scratch', s.target]), reason);
    });
  }
  await t.test('a bound container: in use, then stopped and removed', async (t) => {
    const s = desktopScenario(t);
    present(s.state.docker).containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(s.worktree)] })];
    assert.deepEqual(await s.cleanup(['--check', s.worktree]), {
      exitCode: 4, out: [`in use path ${s.worktree}: container aaaaaaaaaaaa binds it`, SUMMARY(0, 0, 1, 0)], err: [],
    });
    assertNothingChanged(s);
    assert.deepEqual(await s.cleanup(), {
      exitCode: 0,
      out: framed(['removed container aaaaaaaaaaaa', `removed worktree ${s.worktree}`, 'removed branch job/23', 'closeout-cleanup: 3 removed, 0 retained']),
      err: [],
    });
    assert.deepEqual(dockerCalls(s, 'stop'), [['docker', 'stop', ID_A]]);
    assert.deepEqual(dockerCalls(s, 'rm'), [['docker', 'rm', ID_A]]);
    assert.deepEqual(s.unexpected, []);
  });
});

function desktopSocketFixture(t) {
  let server;
  // A long system temporary-directory path can exceed Unix socket limits.
  const directory = mkdtempSync(join('/var/tmp', 'cds-'));
  t.after(async () => {
    const listener = server;
    try {
      if (listener?.listening) await new Promise((resolve) => listener.close(resolve));
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
  const base = realpathSync(directory);

  async function listen(socket) {
    const listener = createServer();
    server = listener;
    await /** @type {Promise<void>} */ (new Promise((resolve, reject) => {
      listener.once('error', reject);
      listener.listen(socket, resolve);
    }));
  }

  return { base, get server() { return server; }, listen };
}

test('Docker Desktop socket fixture cleans up successful and failed setup', { skip: process.platform === 'win32' && 'requires a Unix filesystem socket' }, async (t) => {
  /** @type {ReturnType<typeof desktopSocketFixture> | undefined} */
  let completed;
  /** @type {ReturnType<typeof desktopSocketFixture> | undefined} */
  let failed;
  // Clean up after observing any leak so a regression never leaves resources behind.
  t.after(async () => {
    for (const fixture of [completed, failed]) {
      if (!fixture) continue;
      const { base, server } = fixture;
      try {
        if (server?.listening) await new Promise((resolve) => server.close(resolve));
      } finally {
        rmSync(base, { recursive: true, force: true });
      }
    }
  });

  await t.test('successful listen', async (t) => {
    completed = desktopSocketFixture(t);
    const socket = join(completed.base, 'socket');
    await completed.listen(socket);
    assert.equal(completed.server?.listening, true);
    assert.equal(existsSync(socket), true);
  });
  assert.ok(completed);
  assert.equal(completed.server?.listening, false, 'successful setup left a listening server');
  assert.equal(existsSync(completed.base), false, 'successful setup left its temporary directory');

  await t.test('occupied socket path', async (t) => {
    failed = desktopSocketFixture(t);
    const socket = join(failed.base, 'socket');
    writeFileSync(socket, 'occupied');
    await assert.rejects(failed.listen(socket), { code: 'EADDRINUSE' });
  });
  assert.ok(failed);
  assert.equal(failed.server?.listening, false, 'failed setup left a listening server');
  assert.equal(existsSync(failed.base), false, 'failed setup left its temporary directory');
});

test('macOS Docker Desktop: the real stat reads a socket and refuses a link in its place', { skip: process.platform !== 'darwin' && 'the observation is BSD stat on macOS' }, async (t) => {
  const { base, listen } = desktopSocketFixture(t);
  const runDirectory = (home) => join(home, '.docker', 'run');
  const realHome = join(base, 'real');
  const realSocket = join(runDirectory(realHome), 'docker.sock');
  mkdirSync(runDirectory(realHome), { recursive: true });
  assert.ok(Buffer.byteLength(realSocket) < 104, 'The socket path must fit the 104-byte macOS limit with its terminator');
  await listen(realSocket);
  // Only the two observations reach the real system: the daemon, git and the in-use checks stay faked.
  const realObservations = (s) => (command, args, options) => (
    ['/usr/bin/id', '/usr/bin/stat'].includes(command) ? runCommand(command, args, options) : s.run(command, args, options));
  const invoke = async (t, home) => {
    const s = desktopScenario(t);
    s.state.host = `unix://${join(runDirectory(home), 'docker.sock')}`;
    s.state.desktop = { version: reply(0, DESKTOP_NAME) };
    return { s, result: await s.cleanup(['23', '--scratch', s.target], { home, run: realObservations(s) }) };
  };
  await t.test('a real socket proceeds', async (t) => {
    const { s, result } = await invoke(t, realHome);
    assert.deepEqual(result, {
      exitCode: 0,
      out: framed([`removed scratch ${s.target}`, `removed worktree ${s.worktree}`, 'removed branch job/23', 'closeout-cleanup: 3 removed, 0 retained']),
      err: [],
    });
    assert.deepEqual(s.unexpected, []);
  });
  await t.test('a link at the socket is retained', async (t) => {
    const home = join(base, 'socket-link');
    mkdirSync(runDirectory(home), { recursive: true });
    symlinkSync(realSocket, join(runDirectory(home), 'docker.sock'));
    const { s, result } = await invoke(t, home);
    assertEveryTargetRetained(s, result, desktopReason('Docker Desktop socket is not a socket this user owns in real directories'));
  });
  await t.test('a link at the directory above it is retained', async (t) => {
    const home = join(base, 'directory-link');
    mkdirSync(join(home, '.docker'), { recursive: true });
    symlinkSync(runDirectory(realHome), runDirectory(home));
    const { s, result } = await invoke(t, home);
    assertEveryTargetRetained(s, result, desktopReason('Docker Desktop socket is not a socket this user owns in real directories'));
  });
  await t.test('a native observation receives only PATH and LC_ALL, never a redirection variable of the caller', async (t) => {
    const s = desktopScenario(t);
    const original = process.env.DYLD_INSERT_LIBRARIES;
    process.env.DYLD_INSERT_LIBRARIES = join(base, 'no-such-library.dylib');
    try {
      await s.cleanup(['23', '--scratch', s.target]);
    } finally {
      if (original === undefined) delete process.env.DYLD_INSERT_LIBRARIES;
      else process.env.DYLD_INSERT_LIBRARIES = original;
    }
    const observers = s.executions.filter(({ command }) => ['/usr/bin/id', '/usr/bin/stat'].includes(command));
    assert.deepEqual([...new Set(observers.map(({ command }) => command))].sort(), ['/usr/bin/id', '/usr/bin/stat']);
    for (const { env } of observers) assert.deepEqual(env, { PATH: process.env.PATH, LC_ALL: 'C' });
  });
});

test('macOS Docker Desktop: a bind spelled under the VM mount prefix counts as its host path', { skip: SKIP_POSIX }, async (t) => {
  await t.test('a stopped container bound in the worktree gets rm alone, before the worktree and the branch', async (t) => {
    const s = desktopScenario(t);
    present(s.state.docker).containers = [containerRecord(ID_A, { mounts: [bindMount(`/host_mnt${s.worktree}/site`)] })];
    assert.deepEqual(await s.cleanup(), {
      exitCode: 0,
      out: framed(['removed container aaaaaaaaaaaa', ...jobRemoved(s), 'closeout-cleanup: 3 removed, 0 retained']),
      err: [],
    });
    assert.deepEqual(dockerCalls(s, 'stop'), []);
    assert.deepEqual(dockerCalls(s, 'rm'), [['docker', 'rm', ID_A]]);
    assert.equal(existsSync(s.worktree), false);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test('a running container bound above the worktree holds it and is not stopped', async (t) => {
    const s = desktopScenario(t);
    present(s.state.docker).containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(`/host_mnt${s.root}`)] })];
    assertWorktreeRetained(s, await s.cleanup(), 'container aaaaaaaaaaaa binds a parent folder of it');
    assertWorktreeNotRemoved(s);
    assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
  });
  await t.test('a running container bound at exactly the prefix counts as bound at the root and holds the worktree', async (t) => {
    const s = desktopScenario(t);
    present(s.state.docker).containers = [containerRecord(ID_A, { running: true, mounts: [bindMount('/host_mnt')] })];
    assertWorktreeRetained(s, await s.cleanup(), 'container aaaaaaaaaaaa binds a parent folder of it');
    assertWorktreeNotRemoved(s);
    assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
    assert.deepEqual(present(s.state.docker).containers.map(({ Id }) => Id), [ID_A]);
  });
  await t.test('a running container with one bind in the worktree and one above it holds it with no names-it line', async (t) => {
    const s = desktopScenario(t);
    present(s.state.docker).containers = [
      containerRecord(ID_A, { running: true, mounts: [bindMount(`/host_mnt${s.worktree}/site`), bindMount(`/host_mnt${s.root}`)] }),
    ];
    // assertWorktreeRetained takes the whole output, so a retained container line for a mount field naming it fails.
    assertWorktreeRetained(s, await s.cleanup(), 'container aaaaaaaaaaaa binds a parent folder of it');
    assertWorktreeNotRemoved(s);
    assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
    assert.deepEqual(present(s.state.docker).containers.map(({ Id }) => Id), [ID_A]);
  });
  await t.test('a container bound at a target outside the worktree binds it', async (t) => {
    const s = desktopScenario(t);
    present(s.state.docker).containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(`/host_mnt${s.target}`)] })];
    assertScratchRetained(s, await s.cleanup(['23', '--scratch', s.target]), s.target, 'container aaaaaaaaaaaa binds it');
    assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
  });
  await t.test('a longer first component is not the prefix, so its container is not removed', async (t) => {
    const s = desktopScenario(t);
    present(s.state.docker).containers = [containerRecord(ID_A, { mounts: [bindMount(`/host_mntx${s.worktree}/site`)] })];
    // The source stays absolute and readable; the worktree's own fate here belongs to the test of an unknown prefix.
    const { out } = await s.cleanup();
    assert.doesNotMatch(out.join('\n'), /could not be resolved/);
    assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
    assert.deepEqual(present(s.state.docker).containers.map(({ Id }) => Id), [ID_A]);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test('an unrelated source under a longer first component leaves the worktree removable and its container alone', async (t) => {
    const s = desktopScenario(t);
    present(s.state.docker).containers = [containerRecord(ID_A, { mounts: [bindMount('/host_mntx/elsewhere')] })];
    assert.deepEqual(await s.cleanup(), {
      exitCode: 0,
      out: framed([...jobRemoved(s), 'closeout-cleanup: 2 removed, 0 retained']),
      err: [],
    });
    assert.equal(existsSync(s.worktree), false);
    assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
    assert.deepEqual(present(s.state.docker).containers.map(({ Id }) => Id), [ID_A]);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test('a non-string source stays unresolved and retains the worktree', async (t) => {
    const s = desktopScenario(t);
    present(s.state.docker).containers = [containerRecord(ID_A, { mounts: [bindMount(3)] })];
    assert.deepEqual(await s.cleanup(), {
      exitCode: 4,
      out: framed([
        'retained container aaaaaaaaaaaa: a bind source could not be resolved: not a normalized absolute path',
        `retained worktree ${s.worktree}: container aaaaaaaaaaaa has a bind source that could not be resolved: not a normalized absolute path`,
        'retained branch job/23: its worktree is retained',
        'closeout-cleanup: 0 removed, 3 retained',
      ]),
      err: [],
    });
    assert.ok(existsSync(s.worktree));
    assertWorktreeNotRemoved(s);
    assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test('the same record on Linux keeps its prefix, so its container is not removed', async (t) => {
    const s = scenario(t);
    present(s.state.docker).containers = [containerRecord(ID_A, { mounts: [bindMount(`/host_mnt${s.worktree}/site`)] })];
    assert.deepEqual(await s.cleanup(), {
      exitCode: 0,
      out: framed([...jobRemoved(s), 'closeout-cleanup: 2 removed, 0 retained']),
      err: [],
    });
    assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
    assert.deepEqual(present(s.state.docker).containers.map(({ Id }) => Id), [ID_A]);
    assert.deepEqual(s.unexpected, []);
  });
});

test('macOS Docker Desktop: a named volume bind device follows the host path and name rules', { skip: SKIP_POSIX }, async (t) => {
  const desktopVolume = (device) => {
    const s = desktopScenario(t);
    mountVolumes(s, { v: volumeInspect('v', bindOptions(device(s))) });
    return s;
  };
  const inside = desktopVolume((s) => `/host_mnt${s.worktree}/site`);
  assert.deepEqual(await inside.cleanup(), {
    exitCode: 0,
    out: framed(['removed container aaaaaaaaaaaa', ...jobRemoved(inside), 'closeout-cleanup: 3 removed, 0 retained']),
    err: [],
  });
  assert.deepEqual(dockerCalls(inside, 'stop'), [['docker', 'stop', ID_A]]);
  assert.deepEqual(dockerCalls(inside, 'rm'), [['docker', 'rm', ID_A]]);
  assert.equal(existsSync(inside.worktree), false);
  assert.deepEqual(inside.unexpected, []);

  const above = desktopVolume((s) => `/host_mnt${s.root}`);
  assertWorktreeRetained(above, await above.cleanup(), 'container aaaaaaaaaaaa binds a parent folder of it');
  assertWorktreeNotRemoved(above);
  assert.deepEqual([...dockerCalls(above, 'stop'), ...dockerCalls(above, 'rm')], []);

  const unknownPrefix = desktopVolume((s) => `/run/x${s.worktree}`);
  const reason = 'container aaaaaaaaaaaa names it in a mount field no host path matched';
  assert.deepEqual(await unknownPrefix.cleanup(), {
    exitCode: 4,
    out: framed([
      `retained container aaaaaaaaaaaa: ${reason}`,
      `retained worktree ${unknownPrefix.worktree}: ${reason}`,
      'retained branch job/23: its worktree is retained',
      'closeout-cleanup: 0 removed, 3 retained',
    ]),
    err: [],
  });
  assert.ok(existsSync(unknownPrefix.worktree));
  assertWorktreeNotRemoved(unknownPrefix);
  assert.deepEqual([...dockerCalls(unknownPrefix, 'stop'), ...dockerCalls(unknownPrefix, 'rm')], []);
  assert.deepEqual(unknownPrefix.unexpected, []);

  const named = desktopVolume((s) => `/run/x${s.target}`);
  assert.deepEqual(await named.cleanup(['--check', named.target]), {
    exitCode: 4,
    out: [`in use path ${named.target}: container aaaaaaaaaaaa names it`, SUMMARY(0, 0, 1, 0)],
    err: [],
  });
  assertNothingChanged(named);
  assertScratchRetained(named, await named.cleanup(['23', '--scratch', named.target]), named.target, 'container aaaaaaaaaaaa names it');
});

// new behaviour
test('macOS Docker Desktop: a stopped container whose mount field names the worktree does not retain it', { skip: SKIP_POSIX }, async (t) => {
  const s = desktopScenario(t);
  present(s.state.docker).containers = [containerRecord(ID_A, { mounts: [bindMount(`/run/x${s.worktree}`)] })];
  assert.deepEqual(await s.cleanup(), {
    exitCode: 0,
    out: framed([...jobRemoved(s), 'closeout-cleanup: 2 removed, 0 retained']),
    err: [],
  });
  assert.equal(existsSync(s.worktree), false);
  assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
  assert.deepEqual(present(s.state.docker).containers.map(({ Id }) => Id), [ID_A]);
  assert.deepEqual(s.unexpected, []);
});

test('macOS Docker Desktop: a bind source naming the worktree under an unknown prefix retains it',{ skip: SKIP_POSIX }, async (t) => {
  const boundUnderUnknownPrefix = (s) => [containerRecord(ID_A, { running: true, mounts: [bindMount(`/run/x${s.worktree}`)] })];
  await t.test('on a Mac nothing is stopped or removed and a retained line says the mount field names it', async (t) => {
    const s = desktopScenario(t);
    present(s.state.docker).containers = boundUnderUnknownPrefix(s);
    const { exitCode, out, err } = await s.cleanup();
    assert.equal(exitCode, 4, out.join('\n'));
    assert.ok(inner(out).some((line) => line.startsWith(`retained worktree ${s.worktree}: container aaaaaaaaaaaa names it`)), out.join('\n'));
    assert.deepEqual(err, []);
    assert.ok(existsSync(s.worktree));
    assertWorktreeNotRemoved(s);
    assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
    assert.deepEqual(present(s.state.docker).containers.map(({ Id }) => Id), [ID_A]);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test('a scratch folder inside the worktree stays with it', async (t) => {
    const s = desktopScenario(t);
    const target = dirname(placeFile(join(s.worktree, '_site', 'page.md')));
    present(s.state.docker).containers = boundUnderUnknownPrefix(s);
    const reason = 'container aaaaaaaaaaaa names it in a mount field no host path matched';
    assert.deepEqual(await s.cleanup(['23', '--scratch', target]), {
      exitCode: 4,
      out: framed([
        `retained container aaaaaaaaaaaa: ${reason}`,
        `retained scratch ${target}: a container bound in the job worktree was not removed`,
        `retained worktree ${s.worktree}: ${reason}`,
        'retained branch job/23: its worktree is retained',
        'closeout-cleanup: 0 removed, 4 retained',
      ]),
      err: [],
    });
    assert.ok(existsSync(target));
    assertWorktreeNotRemoved(s);
    assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
    assert.deepEqual(s.unexpected, []);
  });
  const namingIt = {
    'HostConfig.Binds alone': (source) => containerRecord(ID_A, { running: true, binds: [`${source}:/work`] }),
    'HostConfig.Mounts alone': (source) => containerRecord(ID_A, { running: true, hostMounts: [bindMount(source)] }),
  };
  for (const [field, record] of Object.entries(namingIt)) {
    await t.test(`a record naming the worktree in ${field} retains it`, async (t) => {
      const s = desktopScenario(t);
      present(s.state.docker).containers = [record(`/run/x${s.worktree}`)];
      const { exitCode, out, err } = await s.cleanup();
      assert.equal(exitCode, 4, out.join('\n'));
      assert.ok(inner(out).some((line) => line.startsWith(`retained worktree ${s.worktree}: container aaaaaaaaaaaa names it`)), out.join('\n'));
      assert.deepEqual(err, []);
      assert.ok(existsSync(s.worktree));
      assertWorktreeNotRemoved(s);
      assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
      assert.deepEqual(s.unexpected, []);
    });
  }
  // The worktree stands at <root>/link/wt, where link is a symbolic link to <root>/real.
  const behindLink = (t) => {
    const s = desktopScenario(t, ['link', 'wt']);
    renameSync(join(s.root, 'link'), join(s.root, 'real'));
    symlinkSync('real', join(s.root, 'link'), 'dir');
    return { s, canonical: join(s.root, 'real', 'wt') };
  };
  for (const [form, spelled] of /** @type {Array<[string, (s: DesktopScenario, canonical: string) => string]>} */ ([['given', (s) => s.worktree], ['canonical', (s, canonical) => canonical]])) {
    await t.test(`a record naming only the worktree's ${form} path retains it`, async (t) => {
      const { s, canonical } = behindLink(t);
      assert.notEqual(canonical, s.worktree);
      present(s.state.docker).containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(`/run/x${spelled(s, canonical)}`)] })];
      const { exitCode, out, err } = await s.cleanup();
      assert.equal(exitCode, 4, out.join('\n'));
      assert.ok(inner(out).some((line) => line.startsWith(`retained worktree ${s.worktree}: container aaaaaaaaaaaa names it`)), out.join('\n'));
      assert.deepEqual(err, []);
      assert.ok(existsSync(s.worktree));
      assertWorktreeNotRemoved(s);
      assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
      assert.deepEqual(s.unexpected, []);
    });
  }
  await t.test('on Linux the worktree is removed', async (t) => {
    const s = scenario(t);
    present(s.state.docker).containers = boundUnderUnknownPrefix(s);
    assert.deepEqual(await s.cleanup(), {
      exitCode: 0,
      out: framed([...jobRemoved(s), 'closeout-cleanup: 2 removed, 0 retained']),
      err: [],
    });
    assert.equal(existsSync(s.worktree), false);
    assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
    assert.deepEqual(s.unexpected, []);
  });
});

const SKIP_NOT_MACOS = process.platform !== 'darwin' && 'the folder spelling is read from the macOS disk';
const CASE_SENSITIVE = 'the scratch volume is case-sensitive';
const onCaseSensitiveVolume = (t) => !existsSync(join(desktopScenario(t).root, 'WT'));

test('macOS: a bind spelled in another letter case matches the real path', { skip: SKIP_NOT_MACOS }, async (t) => {
  if (onCaseSensitiveVolume(t)) {
    t.skip(CASE_SENSITIVE);
    return;
  }
  await t.test('a stopped container bound in the worktree gets rm and the worktree is removed', async (t) => {
    const s = desktopScenario(t);
    present(s.state.docker).containers = [containerRecord(ID_A, { mounts: [bindMount(join(s.root, 'WT', 'site'))] })];
    assert.deepEqual(await s.cleanup(), {
      exitCode: 0,
      out: framed(['removed container aaaaaaaaaaaa', ...jobRemoved(s), 'closeout-cleanup: 3 removed, 0 retained']),
      err: [],
    });
    assert.deepEqual(dockerCalls(s, 'stop'), []);
    assert.deepEqual(dockerCalls(s, 'rm'), [['docker', 'rm', ID_A]]);
    assert.equal(existsSync(s.worktree), false);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test('check mode answers in use for a target spelled in a third case', async (t) => {
    const s = desktopScenario(t);
    mkdirSync(join(s.worktree, 'site'));
    const target = join(s.root, 'WT', 'site');
    present(s.state.docker).containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(join(s.root, 'Wt', 'site'))] })];
    assert.deepEqual(await s.cleanup(['--check', target]), {
      exitCode: 4, out: [`in use path ${target}: container aaaaaaaaaaaa binds it`, SUMMARY(0, 0, 1, 0)], err: [],
    });
    assertNothingChanged(s);
  });
});

test('macOS: a target named in another letter case matches a bind at its real spelling', { skip: SKIP_NOT_MACOS }, async (t) => {
  if (onCaseSensitiveVolume(t)) {
    t.skip(CASE_SENSITIVE);
    return;
  }
  // The scenario's scratch folder renamed, since on this volume a second folder could not differ from it by case alone.
  const boundScratch = (t) => {
    const s = desktopScenario(t);
    const real = join(s.root, 'Scratch');
    renameSync(dirname(s.target), real);
    present(s.state.docker).containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(real)] })];
    return { s, real, target: join(s.root, 'SCRATCH') };
  };
  await t.test('check mode answers in use', async (t) => {
    const { s, target } = boundScratch(t);
    assert.deepEqual(await s.cleanup(['--check', target]), {
      exitCode: 4, out: [`in use path ${target}: container aaaaaaaaaaaa binds it`, SUMMARY(0, 0, 1, 0)], err: [],
    });
    assertNothingChanged(s);
  });
  await t.test('cleanup retains it and the folder remains', async (t) => {
    const { s, real, target } = boundScratch(t);
    assertScratchRetained(s, await s.cleanup(['23', '--scratch', target]), target, 'container aaaaaaaaaaaa binds it');
    assert.ok(existsSync(real));
    assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
    assert.deepEqual(present(s.state.docker).containers.map(({ Id }) => Id), [ID_A]);
  });
});

const DATA_VOLUME = '/System/Volumes/Data';

// A folder's spelling through the Data volume; the fixture fails unless a stat shows both spellings are one folder.
function dataSpelling(path) {
  const spelled = join(DATA_VOLUME, path);
  const [ordinary, data] = [path, spelled].map((spelling) => statSync(spelling, { bigint: true }));
  assert.deepEqual([data.dev, data.ino], [ordinary.dev, ordinary.ino]);
  return spelled;
}

test('macOS: a folder spelled through the Data volume is the same folder', { skip: SKIP_NOT_MACOS }, async (t) => {
  // The scenario's scratch folder held by a running container bound at its ordinary spelling.
  const boundScratch = (t) => {
    const s = desktopScenario(t);
    const scratch = dirname(s.target);
    present(s.state.docker).containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(scratch)] })];
    return { s, scratch, target: dataSpelling(scratch) };
  };
  await t.test('check mode answers in use for a target in the Data spelling', async (t) => {
    const { s, scratch, target } = boundScratch(t);
    assert.deepEqual(await s.cleanup(['--check', target]), {
      exitCode: 4, out: [`in use path ${target}: container aaaaaaaaaaaa binds it`, SUMMARY(0, 0, 1, 0)], err: [],
    });
    assert.ok(existsSync(scratch));
    assertNothingChanged(s);
  });
  await t.test('check mode answers not in use for a Data-spelled folder that differs from its ordinary spelling', async (t) => {
    const target = join(DATA_VOLUME, 'usr');
    const [ordinary, data] = ['/usr', target].map((spelling) => statSync(spelling, { bigint: true, throwIfNoEntry: false }));
    if (!data) {
      t.skip(`${target} does not exist on this Mac`);
      return;
    }
    // /usr exists on every Mac this runs on.
    assert.equal(data.dev, /** @type {import('node:fs').BigIntStats} */ (ordinary).dev);
    assert.notEqual(data.ino, /** @type {import('node:fs').BigIntStats} */ (ordinary).ino);
    const s = desktopScenario(t);
    present(s.state.docker).containers = [containerRecord(ID_A, { mounts: [bindMount('/usr')] })];
    assert.deepEqual(await s.cleanup(['--check', target]), { exitCode: 0, out: [`unused path ${target}`, SUMMARY(1, 0, 0, 0)], err: [] });
    assertNothingChanged(s);
  });
  await t.test('cleanup retains a scratch target in the Data spelling and the folder remains', async (t) => {
    const { s, scratch, target } = boundScratch(t);
    assertScratchRetained(s, await s.cleanup(['23', '--scratch', target]), target, 'container aaaaaaaaaaaa binds it');
    assert.ok(existsSync(scratch));
    assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
    assert.deepEqual(present(s.state.docker).containers.map(({ Id }) => Id), [ID_A]);
  });
  const assertBoundContainerRemoved = async (s, source) => {
    present(s.state.docker).containers = [containerRecord(ID_A, { mounts: [bindMount(source)] })];
    assert.deepEqual(await s.cleanup(), {
      exitCode: 0,
      out: framed(['removed container aaaaaaaaaaaa', ...jobRemoved(s), 'closeout-cleanup: 3 removed, 0 retained']),
      err: [],
    });
    assert.deepEqual(dockerCalls(s, 'stop'), []);
    assert.deepEqual(dockerCalls(s, 'rm'), [['docker', 'rm', ID_A]]);
    assert.equal(existsSync(s.worktree), false);
    assert.deepEqual(s.unexpected, []);
  };
  await t.test('a stopped container bound in the worktree in the Data spelling gets rm and the worktree is removed', async (t) => {
    const s = desktopScenario(t);
    await assertBoundContainerRemoved(s, join(dataSpelling(s.worktree), 'site'));
  });
  await t.test('the same with a component below the Data prefix in another letter case', async (t) => {
    if (onCaseSensitiveVolume(t)) {
      t.skip(CASE_SENSITIVE);
      return;
    }
    const s = desktopScenario(t);
    await assertBoundContainerRemoved(s, join(dataSpelling(s.root), 'WT', 'site'));
  });
  await t.test('a running container bound at the Data volume or above it holds the worktree and is not stopped', async (t) => {
    for (const source of [DATA_VOLUME, '/System/Volumes', '/System']) {
      const s = desktopScenario(t);
      present(s.state.docker).containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(source)] })];
      assertWorktreeRetained(s, await s.cleanup(), 'container aaaaaaaaaaaa binds a parent folder of it');
      assertWorktreeNotRemoved(s);
      assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], []);
      assert.deepEqual(present(s.state.docker).containers.map(({ Id }) => Id), [ID_A]);
    }
  });
  await t.test('a target in the Data spelling with no container relationship is removed', async (t) => {
    const s = desktopScenario(t);
    const scratch = dirname(s.target);
    const target = dataSpelling(scratch);
    assert.deepEqual(await s.cleanup(['23', '--scratch', target]), {
      exitCode: 0,
      out: framed([`removed scratch ${target}`, ...jobRemoved(s), 'closeout-cleanup: 3 removed, 0 retained']),
      err: [],
    });
    assert.equal(existsSync(scratch), false);
    assert.deepEqual(s.unexpected, []);
  });
});

// The job's run folders and another job's sit in a fixture tmpdir, and the processes carrying them in a fixture
// procRoot, one entry per pid holding its environ. The injected kill records each signal and ends the process by
// removing its entry, unless its pid is in `holds`, which outlives every signal, and then runs the pid's `spawns`
// entry, if any, as it ends; the injected sleep records each wait.
// The sweep runs the command's main through the scenario harness with these seams.
function runFolderScenario(t) {
  const s = scenario(t);
  const temp = join(s.root, 'tmp');
  const procRoot = join(s.root, 'proc');
  mkdirSync(temp);
  mkdirSync(procRoot);
  const runFolder = (canonicalRoot, suffix) => {
    const path = join(temp, `${runFolderPrefix(canonicalRoot)}${suffix}`);
    mkdirSync(path);
    writeFileSync(join(path, 'left-behind.txt'), '');
    return path;
  };
  const environ = (pid, text) => {
    mkdirSync(join(procRoot, pid));
    writeFileSync(join(procRoot, pid, 'environ'), text);
  };
  const carry = (pid, ...pairs) => environ(pid, pairs.map((pair) => `${pair}\0`).join(''));
  const kills = [];
  const sleeps = [];
  const holds = new Set();
  const spawns = new Map();
  const sweep = async () => {
    const { exitCode, out, err } = await s.cleanup(['23'], {
      tmpdir: temp,
      procRoot,
      kill: (pid, signal) => {
        kills.push([pid, signal]);
        if (holds.has(pid)) return;
        rmSync(join(procRoot, String(pid)), { recursive: true, force: true });
        spawns.get(pid)?.();
      },
      sleep: (ms) => sleeps.push(ms),
    });
    return { exitCode, lines: [...out, ...err] };
  };
  return { ...s, procRoot, runFolder, environ, carry, kills, sleeps, holds, spawns, sweep };
}

test('closeout stops its own run folder process and removes the folder', { skip: SKIP_POSIX }, async (t) => {
  const s = runFolderScenario(t);
  const own = s.runFolder(s.worktree, 'a1b2c3');
  s.carry('4242', 'PATH=/usr/bin', `TMPDIR=${own}`);
  const { lines, exitCode } = await s.sweep();
  assert.deepEqual(s.kills, [[4242, 'SIGTERM']]);
  assert.equal(existsSync(own), false);
  assert.ok(inner(lines).includes('stopped pid 4242'), lines.join('\n'));
  assert.ok(inner(lines).includes(`removed run folder ${own}`), lines.join('\n'));
  assert.equal(exitCode, 0);
  assert.deepEqual(s.unexpected, []);
});

test('closeout reports every carrier it stopped, a replacement included', { skip: SKIP_POSIX }, async (t) => {
  const s = runFolderScenario(t);
  const own = s.runFolder(s.worktree, 'a1b2c3');
  s.carry('301', `TMPDIR=${own}`);
  // 301 starts 302 in the same folder as it ends.
  s.spawns.set(301, () => s.carry('302', `TMPDIR=${own}`));
  const { lines, exitCode } = await s.sweep();
  assert.deepEqual(s.kills, [[301, 'SIGTERM'], [302, 'SIGTERM']]);
  assert.deepEqual(inner(lines).filter((line) => line.startsWith('stopped pid')), ['stopped pid 301', 'stopped pid 302']);
  assert.ok(inner(lines).includes(`removed run folder ${own}`), lines.join('\n'));
  assert.equal(exitCode, 0);
  assert.deepEqual(s.unexpected, []);
});

test('closeout leaves another job run folder and process alone', { skip: SKIP_POSIX }, async (t) => {
  const s = runFolderScenario(t);
  const own = s.runFolder(s.worktree, 'a1b2c3');
  const other = s.runFolder(join(s.root, 'other-job'), 'd4e5f6');
  s.carry('5151', `TMPDIR=${other}`);
  const { lines } = await s.sweep();
  assert.ok(inner(lines).includes(`removed run folder ${own}`), lines.join('\n'));
  assert.equal(existsSync(other), true);
  assert.equal(existsSync(join(s.procRoot, '5151')), true);
  assert.deepEqual(s.kills, []);
  assert.deepEqual(inner(lines).filter((line) => line.includes(other) || line.includes('5151')), []);
  assert.deepEqual(s.unexpected, []);
});

test('an unreadable or malformed process environment never stops a process', { skip: SKIP_POSIX }, async (t) => {
  const s = runFolderScenario(t);
  const own = s.runFolder(s.worktree, 'a1b2c3');
  // Unreadable: environ is a directory, or the pid entry has none.
  mkdirSync(join(s.procRoot, '4301', 'environ'), { recursive: true });
  mkdirSync(join(s.procRoot, '4302'));
  // Malformed: the folder only in another variable, a TMPDIR without `=`, and pid entries that are not pids.
  s.carry('4303', `XTMPDIR=${own}`, `NOTE=TMPDIR=${own}`);
  s.environ('4304', `TMPDIR${own}`);
  s.carry('0043', `TMPDIR=${own}`);
  s.carry('self', `TMPDIR=${own}`);
  const { lines } = await s.sweep();
  assert.deepEqual(s.kills, []);
  assert.deepEqual(inner(lines).filter((line) => line.startsWith('stopped pid')), []);
  assert.ok(inner(lines).includes(`removed run folder ${own}`), lines.join('\n'));
  assert.equal(existsSync(own), false);
  assert.deepEqual(s.unexpected, []);
});

test('a retained run folder keeps the worktree and the branch until a later closeout removes them all', { skip: SKIP_POSIX }, async (t) => {
  const s = runFolderScenario(t);
  const own = s.runFolder(s.worktree, 'a1b2c3');
  s.carry('4242', `TMPDIR=${own}`);
  s.holds.add(4242);
  const first = await s.sweep();
  assert.deepEqual(s.kills, [[4242, 'SIGTERM'], [4242, 'SIGKILL']]);
  assert.ok(inner(first.lines).includes(`retained run folder ${own}: still carried after SIGKILL by pid 4242`), first.lines.join('\n'));
  assert.ok(inner(first.lines).includes(`retained worktree ${s.worktree}: its run folder ${own} is retained`), first.lines.join('\n'));
  assert.ok(inner(first.lines).includes('retained branch job/23: its worktree is retained'), first.lines.join('\n'));
  assert.equal(first.exitCode, 4);
  assert.equal(existsSync(own), true);
  assert.equal(existsSync(s.worktree), true);
  // The hold clears: the process ends on its own.
  rmSync(join(s.procRoot, '4242'), { recursive: true, force: true });
  const retry = await s.sweep();
  assert.ok(inner(retry.lines).includes(`removed run folder ${own}`), retry.lines.join('\n'));
  assert.ok(inner(retry.lines).includes(`removed worktree ${s.worktree}`), retry.lines.join('\n'));
  assert.ok(inner(retry.lines).includes('removed branch job/23'), retry.lines.join('\n'));
  assert.equal(retry.exitCode, 0);
  assert.equal(existsSync(own), false);
  assert.equal(existsSync(s.worktree), false);
  assert.deepEqual(s.unexpected, []);
});

// The whole machine's sweep: every job branch, job worktree and attributable Codex outer folder, each accounted for.
const OPEN_TIP = '6'.repeat(40);
const DIRECT_TIP = '5'.repeat(40);
const OWN_TIP = '7'.repeat(40);
const sweepItems = (lines) => lines.filter((line) => line.startsWith('sweep #'));
const outerLines = (lines) => lines.filter((line) => line.startsWith('sweep outer folder '));

// A sweep with job/23 gone, its worktree registration and branch both, so only what a case adds is inventoried.
function emptyScenario(t, mainDirectory) {
  const s = scenario(t, undefined, mainDirectory);
  s.state.branch = false;
  s.state.records = s.state.records.slice(0, 1);
  return s;
}

// A Codex outer folder holding only its marker; settled, the folder and its marker unchanged for two hours.
function markerFolder(s, name, settled) {
  const outer = join(s.root, '.codex', 'worktrees', name);
  mkdirSync(outer, { recursive: true });
  const marker = join(outer, CODEX_MARKER);
  writeFileSync(marker, '');
  if (settled) {
    const then = new Date(Date.now() - 2 * 60 * 60 * 1000);
    utimesSync(marker, then, then);
    utimesSync(outer, then, then);
  }
  return outer;
}

// The main checkout as a home listing each named clone, coordinated, at <root>/clones/<name> with origin example/<name>.
function homeClones(s, names, directories = names) {
  mkdirSync(join(s.mainDir, '.agents'));
  const clones = names.map((name, index) => ({ name, root: join(s.root, 'clones', directories[index]), repository: `example/${name}`,
    records: /** @type {Array<{ path: string, head: string }>} */ ([]), tips: {}, jobs: {}, preflight: {},
    preflightAt: /** @type {Record<string, Record<string, Reply>>} */ ({}) }));
  for (const { root } of clones) mkdirSync(root, { recursive: true });
  writeFileSync(join(s.mainDir, '.agents', 'home-projects.json'), JSON.stringify({
    projects: clones.map(({ name, root, repository }) => ({
      name, path: root, repository, board: { tracker: 'github', owner: 'example', project: 1 }, coordinated: true,
    })),
  }));
  s.state.clones = clones;
  return clones;
}

test('sweep: a held target prints its line on two consecutive runs', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  const s = scenario(t);
  s.state.card = { state: 'CLOSED', stateReason: 'COMPLETED' };
  s.state.prs = [];
  s.state.head = () => AFTER;
  s.state.branchTip = AFTER;
  const held = `sweep #23 unmerged: held: branch job/23 at ${AFTER} and worktree ${s.worktree} at ${AFTER}; ` +
    `keep: git -C ${s.worktree} branch -m job/23 kept/23 | drop: git worktree remove ${s.worktree} && git branch -D job/23`;
  for (const run of ['first', 'second']) {
    const result = await s.cleanup(['--sweep']);
    assert.deepEqual(sweepItems(result.out), [held], `${run} run: ${JSON.stringify(result)}`);
    assert.ok(result.out.includes('cleanup sweep: incomplete, 1 finished job(s) left'), `${run} run: ${JSON.stringify(result)}`);
    assert.equal(result.exitCode, 4, `${run} run: ${JSON.stringify(result)}`);
  }
  assert.ok(existsSync(s.worktree));
  assertWorktreeNotRemoved(s);
  assert.deepEqual(s.unexpected, []);
});

test('ANTI-REGRESSION: sweep: the classes add up to the inventory, and an unreadable card, an unavailable ancestry read or an unreadable inventory fails loudly', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  await t.test('one job of each class and a settled marker-only outer folder', async (t) => {
    const s = scenario(t);
    derivedProof(s);
    s.state.jobs = {
      24: { tip: OPEN_TIP, card: { state: 'OPEN', stateReason: null } },
      25: { tip: DIRECT_TIP, prs: [] },
      26: { tip: OWN_TIP, prs: [] },
      27: { tip: AFTER, prs: [] },
      28: { tip: AFTER, issue: reply(1, '', 'HTTP 502: Bad Gateway\n') },
    };
    s.state.commits = {
      [DIRECT_TIP]: { inMain: reply(0), message: reply(0, `Deliver the job\n\n${RECEIPT}\nPushed checks: ${PUSHED_CHECKS}\n\nCloses #25\n`) },
      [OWN_TIP]: { inMain: reply(0) },
    };
    const orphan = markerFolder(s, 'orphan', true);
    const result = await s.cleanup(['--sweep']);
    const report = JSON.stringify(result);
    for (const prefix of [
      `sweep #23 merged-pr: removed: ${s.worktree}: `, 'sweep #24 open: untouched: ', 'sweep #25 direct: removed: ',
      'sweep #26 nothing-own: removed: ', 'sweep #28 unknown: held: ', `sweep outer folder ${orphan}: removed`,
    ]) assert.equal(result.out.filter((line) => line.startsWith(prefix)).length, 1, `${prefix}\n${report}`);
    assert.ok(result.out.includes(`sweep #27 unmerged: held: branch job/27 at ${AFTER}; keep: git branch -m job/27 kept/27 | drop: git branch -D job/27`), report);
    assert.equal(sweepItems(result.out).length, 6, report);
    assert.ok(result.out.includes('cleanup sweep: 6 job(s): 1 open, 1 merged-pr, 1 direct, 1 nothing-own, 1 unmerged, 1 unknown; 1 outer folder(s)'), report);
    assert.ok(result.out.includes('cleanup sweep: incomplete, 2 finished job(s) left'), report);
    assert.equal(result.exitCode, 4, report);
    assert.equal(existsSync(s.worktree), false, report);
    assert.equal(s.state.branch, false, report);
    assert.deepEqual(Object.values(s.state.jobs).map(({ tip }) => tip), [OPEN_TIP, null, null, AFTER, AFTER]);
    assert.equal(existsSync(orphan), false, report);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test('an unavailable ancestry read', async (t) => {
    const s = emptyScenario(t);
    s.state.jobs = { 24: { tip: OWN_TIP, prs: [] } };
    s.state.commits = { [OWN_TIP]: { inMain: reply(128, '', `fatal: bad object ${OWN_TIP}\n`) } };
    const result = await s.cleanup(['--sweep']);
    const report = JSON.stringify(result);
    assert.equal(sweepItems(result.out).length, 1, report);
    assert.ok(sweepItems(result.out)[0].startsWith('sweep #24 unknown: held: '), report);
    assert.deepEqual(result.out.filter((line) => line.includes('keep:')), [], report);
    assert.ok(result.out.includes('cleanup sweep: incomplete, 1 finished job(s) left'), report);
    assert.equal(result.exitCode, 4, report);
    assert.equal(s.state.jobs[24].tip, OWN_TIP);
    assert.deepEqual(s.unexpected, []);
  });
  for (const [name, unreadable] of /** @type {Array<[string, (s: Scenario) => void]>} */ ([
    ['an unreadable worktree list', (s) => { s.state.worktreeList = reply(128, '', 'fatal: not a git repository\n'); }],
    ['an unreadable job branch list', (s) => { s.state.branchList = reply(128, '', 'fatal: not a git repository\n'); }],
  ])) {
    await t.test(name, async (t) => {
      const s = scenario(t);
      derivedProof(s);
      unreadable(s);
      const result = await s.cleanup(['--sweep']);
      assert.equal(result.exitCode, 1, JSON.stringify(result));
      assert.deepEqual(s.calls.filter(([command]) => command === 'gh'), []);
      assert.ok(existsSync(s.worktree));
      assertWorktreeNotRemoved(s);
      assert.deepEqual(s.unexpected, []);
    });
  }
});

test('sweep: a detached worktree in a job folder is found, the home layout included', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  await t.test("this repository's job folder", async (t) => {
    const s = emptyScenario(t);
    const detached = join(s.mainDir, '.claude', 'worktrees', 'job-24');
    mkdirSync(detached, { recursive: true });
    s.state.records.push({ path: detached, head: AFTER });
    s.state.jobs = { 24: { prs: [] } };
    const result = await s.cleanup(['--sweep']);
    assert.deepEqual(sweepItems(result.out), [
      `sweep #24 unmerged: held: worktree ${detached} at ${AFTER}; keep: git -C ${detached} switch -c kept/24 | drop: git worktree remove ${detached}`,
    ], JSON.stringify(result));
    assert.equal(result.exitCode, 4, JSON.stringify(result));
    assert.ok(existsSync(detached));
    assert.deepEqual(worktreeRemovals(s), []);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test('#1286 review: a one-card cleanup reports the same registered detached checkout and keep or drop commands as a sweep', async (t) => {
    const s = emptyScenario(t);
    const detached = join(s.mainDir, '.claude', 'worktrees', 'job-24');
    mkdirSync(detached, { recursive: true });
    s.state.records.push({ path: detached, head: AFTER });
    s.state.jobs = { 24: { prs: [] } };
    const line = `sweep #24 unmerged: held: worktree ${detached} at ${AFTER}; keep: git -C ${detached} switch -c kept/24 | drop: git worktree remove ${detached}`;
    for (const args of [['--sweep'], ['24']]) {
      const result = await s.cleanup(args);
      assert.equal(result.exitCode, 4, `cleanup ${args.join(' ')}: ${JSON.stringify(result)}`);
      assert.deepEqual(sweepItems(result.out), [line], JSON.stringify(result));
      assert.ok(existsSync(detached), JSON.stringify(result));
      assert.deepEqual(worktreeRemovals(s), []);
    }
    assert.deepEqual(s.unexpected, []);
  });
  await t.test("a home clone's job folder", async (t) => {
    const s = emptyScenario(t);
    const [alpha] = homeClones(s, ['alpha']);
    const detached = join(s.mainDir, 'worktrees', 'alpha', 'job-31');
    mkdirSync(detached, { recursive: true });
    alpha.records.push({ path: detached, head: AFTER });
    alpha.jobs = { 31: { prs: [] } };
    const result = await s.cleanup(['--sweep']);
    const items = sweepItems(result.out);
    assert.equal(items.length, 1, JSON.stringify(result));
    assert.ok(items[0].startsWith(`sweep #31 unmerged: held: worktree ${detached} at ${AFTER}; keep: git -C ${detached} switch -c kept/31 | drop: `), JSON.stringify(result));
    assert.equal(result.exitCode, 4, JSON.stringify(result));
    assert.ok(existsSync(detached));
    assert.deepEqual(worktreeRemovals(s), []);
    assert.deepEqual(s.unexpected, []);
  });
});

test('ANTI-REGRESSION: sweep: on win32 every target is reported held with exit 4', async (t) => { // new behaviour
  const s = scenario(t);
  derivedProof(s);
  s.state.jobs = { 24: { tip: OWN_TIP, prs: [] } };
  s.state.commits = { [OWN_TIP]: { inMain: reply(0) } };
  const result = await s.cleanup(['--sweep'], { platform: 'win32' });
  const report = JSON.stringify(result);
  const items = sweepItems(result.out);
  assert.equal(items.length, 2, report);
  for (const card of ['23', '24']) {
    assert.equal(items.filter((line) => new RegExp(`^sweep #${card} \\S+: held: `).test(line)).length, 1, `#${card}\n${report}`);
  }
  assert.ok(result.out.some((line) => line.startsWith('cleanup sweep: incomplete, ')), report);
  assert.equal(result.exitCode, 4, report);
  assert.deepEqual(s.calls.filter(([command]) => ['docker', 'lsof', 'ps'].includes(command)), []);
  assert.ok(existsSync(s.worktree));
  assertWorktreeNotRemoved(s);
  assert.equal(s.state.jobs[24].tip, OWN_TIP);
  assert.deepEqual(s.unexpected, []);
});

test('ANTI-REGRESSION: sweep: a merged job nobody closed out is gone after one --sweep through real git', { skip: process.platform !== 'linux' && 'real Git fixture uses native Linux command fakes' }, (t) => { // new behaviour
  const f = cliFixture(t, DOCKER_EMPTY);
  const git = (...args) => {
    const result = f.git(['-C', f.repository, ...args]);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  git('branch', '-M', 'main');
  writeFileSync(join(f.worktree, 'kept.txt'), 'delivered squash content\n');
  git('-C', f.worktree, 'add', '--', 'kept.txt');
  git('-C', f.worktree, '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'job changes');
  const head = git('rev-parse', 'refs/heads/job/23');
  git('merge', '--squash', 'job/23');
  git('-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'squash delivery');
  const merged = git('rev-parse', 'main');
  git('remote', 'set-url', 'origin', 'https://github.com/example/workflow.git');
  git('update-ref', 'refs/remotes/origin/main', merged);
  // Only GitHub metadata is fake here; the branch tip, ancestry and removal come from real Git, and nobody names the job.
  f.pulls([listedPr({ headRefOid: head, mergeCommit: { oid: merged } })]);
  const result = f.command(['--sweep']);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(result.stderr, '');
  assert.equal(f.registered(), false);
  assert.equal(existsSync(f.worktree), false);
  assert.equal(f.branchStatus(), 1);
  const lines = result.stdout.split('\n');
  assert.equal(lines.filter((line) => line.startsWith(`sweep #23 merged-pr: removed: ${f.worktree}: `) && line.includes(PR_URL)).length, 1, result.stdout);
  assert.ok(lines.includes('cleanup sweep: 1 job(s): 0 open, 1 merged-pr, 0 direct, 0 nothing-own, 0 unmerged, 0 unknown; 0 outer folder(s)'), result.stdout);
  assert.ok(lines.includes('cleanup sweep: complete, 0 finished jobs left'), result.stdout);
});

test('sweep: an outer folder whose checkout names this repository but is no longer registered is held, and one naming another repository gets no line', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  const s = emptyScenario(t);
  // An outer folder holding its marker and a checkout whose .git file names a worktree of the common directory given.
  const checkout = (name, commonDir) => {
    const outer = markerFolder(s, name, true);
    const gitdir = join(commonDir, 'worktrees', name);
    mkdirSync(gitdir, { recursive: true });
    mkdirSync(join(outer, 'repository'));
    writeFileSync(join(outer, 'repository', '.git'), `gitdir: ${gitdir}\n`);
    return outer;
  };
  const mine = checkout('mine', join(s.mainDir, '.git'));
  const theirs = checkout('theirs', join(s.root, 'elsewhere', '.git'));
  const result = await s.cleanup(['--sweep']);
  assert.deepEqual(outerLines(result.out), [`sweep outer folder ${mine}: held: its worktree is no longer registered`], JSON.stringify(result));
  assert.deepEqual([...result.out, ...result.err].filter((line) => line.includes(theirs)), []);
  for (const outer of [mine, theirs]) assert.ok(existsSync(join(outer, CODEX_MARKER)), outer);
  assert.deepEqual(s.unexpected, []);
});

test('ANTI-REGRESSION: sweep: an orphan Codex outer folder holding only its marker is removed with no flag once settled, a younger one is held, and a failed folder removal restores its marker', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  await t.test('settled and younger', async (t) => {
    const s = emptyScenario(t);
    const settled = markerFolder(s, 'settled', true);
    const younger = markerFolder(s, 'younger', false);
    const result = await s.cleanup(['--sweep']);
    const report = JSON.stringify(result);
    assert.equal(outerLines(result.out).filter((line) => line.startsWith(`sweep outer folder ${settled}: removed`)).length, 1, report);
    assert.equal(outerLines(result.out).filter((line) => line.startsWith(`sweep outer folder ${younger}: held: `)).length, 1, report);
    assert.equal(existsSync(settled), false, report);
    assert.equal(readFileSync(join(younger, CODEX_MARKER), 'utf8'), '');
    assert.deepEqual(s.unexpected, []);
  });
  for (const change of ['refresh', 'replace']) {
    await t.test(`#1286 review: orphan marker ${change} during Docker discovery holds its outer folder`, async (t) => {
      const s = emptyScenario(t);
      const outer = markerFolder(s, 'settled', true);
      const marker = join(outer, CODEX_MARKER);
      const original = statSync(marker);
      let changed = false;
      s.state.onDocker = () => {
        if (changed) return;
        changed = true;
        if (change === 'replace') {
          renameSync(marker, join(s.root, 'original-marker'));
          writeFileSync(marker, '');
        }
        const now = new Date();
        utimesSync(marker, now, now);
      };

      const result = await s.cleanup(['--sweep']);
      const report = JSON.stringify(result);

      assert.ok(changed, 'the Docker callback must change the original marker');
      assert.ok(existsSync(marker), report);
      const current = statSync(marker);
      if (change === 'replace') assert.notEqual(current.ino, original.ino);
      assert.ok(current.mtimeMs > original.mtimeMs);
      assert.ok(outerLines(result.out).some((line) => line.startsWith(`sweep outer folder ${outer}: held: `)), report);
      assert.equal(result.exitCode, 4, report);
      assert.deepEqual(s.unexpected, []);
    });
  }
  await t.test('#1286 review: an orphan folder changed during Docker discovery must settle again', async (t) => {
    const s = emptyScenario(t);
    const outer = markerFolder(s, 'settled', true);
    const marker = join(outer, CODEX_MARKER);
    const originalMarker = statSync(marker);
    const originalFolderMtime = statSync(outer).mtimeMs;
    let changed = false;
    s.state.onDocker = () => {
      if (changed) return;
      const child = join(outer, 'starting-checkout');
      writeFileSync(child, '');
      rmSync(child);
      const mtime = statSync(outer).mtimeMs;
      assert.ok(mtime > originalFolderMtime && Date.now() - mtime < 60 * 60 * 1000);
      changed = true;
    };

    const result = await s.cleanup(['--sweep']);
    const report = JSON.stringify(result);

    assert.ok(changed, 'the Docker callback must change the folder');
    assert.ok(existsSync(outer), report);
    const currentMarker = statSync(marker);
    assert.equal(currentMarker.ino, originalMarker.ino);
    assert.equal(currentMarker.mtimeMs, originalMarker.mtimeMs);
    assert.ok(outerLines(result.out).some((line) => line.startsWith(`sweep outer folder ${outer}: held: `)), report);
    assert.equal(result.exitCode, 4, report);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test('a failed folder removal', { skip: process.getuid?.() === 0 && 'root removes a folder from a read-only parent' }, async (t) => {
    const s = emptyScenario(t);
    const settled = markerFolder(s, 'settled', true);
    // The marker inside the folder can go, but the folder cannot leave its read-only parent.
    const parent = dirname(settled);
    chmodSync(parent, 0o555);
    let result;
    try {
      result = await s.cleanup(['--sweep']);
    } finally {
      chmodSync(parent, 0o755);
    }
    const report = JSON.stringify(result);
    assert.equal(outerLines(result.out).filter((line) => line.startsWith(`sweep outer folder ${settled}: held: `)).length, 1, report);
    assert.ok(existsSync(join(settled, CODEX_MARKER)) && lstatSync(join(settled, CODEX_MARKER)).isFile(), report);
    assert.equal(readFileSync(join(settled, CODEX_MARKER), 'utf8'), '');
    assert.deepEqual(s.unexpected, []);
  });
});

test("sweep: a home sweep cleans one project's finished job 5 and keeps the sibling project's job 5 checkout and branch", { skip: SKIP_POSIX }, async (t) => { // existing behaviour
  const s = emptyScenario(t);
  const [alpha, beta] = homeClones(s, ['alpha', 'beta']);
  const jobOf = (clone) => join(s.mainDir, 'worktrees', clone.name, 'job-5');
  for (const clone of [alpha, beta]) {
    mkdirSync(jobOf(clone), { recursive: true });
    clone.records.push({ path: jobOf(clone), branch: 'refs/heads/job/5', head: OWN_TIP });
    clone.tips = { 5: OWN_TIP };
  }
  alpha.jobs = { 5: { prs: [listedPr({ headRefName: 'job/5', headRefOid: OWN_TIP, url: 'https://github.com/example/alpha/pull/42' })] } };
  beta.jobs = { 5: { card: { state: 'OPEN', stateReason: null }, prs: [] } };
  s.state.commits = { [OWN_TIP]: { inMain: reply(1) }, [MERGE]: { inMain: reply(0) } };
  const result = await s.cleanup(['--sweep']);
  const report = JSON.stringify(result);
  assert.equal(existsSync(jobOf(alpha)), false, report);
  assert.equal(alpha.tips[5], undefined, report);
  assert.ok(existsSync(jobOf(beta)), report);
  assert.equal(beta.tips[5], OWN_TIP, report);
  // Each git command run in a clone, without its `-C <clone>`.
  const inClone = (clone) => s.calls
    .filter(([command, ...args]) => command === 'git' && args.includes('-C') && [clone.root, jobOf(clone)].includes(args[args.indexOf('-C') + 1]))
    .map(([, ...args]) => args.filter((_, index) => index !== args.indexOf('-C') && index !== args.indexOf('-C') + 1).join(' '));
  assert.ok(inClone(alpha).some((command) => command.startsWith('worktree remove ')), report);
  assert.deepEqual(inClone(beta).filter((command) => /^(?:worktree remove|branch -[dD])/.test(command)), [], report);
  assert.ok(result.out.some((line) => line.startsWith('sweep #5 open: untouched')), report);
  assert.deepEqual(s.unexpected, []);
});

test('ANTI-REGRESSION: sweep: a home clone whose preflight reads find a file monitor or hook is held, no other git command runs in it, and the next project is still swept', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  const s = emptyScenario(t);
  const [alpha, beta] = homeClones(s, ['alpha', 'beta']);
  alpha.preflight = { 'core.fsmonitor': reply(0, `file:${join(alpha.root, '.git', 'config')}\0true\0`) };
  beta.tips = { 32: AFTER };
  beta.jobs = { 32: { prs: [] } };
  const result = await s.cleanup(['--sweep']);
  const report = JSON.stringify(result);
  // Each git command run in a clone, without its `-C <clone>`.
  const inClone = (clone) => s.calls
    .filter(([command, ...args]) => command === 'git' && args.includes('-C') && args[args.indexOf('-C') + 1] === clone.root)
    .map(([, ...args]) => args.filter((_, index) => index !== args.indexOf('-C') && index !== args.indexOf('-C') + 1).join(' '));
  const ran = inClone(alpha);
  assert.ok(ran.includes('config --show-origin -z --get core.fsmonitor'), report);
  assert.deepEqual(ran.filter((command) => !command.startsWith('config ') && !command.startsWith('rev-parse --path-format=absolute --git-path ')), [], report);
  assert.deepEqual(s.calls.filter(([command, ...args]) => command === 'gh' && args.includes('github.com/example/alpha')), []);
  assert.ok([...result.out, ...result.err].some((line) => line.includes(alpha.root) && line.includes('core.fsmonitor')), report);
  assert.ok(inClone(beta).includes('config --show-origin -z --get core.fsmonitor'), report);
  assert.ok(inClone(beta).includes('worktree list --porcelain -z'), report);
  assert.ok(result.out.some((line) => line.startsWith(`sweep #32 unmerged: held: branch job/32 at ${AFTER}`)), report);
  assert.equal(result.exitCode, 4, report);
  assert.deepEqual(s.unexpected, []);
});

// A finished job's background processes: its merge watch, the gh launcher and gh-webhook forwarder it started, and a
// delivery hold, each running with a job worktree as its working folder. The hand-written watch record names the watch,
// launcher and forwarder by pid and start time, as `ps` prints it in the C locale and UTC, and the forwarding hook by id.
const WATCH_STARTED = 'Tue Dec 1 10:00:00 2026';
const LAUNCHER_STARTED = 'Tue Dec 1 10:00:01 2026';
const FORWARDER_STARTED = 'Tue Dec 1 10:00:02 2026';
const WATCH_RECORD = JSON.stringify({
  watch: { pid: 4100, started: WATCH_STARTED }, launcher: { pid: 4101, started: LAUNCHER_STARTED },
  forwarder: { pid: 4102, started: FORWARDER_STARTED }, hookId: 7,
});
const REPLACEMENT_WATCH_RECORD = JSON.stringify({ ...JSON.parse(WATCH_RECORD), hookId: 99 });
const FORWARD_ARGS = '--repo example/workflow --events pull_request,push,check_run,status,workflow_job';
const WATCH_ROW = { pid: 4100, ppid: 900, started: WATCH_STARTED, args: 'node /w/scripts/merge-watch.mjs 42' };
const REUSED_WATCH_PID_ROW = { pid: WATCH_ROW.pid, ppid: 901, started: 'Tue Dec 1 10:01:00 2026', args: 'sleep 60' };
const LAUNCHER_ROW = { pid: 4101, ppid: 4100, started: LAUNCHER_STARTED, args: `gh webhook forward ${FORWARD_ARGS}` };
const FORWARDER_ROW = { pid: 4102, ppid: 4101, started: FORWARDER_STARTED,
  args: `/home/u/.local/share/gh/extensions/gh-webhook/gh-webhook forward ${FORWARD_ARGS}` };
const holdRow = (pid, args = 'node /w/scripts/merge-watch.mjs --hold-delivery') => ({ pid, ppid: 900, started: WATCH_STARTED, args });
const forwardingHooks = () => [[{ id: 7, name: 'cli', active: true, created_at: '2026-12-01T00:00:00Z' }]];
const HOOK_LIST = '--paginate --slurp repos/example/workflow/hooks?per_page=100';
const HOOK_DELETE = '-X DELETE repos/example/workflow/hooks/7';
const ENDED_UNATTRIBUTED = "its merge watch has ended and no finished job's process it names was running; run node scripts/merge-watch.mjs <pull request> in the job that ran it";
// The sweep's own lines about background processes, the watch record and its hook.
const backgroundLines = (lines) => lines.filter((line) => /^sweep (process |watch record |background processes: )/.test(line));

// A scenario whose sweep reads `procRoot` for each pid's working folder and signals through a `kill` that records each
// signal and ends the process: gone from the table, `procRoot` and `lsof.open`. `run` adds a table row whose working
// folder is `folder`, `command` is the scenario's own command answers, and `record` writes example/workflow's watch
// record, private as the merge watch writes it.
/** @typedef {ReturnType<typeof processScenario>} ProcessScenario */
function processScenario(t) {
  const s = scenario(t);
  const procRoot = join(s.root, 'proc');
  mkdirSync(procRoot);
  const recordPath = join(s.watchStateDir, `${createHash('sha256').update('example/workflow').digest('hex').slice(0, 16)}.json`);
  const kills = [];
  const sleeps = [];
  const run = (row, folder) => {
    s.state.table.push({ ...row });
    mkdirSync(join(procRoot, String(row.pid)));
    symlinkSync(folder, join(procRoot, String(row.pid), 'cwd'));
  };
  const record = (text = WATCH_RECORD) => {
    writeFileSync(recordPath, text, { mode: 0o600 });
    chmodSync(recordPath, 0o600);
  };
  const sweep = async (args = ['--sweep'], seams = {}) => {
    const { exitCode, out, err } = await s.cleanup(args, {
      procRoot,
      kill: (pid, signal) => {
        kills.push([pid, signal]);
        s.state.table = s.state.table.filter((row) => row.pid !== pid);
        rmSync(join(procRoot, String(pid)), { recursive: true, force: true });
        const lsof = present(s.state.lsof);
        lsof.open = lsof.open.filter((entry) => entry.pid !== pid);
      },
      sleep: (ms) => sleeps.push(ms),
      ...seams,
    });
    return { exitCode, out, err, lines: [...out, ...err], report: JSON.stringify({ exitCode, out, err }) };
  };
  // The hook calls made so far, each without its leading `gh api`.
  const hookCalls = () => s.calls.filter(([name, command]) => name === 'gh' && command === 'api').map((call) => call.slice(2).join(' '));
  const deletes = () => hookCalls().filter((call) => call.startsWith('-X DELETE'));
  const sortedKills = () => [...kills].sort(([a], [b]) => a - b);
  return { ...s, command: s.run, procRoot, recordPath, kills, sleeps, run, record, sweep, hookCalls, deletes, sortedKills };
}

const CLEANUP_LOCK_URL = new URL('./cap-lock.mjs', import.meta.url).href;
const CLEANUP_GATE_LINUX = {
  skip: (process.platform !== 'linux' && 'the cleanup fixture uses Linux process and command boundaries')
    || (!existsSync(new URL('./herdr-cleanup.mjs', import.meta.url)) && 'the installed Herdr add-on is absent'),
};
const cleanupHash = (text) => createHash('sha256').update(text).digest('hex');
const readPresent = (path) => existsSync(path) ? readFileSync(path, 'utf8') : null;

function cleanupIdentity(path) {
  const physical = realpathSync.native(path);
  const { dev, ino, birthtimeNs } = statSync(physical, { bigint: true });
  return { path: physical, dev: String(dev), ino: String(ino), birthtimeNs: birthtimeNs > 0n ? String(birthtimeNs) : null };
}

// As in coordinator-fixtures.mjs's externalLockProbe, a separate process must contend for the operating-system lock.
const cleanupProbeArgs = (path) => ['--input-type=module', '-e', `
  import { lockLeadFile } from ${JSON.stringify(CLEANUP_LOCK_URL)};
  const lock = await lockLeadFile(${JSON.stringify(path)}, { waitMs: 0 });
  lock?.release();
  console.log(lock === undefined ? 'busy' : 'free');`];

async function cleanupLockHolder(path, options) {
  const child = spawn(process.execPath, ['--input-type=module', '-e', `
    import { once } from 'node:events';
    import { lockLeadFile } from ${JSON.stringify(CLEANUP_LOCK_URL)};
    const lock = await lockLeadFile(${JSON.stringify(path)}, { waitMs: 0 });
    if (!lock) throw new Error('fixture could not acquire cleanup.lock');
    const released = once(process.stdin, 'end');
    process.stdin.resume();
    console.log('held');
    await released;
    lock.release();`], { ...options, timeout: 20_000 });
  let errors = '';
  child.stderr.on('data', (chunk) => { errors += chunk; });
  const finished = once(child, 'close');
  const ready = await Promise.race([
    once(child.stdout, 'data').then(([chunk]) => String(chunk).trim()),
    finished.then(([code]) => `holder exited ${code}: ${errors}`),
  ]);
  assert.equal(ready, 'held');
  return async () => {
    child.stdin.end();
    const [code] = await finished;
    assert.equal(code, 0, errors);
  };
}

/** @typedef {{ read: number, path: string, text?: string, link?: string, away?: boolean }} OriginReadChange */
/** @typedef {{ command: string, args: string[], effect?: boolean, number?: number, changed?: boolean, outers?: string[] }} JournalEntry */
// Private native command stand-ins use real Git's checkout and reflog layout, including a separate Git admin directory.
// With `enrolled`, the repository is the clone at projects/workflow of a Home at the fixture root, whose fetched main
// enables Herdr and coordinates it with the repository ID R_workflow. With `neighbour`, card 24 is a second removable job
// with its own checkout and no terminal, so no witness. `holds` are delivery holds [pid, card], in process table order.
// `containers` names the worktrees Docker lists a running container bound at, card 23's `job` and `temporary` ones and card
// 24's `neighbour`: the first has ID_A, the second ID_B.
function cleanupGateFixture(t, { enabled = true, extra = false, backgroundWatch = true, liveWatch = false, enrolled = false,
  neighbour = false, containers = /** @type {Array<'job' | 'temporary' | 'neighbour'>} */ ([]), holds = /** @type {Array<[number, 23 | 24]>} */ ([]) } = {}) {
  const f = cliFixture(t, containers.length ? DOCKER_FILES : DOCKER_EMPTY, {}, ['.codex', 'worktrees', 'job-23', 'repository'], true,
    enrolled ? ['projects', 'workflow'] : undefined);
  const root = enrolled ? dirname(dirname(f.repository)) : dirname(f.repository);
  const slug = 'example/workflow';
  const state = join(root, 'state');
  const folder = join(state, 'fabraik-lead', 'cleanup', cleanupHash(f.repository));
  mkdirSync(state, { mode: 0o700 });
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const lock = join(folder, 'cleanup.lock');
  const checkpoint = join(folder, 'card-23.json');
  const temporary = extra ? join(root, 'tmp', 'workflow-23-proof.Xy') : null;
  const git = (...args) => {
    const result = f.git(['-C', f.repository, ...args]);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  git('branch', '-M', 'main');
  mkdirSync(join(f.repository, '.agents'));
  writeFileSync(join(f.repository, '.agents', 'factory-settings.json'), JSON.stringify({ version: 1, herdr: enabled }));
  writeFileSync(join(f.repository, '.agents', 'home-projects.json'), '{"projects":[]}');
  git('add', '--', '.agents');
  git('-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'fetched settings');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  if (temporary) git('worktree', 'add', '-q', '--detach', temporary, 'origin/main');
  const neighbourPath = join(root, 'job-24');
  if (neighbour) git('worktree', 'add', '-q', '-b', 'job/24', neighbourPath, 'HEAD');
  const bound = { job: f.worktree, temporary, neighbour: neighbourPath };
  const listed = containers.map((name, index) => containerRecord([ID_A, ID_B][index], { running: true, mounts: [bindMount(bound[name])] }));
  writeFileSync(join(f.bin, 'docker-ids'), listed.map(({ Id }) => `${Id}\n`).join(''));
  for (const record of listed) writeFileSync(join(f.bin, `docker-${record.Id}`), `${JSON.stringify(record)}\n`);
  const neighbourTargets = () => ({
    checkout: existsSync(neighbourPath) ? cleanupIdentity(neighbourPath) : null,
    contents: readPresent(join(neighbourPath, 'kept.txt')),
    registered: git('worktree', 'list', '--porcelain').split('\n').includes(`worktree ${neighbourPath}`),
    tip: git('for-each-ref', '--format=%(objectname)', 'refs/heads/job/24'),
  });
  assert.equal(git('remote', 'get-url', 'origin'), `https://github.com/${slug}.git`);
  if (enrolled) {
    const inHome = (...args) => assert.equal(f.git(['-C', root, ...args]).status, 0, `git ${args.join(' ')} in the Home`);
    inHome('init', '-q', '-b', 'main');
    mkdirSync(join(root, '.agents'));
    writeFileSync(join(root, '.agents', 'factory-settings.json'), JSON.stringify({ version: 1, herdr: true }));
    writeFileSync(join(root, '.agents', 'home-projects.json'), JSON.stringify({ projects: [{ name: 'workflow', path: f.repository,
      repository: slug, repositoryId: 'R_workflow', board: { tracker: 'github', owner: 'example', project: 7 }, coordinated: true }] }));
    inHome('add', '--', '.agents');
    inHome('-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'Home settings');
    inHome('remote', 'add', 'origin', 'https://github.com/example/home.git');
    inHome('update-ref', 'refs/remotes/origin/main', 'HEAD');
  }
  const head = git('-C', f.worktree, 'rev-parse', 'HEAD');
  const tip = git('rev-parse', 'refs/heads/job/23');
  const temporaryHead = temporary && git('-C', temporary, 'rev-parse', 'HEAD');
  const admin = git('-C', f.worktree, 'rev-parse', '--absolute-git-dir');
  const branchReflog = join(f.repository, '.git', 'logs', 'refs', 'heads', 'job', '23');
  const relocatedReflog = join(root, 'original-branch-reflog');
  const targets = () => ({
    checkout: existsSync(f.worktree) ? cleanupIdentity(f.worktree) : null,
    admin: existsSync(f.worktree) ? cleanupIdentity(git('-C', f.worktree, 'rev-parse', '--absolute-git-dir')) : null,
    contents: readPresent(join(f.worktree, 'kept.txt')),
    registrations: git('worktree', 'list', '--porcelain').split('\n\n').filter((entry) =>
      [f.worktree, temporary].some((path) => path && entry.startsWith(`worktree ${path}\n`))).sort(),
    tip: git('for-each-ref', '--format=%(objectname)', 'refs/heads/job/23'),
    reflog: readPresent(branchReflog),
    temporary: temporary && existsSync(temporary) ? cleanupIdentity(temporary) : null,
  });
  const original = targets();
  assert.deepEqual(original.registrations, [
    `worktree ${f.worktree}\nHEAD ${head}\nbranch refs/heads/job/23`,
    ...(temporary ? [`worktree ${temporary}\nHEAD ${temporaryHead}\ndetached`] : []),
  ].sort());
  assert.equal(original.tip, tip);
  assert.ok(original.reflog);
  assert.equal(original.admin?.path, admin);
  assert.notDeepEqual(original.checkout, original.admin);
  const recreate = () => {
    const moved = join(root, 'original-checkout');
    git('worktree', 'move', f.worktree, moved);
    git('-C', moved, 'switch', '--detach', head);
    git('worktree', 'add', '-q', f.worktree, 'job/23');
    const current = targets();
    assert.equal(git('-C', f.worktree, 'rev-parse', 'HEAD'), head);
    assert.equal(current.tip, tip);
    assert.notDeepEqual(current.checkout, original.checkout);
    assert.notDeepEqual(cleanupIdentity(git('-C', f.worktree, 'rev-parse', '--absolute-git-dir')), original.admin);
    return current;
  };

  const terminalAddress = 't23';
  const terminalCreatedMs = 1795090122648;
  const parentAddress = 't1';
  const runStart = '2026-11-19T12:00:00Z';
  const sessionId = '11111111-1111-4111-8111-111111111111';
  const generation = cleanupHash(JSON.stringify([terminalAddress, terminalCreatedMs, parentAddress, f.repository]));
  const witness = { version: 1, root: f.repository, origin: slug, card: 23, terminalAddress, terminalCreatedMs, parentAddress,
    launchFolder: f.repository, runStart, runtime: 'claude', sessionId, worktree: original.checkout, gitAdmin: original.admin };
  const witnessPath = join(folder, `witness-${generation}.json`);
  const witnessBytes = `${JSON.stringify(witness)}\n`;
  writeFileSync(witnessPath, witnessBytes, { mode: 0o600 });
  const [space, tab, pane] = ['spworkflow', 'tbjob23', 'pane-job23'];
  const app = { spaces: [{ id: space, name: 'workflow', folder: f.repository, machine: null, tabs: [
    { id: 'tblead', name: 'Coordinator', terminals: [{ terminal: parentAddress, pane: 'pane-lead' }] },
    { id: tab, name: 'job 23', terminals: [{ terminal: terminalAddress, pane }] },
  ] }] };
  const workflow = git('rev-parse', 'origin/main');
  const sessionArgv = ['claude', '--permission-mode', 'auto', '--session-id', sessionId, '--', 'Work on card 23'];
  const labels = { 'herdr.space': space, 'herdr.tab': tab, 'fabraik.role': 'job', 'fabraik.space': space, 'fabraik.card': '23',
    'fabraik.session': sessionId, 'fabraik.runstart': runStart, 'fabraik.model': 'sonnet', 'fabraik.effort': 'high', 'fabraik.workflow': workflow };
  const terminal = { address: terminalAddress, name: 'workflow-job-23', agent: 'claude', cwd: f.repository, parent: parentAddress,
    state: 'live', keep: true, created_ms: terminalCreatedMs, pid: 20023, labels,
    argv: ['/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${runStart}`, 'PRE_APPROVED_RUN_CARD=23', 'FABRAIK_COORDINATED_JOB=1',
      `FABRAIK_WORKFLOW_ROOT=${join(state, 'pins', workflow)}`, 'ANTHROPIC_MODEL=sonnet', 'CLAUDE_CODE_EFFORT_LEVEL=high', ...sessionArgv],
    foreground: { name: 'claude', pid: 20023, cwd: f.worktree, argv: sessionArgv }, status: { app: 'claude-code', state: 'done' } };
  const lead = { address: parentAddress, cwd: f.repository, created_ms: terminalCreatedMs - 1000, state: 'live', keep: true, pid: 20001,
    argv: ['/usr/bin/env', 'FABRAIK_COORDINATED_COORDINATOR=1', 'claude'],
    foreground: { name: 'claude', pid: 20001, cwd: f.repository }, status: { app: 'claude-code', state: 'working' } };
  const trace = join(root, 'cleanup-effects.jsonl');
  const record = `const record = (entry) => fs.appendFileSync(${JSON.stringify(trace)}, JSON.stringify(entry) + '\\n');`;
  const native = (tool, code) => writeFileSync(join(f.bin, tool), `#!${process.execPath}\nconst fs = require('node:fs');\n${record}\n`
    + `const args = process.argv.slice(2); record({ command: ${JSON.stringify(tool)}, args });\n${code}\n`, { mode: 0o755 });
  const roster = join(root, 'native-job.json');
  const inventory = join(root, 'native-app.json');
  writeFileSync(roster, JSON.stringify(terminal));
  writeFileSync(inventory, JSON.stringify(app));
  native('hc', `const terminal = JSON.parse(fs.readFileSync(${JSON.stringify(roster)}, 'utf8'));
    const details = { [terminal.address]: terminal, ${JSON.stringify(parentAddress)}: ${JSON.stringify(lead)} };
    if (args.join(' ') === 'ls --all --json' && Array.isArray(terminal.terminals)) {
      record({ command: 'fixture-native-list-reply', status: 0, response: terminal });
      process.stdout.write(JSON.stringify(terminal));
    } else if (args[0] === 'get' && args[2] === '--json' && args.length === 3 && Object.hasOwn(details, args[1])) {
      process.stdout.write(JSON.stringify(details[args[1]]));
    } else if (args[0] === 'ls' && args.includes('--json')) {
      const { address, name, agent, cwd, parent, state, labels } = terminal;
      const matches = args.every((arg, i) => args[i - 1] !== '--label' || Object.entries(labels).some(([key, value]) => key + '=' + value === arg));
      const terminals = matches && (state === 'live' || args.includes('--all')) ? [{ address, name, agent, cwd, parent, state, turn: 1 }] : [];
      process.stdout.write(JSON.stringify({ hidden_finished: state === 'finished' && !args.includes('--all') ? 1 : 0, machines: [], terminals }));
    } else process.exit(1);`);
  native('herdr-app', `if (args.length !== 1 || args[0] !== 'ls') process.exit(1);
    process.stdout.write(fs.readFileSync(${JSON.stringify(inventory)}));`);

  const procRoot = join(root, 'proc');
  const watchStateDir = join(state, 'fabraik-merge-watch');
  const watchRecord = join(watchStateDir, `${cleanupHash(slug).slice(0, 16)}.json`);
  const hooks = join(root, 'forwarding-hooks.json');
  mkdirSync(watchStateDir, { mode: 0o700 });
  if (backgroundWatch) writeFileSync(watchRecord, WATCH_RECORD, { mode: 0o600 });
  const setHooks = (pages) => writeFileSync(hooks, JSON.stringify(pages));
  setHooks(backgroundWatch ? forwardingHooks() : [[]]);
  writeFileSync(join(f.bin, 'gh'), `#!/bin/sh\ncase "$*" in\n`
    + `  'api ${HOOK_LIST}') cat "$FIXTURE_HOOKS"; exit 0 ;;\n`
    + `  '${`api ${HOOK_DELETE}`}') printf '%s' '[[]]' > "$FIXTURE_HOOKS"; exit 0 ;;\n`
    + `  'issue view 24 --repo github.com/${slug} --json state,stateReason') printf '%s' '{"state":"CLOSED","stateReason":"COMPLETED"}'; exit 0 ;;\n`
    + `  'pr list --repo github.com/${slug} --head job/24 --state merged --json ${LISTED_PR_FIELDS.join(',')}') printf '%s' '[]'; exit 0 ;;\n`
    + `esac\n${GH_FAKE}`, { mode: 0o755 });
  const watchProcesses = backgroundWatch ? (liveWatch ? [WATCH_ROW] : [LAUNCHER_ROW, FORWARDER_ROW]) : [];
  const processes = [...watchProcesses.map((row) => ({ row, folder: f.worktree })),
    ...holds.map(([pid, card]) => ({ row: holdRow(pid), folder: card === 24 ? neighbourPath : f.worktree }))];
  for (const { row: { pid }, folder } of processes) {
    mkdirSync(join(procRoot, String(pid)), { recursive: true });
    symlinkSync(folder, join(procRoot, String(pid), 'cwd'));
  }
  const realGit = '/usr/bin/git';
  symlinkSync('/bin/cat', join(f.bin, 'cat'));
  // Restrict every executable lookup to private command stand-ins and the two explicit local read delegates.
  symlinkSync(realGit, join(f.bin, 'git'));
  const options = f.commandOptions({ PATH: f.bin, CODEX_HOME: join(root, '.codex'), XDG_CONFIG_HOME: join(root, 'config'),
    XDG_CACHE_HOME: join(root, 'cache'), GH_CONFIG_DIR: join(root, 'gh-config'), FIXTURE_HOOKS: hooks,
    NODE_OPTIONS: undefined, HC_TERMINAL_ID: undefined });
  const journal = () => (readPresent(trace) ?? '').split('\n').filter(Boolean).map((line) => JSON.parse(line));
  // `changeOrigin` names the moment the repository's origin changes, once: `delivery`, card 23's first card read after its
  // checkpoint is published; `branch-delete`, its successful branch deletion; `signal`, its first signal, which its process
  // survives; `hook-delivery`, its card read after the webhook relist; `container-stop`, the first successful `docker stop`
  // of any card; `temporary-removal`, Git's removal of its temporary worktree; `branch-proof`, its proof's first branch read
  // after Git removed its worktree, which follows that proof's own origin read; `outer-use`, the first in-use check of the
  // Codex outer folder `orphan`. `failed-read` instead fails the first origin read after the `hook-delivery` read, and no
  // other; `failed-proof-read` fails the first after the `delivery` read, and no other.
  // `changeProofOnStop` changes card 23's checkpoint once a `docker stop` has succeeded, and
  // `changeProofOnTemporaryRemoval` once Git has removed its temporary worktree. `replaceNeighbourOnStop` replaces card 24's
  // folder once a `docker stop` has succeeded; the new one keeps the `.git` file, so Git's worktree list stays the same.
  // `originRead` journals every origin read, with its number and the names in the Codex worktree root, and just before the read
  // numbered `read` puts `text`, executable, or a link to `link` at `path`, or with `away` moves the folder there away until
  // the first wait of a stop loop; no read has the number 0.
  // `tableRead` journals every process table read with its number, and replaces card 24's folder, as above, at that one.
  // `environRead` does the same at the reads of any process's environment.
  const start = (args, { changeOrigin = '', changeProofOnStop = false, replaceNeighbourOnStop = false, changeProofOnTemporaryRemoval = false, barrier = false, blockRemoval = false, unwritable = false, replaceBranch = false,
    scratchDuringDocker = false, reopenOnHookRead = 0, replaceWatchOn = '', exitWatchOnDelivery = '', reopenOnWatchTerm = false,
    originRead = /** @type {OriginReadChange | null} */ (null), tableRead = /** @type {number | null} */ (null),
    environRead = /** @type {number | null} */ (null) } = {}) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', `
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { DatabaseSync, StatementSync } from 'node:sqlite';
import { main } from ${JSON.stringify(pathToFileURL(CLI).href)};
import { runCommand } from ${JSON.stringify(new URL('./closeout-cleanup.mjs', import.meta.url).href)};
${record}
const { realpathSync, statSync } = fs;
${cleanupIdentity}
const path = ${JSON.stringify(lock)};
const probe = () => spawnSync(process.execPath, ${JSON.stringify(cleanupProbeArgs(lock))}, { encoding: 'utf8' });
const read = (file) => fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
const snapshot = () => {
  const seen = probe();
  return { checkpoint: read(${JSON.stringify(checkpoint)}), witness: read(${JSON.stringify(witnessPath)}),
    lock: seen.status === 0 ? seen.stdout.trim() : seen.stderr.trim() };
};
if (${barrier}) {
  // Announce a real SQLITE_BUSY on this lock file. Completion without an attempt also settles the parent wait.
  const owners = new WeakMap();
  let reached = false;
  const observe = (database, operation) => {
    try { return operation(); }
    catch (error) {
      if (!reached && error.errcode === 5 && database.location() === path) {
        reached = true;
        record({ command: 'lock-busy' });
        process.send('lock-busy');
      }
      throw error;
    }
  };
  const prepare = DatabaseSync.prototype.prepare;
  DatabaseSync.prototype.prepare = function (...args) {
    return observe(this, () => {
      const statement = prepare.apply(this, args);
      owners.set(statement, this);
      return statement;
    });
  };
  const exec = DatabaseSync.prototype.exec;
  DatabaseSync.prototype.exec = function (...args) { return observe(this, () => exec.apply(this, args)); };
  const get = StatementSync.prototype.get;
  StatementSync.prototype.get = function (...args) {
    const owner = owners.get(this);
    return owner ? observe(owner, () => get.apply(this, args)) : get.apply(this, args);
  };
}
let rows = ${JSON.stringify(args[0] === '--sweep' ? processes.map(({ row }) => row) : [])};
const changeOrigin = ${JSON.stringify(changeOrigin)};
let originChanged = false;
let failOriginRead = false;
const changeOriginAt = (moment) => {
  if (changeOrigin !== moment || originChanged) return false;
  originChanged = true;
  const config = ${JSON.stringify(join(f.repository, '.git', 'config'))};
  fs.writeFileSync(config, read(config).replace(${JSON.stringify(`${slug}.git`)}, 'example/other.git'));
  record({ command: 'fixture-origin-changed', moment });
  return true;
};
const originRead = ${JSON.stringify(originRead)};
let originReads = 0;
const tableRead = ${JSON.stringify(tableRead)};
let tableReads = 0;
const replaceNeighbour = () => {
  const folder = ${JSON.stringify(neighbourPath)};
  const aside = ${JSON.stringify(join(root, 'aside-job-24'))};
  fs.renameSync(folder, aside);
  fs.mkdirSync(folder);
  fs.copyFileSync(aside + '/.git', folder + '/.git');
  fs.writeFileSync(folder + '/replacement.txt', 'kept');
  record({ command: 'fixture-neighbour-replaced' });
};
const environRead = ${JSON.stringify(environRead)};
if (environRead !== null) {
  const readFileSync = fs.readFileSync;
  let environReads = 0;
  fs.readFileSync = (path, ...rest) => {
    if (String(path).startsWith(${JSON.stringify(`${procRoot}/`)}) && String(path).endsWith('/environ')) {
      environReads += 1;
      const changed = environReads === environRead;
      if (changed) replaceNeighbour();
      record({ command: 'fixture-environ-read', number: environReads, changed });
    }
    return readFileSync(path, ...rest);
  };
  syncBuiltinESMExports();
}
let movedAway = null;
let denied = false;
let scratchChanged = false;
let hookReads = 0;
const watchRecord = ${JSON.stringify(watchRecord)};
let watchReplaced = false;
let watchScans = 0;
const watchPid = ${WATCH_ROW.pid};
const watchCwd = ${JSON.stringify(join(procRoot, String(WATCH_ROW.pid), 'cwd'))};
const exitWatchOnDelivery = ${JSON.stringify(exitWatchOnDelivery)};
let watchKept = false;
const replaceWatch = () => {
  const before = read(watchRecord);
  fs.writeFileSync(watchRecord + '.new', ${JSON.stringify(REPLACEMENT_WATCH_RECORD)}, { mode: 0o600 });
  fs.renameSync(watchRecord + '.new', watchRecord);
  watchReplaced = true;
  return { before, after: read(watchRecord) };
};
process.kill = (pid) => { throw new Error('fixture refuses an unobserved process signal: ' + pid); };
process.exitCode = await main(${JSON.stringify(args)}, {
  run: (command, args, environment) => {
    if (${scratchDuringDocker} && command === 'docker' && !scratchChanged) {
      const observed = snapshot();
      if (observed.checkpoint) {
        scratchChanged = true;
        const scratch = ${JSON.stringify(f.scratch)};
        const existed = fs.existsSync(scratch);
        if (existed) fs.renameSync(scratch, scratch + '.original');
        fs.writeFileSync(scratch, 'arrived during Docker discovery\\n');
        record({ command: 'fixture-scratch-changed', existed, ...observed });
      }
    }
    const localArgs = args[0] === '-C' ? args.slice(2) : args;
    const gitArgs = localArgs.slice(0, 4).join(' ') === ${JSON.stringify(ordinaryBranchDeleteOptions('job/23').join(' '))}
      ? localArgs.slice(4) : localArgs;
    const gitEffect = command === 'git' && ((gitArgs[0] === 'worktree' && gitArgs[1] === 'remove')
      || (gitArgs[0] === 'branch' && gitArgs.some((arg) => ['-d', '-D', '--delete'].includes(arg))) || gitArgs[0] === 'update-ref');
    const hookDelete = command === 'gh' && args[0] === 'api' && args.includes('DELETE');
    if (gitEffect || hookDelete) {
      record({ command, args, effect: true, ...snapshot() });
      if (${blockRemoval} && gitEffect) return { status: 1, stdout: '', stderr: 'fixture keeps the original checkout' };
    }
    const readsOrigin = command === 'git' && gitArgs.join(' ') === 'remote get-url --push --all origin';
    if (originRead && readsOrigin) {
      originReads += 1;
      const changed = originReads === originRead.read;
      if (changed) {
        const { path, text, link, away } = originRead;
        if (away) {
          movedAway = path;
          fs.renameSync(path, path + '.away');
        } else {
          fs.rmSync(path, { force: true });
          fs.mkdirSync(path.slice(0, path.lastIndexOf('/')), { recursive: true });
          if (link) fs.symlinkSync(link, path);
          else fs.writeFileSync(path, text, { mode: 0o755 });
        }
      }
      record({ command: 'fixture-origin-read', number: originReads, changed, outers: fs.readdirSync(${JSON.stringify(dirname(dirname(f.worktree)))}) });
    }
    if (failOriginRead && readsOrigin) {
      failOriginRead = false;
      record({ command: 'fixture-origin-changed', moment: changeOrigin, args: gitArgs, checkout: fs.existsSync(${JSON.stringify(f.worktree)}) });
      return { status: 1, stdout: '', stderr: 'fixture fails one origin read' };
    }
    const result = runCommand(command, args, environment);
    const dockerStopped = command === 'docker' && args[2] === 'stop' && result.status === 0;
    if (dockerStopped) changeOriginAt('container-stop');
    if (gitEffect && gitArgs[1] === 'remove' && gitArgs.at(-1) === ${JSON.stringify(temporary)} && result.status === 0) changeOriginAt('temporary-removal');
    if (command === 'git' && gitArgs.join(' ') === 'rev-parse --verify refs/heads/job/23' && !fs.existsSync(${JSON.stringify(f.worktree)})) changeOriginAt('branch-proof');
    if (command === 'lsof' && args.at(-1) === ${JSON.stringify(join(dirname(dirname(f.worktree)), 'orphan'))}) changeOriginAt('outer-use');
    if (${replaceNeighbourOnStop} && dockerStopped) {
      replaceNeighbour();
    }
    if ((${changeProofOnStop} && dockerStopped) || (${changeProofOnTemporaryRemoval} && gitEffect && gitArgs[1] === 'remove'
        && gitArgs.at(-1) === ${JSON.stringify(temporary)} && result.status === 0)) {
      fs.appendFileSync(${JSON.stringify(checkpoint)}, '\\n');
      record({ command: 'fixture-proof-changed' });
    }
    if (gitEffect && gitArgs[0] === 'branch' && gitArgs.at(-1) === 'job/23' && result.status === 0) changeOriginAt('branch-delete');
    if (command === 'gh' && args.join(' ') === ${JSON.stringify(`api ${HOOK_LIST}`)}) {
      hookReads += 1;
      const reopened = hookReads === ${reopenOnHookRead};
      const replace = ${JSON.stringify(replaceWatchOn)} === 'hook-list' && !watchReplaced;
      record({ command, args, response: result.stdout, reopened, ...(reopened && snapshot()),
        ...(replace && { watchChange: replaceWatch(), host: environment.env?.GH_HOST, status: result.status }) });
      if (reopened) fs.writeFileSync(${JSON.stringify(join(f.bin, 'gh-card.json'))}, '{"state":"OPEN","stateReason":"REOPENED"}');
    }
    if (${replaceBranch} && gitEffect && gitArgs[0] === 'worktree' && gitArgs[1] === 'remove'
        && gitArgs.at(-1) === ${JSON.stringify(f.worktree)} && result.status === 0) {
      const git = (...args) => {
        const result = runCommand(command, ['-C', ${JSON.stringify(f.repository)}, ...args], environment);
        if (result.status !== 0) throw new Error('fixture branch replacement failed: ' + result.stderr);
        return result.stdout.trim();
      };
      // Keep the original inode occupied so this replacement cannot reuse it.
      fs.renameSync(${JSON.stringify(branchReflog)}, ${JSON.stringify(relocatedReflog)});
      git('branch', '-D', '--', 'job/23');
      git('branch', '--create-reflog', '--', 'job/23', ${JSON.stringify(tip)});
      record({ command: 'fixture-branch-replaced', tip: git('rev-parse', '--verify', 'refs/heads/job/23'),
        identity: cleanupIdentity(${JSON.stringify(branchReflog)}) });
    }
    if (command === 'gh' && args[0] === 'issue' && args[1] === 'view') {
      if (args[2] === '23' && read(${JSON.stringify(checkpoint)})) {
        changeOriginAt('delivery');
        if (changeOrigin === 'failed-proof-read' && !originChanged) originChanged = failOriginRead = true;
      }
      if (args[2] === '23' && hookReads >= 2) {
        changeOriginAt('hook-delivery');
        if (changeOrigin === 'failed-read' && !originChanged) originChanged = failOriginRead = true;
      }
      const replace = ${JSON.stringify(replaceWatchOn)} === 'delivery' && hookReads >= 2 && args[2] === '23' && !watchReplaced;
      let watchExit;
      const originalWatch = rows.find(({ pid, started }) => pid === watchPid && started === ${JSON.stringify(WATCH_STARTED)});
      if (exitWatchOnDelivery && originalWatch && watchScans >= 2 && args[2] === '23'
          && result.status === 0 && JSON.parse(result.stdout).state === 'CLOSED') {
        const before = read(watchRecord);
        const original = { row: originalWatch, cwd: fs.readlinkSync(watchCwd) };
        rows = rows.filter(({ pid }) => pid !== watchPid);
        fs.unlinkSync(watchCwd);
        let replacement = null;
        if (exitWatchOnDelivery === 'reuse-pid') {
          rows.push(${JSON.stringify(REUSED_WATCH_PID_ROW)});
          fs.symlinkSync(${JSON.stringify(root)}, watchCwd);
          replacement = { row: rows.at(-1), cwd: fs.readlinkSync(watchCwd) };
        }
        if (exitWatchOnDelivery === 'remove-record') fs.unlinkSync(watchRecord);
        watchExit = { original, replacement, scans: watchScans, before, after: read(watchRecord) };
      }
      record({ command, args, status: result.status, response: result.stdout, ...(replace && { watchChange: replaceWatch() }), watchExit });
      if (${unwritable} && !denied && probe().stdout?.trim() === 'busy') {
        denied = true;
        fs.chmodSync(${JSON.stringify(folder)}, 0o500);
        record({ command: 'state-made-unwritable' });
      }
    }
    return result;
  },
  procRoot: ${JSON.stringify(procRoot)}, watchStateDir: ${JSON.stringify(watchStateDir)},
  processTable: () => {
    if (rows.some(({ pid }) => pid === watchPid)) watchScans += 1;
    if (tableRead !== null) {
      tableReads += 1;
      const changed = tableReads === tableRead;
      if (changed) replaceNeighbour();
      record({ command: 'fixture-table-read', number: tableReads, changed });
    }
    return rows;
  },
  kill: (pid, signal) => {
    // A run folder's carrier is known only by its environment and has no table row.
    const folder = ${JSON.stringify(procRoot)} + '/' + pid;
    if (!rows.some((row) => row.pid === pid) && !fs.existsSync(folder + '/environ')) throw new Error('non-fixture process signal: ' + pid);
    record({ command: 'signal', args: [pid, signal], effect: true, ...snapshot() });
    if (${reopenOnWatchTerm} && pid === watchPid && signal === 'SIGTERM' && !watchKept) {
      watchKept = true;
      fs.writeFileSync(${JSON.stringify(join(f.bin, 'gh-card.json'))}, '{"state":"OPEN","stateReason":"REOPENED"}');
      record({ command: 'fixture-watch-kept' });
      return;
    }
    if (changeOriginAt('signal')) return;
    rows = rows.filter((row) => row.pid !== pid);
    fs.rmSync(folder, { recursive: true });
    if (${liveWatch}) {
      // This watch closes its forwarding route and removes its own record as it exits.
      fs.unlinkSync(watchRecord);
      fs.writeFileSync(${JSON.stringify(hooks)}, '[[]]');
    }
  },
  sleep: () => {
    if (movedAway === null) return;
    fs.renameSync(movedAway + '.away', movedAway);
    movedAway = null;
    record({ command: 'fixture-moved-back' });
  },
});
if (${reopenOnWatchTerm} || exitWatchOnDelivery === 'reuse-pid') {
  const row = rows.find(({ pid }) => pid === watchPid);
  record({ command: 'fixture-watch-after-sweep', row, cwd: row && fs.readlinkSync(watchCwd) });
}
`], { ...options, stdio: ['ignore', 'pipe', 'pipe', 'ipc'], timeout: 20_000 });
    let stdout = '';
    let stderr = '';
    present(child.stdout).on('data', (chunk) => { stdout += chunk; });
    present(child.stderr).on('data', (chunk) => { stderr += chunk; });
    const result = once(child, 'close').then(([status, signal]) => ({ status, signal, stdout, stderr, report: stdout + stderr }));
    const waited = Promise.race([once(child, 'message').then(([message]) => message === 'lock-busy'), result.then(() => false)]);
    return { result, waited };
  };
  const effects = () => journal().filter(({ effect }) => effect === true);
  const writes = () => journal().filter(({ command, args }) => (command === 'hc' && !['get', 'ls'].includes(args[0]))
    || (command === 'herdr-app' && args[0] !== 'ls'));
  const background = () => ({ watch: readPresent(watchRecord), hooks: readPresent(hooks),
    processes: [LAUNCHER_ROW, FORWARDER_ROW].map(({ pid }) => existsSync(join(procRoot, String(pid), 'cwd'))) });
  return { ...f, root, folder, state, lock, checkpoint, options, temporary, temporaryHead, head, tip, branchReflog, relocatedReflog, slug, generation, witness,
    witnessPath, witnessBytes, original, targets, recreate, terminal, roster, inventory, placement: [space, tab, pane], start, journal, effects, writes,
    background, setHooks, neighbourTargets };
}

// Two command sweeps of `prepare`d fixtures. The first changes nothing and finds the last read journalled as `command` before
// the first journal entry `reached` accepts; the second makes its change during that read, before any such entry. `start`
// gives the start options that make the change at the read of a number, and no read has the number 0.
/** @param {string} command @param {(f: CleanupGateFixture) => void} prepare @param {(f: CleanupGateFixture) => (entry: JournalEntry) => boolean} reached
 * @param {(f: CleanupGateFixture, read: number) => Parameters<CleanupGateFixture['start']>[1]} start */
async function changeAtLastRead(t, command, options, prepare, reached, start) {
  const sweep = async (/** @type {number} */ read) => {
    const f = cleanupGateFixture(t, options);
    prepare(f);
    const result = await f.start(['--sweep'], start(f, read)).result;
    return { f, result, journal: f.journal() };
  };
  const reads = (/** @type {JournalEntry[]} */ entries) => entries.filter((entry) => entry.command === command);
  const control = await sweep(0);
  assert.equal(control.result.status, 0, control.result.report);
  const step = control.journal.findIndex(reached(control.f));
  const last = reads(control.journal.slice(0, step)).length;
  assert.ok(step >= 0 && last > 0, control.result.report);
  const { f, result, journal } = await sweep(last);
  assert.deepEqual(reads(journal).filter(({ changed }) => changed).map(({ number }) => number), [last], result.report);
  assert.equal(journal.slice(0, journal.findIndex(({ changed }) => changed)).some(reached(f)), false, result.report);
  return { f, result };
}

// The origin read is the shared check's slowest.
/** @param {(f: CleanupGateFixture) => void} prepare @param {(f: CleanupGateFixture) => (entry: JournalEntry) => boolean} reached
 * @param {(f: CleanupGateFixture) => Omit<OriginReadChange, 'read'>} change */
const changeAtLastOriginRead = (t, options, prepare, reached, change) => changeAtLastRead(t, 'fixture-origin-read', options, prepare, reached,
  (f, read) => ({ originRead: { read, ...change(f) } }));

// The format requires exact values for nested checkpoint observations and leaves their key spellings open.
function checkpointObjects(value) {
  return value && typeof value === 'object' ? [value, ...Object.values(value).flatMap(checkpointObjects)] : [];
}

test('ANTI-REGRESSION: cleanup saves live Herdr proof before removing a finished job', CLEANUP_GATE_LINUX, async (t) => { // new behaviour
  for (const [name, arg, extra] of /** @type {const} */ ([['one card', '23', false], ['sweep', '--sweep', true]])) {
    await t.test(name, async (t) => {
      const f = cleanupGateFixture(t, { extra });
      const result = await f.start([arg]).result;
      assert.equal(result.status, 0, result.report);
      assert.deepEqual(f.targets(), { checkout: null, admin: null, contents: null, registrations: [], tip: '', reflog: null, temporary: null });
      assert.deepEqual(f.writes(), []);
      const effects = f.effects();
      assert.deepEqual(effects[0]?.command, extra ? 'signal' : 'git', JSON.stringify(effects));
      if (extra) {
        assert.deepEqual(effects.slice(0, 3).map(({ command, args }) => [command, args]), [
          ['signal', [4101, 'SIGTERM']], ['signal', [4102, 'SIGTERM']], ['gh', ['api', ...HOOK_DELETE.split(' ')]],
        ]);
        assert.deepEqual(f.background(), { watch: null, hooks: '[[]]', processes: [false, false] });
      } else {
        assert.deepEqual(effects[0].args.slice(-1), [f.worktree]);
      }
      assert.ok(effects[0].checkpoint, `${name}: pending checkpoint missing at the first ${effects[0].command} effect`);
      const pending = JSON.parse(effects[0].checkpoint);
      assert.deepEqual({ version: pending.version, root: pending.root, origin: pending.origin, card: pending.card, generation: pending.generation },
        { version: 1, root: cleanupIdentity(f.repository), origin: f.slug, card: 23, generation: f.generation });
      assert.deepEqual(Object.values(pending.placement).sort(), [...f.placement].sort());
      assert.deepEqual({ head: pending.commits.head, tip: pending.commits.tip }, { head: f.head, tip: f.tip });
      const temporary = f.temporary;
      if (temporary) {
        assert.ok(checkpointObjects(pending.commits).some((entry) => entry[temporary] === f.temporaryHead
          || (Object.values(entry).includes(temporary) && Object.values(entry).includes(f.temporaryHead))), JSON.stringify(pending.commits));
      }
      assert.ok(checkpointObjects(pending.targets).some((entry) => Object.values(entry).includes(f.worktree)), JSON.stringify(pending.targets));
      assert.equal(readPresent(f.checkpoint), effects[0].checkpoint);
      assert.equal(readPresent(f.witnessPath), f.witnessBytes);
      for (const effect of effects) {
        assert.equal(effect.witness, f.witnessBytes);
        assert.equal(effect.checkpoint, effects[0].checkpoint);
        assert.equal(effect.lock, 'busy', `cleanup.lock at ${effect.command} ${effect.args.join(' ')}`);
      }
      const probe = spawnSync(process.execPath, cleanupProbeArgs(f.lock), { ...f.options, encoding: 'utf8' });
      assert.equal(probe.status, 0, probe.stderr);
      assert.equal(probe.stdout.trim(), 'free', 'cleanup.lock after command return');
      assert.ok(f.journal().some(({ command, args }) => command === 'hc' && args[0] === 'get' && args[1] === 't23'));
      assert.ok(f.journal().some(({ command, args }) => command === 'herdr-app' && args[0] === 'ls'));
    });
  }
});

// new behaviour: card #250's cleanup criterion. Only the Home's project sweep removes an enrolled project's job, so the
// one-card command and the unscoped sweep in its clone keep it. Oracle: the plan's S5 hold line.
// Recurring cost: two disposable Home fixtures with real Git and native command doubles, no network.
test('ANTI-REGRESSION: in an enrolled clone, the one-card cleanup and the unscoped sweep keep a finished job and name the Home\'s project sweep', CLEANUP_GATE_LINUX, async (t) => {
  for (const arg of ['23', '--sweep']) {
    await t.test(arg, async (t) => {
      const f = cleanupGateFixture(t, { enrolled: true });
      rmSync(f.witnessPath);
      const background = f.background();
      const result = await f.start([arg]).result;
      assert.deepEqual(f.effects().map(({ command, args }) => [command, args]), [], result.report);
      assert.deepEqual(f.targets(), f.original, result.report);
      assert.deepEqual(f.background(), background, result.report);
      assert.deepEqual(f.writes(), []);
      assert.ok(result.report.includes("an enrolled project's job is removed only by the Home's project sweep"), result.report);
      assert.equal(result.status, 4, result.report);
    });
  }
});

// new behaviour: card #250's review repair. A Home whose list or fetched main cannot be read, or whose entry records a
// repositoryId but fails a launch check, still holds its clone's job for the Home's project sweep, even where the
// product's own settings leave Herdr off; only a legacy entry with no repositoryId keeps ordinary cleanup. Oracle: the
// security review's failure scenarios and the approved rule that a recorded repositoryId failing a Home check holds.
// Recurring cost: eight disposable Home fixtures with real Git and native command doubles, no network.
// Rewrites the one entry of an enrolled cleanup fixture's Home list through `change`, which returns one entry or a list.
function rewriteHomeEntry(f, change) {
  const list = join(f.root, '.agents', 'home-projects.json');
  const [entry] = JSON.parse(readFileSync(list, 'utf8')).projects;
  writeFileSync(list, JSON.stringify({ projects: [change(entry)].flat() }));
}

test('ANTI-REGRESSION: in an enrolled clone whose Home cannot be read or whose recorded repositoryId fails a launch check, the one-card cleanup and the unscoped sweep keep a finished job', CLEANUP_GATE_LINUX, async (t) => {
  const held = /** @type {const} */ ([
    ['fetched main unreadable', (f) => assert.equal(f.git(['-C', f.root, 'update-ref', '-d', 'refs/remotes/origin/main']).status, 0)],
    ['list unparseable', (f) => writeFileSync(join(f.root, '.agents', 'home-projects.json'), '{"projects":')],
    ['recorded repositoryId on a renamed entry', (f) => rewriteHomeEntry(f, (entry) => ({ ...entry, name: 'renamed' }))],
  ]);
  for (const arg of ['23', '--sweep']) {
    for (const [name, breakHome] of held) {
      await t.test(`${arg}: ${name}`, async (t) => {
        const f = cleanupGateFixture(t, { enabled: false, enrolled: true });
        breakHome(f);
        const background = f.background();
        const result = await f.start([arg]).result;
        assert.deepEqual(f.effects().map(({ command, args }) => [command, args]), [], result.report);
        assert.deepEqual(f.targets(), f.original, result.report);
        assert.deepEqual(f.background(), background, result.report);
        assert.ok(result.report.includes("an enrolled project's job is removed only by the Home's project sweep"), result.report);
        assert.equal(result.status, 4, result.report);
      });
    }
    await t.test(`${arg}: legacy entry with no repositoryId keeps ordinary cleanup`, async (t) => {
      const f = cleanupGateFixture(t, { enabled: false, enrolled: true });
      rewriteHomeEntry(f, ({ repositoryId: _recorded, ...entry }) => entry);
      const result = await f.start([arg]).result;
      assert.equal(result.status, 0, result.report);
      assert.deepEqual(f.targets(), { checkout: null, admin: null, contents: null, registrations: [], tip: '', reflog: null, temporary: null });
    });
  }
});

// new behaviour: card #250's review repair R9. A legacy entry that only shares the clone's folder name does not decide
// enrolment ahead of a later entry that records a repositoryId at the clone's path, so that entry's failed launch check
// still holds the job for the Home's project sweep. Oracle: .agents/skills/resume/references/home-job.md and the cleanup
// hold sentence HOME_SWEEP_ONLY in closeout-cleanup.mjs.
// Recurring cost: two disposable Home fixtures with real Git and native command doubles, no network.
test('ANTI-REGRESSION: an enrolled clone keeps a finished job when a legacy entry named like its folder precedes the entry recording a repositoryId at its path', CLEANUP_GATE_LINUX, async (t) => {
  for (const arg of ['23', '--sweep']) {
    await t.test(arg, async (t) => {
      const f = cleanupGateFixture(t, { enabled: false, enrolled: true });
      rewriteHomeEntry(f, ({ repositoryId, ...legacy }) => {
        assert.equal(legacy.name, basename(f.repository));
        assert.equal(legacy.path, f.repository);
        return [{ ...legacy, path: join(dirname(f.repository), 'elsewhere') }, { ...legacy, repositoryId, name: 'renamed' }];
      });
      const background = f.background();
      const result = await f.start([arg]).result;
      assert.deepEqual(f.effects().map(({ command, args }) => [command, args]), [], result.report);
      assert.deepEqual(f.targets(), f.original, result.report);
      assert.deepEqual(f.background(), background, result.report);
      assert.ok(result.report.includes("an enrolled project's job is removed only by the Home's project sweep"), result.report);
      assert.equal(result.status, 4, result.report);
    });
  }
});

// new behaviour: card #250's review repair R5. An entry that names the clone's folder and records a repositoryId but
// whose path names another folder still enrols the clone, so its job leaves only through the Home's project sweep.
// Oracle: the cleanup hold sentence HOME_SWEEP_ONLY in closeout-cleanup.mjs.
// Recurring cost: two disposable Home fixtures with real Git and native command doubles, no network.
test('ANTI-REGRESSION: an enrolled clone whose list entry names its folder but records another path keeps a finished job under the one-card cleanup and the unscoped sweep', CLEANUP_GATE_LINUX, async (t) => {
  for (const arg of ['23', '--sweep']) {
    await t.test(arg, async (t) => {
      const f = cleanupGateFixture(t, { enabled: false, enrolled: true });
      rewriteHomeEntry(f, (entry) => {
        assert.equal(entry.name, basename(f.repository));
        return { ...entry, path: join(dirname(f.repository), 'elsewhere') };
      });
      const background = f.background();
      const result = await f.start([arg]).result;
      assert.deepEqual(f.effects().map(({ command, args }) => [command, args]), [], result.report);
      assert.deepEqual(f.targets(), f.original, result.report);
      assert.deepEqual(f.background(), background, result.report);
      assert.ok(result.report.includes("an enrolled project's job is removed only by the Home's project sweep"), result.report);
      assert.equal(result.status, 4, result.report);
    });
  }
});

test('ANTI-REGRESSION: explicit scratch must still match the saved Herdr proof at removal', CLEANUP_GATE_LINUX, async (t) => { // new behaviour
  for (const existed of [true, false]) {
    const change = existed ? 'replaced after proof publication' : 'appears after proof recorded absence';
    await t.test(`#1286 review: explicit scratch ${change}`, async (t) => {
      const f = cleanupGateFixture(t);
      if (!existed) rmSync(f.scratch);
      const before = existed ? cleanupIdentity(f.scratch) : null;

      const result = await f.start(['23', '--scratch', f.scratch], { scratchDuringDocker: true }).result;
      const observed = f.journal().find(({ command }) => command === 'fixture-scratch-changed');
      assert.ok(observed, result.report);
      assert.equal(observed.existed, existed);
      assert.equal(observed.witness, f.witnessBytes);
      assert.equal(observed.lock, 'busy');
      const saved = JSON.parse(observed.checkpoint).targets.paths.find(({ path }) => path === f.scratch);
      assert.deepEqual(saved?.identity ?? null, before);
      assert.ok(existsSync(f.scratch), result.report);
      assert.equal(readFileSync(f.scratch, 'utf8'), 'arrived during Docker discovery\n');
      assert.equal(result.status, 4, result.report);
      assert.ok(result.stdout.includes(`retained scratch ${f.scratch}:`), result.report);
    });
  }
});

/** @typedef {ReturnType<typeof cleanupGateFixture>} CleanupGateFixture */
/** @typedef {Awaited<ReturnType<CleanupGateFixture['start']>['result']>} CleanupGateResult */
function assertCleanupHold(f, result, cause, before, background, target = '#23') {
  const effects = f.effects().map(({ command, args }) => [command, args]);
  assert.deepEqual(effects, [], `${target} ${cause}: cleanup crossed an effect boundary\n${result.report}`);
  assert.equal(result.status, 4, result.report);
  assert.match(result.report, /cleanup sweep: incomplete/);
  assert.ok(result.report.split('\n').some((line) => line.includes(target) && cause.test(line)), result.report);
  assert.deepEqual(f.targets(), before, result.report);
  assert.deepEqual(f.background(), background, result.report);
  assert.deepEqual(f.writes(), []);
}

test('ANTI-REGRESSION: cleanup holds when the native inventory omits finished records', CLEANUP_GATE_LINUX, async (t) => { // new behaviour
  const f = cleanupGateFixture(t, { extra: true });
  writeFileSync(f.roster, '{"hidden_finished":1,"machines":[],"terminals":[]}');
  const app = JSON.parse(readFileSync(f.inventory, 'utf8'));
  app.spaces[0].tabs = app.spaces[0].tabs.filter(({ id }) => id !== f.placement[1]);
  writeFileSync(f.inventory, JSON.stringify(app));
  const reflog = cleanupIdentity(f.branchReflog);
  const background = f.background();
  const result = await f.start(['--sweep']).result;
  const journal = f.journal();
  assert.ok(journal.some(({ command, args }) => command === 'hc' && args.join(' ') === 'ls --all --json'), result.report);
  assert.deepEqual(journal.find(({ command }) => command === 'fixture-native-list-reply'), {
    command: 'fixture-native-list-reply', status: 0, response: { hidden_finished: 1, machines: [], terminals: [] },
  }, result.report);
  assertCleanupHold(f, result, /(?:incomplete|omitted|omission|hidden).*?(?:inventory|records?|terminals?)|(?:inventory|records?|terminals?).*?(?:incomplete|omitted|omission|hidden)/i,
    f.original, background);
  assert.deepEqual(cleanupIdentity(f.branchReflog), reflog);
  assert.equal(readPresent(f.checkpoint), null);
  assert.equal(readPresent(f.witnessPath), f.witnessBytes);
});

test('ANTI-REGRESSION: cleanup keeps a same-tip replacement branch after checkout removal', CLEANUP_GATE_LINUX, async (t) => { // new behaviour
  const f = cleanupGateFixture(t);
  const originalReflog = cleanupIdentity(f.branchReflog);
  const result = await f.start(['23'], { replaceBranch: true }).result;
  const effects = f.effects();
  const first = effects[0];
  assert.equal(first?.command, 'git', result.report);
  const gitArgs = first.args[0] === '-C' ? first.args.slice(2) : first.args;
  assert.deepEqual(gitArgs.slice(0, 2), ['worktree', 'remove'], result.report);
  assert.equal(gitArgs.at(-1), f.worktree, result.report);
  const replacement = f.journal().find(({ command }) => command === 'fixture-branch-replaced');
  assert.ok(replacement, result.report);
  assert.equal(replacement.tip, f.tip);
  assert.equal(replacement.identity.path, f.branchReflog);
  assert.notEqual(replacement.identity.ino, originalReflog.ino);
  assert.deepEqual(cleanupIdentity(f.relocatedReflog), { ...originalReflog, path: f.relocatedReflog });
  assert.equal(readPresent(f.relocatedReflog), f.original.reflog);
  assert.ok(first.checkpoint, 'pending checkpoint missing at the real worktree removal');
  const pending = JSON.parse(first.checkpoint);
  assert.equal(pending.generation, f.generation);
  assert.deepEqual({ head: pending.commits.head, tip: pending.commits.tip }, { head: f.head, tip: f.tip });
  assert.deepEqual(checkpointObjects(pending.targets).find(({ path }) => path === f.branchReflog), originalReflog);
  assert.equal(first.witness, f.witnessBytes);

  const targets = f.targets();
  assert.deepEqual({ checkout: targets.checkout, admin: targets.admin, registrations: targets.registrations },
    { checkout: null, admin: null, registrations: [] }, result.report);
  assert.equal(existsSync(f.witness.gitAdmin.path), false, 'original checkout Git administration directory');
  assert.deepEqual({ status: result.status, tip: targets.tip,
    reflog: existsSync(f.branchReflog) ? cleanupIdentity(f.branchReflog) : null,
    laterEffects: effects.slice(1).map(({ command, args }) => [command, args]) },
  { status: 4, tip: f.tip, reflog: replacement.identity, laterEffects: [] }, result.report);
  assert.match(result.report, /\bjob\/23\b[^\n]*(?:identity|incarnation|recreat|replac|reflog)/i);
  assert.equal(readPresent(f.checkpoint), first.checkpoint);
  assert.equal(readPresent(f.witnessPath), f.witnessBytes);
  assert.deepEqual(f.writes(), []);
});

test('ANTI-REGRESSION: cleanup keeps the job when local Herdr proof cannot be saved', CLEANUP_GATE_LINUX, async (t) => { // new behaviour
  for (const [name, cause, prepare] of /** @type {Array<[string, RegExp, (f: CleanupGateFixture) => void]>} */ ([
    ['corrupt pending state', /JSON|malformed|invalid|corrupt/i, (f) => { writeFileSync(f.checkpoint, '{', { mode: 0o600 }); }],
    ['linked witness', /symbolic link|symlink|not.*physical|linked/i, (f) => {
      const copied = join(f.root, 'private-witness.json');
      renameSync(f.witnessPath, copied);
      symlinkSync(copied, f.witnessPath);
    }],
    ['enabled but unavailable native inventory', /inventory|herdr-app|native.*read/i, (f) => { writeFileSync(f.inventory, '{'); }],
    ['sole stopped generation at a recreated checkout', /identity|replac|changed|witness/i, (f) => {
      f.recreate();
      writeFileSync(f.roster, JSON.stringify({ ...f.terminal, state: 'finished', status: null, foreground: null }));
    }],
  ])) {
    await t.test(name, async (t) => {
      const f = cleanupGateFixture(t, { extra: true });
      prepare(f);
      const before = f.targets();
      const background = f.background();
      const pending = readPresent(f.checkpoint);
      const witness = readPresent(f.witnessPath);
      const result = await f.start(['--sweep']).result;
      assertCleanupHold(f, result, cause, before, background);
      assert.equal(readPresent(f.checkpoint), pending);
      assert.equal(readPresent(f.witnessPath), witness);
      if (name === 'linked witness') assert.ok(lstatSync(f.witnessPath).isSymbolicLink());
    });
  }
  await t.test('a conflicting checkpoint keeps the witnessed originals', async (t) => {
    const f = cleanupGateFixture(t);
    const first = await f.start(['23'], { blockRemoval: true }).result;
    assert.equal(first.status, 4, first.report);
    assert.deepEqual(f.targets(), f.original);
    assert.equal(f.effects()[0]?.args.at(-1), f.worktree, first.report);
    const pending = readPresent(f.checkpoint);
    assert.ok(pending, 'pending checkpoint missing before the deliberately refused real worktree removal');
    const conflicting = `${JSON.stringify({ ...JSON.parse(pending), origin: 'example/other' })}\n`;
    writeFileSync(f.checkpoint, conflicting);
    rmSync(join(f.root, 'cleanup-effects.jsonl'));
    const background = f.background();
    const result = await f.start(['23']).result;
    assertCleanupHold(f, result, /conflict|origin|does not match/i, f.original, background);
    assert.equal(readPresent(f.checkpoint), conflicting);
    assert.equal(readPresent(f.witnessPath), f.witnessBytes);
  });
  await t.test('checkpoint publication fails in the private folder after it becomes unwritable', async (t) => {
    const f = cleanupGateFixture(t, { extra: true });
    const background = f.background();
    const result = await f.start(['--sweep'], { unwritable: true }).result;
    chmodSync(f.folder, 0o700);
    assertCleanupHold(f, result, /publish|checkpoint|permission|EACCES|cleanup.*(?:directory|folder)/i, f.original, background);
    assert.ok(f.journal().some(({ command }) => command === 'state-made-unwritable'), result.report);
    assert.equal(readPresent(f.checkpoint), null);
    assert.equal(readPresent(f.witnessPath), f.witnessBytes);
  });
  await t.test('a repository lock already held leaves all local targets', async (t) => {
    const f = cleanupGateFixture(t, { extra: true });
    const background = f.background();
    const release = await cleanupLockHolder(f.lock, f.options);
    try {
      const result = await f.start(['--sweep']).result;
      assertCleanupHold(f, result, /cleanup.lock|repository.*lock|lock.*held/i, f.original, background);
      assert.equal(readPresent(f.checkpoint), null);
    } finally {
      await release();
    }
  });
  await t.test('a proof-held marker-only outer folder stays ahead of the independent outer sweep', async (t) => {
    const f = cleanupGateFixture(t);
    const removed = f.git(['-C', f.repository, 'worktree', 'remove', '--force', f.worktree]);
    assert.equal(removed.status, 0, removed.stderr);
    const outer = markerFolder(f, 'job-23', true);
    assert.equal(outer, dirname(f.worktree));
    const unrelated = markerFolder(f, 'unrelated', true);
    const marker = join(outer, CODEX_MARKER);
    const identity = cleanupIdentity(outer);
    const before = f.targets();
    const background = f.background();
    const result = await f.start(['--sweep']).result;
    assertCleanupHold(f, result, /witness|checkpoint|proof|identity|associated/i, before, background, outer);
    assert.deepEqual(cleanupIdentity(outer), identity);
    assert.equal(readPresent(marker), '');
    // existing behaviour: the hold reserves only its own folder, so one that no job names is still removed.
    assert.equal(existsSync(unrelated), false, result.report);
    assert.equal(outerLines(result.stdout.split('\n')).filter((line) => line.startsWith(`sweep outer folder ${unrelated}: removed`)).length, 1, result.report);
  });
  await t.test('explicitly disabled cleanup removes the same targets without a native read', async (t) => {
    const f = cleanupGateFixture(t, { enabled: false, extra: true });
    const result = await f.start(['--sweep']).result;
    assert.equal(result.status, 0, result.report);
    assert.deepEqual(f.targets(), { checkout: null, admin: null, contents: null, registrations: [], tip: '', reflog: null, temporary: null });
    assert.deepEqual(f.effects().slice(0, 3).map(({ command }) => command), ['signal', 'signal', 'gh']);
    assert.deepEqual(f.journal().filter(({ command }) => ['hc', 'herdr-app'].includes(command)), []);
    assert.equal(readPresent(f.checkpoint), null);
  });
});

// One home clone, alpha, whose finished jobs 5 and 6 have no commits of their own and a checkout each.
/** @param {ProcessScenario} s */
function twoFinishedJobs(s) {
  s.state.branch = false;
  s.state.records = s.state.records.slice(0, 1);
  const [alpha] = homeClones(s, ['alpha']);
  const [first, second] = [5, 6].map((card) => finishedJob(s, alpha, card));
  return { alpha, first, second };
}

// A finished job of a home's clone, with no commits of its own and a checkout, whose path it returns.
/** @param {Scenario} s @param {ReturnType<typeof homeClones>[number]} clone @param {number} card */
function finishedJob(s, clone, card) {
  const path = join(s.mainDir, 'worktrees', clone.name, `job-${card}`);
  mkdirSync(path, { recursive: true });
  clone.records.push({ path, branch: `refs/heads/job/${card}`, head: OWN_TIP });
  clone.tips[card] = OWN_TIP;
  clone.jobs[card] = { prs: [] };
  s.state.commits = { [OWN_TIP]: { inMain: reply(0) } };
  return path;
}

// Another folder, holding kept.txt, at `path`. The original is moved aside, so its inode is not used again.
/** @param {Scenario | ProcessScenario} s @param {string} path */
function replaceFolder(s, path) {
  renameSync(path, join(s.root, `aside-${basename(path)}`));
  placeFile(join(path, 'kept.txt'));
}

// Job 24 of the scenario's own repository, finished with no commits of its own, whose checkout holds work.txt.
/** @param {Scenario | ProcessScenario} s */
function secondOrdinaryJob(s) {
  const path = join(s.root, 'job-24');
  placeFile(join(path, 'work.txt'));
  s.state.records.push({ path, branch: 'refs/heads/job/24' });
  s.state.jobs = { 24: { tip: HEAD, prs: [] } };
  return path;
}

// Job 5 is held once, on one line that names `cause`, and keeps its checkout and branch; job 6 is removed.
function assertOnlyFirstHeld(result, { alpha, first, second }, cause) {
  const own = sweepItems(result.out).filter((line) => line.startsWith('sweep #5 '));
  assert.equal(own.length, 1, result.report);
  assert.match(own[0], /^sweep #5 \S+: held: /, result.report);
  assert.ok(own[0].includes(cause), result.report);
  assert.ok(existsSync(first), result.report);
  assert.equal(alpha.tips[5], OWN_TIP, result.report);
  assert.equal(sweepItems(result.out).filter((line) => line.startsWith('sweep #6 nothing-own: removed: ')).length, 1, result.report);
  assert.equal(existsSync(second), false, result.report);
  assert.equal(alpha.tips[6], undefined, result.report);
  assert.equal(result.exitCode, 4, result.report);
}

test('ANTI-REGRESSION: 514 sweep: a job worktree that fails its preflight holds only its own card and is never entered or signalled', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  for (const [name, cause, skip] of /** @type {Array<[string, string, string | false]>} */ ([
    ['a returned failure', 'git config --get core.fsmonitor is set', false],
    ['a thrown .gitmodules read', 'EACCES', process.getuid?.() === 0 && 'root reads a folder with no permissions'],
  ])) {
    await t.test(name, { skip }, async (t) => {
      const s = processScenario(t);
      const jobs = twoFinishedJobs(s);
      const { alpha, first, second } = jobs;
      s.run(holdRow(4105), first);
      s.run(holdRow(4106), second);
      const thrown = name === 'a thrown .gitmodules read';
      if (!thrown) alpha.preflightAt = { [first]: { 'core.fsmonitor': reply(0, `file:${join(alpha.root, '.git', 'config')}\0true\0`) } };
      // As in real Git, a linked checkout's hooks and modules folders are the clone's, so only .gitmodules is unreadable.
      const run = (/** @type {string} */ command, /** @type {string[]} */ args, options = {}) => {
        const answer = s.command(command, args, options);
        return args[1] === first && args.includes('--git-path') ? reply(0, `${join(alpha.root, '.git', args.at(-1) ?? '')}\n`) : answer;
      };
      if (thrown) chmodSync(first, 0);
      let result;
      try {
        result = await s.sweep(['--sweep'], { run });
      } finally {
        chmodSync(first, 0o755);
      }
      assertOnlyFirstHeld(result, jobs, cause);
      const held = sweepItems(result.out).find((line) => line.startsWith('sweep #5 '));
      assert.ok(held?.includes(first), result.report);
      const naming = s.calls.filter((call) => call.some((arg) => arg.includes(first))).map((call) => call.join(' '));
      assert.ok(naming.length > 0, result.report);
      assert.deepEqual(naming.filter((call) => !call.startsWith(`git -C ${first} config --show-origin `)
        && !call.startsWith(`git -C ${first} rev-parse --path-format=absolute --git-path `)), [], result.report);
      assert.deepEqual(s.kills, [[4106, 'SIGTERM']], result.report);
      assert.deepEqual(s.unexpected, []);
    });
  }
});

test('ANTI-REGRESSION: 514 sweep: an unexpected failure in one card holds it and the next card is still cleaned', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  // The branch read that classes the job runs once in its preparation, then again at its next recheck.
  const branchRead = 'rev-parse --verify --quiet refs/heads/job/5';
  for (const [name, occurrence, holding] of /** @type {Array<[string, number, boolean]>} */ ([
    ['while it is prepared', 1, false],
    ['while it is finished', 2, false],
    ['at the first recheck before its background process is ended', 2, true],
  ])) {
    await t.test(name, async (t) => {
      const s = processScenario(t);
      const jobs = twoFinishedJobs(s);
      if (holding) s.run(holdRow(4105), jobs.first);
      let seen = 0;
      const run = runAfter({ ...s, run: s.command }, (command, args) => {
        if (command !== 'git' || !args.join(' ').endsWith(branchRead)) return;
        seen += 1;
        if (seen === occurrence) throw new Error('fixture failure in card 5');
      });
      const result = await s.sweep(['--sweep'], { run });
      assert.ok(seen >= occurrence, result.report);
      assertOnlyFirstHeld(result, jobs, 'fixture failure in card 5');
      assert.deepEqual(s.kills, [], result.report);
      assert.deepEqual(s.unexpected, []);
    });
  }
});

// Oracle: the plan's claim 2.2 table and its escaping rule, written here as literal lines. Recurring cost: in process.
test('ANTI-REGRESSION: 514 sweep: a job worktree held by its preflight names the exact cause and what clears it, on one line and without a setting value', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  const SENTINEL = 'sentinel-setting-value';
  const hookEntry = (/** @type {string} */ folder, /** @type {string} */ entry) => {
    mkdirSync(join(folder, '.git', 'hooks'), { recursive: true });
    writeFileSync(join(folder, '.git', 'hooks', entry), '');
  };
  for (const [name, configure, expected] of /** @type {Array<[string, (jobs: ReturnType<typeof twoFinishedJobs>) => void, (jobs: ReturnType<typeof twoFinishedJobs>) => string[]]>} */ ([
    ['a setting with its source file', ({ alpha, first, second }) => {
      const source = `file:${join(alpha.root, '.git', 'config')}`;
      alpha.preflightAt = { [first]: { 'core.fsmonitor': reply(0, `${source}\0${SENTINEL}\0`) },
        [second]: { '^hook\\.': reply(0, `${source}\0hook.lint.command\n${SENTINEL}\0`) } };
    }, ({ alpha, first, second }) => [
      `sweep #5 unknown: held: ${first}: git config --get core.fsmonitor is set; clears when core.fsmonitor is unset in file:${alpha.root}/.git/config`,
      `sweep #6 unknown: held: ${second}: git config --get-regexp ^hook\\. is set; clears when hook.lint.command is unset in file:${alpha.root}/.git/config`,
    ]],
    ['two hook entries whose names differ only in what is a control character', ({ first, second }) => {
      hookEntry(first, 'post\ncommit\x1b');
      hookEntry(second, String.raw`post\u{a}commit\u{1b}`);
    }, ({ first, second }) => [
      String.raw`sweep #5 unknown: held: ${first}: its hooks folder ${first}/.git/hooks holds "post\\ncommit\\u001b"; clears when ${first}/.git/hooks/post\u{a}commit\u{1b} is removed`,
      String.raw`sweep #6 unknown: held: ${second}: its hooks folder ${second}/.git/hooks holds "post\\\\u{a}commit\\\\u{1b}"; clears when ${second}/.git/hooks/post\\u{a}commit\\u{1b} is removed`,
    ]],
    ['a .gitmodules file and a gitlink', ({ first }) => writeFileSync(join(first, '.gitmodules'), ''), ({ first, second }) => [
      `sweep #5 unknown: held: ${first}: it has a .gitmodules file; clears when ${first}/.gitmodules is removed`,
      `sweep #6 unknown: held: ${second}: git ls-files --stage lists a submodule; clears when vendor/lib is removed from the index of ${second}`,
    ]],
  ])) {
    await t.test(name, async (t) => {
      const s = processScenario(t);
      const jobs = twoFinishedJobs(s);
      configure(jobs);
      const run = (/** @type {string} */ command, /** @type {string[]} */ args, options = {}) => {
        const answer = s.command(command, args, options);
        return name.includes('gitlink') && args[1] === jobs.second && args.slice(2).join(' ') === 'ls-files --stage -z'
          ? reply(0, `100644 ${HEAD} 0\tkept.txt\u{0}160000 ${HEAD} 0\tvendor/lib\0`) : answer;
      };
      const result = await s.sweep(['--sweep'], { run });
      assert.ok(!result.lines.some((line) => line.includes(SENTINEL)), result.report);
      assert.deepEqual(result.lines.filter((line) => /\p{Cc}/u.test(line)), [], result.report);
      assert.deepEqual(sweepItems(result.out), expected(jobs), result.report);
      for (const path of [jobs.first, jobs.second]) assert.ok(existsSync(path), result.report);
      assert.equal(result.exitCode, 4, result.report);
      assert.deepEqual(s.unexpected, []);
    });
  }
});

test('ANTI-REGRESSION: 514 sweep: a process that survives the kill signal is held until it has ended', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  const s = processScenario(t);
  derivedProof(s);
  s.run(holdRow(4110), s.worktree);
  const result = await s.sweep(['--sweep'], { kill: (pid, signal) => s.kills.push([pid, signal]) });
  assert.deepEqual(s.kills, [[4110, 'SIGTERM'], [4110, 'SIGKILL']], result.report);
  assert.deepEqual(backgroundLines(result.out),
    ['sweep process pid 4110 (hold) of #23: held: still running after SIGKILL; clears when process 4110 has ended'], result.report);
  assert.equal(result.exitCode, 4, result.report);
  assert.deepEqual(s.unexpected, []);
});

test('ANTI-REGRESSION: 514 sweep: a repository origin that changes during the sweep stops every other card', CLEANUP_GATE_LINUX, async (t) => { // new behaviour
  const bothHolds = /** @type {Array<[number, 23 | 24]>} */ ([[4123, 23], [4124, 24]]);
  const signals = (f) => f.effects().filter(({ command }) => command === 'signal').map(({ args }) => args);
  const cardLines = (result, card) => result.stdout.split('\n').filter((line) => line.startsWith(`sweep #${card} `));
  const temporaryEntry = (f) => join(f.root, 'tmp', 'workflow-23-notes.Ab');
  const containerSteps = (f) => f.dockerCalls().filter((call) => / (?:stop|rm) /.test(call)).map((call) => call.replace('--host unix:///fixture/proof.sock ', ''));
  const originChanged = 'the integration root origin changed';
  // Neither the DELETE nor a clearing of the watch record ran.
  const assertHookKept = (f, result, before) => {
    assert.deepEqual(f.effects().filter(({ command }) => command === 'gh'), [], result.report);
    assert.equal(f.background().hooks, before.hooks, result.report);
    assert.equal(f.background().watch, WATCH_RECORD, result.report);
  };
  for (const [name, fixture, changeOrigin, check] of /** @type {Array<[string, NonNullable<Parameters<typeof cleanupGateFixture>[1]>, string, (f: CleanupGateFixture, result: CleanupGateResult, before: ReturnType<CleanupGateFixture['background']>) => void]>} */ ([
    ["at card 23's delivery read in finish", { neighbour: true, backgroundWatch: false }, 'delivery', (f, result) => {
      for (const card of [23, 24]) assert.equal(cardLines(result, card).length, 1, result.report);
    }],
    ["at card 23's successful branch deletion", { neighbour: true, backgroundWatch: false }, 'branch-delete', (f, result) => {
      assert.equal(cardLines(result, 23).filter((line) => line.startsWith('sweep #23 nothing-own: removed: ')).length, 1, result.report);
    }],
    ['at the delivery read before a signal', { neighbour: true, backgroundWatch: false, holds: bothHolds }, 'delivery', (f, result) => {
      assert.deepEqual(signals(f), [], result.report);
    }],
    ["on card 23's first signal", { neighbour: true, backgroundWatch: false, holds: bothHolds }, 'signal', (f, result) => {
      assert.deepEqual(signals(f), [[4123, 'SIGTERM']], result.report);
      assert.ok(lstatSync(join(f.root, 'proc', '4123', 'cwd')).isSymbolicLink(), result.report);
      assert.deepEqual(result.stdout.split('\n').filter((line) => line.includes('signalled before the repository check failed')), [
        'sweep process pid 4123 (hold) of #23: held: signalled before the repository check failed; its end was not confirmed; clears when the sweep can complete the repository check',
      ], result.report);
      assert.match(result.stdout, /^cleanup sweep: incomplete, .*; 1 background item\(s\) not ended/m);
    }],
    ["during the webhook recovery's card read", {}, 'hook-delivery', assertHookKept],
    ['as one failed read in the webhook recovery', { neighbour: true }, 'failed-read', (f, result, before) => {
      assertHookKept(f, result, before);
      // Neither card was reported before the failure, so the repository's hold is one held line for each.
      for (const card of [23, 24]) {
        assert.equal(cardLines(result, card).length, 1, result.report);
        assert.match(cardLines(result, card)[0], /^sweep #\d+ \S+: held: /, result.report);
      }
    }],
    // Oracle: the plan's claim R1.3. The checkout still present at the failed read, and card 23's own held line naming it,
    // place that read in card 23's proof, not in the check made before card 24.
    ["as one failed read inside card 23's own proof in finish", { neighbour: true, backgroundWatch: false }, 'failed-proof-read', (f, result) => {
      const journal = f.journal();
      const failed = journal.findIndex(({ command }) => command === 'fixture-origin-changed');
      assert.deepEqual(journal[failed], { command: 'fixture-origin-changed', moment: 'failed-proof-read',
        args: ['remote', 'get-url', '--push', '--all', 'origin'], checkout: true }, result.report);
      assert.deepEqual(journal[failed - 1].args.slice(0, 3), ['issue', 'view', '23'], result.report);
      const cause = 'origin remote is unreadable; clears when the sweep can complete the repository check';
      assert.deepEqual(cardLines(result, 23), [`sweep #23 unknown: held: ${f.worktree}: ${cause}`], result.report);
      assert.deepEqual(f.targets(), f.original, result.report);
      assert.deepEqual(cardLines(result, 24), [`sweep #24 unknown: held: ${join(f.root, 'job-24')}: ${cause}`], result.report);
    }],
    // Oracle: the plan's claims R3.1 and, for the whole card line, R4.2.
    ["at the stop of card 23's own container, before its temporary targets", { extra: true, backgroundWatch: false, containers: ['job', 'temporary'] }, 'container-stop', (f, result) => {
      assert.deepEqual(containerSteps(f), [`stop ${ID_A}`], result.report);
      assert.deepEqual(f.targets(), f.original, result.report);
      assert.equal(readPresent(temporaryEntry(f)), 'scratch\n', result.report);
      assert.deepEqual(cardLines(result, 23),
        [`sweep #23 nothing-own: held: ${f.worktree}: the integration root origin changed; clears when the sweep can complete the repository check`], result.report);
    }],
    // Oracle: the plan's claim R4.3 and, for the whole card line, R5.3. Only that line is new behaviour.
    ["at the stop of card 23's temporary worktree's own container", { extra: true, backgroundWatch: false, containers: ['temporary'] }, 'container-stop', (f, result) => {
      assert.deepEqual(containerSteps(f), [`stop ${ID_A}`], result.report);
      const { temporary, registrations } = f.targets();
      assert.ok(temporary, result.report);
      assert.deepEqual(temporary, f.original.temporary, result.report);
      assert.deepEqual(registrations, [`worktree ${f.temporary}\nHEAD ${f.temporaryHead}\ndetached`], result.report);
      assert.equal(readPresent(temporaryEntry(f)), 'scratch\n', result.report);
      assert.deepEqual(cardLines(result, 23),
        [`sweep #23 nothing-own: held: ${f.temporary}: the integration root origin changed; clears when the sweep can complete the repository check`], result.report);
    }],
    // Oracle: the plan's claims R3.1 and, for the whole card line, R4.2.
    ["at the stop of the container of card 24, which has no witness", { neighbour: true, backgroundWatch: false, containers: ['neighbour'] }, 'container-stop', (f, result) => {
      assert.deepEqual(containerSteps(f), [`stop ${ID_A}`], result.report);
      assert.equal(cardLines(result, 23).filter((line) => line.startsWith('sweep #23 nothing-own: removed: ')).length, 1, result.report);
      assert.deepEqual(cardLines(result, 24),
        [`sweep #24 nothing-own: held: ${join(f.root, 'job-24')}: the integration root origin changed; clears when the sweep can complete the repository check`], result.report);
    }],
    ["at the last card's branch deletion, before the outer folder sweep", { backgroundWatch: false }, 'branch-delete', (f, result) => {
      const lines = result.stdout.split('\n');
      const unrelated = join(f.root, '.codex', 'worktrees', 'unrelated');
      assert.ok(existsSync(join(unrelated, CODEX_MARKER)), result.report);
      assert.equal(outerLines(lines).filter((line) => line.startsWith(`sweep outer folder ${unrelated}: held: `)).length, 1, result.report);
      assert.equal(lines.filter((line) => line.startsWith(`cleanup sweep: repository ${f.repository}: held: `)).length, 1, result.report);
    }],
    // Oracle of the next three rows: the plan's claim R6.1 of card #514, each for one target's own repository check. existing
    // behaviour. Recurring cost: three command runs.
    ["at the removal of card 23's temporary worktree, before its temporary entry", { extra: true, backgroundWatch: false }, 'temporary-removal', (f, result) => {
      assert.equal(readPresent(temporaryEntry(f)), 'scratch\n', result.report);
      assert.equal(f.targets().tip, f.original.tip, result.report);
      assert.deepEqual(cardLines(result, 23),
        [`sweep #23 nothing-own: held: ${temporaryEntry(f)}: ${originChanged}; clears when the sweep can complete the repository check`], result.report);
      assert.deepEqual(cardBlock(result.stdout.split('\n'), 23), [
        `removed worktree ${f.worktree}`, `removed temporary worktree ${f.temporary}`,
        `retained temporary ${temporaryEntry(f)}: ${originChanged}`, `retained branch job/23: ${originChanged}`,
        'closeout-cleanup: 2 removed, 2 retained'], result.report);
    }],
    ["at the branch proof after card 23's worktree removal, before its outer folder", { backgroundWatch: false }, 'branch-proof', (f, result) => {
      const outer = dirname(f.worktree);
      assert.ok(existsSync(join(outer, CODEX_MARKER)), result.report);
      assert.equal(f.targets().tip, f.original.tip, result.report);
      assert.deepEqual(cardLines(result, 23),
        [`sweep #23 nothing-own: held: ${f.worktree}: ${originChanged}; clears when the sweep can complete the repository check`], result.report);
      assert.deepEqual(cardBlock(result.stdout.split('\n'), 23), [
        `removed worktree ${f.worktree}`, `retained outer folder ${outer}: ${originChanged}`, `retained branch job/23: ${originChanged}`,
        'closeout-cleanup: 1 removed, 2 retained'], result.report);
    }],
    // The first folder's repository check passed before the change, so it is removed.
    ["at the first orphan outer folder's in-use check, before the second", { backgroundWatch: false }, 'outer-use', (f, result) => {
      const [first, second] = ['orphan', 'unrelated'].map((name) => join(f.root, '.codex', 'worktrees', name));
      assert.equal(existsSync(first), false, result.report);
      assert.ok(existsSync(join(second, CODEX_MARKER)), result.report);
      assert.deepEqual(outerLines(result.stdout.split('\n')), [
        `sweep outer folder ${first}: removed: it held only its marker, unchanged for an hour`,
        `sweep outer folder ${second}: held: ${originChanged}`,
      ], result.report);
    }],
  ])) {
    await t.test(name, async (t) => {
      const f = cleanupGateFixture(t, fixture);
      if (!fixture.neighbour && fixture.backgroundWatch === false) markerFolder(f, 'unrelated', true);
      if (changeOrigin === 'branch-proof') markerFolder(f, 'job-23', true);
      if (changeOrigin === 'outer-use') markerFolder(f, 'orphan', true);
      if (fixture.extra) placeFile(temporaryEntry(f));
      const neighbour = f.neighbourTargets();
      assert.equal(neighbour.registered, Boolean(fixture.neighbour));
      const before = f.background();
      const result = await f.start(['--sweep'], { changeOrigin }).result;
      assert.deepEqual(f.journal().filter(({ command }) => command === 'fixture-origin-changed').map(({ moment }) => moment), [changeOrigin], result.report);
      check(f, result, before);
      assert.deepEqual(f.neighbourTargets(), neighbour, result.report);
      assert.equal(result.status, 4, result.report);
    });
  }
  // Oracle: the plan's claims R5.2 and R5.4 and, for the only card, R6.2 of card #514. Recurring cost: two command runs and two
  // real Git clones.
  for (const second of [true, false]) {
    await t.test(`at ${second ? "card 23's successful" : "the only card's"} branch deletion in a home with a project whose job is finished`, async (t) => {
      const f = cleanupGateFixture(t, { neighbour: second, backgroundWatch: false, holds: [[4124, 24]] });
      const alpha = join(f.root, 'alpha');
      const job = join(f.root, 'alpha-job-5');
      const git = (/** @type {string[]} */ ...args) => {
        const result = f.git(['-C', alpha, ...args]);
        assert.equal(result.status, 0, result.stderr);
        return result.stdout.trim();
      };
      placeFile(join(alpha, 'kept.txt'));
      git('init', '-q', '-b', 'main');
      git('add', '--', 'kept.txt');
      git('-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'project');
      git('remote', 'add', 'origin', 'https://github.com/example/alpha.git');
      git('update-ref', 'refs/remotes/origin/main', 'HEAD');
      git('worktree', 'add', '-q', '-b', 'job/5', job, 'HEAD');
      writeFileSync(join(f.repository, '.agents', 'home-projects.json'), JSON.stringify({ projects: [{ name: 'alpha', path: alpha,
        repository: 'example/alpha', board: { tracker: 'github', owner: 'example', project: 1 }, coordinated: true }] }));
      const gh = join(f.bin, 'gh');
      writeFileSync(gh, readFileSync(gh, 'utf8').replace('case "$*" in\n', (opening) => `${opening}  'issue view 5 --repo github.com/example/alpha --json state,stateReason') printf '%s' '{"state":"CLOSED","stateReason":"COMPLETED"}'; exit 0 ;;\n`
        + `  'pr list --repo github.com/example/alpha --head job/5 --state merged --json ${LISTED_PR_FIELDS.join(',')}') printf '%s' '[]'; exit 0 ;;\n`));
      // The one background process runs in the project's job.
      const cwd = join(f.root, 'proc', '4124', 'cwd');
      rmSync(cwd);
      symlinkSync(job, cwd);
      const project = () => ({ checkout: cleanupIdentity(job), worktrees: git('worktree', 'list', '--porcelain'), tip: git('rev-parse', 'refs/heads/job/5') });
      const before = project();
      const neighbour = f.neighbourTargets();
      const result = await f.start(['--sweep'], { changeOrigin: 'branch-delete' }).result;
      assert.deepEqual(f.journal().filter(({ command }) => command === 'fixture-origin-changed').map(({ moment }) => moment), ['branch-delete'], result.report);
      assert.ok(existsSync(job), result.report);
      assert.deepEqual(project(), before, result.report);
      assert.deepEqual(signals(f), [], result.report);
      assert.deepEqual(f.neighbourTargets(), neighbour, result.report);
      const lines = result.stdout.split('\n');
      assert.deepEqual(sweepItems(lines), [
        `sweep #23 nothing-own: removed: ${f.worktree}: ${NOTHING_OWN}`,
        ...(second ? [`sweep #24 unknown: held: ${join(f.root, 'job-24')}: the integration root origin changed; clears when the sweep can complete the repository check`] : []),
      ], result.report);
      assert.deepEqual(lines.filter((line) => line.startsWith('cleanup sweep: repository ')), second ? []
        : [`cleanup sweep: repository ${f.repository}: held: the integration root origin changed; clears when the sweep can complete the repository check`], result.report);
      assert.deepEqual(lines.filter((line) => line.includes('alpha')), [], result.report);
      assert.equal(result.status, 4, result.report);
    });
  }
});

// Oracle: the plan's claim R1.1, written here as literal lines. The two controls pass before the change: they show that the
// same container is stopped and removed when no kept worktree binds it. Recurring cost: in process.
test('ANTI-REGRESSION: 514 sweep: a container also bound in a worktree the sweep keeps is never stopped or removed', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  const cases = /** @type {Array<{ name: string, holdSecond?: boolean, unowned?: boolean, shared: boolean, kept: boolean }>} */ ([
    { name: 'a job worktree held by its preflight', holdSecond: true, shared: true, kept: true },
    { name: 'a registered worktree no job owns', unowned: true, shared: true, kept: true },
    { name: 'control: two finished jobs sharing one container', shared: true, kept: false },
    { name: 'control: a container bound only in the finished job, the other job held', holdSecond: true, shared: false, kept: false },
  ]);
  for (const { name, holdSecond, unowned, shared, kept } of cases) {
    await t.test(name, async (t) => {
      const s = processScenario(t);
      const { alpha, first, second } = twoFinishedJobs(s);
      if (holdSecond) alpha.preflightAt = { [second]: { 'core.fsmonitor': reply(0, `file:${join(alpha.root, '.git', 'config')}\0true\0`) } };
      const other = unowned ? join(s.root, 'topic') : second;
      if (unowned) {
        mkdirSync(other);
        alpha.records.push({ path: other, branch: 'refs/heads/topic', head: OWN_TIP });
      }
      const docker = present(s.state.docker);
      docker.containers = [containerRecord(ID_A, { running: true, mounts: [first, ...(shared ? [other] : [])].map(bindMount) })];
      const result = await s.sweep();
      const steps = [...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')];
      if (kept) {
        assert.deepEqual(steps, [], result.report);
        assert.deepEqual(docker.containers.map(({ Id }) => Id), [ID_A], result.report);
        assert.deepEqual(sweepItems(result.out).filter((line) => line.startsWith('sweep #5 ')),
          [`sweep #5 nothing-own: held: ${first}: 3 target(s) retained`], result.report);
        assert.deepEqual(cardBlock(result.out, 5), [
          `retained container aaaaaaaaaaaa: container aaaaaaaaaaaa is also bound at ${other}`,
          `retained worktree ${first}: container aaaaaaaaaaaa is also bound at ${other}`,
          'retained branch job/5: its worktree is retained',
          'closeout-cleanup: 0 removed, 3 retained',
        ], result.report);
        assert.equal(alpha.tips[5], OWN_TIP, result.report);
      } else {
        assert.deepEqual(steps, [['docker', 'stop', ID_A], ['docker', 'rm', ID_A]], result.report);
        assert.deepEqual(docker.containers, [], result.report);
        assert.equal(alpha.tips[5], undefined, result.report);
      }
      assert.equal(existsSync(first), kept, result.report);
      assert.equal(existsSync(second), Boolean(holdSecond), result.report);
      if (unowned) assert.ok(existsSync(other), result.report);
      assert.equal(result.exitCode, kept || holdSecond ? 4 : 0, result.report);
      assert.deepEqual(s.unexpected, []);
    });
  }
});

// Oracle: the plan's claim R1.2. The checkpoint changes once `docker stop` has succeeded, so the job's own proof is false
// while the Docker endpoint's stays true. The control passes before the change. The rows after it replace a folder, and their
// whole lines are the plan's claims R5.1 to R5.4 and R6.1 to R6.5. Recurring cost: twenty-one command runs and twenty-one in-process sweeps.
test('ANTI-REGRESSION: 514 sweep: a job proof that fails between container steps leaves the container', CLEANUP_GATE_LINUX, async (t) => { // new behaviour
  const notSwept = (/** @type {string[]} */ out) => out.filter((line) => line.includes(': not swept: '));
  for (const changeProofOnStop of [true, false]) {
    await t.test(changeProofOnStop ? 'the checkpoint changes after the stop' : 'control: an unchanged proof removes the container', async (t) => {
      const f = cleanupGateFixture(t, { backgroundWatch: false, containers: ['job'] });
      const result = await f.start(['--sweep'], { changeProofOnStop }).result;
      const steps = f.dockerCalls().filter((call) => / (?:stop|rm) /.test(call));
      const [stop, rm] = ['stop', 'rm'].map((step) => `--host unix:///fixture/proof.sock ${step} ${ID_A}`);
      assert.equal(steps[0], stop, result.report);
      assert.equal(f.journal().filter(({ command }) => command === 'fixture-proof-changed').length, changeProofOnStop ? 1 : 0, result.report);
      if (!changeProofOnStop) {
        assert.deepEqual(steps, [stop, rm], result.report);
        assert.ok(cardBlock(result.stdout.split('\n'), 23).includes('removed container aaaaaaaaaaaa'), result.report);
        assert.equal(f.targets().checkout, null, result.report);
        assert.equal(result.status, 0, result.report);
        return;
      }
      assert.deepEqual(steps, [stop], result.report);
      const block = cardBlock(result.stdout.split('\n'), 23);
      for (const line of [
        'retained container aaaaaaaaaaaa: card-23.json changed after it was checked',
        `retained worktree ${f.worktree}: card-23.json changed after it was checked`,
      ]) assert.equal(block.filter((entry) => entry === line).length, 1, `${line}\n${result.report}`);
      assert.deepEqual(f.targets(), f.original, result.report);
      assert.deepEqual(result.stdout.split('\n').filter((line) => line.startsWith('sweep #23 ')),
        [`sweep #23 nothing-own: held: ${f.worktree}: card-23.json changed after it was checked; clears when the sweep can complete the original cleanup proof check`], result.report);
      assert.equal(result.status, 4, result.report);
    });
  }
  // Oracle of the next seven rows: the plan's claim R5.1.
  await t.test("another job's folder is replaced after the stop, the job's own proof unchanged", async (t) => {
    const f = cleanupGateFixture(t, { neighbour: true, backgroundWatch: false, containers: ['job'] });
    const neighbour = join(f.root, 'job-24');
    const before = f.neighbourTargets();
    const listing = () => f.git(['-C', f.repository, 'worktree', 'list', '--porcelain']).stdout;
    const listed = listing();
    const result = await f.start(['--sweep'], { replaceNeighbourOnStop: true }).result;
    assert.equal(f.journal().filter(({ command }) => command === 'fixture-neighbour-replaced').length, 1, result.report);
    assert.deepEqual(f.dockerCalls().filter((call) => / (?:stop|rm) /.test(call)), [`--host unix:///fixture/proof.sock stop ${ID_A}`], result.report);
    assert.deepEqual(f.effects(), [], result.report);
    assert.deepEqual(f.targets(), f.original, result.report);
    // Nothing card 23's own proof reads has changed: its terminal, witness and targets, and Git's worktree list.
    assert.equal(readPresent(f.witnessPath), f.witnessBytes, result.report);
    assert.equal(listing(), listed, result.report);
    const after = f.neighbourTargets();
    assert.notDeepEqual(after.checkout, before.checkout, result.report);
    assert.equal(readPresent(join(neighbour, 'replacement.txt')), 'kept', result.report);
    assert.deepEqual([after.registered, after.tip], [true, before.tip], result.report);
    assert.deepEqual(result.stdout.split('\n').filter((line) => line.startsWith('sweep #')), [
      `sweep #23 nothing-own: held: ${f.worktree}: ${neighbour} was replaced since it was recorded; clears when the next sweep records the current folder`,
      `sweep #24 unknown: held: ${neighbour}: ${neighbour} was replaced since it was recorded; clears when the next sweep records the current folder`,
    ], result.report);
    assert.equal(result.status, 4, result.report);
  });
  for (const [name, arg] of [['the one-card command', '23'], ['the sweep', '--sweep']]) {
    await t.test(`the checkout of a job with no proof is replaced while ${name} waits for the cleanup lock`, async (t) => {
      const f = cleanupGateFixture(t, { backgroundWatch: false, containers: ['job'] });
      // Without its terminal and tab no native generation names the job, so the absent witness leaves it no proof.
      rmSync(f.witnessPath);
      writeFileSync(f.roster, '{"hidden_finished":0,"machines":[],"terminals":[]}');
      const app = JSON.parse(readFileSync(f.inventory, 'utf8'));
      app.spaces[0].tabs = app.spaces[0].tabs.filter(({ id }) => id !== f.placement[1]);
      writeFileSync(f.inventory, JSON.stringify(app));
      const release = await cleanupLockHolder(f.lock, f.options);
      const running = f.start([arg], { barrier: true });
      let replacement;
      try {
        if (await running.waited) replacement = f.recreate();
      } finally {
        await release();
      }
      const result = await running.result;
      assert.ok(replacement, `cleanup did not reach real cleanup.lock contention\n${result.report}`);
      // A run that holds the job before any Docker call leaves no log.
      const steps = (readPresent(join(f.root, 'docker.log')) ?? '').split('\n').filter((call) => / (?:stop|rm) /.test(call));
      assert.deepEqual(steps, [], result.report);
      assert.deepEqual(f.effects(), [], result.report);
      assert.deepEqual(f.targets(), replacement, result.report);
      assert.deepEqual(result.stdout.split('\n').filter((line) => line.startsWith('sweep #23 ')),
        [`sweep #23 unknown: held: ${f.worktree}: ${f.worktree} was replaced since it was recorded; clears when the next sweep records the current folder`], result.report);
      assert.equal(result.status, 4, result.report);
    });
  }
  await t.test("a job's folder is replaced while the next job's folder is preflighted", async (t) => {
    const s = processScenario(t);
    const { alpha, first, second } = twoFinishedJobs(s);
    s.run(holdRow(4105), first);
    s.run(holdRow(4106), second);
    // Job 5's run folder, and a process seen only through it, having no table row and no working folder.
    const runFolder = join(s.root, 'fixture-tmp', `${runFolderPrefix(realpathSync.native(first))}a1b2c3`);
    placeFile(join(runFolder, 'left-behind.txt'));
    mkdirSync(join(s.procRoot, '4107'));
    writeFileSync(join(s.procRoot, '4107', 'environ'), `TMPDIR=${runFolder}\0`);
    const docker = present(s.state.docker);
    docker.containers = [containerRecord(ID_A, { running: true, mounts: [first, second].map(bindMount) })];
    let replacements = 0;
    let preflighted = false;
    const run = (/** @type {string} */ command, /** @type {string[]} */ args, options = {}) => {
      if (args[1] === second && !replacements) {
        replacements += 1;
        preflighted = s.calls.some((call) => call[2] === first && call.includes('ls-files'));
        replaceFolder(s, first);
      }
      return s.command(command, args, options);
    };
    const result = await s.sweep(['--sweep'], { run });
    assert.equal(replacements, 1, result.report);
    assert.ok(preflighted, result.report);
    assert.deepEqual({ steps: [...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], signals: s.kills },
      { steps: [], signals: [] }, result.report);
    assert.deepEqual(docker.containers.map(({ Id, State }) => [Id, State.Running]), [[ID_A, true]], result.report);
    assert.ok(existsSync(join(first, 'kept.txt')), result.report);
    assert.ok(existsSync(join(runFolder, 'left-behind.txt')), result.report);
    assert.ok(existsSync(second), result.report);
    assert.deepEqual(alpha.tips, { 5: OWN_TIP, 6: OWN_TIP }, result.report);
    assert.deepEqual(notSwept(result.out),
      [`cleanup sweep: project alpha at ${alpha.root}: not swept: ${first} was replaced since it was recorded; clears when the next sweep records the current folder`], result.report);
    assert.deepEqual(sweepItems(result.out), [], result.report);
    assert.equal(result.exitCode, 4, result.report);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test("a job's folder is replaced at the first signal to its two background processes", async (t) => {
    const s = processScenario(t);
    derivedProof(s);
    for (const pid of [4110, 4111]) s.run(holdRow(pid), s.worktree);
    // The signalled process survives, so only the check stands between it and SIGKILL.
    const kill = (/** @type {number} */ pid, /** @type {string} */ signal) => {
      s.kills.push([pid, signal]);
      if (s.kills.length === 1) replaceFolder(s, s.worktree);
    };
    const result = await s.sweep(['--sweep'], { kill });
    assert.deepEqual(s.kills, [[4110, 'SIGTERM']], result.report);
    assert.ok(existsSync(join(s.worktree, 'kept.txt')), result.report);
    assert.deepEqual(worktreeRemovals(s), [], result.report);
    assert.equal(s.state.branch, true, result.report);
    assert.deepEqual(backgroundLines(result.out).filter((line) => line.endsWith(': ended')), [], result.report);
    assert.deepEqual(sweepItems(result.out),
      [`sweep #23 unknown: held: ${s.worktree}: ${s.worktree} was replaced since it was recorded; clears when the next sweep records the current folder`], result.report);
    assert.equal(result.exitCode, 4, result.report);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test("a job's folder is replaced during its Docker read, its container shared with a later job", async (t) => {
    const s = processScenario(t);
    const { alpha, first, second } = twoFinishedJobs(s);
    const docker = present(s.state.docker);
    docker.containers = [containerRecord(ID_A, { running: true, mounts: [first, second].map(bindMount) })];
    let replacements = 0;
    s.state.onDocker = ([verb]) => {
      if (verb !== 'container' || replacements) return;
      replacements += 1;
      replaceFolder(s, first);
    };
    const result = await s.sweep();
    assert.equal(replacements, 1, result.report);
    assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], [], result.report);
    assert.deepEqual(docker.containers.map(({ Id, State }) => [Id, State.Running]), [[ID_A, true]], result.report);
    assert.ok(existsSync(join(first, 'kept.txt')) && existsSync(second), result.report);
    assert.deepEqual(alpha.tips, { 5: OWN_TIP, 6: OWN_TIP }, result.report);
    assert.deepEqual(sweepItems(result.out),
      [`sweep #5 nothing-own: held: ${first}: ${first} was replaced since it was recorded; clears when the next sweep records the current folder`], result.report);
    assert.deepEqual(notSwept(result.out),
      [`cleanup sweep: project alpha at ${alpha.root}: not swept: ${first} was replaced since it was recorded; clears when the next sweep records the current folder`], result.report);
    assert.equal(result.exitCode, 4, result.report);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test("a job's folder is replaced as the process carrying its first run folder is signalled", async (t) => {
    const s = processScenario(t);
    derivedProof(s);
    const runFolders = [[4107, 'a1b2c3'], [4108, 'd4e5f6']].map(([pid, suffix]) => {
      const path = join(s.root, 'fixture-tmp', `${runFolderPrefix(realpathSync.native(s.worktree))}${suffix}`);
      placeFile(join(path, 'left-behind.txt'));
      mkdirSync(join(s.procRoot, String(pid)));
      writeFileSync(join(s.procRoot, String(pid), 'environ'), `TMPDIR=${path}\0`);
      return path;
    });
    const kill = (/** @type {number} */ pid, /** @type {string} */ signal) => {
      s.kills.push([pid, signal]);
      rmSync(join(s.procRoot, String(pid)), { recursive: true });
      if (s.kills.length === 1) replaceFolder(s, s.worktree);
    };
    const result = await s.sweep(['--sweep'], { kill });
    assert.deepEqual(s.kills, [[4107, 'SIGTERM']], result.report);
    for (const path of runFolders) assert.ok(existsSync(join(path, 'left-behind.txt')), `${path}\n${result.report}`);
    assert.ok(existsSync(join(s.worktree, 'kept.txt')), result.report);
    assert.deepEqual(worktreeRemovals(s), [], result.report);
    assert.equal(s.state.branch, true, result.report);
    assert.deepEqual(sweepItems(result.out),
      [`sweep #23 merged-pr: held: ${s.worktree}: ${s.worktree} was replaced since it was recorded; clears when the next sweep records the current folder`], result.report);
    assert.equal(result.exitCode, 4, result.report);
    assert.deepEqual(s.unexpected, []);
  });
  // Oracle: the plan's claim R5.4 of card #514. The container loop's check is the first to fail; the first
  // wait for job 5's run folder's carrier, which that failure leaves unsignalled, then puts the original back, before every
  // step of job 6.
  await t.test("a job's replaced folder is put back after the first failed check", async (t) => {
    const s = processScenario(t);
    const { alpha, first, second } = twoFinishedJobs(s);
    const original = cleanupIdentity(first);
    const runFolder = join(s.root, 'fixture-tmp', `${runFolderPrefix(realpathSync.native(first))}a1b2c3`);
    placeFile(join(runFolder, 'left-behind.txt'));
    mkdirSync(join(s.procRoot, '4107'));
    writeFileSync(join(s.procRoot, '4107', 'environ'), `TMPDIR=${runFolder}\0`);
    const docker = present(s.state.docker);
    docker.containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(second)] })];
    const moves = /** @type {string[]} */ ([]);
    s.state.onDocker = ([verb]) => {
      if (verb !== 'container' || moves.length) return;
      moves.push('replaced');
      replaceFolder(s, first);
    };
    const sleep = () => {
      if (moves.length !== 1) return;
      moves.push('put back');
      rmSync(first, { recursive: true });
      renameSync(join(s.root, `aside-${basename(first)}`), first);
    };
    const result = await s.sweep(['--sweep'], { sleep });
    assert.deepEqual(moves, ['replaced', 'put back'], result.report);
    assert.deepEqual(cleanupIdentity(first), original, result.report);
    assert.deepEqual(s.kills, [], result.report);
    assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], [], result.report);
    assert.deepEqual(docker.containers.map(({ Id, State }) => [Id, State.Running]), [[ID_A, true]], result.report);
    assert.ok(existsSync(second), result.report);
    assert.ok(existsSync(join(runFolder, 'left-behind.txt')), result.report);
    assert.deepEqual(alpha.tips, { 5: OWN_TIP, 6: OWN_TIP }, result.report);
    assert.deepEqual(sweepItems(result.out),
      [`sweep #5 nothing-own: held: ${first}: ${first} was replaced since it was recorded; clears when the next sweep records the current folder`], result.report);
    assert.deepEqual(notSwept(result.out),
      [`cleanup sweep: project alpha at ${alpha.root}: not swept: ${first} was replaced since it was recorded; clears when the next sweep records the current folder`], result.report);
    assert.equal(result.exitCode, 4, result.report);
    assert.deepEqual(s.unexpected, []);
  });
  // Oracle: the plan's claim R6.1 of card #514. The run folder's own in-use check comes after its shared check's slow reads.
  await t.test("another job's folder is replaced during a run folder's in-use check just before its removal", async (t) => {
    const s = processScenario(t);
    derivedProof(s);
    const second = secondOrdinaryJob(s);
    const runFolder = join(s.root, 'fixture-tmp', `${runFolderPrefix(realpathSync.native(s.worktree))}a1b2c3`);
    placeFile(join(runFolder, 'left-behind.txt'));
    let replacements = 0;
    const run = runAfter({ ...s, run: s.command }, (name, args) => {
      if (name !== 'lsof' || args.at(-1) !== runFolder || replacements) return;
      replacements += 1;
      replaceFolder(s, second);
    });
    const result = await s.sweep(['--sweep'], { run });
    assert.equal(replacements, 1, result.report);
    assert.ok(existsSync(join(runFolder, 'left-behind.txt')), result.report);
    assert.deepEqual(worktreeRemovals(s), [], result.report);
    assert.ok(existsSync(s.worktree) && existsSync(join(second, 'kept.txt')), result.report);
    assert.deepEqual([s.state.branch, s.state.jobs[24].tip], [true, HEAD], result.report);
    const cause = `${second} was replaced since it was recorded`;
    assert.deepEqual(cardBlock(result.out, 23), [`retained run folder ${runFolder}: ${cause}`,
      `retained worktree ${s.worktree}: its run folder ${runFolder} is retained`,
      'retained branch job/23: its worktree is retained', 'closeout-cleanup: 0 removed, 3 retained'], result.report);
    assert.deepEqual(sweepItems(result.out), [
      `sweep #23 merged-pr: held: ${s.worktree}: ${cause}; clears when the next sweep records the current folder`,
      `sweep #24 unknown: held: ${second}: ${cause}; clears when the next sweep records the current folder`,
    ], result.report);
    assert.equal(result.exitCode, 4, result.report);
    assert.deepEqual(s.unexpected, []);
  });
  // Oracle of the next three rows: the plan's claim R5.2. Each folder is replaced at its own card's first read, before any
  // removal in its repository.
  for (const own of [false, true]) {
    await t.test(`${own ? "the home's own" : "one project's"} job folder is replaced and the other repositories are still swept`, async (t) => {
      const s = processScenario(t);
      const [alpha, beta] = homeClones(s, ['alpha', 'beta']);
      derivedProof(s);
      const [first, other] = [finishedJob(s, alpha, 5), finishedJob(s, beta, 7)];
      const [card, folder] = own ? ['23', s.worktree] : ['5', first];
      let replacements = 0;
      const run = runAfter({ ...s, run: s.command }, (name, args) => {
        if (name !== 'gh' || args.slice(0, 3).join(' ') !== `issue view ${card}` || replacements) return;
        replacements += 1;
        replaceFolder(s, folder);
      });
      const result = await s.sweep(['--sweep'], { run });
      assert.equal(replacements, 1, result.report);
      assert.ok(existsSync(join(folder, 'kept.txt')), result.report);
      assert.equal(existsSync(other), false, result.report);
      assert.deepEqual(beta.tips, {}, result.report);
      assert.equal(existsSync(own ? first : s.worktree), false, result.report);
      assert.deepEqual(own ? s.state.branch : alpha.tips, own ? true : { 5: OWN_TIP }, result.report);
      assert.deepEqual(sweepItems(result.out), [
        own ? `sweep #23 unknown: held: ${s.worktree}: ${s.worktree} was replaced since it was recorded; clears when the next sweep records the current folder`
          : `sweep #23 merged-pr: removed: ${s.worktree}: merged pull request ${PR_URL}`,
        ...(own ? [`sweep #5 nothing-own: removed: ${first}: ${NOTHING_OWN}`] : []),
        `sweep #7 nothing-own: removed: ${other}: ${NOTHING_OWN}`,
      ], result.report);
      assert.deepEqual(notSwept(result.out), own ? []
        : [`cleanup sweep: project alpha at ${alpha.root}: not swept: ${first} was replaced since it was recorded; clears when the next sweep records the current folder`], result.report);
      assert.equal(result.exitCode, 4, result.report);
      assert.deepEqual(s.unexpected, []);
    });
  }
  await t.test("a job's folder is replaced in an ordinary repository with Herdr off", async (t) => {
    const s = processScenario(t);
    derivedProof(s);
    const second = secondOrdinaryJob(s);
    let replacements = 0;
    const run = runAfter({ ...s, run: s.command }, (name, args) => {
      if (name !== 'gh' || args.slice(0, 3).join(' ') !== 'issue view 23' || replacements) return;
      replacements += 1;
      replaceFolder(s, s.worktree);
    });
    const result = await s.sweep(['--sweep'], { run });
    assert.equal(replacements, 1, result.report);
    assert.deepEqual(worktreeRemovals(s), [], result.report);
    assert.ok(existsSync(join(s.worktree, 'kept.txt')) && existsSync(join(second, 'work.txt')), result.report);
    assert.deepEqual([s.state.branch, s.state.jobs[24].tip], [true, HEAD], result.report);
    assert.deepEqual(sweepItems(result.out), [
      `sweep #23 unknown: held: ${s.worktree}: ${s.worktree} was replaced since it was recorded; clears when the next sweep records the current folder`,
      `sweep #24 unknown: held: ${second}: ${s.worktree} was replaced since it was recorded; clears when the next sweep records the current folder`,
    ], result.report);
    assert.equal(result.exitCode, 4, result.report);
    assert.deepEqual(s.unexpected, []);
  });
  // A temporary worktree of card 23, its commit in main, which the sweep reaches after the job worktree's removal.
  const finishedTemporaryWorktree = (/** @type {ProcessScenario} */ s) => {
    homeClones(s, []);
    s.state.commits = { [TEMP_HEAD]: { inMain: reply(0) } };
    return temporaryWorktree(s, ['workflow-23-proof.Xy']);
  };
  // Oracle: the plan's claim R5.4 of card #514. The HEAD read just before the swap comes after every other shared check.
  for (const temporary of [false, true]) {
    await t.test(`another job's folder is replaced during the mount table read just before a ${temporary ? 'temporary ' : ''}worktree's removal`, async (t) => {
      const s = processScenario(t);
      derivedProof(s);
      const second = secondOrdinaryJob(s);
      const target = temporary ? finishedTemporaryWorktree(s) : s.worktree;
      /** @type {string[] | undefined} */
      let before;
      const run = runAfter({ ...s, run: s.command }, (name, args) => {
        if (name !== 'cat' || args[0] !== '/proc/self/mountinfo' || before || (temporary && existsSync(s.worktree))) return;
        before = s.calls.at(-1);
        replaceFolder(s, second);
      });
      const result = await s.sweep(['--sweep'], { run });
      assert.deepEqual(before, ['git', '-C', target, 'rev-parse', 'HEAD'], result.report);
      assert.deepEqual(worktreeRemovals(s).map((call) => call.at(-1)), temporary ? [s.worktree] : [], result.report);
      assert.ok(existsSync(target) && existsSync(join(second, 'kept.txt')), result.report);
      assert.deepEqual([s.state.branch, s.state.jobs[24].tip], [true, HEAD], result.report);
      assert.deepEqual(sweepItems(result.out), [
        `sweep #23 merged-pr: held: ${target}: ${second} was replaced since it was recorded; clears when the next sweep records the current folder`,
        `sweep #24 unknown: held: ${second}: ${second} was replaced since it was recorded; clears when the next sweep records the current folder`,
      ], result.report);
      assert.equal(result.exitCode, 4, result.report);
      assert.deepEqual(s.unexpected, []);
    });
  }
  // The plan's claim R6.1 of card #514 is the oracle of each row from here to the background signals that names no other. The control sweep finds the last Docker read before the stop.
  for (const temporary of [false, true]) {
    await t.test(`another job's folder is replaced during the last Docker read before the stop of a ${temporary ? 'temporary ' : ''}worktree's container`, async (t) => { // existing behaviour
      const sweep = async (/** @type {number} */ swapAt) => {
        const s = processScenario(t);
        derivedProof(s);
        const second = secondOrdinaryJob(s);
        const target = temporary ? finishedTemporaryWorktree(s) : s.worktree;
        const docker = present(s.state.docker);
        docker.containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(target)] })];
        let reads = 0;
        let readsAtStop = 0;
        const run = runAfter({ ...s, run: s.command }, (name, args) => {
          if (name === 'docker' && args.includes('stop')) readsAtStop = reads;
          else if (name === 'docker' || name in PROOF_VECTORS) {
            reads += 1;
            if (reads === swapAt) replaceFolder(s, second);
          }
        });
        const result = await s.sweep(['--sweep'], { run });
        return { s, second, target, docker, readsAtStop, result };
      };
      const control = await sweep(0);
      assert.ok(control.readsAtStop > 0, control.result.report);
      assert.equal(control.result.exitCode, 0, control.result.report);
      const { s, second, target, docker, result } = await sweep(control.readsAtStop);
      assert.ok(existsSync(join(second, 'kept.txt')), result.report);
      assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], [], result.report);
      assert.deepEqual(docker.containers.map(({ Id, State }) => [Id, State.Running]), [[ID_A, true]], result.report);
      assert.ok(existsSync(target), result.report);
      assert.deepEqual(worktreeRemovals(s).map((call) => call.at(-1)), temporary ? [s.worktree] : [], result.report);
      assert.deepEqual([s.state.branch, s.state.jobs[24].tip], [true, HEAD], result.report);
      assert.deepEqual(sweepItems(result.out), [
        `sweep #23 merged-pr: held: ${target}: ${second} was replaced since it was recorded; clears when the next sweep records the current folder`,
        `sweep #24 unknown: held: ${second}: ${second} was replaced since it was recorded; clears when the next sweep records the current folder`,
      ], result.report);
      assert.equal(result.exitCode, 4, result.report);
      assert.deepEqual(s.unexpected, []);
    });
  }
  // The forced deletion's row is existing behaviour: its branch proof still follows that read.
  for (const [name, tipRead, occurrence, attempted] of /** @type {Array<[string, string, number, string[]]>} */ ([
    ['its deletion', 'rev-parse --verify --quiet refs/heads/job/23', 1, []],
    ['its forced deletion', 'rev-parse --verify refs/heads/job/23', 2, ['branch -d job/23']],
  ])) {
    await t.test(`another job's folder is replaced during a branch's last tip read before ${name}`, async (t) => {
      const s = processScenario(t);
      derivedProof(s);
      const second = secondOrdinaryJob(s);
      let reads = 0;
      const run = runAfter({ ...s, run: s.command }, (command, args) => {
        if (command !== 'git' || args.join(' ') !== tipRead || existsSync(s.worktree)) return;
        reads += 1;
        if (reads === occurrence) replaceFolder(s, second);
      });
      const result = await s.sweep(['--sweep'], { run });
      assert.equal(reads, occurrence, result.report);
      const deletions = s.calls.map((call) => call.slice(1).join(' ')).filter((call) => /(?:^| )branch -[dD] /.test(call));
      assert.deepEqual(deletions, attempted, result.report);
      assert.deepEqual([s.state.branch, s.state.jobs[24].tip], [true, HEAD], result.report);
      assert.ok(existsSync(join(second, 'kept.txt')), result.report);
      const cause = `${second} was replaced since it was recorded`;
      assert.deepEqual(cardBlock(result.out, 23),
        [`removed worktree ${s.worktree}`, `retained branch job/23: ${cause}`, 'closeout-cleanup: 1 removed, 1 retained'], result.report);
      assert.deepEqual(sweepItems(result.out), [
        `sweep #23 merged-pr: held: ${s.worktree}: ${cause}; clears when the next sweep records the current folder`,
        `sweep #24 unknown: held: ${second}: ${cause}; clears when the next sweep records the current folder`,
      ], result.report);
      assert.equal(result.exitCode, 4, result.report);
      assert.deepEqual(s.unexpected, []);
    });
  }
  const signal = () => ({ command }) => command === 'signal';
  const signals = (/** @type {CleanupGateFixture} */ f) => f.effects().filter(({ command }) => command === 'signal').map(({ args }) => args);
  await t.test("a checkout appears in a worktree's ignored folder during the last repository check before its removal", async (t) => {
    const nested = (/** @type {CleanupGateFixture} */ f) => join(f.worktree, 'node_modules', 'nested', '.git');
    const { f, result } = await changeAtLastOriginRead(t, { backgroundWatch: false }, () => {},
      (f) => ({ effect, args }) => effect === true && args.includes('remove') && args.at(-1) === f.worktree,
      (f) => ({ path: nested(f), text: 'gitdir: elsewhere\n' }));
    assert.equal(readPresent(nested(f)), 'gitdir: elsewhere\n', result.report);
    assert.deepEqual(f.targets(), f.original, result.report);
    assert.deepEqual(f.effects(), [], result.report);
    assert.deepEqual(cardBlock(result.stdout.split('\n'), 23), [`retained worktree ${f.worktree}: ${CHECKOUT_INSIDE}`,
      'retained branch job/23: its worktree is retained', 'closeout-cleanup: 0 removed, 2 retained'], result.report);
    assert.equal(result.status, 4, result.report);
  });
  // Oracle of the next two rows: the plan's claim R6.4.
  for (const temporary of [false, true]) {
    await t.test(`a process starts using a ${temporary ? 'temporary ' : ''}worktree during the last repository check before its removal`, async (t) => {
      const target = (/** @type {CleanupGateFixture} */ f) => temporary ? present(f.temporary) : f.worktree;
      const { f, result } = await changeAtLastOriginRead(t, { extra: temporary, backgroundWatch: false }, () => {},
        (f) => ({ effect, args }) => effect === true && args.includes('remove') && args.at(-1) === target(f),
        (f) => ({ path: join(f.bin, 'lsof'), text: usedFolderLsof(target(f)) }));
      const after = f.targets();
      assert.deepEqual(temporary ? after.temporary : after, temporary ? f.original.temporary : f.original, result.report);
      const block = cardBlock(result.stdout.split('\n'), 23);
      assert.ok(block.includes(`retained ${temporary ? 'temporary ' : ''}worktree ${target(f)}: pid 4242 (bash) uses it`), result.report);
      assert.equal(result.status, 4, result.report);
    });
  }
  const carrierEnviron = (/** @type {CleanupGateFixture} */ f) => join(f.root, 'proc', '4107', 'environ');
  const carriedRunFolder = (/** @type {CleanupGateFixture} */ f) => join(f.root, 'tmp', `${runFolderPrefix(realpathSync.native(f.worktree))}a1b2c3`);
  const carry = (/** @type {CleanupGateFixture} */ f) => {
    placeFile(join(carriedRunFolder(f), 'left-behind.txt'));
    mkdirSync(dirname(carrierEnviron(f)), { recursive: true });
    writeFileSync(carrierEnviron(f), `TMPDIR=${carriedRunFolder(f)}\0`);
  };
  await t.test("a run folder's carrier stops carrying it during the last repository check before its signal", async (t) => {
    const { f, result } = await changeAtLastOriginRead(t, { backgroundWatch: false }, carry, signal,
      (f) => ({ path: carrierEnviron(f), text: 'TMPDIR=/elsewhere\0' }));
    assert.deepEqual(signals(f), [], result.report);
    assert.equal(readPresent(carrierEnviron(f)), 'TMPDIR=/elsewhere\0', result.report);
    assert.deepEqual(result.stdout.split('\n').filter((line) => line.includes('4107')), [], result.report);
    assert.equal(result.status, 0, result.report);
  });
  // Oracle: the plan's claim R6.5 for the unreadable list, and R6.1 for the replaced folder, which is existing behaviour. Each
  // refuses the signal just before it is sent; the process table is readable again at the first wait.
  for (const unreadable of [true, false]) {
    await t.test(unreadable ? "a run folder's carriers cannot be read again just before its first signal"
      : "another job's folder is replaced during the last carrier read before a run folder's first signal", async (t) => {
      const { f, result } = unreadable
        ? await changeAtLastOriginRead(t, { neighbour: true, backgroundWatch: false }, carry, signal, (f) => ({ path: join(f.root, 'proc'), away: true }))
        : await changeAtLastRead(t, 'fixture-environ-read', { neighbour: true, backgroundWatch: false }, carry, signal, (f, environRead) => ({ environRead }));
      assert.deepEqual(signals(f), [], result.report);
      assert.equal(f.journal().filter(({ command }) => command === 'fixture-moved-back').length, unreadable ? 1 : 0, result.report);
      assert.ok(existsSync(carrierEnviron(f)) && existsSync(join(carriedRunFolder(f), 'left-behind.txt')), result.report);
      assert.deepEqual(f.targets(), f.original, result.report);
      const neighbour = join(f.root, 'job-24');
      const replaced = `${neighbour} was replaced since it was recorded`;
      const lines = result.stdout.split('\n');
      assert.deepEqual(cardBlock(lines, 23), [
        `retained run folder ${carriedRunFolder(f)}: ${unreadable ? 'the processes carrying it could not be read again' : replaced}`,
        `retained worktree ${f.worktree}: its run folder ${carriedRunFolder(f)} is retained`,
        'retained branch job/23: its worktree is retained', 'closeout-cleanup: 0 removed, 3 retained'], result.report);
      assert.deepEqual(sweepItems(lines), unreadable ? [
        `sweep #23 nothing-own: held: ${f.worktree}: 3 target(s) retained`,
        `sweep #24 nothing-own: removed: ${neighbour}: ${NOTHING_OWN}`,
      ] : [
        `sweep #23 nothing-own: held: ${f.worktree}: ${replaced}; clears when the next sweep records the current folder`,
        `sweep #24 unknown: held: ${neighbour}: ${replaced}; clears when the next sweep records the current folder`,
      ], result.report);
      assert.equal(result.status, 4, result.report);
    });
  }
  await t.test('a background process of a job with no witness leaves its worktree during the last repository check before its signal', async (t) => {
    const cwd = (/** @type {CleanupGateFixture} */ f) => join(f.root, 'proc', '4124', 'cwd');
    const { f, result } = await changeAtLastOriginRead(t, { neighbour: true, backgroundWatch: false, holds: [[4124, 24]] }, () => {},
      signal, (f) => ({ path: cwd(f), link: f.root }));
    assert.deepEqual(signals(f), [], result.report);
    assert.equal(realpathSync(cwd(f)), f.root, result.report);
    assert.deepEqual(backgroundLines(result.stdout.split('\n')), [], result.report);
    assert.equal(result.status, 0, result.report);
  });
  await t.test("another job's folder is replaced during the process table read just before a witnessed job's background signal", async (t) => {
    const { f, result } = await changeAtLastRead(t, 'fixture-table-read', { neighbour: true, backgroundWatch: false, holds: [[4123, 23]] }, () => {},
      signal, (f, tableRead) => ({ tableRead }));
    const neighbour = join(f.root, 'job-24');
    assert.deepEqual(signals(f), [], result.report);
    assert.deepEqual(f.effects(), [], result.report);
    assert.deepEqual(f.targets(), f.original, result.report);
    assert.equal(readPresent(join(neighbour, 'replacement.txt')), 'kept', result.report);
    const lines = result.stdout.split('\n');
    assert.deepEqual(backgroundLines(lines), [], result.report);
    assert.deepEqual(sweepItems(lines), [
      `sweep #23 unknown: held: ${f.worktree}: ${neighbour} was replaced since it was recorded; clears when the next sweep records the current folder`,
      `sweep #24 unknown: held: ${neighbour}: ${neighbour} was replaced since it was recorded; clears when the next sweep records the current folder`,
    ], result.report);
    assert.equal(result.status, 4, result.report);
  });
  // Oracle: the plan's claims R3.1 and, for the lines, R5.1. The job is an ordinary one with no Herdr proof.
  await t.test('the job worktree of a job with no Herdr proof is replaced during the Docker inventory', async (t) => {
    const s = processScenario(t);
    derivedProof(s);
    const docker = present(s.state.docker);
    docker.containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(s.worktree)] })];
    let replacements = 0;
    s.state.onDocker = ([verb]) => {
      if (verb !== 'container' || replacements) return;
      replacements += 1;
      renameSync(s.worktree, join(s.root, 'aside-job'));
      mkdirSync(s.worktree);
      placeFile(join(s.worktree, 'kept.txt'));
    };
    const result = await s.sweep();
    assert.equal(replacements, 1, result.report);
    assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], [], result.report);
    assert.deepEqual(docker.containers.map(({ Id, State }) => [Id, State.Running]), [[ID_A, true]], result.report);
    assert.ok(existsSync(join(s.worktree, 'kept.txt')), result.report);
    assert.deepEqual(worktreeRemovals(s), [], result.report);
    assert.ok(cardBlock(result.out, 23).includes(`retained worktree ${s.worktree}: ${s.worktree} was replaced since it was recorded`), result.report);
    assert.deepEqual(sweepItems(result.out).filter((line) => line.startsWith('sweep #23 ')),
      [`sweep #23 merged-pr: held: ${s.worktree}: ${s.worktree} was replaced since it was recorded; clears when the next sweep records the current folder`], result.report);
    assert.equal(result.exitCode, 4, result.report);
    assert.deepEqual(s.unexpected, []);
  });
  // The temporary worktree is replaced once `docker stop` has succeeded. Only the lines, R5.1's and R5.3's, are new behaviour.
  await t.test('a temporary worktree is replaced after the stop', async (t) => {
    const s = processScenario(t);
    homeClones(s, []);
    derivedProof(s);
    s.state.commits = { [TEMP_HEAD]: { inMain: reply(0) } };
    const worktree = temporaryWorktree(s, ['workflow-23-proof.Xy']);
    const original = cleanupIdentity(worktree);
    const docker = present(s.state.docker);
    docker.containers = [containerRecord(ID_A, { running: true, mounts: [bindMount(worktree)] })];
    let replacements = 0;
    const run = (/** @type {string} */ command, /** @type {string[]} */ args, options = {}) => {
      const result = s.command(command, args, options);
      if (parse(command).name === 'docker' && args.includes('stop') && 'status' in result && result.status === 0) {
        replacements += 1;
        renameSync(worktree, join(s.root, 'aside-proof'));
        mkdirSync(worktree);
        placeFile(join(worktree, 'kept.txt'));
      }
      return result;
    };
    const result = await s.sweep(['--sweep'], { run });
    assert.equal(replacements, 1, result.report);
    assert.deepEqual([...dockerCalls(s, 'stop'), ...dockerCalls(s, 'rm')], [['docker', 'stop', ID_A]], result.report);
    assert.deepEqual(docker.containers.map(({ Id }) => Id), [ID_A], result.report);
    const block = cardBlock(result.out, 23);
    for (const line of [
      `retained container aaaaaaaaaaaa: ${worktree} was replaced since it was recorded`,
      `retained temporary worktree ${worktree}: ${worktree} was replaced since it was recorded`,
    ]) assert.equal(block.filter((entry) => entry === line).length, 1, `${line}\n${result.report}`);
    assert.notDeepEqual(cleanupIdentity(worktree), original, result.report);
    assert.ok(existsSync(join(worktree, 'kept.txt')), result.report);
    assert.deepEqual(worktreeRemovals(s).filter((call) => call.at(-1) === worktree), [], result.report);
    assert.deepEqual(sweepItems(result.out).filter((line) => line.startsWith('sweep #23 ')),
      [`sweep #23 merged-pr: held: ${worktree}: ${worktree} was replaced since it was recorded; clears when the next sweep records the current folder`], result.report);
    assert.equal(result.exitCode, 4, result.report);
    assert.deepEqual(s.unexpected, []);
  });
  // Oracle: the plan's claim R4.2b, which R5.1 keeps. existing behaviour. The first `ss` after the worktree's index read is the last Docker endpoint proof, made
  // after the last recheck; the HEAD read that follows it shows that recheck had passed.
  for (const [name, kind, place] of /** @type {Array<[string, string, (s: ProcessScenario) => string]>} */ ([
    ['a temporary worktree is replaced during the Docker read just before its removal', 'temporary worktree',
      (s) => temporaryWorktree(s, ['workflow-23-proof.Xy'])],
    ["the job's own worktree in the temporary folder is replaced during the Docker read just before its removal", 'worktree', (s) => {
      s.state.records.pop();
      return temporaryWorktree(s, ['workflow-23-own.Xy'], { head: HEAD, branch: 'refs/heads/job/23' });
    }],
  ])) {
    await t.test(name, async (t) => {
      const s = processScenario(t);
      homeClones(s, []);
      derivedProof(s);
      s.state.commits = { [TEMP_HEAD]: { inMain: reply(0) } };
      const worktree = place(s);
      const reads = (/** @type {string} */ command, from = 0) => s.calls.slice(from).some((call) => call.join(' ') === `git -C ${worktree} ${command}`);
      let replacedAt = -1;
      const run = (/** @type {string} */ command, /** @type {string[]} */ args, options = {}) => {
        if (parse(command).name === 'ss' && replacedAt < 0 && reads('ls-files -v -z')) {
          replacedAt = s.calls.length;
          renameSync(worktree, join(s.root, 'aside-proof'));
          placeFile(join(worktree, 'kept.txt'));
        }
        return s.command(command, args, options);
      };
      const result = await s.sweep(['--sweep'], { run });
      assert.ok(replacedAt >= 0, result.report);
      assert.ok(reads('rev-parse HEAD', replacedAt), result.report);
      assert.ok(cardBlock(result.out, 23).includes(`retained ${kind} ${worktree}: it was replaced since it was recorded`), result.report);
      assert.ok(existsSync(join(worktree, 'kept.txt')), result.report);
      assert.deepEqual(worktreeRemovals(s).filter((call) => call.at(-1) === worktree), [], result.report);
      assert.equal(result.exitCode, 4, result.report);
      assert.deepEqual(s.unexpected, []);
      assert.deepEqual(sweepItems(result.out).filter((line) => line.startsWith('sweep #23 ')),
        [`sweep #23 merged-pr: held: ${worktree}: it was replaced since it was recorded; clears when the next sweep records the current folder`], result.report);
    });
  }
});

// Oracle: the plan's claims R1.4 and R3.2, written here as literal lines. Recurring cost: in process, and two command runs.
test('ANTI-REGRESSION: 514 sweep: every held card line names what clears it', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  for (const [name, configure, expected] of /** @type {Array<[string, (s: ProcessScenario) => void, string]>} */ ([
    ['missing receipts', (s) => { s.state.prs = [listedPr({ body: '## Verification\n\nChecks ran.\n' })]; },
      'sweep #23 merged-pr: held: WORKTREE: no test receipts in the published record; clears when its published record carries the test receipts'],
    // The job is classed before the sweep's first process table read and rechecked after it.
    ['changed since read', (s) => { s.state.onTable = () => { s.state.head = () => AFTER; }; },
      'sweep #23 merged-pr: held: WORKTREE: changed since the sweep read it; clears when the sweep can complete the job recheck'],
    ['an unreadable card', (s) => { s.state.issue = reply(1, '', 'HTTP 502: Bad Gateway\n'); },
      'sweep #23 unknown: held: WORKTREE: its card could not be read; clears when the sweep can complete the cleanup check'],
  ])) {
    await t.test(name, async (t) => {
      const s = processScenario(t);
      derivedProof(s);
      configure(s);
      const result = await s.sweep();
      const lines = sweepItems(result.out);
      assert.deepEqual(lines, [expected.replace('WORKTREE', s.worktree)], result.report);
      assert.equal(lines[0].split('; clears when ').length, 2, result.report);
      assertWorktreeNotRemoved(s);
      assert.equal(result.exitCode, 4, result.report);
      assert.deepEqual(s.unexpected, []);
    });
  }
  // The checkpoint changes once Git has removed the temporary worktree, after the check that follows the job worktree's
  // removal, so the first proof to fail is the branch's own.
  for (const cls of ['merged-pr', 'nothing-own']) {
    await t.test(`a branch proof that fails after the worktree's removal, ${cls}`, CLEANUP_GATE_LINUX, async (t) => {
      const f = cleanupGateFixture(t, { extra: true, backgroundWatch: false });
      if (cls === 'merged-pr') f.pulls([listedPr({ headRefOid: f.head, mergeCommit: { oid: f.temporaryHead } })]);
      const result = await f.start(['--sweep'], { changeProofOnTemporaryRemoval: true }).result;
      assert.equal(f.journal().filter(({ command }) => command === 'fixture-proof-changed').length, 1, result.report);
      const lines = result.stdout.split('\n');
      assert.ok(cardBlock(lines, 23).includes(`removed worktree ${f.worktree}`), result.report);
      assert.ok(cardBlock(lines, 23).includes('retained branch job/23: card-23.json changed after it was checked'), result.report);
      assert.equal(f.targets().tip, f.tip, result.report);
      const held = lines.filter((line) => line.startsWith('sweep #23 '));
      assert.deepEqual(held, [`sweep #23 ${cls}: held: ${f.worktree}: card-23.json changed after it was checked; clears when the sweep can complete the original cleanup proof check`], result.report);
      assert.equal(held[0].split('; clears when ').length, 2, result.report);
      assert.equal(result.status, 4, result.report);
    });
  }
});

test('ANTI-REGRESSION: missing Herdr witness preserves read-only cleanup classification', CLEANUP_GATE_LINUX, async (t) => { // new behaviour
  for (const open of [true, false]) {
    await t.test(open ? 'open card stays untouched' : 'closed unmerged card reports one keep-or-drop decision', async (t) => {
      const f = cleanupGateFixture(t, { backgroundWatch: false });
      rmSync(f.witnessPath);
      if (open) {
        writeFileSync(join(f.bin, 'gh-card.json'), JSON.stringify({ state: 'OPEN', stateReason: null }));
      } else {
        const commit = f.git(['-C', f.worktree, '-c', 'commit.gpgsign=false', 'commit', '--allow-empty', '-q', '-m', 'unpublished fixture commit']);
        assert.equal(commit.status, 0, commit.stderr);
      }
      const before = f.targets();
      if (!open) assert.equal(f.git(['-C', f.repository, 'merge-base', '--is-ancestor', before.tip, 'origin/main']).status, 1);
      const background = f.background();
      const result = await f.start(['--sweep']).result;
      assert.deepEqual(f.targets(), before, result.report);
      assert.deepEqual(f.background(), background, result.report);
      assert.deepEqual(f.effects(), [], result.report);
      assert.deepEqual(f.writes(), [], result.report);
      assert.equal(readPresent(f.checkpoint), null, result.report);
      assert.equal(readPresent(f.witnessPath), null, result.report);
      const lines = result.stdout.split('\n').filter((line) => line.startsWith('sweep #23 '));
      const expected = open
        ? `sweep #23 open: untouched: ${f.worktree}: its card is open`
        : `sweep #23 unmerged: held: branch job/23 at ${before.tip} and worktree ${f.worktree} at ${before.tip}; `
          + `keep: git -C ${f.worktree} branch -m job/23 kept/23 | drop: git -C ${f.repository} worktree remove ${f.worktree} && git -C ${f.repository} branch -D job/23`;
      assert.deepEqual(lines, [expected], result.report);
      assert.equal(result.status, open ? 0 : 4, result.report);
    });
  }
});

test('ANTI-REGRESSION: cleanup refreshes delivery and physical targets after waiting for the lock', CLEANUP_GATE_LINUX, async (t) => { // new behaviour
  for (const physical of [false, true]) {
    await t.test(physical ? 'same-path and same-HEAD Git checkout replacement' : 'authoritative issue response changes to open', async (t) => {
      const f = cleanupGateFixture(t, { extra: true });
      const background = f.background();
      const release = await cleanupLockHolder(f.lock, f.options);
      const running = f.start(['--sweep'], { barrier: true });
      const opened = JSON.stringify({ state: 'OPEN', stateReason: null });
      let before = f.original;
      let waited;
      try {
        waited = await running.waited;
        if (waited) {
          if (physical) before = f.recreate();
          else writeFileSync(join(f.bin, 'gh-card.json'), opened);
        }
      } finally {
        await release();
      }
      const result = await running.result;
      assert.deepEqual(f.effects().map(({ command, args }) => [command, args]), [], `cleanup acted before fresh authority\n${result.report}`);
      assert.equal(waited, true, `cleanup did not reach real cleanup.lock contention\n${result.report}`);
      assert.deepEqual(f.targets(), before, result.report);
      assert.deepEqual(f.background(), background, result.report);
      assert.deepEqual(f.writes(), []);
      assert.equal(readPresent(f.checkpoint), null);
      assert.equal(readPresent(f.witnessPath), f.witnessBytes);
      if (physical) {
        assert.equal(result.status, 4, result.report);
        assert.match(result.report, /sweep #23 .*?(?:identity|changed|replaced|witness)/i);
      } else {
        const journal = f.journal();
        const busy = journal.findIndex(({ command }) => command === 'lock-busy');
        const fresh = journal.findIndex(({ command, response }) => command === 'gh' && response === opened);
        assert.ok(busy >= 0 && fresh > busy, JSON.stringify(journal));
        assert.match(result.report, /sweep #23 open: untouched/);
      }
    });
  }
});

test('ANTI-REGRESSION: cleanup refreshes background authority after relisting before forwarding hook deletion', CLEANUP_GATE_LINUX, async (t) => {
  for (const reopen of [true, false]) {
    await t.test(reopen ? 'a reopened card keeps the original hook and its record' : 'a still-delivered card permits its recorded hook deletion', async (t) => {
      const f = cleanupGateFixture(t);
      const result = await f.start(['--sweep'], { reopenOnHookRead: reopen ? 2 : 0 }).result;
      const journal = f.journal();
      const hookReads = journal.filter(({ command, args }) => command === 'gh' && args.join(' ') === `api ${HOOK_LIST}`);
      const effects = f.effects();
      assert.deepEqual(effects.filter(({ command }) => command === 'signal').map(({ args }) => args),
        [[4101, 'SIGTERM'], [4102, 'SIGTERM']], result.report);
      assert.ok(hookReads.length >= 2, result.report);
      assert.deepEqual(hookReads.slice(0, 2).map(({ response, reopened }) => [JSON.parse(response), reopened]),
        [[forwardingHooks(), false], [forwardingHooks(), reopen]], result.report);
      assert.ok(journal.indexOf(hookReads[0]) > journal.findLastIndex(({ command }) => command === 'signal'));
      const deletes = effects.filter(({ command }) => command === 'gh').map(({ args }) => args);
      if (reopen) {
        const changed = hookReads[1];
        assert.equal(changed.checkpoint, effects[0].checkpoint);
        assert.ok(changed.checkpoint);
        assert.equal(readPresent(f.checkpoint), changed.checkpoint);
        assert.equal(readPresent(f.witnessPath), f.witnessBytes);
        assert.equal(changed.lock, 'busy');
        assert.ok(journal.slice(journal.indexOf(changed) + 1).some(({ command, args, response }) =>
          command === 'gh' && args[0] === 'issue' && args[2] === '23' && JSON.parse(response).state === 'OPEN'));
        assert.equal(result.status, 4, result.report);
        assert.match(result.report, /sweep #23 .*held: .*delivery proof/i);
        assert.deepEqual(f.targets(), f.original, result.report);
        assert.deepEqual(effects.filter(({ command }) => command === 'git'), [], result.report);
        assert.deepEqual(f.writes(), [], result.report);
        assert.deepEqual(deletes, [], 'reopened delivery permits no forwarding hook DELETE');
        assert.deepEqual(f.background(), { watch: WATCH_RECORD, hooks: JSON.stringify(forwardingHooks()), processes: [false, false] });
      } else {
        assert.equal(result.status, 0, result.report);
        assert.deepEqual(deletes, [['api', ...HOOK_DELETE.split(' ')]], result.report);
        assert.deepEqual(f.background(), { watch: null, hooks: '[[]]', processes: [false, false] });
        assert.equal(f.targets().checkout, null, result.report);
      }
    });
  }
  await t.test('the watch record is replaced during the closed issue read after the second hook list', async (t) => {
    const f = cleanupGateFixture(t);
    const result = await f.start(['--sweep'], { replaceWatchOn: 'delivery' }).result;
    const journal = f.journal();
    const lists = journal.filter(({ command, args }) => command === 'gh' && args.join(' ') === `api ${HOOK_LIST}`);
    const issue = journal.find(({ watchChange }) => watchChange);
    assert.deepEqual(lists.slice(0, 2).map(({ response }) => JSON.parse(response)), [forwardingHooks(), forwardingHooks()], result.report);
    assert.ok(journal.indexOf(issue) > journal.indexOf(lists[1]), JSON.stringify(journal));
    assert.deepEqual(issue.args.slice(0, 3), ['issue', 'view', '23'], result.report);
    assert.deepEqual(JSON.parse(issue.response), { state: 'CLOSED', stateReason: 'COMPLETED' }, result.report);
    assert.deepEqual(issue.watchChange, { before: WATCH_RECORD, after: REPLACEMENT_WATCH_RECORD }, result.report);
    assert.deepEqual(f.effects().map(({ command, args }) => [command, args]), [
      ['signal', [4101, 'SIGTERM']], ['signal', [4102, 'SIGTERM']],
    ], `the replacement permits neither forwarding hook DELETE nor local removal\n${result.report}`);
    assert.equal(result.status, 4, result.report);
    assert.deepEqual(f.background(), { watch: REPLACEMENT_WATCH_RECORD, hooks: JSON.stringify(forwardingHooks()), processes: [false, false] });
    assert.deepEqual(f.targets(), f.original, result.report);
  });
});

// This refresh already exists at the reviewed head. Its own convergence mutation must remove only the local gate.
test('ANTI-REGRESSION: cleanup refreshes background authority before removing local targets', CLEANUP_GATE_LINUX, async (t) => {
  const f = cleanupGateFixture(t, { extra: true });
  f.setHooks([[]]);
  const result = await f.start(['--sweep'], { reopenOnHookRead: 1 }).result;
  const journal = f.journal();
  const read = journal.findIndex(({ command, args }) => command === 'gh' && args.join(' ') === `api ${HOOK_LIST}`);
  assert.ok(read > journal.findLastIndex(({ command }) => command === 'signal'), result.report);
  const { reopened, response, checkpoint, lock } = journal[read];
  assert.equal(reopened, true);
  assert.deepEqual(JSON.parse(response), [[]]);
  assert.ok(checkpoint);
  assert.equal(lock, 'busy');
  assert.ok(journal.slice(read + 1).some(({ command, args, response }) =>
    command === 'gh' && args[0] === 'issue' && args[2] === '23' && JSON.parse(response).state === 'OPEN'));
  assert.equal(result.status, 4, result.report);
  assert.match(result.report, /sweep #23 .*held: .*delivery proof/i);
  assert.deepEqual(f.effects().map(({ command, args }) => [command, args]), [
    ['signal', [4101, 'SIGTERM']], ['signal', [4102, 'SIGTERM']],
  ], 'authorized recovery ended the processes but attempted neither a hook DELETE nor local removal');
  assert.deepEqual(f.targets(), f.original, result.report);
  assert.deepEqual(f.writes(), [], result.report);
  assert.equal(readPresent(f.checkpoint), checkpoint);
  assert.equal(readPresent(f.witnessPath), f.witnessBytes);
  assert.deepEqual(f.background(), { watch: null, hooks: '[[]]', processes: [false, false] });
});

test("ANTI-REGRESSION: sweep: a merged job's leftover webhook forward and its repository hook are gone after the sweep, and its worktree with them", { skip: SKIP_POSIX }, async (t) => { // new behaviour
  const s = processScenario(t);
  derivedProof(s);
  s.record();
  s.state.hooks = forwardingHooks();
  // The watch itself has ended; its launcher and forwarder still run from the job worktree and hold it open.
  s.run(LAUNCHER_ROW, s.worktree);
  s.run(FORWARDER_ROW, s.worktree);
  present(s.state.lsof).open = [{ pid: 4101, command: 'gh', name: s.worktree }, { pid: 4102, command: 'gh-webhook', name: s.worktree }];
  const result = await s.sweep();
  assert.deepEqual(s.sortedKills(), [[4101, 'SIGTERM'], [4102, 'SIGTERM']], result.report);
  assert.deepEqual(backgroundLines(result.out).sort(), [
    'sweep process pid 4101 (launcher) of #23: ended',
    'sweep process pid 4102 (forwarder) of #23: ended',
    'sweep watch record of example/workflow: cleared, its forwarding webhook removed',
  ], result.report);
  assert.deepEqual(s.deletes(), [HOOK_DELETE], result.report);
  assert.deepEqual(s.state.hooks, [[]]);
  assert.equal(existsSync(s.recordPath), false, result.report);
  assert.equal(existsSync(s.worktree), false, result.report);
  assert.equal(s.state.branch, false, result.report);
  assert.ok(result.out.includes('cleanup sweep: complete, 0 finished jobs left'), result.report);
  assert.equal(result.exitCode, 0, result.report);
  assert.deepEqual(s.unexpected, []);
});

test('ANTI-REGRESSION: sweep settles the retained watch record when an initially live watch has to be killed', { skip: SKIP_POSIX }, async (t) => {
  const s = processScenario(t);
  derivedProof(s);
  s.record();
  s.state.hooks = forwardingHooks();
  s.run(WATCH_ROW, s.worktree);
  const result = await s.sweep(['--sweep'], {
    kill: (pid, signal) => {
      s.kills.push([pid, signal]);
      if (signal === 'SIGKILL') s.state.table = [];
    },
  });
  assert.deepEqual(s.kills, [[4100, 'SIGTERM'], [4100, 'SIGKILL']], result.report);
  assert.deepEqual(s.state.table, []);
  if (existsSync(s.recordPath)) {
    assert.equal(result.exitCode, 4, result.report);
    assert.ok(inner(result.out).some((line) => line.startsWith(`retained worktree ${s.worktree}: `) && /watch record.*clear|watch record.*recover/.test(line)),
      result.report);
    assert.equal(readFileSync(s.recordPath, 'utf8'), WATCH_RECORD);
    assert.deepEqual(s.state.hooks, forwardingHooks());
    assert.deepEqual(s.deletes(), []);
    assert.ok(existsSync(s.worktree));
    assertWorktreeNotRemoved(s);
  } else {
    assert.deepEqual(s.deletes(), [HOOK_DELETE], result.report);
    assert.deepEqual(s.state.hooks, [[]]);
    assert.equal(existsSync(s.worktree), false, result.report);
    assert.equal(result.exitCode, 0, result.report);
  }
  assert.deepEqual(s.unexpected, []);
});

test('ANTI-REGRESSION: sweep proves an initially live watch left no forwarding hook when its record disappears', { skip: SKIP_POSIX }, async (t) => {
  const [hook] = forwardingHooks()[0];
  const cases = [
    { name: 'the exact saved hook is absent and another CLI hook remains', hookId: hook.id, hooks: [[{ ...hook, id: 99 }]], held: false },
    { name: 'the saved hook ID is unknown and only a non-CLI hook remains', hookId: null, hooks: [[{ ...hook, name: 'web' }]], held: false },
    { name: 'the exact saved hook survives', hookId: hook.id, hooks: forwardingHooks(), held: true },
    { name: 'the saved hook ID is unknown and a CLI hook survives', hookId: null, hooks: forwardingHooks(), held: true },
    { name: 'the remaining hooks cannot be read', hookId: hook.id, hooks: [[]], held: true, unreadable: true },
  ];
  for (const { name, hookId, hooks, held, unreadable } of cases) {
    await t.test(name, async (t) => {
      const s = processScenario(t);
      derivedProof(s);
      s.record(JSON.stringify({ ...JSON.parse(WATCH_RECORD), hookId }));
      s.state.hooks = forwardingHooks();
      s.run(WATCH_ROW, s.worktree);
      s.state.onTable = () => {
        if (s.kills.length > 0 && existsSync(s.recordPath)) {
          rmSync(s.recordPath);
          s.state.hooks = hooks;
          if (unreadable) s.state.hookList = reply(1, '', 'fixture cannot read repository hooks');
        }
      };
      const result = await s.sweep();
      assert.deepEqual(s.kills, [[4100, 'SIGTERM']], result.report);
      assert.equal(existsSync(s.recordPath), false, result.report);
      assert.deepEqual(s.deletes(), [], 'the missing record authorizes no hook DELETE');
      assert.deepEqual(s.state.hooks, hooks, result.report);
      assert.equal(result.exitCode, held ? 4 : 0, `${name}: cleanup needs verified forwarding hook absence\n${result.report}`);
      assert.equal(existsSync(s.worktree), held, result.report);
      assert.equal(s.state.branch, held, result.report);
      if (held) {
        assert.ok(backgroundLines(result.out).some((line) => line.includes(s.recordPath) && /held: .*hook/i.test(line)), result.report);
        assertWorktreeNotRemoved(s);
      }
      assert.deepEqual(s.hookCalls(), [HOOK_LIST], 'the saved record alone does not establish the remote state');
      assert.deepEqual(s.unexpected, []);
    });
  }
  await t.test('a replacement watch record appears during the hook list after the original hook disappears', CLEANUP_GATE_LINUX, async (t) => {
    const f = cleanupGateFixture(t, { liveWatch: true });
    const result = await f.start(['--sweep'], { replaceWatchOn: 'hook-list' }).result;
    const journal = f.journal();
    const listed = journal.find(({ watchChange }) => watchChange);
    assert.ok(journal.indexOf(listed) > journal.findIndex(({ command }) => command === 'signal'), result.report);
    assert.deepEqual(listed.args, ['api', ...HOOK_LIST.split(' ')], result.report);
    assert.deepEqual([listed.host, listed.status, JSON.parse(listed.response)], ['github.com', 0, [[]]], result.report);
    assert.deepEqual(listed.watchChange, { before: null, after: REPLACEMENT_WATCH_RECORD }, result.report);
    assert.deepEqual(f.effects().map(({ command, args }) => [command, args]), [['signal', [4100, 'SIGTERM']]],
      `the new watch permits neither forwarding hook DELETE nor local removal\n${result.report}`);
    assert.equal(result.status, 4, result.report);
    assert.equal(f.background().watch, REPLACEMENT_WATCH_RECORD, result.report);
    assert.deepEqual(f.targets(), f.original, result.report);
  });
});

test('ANTI-REGRESSION: sweep verifies the original watch after an unsignalled exit', CLEANUP_GATE_LINUX, async (t) => { // new behaviour
  const cases = [
    ['recovers the unchanged original record', 'keep-record'],
    ['holds cleanup when the record is gone and its hook survives', 'remove-record'],
    ['recovers the original record when an unrelated process reuses the watcher PID', 'reuse-pid'],
  ];
  for (const [name, exitWatchOnDelivery] of cases) {
    await t.test(name, async (t) => {
      const retained = exitWatchOnDelivery !== 'remove-record';
      const f = cleanupGateFixture(t, { liveWatch: true });
      const result = await f.start(['--sweep'], { exitWatchOnDelivery }).result;
      const journal = f.journal();
      const exit = journal.findIndex(({ watchExit }) => watchExit);
      assert.ok(exit >= 0, `the original watch must exit during the closed delivery lookup\n${result.report}`);
      const { args, status, response, watchExit } = journal[exit];
      assert.deepEqual(args.slice(0, 3), ['issue', 'view', '23'], result.report);
      assert.equal(status, 0, result.report);
      assert.deepEqual(JSON.parse(response), { state: 'CLOSED', stateReason: 'COMPLETED' }, result.report);
      assert.ok(watchExit.scans >= 2, 'the watcher was present at attribution and the eligible process scan');
      assert.deepEqual(watchExit.original, { row: WATCH_ROW, cwd: f.worktree }, result.report);
      assert.deepEqual([watchExit.before, watchExit.after], [WATCH_RECORD, retained ? WATCH_RECORD : null], result.report);
      const replacement = exitWatchOnDelivery === 'reuse-pid' ? { row: REUSED_WATCH_PID_ROW, cwd: f.root } : null;
      assert.deepEqual(watchExit.replacement, replacement, result.report);
      if (replacement) {
        assert.deepEqual(journal.at(-1), { command: 'fixture-watch-after-sweep', ...replacement }, result.report);
      }
      const effects = f.effects();
      assert.deepEqual(effects.filter(({ command }) => command === 'signal'), [], result.report);
      assert.doesNotMatch(result.report, /sweep process pid 4100 \(watch\).*: ended/);
      const list = journal.findIndex(({ command, args }) => command === 'gh' && args.join(' ') === `api ${HOOK_LIST}`);
      assert.ok(list > exit, `the original route needs a fresh hook listing after the unsignalled exit\n${result.report}`);
      assert.deepEqual(JSON.parse(journal[list].response), forwardingHooks());
      const deletes = effects.filter(({ command }) => command === 'gh');
      if (retained) {
        assert.deepEqual(deletes.map(({ args }) => args), [['api', ...HOOK_DELETE.split(' ')]], result.report);
        const deletion = journal.findIndex(({ command, effect }) => command === 'gh' && effect);
        const removal = journal.findIndex(({ command, effect }) => command === 'git' && effect);
        assert.ok(deletion > list && removal > deletion, result.report);
        assert.equal(f.background().watch, null, result.report);
        assert.equal(f.background().hooks, '[[]]', result.report);
        const { checkout, registrations } = f.targets();
        assert.equal(checkout, null, result.report);
        assert.deepEqual(registrations, [], result.report);
        assert.equal(result.status, 0, result.report);
      } else {
        assert.deepEqual(deletes, [], 'the absent record authorizes no hook DELETE');
        assert.deepEqual(effects.filter(({ command }) => command === 'git'), [], result.report);
        assert.deepEqual(f.targets(), f.original, result.report);
        assert.equal(f.background().watch, null, result.report);
        assert.equal(f.background().hooks, JSON.stringify(forwardingHooks()), result.report);
        assert.equal(result.status, 4, result.report);
        assert.match(result.report, /held: .*recorded webhook 7.*still exists.*after the merge watch record disappeared/);
      }
    });
  }
});

test('ANTI-REGRESSION: sweep does not credit a still-running watcher as ended after delivery is revoked', CLEANUP_GATE_LINUX, async (t) => { // new behaviour
  const f = cleanupGateFixture(t, { liveWatch: true });
  const result = await f.start(['--sweep'], { reopenOnWatchTerm: true }).result;
  const journal = f.journal();
  const signal = journal.findIndex(({ command }) => command === 'signal');
  const kept = journal.findIndex(({ command }) => command === 'fixture-watch-kept');
  const reopened = journal.findIndex(({ command, args, response }) => command === 'gh'
    && args.join(' ') === 'issue view 23 --repo github.com/example/workflow --json state,stateReason'
    && JSON.parse(response).state === 'OPEN');
  assert.ok(signal >= 0 && signal < kept && kept < reopened, `the first signal must leave the watcher running and revoke delivery\n${result.report}`);
  assert.deepEqual(f.effects().map(({ command, args }) => [command, args]), [['signal', [4100, 'SIGTERM']]], result.report);
  assert.deepEqual(journal.at(-1), { command: 'fixture-watch-after-sweep', row: WATCH_ROW, cwd: f.worktree }, result.report);
  assert.doesNotMatch(result.report, /sweep process pid 4100 \(watch\).*: ended/);
  assert.equal(result.status, 4, result.report);
  assert.deepEqual(f.targets(), f.original, result.report);
  assert.equal(f.background().watch, WATCH_RECORD, result.report);
  assert.equal(f.background().hooks, JSON.stringify(forwardingHooks()), result.report);
});

test('ANTI-REGRESSION: sweep preserves the worklog when its run-log receipt has an empty command', { skip: SKIP_POSIX }, async (t) => {
  const s = processScenario(t);
  const body = listedPr().body.replace(/`\["node",[^\n]+` \| exit 0/, '`[]` | exit 0');
  assert.ok(body.includes('`[]` | exit 0'), body);
  derivedProof(s, [listedPr({ body })]);
  const worklog = placeFile(join(s.worktree, '.claude', 'worklog', 'job.md'));
  writeFileSync(worklog, RECEIPT);
  s.state.status = '!! .claude/worklog/\0';
  const result = await s.sweep(['23']);
  assert.equal(result.exitCode, 4, result.report);
  assert.ok(result.out.includes(`sweep #23 merged-pr: held: ${s.worktree}: no test receipts in the published record; clears when its published record carries the test receipts`), result.report);
  assert.equal(readFileSync(worklog, 'utf8'), RECEIPT);
  assertWorktreeNotRemoved(s);
  assert.deepEqual(s.unexpected, []);
});

test("ANTI-REGRESSION: sweep: only a finished job's recorded watch and forward and its delivery hold are signalled, never an open or nested job's, a look-alike, a replaced pid or a job that changed", { skip: SKIP_POSIX }, async (t) => { // new behaviour
  // Open card #24 with its own worktree at `path`.
  const openJob = (s, path) => {
    mkdirSync(path, { recursive: true });
    s.state.records.push({ path, branch: 'refs/heads/job/24', head: OPEN_TIP });
    s.state.jobs = { 24: { tip: OPEN_TIP, card: { state: 'OPEN', stateReason: null } } };
  };
  await t.test('an open job, look-alikes, a deleted folder and a replaced pid', async (t) => {
    const s = processScenario(t);
    derivedProof(s);
    const open = join(s.root, 'wt24');
    openJob(s, open);
    s.record();
    s.state.hooks = forwardingHooks();
    const site = join(s.worktree, 'site');
    mkdirSync(site);
    s.run(WATCH_ROW, s.worktree);
    s.run(LAUNCHER_ROW, s.worktree);
    s.run(FORWARDER_ROW, s.worktree);
    s.run(holdRow(4110), site);
    s.run(holdRow(4111), open);
    s.run(holdRow(4112, 'node /w/scripts/foo-merge-watch.mjs --hold-delivery'), s.worktree);
    s.run(holdRow(4113, `bash -c gh webhook forward ${FORWARD_ARGS}`), s.worktree);
    s.run(holdRow(4114), `${s.worktree} (deleted)`);
    // From the second read on, the launcher's pid belongs to a process started later.
    s.state.onTable = (reads) => {
      const launcher = s.state.table.find((row) => row.pid === 4101);
      assert.ok(launcher);
      if (reads === 2) launcher.started = 'Tue Dec 1 11:00:00 2026';
      if (!s.state.table.some((row) => row.pid === WATCH_ROW.pid) && existsSync(s.recordPath)) {
        rmSync(s.recordPath);
        s.state.hooks = [[]];
      }
    };
    const result = await s.sweep();
    assert.deepEqual(s.sortedKills(), [[4100, 'SIGTERM'], [4102, 'SIGTERM'], [4110, 'SIGTERM']], result.report);
    for (const line of [
      'sweep process pid 4100 (watch) of #23: ended',
      'sweep process pid 4102 (forwarder) of #23: ended',
      'sweep process pid 4110 (hold) of #23: ended',
    ]) assert.ok(result.out.includes(line), `${line}\n${result.report}`);
    assert.deepEqual(result.lines.filter((line) => /pid 411[1-4]\b|pid 4101\b/.test(line) && line.endsWith(': ended')), [], result.report);
    // Its watch closes its own route without a sweep DELETE.
    assert.equal(existsSync(s.recordPath), false, result.report);
    assert.deepEqual(s.deletes(), [], result.report);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test('an open job nested inside the finished one', async (t) => {
    const s = processScenario(t);
    derivedProof(s);
    const nested = join(s.worktree, 'nested');
    openJob(s, nested);
    s.run(holdRow(4110), s.worktree);
    s.run(holdRow(4111), nested);
    const result = await s.sweep();
    assert.deepEqual(s.sortedKills(), [[4110, 'SIGTERM']], result.report);
    assert.ok(result.out.includes('sweep process pid 4110 (hold) of #23: ended'), result.report);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test('a job whose HEAD moved before the signal', async (t) => {
    const s = processScenario(t);
    derivedProof(s);
    s.record();
    s.state.hooks = forwardingHooks();
    s.run(LAUNCHER_ROW, s.worktree);
    s.run(FORWARDER_ROW, s.worktree);
    s.run(holdRow(4110), s.worktree);
    // The job's HEAD moves once every item is classed, before anything is signalled.
    s.state.onTable = (reads) => {
      if (reads === 1) s.state.head = () => AFTER;
    };
    const result = await s.sweep();
    assert.ok(s.state.tableReads > 0, result.report);
    assert.deepEqual(s.kills, [], result.report);
    assert.ok(result.lines.some((line) => line.includes('changed since the sweep read it')), result.report);
    assert.deepEqual(s.deletes(), [], result.report);
    assert.equal(readFileSync(s.recordPath, 'utf8'), WATCH_RECORD);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test('#1286 review: a delivery hold whose arguments change at the final reread receives no signal', async (t) => {
    const s = processScenario(t);
    derivedProof(s);
    s.run(holdRow(4110), s.worktree);
    s.run(holdRow(4111), s.worktree);
    // The replacement still has delivery-hold syntax and retains the same pid, start time and working folder.
    const replacement = holdRow(4110, 'node /other/scripts/merge-watch.mjs --hold-delivery');
    s.state.onTable = (reads) => {
      if (reads === 2) s.state.table[0] = replacement;
    };
    const result = await s.sweep();
    assert.deepEqual(s.kills, [[4111, 'SIGTERM']], result.report);
    assert.deepEqual(s.state.table, [replacement], result.report);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test('#1286 review: a recorded launcher running another role receives no signal', async (t) => {
    const s = processScenario(t);
    derivedProof(s);
    s.record();
    s.run(WATCH_ROW, s.mainDir);
    // The launcher identity's pid and start time match, but its command is for a merge watch.
    const wrongRole = { ...LAUNCHER_ROW, args: WATCH_ROW.args };
    s.run(wrongRole, s.worktree);
    s.run(holdRow(4110), s.worktree);
    const result = await s.sweep();
    assert.deepEqual(s.kills, [[4110, 'SIGTERM']], result.report);
    assert.deepEqual(s.state.table, [WATCH_ROW, wrongRole], result.report);
    assert.deepEqual(s.hookCalls(), [], result.report);
    assert.deepEqual(s.unexpected, []);
  });
});

test('ANTI-REGRESSION: sweep: a stale watch record or a recorded forward no finished job owns is reported with exit 4 and nothing is signalled or deleted', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  for (const [name, configure, expected, last, exitCode] of /** @type {Array<[string, (s: ProcessScenario) => void, (s: ProcessScenario) => string[], string, number]>} */ ([
    ['a recorded forward in the main checkout with a record that is not live', (s) => s.run(FORWARDER_ROW, s.mainDir), (s) => [
      `sweep process pid 4102 (forwarder): held: not attributable to a finished job: ${s.mainDir}; clears when process 4102 has ended`,
      `sweep watch record ${s.recordPath}: held: ${ENDED_UNATTRIBUTED}`,
    ], 'cleanup sweep: incomplete, 0 finished job(s) left; 2 background item(s) not ended', 4],
    ['a record that is not live naming no running process', () => {}, (s) => [
      `sweep watch record ${s.recordPath}: held: ${ENDED_UNATTRIBUTED}`,
    ], 'cleanup sweep: incomplete, 0 finished job(s) left; 1 background item(s) not ended', 4],
    ['a corrupt record', (s) => {
      s.record('{"watch":{"pid":4100');
      s.run(FORWARDER_ROW, s.worktree);
    }, (s) => [
      `sweep background processes: held: unreadable merge watch record ${s.recordPath}; once no merge watch for example/workflow runs, delete it and run the watch again; clears when the sweep can complete the background process check`,
    ], 'cleanup sweep: incomplete, 0 finished job(s) left; 1 background item(s) not ended', 4],
    ['a live record whose forward runs in the main checkout', (s) => {
      s.run(WATCH_ROW, s.mainDir);
      s.run(FORWARDER_ROW, s.mainDir);
    }, () => [], 'cleanup sweep: complete, 0 finished jobs left', 0],
  ])) {
    await t.test(name, async (t) => {
      const s = processScenario(t);
      derivedProof(s);
      s.record();
      s.state.hooks = forwardingHooks();
      configure(s);
      const before = readFileSync(s.recordPath);
      const result = await s.sweep();
      assert.deepEqual(backgroundLines(result.out), expected(s), result.report);
      assert.ok(result.out.includes(last), result.report);
      assert.ok(s.state.tableReads > 0, result.report);
      assert.deepEqual(s.kills, [], result.report);
      assert.deepEqual(s.deletes(), [], result.report);
      assert.deepEqual(readFileSync(s.recordPath), before);
      assert.deepEqual(s.state.hooks, forwardingHooks());
      assert.equal(result.exitCode, exitCode, result.report);
      assert.deepEqual(s.unexpected, []);
    });
  }
  await t.test('a failing process table read', async (t) => {
    const s = processScenario(t);
    derivedProof(s);
    s.record();
    s.run(FORWARDER_ROW, s.worktree);
    s.state.onTable = () => {
      throw new Error('ps exited 1');
    };
    const before = readFileSync(s.recordPath);
    const result = await s.sweep();
    const background = backgroundLines(result.out);
    assert.equal(background.length, 1, result.report);
    assert.ok(background[0].startsWith('sweep background processes: held: ') && background[0].includes('ps exited 1'), result.report);
    assert.ok(result.out.includes('cleanup sweep: incomplete, 0 finished job(s) left; 1 background item(s) not ended'), result.report);
    assert.deepEqual(s.kills, [], result.report);
    assert.deepEqual(s.hookCalls(), [], result.report);
    assert.deepEqual(readFileSync(s.recordPath), before);
    assert.equal(result.exitCode, 4, result.report);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test('off Linux', async (t) => {
    const s = processScenario(t);
    derivedProof(s);
    s.record();
    s.run(LAUNCHER_ROW, s.worktree);
    s.run(FORWARDER_ROW, s.worktree);
    const before = readFileSync(s.recordPath);
    const result = await s.sweep(['--sweep'], { platform: 'darwin' });
    assert.deepEqual(backgroundLines(result.out), ['sweep background processes: not checked: working folders are read only on Linux'], result.report);
    assert.ok(!result.out.some((line) => line.includes('background item(s) not ended')), result.report);
    assert.equal(s.state.tableReads, 0, result.report);
    assert.deepEqual(s.kills, [], result.report);
    assert.deepEqual(s.hookCalls(), [], result.report);
    assert.deepEqual(readFileSync(s.recordPath), before);
    assert.deepEqual(s.unexpected, []);
  });
});

test("ANTI-REGRESSION: sweep: a watch record that changed or whose hook deletion failed is kept with the job's worktree, and the next sweep reports it without deleting", { skip: SKIP_POSIX }, async (t) => { // new behaviour
  const notCleared = (/** @type {ProcessScenario} */ s) => `retained worktree ${s.worktree}: its merge watch record is not cleared; clears when ${s.recordPath} is gone`;
  await t.test('a record replaced between its read and its clear', async (t) => {
    const s = processScenario(t);
    derivedProof(s);
    s.record();
    s.state.hooks = forwardingHooks();
    s.run(LAUNCHER_ROW, s.worktree);
    s.run(FORWARDER_ROW, s.worktree);
    // Another watch's record takes the same name, a new file, once the sweep has read the original.
    const replacement = JSON.stringify({ watch: { pid: 5100, started: 'Tue Dec 1 12:00:00 2026' }, launcher: null, forwarder: null, hookId: null });
    s.state.onTable = (reads) => {
      if (reads !== 2) return;
      const staged = join(s.watchStateDir, 'replacement.json');
      writeFileSync(staged, replacement, { mode: 0o600 });
      chmodSync(staged, 0o600);
      renameSync(staged, s.recordPath);
    };
    const result = await s.sweep();
    assert.deepEqual(s.sortedKills(), [[4101, 'SIGTERM'], [4102, 'SIGTERM']], result.report);
    assert.ok(result.out.includes(`sweep watch record ${s.recordPath}: held: the merge watch record changed since the sweep read it`), result.report);
    assert.equal(readFileSync(s.recordPath, 'utf8'), replacement);
    assert.deepEqual(s.deletes(), [], result.report);
    assert.deepEqual(s.state.hooks, forwardingHooks());
    assert.ok(inner(result.out).includes(notCleared(s)), result.report);
    assert.ok(existsSync(s.worktree), result.report);
    assertWorktreeNotRemoved(s);
    assert.equal(result.exitCode, 4, result.report);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test('a hook deletion that failed, then a sweep with no process left', async (t) => {
    const s = processScenario(t);
    derivedProof(s);
    s.record();
    s.state.hooks = forwardingHooks();
    s.state.hookDelete = reply(1, '', 'HTTP 502: Bad Gateway\n');
    s.run(LAUNCHER_ROW, s.worktree);
    s.run(FORWARDER_ROW, s.worktree);
    const first = await s.sweep();
    assert.deepEqual(s.sortedKills(), [[4101, 'SIGTERM'], [4102, 'SIGTERM']], first.report);
    assert.deepEqual(s.deletes(), [HOOK_DELETE], first.report);
    const held = backgroundLines(first.out).filter((line) => line.startsWith(`sweep watch record ${s.recordPath}: held: `));
    assert.equal(held.length, 1, first.report);
    assert.ok(held[0].includes('HTTP 502'), first.report);
    assert.equal(readFileSync(s.recordPath, 'utf8'), WATCH_RECORD);
    assert.deepEqual(s.state.hooks, forwardingHooks());
    assert.ok(inner(first.out).includes(notCleared(s)), first.report);
    assert.ok(existsSync(s.worktree), first.report);
    assertWorktreeNotRemoved(s);
    assert.equal(first.exitCode, 4, first.report);

    const callsBefore = s.hookCalls().length;
    const second = await s.sweep();
    assert.deepEqual(backgroundLines(second.out), [`sweep watch record ${s.recordPath}: held: ${ENDED_UNATTRIBUTED}`], second.report);
    assert.equal(s.hookCalls().length, callsBefore, second.report);
    assert.equal(s.kills.length, 2, second.report);
    assert.equal(readFileSync(s.recordPath, 'utf8'), WATCH_RECORD);
    assert.equal(second.exitCode, 4, second.report);
    assert.deepEqual(s.unexpected, []);
  });
});

// A finished job's leftovers in the system temporary folder, the scenario's `fixture-tmp`: entries named
// `<repository>-<card>` and worktrees registered there. TEMP_HEAD is a temporary checkout's HEAD in fetched main and
// DELIVERED a direct push's commit in it.
const TEMP_HEAD = '8'.repeat(40);
const DELIVERED = '9'.repeat(40);
const NO_RECEIPTS = 'no test receipts in the published record';
const CHECKOUT_INSIDE = 'it holds a git repository or checkout';
const temporaryRoot = (/** @type {Scenario} */ s) => join(s.root, 'fixture-tmp');

// A folder in the temporary folder holding each named file.
/** @param {Scenario} s @param {string} name */
function temporaryFolder(s, name, files = ['notes.md']) {
  const path = join(temporaryRoot(s), name);
  mkdirSync(path, { recursive: true });
  for (const file of files) placeFile(join(path, file));
  return path;
}

// A worktree of the repository registered in the temporary folder at `parts` below it, detached at `head` unless a
// `branch` is given, with the .git file git writes at its top; git status prints `status` there.
/** @param {Scenario} s @param {string[]} parts @param {{ head?: string, branch?: string, status?: string }} [options] */
function temporaryWorktree(s, parts, { head = TEMP_HEAD, branch, status } = {}) {
  const path = join(temporaryRoot(s), ...parts);
  mkdirSync(path, { recursive: true });
  writeFileSync(join(path, '.git'), `gitdir: ${join(s.mainDir, '.git', 'worktrees', parts.join('-'))}\n`);
  s.state.records.push({ path, head, ...(branch ? { branch } : {}), ...(status ? { status } : {}) });
  return path;
}

// The lines indented under card N's line in a sweep's output, unindented.
/** @param {string[]} out @param {number} card */
function cardBlock(out, card) {
  const start = out.findIndex((line) => line.startsWith(`sweep #${card} `));
  if (start < 0) return [];
  const rest = out.slice(start + 1);
  const end = rest.findIndex((line) => !line.startsWith('  '));
  return rest.slice(0, end < 0 ? rest.length : end).map((line) => line.slice(2));
}

// Whether exactly one line of a card's block retains `path` for `reason`, whatever kind of target it names it.
/** @param {string[]} block @param {string} path @param {string} reason */
const retainedOnce = (block, path, reason) => block.filter((line) => line.startsWith('retained ') && line.endsWith(` ${path}: ${reason}`)).length === 1;
// The sweep's held lines for temporary items it attributes to no card: entries, worktrees and the folder itself.
/** @param {string[]} out */
const temporaryHeld = (out) => out.filter((line) => line.startsWith('sweep temporary ') && line.includes(': held: '));
// A `run` seam that calls `before` with each command's name and arguments, then answers as the scenario's fake does.
/** @param {Scenario} s @param {(name: string, args: string[]) => void} before */
const runAfter = (s, before) => (/** @type {string} */ command, /** @type {string[]} */ args, options = {}) => {
  before(parse(command).name, args);
  return s.run(command, args, options);
};

test('ANTI-REGRESSION: sweep: an in-use extra registered job worktree in the temporary folder is kept without a signal', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  const s = processScenario(t);
  homeClones(s, []);
  derivedProof(s);
  s.state.commits = { [TEMP_HEAD]: { inMain: reply(0) } };
  const extra = temporaryWorktree(s, ['workflow-23-proof.Xy']);
  const file = placeFile(join(extra, 'kept.txt'));
  present(s.state.lsof).open = [{ pid: 31337, command: 'tail', name: file }];

  const result = await s.sweep();
  assert.equal(result.exitCode, 4, result.report);
  const retained = cardBlock(result.out, 23).filter((line) => line.startsWith('retained ') && line.includes(` ${extra}: `));
  assert.deepEqual(retained, [`retained temporary worktree ${extra}: pid 31337 (tail) uses it`], result.report);
  assert.deepEqual(worktreeRemovals(s).filter((call) => call.at(-1) === extra), [], result.report);
  assert.ok(existsSync(extra), result.report);
  assert.deepEqual(s.kills, [], result.report);
  assert.deepEqual(s.unexpected, []);
});

test("ANTI-REGRESSION: sweep: a finished job's named folder and its registered worktree in the temporary folder are removed, and so is a closed card's folder whose job is already gone", { skip: SKIP_POSIX }, async (t) => { // new behaviour
  const s = scenario(t);
  homeClones(s, []);
  derivedProof(s);
  s.state.jobs = { 26: { prs: [] } };
  s.state.commits = { [TEMP_HEAD]: { inMain: reply(0) } };
  const folder = temporaryFolder(s, 'workflow-23.Ab12Cd');
  const notes = placeFile(join(temporaryRoot(s), 'Workflow-23-notes.txt'));
  const proof = temporaryWorktree(s, ['workflow-23-proof.Xy']);
  const copy = temporaryWorktree(s, ['workflow-23.Ab12Cd', 'copy']);
  const gone = temporaryFolder(s, 'workflow-26.Zz');
  const result = await s.cleanup(['--sweep']);
  const report = JSON.stringify(result);
  for (const path of [proof, copy, folder, notes, gone]) assert.equal(existsSync(path), false, `${path}\n${report}`);
  const block = cardBlock(result.out, 23);
  for (const line of [`removed temporary worktree ${proof}`, `removed temporary worktree ${copy}`, `removed temporary ${notes}`, `removed temporary ${folder}`]) {
    assert.equal(block.filter((entry) => entry === line).length, 1, `${line}\n${report}`);
  }
  // The checkout at the entry's root is the entry: Git's removal of it is its only line.
  assert.deepEqual([...result.out, ...result.err].filter((line) => line.includes(proof)), [`  removed temporary worktree ${proof}`], report);
  assert.ok(result.out.includes(`sweep #23 merged-pr: removed: ${s.worktree}: merged pull request ${PR_URL}`), report);
  assert.ok(result.out.includes(`sweep #26 nothing-own: removed: ${gone}: ${NOTHING_OWN}`), report);
  assert.ok(cardBlock(result.out, 26).includes(`removed temporary ${gone}`), report);
  assert.deepEqual(worktreeRemovals(s).map((call) => call.slice(3).join(' ')).sort(), [`--force ${s.worktree}`, copy, proof].sort(), report);
  assert.ok(result.out.includes('cleanup sweep: 2 job(s): 0 open, 1 merged-pr, 0 direct, 1 nothing-own, 0 unmerged, 0 unknown; 0 outer folder(s)'), report);
  assert.ok(result.out.includes('cleanup sweep: complete, 0 finished jobs left'), report);
  assert.equal(result.exitCode, 0, report);
  assert.deepEqual(result.err, []);
  assert.deepEqual(s.unexpected, []);
});

test("ANTI-REGRESSION: sweep: an open card's folder, another job's folder and a worktree with untracked changes or commits outside main in the temporary folder are kept and reported", { skip: SKIP_POSIX }, async (t) => { // new behaviour
  // A merged pull request of card N, verified in example/workflow.
  const pull = (/** @type {number} */ card, change = {}) => listedPr({ number: card, url: `https://github.com/example/workflow/pull/${card}`, headRefName: `job/${card}`, ...change });
  await t.test('open, unreadable, changed, conflicting and unrecorded', async (t) => {
    const s = processScenario(t);
    homeClones(s, []);
    derivedProof(s);
    s.state.jobs = {
      24: { card: { state: 'OPEN', stateReason: null } },
      25: { issue: reply(1, '', 'HTTP 502: Bad Gateway\n') },
      27: { prs: [pull(27, { headRefOid: TEMP_HEAD, body: '## Verification\n\nChecked by hand.\n' })] },
      28: { prs: [] },
      29: { tip: HEAD, prs: [pull(29)] },
      30: { tip: HEAD, prs: [pull(30)] },
    };
    s.state.commits = {
      [TEMP_HEAD]: { inMain: reply(0) },
      [DELIVERED]: { inMain: reply(0), message: reply(0, 'Deliver the job\n\nCloses #28\n') },
    };
    const open = temporaryFolder(s, 'workflow-24.Q');
    const unreadable = temporaryFolder(s, 'workflow-25.R');
    const untracked = temporaryWorktree(s, ['workflow-23-a.S', 'copy'], { status: '?? note.txt\0' });
    placeFile(join(untracked, 'note.txt'));
    const ahead = temporaryWorktree(s, ['workflow-23-b.T', 'copy'], { head: AFTER });
    // #29's own job worktree, on its branch, lies in the temporary folder.
    const primary = temporaryWorktree(s, ['workflow-29-c.N', 'copy'], { head: HEAD, branch: 'refs/heads/job/29', status: '?? note.txt\0' });
    placeFile(join(primary, 'note.txt'));
    // A folder named for #23 holds #30's job worktree, where a delivery hold runs.
    const conflict = temporaryWorktree(s, ['workflow-23-p.U', 'copy'], { head: HEAD, branch: 'refs/heads/job/30' });
    s.run(holdRow(4110), conflict);
    const unrecorded = temporaryWorktree(s, ['workflow-27-proof.V', 'copy'], { status: '!! .claude/worklog/\0' });
    placeFile(join(unrecorded, '.claude', 'worklog', 'job.md'));
    const direct = temporaryWorktree(s, ['workflow-28-proof.W', 'copy'], { head: DELIVERED });
    const kept = [open, unreadable, join(untracked, 'note.txt'), ahead, join(primary, 'note.txt'), conflict,
      join(unrecorded, '.claude', 'worklog', 'job.md'), direct];
    const result = await s.sweep();

    assert.ok(result.out.includes(`sweep #24 open: untouched: ${open}: its card is open`), result.report);
    assert.ok(cardBlock(result.out, 24).includes(`untouched temporary ${open}`), result.report);
    assert.ok(result.out.includes(`sweep #25 unknown: held: ${unreadable}: its card could not be read; clears when the sweep can complete the cleanup check`), result.report);
    assert.ok(cardBlock(result.out, 25).includes(`retained temporary ${unreadable}: its card could not be read`), result.report);

    assert.ok(result.out.some((line) => line.startsWith('sweep #23 merged-pr: held: ')), result.report);
    const own = cardBlock(result.out, 23);
    for (const line of [
      `retained temporary worktree ${untracked}: git status lists "?? note.txt"`,
      `retained temporary worktree ${ahead}: it has commits outside fetched main`,
      `retained temporary ${dirname(untracked)}: holds the registered worktree ${untracked}`,
      `retained temporary ${dirname(ahead)}: holds the registered worktree ${ahead}`,
    ]) assert.equal(own.filter((entry) => entry === line).length, 1, `${line}\n${result.report}`);
    assert.ok(retainedOnce(own, conflict, 'its branch job/30 names another card'), result.report);

    assert.ok(result.out.some((line) => line.startsWith(`sweep #29 merged-pr: held: ${primary}: `)), result.report);
    assert.ok(retainedOnce(cardBlock(result.out, 29), primary, 'git status lists "?? note.txt"'), result.report);
    assert.ok(result.out.some((line) => line.startsWith('sweep #30 merged-pr: held: ')), result.report);
    assert.ok(retainedOnce(cardBlock(result.out, 30), conflict, 'its folder in the temporary folder is named for #23'), result.report);
    assert.ok(result.out.some((line) => line.startsWith('sweep #27 merged-pr: held: ')), result.report);
    assert.ok(retainedOnce(cardBlock(result.out, 27), unrecorded, NO_RECEIPTS), result.report);
    assert.ok(result.out.some((line) => line.startsWith('sweep #28 direct: held: ')), result.report);
    assert.ok(retainedOnce(cardBlock(result.out, 28), direct, NO_RECEIPTS), result.report);

    const temporary = [untracked, ahead, primary, conflict, unrecorded, direct];
    assert.deepEqual(worktreeRemovals(s).filter((call) => temporary.includes(call.at(-1))), [], result.report);
    assert.equal(s.state.jobs[29].tip, HEAD, result.report);
    assert.deepEqual(s.kills, [], result.report);
    for (const path of kept) assert.ok(existsSync(path), `${path}\n${result.report}`);
    assert.equal(result.exitCode, 4, result.report);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test("a temporary checkout's commit message that cannot be read", async (t) => {
    const s = emptyScenario(t);
    homeClones(s, []);
    s.state.jobs = { 28: { prs: [] } };
    s.state.commits = { [DELIVERED]: { inMain: reply(0), message: reply(128, '', `fatal: bad object ${DELIVERED}\n`) } };
    const direct = temporaryWorktree(s, ['workflow-28-proof.W', 'copy'], { head: DELIVERED });
    const result = await s.cleanup(['--sweep']);
    const report = JSON.stringify(result);
    const unread = "its temporary checkout's commit message could not be read";
    assert.equal(result.out.filter((line) => line.startsWith('sweep #28 unknown: held: ') && line.endsWith(`: ${unread}; clears when the sweep can complete the cleanup check`)).length, 1, report);
    assert.ok(retainedOnce(cardBlock(result.out, 28), direct, unread), report);
    assert.ok(existsSync(direct), report);
    assert.deepEqual(worktreeRemovals(s), [], report);
    assert.equal(result.exitCode, 4, report);
    assert.deepEqual(s.unexpected, []);
  });
});

test('ANTI-REGRESSION: sweep: a temporary entry of another repository, another user, a link, an ambiguous name, a git repository or a non-job worktree is never removed, and on win32 nothing there is', { skip: SKIP_POSIX }, async (t) => { // new behaviour
  const uid = process.getuid?.() ?? 0;
  await t.test('names of another repository, a link and a worktree no card names', async (t) => {
    const s = scenario(t);
    homeClones(s, []);
    derivedProof(s);
    const outside = placeFile(join(s.root, 'outside', 'kept.md'));
    const others = ['elsewhere-23.x', 'job-23.x', 'workflow-23notes.x'].map((name) => temporaryFolder(s, name));
    const link = join(temporaryRoot(s), 'workflow-23.l');
    symlinkSync(dirname(outside), link);
    const unattributed = temporaryWorktree(s, ['tmp.AbC', 'copy']);
    const result = await s.cleanup(['--sweep']);
    const report = JSON.stringify(result);
    for (const path of [...others, link]) {
      assert.deepEqual([...result.out, ...result.err].filter((line) => line.includes(path)), [], `${path}\n${report}`);
      assert.ok(lstatSync(path, { throwIfNoEntry: false }), `${path}\n${report}`);
    }
    assert.ok(lstatSync(link).isSymbolicLink() && existsSync(outside), report);
    assert.deepEqual(temporaryHeld(result.out), [`sweep temporary worktree ${unattributed}: held: no job's card names its folder in the temporary folder`], report);
    assert.ok(result.out.includes('cleanup sweep: incomplete, 0 finished job(s) left; 1 temporary item(s) held'), report);
    assert.ok(existsSync(unattributed), report);
    assert.deepEqual(worktreeRemovals(s).filter((call) => call.at(-1) === unattributed), [], report);
    assert.equal(result.exitCode, 4, report);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test('a name whose number is the user id', { skip: uid === 0 && 'a user id of 0 names no card' }, async (t) => {
    const s = emptyScenario(t);
    homeClones(s, []);
    const entry = temporaryFolder(s, `workflow-${uid}.z`);
    const result = await s.cleanup(['--sweep'], { uid });
    const report = JSON.stringify(result);
    assert.deepEqual(temporaryHeld(result.out), [`sweep temporary ${entry}: held: its name could name more than one job`], report);
    assert.deepEqual(sweepItems(result.out), [], report);
    assert.ok(result.out.includes('cleanup sweep: incomplete, 0 finished job(s) left; 1 temporary item(s) held'), report);
    assert.ok(existsSync(join(entry, 'notes.md')), report);
    assert.equal(result.exitCode, 4, report);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test('a git repository, a mount, or a change made during the checks', async (t) => {
    const s = scenario(t);
    homeClones(s, []);
    derivedProof(s);
    s.state.commits = { [TEMP_HEAD]: { inMain: reply(0) } };
    // A checkout inside an ignored folder of a registered one.
    const deep = temporaryWorktree(s, ['workflow-23-deep.d', 'copy'], { status: '!! cache/\0' });
    const nested = placeFile(join(deep, 'cache', 'second', 'checkout', '.git'));
    const mounted = temporaryFolder(s, 'workflow-23-mnt.n');
    mkdirSync(join(mounted, 'cache'));
    s.state.mountinfo = mountinfo(ROOT_MOUNT, mountinfoLine(join(mounted, 'cache')));
    // A repository made inside an entry during its in-use check, and inside a clean checkout during its git status.
    const late = temporaryFolder(s, 'workflow-23-late.g');
    const lateCheckout = temporaryWorktree(s, ['workflow-23-late2.g', 'copy']);
    // An entry moved aside and made again once the sweep has listed it.
    const swapped = temporaryFolder(s, 'workflow-23-swap.k');
    let swappedAt = -1;
    const run = runAfter(s, (name, args) => {
      if (name === 'lsof' && args.at(-1) === late && !existsSync(join(late, 'inner'))) placeFile(join(late, 'inner', '.git'));
      if (name === 'git' && args[0] === '-C' && args[1] === lateCheckout && args[2] === 'status') placeFile(join(lateCheckout, 'cache', 'inner', '.git'));
      if (name === 'gh' && args.slice(0, 3).join(' ') === 'issue view 23' && swappedAt < 0) {
        swappedAt = s.calls.length;
        renameSync(swapped, join(s.root, 'aside-swap'));
        mkdirSync(swapped);
      }
    });
    const result = await s.cleanup(['--sweep'], { run });
    const report = JSON.stringify(result);
    const own = cardBlock(result.out, 23);
    for (const line of [
      `retained temporary worktree ${deep}: ${CHECKOUT_INSIDE}`,
      `retained temporary ${mounted}: a filesystem is mounted inside it`,
      `retained temporary ${late}: ${CHECKOUT_INSIDE}`,
      `retained temporary worktree ${lateCheckout}: ${CHECKOUT_INSIDE}`,
      `retained temporary ${swapped}: it was replaced since it was recorded`,
    ]) assert.equal(own.filter((entry) => entry === line).length, 1, `${line}\n${report}`);
    // existing behaviour: a plain entry holds only its card, and a target held for another cause does not hold the card's line.
    assert.deepEqual(sweepItems(result.out).filter((line) => line.startsWith('sweep #23 ')),
      [`sweep #23 merged-pr: held: ${swapped}: it was replaced since it was recorded; clears when the next sweep records the current folder`], report);
    assert.ok(swappedAt >= 0, report);
    const checkouts = [deep, lateCheckout];
    assert.deepEqual(worktreeRemovals(s).filter((call) => checkouts.includes(call.at(-1))), [], report);
    assert.ok(s.state.records.some(({ path }) => path === deep), report);
    for (const path of [nested, join(mounted, 'cache'), join(late, 'inner', '.git'), join(lateCheckout, 'cache', 'inner', '.git'), swapped]) {
      assert.ok(existsSync(path), `${path}\n${report}`);
    }
    assert.equal(result.exitCode, 4, report);
    assert.deepEqual(s.unexpected, []);
  });
  // Oracle: the plan's claims R5.1 and R5.2 of card #514.
  await t.test('a temporary checkout replaced once the sweep has listed it', async (t) => {
    const s = scenario(t);
    homeClones(s, []);
    derivedProof(s);
    s.state.commits = { [TEMP_HEAD]: { inMain: reply(0) } };
    const checkout = temporaryWorktree(s, ['workflow-23-swap2.k', 'copy']);
    let swappedAt = -1;
    const run = runAfter(s, (name, args) => {
      if (name !== 'gh' || args.slice(0, 3).join(' ') !== 'issue view 23' || swappedAt >= 0) return;
      swappedAt = s.calls.length;
      replaceFolder(s, checkout);
    });
    const result = await s.cleanup(['--sweep'], { run });
    const report = JSON.stringify(result);
    assert.ok(swappedAt >= 0, report);
    assert.deepEqual(s.calls.slice(swappedAt).filter(([name, ...args]) => name === 'git' && args.includes(checkout)), [], report);
    assert.deepEqual(worktreeRemovals(s), [], report);
    assert.ok(existsSync(join(checkout, 'kept.txt')) && existsSync(s.worktree), report);
    assert.equal(s.state.branch, true, report);
    assert.deepEqual(sweepItems(result.out),
      [`sweep #23 unknown: held: ${s.worktree}: ${checkout} was replaced since it was recorded; clears when the next sweep records the current folder`], report);
    assert.equal(result.exitCode, 4, report);
    assert.deepEqual(s.unexpected, []);
  });
  // Oracle: the plan's claims R5.4 and, for the entry named for no card, R6.3 of card #514.
  for (const named of [true, false]) await t.test(named ? 'an entry replaced by a new folder that holds its original checkout'
    : "an entry named for no card replaced by a new folder that holds the job's own worktree", async (t) => {
    const s = scenario(t);
    homeClones(s, []);
    derivedProof(s);
    s.state.commits = { [TEMP_HEAD]: { inMain: reply(0) } };
    if (!named) s.state.records.pop();
    const checkout = named ? temporaryWorktree(s, ['workflow-23-hold.k', 'copy'])
      : temporaryWorktree(s, ['tmp.AbC', 'copy'], { head: HEAD, branch: 'refs/heads/job/23' });
    const entry = dirname(checkout);
    const original = cleanupIdentity(checkout);
    let replacements = 0;
    const run = runAfter(s, (name, args) => {
      if (name !== 'gh' || args.slice(0, 3).join(' ') !== 'issue view 23' || replacements) return;
      replacements += 1;
      replaceFolder(s, entry);
      renameSync(join(s.root, `aside-${basename(entry)}`, 'copy'), checkout);
    });
    const result = await s.cleanup(['--sweep'], { run });
    const report = JSON.stringify(result);
    assert.equal(replacements, 1, report);
    assert.deepEqual(worktreeRemovals(s), [], report);
    assert.deepEqual(cleanupIdentity(checkout), original, report);
    assert.ok(existsSync(join(entry, 'kept.txt')) && existsSync(s.worktree), report);
    assert.equal(s.state.branch, true, report);
    assert.deepEqual(sweepItems(result.out),
      [`sweep #23 unknown: held: ${named ? s.worktree : checkout}: ${entry} was replaced since it was recorded; clears when the next sweep records the current folder`], report);
    assert.equal(result.exitCode, 4, report);
    assert.deepEqual(s.unexpected, []);
  });
  // Oracle: the plan's claims R5.4 and, for the mount table read, R6.1 of card #514. The entry's in-use check comes after card
  // 23's worktree is removed and every earlier shared check, and before the entry's own; the mount table read follows it.
  for (const [name, reached] of /** @type {Array<[string, (name: string, args: string[], entry: string, checked: boolean) => boolean]>} */ ([
    ["an entry's in-use check", (name, args, entry) => name === 'lsof' && args.at(-1) === entry],
    ["the mount table read just before an entry's removal", (name, args, entry, checked) => checked && name === 'cat' && args[0] === '/proc/self/mountinfo'],
  ])) await t.test(`another job's folder replaced during ${name}`, async (t) => {
    const s = scenario(t);
    homeClones(s, []);
    derivedProof(s);
    const second = secondOrdinaryJob(s);
    const entry = temporaryFolder(s, 'workflow-23-notes.k');
    let replacements = 0;
    const run = runAfter(s, (name, args) => {
      if (replacements || existsSync(s.worktree)) return;
      if (!reached(name, args, entry, s.calls.some((call) => call[0] === 'lsof' && call.at(-1) === entry))) return;
      replacements += 1;
      replaceFolder(s, second);
    });
    const result = await s.cleanup(['--sweep'], { run });
    const report = JSON.stringify(result);
    assert.equal(replacements, 1, report);
    assert.ok(existsSync(join(entry, 'notes.md')), report);
    assert.ok(existsSync(join(second, 'kept.txt')), report);
    assert.deepEqual([s.state.branch, s.state.jobs[24].tip], [true, HEAD], report);
    assert.deepEqual(sweepItems(result.out), [
      `sweep #23 merged-pr: held: ${entry}: ${second} was replaced since it was recorded; clears when the next sweep records the current folder`,
      `sweep #24 unknown: held: ${second}: ${second} was replaced since it was recorded; clears when the next sweep records the current folder`,
    ], report);
    assert.ok(cardBlock(result.out, 23).includes(`retained temporary ${entry}: ${second} was replaced since it was recorded`), report);
    assert.equal(result.exitCode, 4, report);
    assert.deepEqual(s.unexpected, []);
  });
  // Oracle: the plan's claim R5.3 of card #514. The entry's own identity check comes just before that mount table read.
  await t.test('an entry replaced during the mount table read just before its removal', async (t) => {
    const s = scenario(t);
    homeClones(s, []);
    derivedProof(s);
    const entry = temporaryFolder(s, 'workflow-23-swap.k');
    let replacements = 0;
    const run = runAfter(s, (name, args) => {
      if (name !== 'cat' || args[0] !== '/proc/self/mountinfo' || replacements || existsSync(s.worktree)) return;
      replacements += 1;
      replaceFolder(s, entry);
    });
    const result = await s.cleanup(['--sweep'], { run });
    const report = JSON.stringify(result);
    assert.equal(replacements, 1, report);
    assert.ok(existsSync(join(entry, 'kept.txt')), report);
    assert.equal(result.exitCode, 4, report);
    assert.deepEqual(s.unexpected, []);
    assert.deepEqual(sweepItems(result.out),
      [`sweep #23 merged-pr: held: ${entry}: it was replaced since it was recorded; clears when the next sweep records the current folder`], report);
  });
  // Oracle: the plan's claim R4.2b of card #514. existing behaviour.
  await t.test('an entry replaced once the sweep has listed it, the only replaced target', async (t) => {
    const s = scenario(t);
    homeClones(s, []);
    derivedProof(s);
    const entry = temporaryFolder(s, 'workflow-23-swap.k');
    let replacements = 0;
    const run = runAfter(s, (name, args) => {
      if (name !== 'gh' || args.slice(0, 3).join(' ') !== 'issue view 23' || replacements) return;
      replacements += 1;
      renameSync(entry, join(s.root, 'aside-swap'));
      placeFile(join(entry, 'kept.txt'));
    });
    const result = await s.cleanup(['--sweep'], { run });
    const report = JSON.stringify(result);
    assert.equal(replacements, 1, report);
    assert.ok(cardBlock(result.out, 23).includes(`retained temporary ${entry}: it was replaced since it was recorded`), report);
    assert.ok(existsSync(join(entry, 'kept.txt')), report);
    assert.equal(result.exitCode, 4, report);
    assert.deepEqual(s.unexpected, []);
    assert.deepEqual(sweepItems(result.out).filter((line) => line.startsWith('sweep #23 ')),
      [`sweep #23 merged-pr: held: ${entry}: it was replaced since it was recorded; clears when the next sweep records the current folder`], report);
  });
  await t.test('an unreadable mount table', async (t) => {
    const s = scenario(t);
    homeClones(s, []);
    derivedProof(s);
    const entry = temporaryFolder(s, 'workflow-23.Ab12Cd');
    s.state.mountinfo = reply(1, '', 'cat: /proc/self/mountinfo: Permission denied\n');
    const result = await s.cleanup(['--sweep']);
    const report = JSON.stringify(result);
    assert.ok(cardBlock(result.out, 23).includes(`retained temporary ${entry}: could not read the mount table`), report);
    assert.ok(existsSync(join(entry, 'notes.md')), report);
    assert.equal(result.exitCode, 4, report);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test("a home whose projects share or extend the name, or whose clones' temporary worktrees refuse or change", async (t) => {
    const s = emptyScenario(t);
    const [site, , yard] = homeClones(s, ['site', 'workflow-7', 'yard']);
    const shared = temporaryFolder(s, 'workflow-7-1.x');
    const siteCheckout = join(temporaryRoot(s), 'site-5.e', 'copy');
    mkdirSync(siteCheckout, { recursive: true });
    site.records.push({ path: siteCheckout, head: TEMP_HEAD });
    site.preflightAt = { [siteCheckout]: { 'core.fsmonitor': reply(0, `file:${join(site.root, '.git', 'config')}\0true\0`) } };
    const [first, second] = ['yard-6.f', 'yard-6.g'].map((name) => join(temporaryRoot(s), name, 'copy'));
    for (const path of [first, second]) mkdirSync(path, { recursive: true });
    yard.records.push({ path: first, head: TEMP_HEAD }, { path: second, head: TEMP_HEAD });
    let swapped = false;
    const run = runAfter(s, (name, args) => {
      if (!swapped && name === 'git' && args[0] === '-C' && args[1] === first && args[2] === 'config') {
        swapped = true;
        replaceFolder(s, second);
      }
    });
    const result = await s.cleanup(['--sweep'], { run });
    const report = JSON.stringify(result);
    const held = temporaryHeld(result.out);
    assert.ok(held.includes(`sweep temporary ${shared}: held: its name could name more than one job`), report);
    // A checkout that fails its preflight holds its card; a replaced one, card #514's claims R5.1 and R5.2, its whole project.
    const own = sweepItems(result.out);
    assert.equal(own.length, 1, report);
    assert.ok(own[0].startsWith('sweep #5 unknown: held: ') && own[0].includes(siteCheckout) && own[0].includes('git config --get core.fsmonitor is set'), report);
    assert.deepEqual(result.out.filter((line) => line.includes(': not swept: ')),
      [`cleanup sweep: project yard at ${yard.root}: not swept: ${second} was replaced since it was recorded; clears when the next sweep records the current folder`], report);
    // Each git command run in a folder, without its `-C <folder>`.
    const at = (/** @type {string} */ path) => s.calls.filter(([name, ...args]) => name === 'git' && args[0] === '-C' && args[1] === path)
      .map(([, , , ...rest]) => rest.join(' '));
    assert.ok(at(siteCheckout).length > 0 && at(siteCheckout).every((command) => command.startsWith('config ')), report);
    assert.deepEqual(at(second), [], report);
    const incomplete = result.out.map((line) => /^cleanup sweep: incomplete, 1 finished job\(s\) left, 1 project\(s\) not swept; (\d+) temporary item\(s\) held$/.exec(line)).find(Boolean);
    assert.equal(Number(incomplete?.[1]), held.length, report);
    for (const path of [shared, siteCheckout, first, second]) assert.ok(existsSync(path), `${path}\n${report}`);
    assert.equal(result.exitCode, 4, report);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test('the one-card route', async (t) => {
    const s = emptyScenario(t);
    homeClones(s, []);
    s.state.jobs = { 29: { tip: HEAD, prs: [listedPr({ number: 29, url: 'https://github.com/example/workflow/pull/29', headRefName: 'job/29' })] } };
    const primary = temporaryWorktree(s, ['workflow-29-c.N', 'copy'], { head: HEAD, branch: 'refs/heads/job/29', status: '?? note.txt\0' });
    const note = placeFile(join(primary, 'note.txt'));
    const entry = temporaryFolder(s, 'workflow-29.s');
    const result = await s.cleanup(['29']);
    const report = JSON.stringify(result);
    assert.ok(inner(result.out).includes(`retained worktree ${primary}: it lies in the temporary folder, which only the cleanup sweep removes`), report);
    assert.deepEqual([...result.out, ...result.err].filter((line) => line.includes(entry)), [], report);
    assert.deepEqual(worktreeRemovals(s), [], report);
    for (const path of [note, join(entry, 'notes.md')]) assert.ok(existsSync(path), `${path}\n${report}`);
    assert.equal(result.exitCode, 4, report);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test('a main checkout with no home list', async (t) => {
    const s = scenario(t);
    derivedProof(s);
    const entry = temporaryFolder(s, 'workflow-23.Ab12Cd');
    const result = await s.cleanup(['--sweep']);
    const report = JSON.stringify(result);
    assert.deepEqual(temporaryHeld(result.out), [`sweep temporary ${entry}: held: no home lists the repositories that could share its name`], report);
    assert.ok(result.out.includes('cleanup sweep: incomplete, 0 finished job(s) left; 1 temporary item(s) held'), report);
    assert.ok(existsSync(join(entry, 'notes.md')), report);
    assert.equal(result.exitCode, 4, report);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test('#1286 review: an outside-home sweep holds a registered job worktree in system temp', async (t) => {
    const s = processScenario(t);
    derivedProof(s);
    s.state.records = s.state.records.slice(0, 1);
    const entry = temporaryFolder(s, 'workflow-23.Ab12Cd');
    const primary = temporaryWorktree(s, ['workflow-23.Ab12Cd', 'copy'], { head: HEAD, branch: 'refs/heads/job/23' });
    s.run(holdRow(4110), primary);
    const result = await s.sweep();
    assert.deepEqual({
      checkout: existsSync(primary),
      registration: s.state.records.some(({ path }) => path === primary),
      branch: s.state.branch,
      removals: worktreeRemovals(s),
      signals: s.kills,
    }, { checkout: true, registration: true, branch: true, removals: [], signals: [] }, result.report);
    const reason = 'no home lists the repositories that could share its name';
    assert.ok(temporaryHeld(result.out).includes(`sweep temporary ${entry}: held: ${reason}`), result.report);
    assert.ok(result.out.some((line) => line.includes(primary) && line.endsWith(`: ${reason}`)), result.report);
    assert.ok(existsSync(join(entry, 'notes.md')), result.report);
    assert.equal(result.exitCode, 4, result.report);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test("another user's entry", async (t) => {
    const s = scenario(t);
    homeClones(s, []);
    derivedProof(s);
    const entry = temporaryFolder(s, 'workflow-23.Ab12Cd');
    const result = await s.cleanup(['--sweep'], { uid: uid + 1 });
    const report = JSON.stringify(result);
    assert.deepEqual([...result.out, ...result.err].filter((line) => line.includes(entry)), [], report);
    assert.ok(existsSync(join(entry, 'notes.md')), report);
    assert.ok(result.out.includes('cleanup sweep: complete, 0 finished jobs left'), report);
    assert.equal(result.exitCode, 0, report);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test('a temporary folder that cannot be listed', async (t) => {
    const s = emptyScenario(t);
    homeClones(s, []);
    const file = placeFile(join(s.root, 'not-a-folder'));
    const result = await s.cleanup(['--sweep'], { tmpdir: file });
    const report = JSON.stringify(result);
    const held = temporaryHeld(result.out);
    assert.equal(held.length, 1, report);
    assert.ok(held[0].startsWith(`sweep temporary folder ${file}: held: `), report);
    assert.ok(result.out.includes('cleanup sweep: incomplete, 0 finished job(s) left; 1 temporary item(s) held'), report);
    assert.equal(result.exitCode, 4, report);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test('off Linux', async (t) => {
    const s = scenario(t);
    homeClones(s, []);
    derivedProof(s);
    // No Docker, whose Desktop endpoint this fixture does not prove, so only the folder's own check can hold it.
    s.state.docker = null;
    const entry = temporaryFolder(s, 'workflow-23.Ab12Cd');
    const result = await s.cleanup(['--sweep'], { platform: 'darwin' });
    const report = JSON.stringify(result);
    assert.ok(cardBlock(result.out, 23).includes(`retained temporary ${entry}: a mount inside it cannot be ruled out off Linux`), report);
    assert.ok(existsSync(join(entry, 'notes.md')), report);
    assert.equal(result.exitCode, 4, report);
    assert.deepEqual(s.unexpected, []);
  });
  await t.test('on win32, where no owner is read', async (t) => {
    const s = scenario(t);
    homeClones(s, []);
    derivedProof(s);
    const entry = temporaryFolder(s, 'workflow-23.Ab12Cd');
    const result = await s.cleanup(['--sweep'], { platform: 'win32', uid: undefined });
    const report = JSON.stringify(result);
    assert.equal(temporaryHeld(result.out).filter((line) => line.endsWith('workflow-23.Ab12Cd: held: its owner could not be read')).length, 1, report);
    assert.ok(existsSync(join(entry, 'notes.md')), report);
    assert.equal(result.exitCode, 4, report);
    assert.deepEqual(s.unexpected, []);
  });
});

// new behaviour: AC3, a retired tracker is refused with the archive tag. Oracle: AC3's wording and the sibling CLIs' idiom,
// `<cli>: <message>` on stderr and exit 1, as scripts/board.mjs does.
test('closeout-cleanup --sweep on a retired tracker is a handled refusal naming the archive tag, running no command', async (t) => {
  const copied = copyToolkit(`${GITHUB_TEST_CONFIG}export const TRACKER = 'jira';\n`);
  t.after(() => copied.cleanup());
  copyFileSync(new URL('../closeout-cleanup.mjs', import.meta.url), copied.script('closeout-cleanup.mjs'));
  const { main: copiedMain } = await copied.load('closeout-cleanup.mjs');
  const out = [];
  const errors = [];
  const ran = [];
  const code = await copiedMain(['--sweep'], {
    output: { log: (line) => out.push(line), error: (line) => errors.push(line) },
    run: (...call) => { ran.push(call); return { status: 1, stdout: '', stderr: '' }; },
  });
  assert.equal(code, 1, errors.join('\n'));
  assert.equal(errors.length, 1);
  assert.match(errors[0], /^closeout-cleanup: .*archive\/multi-tracker-2026-12/);
  assert.deepEqual(out, []);
  assert.deepEqual(ran, []);
});
