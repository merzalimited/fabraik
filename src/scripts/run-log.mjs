// run-log.mjs — run a command and append what happened to the branch's work log.
//
//   node scripts/run-log.mjs [--timeout <seconds>] [--exact-test <title>]... <label words> -- <command> [args...]
//
// The label is plain unquoted words; the first bare `--` ends it.
//
// A leading `--timeout <seconds>` (a whole number from 1 to 999999, given once, in either order with `--exact-test`) ends
// a command still running at the limit together with the processes under it, as run-folder.mjs's endTree describes: the
// receipt reads `timed out after <N>s`, `tests=unread`, and run-log exits 124, the code GNU `timeout` uses. If it cannot
// confirm that they all ended, it says so on stderr, naming any pid left to check. Without the flag a command has no limit.
// Only the command line takes the flag; `main` refuses it with exit 2. What the limit cannot reach:
//   - All platforms: a process whose own parent had exited before the limit is no longer under the command. Linux still
//     stops it if it carries the run folder in TMPDIR; macOS and Windows do not see it, and `temp=...-unchecked` says so.
//   - All platforms: a process that starts and loses its parent between two of endTree's scans is never listed, so it is
//     not reported. One listed under the command that outlives its parent before it is frozen is reported as unconfirmed.
//   - All platforms: work handed to another service, such as a container or a system service.
//   - Linux and macOS: a process run-log may not signal (another user's, such as under `sudo`), or one the kernel will not
//     end. The budget runs out and the end is reported as unconfirmed.
//   - Windows: the result is `taskkill`'s own report; run-log does not check it again.
//
// Each leading `--exact-test <title>` names one test of a plain `node --test` command (below) to run by its name or
// its full name, its ancestors' names and its own joined by single spaces. The recorded command gets
// `--test-name-pattern=^(?:<title>|...)$` right after `--test`, each title's regular-expression characters escaped. A
// missing, blank, repeated or unprintable title, or a Node command that would not get the outcome reporter, is refused
// with exit 2 before anything runs, as is an `--exact-test` word after them and before the label's end. A named test
// covers the subtests it runs. After the run, a title matching no executed test or more than one, two titles naming one
// test, a matched test that was skipped or todo, an executed test no title names and that ran inside no named test, or
// unread outcomes is named on one stderr line, and a command that exited 0 exits 1 instead, which the receipt then reads.
// A single `--exact-test` also reads a Vitest run of the form run-receipt.mjs's vitestRun accepts: `npx vitest run` or
// `vitest run`, a regular test file next and a reporter named with `--reporter` before any `--`. The command runs with
// `--reporter=<run-receipt.mjs's absolute path>` added straight after `run`, recorded as written, and that reporter writes
// its report where RUN_LOG_VITEST_REPORT names. Beyond the checks above, the report must show exactly one executed test,
// inside no other, passed or failed, from the file the command named by physical path, with outcomes that record only
// that test; otherwise the selection fails as above and `tests=` reads `unread`. A single `--exact-test` also reads a
// Playwright run of the one form run-receipt.mjs's singleTestRun accepts: `npx playwright test` or `playwright test`, a
// regular test file, `--reporter=` naming only built-in reporters other than json, `--grep` and its pattern, and
// optionally `--project=<name>` last, with none of PW_TEST_REPORTER, PWTEST_WATCH and PWPAUSE set and Playwright's debug
// setting not enabling its inspector. The command runs with `,json` added to its reporter word, recorded as written, and
// Playwright writes its JSON report where PLAYWRIGHT_JSON_OUTPUT_FILE names. The checks above then apply, and the test
// must have run one attempt, in the named project when the command names one. A single `--exact-test` also reads a pgTAP
// run of the one form run-receipt.mjs's singleTestRun accepts: the `supabase test db` command, after `npx` or alone, a
// regular test file and `--debug`. Its standard output is captured, at most MAX_REPORT_BYTES of it, and never printed,
// and its error output is discarded. Past that bound a run without `--timeout` is ended, recorded as `killed by
// <signal>` with exit 1, or as its own exit status when it exited before the signal reached it, with the diagnostic
// `run-log: the command's output passed the 1048576-byte bound, so run-log ended it`, and a run under `--timeout` keeps
// nothing more and runs to its own exit. pgTapOutcomes reads the output as one pg_prove run of that file whose lines
// and exit status agree; output over the bound or that it cannot read leaves `tests=` `unread` and fails the selection
// as above, as does a title naming no assertion or several, or another assertion failing. A single `--exact-test` also
// reads a cargo test run of the one form run-receipt.mjs's singleTestRun accepts, `cargo test` with one package, one
// target selector and `--exact` on the test's path, which must be the title, and a manifest that is a regular file. The
// command runs as written. Its error output is shown as it comes. Its standard output is captured, at most
// MAX_REPORT_BYTES of it, and printed once the command ends, before run-log's own diagnostics: a run without
// `--timeout` past the bound is ended as a pgTAP run is, printing what was kept, and one under `--timeout` that
// passes the bound or times out prints none of it. cargoOutcomes reads the output as exactly one libtest block; no
// test or an ignored test fails the selection, and any other text, or a result that disagrees with the exit status,
// leaves `tests=` `unread` and fails it too. Any other command under `--exact-test` is refused
// with exit 2, naming its runner. Without `--exact-test` a Vitest or Playwright command runs as written, its outcomes
// unread.
//
// The log lives at .claude/worklog/<branch>.md (gitignored, machine-local), and a home job's, which home-project.mjs's
// admittedHomeJob finds, at its home's .claude/worklog/<project>/<branch>.md; a worktree at a home job's position that
// its home does not admit is refused with exit 2, its log written nowhere. Each line records
// the time, the label, the exact argument vector, the exit code the command actually returned, and
// the git state it ran against, so the evidence section of a pull request can quote lines a script
// wrote rather than lines a model asserted. A command that could not be started at all is
// logged as `spawn failed (<code>)` and exits 127, so it can never read as a red run.
// On Windows a `.cmd` shim cannot start without a shell, so bare `npm`/`npx` are started through the
// running Node and the npm CLI the first `npm.cmd`/`npx.cmd` on PATH would pick, the one under npm's
// global prefix when it exists, else the one beside the shim; the receipt still records the command as written.
// No other shim is resolved: a package binary such as `eslint` is run as `npx <binary>`, and a bare one is a
// spawn failure there.
// The state field `head=<H> tree=<T> diff=<D>` is sampled before and after the command: H is the commit, or
// `<before>-><after>` when it moved; T is `clean` only when both samples were clean against a known
// commit, `dirty` when either had changes (untracked files included), and `unknown` otherwise, so an
// unreadable state never reads as clean. D fingerprints the uncommitted changes, staged or not, and
// untracked files by content (gitignored files excluded): `none` for a clean tree, `unknown` when T is
// `unknown` or git could not be read, else 16 hex characters, `<before>-><after>` when they differ. D is the tree
// id of a throwaway copy of the index with everything added, so the real index and working tree stay untouched.
// It fingerprints raw bytes: no line-ending or filter conversion applies.
// The fixed `scope=root` field immediately before state means the command cwd and the successfully read Git
// top-level resolve to the same physical path; otherwise `scope=unknown` prevents receipt reuse.
// Hooks reuse applicable root-scoped local receipts; the script keeps no separate state between runs.
// Child start/completion are UTC; elapsedMs uses a monotonic clock and excludes Git snapshots.
// RUN_LOG_RERUN_REASON is explicit caller context, never inferred from the log.
// The command runs with TMPDIR, TMP and TEMP set to a run folder of its own (run-folder.mjs names it). Afterwards
// run-log stops (on Linux) every process still carrying that folder, removes it and records `temp=<state>` before
// scope: `empty`, `cleared-<E>` (E top-level entries removed), either followed by `-stopped-<P>` when P processes
// were stopped and by `-unchecked` where no process scan exists; `failed-<CODE>` when the folder or a process
// carrying it was kept; `unavailable-<CODE>` when no folder could be made and the command ran with the inherited
// environment. A command that exited 0 exits 1 instead when the state is failed or unavailable, or when
// RUN_LOG_TEMP=strict and it left anything (any state but `empty` and `empty-unchecked`); the leftovers are named and
// the receipt then reads `exit 1`. Strict mode also turns Node's compile cache off unless NODE_COMPILE_CACHE names
// its location, since the cache would otherwise land in the run folder.
// The command-line entry block's SIGINT and SIGHUP recorders, registered before preparation starts, keep the logger
// alive through an interrupt. An interrupt during preparation stops the run before the command: one that ends a Git
// call of preparation, whether it reached the whole process group, such as a terminal's Ctrl-C, or that Git call
// alone, ends preparation, and one reaching the logger alone is seen one event-loop turn after preparation. Either way
// the logger removes what it made, starts no command, writes no receipt and ends by that signal. One arriving after
// that turn and before the command starts, or while the command runs, lets the command run to its end; the logger
// clears the folder and writes the receipt, then ends by that signal. The logger forwards nothing, so under a time limit the
// command also runs to its end or its limit. SIGTERM keeps its default.
// Importing the module runs nothing: `main` returns `{ exitCode, signal, check, completed }`, and only the command line exits or
// re-raises the signal, so a caller in the same process is never killed. A signal Node ignores, such as SIGPIPE,
// survives the re-raise, so the command line then exits with 128 plus the signal number instead. Either way the command
// line first waits until standard output has taken everything written to it or its reader has closed.
// A plain `node --test` command (Node named `node`, `node.exe` on Windows, or this Node's own path, then `--test`, and no
// reporter of its own on the command line or in NODE_OPTIONS) also gets this module as a second reporter, writing one
// outcome report into the run folder. After the run, `tests=` before scope records `unread`, or a backticked JSON object
// of the totals and each test that did not pass as `[file, name, nesting, outcome]`, a read Vitest run's ending with
// `exact`, `[file, name, fullName, nesting]` of its one test, a read Playwright run's with
// `[file, name, fullName, nesting, projectId, suites, projectName]`, a read pgTAP run's with
// `[file, name, fullName, nesting, number, plan]`, and a read cargo test run's with `[file, path, path, 0]`, file being
// its manifest, percent-encoded with no backslash,
// whitespace or brace so no handoff scan can match inside it and a paste cannot decode it. An injected run whose report
// fails a read or consistency check, or that ended without an exit code, reads `unread` with one stderr line; its exit
// result is unchanged, except under `--exact-test`, whose rule is above. Each failure's code and first message line go
// only to an indented `  reasons:` line after the receipt, written only into a single-link regular log inside the
// checkout's own real worklog folder, or a home job's, where its home's Git ignores the log; otherwise the receipt is
// written alone. A home job writes nothing unless its home's .claude, .claude/worklog and .claude/worklog/<project> are
// each the real folder of that name in its real home, each missing one made only once its parent passed; it then exits
// non-zero naming the folder refused. The checked command and the state field stay the job checkout's.

