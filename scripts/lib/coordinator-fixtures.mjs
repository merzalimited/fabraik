// coordinator-fixtures.mjs: fixtures shared by coordinator.test.mjs and coordinator-sweep.test.mjs.

import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { main as mergeWatch } from '../merge-watch.mjs';
import { issuesPage, leanBoardPage } from './board-fixtures.mjs';
import * as coordinator from './coordinator.mjs';
import { gitEnvironment } from './factory-sync.mjs';

export const SCRIPTS = join(dirname(fileURLToPath(import.meta.url)), '..');
export const COMMAND = join(SCRIPTS, 'coordinator.mjs');
// Why a case that starts or delivers a job skips here, or undefined on Linux. The "cap lock: " cases run on every platform except
// the symbolic-link test where file symlinks cannot be made, the folder-mode and file-mode tests on Windows, the profile test off
// Windows, and the two tests that rename a held file on Windows.
export const OFF_LINUX = process.platform === 'linux' ? undefined : `the coordinator starts and delivers jobs on Linux only, not ${process.platform}`;

export const OID = 'a'.repeat(40);
export const settingsText = (extra = {}) => JSON.stringify({ version: 1, herdr: true, waitForOwner: 'on-screen', ...extra });

// A git that answers the fetch and the fetched-main settings read, recording each call. It also answers the repository's job
// branches and worktrees as `for-each-ref` and `worktree list --porcelain` print them: `repository.branches` the cards with a
// branch job/N, `repository.worktrees` the cards with a worktree <root>/.claude/worktrees/job-N, on job/N where that branch
// exists and detached where it does not; `registered` adds independently named paths. The main worktree is the root.
// With `origin` it answers both reads of the origin's URL, `remote get-url --push --all origin` and `remote get-url origin`, with it.
/** @type {(text: string, calls: string[][], repository?: { root?: string, branches?: number[], worktrees?: number[], registered?: { path: string, branch?: string, head?: string }[], origin?: string }) => (args: string[]) => string} */
export function gitFor(text, calls, { root = ROOT, branches = [], worktrees = [], registered = [], origin } = {}) {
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
    if (args[0] === 'rev-parse') return `${OID}\n`;
    if (args[0] === 'ls-tree') return '100644\n';
    if (args[0] === 'show') return text;
    throw new Error(`unexpected git call: ${line}`);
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

export const pinGit = (cwd, ...args) => {
  const done = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args],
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

// The native process reads of one follow-main pass over `rows`: each a process with its parent, group, foreground
// group, tty, session, device, start tick and time, and where given its terminal address, folder, executable, argv and
// the workflow root its environment carries beside the Herdr terminal marks. A `cwdErrorAfter` folder reads once, then
// every later read throws that code; a `cwdErrorFirst` folder throws that code once, then reads.
/** @typedef {{ pid: number, parent: number, group: number, fg: number, tty: string, session: number, device: number, tick: number, time: string, address?: string, cwd?: string, cwdError?: string, cwdErrorAfter?: string, cwdErrorFirst?: string, exe?: string, argv?: string[], workflow?: string }} SettledProcess */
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
  const git = privateCommands ? (cwd, ...args) => execFileSync(realGit, ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args],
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
  fake('gh', `const replies = ${JSON.stringify(replies)};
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
else { process.stderr.write('fake gh: unexpected ' + args.join(' ')); process.exit(1); }`);
  const calls = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);
  const run = (args, env = {}, cwd = root, command = COMMAND, timeout = 20_000) => spawnSync(process.execPath, [command, ...args], { cwd, encoding: 'utf8', timeout,
    // The temporary folder variables pass through so the command writes inside the run's own folder.
    env: { PATH: privateCommands ? bin : `${bin}:/usr/bin:/bin`, HOME: dirname(root), TMPDIR: process.env.TMPDIR, TMP: process.env.TMP, TEMP: process.env.TEMP,
      BOARD_TOOLKIT_GH: JSON.stringify([join(bin, 'gh')]), ...(privateCommands ? gitEnv : {}), ...env,
      FABRAIK_TEST_FOLLOW_MAIN_GIT: useRealGit || args[0] === 'follow-main' ? '1' : undefined } });
  return { root, main, calls, run, fake, git, realGit };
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
