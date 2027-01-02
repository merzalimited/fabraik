// coordinator-fixtures.mjs: fixtures shared by the coordinator and coordinator sweep test files.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync,
  writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, win32 } from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';
import { main as mergeWatch } from '../merge-watch.mjs';
import * as boardConfig from './board-config.mjs';
import { BOARD_OWNER, BOARD_OWNER_TYPE, BOARD_REPOSITORY } from './board-config.mjs';
import { boardReadExec, boardRequestKind, issuesPage, leanBoardPage, leanNode, onePageAtATime } from './board-fixtures.mjs';
import * as coordinator from './coordinator.mjs';
import { followMain, launchCoordinator, listUnfinished, openCoordinator, startForwarder, startJob } from './coordinator.mjs';
import { gitEnvironment } from './factory-sync.mjs';
import { CODEX_SHARED_CONTRACTS, STORE, repairWorkflowSnapshot } from './workflow-pin.mjs';
import { shortNameOf } from './board-toolkit-copy.mjs';

export const SCRIPTS = join(dirname(fileURLToPath(import.meta.url)), '..');
export const COMMAND = join(SCRIPTS, 'coordinator.mjs');
// Why a case that starts or delivers a job skips here, or undefined on Linux. The "cap lock: " cases run on every platform except
// the symbolic-link test where file symlinks cannot be made, the folder-mode and file-mode tests on Windows, the profile test off
// Windows, and the two tests that rename a held file on Windows.
export const OFF_LINUX = process.platform === 'linux' ? undefined : `the coordinator fixtures run on Linux only, not ${process.platform}`;

export const OID = 'a'.repeat(40);
export const settingsText = (extra = {}) => JSON.stringify({ version: 1, herdr: true, waitForOwner: 'on-screen', ...extra });

// A git that answers the fetch and the fetched-main settings read, recording each call. It also answers the repository's job
// branches and worktrees as `for-each-ref` and `worktree list --porcelain` print them: `repository.branches` the cards with a
// branch job/N, `repository.worktrees` the cards with a worktree <root>/.claude/worktrees/job-N, on job/N where that branch
// exists and detached where it does not; `registered` adds independently named paths. The main worktree is the root.
// With `origin` it answers both reads of the origin's URL, `remote get-url --push --all origin` and `remote get-url origin`, with it.
// `tips` gives the commit a `rev-parse` of a card's branch job/N answers, OID for a card it does not name.
/** @type {(text: string, calls: string[][], repository?: { root?: string, branches?: number[], worktrees?: number[], registered?: { path: string, branch?: string, head?: string }[], origin?: string, tips?: Record<number, string> }) => (args: string[]) => string} */
export function gitFor(text, calls, { root = ROOT, branches = [], worktrees = [], registered = [], origin, tips = {} } = {}) {
  /** @type {{ path: string, branch?: string, head?: string }[]} */
  const records = [
    { path: root, branch: 'refs/heads/main' },
    ...worktrees.map((card) => ({ path: `${root}/.claude/worktrees/job-${card}`, branch: branches.includes(card) ? `refs/heads/job/${card}` : undefined })),
    ...registered,
  ];
  return (args) => {
    calls.push(args);
    const line = args.join(' ');
    if (line === 'for-each-ref --format=%(refname) refs/heads/job/') return branches.map((card) => `refs/heads/job/${card}\n`).join('');
    if (line === 'worktree list --porcelain' || line === 'worktree list --porcelain -z') {
      const separator = args.includes('-z') ? '\0' : '\n';
      return records.map(({ path, branch, head = OID }) => [`worktree ${path}`, `HEAD ${head}`, branch ? `branch ${branch}` : 'detached', '', ''].join(separator)).join('');
    }
    if (line === 'fetch --no-prune origin main') return '';
    if (origin !== undefined && (line === 'remote get-url --push --all origin' || line === 'remote get-url origin')) return `${origin}\n`;
    if (args[0] === 'rev-parse') return `${tips[Number(jobRefCard(args))] ?? OID}\n`;
    if (args[0] === 'ls-tree') return '100644\n';
    if (args[0] === 'show') return text;
    throw new Error(`unexpected git call: ${line}`);
  };
}

// The card of the job branch a Git call names, or undefined where it names none.
export const jobRefCard = (args) => args.map((word) => /^(?:refs\/heads\/)?job\/(\d+)(?:\^\{commit\})?$/.exec(word)?.[1]).find(Boolean);

// A provider runner that answers the two reads of a job branch's merged pull request from `pulls`, and every other call as
// `rawGh` does: the listing of a branch's merged pulls and the exact view of one. As GitHub does, it finds a repository in any
// letter case and spells the `url` as `repo` does. A pull is merged, within its repository and onto main unless it says otherwise.
/** @param {(args: string[]) => string} rawGh @param {{ repo: string, number: number, card: number, head: string, mergedAt: string, cross?: boolean, base?: string }[]} pulls */
export function mergedPulls(rawGh, pulls) {
  return (args) => {
    if (args[0] !== 'pr' || args.includes('--draft')) return rawGh(args);
    const flag = (name) => args[args.indexOf(name) + 1];
    const repo = flag('--repo')?.replace(/^github\.com\//, '').toLowerCase();
    if (args[1] === 'list') {
      assert.equal(flag('--state'), 'merged', args.join(' '));
      return JSON.stringify(pulls.filter((pull) => pull.repo.toLowerCase() === repo && `job/${pull.card}` === flag('--head'))
        .map(({ number, head }) => ({ number, headRefOid: head })));
    }
    const pull = pulls.find((each) => each.repo.toLowerCase() === repo && args.includes(String(each.number)));
    assert.ok(args[1] === 'view' && pull, `unexpected provider call: ${args.join(' ')}`);
    return JSON.stringify({ number: pull.number, url: `https://github.com/${pull.repo}/pull/${pull.number}`, state: 'MERGED', isDraft: false,
      isCrossRepository: pull.cross ?? false, headRefName: `job/${pull.card}`, headRefOid: pull.head, baseRefName: pull.base ?? 'main',
      autoMergeRequest: null, mergedAt: pull.mergedAt, mergeCommit: { oid: 'f'.repeat(40) } });
  };
}

// The project folder the in-process cases open and start from; a space is this project's only when its folder is this.
export const ROOT = '/srv/projects/fabraik';

/** @type {(id: string, name: string, tabs?: [string, string][], machine?: string | null, folder?: string) => { id: string, name: string, folder: string, machine: string | null, active: boolean, tabs: { id: string, name: string }[] }} */
export const space = (id, name, tabs = [], machine = null, folder = '/home/someone') => ({ id, name, folder, machine, active: false, tabs: tabs.map(([tabId, tabName]) => ({ id: tabId, name: tabName })) });

export const withCoordinator = (project, addresses = ['t0']) => ({ ...project, tabs: [...project.tabs,
  { id: 'tbc', name: 'Coordinator', terminals: addresses.map((terminal) => ({ terminal })) }] });

// Card `number` as the card detail read answers it: an empty body, no parent and its comments, oldest first: `comments` all of
// them, or `{ newest, older }` the newest ones with `older` earlier comments on a page before them (`older-<number>`).
/** @type {(number: number, comments: string[] | { newest: string[], older: number }) => Record<string, unknown>} */
export const cardDetail = (number, comments) => {
  const { newest, older } = Array.isArray(comments) ? { newest: comments, older: 0 } : comments;
  return { number, body: '', parent: null, comments: { totalCount: older + newest.length,
    pageInfo: older > 0 ? { hasPreviousPage: true, startCursor: `older-${number}` } : { hasPreviousPage: false, startCursor: null },
    nodes: newest.map((body, index) => ({ body, url: `https://example.test/issues/${number}#comment-${older + index + 1}`, author: { login: 'owner' } })) } };
};

export const RESET_SECONDS = 600;

export const SESSION = '11111111-1111-4111-8111-111111111111';
export const RUN_AT = '2026-11-19T12:00:00Z';

// Makes the folder `root` a repository whose main and origin/main hold one commit, so a start can pin its workflow; `root`.
// The commit holds `files`, each repository-relative path with its text, and is otherwise empty.
/** @type {(root: string, git?: (cwd: string, ...args: string[]) => string, files?: Record<string, string>) => string} */
export function committedRoot(root, git = pinGit, files = {}) {
  mkdirSync(root, { recursive: true });
  git(root, 'init', '-b', 'main');
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  if (Object.keys(files).length > 0) git(root, 'add', '--', ...Object.keys(files));
  git(root, 'commit', '--allow-empty', '-m', 'root');
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return root;
}

// A kept job session as the S1 live check recorded it (iv and v): its session, its
// run start, and the prompt it is resumed with.
export const KEPT_SESSION = '9cfca99b-cf2b-447c-a7c8-bfca98b32db7';
export const KEPT_RUN = '2026-11-19T12:06:00Z';
export const RESUME_PROMPT = (card) => `Your session was resumed after a restart. If you were waiting on the owner, first re-run node scripts/board.mjs --waits ${card} --herdr; if it still names show-me-first, ask again through your question menu with the answer I removed the marker. If it names settings or check, follow the merge route in .agents/skills/resume/references/herdr-job.md, whose verdict for your delivery phase decides whether to ask that question again. Otherwise carry on with card #${card}.`;
export const keptLabels = (card, { session = KEPT_SESSION, runStart = KEPT_RUN } = {}) => ({ 'fabraik.card': String(card), 'fabraik.role': 'job',
  'fabraik.runstart': runStart, 'fabraik.session': session, 'fabraik.space': 'spproject1', 'herdr.space': 'spproject1', 'herdr.tab': `tbjob${card}` });

// Card `card`'s job terminal whose Claude is gone, in the shapes `hc ls --all --json` and `hc get --json` print (S1): `live`, a
// kept terminal Herdr recovered with a shell in Claude's place (iv); `finished`, one whose Claude exited 1 (v).
export function keptTerminal(address, card, state, labels = keptLabels(card)) {
  const name = `fabraik-job-${card}`;
  const common = { address, cwd: ROOT, die_with_parent: false, identity: 'ghostty', keep: true, labels, name, notify: true, parent: 't0',
    reported: false, rm: false, screen: 'exact', signal: null, status: null, template: null };
  return state === 'live'
    ? { entry: { address, agent: 'bash', cwd: ROOT, name, parent: 't0', state, turn: 1 },
      record: { ...common, argv: ['/usr/bin/bash'], cols: 200, created_ms: 1795089982434, exit_code: null, finished_ms: null,
        foreground: { argv: ['/usr/bin/bash'], cwd: ROOT, name: 'bash', pid: 3853863 }, pid: 3853863, reason: null, rows: 120, state,
        status_ms: 1795089999871, title: 'user@host:~/project', turn: 1 } }
    : { entry: { address, agent: 'claude', cwd: ROOT, exit_code: 1, name, parent: 't0', reason: 'exited', state, turn: 0 },
      record: { ...common, argv: ['claude', '--resume', labels['fabraik.session']], cols: 21, created_ms: 1795089909960, exit_code: 1,
        finished_ms: 1795089911239, pid: 3736801, reason: 'exited', rows: 56, state, status_ms: null, title: '', turn: 0 } };
}

// Automatic maintenance is off: Git runs it detached, so it would still change files under .git while a test reads them.
export const pinGit = (cwd, ...args) => {
  const done = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', '-c', 'maintenance.auto=false', ...args],
    { cwd, encoding: 'utf8', env: { ...gitEnvironment(), GIT_NO_REPLACE_OBJECTS: '1' } });
  assert.equal(done.status, 0, `git ${args.join(' ')}: ${done.stderr}`);
  return done.stdout.trim();
};
export const LANE_CONTRACT = 'scripts/lib/delivery-lane-contract.test.mjs';
// Gives every directory under `path` back its write bit, so a read-only snapshot can be removed.
export function writable(path) {
  const stat = lstatSync(path);
  if (!stat.isDirectory()) return;
  chmodSync(path, (stat.mode & 0o7777) | 0o700);
  for (const name of readdirSync(path)) writable(join(path, name));
}

export const pinnedRoot = (root, commit) => join(root, '.git', 'fabraik-workflow', commit);
export const pinMark = (root, commit) => `FABRAIK_WORKFLOW_ROOT=${pinnedRoot(root, commit)}`;

export const WORKFLOW_CAPABILITIES = 'scripts/lib/workflow-capabilities.json';
export const SETTLED_CAPABILITIES = '{"capabilities":["settled-root-advance"]}\n';
// A workflow version's marker that also declares project-bound publication, which an enrolled start requires.
export const BOUND_CAPABILITIES = '{"capabilities":["settled-root-advance","project-bound-publish"]}\n';
// A workflow version's marker that also declares its Codex hook dispatch, which lets a Codex job outlive its owner's advance.
export const CODEX_CAPABILITIES = '{"capabilities":["settled-root-advance","project-bound-publish","codex-hook-dispatch"]}\n';

// The native process reads of one follow-main pass over `rows`: each a process with its parent, group, foreground
// group, tty, session, device, start tick and time, and where given its terminal address, folder, executable, argv and
// the workflow root its environment carries beside the Herdr terminal marks. A `cwdErrorAfter` folder reads once, then
// every later read throws that code; a `cwdErrorFirst` folder throws that code once, then reads. `uid` and `mode` are its
// running image's owner and mode, and `openFiles` the link text of each file it holds open, which reading throws with the
// code `openFilesError` where given.
/** @typedef {{ pid: number, parent: number, group: number, fg: number, tty: string, session: number, device: number, tick: number, time: string, address?: string, cwd?: string, cwdError?: string, cwdErrorAfter?: string, cwdErrorFirst?: string, exe?: string, argv?: string[], workflow?: string, uid?: number, mode?: number, openFiles?: string[], openFilesError?: string }} SettledProcess */
/** @param {{ rows: SettledProcess[], socket: string, callerPid: number }} options */
export function settledProcessOps({ rows, socket, callerPid }) {
  const metadataFields = ['pid=', 'ppid=', 'pgid=', 'tpgid=', 'tty=', 'lstart='];
  const metadata = ['-ww', '-A', ...metadataFields.flatMap((field) => ['-o', field])];
  const reply = (stdout) => ({ status: 0, stdout, stderr: '' });
  return {
    socket,
    callerPid,
    /** @param {string} tool @param {string[]} args */
    run(tool, args) {
      const pids = args[1] === '-p' ? args[2].split(',').map(Number) : [];
      const listed = rows.filter(({ pid }) => pids.includes(pid));
      if (tool === 'lsof') return reply(listed.map(({ pid, exe = '', cwd }) => `p${pid}\nc${basename(exe)}\nfcwd\nn${cwd}\n`).join(''));
      if (tool !== 'ps') throw new Error('unexpected native process tool');
      if (args.join(' ') === metadata.join(' ') || args.slice(3).filter((_, index) => index % 2 === 1).join(' ') === metadataFields.join(' ')) {
        return reply((pids.length ? listed : rows).map(({ pid, parent, group, fg, tty, time }) =>
          `${pid} ${parent} ${group} ${fg} ${tty} Fri Nov 27 ${time} 2026\n`).join(''));
      }
      if (args.at(-1) === 'ucomm=') return reply(listed.map(({ pid, exe = '' }) => `${pid} ${basename(exe)}\n`).join(''));
      if (args.at(-1) === 'args=') return reply(listed.map(({ pid, argv: words = [] }) => `${pid} ${words.join(' ')}\n`).join(''));
      throw new Error('unexpected native process arguments');
    },
    openProcess(pidValue) {
      const row = rows.find(({ pid }) => pid === Number(pidValue));
      if (!row) throw new Error('unexpected native process');
      return {
        readFile(field) {
          if (field === 'stat') {
            const stat = ['S', row.parent, row.group, row.session, row.device, row.fg, ...Array(11).fill(0), 1, 0, row.tick];
            return Buffer.from(`${row.pid} (command name) ${stat.join(' ')}\n`);
          }
          if (field === 'environ' && row.address) {
            const workflow = row.workflow ? `FABRAIK_WORKFLOW_ROOT=${row.workflow}\0` : '';
            return Buffer.from(`HC_TERMINAL_ID=${row.address}\0HC_TERMINAL_SOCKET=${socket}\0${workflow}`);
          }
          if (field === 'cmdline' && row.argv) return Buffer.from(`${row.argv.join('\0')}\0`);
          throw new Error('unexpected scoped process file read');
        },
        readLink(field) {
          if (field === 'cwd' && row.cwdErrorFirst) {
            const code = row.cwdErrorFirst;
            delete row.cwdErrorFirst;
            throw Object.assign(new Error(`/proc/${row.pid}/cwd`), { code });
          }
          if (field === 'cwd' && row.cwdErrorAfter && row.cwd && !row.cwdError) {
            row.cwdError = row.cwdErrorAfter;
            return row.cwd;
          }
          if (field === 'cwd' && row.cwdError) throw Object.assign(new Error(`/proc/${row.pid}/cwd`), { code: row.cwdError });
          if (field === 'cwd' && row.cwd) return row.cwd;
          if (field === 'exe' && row.exe) return row.exe;
          throw new Error('unexpected scoped process link');
        },
        imageStat() {
          if (row.uid === undefined || row.mode === undefined) throw new Error('unexpected process image read');
          return { uid: row.uid, mode: row.mode, file: true };
        },
        openFiles() {
          if (row.openFilesError) throw Object.assign(new Error(`/proc/${row.pid}/fd`), { code: row.openFilesError });
          if (!row.openFiles) throw new Error('unexpected process open file read');
          return [...row.openFiles];
        },
        close() {},
      };
    },
  };
}
// The `hc server status --json` reply naming the one current Herdr server `pid`.
export const fixtureHolders = (pid) => ({ code: 0, stdout: JSON.stringify({ holders: [{ pid, instance: 'fixture-holder', current: true }] }), stderr: '' });

// The `hc get --json` record of a live terminal running `foreground`, started through `argv`, at `status`.
/** @param {{ foreground?: string, argv?: string[], status?: { state: string, app?: string } | null, pid?: number, foregroundPid?: number, state?: string }} [fields] */
export const liveRecord = ({ foreground = 'claude', argv = ['/usr/bin/env', 'claude'], status = { state: 'idle' }, pid = 100, foregroundPid = 101, state = 'live' } = {}) =>
  ({ state, pid, argv, foreground: { name: foreground, pid: foregroundPid }, status });

// The `hc get --json` record of an Antigravity Coordinator started through the launch form, at Herdr status `state` (none where null).
/** @param {string | null} state */
export const agyRecord = (state) => liveRecord({ foreground: 'agy', argv: ['/usr/bin/env', 'agy'], status: state === null ? null : { app: 'antigravity', state } });

export const CAP_LOCK_URL = new URL('./cap-lock.mjs', import.meta.url).href;

// What a child process's exclusive `lockLeadFile(path, { waitMs: 0 })` finds: `busy` or `free`.
export const lockProbeCode = (path) => `import { lockLeadFile } from ${JSON.stringify(CAP_LOCK_URL)};
    const lock = await lockLeadFile(${JSON.stringify(path)}, { waitMs: 0 });
    lock?.release();
    console.log(lock === undefined ? 'busy' : 'free');`;

export function externalLockProbe(path) {
  const probe = spawnSync(process.execPath, ['--input-type=module', '-e', lockProbeCode(path)], { encoding: 'utf8' });
  assert.equal(probe.status, 0, probe.stderr);
  return probe.stdout.trim();
}

