// candidate.mjs here | run <name> [arguments]: lay the installed layout from src/ over this checkout (GitHub Actions only), or run `tree:<name>` in a temporary composed copy of it.
// Exits with the command's own status; 1 when a clone or install fails, 2 for a usage error, a refused composition, an invalid test selection, worker count or test command, 128 plus the signal number when interrupted.
// Recurring cost: each successful `run` pays for one local clone, one copy of the worktree and one npm install, two for a site command.

import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { availableParallelism, constants, tmpdir } from 'node:os';
import { delimiter, dirname, isAbsolute, join, matchesGlob, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { gitEnvironment, longRealpath, readManifest, REGION_END, REGION_START, regionText, replaceRegion } from '../../src/scripts/lib/factory-sync.mjs';
import { checkContained, kindOf } from '../../src/scripts/lib/runtimes.mjs';
import { sourcePath } from '../lib/factory-commit.mjs';
import { testWorkers } from '../lib/test-workers.mjs';

const CHECKOUT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const USAGE = 'usage: candidate.mjs here | candidate.mjs run <name> [arguments], where package.json holds a tree:<name> script';
const INSTALL = ['ci', '--ignore-scripts', '--prefer-offline'];
const SITE_COMMANDS = new Set(['docs:build', 'docs:preview', 'lint:site']);
// The suites whose test files candidate runs through node directly, so it can set how many run at once.
/** @type {Map<string, 'standalone' | 'installed'>} */
const TEST_SUITES = new Map([['test:scripts', 'standalone'], ['test:installed', 'installed']]);
const TEST_COMMAND = /^node --test --test-concurrency=2 "([^"]+)"$/;
// These Node test options can take the next argument as their value instead of a file.
const TEST_VALUES = Object.fromEntries([
  'test-name-pattern', 'test-skip-pattern', 'test-reporter', 'test-reporter-destination', 'test-concurrency',
  'test-timeout', 'test-shard', 'test-global-setup', 'test-rerun-failures', 'test-random-seed', 'test-isolation',
  'experimental-test-isolation', 'experimental-test-tag-filter', 'test-coverage-branches', 'test-coverage-functions',
  'test-coverage-lines', 'test-coverage-include', 'test-coverage-exclude',
].map((name) => [name, /** @type {const} */ ({ type: 'string' })]));
const WINDOWS = process.platform === 'win32';
const KILL_AFTER_MS = 5000;

class Refusal extends Error {}

/** @param {string} root @param {string[]} args @param {{ env?: NodeJS.ProcessEnv, input?: string }} [options] */
function git(root, args, { env = gitEnvironment(), input } = {}) {
  const run = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', env, input, maxBuffer: 64 * 1024 * 1024 });
  if (run.error || run.status !== 0) {
    const subcommand = args.find((arg) => !arg.startsWith('-'));
    throw new Error(`git ${subcommand} failed: ${run.error?.message ?? (run.stderr.trim() || run.signal || `exit ${run.status}`)}`);
  }
  return run.stdout;
}

// The bytes of a regular file under no symlinked directory, or undefined where nothing stands at the path.
function bytesAt(root, path) {
  checkContained(root, path);
  const stat = lstatSync(join(root, path), { throwIfNoEntry: false });
  if (!stat) return undefined;
  if (!stat.isFile()) throw new Error(`${path} is ${kindOf(stat)}, not a regular file`);
  return readFileSync(join(root, path));
}

function withRegion(own, region, path) {
  if (own.split('\n').some((line) => line === REGION_START || line === REGION_END)) return replaceRegion(own, region, path);
  const separator = own === '' ? '' : own.endsWith('\n') ? '\n' : '\n\n';
  return `${own}${separator}${REGION_START}\n${region}${REGION_END}\n`;
}

// Every file the composition writes. It throws on the first unsafe or unexpected path and writes nothing.
function plannedCopies(root) {
  return readManifest(root).entries.map((entry) => {
    const { path } = entry;
    const source = sourcePath(path);
    const shared = bytesAt(root, source);
    if (shared === undefined) throw new Error(`${path}: its source ${source} is missing`);
    const held = bytesAt(root, path);
    const data = 'region' in entry
      ? Buffer.from(withRegion(held?.toString('utf8') ?? '', regionText(shared.toString('utf8'), source), path))
      : shared;
    if (held !== undefined && !held.equals(data)) {
      throw new Error(`${path}: the file there differs from ${source} and would be replaced; delete it or make it match its source`);
    }
    return { path, data, executable: entry.executable === true };
  });
}

