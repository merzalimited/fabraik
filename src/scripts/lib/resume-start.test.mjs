// Tests for resume-start.mjs, resume's fixed opening steps as one command.
//
// Recurring cost: the ordinary unit tests run no process. The startup process tests build disposable
// repositories with Git. Full startup adds fixture worktrees and offline installs.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendFileSync, chmodSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join, relative, sep } from 'node:path';
import child, { execFileSync, spawnSync } from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { installFakeGh } from './fake-gh.mjs';
import { gitExecutable } from './posix-shell.mjs';
import { parseJobHistory } from './job-history.mjs';
import { RESUME_START_EXIT, main } from './resume-start.mjs';

const TARGET = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const WORKTREES = `worktree /repo\nHEAD ${TARGET}\nbranch refs/heads/main\n\nworktree /repo/.claude/worktrees/job-9\nHEAD ${OTHER}\nbranch refs/heads/job/9\n`;
const DOCUMENT = 'Board example-owner/2 — 1 pickable card\n#7 A card\nboard intake: end of document, 3 line(s).\n';
const INTAKE_STDERR = 'board: no drift found.\nboard intake: 3 line(s) on stdout.\n';
const PULL_REQUESTS = '[{"number":12,"title":"A draft","headRefName":"job/9","isDraft":true,"url":"https://example.invalid/pull/12"}]\n';
const DRIFT_STDERR = 'board: 1 card(s) drifted.\nboard intake: 3 line(s) on stdout.\n';
const CONFIG = { BOARD_OWNER: 'example-owner', BOARD_REPOSITORY: 'example-repo' };

const FETCH = 'fetch --no-prune origin main';
const TARGET_READ = 'rev-parse refs/remotes/origin/main';
const HEAD_READ = 'rev-parse HEAD';
const BRANCH_READ = 'branch --show-current';
const STATUS_READ = 'status --porcelain';
const WORKTREE_READ = 'worktree list --porcelain';
const TREE_READ = 'rev-parse --path-format=absolute --git-dir --git-common-dir';
const READ_ONLY = new Set([TARGET_READ, HEAD_READ, BRANCH_READ, STATUS_READ, WORKTREE_READ, TREE_READ]);

function outputSink() {
  const sink = { stdout: '', stderr: '' };
  sink.log = (line) => { sink.stdout += `${line}\n`; };
  sink.error = (line) => { sink.stderr += `${line}\n`; };
  return sink;
}

// A clean main checkout at the fetched commit. A test overrides a command's reply: an Error is thrown, and a
// list gives the reply of each successive call, the last one repeating.
const ORDINARY_GIT = {
  [FETCH]: '',
  [TARGET_READ]: `${TARGET}\n`,
  [HEAD_READ]: `${TARGET}\n`,
  [BRANCH_READ]: 'main\n',
  [STATUS_READ]: '',
  [WORKTREE_READ]: WORKTREES,
  [TREE_READ]: '/repo/.git\n/repo/.git\n',
};

const tick = () => new Promise((resolve) => { setImmediate(resolve); });

// Runs the command over doubles of every seam and records the order things happened in.
// The sweep is always doubled, so no case reaches gh or removes anything; by default it finds nothing.
/**
 * @param {{ args?: string[], git?: Record<string, string | Error | (string | Error)[]>, intake?: { status: number | null, stdout: string, stderr: string }, pullRequests?: () => string, writeError?: Error, config?: Record<string, unknown>, sweep?: (...sweepArgs: unknown[]) => Promise<{ lines: string[], exitCode: number }> }} [options]
 */
async function run({ args = ['scratch'], git = {}, intake = { status: 0, stdout: DOCUMENT, stderr: INTAKE_STDERR }, pullRequests = () => PULL_REQUESTS, writeError, config = CONFIG, sweep = async () => ({ lines: [], exitCode: 0 }) } = {}) {
  const replies = { ...ORDINARY_GIT, ...git };
  const seen = {};
  const events = [];
  const gitCalls = [];
  const written = [];
  const sweepCalls = [];
  const sink = outputSink();
  const status = await main(args, {
    output: sink,
    config,
    git: (gitArgs) => {
      const command = gitArgs.join(' ');
      gitCalls.push(command);
      events.push(`git ${command}`);
      if (!Object.hasOwn(replies, command)) throw new Error(`unexpected git ${command}`);
      seen[command] = (seen[command] ?? 0) + 1;
      const reply = Array.isArray(replies[command]) ? replies[command][Math.min(seen[command], replies[command].length) - 1] : replies[command];
      if (reply instanceof Error) throw reply;
      return reply;
    },
    intake: async (folder) => {
      events.push(`intake start ${folder}`);
      await tick();
      events.push('intake end');
      return intake;
    },
    pullRequests: async () => {
      events.push('pull requests start');
      return pullRequests;
    },
    sweep: async (...sweepArgs) => {
      events.push('sweep');
      sweepCalls.push(sweepArgs);
      return sweep(...sweepArgs);
    },
    writeFile: (path, text) => {
      events.push('write');
      if (writeError) throw writeError;
      written.push([path, text]);
    },
  });
  return { status, events, gitCalls, written, sweepCalls, stdout: sink.stdout, stderr: sink.stderr };
}

const readsStarted = (events) => events.filter((event) => event.startsWith('intake start') || event === 'pull requests start');

// What every stop holds: its code, one closing stderr line naming the step, nothing on stdout, only the fetch
// and read-only git commands, and no saved document.
function assertStop(result, code, step) {
  assert.equal(result.status, code, result.stderr);
  const lines = result.stderr.trimEnd().split('\n');
  assert.ok(lines.at(-1).startsWith(`resume-start: stopped at ${step}: `), result.stderr);
  assert.equal(result.stdout, '');
  assert.equal(result.gitCalls[0], FETCH);
  assert.deepEqual(result.gitCalls.slice(1).filter((command) => !READ_ONLY.has(command)), []);
  assert.deepEqual(result.written, []);
}

const REFUSED_ARGS = {
  'no arguments': [],
  'two folders': ['scratch', 'other'],
  'an empty folder': [''],
  'an unknown flag': ['--intake'],
  'a short flag': ['-x'],
  '--help with a folder': ['--help', 'scratch'],
  'a folder with --help': ['scratch', '--help'],
};

test('resume-start refuses every argument list but one folder or --help before any command', async () => {
  for (const [name, args] of Object.entries(REFUSED_ARGS)) {
    const result = await run({ args });
    assert.equal(result.status, RESUME_START_EXIT.refused, name);
    assert.equal(result.status, 1, name);
    assert.equal(result.stdout, '', name);
    assert.match(result.stderr, /^resume-start: /, name);
    assert.deepEqual(result.events, [], name);
  }
});

test('resume-start --help prints the usage and runs nothing', async () => {
  const result = await run({ args: ['--help'] });
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
  assert.deepEqual(result.events, []);
  const lines = result.stdout.split('\n').map((line) => line.trim());
  assert.ok(lines.includes('usage: node scripts/resume-start.mjs <folder> > <folder>/resume-start.txt'), result.stdout);
  assert.ok(lines.includes('node scripts/resume-start.mjs --repo-job <issue> <claude|codex> <fetched-commit>'), result.stdout);
  assert.ok(lines.includes('node scripts/resume-start.mjs --home-job <project> <card> <claude|codex> --preflight-only'),
    'missing the literal home preflight usage form\n' + result.stdout);
  assert.ok(lines.includes('node scripts/resume-start.mjs --home-job <project> <card> <claude|codex>'), result.stdout);
  assert.ok(lines.includes('and runs npm ci in the job worktree with Git hooks and the configured npm lifecycle policy.'), result.stdout);
  assert.match(result.stdout, /\bexit 0(?=[^\n]*\breport\b)(?=[^\n]*\bcomplete\b)/i, result.stdout);
  assert.match(result.stdout, /\bexit 1(?=[^\n]*(?:stop|refus|fail))(?=[^\n]*(?:home|startup|install|stage|worktree|preflight))/i, result.stdout);
  assert.ok(lines.includes('Exit 6: installation succeeded and the skipped build metadata report is incomplete.'));
});

test('resume-start stops with 10 when the fetch fails', async () => {
  const result = await run({ git: { [FETCH]: new Error('fatal: unable to access origin') } });
  assertStop(result, 10, 'the fetch');
  assert.match(result.stderr, /unable to access origin/);
  assert.deepEqual(result.gitCalls, [FETCH]);
  assert.deepEqual(readsStarted(result.events), []);
});

test('resume-start stops with 11 when an inventory read fails', async () => {
  for (const read of READ_ONLY) {
    const result = await run({ git: { [read]: new Error(`fatal: ${read} failed`) } });
    assertStop(result, 11, 'the local inventory');
    assert.ok(result.stderr.includes(`fatal: ${read} failed`), read);
    assert.deepEqual(readsStarted(result.events), [], read);
  }
});

test('resume-start stops with 12 in a linked worktree', async () => {
  const result = await run({ git: { [TREE_READ]: '/repo/.git/worktrees/job-9\n/repo/.git\n', [BRANCH_READ]: 'job/9\n' } });
  assertStop(result, 12, 'the main checkout');
  assert.match(result.stderr, /linked worktree/);
  assert.deepEqual(readsStarted(result.events), []);
});

test('resume-start stops with 13 when the main checkout is not on main', async () => {
  for (const [branch, named] of [['job/9\n', 'job/9'], ['\n', 'no branch']]) {
    const result = await run({ git: { [BRANCH_READ]: branch } });
    assertStop(result, 13, 'the main checkout');
    assert.ok(result.stderr.includes(named), result.stderr);
    assert.deepEqual(readsStarted(result.events), []);
  }
});

test('resume-start stops with 14 when the main checkout is not at the fetched commit', async () => {
  const result = await run({ git: { [HEAD_READ]: `${OTHER}\n` } });
  assertStop(result, 14, 'the main checkout');
  assert.ok(result.stderr.includes(OTHER) && result.stderr.includes(TARGET), result.stderr);
  assert.deepEqual(readsStarted(result.events), []);
});

test('resume-start stops with 15 when the main checkout has changes', async () => {
  const result = await run({ git: { [STATUS_READ]: ' M AGENTS.md\n?? notes.txt\n' } });
  assertStop(result, 15, 'the main checkout');
  assert.match(result.stderr, /2 changed or untracked path\(s\)/);
  assert.deepEqual(readsStarted(result.events), []);
});

test('resume-start stops with 16 when the board intake fails or is incomplete', async () => {
  for (const status of [1, 2, 4, 5, null]) {
    const result = await run({ intake: { status, stdout: DOCUMENT, stderr: 'board: the board read failed.\n' } });
    assertStop(result, 16, 'the board intake');
    assert.ok(result.stderr.startsWith('board: the board read failed.\n'), result.stderr);
    assert.ok(result.stderr.includes(status === null ? 'did not run' : `exit ${status}`), result.stderr);
  }
});

test('resume-start stops with 17 when the open pull request read fails or returns no list', async () => {
  const failed = await run({ pullRequests: () => { throw new Error('gh: not logged in'); } });
  assertStop(failed, 17, 'the open pull request read');
  assert.match(failed.stderr, /gh: not logged in/);
  for (const reply of ['', 'not json', '{"number":12}', 'null']) {
    assertStop(await run({ pullRequests: () => reply }), 17, 'the open pull request read');
  }
});

test('resume-start stops with 18 when the main checkout moved or changed during the reads', async () => {
  const moved = await run({ git: { [HEAD_READ]: [`${TARGET}\n`, `${OTHER}\n`] } });
  assertStop(moved, 18, 'the closing recheck');
  assert.ok(moved.stderr.includes(OTHER), moved.stderr);
  assert.ok(!moved.events.includes('write'), moved.events.join(', '));
  const changed = await run({ git: { [STATUS_READ]: ['', ' M AGENTS.md\n'] } });
  assertStop(changed, 18, 'the closing recheck');
  assert.ok(!changed.events.includes('write'), changed.events.join(', '));
  // Leaving main without moving HEAD: another branch at the same commit, or a detached HEAD.
  for (const [branchNow, named] of [['job/9\n', 'job/9'], ['\n', 'no branch']]) {
    const left = await run({ git: { [BRANCH_READ]: ['main\n', branchNow] } });
    assertStop(left, 18, 'the closing recheck');
    assert.ok(left.stderr.includes(named), left.stderr);
    assert.ok(!left.events.includes('write'), left.events.join(', '));
  }
  const unread = await run({ git: { [HEAD_READ]: [`${TARGET}\n`, new Error('fatal: not a repository')] } });
  assertStop(unread, 18, 'the closing recheck');
});

test('resume-start stops with 19 when the intake document cannot be saved', async () => {
  const result = await run({ writeError: new Error('EACCES: permission denied') });
  assertStop(result, 19, 'saving the intake document');
  assert.match(result.stderr, /EACCES: permission denied/);
});

test('resume-start in the ordinary case saves the intake document unchanged and reports every step', async () => {
  const result = await run();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.status, RESUME_START_EXIT.ordinary);
  assert.deepEqual(result.written, [[join('scratch', 'board-intake.txt'), DOCUMENT]]);
  assert.ok(result.events.includes(`intake start ${join('scratch', 'intake')}`), result.events.join(', '));
  assert.equal(result.gitCalls[0], FETCH);
  assert.deepEqual(result.gitCalls.slice(1).filter((command) => !READ_ONLY.has(command)), []);
  // The recheck follows both reads, and the document is saved only after it.
  assert.deepEqual(result.events.slice(result.events.indexOf('intake end') + 1), [`git ${HEAD_READ}`, `git ${BRANCH_READ}`, `git ${STATUS_READ}`, 'write', 'sweep']);
  for (const part of [
    `fetched commit: ${TARGET}\n`,
    'branch: main\n',
    WORKTREES,
    'main checkout: on main at the fetched commit, no change\n',
    `board intake: exit 0, document ${join('scratch', 'board-intake.txt')}, card files ${join('scratch', 'intake')}\n`,
    INTAKE_STDERR,
    DOCUMENT,
    PULL_REQUESTS,
    `recheck before saving: on main at HEAD ${TARGET}, no change\n`,
  ]) assert.ok(result.stdout.includes(part), `${JSON.stringify(part)} is missing from:\n${result.stdout}`);
  // The document closes with its own true line count, which stderr repeats for the session's bounded reads.
  const lines = result.stdout.trimEnd().split('\n');
  assert.equal(lines.at(-1), `resume-start: end of document, ${lines.length} line(s).`);
  assert.equal(result.stderr, `resume-start: ${lines.length} line(s) on stdout.\n`);
});

test('resume-start exits 3 in the ordinary case when the intake reports drift', async () => {
  const result = await run({ intake: { status: 3, stdout: DOCUMENT, stderr: DRIFT_STDERR } });
  assert.equal(result.status, 3, result.stderr);
  assert.equal(result.status, RESUME_START_EXIT.drift);
  assert.deepEqual(result.written, [[join('scratch', 'board-intake.txt'), DOCUMENT]]);
  assert.ok(result.stdout.includes('board intake: exit 3, '), result.stdout);
  assert.ok(result.stdout.includes(DRIFT_STDERR), result.stdout);
});

test('resume-start starts the board intake and the pull request read together', async () => {
  const { events } = await run();
  const started = events.indexOf('pull requests start');
  assert.ok(started > -1, events.join(', '));
  assert.ok(started < events.indexOf('intake end'), events.join(', '));
});

// What every incomplete list holds: still the whole document saved and closed with its own line count.
function assertDocumentKept(result) {
  assert.deepEqual(result.written, [[join('scratch', 'board-intake.txt'), DOCUMENT]]);
  const lines = result.stdout.trimEnd().split('\n');
  assert.equal(lines.at(-1), `resume-start: end of document, ${lines.length} line(s).`);
}

// The process tests: real git on a temporary origin and clone, the command copied beside a stand-in
// board.mjs, since a real intake would need a whole faked board, and the pull request read through fake gh.

const HERE = dirname(fileURLToPath(import.meta.url));
const GIT = gitExecutable();
const COMMIT = ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty'];
const OPEN_PULL_REQUEST_READ = ['pr', 'list', '--author', '@me', '--state', 'open', '--json', 'number,title,headRefName,isDraft,url'];

const STAND_IN_BOARD = `import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const [flag, folder] = process.argv.slice(2);
if (flag !== '--intake' || !folder) process.exit(1);
mkdirSync(folder, { recursive: true });
writeFileSync(join(folder, '7.txt'), 'card seven\\n');
process.stdout.write(process.env.STAND_IN_DOCUMENT);
process.stderr.write('board intake: 3 line(s) on stdout.\\n');
`;

const FAKE_GH = `const { appendFileSync } = require('node:fs');
const args = process.argv.slice(2);
appendFileSync(process.env.FAKE_GH_CALLS, JSON.stringify(args) + '\\n');
const reads = JSON.parse(process.env.FAKE_GH_READS);
const match = reads.find(([command]) => JSON.stringify(command) === JSON.stringify(args));
if (!match) process.exit(1);
process.stdout.write(match[1]);
`;

const fakeGh = installFakeGh('resume-start-gh-', FAKE_GH);
after(() => fakeGh.cleanup());