// A project folder and a bin folder of fakes whose every call is appended to one log.
// `hc` is the fake hc's answer per subcommand (its stdout), empty for any it does not name, or a function of the project's
// local main commit that returns them. An answer that is a list is given in order, one per call, its last once used up;
// a counter file in the bin folder holds each list's place. `events` prints its answer and exits, as a stream that ends. The project folder holds only a repository of one empty commit (see committedRoot):
// the fake git passes follow-main and the workflow version's selection, snapshot and drift reads through to the real git there,
// or every call when the fixture opts in with `useRealGit`. `recordGitCwd` also logs each Git call's working directory.
// It also answers the job branches and worktrees `repository` names, as gitFor does. The fake gh answers the tracker reads one page per request
// as the tracker gate makes them: the board listing of `tracker.nodes`, empty open and recently closed issue walks, each board card's
// comments from `tracker.comments` (none where it names none), the open draft pull requests `tracker.drafts`, and a
// `rate_limit` probe with an allowance left. If `tracker.emptyMergedHead` names a branch, its merged pull request list is empty;
// any other call fails. When enabled, the fake Codex records the app-server
// working directory and the incoming messages in the same log as Herdr.
// Each of `projects` is a repository beside the project folder, or with `enrolled` in the project folder's projects folder, under that name, of one commit holding only the marker
// BOUND_CAPABILITIES, whose origin is the enrolled owner's GitHub repository of that name: the fake git passes a read of a
// folder's origin, and the top-level, common-directory and origin URL reads made inside such a repository, through to the
// real git. The fake gh answers `repo view` of a github.com origin URL with the id R_<name> and that owner/name, a board listing that
// names an owner `tracker.boards` holds with that owner's page, `api users/<owner> --jq .type` with User, and a card's
// issue read with its state in `tracker.issues`, whose cards have no comments. With `ownerQuota` that owner read is refused,
// and the `rate_limit` probe answers that the REST allowance is spent until RESET_SECONDS. Each of `linked` is a linked
// worktree of the project folder beside it, under that name, whose top-level and common-directory reads pass to the real git.
// `listing` is given the project folder's name, its path and `enrolled`.
/** @param {import('node:test').TestContext} t @param {{ listing: (name: string, root: string, enrolled: boolean) => unknown, enrolled?: boolean, hc?: Record<string, string | string[]> | ((main: string) => Record<string, string | string[]>), text?: string, login?: string | null, codexHooks?: (root: string) => unknown, accountHome?: string, reportedCodexHome?: string, repository?: { branches: number[], worktrees: number[] }, projects?: string[], linked?: string[], ownerQuota?: boolean, useRealGit?: boolean, recordGitCwd?: boolean, privateCommands?: boolean, ownerType?: 'User' | 'Organization', tracker?: { nodes: any[], comments: Record<number, string[]>, drafts: { number: number, headRefName: string }[], boards?: Record<string, any>, issues?: Record<number, string>, emptyMergedHead?: string } }}options any because typed tracker nodes fail tsc where `content` is null or an untyped record and the fake reads `content.number` */
export function wireFixture(t, { listing, hc = {}, text = settingsText({ coordinator: { model: 'sonnet', effort: 'high' } }),
  login = 'octocat\n', codexHooks, accountHome = '', reportedCodexHome, repository = { branches: [], worktrees: [] }, projects = [], enrolled = false, linked = [], ownerQuota = false,
  useRealGit = false, recordGitCwd = false, privateCommands = false, ownerType = 'User', tracker = { nodes: [], comments: {}, drafts: [] } }) {
  // eslint-disable-next-line no-restricted-syntax -- plain realpath: uncompared, test project folder only joined and written under, and echoed by its own fakes
  const root = join(realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-wire-'))), 'Wire Project');
  const realGit = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
  const gitEnv = { GIT_CONFIG_GLOBAL: join(dirname(root), 'no-global-config'), GIT_CONFIG_NOSYSTEM: '1',
    GIT_ALLOW_PROTOCOL: 'file', GIT_TERMINAL_PROMPT: '0' };
  // Automatic maintenance is off, as in pinGit.
  const git = privateCommands ? (cwd, ...args) => execFileSync(realGit, ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'maintenance.auto=false', ...args],
    { cwd, env: gitEnv, encoding: 'utf8' }).trim() : pinGit;
  const main = git(committedRoot(root, git), 'rev-parse', 'refs/heads/main');
  const clones = projects.map((name) => {
    const clone = committedRoot(projectFolder(root, name, enrolled), git, { [WORKFLOW_CAPABILITIES]: BOUND_CAPABILITIES });
    git(clone, 'remote', 'add', 'origin', `https://github.com/${ENROLLED_OWNER}/${name}.git`);
    return clone;
  });
  const worktrees = linked.map((name) => {
    const worktree = join(dirname(root), name);
    git(root, 'worktree', 'add', '--detach', worktree);
    return worktree;
  });
  const hcReplies = typeof hc === 'function' ? hc(main) : hc;
  const bin = join(dirname(root), 'bin');
  mkdirSync(bin);
  const log = join(dirname(root), 'calls.jsonl');
  t.after(() => {
    writable(dirname(root));
    rmSync(dirname(root), { recursive: true, force: true });
  });
  // `name` is the file, `dir` its folder and `tool` the name its calls are recorded under.
  const fake = (name, answer, recordCall = true, { dir = bin, tool = name } = {}) => {
    const recordCwd = tool === 'codex' || (tool === 'git' && recordGitCwd);
    const recordHome = tool === 'codex';
    const source = [`#!${process.execPath}`, `const args = process.argv.slice(2);`,
      `const record = (entry) => require('node:fs').appendFileSync(${JSON.stringify(log)}, JSON.stringify(entry) + '\\n');`,
      recordCall ? `record({ tool: ${JSON.stringify(tool)}, args${recordCwd ? ', cwd: process.cwd()' : ''}${recordHome ? ', codexHome: process.env.CODEX_HOME' : ''} });` : '', answer].join('\n');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, name), `${source}\n`);
    chmodSync(join(dir, name), 0o755);
  };
  const jobs = gitFor(text, [], { root, ...repository });
  const branchRead = ['for-each-ref', '--format=%(refname)', 'refs/heads/job/'];
  const worktreeRead = ['worktree', 'list', '--porcelain'];
  const worktreeReadNul = [...worktreeRead, '-z'];
  fake('git', `const line = args.join(' ');
const say = (text) => process.stdout.write(text);
const originRead = args[0] === '-C' && args.slice(2).join(' ') === 'config --get remote.origin.url';
const inClone = ${JSON.stringify([...clones, ...worktrees])}.includes(process.cwd()) && (line.includes('--show-toplevel') || line.includes('--git-common-dir') || line.startsWith('remote get-url '));
if (process.env.FABRAIK_TEST_FOLLOW_MAIN_GIT === '1' || originRead || inClone || line.includes('--end-of-options') || ['merge-base', 'cat-file'].includes(args[0]) || line === 'rev-parse --show-object-format') {
  const done = require('node:child_process').spawnSync(${JSON.stringify(realGit)}, args, { input: require('node:fs').readFileSync(0), maxBuffer: 64 * 1024 * 1024 });
  process.stdout.write(done.stdout);
  process.stderr.write(done.stderr);
  process.exit(done.status ?? 1);
}
else if (line.includes('--local-env-vars')) say('GIT_DIR\\n');
else if (line.includes('--git-common-dir')) say(${JSON.stringify(`${join(root, '.git')}\n`)});
else if (line.includes('--show-toplevel')) say(${JSON.stringify(`${root}\n`)});
else if (${Boolean(codexHooks)} && line === ${JSON.stringify(`-C ${root} config --type=bool core.fileMode`)}) say('true\\n');
else if (line.startsWith('fetch')) say('');
else if (line.startsWith('rev-parse --verify')) say(${JSON.stringify(`${OID}\n`)});
else if (args[0] === 'ls-tree') say('100644\\n');
else if (args[0] === 'show') say(${JSON.stringify(text)});
else if (line === ${JSON.stringify(branchRead.join(' '))}) say(${JSON.stringify(jobs(branchRead))});
else if (line === ${JSON.stringify(worktreeRead.join(' '))}) say(${JSON.stringify(jobs(worktreeRead))});
else if (line === ${JSON.stringify(worktreeReadNul.join(' '))}) say(${JSON.stringify(jobs(worktreeReadNul))});
else { process.stderr.write('fake git: unexpected ' + line); process.exit(1); }`);
  fake('herdr-app', `process.stdout.write(args[0] === 'ls' ? ${JSON.stringify(JSON.stringify(listing(basename(root), root, enrolled)))} : '{}');`);
  fake('hc', `const replies = ${JSON.stringify(hcReplies)};
const key = [args.join(':'), args[0]].find((name) => replies[name] !== undefined);
let reply = key === undefined ? '' : replies[key];
if (Array.isArray(reply)) {
  const fs = require('node:fs');
  const counter = require('node:path').join(${JSON.stringify(bin)}, 'hc-' + encodeURIComponent(key) + '.count');
  const used = fs.existsSync(counter) ? Number(fs.readFileSync(counter, 'utf8')) : 0;
  fs.writeFileSync(counter, String(used + 1));
  reply = reply[Math.min(used, reply.length - 1)];
}
process.stdout.write(reply);`);
  const codexInstall = join(dirname(root), 'mise', 'installs', 'codex', '0.171.0');
  if (codexHooks) fake('mise', `process.stdout.write(args[0] === 'which' ? ${JSON.stringify(join(codexInstall, 'bin', 'codex'))} : args[0] === 'where' ? ${JSON.stringify(codexInstall)} : '');`, false);
  // The account switcher prints the folder `accountHome` names, or nothing for the default Codex home, which exists
  // because a Codex home must be an existing folder.
  if (codexHooks) mkdirSync(join(dirname(root), '.codex'));
  if (codexHooks) fake('omarchy-agent-account-home', `process.stdout.write(${JSON.stringify(accountHome ? `${accountHome}\n` : '')});`);
  // A `codex` on PATH is never the one the preflight runs.
  if (codexHooks) fake('codex', 'process.exit(1);', true, { tool: 'codex-decoy' });
  if (codexHooks) fake('codex', `const hooks = ${JSON.stringify(codexHooks(root))};
const lines = require('node:readline').createInterface({ input: process.stdin });
lines.on('line', (line) => {
  const message = JSON.parse(line);
  record({ tool: 'codex-rpc', message });
  const reply = (result) => process.stdout.write(JSON.stringify({ id: message.id, result }) + '\\n');
  if (message.method === 'initialize') {
    reply({ userAgent: \`\${message.params.clientInfo.name}/0.171.0 (fixture)\`, codexHome: ${reportedCodexHome === undefined ? 'process.env.CODEX_HOME' : JSON.stringify(reportedCodexHome)}, platformFamily: 'unix', platformOs: 'linux' });
  } else if (message.method === 'hooks/list') {
    if (hooks === null) process.exit(1);
    reply(hooks);
  } else if (message.method !== 'initialized') {
    process.exit(1);
  }
});`, true, { dir: join(codexInstall, 'bin') });
  const boards = tracker.boards ?? {};
  const issueStates = tracker.issues ?? {};
  const boardNumbers = Object.values(boards).flatMap((page) => Object.values(page.data)[0].projectV2.items.nodes.map(({ content }) => content.number));
  const details = Object.fromEntries([...boardNumbers, ...Object.keys(issueStates).map(Number)].map((number) => [number, cardDetail(number, [])]));
  Object.assign(details, Object.fromEntries(tracker.nodes.map(({ content }) => [content.number, cardDetail(content.number, tracker.comments[content.number] ?? [])])));
  const replies = { board: leanBoardPage(tracker.nodes), boards, issueStates, issues: issuesPage([]), details, drafts: tracker.drafts,
    emptyMergedHead: tracker.emptyMergedHead };
  const trackerAnswer = `const replies = ${JSON.stringify(replies)};
const query = args.find((arg) => arg.startsWith('query=')) ?? '';
const say = (value) => process.stdout.write(JSON.stringify(value));
if (args[0] === 'api' && args[1] === 'rate_limit') say({ resources: { graphql: { limit: 5000, remaining: 4999, reset: 1 }, core: ${JSON.stringify(ownerQuota ? { limit: 5000, remaining: 0, reset: RESET_SECONDS } : { limit: 5000, remaining: 4999, reset: 1 })} } });
else if (args.join(' ') === 'api user --jq .login') {
  const login = ${JSON.stringify(login)};
  if (login === null) { process.stderr.write('fake gh: login unavailable'); process.exit(1); }
  process.stdout.write(login);
}
else if (args[0] === 'pr' && args[1] === 'list' && args.includes('--draft')) say(replies.drafts);
else if (replies.emptyMergedHead && args[0] === 'pr' && args[1] === 'list' &&
  args[args.indexOf('--head') + 1] === replies.emptyMergedHead && args[args.indexOf('--state') + 1] === 'merged') say([]);
else if (args[0] === 'api' && /^users\\/[^/]+$/.test(args[1]) && args.slice(2).join(' ') === '--jq .type') {
  if (${ownerQuota}) { process.stderr.write('gh: API rate limit exceeded for user ID 12345. (HTTP 403)'); process.exit(1); }
  process.stdout.write(${JSON.stringify(ownerType + '\n')});
}
else if (args.slice(0, 5).join(' ') === 'repo view --json id,nameWithOwner,defaultBranchRef --' && args.length === 6
  && /^https:\\/\\/github\\.com\\/[^/]+\\/[^/]+\\.git$/.test(args[5])) {
  const [owner, name] = args[5].slice('https://github.com/'.length, -'.git'.length).split('/');
  say({ id: 'R_' + name, nameWithOwner: owner + '/' + name, defaultBranchRef: { name: 'main' } });
}
else if (args[0] === 'issue' && args[1] === 'view' && replies.issueStates[args[2]] !== undefined) say({ state: replies.issueStates[args[2]] });
else if (query.includes('fragment CardDetails')) say({ data: { repository: Object.fromEntries([...query.matchAll(/\\bi(\\d+): issue\\(number:/g)].map(([, n]) => ['i' + n, replies.details[n] ?? null])) } });
else if (/\\bissues\\(/.test(query)) say(replies.issues);
else if (/\\bprojectV2\\(number:/.test(query) && /\\bitems\\(first:/.test(query) && !args.some((arg) => arg.startsWith('endCursor='))) say(replies.boards[/\\blogin:"([^"]+)"/.exec(query)?.[1]] ?? replies.board);
else { process.stderr.write('fake gh: unexpected ' + args.join(' ')); process.exit(1); }`;
  fake('gh', trackerAnswer);
  const calls = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);
  const run = (args, env = {}, cwd = root, command = COMMAND, timeout = 20_000) => spawnSync(process.execPath, [command, ...args], { cwd, encoding: 'utf8', timeout,
    // The temporary folder variables pass through so the command writes inside the run's own folder.
    env: { PATH: privateCommands ? bin : `${bin}:/usr/bin:/bin`, HOME: dirname(root), TMPDIR: process.env.TMPDIR, TMP: process.env.TMP, TEMP: process.env.TEMP,
      BOARD_TOOLKIT_GH: JSON.stringify([join(bin, 'gh')]), ...(privateCommands ? gitEnv : {}), ...env,
      FABRAIK_TEST_FOLLOW_MAIN_GIT: useRealGit || args[0] === 'follow-main' ? '1' : undefined } });
  return { root, main, calls, run, fake, git, realGit, trackerAnswer };
}

export const DELIVERY_REPO = 'example/one';
export const DELIVERY_ID = 'R_kgDO/fabraik-947';
export const DELIVERY_ORIGIN = 'https://github.com/example/one.git';
export const DELIVERY_LOCK_LEAF = '683c0e8bf0d96e4a52ac6df91d99f17cc0e0cc5a233dc106aad1d1685513f8b0';

export const DELIVERY_FIELDS = 'number,url,state,isDraft,isCrossRepository,headRefName,headRefOid,baseRefName,autoMergeRequest,mergedAt,mergeCommit';

const WATCH_RECORD = 'f2d370c2dba7ae00.json';
export const READY = ['--delivery-ready', '1'];

export const OPEN_PR = {
  number: 17, url: 'https://github.com/example/one/pull/17', state: 'OPEN', isDraft: false, isCrossRepository: false,
  headRefName: 'job/17', headRefOid: OID, baseRefName: 'main', autoMergeRequest: null, mergedAt: null, mergeCommit: null,
};

export function deliveryWorld(t, { previous = OPEN_PR } = {}) {
  // eslint-disable-next-line no-restricted-syntax -- plain realpath: uncompared, test scratch folder only joined and written under
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'delivery-state-')));
  t.after(() => rmSync(scratch, { force: true, recursive: true }));
  const accountHome = join(scratch, 'account');
  const lockRoot = join(scratch, 'lanes');
  const durableDir = join(accountHome, '.local', 'state', 'fabraik-merge-watch');
  const durable = join(durableDir, `delivery-${DELIVERY_LOCK_LEAF}.json`);
  let nextHolderPid = 4101;
  /** @type {Map<number, string | undefined>} */
  const holderProcesses = new Map();
  const readProcessStart = (target) => {
    if (!holderProcesses.has(target)) return coordinator.deliveryProcessStart(target);
    const start = holderProcesses.get(target);
    if (start !== undefined) return start;
    throw Object.assign(new Error('no such fixture holder'), { code: 'ESRCH' });
  };
  const signalProcess = (target, signal) => {
    assert.equal(signal, 0, 'the holder probe sends no signal');
    if (holderProcesses.has(target)) readProcessStart(target);
    else process.kill(target, signal);
  };
  const watchStateDir = join(accountHome, 'xdg', 'fabraik-merge-watch');
  const watchFile = join(watchStateDir, WATCH_RECORD);
  const notifications = new EventEmitter();
  const originalRepo = join(scratch, 'one');
  const otherRepo = join(scratch, 'two');
  for (const folder of [lockRoot, accountHome, watchStateDir, originalRepo, otherRepo]) mkdirSync(folder, { mode: 0o700, recursive: true });
  let now = Date.parse(RUN_AT);
  let provider = previous;
  let differentPull = { ...OPEN_PR, number: 18, url: 'https://github.com/example/one/pull/18' };
  /** @type {Set<{ address: string, until: number, resolve: () => void }>} */
  const sleeps = new Set();
  const sleepCalls = [];
  const tick = (ms) => {
    now += ms;
    for (const sleeper of sleeps) if (sleeper.until <= now) sleeper.resolve();
  };
  const observed = async (predicate) => {
    const signal = AbortSignal.timeout(5000);
    while (!predicate()) await once(notifications, 'receipt', { signal });
  };
  /** @type {Map<string, { state?: string, labels: Record<string, string>, [field: string]: unknown }>} */
  const terminals = new Map();
  /** @type {{ address: string, phase: string, reason?: string, repo?: string, pr?: number }[]} */
  const labels = [];
  /** @type {{ at: number, address: string, args: string[] }[]} */
  const reads = [];
  const emit = () => notifications.emit('receipt');
  /** @type {{ pid: number, ppid: number, started: string, args: string }[]} */
  const watchProcesses = [];
  const hc = async (args) => {
    const [command, address, label] = args;
    // Keep the wire-format expectation independent of the production validator.
    assert.match(address, /^t[1-9][0-9bcdfghjkmnpqrstvwxyz]*$/, args.join(' '));
    const terminal = terminals.get(address);
    if (command === 'get') {
      assert.deepEqual(args, ['get', address, '--json']);
      return terminal ? { code: 0, stdout: JSON.stringify(terminal), stderr: '' } : { code: 1, stdout: '', stderr: 'no such terminal' };
    }
    assert.equal(command, 'label');
    assert.ok(terminal, 'a disappeared native terminal can receive no label');
    assert.ok(label?.startsWith('fabraik.delivery='), args.join(' '));
    const value = label.slice('fabraik.delivery='.length);
    if (value) {
      const state = JSON.parse(value);
      terminal.labels['fabraik.delivery'] = value;
      labels.push({ address, ...state });
    } else {
      delete terminal.labels['fabraik.delivery'];
    }
    emit();
    return { code: 0, stdout: '', stderr: '' };
  };

  function job(card, { address = `t${card}`, parent = 't1', codex = false, repo = DELIVERY_REPO, simulatedHolder = false,
    pid = simulatedHolder ? ++nextHolderPid : process.pid, terminalPid = process.pid, watchDir = watchStateDir, head = OID, thread = SESSION,
    fetched = settingsText() } = {}) {
    if (simulatedHolder) holderProcesses.set(pid, '101');
    const root = repo === DELIVERY_REPO ? originalRepo : otherRepo;
    const id = repo === DELIVERY_REPO ? DELIVERY_ID : 'R_example_two';
    const origin = repo === DELIVERY_REPO ? DELIVERY_ORIGIN : 'https://github.com/example/two.git';
    const worktree = join(root, 'jobs', String(card));
    mkdirSync(join(worktree, '.agents'), { recursive: true });
    mkdirSync(join(root, '.agents'), { recursive: true });
    writeFileSync(join(worktree, '.agents', 'factory-settings.json'), settingsText());
    writeFileSync(join(root, '.agents', 'factory-settings.json'), settingsText());
    const terminal = {
      address, state: 'live', cwd: root, created_ms: now + card, parent, pid: terminalPid,
      ...(codex ? {} : { foreground: { name: 'claude', cwd: worktree } }),
      status: { state: 'idle' }, labels: {
        'fabraik.role': 'job', 'fabraik.card': String(card), 'fabraik.runstart': RUN_AT,
        ...(codex ? { 'fabraik.runtime': 'codex' } : { 'fabraik.session': SESSION }),
      },
    };
    terminals.set(address, terminal);
    const gitCalls = [];
    const worktrees = gitFor(fetched, gitCalls, { root, registered: [{ path: worktree, branch: `refs/heads/job/${card}`, head }] });
    const gitExec = (args) => {
      if (args[0] === 'remote' && args[1] === 'get-url' && args.at(-1) === 'origin') return origin + '\n';
      if (args[0] === 'rev-parse' && args.includes('--show-toplevel')) return worktree + '\n';
      if (args[0] === 'symbolic-ref' && args.includes('HEAD')) return (args.includes('--short') ? `job/${card}` : `refs/heads/job/${card}`) + '\n';
      if (args.includes('rev-parse') && args.at(-1) === 'HEAD') return head + '\n';
      return worktrees(args);
    };
    const ghExec = (args) => {
      if (args[0] === 'repo') {
        assert.deepEqual(args, ['repo', 'view', '--json', 'id,nameWithOwner,defaultBranchRef', '--', origin]);
        return JSON.stringify({ id, nameWithOwner: repo, defaultBranchRef: { name: 'main' } });
      }
      const number = Number(args[4]);
      assert.deepEqual(args, ['pr', 'view', '--repo', `github.com/${repo}`, String(number), '--json', DELIVERY_FIELDS]);
      assert.ok(number === 17 || number === 18);
      reads.push({ at: now, address, args });
      emit();
      if (number === 18) return JSON.stringify(differentPull);
      return typeof provider === 'string' ? provider : JSON.stringify(provider);
    };
    let stop = Promise.withResolvers();
    const output = [];
    const dependencies = {
      cwd: worktree, root, lockRoot, accountHome, watchStateDir: watchDir, pid,
      env: { HC_TERMINAL_ID: address, ...(codex ? { CODEX_THREAD_ID: thread } : {}) },
      ghExec, gitExec, hc,
      readLiveCodexBinding: async ({ root: boundRoot }) => {
        assert.equal(boundRoot, root);
        assert.equal(codex, true);
        return { version: 1, root, repositoryId: id, card, runStart: RUN_AT, terminalAddress: address,
          terminalCreatedMs: terminal.created_ms, parentAddress: parent, threadId: thread };
      },
      readProcessTable: () => [...watchProcesses], readProcessStart, signalProcess,
      now: () => now,
      sleep: (ms, _value, options) => new Promise((resolve, reject) => {
        const signal = options?.signal;
        if (signal?.aborted) { reject(signal.reason); return; }
        const done = () => {
          sleeps.delete(sleeper);
          signal?.removeEventListener('abort', abort);
          resolve(undefined);
        };
        const abort = () => {
          sleeps.delete(sleeper);
          reject(signal.reason);
        };
        const sleeper = { address, until: now + ms, resolve: done };
        signal?.addEventListener('abort', abort, { once: true });
        sleeps.add(sleeper);
        sleepCalls.push(address);
        emit();
      }),
      output: { log: (line) => output.push(line), error: (line) => output.push(line) },
      untilSignal: () => stop.promise,
    };
    const run = (args, overrides = {}) => mergeWatch(args, { ...dependencies, ...overrides });
    const go = (args, overrides = {}) => {
      const operation = { done: false, result: run(args, overrides) };
      void operation.result.then(() => { operation.done = true; emit(); }, () => { operation.done = true; emit(); });
      return operation;
    };
    const history = () => labels.filter((label) => label.address === address);
    const waitLabel = (reason) => observed(() => history().some((label) => label.reason === reason));
    const exitHolder = () => { holderProcesses.set(pid, undefined); };
    const restart = () => {
      stop = Promise.withResolvers();
      if (simulatedHolder) holderProcesses.set(pid, '202');
    };
    return { address, terminal, root, worktree, ghExec, run, go, history, waitLabel, output, stop: () => stop.resolve('SIGTERM'), exitHolder, restart };
  }
  return {
    job, scratch, repository: originalRepo, lockRoot, durable, durableDir, watchStateDir, watchFile, watchProcesses, terminals, reads, tick, observed,
    sleeping: (job, through = 0) => [...sleeps].some((sleeper) => sleeper.address === job.address && sleeper.until >= now + through),
    sleepCount: (job) => sleepCalls.filter((address) => address === job.address).length,
    setProvider: (reply) => { provider = reply; },
    setNextBranch: (branch) => { differentPull = { ...differentPull, headRefName: branch }; },
  };
}