function compose(root) {
  let copies;
  try {
    copies = plannedCopies(root);
  } catch (error) {
    throw new Refusal(`nothing was composed: ${/** @type {Error} */ (error).message}`, { cause: error });
  }
  for (const { path, data, executable } of copies) {
    const full = join(root, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, data);
    chmodSync(full, executable ? 0o755 : 0o644);
  }
  // --chmod records the mode where the disk cannot hold it, as on Windows; --force stages a copy an ignore rule covers.
  for (const executable of [true, false]) {
    const paths = copies.filter((copy) => copy.executable === executable).map(({ path }) => path);
    git(root, ['--literal-pathspecs', 'add', '--force', `--chmod=${executable ? '+' : '-'}x`, '--pathspec-from-file=-', '--pathspec-file-nul'], { input: paths.join('\0') });
  }
}

// Clones the checkout and gives the clone its tracked and untracked files as they are on disk, staged. Git lists them
// through a copy of the index that writes its objects into the clone, so the checkout's own index and objects stay as
// they are, and a file deleted on disk or now behind a symlink is not listed.
function cloneWorktree(tree) {
  git(CHECKOUT, ['clone', '--quiet', '--shared', '--no-checkout', '--template=', CHECKOUT, tree]);
  const index = join(tree, '.git', 'index');
  copyFileSync(git(CHECKOUT, ['rev-parse', '--path-format=absolute', '--git-path', 'index']).replace(/\r?\n$/, ''), index);
  git(CHECKOUT, ['add', '--all'], { env: { ...gitEnvironment(), GIT_INDEX_FILE: index, GIT_OBJECT_DIRECTORY: join(tree, '.git', 'objects') } });
  for (const path of git(tree, ['ls-files', '-z']).split('\0').filter(Boolean)) {
    const [from, to] = [join(CHECKOUT, path), join(tree, path)];
    mkdirSync(dirname(to), { recursive: true });
    if (lstatSync(from).isSymbolicLink()) {
      // Node would look for the target in the copy, where it may not exist yet.
      symlinkSync(readlinkSync(from), to, existsSync(from) && statSync(from).isDirectory() ? 'dir' : 'file');
    } else copyFileSync(from, to);
  }
  git(tree, ['add', '--all']);
}

// npm puts the checkout's node_modules/.bin on PATH, where a package the clone lacks would be found.
function commandEnvironment() {
  const env = gitEnvironment();
  for (const name of Object.keys(env).filter((key) => key.toUpperCase() === 'PATH')) {
    env[name] = env[name]?.split(delimiter).filter((folder) => !/[\\/]node_modules[\\/]\.bin[\\/]?$/.test(folder)).join(delimiter);
  }
  return env;
}

const signalStatus = (signal) => 128 + constants.signals[signal];

