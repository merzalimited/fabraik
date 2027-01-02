// home-project.mjs — one listed project of a home, resolved from the home's own project list.
//
// homeProjectUse is the one lookup that answers whether a home's project may be used: usable, refused or unlisted.
// Board reads, board moves and coordinator actions resolve a project's unique entry in `.agents/home-projects.json`
// and verify its clone's origin. Coordinator actions also require `"coordinated": true`. The enrollment report
// checks those prerequisites independently. registeredWorktree refuses a job checkout Git does not register for the clone.
// A launch also requires launchableEntry; inventory and lookup still read an entry that records no repositoryId.
// jobSecurityProfile resolves the one security profile a listed project's job is reviewed under.

import { lstatSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, sep } from 'node:path';
import { gitEnvironment, githubRepositoryOf, longRealpath } from './factory-sync.mjs';
import { ghExec } from './gh-exec.mjs';
import { FULL_COMMIT, JOB_BRANCH_REF, parseWorktreeList, sameFolder } from './job-cards.mjs';
import { defaultRunner, originRepository, readFetchedSettings, readOrigin, readSettingsAt, settingsModeAt } from './merge-evidence.mjs';
import { gitExecutable } from './posix-shell.mjs';
import { cardKindsProblem, parseCardKinds } from './tracker.mjs';

/** @typedef {import('./board.mjs').BoardIdentity} BoardIdentity */

const GITHUB_NAME = /^[A-Za-z0-9._-]+$/;
const GITHUB_REPOSITORY = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
const OWNER_TYPES = new Map([['User', 'user'], ['Organization', 'organization']]);

// The `<owner>/<name>` an origin names on github.com, in SCP or URL form.
export function deliveryOriginSlug(origin) {
  const scp = /^(?:[^/@:\s]+@)?github\.com:\/?([^/]+\/[^/]+)$/i.exec(origin);
  if (scp) return scp[1].replace(/\.git$/i, '');
  const parsed = new URL(origin);
  if (parsed.hostname.toLowerCase() !== 'github.com' || parsed.port) {
    throw new Error('Delivery stopped: the origin is not an explicit github.com repository.');
  }
  return parsed.pathname.slice(1).replace(/\.git$/i, '');
}

// Job names and their wait timers share this project key.
export const projectKey = (path) => basename(path).toLowerCase().replace(/[^a-z0-9_-]/g, '-').slice(0, 16);

// A name `check-enrollment --project`, `check-worker --project` and `prepare-worker --project` accept: not blank, not an option, and free of control
// and formatting characters.
export const checkableProjectName = (name) => name.trim() !== '' && !name.startsWith('-') && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(name);

// A project name quoted on one line for a message, its control and formatting characters escaped.
const shownName = (name) => JSON.stringify(name).replace(/[\p{Cf}\p{Zl}\p{Zp}\x7f-\x9f]/gu, (c) => `\\u{${/** @type {number} */ (c.codePointAt(0)).toString(16)}}`);

// A name a full Claude Code startup puts in a job folder path, so it stays a valid folder name on every platform.
export const portableProjectName = (name) => /^[A-Za-z0-9._-]+$/.test(name) && !name.endsWith('.')
  && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name);

// A path that does not exist yet is compared as written, so one entry not yet cloned leaves the others usable.
// The native lookup expands a Windows 8.3 short name such as RUNNER~1 to the long form git prints; plain realpath does not.
function realPath(path) {
  try {
    return realpathSync.native(path);
  } catch {
    return path;
  }
}

const projectListPath = (home) => join(home, '.agents', 'home-projects.json');

// The list as the verify-green hook recognises a home: a regular file under a real `.agents` folder.
function readList(home, listPath, refuse, parse = projectsFromListBytes) {
  const agents = dirname(listPath);
  for (const [path, regular] of [[agents, 'isDirectory'], [listPath, 'isFile']]) {
    let stat;
    try {
      stat = lstatSync(path);
    } catch {
      throw refuse(`${home} is not a home: ${path} does not exist`);
    }
    if (stat.isSymbolicLink()) throw refuse(`${path} is a symbolic link, so ${home} is not a home`);
    if (!stat[regular]()) throw refuse(`${home} is not a home: ${path} is not a ${regular === 'isFile' ? 'file' : 'folder'}`);
  }
  return parse(readFileSync(listPath, 'utf8'), refuse, home);
}

/** @typedef {{ labels: Record<string, string>, types?: Record<string, string> }} CardKinds */
/** @typedef {HomeProjectEntry & { repositoryId: string }} LaunchableEntry */
/** @typedef {{ name: string, path: string, repository: string, repositoryId?: string, cardKinds?: CardKinds, board: { owner: string, project: number }, coordinated?: boolean }} HomeProjectEntry */

/**
 * The projects of a home list whose UTF-8 text is `bytes`, read from the file or from a commit. It must be an object whose
 * `projects` is an array of entries that each keep the home-job contract, name each project and real path once, and give
 * no two coordinated clones one project key; otherwise this throws `refuse(cause)`. An entry whose path is
 * `projects/<name>` is returned with that folder under `home`, the home the list is read for. `realPathOf` gives the real
 * path of an entry's path, looked up on this machine unless given.
 * @param {string} bytes
 * @param {(cause: string) => Error} refuse
 * @param {string} home
 * @param {(path: string) => string} [realPathOf]
 * @returns {HomeProjectEntry[]}
 */
export function projectsFromListBytes(bytes, refuse, home, realPathOf = realPath) {
  const projects = listedEntriesFromBytes(bytes, refuse, home, realPathOf);
  // Job names and their wait timers share a project key, so no two coordinated clones may.
  const keys = new Map();
  for (const entry of projects.filter((candidate) => candidate.coordinated === true)) {
    const key = projectKey(entry.path);
    keys.set(key, [...(keys.get(key) ?? []), entry]);
  }
  const sharing = [...keys].find(([, entries]) => entries.length > 1);
  if (sharing) {
    const [key, entries] = sharing;
    throw refuse(`coordinated projects ${entries.map((other) => `"${other.name}"`).join(' and ')} share the key "${key}"; rename a clone's folder`);
  }
  return projects;
}

/** @type {typeof projectsFromListBytes} */
function listedEntriesFromBytes(bytes, refuse, home, realPathOf = realPath) {
  let list;
  try {
    list = JSON.parse(bytes);
  } catch (error) {
    throw refuse(`the list is not JSON (${/** @type {Error} */ (error).message})`);
  }
  if (list === null || typeof list !== 'object' || !Array.isArray(list.projects)) {
    throw refuse('the list must be an object whose `projects` is an array');
  }
  const { projects } = list;
  projects.forEach((entry, index) => checkEntry(entry, index, refuse));
  // Resolved before the uniqueness check, so a relative and an absolute spelling of one clone count as one real path.
  for (const entry of projects) if (!isAbsolute(entry.path)) entry.path = join(home, entry.path);
  checkUnique(projects, refuse, realPathOf);
  return projects;
}