function fixture(t, tracked = false) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'resume-start-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  assert.ok(GIT, 'resume-start fixtures need Git: gitExecutable() found none on PATH');
  const home = join(root, 'home');
  const codexHome = join(home, '.codex');
  const state = join(root, 'state');
  const temporary = join(root, 'tmp');
  for (const path of [home, codexHome, state, temporary]) mkdirSync(path, { mode: 0o700 });
  const env = fakeGh.env({
    HOME: home, USERPROFILE: home, CODEX_HOME: codexHome,
    XDG_CONFIG_HOME: join(root, 'config'), XDG_CACHE_HOME: join(root, 'cache'), XDG_STATE_HOME: state,
    TMPDIR: temporary, TMP: temporary, TEMP: temporary,
  }, Object.keys(process.env).filter((name) =>
    name.toUpperCase().startsWith('GIT_') || ['GH_TOKEN', 'GITHUB_TOKEN', 'NODE_OPTIONS'].includes(name.toUpperCase())));
  Object.assign(env, { GIT_CONFIG_GLOBAL: join(root, 'no-global-config'), GIT_CONFIG_NOSYSTEM: '1', GIT_ALLOW_PROTOCOL: 'file', GIT_TEMPLATE_DIR: '' });
  const git = (cwd, ...args) => execFileSync(GIT, args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const origin = join(root, 'origin.git');
  const checkout = join(root, 'checkout');
  git(root, 'init', '-q', '--bare', '-b', 'main', origin);
  git(root, 'init', '-q', '-b', 'main', checkout);
  git(checkout, ...COMMIT, '-m', 'first');
  git(checkout, 'remote', 'add', 'origin', origin);
  git(checkout, 'push', '-q', 'origin', 'main');
  const scripts = join(tracked ? checkout : join(root, 'tool'), 'scripts');
  cpSync(HERE, join(scripts, 'lib'), { recursive: true, filter: (source) => !source.endsWith('.test.mjs') });
  if (existsSync(join(HERE, '..', '..', '.agents', 'card-kinds.json'))) cpSync(join(HERE, '..', '..', '.agents', 'card-kinds.json'), join(dirname(scripts), '.agents', 'card-kinds.json'));
  copyFileSync(join(HERE, '..', 'resume-start.mjs'), join(scripts, 'resume-start.mjs'));
  writeFileSync(join(scripts, 'board.mjs'), STAND_IN_BOARD);
  const scratch = join(root, 'scratch');
  const run = (reads = [], extraEnv = {}) => {
    const callsFile = fakeGh.newCallsFile();
    writeFileSync(callsFile, '');
    const result = spawnSync(process.execPath, [join(scripts, 'resume-start.mjs'), scratch], {
      cwd: checkout,
      encoding: 'utf8',
      timeout: 60_000,
      env: {
        ...env, ...extraEnv,
        FAKE_GH_CALLS: callsFile,
        FAKE_GH_READS: JSON.stringify([[OPEN_PULL_REQUEST_READ, PULL_REQUESTS], ...reads]),
        STAND_IN_DOCUMENT: DOCUMENT,
      },
    });
    const calls = readFileSync(callsFile, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
    return { result, calls };
  };
  return { root, origin, checkout, scratch, scripts, home, env, state, executable: GIT, git, run };
}

// The launcher and the direct subprocess seam share the same closed set of safe Git reads.
function preflightGitRead(args, folders) {
  const [first, second] = args;
  const command = first === '-C' ? args.slice(2) : args;
  if (first === '-C' && !folders.includes(second)) return false;
  if (['--version', 'rev-parse --local-env-vars', 'ls-files --stage -z', 'remote get-url origin',
    'config --get remote.origin.url'].includes(command.join(' '))) return true;
  const [verb, ...options] = command;
  if (verb === 'config') return options[0] === '--show-origin' && options[1] === '-z'
    && options.length === 4 && ['--get', '--get-regexp'].includes(options[2]);
  if (verb !== 'rev-parse') return false;
  if (options.includes('--git-path')) return options.length === 3 && options[0] === '--path-format=absolute'
    && options[1] === '--git-path' && ['hooks', 'modules'].includes(options[2]);
  return options.length > 0 && options.every((option) =>
    ['--path-format=absolute', '--show-toplevel', '--git-dir', '--absolute-git-dir', '--git-common-dir'].includes(option));
}

function preflightSnapshot(paths) {
  return paths.map((path) => {
    if (!existsSync(path)) return null;
    if (statSync(path).isFile()) return readFileSync(path);
    return readdirSync(path, { recursive: true, withFileTypes: true }).map((entry) =>
      [join(entry.parentPath, entry.name), entry.isFile() ? readFileSync(join(entry.parentPath, entry.name)) : null])
      .sort(([left], [right]) => String(left).localeCompare(String(right)));
  });
}

test('ANTI-REGRESSION: home startup skips Git executables from listed clones', async (t) => { // new behaviour
  const f = fixture(t);
  const platform = process.platform;
  const gitName = platform === 'win32' ? 'git.exe' : 'git';
  const pathKeys = Object.keys(f.env).filter((key) => platform === 'win32' ? key.toUpperCase() === 'PATH' : key === 'PATH');
  const path = f.env[pathKeys.sort()[0]] ?? '';
  const hostGit = isAbsolute(f.executable) ? f.executable : path.split(delimiter).filter(isAbsolute)
    .map((dir) => join(dir, gitName)).find((candidate) => {
      const stat = statSync(candidate, { throwIfNoEntry: false });
      return stat?.isFile() && (stat.mode & 0o111) !== 0;
    });
  assert.ok(hostGit, 'fixture requires Git from an absolute PATH entry');
  const physicalHostGit = realpathSync.native(hostGit);
  assert.match(execFileSync(hostGit, ['--version'], { cwd: f.home, env: f.env, encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'] }), /^git version /, 'fixture host Git must report its version');

  const other = join(f.root, 'other-checkout');
  const otherBin = join(other, 'bin');
  const otherGit = join(otherBin, gitName);
  f.git(f.home, 'init', '-q', '-b', 'main');
  f.git(f.root, 'clone', '-q', f.origin, other);
  mkdirSync(otherBin);
  copyFileSync(process.execPath, otherGit);
  const board = { tracker: 'github', owner: 'example', project: 2 };
  mkdirSync(join(f.home, '.agents'));
  writeFileSync(join(f.home, '.agents', 'home-projects.json'), JSON.stringify({ projects: [
    { name: 'example', path: f.checkout, repository: 'example/workflow', board },
    { name: 'other', path: other, repository: 'example/other', board },
  ] }));

  const candidates = [otherBin];
  if (platform !== 'win32') {
    const outsideBin = join(f.root, 'outside-bin');
    mkdirSync(outsideBin);
    symlinkSync(otherGit, join(outsideBin, gitName));
    candidates.push(outsideBin);
  }
  const cleanEnv = { ...f.env };
  for (const key of pathKeys) delete cleanEnv[key];
  const observations = [];
  for (const candidate of candidates) {
    const sink = outputSink();
    const calls = [];
    const status = await main(['--home-job', 'example', '23', 'codex', '--preflight-only'], {
      output: sink,
      home: {
        cwd: f.home, env: { ...cleanEnv, PATH: [candidate, dirname(hostGit)].join(delimiter) }, platform,
        spawnSync: (file, args) => {
          calls.push({ file, args });
          return { stdout: 'git version 2.40.1\n', stderr: '', status: 0, signal: null, pid: 0, output: [] };
        },
      },
    });
    observations.push({ candidate, calls, status, ...sink });
  }
  for (const { candidate, calls, status, stdout, stderr } of observations) {
    assert.equal(status, RESUME_START_EXIT.refused, stderr);
    assert.equal(stdout, '', stderr);
    assert.match(stderr, /^resume-start: stopped at Git startup prerequisite: requires Git 2\.41 or later/m);
    assert.deepEqual(calls, [{ file: physicalHostGit, args: ['--version'] }],
      'Git startup prerequisite must probe only host Git with PATH starting at ' + candidate);
  }
});

test('home startup preflight is read only and fails closed', async (t) => {
  const f = fixture(t);
  renameSync(f.scripts, join(f.home, 'scripts'));
  if (existsSync(join(HERE, '..', '..', '.agents', 'card-kinds.json'))) cpSync(join(HERE, '..', '..', '.agents', 'card-kinds.json'), join(f.home, '.agents', 'card-kinds.json'));
  const project = 'example';
  const repository = 'example/workflow';
  const origin = 'https://github.com/example/workflow.git';
  const differentOrigin = 'https://github.com/example/different.git';
  const homeGit = join(f.home, '.git');
  const cloneGit = join(f.checkout, '.git');
  const hooks = join(cloneGit, 'hooks');
  const modules = join(cloneGit, 'modules');
  const nested = join(f.checkout, 'nested');
  const listPath = join(f.home, '.agents', 'home-projects.json');
  const dependency = join(f.checkout, 'node_modules', 'fixture.txt');
  const decoyIndex = join(f.root, 'decoy-index');
  const fixtureBytes = 'fixture data only\n';
  const list = (path) => JSON.stringify({ projects: [{
    name: project, path, repository, board: { tracker: 'github', owner: 'example', project: 2 },
  }] });
  const validList = list(f.checkout);
  f.git(f.home, 'init', '-q', '-b', 'main');
  f.git(f.checkout, 'remote', 'set-url', 'origin', origin);
  for (const folder of [join(homeGit, 'hooks'), hooks, modules, nested, dirname(listPath), dirname(dependency)]) {
    mkdirSync(folder, { recursive: true });
  }
  writeFileSync(join(homeGit, 'hooks', 'pre-commit'), fixtureBytes);
  writeFileSync(join(hooks, 'pre-commit.sample'), fixtureBytes);
  writeFileSync(listPath, validList);
  writeFileSync(dependency, fixtureBytes);
  writeFileSync(decoyIndex, fixtureBytes);
  const tracked = join(f.checkout, 'tracked.txt');
  writeFileSync(tracked, fixtureBytes);
  f.git(f.checkout, 'add', '--', 'tracked.txt');

  const args = ['--home-job', project, '23', 'codex', '--preflight-only'];
  const success = 'home startup preflight passed: ' + f.checkout + '\n';
  const folders = [f.home, f.checkout, nested];
  const paths = ['config', 'index', 'HEAD', 'refs', 'packed-refs', 'FETCH_HEAD', 'worktrees']
    .map((leaf) => join(cloneGit, leaf)).concat(dependency, decoyIndex);
  const before = preflightSnapshot(paths);
  const blockedPath = join(f.root, 'blocked-launcher-calls');

  // Catch unexpected children at the launcher boundary on every platform. Only fixture Git reads delegate.
  const preload = 'data:text/javascript,' + encodeURIComponent(`
import child from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { basename } from 'node:path';
import { syncBuiltinESMExports } from 'node:module';
${preflightGitRead.toString()}
const git = child.spawnSync;
for (const method of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) {
  child[method] = (file, args) => {
    if (method === 'spawnSync' && /^(?:git|git\\.exe)$/i.test(basename(file)) && Array.isArray(args)
        && preflightGitRead(args, ${JSON.stringify(folders)})) {
      return git(${JSON.stringify(f.executable)}, args, { cwd: ${JSON.stringify(f.home)}, env: process.env,
        encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    }
    appendFileSync(${JSON.stringify(blockedPath)}, JSON.stringify({ method, file, args: Array.isArray(args) ? args : [] }) + '\\n');
    throw new Error('preflight fixture blocked an unexpected subprocess');
  };
}
syncBuiltinESMExports();
`);
  const wire = spawnSync(process.execPath, ['--import', preload, 'scripts/resume-start.mjs', ...args], {
    cwd: f.home, env: f.env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  });
  const wireResult = `launcher exit ${wire.status}, stdout ${JSON.stringify(wire.stdout)}\n${wire.stderr}`;
  assert.equal(wire.status, 0, wireResult);
  assert.equal(wire.stdout, success, wire.stderr);
  assert.equal(wire.stderr, '', wire.stderr);
  assert.equal(existsSync(blockedPath), false, existsSync(blockedPath) ? readFileSync(blockedPath, 'utf8') + wire.stderr : wire.stderr);
  assert.deepEqual(preflightSnapshot(paths), before, wire.stderr);

  const reply = (stdout = '', status = 0, stderr = '') => ({ stdout, status, stderr, signal: null, pid: 0, output: [] });
  const inheritedKeys = ['GIT_DIR', 'GIT_INDEX_FILE'];
  const overrides = { ...f.env, GIT_DIR: homeGit, [process.platform === 'win32' ? 'git_index_file' : 'GIT_INDEX_FILE']: decoyIndex };
  const version = (command) => command[0] === '--version';
  const rootRead = (command) => command.includes('--show-toplevel');
  const config = (key) => (command) => command[0] === 'config' && command.at(-1) === key;
  const gitPath = (leaf) => (command) => command.includes('--git-path') && command.at(-1) === leaf;
  const indexRead = (command) => command[0] === 'ls-files';
  const originRead = (command) => command[0] === 'remote' && command[1] === 'get-url';

  /** @param {{ argv?: string[], inputEnv?: NodeJS.ProcessEnv, respond?: (command: string[]) => ReturnType<typeof reply> | undefined }} [options] */
  async function runPreflight({ argv = args, inputEnv = f.env, respond = () => undefined } = {}) {
    const sink = outputSink();
    const calls = [];
    const blocked = [];
    const refuse = (operation) => {
      blocked.push(operation);
      throw new Error('preflight fixture blocked ' + operation);
    };
    const status = await main(argv, Object.assign({
      output: sink,
      git: () => refuse('ordinary Git'),
      intake: () => refuse('board intake'),
      pullRequests: () => refuse('pull requests'),
      sweep: () => refuse('sweep'),
      writeFile: () => refuse('write'),
    }, {
      home: {
        cwd: f.home, env: inputEnv, platform: process.platform,
        spawnSync: (file, childArgs, options) => {
          const target = childArgs[0] === '-C' ? childArgs[1] : options?.cwd;
          const command = childArgs[0] === '-C' ? childArgs.slice(2) : childArgs;
          const env = { ...options?.env };
          const conflicting = Object.keys(env).filter((key) => inheritedKeys.includes(key.toUpperCase()));
          calls.push({ file, command, target, conflicting, options, env });
          if (!preflightGitRead(childArgs, folders)) return refuse(file + ' ' + childArgs.join(' '));
          const result = respond(command);
          if (result) return result;
          if (version(command)) return reply('git version 2.41.0.fixture\n');
          // A scrub mutation is observed above while the delegated read stays in the real fixture.
          return spawnSync(f.executable, childArgs, { cwd: f.home, env: conflicting.length || !options?.env ? f.env : env,
            encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
        },
      },
    }));
    return { status, stdout: sink.stdout, stderr: sink.stderr, calls, blocked };
  }

  const clean = await runPreflight({ inputEnv: overrides });
  assert.equal(clean.status, 0, clean.stderr);
  assert.equal(clean.stdout, success, clean.stderr);
  assert.equal(clean.stderr, '', clean.stderr);
  assert.deepEqual(clean.blocked, [], clean.stderr);
  const cloneReads = clean.calls.filter(({ target }) => target === f.checkout);
  assert.ok(cloneReads.length > 0, clean.stderr);
  const versionAt = clean.calls.findIndex(({ command }) => version(command));
  assert.ok(versionAt >= 0 && versionAt < clean.calls.indexOf(cloneReads[0]), clean.stderr);
  for (const { command, conflicting, file, options, env } of clean.calls) {
    assert.ok(isAbsolute(file), clean.stderr + 'Git executable: ' + file);
    assert.equal(options?.cwd, f.home, clean.stderr);
    assert.ok(!options?.shell, clean.stderr);
    const stdin = typeof options?.stdio === 'string' ? options.stdio : options?.stdio?.[0];
    assert.equal(stdin, 'ignore', clean.stderr);
    if (version(command) || command.includes('--local-env-vars')) continue;
    assert.deepEqual(conflicting, [], clean.stderr + command.join(' '));
    assert.equal(env.GIT_TERMINAL_PROMPT, '0', clean.stderr);
    assert.equal(env.GIT_OPTIONAL_LOCKS, '0', clean.stderr);
    assert.equal(env.GIT_NO_REPLACE_OBJECTS, '1', clean.stderr);
  }
  const monitorAt = cloneReads.findIndex(({ command }) => config('core.fsmonitor')(command));
  const indexAt = cloneReads.findIndex(({ command }) => indexRead(command));
  const originAt = cloneReads.findIndex(({ command }) => originRead(command));
  assert.ok(monitorAt >= 0 && monitorAt < indexAt && indexAt < originAt, clean.stderr);
  assert.deepEqual(preflightSnapshot(paths), before, clean.stderr);

  async function refused(name, pattern, options = {}, last = (_command) => true) {
    const result = await runPreflight(options);
    const message = name + '\n' + result.stderr;
    assert.equal(result.status, 1, message);
    assert.equal(result.stdout, '', message);
    assert.match(result.stderr, pattern, message);
    assert.deepEqual(result.blocked, [], message);
    const cloneCalls = result.calls.filter(({ target }) => target === f.checkout || target === nested);
    assert.ok(last(cloneCalls.at(-1)?.command ?? []), message + JSON.stringify(cloneCalls.map(({ command }) => command)));
    return result;
  }

  const noClone = (command) => command.length === 0;
  const older = await refused('older Git', /Git startup prerequisite[^\n]*2\.41/i, {
    respond: (command) => version(command) ? reply('git version 2.40.1\n') : undefined,
  }, noClone);
  assert.ok(older.calls.some(({ command }) => version(command)), older.stderr);

  /** @type {[string, string[]][]} */
  const malformed = [
    ['missing value', ['--home-job', project, '23']],
    ['project traversal', ['--home-job', '../checkout', '23', 'claude']],
    ['absolute project', ['--home-job', f.checkout, '23', 'claude']],
    ['zero card', ['--home-job', project, '0', ...args.slice(3)]],
    ['padded card', ['--home-job', project, '023', ...args.slice(3)]],
    ['unsafe integer card', ['--home-job', project, '9007199254740992', ...args.slice(3)]],
    ['invalid runtime', ['--home-job', project, '23', 'Codex', args[4]]],
    ['unknown flag', [...args.slice(0, 4), '--unknown']],
    ['extra argument', [...args, 'extra']],
  ];
  for (const [name, argv] of malformed) {
    const invalid = await refused(name, /usage|argument|project|card|runtime|flag/i, { argv }, noClone);
    assert.deepEqual(invalid.calls, [], name + '\n' + invalid.stderr);
  }

  writeFileSync(listPath, '{');
  await refused('malformed project list', /home-projects\.json[^\n]*JSON/i, {}, noClone);
  writeFileSync(listPath, validList);

  /** @type {[string, RegExp][]} */
  const prohibited = [['core.hooksPath', /core\.hooksPath/i], ['^hook\\.', /config[^\n]*hook/i], ['core.fsmonitor', /core\.fsmonitor/i]];
  for (const [key, check] of prohibited) {
    const read = config(key);
    await refused(key, check, { respond: (command) => read(command) ? reply('file:.git/config\0fixture data only\0') : undefined }, read);
  }
  const configRead = config('core.hooksPath');
  const configMarker = 'fixture config read failed';
  const ambiguousConfig = await refused('ambiguous config absence', /core\.hooksPath/i, {
    respond: (command) => configRead(command) ? reply('', 1, configMarker + '\n') : undefined,
  }, configRead);
  assert.ok(!ambiguousConfig.stderr.includes(configMarker), 'config refusal leaked fixture stderr:\n' + ambiguousConfig.stderr);

  for (const { folder, name, leaf } of [{ folder: hooks, name: 'pre-commit', leaf: 'hooks' }, { folder: modules, name: 'fixture.txt', leaf: 'modules' }]) {
    const path = join(folder, name);
    writeFileSync(path, fixtureBytes);
    await refused(name, new RegExp(leaf, 'i'), {}, gitPath(leaf));
    rmSync(path);
  }

  /** @type {[string, string, ReturnType<typeof reply>][]} */
  const rejectedPaths = [
    ['relative Git path', 'hooks', reply('missing-relative-hooks\n')],
    ['unreadable Git path', 'modules', reply(decoyIndex + '\n')],
    ['failed Git path read', 'hooks', reply('', 128, 'fixture Git path read failed\n')],
    ['truncated Git path reply', 'modules', reply(modules)],
  ];
  for (const [name, leaf, response] of rejectedPaths) {
    const check = gitPath(leaf);
    await refused(name, new RegExp(leaf, 'i'), {
      respond: (command) => check(command) ? response : undefined,
    }, check);
  }

  writeFileSync(listPath, list(nested));
  await refused('wrong physical clone root', /top.level|clone root|physical/i, {}, rootRead);
  writeFileSync(listPath, validList);

  const gitmodules = join(f.checkout, '.gitmodules');
  mkdirSync(gitmodules);
  const submodules = await refused('top-level .gitmodules entry', /\.gitmodules/i);
  assert.ok(!submodules.calls.some(({ command }) => indexRead(command) || originRead(command)), submodules.stderr);
  rmSync(gitmodules, { recursive: true });

  /** @type {[string, ReturnType<typeof reply>, RegExp][]} */
  const rejectedIndex = [
    ['index gitlink', reply('160000 ' + TARGET + ' 0\tfixture\0'), /gitlink|submodule/i],
    ['failed index read', reply('', 128, 'fixture index read failed\n'), /index|ls-files/i],
    ['truncated index reply', reply('100644 ' + TARGET + ' 0\ttracked.txt'), /index|ls-files/i],
  ];
  for (const [name, response, check] of rejectedIndex) {
    await refused(name, check, { respond: (command) => indexRead(command) ? response : undefined }, indexRead);
  }

  const cloneConfig = join(cloneGit, 'config');
  const originalConfig = readFileSync(cloneConfig);
  f.git(f.checkout, 'remote', 'set-url', 'origin', differentOrigin);
  f.git(f.checkout, 'config', '--add', 'remote.origin.url', origin);
  await refused('first fetch URL differs from the last stored URL', /origin|fetch URL/i, {}, originRead);
  writeFileSync(cloneConfig, originalConfig);
  f.git(f.checkout, 'config', '--add', 'url.' + differentOrigin + '.insteadOf', origin);
  await refused('rewritten fetch URL differs from the stored URL', /origin|fetch URL/i, {}, originRead);
  writeFileSync(cloneConfig, originalConfig);
  await refused('truncated effective origin reply', /origin|fetch URL/i, {
    respond: (command) => originRead(command) ? reply(origin) : undefined,
  }, originRead);
});


const HOME_ORIGIN = 'https://github.com/example/workflow.git';
const HOME_CARD = '23';
const HOME_BRANCH = 'refs/heads/job/23';
const TRACKING = 'refs/remotes/origin/main';
const MAPPED = 'refs/fixture/fetch-map';
const FETCH_HOME = ['fetch', '--porcelain', '--verbose', '--no-write-fetch-head', '--no-prune', '--no-prune-tags',
  '--no-tags', '--no-recurse-submodules', '--no-auto-maintenance', '--refmap=', 'origin', '+refs/heads/main:' + TRACKING];
const NODE_OVERRIDES = ['NODE_OPTIONS', 'NODE_PATH', 'NODE_COMPILE_CACHE', 'NODE_V8_COVERAGE',
  'NODE_REDIRECT_WARNINGS', 'NODE_REPL_EXTERNAL_MODULE', 'NODE_EXTRA_CA_CERTS'];
const NPM_SETTINGS = {
  ignore_scripts: 'true', usage: 'false', git: 'git', global: 'false', location: 'project',
  dry_run: 'false', package_lock_only: 'false', logs_max: '0', timing: 'false',
};

// This preload uses the same closed dispatch as the preflight fixture. A real child receives only
// fixture Git commands, the read-only configuration probe, or the single exact offline npm command.
function observeHomeStartup(spec) {
  const native = child.spawnSync;
  const nativeExecFileSync = child.execFileSync;
  const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
  /** @param {string} [stdout] @param {number | null} [status] */
  const reply = (stdout = '', status = 0, stderr = '', extra = {}) =>
    ({ stdout, status, stderr, signal: null, pid: 0, output: [], ...extra });
  function populateScratch(env) {
    const folders = [env.npm_config_cache, env.npm_config_logs_dir];
    if (folders[0] === folders[1]) return false;
    for (const folder of folders) {
      if (typeof folder !== 'string' || !isAbsolute(folder)) return false;
      const withinHome = relative(spec.home, folder);
      if (!withinHome || withinHome.split(sep)[0] === '..' || isAbsolute(withinHome)) return false;
      for (let path = folder; relative(spec.home, path); path = dirname(path)) {
        const entry = lstatSync(path, { throwIfNoEntry: false });
        if (entry && (!entry.isDirectory() || realpathSync.native(path) !== path)) return false;
      }
    }
    for (const folder of folders) {
      mkdirSync(folder, { recursive: true, mode: 0o700 });
      writeFileSync(join(folder, 'fixture-npm-scratch.txt'), 'npm scratch used by the installer\n');
    }
    return true;
  }
  // npm inherits no user settings: each offline npm child names an empty regular file as its user config.
  function emptyUserConfig(env) {
    const entry = typeof env.npm_config_userconfig === 'string' && lstatSync(env.npm_config_userconfig, { throwIfNoEntry: false });
    return Boolean(entry && entry.isFile() && entry.size === 0);
  }
  function observe(method, file, args, options) {
    const env = options?.env ?? {};
    const cwd = options?.cwd;
    const command = args?.[0] === '-C' ? args.slice(2) : args;
    const folder = args?.[0] === '-C' ? args[1] : cwd;
    const blocked = () => {
      appendFileSync(spec.trace, JSON.stringify({ kind: 'blocked', file, args, cwd }) + '\n');
      throw new Error('home fixture blocked an unexpected subprocess');
    };
    // The job history recorder's two read-only calls in the new worktree: the origin read through execFileSync, after the
    // environment probe that prepares it through spawnSync. No other call is admitted this way.
    const recorderOrigin = method === 'execFileSync' && same(args, ['-C', spec.target, 'remote', 'get-url', 'origin']);
    const recorderProbe = method === 'spawnSync' && cwd === spec.target && same(args, ['rev-parse', '--local-env-vars']);
    // An enrolled start's three read-only reads of the Home's fetched-main settings through execFileSync, admitted only
    // where the scenario names that Home's fetched commit.
    const homeSettings = method === 'execFileSync' && Boolean(spec.homeMain) && cwd === spec.home && [
      ['rev-parse', '--verify', '--quiet', 'refs/remotes/origin/main^{commit}'],
      ['ls-tree', '--full-tree', '--format=%(objectmode)', spec.homeMain, '--', '.agents/factory-settings.json'],
      ['show', spec.homeMain + ':.agents/factory-settings.json'],
    ].some((expected) => same(args, expected));
    if ([spec.git, 'git'].includes(file) && (recorderOrigin || recorderProbe || homeSettings)) {
      appendFileSync(spec.trace, JSON.stringify({ kind: 'git', file, args, command, folder, cwd, env }) + '\n');
      return (recorderProbe ? native : nativeExecFileSync)(file, args, options);
    }
    if (method !== 'spawnSync' || options?.shell || !Array.isArray(args)) return blocked();
    if (file === spec.git) {
      appendFileSync(spec.trace, JSON.stringify({ kind: 'git', file, args, command, folder, cwd, env }) + '\n');
      if (cwd !== spec.home) return blocked();
      /** @type {import('node:child_process').SpawnSyncOptionsWithStringEncoding} */
      const gitOptions = {
        cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...spec.gitEnv, GIT_NO_REPLACE_OBJECTS: env.GIT_NO_REPLACE_OBJECTS },
      };
      const read = preflightGitRead(args, [spec.home, spec.clone, spec.target])
        || (folder === spec.clone && same(command, ['rev-parse', '--verify', spec.commit + '^{commit}']))
        || (folder === spec.clone && same(command, ['ls-tree', '-r', '--full-tree', '--name-only', '-z', spec.commit]))
        || (folder === spec.target && [
          ['symbolic-ref', '--quiet', 'HEAD'], ['rev-parse', '--verify', 'HEAD^{commit}'], ['ls-tree', '-r', '-z', 'HEAD'],
        ].some((expected) => same(command, expected)));
      const fetch = folder === spec.clone && (same(command, spec.fetch)
        || same(command, spec.fetch.filter((arg) => arg !== '--refmap=')));
      const add = folder === spec.clone && same(command, spec.add);
      const restore = folder === spec.target && same(command, spec.restore);
      if (!read && !fetch && !add && !restore) return blocked();
      const injected = spec.gitReply;
      if (injected && folder === injected.folder && same(command, injected.args)) {
        return reply(injected.stdout, injected.status, injected.stderr);
      }
      if ((add && !spec.allowAdd) || (restore && !spec.allowRestore)) return blocked();
      // Keep origin named so dropping --refmap= really uses the configured competing mapping.
      const result = native(file, fetch ? ['-c', spec.rewrite, ...args] : args, gitOptions);
      if (fetch && result.status === 0 && spec.moveTracking) {
        const moved = native(file, ['-C', spec.clone, 'update-ref', spec.tracking, spec.moveTracking], gitOptions);
        if (moved.status !== 0) throw new Error('fixture could not move the remote-tracking ref');
      }
      return result;
    }

    const install = args.includes('ci') && args[0] !== '--eval' && args[0] !== '-e';
    const resolver = args.length === 1 && basename(args[0]) === 'npm-prefix.js';
    const kind = install ? 'install' : resolver ? 'resolver' : 'probe';
    appendFileSync(spec.trace, JSON.stringify({ kind, file, args, cwd, env }) + '\n');
    if (file !== spec.node) return blocked();
    if (resolver) {
      if (spec.platform !== 'win32' || cwd !== spec.home || args[0] !== spec.prefixScript) return blocked();
      return reply(dirname(dirname(dirname(dirname(spec.cli)))) + '\n');
    }
    if (cwd !== spec.target) return blocked();
    if (!install) {
      if (!['--eval', '-e'].includes(args[0]) || !same(args.slice(-spec.npm.length), spec.npm)) return blocked();
      if (!spec.allowInstall) return blocked();
      if (spec.projectReply !== undefined) return reply(spec.projectReply);
      if (!spec.offline) return reply(spec.target + '\n');
      if (Object.keys(env).some((key) => spec.nodeOverrides.includes(key.toUpperCase())) || !emptyUserConfig(env)) return blocked();
      return native(file, ['--permission', '--allow-fs-read=*', ...args],
        { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    }
    if (!spec.allowInstall || !same(args, [spec.cli, ...spec.npm]) || !populateScratch(env)) return blocked();
    if (spec.failure === 'exit') return reply('', 17, 'fixture npm failure: private-body https://fixture.invalid/config\n');
    if (spec.failure === 'signal') return reply('', null, '', { signal: 'SIGTERM' });
    if (spec.failure === 'spawn') return reply('', null, '', { error: new Error('fixture spawn failure') });
    if (spec.offline) {
      if (env.npm_config_offline !== 'true'
          || Object.keys(env).some((key) => spec.nodeOverrides.includes(key.toUpperCase()))
          || !emptyUserConfig(env)
          || env.npm_config_globalconfig !== spec.npmEnv.npm_config_globalconfig) return blocked();
      const sentinel = join(cwd, 'node_modules', 'ci-effect.txt');
      mkdirSync(dirname(sentinel), { recursive: true });
      writeFileSync(sentinel, 'npm ci removes this file\n');
      return native(file, args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    }
    for (const [placement, contents] of spec.installed) {
      const path = join(cwd, placement);
      mkdirSync(dirname(path), { recursive: true });
      if (typeof contents === 'string') writeFileSync(path, contents);
      else symlinkSync(contents.link, path, spec.platform === 'win32' ? 'junction' : 'dir');
    }
    return reply();
  }
  const methods = ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork'];
  Object.assign(child, Object.fromEntries(methods.map((method) => [method,
    (file, args, options) => observe(method, file, args, options)])));
  syncBuiltinESMExports();
}

const JOB_HISTORY_ON = '{"version":1,"seats":{},"jobHistory":true}\n';
const historyFile = (state, repository, issue) => join(state, 'fabraik', 'job-history', 'github.com', ...repository.split('/'), `${issue}.jsonl`);

const manifest = (name, fields = {}) => JSON.stringify({ name, version: '1.0.0', ...fields }) + '\n';

function repoStartupFixture(t, { checkoutHook = '', lifecycle = '', lockfile = true, jobHistory = false } = {}) {
  const f = fixture(t, true);
  const git = (...args) => f.git(f.checkout, ...args).trim();
  const workspace = 'packages/workspace';
  const packageFields = { workspaces: [workspace], scripts: { postinstall: 'node lifecycle.cjs' } };
  const files = {
    '.githooks/post-checkout': "#!/bin/sh\nset -eu\nprintf '%s' 'checkout hook ran' > checkout-hook-ran.txt\n" + checkoutHook,
    'fetched.txt': 'earlier bytes\n',
    'lifecycle.cjs': "require('node:fs').writeFileSync('lifecycle-ran.txt', 'npm lifecycle ran');\n" + lifecycle,
    'package.json': manifest('fixture-root', packageFields),
    ...(lockfile && {
      'npm-shrinkwrap.json': JSON.stringify({ name: 'fixture-root', version: '1.0.0', lockfileVersion: 3, packages: {
        '': { name: 'fixture-root', version: '1.0.0', workspaces: [workspace], hasInstallScript: true },
        'node_modules/fixture-workspace': { resolved: workspace, link: true },
        [workspace]: { name: 'fixture-workspace', version: '1.0.0' },
      } }),
    }),
    [workspace + '/package.json']: manifest('fixture-workspace'),
    ...(jobHistory && { '.agents/factory-settings.json': JOB_HISTORY_ON }),
  };
  copyFileSync(join(HERE, '..', 'run-log.mjs'), join(f.scripts, 'run-log.mjs'));
  for (const [relativePath, contents] of Object.entries(files)) {
    const path = join(f.checkout, relativePath);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, contents);
  }
  // Git locates the hook in the integration checkout before running it in the new worktree.
  chmodSync(join(f.checkout, '.githooks', 'post-checkout'), 0o755);
  git('add', '--', '.');
  git('update-index', '--chmod=+x', '.githooks/post-checkout');
  git(...COMMIT, '-m', 'integration tree');
  git('push', '-q', 'origin', 'main');
  const earlier = git('rev-parse', 'HEAD');

  const publisher = join(f.root, 'publisher');
  f.git(f.root, 'clone', '-q', f.origin, publisher);
  writeFileSync(join(publisher, 'fetched.txt'), 'fetched bytes\n');
  f.git(publisher, 'add', '--', 'fetched.txt');
  f.git(publisher, ...COMMIT, '-m', 'fetched tree');
  f.git(publisher, 'push', '-q', 'origin', 'main');
  git('fetch', '-q', 'origin', 'main');
  git('config', 'core.hooksPath', '.githooks');
  git('config', 'extensions.worktreeConfig', 'true');
  const bare = (...args) => f.git(f.origin, '--no-replace-objects', ...args);
  const commit = bare('rev-parse', 'refs/heads/main').trim();

  const registration = (target) => git('worktree', 'list', '--porcelain', '-z').split('\0\0')
    .map((entry) => entry.split('\0')).find(([path]) => path.startsWith('worktree ') && join(path.slice('worktree '.length)) === target);
  const start = (issue, runtime = 'codex', object = commit, { cwd = f.checkout, npmOverrides = {} } = {}) => {
    const target = runtime === 'claude' ? join(cwd, '.claude', 'worktrees', 'job-' + issue)
      : join(dirname(cwd), 'jobs', issue);
    const logs = join(f.root, 'npm-logs-' + issue);
    const env = Object.fromEntries(Object.entries(f.env).filter(([name]) => !/^npm_config_/i.test(name)));
    const result = spawnSync(process.execPath, [join(f.scripts, 'resume-start.mjs'), '--repo-job', issue, runtime, object], {
      cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...env, LC_ALL: 'C', npm_config_offline: 'true', npm_config_cache: join(f.root, 'npm-cache'),
        npm_config_userconfig: join(f.root, 'npm-user-config'), npm_config_globalconfig: join(f.root, 'npm-global-config'),
        npm_config_logs_dir: logs,
        ...npmOverrides,
      },
    });
    const firstLine = (result.stderr ?? '').split(/\r?\n/, 1)[0];
    const said = [result.stderr?.trimEnd(), result.stdout?.trimEnd(), result.error?.message]
      .filter(Boolean).join('\n') || 'launcher exit ' + result.status + ' with no diagnostic';
    return { ...result, target, logs, firstLine, said };
  };
  return { ...f, gitRoot: git, bare, commit, earlier, registration, start };
}

function assertRepoStop(result, diagnostic) {
  assert.match(result.firstLine, diagnostic, result.said);
  assert.equal(result.status, 1, result.said);
  assert.doesNotMatch(result.stdout, /^job startup ready:/m, result.said);
}

function assertRepoNpmUnstarted(result) {
  assert.equal(existsSync(result.logs), false, result.said);
  assert.equal(existsSync(join(result.target, 'lifecycle-ran.txt')), false, result.said);
}

test('standard startup installs the pinned worktree with Git hooks and npm lifecycle active', (t) => { // new behaviour
  const f = repoStartupFixture(t);
  f.gitRoot('replace', f.commit, f.earlier);
  const cases = [
    { issue: '23', runtime: 'claude', npmOverrides: { npm_config_usage: 'true' } },
    { issue: '24', runtime: 'codex', npmOverrides: { npm_config_package_lock_only: 'true', npm_config_dry_run: 'true' } },
  ];
  const installs = [];
  for (const { issue, runtime, npmOverrides } of cases) {
    const result = f.start(issue, runtime, f.commit, { npmOverrides });
    assert.equal(result.status, 0, result.said);
    const lines = result.stdout.split(/\r?\n/);
    assert.ok(lines.includes('job startup ready: ' + result.target), result.said);
    assert.ok(lines.includes('commit: ' + f.commit), result.said);
    assert.deepEqual(f.registration(result.target)?.slice(1), ['HEAD ' + f.commit, 'branch refs/heads/job/' + issue], result.said);
    assert.equal(f.gitRoot('rev-parse', 'HEAD'), f.earlier, result.said);
    assert.equal(bytesOrNull(join(result.target, 'fetched.txt')), f.bare('show', f.commit + ':fetched.txt'), result.said);
    assert.equal(bytesOrNull(join(result.target, 'checkout-hook-ran.txt')), 'checkout hook ran', result.said);
    assert.equal(f.git(result.target, 'config', '--get', 'core.hooksPath').trim(), '.githooks', result.said);
    installs.push({
      runtime,
      workspace: bytesOrNull(join(result.target, 'node_modules', 'fixture-workspace', 'package.json')),
      lifecycle: bytesOrNull(join(result.target, 'lifecycle-ran.txt')),
    });
  }
  assert.deepEqual(installs, [
    { runtime: 'claude', workspace: manifest('fixture-workspace'), lifecycle: 'npm lifecycle ran' },
    { runtime: 'codex', workspace: manifest('fixture-workspace'), lifecycle: 'npm lifecycle ran' },
  ]);
});

test('repo job startup records start at its ready line', (t) => {
  const f = repoStartupFixture(t, { jobHistory: true });
  // Startup never uses the origin URL, so a GitHub address lets the recorder read the repository from it.
  f.gitRoot('remote', 'set-url', 'origin', 'https://github.com/example-owner/example-repo.git');
  const result = f.start('23', 'codex', f.commit, { npmOverrides: { CLAUDE_CODE_SESSION_ID: undefined, CODEX_THREAD_ID: undefined } });
  assert.equal(result.status, 0, result.said);
  assert.ok(result.stdout.split(/\r?\n/).includes('job startup ready: ' + result.target), result.said);
  const path = historyFile(f.state, 'example-owner/example-repo', '23');
  assert.ok(existsSync(path), `no history file at ${path}\n${result.said}`);
  const { records, problems } = parseJobHistory(readFileSync(path, 'utf8'));
  assert.deepEqual(problems, []);
  assert.equal(records.length, 1, JSON.stringify(records));
  const { at, ...fields } = /** @type {Record<string, any>} */ (records[0]); // any because a parsed record's fields are read by name
  assert.equal(at.source, 'observed');
  assert.match(at.value, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.deepEqual(fields, {
    schema: 1,
    event: { value: 'start', source: 'observed' },
    phase: { value: 'plan', source: 'observed' },
    repository: { value: 'example-owner/example-repo', source: 'observed' },
    issue: { value: 23, source: 'declared' },
  });
});

test('home startup preflight records no start', (t) => {
  const f = fixture(t);
  renameSync(f.scripts, join(f.home, 'scripts'));
  if (existsSync(join(HERE, '..', '..', '.agents', 'card-kinds.json'))) cpSync(join(HERE, '..', '..', '.agents', 'card-kinds.json'), join(f.home, '.agents', 'card-kinds.json'));
  const project = 'example';
  f.git(f.home, 'init', '-q', '-b', 'main');
  f.git(f.checkout, 'remote', 'set-url', 'origin', 'https://github.com/example/workflow.git');
  for (const folder of [join(f.home, '.git', 'hooks'), join(f.checkout, '.git', 'hooks'), join(f.checkout, '.git', 'modules'), join(f.home, '.agents'), join(f.checkout, '.agents')]) {
    mkdirSync(folder, { recursive: true });
  }
  writeFileSync(join(f.home, '.agents', 'home-projects.json'), JSON.stringify({ projects: [{
    name: project, path: f.checkout, repository: 'example/workflow', board: { tracker: 'github', owner: 'example', project: 2 },
  }] }));
  // History is on in the home and in the clone, so a record would be written wherever the command looked.
  for (const folder of [f.home, f.checkout]) writeFileSync(join(folder, '.agents', 'factory-settings.json'), JOB_HISTORY_ON);
  const result = spawnSync(process.execPath, ['scripts/resume-start.mjs', '--home-job', project, '23', 'codex', '--preflight-only'], {
    cwd: f.home, env: f.env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, 'home startup preflight passed: ' + f.checkout + '\n', result.stderr);
  assert.deepEqual(readdirSync(f.state), []);
});

test('ANTI-REGRESSION: standard startup keeps npm inside the pinned worktree', (t) => { // new behaviour
  const f = repoStartupFixture(t);
  const issue = '36';
  const job = 'jobs/' + issue;
  const enclosing = 'fixture-enclosing';
  const canary = join(f.root, 'node_modules', 'enclosing-canary.txt');
  const marker = join(f.root, 'enclosing-lifecycle-ran.txt');
  writeFileSync(join(f.root, 'package.json'), manifest(enclosing, {
    workspaces: [job], scripts: { postinstall: 'node enclosing-lifecycle.cjs' },
  }));
  writeFileSync(join(f.root, 'npm-shrinkwrap.json'), JSON.stringify({
    name: enclosing, version: '1.0.0', lockfileVersion: 3, packages: {
      '': { name: enclosing, version: '1.0.0', workspaces: [job], hasInstallScript: true },
      'node_modules/fixture-root': { resolved: job, link: true },
      [job]: { name: 'fixture-root', version: '1.0.0', hasInstallScript: true },
    },
  }));
  writeFileSync(join(f.root, 'enclosing-lifecycle.cjs'),
    "require('node:fs').writeFileSync('enclosing-lifecycle-ran.txt', 'enclosing lifecycle ran');\n");
  mkdirSync(dirname(canary));
  writeFileSync(canary, 'keep enclosing bytes');

  const result = f.start(issue);
  assert.equal(result.status, 0, result.said);
  assert.deepEqual({
    enclosingCanary: bytesOrNull(canary),
    enclosingLifecycle: bytesOrNull(marker),
    installedWorkspace: bytesOrNull(join(result.target, 'node_modules', 'fixture-workspace', 'package.json')),
  }, {
    enclosingCanary: 'keep enclosing bytes',
    enclosingLifecycle: null,
    installedWorkspace: manifest('fixture-workspace'),
  }, result.said);
});

test('standard startup respects npm lifecycle policy', (t) => { // new behaviour
  const f = repoStartupFixture(t);
  const result = f.start('37', 'codex', f.commit, { npmOverrides: { npm_config_ignore_scripts: 'true' } });
  assert.equal(result.status, 0, result.said);
  assert.equal(bytesOrNull(join(result.target, 'checkout-hook-ran.txt')), 'checkout hook ran', result.said);
  assert.equal(bytesOrNull(join(result.target, 'node_modules', 'fixture-workspace', 'package.json')), manifest('fixture-workspace'), result.said);
  assert.equal(bytesOrNull(join(result.target, 'lifecycle-ran.txt')), null, result.said);
});

test('ANTI-REGRESSION: standard startup keeps installation-level npm lifecycle policy', (t) => { // new behaviour
  const f = repoStartupFixture(t);
  const prefix = join(f.root, 'npm installation');
  const config = join(prefix, 'etc', 'npmrc');
  mkdirSync(dirname(config), { recursive: true });
  writeFileSync(config, 'ignore-scripts=true\n');

  const result = f.start('38', 'codex', f.commit, {
    npmOverrides: { PREFIX: prefix, npm_config_globalconfig: undefined },
  });
  assert.equal(result.status, 0, result.said);
  const lines = result.stdout.split(/\r?\n/);
  assert.ok(lines.includes('job startup ready: ' + result.target), result.said);
  assert.ok(lines.includes('commit: ' + f.commit), result.said);
  assert.equal(bytesOrNull(join(result.target, 'node_modules', 'fixture-workspace', 'package.json')), manifest('fixture-workspace'), result.said);
  assert.equal(bytesOrNull(join(result.target, 'lifecycle-ran.txt')), null,
    'pinned npm install ran the lifecycle despite installation-level ignore-scripts=true');
});

test('ANTI-REGRESSION: standard startup keeps Git failure output private', (t) => { // new behaviour
  const f = repoStartupFixture(t, { checkoutHook: "printf '%s\\n' 'SYNTHETIC_1212_GIT_OUTPUT' >&2\nexit 1\n" });
  const result = f.start('38');
  assert.deepEqual(f.registration(result.target)?.slice(1), ['HEAD ' + f.commit, 'branch refs/heads/job/38'], result.said);
  assert.equal(bytesOrNull(join(result.target, 'checkout-hook-ran.txt')), 'checkout hook ran', result.said);
  assertRepoNpmUnstarted(result);
  assert.doesNotMatch(result.stdout, /SYNTHETIC_1212_GIT_OUTPUT/, result.said);
  assert.doesNotMatch(result.stderr, /SYNTHETIC_1212_GIT_OUTPUT/, result.said);
  assertRepoStop(result, /^resume-start: stopped at worktree add: child exited 1$/);
  assert.ok(result.stderr.split(/\r?\n/).includes('resume-start: attempted worktree: ' + result.target + ' (branch job/38)'), result.said);
});

test('ANTI-REGRESSION: standard startup refuses an unverified commit before npm', (t) => { // new behaviour
  const f = repoStartupFixture(t, { checkoutHook: 'git update-ref HEAD HEAD^\n' });
  /** @type {[string, RegExp][]} */
  const cases = [
    ['not-an-object-id', /^resume-start: stopped at arguments: .*full lowercase Git object ID/],
    [f.earlier, /^resume-start: stopped at fetched commit: .*did not match.*refs\/remotes\/origin\/main/],
  ];
  for (const [object, diagnostic] of cases) {
    const result = f.start('25', 'codex', object);
    assertRepoStop(result, diagnostic);
    assert.equal(existsSync(result.target), false, result.said);
    assert.equal(f.gitRoot('branch', '--list', 'job/25'), '', result.said);
    assertRepoNpmUnstarted(result);
  }

  const moved = f.start('25');
  assertRepoStop(moved, /^resume-start: stopped at worktree identity: the worktree HEAD did not match the fetched commit$/);
  assert.ok(moved.stderr.includes('retained worktree: ' + moved.target), moved.said);
  assert.deepEqual(f.registration(moved.target)?.slice(1), ['HEAD ' + f.earlier, 'branch refs/heads/job/25'], moved.said);
  assert.equal(bytesOrNull(join(moved.target, 'checkout-hook-ran.txt')), 'checkout hook ran', moved.said);
  assertRepoNpmUnstarted(moved);
});

test('ANTI-REGRESSION: standard startup preserves colliding branches and worktree destinations', (t) => { // new behaviour
  const f = repoStartupFixture(t);
  f.gitRoot('branch', 'job/26', f.earlier);
  const branch = f.start('26');
  assert.equal(f.gitRoot('rev-parse', 'refs/heads/job/26'), f.earlier, branch.said);
  assert.equal(existsSync(branch.target), false, branch.said);
  assertRepoNpmUnstarted(branch);

  const occupied = join(f.root, 'jobs', '27');
  mkdirSync(occupied, { recursive: true });
  const occupiedFile = join(occupied, 'keep.txt');
  writeFileSync(occupiedFile, 'keep these bytes');
  for (const contents of [['keep.txt'], []]) {
    if (contents.length === 0) rmSync(occupiedFile);
    const result = f.start('27');
    assertRepoStop(result, /^resume-start: stopped at worktree destination: the worktree destination already exists:/);
    assert.deepEqual(readdirSync(occupied), contents, result.said);
    if (contents.length) assert.equal(bytesOrNull(occupiedFile), 'keep these bytes', result.said);
    assert.equal(f.gitRoot('branch', '--list', 'job/27'), '', result.said);
    assertRepoNpmUnstarted(result);
  }

  const missing = join(f.root, 'jobs', '28');
  f.gitRoot('worktree', 'add', '-q', '-b', 'registered-branch', '--', missing, f.earlier);
  rmSync(missing, { recursive: true });
  const registered = f.registration(missing);
  const result = f.start('28');
  assert.ok(registered?.includes('branch refs/heads/registered-branch'), result.said);
  assert.deepEqual(f.registration(missing), registered, result.said);
  assert.equal(existsSync(missing), false, result.said);
  assertRepoNpmUnstarted(result);

  for (const { attempt, issue } of [{ attempt: branch, issue: '26' }, { attempt: result, issue: '28' }]) {
    assertRepoStop(attempt, /^resume-start: stopped at worktree add: child exited [1-9]\d*$/);
    assert.ok(attempt.stderr.split(/\r?\n/).includes('resume-start: attempted worktree: ' + attempt.target + ' (branch job/' + issue + ')'), attempt.said);
  }
});

test('ANTI-REGRESSION: standard startup checks the configured hooks path before and after npm', (t) => { // new behaviour
  const before = repoStartupFixture(t, { checkoutHook: 'git config --worktree core.hooksPath .synthetic-hooks-config-1212\n' });
  before.gitRoot('config', '--unset', 'core.hooksPath');
  const missingRoot = before.start('29');
  assertRepoStop(missingRoot, /^resume-start: stopped at root hooks configuration: .*core\.hooksPath.*(?:unset|missing|not configured)/i);
  assert.equal(existsSync(missingRoot.target), false, missingRoot.said);
  assert.equal(before.gitRoot('branch', '--list', 'job/29'), '', missingRoot.said);
  assertRepoNpmUnstarted(missingRoot);

  before.gitRoot('config', 'core.hooksPath', '.githooks');
  const mismatched = before.start('29');
  assert.ok(mismatched.stderr.includes('retained worktree: ' + mismatched.target), mismatched.said);
  assert.equal(before.git(mismatched.target, 'config', '--get', 'core.hooksPath').trim(), '.synthetic-hooks-config-1212', mismatched.said);
  assertRepoNpmUnstarted(mismatched);

  const afterNpm = repoStartupFixture(t, {
    lifecycle: "require('node:child_process').execFileSync('git', ['config', '--worktree', 'core.hooksPath', '.synthetic-hooks-config-1212']);\n",
  });
  const changed = afterNpm.start('29');
  assert.ok(changed.stderr.includes('retained worktree: ' + changed.target), changed.said);
  assert.equal(afterNpm.git(changed.target, 'config', '--get', 'core.hooksPath').trim(), '.synthetic-hooks-config-1212', changed.said);
  assert.equal(bytesOrNull(join(changed.target, 'lifecycle-ran.txt')), 'npm lifecycle ran', changed.said);

  for (const result of [mismatched, changed]) {
    assert.doesNotMatch(result.stdout, /synthetic-hooks-config-1212/, result.said);
    assert.doesNotMatch(result.stderr, /synthetic-hooks-config-1212/, result.said);
    assertRepoStop(result, /^resume-start: stopped at worktree hooks configuration: expected core\.hooksPath to equal \.githooks$/);
  }
});

test('ANTI-REGRESSION: standard startup refuses a removed hooks directory after npm', (t) => { // new behaviour
  const movedDirectory = '.fixture-moved-hooks';
  const f = repoStartupFixture(t, {
    lifecycle: `require('node:fs').renameSync('.githooks', '${movedDirectory}');\n`,
  });
  const result = f.start('32');
  assert.equal(bytesOrNull(join(result.target, 'lifecycle-ran.txt')), 'npm lifecycle ran', result.said);
  assert.ok(existsSync(join(result.target, movedDirectory, 'post-checkout')), result.said);
  assert.equal(existsSync(join(result.target, '.githooks')), false, result.said);
  assert.equal(f.git(result.target, 'config', '--get', 'core.hooksPath').trim(), '.githooks', result.said);
  assertRepoStop(result, /^resume-start: stopped at worktree hooks configuration: .*expected a physical \.githooks directory/);
  assert.ok(result.stderr.includes('retained worktree: ' + result.target), result.said);
});

test('ANTI-REGRESSION: standard startup refuses to run outside the integration checkout', (t) => { // new behaviour
  const f = repoStartupFixture(t);
  const linked = join(f.root, 'linked');
  f.gitRoot('switch', '-c', 'fixture-off-main');
  f.gitRoot('worktree', 'add', '--quiet', '--', linked, 'main');
  assert.equal(f.gitRoot('branch', '--show-current'), 'fixture-off-main');
  assert.equal(f.git(linked, 'branch', '--show-current').trim(), 'main');
  const diagnostic = /^resume-start: stopped at integration checkout: .*physical integration root on main/;
  for (const { cwd, issue } of [{ cwd: f.checkout, issue: '33' }, { cwd: linked, issue: '34' }]) {
    const result = f.start(issue, 'codex', f.commit, { cwd });
    assertRepoStop(result, diagnostic);
    assert.equal(f.gitRoot('branch', '--list', 'job/' + issue), '', result.said);
    assert.equal(existsSync(result.target), false, result.said);
    assertRepoNpmUnstarted(result);
  }
});

test('ANTI-REGRESSION: standard startup refuses a worktree moved by npm', (t) => { // new behaviour
  const f = repoStartupFixture(t, {
    lifecycle: "require('node:child_process').execFileSync('git', ['update-ref', 'HEAD', 'HEAD^']);\n",
  });
  const result = f.start('35');
  assert.equal(bytesOrNull(join(result.target, 'lifecycle-ran.txt')), 'npm lifecycle ran', result.said);
  assert.deepEqual(f.registration(result.target)?.slice(1), ['HEAD ' + f.earlier, 'branch refs/heads/job/35'], result.said);
  assertRepoStop(result, /^resume-start: stopped at worktree identity: the worktree HEAD did not match the fetched commit$/);
  assert.ok(result.stderr.includes('retained worktree: ' + result.target), result.said);
});

test('standard startup reports and retains a worktree after npm failure', (t) => { // new behaviour
  const diagnostic = /^resume-start: stopped at npm ci: .*exit(?:ed| status| code)?\s+[1-9]\d*/i;
  const f = repoStartupFixture(t, { lifecycle: `
    console.error('npm error code SYNTHETIC_1212_OUTPUT');
    console.error('synthetic ordinary stderr 1212');
    console.log('synthetic ordinary stdout 1212');
    process.exit(17);
  ` });
  const result = f.start('30');
  assertRepoStop(result, diagnostic);
  assert.ok(result.stderr.includes('retained worktree: ' + result.target), result.said);
  assert.deepEqual(f.registration(result.target)?.slice(1), ['HEAD ' + f.commit, 'branch refs/heads/job/30'], result.said);
  assert.equal(bytesOrNull(join(result.target, 'lifecycle-ran.txt')), 'npm lifecycle ran', result.said);
  const lifecycleOutput = /SYNTHETIC_1212_OUTPUT|synthetic ordinary stderr 1212|synthetic ordinary stdout 1212/;
  assert.doesNotMatch(result.stdout, lifecycleOutput, result.said);
  assert.doesNotMatch(result.stderr, lifecycleOutput, result.said);

  // A missing lockfile must retain its own pinned worktree before the lifecycle runs.
  const missingLockfile = repoStartupFixture(t, { lockfile: false });
  const missing = missingLockfile.start('31');
  assertRepoStop(missing, diagnostic);
  assert.match(missing.stderr, /\bnpm error code EUSAGE\b/, missing.said);
  assert.ok(missing.stderr.includes('retained worktree: ' + missing.target), missing.said);
  assert.deepEqual(missingLockfile.registration(missing.target)?.slice(1), ['HEAD ' + missingLockfile.commit, 'branch refs/heads/job/31'], missing.said);
  assert.equal(readdirSync(missing.target).some((name) => /^(?:package-lock|npm-shrinkwrap)[.]json$/.test(name)), false, missing.said);
  assert.equal(existsSync(join(missing.target, 'lifecycle-ran.txt')), false, missing.said);
});

function fullHomeFixture(t, files = {}, { gitlink = false, sparse = false, projectName = 'example', npmLookup = true } = {}) {
  const f = fixture(t);
  const readClone = (...args) => f.git(f.checkout, ...args).trim();
  const homeScripts = join(f.home, 'scripts');
  renameSync(f.scripts, homeScripts);
  if (existsSync(join(HERE, '..', '..', '.agents', 'card-kinds.json'))) cpSync(join(HERE, '..', '..', '.agents', 'card-kinds.json'), join(f.home, '.agents', 'card-kinds.json'));
  copyFileSync(join(HERE, '..', 'run-log.mjs'), join(homeScripts, 'run-log.mjs'));
  f.git(f.home, 'init', '-q', '-b', 'main');
  mkdirSync(join(f.home, '.agents'), { recursive: true });
  writeFileSync(join(f.home, '.agents', 'home-projects.json'), JSON.stringify({ projects: [{
    name: projectName, path: f.checkout, repository: 'example/workflow', board: { tracker: 'github', owner: 'example', project: 2 },
  }] }));

  const cloneHead = readClone('rev-parse', 'HEAD');
  const publisher = join(f.root, 'publisher');
  f.git(f.root, 'clone', '-q', f.origin, publisher);
  f.git(publisher, ...COMMIT, '-m', 'old tracking ref');
  f.git(publisher, 'push', '-q', 'origin', 'main');
  readClone('fetch', '-q', 'origin', 'main');
  const oldTracking = readClone('rev-parse', TRACKING);
  readClone('update-ref', MAPPED, cloneHead);
  readClone('remote', 'set-url', 'origin', HOME_ORIGIN);
  readClone('config', 'remote.origin.fetch', '+refs/heads/main:' + MAPPED);
  for (const [relativePath, contents] of Object.entries({ 'sparse/kept.txt': 'fetched sparse bytes\n',
    'outside/fetched.txt': 'fetched outside sparse patterns\n', ...files })) {
    const path = join(publisher, relativePath);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, contents);
  }
  f.git(publisher, 'add', '--', '.');
  if (gitlink) f.git(publisher, 'update-index', '--add', '--cacheinfo', '160000,' + cloneHead + ',fixture-link');
  f.git(publisher, ...COMMIT, '-m', 'fetched main tree');
  f.git(publisher, 'push', '-q', 'origin', 'main');
  const bare = (...args) => f.git(f.origin, ...args).trim();
  const commit = bare('rev-parse', 'refs/heads/main');
  if (sparse) {
    readClone('fetch', '-q', f.origin, 'refs/heads/main');
    readClone('replace', commit, oldTracking);
    readClone('sparse-checkout', 'set', 'sparse');
  }
  const targetFor = (runtime) => runtime === 'claude' ? join(f.home, 'worktrees', projectName, 'job-' + HOME_CARD)
    : join(f.checkout, '.claude', 'worktrees', 'job-' + HOME_CARD);

  const node = realpathSync.native(process.execPath);
  const bin = dirname(node);
  const platform = process.platform;
  const cliCandidates = platform === 'win32' ? [join(bin, 'node_modules', 'npm', 'bin', 'npm-cli.js')]
    : [join(bin, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'), join(bin, 'npm')];
  // A package-free start needs no npm, so its fixture skips the lookup.
  const cli = npmLookup ? cliCandidates.filter(existsSync).map((path) => realpathSync.native(path)).find((path) => basename(path) === 'npm-cli.js') : undefined;
  assert.ok(cli || !npmLookup, 'fixture requires npm from the running Node distribution');
  const shell = platform === 'win32' ? (process.env.ComSpec ?? process.env.COMSPEC ?? '') : '/bin/sh';
  assert.ok(isAbsolute(shell), 'fixture requires an absolute platform shell');
  const npm = ['ci', '--ignore-scripts', '--script-shell=' + shell, '--node-options=', '--git=git'];
  const trace = join(f.root, 'home-startup-trace');
  const toolDirs = [bin, ...(f.env.PATH ?? '').split(delimiter).filter(isAbsolute)];
  const git = isAbsolute(f.executable) ? f.executable : toolDirs.map((dir) => join(dir, 'git')).find(existsSync);
  assert.ok(git, 'fixture requires an absolute Git executable');
  const gitPath = realpathSync.native(git);
  const path = [...new Set([bin, dirname(git), ...toolDirs])].join(delimiter);
  const npmEnv = {
    npm_config_offline: 'true', npm_config_userconfig: join(f.root, 'npm-user-config'),
    npm_config_globalconfig: join(f.root, 'npm-global-config'),
  };
  const cleanEnv = Object.fromEntries(Object.entries(f.env).filter(([name]) => /^(?:home|userprofile|tmp(dir)?|temp|xdg_.*|systemroot|systemdrive|windir|pathext|git_config_.*|git_allow_protocol|git_template_dir)$/i.test(name)));
  Object.assign(cleanEnv, { PATH: path, ...npmEnv }, platform === 'win32' ? { ComSpec: shell } : {});
  /**
   * @param {string} runtime
   * @param {{allowAdd?: boolean, allowRestore?: boolean, allowInstall?: boolean, inputEnv?: NodeJS.ProcessEnv,
   * gitReply?: {folder: string, args: string[], status: number, stdout?: string, stderr?: string},
   * offline?: boolean, preflightOnly?: boolean, moveTracking?: string,
   * installed?: [string, string | {link: string}][], projectReply?: string, failure?: string,
   * clone?: string, target?: string, add?: string[], homeMain?: string}} [options]
   */
  const start = (runtime, { allowAdd = true, allowRestore = true, allowInstall = true, preflightOnly = false, inputEnv = {}, ...scenario } = {}) => {
    const target = targetFor(runtime);
    const spec = {
      trace, platform, node, cli, home: f.home, clone: f.checkout, git: gitPath, target, commit, npm, npmEnv,
      nodeOverrides: NODE_OVERRIDES, gitEnv: cleanEnv, installed: [], tracking: TRACKING,
      prefixScript: cli && join(dirname(cli), 'npm-prefix.js'), rewrite: 'url.' + pathToFileURL(f.origin).href + '.insteadOf=' + HOME_ORIGIN,
      fetch: FETCH_HOME, allowAdd, allowRestore, allowInstall,
      add: ['-c', 'core.hooksPath=' + join(target, '.git', 'hooks'), '-c', 'hook.reference-transaction.enabled=false',
        'worktree', 'add', '--no-checkout', '--no-track', '-b', 'job/' + HOME_CARD, '--', target, commit],
      restore: ['restore', '--source=' + commit, '--staged', '--worktree', '--ignore-skip-worktree-bits', '--no-recurse-submodules', '--', '.'],
      ...scenario,
    };
    writeFileSync(trace, '');
    const preload = 'data:text/javascript,' + encodeURIComponent(`
import child from 'node:child_process';
import { appendFileSync, lstatSync, mkdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import { syncBuiltinESMExports } from 'node:module';
${preflightGitRead.toString()}
(${observeHomeStartup.toString()})(${JSON.stringify(spec)});
Object.assign(process.env, ${JSON.stringify(inputEnv)});
`);
    const argv = ['--home-job', projectName, HOME_CARD, runtime];
    if (preflightOnly) argv.push('--preflight-only');
    const result = spawnSync(node, ['--import', preload, 'scripts/resume-start.mjs', ...argv], {
      cwd: f.home, env: cleanEnv,
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    });
    const calls = readFileSync(trace, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
    const said = 'launcher exit ' + result.status + ', stdout ' + JSON.stringify(result.stdout) + '\n' + result.stderr;
    return { ...result, calls, target, said };
  };
  return { ...f, start, targetFor, readClone, bare, cloneHead, oldTracking, commit, node, cli, npm, shell, cleanEnv, npmEnv, gitPath };
}

function assertReady(result, commit, status = 0) {
  assert.equal(result.status, status, result.said);
  if (status === 0) assert.equal(result.stderr, '', result.said);
  assert.ok(result.stdout.includes('home startup ready: ' + result.target + '\n'), result.said);
  assert.ok(result.stdout.includes('commit: ' + commit + '\n'), result.said);
  assert.deepEqual(result.calls.filter(({ kind }) => kind === 'blocked'), [], result.said);
}

test('home startup checks out the fetched commit and skips lifecycle scripts', (t) => { // new behaviour
  const workspace = 'packages/workspace';
  const root = { workspaces: [workspace], hasInstallScript: true };
  const files = {
    'package.json': manifest('fixture-root', { workspaces: root.workspaces,
      scripts: { postinstall: `node -e "require('node:fs').writeFileSync('lifecycle-ran.txt', 'fixture marker')"` } }),
    'npm-shrinkwrap.json': JSON.stringify({ name: 'fixture-root', version: '1.0.0', lockfileVersion: 3, packages: {
      '': { name: 'fixture-root', version: '1.0.0', ...root },
      'node_modules/fixture-workspace': { resolved: workspace, link: true },
      [workspace]: { name: 'fixture-workspace', version: '1.0.0' },
    } }),
    '.npmrc': 'ignore-scripts=false\nusage=true\nworkspace=fixture-workspace\n',
    [workspace + '/package.json']: manifest('fixture-workspace'),
  };
  for (const runtime of ['claude', 'codex']) {
    const f = fullHomeFixture(t, files, { sparse: true });
    const config = readFileSync(join(f.checkout, '.git', 'config'));
    assert.equal(new Set([f.cloneHead, f.oldTracking, f.commit]).size, 3);
    const mappedBefore = f.readClone('rev-parse', MAPPED);
    // The offline observer admits npm only with an empty user config, so this inherited one must be replaced.
    writeFileSync(f.npmEnv.npm_config_userconfig, 'registry=https://fixture.invalid/inherited\n');
    const result = f.start(runtime, { offline: runtime === 'claude', moveTracking: f.oldTracking });
    assert.equal(f.readClone('rev-parse', MAPPED), mappedBefore, result.said);
    assertReady(result, f.commit);
    assert.equal(f.readClone('rev-parse', 'HEAD'), f.cloneHead);
    assert.equal(f.readClone('rev-parse', TRACKING), f.oldTracking);
    assert.deepEqual(readFileSync(join(f.checkout, '.git', 'config')), config);
    const git = (...args) => f.git(result.target, ...args).trim();
    assert.equal(git('symbolic-ref', 'HEAD'), HOME_BRANCH);
    assert.equal(git('rev-parse', 'HEAD'), f.bare('rev-parse', 'refs/heads/main'));
    assert.equal(git('write-tree'), f.bare('rev-parse', 'refs/heads/main^{tree}'));
    assert.equal(readFileSync(join(result.target, 'outside', 'fetched.txt'), 'utf8'),
      f.bare('show', 'refs/heads/main:outside/fetched.txt') + '\n');
    const ordered = (name) => result.calls.findIndex(({ kind, command }) => kind === name || command?.includes(name));
    const stages = ['fetch', 'add', 'ls-tree', 'restore', 'probe', 'install'].map((name) => ordered(name));
    assert.ok(stages.every((at, index) => at >= 0 && (index === 0 || at > stages[index - 1])), result.said);
    assert.equal(result.calls.filter(({ kind }) => kind === 'install').length, 1, result.said);
    assert.equal(existsSync(join(result.target, 'node_modules', 'ci-effect.txt')), false, result.said);
    assert.equal(existsSync(join(result.target, 'lifecycle-ran.txt')), false, result.said);
    assert.match(result.stdout, /^Skipped build steps: 0$/m, result.said);
  }
});

test('home startup records start at its ready line', (t) => { // existing behaviour
  // The new worktree holds the settings file the fetched commit carries, so history is on there and nowhere else.
  const f = fullHomeFixture(t, { 'package.json': manifest('fixture-root'), '.agents/factory-settings.json': JOB_HISTORY_ON });
  const result = f.start('codex');
  assertReady(result, f.commit);
  const path = historyFile(f.state, 'example/workflow', HOME_CARD);
  assert.ok(existsSync(path), `no history file at ${path}\n${result.said}`);
  const { records, problems } = parseJobHistory(readFileSync(path, 'utf8'));
  assert.deepEqual(problems, []);
  assert.equal(records.length, 1, JSON.stringify(records));
  const { at, ...fields } = /** @type {Record<string, any>} */ (records[0]); // any because a parsed record's fields are read by name
  assert.equal(at.source, 'observed');
  assert.deepEqual(fields, {
    schema: 1,
    event: { value: 'start', source: 'observed' },
    phase: { value: 'plan', source: 'observed' },
    repository: { value: 'example/workflow', source: 'observed' },
    issue: { value: Number(HOME_CARD), source: 'declared' },
  });
});

function assertHomeStop(result, diagnostic) {
  assert.match(result.stderr, diagnostic, result.said);
  assert.equal(result.status, 1, result.said);
  assert.equal(result.stdout, '', result.said);
}

test('home startup supports aliases used only for lookup', (t) => { // new behaviour
  const f = fullHomeFixture(t, { 'package.json': manifest('fixture-root') }, { projectName: 'Example Project' });
  const codex = f.start('codex');
  assertReady(codex, f.commit);
  assert.equal(codex.calls.filter(({ kind }) => kind === 'install').length, 1, codex.said);

  for (const runtime of ['codex', 'claude']) {
    const preflight = f.start(runtime, { preflightOnly: true });
    assert.equal(preflight.status, RESUME_START_EXIT.ordinary, preflight.said);
    assert.equal(preflight.stdout, 'home startup preflight passed: ' + f.checkout + '\n', preflight.said);
    assert.equal(preflight.stderr, '', preflight.said);
    assert.deepEqual(preflight.calls.filter(({ kind }) => kind === 'blocked'), [], preflight.said);
  }

  const claude = f.start('claude');
  assertHomeStop(claude, /^resume-start: expected a portable project name$/m);
  assert.deepEqual(claude.calls, [], claude.said);
});

// fullHomeFixture with its clone at the Home's projects/example, enrolled with `marking`, and a Home main whose settings
// run both runtimes.
function enrolledCodexHome(t, marking = {}) {
  const f = fullHomeFixture(t);
  const clone = join(f.home, 'projects', 'example');
  mkdirSync(dirname(clone));
  renameSync(f.checkout, clone);
  const list = join(f.home, '.agents', 'home-projects.json');
  writeFileSync(list, JSON.stringify({ projects: [{
    name: 'example', path: clone, repository: 'example/workflow', repositoryId: 'R_example',
    board: { tracker: 'github', owner: 'example', project: 2 }, ...marking,
  }] }));
  writeFileSync(join(f.home, '.agents', 'factory-settings.json'), '{"version":1,"seats":{},"runtimes":["claude","codex"]}\n');
  f.git(f.home, 'add', '--', '.agents/factory-settings.json');
  f.git(f.home, ...COMMIT, '-m', 'home settings');
  f.git(f.home, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return { f, clone, list, homeMain: f.git(f.home, 'rev-parse', 'refs/remotes/origin/main').trim() };
}

test("home startup puts an enrolled coordinated Codex job at the Home's worktrees/<project>/job-<N>", async (t) => { // new behaviour
  for (const coordinated of [true, false]) await t.test(coordinated ? 'coordinated' : 'uncoordinated', (t) => {
    const { f, clone, homeMain } = enrolledCodexHome(t, { coordinated: true });
    const target = coordinated ? join(f.home, 'worktrees', 'example', 'job-23') : join(clone, '.claude', 'worktrees', 'job-23');
    const add = ['-c', 'core.hooksPath=' + join(target, '.git', 'hooks'), '-c', 'hook.reference-transaction.enabled=false',
      'worktree', 'add', '--no-checkout', '--no-track', '-b', 'job/23', '--', target, f.commit];
    const result = f.start('codex', { clone, target, add, homeMain,
      inputEnv: coordinated ? { FABRAIK_COORDINATED_JOB: '1', npm_config_ignore_scripts: 'true' } : { npm_config_ignore_scripts: 'true' } });
    assert.equal(result.status, 0, result.said);
    assert.equal(result.stderr, '', result.said);
    assert.ok(result.stdout.includes('home startup ready: ' + target + '\n'), result.said);
    assert.deepEqual(result.calls.filter(({ kind }) => kind === 'blocked'), [], result.said);
    assert.equal(f.git(target, 'symbolic-ref', 'HEAD').trim(), 'refs/heads/job/23', result.said);
  });
});

// existing behaviour: a clone whose entry keeps its repositoryId but is no longer marked coordinated stops a coordinated
// Codex start with that cause before the fetch. Oracle: the card #821 plan's caller table. Recurring cost: one disposable
// Home fixture and one launcher run, no network.
test('ANTI-REGRESSION: home startup stops at a clone whose recorded entry the Home refuses', (t) => {
  const { f, clone, list, homeMain } = enrolledCodexHome(t);
  const result = f.start('codex', { clone, homeMain, inputEnv: { FABRAIK_COORDINATED_JOB: '1', npm_config_ignore_scripts: 'true' } });
  assertHomeStop(result, /project "example" is not marked "coordinated": true/);
  assert.equal(result.stderr,
    `resume-start: stopped at the home startup preflight: ${list}: project "example" is not marked "coordinated": true\n`, result.said);
  assert.deepEqual(result.calls.filter(({ kind, command }) => kind === 'fetch' || kind === 'blocked' || command?.includes('fetch')), [], result.said);
});

test('ANTI-REGRESSION: home startup refuses an enrolled job whose environment leaves npm install scripts on, before creating its worktree, and starts one with them off', (t) => { // new behaviour
  const f = fullHomeFixture(t, { 'package.json': manifest('fixture-root') });
  const clone = join(f.home, 'projects', 'example');
  mkdirSync(dirname(clone));
  renameSync(f.checkout, clone);
  writeFileSync(join(f.home, '.agents', 'home-projects.json'), JSON.stringify({ projects: [{
    name: 'example', path: clone, repository: 'example/workflow', repositoryId: 'R_example',
    board: { tracker: 'github', owner: 'example', project: 2 }, coordinated: true,
  }] }));
  writeFileSync(join(f.home, '.agents', 'factory-settings.json'), '{"version":1,"seats":{},"runtimes":["claude","codex"]}\n');
  f.git(f.home, 'add', '--', '.agents/factory-settings.json');
  f.git(f.home, ...COMMIT, '-m', 'home settings');
  f.git(f.home, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const homeMain = f.git(f.home, 'rev-parse', 'refs/remotes/origin/main').trim();
  const target = join(f.home, 'worktrees', 'example', 'job-23');
  const add = ['-c', 'core.hooksPath=' + join(target, '.git', 'hooks'), '-c', 'hook.reference-transaction.enabled=false',
    'worktree', 'add', '--no-checkout', '--no-track', '-b', 'job/23', '--', target, f.commit];
  const start = (inputEnv) => f.start('codex', { clone, target, add, homeMain, inputEnv: { FABRAIK_COORDINATED_JOB: '1', ...inputEnv } });
  const message = "npm_config_ignore_scripts is not true in this job's environment, so npm could run the project's prepare script and set core.hooksPath in "
    + clone + `; add "env": {"npm_config_ignore_scripts": "true"} to the Home's .claude/settings.local.json (Claude Code), or land `
    + `shell_environment_policy.set = { npm_config_ignore_scripts = "true" } in the Home's .codex/config.toml through a Home pull request (Codex), then start a new session`;
  for (const [name, inputEnv] of [
    ['no key', {}],
    ['a later false spelling', { npm_config_ignore_scripts: 'true', 'npm_config_ignore-scripts': 'false' }],
    ['a key without the npm_config_ prefix', { 'npm-config-ignore-scripts': 'true' }],
  ]) {
    const result = start(inputEnv);
    assert.notEqual(result.status, 0, name + '\n' + result.said);
    assert.match(result.stderr, /stopped at [^\n]*job environment/, name + '\n' + result.said);
    assert.ok(result.stderr.includes(message), name + '\n' + result.said);
    assert.equal(existsSync(target), false, name + ': worktree exists\n' + result.said);
  }
  const ready = start({ npm_config_ignore_scripts: 'true' });
  assert.equal(ready.status, 0, ready.said);
  assert.equal(ready.stderr, '', ready.said);
  assert.ok(ready.stdout.includes('home startup ready: ' + target + '\n'), ready.said);
  assert.deepEqual(ready.calls.filter(({ kind }) => kind === 'blocked'), [], ready.said);
});

test('ANTI-REGRESSION: home startup refuses an enrolled job whose only package.json is in a subfolder, and starts it with install scripts off', (t) => { // new behaviour
  const f = fullHomeFixture(t, { 'frontend/package.json': manifest('fixture-frontend') });
  const clone = join(f.home, 'projects', 'example');
  mkdirSync(dirname(clone));
  renameSync(f.checkout, clone);
  writeFileSync(join(f.home, '.agents', 'home-projects.json'), JSON.stringify({ projects: [{
    name: 'example', path: clone, repository: 'example/workflow', repositoryId: 'R_example',
    board: { tracker: 'github', owner: 'example', project: 2 }, coordinated: true,
  }] }));
  writeFileSync(join(f.home, '.agents', 'factory-settings.json'), '{"version":1,"seats":{},"runtimes":["claude","codex"]}\n');
  f.git(f.home, 'add', '--', '.agents/factory-settings.json');
  f.git(f.home, ...COMMIT, '-m', 'home settings');
  f.git(f.home, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const homeMain = f.git(f.home, 'rev-parse', 'refs/remotes/origin/main').trim();
  const target = join(f.home, 'worktrees', 'example', 'job-23');
  const add = ['-c', 'core.hooksPath=' + join(target, '.git', 'hooks'), '-c', 'hook.reference-transaction.enabled=false',
    'worktree', 'add', '--no-checkout', '--no-track', '-b', 'job/23', '--', target, f.commit];
  const start = (inputEnv) => f.start('codex', { clone, target, add, homeMain, inputEnv: { FABRAIK_COORDINATED_JOB: '1', ...inputEnv } });
  const message = "npm_config_ignore_scripts is not true in this job's environment, so npm could run the project's prepare script and set core.hooksPath in "
    + clone + `; add "env": {"npm_config_ignore_scripts": "true"} to the Home's .claude/settings.local.json (Claude Code), or land `
    + `shell_environment_policy.set = { npm_config_ignore_scripts = "true" } in the Home's .codex/config.toml through a Home pull request (Codex), then start a new session`;
  const refused = start({});
  assert.notEqual(refused.status, 0, refused.said);
  assert.match(refused.stderr, /stopped at [^\n]*job environment/, refused.said);
  assert.ok(refused.stderr.includes(message), refused.said);
  assert.equal(existsSync(target), false, 'worktree exists\n' + refused.said);
  const ready = start({ npm_config_ignore_scripts: 'true' });
  assert.equal(ready.status, 0, ready.said);
  assert.equal(ready.stderr, '', ready.said);
  assert.ok(ready.stdout.includes('home startup ready: ' + target + '\n'), ready.said);
  assert.deepEqual(ready.calls.filter(({ kind }) => kind === 'blocked'), [], ready.said);
});

test('ANTI-REGRESSION: home startup starts an enrolled job that needs no setting or carries it as npm reads it: no package.json, the uppercase prefix, and an empty value beside true', (t) => { // existing behaviour
  for (const { name, files, options, inputEnv } of [
    { name: 'no package.json and no key', files: {}, options: { npmLookup: false }, inputEnv: {} },
    { name: 'the uppercase prefix', files: { 'package.json': manifest('fixture-root') }, options: {}, inputEnv: { NPM_CONFIG_IGNORE_SCRIPTS: 'true' } },
    { name: 'an empty value beside true', files: { 'package.json': manifest('fixture-root') }, options: {},
      inputEnv: { npm_config_ignore_scripts: 'true', 'npm_config_ignore-scripts': '' } },
  ]) {
    const f = fullHomeFixture(t, files, options);
    const clone = join(f.home, 'projects', 'example');
    mkdirSync(dirname(clone));
    renameSync(f.checkout, clone);
    writeFileSync(join(f.home, '.agents', 'home-projects.json'), JSON.stringify({ projects: [{
      name: 'example', path: clone, repository: 'example/workflow', repositoryId: 'R_example',
      board: { tracker: 'github', owner: 'example', project: 2 }, coordinated: true,
    }] }));
    writeFileSync(join(f.home, '.agents', 'factory-settings.json'), '{"version":1,"seats":{},"runtimes":["claude","codex"]}\n');
    f.git(f.home, 'add', '--', '.agents/factory-settings.json');
    f.git(f.home, ...COMMIT, '-m', 'home settings');
    f.git(f.home, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    const homeMain = f.git(f.home, 'rev-parse', 'refs/remotes/origin/main').trim();
    const target = join(f.home, 'worktrees', 'example', 'job-23');
    const add = ['-c', 'core.hooksPath=' + join(target, '.git', 'hooks'), '-c', 'hook.reference-transaction.enabled=false',
      'worktree', 'add', '--no-checkout', '--no-track', '-b', 'job/23', '--', target, f.commit];
    const result = f.start('codex', { clone, target, add, homeMain, inputEnv: { FABRAIK_COORDINATED_JOB: '1', ...inputEnv } });
    assert.equal(result.status, 0, name + '\n' + result.said);
    assert.equal(result.stderr, '', name + '\n' + result.said);
    assert.ok(result.stdout.includes('home startup ready: ' + target + '\n'), name + '\n' + result.said);
    assert.deepEqual(result.calls.filter(({ kind }) => kind === 'blocked'), [], name + '\n' + result.said);
  }
});

test('home startup keeps Git environment discovery diagnostics private', (t) => { // new behaviour
  const f = fullHomeFixture(t);
  const stderrMarker = 'fixture private Git environment stderr';
  const stdoutMarker = 'fixture private Git environment stdout';
  const result = f.start('codex', { preflightOnly: true, gitReply: {
    folder: f.home, args: ['rev-parse', '--local-env-vars'], status: 128,
    stderr: stderrMarker + '\n', stdout: stdoutMarker + '\n',
  } });
  assertHomeStop(result, /^resume-start: stopped at the home startup preflight: [^\r\n]*\brepository-scoped variables\b[^\r\n]*$/m);
  assert.ok(!result.stderr.includes(stderrMarker), 'Git environment discovery leaked stderr: ' + result.stderr);
  assert.ok(!result.stderr.includes(stdoutMarker), 'Git environment discovery leaked stdout: ' + result.stderr);
});

test('home startup refuses unsafe worktrees before checkout', (t) => { // new behaviour
  const withInclude = fullHomeFixture(t);
  const include = join(withInclude.root, 'post-add.cfg');
  writeFileSync(include, '[core]\n\thooksPath = ' + join(withInclude.root, 'empty-hooks').replaceAll('\\', '/') + '\n');
  const admin = join(withInclude.checkout, '.git', 'worktrees', 'job-' + HOME_CARD).replaceAll('\\', '/');
  withInclude.readClone('config', 'includeIf.gitdir:' + admin + '.path', include);
  /** @param {{args: string[], stdout: string, status: number}} [gitReply] */
  const afterAdd = (f, diagnostic, gitReply) => {
    const target = f.targetFor('claude');
    const result = f.start('claude', { allowRestore: false, allowInstall: false,
      gitReply: gitReply && { folder: target, ...gitReply } });
    assertHomeStop(result, diagnostic);
    assert.ok(result.stderr.includes(target), result.said);
    assert.deepEqual(readdirSync(target), ['.git'], result.said);
    assert.equal(f.git(target, 'ls-files', '--stage', '-z'), '', result.said);
    assert.ok(!result.calls.some(({ command, kind }) => command?.[0] === 'restore'
      || ['probe', 'install', 'blocked'].includes(kind)), result.said);
  };
  afterAdd(withInclude, /stopped at [^\n]+: [^\n]*core\.hooksPath/i);
  afterAdd(fullHomeFixture(t, {}, { gitlink: true }), /stopped at [^\n]+: [^\n]*(?:gitlink|submodule)/i);
  afterAdd(fullHomeFixture(t, { '.gitmodules/readme': 'fixture data\n' }), /stopped at [^\n]+: [^\n]*\.gitmodules/i);
  const tree = ['ls-tree', '-r', '-z', 'HEAD'];
  /** @type {[string[], string | ((f: ReturnType<typeof fullHomeFixture>) => string), number, RegExp][]} */
  const reads = [
    [tree, '', 128, /stopped at [^\n]+(?:tree|ls-tree)/i],
    [tree, '100644 blob ' + TARGET + '\tfixture.txt', 0, /stopped at [^\n]+(?:tree|ls-tree)/i],
    [['rev-parse', '--path-format=absolute', '--show-toplevel'], (f) => f.home + '\n', 0, /stopped at [^\n]+(?:top level|identity|worktree)/i],
    [['rev-parse', '--path-format=absolute', '--git-common-dir'], (f) => join(f.home, '.git') + '\n', 0, /stopped at [^\n]+(?:common|identity|worktree)/i],
    [['symbolic-ref', '--quiet', 'HEAD'], 'refs/heads/job/99\n', 0, /stopped at [^\n]+(?:branch|identity|worktree)/i],
    [['rev-parse', '--verify', 'HEAD^{commit}'], (f) => f.cloneHead + '\n', 0, /stopped at [^\n]+(?:commit|identity|worktree)/i],
  ];
  for (const [args, stdout, status, diagnostic] of reads) {
    const f = fullHomeFixture(t);
    afterAdd(f, diagnostic, { args, status, stdout: typeof stdout === 'function' ? stdout(f) : stdout });
  }

  const redirected = fullHomeFixture(t);
  const outside = join(redirected.root, 'redirected-worktrees');
  mkdirSync(outside);
  symlinkSync(outside, join(redirected.home, 'worktrees'), process.platform === 'win32' ? 'junction' : 'dir');
  const existing = fullHomeFixture(t);
  const destination = existing.targetFor('claude');
  mkdirSync(destination, { recursive: true });
  writeFileSync(join(destination, 'sentinel.txt'), 'already here\n');
  const branch = fullHomeFixture(t);
  branch.readClone('branch', 'job/' + HOME_CARD);
  const fetch = fullHomeFixture(t);
  const fetchStdoutMarker = 'fixture private fetch stdout';
  const fetchStderrMarker = 'fixture private fetch stderr';
  const restore = fullHomeFixture(t);
  const restoreArgs = ['restore', '--source=' + restore.commit, '--staged', '--worktree',
    '--ignore-skip-worktree-bits', '--no-recurse-submodules', '--', '.'];
  /** @type {[ReturnType<typeof fullHomeFixture>, RegExp, NonNullable<Parameters<ReturnType<typeof fullHomeFixture>['start']>[1]>, string[]][]} */
  const stops = [
    [redirected, /stopped at [^\n]+(?:parent|destination|worktree)/i, { allowAdd: false }, []],
    [existing, /stopped at [^\n]+(?:destination|worktree)[^\n]*(?:exists|existing)/i, { allowAdd: false }, []],
    [branch, /stopped at [^\n]+(?:add|branch)/i, {}, ['fetch', 'add']],
    [fetch, /^resume-start: stopped at Git fetch of main:/m, { allowAdd: false,
      gitReply: { folder: fetch.checkout, args: FETCH_HOME, status: 128,
        stdout: fetchStdoutMarker + '\n', stderr: fetchStderrMarker + '\n' } }, ['fetch']],
    [restore, /^resume-start: stopped at worktree restore:/m, { gitReply: { folder: restore.targetFor('claude'),
      args: restoreArgs, status: 128 } }, ['fetch', 'add', 'restore']],
  ];
  for (const [f, diagnostic, options, reached] of stops) {
    const result = f.start('claude', { allowRestore: false, allowInstall: false, ...options });
    assertHomeStop(result, diagnostic);
    assert.deepEqual(result.calls.flatMap(({ command }) =>
      ['fetch', 'add', 'restore'].filter((stage) => command?.includes(stage))), reached, result.said);
    assert.ok(!result.calls.some(({ kind }) => ['probe', 'install', 'blocked'].includes(kind)), result.said);
    if (f === fetch) {
      const transcript = result.stdout + result.stderr;
      for (const marker of [fetchStdoutMarker, fetchStderrMarker]) {
        assert.ok(!transcript.includes(marker), 'Git fetch of main leaked ' + marker + ':\n' + transcript);
      }
      assert.match(result.stderr, /^resume-start: stopped at Git fetch of main:[^\n]*\bchild exited 128\b[^\n]*$/m, result.said);
    }
    if (f === restore) {
      assert.ok(result.stderr.includes(result.target), result.said);
      assert.deepEqual(readdirSync(result.target), ['.git'], result.said);
    }
  }
  assert.deepEqual(readdirSync(outside), []);
  assert.equal(readFileSync(join(destination, 'sentinel.txt'), 'utf8'), 'already here\n');
  assert.equal(branch.readClone('rev-parse', HOME_BRANCH), branch.cloneHead);
});

const EXPLICIT_PLACEMENT = 'node_modules/fixture-explicit';
const NATIVE_PLACEMENT = 'node_modules/fixture-native';
const WORKSPACE_PLACEMENT = 'node_modules/fixture-workspace';
const PASSIVE_SCRIPT = 'fixture script text';

function reportFixture(t) {
  const files = {
    'package.json': manifest('fixture-root', { workspaces: ['packages/workspace'],
      optionalDependencies: { 'fixture-omitted': '1.0.0', 'fixture-source': 'file:../unused-fixture-source' } }),
    'packages/workspace/package.json': manifest('fixture-workspace', { scripts: { prepare: PASSIVE_SCRIPT } }),
  };
  const f = fullHomeFixture(t, files);
  const target = f.targetFor('codex');
  /** @type {[string, string | {link: string}][]} */
  const installed = [
    [EXPLICIT_PLACEMENT + '/package.json', manifest('fixture-explicit',
      { scripts: { preinstall: PASSIVE_SCRIPT, install: PASSIVE_SCRIPT, postinstall: PASSIVE_SCRIPT } })],
    [NATIVE_PLACEMENT + '/package.json', manifest('fixture-native', { scripts: { install: '' } })],
    [NATIVE_PLACEMENT + '/binding.gyp', '{}\n'],
    ['node_modules/fixture-disabled/package.json', manifest('fixture-disabled', { gypfile: false })],
    ['node_modules/fixture-disabled/binding.gyp', '{}\n'],
    [WORKSPACE_PLACEMENT, { link: join(target, 'packages', 'workspace') }],
  ];
  return { ...f, installed };
}

function assertSkippedRows(result) {
  /** @type {[string, string[]][]} */
  const expected = [
    [EXPLICIT_PLACEMENT, ['preinstall', 'install', 'postinstall']],
    [NATIVE_PLACEMENT, ['install']],
    [WORKSPACE_PLACEMENT, ['prepare']],
  ];
  const rows = result.stdout.split('\n').filter((line) => line.includes('rebuild need unknown'));
  assert.equal(rows.length, expected.length, result.said);
  for (const [index, [placement, events]] of expected.entries()) {
    assert.equal(rows[index], JSON.stringify(placement) + ' ' + JSON.stringify(basename(placement) + '@1.0.0') + ': ' + events.join(', ') + ' (rebuild need unknown)', result.said);
  }
  assert.doesNotMatch(result.stdout, /fixture-disabled|fixture-omitted|fixture script text|file:\.\./, result.said);
}

test('home startup reports skipped scripts and retains failed installs', (t) => { // new behaviour
  const f = reportFixture(t);
  const target = f.targetFor('codex');
  const platform = process.platform;
  const path = ['.', target, f.cleanEnv.PATH].join(delimiter);
  const inputEnv = Object.fromEntries(NODE_OVERRIDES.map((key) =>
    [platform === 'win32' ? key.toLowerCase() : key, key === 'NODE_OPTIONS' ? '--no-warnings' : 'passive-relative-node-setting']));
  Object.assign(inputEnv, { PATH: path, GIT_INDEX_FILE: join(f.root, 'decoy-index'),
    NPM_CONFIG_USAGE: 'true', NPM_CONFIG_IGNORE_SCRIPTS: 'false', NPM_CONFIG_DRY_RUN: 'true',
    NPM_CONFIG_PACKAGE_LOCK_ONLY: 'true', NPM_CONFIG_GLOBAL: 'true', NPM_CONFIG_LOCATION: 'global',
    NPM_CONFIG_SCRIPT_SHELL: 'passive-shell', NPM_CONFIG_GIT: 'passive-git', NPM_CONFIG_TIMING: 'true',
    NPM_CONFIG_LOGS_MAX: '20', NPM_CONFIG_CACHE: join(f.root, 'decoy-cache'), NPM_CONFIG_LOGS_DIR: join(f.root, 'decoy-logs') });
  const result = f.start('codex', { installed: f.installed, inputEnv });
  assertReady(result, f.commit);
  const installCalls = result.calls.filter(({ kind }) => kind === 'install');
  const probes = result.calls.filter(({ kind }) => kind === 'probe');
  assert.equal(installCalls.length, 1, result.said);
  assert.equal(probes.length, 1, result.said);
  const [install] = installCalls;
  const [probe] = probes;
  assert.deepEqual(install.args, [f.cli, ...f.npm], result.said);
  assert.equal(install.file, f.node, result.said);
  assert.equal(install.cwd, target, result.said);
  assert.equal(JSON.parse(readFileSync(join(target, 'package.json'), 'utf8')).optionalDependencies['fixture-source'],
    'file:../unused-fixture-source', result.said);
  assert.equal(probe.cwd, target, result.said);
  assert.deepEqual(probe.env, install.env, result.said);
  assert.ok(result.calls.indexOf(probe) < result.calls.indexOf(install), result.said);
  assert.deepEqual(Object.keys(install.env).filter((key) => [...NODE_OVERRIDES, 'GIT_INDEX_FILE'].includes(key.toUpperCase())),
    [], result.said);
  for (const [name, value] of Object.entries({ ...NPM_SETTINGS, script_shell: f.shell, offline: 'true' })) {
    const key = 'npm_config_' + name;
    assert.deepEqual(Object.keys(install.env).filter((candidate) => candidate.toLowerCase() === key), [key], result.said);
    assert.equal(install.env[key], value, result.said);
  }
  const entries = install.env.PATH.split(delimiter);
  assert.ok(entries.every((entry) => isAbsolute(entry) && !entry.startsWith(target)), result.said);
  if (platform === 'win32') {
    const resolvers = result.calls.filter(({ kind }) => kind === 'resolver');
    assert.equal(resolvers.length, 1, result.said);
    assert.equal(resolvers[0].cwd, f.home, result.said);
    assert.equal(resolvers[0].file, f.node, result.said);
    assert.ok(!Object.keys(resolvers[0].env).some((key) => NODE_OVERRIDES.includes(key.toUpperCase())), result.said);
    assert.equal(install.env.NoDefaultCurrentDirectoryInExePath, '1', result.said);
  }
  const { npm_config_cache: cache, npm_config_logs_dir: logs } = install.env;
  assert.notEqual(cache, logs, result.said);
  for (const [name, folder] of [['cache', cache], ['logs_dir', logs]]) {
    const key = 'npm_config_' + name;
    assert.deepEqual(Object.keys(install.env).filter((candidate) => candidate.toLowerCase() === key), [key], result.said);
    assert.ok(isAbsolute(folder) && relative(f.home, folder).split(sep)[0] !== '..', result.said);
    assert.equal(existsSync(folder), false, result.said);
  }
  assertSkippedRows(result);

  /** @type {[string, string, RegExp][]} */
  const incompleteCases = [
    ['node_modules/fixture-corrupt/package.json', '{', /fixture-corrupt/i],
    [EXPLICIT_PLACEMENT + '/node_modules/@unreadable', 'fixture scoped read error', /@unreadable|directory read/i],
    ['node_modules/fixture-source/package.json', manifest('fixture-source', { scripts: { prepare: PASSIVE_SCRIPT } }), /source packaging unverified/i],
    ['node_modules/fixture-outside', 'outside', /fixture-outside|outside/i],
    ['node_modules/fixture-alias', 'store', /linked.store|\.store/i],
  ];
  for (const [placement, contents, gap] of incompleteCases) {
    const fixture = reportFixture(t);
    const target = fixture.targetFor('codex');
    const installed = [...fixture.installed];
    if (contents === 'outside' || contents === 'store') {
      const link = contents === 'outside' ? join(fixture.root, 'outside-package')
        : join(target, 'node_modules', '.store', 'fixture-store', 'node_modules', 'fixture-store');
      if (contents === 'outside') {
        mkdirSync(link);
        writeFileSync(join(link, 'package.json'), manifest('fixture-outside', { scripts: { prepare: PASSIVE_SCRIPT } }));
      } else installed.push([relative(target, join(link, 'package.json')), manifest('fixture-store', { scripts: { prepare: PASSIVE_SCRIPT } })]);
      installed.push([placement, { link }]);
    } else installed.push([placement, contents]);
    const incomplete = fixture.start('codex', { installed });
    assertReady(incomplete, fixture.commit, 6);
    const report = incomplete.stdout + incomplete.stderr;
    assert.match(report, /Skipped build metadata incomplete/, incomplete.said);
    assert.match(report, gap, incomplete.said);
    assert.doesNotMatch(incomplete.stdout, /Skipped build steps: 0/, incomplete.said);
    assertSkippedRows(incomplete);
  }

  for (const projectReply of [(f) => f.checkout + '\n', (f) => f.targetFor('codex')]) {
    const fixture = reportFixture(t);
    const stopped = fixture.start('codex', { projectReply: projectReply(fixture) });
    assertHomeStop(stopped, /^resume-start: stopped at npm project location: npm did not confirm the restored worktree as its project root$/m);
    assert.ok(stopped.stderr.includes(stopped.target), stopped.said);
    assert.equal(stopped.calls.filter(({ kind }) => kind === 'probe').length, 1, stopped.said);
    assert.ok(!stopped.calls.some(({ kind }) => ['install', 'blocked'].includes(kind)), stopped.said);
  }

  for (const failure of ['exit', 'signal', 'spawn']) {
    const fixture = reportFixture(t);
    const signal = { exit: /17/, signal: /SIGTERM/, spawn: /spawn/i }[failure];
    const stopped = fixture.start('codex', { failure });
    assertHomeStop(stopped, /^resume-start: stopped at npm ci:/m);
    assert.match(stopped.stderr, signal, stopped.said);
    assert.ok(stopped.stderr.includes(stopped.target), stopped.said);
    assert.doesNotMatch(stopped.stderr, /Skipped build|home startup ready|private-body|fixture\.invalid/, stopped.said);
    assert.equal(stopped.calls.at(-1)?.kind, 'install', stopped.said);
    assert.ok(existsSync(join(stopped.target, 'package.json')), stopped.said);
    const installs = stopped.calls.filter(({ kind }) => kind === 'install');
    assert.equal(installs.length, 1, stopped.said);
    for (const variable of ['npm_config_cache', 'npm_config_logs_dir']) {
      assert.ok(isAbsolute(installs[0].env[variable]), stopped.said);
      assert.equal(existsSync(installs[0].env[variable]), false, stopped.said);
    }
    const again = fixture.start('codex', { allowAdd: false, allowInstall: false });
    assertHomeStop(again, /stopped at [^\n]+(?:destination|worktree)[^\n]*(?:exists|existing)/i);
    assert.ok(!again.calls.some(({ kind }) => ['install', 'blocked'].includes(kind)), again.said);
  }
});

test('ANTI-REGRESSION: home startup without package.json is ready, needs no npm, and leaves the ancestor sentinel untouched', (t) => { // new behaviour
  const f = fullHomeFixture(t, {}, { npmLookup: false });
  // npm run in the worktree would take this ancestor's package.json as its project root.
  writeFileSync(join(f.home, 'package.json'), manifest('ancestor-sentinel'));
  const sentinel = join(f.home, 'node_modules', 'sentinel.txt');
  mkdirSync(dirname(sentinel));
  writeFileSync(sentinel, 'preserved ancestor bytes\n');
  const gitOnly = join(f.root, 'git-only');
  mkdirSync(gitOnly);
  try {
    symlinkSync(f.gitPath, join(gitOnly, basename(f.gitPath)), 'file');
  } catch (error) {
    const { code } = /** @type {NodeJS.ErrnoException} */ (error);
    if (process.platform !== 'win32' || code !== 'EPERM') throw error;
    t.skip(`this account cannot create a file symlink (${code})`);
    return;
  }
  const result = f.start('claude', { allowInstall: false, inputEnv: { PATH: gitOnly } });
  assertReady(result, f.commit);
  assert.match(result.stdout, /^npm ci skipped: no package\.json$/m, result.said);
  assert.ok(!result.calls.some(({ kind }) => ['probe', 'install', 'resolver'].includes(kind)), result.said);
  assert.equal(readFileSync(sentinel, 'utf8'), 'preserved ancestor bytes\n');
});

test('resume-start as a process: a clean main checkout at the fetched commit exits 0 and saves the document', (t) => {
  const f = fixture(t);
  const head = f.git(f.checkout, 'rev-parse', 'HEAD').trim();
  const { result, calls } = f.run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.ok(result.stdout.includes(`fetched commit: ${head}\n`), result.stdout);
  assert.ok(result.stdout.includes(DOCUMENT), result.stdout);
  assert.equal(readFileSync(join(f.scratch, 'board-intake.txt'), 'utf8'), DOCUMENT);
  assert.equal(readFileSync(join(f.scratch, 'intake', '7.txt'), 'utf8'), 'card seven\n');
  assert.ok(result.stdout.includes('cleanup sweep: 0 job(s): 0 open, 0 merged-pr, 0 direct, 0 nothing-own, 0 unmerged, 0 unknown; 0 outer folder(s)\n'), result.stdout);
  assert.ok(calls.some((call) => JSON.stringify(call) === JSON.stringify(OPEN_PULL_REQUEST_READ)), JSON.stringify(calls));
  assert.equal(f.git(f.checkout, 'rev-parse', 'HEAD').trim(), head);
  assert.equal(f.git(f.checkout, 'status', '--porcelain'), '');
});

test('resume-start as a process: the start output carries the sweep summary, and a leftover job branch makes the start incomplete with its held line', (t) => { // new behaviour
  const f = fixture(t);
  f.git(f.checkout, 'branch', 'job/55');
  const { result } = f.run();
  assert.equal(result.status, RESUME_START_EXIT.cleanupIncomplete, result.stdout + result.stderr);
  // The fixture's origin names no GitHub repository, so the leftover job classes unknown and is held.
  assert.ok(result.stdout.includes('cleanup sweep: 1 job(s): 0 open, 0 merged-pr, 0 direct, 0 nothing-own, 0 unmerged, 1 unknown; 0 outer folder(s)\n'), result.stdout);
  assert.ok(result.stdout.includes('sweep #55 unknown: held: job/55'), result.stdout);
  assert.ok(result.stdout.includes('cleanup sweep: incomplete, 1 finished job(s) left'), result.stdout);
  assert.ok(f.git(f.checkout, 'branch', '--list', 'job/55').includes('job/55'));
  assert.ok(result.stdout.includes(DOCUMENT), result.stdout);
  assert.equal(readFileSync(join(f.scratch, 'board-intake.txt'), 'utf8'), DOCUMENT);
});

// The home loop over coordinated projects lives in sweepJobs, so a home start makes one sweep call and the result
// carries each project's line: the first project failed and the second was still swept.
test('resume-start: a home sweeps itself and each coordinated project, and a project whose sweep fails is reported incomplete while the next is still swept', async () => { // new behaviour
  const lines = [
    'sweep project alpha: not swept: its clone could not be read',
    'sweep #8 merged-pr: removed: job/8',
    'cleanup sweep: 1 job(s): 0 open, 1 merged-pr, 0 direct, 0 nothing-own, 0 unmerged, 0 unknown; 0 outer folder(s)',
    'cleanup sweep: incomplete, 0 finished job(s) left, 1 project(s) not swept',
  ];
  const result = await run({ sweep: async () => ({ lines, exitCode: 4 }) });
  assert.equal(result.sweepCalls.length, 1, result.events.join(', '));
  assert.equal(result.status, RESUME_START_EXIT.cleanupIncomplete, result.stderr);
  for (const line of lines) assert.ok(result.stdout.includes(`${line}\n`), result.stdout);
  assertDocumentKept(result);
  // A complete sweep leaves the start complete.
  const complete = await run({ sweep: async () => ({ lines: ['cleanup sweep: complete, 0 finished jobs left'], exitCode: 0 }) });
  assert.equal(complete.status, 0, complete.stderr);
  assert.ok(complete.stdout.includes('cleanup sweep: complete, 0 finished jobs left\n'), complete.stdout);
});

test('resume-start as a process: a main checkout behind the fetched commit exits 14 and writes nothing', (t) => {
  const f = fixture(t);
  const head = f.git(f.checkout, 'rev-parse', 'HEAD').trim();
  const other = join(f.root, 'other');
  f.git(f.root, 'clone', '-q', f.origin, other);
  f.git(other, ...COMMIT, '-m', 'second');
  f.git(other, 'push', '-q', 'origin', 'main');
  const ahead = f.git(other, 'rev-parse', 'HEAD').trim();
  const { result, calls } = f.run();
  assert.equal(result.status, 14, result.stdout + result.stderr);
  assert.ok(result.stderr.includes(head) && result.stderr.includes(ahead), result.stderr);
  assert.equal(result.stdout, '');
  assert.equal(existsSync(f.scratch), false);
  assert.deepEqual(calls, []);
  assert.equal(f.git(f.checkout, 'rev-parse', 'HEAD').trim(), head);
  assert.equal(f.git(f.checkout, 'status', '--porcelain'), '');
});

const hash = (text) => createHash('sha256').update(text).digest('hex');
const bytesOrNull = (path) => existsSync(path) ? readFileSync(path, 'utf8') : null;

function physicalIdentity(path) {
  const canonical = realpathSync.native(path);
  const { dev, ino, birthtimeNs } = statSync(canonical, { bigint: true });
  return { path: canonical, dev: String(dev), ino: String(ino), birthtimeNs: birthtimeNs > 0n ? String(birthtimeNs) : null };
}

// Three disposable repositories exercise the installed entry point; only the command-boundary reads are faked.
function liveStartupFixture(t, herdr, optional) {
  const f = fixture(t, true);
  const card = 23;
  const branch = `job/${card}`;
  const slug = 'example/workflow';
  const remote = `https://github.com/${slug}.git`;
  const git = (...args) => f.git(f.checkout, ...args).trim();
  const parser = '.agents/upstream/squirrelchat-smol-toml/dist/index.cjs';
  const optionalModule = join(f.scripts, 'lib', 'herdr-cleanup.mjs');
  if (!optional) rmSync(optionalModule);
  mkdirSync(dirname(join(f.checkout, parser)), { recursive: true });
  copyFileSync(join(HERE, '..', '..', parser), join(f.checkout, parser));
  writeFileSync(join(f.checkout, '.agents', 'factory-settings.json'), JSON.stringify({ version: 1, herdr }));
  writeFileSync(join(f.checkout, '.gitignore'), '/.claude/worktrees/\n/scratch.txt\n');
  git('add', '--', '.');
  git(...COMMIT, '-m', 'installed startup and fetched settings');
  git('push', '-q', 'origin', 'main');
  git('remote', 'set-url', 'origin', remote);
  git('update-ref', '-d', 'refs/remotes/origin/main');
  const main = git('rev-parse', 'HEAD');
  const job = join(f.checkout, '.claude', 'worktrees', `job-${card}`);
  git('worktree', 'add', '-q', '-b', branch, job, main);
  const jobScratch = join(job, 'scratch.txt');
  writeFileSync(jobScratch, 'job scratch\n');
  const admin = f.git(job, 'rev-parse', '--absolute-git-dir').trim();
  const head = f.git(job, 'rev-parse', 'HEAD').trim();
  const tipRead = () => git('for-each-ref', '--format=%(objectname)', `refs/heads/${branch}`);
  const tip = tipRead();
  const targets = () => ({
    worktree: existsSync(job),
    registration: git('worktree', 'list', '--porcelain').split('\n\n').find((entry) => entry.startsWith(`worktree ${job}\n`)) ?? null,
    tip: tipRead(),
    scratch: bytesOrNull(jobScratch),
  });
  const original = targets();
  assert.deepEqual(original, { worktree: true, registration: `worktree ${job}\nHEAD ${head}\nbranch refs/heads/${branch}`, tip: main, scratch: 'job scratch\n' });
  assert.equal(head, main);
  assert.equal(git('status', '--porcelain'), '');
  assert.equal(git('remote', 'get-url', 'origin'), remote);
  assert.equal(existsSync(optionalModule), optional);

  const terminalAddress = 't23';
  const terminalCreatedMs = 1795090122648;
  const parentAddress = 't1';
  const sessionId = '11111111-1111-4111-8111-111111111111';
  const runStart = '2026-11-19T12:00:00Z';
  const root = f.checkout;
  const generation = hash(JSON.stringify([terminalAddress, terminalCreatedMs, parentAddress, root]));
  const state = join(f.state, 'fabraik-lead', 'cleanup', hash(root));
  mkdirSync(state, { recursive: true, mode: 0o700 });
  const witnessPath = join(state, `witness-${generation}.json`);
  const checkpointPath = join(state, `card-${card}.json`);
  const witness = JSON.stringify({
    version: 1, root, origin: slug, card, terminalAddress, terminalCreatedMs, parentAddress, launchFolder: root,
    runStart, runtime: 'claude', sessionId, worktree: physicalIdentity(job), gitAdmin: physicalIdentity(admin),
  }) + '\n';
  writeFileSync(witnessPath, witness, { mode: 0o600 });

  const space = 'spworkflow';
  const tab = 'tbjob23';
  const sessionArgv = ['claude', '--permission-mode', 'auto', '--session-id', sessionId, '--', 'Work on card 23'];
  const lead = { address: parentAddress, cwd: root, created_ms: terminalCreatedMs - 1000, state: 'live', keep: true, pid: 20001,
    argv: ['/usr/bin/env', 'FABRAIK_COORDINATED_COORDINATOR=1', 'claude'],
    foreground: { name: 'claude', pid: 20001, cwd: root }, status: { app: 'claude-code', state: 'working' } };
  const labels = { 'herdr.space': space, 'herdr.tab': tab, 'fabraik.role': 'job', 'fabraik.space': space, 'fabraik.card': String(card),
    'fabraik.session': sessionId, 'fabraik.runstart': runStart, 'fabraik.model': 'sonnet', 'fabraik.effort': 'high',
    'fabraik.workflow': main };
  const name = 'workflow-job-23';
  const terminal = { address: terminalAddress, name, agent: 'claude', cwd: root, parent: parentAddress, state: 'live',
    keep: true, created_ms: terminalCreatedMs, pid: 20023, labels,
    argv: ['/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${runStart}`, `PRE_APPROVED_RUN_CARD=${card}`, 'FABRAIK_COORDINATED_JOB=1',
      `FABRAIK_WORKFLOW_ROOT=${join(f.state, 'pins', main)}`, 'ANTHROPIC_MODEL=sonnet', 'CLAUDE_CODE_EFFORT_LEVEL=high', ...sessionArgv],
    foreground: { name: 'claude', pid: 20023, cwd: job, argv: sessionArgv }, status: { app: 'claude-code', state: 'done' } };
  const listed = { address: terminalAddress, name, agent: 'claude', cwd: root, parent: parentAddress, state: 'live', turn: 1 };
  const listing = { spaces: [{ id: space, name: 'workflow', folder: root, machine: null, tabs: [
    { id: 'tblead', name: 'Coordinator', terminals: [{ terminal: parentAddress, pane: 'p-lead' }] },
    { id: tab, name: 'job 23', terminals: [{ terminal: terminalAddress, pane: 'p-job23' }] },
  ] }] };
  const bin = join(f.root, 'bin');
  const trace = join(f.root, 'commands.jsonl');
  mkdirSync(bin);
  const fake = (name, source) => writeFileSync(join(bin, name), `#!${process.execPath}\n${source}\n`, { mode: 0o755 });
  const record = (tool) => `const fs = require('node:fs');\nconst args = process.argv.slice(2);\n`
    + `const record = (facts) => fs.appendFileSync(${JSON.stringify(trace)}, JSON.stringify({ tool: ${JSON.stringify(tool)}, args, ...facts }) + '\\n');\n`;
  const realGit = execFileSync('/bin/sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  // The shim snapshots raw bytes before forwarding the first mutating command to Git.
  fake('git', record('git') + `
const command = args[0] === '-C' ? args.slice(2) : args;
const [verb, action] = command;
const mutation = (verb === 'worktree' && action === 'remove') || (verb === 'branch' && ['-D', '-d'].includes(action)) || verb === 'update-ref';
const read = (path) => fs.existsSync(path) ? fs.readFileSync(path, 'utf8') : null;
record(mutation ? {
  checkpoints: fs.readdirSync(${JSON.stringify(state)}).filter((name) => name.startsWith('card-')).sort(),
  checkpoint: read(${JSON.stringify(checkpointPath)}), witness: read(${JSON.stringify(witnessPath)}),
} : {});
const fetch = JSON.stringify(args) === ${JSON.stringify(JSON.stringify(['fetch', '--no-prune', 'origin', 'main']))};
const override = ${JSON.stringify(['-c', `url.${f.origin}.insteadOf=${remote}`])};
const child = require('node:child_process').spawnSync(${JSON.stringify(realGit)}, fetch ? [...override, ...args] : args, { stdio: 'inherit' });
process.exit(child.status ?? 1);
`);
  fake('gh', FAKE_GH);
  fake('cat', "if (process.argv.slice(2).join(' ') !== '/proc/self/mountinfo') process.exit(1);\nconst read = require('node:child_process').spawnSync('/bin/cat', ['/proc/self/mountinfo'], { stdio: 'inherit' });\nprocess.exit(read.status ?? 1);");
  fake('hc', record('hc') + `
record({});
const details = ${JSON.stringify({ [terminalAddress]: terminal, [parentAddress]: lead })};
if (args[0] === 'ls' && args.includes('--json')) {
  const labels = ${JSON.stringify(labels)};
  const matches = args.every((arg, i) => args[i - 1] !== '--label' || Object.entries(labels).some(([key, value]) => key + '=' + value === arg));
  process.stdout.write(JSON.stringify({ hidden_finished: 0, machines: [], terminals: matches ? [${JSON.stringify(listed)}] : [] }));
} else if (args[0] === 'get' && args[2] === '--json' && args.length === 3 && Object.hasOwn(details, args[1])) {
  process.stdout.write(JSON.stringify(details[args[1]]));
} else process.exit(1);
`);
  fake('herdr-app', record('herdr-app') + `
record({});
if (args.length !== 1 || args[0] !== 'ls') process.exit(1);
process.stdout.write(${JSON.stringify(JSON.stringify(listing))});
`);
  fake('lsof', `process.exit(process.argv.slice(2).join(' ') === ${JSON.stringify(`-nP -Fpcfn -x f +D ${job}`)} ? 1 : 2);`);
  fake('ps', `if (!['-A -o pid=,ppid=,lstart=,args=', '-ww -A -o pid= -o ppid= -o pgid= -o tpgid= -o tty= -o args='].includes(process.argv.slice(2).join(' '))) process.exit(1);`);
  const reads = [
    [['issue', 'view', String(card), '--repo', `github.com/${slug}`, '--json', 'state,stateReason'], '{"state":"CLOSED","stateReason":"COMPLETED"}'],
    [['pr', 'list', '--repo', `github.com/${slug}`, '--head', branch, '--state', 'merged', '--json',
      'url,number,state,headRefName,headRefOid,mergeCommit,isCrossRepository,baseRefName,mergedAt,body'], '[]'],
  ];
  const { result, calls } = f.run(reads, { PATH: bin });
  const said = result.stdout + result.stderr;
  assert.ok(result.stdout.includes(`fetched commit: ${main}\n`), said);
  assert.ok(result.stdout.includes('main checkout: on main at the fetched commit, no change\n'), said);
  assert.match(result.stdout, /^resume-start: end of document, \d+ line\(s\)\.$/m, said);
  assert.equal(readFileSync(join(f.scratch, 'board-intake.txt'), 'utf8'), DOCUMENT);
  assert.ok(calls.some((args) => JSON.stringify(args) === JSON.stringify(OPEN_PULL_REQUEST_READ)), JSON.stringify(calls));
  const commands = readFileSync(trace, 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line));
  assert.ok(commands.some(({ tool, args }) => tool === 'git' && args.join(' ') === FETCH));
  const effects = commands.filter((call) => 'checkpoint' in call);
  const native = commands.filter(({ tool }) => tool === 'hc' || tool === 'herdr-app');
  const writes = native.filter(({ tool, args }) => tool === 'hc' ? !['get', 'ls'].includes(args[0]) : args[0] !== 'ls');
  return { result, said, card, slug, generation, head, tip, checkout: root, job, original, targets, effects, native, writes, reads, calls,
    checkpoint: bytesOrNull(checkpointPath), witness, witnessAfter: bytesOrNull(witnessPath) };
}

test('ANTI-REGRESSION: resume-start preserves local proof when it sweeps a live Herdr job', {
  skip: (process.platform !== 'linux' && 'real cleanup uses native Linux command fakes')
    || (!existsSync(join(HERE, 'herdr-cleanup.mjs')) && 'the installed Herdr add-on is absent'),
}, async (t) => { // new behaviour
  function assertRemoved(f) {
    assert.equal(f.result.status, 0, f.said);
    assert.match(f.result.stdout, /^sweep #23 nothing-own: removed: /m, f.said);
    assert.deepEqual(f.targets(), { worktree: false, registration: null, tip: '', scratch: null });
    assert.deepEqual(f.writes, []);
    for (const [read] of f.reads) assert.ok(f.calls.some((args) => JSON.stringify(args) === JSON.stringify(read)), JSON.stringify(f.calls));
    const args = f.effects[0]?.args;
    const command = args?.[0] === '-C' && args[1] === f.checkout ? args.slice(2) : args;
    assert.deepEqual(command, ['worktree', 'remove', f.job], f.said);
  }

  await t.test('enabled startup saves the witnessed checkpoint before local removal', (t) => {
    const f = liveStartupFixture(t, true, true);
    assertRemoved(f);
    assert.equal(f.effects[0].witness, f.witness);
    assert.equal(f.witnessAfter, f.witness);
    assert.deepEqual(f.effects[0].checkpoints, ['card-23.json'], 'checkpoint missing at the first real Git removal');
    const { card, origin, generation, commits: { head, tip } } = JSON.parse(f.effects[0].checkpoint);
    assert.deepEqual({ card, origin, generation, head, tip }, { card: f.card, origin: f.slug, generation: f.generation, head: f.head, tip: f.tip });
    assert.equal(f.checkpoint, f.effects[0].checkpoint);
    assert.ok(f.native.some(({ tool, args }) => tool === 'hc' && args[0] === 'get' && args[1] === 't23'), JSON.stringify(f.native));
    assert.ok(f.native.some(({ tool, args }) => tool === 'herdr-app' && args[0] === 'ls'), JSON.stringify(f.native));
  });

  await t.test('explicitly disabled startup removes the same targets with no native calls or checkpoint', (t) => {
    const f = liveStartupFixture(t, false, true);
    assertRemoved(f);
    assert.deepEqual(f.native, []);
    assert.deepEqual(f.effects[0].checkpoints, []);
    assert.equal(f.checkpoint, null);
  });

  await t.test('enabled startup with an unavailable implementation retains all targets', (t) => {
    const f = liveStartupFixture(t, true, false);
    const reason = 'Herdr is enabled but its cleanup implementation is unavailable';
    assert.deepEqual({
      status: f.result.status, reason: f.result.stdout.includes(reason), checkpoint: f.checkpoint,
      nativeWrites: f.writes, effects: f.effects.map(({ args }) => args), targets: f.targets(),
    }, {
      status: 4, reason: true, checkpoint: null, nativeWrites: [], effects: [], targets: f.original,
    }, f.said);
  });
});