function selectedTest(tree, pattern, operand) {
  const path = operand.split(sep).join('/').replace(/^\.\//, '');
  // Node expands file arguments as globs and can silently drop a missing file from a mixed selection.
  let cause;
  try {
    if (!isAbsolute(path) && !path.split('/').includes('..') && !/[\\*?[\]{}]|[!+@]\(/.test(path) && matchesGlob(path, pattern)) {
      checkContained(tree, path);
      if (lstatSync(join(tree, path)).isFile()) return path;
    }
  } catch (error) {
    cause = error;
  }
  throw new Refusal(`${operand}: expected a literal regular file in the composed suite ${pattern} without symlinks`, { cause });
}

// Check workers and the package command before copying. Selected files may exist only after composition.
function testCommand(name, committed, args) {
  const kind = TEST_SUITES.get(name);
  if (kind === undefined) return undefined;
  const processors = availableParallelism();
  let workers;
  try {
    workers = testWorkers(kind, process.env, processors);
  } catch (error) {
    throw new Refusal(/** @type {Error} */ (error).message, { cause: error });
  }
  const pattern = typeof committed === 'string' ? TEST_COMMAND.exec(committed)?.[1] : undefined;
  if (pattern === undefined) throw new Refusal(`tree:${name} must read node --test --test-concurrency=2 "<pattern>" for candidate to set its test workers`);
  const override = process.env.FABRAIK_TEST_CONCURRENCY;
  console.error(`candidate: tree:${name} runs up to ${workers} test files at once (${override === undefined ? `${processors} logical processors` : `FABRAIK_TEST_CONCURRENCY=${override}`})`);
  const { tokens, positionals } = parseArgs({ args, options: TEST_VALUES, strict: false, tokens: true });
  const flags = [];
  for (const token of tokens) {
    if (token.kind !== 'option') continue;
    if (Object.hasOwn(TEST_VALUES, token.name) && token.value === undefined) throw new Refusal(`${token.rawName} needs a value`);
    if (token.name !== 'test-concurrency') flags.push(token.value === undefined ? token.rawName : `${token.rawName}=${token.value}`);
  }
  return (tree) => {
    const files = positionals.length ? positionals.map((path) => selectedTest(tree, pattern, path)) : [pattern];
    return ['--test', ...flags, `--test-concurrency=${workers}`, ...files];
  };
}

async function runCheck(name, committed, args) {
  const suite = testCommand(name, committed, args);
  let interruptedBy;
  let endCommand = (/** @type {NodeJS.Signals} */ _signal) => {};
  for (const signal of /** @type {NodeJS.Signals[]} */ (['SIGINT', 'SIGTERM', 'SIGHUP'])) {
    process.on(signal, () => {
      interruptedBy ??= signal;
      endCommand(signal);
    });
  }

  // The command leads a process group of its own, so an interrupt ends it, its shell and what they started.
  const start = (command, commandArgs, options) => new Promise((settle, reject) => {
    const child = spawn(command, commandArgs, { ...options, stdio: 'inherit', detached: !WINDOWS });
    const end = (signal) => {
      if (WINDOWS) {
        // Once npm has exited, Windows may give its process number to another process.
        if (child.exitCode === null && child.signalCode === null) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
        return;
      }
      try {
        process.kill(-/** @type {number} */ (child.pid), signal);
      } catch (error) {
        // ESRCH is an empty group; macOS answers EPERM for one whose members have all exited.
        if (!['ESRCH', 'EPERM'].includes(/** @type {NodeJS.ErrnoException} */ (error).code ?? '')) throw error;
      }
    };
    let timer;
    child.once('error', (error) => reject(new Error(`${command} could not be started: ${error.message}`)));
    child.once('spawn', () => {
      endCommand = (signal) => {
        end(signal);
        timer ??= setTimeout(end, KILL_AFTER_MS, 'SIGKILL');
      };
    });
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      if (interruptedBy) end('SIGKILL');
      settle(interruptedBy ? signalStatus(interruptedBy) : code ?? signalStatus(signal));
    });
  });

  // npm.cmd needs a shell on Windows, so npm's script runs under this Node there.
  const npm = (npmArgs, options) => WINDOWS
    ? start(process.execPath, [process.env.npm_execpath ?? join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'), ...npmArgs], options)
    : start('npm', npmArgs, options);

  const folder = mkdtempSync(join(longRealpath(tmpdir()), 'fabraik-candidate-'));
  try {
    const tree = join(folder, 'tree');
    cloneWorktree(tree);
    compose(tree);
    const testArgs = suite?.(tree);
    const options = { cwd: tree, env: commandEnvironment() };
    for (const install of [INSTALL, ...(SITE_COMMANDS.has(name) ? [[...INSTALL, '--prefix', 'docs-site']] : [])]) {
      const status = await npm(install, options);
      if (interruptedBy) return status;
      if (status !== 0) throw new Error(`npm ${install.join(' ')} failed with exit ${status}, so tree:${name} did not run`);
    }
    return await (testArgs ? start(process.execPath, testArgs, options) : npm(['run', `tree:${name}`, '--', ...args], options));
  } finally {
    // A process ended a moment ago can still hold a file.
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

async function main(/** @type {string[]} */ [command, ...args]) {
  if (command === 'here' && args.length === 0) {
    if (process.env.GITHUB_ACTIONS !== 'true') throw new Refusal('`here` writes into this checkout, so it runs only where GITHUB_ACTIONS is true; use `run <name>` elsewhere');
    compose(CHECKOUT);
    return 0;
  }
  const [name, ...passedOn] = args;
  const { scripts = {} } = JSON.parse(readFileSync(join(CHECKOUT, 'package.json'), 'utf8'));
  if (command !== 'run' || !Object.hasOwn(scripts, `tree:${name}`)) throw new Refusal(USAGE);
  return runCheck(name, scripts[`tree:${name}`], passedOn);
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  console.error(`candidate: ${/** @type {Error} */ (error).message}`);
  process.exitCode = error instanceof Refusal ? 2 : 1;
}