// The home-job contract every entry keeps, whichever entry is asked for.
function checkEntry(entry, index, refuse) {
  const where = `entry ${index + 1}`;
  if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) throw refuse(`${where} is not an object`);
  if (typeof entry.name !== 'string' || entry.name === '') throw refuse(`${where} has no name`);
  const named = `entry "${entry.name}"`;
  if (typeof entry.path !== 'string' || !(isAbsolute(entry.path) || (entry.path === `projects/${entry.name}` && portableProjectName(entry.name)))) {
    throw refuse(`${named} has no absolute path, nor the path "projects/<name>" with its own portable name`);
  }
  if (typeof entry.repository !== 'string' || !GITHUB_REPOSITORY.test(entry.repository)) {
    throw refuse(`${named} has no repository of the form <owner>/<name>`);
  }
  const { board } = entry;
  if (board?.tracker !== 'github' || typeof board.owner !== 'string' || !GITHUB_NAME.test(board.owner)
    || !Number.isInteger(board.project) || board.project < 1) {
    throw refuse(`${named} has no board { tracker: "github", owner, project } with a whole project number of 1 or more`);
  }
  if ('coordinated' in entry && typeof entry.coordinated !== 'boolean') throw refuse(`${named} has a coordinated that is not a boolean`);
  if ('repositoryId' in entry && (typeof entry.repositoryId !== 'string' || entry.repositoryId === '')) {
    throw refuse(`${named} has a repositoryId that is not a non-empty string`);
  }
}

// A list names each project, each real path and each recorded repository ID once.
function checkUnique(projects, refuse, realPathOf) {
  /** @type {[string, (entry: HomeProjectEntry) => string | undefined][]} */
  const uniqueValues = [['name', (entry) => entry.name], ['real path', (entry) => realPathOf(entry.path)],
    ['repositoryId', (entry) => entry.repositoryId]];
  for (const [what, valueOf] of uniqueValues) {
    const seen = new Set();
    for (const entry of projects) {
      const value = valueOf(entry);
      if (value === undefined) continue;
      if (seen.has(value)) throw refuse(`the ${what} ${value} is listed more than once`);
      seen.add(value);
    }
  }
}

const samePath = (path, other) => sameFolder(realPath(path), realPath(other), process.platform);

// Why `entry` cannot launch from the home at `home`, whose fetched main installs `runtimes`, or undefined: its clone must be
// the home's projects/<name>, and where the home runs Claude Code its name must be portable, since a job folder path carries it.
/** @param {HomeProjectEntry} entry @param {string} home @param {readonly string[]} runtimes */
function placementRefusal(entry, home, runtimes) {
  const folder = join(home, 'projects', entry.name);
  if (!samePath(entry.path, folder)) return `project "${entry.name}"'s clone ${entry.path} is not the home's ${folder}`;
  if (runtimes.includes('claude') && !portableProjectName(entry.name)) {
    return `project "${entry.name}" has a name a Claude Code job folder cannot carry; use only letters, digits, ".", "_" and "-", ending in no "."`;
  }
  return undefined;
}

const notCoordinated = (entry) => `project "${entry.name}" is not marked "coordinated": true`;
const recordsNoId = (entry) => `project "${entry.name}" records no repositoryId; record the one check-enrollment --project ${entry.name} prints`;

/**
 * `entry` where the home at `home`, whose fetched main installs `runtimes`, may launch its jobs: coordinated, bound to the
 * repository ID it records, with its clone at the home's projects/<name> and, where the home runs Claude Code, a portable
 * name. Otherwise this throws the cause.
 * @param {HomeProjectEntry} entry @param {string} home @param {readonly string[]} runtimes
 * @returns {LaunchableEntry}
 */
export function launchableEntry(entry, home, runtimes) {
  if (entry.coordinated !== true) throw new Error(notCoordinated(entry));
  const { repositoryId } = entry;
  if (repositoryId === undefined) throw new Error(recordsNoId(entry));
  const refusal = placementRefusal(entry, home, runtimes);
  if (refusal) throw new Error(refusal);
  return { ...entry, repositoryId };
}

/** @typedef {{ home: string, entry: LaunchableEntry, worktree: string, worklog: string }} HomeJob */

/** @typedef {{ use: 'refused', home: string, cause: string, legacy?: true }} RefusedUse */
/** @typedef {{ use: 'unlisted', home: string, cause: string }} UnlistedUse */
/** @typedef {{ use: 'usable', home: string, entry: LaunchableEntry, repositoryId: string }} LaunchableUse */
/** @typedef {{ use: 'usable', home: string, job: HomeJob }} JobUse */
/** @typedef {{ use: 'usable', home: string, entry: HomeProjectEntry, boardRepository: string }} NamedUse */
/** @typedef {{ use: 'usable', home: string, entry: HomeProjectEntry }} CoordinatedUse */
/** @typedef {{ use: 'usable', home: string, basis: 'layout', repository: string }} LayoutUse */

/** @typedef {{ clone: string, runtimes: readonly string[] }} CloneFind */
/** @typedef {{ position: string, runtimesOf?: (home: string) => readonly string[] }} PositionFind */
/** @typedef {{ job: string, at?: string, env?: NodeJS.ProcessEnv }} JobFind `at` is the real path of `job`, where already read */
/** @typedef {{ name: string, enrolledOnly?: boolean, listHome?: string, git?: (args: string[]) => string,
 *   startupOrigin?: (folder: string, cloneRoots: string[]) => string, clone?: string }} NameFind */
/** @typedef {{ repositoryId: string | undefined }} RepositoryIdFind */
/** @typedef {{ bound: string | undefined, runtimes: readonly string[] }} BoundFind */
/** @typedef {{ checkout: { project: string, path: string, top: string, commonDir: string, head: string, branch: string, repository: string | null } }} CheckoutFind */

/**
 * Whether the project `find` names may be used from the home at `home`: `usable` with what was found, `refused` where the
 * list holds it and a check fails, or `unlisted`, each of the last two with its `cause`. `legacy` marks the refusal of an
 * old entry with no repositoryId, which callers treat as an ordinary checkout. A list that cannot be read throws. `find` is one of:
 * - `clone`: the entry whose clone is that folder, launchable under `runtimes`. A missing list throws.
 * - `position`: the entry of a clone at the home's projects/<name>, launchable under the runtimes `runtimesOf(home)` reads.
 * - `job`: the job worktree at the home's worktrees/<name>/<job>, its Git reads under `env`.
 * - `name`: the entry of that name in the list of `listHome`, its clone's origin and board owner checked, coordinated unless
 *   `enrolledOnly` is false and, with `clone`, its clone that folder. A missing list throws.
 * - `repositoryId`: the entry with that ID, judged on coordination alone.
 * - `bound`: the one launchable entry that records that ID. Any other count is refused, an ID no entry records included.
 * - `checkout`: a job checkout judged on the Git answers given, never on the list, as `basis: 'layout'` says.
 * @overload @param {{ home: string, find: CloneFind | PositionFind }} question @returns {LaunchableUse | RefusedUse | UnlistedUse}
 */