import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, closeSync, constants as fsConstants, copyFileSync, existsSync, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, realpathSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs';
import { constants, tmpdir } from 'node:os';
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve, sep, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';
import { longRealpath } from './lib/factory-sync.mjs';
import { admittedHomeJob } from './lib/home-project.mjs';
import { endTree, processesUsing, runFolderPrefix, stopProcesses } from './lib/run-folder.mjs';
import { MAX_REPORT_BYTES, OUTCOME_COUNTS, nodeRunner, outcomeSummaryProblem, parseReceipt, singleTestRun, unreadRunner } from './lib/run-receipt.mjs';

export { parseReceipt };

// Output of a git command, or null when git is missing or the command fails.
function git(run, gitArgs) {
  const result = run('git', gitArgs, { encoding: 'utf8' });
  return result.error || result.status !== 0 ? null : result.stdout;
}

// 16 hex characters fingerprinting the working tree's content: the tree id git writes for a throwaway copy of the
// index after raw-policy adds. The real index and working tree are never touched, but loose blobs and trees reach the
// object store. Git itself decides names, modes and ignore rules, and staging cannot change the result.
// Raw bytes are hashed: the adds run with autocrlf off and the empty tree as attribute source, so no line-ending
// normalization applies. The empty tree id is read from git because it depends on the repository's hash algorithm.
// The empty tree switches off the repository's own .gitattributes only; a user-wide attributes file and
// .git/info/attributes still apply their conversions.
// Null when git cannot be read, and with git older than 2.41, which rejects --attr-source.
function fingerprint(run, env) {
  const indexPath = git(run, ['rev-parse', '--path-format=absolute', '--git-path', 'index'])?.trim();
  if (!indexPath) return null;
  const emptyTree = run('git', ['hash-object', '-t', 'tree', '--stdin'], { encoding: 'utf8', input: '' });
  if (emptyTree.error || emptyTree.status !== 0) return null;
  let scratch;
  try {
    scratch = mkdtempSync(join(tmpdir(), 'run-log-index-'));
    const copy = join(scratch, 'index');
    if (existsSync(indexPath)) copyFileSync(indexPath, copy);
    const options = { encoding: 'utf8', env: { ...env, GIT_INDEX_FILE: copy } };
    const rawAdd = ['-c', 'core.autocrlf=false', `--attr-source=${emptyTree.stdout.trim()}`, 'add'];
    // Rehash normalized cached blobs before add-all can reuse them.
    if (run('git', [...rawAdd, '--renormalize', ':/'], options).status !== 0) return null;
    if (run('git', [...rawAdd, '-A'], options).status !== 0) return null;
    const tree = run('git', ['write-tree'], options);
    return tree.error || tree.status !== 0 ? null : tree.stdout.trim().slice(0, 16);
  } catch {
    return null;
  } finally {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
  }
}

function snapshot(run, env) {
  const head = git(run, ['rev-parse', '--verify', 'HEAD'])?.trim();
  const status = git(run, ['status', '--porcelain', '--untracked-files=normal']);
  return {
    head: /^[0-9a-f]{40}$/.test(head) ? head : null,
    status,
    diff: status === '' ? 'none' : status === null ? null : fingerprint(run, env),
  };
}

function renderState(before, after) {
  let head = 'unknown';
  if (before.head && after.head) head = before.head === after.head ? before.head : `${before.head}->${after.head}`;
  let tree = 'unknown';
  let diff = 'unknown';
  if (head !== 'unknown' && before.status !== null && after.status !== null) {
    tree = before.status || after.status ? 'dirty' : 'clean';
    if (before.diff !== null && after.diff !== null) diff = before.diff === after.diff ? before.diff : `${before.diff}->${after.diff}`;
  }
  return `head=${head} tree=${tree} diff=${diff}`;
}

export const worklogFileName = (branch) => `${branch.replace(/[^A-Za-z0-9._-]+/g, '_')}.md`;

// Whether `path`, links followed, is a regular file; a path that cannot be read is not.
function isRegularFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

// The log file of the checkout at `cwd`, its top level `root`, and `homeJob`, the home job it is, else null; a home whose
// project list or settings cannot be read, or that does not admit a worktree at its job position, throws.
function worklogLocation(run, cwd) {
  const branch = git(run, ['branch', '--show-current'])?.trim() || 'detached';
  const root = git(run, ['rev-parse', '--show-toplevel'])?.trim();
  const homeJob = root ? admittedHomeJob(root) : null;
  return { logFile: join(homeJob?.worklog ?? join(root || cwd, '.claude', 'worklog'), worklogFileName(branch)), root, homeJob };
}

// Makes the worklog folder of `homeJob`, walking .claude, .claude/worklog and .claude/worklog/<project> below its home in
// order: each must be the real directory of that name in the real home, and a missing one is made, not recursively, only
// once its parent passed. Returns the folder's identity; throws naming the first folder refused.
function containedHomeWorklog(homeJob) {
  const home = realpathSync.native(homeJob.home);
  let identity;
  for (const parts of [['.claude'], ['.claude', 'worklog'], ['.claude', 'worklog', basename(homeJob.worklog)]]) {
    const folder = join(homeJob.home, ...parts);
    if (!lstatSync(folder, { throwIfNoEntry: false })) mkdirSync(folder);
    identity = statSync(folder);
    if (!identity.isDirectory() || realpathSync.native(folder) !== join(home, ...parts)) {
      throw new Error(`${folder} is not the home's own folder`);
    }
  }
  return /** @type {import('node:fs').Stats} */ (identity);
}

const REPORT_NAME = 'run-log-tests.json';
// The reporter a Vitest run under --exact-test gets: run-receipt.mjs's default export, beside this script.
const VITEST_REPORTER = fileURLToPath(new URL('./lib/run-receipt.mjs', import.meta.url));

// The `node --test` reporter run-log injects: sums test:pass and test:fail events into one JSON line, `{"broken":true}`
// for an event it cannot read or a report that would pass MAX_REPORT_BYTES. It writes that line itself, new and
// exclusive, to the path its own URL's `report` query names and yields nothing, so a report that cannot be written
// leaves the run's output and exit result alone. With `exact=1` in that URL the report also carries `executed`, a
// `[file, name, fullName, outcome, id, insideIds]` row for each test (not suite) a test file reported, file being the
// test file Node ran, fullName joining its ancestors' names with single spaces as Node's name pattern sees them, and
// insideIds the ids, within that file, of the tests it ran inside.
// eslint-disable-next-line require-yield -- Node requires a generator reporter; this one writes its own report file
export default async function* testOutcomes(source) {
  const params = new URL(import.meta.url).searchParams;
  const exact = params.get('exact') === '1';
  /** @type {{ pass: number, skip: number, todo: number, cancelled: number, fail: number, nested: number, notPassed: unknown[][], executed?: unknown[][] } | null} */
  let summary = { pass: 0, skip: 0, todo: 0, cancelled: 0, fail: 0, nested: 0, notPassed: [] };
  // Charged up front for the largest envelope, so the final line never passes the cap.
  let budget = MAX_REPORT_BYTES - 1 - Buffer.byteLength(JSON.stringify({ ...Object.fromEntries(OUTCOME_COUNTS.map((key) => [key, Number.MAX_SAFE_INTEGER])), notPassed: [], ...(exact && { executed: [] }) }));
  // Each test file's reported tests and suites by id, kept in exact mode only; ids restart in every file's process.
  /** @typedef {{ parentId: number, name: string, test: boolean, outcome: string, nesting: number }} ReportedTest */
  /** @type {Map<string, Map<number, ReportedTest>>} */
  const reported = new Map();
  for await (const event of source) {
    if (!summary) continue;
    try {
      if (event.type !== 'test:pass' && event.type !== 'test:fail') continue;
      const { data } = event;
      const { name, nesting, file } = data;
      if (typeof name !== 'string' || typeof file !== 'string' || !Number.isSafeInteger(nesting) || nesting < 0) throw new Error('unreadable event');
      const error = event.type === 'test:fail' ? data.details.error : undefined;
      let outcome = 'fail';
      if (data.skip !== undefined) outcome = 'skip';
      else if (data.todo !== undefined) outcome = 'todo';
      else if (event.type === 'test:pass') outcome = 'pass';
      else if (['cancelledByParent', 'testAborted', 'testTimeoutFailure'].includes(error?.failureType)) outcome = 'cancelled';
      // A file that failed to load: its wrapper carries the child's own exit code and no entry file.
      else if (nesting === 0 && typeof error?.exitCode === 'number' && Object.hasOwn(error, 'exitCode') && !Object.hasOwn(data, 'entryFile')) outcome = 'unloaded';
      if (exact && Object.hasOwn(data, 'entryFile')) {
        const { testId, parentId, entryFile } = data;
        if (!Number.isSafeInteger(testId) || !Number.isSafeInteger(parentId) || typeof entryFile !== 'string') throw new Error('unreadable id');
        if (!reported.has(entryFile)) reported.set(entryFile, new Map());
        const tests = /** @type {Map<number, ReportedTest>} */ (reported.get(entryFile));
        if (tests.has(testId)) throw new Error('unreadable id');
        tests.set(testId, { parentId, name, test: data.details?.type === 'test', outcome, nesting });
      }
      if (nesting > 0) summary.nested += 1;
      summary[outcome === 'unloaded' ? 'fail' : outcome] += 1;
      if (outcome === 'pass') continue;
      const cause = error?.cause;
      const code = typeof cause?.code === 'string' ? cause.code : error?.code ?? '';
      const text = typeof cause?.message === 'string' ? cause.message : error?.message ?? '';
      if (typeof code !== 'string') throw new Error('unreadable code');
      const firstLine = text.split(/\r?\n/)[0];
      const message = firstLine.length > 160 ? `${firstLine.slice(0, 160)}...` : firstLine;
      const row = [file, outcome === 'unloaded' ? file : name, nesting, outcome, code, message];
      // Raw bytes first, so an oversized row is never serialised.
      if ([file, row[1], code, message].reduce((sum, value) => sum + Buffer.byteLength(value), 0) > budget) throw new Error('over budget');
      budget -= Buffer.byteLength(JSON.stringify(row)) + 1;
      if (budget < 0) throw new Error('over budget');
      summary.notPassed.push(row);
    } catch {
      summary = null;
    }
  }
  if (summary && exact) {
    try {
      summary.executed = [];
      for (const [file, tests] of reported) {
        for (const [id, { parentId, name, test, outcome, nesting }] of tests) {
          if (!test) continue;
          const names = [name];
          const inside = [];
          for (let ancestorId = parentId, ancestor = tests.get(ancestorId); ancestor; ancestorId = ancestor.parentId, ancestor = tests.get(ancestorId)) {
            names.unshift(ancestor.name);
            if (ancestor.test) inside.push(ancestorId);
            if (names.length > nesting + 1) break;
          }
          if (names.length !== nesting + 1) throw new Error('unreadable id');
          const row = [file, name, names.join(' '), outcome, id, inside];
          budget -= Buffer.byteLength(JSON.stringify(row)) + 1;
          if (budget < 0) throw new Error('over budget');
          summary.executed.push(row);
        }
      }
    } catch {
      summary = null;
    }
  }
  try {
    writeFileSync(params.get('report') ?? '',`${summary ? JSON.stringify(summary) : '{"broken":true}'}\n`, { flag: 'wx' });
  } catch {
    // An unwritable report reads as unread; the run keeps its own result.
  }
}

