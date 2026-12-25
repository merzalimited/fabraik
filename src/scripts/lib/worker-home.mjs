// worker-home.mjs — makes Git safe in a process that works from a worker's Home, and judges that Home.
//
// It imports only `node:` modules, so it can be sent whole to a worker.

import { spawnSync } from 'node:child_process';
import { lstatSync, realpathSync } from 'node:fs';
import { join } from 'node:path';

// The only folders a program is taken from, in the order Git is looked for.
const PROGRAM_FOLDERS = ['/usr/bin', '/bin', '/usr/local/bin', '/opt/homebrew/bin'];
const GIT_TIMEOUT_MS = 60_000;

// One Git run: its exit status and output. The status is null where it did not exit, or printed to stderr, since a
// read that only warns may be incomplete.
function runGit(args, env = process.env) {
  const { status, stdout, stderr, error } = spawnSync('git', args, { encoding: 'utf8', env, timeout: GIT_TIMEOUT_MS });
  return error || stderr !== '' ? { status: null, stdout: '' } : { status, stdout };
}

function isOwnCheckout(home) {
  try {
    // eslint-disable-next-line no-restricted-syntax -- plain realpath: not-windows, secureHomeGit refuses Windows first
    return realpathSync(home) === home && lstatSync(join(home, '.git')).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Secures this process's own environment, so every program it starts later inherits it. Call it before any program.
 * @param {string} home
 * @returns {'platform' | 'home-commit' | undefined}
 */
export function secureHomeGit(home) {
  if (process.platform !== 'darwin' && process.platform !== 'linux') return 'platform';
  if (!isOwnCheckout(home)) return 'home-commit';
  // BOARD_TOOLKIT_GH replaces the `gh` command, and DEVELOPER_DIR redirects Apple's /usr/bin/git.
  for (const name of Object.keys(process.env)) {
    if (name.startsWith('GIT_') || name === 'BOARD_TOOLKIT_GH' || name === 'DEVELOPER_DIR') delete process.env[name];
  }
  Object.assign(process.env, { GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_OPTIONAL_LOCKS: '0' });
  // A Git older than 2.45 refuses --no-lazy-fetch.
  const chosen = PROGRAM_FOLDERS.find((folder) => spawnSync(join(folder, 'git'), ['--no-lazy-fetch', 'version'], { timeout: GIT_TIMEOUT_MS }).status === 0);
  if (chosen === undefined) return 'platform';
  // Later callers start plain `git`, so the folder that passed comes first: Apple's can be older than Homebrew's.
  process.env.PATH = [chosen, ...PROGRAM_FOLDERS.filter((folder) => folder !== chosen)].join(':');
  // core.worktree and .git/commondir can each point Git at another checkout or store, which would vouch for this one.
  const { status, stdout } = runGit(['-C', home, 'rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir']);
  return status === 0 && stdout === `${home}\n${join(home, '.git')}\n` ? undefined : 'home-commit';
}

/**
 * Whether `home` is on `main` at `commit` with no change. Call it only after secureHomeGit(home) passed.
 * @param {string} home
 * @param {string} commit
 * @returns {'home-commit' | 'home-changed' | undefined}
 */
export function reviewedHomeProblem(home, commit) {
  const head = runGit(['-C', home, 'rev-parse', 'HEAD', '--symbolic-full-name', 'HEAD']);
  if (head.status !== 0 || head.stdout !== `${commit}\nrefs/heads/main\n`) return 'home-commit';
  // Status would run a configured filter or file monitor. They are overridden rather than refused, because Git Large
  // File Storage installs a filter for the whole account even where no file uses it.
  const filters = runGit(['-C', home, 'config', '--name-only', '-z', '--get-regexp', '^filter\\..*\\.(clean|process)$']);
  // Exit 1 means no filter is configured.
  if (filters.status !== 0 && filters.status !== 1) return 'home-changed';
  const overrides = [['core.fsmonitor', 'false'], ['core.hooksPath', '/dev/null'],
    ...filters.stdout.split('\0').filter(Boolean).map((name) => [name, ''])];
  const env = {
    ...process.env,
    GIT_CONFIG_COUNT: String(overrides.length),
    ...Object.fromEntries(overrides.flatMap(([key, value], i) => [[`GIT_CONFIG_KEY_${i}`, key], [`GIT_CONFIG_VALUE_${i}`, value]])),
  };
  const state = runGit(['-C', home, 'status', '--porcelain', '-z', '--untracked-files=normal', '--ignore-submodules=dirty'], env);
  return state.status === 0 && state.stdout === '' ? undefined : 'home-changed';
}