/** @overload @param {{ home: string, find: JobFind }} question @returns {JobUse | RefusedUse | UnlistedUse} */
/** @overload @param {{ home: string, find: NameFind }} question @returns {NamedUse | RefusedUse | UnlistedUse} */
/** @overload @param {{ home: string, find: RepositoryIdFind }} question @returns {CoordinatedUse | RefusedUse | UnlistedUse} */
/** @overload @param {{ home: string, find: BoundFind }} question @returns {LaunchableUse | RefusedUse} */
/** @overload @param {{ home: string, find: CheckoutFind }} question @returns {LayoutUse | RefusedUse} */
/** @param {{ home: string, find: CloneFind | PositionFind | JobFind | NameFind | RepositoryIdFind | BoundFind | CheckoutFind }} question */
export function homeProjectUse({ home, find }) {
  // Before `clone`, which a name question may carry too.
  if ('name' in find) return nameUse(home, find);
  if ('clone' in find) return cloneUse(home, find);
  if ('position' in find) return positionUse(home, find);
  if ('job' in find) return jobUse(home, find);
  if ('repositoryId' in find) return repositoryIdUse(home, find);
  if ('bound' in find) return boundUse(home, find);
  return checkoutUse(home, find);
}

/** @param {HomeProjectEntry} entry @param {string} home @param {readonly string[]} runtimes @returns {LaunchableUse | RefusedUse} */
function launchableUse(entry, home, runtimes) {
  try {
    const launchable = launchableEntry(entry, home, runtimes);
    return { use: 'usable', home, entry: launchable, repositoryId: launchable.repositoryId };
  } catch (error) {
    return { use: 'refused', home, cause: `${projectListPath(home)}: ${/** @type {Error} */ (error).message}` };
  }
}

/** @param {string} home @param {CloneFind} find @returns {LaunchableUse | RefusedUse | UnlistedUse} */
function cloneUse(home, { clone, runtimes }) {
  const listPath = projectListPath(home);
  const entry = readList(home, listPath, (cause) => new Error(`${listPath}: ${cause}`)).find((candidate) => samePath(candidate.path, clone));
  if (entry === undefined) return { use: 'unlisted', home, cause: `${listPath}: no project's clone is ${clone}` };
  return launchableUse(entry, home, runtimes);
}

// Every entry whose clone is `position` or whose name is its folder name counts, so an entry named after the folder that
// records another path fails the launch check, and a legacy entry listed first hides none that records a repositoryId.
// A later entry that passes the launch check wins over an earlier one's failure.
/** @param {string} home @param {PositionFind} find @returns {LaunchableUse | RefusedUse | UnlistedUse} */
function positionUse(home, { position, runtimesOf = (at) => readJobPolicy({ cwd: at, home: at }).runtimes }) {
  // A home asked about as the position itself names it leaves nothing to compare, and resolving that one text twice could
  // answer two folders where it is replaced meanwhile.
  const own = cloneHome(position);
  if (basename(dirname(position)) !== 'projects' || (own !== home && !samePath(own, home))) {
    return { use: 'unlisted', home, cause: `${position} is not in the projects folder of ${home}` };
  }
  const listPath = projectListPath(home);
  const matching = (listedProjects(home) ?? []).filter((candidate) => samePath(candidate.path, position) || candidate.name === basename(position));
  if (!matching.length) return { use: 'unlisted', home, cause: `${listPath}: no project's clone is ${position}` };
  const recorded = matching.filter((candidate) => candidate.repositoryId !== undefined);
  if (!recorded.length) return { use: 'refused', home, legacy: true, cause: `${listPath}: ${recordsNoId(matching[0])}` };
  let runtimes;
  try {
    runtimes = runtimesOf(home);
  } catch (error) {
    throw new Error(`${listPath}: ${/** @type {Error} */ (error).message}`);
  }
  const answers = recorded.map((entry) => launchableUse(entry, home, runtimes));
  return answers.find(({ use }) => use === 'usable') ?? answers[0];
}

// An entry that keeps its repositoryId but is no longer coordinated is refused, never legacy.
/** @param {string} home @param {JobFind} find @returns {JobUse | RefusedUse | UnlistedUse} */
function jobUse(home, { job: path, at = realPath(path), env }) {
  const projectFolder = dirname(at);
  const worktrees = dirname(projectFolder);
  if (basename(worktrees) !== 'worktrees' || !samePath(dirname(worktrees), home)) {
    return { use: 'unlisted', home, cause: `${path} is not a job folder in the worktrees folder of ${home}` };
  }
  const name = basename(projectFolder);
  const listPath = projectListPath(home);
  const named = (listedProjects(home) ?? []).filter((candidate) => candidate.name === name);
  if (!named.length) return { use: 'unlisted', home, cause: `${listPath}: no project is named "${name}"` };
  const listed = named.find((candidate) => candidate.coordinated === true) ?? named.find((candidate) => candidate.repositoryId !== undefined);
  if (listed === undefined) return { use: 'refused', home, legacy: true, cause: `${listPath}: ${notCoordinated(named[0])}` };
  const { runtimes } = readFetchedSettings({ git: defaultRunner(gitExecutable(), 'git.exe', { cwd: home, env }) });
  let entry;
  let worktree;
  try {
    entry = launchableEntry(listed, home, runtimes);
    worktree = registeredWorktree(entry.path, path, env);
  } catch (error) {
    return { use: 'refused', home, cause: `${listPath}: ${/** @type {Error} */ (error).message}` };
  }
  return { use: 'usable', home, job: { home, entry, worktree, worklog: join(home, '.claude', 'worklog', name) } };
}

/** @param {string} home @param {NameFind} find @returns {NamedUse | RefusedUse | UnlistedUse} */
function nameUse(home, { name, enrolledOnly = true, listHome = home, git, startupOrigin, clone }) {
  const listPath = projectListPath(listHome);
  const refusals = new Set();
  const refuse = (cause) => {
    const error = new Error(`${listPath}: ${cause}`);
    refusals.add(error);
    return error;
  };
  const projects = readList(home, listPath, refuse);
  const entry = projects.find((candidate) => candidate.name === name);
  if (entry === undefined) return { use: 'unlisted', home, cause: `${listPath}: no project is named "${name}"` };
  let repositoryName;
  try {
    if (enrolledOnly && entry.coordinated !== true) throw refuse(notCoordinated(entry));
    assertCloneOrigin(entry, { projects, git, startupOrigin, refuse });
    repositoryName = boardRepository(entry, refuse);
  } catch (error) {
    // Only an error `refuse` made is a refusal: one the startup callback throws reaches its caller as the same object.
    if (!refusals.has(error)) throw error;
    return { use: 'refused', home, cause: /** @type {Error} */ (error).message };
  }
  const cause = clone === undefined ? undefined : cloneRefusal(entry, clone);
  return cause === undefined ? { use: 'usable', home, entry, boardRepository: repositoryName } : { use: 'refused', home, cause };
}