function receiptChecks(text, state, allowDirty, cwd) {
  if (!text.endsWith('\n')) return { lint: false, scripts: false };
  let lint = false;
  let scripts = false;
  for (const line of text.split('\n')) {
    if (!line.startsWith('- ') || !line.includes(' | ')) continue;
    const receipt = parseReceipt(line);
    if (!receipt) {
      lint = scripts = false;
      continue;
    }
    const argv = JSON.stringify(receipt.command);
    const isLint = argv === '["npm","run","lint"]';
    let isScripts = argv === '["node","--test","--test-concurrency=2","scripts/lib/*.test.mjs"]';
    if (argv === '["npm","run","test:scripts"]') {
      try {
        isScripts = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'))?.scripts?.['test:scripts'] ===
          'node --test --test-concurrency=2 "scripts/lib/*.test.mjs"';
      } catch {
        isScripts = false;
      }
    }
    const applicable = receipt.outcome === 'exit 0' && receipt.head === state.head &&
      (state.status === '' ? receipt.tree === 'clean' && receipt.diff === 'none' :
        allowDirty && receipt.tree === 'dirty' && receipt.diff === state.diff);
    if (isLint) lint = applicable;
    if (isScripts) scripts = applicable;
  }
  return { lint, scripts };
}

export function reusableLocalChecks({ allowDirty = false, cwd = process.cwd(), env = process.env, spawnSync: spawn = spawnSync } = {}) {
  const run = (file, args, options) => spawn(file, args, { cwd, env, ...options });
  const before = snapshot(run, env);
  let checks = { lint: false, scripts: false };
  try {
    checks = receiptChecks(readFileSync(worklogLocation(run, cwd).logFile, 'utf8'), before, allowDirty, cwd);
  } catch {
    // Missing or unreadable evidence retains the hook's real verification fallback.
  }
  const after = snapshot(run, env);
  if (!before.head || before.head !== after.head || before.diff === null || before.diff !== after.diff) {
    return { head: null, lint: false, scripts: false };
  }
  return { head: before.head, ...checks };
}

// Receipt commands keep the shim's ordinary search and fallback. Strict startup requires a trusted
// Windows shim and CLI and returns no command when resolution fails.
/** @param {string[]} argv
 * @param {{ run: (file: string, args: string[], options: import('node:child_process').SpawnSyncOptionsWithStringEncoding) =>
 *   import('node:child_process').SpawnSyncReturns<string>, env: NodeJS.ProcessEnv, platform: NodeJS.Platform,
 *   strict?: boolean, execPath?: string, trustedPath?: (path: string) => string | undefined }} options */
export function spawnArgv(argv, { run, env, platform, strict = false, execPath = process.execPath, trustedPath }) {
  const tool = argv[0].toLowerCase();
  if (platform !== 'win32' || (tool !== 'npm' && tool !== 'npx')) return argv;
  const fullyQualified = (path) => win32.isAbsolute(path) && win32.parse(path).root.length > 1;
  const resolveFile = (file) => strict ? (fullyQualified(file) ? trustedPath?.(file) : undefined) :
    (existsSync(file) ? file : undefined);
  const cliPath = (base) => join(base, 'node_modules', 'npm', 'bin', tool + '-cli.js');
  for (const entry of (env.PATH ?? '').split(delimiter)) {
    const dir = entry.replace(/^"(.*)"$/, '$1');
    if (!dir || (strict && !fullyQualified(dir)) || !resolveFile(join(dir, tool + '.cmd'))) continue;
    const prefixJs = resolveFile(join(dir, 'node_modules', 'npm', 'bin', 'npm-prefix.js'));
    if (prefixJs) {
      const prefix = run(execPath, [prefixJs], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      const line = prefix.error || (strict && prefix.status !== 0) ? undefined :
        prefix.stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).at(-1);
      const cli = line && (!strict || fullyQualified(line)) && resolveFile(cliPath(line));
      if (cli) return [execPath, cli, ...argv.slice(1)];
    }
    const cli = resolveFile(cliPath(dir));
    return cli ? [execPath, cli, ...argv.slice(1)] : strict ? [] : argv;
  }
  return strict ? [] : argv;
}

