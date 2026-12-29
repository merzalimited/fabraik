// worker-preparation.mjs — prepares or retires a placed worker job. worker-home.mjs imports it from the verified
// copy of the reviewed commit, never from the live Home, in a process secureHomeGit has made safe.

import { lstatSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { longRealpath } from './factory-sync.mjs';
import { checkWorktreeDestination, main as resumeStart, npmScriptsOff, RESUME_START_EXIT } from './resume-start.mjs';
import { localHomeProject } from './home-project.mjs';
import { reviewedHomeProblem, runGit, workerGitEnvironment } from './worker-home.mjs';

// The preflight's words may hold a credential, and the Coordinator refuses a reply that comes with any.
const SILENT = { log() {}, error() {} };

// Whether `clone` is its own real folder and passes the job's own startup preflight against the project list in `pin`.
/** @param {{ home: string, pin: string, project: string, card: string, clone: string }} job */
async function isSoundClone({ home, pin, project, card, clone }) {
  try {
    // The preflight follows a link in either place.
    if (longRealpath(clone) !== clone || !lstatSync(join(clone, '.git')).isDirectory()) return false;
    const exit = await resumeStart(['--home-job', project, card, 'claude', '--preflight-only'], { output: SILENT, home: { cwd: home, listHome: pin } });
    return exit === RESUME_START_EXIT.ordinary;
  } catch {
    return false;
  }
}

/** @param {string} home @param {string} project @param {string} card */
function isDestinationFree(home, project, card) {
  try {
    checkWorktreeDestination(home, ['worktrees', project, `job-${card}`], process.platform);
    return true;
  } catch {
    return false;
  }
}

// Whether `clone` has the branch `job/<card>`, or one Git cannot hold beside it: `job`, or any below `job/<card>/`.
/** @param {string} clone @param {string} card */
function hasJobBranch(clone, card) {
  const { status, stdout } = runGit(['-C', clone, 'for-each-ref', '--format=%(refname)', 'refs/heads/job']);
  if (status !== 0) throw new Error('the job branches could not be read');
  const branch = `refs/heads/job/${card}`;
  return stdout.split('\n').some((ref) => ref === 'refs/heads/job' || ref === branch || ref.startsWith(`${branch}/`));
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

// The variables the Claude Code settings file at `path` sets, none where there is no such file.
/** @param {string} path */
function settingsEnv(path) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return {};
    throw error;
  }
  const settings = JSON.parse(text);
  if (!isRecord(settings)) throw new Error('the settings are not an object');
  const { env = {} } = settings;
  if (!isRecord(env)) throw new Error('the settings env is not an object');
  return env;
}

// Whether the environment Claude Code gives a job of `home` turns npm install scripts off. Its settings files are read in
// its own order, the last one winning; one that cannot be read leaves the answer unknown, which is a no.
/** @param {string} home */
function settingsTurnScriptsOff(home) {
  try {
    return npmScriptsOff(Object.assign({}, ...[
      join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'settings.json'),
      join(home, '.claude', 'settings.json'),
      join(home, '.claude', 'settings.local.json'),
    ].map(settingsEnv)));
  } catch {
    return false;
  }
}

// The commit of main in `folder` where its fetched main is the same one, else undefined, a missing ref included.
/** @param {string} folder */
function updatedMain(folder) {
  const [main, fetched] = ['refs/heads/main', 'refs/remotes/origin/main'].map((ref) => {
    const { status, stdout } = runGit(['-C', folder, 'rev-parse', '--verify', `${ref}^{commit}`]);
    return status === 0 ? stdout.trimEnd() : undefined;
  });
  return main === fetched ? main : undefined;
}

/**
 * The verdict on preparing a job of `project`: ready, with the commits it read, or a refusal code. `pin` is the copy this
 * module runs from.
 * @param {{ home: string, pin: string, project: string, card: string, commit: string }} job
 */
export async function prepareWorkerJob({ home, pin, project, card, commit }) {
  const refused = (/** @type {string} */ code) => ({ ready: false, code });
  const clone = join(home, 'projects', project);
  if (!await isSoundClone({ home, pin, project, card, clone })) return refused('clone');
  if (!isDestinationFree(home, project, card)) return refused('destination');
  if (hasJobBranch(clone, card)) return refused('branch');
  if (!settingsTurnScriptsOff(home)) return refused('npm-scripts');
  const homeMain = updatedMain(home);
  if (homeMain === undefined) return refused('home-update');
  const cloneMain = updatedMain(clone);
  if (cloneMain === undefined) return refused('clone-update');
  // Last, so that a Home changed while preparation ran is refused.
  const problem = reviewedHomeProblem(home, commit);
  return problem ? refused(problem) : { ready: true, commit, homeMain, cloneMain };
}

// Only the clone preflight is common to preparation and retirement. A failed Git read never proves absence.
export async function retireWorkerJob(job) {
  const { home, pin, project, card, expected } = job;
  const root = join(home, 'projects', project);
  if (!await isSoundClone({ ...job, clone: root })) return { retired: false, code: 'clone' };
  const { repository, repositoryId, root: listed } = localHomeProject({ home, listHome: pin, name: project });
  const worktree = join(home, 'worktrees', project, `job-${card}`);
  const env = workerGitEnvironment(lstatSync(worktree, { throwIfNoEntry: false }) ? worktree : root);
  if (!env || !repositoryId || listed !== root) return { retired: false, code: 'clone' };
  const git = (args) => {
    const result = runGit(['-C', root, ...args], env);
    if (result.status !== 0) throw new Error('worker Git failed');
    return result.stdout;
  };
  const { retireWorkerCheckout } = await import('./herdr-cleanup.mjs');
  return retireWorkerCheckout({ ...job, address: expected.address, root, repository, repositoryId, worktree, git });
}