// Why `clone` is not the clone of `entry` whose fetch and push reach the listed repository, or undefined. The effective
// origin, as enrollment reads it with git's URL rewrites applied, must name that repository too, so a rewrite cannot send
// a command's fetch or push to another one. It is read in the environment a command's git runs in, since configuration
// only the caller's environment carries could otherwise name the right repository here and not there.
/** @param {HomeProjectEntry} entry @param {string} clone */
function cloneRefusal(entry, clone) {
  let same;
  try {
    same = sameFolder(longRealpath(clone), longRealpath(entry.path), process.platform);
  } catch {
    same = false;
  }
  if (!same) return `--clone ${clone} is not project "${entry.name}"'s clone ${entry.path}`;
  const git = defaultRunner(gitExecutable(), 'git.exe', { cwd: entry.path, env: gitEnvironment() });
  let slug;
  try {
    slug = deliveryOriginSlug(readOrigin({ git }));
  } catch {
    slug = undefined;
  }
  if (slug?.toLowerCase() === entry.repository.toLowerCase()) return undefined;
  return `git sends project "${entry.name}"'s clone origin somewhere other than ${entry.repository}`;
}

// `entry` judged on coordination alone. The cause names no path, so enrollingHome's callers may report it.
/** @param {string} home @param {HomeProjectEntry} entry @returns {CoordinatedUse | RefusedUse} */
function coordinationUse(home, entry) {
  return entry.coordinated === true ? { use: 'usable', home, entry } : { use: 'refused', home, cause: notCoordinated(entry) };
}

/** @param {string} home @param {RepositoryIdFind} find @returns {CoordinatedUse | RefusedUse | UnlistedUse} */
function repositoryIdUse(home, { repositoryId }) {
  const entry = listedProjects(home)?.find((candidate) => candidate.repositoryId !== undefined && candidate.repositoryId === repositoryId);
  return entry === undefined ? { use: 'unlisted', home, cause: `no project records the repository ID ${repositoryId}` } : coordinationUse(home, entry);
}

// Each coordinated entry is judged on its own reread of the list, and one whose reread fails counts for nothing.
/** @param {string} home @param {BoundFind} find @returns {LaunchableUse | RefusedUse} */
function boundUse(home, { bound, runtimes }) {
  const matches = (homeProjectUses(home) ?? []).flatMap(({ use, entry }) => {
    if (use !== 'usable') return [];
    try {
      const answer = cloneUse(home, { clone: entry.path, runtimes });
      return answer.use === 'usable' && answer.repositoryId === bound ? [answer] : [];
    } catch {
      return [];
    }
  });
  if (matches.length === 1) return matches[0];
  return { use: 'refused', home, cause: `${matches.length} enrolled projects of ${home} record the repository ID ${bound}` };
}

/** @param {string} home @param {CheckoutFind} find @returns {LayoutUse | RefusedUse} */
function checkoutUse(home, { checkout: { project, path, top, commonDir, head, branch, repository } }) {
  const linkedToClone = longRealpath(top) === longRealpath(path)
    && longRealpath(commonDir) === longRealpath(join(home, 'projects', project, '.git'));
  if (linkedToClone && JOB_BRANCH_REF.test(branch) && FULL_COMMIT.test(head) && repository !== null) {
    return { use: 'usable', home, basis: 'layout', repository };
  }
  return { use: 'refused', home, cause: `${path} is not a job worktree of ${home}'s clone projects/${project}, on a job branch at a full commit with a github.com origin` };
}

/** @typedef {((CoordinatedUse | RefusedUse) & { entry: HomeProjectEntry })[]} ListedUses */

/**
 * Every project the home at `home` lists, in list order, each usable or refused on coordination alone; null where it keeps
 * no list. A list that cannot be read throws. With `entries`, which the caller has already validated, those are judged
 * instead: nothing is read and the answer is never null.
 * @overload @param {string} home @returns {ListedUses | null}
 */
/** @overload @param {string} home @param {HomeProjectEntry[]} entries @returns {ListedUses} */
/** @param {string} home @param {HomeProjectEntry[] | null} [entries] @returns {ListedUses | null} */
export function homeProjectUses(home, entries = listedProjects(home)) {
  return entries?.map((entry) => ({ ...coordinationUse(home, entry), entry })) ?? null;
}

/**
 * The homeProjectUse question about the job worktree at `path`, asked of the home its position names, three folders above
 * its real path. The path is resolved once, so the home and the project come from one position even where the folder is
 * replaced meanwhile.
 * @param {string} path @param {NodeJS.ProcessEnv} [env] the environment Git runs under
 * @returns {{ home: string, find: JobFind }}
 */
export function jobQuestion(path, env) {
  const at = realPath(path);
  return { home: dirname(dirname(dirname(at))), find: { job: path, at, env } };
}

// The home the position of a clone at `clone` names: two folders above it as written.
export const cloneHome = (clone) => dirname(dirname(clone));

/**
 * The policy of a caller that also serves ordinary checkouts: a usable answer is returned and a refusal throws its cause,
 * so a caller never falls back to treating a refused project as an ordinary checkout; legacy and unlisted are null, which is one.
 * @template {{ use: 'usable' }} Usable
 * @param {Usable | RefusedUse | UnlistedUse} answer
 * @returns {Usable | null}
 */
export function admittedOrOrdinary(answer) {
  if (answer.use === 'usable') return answer;
  if (answer.use === 'refused' && !answer.legacy) throw new Error(answer.cause);
  return null;
}

/**
 * The worklog folder of the job checkout `find.job` under admittedOrOrdinary: the home's `.claude/worklog/<name>` for a job
 * of the home at `home`, and the checkout's own `.claude/worklog` for an ordinary checkout.
 * @param {{ home: string, find: JobFind }} question
 */
export function jobWorklog({ home, find }) {
  const admitted = admittedOrOrdinary(homeProjectUse({ home, find }));
  return admitted?.job.worklog ?? join(find.job, '.claude', 'worklog');
}

/**
 * The entry of the home at `home` whose clone is `root`, where launchableEntry admits it under `runtimes`; otherwise this throws.
 * Kept for the coordinator callers #822 moves to homeProjectUse.
 * @param {string} home @param {string} root @param {readonly string[]} runtimes
 */
export function launchableEntryAt(home, root, runtimes) {
  const answer = homeProjectUse({ home, find: { clone: root, runtimes } });
  if (answer.use !== 'usable') throw new Error(answer.cause);
  return answer.entry;
}

/**
 * The home job at `path`: a worktree at `<home>/worktrees/<name>/<job>` that git registers for the clone of the coordinated
 * entry `<name>` of the home at `home`, three folders above it unless given, which launchableEntry admits under the home's
 * fetched main. Null where `path` is no such worktree; a list or settings file that cannot be read throws.
 * Kept for the coordinator and Queue callers #822 moves to homeProjectUse.
 * @param {string} path @param {string} [home] @param {NodeJS.ProcessEnv} [env] the environment Git runs under
 * @returns {HomeJob | null}
 */
export function homeJobOf(path, home, env) {
  const answer = homeProjectUse(home === undefined ? jobQuestion(path, env) : { home, find: { job: path, env } });
  return answer.use === 'usable' ? answer.job : null;
}