export async function nodeProcessFixture(t, { root }, scriptArg, ...args) {
  const scriptPath = join(root, scriptArg);
  mkdirSync(dirname(scriptPath));
  writeFileSync(scriptPath, 'setInterval(() => {}, 1000);\nprocess.send("ready");\n');
  const child = spawn(process.execPath, ['--no-warnings', scriptArg, ...args],
    { cwd: root, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
  t.after(() => { child.kill('SIGKILL'); });

  const timeout = AbortSignal.timeout(5000);
  const wait = new AbortController();
  const signal = AbortSignal.any([timeout, wait.signal]);
  try {
    const [message] = await Promise.race([
      once(child, 'message', { signal }),
      once(child, 'exit', { signal }).then(([code, exitSignal]) => {
        throw new Error(`Node fixture ${scriptArg} exited before readiness (code ${code}, signal ${exitSignal})`);
      }),
    ]);
    assert.equal(message, 'ready', `Node fixture ${scriptArg} sent an unexpected readiness message`);
  } catch (error) {
    if (timeout.aborted) throw new Error(`Timed out waiting for Node fixture ${scriptArg} readiness`, { cause: error });
    throw error;
  } finally {
    wait.abort();
  }

  const pid = child.pid;
  assert.ok(pid, `the ready Node fixture ${scriptArg} has a PID`);
  return { pid, child };
}

export const WIRE_COORDINATOR_GET = { 'get:t0:--json': JSON.stringify({ ...liveRecord({ foregroundPid: 100 }), address: 't0' }) };

export const ENROLLED_OWNER = 'enrolled-owner';
// The GitHub repository of the enrolled clone `enrolled`.
export const MERGE_REPO = `${ENROLLED_OWNER}/enrolled`;

// The card labels a fixture Home's list records for an enrolled project, one per kind. The coordinator reads them from the
// entry where the clone's fetched main declares no card kinds file.
export const HOME_KIND_LABELS = { epic: 'epic', feature: 'enhancement', task: 'task', bug: 'bug', docs: 'documentation' };

// The wire home's project `name`: beside the home, or with `enrolled` in its projects folder, where a start can launch it.
/** @param {string} home @param {string} name @param {boolean} [enrolled] */
export const projectFolder = (home, name, enrolled = false) => (enrolled ? join(home, 'projects', name) : join(dirname(home), name));
// With `enrolled`, a wire home list entry records the repository ID R_<name> the fake gh gives its origin.
/** @param {string} name @param {boolean} enrolled */
const enrolledId = (name, enrolled) => (enrolled ? { repositoryId: `R_${name}` } : {});

// The wire home's Herdr listing: the home space holding the Coordinator t0, and the enrolled clone's space with tab job 5.
/** @param {string} name @param {string} root @param {boolean} [enrolled] */
export const homeListing = (name, root, enrolled = false) => ({ spaces: [withCoordinator(space('sphome', name, [], null, root)),
  space('spenrolled', 'enrolled', [['tbjob5', 'job 5']], null, projectFolder(root, 'enrolled', enrolled))] });
// The wire home's list: `enrolled`, coordinated, on board 7 of the enrolled owner, and `idle`, an entry it does not coordinate.
// With `enrolled`, each entry is at its projectFolder there and records its repository ID.
/** @param {string} home @param {boolean} [enrolled] */
export function writeHomeList(home, enrolled = false) {
  const entry = (name, project) => ({ name, path: projectFolder(home, name, enrolled), repository: `${ENROLLED_OWNER}/${name}`,
    ...enrolledId(name, enrolled), board: { tracker: 'github', owner: ENROLLED_OWNER, project } });
  mkdirSync(join(home, '.agents'), { recursive: true });
  writeFileSync(join(home, '.agents', 'home-projects.json'), JSON.stringify({ projects: [{ ...entry('enrolled', 7), coordinated: true, cardKinds: { labels: HOME_KIND_LABELS } }, entry('idle', 8)] }));
}
// The wire home's list naming each given project, in order, all coordinated; `enrolled` places them as writeHomeList does.
/** @param {string} home @param {string[]} names @param {boolean} [enrolled] */
export function writeCoordinatedList(home, names, enrolled = false) {
  const projects = names.map((name, index) => ({ name, path: projectFolder(home, name, enrolled), repository: `${ENROLLED_OWNER}/${name}`,
    ...enrolledId(name, enrolled), board: { tracker: 'github', owner: ENROLLED_OWNER, project: 7 + index }, coordinated: true, cardKinds: { labels: HOME_KIND_LABELS } }));
  mkdirSync(join(home, '.agents'), { recursive: true });
  writeFileSync(join(home, '.agents', 'home-projects.json'), JSON.stringify({ projects }));
}

export const NO_TERMINALS = JSON.stringify({ hidden_finished: 0, machines: [], terminals: [] });

// Herdr 0.1.23, Codex 0.177.4: identity values replaced; keys, missing foreground and status as captured.
const CAPTURED_CODEX_0177_WORKING = {
  address: 't5',
  argv: ['codex'],
  cols: 200,
  created_ms: 1795000000000,
  cwd: '/fixture/home',
  die_with_parent: true,
  exit_code: null,
  finished_ms: null,
  identity: 'fixture-identity',
  keep: false,
  labels: { where: 'fixture-where' },
  name: 'fixture-job',
  notify: false,
  parent: 't99',
  pid: 4242,
  reason: null,
  reported: true,
  rm: false,
  rows: 120,
  screen: 'exact',
  signal: null,
  state: 'live',
  status: { app: 'codex', state: 'working' },
  status_ms: 1795000000000,
  template: null,
  title: 'fixture-title',
  turn: 0,
};
const CAPTURED_CODEX_0177_WORKING_ROW = {
  address: 't5',
  agent: 'codex',
  cwd: '/fixture/home',
  name: 'fixture-job',
  parent: 't99',
  state: 'live',
  status: 'working',
  turn: 0,
  where: 'fixture-where',
};
const CAPTURED_CODEX_0177_DONE = {
  address: 't5',
  argv: ['codex'],
  cols: 200,
  created_ms: 1795000000000,
  cwd: '/fixture/home',
  die_with_parent: true,
  exit_code: null,
  finished_ms: null,
  identity: 'fixture-identity',
  keep: false,
  labels: { where: 'fixture-where' },
  name: 'fixture-job',
  notify: false,
  parent: 't99',
  pid: 4242,
  reason: null,
  reported: true,
  rm: false,
  rows: 120,
  screen: 'exact',
  signal: null,
  state: 'live',
  status: { app: 'codex', state: 'done' },
  status_ms: 1795000000000,
  template: null,
  title: 'fixture-title',
  turn: 1,
};
const CAPTURED_CODEX_0177_DONE_ROW = {
  address: 't5',
  agent: 'codex',
  cwd: '/fixture/home',
  name: 'fixture-job',
  parent: 't99',
  state: 'live',
  status: 'done',
  turn: 1,
  where: 'fixture-where',
};

// The idle record carries its own capture times: its status time is later than its creation time.
export const CAPTURED_CODEX_0177_IDLE = {
  address: 't5',
  argv: ['codex'],
  cols: 200,
  created_ms: 1795000000000,
  cwd: '/fixture/home',
  die_with_parent: true,
  exit_code: null,
  finished_ms: null,
  identity: 'fixture-identity',
  keep: false,
  labels: {},
  name: 'fixture-job',
  notify: false,
  parent: 't99',
  pid: 4242,
  reason: null,
  reported: true,
  rm: false,
  rows: 120,
  screen: 'exact',
  signal: null,
  state: 'live',
  status: { app: 'codex', state: 'idle' },
  status_ms: 1795000001000,
  template: null,
  title: 'fixture',
  turn: 0,
};

// Herdr 0.1.21, Claude Code 2.1.328: identity values replaced; keys, foreground and status as captured.
const CAPTURED_CLAUDE_2_1_328_DONE = {
  address: 't5',
  argv: ['claude', '--model', 'haiku', '--session-id', 'fixture-session-done', 'fixture-prompt'],
  cols: 200,
  created_ms: 1795000000000,
  cwd: '/fixture/home',
  die_with_parent: false,
  exit_code: null,
  finished_ms: null,
  foreground: { argv: ['/fixture/claude-bin/claude', '--model', 'haiku', '--session-id', 'fixture-session-done', 'fixture-prompt'], cwd: '/fixture/home', name: 'claude', pid: 4243 },
  identity: 'fixture-identity',
  keep: true,
  labels: { 'fabraik.card': 'fixture-card', 'fabraik.role': 'job', 'fabraik.runstart': '2026-01-01T00:00:00Z', 'fabraik.session': 'fixture-session-done', 'herdr.space': 'fixture-space', 'herdr.tab': 'fixture-tab' },
  name: 'fixture-job',
  notify: true,
  parent: 't99',
  pid: 4243,
  reason: null,
  reported: true,
  rm: false,
  rows: 120,
  screen: 'exact',
  signal: null,
  state: 'live',
  status: { app: 'claude-code', state: 'done' },
  status_ms: 1795000004000,
  template: null,
  title: 'fixture-title',
  turn: 1,
};
const CAPTURED_CLAUDE_2_1_328_DONE_ROW = {
  address: 't5',
  agent: 'claude-code',
  cwd: '/fixture/home',
  name: 'fixture-job',
  parent: 't99',
  state: 'live',
  status: 'done',
  turn: 1,
};
const CAPTURED_CLAUDE_2_1_328_BLOCKED = {
  address: 't5',
  argv: ['claude', '--model', 'haiku', '--session-id', 'fixture-session-blocked', 'fixture-prompt'],
  cols: 200,
  created_ms: 1795000000000,
  cwd: '/fixture/home',
  die_with_parent: false,
  exit_code: null,
  finished_ms: null,
  foreground: { argv: ['/fixture/claude-bin/claude', '--model', 'haiku', '--session-id', 'fixture-session-blocked', 'fixture-prompt'], cwd: '/fixture/home', name: 'claude', pid: 4243 },
  identity: 'fixture-identity',
  keep: true,
  labels: { 'fabraik.role': 'fixture-role', 'herdr.space': 'fixture-space', 'herdr.tab': 'fixture-tab', where: 'fixture-where' },
  name: 'fixture-job',
  notify: true,
  parent: 't99',
  pid: 4243,
  reason: null,
  reported: true,
  rm: false,
  rows: 120,
  screen: 'exact',
  signal: null,
  state: 'live',
  status: { app: 'claude-code', kind: 'question', msg: 'fixture-message', state: 'blocked' },
  status_ms: 1795000003000,
  template: null,
  title: 'fixture-title',
  turn: 1,
};
const CAPTURED_CLAUDE_2_1_328_BLOCKED_ROW = {
  address: 't5',
  agent: 'claude-code',
  cwd: '/fixture/home',
  name: 'fixture-job',
  parent: 't99',
  state: 'live',
  status: 'blocked',
  turn: 1,
  where: 'fixture-where',
};

/** @typedef {Record<string, unknown> & { status: { state: string, app?: string }, foreground?: { name: string, pid: number } | null }} CapturedDetail */
// Herdr terminal records captured from real runs, each stamped with the Herdr version, runtime and runtime version it came
// from: `detail` is the `hc get --json` record and `row` its `hc ls --json` row, undefined where the row was not captured.
// Sanitized as docs/TESTING-STRATEGY.md "Captured runtime records" says.
/** @type {{ herdr: string, runtime: 'claude' | 'codex', version: string, detail: CapturedDetail, row?: Record<string, unknown> }[]} */
export const CAPTURED_RECORDS = [
  { herdr: '0.1.23', runtime: 'codex', version: '0.177.4', detail: CAPTURED_CODEX_0177_WORKING, row: CAPTURED_CODEX_0177_WORKING_ROW },
  { herdr: '0.1.23', runtime: 'codex', version: '0.177.4', detail: CAPTURED_CODEX_0177_IDLE },
  { herdr: '0.1.23', runtime: 'codex', version: '0.177.4', detail: CAPTURED_CODEX_0177_DONE, row: CAPTURED_CODEX_0177_DONE_ROW },
  { herdr: '0.1.21', runtime: 'claude', version: '2.1.328', detail: CAPTURED_CLAUDE_2_1_328_DONE, row: CAPTURED_CLAUDE_2_1_328_DONE_ROW },
  { herdr: '0.1.21', runtime: 'claude', version: '2.1.328', detail: CAPTURED_CLAUDE_2_1_328_BLOCKED, row: CAPTURED_CLAUDE_2_1_328_BLOCKED_ROW },
];
export const capturedName = ({ herdr, runtime, version, detail }) => `Herdr ${herdr}, ${runtime} ${version}, ${detail.status.state}`;

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// The record a reader sees for a captured hook record: the captured keys in captured order, each `kept` key with its captured
// value and every other key with the fixture's value, recursing into plain objects present in both. A key present in only one
// of the two, or an object on one side only, throws, so the captured key set is the real writer's and the fixture's must
// equal it.
export function capturedShape(captured, fixture, kept, path = '') {
  const shaped = {};
  for (const key of Object.keys(captured)) {
    const at = `${path}${key}`;
    if (!(key in fixture)) throw new Error(`captured record key ${at} has no fixture value`);
    if (!kept.includes(key) && isPlainObject(captured[key]) !== isPlainObject(fixture[key])) throw new Error(`captured record key ${at} is an object on one side only`);
    shaped[key] = kept.includes(key) ? captured[key]
      : isPlainObject(captured[key]) && isPlainObject(fixture[key]) ? capturedShape(captured[key], fixture[key], kept, `${at}.`) : fixture[key];
  }
  for (const key of Object.keys(fixture)) {
    if (!(key in captured)) throw new Error(`fixture key ${path}${key} is not in the captured record`);
  }
  return shaped;
}

// The schema version the binding reader selects its schema by and the runtime the witness reader selects session validation by.
// Every other field is cross-checked against the fixture's paths, process, terminal or checkout identities, so it is overlaid.
export const CAPTURED_KEPT = ['version', 'runtime'];

const CAPTURED_CLAUDE_WITNESS = { version: 1, root: '/fixture/project-2', origin: 'fixture/project-2', card: 7, terminalAddress: 't7', terminalCreatedMs: 1795000020000, parentAddress: 't99', launchFolder: '/fixture/home', runStart: '2026-01-01T02:00:00Z', runtime: 'claude', sessionId: 'fixture-session-witness', worktree: { path: '/fixture/jobs/7', dev: '1', ino: '13', birthtimeNs: '1795000020000000000' }, gitAdmin: { path: '/fixture/admin/7', dev: '1', ino: '14', birthtimeNs: '1795000020000000000' } };
const CAPTURED_CODEX_WITNESS = { version: 1, root: '/fixture/project', origin: 'fixture/project', card: 5, terminalAddress: 't5', terminalCreatedMs: 1795000000000, parentAddress: 't99', launchFolder: '/fixture/home', runStart: '2026-01-01T00:00:00Z', runtime: 'codex', sessionId: 'fixture-thread-witness', worktree: { path: '/fixture/jobs/5', dev: '1', ino: '11', birthtimeNs: '1795000000000000002' }, gitAdmin: { path: '/fixture/admin/5', dev: '1', ino: '12', birthtimeNs: '1795000000000000001' } };
const CAPTURED_CODEX_BINDING_V2 = { version: 2, root: '/fixture/home', repositoryId: 'R_fixture', card: 6, runStart: '2026-01-01T00:00:31Z', terminalAddress: 't6', terminalCreatedMs: 1795000031000, parentAddress: 't99', threadId: 'fixture-thread-binding', projectRoot: '/fixture/project', spaceId: 'spfixture', tabId: 'tbfixture', workflow: '1111111111111111111111111111111111111111' };

// Records Fabraik's own hooks wrote on real runs, each stamped with the runtime and runtime version that ran the hook,
// read from the version field of that run's own session log, and assigned to the sweep table row that reads it.
export const CAPTURED_HOOK_RECORDS = [
  { kind: 'witness', runtime: 'codex', version: '0.177.4', row: 'codex working', record: CAPTURED_CODEX_WITNESS },
  { kind: 'binding', runtime: 'codex', version: '0.177.4', row: 'codex working', record: CAPTURED_CODEX_BINDING_V2 },
  { kind: 'witness', runtime: 'claude', version: '2.1.347', row: 'claude done', record: CAPTURED_CLAUDE_WITNESS },
];
export const hookName = ({ kind, runtime, version }) => `${kind} from ${runtime} ${version}`;

// A stand-in for the native Codex process proof: it records each call's record address, thread and Codex home, and throws once
// it has passed `passes` calls.
export const codexProcessProof = (passes = Infinity) => {
  /** @type {{ address: unknown, thread: unknown, codexHome: unknown }[]} */
  const calls = [];
  /** @param {{ native?: { address?: unknown }, thread?: unknown, codexHome?: unknown }} proof */
  const prove = ({ native, thread, codexHome }) => {
    calls.push({ address: native?.address, thread, codexHome });
    if (calls.length > passes) throw new Error('the native Codex process could not be proven');
    return () => {};
  };
  return { calls, prove };
};

export const WAKE_RECEIPT = '- 2026-12-03T10:13:43.514Z | job-cards | `["node","--test","scripts/lib/coordinator.test.mjs"]` | exit 0 | completed=2026-12-03T10:14:51.141Z | elapsedMs=67626.25972 | rerunReason=`null` | temp=empty | tests=unread | scope=root | head=b52a05635c722577f3b88e4786182737b665827f tree=dirty diff=6e4fc0cda26a1197';
export const WAKE_REPORT = 'The fixture job delivered and verified its change.';
export const WAKE_PARENT = 't99';
export const wakeHash = (text) => createHash('sha256').update(text, 'utf8').digest('hex');
// The retained monitor, supervised watcher and command use the same private file across process boundaries.
export function reconciliationFile(root, state, { address = 't9', space = 'spproject1', runtime = 'claude',
  created_ms = 1795089982000, heartbeat = Date.now(), commandId = SESSION } = {}) {
  const dir = join(state, 'fabraik-lead');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, `reconcile-${wakeHash(root)}.json`);
  const monitor = { address, created_ms, space, runtime, commandId, heartbeat, active: true };
  const initial = { version: 1, root, monitor, signals: [], pending: null, next: null, acknowledged: [], reservations: [], reports: [] };
  /** @param {object} [record] */
  const write = (record = initial) => writeFileSync(path, JSON.stringify(record), { mode: 0o600 });
  return { env: { XDG_STATE_HOME: state }, monitor, path, write, read: () => JSON.parse(readFileSync(path, 'utf8')) };
}

export function setReconciliationParent(job, { address, created_ms }) {
  job.details[address] = { ...job.details.t0, address, created_ms };
  delete job.details.t0;
  job.coordinatorAddresses = [address];
  job.startOptions.parent = address;
}

export const wakeBytes = (path) => existsSync(path) ? readFileSync(path, 'utf8') : null;
export const wakeCoordinatorTab = (id) => ({ id, name: 'Coordinator', terminals: [{ terminal: WAKE_PARENT, pane: `p-${WAKE_PARENT}` }] });

export function wakeCoordinatorRecord(root) {
  const record = agyRecord('working');
  return { ...record, address: WAKE_PARENT, name: 'Coordinator', cwd: root, parent: null, created_ms: 1795089982000,
    foreground: { ...record.foreground, cwd: root, argv: ['agy'] } };
}

export function wakeIdentity(path) {
  const { dev, ino, birthtimeNs } = lstatSync(path, { bigint: true });
  return { path, dev: String(dev), ino: String(ino), birthtimeNs: birthtimeNs > 0n ? String(birthtimeNs) : null };
}

// Only the external command boundaries are doubled. The checkout, branch and administration identities come from real Git.
// With `survivor`, the base commit holds the shared contracts and the settled-root-advance marker and its snapshot is the
// pin of every live job: each card of `merges`, in order, is a live Claude job done at the root whose squash merge
// `tips` records on top of the one before, not yet on main or the bare origin, and the survivor works in its worktree.
// With `homeLaunch`, the Home's fetched main enables Herdr and its list coordinates `enrolled`, whose clone is at the Home's
// projects/<enrolled>, records R_<enrolled> and keeps no settings or list of its own; each job terminal is launched at
// the Home, carries that ID in its fabraik.repository label, and its witness names the Home as its launch folder.
// `cloneFolder`, a path relative to the Home, moves that clone there before any job worktree is added, and the Home's list
// entry names it there with its repositoryId and `coordinated: true` unchanged. With `codexJob` and `homeLaunch` too, the
// selected Codex job works at the Home's worktrees/<enrolled>/job-<card> and its version 2 binding, kept under the Home,
// names the clone, its space, tab and the workflow label's commit.
export function wakeSweepFixture(t, { local = [5], visible = local, stop = 'finished', foreground = 'claude', cascade = false,
  enrolled = '', addressPrefix = 't', lastTab = local[0] === 9, finished = false, codexJob = false, survivor = /** @type {number | undefined} */ (undefined), merges = /** @type {number[]} */ ([]),
  ready = 0, homeLaunch = false, cloneFolder = '', captured = /** @type {{ binding?: Record<string, unknown>, witness?: Record<string, unknown> } | undefined} */ (undefined) } = {}) {
  const { root: launchRoot, realGit, git, fake, calls, run, trackerAnswer } = wireFixture(t, {
    tracker: { nodes: ready ? [issue(ready)] : [], comments: {}, drafts: [] },
    listing: () => ({ spaces: [] }), projects: enrolled ? [enrolled] : [], enrolled: homeLaunch, privateCommands: true,
  });
  const scratch = dirname(launchRoot);
  const placed = enrolled ? projectFolder(launchRoot, enrolled, homeLaunch) : launchRoot;
  const root = cloneFolder ? join(launchRoot, cloneFolder) : placed;
  if (cloneFolder) {
    mkdirSync(dirname(root), { recursive: true });
    renameSync(placed, root);
  }
  // The folder each job terminal is launched in.
  const launchFolder = homeLaunch ? launchRoot : root;
  const repository = enrolled ? `${ENROLLED_OWNER}/${enrolled}` : ready ? `${BOARD_OWNER}/${BOARD_REPOSITORY}` : DELIVERY_REPO;
  const origin = `https://github.com/${repository}.git`;
  const spaceId = enrolled ? `sp-${enrolled}` : 'spproject1';
  const addressOf = (card) => `${addressPrefix}${card}`;
  const tabOf = (card) => enrolled ? `tb-${enrolled}-${card}` : `tbjob${card}`;
  const paneOf = (card) => `p-${addressOf(card)}`;
  const state = join(scratch, 'state');
  const temporary = join(scratch, 'tmp');
  const home = join(scratch, 'home');
  const codex = join(scratch, 'codex');
  for (const path of [state, temporary, home, codex]) mkdirSync(path, { mode: 0o700 });
  const folder = join(state, 'fabraik-lead', 'cleanup', wakeHash(root));
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const lock = join(folder, 'cleanup.lock');
  const bytes = (card) => ({
    checkpoint: join(folder, `card-${card}.json`),
    witness: join(folder, `witness-${generation(card)}.json`),
  });
  const generation = (card) => wakeHash(JSON.stringify([addressOf(card), 1795089982434 + card, WAKE_PARENT, launchFolder]));
  const inRoot = (...args) => git(root, ...args);
  const selected = local[0];
  const isCodex = (card) => codexJob && card === selected;
  const checkout = (card) => !isCodex(card) ? join(root, '.claude', 'worktrees', `job-${card}`)
    : homeLaunch ? join(launchRoot, 'worktrees', enrolled, `job-${card}`) : join(dirname(root), 'jobs', String(card));
  const branch = (card) => `job/${card}`;
  const reads = [[['api', 'user', '--jq', '.login'], 'octocat\n']];
  const pulls = new Map();
  const heads = new Map();
  const admins = new Map();
  const selectedAddress = addressOf(selected);
  const provider = `github.com/${repository}`;
  const issueRead = (card) => ['issue', 'view', String(card), '--repo', provider, '--json', 'state,stateReason'];
  const pullRead = (card) => ['pr', 'list', '--repo', provider, '--head', branch(card), '--state', 'merged', '--json',
    'url,number,state,headRefName,headRefOid,mergeCommit,isCrossRepository,baseRefName,mergedAt,body'];
  if (homeLaunch) {
    writeCoordinatedList(launchRoot, [enrolled], true);
    if (cloneFolder) {
      const list = join(launchRoot, '.agents', 'home-projects.json');
      const { projects } = JSON.parse(readFileSync(list, 'utf8'));
      writeFileSync(list, JSON.stringify({ projects: projects.map((entry) => ({ ...entry, path: root })) }));
    }
    writeFileSync(join(launchRoot, '.agents', 'factory-settings.json'), settingsText());
    git(launchRoot, 'add', '--', '.agents');
    git(launchRoot, 'commit', '-qm', 'enroll the fixture project');
    git(launchRoot, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  } else {
    writeCoordinatedList(root, []);
    writeFileSync(join(root, '.agents', 'factory-settings.json'), settingsText(ready ? { coordinator: { runtime: 'antigravity' } } : {}));
  }
  if (survivor) {
    for (const [path, text] of [['.claude/settings.json', '{"hooks":{}}\n'], ['scripts/lib/workflow-pin.mjs', '// pin\n'], [LANE_CONTRACT, '// lane\n'],
      [WORKFLOW_CAPABILITIES, SETTLED_CAPABILITIES]]) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    // A project ignores its job worktrees, so the root checkout stays clean while they exist.
    writeFileSync(join(root, '.git', 'info', 'exclude'), '/.claude/worktrees/\n');
  }
  if (ready) {
    cpSync(SCRIPTS, join(root, 'scripts'), { recursive: true });
    // The source-layout board config points outside SCRIPTS. Install its values with the disposable checkout.
    writeFileSync(join(root, 'scripts/lib/board-config.mjs'), Object.entries(boardConfig)
      .map(([name, value]) => `export const ${name} = ${JSON.stringify(value)};\n`).join(''));
    mkdirSync(join(root, '.claude'), { recursive: true });
    writeFileSync(join(root, '.claude/settings.json'), '{"hooks":{}}\n');
    writeFileSync(join(root, '.git/info/exclude'), '/.claude/worktrees/\n');
  }
  if (!homeLaunch) {
    inRoot('add', '--', ...(survivor || ready ? ['.'] : ['.agents']));
    inRoot('commit', '-qm', 'fixture main settings');
  }
  if (survivor) repairWorkflowSnapshot({ cwd: root, commit: inRoot('rev-parse', 'main') });
  const tips = new Map();
  let mergeTip = inRoot('rev-parse', 'main');
  for (const card of local) {
    const worktree = checkout(card);
    const name = branch(card);
    inRoot('worktree', 'add', '-q', ...(card === 8 ? ['--detach'] : ['-b', name]), worktree, merges.includes(card) ? mergeTip : 'main');
    if (merges.includes(card)) {
      writeFileSync(join(worktree, `delivered-${card}.txt`), 'The job change.\n');
      git(worktree, 'add', '--', `delivered-${card}.txt`);
      git(worktree, 'commit', '-qm', 'job change before squash');
      const head = git(worktree, 'rev-parse', 'HEAD');
      mergeTip = inRoot('commit-tree', `${head}^{tree}`, '-p', mergeTip, '-m', 'delivery squash');
      tips.set(card, mergeTip);
      const number = card === 5 ? 40 : 40 + card;
      pulls.set(card, [{ url: `https://github.com/${repository}/pull/${number}`, number, state: 'MERGED',
        headRefName: name, headRefOid: head, mergeCommit: { oid: mergeTip }, isCrossRepository: false, baseRefName: 'main',
        mergedAt: '2026-12-03T10:16:00Z', body: `## Verification\n\n${WAKE_RECEIPT}\n` }]);
    } else if (card === 5 || card === 8) {
      writeFileSync(join(worktree, 'delivered.txt'), 'The job change.\n');
      git(worktree, 'add', '--', 'delivered.txt');
      git(worktree, 'commit', '-qm', 'job change before squash');
      const head = git(worktree, 'rev-parse', 'HEAD');
      inRoot('merge', '--squash', head);
      inRoot('commit', '-qm', 'delivery squash');
      const merged = inRoot('rev-parse', 'main');
      assert.equal(inRoot('rev-parse', `${head}^{tree}`), inRoot('rev-parse', `${merged}^{tree}`));
      assert.equal(inRoot('rev-parse', `${head}^`), inRoot('rev-parse', `${merged}^`));
      assert.notEqual(head, merged);
      const number = card === 5 ? 40 : 48;
      pulls.set(card, [{ url: `https://github.com/${repository}/pull/${number}`, number, state: 'MERGED',
        headRefName: name, headRefOid: head, mergeCommit: { oid: merged }, isCrossRepository: false, baseRefName: 'main',
        mergedAt: '2026-12-03T10:16:00Z', body: `## Verification\n\n${WAKE_RECEIPT}\n` }]);
    }
    if (card === 8) inRoot('worktree', 'lock', worktree, '--reason', 'retained fixture checkout');
    if (card === 9) {
      git(worktree, 'commit', '--allow-empty', '-qm', `Deliver the job\n\n${WAKE_RECEIPT}\nPushed checks: npm run lint\n\nCloses #9`);
      inRoot('merge', '--ff-only', name);
    }
    heads.set(card, git(worktree, 'rev-parse', 'HEAD'));
    admins.set(card, git(worktree, 'rev-parse', '--absolute-git-dir'));
  }
  for (const card of visible) {
    reads.push([issueRead(card), JSON.stringify(card === 7 || card === survivor || !local.includes(card)
      ? { state: 'OPEN', stateReason: 'REOPENED' } : { state: 'CLOSED', stateReason: 'COMPLETED' })],
    [pullRead(card), JSON.stringify(pulls.get(card) ?? [])]);
  }
  const bare = join(scratch, 'origin.git');
  inRoot('clone', '-q', '--bare', root, bare);
  if (!enrolled) inRoot('remote', 'add', 'origin', origin);
  const rewrite = ['-c', `url.${bare}.insteadOf=${origin}`];
  inRoot(...rewrite, 'fetch', '--no-prune', 'origin', 'main');
  const fetched = inRoot('rev-parse', 'refs/remotes/origin/main');
  assert.equal(fetched, inRoot('rev-parse', 'main'));
  assert.equal(inRoot('remote', 'get-url', 'origin'), origin);

  const records = Object.fromEntries(visible.map((card) => {
    const address = addressOf(card);
    const labels = { ...keptLabels(card), 'fabraik.workflow': fetched, 'fabraik.model': 'sonnet', 'fabraik.effort': 'high',
      'fabraik.space': spaceId, 'herdr.space': spaceId, 'herdr.tab': tabOf(card),
      ...(card === 7 ? { 'fabraik.stopped': 'limit' } : {}), ...(homeLaunch && { 'fabraik.repository': `R_${enrolled}` }) };
    const live = survivor ? merges.includes(card) || card === survivor : card === 5;
    const { record } = keptTerminal(address, card, live && !finished ? 'live' : 'finished', labels);
    if (isCodex(card)) {
      const { 'fabraik.session': _session, ...nativeLabels } = labels;
      Object.assign(record, { argv: ['codex'], labels: { ...nativeLabels, 'fabraik.runtime': 'codex' } });
    }
    Object.assign(record, { cwd: launchFolder, created_ms: 1795089982434 + card, parent: WAKE_PARENT,
      ...(enrolled && { name: `${enrolled}-job-${card}` }) });
    if (record.state === 'live' && survivor) {
      // Each live job has its own process and retains the launch mark of the base commit's snapshot.
      const pid = 3853800 + card;
      const program = ['claude', '--resume', KEPT_SESSION];
      Object.assign(record, { pid, argv: ['/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${KEPT_RUN}`, `PRE_APPROVED_RUN_CARD=${card}`,
        'FABRAIK_COORDINATED_JOB=1', pinMark(root, fetched), 'ANTHROPIC_MODEL=sonnet', 'CLAUDE_CODE_EFFORT_LEVEL=high', 'claude',
        '--permission-mode', 'auto', '--resume', KEPT_SESSION, '--', RESUME_PROMPT(card)],
      foreground: { name: 'claude', pid, cwd: card === survivor ? checkout(card) : root, argv: program },
      status: { app: 'claude-code', state: card === survivor ? 'working' : 'done' } });
    } else if (record.state === 'live' && (foreground === 'claude' || foreground === 'active')) {
      const argv = ['claude', '--session-id', KEPT_SESSION];
      Object.assign(record, { argv: ['/usr/bin/env', ...argv], foreground: { name: 'claude', pid: record.pid, cwd: homeLaunch ? launchRoot : checkout(card), argv },
        status: { app: 'claude-code', state: foreground === 'active' ? 'working' : 'done' } });
    } else if (record.state === 'live' && 'foreground' in record) {
      record.foreground.cwd = checkout(card);
      if (foreground === 'unsafe-shell') record.foreground.argv.push('-c', 'fixture-command');
    }
    if (local.includes(card) && card !== 7) {
      const identity = { version: 1, root, card, terminalAddress: address, terminalCreatedMs: record.created_ms,
        parentAddress: WAKE_PARENT, runStart: KEPT_RUN };
      if (isCodex(card)) {
        const delivery = join(state, 'fabraik-lead', 'codex-delivery');
        mkdirSync(delivery, { mode: 0o700 });
        const fixtureBinding = homeLaunch ? { ...identity, version: 2, root: launchFolder, repositoryId: `R_${enrolled}`, threadId: SESSION,
          projectRoot: root, spaceId, tabId: tabOf(card), workflow: labels['fabraik.workflow'] } : { ...identity, repositoryId: 'R_1', threadId: SESSION };
        const binding = captured?.binding ? capturedShape(captured.binding, fixtureBinding, CAPTURED_KEPT) : fixtureBinding;
        const key = wakeHash(`${launchFolder}\0${address}`);
        writeFileSync(join(delivery, `bind-${key}.json`), `${JSON.stringify(binding)}\n`, { mode: 0o600 });
      }
      const fixtureWitness = { ...identity, origin: repository, launchFolder, runtime: isCodex(card) ? 'codex' : 'claude',
        sessionId: isCodex(card) ? SESSION : KEPT_SESSION,
        worktree: wakeIdentity(checkout(card)), gitAdmin: wakeIdentity(admins.get(card)) };
      const witness = captured?.witness ? capturedShape(captured.witness, fixtureWitness, CAPTURED_KEPT) : fixtureWitness;
      writeFileSync(bytes(card).witness, `${JSON.stringify(witness)}\n`, { mode: 0o600 });
    }
    return [address, record];
  }));
  const coordinatorTab = wakeCoordinatorTab('tb1');
  if (ready) {
    Object.assign(records, { t8: { ...forwardWatcherRecord('t8', WAKE_PARENT, root, spaceId,
      ['forward-watch', '--coordinator', WAKE_PARENT, '--space', spaceId]), name: `watch-${wakeHash(spaceId).slice(0, 26)}` } });
  }
  const shell = { ...liveRecord({ foregroundPid: 101 }), address: 't1', name: 'Shell', cwd: root, parent: null };
  const keeper = enrolled ? { id: `tb-${enrolled}-shell`, name: 'Shell', terminals: [{ terminal: 't1', pane: 'p-t1' }] } : coordinatorTab;
  const project = { ...space(spaceId, enrolled || 'project', [], null, root), tabs: [
    ...(lastTab ? [] : [keeper]),
    ...(ready ? [{ id: 'tb-job-notes', name: 'job notes', terminals: [{ terminal: 't8', pane: 'p-t8' }] }] : []),
    ...visible.map((card) => ({ id: tabOf(card), name: `job ${card}`, terminals: [{ terminal: addressOf(card), pane: paneOf(card) }] })),
  ] };
  const listings = { spaces: [project,
    ...(lastTab || enrolled ? [{ ...space('other', 'other', [], null, enrolled ? launchRoot : home), tabs: [coordinatorTab] }] : [])] };
  const native = join(scratch, 'native.json');
  const readNative = () => JSON.parse(readFileSync(native, 'utf8'));
  const writeNative = (next) => writeFileSync(native, JSON.stringify(next));
  writeNative({ listings, records: { [WAKE_PARENT]: wakeCoordinatorRecord(launchRoot), ...(enrolled && { t1: shell }), ...records },
    help: {}, behavior: {} });
  const replies = join(scratch, 'provider.json');
  const writeReplies = () => writeFileSync(replies, JSON.stringify(reads));
  writeReplies();
  const providerReply = (args, stdout) => {
    const index = reads.findIndex(([command]) => JSON.stringify(command) === JSON.stringify(args));
    if (index === -1) reads.push([args, stdout]);
    else reads[index] = [args, stdout];
    writeReplies();
  };
  const primary = bytes(selected);
  const observation = `
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const tool = require('node:path').basename(process.argv[1]);
const read = (path) => fs.existsSync(path) ? fs.readFileSync(path, 'utf8') : null;
const paths = ${JSON.stringify({ ...primary, worktree: checkout(selected), admin: admins.get(selected) })};
const publishReopenedIssue = () => {
  const providerFile = ${JSON.stringify(replies)};
  const reads = JSON.parse(fs.readFileSync(providerFile, 'utf8'));
  const issue = reads.find(([command]) => JSON.stringify(command) === ${JSON.stringify(JSON.stringify(issueRead(selected)))});
  issue[1] = JSON.stringify({ state: 'OPEN', stateReason: 'REOPENED' });
  fs.writeFileSync(providerFile, JSON.stringify(reads));
};
const snapshot = (probe) => {
  const observed = probe && spawnSync(process.execPath, ['--input-type=module', '-e', ${JSON.stringify(lockProbeCode(lock))}], { encoding: 'utf8' });
  return { checkpoint: read(paths.checkpoint), witness: read(paths.witness),
    checkout: fs.existsSync(paths.worktree), admin: fs.existsSync(paths.admin),
    ...(observed && { lock: observed.status === 0 ? observed.stdout.trim() : observed.stderr.trim() }) };
};
`;
  fake('git', observation + `
const command = args[0] === '-C' ? args.slice(2) : args;
const localEffect = command[0] === 'worktree' && command[1] === 'remove';
if (localEffect && !${JSON.stringify(local.map(checkout))}.includes(command.at(-1))) throw new Error('outside fixture worktree');
record({ tool, args, command, cwd: process.cwd(), ...(localEffect && { before: snapshot(command.at(-1) === paths.worktree) }) });
const forward = command.includes('fetch') ? [...${JSON.stringify(rewrite)}, ...args] : args;
const result = spawnSync(${JSON.stringify(realGit)}, forward, { input: fs.readFileSync(0), maxBuffer: 64 * 1024 * 1024 });
process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
process.exitCode = result.status ?? 1;
`, false);
  fake('gh', `
const fs = require('node:fs');
const reads = JSON.parse(fs.readFileSync(${JSON.stringify(replies)}, 'utf8'));
const reply = reads.find(([command]) => JSON.stringify(command) === JSON.stringify(args));
let changed;
if (JSON.stringify(args) === ${JSON.stringify(JSON.stringify(issueRead(selected)))}) {
  const file = ${JSON.stringify(native)};
  const world = JSON.parse(fs.readFileSync(file, 'utf8'));
  const { backgroundReads, changeOnBackgroundIssueRead } = world.behavior;
  if (backgroundReads === 2 && changeOnBackgroundIssueRead) {
    const git = (...args) => require('node:child_process').execFileSync(${JSON.stringify(realGit)}, args,
      { cwd: ${JSON.stringify(checkout(selected))}, encoding: 'utf8' }).trim();
    const beforeHead = git('rev-parse', 'HEAD');
    if (changeOnBackgroundIssueRead === 'checkout') git('switch', '--quiet', '--detach', ${JSON.stringify(fetched)});
    else world.behavior.holderReplaced = true;
    delete world.behavior.changeOnBackgroundIssueRead;
    fs.writeFileSync(file, JSON.stringify(world));
    changed = { kind: changeOnBackgroundIssueRead, beforeHead, afterHead: git('rev-parse', 'HEAD') };
  }
}
record({ tool: 'gh', args, ...(${Boolean(ready)} && { parentPid: process.ppid }), ...(args[0] === 'issue' && { issueReply: reply?.[1] }), ...(changed && { changed }) });
if (!reply && ${Boolean(ready)}) {
  if (args[0] === 'pr' && args[1] === 'list' && args.includes('open')) process.stdout.write('[]');
  else {
    ${trackerAnswer}
  }
  process.exit(0);
}
if (!reply || reply[1] === null) { process.stderr.write('unavailable fixture gh read'); process.exit(1); }
process.stdout.write(reply[1]);
`, false);
  const holderPid = join(scratch, 'delivery-holder');
  const signals = join(scratch, 'delivery-holder-signals');
  const backgroundHolder = (pid) => writeFileSync(holderPid, String(pid));
  const observeSignal = 'data:text/javascript,' + encodeURIComponent(`
import { appendFileSync, readFileSync } from 'node:fs';
if (process.argv[1] === ${JSON.stringify(COMMAND)}) {
  const kill = process.kill.bind(process);
  process.kill = (pid, signal) => {
    appendFileSync(${JSON.stringify(signals)}, JSON.stringify([pid, signal]) + '\\n');
    if (pid !== Number(readFileSync(${JSON.stringify(holderPid)}, 'utf8'))) throw new Error('signal outside the fixture holder');
    return kill(pid, signal);
  };
}
`);
  fake('ps', observation + `
const background = args.join(' ') === '-A -o pid=,ppid=,lstart=,args=';
if (!background && args.join(' ') !== '-ww -A -o pid= -o ppid= -o pgid= -o tpgid= -o tty= -o args=') process.exit(1);
const pid = Number(read(${JSON.stringify(holderPid)}));
if (!background || !pid) {
  record({ tool, args });
} else {
  const file = ${JSON.stringify(native)};
  const world = JSON.parse(fs.readFileSync(file, 'utf8'));
  const stopped = world.records[${JSON.stringify(selectedAddress)}].state === 'finished';
  const readNumber = (world.behavior.backgroundReads ?? 0) + 1;
  const reopened = stopped && readNumber === 2 && world.behavior.reopenOnBackgroundRead === true;
  if (reopened) publishReopenedIssue();
  world.behavior.backgroundReads = readNumber;
  fs.writeFileSync(file, JSON.stringify(world));
  const holder = fs.existsSync('/proc/' + pid + '/cwd');
  const started = world.behavior.holderReplaced ? 'Tue Dec 1 11:00:00 2026' : 'Tue Dec 1 10:00:00 2026';
  record({ tool, args, stopped, reopened, holder, readNumber, before: snapshot(false), ...(holder && { pid, started }) });
  if (holder) process.stdout.write(pid + ' 1 ' + started + ' node /fixture/scripts/merge-watch.mjs --hold-delivery\\n');
}
`, false);
  fake('lsof', `process.exit(JSON.stringify(args.slice(0, -1)) === '["-nP","-Fpcfn","-x","f","+D"]' && ${JSON.stringify(local.map(checkout))}.includes(args.at(-1)) ? 1 : 2);`);
  fake('cat', `if (args.length !== 1 || args[0] !== '/proc/self/mountinfo') process.exit(1);
process.stdout.write(require('node:fs').readFileSync(args[0]));`);
  const nativeCommands = observation + `
const file = ${JSON.stringify(native)};
const world = JSON.parse(fs.readFileSync(file, 'utf8'));
const { listings, records, rows = {}, help, behavior } = world;
const save = () => {
  const temporary = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(world));
  fs.renameSync(temporary, file);
};
const reply = (value, before, reopened = false) => {
  record({ tool, args, ...(ready && { parentPid: process.ppid }), value, before, ...(reopened && { reopened }) });
  process.stdout.write(JSON.stringify(value));
};
const refuse = (reason, before) => { record({ tool, args, before, reason }); process.stderr.write(reason); process.exit(1); };
const [verb, address, option, limit] = args;
const ready = ${ready};
const terminal = records[address] ?? (ready && Object.values(records).find(record => record.name === address));
const all = args.includes('--all');
const selected = ${JSON.stringify(selectedAddress)};
const inApp = listings.spaces.some(({ tabs }) => tabs.some(({ terminals }) => terminals.some(({ terminal }) => terminal === selected)));
const final = !inApp && !records[selected];
const reopenIssue = () => {
  publishReopenedIssue();
  delete behavior.reopenOnGet;
  save();
};
const secondRetirementRead = () => {
  behavior.retirementReads = (behavior.retirementReads ?? 0) + 1;
  save();
  return behavior.retirementReads === 2;
};
const finish = (record) => {
  delete record.foreground;
  Object.assign(record, { state: 'finished', status: null, reason: 'killed', signal: 1 });
};
if (tool === 'hc' && verb === 'ls' && args.includes('--json')) {
  if (all && records[selected] && behavior.stopReads !== undefined) {
    behavior.stopReads += 1;
    if (behavior.stopReads === 2 && behavior.stopReadback === 'replacement') {
      finish(records[selected]);
      // Keep the generation key so only the saved session identifies the replacement.
      records[selected].labels['fabraik.session'] = ${JSON.stringify(SESSION)};
    }
    if (behavior.stopReads === 3 && behavior.childAfterStop) {
      records[behavior.childAfterStop.address] = behavior.childAfterStop;
    }
    save();
  }
  const filters = args.filter((_, index) => args[index - 1] === '--label');
  const terminals = Object.values(records).filter(({ state, labels }) => (all || state === 'live') &&
    filters.every((filter) => Object.entries(labels ?? {}).some(([key, value]) => key + '=' + value === filter))
  ).map(({ address, name, cwd, parent, state, created_ms }) => state === 'live' && rows[address] ? rows[address] : { address, name, cwd, parent, state, created_ms });
  const hidden = all ? Number(behavior.coreIncomplete === 'always' || (final && behavior.coreIncomplete === 'final')
    || (behavior.stopReadback === 'incomplete' && behavior.stopReads === 2)
    || (behavior.proofIncomplete === true && filters.some((filter) => filter.startsWith('fabraik.proof='))))
    : Object.values(records).filter(({ state }) => state === 'finished').length;
  reply({ hidden_finished: hidden, machines: [], terminals }, snapshot(all && final));
} else if (tool === 'hc' && verb === 'get' && option === '--json' && args.length === 3 && terminal) {
  // The first matching read is setup or readback. The second is the inspection that authorizes the next effect.
  const retirementRead = behavior.reopenOnGet === 'before-pane' && inApp || behavior.reopenOnGet === 'before-record' && !inApp;
  const reopen = address === selected && (behavior.reopenOnGet === 'first-save' ||
    (behavior.reopenOnGet === 'before-stop' && behavior.reportRead) || (retirementRead && secondRetirementRead()));
  if (reopen) reopenIssue();
  if (address === selected && behavior.stopReads === 2 && ['settled', 'late-descendant'].includes(behavior.stopReadback)) {
    finish(terminal);
    save();
  }
  reply(terminal, reopen ? snapshot(false) : undefined, reopen);
} else if (tool === 'hc' && verb === 'read' && terminal && option === '--lines' && (limit === '5' || limit === '40')) {
  if (address === selected && limit === '40' && behavior.reopenOnGet === 'before-stop') {
    behavior.reportRead = true;
    save();
  }
  if (address === selected && limit === '40' && behavior.childAtReport) {
    finish(terminal);
    records[behavior.childAtReport.address] = behavior.childAtReport;
    save();
  }
  record({ tool, args });
  process.stdout.write(ready && address === 't8' ? 'forward-ready\\n' : address === 't5' ? ${JSON.stringify(`${WAKE_REPORT}\nCard 5 merged.\n`)} : '');
} else if (tool === 'hc' && verb === 'kill' && args.length === 2 && terminal) {
  const before = snapshot(address === 't5');
  const stop = ${JSON.stringify(stop)};
  if (stop === 'error') refuse('native stop failed', before);
  const prior = { ...terminal };
  if (address === selected && behavior.stopReadback) {
    behavior.stopReads = 0;
    for (const space of listings.spaces) {
      space.tabs = space.tabs.filter(({ terminals }) => !terminals.some(({ terminal }) => terminal === address));
    }
    if (behavior.stopReadback === 'immediate') finish(terminal);
    save();
  } else if (stop !== 'still-live') {
    finish(terminal);
    if (stop === 'replacement') terminal.created_ms += 1;
    save();
  }
  // The acknowledgement always claims the original stop. Readback proves what the stop actually did.
  reply({ ...prior, state: 'finished' }, before);
} else if (tool === 'herdr-app' && verb === 'ls' && args.length === 1) {
  const reopen = behavior.reopenOnGet === 'before-clear' && final && secondRetirementRead();
  if (reopen) reopenIssue();
  if (behavior.appIncomplete) {
    const incomplete = structuredClone(listings);
    delete incomplete.spaces[0].tabs[0].terminals;
    reply(incomplete, snapshot(final));
  } else reply(listings, snapshot(final), reopen);
} else if (tool === 'herdr-app' && verb === 'do' && address === 'pane.close' && args.length === 3) {
  const { pane } = JSON.parse(option);
  if (ready && pane === help['tb-new']) {
    delete help['tb-new'];
    save();
    reply({});
    process.exit(0);
  }
  const before = snapshot(pane === 'p-' + selected);
  const space = listings.spaces.find(({ tabs }) => tabs.some(({ terminals }) => terminals.some((entry) => entry.pane === pane)));
  const tab = space?.tabs.find(({ terminals }) => terminals.some((entry) => entry.pane === pane));
  if (!tab || space.tabs.length === 1 || (behavior.close ?? (pane === 'p-t6' ? 'error' : 'pane')) === 'error') {
    refuse('native pane close failed', before);
  }
  if (behavior.close !== 'noop') {
    const removed = tab.terminals.find((entry) => entry.pane === pane).terminal;
    tab.terminals = tab.terminals.filter((entry) => entry.pane !== pane);
    if (!tab.terminals.length && !help[tab.id]) space.tabs = space.tabs.filter(({ id }) => id !== tab.id);
    if (${cascade} || behavior.close === 'both') delete records[removed];
    save();
  }
  reply({}, before);
} else if (tool === 'herdr-app' && verb === 'do' && address === 'tab.close' && option === '--id' && args.length === 4) {
  const before = snapshot(false);
  const space = listings.spaces.find(({ tabs }) => tabs.some(({ id }) => id === limit));
  if (!space || space.tabs.length === 1) refuse('native tab close failed', before);
  const tab = space.tabs.find(({ id }) => id === limit);
  for (const { terminal } of tab.terminals) delete records[terminal];
  delete help[limit];
  space.tabs = space.tabs.filter(({ id }) => id !== limit);
  save();
  reply({}, before);
} else if (tool === 'hc' && verb === 'rm' && args.length === 2 && terminal) {
  const before = snapshot(false);
  if (behavior.remove === 'error') refuse('native record removal failed', before);
  if (behavior.remove !== 'noop') {
    delete records[address];
    save();
  }
  reply({}, before);
} else if (ready && tool === 'hc' && verb === 'send') {
  reply({});
} else if (ready && tool === 'herdr-app' && verb === 'do' && address === 'tab.new') {
  const flags = (${flagsOf.toString()})(args);
  const space = listings.spaces.find(entry => entry.id === flags.space);
  const tab = 'tb-new';
  space.tabs.push({ id: tab, name: flags.name, terminals: [] });
  help[tab] = 'p-help';
  save();
  reply({ space: space.id, tab, pane: help[tab] });
} else if (ready && tool === 'hc' && verb === 'run') {
  const labels = Object.fromEntries(args.filter((_, i) => args[i - 1] === '--label').map(label => label.split('=')));
  const tab = listings.spaces.flatMap(space => space.tabs).find(entry => entry.id === labels['herdr.tab']);
  const child = { state: 'live', labels, address: 't10', created_ms: Date.now(),
    name: args[args.indexOf('--name') + 1], parent: args[args.indexOf('--parent') + 1], cwd: args[args.indexOf('--cwd') + 1],
    argv: args.slice(args.indexOf('--') + 1), keep: true, pid: 210, foreground: { name: 'claude', pid: 210 }, status: null };
  records.t10 = child;
  tab.terminals.push({ terminal: child.address, pane: 'p-t10' });
  save();
  reply(child);
} else refuse('unexpected private native command');
`;
  for (const name of ['hc', 'herdr-app']) fake(name, nativeCommands, false);

  // Record the checkout and process that actually issue each effect, even across a fresh Node invocation.
  const observeCommand = (now) => 'data:text/javascript,' + encodeURIComponent(`
import { appendFileSync } from 'node:fs';
if (process.argv[1]?.endsWith('/scripts/coordinator.mjs')) {
  // One healthy registration across the whole simulated round, independent of the host's speed.
  Date.now = () => ${now};
  appendFileSync(${JSON.stringify(join(scratch, 'calls.jsonl'))}, JSON.stringify({ tool: 'node', args: process.argv.slice(1),
    cwd: process.cwd(), pid: process.pid }) + '\\n');
}
`);
  const original = new Map(local.map((card) => [card, wakeBytes(bytes(card).witness)]));
  const targets = (card) => ({
    checkout: existsSync(checkout(card)), admin: admins.has(card) && existsSync(admins.get(card)),
    registered: inRoot('worktree', 'list', '--porcelain').split('\n').includes(`worktree ${checkout(card)}`),
    branch: inRoot('for-each-ref', '--format=%(objectname)', `refs/heads/${branch(card)}`),
  });
  const before = new Map(visible.map((card) => [card, targets(card)]));
  const effect = (args = ['sweep'], command = COMMAND, env = {}) => {
    const now = Date.now();
    const first = calls().length;
    const result = run(args, { HC_TERMINAL_ID: WAKE_PARENT, HOME: home, USERPROFILE: home, CODEX_HOME: codex, XDG_STATE_HOME: state,
      XDG_CONFIG_HOME: join(scratch, 'config'), XDG_CACHE_HOME: join(scratch, 'cache'),
      TMPDIR: temporary, TMP: temporary, TEMP: temporary,
      ...(ready && { NODE_OPTIONS: `--import=${observeCommand(now)}` }), ...(existsSync(holderPid) && { NODE_OPTIONS: `--import=${observeSignal}` }), ...env }, launchRoot, command, 60_000);
    const trace = calls().slice(first);
    const said = result.stdout + result.stderr;
    const writes = trace.filter(({ tool, args }) => (tool === 'hc' && !['get', 'ls', 'read'].includes(args[0]))
      || (tool === 'herdr-app' && args[0] !== 'ls'));
    return { result, said, trace, writes: writes.map(({ tool, args }) => [tool, ...args]),
      after: readNative() };
  };
  return { root, launchRoot, checkout, fetched, heads, pulls, tips, bare, coordinates: { lock, generation, bytes }, original, records, before,
    issueRead, pullRead, providerReply, targets, effect, inRoot, git, readNative, writeNative, spaceId, tabOf, paneOf, addressOf,
    backgroundHolder, signals: () => (wakeBytes(signals) ?? '').split('\n').filter(Boolean).map((line) => JSON.parse(line)) };
}

// These inputs are the reviewed saved proof, assembled from the original files and commits before real local removal.
export function wakePending(f, card) {
  const { checkpoint, witness } = f.coordinates.bytes(card);
  const original = JSON.parse(f.original.get(card));
  const branchLog = f.inRoot('rev-parse', '--path-format=absolute', '--git-path', `logs/refs/heads/job/${card}`);
  const commit = f.heads.get(card);
  const [pr] = f.pulls.get(card) ?? [];
  const selector = pr ? { cls: 'merged-pr', url: pr.url, number: pr.number, headRefName: `job/${card}`, headRefOid: commit,
    baseRefName: 'main', mergeCommit: pr.mergeCommit.oid, mergedAt: pr.mergedAt }
    : card === 9 ? { cls: 'direct', commit } : { cls: 'nothing-own' };
  const pending = { version: 1, root: wakeIdentity(f.root), origin: original.origin, card, generation: f.coordinates.generation(card),
    placement: { space: f.spaceId, tab: f.tabOf(card), pane: f.paneOf(card) },
    commits: { head: commit, tip: commit, temporary: [] }, selector,
    targets: { worktree: original.worktree, gitAdmin: original.gitAdmin,
      branch: { identity: wakeIdentity(branchLog), digest: wakeHash(readFileSync(branchLog, 'utf8')) }, paths: [] } };
  const bytes = `${JSON.stringify(pending)}\n`;
  writeFileSync(checkpoint, bytes, { mode: 0o600 });
  return { checkpoint, witness, bytes, original, branchLog, commit };
}

export const wakeAbsent = { checkout: false, admin: false, registered: false, branch: '' };
export const wakeClose = (pane) => ['herdr-app', 'do', 'pane.close', JSON.stringify({ pane })];
export const wakeAppList = (entry) => JSON.stringify([entry.tool, ...entry.args]) === '["herdr-app","ls"]';
export const wakeCoreList = (entry) => JSON.stringify([entry.tool, ...entry.args]) === '["hc","ls","--all","--json"]';
export const wakeAppMembership = (listings) => listings.spaces.flatMap(({ tabs }) => tabs.flatMap(({ terminals }) => terminals));
export const wakePane = (listings, address, pane) => wakeAppMembership(listings).some((entry) => entry.terminal === address && entry.pane === pane);
export const wakeGitEffect = ({ tool, command }) => tool === 'git' && (
  command[0] === 'worktree' && command[1] === 'remove' || command[0] === 'branch' && ['-d', '-D', '--delete'].includes(command[1]));
export const wakeSameArgs = (actual, expected) => JSON.stringify(actual) === JSON.stringify(expected);

export function wakeOutcome(observed) {
  assert.ifError(observed.result.error);
  // On the job base the installed command rejects this operation before it can reach the external contracts.
  assert.notEqual(observed.result.status, 2, observed.said);
  return observed;
}

export function wakeChangeNative(f, change) {
  const world = f.readNative();
  change(world);
  f.writeNative(world);
}

export function wakeRemoveLocal(f, card) {
  f.inRoot('worktree', 'remove', f.checkout(card));
  f.inRoot('branch', '-D', '--', `job/${card}`);
  assert.deepEqual(f.targets(card), wakeAbsent);
}

export function wakeProofBytes(proof) {
  return { checkpoint: wakeBytes(proof.checkpoint), witness: wakeBytes(proof.witness) };
}

export function wakeHeld(observed, address) {
  assert.equal(observed.result.status, 4, observed.said);
  assert.ok(observed.said.split('\n').some((line) => line.startsWith(`sweep record ${address}: held: `) &&
    line.slice(`sweep record ${address}: held: `.length).trim()), observed.said);
}

export function assertWakeInventories(trace, address, pane, { panePresent, record, hidden = 0 }) {
  assert.ok(trace.some((entry) => {
    if (!wakeAppList(entry) || !entry.value.spaces.every(({ tabs }) => tabs.every(({ terminals }) => Array.isArray(terminals)))) return false;
    const matches = wakeAppMembership(entry.value).filter((item) => item.terminal === address || item.pane === pane);
    return panePresent ? matches.length === 1 && matches[0].terminal === address && matches[0].pane === pane : matches.length === 0;
  }), `app readback records pane ${pane} ${panePresent ? 'present' : 'absent'}`);
  assert.ok(trace.some((entry) => {
    if (!wakeCoreList(entry) || entry.value.hidden_finished !== hidden) return false;
    const listed = entry.value.terminals.find((item) => item.address === address);
    return record ? listed?.created_ms === record.created_ms && listed.state === 'finished' &&
      listed.parent === record.parent && listed.cwd === record.cwd : listed === undefined;
  }), `core readback records ${address} ${record ? 'present at its original generation' : 'absent'} with ${hidden} hidden`);
}

export const NO_EXTENSIONLESS_FAKES = process.platform === 'win32' && 'the fixture\'s fake git and hc are extensionless #! scripts on a colon-separated PATH, which Windows cannot run';

export const prompt = (login) => `Coordinate this project from its Herdr space: read .agents/skills/resume/references/herdr-lead.md whole and follow its "Coordinator" section.\n{"login":"${login}"}`;

export const argvFor = (model, effort, login) => ['/usr/bin/env', `ANTHROPIC_MODEL=${model}`, `CLAUDE_CODE_EFFORT_LEVEL=${effort}`, 'FABRAIK_COORDINATED_COORDINATOR=1', 'claude',
  '--permission-mode', 'auto', '--', prompt(login)];

// A herdrApp whose `ls` answers `listing` (a value, or a { code, stdout, stderr } to answer as it is) and which records
// every call; `do` answers success.
export function herdrAppFor(listing, calls) {
  return async (args) => {
    calls.push(args);
    if (args[0] === 'ls') return listing.code === undefined ? { code: 0, stdout: JSON.stringify(listing), stderr: '' } : listing;
    return { code: 0, stdout: '{}', stderr: '' };
  };
}

// The flags of a `do <command>` call, by name, with the --argv value parsed.
export function flagsOf(args) {
  const flags = {};
  for (let i = 2; i < args.length; i += 2) flags[args[i].slice(2)] = args[i + 1];
  if (flags.argv !== undefined) flags.argv = JSON.parse(flags.argv);
  return flags;
}

// A hc whose `get` fills missing addresses from the request, preserves explicit addresses, and records every call.
export function hcFor(records, calls) {
  return async (args) => {
    calls.push(args);
    if (args[0] === 'get') {
      const record = records[args[1]];
      if (record === undefined) return { code: 1, stdout: '', stderr: 'no such terminal' };
      const reply = record !== null && typeof record === 'object' && !Array.isArray(record) && !Object.hasOwn(record, 'address')
        ? { ...record, address: args[1] } : record;
      return { code: 0, stdout: JSON.stringify(reply), stderr: '' };
    }
    return { code: 0, stdout: '', stderr: '' };
  };
}

// One open of the coordinator over `listing`, the `hc get` records `records` and a settings file of `text`, on `platform` (Linux
// unless given) with `node` as the Node executable, on `runtime` where one is chosen for this open: its exit code and what it did.
/** @param {{ listing: object, records?: Record<string, unknown>, text?: string, root?: string, login?: string, platform?: string, node?: string, runtime?: string }} options */
export async function opened({ listing, records = {}, text = settingsText(), root = ROOT, login = 'owner', platform = 'linux', node, runtime }) {
  const git = [];
  const app = [];
  const hcCalls = [];
  const lines = [];
  const options = { root, login, runtimeOverride: runtime, git: gitFor(text, git), herdrApp: herdrAppFor(listing, app), hc: hcFor(records, hcCalls),
    capLock: (work) => work(), platform, node, print: (line) => lines.push(line) };
  const code = await openCoordinator(options);
  return { code, git, app, hcCalls, said: lines.join('\n') };
}

// A board card as the project listing returns it: an open issue of the configured repository with the given blockers.
/** @type {(number: number, options?: { status?: string, blockers?: { number: number, state: string, stateReason?: string }[] }) => ReturnType<typeof leanNode>} */
export const issue = (number, { status = 'Ready', blockers = [] } = {}) =>
  leanNode({ id: `PVTI_${number}`, title: `Card ${number}`, status, content: { __typename: 'Issue', number, blockers } });

// The tracker side of a test: a raw `gh` that answers the board read one page per request from `pages`, behind the real
// tracker gate. `options` is what listCards and startJob take; `log` holds each raw `gh` request as its kind and what
// the coordinator was told. With `refuseSecondPage` the first request for the listing's second page is refused for quota,
// and the `rate_limit` probe that follows answers that the allowance resets at RESET_SECONDS; without it the probe answers an
// allowance left, so a failed read stays the failure it is. The card detail read
// (`details` in the log) answers each card's comments from `details` by card number (see cardDetail), a complete read of none
// for a card it does not name; older comments come from `previous` when supplied and otherwise fail. The open draft pull request list
// (`drafts`) answers `drafts`, each `{ number, headRefName }`. Where `details` or `drafts` is a function, its read answers what
// the function returns, or fails with what it throws. A direct read of one card's issue (`issue` in the log) answers that card's
// state from `issues` by card number, only for the exact `--repo <board repository> --json state` form, and fails as GitHub does for a card it does not name.
// `repo view --json id,nameWithOwner,defaultBranchRef -- <url>` answers its id and nameWithOwner on the default branch main: `repository` when given, else
// a GitHub address's own owner and name with the id `R_<name>`, as the fake gh gives a repository it is asked for.
/** @typedef {{ number: number, headRefName: string, headRefOid: string, isDraft: boolean, changedFiles: number,
 * files: { filename: string, status: string, previous_filename?: string }[], changedHead?: string }} OpenPullReply */
/** @typedef {Record<number, string[] | { newest: string[], older: number, previous?: string[] }> | ((args: string[]) => string)} DetailReplies */
/** @typedef {{ number: number, headRefName: string }[] | ((args: string[]) => string)} DraftReplies */
/** @param {{ pages: unknown, refuseSecondPage?: boolean, refuseDetails?: boolean, refuseOlder?: boolean, details?: DetailReplies, pulls?: OpenPullReply[], drafts?: DraftReplies, issues?: Record<number, string>, repository?: { id: string, nameWithOwner: string } }} options */
export function trackerFor({ pages, refuseSecondPage = false, refuseDetails = false, refuseOlder = false, details = {}, pulls, drafts = [], issues = {}, repository }) {
  const paged = onePageAtATime(boardReadExec({ board: pages }).exec);
  /** @type {{ gh: string[], calls: string[][] }} */
  const log = { gh: [], calls: [] };
  let refused = false;
  let detailsRefused = false;
  const seenFiles = new Set();
  /** @param {OpenPullReply} reply */
  const summary = ({ files: _files, changedHead, ...pull }) => ({
    ...pull, state: 'OPEN', isCrossRepository: false, baseRefName: 'main',
    headRefOid: seenFiles.has(pull.number) && changedHead ? changedHead : pull.headRefOid,
  });
  const rawGh = (args) => {
    log.calls.push(args);
    if (args[1] === 'rate_limit') {
      log.gh.push('probe');
      return JSON.stringify({ resources: { graphql: { limit: 5000, remaining: refuseSecondPage || refuseDetails || refuseOlder ? 0 : 4999, reset: RESET_SECONDS } } });
    }
    if (args.slice(0, 5).join(' ') === 'repo view --json id,nameWithOwner,defaultBranchRef --' && args.length === 6) {
      const named = /^https:\/\/github\.com\/([^/]+)\/([^/]+?)(\.git)?$/.exec(args[5]);
      if (repository) return JSON.stringify({ ...repository, defaultBranchRef: { name: 'main' } });
      if (named) return JSON.stringify({ id: `R_${named[2]}`, nameWithOwner: `${named[1]}/${named[2]}`, defaultBranchRef: { name: 'main' } });
    }
    if (args[0] === 'pr' && args[1] === 'list' && args.includes('--draft')) {
      log.gh.push('drafts');
      return typeof drafts === 'function' ? drafts(args) : JSON.stringify(drafts);
    }
    if (args[0] === 'pr' && args[1] === 'list' && args.includes('open')) {
      if (pulls) return JSON.stringify(pulls.map(summary));
      if (Array.isArray(drafts) && !drafts.length) return '[]';
    }
    if (pulls && args[0] === 'pr' && args[1] === 'view') {
      const pull = pulls.find(({ number }) => args.includes(String(number)));
      if (pull) return JSON.stringify(summary(pull));
    }
    if (pulls && args[0] === 'api') {
      const endpoint = args.find((arg) => /^\/?repos\//.test(arg))?.replace(/^\//, '');
      const pull = pulls.find(({ number }) => endpoint?.split('?')[0] === `repos/${repository?.nameWithOwner}/pulls/${number}/files`);
      if (pull) {
        const page = Number(new URLSearchParams(endpoint?.split('?')[1]).get('page') ?? 1);
        seenFiles.add(pull.number);
        return JSON.stringify(pull.files.slice((page - 1) * 100, page * 100));
      }
    }
    // No job branch has a merged pull request, unless a case answers through mergedPulls.
    if (args[0] === 'pr' && args[1] === 'list' && args.includes('merged') && args.includes('number,headRefOid')) return '[]';
    if (args[0] === 'issue' && args[1] === 'view') {
      log.gh.push('issue');
      if (JSON.stringify(args) !== JSON.stringify(['issue', 'view', args[2], '--repo', `${BOARD_OWNER}/${BOARD_REPOSITORY}`, '--json', 'state'])) {
        throw new Error(`unexpected issue read: ${JSON.stringify(args)}`);
      }
      const state = issues[Number(args[2])];
      if (state === undefined) throw new Error(`GraphQL: Could not resolve to an issue with the number of ${args[2]}.`);
      return JSON.stringify({ state });
    }
    if (args.some((arg) => arg.startsWith('before='))) {
      log.gh.push('older comments');
      const number = Number(args.find((arg) => arg.startsWith('number='))?.slice(7));
      const page = typeof details === 'function' ? undefined : details[number];
      if (!refuseOlder && page && !Array.isArray(page) && page.previous && args.includes(`before=older-${number}`)) {
        const earlier = cardDetail(number, page.previous);
        return JSON.stringify({ data: { repository: { issue: { number, comments: {
          .../** @type {object} */ (earlier.comments), totalCount: page.older + page.newest.length,
        } } } } });
      }
      throw new Error(refuseOlder ? 'API rate limit exceeded for user ID 12345' : 'HTTP 502: Bad Gateway');
    }
    const query = args.find((arg) => arg.startsWith('query=')) ?? '';
    if (query.includes('fragment CardDetails')) {
      log.gh.push('details');
      if (refuseDetails && !detailsRefused) {
        detailsRefused = true;
        throw new Error('API rate limit exceeded for user ID 12345');
      }
      if (typeof details === 'function') return details(args);
      const cards = [...query.matchAll(/\bi(\d+): issue\(number:/g)].map(([, number]) => Number(number));
      return JSON.stringify({ data: { repository: Object.fromEntries(cards.map((number) => [`i${number}`, cardDetail(number, details[number] ?? [])])) } });
    }
    const kind = boardRequestKind(args);
    const later = args.some((arg) => arg.startsWith('endCursor='));
    log.gh.push(later ? `${kind} next` : kind);
    if (refuseSecondPage && kind === 'board' && later && !refused) {
      refused = true;
      throw new Error('API rate limit exceeded for user ID 12345');
    }
    return paged(args);
  };
  const options = { rawGh };
  return { options, log };
}

// One project's coordinator tools over fakes: `spaces` is what herdr-app lists, the local space whose folder is
// `coordinatorFolder` (the root unless given) with a Coordinator tab of `coordinatorAddresses`. A `tab.new` adds a tab with either a
// shell or a help pane, and `hc run` attaches to the tab in its labels. The fake hc answers by subcommand: `ls` lists
// `terminals` (those carrying every `--label k=v` it is given, by the labels of their entry or else of their `details`
// record, as a real Herdr filters; a finished one only with `--all`, an entry with no state of its own by the state of its record), `get` answers `details` by address (a real `hc get
// --json` record, where its `pid`, `foreground.pid` and `argv` tell a running program from the shell Herdr substituted, or what `replies` holds by
// address; `ls` answers what `replies.ls` holds where it holds one), `run` answers `launch`, `kill` finishes the
// terminal it names, keeping its record and labels, and answers that record, and `rm` removes it.
// A worker machine's ids, addresses included, start `<machine>/`, as Herdr gives them: `space.new --machine` adds its space, `tab.new` a tab
// there, and `hc run --on` a live Claude job in the shapes a real one was captured in, its labels bare. It throws on `--parent`, which Herdr
// looks up on the worker, and on a prefixed label, which opens a phantom space. `remoteRun` sets its outcome: whether the job `starts`, and
// the `reply`, given the reply of a start, which may throw.
// A test changes `terminals` and `details` between starts. `start` runs from coordinator terminal t0 unless its options say
// otherwise, with the injected clock, session id, host name `here`, transcript lookup, model and effort a coordinator
// wires; the repository holds the job branches `branches` and job worktrees `worktrees` (see gitFor), and the tracker answers
// the card comments `details` and the draft pull requests `drafts` and the origin's repository `repository` (see trackerFor),
// and the origin URL reads as `origin` (see gitFor). `unfinished` lists the unfinished jobs over the same tools.
// The transcript lookup answers what `{id}.jsonl` is in a Claude project folder: 'file' a regular file, 'link' a symbolic
// link, undefined none; by default there is none.
export const JOB_PROMPT = (card) => `Run the resume skill for card #${card} as a Herdr job.`;

const CODEX_BIND_FIRST = 'First run exactly node scripts/coordinator.mjs bind-job from the integration root. Stop if it fails.';

const CODEX_DELIVERY_GUIDANCE = 'For delivery follow the Codex Herdr job route in .agents/skills/resume/references/herdr-job.md. Merge only with the pinned merge once the required checks pass; only the waits its merge route names wait for the owner.';

// The delivery guidance a Codex job gets after CODEX_DELIVERY_GUIDANCE where its workflow version declares codex-hook-dispatch.
export const CODEX_PINNED_GUIDANCE = 'Run every merge-watch command as node "$FABRAIK_WORKFLOW_ROOT/scripts/merge-watch.mjs", and the approval preflight as node "$FABRAIK_WORKFLOW_ROOT/scripts/owner-queue.mjs" prepare-approval.';

export const CODEX_JOB_PROMPT = (card) => `${CODEX_BIND_FIRST} ${JOB_PROMPT(card)} ${CODEX_DELIVERY_GUIDANCE}`;

// `text` as a regular expression that matches it literally.
export const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** @typedef {{ code: number, stdout: string, stderr: string }} HerdrReply */
/** @param {{ root?: string, coordinatorFolder?: string, spaces: any[], pages: unknown, refuseDetails?: boolean, refuseOlder?: boolean, details?: DetailReplies, drafts?: DraftReplies, issues?: Record<number, string>, branches?: number[], worktrees?: number[], origin?: string, repository?: { id: string, nameWithOwner: string }, tabNew?: { code: number, stdout: string, stderr: string }, onLaunch?: () => void }} options any because a typed space fails tsc at `spaces.find(...).tabs.push` (TS2532 Object is possibly undefined at 395) without a runtime or assertion change */
export function jobFixture({ root = ROOT, coordinatorFolder = root, spaces, pages, refuseDetails, refuseOlder, details, drafts, issues, branches = [], worktrees = [], origin, repository, tabNew, onLaunch }) {
  const tracker = trackerFor({ pages, refuseDetails, refuseOlder, details, drafts, issues, repository });
  const fixture = { terminals: /** @type {{ address: string, state?: string, labels?: Record<string, string>, [field: string]: unknown }[]} */ ([]),
    machines: /** @type {{ name: string, state: string }[]} */ ([]),
    details: /** @type {Record<string, any>} */ ({ t0: { ...liveRecord({ foregroundPid: 100 }), address: 't0', cwd: root } }), // any because a typed record fails tsc where tests read `details.t7.labels` (TS18048 at 680, 1045 and 1051 if optional) and the liveRecord and listing builders set `labels` on none or `status` to null (TS2322 at 1640 and 1776 if required)
    coordinatorAddresses: ['t0'], app: /** @type {string[][]} */ ([]), helpPanes: new Set(),
    paneCloses: /** @type {{ pane: string, listed: { id: string, tabs: { id: string, terminals?: unknown }[] }[] }[]} */ ([]),
    replies: /** @type {Record<string, { code: number, stdout: string, stderr: string }>} */ ({}),
    launch: { code: 0, stdout: JSON.stringify({ address: 't10' }), stderr: '' },
    remoteRun: /** @type {{ starts: boolean, reply: (started: HerdrReply) => HerdrReply }} */ ({ starts: true, reply: (started) => started }),
    calls: /** @type {string[][]} */ ([]), lines: /** @type {string[]} */ ([]), tracker };
  const runOnWorker = (args) => {
    const words = args.slice(0, args.indexOf('--'));
    const [machine, name, cwd] = ['--on', '--name', '--cwd'].map((flag) => runFlag(words, flag));
    const labels = Object.fromEntries(runLabels(words).map((pair) => pair.split('=')));
    if (words.includes('--parent')) throw new Error('fake hc: a worker cannot look up a --parent of this machine');
    if (Object.values(labels).some((value) => value.startsWith(`${machine}/`))) throw new Error('fake hc: a label holds a prefixed id');
    const pid = 90 + fixture.runs().length;
    const address = `${machine}/t${pid}`;
    const entry = { address, agent: 'claude', cwd, name, parent: 't0', state: 'live', turn: 0 };
    if (fixture.remoteRun.starts) {
      fixture.terminals.push(entry);
      fixture.details[address] = { address, argv: args.slice(words.length + 1), created_ms: Date.parse(RUN_AT), cwd, exit_code: null, finished_ms: null,
        foreground: { name: 'claude', pid }, keep: false, labels, name, parent: 't0', pid, reason: null, rm: false, signal: null, state: 'live',
        status: { app: 'claude-code', state: 'working' }, turn: 0 };
    }
    return fixture.remoteRun.reply({ code: 0, stdout: JSON.stringify(entry), stderr: '' });
  };
  let lastListing = [];
  const herdrApp = async (args) => {
    fixture.app.push(args);
    if (args[0] === 'ls') {
      if (fixture.replies['app ls']) return fixture.replies['app ls'];
      const projected = spaces.map((project) => project.folder === coordinatorFolder && project.machine === null
        ? withCoordinator(project, fixture.coordinatorAddresses) : project);
      lastListing = structuredClone(projected);
      return { code: 0, stdout: JSON.stringify({ spaces: projected }), stderr: '' };
    }
    if (args[1] === 'space.new' && args.includes('--machine')) {
      const { name, folder, tab: tabName, machine } = flagsOf(args);
      const [id, tab, terminal] = ['spnew', 'tbnew', 't89'].map((bare) => `${machine}/${bare}`);
      spaces.push({ id, name, folder, machine, active: false, tabs: [{ id: tab, name: tabName, terminals: [{ terminal, pane: `${machine}/pnew` }] }] });
      return { code: 0, stdout: JSON.stringify({ space: id, tab, terminal }), stderr: '' };
    }
    if (args[1] === 'tab.new') {
      if (tabNew) return tabNew;
      const { space, name, mod } = flagsOf(args);
      const machine = space.slice(0, space.indexOf('/') + 1);
      const bare = `tb-${name.replace(' ', '-')}`;
      const tab = `${machine}${bare}`;
      const terminals = [];
      spaces.find(({ id }) => id === space).tabs.push({ id: tab, name, terminals });
      const pane = `${machine}p-${bare}`;
      if (mod === 'help') {
        fixture.helpPanes.add(pane);
        return { code: 0, stdout: JSON.stringify({ space, tab, pane }), stderr: '' };
      }
      const terminal = 't99';
      terminals.push({ terminal, pane });
      return { code: 0, stdout: JSON.stringify({ space, tab, terminal }), stderr: '' };
    }
    if (args[1] === 'pane.close') {
      const { pane } = args.length === 3 ? JSON.parse(args[2]) : flagsOf(args);
      fixture.paneCloses.push({ pane, listed: lastListing });
      if (!fixture.helpPanes.delete(pane)) return { code: 1, stdout: '', stderr: 'no help pane to close' };
    }
    return { code: 0, stdout: '{}', stderr: '' };
  };
  const hc = async (args) => {
    fixture.calls.push(args);
    if (args[0] === 'ls') {
      if (fixture.replies.ls) return fixture.replies.ls;
      const wanted = args.flatMap((arg, i) => (args[i - 1] === '--label' ? [arg.split('=')] : []));
      const listed = fixture.terminals.filter(({ address, state = fixture.details[address]?.state, labels = fixture.details[address]?.labels }) =>
        (state === 'live' || args.includes('--all')) && wanted.every(([key, value]) => labels?.[key] === value));
      return { code: 0, stdout: JSON.stringify({ hidden_finished: 0, machines: fixture.machines, terminals: listed }), stderr: '' };
    }
    const record = fixture.details[args[1]];
    const missing = { code: 1, stdout: '', stderr: `no terminal ${args[1]}` };
    if (args[0] === 'get') {
      if (fixture.replies[args[1]]) return fixture.replies[args[1]];
      if (!record && /^watch-[0-9a-f]{26}$/.test(args[1])) {
        return { code: 3, stdout: '', stderr: JSON.stringify({ error: { kind: 'not_found', message: missing.stderr } }) };
      }
      return record ? { code: 0, stdout: JSON.stringify(record), stderr: '' } : missing;
    }
    if (args[0] === 'kill') {
      if (!record) return missing;
      delete record.foreground;
      Object.assign(record, { state: 'finished', reason: 'killed', signal: 1, finished_ms: 1795090122648 });
      Object.assign(fixture.terminals.find(({ address }) => address === args[1]) ?? {}, { state: 'finished' });
      return { code: 0, stdout: JSON.stringify(record), stderr: '' };
    }
    if (args[0] === 'rm') {
      if (!record) return missing;
      delete fixture.details[args[1]];
      fixture.terminals = fixture.terminals.filter(({ address }) => address !== args[1]);
      return { code: 0, stdout: '{}', stderr: '' };
    }
    if (args[0] === 'label') {
      if (!record) return missing;
      record.labels = { ...record.labels, ...Object.fromEntries(args.slice(2).map((pair) => pair.split('='))) };
      return { code: 0, stdout: JSON.stringify(record), stderr: '' };
    }
    if (args[0] === 'send') return fixture.replies[`send ${args[1]}`] ?? { code: 0, stdout: '{}', stderr: '' };
    if (args[0] === 'read') return fixture.replies[`read ${args[1]}`] ?? missing;
    if (args[0] === 'run' && args.includes('--on')) return runOnWorker(args);
    if (args[0] === 'run' && fixture.launch.code === 0) {
      const label = (name) => args.find((arg, index) => args[index - 1] === '--label' && arg.startsWith(`${name}=`))?.slice(name.length + 1);
      const tab = spaces.find(({ id }) => id === label('herdr.space'))?.tabs.find(({ id }) => id === label('herdr.tab'));
      const { address } = JSON.parse(fixture.launch.stdout);
      if (tab && address) (tab.terminals ??= []).push({ terminal: address, pane: `p-${address}` });
      onLaunch?.();
    }
    return fixture.launch;
  };
  const git = gitFor(settingsText({ coordinator: { model: 'sonnet', effort: 'high' } }), [], { root, branches, worktrees, origin });
  // The options a coordinator wires beyond the tracker tools are typed loosely so the fake hands startJob what the command does.
  fixture.herdrApp = herdrApp;
  fixture.hc = hc;
  fixture.startOptions = { root, login: 'owner', herdrApp, hc, parent: 't0', ...tracker.options, now: () => Date.parse(RUN_AT),
    newSessionId: () => SESSION, hostname: 'here', transcript: () => undefined, cap: () => 10, capLock: (work) => work(), git,
    print: (line) => fixture.lines.push(line) };
  fixture.start = (card, options = {}) => startJob(/** @type {Parameters<typeof startJob>[0]} */ ({
    ...fixture.startOptions, card, ...options, print: fixture.startOptions.print }));
  fixture.unfinished = (options = {}) => listUnfinished(/** @type {Parameters<typeof listUnfinished>[0]} */ ({ root, login: 'owner', herdrApp, hc, ...tracker.options, hostname: 'here', git,
    ...options, print: (line) => fixture.lines.push(line) }));
  fixture.forward = (options = {}) => startForwarder(/** @type {Parameters<typeof startForwarder>[0]} */ ({ root, herdrApp, hc, parent: 't0', ...options, print: (line) => fixture.lines.push(line) }));
  fixture.runs = () => fixture.calls.filter((args) => args[0] === 'run');
  // `machines` holds the machine rows `hc ls --json` lists. An `address` of `<machine>/<terminal>` is another machine's.
  // A live job terminal of card `card` as `hc ls --json` lists it (no labels, as a real Herdr lists) and `hc get --json` reads it
  // (with its labels), running `foreground`: 'bash' is the shell a kept terminal holds once its program is gone, any other name a
  // program started by the launch form `/usr/bin/env ...`, which keeps the terminal's pid.
  // Its `hc get` status is `status` (a real Herdr state: `working`, `blocked` at a question menu, `done`), or null where the session is still starting.
  // `labels` are further labels of its record, such as the `fabraik.stopped` kind. A test sets `replies['send <address>']` to make
  // `hc send` answer otherwise than exit 0, and `replies['read <address>']` to answer `hc read`, which fails otherwise;
  // `hc label <address> k=v` (or `k=`), one or several, sets each label on the record. The record was created at
  // 2026-11-19T10:00:00Z, two hours before the fixture's clock.
  fixture.addJob = (address, card, foreground, status = 'done', labels = {}) => {
    const name = `fabraik-job-${card}`;
    const pid = 1000 + Number(address.slice(address.lastIndexOf('/') + 2));
    fixture.terminals.push({ address, agent: 'claude', cwd: ROOT, name, parent: 't0', state: 'live', turn: 1 });
    fixture.details[address] = { address, name, state: 'live', keep: true, pid, created_ms: Date.parse('2026-11-19T10:00:00Z'), argv: foreground === 'bash' ? ['/usr/bin/bash'] : ['/usr/bin/env', 'claude'],
      foreground: { name: foreground, pid }, status: status === null ? null : { app: 'claude-code', state: status },
      labels: { 'fabraik.role': 'job', 'fabraik.space': 'spproject1', 'fabraik.card': String(card), ...labels } };
  };
  return fixture;
}

export const READY_BOARD = () => [leanBoardPage([issue(5), issue(6), issue(7), issue(9, { blockers: [{ number: 20, state: 'OPEN' }] })])];

// The exact `hc run` of card `card`'s job session in the tab `tab` of space spproject1, from the coordinator t0, started from
// the real repository `root` under its local main.
export const jobRunArgs = (name, card, tab, root) => {
  const main = pinGit(root, 'rev-parse', 'refs/heads/main');
  return ['run', '--bg', '--keep', '--parent', 't0', '--outlive-parent', '--name', name, '--cwd', root,
    '--label', 'herdr.space=spproject1', '--label', `herdr.tab=${tab}`, '--label', 'fabraik.role=job', '--label', 'fabraik.space=spproject1',
    '--label', `fabraik.card=${card}`, '--label', `fabraik.session=${SESSION}`, '--label', `fabraik.workflow=${main}`, '--label', 'fabraik.model=sonnet', '--label', 'fabraik.effort=high', '--label', `fabraik.runstart=${RUN_AT}`,
    '--json', '--', '/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${RUN_AT}`, `PRE_APPROVED_RUN_CARD=${card}`, 'FABRAIK_COORDINATED_JOB=1', pinMark(root, main),
    'ANTHROPIC_MODEL=sonnet', 'CLAUDE_CODE_EFFORT_LEVEL=high', 'claude', '--permission-mode', 'auto', '--session-id', SESSION, '--', JOB_PROMPT(card)];
};

// A clone of workflowRepository's repository in a folder named `name`, fabraik unless given, so its jobs carry ROOT's job
// names; the clone's path. With `marker`, the repository first commits it as its capability marker.
/** @param {import('node:test').TestContext} t @param {string} [name] @param {string | null} [marker] */
export function fabraikRepository(t, name = 'fabraik', marker = null) {
  const source = workflowRepository(t);
  if (marker !== null) {
    writeFileSync(join(source, WORKFLOW_CAPABILITIES), marker);
    pinGit(source, 'add', WORKFLOW_CAPABILITIES);
    pinGit(source, 'commit', '-m', 'Workflow capabilities');
    pinGit(source, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  }
  pinGit(source, 'clone', '--quiet', source, name);
  return join(source, name);
}

// Commits a stand-in for each shared contract of a Codex job that `root` lacks and moves origin/main with main; the new commit. A
// contract missing from both the pinned commit and the checkout reads as drift.
export function commitCodexContracts(root) {
  for (const path of CODEX_SHARED_CONTRACTS.filter((contract) => !existsSync(join(root, contract)))) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), `${path}\n`);
    pinGit(root, 'add', path);
  }
  pinGit(root, 'commit', '-m', 'Codex contracts');
  pinGit(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return pinGit(root, 'rev-parse', 'HEAD');
}

// A fabraikRepository a Codex job can start from, as `root`, with every shared contract of a Codex job committed, and its main as
// `commit`, the workflow version a fresh job there takes.
export const pinnedProject = (t) => {
  const root = fabraikRepository(t);
  return { root, commit: commitCodexContracts(root) };
};

export const worktreeOf = (card) => `${ROOT}/.claude/worktrees/job-${card}`;

// Adds a kept terminal to a job fixture.
export function addKept(job, address, card, state, labels) {
  const { entry, record } = keptTerminal(address, card, state, labels);
  job.terminals.push(entry);
  job.details[address] = record;
}

// Adds a job of card 21 on another machine at `address`, `<machine>/<terminal>`, retained unless `state` is 'live', whose record
// names the repository `repositoryId`, or none where undefined.
/** @param {any} job @param {string} address @param {string} [repositoryId] @param {'live' | 'finished'} [state] */ // any because jobFixture assigns addJob after its declaration, so its inferred type lacks it
export function addWorkerJob(job, address, repositoryId, state = 'finished') {
  job.addJob(address, 21, 'claude', 'working', { 'fabraik.space': 'spworker', ...(repositoryId !== undefined && { 'fabraik.repository': repositoryId }) });
  if (state === 'live') return;
  job.terminals.at(-1).state = state;
  Object.assign(job.details[address], { state, foreground: null, status: null });
}

// Makes the fixture's `hc run` launch the replacement `address`, live and running Claude, which `hc get` reads with `labels`.
export function launchesReplacement(job, address, labels) {
  job.launch = { code: 0, stdout: JSON.stringify({ address, agent: 'claude', cwd: ROOT, name: 'fabraik-job-5', parent: 't0', state: 'live', turn: 0 }), stderr: '' };
  job.details[address] = { address, argv: ['/usr/bin/env'], cwd: ROOT, exit_code: null, finished_ms: null, foreground: { name: 'claude' }, keep: true, labels,
    name: 'fabraik-job-5', parent: 't0', state: 'live', status: null };
}

// The line a start prints when card `card`'s session `id` cannot be resumed, its record at `address`; the cause is free.
export const unresumable = (card, id, address) =>
  new RegExp(`^Card ${card}'s session ${escaped(id)} could not be resumed: (.+); nothing was started\\. hc rm ${escaped(address)} lets start begin card ${card} as a new session\\.$`);

// Card 5's job with its tab open and its branch job/5; the options give it the recorded transcript `kind`.
export const resumeFixture = (root = ROOT) => jobFixture({ root, spaces: [space('spproject1', 'fabraik', [['tb1', '1'], ['tbjob5', 'job 5']], null, root)], pages: READY_BOARD(), branches: [5] });

export const resumeOptions = (kind) => ({ transcript: (id) => (id === KEPT_SESSION ? kind : undefined) });

export function workflowRepository(t) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'coordinator-pin-')));
  t.after(() => {
    writable(root);
    rmSync(root, { recursive: true, force: true });
  });
  commitWorkflow(root);
  return root;
}