export function escapeReceiptField(value) {
  return JSON.stringify(value).replace(/[`|<>&\u007f-\u009f\u2028\u2029]/g,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

// The command's environment: a copy of `env` whose temporary-folder variables, in any letter case, name `folder`.
// In strict mode without an explicit NODE_COMPILE_CACHE the compile cache is off, since a cache inside the run folder
// would fail the run; otherwise the command's own compile cache setting is left as it is.
function runFolderEnv(env, folder, strict) {
  const kept = Object.entries(env).filter(([key]) => !['TMPDIR', 'TMP', 'TEMP'].includes(key.toUpperCase()));
  const cacheOff = strict && !env.NODE_COMPILE_CACHE ? { NODE_DISABLE_COMPILE_CACHE: '1' } : {};
  return { ...Object.fromEntries(kept), ...cacheOff, TMPDIR: folder, TMP: folder, TEMP: folder };
}

const LEFTOVERS_SHOWN = 20;

// Stops the processes still carrying `folder`, then removes it. Returns the receipt state and, when anything was
// left or kept, what to name. `owned`, the verified outcome report, is not a leftover while it is still that
// single-link regular file.
function clearRunFolder(folder, platform, owned, timedOut) {
  const scan = () => processesUsing(folder, { platform });
  const carriers = scan();
  const unchecked = carriers === 'unchecked';
  const { stopped, survivors } = unchecked || !carriers.length ? { stopped: [], survivors: [] } : stopProcesses(carriers, { processesUsing: scan });
  let names = [];
  try {
    names = readdirSync(folder).filter((name) => name !== owned?.name || !sameFile(lstatSync(join(folder, name), { bigint: true }), owned));
    if (survivors.length) return { state: 'failed-RUNNING', names, survivors };
    // Windows releases a killed process's files a moment after it ends.
    rmSync(folder, { recursive: true, force: true, ...(timedOut && { maxRetries: 5, retryDelay: 100 }) });
  } catch (error) {
    return { state: `failed-${/** @type {NodeJS.ErrnoException} */ (error)?.code ?? 'UNKNOWN'}`, names, survivors };
  }
  const state = `${names.length ? `cleared-${names.length}` : 'empty'}${stopped.length ? `-stopped-${stopped.length}` : ''}${unchecked ? '-unchecked' : ''}`;
  return { state, names, survivors };
}

// Whether a `node --test` command already chooses its own reporter or runs its tests in this process (isolation
// `none`), by a whole command argument or whole NODE_OPTIONS token, with `_` read as `-`. NODE_OPTIONS is split as Node
// does: only a literal space outside double quotes ends a token, a double quote opens or closes a quoted span and is
// dropped, inside quotes a backslash makes the next character literal, and a token begins only when a character is
// appended, so an empty quoted pair adds none.
function splitNodeOptions(nodeOptions) {
  const tokens = [];
  let token = '';
  let quoted = false;
  for (let index = 0; index < nodeOptions.length; index++) {
    const character = nodeOptions[index];
    if (quoted && character === '\\' && index + 1 < nodeOptions.length) {
      token += nodeOptions[++index];
    } else if (character === '"') {
      quoted = !quoted;
    } else if (!quoted && character === ' ') {
      if (token) tokens.push(token);
      token = '';
    } else {
      token += character;
    }
  }
  if (token) tokens.push(token);
  return tokens;
}

function choosesOwnReporting(command, nodeOptions) {
  return [command, splitNodeOptions(nodeOptions)].some((words) => {
    const tokens = words.map((word) => word.replaceAll('_', '-'));
    return tokens.some((token, index) => token.startsWith('--test-reporter') ||
      ['--test-isolation=none', '--experimental-test-isolation=none'].includes(token) ||
      (['--test-isolation', '--experimental-test-isolation'].includes(token) && tokens[index + 1] === 'none'));
  });
}

// The first variable set that would change how a Playwright run reports or runs, else undefined: PW_TEST_REPORTER,
// PWTEST_WATCH or PWPAUSE when nonempty, then the debug setting Playwright reads, the first defined of PWDEBUG,
// npm_config_pwdebug and npm_package_config_pwdebug, when its value enables the inspector, which can pause the run.
// A known limit: npx exports a project's package.json config.pwdebug only after this check, which cannot read it.
function playwrightSetting(env) {
  const set = ['PW_TEST_REPORTER', 'PWTEST_WATCH', 'PWPAUSE'].find((name) => env[name]);
  if (set) return set;
  const debug = ['PWDEBUG', 'npm_config_pwdebug', 'npm_package_config_pwdebug'].find((name) => env[name] !== undefined);
  return debug && !['', '0', 'false', 'console'].includes(env[debug]) ? debug : undefined;
}

// Everything before the command starts: arguments, receipt location, the snapshot before, the run folder and the
// command's environment. Returns `{ finished }`, the result to end with, for a refused invocation or one whose Git
// call an interrupt ended (its run folder then removed), else the state `launch` needs. `env` defaults to process.env
// itself, never a copy: a copy loses Windows' case-insensitive Path. Only the command gets a copy, to point its
// temporary-folder variables at the run folder. A time limit is refused, before anything starts, unless `canWait`: only
// the command line can wait for a bounded run.
function prepare(args = process.argv.slice(2), dependencies = {}, canWait = false) {
  const {
    spawnSync: spawn = spawnSync,
    env = process.env,
    cwd = process.cwd(),
    platform = process.platform,
    now = () => new Date(),
    hrtime = () => process.hrtime.bigint(),
    output = console,
  } = dependencies;
  const run = (file, fileArgs, options) => spawn(file, fileArgs, { cwd, env, ...options });
  // Preparation's own calls record the first interrupt that ends a Git call. Once one is recorded, later calls spawn
  // nothing and return a failed call's result with empty output, so preparation reaches its interrupt check.
  let interrupt;
  const prepRun = (file, fileArgs, options) => {
    if (interrupt) return { status: null, signal: interrupt, stdout: '' };
    const result = run(file, fileArgs, options);
    if (file === 'git' && (result.signal === 'SIGINT' || result.signal === 'SIGHUP')) interrupt = result.signal;
    return result;
  };

  // eslint-disable-next-line no-control-regex -- receipt labels and exact titles must reject every control character.
  const unprintable = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u;
  // A receipt start inside the label would let a reader taking the rightmost start on a line (the test output filter) surface a truncated receipt.
  const receiptStart = /- \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z(?: \||$)/;
  const exactTitles = [];
  let timeoutSeconds;
  let rest = args;
  while (rest[0] === '--exact-test' || rest[0] === '--timeout') {
    const value = rest[1];
    let problem;
    if (rest[0] === '--timeout') {
      // Six digits stays under the setTimeout ceiling, above which Node fires at once.
      if (timeoutSeconds !== undefined) problem = '--timeout is given twice';
      else if (!/^[1-9]\d{0,5}$/.test(value ?? '')) problem = '--timeout needs a whole number of seconds from 1 to 999999';
      else timeoutSeconds = Number(value);
    } else if (value === undefined || value === '--') problem = '--exact-test needs a title';
    else if (!value.trim()) problem = '--exact-test title must be nonblank';
    else if (unprintable.test(value)) problem = '--exact-test title must not contain control characters or line separators';
    else if (exactTitles.includes(value)) problem = `--exact-test title "${value}" is named twice`;
    if (problem) {
      output.error(`run-log: ${problem}`);
      return { finished: { exitCode: 2 } };
    }
    if (rest[0] === '--exact-test') exactTitles.push(/** @type {string} */ (value));
    rest = rest.slice(2);
  }
  const separator = rest.indexOf('--');
  if (separator < 1 || separator === rest.length - 1 || rest[separator + 1] === '') {
    output.error('usage: node scripts/run-log.mjs [--timeout <seconds>] [--exact-test <title>]... <label words> -- <command> [args...]');
    return { finished: { exitCode: 2 } };
  }
  if (rest.slice(0, separator).some((word) => word === '--exact-test' || word.startsWith('--exact-test='))) {
    output.error('run-log: --exact-test goes before the label as `--exact-test <title>`');
    return { finished: { exitCode: 2 } };
  }
  if (rest.slice(0, separator).some((word) => word === '--timeout' || word.startsWith('--timeout='))) {
    output.error('run-log: --timeout goes before the label as `--timeout <seconds>`');
    return { finished: { exitCode: 2 } };
  }
  const label = rest.slice(0, separator).join(' ');
  if (unprintable.test(label)) {
    output.error('run-log: label must not contain control characters or line separators');
    return { finished: { exitCode: 2 } };
  }
  if (receiptStart.test(label)) {
    output.error('run-log: label must not contain a receipt start');
    return { finished: { exitCode: 2 } };
  }
  if (timeoutSeconds && !canWait) {
    // The bounded run waits asynchronously, which a synchronous `main` cannot do.
    output.error('run-log: --timeout works only from the command line');
    return { finished: { exitCode: 2 } };
  }
  let command = rest.slice(separator + 1);
  const node = nodeRunner(command, platform);
  const nodeTest = node && command[1] === '--test' && !choosesOwnReporting(command, env.NODE_OPTIONS ?? '');
  /** @type {ReturnType<typeof singleTestRun>} */
  let single = null;
  // Without the injected reporter no executed test can be counted, so the selection could never be checked.
  if (exactTitles.length && node) {
    if (!nodeTest) {
      output.error('run-log: --exact-test needs a plain node --test command that does not choose its own reporter or isolation');
      return { finished: { exitCode: 2 } };
    }
    const escaped = exactTitles.map((title) => title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    command = [command[0], '--test', `--test-name-pattern=^(?:${escaped.join('|')})$`, ...command.slice(2)];
  } else if (exactTitles.length) {
    single = exactTitles.length === 1 ? singleTestRun(command) : null;
    if (!single || !isRegularFile(resolve(cwd, single.file)) || (single.runner === 'cargo test' && single.test !== exactTitles[0])) {
      output.error(`run-log: --exact-test cannot count the tests of ${unreadRunner(command)}: it reads a plain node --test command, npx vitest run or vitest run with the test file next and its reporter named with --reporter before any --, or exactly npx playwright test or playwright test, the test file, --reporter= naming only list, line, dot, junit, null, github or blob, --grep and a pattern not starting with -, and optionally --project=<name> last, or exactly npx supabase test db or supabase test db, the test file and --debug, or exactly cargo test or cargo +<toolchain> test, optionally --locked, optionally --manifest-path <path>, --package <name>, one of --lib, --bin <name> or --test <name>, then --, --exact, the test's path, which is also the title, and optionally --ignored last`);
      return { finished: { exitCode: 2 } };
    }
    const setting = single.runner === 'Playwright' ? playwrightSetting(env) : undefined;
    if (setting) {
      output.error(`run-log: --exact-test cannot record a Playwright run while ${setting} is set`);
      return { finished: { exitCode: 2 } };
    }
  }
  const rerunReason = env.RUN_LOG_RERUN_REASON ?? null;
  if (rerunReason !== null && !rerunReason.trim()) {
    output.error('run-log: RUN_LOG_RERUN_REASON must be nonblank when supplied');
    return { finished: { exitCode: 2 } };
  }
  const tempMode = env.RUN_LOG_TEMP;
  if (tempMode !== undefined && tempMode !== 'strict') {
    output.error('run-log: RUN_LOG_TEMP must be strict when supplied');
    return { finished: { exitCode: 2 } };
  }

  let location;
  try {
    location = worklogLocation(prepRun, cwd);
  } catch (error) {
    output.error(`run-log: ${/** @type {Error} */ (error).message}`);
    return { finished: { exitCode: 2 } };
  }
  const { logFile, root, homeJob } = location;
  let scope = 'unknown';
  try {
    if (root && realpathSync.native(cwd) === realpathSync.native(root)) scope = 'root';
  } catch {
    // An unreadable physical path cannot establish repository-root execution.
  }

  const [file, ...fileArgs] = spawnArgv(command, { run: prepRun, env, platform });
  const before = snapshot(prepRun, env);
  let identity = root || cwd;
  try {
    identity = realpathSync.native(identity);
  } catch {
    // An unresolvable path still names its run folders consistently by its own spelling.
  }
  let folder;
  let unavailable;
  try {
    folder = mkdtempSync(join(tmpdir(), runFolderPrefix(identity)));
  } catch (error) {
    unavailable = `unavailable-${/** @type {NodeJS.ErrnoException} */ (error)?.code ?? 'UNKNOWN'}`;
  }
  if (interrupt) {
    abandon({ folder });
    return { finished: { exitCode: 128 + constants.signals[interrupt], signal: interrupt } };
  }
  let reportEnv = {};
  if (folder && single?.runner === 'Vitest') reportEnv = { RUN_LOG_VITEST_REPORT: join(folder, REPORT_NAME) };
  // Playwright versions before PLAYWRIGHT_JSON_OUTPUT_FILE read only PLAYWRIGHT_JSON_OUTPUT_NAME.
  else if (folder && single?.runner === 'Playwright') reportEnv = { PLAYWRIGHT_JSON_OUTPUT_FILE: join(folder, REPORT_NAME), PLAYWRIGHT_JSON_OUTPUT_NAME: join(folder, REPORT_NAME) };
  const commandEnv = folder ? { ...runFolderEnv(env, folder, tempMode === 'strict'), ...reportEnv } : env;
  let reportFolder;
  // A captured runner writes no report: its outcomes are read from its standard output.
  if (folder && (nodeTest || (single && !CAPTURED[single.runner]))) {
    // Distinct 64-bit Windows file IDs can round to the same Number.
    const { dev, ino } = lstatSync(folder, { bigint: true });
    reportFolder = { path: folder, dev, ino };
    // fileArgs ends with the command after its first word, so this is straight after `run`, and the Playwright index
    // below is its reporter word.
    if (single?.runner === 'Vitest') fileArgs.splice(fileArgs.length - command.length + command.indexOf('run') + 1, 0, `--reporter=${VITEST_REPORTER}`);
    else if (single?.runner === 'Playwright') {
      const reporterAt = fileArgs.length - command.length + single.reporterAt;
      fileArgs[reporterAt] = `${fileArgs[reporterAt]},json`;
    } else {
      fileArgs.unshift('--test-reporter=spec', '--test-reporter-destination=stdout',
        `--test-reporter=${import.meta.url}?report=${encodeURIComponent(join(folder, REPORT_NAME))}${exactTitles.length ? '&exact=1' : ''}`,
        '--test-reporter-destination=stdout');
    }
  }
  return { run, env, cwd, root, platform, now, hrtime, output, label, command, exactTitles, single, timeoutSeconds, rerunReason, tempMode, logFile, homeJob, scope, file, fileArgs, before, folder, reportFolder, unavailable, commandEnv };
}