/**
 * The home job at `path` under admittedOrOrdinary, its home three folders above it: null for an ordinary checkout, and a
 * job the home refuses throws. Kept for the Queue callers #822 moves to homeProjectUse.
 * @param {string} path @param {NodeJS.ProcessEnv} [env] the environment Git runs under
 * @returns {HomeJob | null}
 */
export function admittedHomeJob(path, env) {
  return admittedOrOrdinary(homeProjectUse(jobQuestion(path, env)))?.job ?? null;
}

/**
 * jobWorklog for the home three folders above `worktree`. Kept for the Queue callers #822 moves to jobWorklog.
 * @param {string} worktree @param {NodeJS.ProcessEnv} [env] the environment Git runs under
 */
export const jobWorklogDir = (worktree, env) => jobWorklog(jobQuestion(worktree, env));

/**
 * The settings header of fetched main that governs work at `cwd`: the home's where `home` is given or `cwd` is a home job,
 * as admittedHomeJob finds it, and `cwd`'s own otherwise; a home job the home refuses throws. With `herdr`, a header
 * whose Herdr add-on is off throws, as readFetchedSettings says. The default `home` is kept for the Queue callers #822 moves.
 * @param {{ cwd: string, home?: string, herdr?: boolean, env?: NodeJS.ProcessEnv }} options env is the environment Git runs under
 */
export function readJobPolicy({ cwd, env, home = admittedHomeJob(cwd, env)?.home, herdr = false }) {
  return readFetchedSettings({ git: defaultRunner(gitExecutable(), 'git.exe', { cwd: home ?? cwd, env }), herdr });
}

/**
 * Every project the home at `home` lists, null where it keeps no list. A list that exists must be valid, so one that
 * cannot be read throws rather than reading as no projects.
 * @param {string} home
 * @returns {HomeProjectEntry[] | null}
 */
export function listedProjects(home) {
  const listPath = projectListPath(home);
  if (lstatSync(listPath, { throwIfNoEntry: false }) === undefined) return null;
  return readList(home, listPath, (cause) => new Error(`${listPath}: ${cause}`));
}

/**
 * Every project of the home at `home` marked coordinated, `[]` where the home keeps no list. A list that exists must be
 * valid, so one that cannot be read throws rather than reading as no projects. Kept for the coordinator and Queue callers
 * #822 moves to homeProjectUses, and for readSettingsState.
 * @param {string} home
 * @returns {{ name: string, root: string }[]}
 */
export function coordinatedHomeProjects(home) {
  return (homeProjectUses(home) ?? []).filter(({ use }) => use === 'usable').map(({ entry }) => ({ name: entry.name, root: entry.path }));
}

/**
 * The `<owner>/<name>` of every project the home at `home` lists, coordinated or not, null where the home keeps no list.
 * A list that exists must be valid, so one that cannot be read throws.
 * @param {string} home
 * @returns {string[] | null}
 */
export function homeRepositories(home) {
  return listedProjects(home)?.map((entry) => entry.repository) ?? null;
}

// The real path of `folder` where git registers it as a worktree of the clone at `root`, the folder being its own
// checkout's top level and sharing the clone's common git folder, so a home's --waits never judges the settings or
// write-up of a checkout that is not the listed project's own, a stale registration whose folder another repository or
// the clone itself now holds included.
export function registeredWorktree(root, folder, env) {
  const git = defaultRunner(gitExecutable(), 'git.exe', { env });
  const refused = new Error(`--worktree ${folder} is not a registered worktree of the listed project's clone ${root}`);
  let target;
  try {
    target = realpathSync.native(folder);
  } catch {
    throw refused;
  }
  const records = parseWorktreeList(git(['-C', root, 'worktree', 'list', '--porcelain', '-z']));
  if (records === null) throw new Error(`git worktree list of ${root} could not be read`);
  const gitPath = (path, option) => {
    try {
      return realpathSync.native(git(['-C', path, 'rev-parse', ...option]).replace(/\r?\n$/, ''));
    } catch {
      throw refused;
    }
  };
  const commonDir = (path) => gitPath(path, ['--path-format=absolute', '--git-common-dir']);
  // The registration is checked first, so git runs in no folder the clone does not register.
  if (!records.some((record) => realPath(record.path) === target) || commonDir(target) !== commonDir(root)
    || gitPath(target, ['--show-toplevel']) !== target) throw refused;
  return target;
}

// The home the working directory is in: its checkout's top level.
export const workingHome = (git = defaultRunner(gitExecutable(), 'git.exe', {})) => git(['rev-parse', '--show-toplevel']).replace(/\r?\n$/, '');

/**
 * The listed project `name` of the home at `home`, enrolled or not, with its board identity as the board tools take it.
 * @param {{ home: string, name: string, git?: (args: string[]) => string, gh?: (args: string[]) => string }} options
 * @returns {{ root: string, repository: string, key: string, board: BoardIdentity }}
 */
export function homeProject({ home, name, git, gh = ghExec }) {
  const { readBoard, cardKinds, ...project } = localHomeProject({ home, name, git, enrolledOnly: false });
  return { ...project, board: readBoard(gh) };
}

/**
 * The listed project `name` of the home at `home`, checked with no GitHub read; with `enrolledOnly`, as the coordinator
 * keeps it, the entry must also be marked `"coordinated": true`. `readBoard(gh)` makes the one GitHub read its board
 * identity needs, the board owner's type, and refuses an owner that is neither a User nor an Organization.
 * `cardKinds(configured, identity)` gives, with no GitHub read, the kinds the project's epics are told by, `{ kinds }`, or
 * `{ unread }`, the refusal where a coordinated project declares none usable, as declaredCardKinds reads them; given the
 * board `identity`, declared types on a board whose owner is not an organization are refused too. The list is read from
 * `listHome`, the home unless given; a clone's path is under `home` either way.
 * @param {{ home: string, listHome?: string, name: string, git?: (args: string[]) => string, enrolledOnly?: boolean,
 *   startupOrigin?: (folder: string, cloneRoots: string[]) => string }} options
 * @returns {{ root: string, repository: string, repositoryId?: string, key: string, readBoard: (gh: (args: string[]) => string) => BoardIdentity,
 *   cardKinds: (configured: CardKinds, identity?: BoardIdentity) => { kinds: CardKinds, unread?: undefined } | { unread: string, kinds?: undefined } }}
 */
export function localHomeProject({ home, listHome, name, git, enrolledOnly, startupOrigin }) {
  return namedProject(home, { name, enrolledOnly, listHome, git, startupOrigin });
}

// The project homeProjectUse answers usable for the name question `find`, with the board and card-kind reads
// localHomeProject describes; a refused or unlisted one throws its cause.
/** @param {string} home @param {NameFind} find @returns {ReturnType<typeof localHomeProject>} */
function namedProject(home, find) {
  const answer = homeProjectUse({ home, find });
  if (answer.use !== 'usable') throw new Error(answer.cause);
  const { entry, boardRepository: repositoryName } = answer;
  const listPath = projectListPath(find.listHome ?? home);
  const refuse = (cause) => new Error(`${listPath}: ${cause}`);
  // Read once, since a command asks for the kinds before and after its board read.
  /** @type {ReturnType<typeof declaredCardKinds> | undefined} */
  let declared;
  return {
    root: entry.path,
    repository: entry.repository,
    ...(entry.repositoryId !== undefined && { repositoryId: entry.repositoryId }),
    key: projectKey(entry.path),
    readBoard: (gh) => readBoardIdentity(entry, repositoryName, gh, refuse),
    cardKinds: (configured, identity) => entryCardKinds(entry, configured, identity, refuse, () => (declared ??= declaredCardKinds(entry))),
  };
}

