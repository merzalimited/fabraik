// home-project.mjs — one listed project of a home, resolved from the home's own project list.
//
// Board reads, board moves and coordinator actions resolve a project's unique entry in `.agents/home-projects.json`
// and verify its clone's origin. Coordinator actions also require `"coordinated": true`. The enrollment report
// checks those prerequisites independently. registeredWorktree refuses a job checkout Git does not register for the clone.
// A launch also requires launchableEntry; inventory and lookup still read an entry that records no repositoryId.

import { lstatSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, sep } from 'node:path';
import { gitEnvironment, githubRepositoryOf, longRealpath } from './factory-sync.mjs';
import { ghExec } from './gh-exec.mjs';
import { parseWorktreeList, sameFolder } from './job-cards.mjs';
import { defaultRunner, originRepository, readFetchedSettings, readOrigin } from './merge-evidence.mjs';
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

// `text` with each control, formatting and line-separator character escaped as `\u{<hex>}`.
const escapeUnprinted = (text) => text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (c) => `\\u{${/** @type {number} */ (c.codePointAt(0)).toString(16)}}`);

// A project name quoted on one line for a message, its control and formatting characters escaped.
const shownName = (name) => escapeUnprinted(JSON.stringify(name));

// A finished message as one line that no other message prints as. A line that needs an escape, or already holds the text of
// one, has its own backslashes doubled first; any other line, a Windows path included, is unchanged.
export const shownText = (line) => /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]|\\u\{/u.test(line) ? escapeUnprinted(line.replaceAll('\\', '\\\\')) : line;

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

// Whether two paths name one folder, each resolved where it exists.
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

/**
 * `entry` where the home at `home`, whose fetched main installs `runtimes`, may launch its jobs: coordinated, bound to the
 * repository ID it records, with its clone at the home's projects/<name> and, where the home runs Claude Code, a portable
 * name. Otherwise this throws the cause.
 * @param {HomeProjectEntry} entry @param {string} home @param {readonly string[]} runtimes
 * @returns {HomeProjectEntry & { repositoryId: string }}
 */
export function launchableEntry(entry, home, runtimes) {
  if (entry.coordinated !== true) throw new Error(`project "${entry.name}" is not marked "coordinated": true`);
  const { repositoryId } = entry;
  if (repositoryId === undefined) {
    throw new Error(`project "${entry.name}" records no repositoryId; record the one check-enrollment --project ${entry.name} prints`);
  }
  const refusal = placementRefusal(entry, home, runtimes);
  if (refusal) throw new Error(refusal);
  return { ...entry, repositoryId };
}

/**
 * The entry of the home at `home` whose clone is `root`, where launchableEntry admits it under `runtimes`; otherwise this throws.
 * @param {string} home @param {string} root @param {readonly string[]} runtimes
 */
export function launchableEntryAt(home, root, runtimes) {
  const listPath = join(home, '.agents', 'home-projects.json');
  const refuse = (cause) => new Error(`${listPath}: ${cause}`);
  const entry = readList(home, listPath, refuse).find((candidate) => samePath(candidate.path, root));
  if (entry === undefined) throw refuse(`no project's clone is ${root}`);
  try {
    return launchableEntry(entry, home, runtimes);
  } catch (error) {
    throw refuse(/** @type {Error} */ (error).message);
  }
}

/**
 * Whether `dir` is an enrolled project's clone by its position: <home>/projects/<name>, where the home at <home> lists
 * <name> as an entry launchableEntry admits under the runtimes `runtimesOf(home)` reads from the home's fetched main.
 * Every entry whose clone is `dir` or whose name is `dir`'s folder name counts, so an entry named after the folder that
 * records another path fails the launch check, and a legacy entry listed first hides none that records a repositoryId.
 * False where the home keeps no list or lists no such entry that records a repositoryId. Otherwise a list or settings
 * read that fails throws its cause, and where no such entry passes the launch check, the first one's failure throws.
 * @param {string} dir @param {(home: string) => readonly string[]} [runtimesOf]
 */
export function enrolledClone(dir, runtimesOf = (home) => readJobPolicy({ cwd: home, home }).runtimes) {
  if (basename(dirname(dir)) !== 'projects') return false;
  const home = dirname(dirname(dir));
  const entries = (listedProjects(home) ?? []).filter((candidate) => (samePath(candidate.path, dir) || candidate.name === basename(dir))
    && candidate.repositoryId !== undefined);
  if (!entries.length) return false;
  const refuse = (error) => new Error(`${join(home, '.agents', 'home-projects.json')}: ${/** @type {Error} */ (error).message}`);
  let runtimes;
  try {
    runtimes = runtimesOf(home);
  } catch (error) {
    throw refuse(error);
  }
  let first;
  for (const entry of entries) {
    try {
      launchableEntry(entry, home, runtimes);
      return true;
    } catch (error) {
      first ??= refuse(error);
    }
  }
  throw first;
}

/** @typedef {{ home: string, entry: HomeProjectEntry & { repositoryId: string }, worktree: string, worklog: string }} HomeJob */

// The home job at `path` as `{ job }`, `{ refusal }` naming the check a worktree at the position of a project the home
// lists as coordinated or with a repositoryId fails, so an entry that keeps its repositoryId but is no longer coordinated
// is refused, or null where `path` is at no such position, the home keeping no list or listing no project of that name
// that is coordinated or records a repositoryId; a list or settings file that cannot be read throws.
/** @param {string} path @param {string} [home] @param {NodeJS.ProcessEnv} [env] the environment Git runs under @returns {{ job: HomeJob } | { refusal: string } | null} */
function homeJobAt(path, home, env) {
  const projectFolder = dirname(realPath(path));
  const worktrees = dirname(projectFolder);
  const owner = home ?? dirname(worktrees);
  if (basename(worktrees) !== 'worktrees' || !samePath(dirname(worktrees), owner)) return null;
  const name = basename(projectFolder);
  const projects = listedProjects(owner);
  if (projects === null) return null;
  const refusal = (cause) => ({ refusal: `${join(owner, '.agents', 'home-projects.json')}: ${cause}` });
  const named = projects.filter((candidate) => candidate.name === name);
  const listed = named.find((candidate) => candidate.coordinated === true) ?? named.find((candidate) => candidate.repositoryId !== undefined);
  if (listed === undefined) return null;
  const { runtimes } = readFetchedSettings({ git: defaultRunner(gitExecutable(), 'git.exe', { cwd: owner, env }) });
  let entry;
  let worktree;
  try {
    entry = launchableEntry(listed, owner, runtimes);
    worktree = registeredWorktree(entry.path, path, env);
  } catch (error) {
    return refusal(/** @type {Error} */ (error).message);
  }
  return { job: { home: owner, entry, worktree, worklog: join(owner, '.claude', 'worklog', name) } };
}

/**
 * The home job at `path`: a worktree at `<home>/worktrees/<name>/<job>` that git registers for the clone of the coordinated
 * entry `<name>` of the home at `home`, three folders above it unless given, which launchableEntry admits under the home's
 * fetched main. Null where `path` is no such worktree; a list or settings file that cannot be read throws.
 * @param {string} path @param {string} [home] @param {NodeJS.ProcessEnv} [env] the environment Git runs under
 * @returns {HomeJob | null}
 */
export function homeJobOf(path, home, env) {
  const found = homeJobAt(path, home, env);
  return found && 'job' in found ? found.job : null;
}

/**
 * The home job at `path` as homeJobOf finds it, null where `path` is not at `<home>/worktrees/<name>/<job>`, that home
 * keeps no project list or it lists no project `<name>` that is coordinated or records a repositoryId. A worktree at
 * such a project's position which the home does not admit, an uncoordinated entry with a repositoryId included, throws
 * the failed check, so a caller never falls back to treating it as an ordinary checkout.
 * @param {string} path @param {NodeJS.ProcessEnv} [env] the environment Git runs under
 * @returns {HomeJob | null}
 */
export function admittedHomeJob(path, env) {
  const found = homeJobAt(path, undefined, env);
  if (found && 'refusal' in found) throw new Error(found.refusal);
  return found?.job ?? null;
}

/**
 * The worklog folder of the job checkout `worktree`: its home's `.claude/worklog/<name>` for a home job, as
 * admittedHomeJob finds it, and the checkout's own `.claude/worklog` otherwise. A home job the home refuses throws.
 * @param {string} worktree @param {NodeJS.ProcessEnv} [env] the environment Git runs under
 */
export const jobWorklogDir = (worktree, env) => admittedHomeJob(worktree, env)?.worklog ?? join(worktree, '.claude', 'worklog');

/**
 * The settings header of fetched main that governs work at `cwd`: the home's where `home` is given or `cwd` is a home job,
 * as admittedHomeJob finds it, and `cwd`'s own otherwise; a home job the home refuses throws. With `herdr`, a header
 * whose Herdr add-on is off throws, as readFetchedSettings says.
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
  const listPath = join(home, '.agents', 'home-projects.json');
  if (lstatSync(listPath, { throwIfNoEntry: false }) === undefined) return null;
  return readList(home, listPath, (cause) => new Error(`${listPath}: ${cause}`));
}

/**
 * Every project of the home at `home` marked coordinated, `[]` where the home keeps no list. A list that exists must be
 * valid, so one that cannot be read throws rather than reading as no projects.
 * @param {string} home
 * @returns {{ name: string, root: string }[]}
 */
export function coordinatedHomeProjects(home) {
  return (listedProjects(home) ?? []).filter((entry) => entry.coordinated === true).map((entry) => ({ name: entry.name, root: entry.path }));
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

// The listed project `name` of the home the working directory is in, enrolled or not, as the board tools take it.
export function workingHomeProject(name, gh = ghExec) {
  const git = defaultRunner(gitExecutable(), 'git.exe', {});
  return homeProject({ home: workingHome(git), name, git, gh });
}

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
export function localHomeProject({ home, listHome = home, name, git, enrolledOnly = true, startupOrigin }) {
  const listPath = join(listHome, '.agents', 'home-projects.json');
  const refuse = (cause) => new Error(`${listPath}: ${cause}`);
  const projects = readList(home, listPath, refuse);

  const entry = projects.find((candidate) => candidate.name === name);
  if (entry === undefined) throw refuse(`no project is named "${name}"`);
  if (enrolledOnly && entry.coordinated !== true) throw refuse(`project "${name}" is not marked "coordinated": true`);
  assertCloneOrigin(entry, { projects, git, startupOrigin, refuse });
  const repositoryName = boardRepository(entry, refuse);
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

// The enrolled project `name` of the Home at `home`, by default the one the working directory is in: listed, coordinated
// and its clone's origin the listed repository, as localHomeProject checks with no GitHub read, and its clone the folder
// `clone` names. The clone's effective origin, as enrollment reads it with git's URL rewrites applied, must name the listed
// repository too, so a rewrite cannot send a command's fetch or push to another one. It is read in the environment a
// command's git runs in, since configuration only the caller's environment carries could otherwise name the right
// repository here and not there.
/** @param {{ project: string, clone: string, home?: string }} options */
export function enrolledProject({ project: name, clone, home = workingHome() }) {
  const listed = localHomeProject({ home, name });
  let same;
  try {
    same = sameFolder(longRealpath(clone), longRealpath(listed.root), process.platform);
  } catch {
    same = false;
  }
  if (!same) throw new Error(`--clone ${clone} is not project "${name}"'s clone ${listed.root}`);
  const git = defaultRunner(gitExecutable(), 'git.exe', { cwd: listed.root, env: gitEnvironment() });
  let slug;
  try {
    slug = deliveryOriginSlug(readOrigin({ git }));
  } catch {
    slug = undefined;
  }
  if (slug?.toLowerCase() !== listed.repository.toLowerCase()) {
    throw new Error(`git sends project "${name}"'s clone origin somewhere other than ${listed.repository}`);
  }
  return listed;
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

// The Git that reads the clone at `clone` as its fetched objects stand: strict UTF-8, no replace ref, no lazy fetch of a
// missing object and literal pathspecs, so the clone's own refs and configuration cannot change what it reads.
/** @param {string} clone */
function fetchedMainGit(clone) {
  const kept = Object.entries(gitEnvironment()).filter(([name]) => !READ_VARIABLES.includes(name.toUpperCase()));
  const env = { ...Object.fromEntries(kept), GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1', GIT_LITERAL_PATHSPECS: '1' };
  const git = defaultRunner(gitExecutable(), 'git.exe', { env, strictUtf8: true });
  return (/** @type {string[]} */ args) => git(['-C', clone, ...args]);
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
  const listPath = join(home, '.agents', 'home-projects.json');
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
 * The one of the `homes` whose project list marks `folder` as an enrolled (coordinated) project, with that entry, or null
 * where none does. Two homes listing the clone throw, and so does a home whose list cannot be read where `folder` is under
 * that home's projects/; any other folder ignores that home. The messages name no path, so a caller may report them.
 * @param {string} folder
 * @param {readonly string[]} homes
 * @returns {{ home: string, entry: HomeProjectEntry } | null}
 */
export function enrollingHome(folder, homes) {
  const claims = [];
  const distinct = homes.filter((home, index) => homes.findIndex((other) => samePath(home, other)) === index);
  for (const home of distinct) {
    let projects;
    try {
      projects = listedProjects(home);
    } catch {
      if (underProjects(folder, home)) throw new Error('the project list of the Home that holds that project cannot be read');
      continue;
    }
    const entry = projects?.find((candidate) => candidate.coordinated === true && samePath(candidate.path, folder));
    if (entry) claims.push({ home, entry });
  }
  if (claims.length > 1) throw new Error('two Homes list that project as enrolled');
  return claims[0] ?? null;
}