// Removes the run folder `prepare` made, if any; writes nothing.
function abandon({ folder }) {
  if (folder) rmSync(folder, { recursive: true, force: true });
}

const sameFile = (stats, { dev, ino }) => stats.isFile() && (stats.nlink === 1 || stats.nlink === 1n) && stats.dev === dev && stats.ino === ino;

// The outcome report in the run folder `prepare` recorded: `{ owned, content }` when the folder is still that real
// directory and the report a single-link regular file within MAX_REPORT_BYTES, opened as the entry checked, else
// `{ cause }`. Built-ins only: run-log's local import closure is pinned by the toolkit copy list and its fixtures.
function readReport({ path: folder, dev, ino }) {
  const sameFolder = () => {
    const stats = lstatSync(folder, { bigint: true });
    return stats.isDirectory() && stats.dev === dev && stats.ino === ino;
  };
  const report = join(folder, REPORT_NAME);
  try {
    if (!sameFolder()) return { cause: 'the run folder was replaced' };
    const named = lstatSync(report, { bigint: true });
    if (!named.isFile() || named.nlink !== 1n) return { cause: 'the report is not a single-link regular file' };
    if (named.size > MAX_REPORT_BYTES) return { cause: `the report is over ${MAX_REPORT_BYTES} bytes` };
    const fd = openSync(report, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0));
    let content;
    try {
      const opened = fstatSync(fd, { bigint: true });
      if (!sameFile(opened, named) || opened.size > MAX_REPORT_BYTES) return { cause: 'the report changed as it was opened' };
      const size = Number(opened.size);
      const buffer = Buffer.alloc(size + 1);
      const length = readSync(fd, buffer, 0, buffer.length, 0);
      if (length !== size) return { cause: 'the report changed as it was read' };
      content = buffer.toString('utf8', 0, length);
    } finally {
      closeSync(fd);
    }
    if (!sameFolder()) return { cause: 'the run folder was replaced' };
    return { owned: { name: REPORT_NAME, dev: named.dev, ino: named.ino }, content };
  } catch (error) {
    return { cause: `the report could not be read (${/** @type {NodeJS.ErrnoException} */ (error)?.code ?? /** @type {Error} */ (error)?.message})` };
  }
}

// Percent-encoded JSON with `" , : [ ]` kept readable: no backslash, whitespace or brace to scan or decode on paste.
const encodeTestsField = (summary) => encodeURIComponent(JSON.stringify(summary)).replace(/%(22|2C|3A|5B|5D)/g, (sequence) => decodeURIComponent(sequence));

// The Vitest report shape for Playwright's JSON report: an executed row `[file, name, fullName, outcome, id, [], nesting,
// projectId, suites, projectName]` for each test entry, one per project that ran a spec, its file resolved against
// config.rootDir, suites the describe titles around it and fullName them and its title joined by single spaces. A skipped
// test is `skip`; any other must be expected to pass and have run one attempt, retry 0, `pass` when expected and passed,
// `fail` when unexpected and failed or timed out. Throws on anything else: a run-level error, a retried, flaky or
// expected-to-fail test, or a report not shaped as Playwright writes it.
function playwrightSummary(report) {
  const rootDir = report?.config?.rootDir;
  if (typeof rootDir !== 'string' || !isAbsolute(rootDir) || !Array.isArray(report.errors) || report.errors.length ||
      !Array.isArray(report.suites)) throw new Error('unreadable report');
  const summary = { pass: 0, skip: 0, todo: 0, cancelled: 0, fail: 0, nested: 0, notPassed: /** @type {unknown[][]} */ ([]), executed: /** @type {unknown[][]} */ ([]) };
  // `suites` are the describe titles inside the file suite, which is the top level.
  const visit = (suite, suites) => {
    if (typeof suite?.title !== 'string' || !Array.isArray(suite.specs) || !(suite.suites === undefined || Array.isArray(suite.suites))) throw new Error('unreadable suite');
    for (const spec of suite.specs) {
      if (typeof spec?.title !== 'string' || typeof spec.file !== 'string' || !Array.isArray(spec.tests)) throw new Error('unreadable spec');
      for (const test of spec.tests) {
        const { projectId, projectName, expectedStatus, status, results } = test ?? {};
        if (![projectId, projectName, expectedStatus, status].every((value) => typeof value === 'string') || !Array.isArray(results)) throw new Error('unreadable test');
        let outcome;
        if (status === 'skipped') outcome = 'skip';
        else if (expectedStatus === 'passed' && results.length === 1 && results[0]?.retry === 0) {
          if (status === 'expected' && results[0]?.status === 'passed') outcome = 'pass';
          else if (status === 'unexpected' && ['failed', 'timedOut'].includes(results[0]?.status)) outcome = 'fail';
        }
        if (!outcome) throw new Error('unreadable outcome');
        const file = resolve(rootDir, spec.file);
        const nesting = suites.length;
        if (nesting > 0) summary.nested += 1;
        summary[outcome] += 1;
        if (outcome !== 'pass') {
          const message = outcome === 'fail' ? results[0].error?.message : undefined;
          summary.notPassed.push([file, spec.title, nesting, outcome, '', typeof message === 'string' ? message.split(/\r?\n/)[0] : '']);
        }
        summary.executed.push([file, spec.title, [...suites, spec.title].join(' '), outcome, summary.executed.length + 1, [], nesting, projectId, suites, projectName]);
      }
    }
    for (const child of suite.suites ?? []) visit(child, [...suites, child?.title]);
  };
  for (const suite of report.suites) visit(suite, []);
  return summary;
}

// The `tests=` value, the outcomes it encodes and the reasons to write for a read report, with the `executed` rows of an
// exact report taken off the outcomes and their files written as notPassed files are; or `{ cause }` when the outcomes
// stay unread. A Playwright report is first converted by playwrightSummary. An executed row is six columns for
// node --test, seven for Vitest, which ends it with the test's nesting, and ten for Playwright, which adds its
// projectId, describe titles and projectName.
function recordedOutcomes(read, result, cwd, exact, single) {
  if (result.error || result.status === null) return { cause: 'the command ended without an exit code' };
  if (read.cause) return read;
  let summary;
  try {
    summary = JSON.parse(read.content);
  } catch {
    return { cause: 'the report is not JSON' };
  }
  if (single?.runner === 'Playwright') {
    try {
      summary = playwrightSummary(summary);
    } catch {
      return { cause: 'the Playwright report could not be read' };
    }
  }
  if (summary?.broken === true) return { cause: 'the reporter could not summarise the run' };
  let executed;
  if (exact && summary !== null && typeof summary === 'object' && !Array.isArray(summary)) {
    ({ executed, ...summary } = summary);
    const columns = single?.runner === 'Playwright' ? 10 : single ? 7 : 6;
    if (!Array.isArray(executed) || !executed.every((row) => Array.isArray(row) && row.length === columns &&
        (columns === 6 || (Number.isSafeInteger(row[6]) && row[6] >= 0)) &&
        (columns !== 10 || (typeof row[7] === 'string' && Array.isArray(row[8]) && row[8].every((title) => typeof title === 'string') && typeof row[9] === 'string')) &&
        row.slice(0, 3).every((value) => typeof value === 'string') && ['pass', 'skip', 'todo', 'cancelled', 'fail'].includes(row[3]) &&
        Number.isSafeInteger(row[4]) && Array.isArray(row[5]) && row[5].every(Number.isSafeInteger))) {
      return { cause: 'an executed test row has the wrong shape' };
    }
  }
  const problem = outcomeSummaryProblem(summary, 6);
  if (problem) return { cause: problem };
  const written = (file) => relative(cwd, resolve(cwd, file)).split(sep).join('/');
  const notPassed = summary.notPassed.map(([file, name, nesting, outcome]) => [written(file), outcome === 'unloaded' ? written(file) : name, nesting, outcome]);
  const recorded = { ...Object.fromEntries(OUTCOME_COUNTS.map((key) => [key, summary[key]])), notPassed };
  const field = `\`${encodeTestsField(recorded)}\``;
  const counts = Object.fromEntries(OUTCOME_COUNTS.filter((key) => key !== 'nested').map((key) => [key, summary[key]]));
  if (Buffer.byteLength(field) > 8192) return { cause: 'the recorded outcomes are over 8192 bytes', counts };
  return { field, recorded, counts, reasons: notPassed.length ? summary.notPassed.map((row) => row.slice(4)) : null,
    executed: executed?.map(([file, ...row]) => [written(file), ...row]) };
}

// What makes an exact run's selection fail: a title matching no executed test or more than one, a test two titles
// match, a matched test that was skipped or todo, an executed test no title names and that ran inside no matched test,
// or outcomes that could not be read.
function exactSelectionProblems(titles, executed) {
  if (!executed) return ['the test outcomes are unread'];
  const problems = [];
  const named = new Set();
  const titlesOf = new Map();
  for (const title of titles) {
    const matches = executed.filter(([, name, fullName]) => name === title || fullName === title);
    matches.forEach((row) => {
      named.add(row);
      titlesOf.set(row, [...(titlesOf.get(row) ?? []), title]);
    });
    if (!matches.length) problems.push(`"${title}" matched no executed test`);
    if (matches.length > 1) problems.push(`"${title}" matched ${matches.length} executed tests (${matches.map(([file]) => file).join(', ')})`);
    for (const [file, , , outcome] of matches) if (outcome === 'skip' || outcome === 'todo') problems.push(`"${title}" was ${outcome} in ${file}`);
  }
  for (const [row, names] of titlesOf) if (names.length > 1) problems.push(`${names.map((title) => `"${title}"`).join(' and ')} name the same test in ${row[0]}`);
  const matchedIds = new Set([...named].map(([file, , , , id]) => `${file}\0${id}`));
  for (const row of executed) {
    const [file, , fullName, , , inside] = row;
    if (!named.has(row) && !inside.some((id) => matchedIds.has(`${file}\0${id}`))) problems.push(`"${fullName}" in ${file} ran but no title names it`);
  }
  return problems;
}