// The enrolled project `name` of the home at `home`, as localHomeProject checks it with no GitHub read, its clone the
// folder `clone` names and that clone's effective origin the listed repository. The default `home`, the one the working
// directory is in, is kept for the Queue caller #822 moves.
/** @param {{ project: string, clone: string, home?: string }} options */
export function enrolledProject({ project: name, clone, home = workingHome() }) {
  return namedProject(home, { name, clone });
}

/** @param {HomeProjectEntry} entry @param {CardKinds} configured @param {BoardIdentity | undefined} identity
 * @param {(cause: string) => Error} refuse @param {() => ReturnType<typeof declaredCardKinds>} declared */
function entryCardKinds(entry, configured, identity, refuse, declared) {
  // A listed project the home does not coordinate is read with the Home's kinds, as the board tools always read it.
  if (entry.coordinated !== true) return { kinds: configured };
  const verdict = declared();
  const project = `project ${shownName(entry.name)}`;
  let cause = verdict.unread;
  if (verdict.kinds !== undefined) {
    if (identity === undefined || verdict.kinds.types === undefined || identity.ownerType === 'organization') return { kinds: verdict.kinds };
    cause = verdict.source === 'entry'
      ? `${project} records a cardKinds with types, which only an organization's board has, but its board owner ${entry.board.owner} is a User`
      : `${project}'s ${FETCHED_CARD_KINDS} declares types, which only an organization's board has, but its board owner ${entry.board.owner} is a User`;
  }
  const tail = checkableProjectName(entry.name)
    ? ', so its epics cannot be told; run check-enrollment for it and act on what it reports'
    : ', so its epics cannot be told; first give the entry a name check-enrollment accepts (no control or formatting characters, not blank, not starting with "-"), then run check-enrollment for it and act on what it reports';
  return { unread: refuse(`${cause}${tail}`).message };
}

const CARD_KINDS_FILE = '.agents/card-kinds.json';
const FETCHED_CARD_KINDS = `clone's fetched main ${CARD_KINDS_FILE}`;
// Every spelling of the read preferences Git takes from the environment, removed before the three this read sets. It
// repeats localReadEnv in Fabraik's own home-release.mjs, which a shared file cannot import.
const READ_VARIABLES = ['GIT_NO_REPLACE_OBJECTS', 'GIT_NO_LAZY_FETCH', 'GIT_LITERAL_PATHSPECS', 'GIT_GLOB_PATHSPECS', 'GIT_NOGLOB_PATHSPECS', 'GIT_ICASE_PATHSPECS'];