// Makes `root` a repository whose one commit M1, on main and origin/main, holds the shared contracts of a Claude job and notes.txt.
export function commitWorkflow(root) {
  pinGit(root, 'init', '-b', 'main');
  for (const [path, text] of [['.claude/settings.json', '{"hooks":{}}\n'], ['scripts/lib/workflow-pin.mjs', '// pin\n'], [LANE_CONTRACT, '// lane\n'], ['notes.txt', 'M1\n']]) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  pinGit(root, 'add', '.');
  pinGit(root, 'commit', '-m', 'M1');
  pinGit(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return pinGit(root, 'rev-parse', 'HEAD');
}

// Commits a change to a file no shared contract names and moves origin/main with main; the new commit.
export function advanceMain(root, text) {
  writeFileSync(join(root, 'notes.txt'), `${text}\n`);
  pinGit(root, 'commit', '-am', text);
  pinGit(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return pinGit(root, 'rev-parse', 'refs/heads/main');
}

// The argv Herdr retains for a Claude job of card 5 launched with the extra launch marks `marks`.
export const retainedArgv = (marks) => ['/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${KEPT_RUN}`, 'PRE_APPROVED_RUN_CARD=5', 'FABRAIK_COORDINATED_JOB=1', ...marks,
  'ANTHROPIC_MODEL=sonnet', 'CLAUDE_CODE_EFFORT_LEVEL=high', 'claude', '--permission-mode', 'auto', '--resume', KEPT_SESSION, '--', RESUME_PROMPT(5)];

export const workflowLabels = (commit) => ({ ...keptLabels(5), 'fabraik.workflow': commit, 'fabraik.model': 'sonnet', 'fabraik.effort': 'high' });

// Adds card 5's finished kept terminal `address`, whose Claude exited, with its retained `argv` and `labels`.
export function addRetained(job, address, argv, labels) {
  addKept(job, address, 5, 'finished', labels);
  job.details[address].argv = argv;
}

// Card 5's job over the real repository `root`, its tab open and its branch job/5; `onLaunch` runs at its `hc run`.
export const pinnedFixture = (root, onLaunch) => jobFixture({ root, spaces: [space('spproject1', 'fabraik', [['tb1', '1'], ['tbjob5', 'job 5']], null, root)],
  pages: READY_BOARD(), branches: [5], onLaunch });

export const ROOT_ADVANCED = /\b(?:advanced|fast-forwarded)\b/i;

export function assertRootFollowReport(line, reason) {
  assert.match(line, /^[^\r\n]+\r?\n?$/);
  assert.match(line, reason);
}

// The configured Node's 8.3 alias, a portable Node a job could be launched by, and another file a native image could name.
const WINDOWS_NODE_ALIAS = 'C:\\PROGRA~1\\nodejs\\node.exe';

const PORTABLE_NODE = 'C:\\Tools\\Node\\node-portable.exe';

const FOREIGN_NODE = 'C:\\Tools\\Other\\node.exe';

const NETWORK_NODE = '\\\\server\\share\\node.exe';

/**
 * The Windows conditions settledJobFollow breaks one at a time: `script` 'root' launches the root's own coordinator script;
 * `node` 'alias' records the launcher's Node by its 8.3 alias, and 'portable' records and runs another Node; `image`
 * 'foreign' reads another file as the launcher's native image; `argv` 'stale' gives the native launcher a later prompt than
 * its record; `children` 'two' adds a second claude.exe beside the first, and 'not-claude' runs node.exe in its place;
 * `launcherAt` 'worktree' or 'other-card' moves the launcher into card 5's or card 9's worktree, and 'subfolder' into the project root's `docs` folder; `claudeAt` 'root',
 * 'case-sibling' (JOB-5 beside job-5), 'other-card', 'alias' (the worktree's 8.3 alias) or 'foreign' (a sibling folder)
 * moves Claude and its tool; `toolAt` 'root' moves the tool alone; `foreground` 'claude' makes Claude the foreground Herdr
 * reports in place of the launcher; `probe` 'denied' fails the native probe, 'malformed-launches' adds a key to its launch
 * fact, 'duplicate-launch' lists the launch twice and 'changed-sample' changes Claude's birth between its two samples; `longPath` replaces the fake resolver, which
 * keeps each spelling and its case and maps only the Node alias to the configured Node, and with `junction` also card 5's
 * registered worktree to the project root; `labelCard` 9 gives the terminal the label of card 9 while its launch names
 * card 5, `labelCard` '05' gives it the noncanonical label text 05 for card 5, and `node` 'network' records a UNC Node program; `launchCard` 'claude-argument-only' moves the launch's card word
 * after `claude`, 'noncanonical' spells it 05, and 'repeated-in-claude' adds card 9's word after `claude`.
 * @typedef {{ labelCard?: number | string, junction?: true, script?: 'root', node?: 'alias' | 'portable' | 'network', image?: 'foreign', argv?: 'stale', children?: 'two' | 'not-claude', launcherAt?: 'worktree' | 'other-card' | 'subfolder', claudeAt?: 'worktree' | 'root' | 'case-sibling' | 'other-card' | 'alias' | 'foreign', toolAt?: 'root', foreground?: 'claude', probe?: 'denied' | 'malformed-launches' | 'duplicate-launch' | 'changed-sample', launchCard?: 'claude-argument-only' | 'noncanonical' | 'repeated-in-claude', longPath?: (path: string) => string }} WindowsSettledJob
 */

// The Codex program, its two helpers and the open file links of a helper at rest, as a live Codex 0.180.0 showed them. The
// settled Codex job's other processes hold the same harmless links.
const CODEX_PROGRAM = '/usr/lib/openai-codex/bin/codex';
export const CODE_MODE_HOST = '/usr/lib/openai-codex/bin/codex-code-mode-host';
export const NODE_REPL = '/usr/lib/chatgpt/resources/cua_node/bin/node_repl';
const HELPER_FILES = ['/dev/null', 'pipe:[1001]', 'socket:[1002]'];
// The process ids of the settled Codex job's helpers in settledJobFollow.
export const NODE_REPL_PID = 4110;
export const CODE_MODE_HOST_PID = 4111;

/**
 * What a settledJobFollow `codex` job hands its callbacks: the root its card belongs to, the root it was launched at, its
 * registered worktree, its binding and checkout witness files, the process rows and the tabs `herdr-app ls` lists in the
 * project's space, none for a standalone job. A callback may change the rows and the tabs.
 * @typedef {{ root: string, launchRoot: string, worktree: string, binding: string, witness: string, rows: SettledProcess[], tabs: { id: string, name: string, terminals: object[] }[] }} CodexJobState
 */
/**
 * The settled Codex job of settledJobFollow, each option breaking one fact: `unpinned` launches it on no workflow version;
 * `copy` 'damaged' changes one file of its stored version; `launchCard` names another card in its launch only;
 * `repositoryLabel` replaces its repository label only; `listedTab` lists t5 in that tab in place of the bound tbjob5;
 * `binding` 'missing' writes none, 'other-workflow' names another commit and 'other-project' names a second project, whose
 * own space also lists t5; `witness` 'missing' writes none, 'other-thread' names another thread, 'symlink' links to a
 * correct copy and 'open-folder' lets others read the witness's own folder; `processes` changes the process rows of the
 * pids it names and adds the ones it lists anew, by default a Codex child with a root-owned image and no open file in a checkout; `change` applies once, when the process observation
 * starts, after every record was read, between its two samples, or at 'placement', when Herdr is asked for the job's tab
 * again after that observation.
 * @typedef {{ unpinned?: true, copy?: 'damaged', launchCard?: number, repositoryLabel?: string, listedTab?: string, binding?: 'missing' | 'other-workflow' | 'other-project', witness?: 'missing' | 'other-thread' | 'symlink' | 'open-folder', processes?: (job: CodexJobState) => (Partial<SettledProcess> & { pid: number })[], change?: { at: 'observation' | 'between-samples' | 'placement', apply: (job: CodexJobState) => void } }} SettledCodexJob
 */

/** @typedef {{ cwd?: string, cwdError?: string, cwdErrorAfter?: string, cwdErrorFirst?: string, toolOutside?: boolean, grandchild?: { cwd?: string, cwdError?: string, ppid?: string } }} SettledChild */
/**
 * Runs follow-main once over a real repository whose main is the pinned commit of card 5's live Claude job t5, working
 * in its registered worktree, and whose origin/main is one non-contract commit ahead. Each option breaks one settled
 * condition: `marker` is the marker file's text, null for none or 'symlink' for a link to a valid copy; `worktree`
 * 'none' registers no worktree, 'other-card' registers only card 9's, where the job then works, 'both' registers card 5's
 * and card 9's, where the job works; `processesAt` 'root'
 * puts the job's processes at the root, and 'leaderAtRoot' only the terminal's own process; `foreground` 'child' runs the
 * tool command in its own foreground group, which Herdr then reports as the foreground, and with `runtime` 'codex' 'none' gives
 * t5 no foreground, as Codex 0.177 shows, its launch-form argv, a `fabraik.codexhome` label and its Codex binding, written
 * under a test-scoped XDG_STATE_HOME, while `prove` is the process proof follow-main is given; `inventory` 'unprintable' lists t5 under UNPRINTABLE_ADDRESS, 'duplicate' lists t5's row twice and 'no-folder' lists it with
 * no folder, each in the job-labelled listing only; 'disagree' leaves t5
 * out of the unlabelled `hc ls` only; `record` 'label-only' keeps a restored shell's argv, and a Codex record its bare
 * `codex`; `mark` 'outside' names a
 * copy of the snapshot outside the store in both the argv mark and the process environment, and 'no-commit' a mark that names no commit; `environ` 'other-root'
 * names another root's store copy in the process environment only; `wait` adds the job's child terminal t6 named as its
 * wait timer, running `sleep` ('timer') or a Node command ('work') in the worktree; `child` adds the tool's child process 4102 working in
 * `cwd` or failing to read it with `cwdError`, or with `cwdErrorAfter` reading the worktree once and then failing with that code,
 * or with `cwdErrorFirst` failing once with that code and then reading `cwd` or the worktree, `grandchild` adds its child
 * process 4104 the same way, under `ppid` where given and otherwise under 4102 in the same group, and `toolOutside` moves the tool itself out of the worktree;
 * `native` gives t5 a captured Herdr record in place of the built one: its `detail` keeps its own keys, status and omitted
 * foreground, and its `row` replaces t5's listing entry, each taking t5's address, name, parent and folder, the detail also its
 * creation time, keep, pid, launch argv and labels.
 * `retained`, with `runtime` 'codex' and no `home` unless with `followProject`, makes t5 a finished Codex record with no process left, which keeps its workflow
 * label and the mark in its launch-form argv; fetched main then also changes the file `path`, committed at the pin as `from`, to
 * `to`, and the delivery lane follow-main reads for a contract change is an empty one in a scratch folder. Its `local`, for a
 * run without `home`, is committed on local main after the pin, so main has left the pinned bytes before the update.
 * `gate` commits an executable product gate scripts/gates/stop in the repository before the pin; fetched main then also
 * removes it, clears its executable mode ('mode') or changes its text ('content').
 * `terminalCwdErrorAfter` has the terminal's process 4100 read its folder once and then fail with that code. The job's
 * processes, terminal 4100, tool 4101, child and grandchild, are in pid order. With `home`, the repository is instead
 * the coordinated project `enrolled` of a home beside it, whose Coordinator t1 runs from the home, and follow-main runs for
 * the home, whose origin/main is one empty commit ahead of its committed project list; the tip is then the home's. The home
 * is then the workflow owner: its committed main holds the marker file and is the pinned commit, and the mark names the
 * home's store. `homeWorktree` then registers the home's own job worktree for card 3, where nothing works, and `launchAt`
 * 'home' lists t5, its foreground and every Linux process of the job at the home root, where a Home job's Claude stays.
 * With `home` and `followProject`, follow-main runs for the project instead, as `follow-main --project` calls it: the
 * project's git and commits, the home as `coordinatorRoot` and no `enrolledProjects`; the tip is then the project's, and
 * `retained.from` is committed in the project before its local main is read.
 * `contract`, for a run without `home` or `retained`, leaves t5 as it otherwise is and changes the file `path` as `retained`
 * does, with the delivery lane in the caller's own `world`, so that the caller can reach that lane's locks.
 * `codex` makes t5 a Codex job settled in card 5's worktree, on a version that declares its hook dispatch: pinned, bound,
 * witnessed and proven, with its tool in the worktree and Codex and both helpers at the root it was launched at. It is
 * bound as a standalone job, or with `home` and `launchAt` 'home' as a job the home launched for the project. Its binding
 * and witness lie under the test-scoped XDG_STATE_HOME. SettledCodexJob says what each of its options breaks.
 * `workers` gives follow-main the workers and placement `fleet` returns and the updated `project`; its one worker read finds
 * every worker connected with no job, and `duringRead` runs in that read's job listing, handed what `codex` callbacks are.
 *
 * On `platform` 'win32' t5 is a Windows tab instead: its terminal process is the job's `launch-job` launcher, which the
 * configured Node runs from the pin's script with the record's argv at the project root, and its sole child claude.exe,
 * with a tool beneath it, works in card 5's registered worktree; `worktree` 'both' still registers card 9's worktree, where
 * nothing works unless `windows` moves it there. Git keeps the host paths, and every Windows-facing path is projected onto
 * drive C: on a Linux host and kept on a Windows host. There `mark` 'case' spells the store in other letter case, `environ`
 * 'two-marks' gives the child the mark twice, `record` 'wrong-pin' labels the record with fetched main, and each `windows`
 * option breaks one more condition, as WindowsSettledJob says. The result names the exit code, the report line and the tip.
 * @param {import('node:test').TestContext} t
 * @param {{ marker?: string | null, platform?: NodeJS.Platform, runtime?: 'claude' | 'codex', worktree?: 'registered' | 'none' | 'other-card' | 'both', processesAt?: 'worktree' | 'root' | 'leaderAtRoot', foreground?: 'leader' | 'child' | 'none', prove?: (proof: { native: Record<string, unknown>, thread: unknown, codexHome: unknown }) => unknown, inventory?: 'disagree' | 'unprintable' | 'duplicate' | 'no-folder', record?: 'launched' | 'label-only' | 'wrong-pin', mark?: 'store' | 'outside' | 'no-commit' | 'case', environ?: 'mark' | 'other-root' | 'two-marks', wait?: 'timer' | 'work', home?: boolean, followProject?: boolean, homeWorktree?: boolean, launchAt?: 'project' | 'home', child?: SettledChild, terminalCwdErrorAfter?: string, native?: { detail: Record<string, unknown>, row?: Record<string, unknown> }, retained?: { path: string, from: string, local?: string, to: string }, gate?: 'removed' | 'mode' | 'content', windows?: WindowsSettledJob, codex?: SettledCodexJob, workers?: { fleet: () => import('./settings-state.mjs').Fleet, project?: { name: string, repositoryId: string }, duringRead: (job: CodexJobState) => void }, contract?: { path: string, from: string, to: string, world: ReturnType<typeof deliveryWorld> } }} [options]
 */
export async function settledJobFollow(t, { codex, marker = codex ? CODEX_CAPABILITIES : SETTLED_CAPABILITIES, platform = 'linux', runtime = codex ? 'codex' : 'claude', worktree = 'registered',
  processesAt = 'worktree', foreground = 'leader', prove, inventory, record = 'launched', mark = 'store', environ = 'mark', wait, home = false, followProject = false, homeWorktree = false, launchAt = 'project', child, terminalCwdErrorAfter, native, retained, gate, windows = {}, workers, contract } = {}) {
  const root = workflowRepository(t);
  const scratch = realpathSync.native(mkdtempSync(join(tmpdir(), 'coordinator-settled-')));
  t.after(() => {
    writable(scratch);
    rmSync(scratch, { recursive: true, force: true });
  });
  const homeRoot = home ? committedRoot(join(scratch, 'home')) : undefined;
  // The workflow owner, which holds the capability marker and the pinned copy: the home for an enrolled project's job.
  const owner = homeRoot ?? root;
  const gatePath = join(root, 'scripts', 'gates', 'stop');
  if (gate) {
    mkdirSync(dirname(gatePath), { recursive: true });
    writeFileSync(gatePath, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    pinGit(root, 'add', gatePath);
    pinGit(root, 'commit', '-m', 'Product gate');
    pinGit(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  }
  const change = retained ?? contract;
  if (change) {
    mkdirSync(dirname(join(root, change.path)), { recursive: true });
    writeFileSync(join(root, change.path), change.from);
    // Without `followProject` a home run never updates the project, and without `home` the owner's commit below takes it.
    if (followProject) {
      pinGit(root, 'add', change.path);
      pinGit(root, 'commit', '--allow-empty', '-m', 'Retained contract');
      pinGit(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    }
  }
  if (marker !== null) {
    mkdirSync(join(owner, 'scripts', 'lib'), { recursive: true });
    if (marker === 'symlink') {
      writeFileSync(join(owner, 'scripts', 'lib', 'capabilities-copy.json'), SETTLED_CAPABILITIES);
      symlinkSync('capabilities-copy.json', join(owner, WORKFLOW_CAPABILITIES));
    } else {
      writeFileSync(join(owner, WORKFLOW_CAPABILITIES), marker);
    }
    pinGit(owner, 'add', '.');
    pinGit(owner, 'commit', '-m', 'Workflow capabilities');
    pinGit(owner, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  }
  let behind;
  if (homeRoot) {
    mkdirSync(join(homeRoot, '.agents'), { recursive: true });
    writeFileSync(join(homeRoot, '.agents', 'home-projects.json'), JSON.stringify({ projects: [{ name: 'enrolled', path: root,
      repository: `${ENROLLED_OWNER}/enrolled`, board: { tracker: 'github', owner: ENROLLED_OWNER, project: 7 }, coordinated: true }] }));
    behind = homeRootBehind(homeRoot, () => pinGit(homeRoot, 'commit', '--allow-empty', '-m', 'Fetched main'));
    if (homeWorktree) pinGit(homeRoot, 'worktree', 'add', '-b', 'job/3', join(scratch, 'home-job-3'));
  }
  const pin = pinGit(owner, 'rev-parse', 'refs/heads/main');
  repairWorkflowSnapshot({ cwd: owner, commit: pin });
  if (retained?.local !== undefined) {
    writeFileSync(join(root, retained.path), retained.local);
    pinGit(root, 'commit', '-am', 'Local main');
  }
  const localOid = pinGit(root, 'rev-parse', 'refs/heads/main');
  if (change) writeFileSync(join(root, change.path), change.to);
  if (gate === 'removed') rmSync(gatePath);
  if (gate === 'mode') chmodSync(gatePath, 0o644);
  if (gate === 'content') writeFileSync(gatePath, '#!/bin/sh\nexit 1\n');
  const fetchedOid = advanceMain(root, 'M2');
  pinGit(root, 'reset', '--hard', localOid);
  const checkout = join(scratch, 'job-5');
  if (worktree !== 'none') pinGit(root, 'worktree', 'add', '-b', worktree === 'other-card' ? 'job/9' : 'job/5', checkout, localOid);
  const otherCheckout = join(scratch, 'job-9');
  if (worktree === 'both') pinGit(root, 'worktree', 'add', '-b', 'job/9', otherCheckout, localOid);
  const processDir = launchAt === 'home' && homeRoot ? homeRoot
    : processesAt === 'root' || worktree === 'none' ? root : worktree === 'both' ? otherCheckout : checkout;
  const win = platform === 'win32';
  // Git acts on the host paths; only what Windows reports or Herdr records is projected, as in the uncached Windows
  // worktree command test.
  const facing = (path) => (!win || process.platform === 'win32' ? path : win32.normalize('C:' + path));
  const projectRoot = facing(root);
  // Where Herdr lists the job's terminal: the project root, or with `launchAt` 'home' the home root.
  const launchFolder = launchAt === 'home' && homeRoot ? facing(homeRoot) : projectRoot;
  // The store a Windows job's mark must name: the projected common dir's store, joined in Windows form.
  const commonDir = win ? facing(pinGit(owner, 'rev-parse', '--path-format=absolute', '--git-common-dir')) : '';
  let markRoot = win ? win32.join(commonDir, STORE, pin) : pinnedRoot(owner, pin);
  if (mark === 'outside') {
    const copy = join(scratch, 'copy', pin);
    cpSync(pinnedRoot(owner, pin), copy, { recursive: true });
    markRoot = facing(copy);
  }
  if (mark === 'no-commit') markRoot = '/not/a/commit';
  if (mark === 'case') markRoot = win32.join(commonDir, STORE.toUpperCase(), pin);
  const environRoot = environ === 'other-root' ? facing(pinnedRoot(join(scratch, 'other'), pin)) : markRoot;
  const coordinatorFolder = facing(homeRoot ?? root);

  // Only a job a home launched is judged on the tab Herdr lists it in.
  const listing = (tab) => ({ tabs: [{ id: tab, name: 'job 5', terminals: [{ terminal: 't5', pane: `p-${tab}` }] }] });
  const { tabs } = codex && homeRoot ? listing(codex.listedTab ?? 'tbjob5') : { tabs: [] };
  const otherProject = join(scratch, 'other-project');
  if (codex?.binding === 'other-project') mkdirSync(otherProject);
  const job = jobFixture({ root: projectRoot, coordinatorFolder, pages: [],
    spaces: [...(homeRoot ? [space('sphome', 'home', [], null, facing(homeRoot))] : []),
      { ...space('spproject1', basename(root), [], null, projectRoot), tabs },
      ...(codex?.binding === 'other-project' ? [{ ...space('spother', 'other-project', [], null, otherProject), ...listing('tbother5') }] : [])] });
  const created = Date.parse('2026-11-27T10:00:00Z');
  const socket = '/tmp/fixture-herdr.sock';
  const [holderPid, coordinatorPid, callerPid, jobPid, toolPid, waitPid] = [80, 100, 101, 4100, 4101, 4200];
  job.details.t1 = { ...job.details.t0, address: 't1', created_ms: created, cwd: coordinatorFolder };
  job.coordinatorAddresses = ['t1'];
  job.terminals.push({ address: 't1', cwd: coordinatorFolder, state: 'live' });
  const folder = basename(root).toLowerCase().replace(/[^a-z0-9_-]/g, '-');
  const claude = runtime === 'claude';
  const { 'fabraik.session': _session, 'fabraik.workflow': _workflow, ...codexLabels } = workflowLabels(pin);
  const label = record === 'wrong-pin' ? fetchedOid : pin;
  const markWord = `FABRAIK_WORKFLOW_ROOT=${markRoot}`;
  const configuredNode = process.platform === 'win32' ? process.execPath : WINDOWS_NODE;
  const recordedNode = windows.node === 'alias' ? WINDOWS_NODE_ALIAS : windows.node === 'portable' ? PORTABLE_NODE
    : windows.node === 'network' ? NETWORK_NODE : configuredNode;
  const launchWords = retainedArgv([markWord]).slice(1);
  const launchCards = { 'claude-argument-only': ['PRE_APPROVED_RUN_CARD=5'], 'repeated-in-claude': ['PRE_APPROVED_RUN_CARD=9'] }[windows.launchCard] ?? [];
  const launcher = [recordedNode, win32.join(windows.script === 'root' ? projectRoot : markRoot, 'scripts', 'coordinator.mjs'), 'launch-job',
    ...launchWords.filter((word) => windows.launchCard !== 'claude-argument-only' || word !== 'PRE_APPROVED_RUN_CARD=5')
      .map((word) => (windows.launchCard === 'noncanonical' && word === 'PRE_APPROVED_RUN_CARD=5' ? 'PRE_APPROVED_RUN_CARD=05' : word)), ...launchCards];
  const runStart = codexLabels['fabraik.runstart'];
  const unforegrounded = !claude && foreground === 'none';
  const codexLaunch = ['/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${runStart}`, 'PRE_APPROVED_RUN_CARD=5', 'FABRAIK_COORDINATED_JOB=1',
    ...(retained ? [markWord] : []), 'codex', '--no-daemon', '--enable', 'default_mode_request_user_input'];
  const codexProgram = [CODEX_PROGRAM, '--no-daemon', '--enable', 'default_mode_request_user_input'];
  const pinnedCodexLaunch = ['/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${runStart}`, `PRE_APPROVED_RUN_CARD=${codex?.launchCard ?? 5}`,
    ...(homeRoot ? ['PRE_APPROVED_RUN_REPO=R_settled'] : []), 'FABRAIK_COORDINATED_JOB=1', ...(codex?.unpinned ? [] : [markWord]),
    'CODEX_HOME=/fixture/codex-home', ...codexProgram];
  const argv = codex ? pinnedCodexLaunch : !claude ? (retained || (unforegrounded && record === 'launched') ? codexLaunch : ['codex']) : record === 'label-only' ? (win ? WINDOWS_RESTORED.argv : ['/usr/bin/bash']) : win ? launcher : retainedArgv([markWord]);
  const program = claude ? ['claude', '--resume', KEPT_SESSION] : codex ? codexProgram : ['codex'];

  // The Windows tree under t5: the launcher, its Claude child or children, and the tool Claude runs.
  const claudePid = 4101;
  const claudeAt = windows.claudeAt ?? 'worktree';
  if (claudeAt === 'case-sibling') mkdirSync(join(scratch, 'JOB-5'), { recursive: true });
  if (claudeAt === 'foreign') mkdirSync(join(scratch, 'elsewhere'));
  const claudeDir = claudeAt === 'root' ? projectRoot : claudeAt === 'case-sibling' ? facing(join(scratch, 'JOB-5'))
    : claudeAt === 'other-card' ? facing(otherCheckout) : claudeAt === 'alias' ? shortNameOf(checkout)
      : claudeAt === 'foreign' ? facing(join(scratch, 'elsewhere')) : facing(checkout);
  const launcherDir = windows.launcherAt === 'worktree' ? facing(checkout) : windows.launcherAt === 'other-card' ? facing(otherCheckout) : windows.launcherAt === 'subfolder' ? win32.join(projectRoot, 'docs') : projectRoot;
  const nativeImage = windows.image === 'foreign' ? FOREIGN_NODE : windows.node === 'portable' ? PORTABLE_NODE : configuredNode;
  const registeredWorktree = facing(checkout);
  /** @type {{ pid: number, parent: number, image: string, cwd: string, workflow?: string[] }[]} */
  const tree = [
    { pid: jobPid, parent: holderPid, image: win32.basename(nativeImage).toLowerCase(), cwd: launcherDir },
    { pid: claudePid, parent: jobPid, image: windows.children === 'not-claude' ? 'node.exe' : 'claude.exe', cwd: claudeDir,
      workflow: environ === 'two-marks' ? [markRoot, markRoot] : [environRoot] },
    { pid: 4102, parent: claudePid, image: 'bash.exe', cwd: windows.toolAt === 'root' ? projectRoot : claudeAt === 'root' ? facing(checkout) : claudeDir },
    ...(windows.children === 'two' ? [{ pid: 4103, parent: jobPid, image: 'claude.exe', cwd: facing(checkout), workflow: [markRoot] }] : []),
  ];
  const claudeArgv = launcher.slice(launcher.indexOf('claude'));
  const terminalForeground = () => {
    if (win && claude) {
      return windows.foreground === 'claude' || record === 'label-only' ? { name: 'claude.exe', pid: claudePid, cwd: claudeDir, argv: claudeArgv }
        : { name: win32.basename(recordedNode), pid: jobPid, cwd: launcherDir, argv: launcher };
    }
    return foreground === 'child' ? { name: 'bash', pid: toolPid, cwd: processDir, argv: ['bash'] }
      : { name: basename(program[0]), pid: jobPid, cwd: facing(processDir), argv: program };
  };
  const jobName = `${folder.slice(0, 32 - '-job-5'.length)}-job-5`;
  const jobLabels = claude ? { ...workflowLabels(pin), 'fabraik.workflow': label, ...(windows.labelCard ? { 'fabraik.card': String(windows.labelCard) } : {}) }
    : { ...codexLabels, ...(retained || (codex && !codex.unpinned) ? { 'fabraik.workflow': label } : {}), 'fabraik.runtime': 'codex',
      ...(unforegrounded || codex ? { 'fabraik.codexhome': '/fixture/codex-home' } : {}),
      ...(codex && homeRoot ? { 'fabraik.repository': codex.repositoryLabel ?? 'R_settled' } : {}) };
  job.terminals.push(native?.row ? { ...native.row, address: 't5', name: jobName, parent: 't1', cwd: launchFolder } : { address: 't5', cwd: launchFolder, state: retained ? 'finished' : 'live' });
  job.details.t5 = native ? { ...native.detail, address: 't5', name: jobName, parent: 't1', cwd: launchFolder, created_ms: created, keep: true, pid: jobPid, argv, labels: jobLabels }
    : { address: 't5', name: jobName, state: retained ? 'finished' : 'live', keep: true, cwd: launchFolder,
      created_ms: created, parent: 't1', pid: jobPid, reason: null, argv, foreground: unforegrounded || retained ? null : terminalForeground(),
      status: retained ? null : { app: claude ? 'claude-code' : 'codex', state: 'working' }, labels: jobLabels };
  const thread = '7c1e2a90-5b3d-4f6e-8a21-c4d9e0f1a2b3';
  if (unforegrounded) {
    // The job's Codex binding, as the host writes it, from t5's own folder, creation time and parent.
    const state = join(scratch, 'state');
    const bindDir = join(state, 'fabraik-lead', 'codex-delivery');
    mkdirSync(bindDir, { recursive: true, mode: 0o700 });
    const bindingKey = createHash('sha256').update(launchFolder + '\0t5').digest('hex');
    writeFileSync(join(bindDir, 'bind-' + bindingKey + '.json'), JSON.stringify({
      version: 1, root: launchFolder, repositoryId: 'R_settled', card: 5, runStart,
      terminalAddress: 't5', terminalCreatedMs: created, parentAddress: 't1', threadId: thread,
    }), { mode: 0o600 });
  }
  // The witness file of t5's generation in the project's cleanup folder, named and written as the HEAD check records it.
  const sha256 = (text) => createHash('sha256').update(text).digest('hex');
  const witnessDir = join(scratch, 'state', 'fabraik-lead', 'cleanup', sha256(root));
  const witness = join(witnessDir, `witness-${sha256(JSON.stringify(['t5', created, 't1', launchFolder]))}.json`);
  const binding = join(scratch, 'state', 'fabraik-lead', 'codex-delivery', `bind-${sha256(`${launchFolder}\0t5`)}.json`);
  if (codex) {
    const repository = homeRoot ? `${ENROLLED_OWNER}/enrolled` : 'example/one';
    pinGit(root, 'remote', 'add', 'origin', `https://github.com/${repository}.git`);
    if (codex.copy === 'damaged') {
      const stored = join(pinnedRoot(owner, pin), 'notes.txt');
      const { mode } = lstatSync(stored);
      chmodSync(stored, 0o600);
      writeFileSync(stored, 'damaged\n');
      chmodSync(stored, mode & 0o7777);
    }
    mkdirSync(dirname(binding), { recursive: true, mode: 0o700 });
    const bound = { version: homeRoot ? 2 : 3, root: launchFolder, repositoryId: 'R_settled', card: 5, runStart, terminalAddress: 't5',
      terminalCreatedMs: created, parentAddress: 't1', threadId: thread, workflow: codex.binding === 'other-workflow' ? 'b'.repeat(40) : pin,
      ...(homeRoot ? { projectRoot: root, spaceId: 'spproject1', tabId: 'tbjob5' } : {}),
      ...(codex.binding === 'other-project' ? { projectRoot: otherProject, spaceId: 'spother', tabId: 'tbother5' } : {}) };
    if (codex.binding !== 'missing') writeFileSync(binding, JSON.stringify(bound), { mode: 0o600 });
    mkdirSync(witnessDir, { recursive: true, mode: 0o700 });
    const bytes = `${JSON.stringify({ version: 1, root, origin: repository, card: 5, terminalAddress: 't5', terminalCreatedMs: created,
      parentAddress: 't1', launchFolder, runStart, runtime: 'codex',
      sessionId: codex.witness === 'other-thread' ? '7c1e2a90-5b3d-4f6e-8a21-000000000000' : thread,
      worktree: wakeIdentity(checkout), gitAdmin: wakeIdentity(pinGit(checkout, 'rev-parse', '--absolute-git-dir')) })}\n`;
    if (codex.witness === 'symlink') {
      writeFileSync(join(witnessDir, 'copy.json'), bytes, { mode: 0o600 });
      symlinkSync('copy.json', witness);
    } else if (codex.witness !== 'missing') {
      writeFileSync(witness, bytes, { mode: 0o600 });
    }
    if (codex.witness === 'open-folder') chmodSync(witnessDir, 0o755);
  }
  const timerArgv = wait === 'timer' ? ['sleep', '600'] : [process.execPath, 'build.mjs'];
  if (wait) {
    job.terminals.push({ address: 't6', cwd: checkout, state: 'live' });
    job.details.t6 = { address: 't6', name: `${folder.slice(0, 32 - '-job-5-wait'.length)}-job-5-wait`, state: 'live', keep: false,
      cwd: checkout, created_ms: created + 1, parent: 't5', pid: waitPid, reason: null, argv: timerArgv,
      foreground: { name: basename(timerArgv[0]), pid: waitPid, cwd: checkout, argv: timerArgv }, status: null, labels: {} };
  }

  const toolGroup = foreground === 'child' ? toolPid : jobPid;
  const restingFiles = () => (codex ? { openFiles: [...HELPER_FILES] } : {});
  /** @type {SettledProcess[]} */
  const rows = [
    { pid: holderPid, parent: 1, group: holderPid, fg: -1, tty: '?', session: holderPid, device: 0, tick: 100, time: '09:59:59' },
    { pid: coordinatorPid, parent: holderPid, group: coordinatorPid, fg: coordinatorPid, tty: 'pts/5',
      session: coordinatorPid, device: 34821, tick: 200, time: '10:00:00', address: 't1' },
    { pid: callerPid, parent: coordinatorPid, group: callerPid, fg: -1, tty: '?', session: callerPid, device: 0, tick: 300, time: '10:00:01' },
    // The job's Claude keeps the terminal's process; its tool command runs beside it in the same foreground group, or with
    // `foreground` 'child' in its own group, which then owns the terminal's foreground.
    { pid: jobPid, parent: holderPid, group: jobPid, fg: toolGroup, tty: 'pts/7', session: jobPid, device: 34823, tick: 200, time: '10:00:00',
      address: 't5', cwd: codex ? launchFolder : processesAt === 'leaderAtRoot' ? root : processDir, exe: codex ? CODEX_PROGRAM : `/usr/local/bin/${program[0]}`,
      workflow: claude || (codex && !codex.unpinned) ? environRoot : undefined,
      ...(terminalCwdErrorAfter ? { cwdErrorAfter: terminalCwdErrorAfter } : {}), ...restingFiles() },
    { pid: toolPid, parent: jobPid, group: toolGroup, fg: toolGroup, tty: 'pts/7', session: jobPid, device: 34823, tick: 300, time: '10:00:01',
      cwd: child?.toolOutside ? scratch : codex ? checkout : processDir, exe: '/usr/bin/bash', ...restingFiles() },
  ].filter(({ pid }) => !retained || ![jobPid, toolPid].includes(pid));
  /** @type {{ pid: number, parent: number, cwd?: string, cwdError?: string, cwdErrorAfter?: string, cwdErrorFirst?: string }[]} */
  const descendants = child ? [{ pid: 4102, parent: toolPid, ...child },
    ...(child.grandchild ? [{ ...child.grandchild, pid: 4104, parent: Number(child.grandchild.ppid ?? 4102) }] : [])] : [];
  for (const { pid, parent, cwd, cwdError, cwdErrorAfter, cwdErrorFirst } of descendants) {
    rows.push({ pid, parent, group: toolGroup, fg: toolGroup, tty: 'pts/7', session: jobPid, device: 34823, tick: 300, time: '10:00:01',
      ...(cwdError ? { cwdError } : { cwd: cwd ?? processDir }), ...(cwdErrorAfter ? { cwdErrorAfter } : {}), ...(cwdErrorFirst ? { cwdErrorFirst } : {}), ...restingFiles() });
  }
  if (wait) rows.push({ pid: waitPid, parent: holderPid, group: waitPid, fg: waitPid, tty: 'pts/8', session: waitPid, device: 34824,
    tick: 300, time: '10:00:01', address: 't6', cwd: checkout, exe: wait === 'timer' ? '/usr/bin/sleep' : process.execPath, argv: timerArgv, ...restingFiles() });
  /** @type {CodexJobState} */
  const codexJob = { root, launchRoot: launchFolder, worktree: checkout, binding, witness, rows, tabs };
  if (codex) {
    // Codex starts each helper in its own process group, on its own terminal and session, at the root it was launched at.
    const helper = (pid) => ({ pid, parent: jobPid, group: pid, fg: jobPid, tty: 'pts/7', session: jobPid, device: 34823, tick: 300, time: '10:00:01',
      cwd: launchFolder, uid: 0, mode: 0o100755, openFiles: [...HELPER_FILES] });
    rows.push({ ...helper(NODE_REPL_PID), exe: NODE_REPL, argv: [NODE_REPL, '--require-browser-access'] },
      { ...helper(CODE_MODE_HOST_PID), exe: CODE_MODE_HOST, argv: [CODE_MODE_HOST, '--listen', 'grpc+stdio://'] });
    for (const changed of codex.processes?.(codexJob) ?? []) {
      const row = rows.find(({ pid }) => pid === changed.pid);
      if (row) Object.assign(row, changed);
      else rows.push({ ...helper(changed.pid), ...changed });
    }
  }
  const accountHome = facing(join(scratch, 'account'));
  const interpreter = win32.join(accountHome, '.local', 'share', 'fabraik', 'root-observer', 'Scripts', 'python.exe');
  const nativeArgv = windows.argv === 'stale' ? [...launcher.slice(0, -1), 'a later prompt'] : launcher;
  const manualProcessOps = win ? {
    accountHome: () => accountHome,
    /** @param {string} path @param {'file' | 'directory'} kind */
    resolveWindowsPath(path, kind) {
      if (kind === 'directory' || win32.normalize(path) === interpreter) return win32.normalize(path);
      throw new Error('unexpected native path resolution');
    },
    longPath: windows.longPath ?? ((path) => (path === WINDOWS_NODE_ALIAS ? configuredNode
      : windows.junction && win32.normalize(path) === registeredWorktree ? projectRoot : win32.normalize(path))),
    /** @param {string} _tool @param {string[]} _argv @param {string} [input] */
    run(_tool, _argv, input) {
      if (windows.probe === 'denied') return { status: 1, stdout: '', stderr: '' };
      assert.ok(typeof input === 'string');
      const request = JSON.parse(input);
      if (!isDeepStrictEqual(request.terminals, [{ address: 't5', pid: jobPid }])) throw new Error('unexpected observed terminals');
      const sample = tree.map(({ pid, parent, image }, index) => ({ rootPid: jobPid, pid, ppid: parent, birth: 1_795_725_666 + index, image }));
      const after = structuredClone(sample);
      if (windows.probe === 'changed-sample') after[1].birth += 1;
      const launches = request.launches.flatMap((pid) => {
        if (pid !== jobPid) throw new Error('unexpected launch pid');
        const fact = { pid, image: nativeImage, argv: nativeArgv,
          children: tree.filter(({ parent }) => parent === pid).map((child) => ({ pid: child.pid, workflow: child.workflow })) };
        if (windows.probe === 'duplicate-launch') return [fact, fact];
        return [windows.probe === 'malformed-launches' ? { ...fact, cwd: launcherDir } : fact];
      });
      return { status: 0, stderr: '', stdout: JSON.stringify({ before: sample, after,
        roots: [{ pid: jobPid, creatorPid: holderPid, creatorBirth: 1_795_725_665, verified: true, idle: false }],
        directories: tree.map(({ pid, cwd }) => ({ pid, path: cwd })), launches }) };
    },
  } : settledProcessOps({ rows, socket, callerPid });
  let { herdrApp } = job;
  if (codex?.change) {
    // The observer reads the process table once before its first sample and once after each sample. A later read passes
    // every moment below, so each change applies once.
    const { at, apply } = codex.change;
    const { run } = manualProcessOps;
    let tableReads = 0;
    manualProcessOps.run = (tool, args, input) => {
      if (tool === 'ps') {
        tableReads += 1;
        if (tableReads === { observation: 1, 'between-samples': 2 }[at]) apply(codexJob);
      }
      return run(tool, args, input);
    };
    if (at === 'placement') {
      let applied = false;
      herdrApp = (args) => {
        if (!applied && tableReads >= 3) {
          applied = true;
          apply(codexJob);
        }
        return job.herdrApp(args);
      };
    }
  }
  const hc = async (args) => {
    if (args.join(' ') === 'server status --json') return fixtureHolders(holderPid);
    const reply = await job.hc(args);
    if (!inventory || args[0] !== 'ls') return reply;
    const listing = JSON.parse(reply.stdout);
    if (inventory !== 'disagree') {
      if (!args.includes('--label')) return reply;
      const terminals = inventory === 'duplicate' ? [...listing.terminals, listing.terminals.find(({ address }) => address === 't5')]
        : listing.terminals.map((terminal) => terminal.address !== 't5' ? terminal
          : { ...terminal, ...(inventory === 'unprintable' ? { address: UNPRINTABLE_ADDRESS } : { cwd: null }) });
      return { ...reply, stdout: JSON.stringify({ ...listing, terminals }) };
    }
    if (args.includes('--label')) return reply;
    return { ...reply, stdout: JSON.stringify({ ...listing, terminals: listing.terminals.filter(({ address }) => address !== 't5') }) };
  };
  const gitIn = (cwd) => (args) => {
    const stdout = execFileSync('git', args, { cwd, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
    if (facing(cwd) === cwd) return stdout;
    if (args[0] === 'worktree' && args[1] === 'list') return stdout.replace(/(^|\0)worktree ([^\0]+)/g, (_, start, path) => start + 'worktree ' + facing(path));
    if (args.includes('--show-toplevel') || args.includes('--git-common-dir')) return facing(stdout.trimEnd()) + '\n';
    return stdout;
  };
  const git = gitIn(root);
  // The settled Codex job's own process alone is proven: t5, its bound thread and its Codex home.
  const proveSettled = ({ native: proven, thread: provenThread, codexHome }) => {
    if (proven.address !== 't5' || provenThread !== thread || codexHome !== '/fixture/codex-home') throw new Error('not the settled Codex job');
    return () => {};
  };
  const follow = { root: projectRoot, git, localOid, fetchedOid, proveCodexProcess: prove ?? (codex ? proveSettled : undefined) };
  if (change) {
    // A `codex` job without `home` has this origin already.
    if (!codex) pinGit(root, 'remote', 'add', 'origin', DELIVERY_ORIGIN);
    const world = contract?.world ?? deliveryWorld(t);
    Object.assign(follow, { gh: () => JSON.stringify({ id: DELIVERY_ID, nameWithOwner: DELIVERY_REPO, defaultBranchRef: { name: 'main' } }),
      deliveryState: { platform, accountHome: join(world.scratch, 'account'), lockRoot: world.lockRoot, watchStateDir: world.watchStateDir } });
  }
  let tipRoot = root;
  if (homeRoot && followProject) {
    Object.assign(follow, { coordinatorRoot: facing(homeRoot) });
  } else if (homeRoot) {
    Object.assign(follow, { root: facing(homeRoot), git: gitIn(homeRoot), ...behind,
      enrolledProjects: () => [{ name: 'enrolled', root: projectRoot, git }] });
    tipRoot = homeRoot;
  }
  if (workers) {
    const { fleet, project, duringRead } = workers;
    /** @type {typeof hc} */
    const workerHc = async (args) => {
      if (args[0] !== 'ls') throw new Error(`unexpected worker read: hc ${args.join(' ')}`);
      duringRead(codexJob);
      const machines = [...fleet().workers.keys()].map((name) => ({ name, state: 'connected' }));
      return { code: 0, stdout: JSON.stringify({ hidden_finished: 0, machines, terminals: [] }), stderr: '' };
    };
    Object.assign(follow, { fleet, project, workerReads: { hc: () => workerHc, clock: () => 0 } });
  }
  // existing behaviour: the binding's XDG_STATE_HOME holds only during this call, so the process keeps its own value
  // however many calls one test makes.
  const stateHome = process.env.XDG_STATE_HOME;
  const scopedState = unforegrounded || codex !== undefined;
  if (scopedState) process.env.XDG_STATE_HOME = join(scratch, 'state');
  let code;
  try {
    code = await followMain({
      herdrApp, hc, parent: 't1', capLock: (work) => work(), print: (line) => job.lines.push(line),
      platform, manualProcessOps, ...(win ? { node: configuredNode } : {}), ...follow,
    });
  } finally {
    if (scopedState) {
      if (stateHome === undefined) delete process.env.XDG_STATE_HOME;
      else process.env.XDG_STATE_HOME = stateHome;
    }
  }
  const tip = pinGit(tipRoot, 'rev-parse', 'refs/heads/main');
  return { code, line: job.lines.join(' | '), tip: tip === follow.localOid ? 'local' : tip === follow.fetchedOid ? 'fetched' : 'unexpected' };
}

// A job terminal address outside Herdr's plain form: an escape sequence and a space.
const UNPRINTABLE_ADDRESS = '\u001b[2Jt5 x';

// A project space whose Coordinator tab holds the terminals `entries`, as `herdr-app ls` lists them.
export const coordinatorListing = (terminals) => ({ spaces: [{ ...space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT),
  tabs: [{ id: 'tb1', name: '1', terminals: [] }, { id: 'tbc', name: 'Coordinator', terminals }] }] });

export const listed = (...addresses) => addresses.map((terminal) => ({ terminal }));

export const trackerWrites = (job) => job.tracker.log.calls.filter(([tool, verb, ...args]) => !(tool === 'pr' && verb === 'list')
  && !(tool === 'api' && verb === 'graphql' && args.some((arg) => arg.startsWith('query=') && !/^query=\s*mutation\b/.test(arg))));

export function assertStartReadsOnly(job, reason) {
  assert.deepEqual({
    app: job.app.filter(([kind]) => kind !== 'ls'),
    terminals: job.calls.filter(([kind]) => !['ls', 'get'].includes(kind)),
    tracker: trackerWrites(job),
  }, { app: [], terminals: [], tracker: [] }, reason);
}

export const codexExecutable = '/fixture/codex/0.173.0-alpha.4/codex';

// The preflight result every Codex job stub carries beside its executable: the release the preflight's source reported.
export const CODEX_PREFLIGHT_FIXTURE = { release: '0.171.0', codexHome: '/home/fixture/.codex' };

const resumedPrompt = `${CODEX_BIND_FIRST} Your session was resumed after a restart. If you were waiting on the owner, first re-run node scripts/board.mjs --waits 5 --herdr; `
  + 'if it still names show-me-first, ask again through your question menu with the answer I removed the marker. '
  + 'If it names settings or check, follow the merge route in .agents/skills/resume/references/herdr-job.md, whose verdict for your delivery phase decides whether to ask that question again. '
  + `Otherwise carry on with card #5. ${CODEX_DELIVERY_GUIDANCE}`;

// The exact `hc run` of card 5's Codex job from the coordinator `parent`, resuming `thread` where given. `pin` is the real root it
// runs from and its workflow version; without it the launch is one of ROOT that records no version.
/** @param {string} parent @param {string} runStart @param {string} [thread] @param {string} [program] @param {{ model: string, effort: string }} [choice] @param {{ root: string, commit: string }} [pin] */
export const codexJobRunArgs = (parent, runStart, thread, program = codexExecutable, choice, pin) => ['run', '--bg', '--keep', '--parent', parent, '--outlive-parent',
  '--name', 'fabraik-job-5', '--cwd', pin?.root ?? ROOT, '--label', 'herdr.space=spproject1', '--label', 'herdr.tab=tbjob5',
  '--label', 'fabraik.role=job', '--label', 'fabraik.space=spproject1', '--label', 'fabraik.card=5',
  '--label', 'fabraik.runtime=codex', '--label', `fabraik.codexhome=${CODEX_PREFLIGHT_FIXTURE.codexHome}`, ...(choice ? ['--label', `fabraik.model=${choice.model}`, '--label', `fabraik.effort=${choice.effort}`] : []),
  ...(pin ? ['--label', `fabraik.workflow=${pin.commit}`] : []), '--label', `fabraik.runstart=${runStart}`, '--json', '--', '/usr/bin/env',
  `PRE_APPROVED_RUN_SESSION=${runStart}`, 'PRE_APPROVED_RUN_CARD=5', 'FABRAIK_COORDINATED_JOB=1', ...(pin ? [pinMark(pin.root, pin.commit)] : []), `CODEX_HOME=${CODEX_PREFLIGHT_FIXTURE.codexHome}`,
  program, '--no-daemon', '--enable', 'default_mode_request_user_input',
  ...(thread ? ['resume', thread] : []), ...(choice ? ['-m', choice.model, '-c', `model_reasoning_effort=${choice.effort}`] : []),
  '--', thread ? resumedPrompt : CODEX_JOB_PROMPT(5)];

export const nativeArgv = (command) => command.slice(command.indexOf('--') + 1);

export const codex = liveRecord({ foreground: 'codex', argv: ['codex', '--no-daemon'], status: { state: 'working' }, foregroundPid: 100 });

// Card 5's Codex job started by the Codex coordinator t90 from `root`, which must be a real repository, such as fabraikRepository
// makes, for a start that launches. With `restart` its stopped record t10 is pinned to the commit `workflow` in its label, launch and
// version 3 binding, or without `workflow` records no workflow version and has a version 1 binding. `launch(address, ...)` makes
// the next `hc run` start the replacement `address`, carrying that run's Codex home and workflow labels and `labels`; its binding,
// version 3 where the run is labelled with a workflow version, passes through `alter`.
/** @param {boolean} [restart] @param {[string, string][]} [tabs] @param {{ root?: string, workflow?: string, branches?: number[], pages?: unknown }} [options] */
export const codexJobFixture = (restart = false, tabs = [['tbjob5', 'job 5']], {
  root = ROOT,
  workflow,
  branches = restart ? [5] : [],
  pages = restart ? [leanBoardPage([issue(5, { status: 'In progress' })])] : READY_BOARD(),
} = {}) => {
  const receipts = new Map();
  let onLaunch = () => {};
  const job = jobFixture({ root, spaces: [space('spproject1', 'fabraik', tabs, null, root)],
    pages, branches, onLaunch: () => onLaunch() });
  job.coordinatorAddresses = ['t90'];
  job.details.t90 = { ...codex, status: { app: 'codex', state: 'working' }, address: 't90', cwd: root };
  const record = (address, parent, runStart, argv, state, extra = {}) => {
    const labels = { 'herdr.space': 'spproject1', 'herdr.tab': 'tbjob5', 'fabraik.role': 'job', 'fabraik.space': 'spproject1',
      'fabraik.card': '5', 'fabraik.runtime': 'codex', 'fabraik.runstart': runStart, ...extra };
    const created_ms = 1795090122648 + Number.parseInt(address.slice(1), 36);
    const entry = { address, agent: 'codex', cwd: root, name: 'fabraik-job-5', parent, state };
    const foreground = state === 'live' ? { name: 'codex', pid: codex.pid, argv, cwd: root } : undefined;
    job.terminals.push(entry);
    job.details[address] = { ...entry, keep: true, created_ms, pid: codex.pid, argv, labels, foreground,
      status: state === 'live' ? { app: 'codex', state: 'working' } : null };
    const pinned = labels['fabraik.workflow'];
    return { version: pinned ? 3 : 1, root, repositoryId: 'R_1', card: 5, runStart, terminalAddress: address,
      terminalCreatedMs: created_ms, parentAddress: parent, threadId: KEPT_SESSION, ...(pinned ? { workflow: pinned } : {}) };
  };
  if (restart) receipts.set('t10', record('t10', 't90', KEPT_RUN, nativeArgv(codexJobRunArgs('t90', KEPT_RUN, undefined, 'codex', undefined, workflow ? { root, commit: workflow } : undefined)), 'finished',
    workflow ? { 'fabraik.workflow': workflow } : {}));
  const launch = (address, parent, runStart, alter = (receipt) => receipt, labels = {}) => {
    job.launch = { code: 0, stdout: JSON.stringify({ address }), stderr: '' };
    onLaunch = () => {
      const run = job.runs().at(-1);
      const launched = Object.fromEntries(run.filter((word) => /^fabraik\.(?:codexhome|workflow)=/.test(word)).map((word) => word.split('=')));
      const receipt = record(address, parent, runStart, nativeArgv(run), 'live', { ...launched, ...labels });
      receipts.set(address, alter(receipt));
    };
  };
  /** @param {{ verifyExecutable?: () => void, [key: string]: unknown }} [options] */
  const start = ({ verifyExecutable = () => {}, ...options } = {}) => job.start(5, {
    parent: 't90',
    git: gitFor(settingsText({ runtimes: ['claude', 'codex'], coordinator: { runtime: 'claude', model: 'sonnet', effort: 'high' } }), [], { root, branches }),
    checkCodexHooks: async ({ root: checked }) => {
      job.calls.push(['<hooks>', checked]);
      return { status: 'ready', ...CODEX_PREFLIGHT_FIXTURE, executable: codexExecutable, verifyExecutable: () => {
        job.calls.push(['<verify-executable>']);
        verifyExecutable();
      } };
    },
    readCodexBinding: ({ root: bound, address }) => {
      const receipt = receipts.get(address);
      const observed = typeof receipt === 'function' ? receipt() : receipt ?? null;
      job.calls.push(['<binding>', bound, address, observed?.threadId ?? 'absent']);
      return observed;
    },
    capLock: async (work) => {
      job.calls.push(['<lock>']);
      try { return await work(); } finally { job.calls.push(['</lock>']); }
    },
    proveCodexProcess: codexProcessProof().prove,
    ...options,
  });
  return { job, launch, receipts, start };
};

// Card 5's Codex claims on the board repository: an earlier one by `owner` at 11:50 and the current one at 12:11. A native
// claim history item is `claimReceipt(posted, prior)`: the completed claim command `command`, run in `cwd`, that posted
// `posted` after the comments `prior`, with the claim script's receipt lines as its output.
export function codexClaimFixture() {
  const repo = `${BOARD_OWNER}/${BOARD_REPOSITORY}`;
  const issueUrl = `https://github.com/${repo}/issues/5`;
  const earlierClaim = { id: 'IC_prior', author: { login: 'owner' }, createdAt: '2026-11-19T11:50:00Z',
    url: `${issueUrl}#issuecomment-4123456788`, body: 'Claim: here, Codex, 2026-11-19T11:50Z' };
  const claim = { id: 'IC_current', author: { login: 'owner' }, createdAt: '2026-11-19T12:11:00Z',
    url: `${issueUrl}#issuecomment-4123456789`, body: 'Claim: here, Codex, 2026-11-19T12:11Z' };
  const claimLine = ({ createdAt, url, body }, index) => JSON.stringify(['claim', index + 1, 'owner', createdAt, url, body]);
  const claimReceipt = (posted, prior, { cwd = ROOT, command = "/usr/bin/bash -lc 'node scripts/board-claim.mjs 5 --intake intake.txt --runtime Codex'" } = {}) => ({
    turnId: `turn-${posted.id}`,
    startedAtMs: Date.parse(posted.createdAt) - 1000,
    completedAtMs: Date.parse(posted.createdAt) + 1000,
    item: {
      type: 'commandExecution', id: `command-${posted.id}`, cwd, status: 'completed', exitCode: 0,
      command,
      aggregatedOutput: [
        'before: ["state","OPEN"]',
        'before: ["assignees",[]]',
        ...prior.map((comment, index) => `before: ${claimLine(comment, index)}`),
        `before: ["comments",${prior.length}]`,
        'before: ["board","Ready"]',
        'before: ["boards",1]',
        'wrote: ["column","In progress"]',
        'wrote: ["assignee","@me"]',
        `wrote: ${JSON.stringify(['claim', posted.body, posted.url])}`,
        'after: ["state","OPEN"]',
        'after: ["assignees",["owner"]]',
        ...[...prior, posted].map((comment, index) => `after: ${claimLine(comment, index)}`),
        `after: ["comments",${prior.length + 1}]`,
        `outcome: Free: the session's own claim, comment ${prior.length + 1} at ${posted.url}, is the first new claim, so it holds the card`,
        '',
      ].join('\n'),
    },
  });
  return { repo, issueUrl, earlierClaim, claim, claimReceipt };
}

export const newTabs = (app) => app.filter(([kind, command]) => kind === 'do' && command === 'tab.new');

// The project folder and Node executable of the Windows cases; a project space at `folder` with no Coordinator tab; and a project
// space at the Windows folder whose Coordinator tab holds `terminals`.
export const WINDOWS_ROOT = 'C:\\r';

export const WINDOWS_NODE = 'C:\\Program Files\\nodejs\\node.exe';

// `hc get --json` records recorded on Windows, labelled with this fixture's space and tab: a coordinator running through Herdr's
// PowerShell wrapper, the same wrapper after its program exited to the `-NoExit` shell, and a Coordinator tab Herdr restored after a restart.
export const WINDOWS_RUNNING = JSON.parse(String.raw`{"address":"t5","argv":["powershell.exe","-NoExit","-Command","& 'node' 'C:\\r\\scripts\\coordinator.mjs' 'launch' '--runtime' 'claude' '--login' 'owner' '--model' 'opus' '--effort' 'medium'"],"cols":120,"created_ms":1795726188608,"cwd":"C:\\Users\\tester","die_with_parent":false,"exit_code":null,"finished_ms":null,"foreground":{"argv":["C:\\Program Files\\nodejs\\node.exe","C:\\r\\scripts\\coordinator.mjs","launch","--runtime","claude","--login","owner","--model","opus","--effort","medium"],"cwd":"C:\\Users\\tester","name":"node.exe","pid":6080},"identity":"ghostty","keep":true,"labels":{"herdr.seen":"0","herdr.space":"spproject1","herdr.tab":"tbc","where":"~ / probe-claude"},"name":null,"notify":true,"parent":null,"pid":5180,"reason":null,"reported":false,"rm":false,"rows":33,"screen":"exact","signal":null,"state":"live","status":null,"status_ms":null,"template":null,"title":"claude","turn":0}`);

export const WINDOWS_RESTORED = JSON.parse(String.raw`{"address":"t1","argv":["powershell.exe","-NoExit","-Command","$global:__hc_prompt = $function:prompt; function global:prompt { $p = & $global:__hc_prompt; $l = $ExecutionContext.SessionState.Path.CurrentLocation; if ($l.Provider.Name -eq 'FileSystem') { try { [Environment]::CurrentDirectory = $l.ProviderPath } catch {} }; $p }"],"cols":120,"created_ms":1795725665994,"cwd":"C:\\Users\\tester","die_with_parent":false,"exit_code":null,"finished_ms":null,"foreground":{"argv":["C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe","-NoExit","-Command","$global:__hc_prompt = $function:prompt; function global:prompt { $p = & $global:__hc_prompt; $l = $ExecutionContext.SessionState.Path.CurrentLocation; if ($l.Provider.Name -eq 'FileSystem') { try { [Environment]::CurrentDirectory = $l.ProviderPath } catch {} }; $p }"],"cwd":"C:\\Users\\tester","name":"powershell.exe","pid":5124},"identity":"ghostty","keep":true,"labels":{"herdr.seen":"0","herdr.space":"spproject1","herdr.tab":"tbc","where":"~ / 1"},"name":null,"notify":true,"parent":null,"pid":5124,"reason":null,"reported":false,"rm":false,"rows":33,"screen":"exact","signal":null,"state":"live","status":null,"status_ms":null,"template":null,"title":"Administrator: C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe","turn":0}`);

// One launch with a recording `spawn` answering `reply`: its exit code, the spawn calls and what it printed.
/** @param {Record<string, string>} options @param {{ status: number | null, signal: string | null, error?: Error }} [reply] */
export async function launched(options, reply = { status: 0, signal: null }) {
  const calls = [];
  const lines = [];
  const code = await launchCoordinator({ ...options, env: { PATH: 'C:\\bin' }, print: (line) => lines.push(line),
    spawn: (program, args, spawnOptions) => {
      calls.push({ program, args, stdio: spawnOptions.stdio, env: spawnOptions.env });
      return reply;
    } });
  return { code, calls, said: lines.join('\n') };
}

// A physical lock folder of mode 0700, as the lock requires of its folder off Windows.
export function lockFolder(t) {
  // eslint-disable-next-line no-restricted-syntax -- plain realpath: uncompared, test state folder only joined and written under
  const state = realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-cap-lock-')));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  return state;
}

export const WATCH_TIME = 'Thu Nov 19 12:00:00 2026';

export const WATCH_LAUNCH = { pid: 4200, ppid: process.pid, started: WATCH_TIME, args: 'gh webhook forward --repo example/one --events pull_request' };

export const WATCH_FORWARD = { pid: 4300, ppid: 4200, started: WATCH_TIME, args: 'gh-webhook forward --repo example/one --events pull_request' };

export const WATCH_IDENTITY = ({ pid, started }) => ({ pid, started });

export const replacementRecord = () => ({
  watch: { pid: 4100, started: WATCH_TIME }, launcher: WATCH_IDENTITY(WATCH_LAUNCH), forwarder: WATCH_IDENTITY(WATCH_FORWARD), hookId: 77,
});

export const forwardWatcherRecord = (address, parent, cwd, scope, watch) => ({
  ...liveRecord({ foreground: 'node', argv: [process.execPath, join(cwd, 'scripts', 'coordinator.mjs'), ...watch], status: null, pid: 300, foregroundPid: 300 }),
  address, parent, cwd, created_ms: 1795090122648, labels: { 'fabraik.role': 'forwarder', 'fabraik.space': scope, 'herdr.space': scope, 'herdr.tab': 'tb-job-notes' },
});

// The home coordinator runs each enrolled project from the home: the owner of every enrolled project below, its board number
// 7, and an enrolled clone whose origin reads as that owner's GitHub repository of the clone's name while fetches stay local.
// Its workflow version carries the capability marker `marker`, BOUND_CAPABILITIES unless given, or none where null. The clone is
// at `folder`, relative to the repository it is cloned from, home/projects/<name> unless given, where enrolledHome lists it.
/** @param {import('node:test').TestContext} t @param {string} name @param {string | null} [marker] @param {string} [folder] */
export function enrolledRepository(t, name, marker = BOUND_CAPABILITIES, folder = join('home', 'projects', name)) {
  const clone = fabraikRepository(t, folder, marker);
  const origin = `https://github.com/${ENROLLED_OWNER}/${name}.git`;
  pinGit(clone, 'remote', 'set-url', 'origin', origin);
  pinGit(clone, 'config', `url.${clone.slice(0, -(folder.length + 1))}.insteadOf`, origin);
  return clone;
}

// The home whose projects folder holds the enrolled clones `clones`, the folder above the first's: a repository whose fetched
// main holds `settings`, listing each clone as a coordinated project of its folder's name on board 7, bound to the repository ID
// R_<folder> that homeJobFixture's GitHub gives its origin. The settings default to those jobFixture's git answers, a copy kept
// here because an enrolled start reads its coordinator model from the home. The home owns its projects' workflow version, which
// carries the capability marker `marker`, BOUND_CAPABILITIES unless given, or none where null.
/** @param {string[]} clones @param {string} [settings] @param {string | null} [marker] */
export function enrolledHome(clones, settings = settingsText({ coordinator: { model: 'sonnet', effort: 'high' } }), marker = BOUND_CAPABILITIES) {
  const home = committedRoot(dirname(dirname(clones[0])), pinGit, { '.agents/factory-settings.json': settings,
    ...(marker === null ? {} : { [WORKFLOW_CAPABILITIES]: marker }) });
  const projects = clones.map((clone) => ({ name: basename(clone), path: clone, repository: `${ENROLLED_OWNER}/${basename(clone)}`,
    repositoryId: `R_${basename(clone)}`, board: { tracker: 'github', owner: ENROLLED_OWNER, project: 7 }, coordinated: true }));
  writeFileSync(join(home, '.agents', 'home-projects.json'), JSON.stringify({ projects }));
  return home;
}

// A start of the clone `root` from `home`: the home space holds the Coordinator t0, running from the home, and an empty tab
// job 5 tbhomejob5; `project` is the clone's own space and `others` the further spaces listed between them. The clone's origin
// reads as `origin`, its enrolled GitHub repository unless given, and GitHub names that origin's repository R_<folder> as
// `nameWithOwner`, the enrolled owner's repository of the folder's name unless given. `details` holds the card comments (see jobFixture).
/** @param {{ root: string, home: string, project: object, others?: object[], pages?: unknown, details?: DetailReplies, branches?: number[], origin?: string, nameWithOwner?: string }} options */
export function homeJobFixture({ root, home, project, others = [], pages = READY_BOARD(), details, branches = [],
  origin = `https://github.com/${ENROLLED_OWNER}/${basename(root)}.git`, nameWithOwner = `${ENROLLED_OWNER}/${basename(root)}` }) {
  const job = jobFixture({ root, coordinatorFolder: home, pages, details, branches, origin, repository: { id: `R_${basename(root)}`, nameWithOwner },
    spaces: [space('sphome', 'home', [['tbhomejob5', 'job 5']], null, home), ...others, project] });
  job.details.t0.cwd = home;
  // Where the start looks for launch journals, so no test reads the real state folder. It does not exist until a test makes it,
  // and inside `.git` it never shows as a changed file.
  job.startOptions.stateFolder = join(home, '.git', 'launch-state');
  return job;
}

// A round enters after the target-code sweep. Keep the real checkout, activation, inventory and start decisions. The project's
// settings reads answer the job's canned settings, or with `realSettings` the file the repository itself holds.
export function automaticRound(t, job, home = job.startOptions.root, { realSettings = false } = {}) {
  const { root, now } = job.startOptions;
  const enrolled = home !== root;
  const file = reconciliationFile(home, lockFolder(t), { heartbeat: now(), space: enrolled ? 'sphome' : 'spproject1' });
  file.write();
  setReconciliationParent(job, file.monitor);
  /** @type {string[][]} */
  const updates = [];
  /** @type {string[][]} */
  const writes = [];
  const git = (args) => {
    if (args[0] === 'fetch' || args[0] === 'remote' || (!realSettings && ['show', 'ls-tree'].includes(args[0]) && args.at(-1).endsWith('.agents/factory-settings.json'))) {
      return job.startOptions.git(args);
    }
    if (args.includes('merge')) writes.push(args);
    return execFileSync('git', args, { cwd: root, env: { ...gitEnvironment(), GIT_NO_REPLACE_OBJECTS: '1' }, encoding: 'utf8', stdio: 'pipe' });
  };
  const followMain = async ({ localOid, fetchedOid }) => {
    updates.push([localOid, fetchedOid]);
    pinGit(root, 'merge', '--ff-only', fetchedOid);
    return 0;
  };
  const hc = async (args) => {
    const reply = await job.hc(args);
    if (args[0] === 'run' && reply.code === 0) {
      // hc get can confirm the launch before the child appears in hc ls or on the board.
      const { address } = JSON.parse(reply.stdout);
      job.details[address] = { ...liveRecord({ foregroundPid: 100 }), address, parent: 't9', cwd: home,
        argv: nativeArgv(args), name: runFlag(args, '--name'), created_ms: now(), keep: true,
        labels: Object.fromEntries(runLabels(args).map((label) => label.split('='))) };
    }
    return reply;
  };
  const { reconcileRound } = /** @type {{ reconcileRound: (options: object) => Promise<number> }} */ (coordinator);
  const run = (options = {}) => reconcileRound({ ...job.startOptions, coordinatorRoot: home, git, hc,
    ...(enrolled && { repository: MERGE_REPO, project: { name: 'enrolled', repositoryId: 'R_enrolled' },
      readBoard: () => ({ owner: ENROLLED_OWNER, ownerType: BOARD_OWNER_TYPE, project: 7, repository: 'enrolled' }) }),
    env: file.env, monitor: file.monitor, wallNow: now, localOid: pinGit(root, 'rev-parse', 'main'),
    fetchedOid: pinGit(root, 'rev-parse', 'origin/main'), followMain, ...options });
  return { file, run, updates, writes, launched: () => job.runs().map((args) => runLabels(args).find((label) => label.startsWith('fabraik.card='))),
    report: () => job.lines.join('\n') };
}

export const runFlag = (run, flag) => run[run.indexOf(flag) + 1];

export const runLabels = (run) => run.filter((_, index) => run[index - 1] === '--label');

export const changingCalls = (job) => job.calls.filter(([verb]) => ['label', 'send', 'run'].includes(verb));

export const repoLookups = (job) => job.tracker.log.calls.filter(([tool, verb]) => tool === 'repo' && verb === 'view').length;

// The clone `root` owing a drain: fetched main changes a shared workflow contract that local main lacks.
export function oweContractDrain(root) {
  const local = pinGit(root, 'rev-parse', 'refs/heads/main');
  writeFileSync(join(root, 'scripts', 'lib', 'workflow-pin.mjs'), '// pin changed\n');
  pinGit(root, 'commit', '-am', 'Change a shared contract');
  pinGit(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  pinGit(root, 'reset', '--hard', local);
  return local;
}

// A card of the enrolled board, and that board's listing page.
export const enrolledIssue = (number, status = 'Ready', { labels = /** @type {string[]} */ ([]), issueType = /** @type {string | undefined} */ (undefined) } = {}) => leanNode({ id: `PVTI_enrolled${number}`, title: `Enrolled card ${number}`, status,
  content: { __typename: 'Issue', number, blockers: [], labels, ...(issueType === undefined ? {} : { issueType: { name: issueType } }),
    repository: { nameWithOwner: `${ENROLLED_OWNER}/enrolled` } } });

export function enrolledBoardPage(nodes, ownerKey = 'user') {
  const { projectV2 } = Object.values(leanBoardPage(nodes).data)[0];
  return { data: { [ownerKey]: { login: ENROLLED_OWNER, projectV2: { ...projectV2, number: 7 } } } };
}

export const TYPE_EPIC_LABELS = { ...HOME_KIND_LABELS, epic: 'type: epic' };

// The home's root with its project list committed, and the main `commit` makes fetched while the root stays at the list's commit.
export function homeRootBehind(root, commit) {
  pinGit(root, 'add', '.agents/home-projects.json');
  pinGit(root, 'commit', '-m', 'Home project list');
  const localOid = pinGit(root, 'rev-parse', 'refs/heads/main');
  commit();
  const fetchedOid = pinGit(root, 'rev-parse', 'refs/heads/main');
  pinGit(root, 'update-ref', 'refs/remotes/origin/main', fetchedOid);
  pinGit(root, 'reset', '--hard', localOid);
  return { localOid, fetchedOid };
}

export const FRESH_STARTS_PAUSE = 'fresh starts pause while a workflow contract change drains';