// A single-test run's `tests=` value, its outcomes ending with `exact`, `[file, name, fullName, nesting]` for Vitest, once
// its report shows one test, top level, passed or failed, from the file the command named, and nothing else; else the
// problems that leave its outcomes unread. A skip or todo is exactSelectionProblems' to name. A failed test under a
// command that exited 0 is a problem too, since an exit-0 receipt carries only the pass shape. A Playwright test must
// also have run in the project the command names, when it names one, compared as Playwright matches project names;
// its `exact` is `[file, name, fullName, nesting, projectId, suites, projectName]`, and it and a fail row carry the
// command's own file word, which the receipt parser binds them to.
function singleTestOutcomes({ executed, recorded }, single, cwd, exitedZero) {
  if (!executed) return { problems: [] };
  if (executed.length !== 1) return { problems: [`${executed.length} tests ran, not one`] };
  const [[rowFile, name, fullName, outcome, , insideIds, nesting, projectId, suites, projectName]] = executed;
  const { file } = single;
  const problems = [];
  if (insideIds.length) problems.push(`"${fullName}" ran inside another test`);
  if (outcome === 'cancelled') problems.push(`"${fullName}" was cancelled`);
  const failed = outcome === 'fail';
  if (failed && exitedZero) problems.push(`"${fullName}" failed but the command exited 0`);
  const implied = { ...Object.fromEntries(OUTCOME_COUNTS.map((key) => [key, 0])), pass: failed ? 0 : 1, fail: failed ? 1 : 0,
    nested: nesting > 0 ? 1 : 0, notPassed: failed ? [[rowFile, name, nesting, 'fail']] : [] };
  if (JSON.stringify(recorded) !== JSON.stringify(implied)) problems.push(`the outcomes are not those of "${fullName}" alone`);
  let sameFile = false;
  try {
    sameFile = longRealpath(resolve(cwd, rowFile)) === longRealpath(resolve(cwd, file));
  } catch {
    // A file that cannot be resolved is not shown to be the named one.
  }
  if (!sameFile) problems.push(`"${fullName}" ran from ${rowFile}, not ${file}`);
  const playwright = single.runner === 'Playwright';
  if (playwright && single.project !== null && projectName.toLocaleLowerCase() !== single.project.toLocaleLowerCase()) {
    problems.push(`"${fullName}" ran in project ${projectName}, not ${single.project}`);
  }
  if (problems.length) return { problems };
  const notPassed = playwright && failed ? [[file, name, nesting, 'fail']] : recorded.notPassed;
  const exact = playwright ? [file, name, fullName, nesting, projectId, suites, projectName] : [rowFile, name, fullName, nesting];
  const field = `\`${encodeTestsField({ ...recorded, notPassed, exact })}\``;
  return Buffer.byteLength(field) > 8192 ? { problems: ['the recorded outcomes are over 8192 bytes'] } : { problems, field };
}