export function fetchedMainEnvironment() {
  const kept = Object.entries(gitEnvironment()).filter(([name]) => !READ_VARIABLES.includes(name.toUpperCase()));
  return { ...Object.fromEntries(kept), GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1', GIT_LITERAL_PATHSPECS: '1' };
}

// The Git that reads the clone at `clone` as its fetched objects stand: strict UTF-8, no replace ref, no lazy fetch of a
// missing object and literal pathspecs, so the clone's own refs and configuration cannot change what it reads.
/** @param {string} clone */
export function fetchedMainGit(clone, env = fetchedMainEnvironment()) {
  const git = defaultRunner(gitExecutable(), 'git.exe', { env, strictUtf8: true });
  return (/** @type {string[]} */ args) => git(['-C', clone, ...args]);
}

// What opens an enrolled project's review assignment: its name, then the one line jobSecurityProfile makes.
export const ENROLLED_PROJECT_MARKER = 'Enrolled Home project: ';
export const SECURITY_PROFILE_MARKER = 'Security profile: ';

// The commit origin/main names in the repository `git` reads. A revision name, even the full one, falls back to a branch
// or tag once the ref is absent, and show-ref --verify never does.
/** @param {(args: string[]) => string} git */
const exactOriginMain = (git) => git(['show-ref', '--verify', '--hash', 'refs/remotes/origin/main']).trim();

// The commit the job checkout `git` reads is judged against: where its HEAD left exactOriginMain.
/** @param {(args: string[]) => string} git */
export const projectBase = (git) => git(['merge-base', exactOriginMain(git), 'HEAD']).trim();

/**
 * The worktree of the clone at `clone` on `job/<issue>`, as registeredWorktree admits it. None or several throws.
 * @param {string} clone @param {string} issue
 * @returns {string}
 */
export function jobWorktree(clone, issue) {
  const env = fetchedMainEnvironment();
  const records = parseWorktreeList(fetchedMainGit(clone, env)(['worktree', 'list', '--porcelain', '-z']));
  if (records === null) throw new Error(`git worktree list of ${clone} could not be read`);
  const held = records.filter((record) => record.branch === `refs/heads/job/${issue}`);
  if (held.length !== 1) throw new Error(`${held.length} worktrees of ${clone} are on job/${issue}, not one`);
  return registeredWorktree(clone, held[0].path, env);
}

/**
 * The security profile that governs a job of `entry`, a project of the home at `home`, and its finished line; an undefined
 * `value` is unresolved, and the line then gives a fixed cause that quotes no settings. A clone whose effective origin is
 * not the listed repository is unresolved whatever the home sets. The home's `securityProfiles` value for the project's
 * repository ID governs only where the project has no settings file at `base`; with both, neither does.
 * Only `base` and the home's commit are read, so no proposed head can choose its own profile.
 * @param {{ home: string, entry: LaunchableEntry, base: string | null, homeMain?: string | null, gh: (args: string[]) => string }} options
 *   base is the project base, null where it cannot be read; homeMain is the home's fetched main commit, null where the fetch
 *   failed and its origin/main where not given; gh is called only where the home sets a profile for any project
 * @returns {{ value: string | undefined, line: string }}
 */
export function jobSecurityProfile({ home, entry, base, homeMain, gh }) {
  const unresolved = (cause) => ({ value: undefined, line: `${SECURITY_PROFILE_MARKER}unresolved (${cause})` });
  if (homeMain === null) return unresolved("the Home's main could not be fetched");
  const homeGit = fetchedMainGit(home);
  let policy;
  try {
    policy = readSettingsAt(homeGit, homeMain ?? exactOriginMain(homeGit));
  } catch {
    return unresolved("the Home's settings on fetched main cannot be read");
  }
  if (cloneRefusal(entry, entry.path) !== undefined) return unresolved("the clone's origin is not the listed repository");
  if (base === null) return unresolved('the project base cannot be read');
  const { securityProfiles, oid } = policy;
  const { repositoryId } = entry;
  const resolved = (value, source) => ({ value,
    line: `${SECURITY_PROFILE_MARKER}${value} (${source}; repository ${repositoryId}; project base ${base}; Home main ${oid})` });
  const notLive = () => unresolved("the listed repository ID is not the repository's live ID");
  // A live ID holds no whitespace, and a line break in a listed one would add a forged profile line.
  if (/\s/.test(repositoryId)) return notLive();
  const git = fetchedMainGit(entry.path);
  if (Object.keys(securityProfiles).length > 0) {
    let live;
    try {
      live = originRepository({ git, exec: gh }).id;
    } catch {
      return unresolved("the repository's live ID cannot be read");
    }
    if (live !== repositoryId) return notLive();
  }
  try {
    if (Object.hasOwn(securityProfiles, repositoryId)) {
      return settingsModeAt(git, base) === '' ? resolved(securityProfiles[repositoryId], 'Home settings')
        : unresolved("the Home's settings and the project's own settings file both apply");
    }
    const { settings, securityProfile } = readSettingsAt(git, base);
    return resolved(securityProfile, Object.hasOwn(settings, 'securityProfile') ? 'project settings' : 'default');
  } catch {
    return unresolved("the project's settings file at its base cannot be read");
  }
}

/**
 * The card kinds a clone's fetched main declares in `.agents/card-kinds.json`, read through `git`, or null where the clone
 * has no `origin/main` or that commit has no such file. A file that is no regular file or no valid record, an `origin/main`
 * naming no commit, and any read that fails, a missing object or invalid UTF-8 included, throw a fixed cause that holds
 * neither the file's bytes nor Git's own words. readFetchedSettings is not reused, since it reads an absent ref as an error.
 * @param {(args: string[]) => string} git
 * @returns {CardKinds | null}
 */
function fetchedCardKinds(git) {
  const unreadable = new Error(`its ${FETCHED_CARD_KINDS} cannot be read`);
  let commit;
  try {
    commit = git(['rev-parse', '--verify', '--quiet', '--end-of-options', 'refs/remotes/origin/main^{commit}']).trim();
  } catch (error) {
    if (/** @type {{ status?: number }} */ (error).status !== 1) throw unreadable;
    let status;
    try {
      git(['show-ref', '--exists', '--end-of-options', 'refs/remotes/origin/main']);
      status = 0;
    } catch (missing) {
      status = /** @type {{ status?: number }} */ (missing).status;
    }
    if (status === 2) return null;
    throw new Error(`its clone's origin/main names no commit, so its ${CARD_KINDS_FILE} cannot be read`);
  }
  let listed;
  try {
    listed = git(['ls-tree', '-z', '--full-tree', '--end-of-options', commit, '--', CARD_KINDS_FILE]);
  } catch {
    throw unreadable;
  }
  if (listed === '') return null;
  if (!/^100(?:644|755) blob /.test(listed)) throw new Error(`its ${FETCHED_CARD_KINDS} is not a regular file`);
  let text;
  try {
    text = git(['show', '--no-textconv', '--end-of-options', `${commit}:${CARD_KINDS_FILE}`]);
  } catch {
    throw unreadable;
  }
  return parseCardKinds(text, `its ${FETCHED_CARD_KINDS}`);
}

/**
 * The card kinds `entry`'s project declares, with no GitHub read: `{ kinds, source: 'file' }` from its clone's fetched-main
 * `.agents/card-kinds.json` where that file exists, and `{ kinds, source: 'entry' }` from the entry's `cardKinds` only
 * where it does not. `{ unread }` holds the cause, naming no folder, where the file cannot be used, which never falls back
 * to the entry, or where neither source declares valid kinds.
 * @param {HomeProjectEntry} entry
 * @returns {{ kinds: CardKinds, source: 'file' | 'entry', unread?: undefined } | { unread: string, kinds?: undefined, source?: undefined }}
 */
export function declaredCardKinds(entry) {
  const project = `project ${shownName(entry.name)}`;
  let fetched;
  try {
    fetched = fetchedCardKinds(fetchedMainGit(entry.path));
  } catch (error) {
    return { unread: `${project} declares card kinds it cannot use: ${/** @type {Error} */ (error).message}` };
  }
  if (fetched !== null) return { kinds: fetched, source: 'file' };
  const recorded = entry.cardKinds;
  if (recorded === undefined) {
    return { unread: `${project} declares no card kinds: its clone's fetched main has no ${CARD_KINDS_FILE} and its entry records no cardKinds` };
  }
  const problem = cardKindsProblem(recorded);
  if (problem !== undefined) return { unread: `${project} records a cardKinds that ${problem}` };
  return { kinds: recorded, source: 'entry' };
}

/**
 * The type GitHub gives `entry`'s board owner, `user` or `organization`, read through `gh`; any other answer throws.
 * @param {HomeProjectEntry} entry @param {(args: string[]) => string} gh
 */
export function boardOwnerType(entry, gh) {
  const refuse = (cause) => new Error(cause);
  return readBoardIdentity(entry, boardRepository(entry, refuse), gh, refuse).ownerType;
}

// In enrollment, the effective origin it verified.
/** @param {HomeProjectEntry} entry
 * @param {{ projects: HomeProjectEntry[], git?: (args: string[]) => string, startupOrigin?: (folder: string, cloneRoots: string[]) => string,
 *   refuse: (cause: string) => Error, enrollment?: boolean }} options */
function assertCloneOrigin(entry, { projects, git, startupOrigin, refuse, enrollment = false }) {
  const { name } = entry;
  let folder;
  try {
    folder = statSync(entry.path).isDirectory();
  } catch {
    folder = false;
  }
  if (!folder) throw refuse(`project "${name}"'s path ${entry.path} is not an existing folder`);

  let slug;
  let origin;
  if (startupOrigin) {
    const cloneRoots = projects.flatMap(({ path }) => [path, realPath(path)]);
    slug = githubRepositoryOf(startupOrigin(entry.path, cloneRoots));
    if (!slug || !GITHUB_REPOSITORY.test(slug)) throw refuse(`project "${name}"'s clone has no GitHub HTTPS or SSH fetch origin`);
  } else {
    const readGit = git ?? defaultRunner(gitExecutable(), 'git.exe', {});
    if (enrollment) {
      let ownCheckout;
      try {
        const top = readGit(['-C', entry.path, 'rev-parse', '--show-toplevel']).replace(/\r?\n$/, '');
        ownCheckout = isAbsolute(top) && sameFolder(longRealpath(top), longRealpath(entry.path), process.platform);
      } catch {
        ownCheckout = false;
      }
      if (!ownCheckout) throw refuse('The listed folder is not its own Git checkout.');
      origin = readOrigin({ git: (args) => readGit(['-C', entry.path, ...args]) });
      slug = deliveryOriginSlug(origin);
    } else {
      try {
        slug = deliveryOriginSlug(readGit(['-C', entry.path, 'config', '--get', 'remote.origin.url']).trim());
      } catch (error) {
        throw refuse(`project "${name}"'s clone has no github.com origin (${/** @type {Error} */ (error).message})`);
      }
    }
  }
  if (enrollment && !GITHUB_REPOSITORY.test(slug)) throw refuse('The clone origin does not name a valid github.com repository.');
  if (slug.toLowerCase() !== entry.repository.toLowerCase()) {
    if (startupOrigin) throw refuse(`project "${name}"'s clone fetch origin does not name ${entry.repository}`);
    if (enrollment) throw refuse(`The clone origin is ${slug}. Expected ${entry.repository}.`);
    throw refuse(`project "${name}"'s clone origin is ${slug}, not ${entry.repository}`);
  }
  return origin;
}

/** @param {HomeProjectEntry} entry @param {(cause: string) => Error} refuse */
function boardRepository(entry, refuse) {
  // The board tools read a listed board's cards in its owner's repository, so the two owners must agree.
  const [repositoryOwner, repositoryName] = entry.repository.split('/');
  if (repositoryOwner.toLowerCase() !== entry.board.owner.toLowerCase()) {
    throw refuse(`project "${entry.name}"'s repository owner ${repositoryOwner} is not its board owner ${entry.board.owner}`);
  }
  return repositoryName;
}

/** @param {HomeProjectEntry} entry @param {string} repository @param {(args: string[]) => string} gh
 * @param {(cause: string) => Error} refuse @returns {BoardIdentity} */
function readBoardIdentity(entry, repository, gh, refuse, enrollment = false) {
  const answer = gh(['api', `users/${entry.board.owner}`, '--jq', '.type']).trim();
  const ownerType = OWNER_TYPES.get(answer);
  if (ownerType === undefined) {
    if (enrollment) throw refuse(`GitHub did not confirm a User or Organization type for board owner ${entry.board.owner} (project ${entry.board.project}).`);
    throw refuse(`project "${entry.name}"'s board owner ${entry.board.owner} is a ${answer}, not a User or an Organization`);
  }
  return { owner: entry.board.owner, ownerType, project: entry.board.project, repository };
}

// Read one candidate even before it is coordinated. Compare the key separately so a collision leaves the other checks usable.
/** @param {{ home: string, name: string, git: (args: string[]) => string }} options */
export function readEnrollmentProject({ home, name, git }) {
  const listPath = projectListPath(home);
  const refuse = (cause) => new Error(cause);
  let projects;
  try {
    projects = readList(home, listPath, refuse, listedEntriesFromBytes);
  } catch (error) {
    const code = /** @type {NodeJS.ErrnoException} */ (error).code;
    if (code) throw refuse(`Cannot read ${listPath} (${code}).`);
    throw error;
  }
  const entry = projects.find((candidate) => candidate.name === name);
  if (!entry) throw refuse(`No entry named "${name}" appears in .agents/home-projects.json.`);
  if ([...entry.repository.split('/'), entry.board.owner].some((part) => part === '.' || part === '..')) {
    throw new Error('The list entry does not name a valid GitHub repository and board owner.');
  }
  const key = projectKey(entry.path);
  return {
    root: entry.path,
    repository: entry.repository,
    key,
    board: entry.board,
    cardKinds: entry.cardKinds,
    declaredCardKinds: () => declaredCardKinds(entry),
    sharedKey: projects.some((other) => other !== entry && other.coordinated === true && projectKey(other.path) === key),
    // The verified effective origin, which checkRepositoryId looks up.
    checkClone() {
      return assertCloneOrigin(entry, { projects, git, refuse, enrollment: true });
    },
    // The entry must record the repository ID GitHub gives the clone's origin `origin`, which a refusal names to record.
    checkRepositoryId(gh, origin) {
      const { id, nameWithOwner } = originRepository({ git: (args) => git(['-C', entry.path, ...args]), exec: gh, origin });
      if (nameWithOwner.toLowerCase() !== entry.repository.toLowerCase()) {
        throw refuse(`GitHub names the clone origin ${nameWithOwner}. Expected ${entry.repository}.`);
      }
      if (entry.repositoryId === undefined) throw refuse(`The entry records no repositoryId. Record "repositoryId": "${id}".`);
      if (entry.repositoryId !== id) {
        throw refuse(`The entry records repositoryId ${entry.repositoryId}, not the origin's ${id}. Record "repositoryId": "${id}".`);
      }
    },
    readPolicy: () => readJobPolicy({ cwd: entry.path, home }),
    // A Home requires Claude Code, so the name must always be portable.
    placement: placementRefusal(entry, home, ['claude']),
    readBoard(gh) {
      const repository = boardRepository(entry, refuse);
      return readBoardIdentity(entry, repository, gh, refuse, true);
    },
  };
}

// Whether `folder` sits under the home's projects/, where every launchable entry's clone is, as written or resolved.
function underProjects(folder, home) {
  const folders = [folder, realPath(folder)];
  return [join(home, 'projects'), join(realPath(home), 'projects')].some((projects) => folders.some((path) => path.startsWith(projects + sep)));
}

/**
 * What the `homes` say of the clone at `folder`, by each one's homeProjectUses answers: usable with the one home that
 * enrolls it and its entry, else the refusal of the first entry, in home and list order, that has that clone, else
 * unlisted. Every home's enrolled entries are compared before any refused one, as the callers need where a clone is
 * replaced meanwhile. Two homes enrolling the clone throw, and so does a home whose list cannot be read where `folder`
 * is under that home's projects/; any other folder ignores that home.
 * With `repository`, an entry of the one enrolling home that names another is refused as a `mismatch`, which no other
 * refusal carries. The messages name no path, so a caller may report them.
 * @param {string} folder
 * @param {readonly string[]} homes
 * @param {{ repository?: string }} [options]
 * @returns {CoordinatedUse | (RefusedUse & { mismatch?: true, entry?: HomeProjectEntry }) | { use: 'unlisted' }}
 */
export function enrollingHome(folder, homes, { repository } = {}) {
  /** @type {CoordinatedUse[]} */
  const claims = [];
  /** @type {ListedUses[]} */
  const answers = [];
  const distinct = homes.filter((home, index) => homes.findIndex((other) => samePath(home, other)) === index);
  for (const home of distinct) {
    let uses;
    try {
      uses = homeProjectUses(home) ?? [];
    } catch {
      if (underProjects(folder, home)) throw new Error('the project list of the Home that holds that project cannot be read');
      continue;
    }
    const held = uses.find((answer) => answer.use === 'usable' && samePath(answer.entry.path, folder));
    if (held?.use === 'usable') claims.push(held);
    answers.push(uses);
  }
  if (claims.length > 1) throw new Error('two Homes list that project as enrolled');
  const [claim] = claims;
  if (claim === undefined) {
    const held = answers.flat().find((answer) => answer.use === 'refused' && samePath(answer.entry.path, folder));
    return held === undefined ? { use: 'unlisted' } : coordinationUse(held.home, held.entry);
  }
  const { home, entry } = claim;
  if (repository !== undefined && entry.repository.toLowerCase() !== repository.toLowerCase()) {
    return { use: 'refused', mismatch: true, home, entry, cause: `its Home enrolls that folder as ${entry.repository}, not ${repository}, so run check-enrollment` };
  }
  return claim;
}