const TAP_TEST_LINE = /^(not )?ok ([1-9]\d*)(?: - ([^#]*))?$/;
const PGTAP_COMMENT = /^#(?: .*)?$/;

const unreadOutput = (runner, reason) => ({ cause: `the ${runner} output could not be read (${reason})` });

// The lines of a captured run's standard output, strict UTF-8 within MAX_REPORT_BYTES from a command that ended with an
// exit code, the last empty line dropped; else `{ cause }`.
function capturedLines(result, runner) {
  if (result.overBound) return { cause: `the ${runner} output is over ${MAX_REPORT_BYTES} bytes` };
  if (result.error || result.status === null) return { cause: 'the command ended without an exit code' };
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(result.stdout);
  } catch {
    return unreadOutput(runner, 'it is not UTF-8');
  }
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  return { lines };
}

// The `tests=` value and counts of a captured run of `total` tests that all passed but, when `failed`, the one titled
// `title`; `exact` ends with `position`, which is pgTAP's assertion number and plan.
function capturedSelection(file, title, failed, total, ...position) {
  const notPassed = failed ? [[file, title, 0, 'fail']] : [];
  const counts = { pass: total - notPassed.length, skip: 0, todo: 0, cancelled: 0, fail: notPassed.length };
  const field = `\`${encodeTestsField({ ...counts, nested: 0, notPassed, exact: [file, title, title, 0, ...position] })}\``;
  return Buffer.byteLength(field) > 8192 ? { problems: ['the recorded outcomes are over 8192 bytes'] } : { field, counts };
}

// The `tests=` value and counts of a pgTAP run, read from its standard output as one pg_prove run of the command's file
// `P`, strict UTF-8, in this order: `<P> ..` (trailing spaces allowed); a block of exactly one plan line `1..N`, test
// lines matching TAP_TEST_LINE and numbered from 1 in order, and `#` comment lines; `ok` then `All tests successful.`,
// or `Failed 1/N subtests` then a blank line, `Test Summary Report`, dashes, `<P> (Wstat: 0 Tests: N Failed: 1)` and
// `  Failed test:  <n>`; a line starting `Files=1, Tests=N, `; and `Result: PASS` or `Result: FAIL`, last. The lines
// must then agree: every N is the plan and the number of test lines; either no test line fails, under `ok`,
// `Result: PASS` and a recorded outcome of `exit 0` (`passed`), so a pass the run-folder cleanup turned into exit 1
// reads unread, or exactly one does, under `Failed 1/N subtests`, a `Failed test:` naming its number, `Result: FAIL`
// and the command's exit 1; and the line after the named assertion is no comment when it passed, and exactly
// `# Failed test <n>: "<title>"` when it failed, the only line of the run starting `# Failed test <n>:`, so a
// description continued on a comment line never reads as a shorter title. Its outcomes are those of every test line,
// ending with `exact`, `[file, title, title, 0, number, plan]`, of the one assertion whose description is the title,
// `file` being the command's file word. Else `{ cause }`, a fixed reason
// naming at most a line, or `{ problems }` when the title names no assertion or several, or another assertion failed;
// nothing of the output is returned.
function pgTapOutcomes(result, single, title, cwd, passed) {
  const { lines, cause } = capturedLines(result, 'pgTAP');
  if (!lines) return { cause };
  const unread = (reason) => unreadOutput('pgTAP', reason);
  const path = resolve(cwd, single.file);
  let at = 0;
  const unreadLine = () => unread(`line ${at + 1}`);
  const take = (pattern) => {
    const match = at < lines.length ? pattern.exec(lines[at]) : null;
    if (match) at++;
    return match;
  };
  if (at >= lines.length || lines[at].replace(/ +$/, '') !== `${path} ..`) return unreadLine();
  at++;
  let plan;
  /** @type {{ failed: boolean, number: number, description: string, at: number }[]} */
  const rows = [];
  for (; at < lines.length; at++) {
    const planned = /^1\.\.([1-9]\d*)$/.exec(lines[at]);
    const row = TAP_TEST_LINE.exec(lines[at]);
    if (planned && plan === undefined) plan = Number(planned[1]);
    else if (row && Number(row[2]) === rows.length + 1) rows.push({ failed: row[1] !== undefined, number: Number(row[2]), description: row[3] ?? '', at });
    else if (!PGTAP_COMMENT.test(lines[at])) break;
  }
  if (plan === undefined) return unreadLine();
  const summary = take(/^Failed 1\/([1-9]\d*) subtests *$/);
  let wstat;
  let ordinal;
  if (summary) {
    if (!take(/^$/) || !take(/^Test Summary Report$/) || !take(/^-+$/)) return unreadLine();
    wstat = at < lines.length && lines[at].startsWith(path) ? /^ \(Wstat: 0 Tests: ([1-9]\d*) Failed: 1\)$/.exec(lines[at].slice(path.length)) : null;
    if (!wstat) return unreadLine();
    at++;
    ordinal = take(/^ {2}Failed test: {2}([1-9]\d*)$/);
    if (!ordinal) return unreadLine();
  } else if (!take(/^ok$/) || !take(/^All tests successful\.$/)) return unreadLine();
  const files = take(/^Files=1, Tests=([1-9]\d*), /);
  const verdict = files && take(/^Result: (PASS|FAIL)$/);
  if (!verdict || at !== lines.length) return unreadLine();
  if (rows.length !== plan || [summary, wstat, files].some((match) => match && Number(match[1]) !== plan)) {
    return unread('the plan disagrees with the assertions or the summary');
  }
  const failures = rows.filter((row) => row.failed);
  const passedRun = failures.length === 0 && !summary && verdict[1] === 'PASS' && passed;
  const failedRun = failures.length === 1 && ordinal && Number(ordinal[1]) === failures[0].number && verdict[1] === 'FAIL' && result.status === 1;
  if (!passedRun && !failedRun) return unread('the failures disagree with the summary or the exit status');
  const named = rows.filter(({ description }) => description === title);
  if (named.length !== 1) return { problems: [named.length ? `"${title}" matched ${named.length} assertions` : `"${title}" matched no assertion`] };
  const [{ number, failed, at: line }] = named;
  const next = lines[line + 1];
  if (failed ? next !== `# Failed test ${number}: "${title}"` : PGTAP_COMMENT.test(next)) return unread(`assertion ${number} continues on the next line`);
  if (failed && lines.filter((text) => text.startsWith(`# Failed test ${number}:`)).length !== 1) return unread(`assertion ${number} has more than one failure header`);
  if (failures.length && !failed) return { problems: [`assertion ${failures[0].number} failed, not "${title}"`] };
  return capturedSelection(single.file, title, failed, rows.length, number, plan);
}

const CARGO_SUMMARY = /^test result: (ok|FAILED)\. (\d+) passed; (\d+) failed; (\d+) ignored; 0 measured; \d+ filtered out; finished in \d+\.\d+s$/;

// The `tests=` value and counts of a cargo test run, read from its standard output as exactly one libtest block of the
// test `title`: a blank line, then either `running 0 tests`, a blank line, the summary and a blank line, or
// `running 1 test` and the test's row. A passed or ignored row is followed by a blank line, the summary and a blank line;
// a failed one by a blank line, `failures:`, a blank line, any captured text, `failures:`, the indented path, a blank
// line, the summary and a blank line. Captured text ends at the first line starting `test result: `, so text imitating
// libtest only makes a run unread. No test or an ignored one is `{ problems }`; a pass needs a recorded outcome of
// `exit 0` (`passed`) and a fail the command's exit 101; anything else is `{ cause }`, a fixed reason naming at most a
// line, so nothing of the output is returned.
function cargoOutcomes(result, single, title, cwd, passed) {
  const { lines, cause } = capturedLines(result, 'cargo test');
  if (!lines) return { cause };
  let at = 0;
  const unreadLine = () => unreadOutput('cargo test', `line ${at + 1}`);
  const take = (text) => {
    if (lines[at] !== text) return false;
    at++;
    return true;
  };
  // `expected` is the verdict and the passed, failed and ignored counts.
  const takeSummary = (expected) => {
    if (CARGO_SUMMARY.exec(lines[at] ?? '')?.slice(1).join(' ') !== expected) return false;
    at++;
    return true;
  };
  if (!take('')) return unreadLine();
  let word;
  if (take('running 0 tests')) {
    if (!take('') || !takeSummary('ok 0 0 0') || !take('')) return unreadLine();
  } else {
    if (!take('running 1 test')) return unreadLine();
    const head = `test ${title}`;
    word = /^ (?:- should panic )?\.\.\. (ok|FAILED|ignored(?:, .*)?)$/.exec(lines[at]?.startsWith(head) ? lines[at].slice(head.length) : '')?.[1];
    if (!word) return unreadLine();
    at++;
    if (!take('')) return unreadLine();
    if (word === 'FAILED') {
      if (!take('failures:') || !take('')) return unreadLine();
      const end = lines.findIndex((line, index) => index >= at && line.startsWith('test result: '));
      const closed = lines[end - 3] === 'failures:' && lines[end - 2] === `    ${title}` && lines[end - 1] === '';
      at = end === -1 ? lines.length : end;
      if (!closed || !takeSummary('FAILED 0 1 0')) return unreadLine();
    } else if (!takeSummary(word === 'ok' ? 'ok 1 0 0' : 'ok 0 0 1')) return unreadLine();
    if (!take('')) return unreadLine();
  }
  if (at !== lines.length) return unreadLine();
  if (!word) return { problems: [`"${title}" matched no executed test`] };
  if (word.startsWith('ignored')) return { problems: [`"${title}" was ignored`] };
  const failed = word === 'FAILED';
  if (failed ? result.status !== 101 : !passed) return unreadOutput('cargo test', 'the result disagrees with the exit status');
  return capturedSelection(single.file, title, failed, 1);
}

// The runners whose outcomes are read from captured standard output, by singleTestRun's runner name. pgTAP's output is
// never shown and its error output, where --debug logs go, is discarded; cargo's error output, which carries its compile
// errors, is shown live and its standard output printed after the run.
/** @type {Record<string, { stdio: import('node:child_process').StdioOptions, read: typeof pgTapOutcomes | typeof cargoOutcomes, shown?: boolean } | undefined>} */
const CAPTURED = {
  pgTAP: { stdio: ['inherit', 'pipe', 'ignore'], read: pgTapOutcomes },
  'cargo test': { stdio: ['inherit', 'pipe', 'inherit'], read: cargoOutcomes, shown: true },
};

// Appends `text` to the log, writing every byte, only into a single-link regular log inside the checkout's own real worklog
// folder, or, given `recorded`, the identity containedHomeWorklog returned, inside the home worklog folder that still has it,
// each checked before and after the open; throws otherwise, an error after any byte was written marked `partial`.
function appendContained(logFile, text, recorded) {
  const worklog = dirname(logFile);
  const claude = dirname(worklog);
  const realDirectory = (path) => {
    const stats = lstatSync(path);
    if (!stats.isDirectory()) throw new Error(`${path} is not a real directory`);
    return stats;
  };
  const folder = realDirectory(worklog);
  if (recorded) {
    if (folder.dev !== recorded.dev || folder.ino !== recorded.ino) throw new Error(`${worklog} was replaced`);
  } else {
    realDirectory(claude);
    // eslint-disable-next-line no-restricted-syntax -- plain realpath: trust, worklog redirection check, both sides plain from one path
    if (realpathSync(worklog) !== join(realpathSync(dirname(claude)), '.claude', 'worklog')) throw new Error(`${worklog} is outside the checkout`);
  }
  const named = lstatSync(logFile, { throwIfNoEntry: false });
  if (named && (!named.isFile() || named.nlink !== 1)) throw new Error(`${logFile} is not a single-link regular file`);
  const { O_WRONLY, O_APPEND, O_CREAT, O_EXCL, O_NOFOLLOW } = fsConstants;
  const fd = openSync(logFile, named ? O_WRONLY | O_APPEND | (O_NOFOLLOW ?? 0) : O_WRONLY | O_APPEND | O_CREAT | O_EXCL);
  let written = 0;
  try {
    const opened = fstatSync(fd);
    if (!sameFile(opened, named ?? opened) || !sameFile(lstatSync(logFile), opened)) throw new Error(`${logFile} changed as it was opened`);
    if (!recorded) realDirectory(claude);
    const after = realDirectory(worklog);
    if (after.dev !== folder.dev || after.ino !== folder.ino) throw new Error(`${worklog} was replaced`);
    const bytes = Buffer.from(text);
    try {
      while (written < bytes.length) written += writeSync(fd, bytes, written);
    } catch (error) {
      if (written) /** @type {Error & { partial?: boolean }} */ (error).partial = true;
      throw error;
    }
  } catch (error) {
    try { closeSync(fd); } catch { /* the error already thrown stands */ }
    throw error;
  }
  try {
    closeSync(fd);
  } catch (error) {
    if (written) Object.assign(/** @type {Error} */ (error), { partial: true, whole: true });
    throw error;
  }
}

// Runs the command under its time limit. Resolves `{ status, signal }` when it ends, `{ error }` when it cannot start, or,
// at the limit, `{ status: null, timedOut: true, ended }` with endTree's result, without waiting for the command's exit.
// A captured run ends once its standard output closes and also resolves `stdout`, what was retained of that output, and
// `overBound`: past MAX_REPORT_BYTES nothing is retained and the rest is drained, so the command runs to its own exit.
// When a captured command has exited but its output is still held open at the limit, `ended` is `{ exited: true }` with
// nothing confirmed or listed, and endTree never signals the exited command's ID, which another process may now hold.
// The command is never detached, so a terminal's Ctrl-C and SIGHUP reach it as they do an unlimited run.
function runBounded({ file, fileArgs, cwd, commandEnv, timeoutSeconds, single }) {
  return new Promise((resolve) => {
    const captured = single && CAPTURED[single.runner];
    let child;
    try {
      child = spawn(file, fileArgs, { cwd, env: commandEnv, stdio: captured ? captured.stdio : 'inherit', shell: false });
    } catch (error) {
      resolve({ error });
      return;
    }
    const finish = (result) => {
      clearTimeout(timer);
      resolve(result);
    };
    /** @type {Buffer[]} */
    const chunks = [];
    let retained = 0;
    let overBound = false;
    child.stdout?.on('data', (chunk) => {
      if (overBound) return;
      retained += chunk.length;
      if (retained <= MAX_REPORT_BYTES) chunks.push(chunk);
      else {
        overBound = true;
        chunks.length = 0;
      }
    });
    child.on('error', (error) => finish({ error }));
    if (captured) child.on('close', (status, signal) => finish({ status, signal, stdout: Buffer.concat(chunks), overBound }));
    else child.on('exit', (status, signal) => finish({ status, signal }));
    let exited = false;
    child.on('exit', () => {
      exited = true;
    });
    const timer = setTimeout(() => finish({ status: null, timedOut: true, ended: exited ? { exited, confirmed: false, remaining: [] } : endTree(/** @type {number} */ (child.pid), { run: (tool, toolArgs, options) => spawnSync(tool, toolArgs, /** @type {import('node:child_process').SpawnSyncOptionsWithStringEncoding} */ (options)) }) }), timeoutSeconds * 1000);
  });
}

function launch(prepared) {
  const { run, now, hrtime, file, fileArgs, commandEnv, single } = prepared;
  const started = now().toISOString();
  const startedTick = hrtime();
  // Past maxBuffer spawnSync ends the command, which record names.
  const captured = single && CAPTURED[single.runner];
  const stdio = captured ? { stdio: captured.stdio, maxBuffer: MAX_REPORT_BYTES } : { stdio: 'inherit' };
  const result = run(file, fileArgs, { ...stdio, shell: false, env: commandEnv });
  return record(prepared, result, started, startedTick);
}

async function launchBounded(prepared) {
  const { now, hrtime } = prepared;
  const started = now().toISOString();
  const startedTick = hrtime();
  const result = await runBounded(prepared);
  return record(prepared, result, started, startedTick);
}

// Clears the command's run folder and appends its receipt; returns `{ exitCode, signal, check, completed }`, the
// content-free summary the job history records and the instant the receipt gives for its end.
function record(prepared, result, started, startedTick) {
  const { run, env, cwd, platform, now, hrtime, output, label, command, exactTitles, single, timeoutSeconds, rerunReason, tempMode, logFile, homeJob, scope, before, folder, reportFolder, unavailable, commandEnv } = prepared;
  const elapsedMs = Number(hrtime() - startedTick) / 1e6;
  const completed = now().toISOString();
  const read = reportFolder && readReport(reportFolder);
  const cleared = folder ? clearRunFolder(folder, platform, read?.owned, result.timedOut) : { state: /** @type {string} */ (unavailable), names: [], survivors: [] };
  let outcome;
  let exitCode;
  let signal;
  let commandOutcome;
  const captured = single && CAPTURED[single.runner];
  if (captured?.shown && result.stdout?.length) output.log(String(result.stdout).replace(/\n$/, ''));
  if (result.timedOut) {
    outcome = `timed out after ${timeoutSeconds}s`;
    exitCode = 124;
    commandOutcome = 'timed-out';
    const { exited, confirmed, remaining } = result.ended;
    if (exited) output.error(`run-log: timed out after ${timeoutSeconds}s; the command had already exited and its output was still held open`);
    else output.error(confirmed ? `run-log: timed out after ${timeoutSeconds}s; ended the command and the processes still under it` :
      `run-log: timed out after ${timeoutSeconds}s; could not confirm that the command and the processes under it ended${remaining.length ? `; check: ${remaining.join(', ')}` : ''}`);
  } else if (result.error?.code === 'ENOBUFS' && captured) {
    // spawnSync ended the command when its output passed maxBuffer: the run failed, and the logger, which sent that
    // signal, does not end by it. A command that exited before the signal reached it reports its own status and no
    // signal; that exit is recorded as any other, and the unread outcomes then fail the selection.
    if (result.signal) {
      outcome = `killed by ${result.signal}`;
      exitCode = 1;
      commandOutcome = 'killed';
    } else {
      outcome = `exit ${result.status}`;
      exitCode = result.status;
      commandOutcome = result.status;
    }
    output.error(`run-log: the command's output passed the ${MAX_REPORT_BYTES}-byte bound, so run-log ended it`);
  } else if (result.error) {
    outcome = `spawn failed (${result.error.code ?? result.error.message})`;
    exitCode = 127;
    commandOutcome = 'spawn-failed';
  } else if (result.status === null) {
    outcome = `killed by ${result.signal}`;
    signal = result.signal;
    commandOutcome = 'killed';
  } else {
    outcome = `exit ${result.status}`;
    exitCode = result.status;
    commandOutcome = result.status;
  }
  const kept = /^(failed|unavailable)-/.test(cleared.state);
  if (kept || (tempMode === 'strict' && cleared.state !== 'empty' && cleared.state !== 'empty-unchecked')) {
    const shown = cleared.names.slice(0, LEFTOVERS_SHOWN).join(', ');
    const more = cleared.names.length > LEFTOVERS_SHOWN ? ` and ${cleared.names.length - LEFTOVERS_SHOWN} more` : '';
    output.error(`run-log: temporary folder ${folder ?? '(none)'} ${cleared.state}${shown ? `; left: ${shown}${more}` : ''}${cleared.survivors.length ? `; still running: ${cleared.survivors.join(', ')}` : ''}`);
    // The receipt records the failure run-log returns, so a hook never reuses it as a pass.
    if (exitCode === 0) {
      exitCode = 1;
      outcome = 'exit 1';
    }
  }
  const exact = exactTitles.length > 0;
  let outcomes = captured ? captured.read(result, single, exactTitles[0], cwd, outcome === 'exit 0') : read ? recordedOutcomes(read, result, cwd, exact, single) : {};
  if (outcomes.cause) output.error(`run-log: test outcomes unread: ${outcomes.cause}`);
  const selectionProblems = captured ? outcomes.problems ?? (outcomes.field ? [] : ['the test outcomes are unread']) :
    exact ? exactSelectionProblems(exactTitles, outcomes.executed) : [];
  if (!captured && single) {
    const selected = singleTestOutcomes(outcomes, single, cwd, outcome === 'exit 0');
    selectionProblems.push(...selected.problems);
    // A Vitest or Playwright selection it cannot trust records no outcomes.
    outcomes = selectionProblems.length ? {} : { ...outcomes, field: selected.field };
  }
  if (selectionProblems.length) {
    output.error(`run-log: exact test selection failed: ${selectionProblems.join('; ')}`);
    // As with a kept temporary folder, the receipt records the failure run-log returns.
    if (exitCode === 0) {
      exitCode = 1;
      outcome = 'exit 1';
    }
  }
  const state = renderState(before, snapshot(run, env));
  const recordedCommand = escapeReceiptField(command);
  const recordedReason = escapeReceiptField(rerunReason);
  const line = `- ${started} | ${label} | \`${recordedCommand}\` | ${outcome} | completed=${completed} | elapsedMs=${elapsedMs} | rerunReason=\`${recordedReason}\` | temp=${cleared.state} | tests=${outcomes.field ?? 'unread'} | scope=${scope} | ${state}`;
  let receiptWritten = false;
  try {
    // A home job's folder is contained before the log opens, and each write checks it is still the folder contained.
    const recorded = homeJob ? containedHomeWorklog(homeJob) : undefined;
    if (!recorded) mkdirSync(dirname(logFile), { recursive: true });
    const appendReceipt = (text) => (recorded ? appendContained(logFile, text, recorded) : appendFileSync(logFile, text));
    if (outcomes.reasons) {
      try {
        const gitEnv = Object.fromEntries(Object.entries(commandEnv).filter(([key]) => key.toUpperCase() !== 'GIT_INDEX_FILE'));
        if (run('git', ['check-ignore', '--', logFile], { encoding: 'utf8', env: gitEnv, ...(homeJob && { cwd: homeJob.home }) })?.status !== 0) throw new Error('the log is not a Git-ignored file');
        appendContained(logFile, `${line}\n  reasons: \`${escapeReceiptField(outcomes.reasons)}\`\n`, recorded);
      } catch (refusal) {
        if (/** @type {{ partial?: boolean }} */ (refusal)?.partial) throw refusal;
        output.error(`run-log: reasons line not written (${/** @type {NodeJS.ErrnoException} */ (refusal)?.code ?? /** @type {Error} */ (refusal)?.message})`);
        appendReceipt(`${line}\n`);
      }
    } else appendReceipt(`${line}\n`);
    receiptWritten = true;
    output.log(line);
  } catch (error) {
    // A close that failed after every byte was written left a whole receipt, which the check summary counts as written.
    receiptWritten ||= /** @type {{ whole?: boolean }} */ (error)?.whole === true;
    output.error(`run-log: could not write receipt (${/** @type {NodeJS.ErrnoException} */ (error)?.code ?? /** @type {NodeJS.ErrnoException} */ (error)?.message ?? error})`);
    if (exitCode === 0) exitCode = 1;
  }
  const receiptOutcome = typeof commandOutcome === 'string' ? commandOutcome : Number(/^exit (\d+)$/.exec(outcome)?.[1]);
  const check = {
    started,
    elapsedMs: Math.round(elapsedMs),
    command: commandOutcome,
    receipt: receiptWritten ? receiptOutcome : 'not-written',
    ...(outcomes.counts && { tests: outcomes.counts }),
    ...(before.head && { head: before.head }),
    ...(before.diff && { diff: before.diff }),
    ...(receiptWritten && { evidence: createHash('sha256').update(line).digest('hex').slice(0, 16) }),
  };
  return { exitCode, signal, check, completed };
}

export function main(args = process.argv.slice(2), dependencies = {}) {
  const prepared = prepare(args, dependencies);
  if (prepared.finished) return prepared.finished;
  return launch(prepared);
}

if (import.meta.main) {
  // Recorders stay registered from before preparation until after the receipt, so an interrupt never ends the logger
  // mid-preparation or before the receipt, and the fingerprint's scratch folder is always removed. An interrupt that
  // ends a Git call of preparation finishes the run there, with that signal. Preparation is synchronous, so one
  // event-loop turn after it delivers a signal that reached the logger meanwhile: the logger then abandons the run.
  // Neither spawnSync nor the bounded run forwards a signal sent to the logger alone, so one arriving after that turn lets
  // the command run to its end, or its limit; the logger clears its folder, writes its receipt, then ends by that signal,
  // which a further turn delivers.
  let received;
  const record = (name) => {
    received ??= name;
  };
  process.on('SIGINT', record);
  process.on('SIGHUP', record);
  const prepared = prepare(undefined, undefined, true);
  await new Promise((resolve) => setImmediate(resolve));
  let exitCode;
  let resultSignal;
  if (prepared.finished) ({ exitCode, signal: resultSignal } = prepared.finished);
  else if (received) abandon(prepared);
  else {
    // Imported here, not at the top, so a copy of this script without the history module (a hook's pinned copy) still runs.
    // The recorder never throws and prints its own failure line; exit codes and the receipt are unaffected.
    // The job is the one the run started on: a command that switches branch cannot move its check record to another job.
    const branch = git(prepared.run, ['symbolic-ref', '--quiet', 'HEAD'])?.trim() || null;
    let history;
    try {
      history = await import('./lib/job-history.mjs');
      history.recordJobEvent('verify', { root: prepared.root || prepared.cwd, branch });
    } catch {
      process.stderr.write('job history: not recorded (verify): module-unavailable\n');
    }
    const launched = prepared.timeoutSeconds ? await launchBounded(prepared) : launch(prepared);
    ({ exitCode, signal: resultSignal } = launched);
    if (history) history.recordJobEvent('check', { root: prepared.root || prepared.cwd, branch, check: launched.check }, { now: () => new Date(launched.completed) });
    else process.stderr.write('job history: not recorded (check): module-unavailable\n');
    await new Promise((resolve) => setImmediate(resolve));
  }
  process.off('SIGINT', record);
  process.off('SIGHUP', record);
  // Exiting drops what a pipe has not yet taken. An empty write's callback runs once every earlier write is done, or with
  // the error when the reader closed, which the listener keeps from ending the logger with a stack trace. The recorders
  // are off by now, so an interrupt still ends a logger whose reader has stalled.
  process.stdout.on('error', () => {});
  await new Promise((resolve) => process.stdout.write('', resolve));
  const signal = resultSignal ?? received;
  if (signal) {
    process.kill(process.pid, signal);
    process.exit(128 + constants.signals[signal]);
  }
  process.exit(exitCode);
}
