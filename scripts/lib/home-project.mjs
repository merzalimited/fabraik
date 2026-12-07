// home-project.mjs — one listed project of a home, resolved from the home's own project list.
//
// The board tools reach a project through its unique entry in `.agents/home-projects.json`, whose clone's origin
// is that entry's repository; the coordinator also needs the entry marked `"coordinated": true`. Every refusal
// throws naming the list and its cause, before any board read, move or start acts on a project the home cannot
// vouch for; registeredWorktree likewise refuses a job worktree git does not register for the entry's clone.

import { lstatSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, isAbsolute, join } from 'node:path';
import { githubRepositoryOf } from './factory-sync.mjs';
import { ghExec } from './gh-exec.mjs';
import { parseWorktreeList } from './job-cards.mjs';
import { defaultRunner } from './merge-evidence.mjs';
import { gitExecutable } from './posix-shell.mjs';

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
function readList(home, listPath, refuse) {
  const agents = join(home, '.agents');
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
  return projectsFromListBytes(readFileSync(listPath, 'utf8'), refuse);
}

/**
 * The projects of a home list whose UTF-8 text is `bytes`, read from the file or from a commit. It must be an object whose
 * `projects` is an array of entries that each keep the home-job contract, name each project and real path once, and give
 * no two coordinated clones one project key; otherwise this throws `refuse(cause)`.
 * @param {string} bytes
 * @param {(cause: string) => Error} refuse
 * @returns {{ name: string, path: string, repository: string, board: { owner: string, project: number }, coordinated?: boolean }[]}
 */
export function projectsFromListBytes(bytes, refuse) {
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
  checkUnique(projects, refuse);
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

// The home-job contract every entry keeps, whichever entry is asked for.
function checkEntry(entry, index, refuse) {
  const where = `entry ${index + 1}`;
  if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) throw refuse(`${where} is not an object`);
  if (typeof entry.name !== 'string' || entry.name === '') throw refuse(`${where} has no name`);
  const named = `entry "${entry.name}"`;
  if (typeof entry.path !== 'string' || !isAbsolute(entry.path)) throw refuse(`${named} has no absolute path`);
  if (typeof entry.repository !== 'string' || !GITHUB_REPOSITORY.test(entry.repository)) {
    throw refuse(`${named} has no repository of the form <owner>/<name>`);
  }
  const { board } = entry;
  if (board?.tracker !== 'github' || typeof board.owner !== 'string' || !GITHUB_NAME.test(board.owner)
    || !Number.isInteger(board.project) || board.project < 1) {
    throw refuse(`${named} has no board { tracker: "github", owner, project } with a whole project number of 1 or more`);
  }
  if ('coordinated' in entry && typeof entry.coordinated !== 'boolean') throw refuse(`${named} has a coordinated that is not a boolean`);
}

// A list names each project and each real path once.
function checkUnique(projects, refuse) {
  /** @type {[string, (entry: { name: string, path: string }) => string][]} */
  const uniqueValues = [['name', (entry) => entry.name], ['real path', (entry) => realPath(entry.path)]];
  for (const [what, valueOf] of uniqueValues) {
    const seen = new Set();
    for (const entry of projects) {
      const value = valueOf(entry);
      if (seen.has(value)) throw refuse(`the ${what} ${value} is listed more than once`);
      seen.add(value);
    }
  }
}

// Every project the home at `home` lists, null where it keeps no list. A list that exists must be valid, so one that
// cannot be read throws rather than reading as no projects.
function listedProjects(home) {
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
export function registeredWorktree(root, folder) {
  const git = defaultRunner(gitExecutable(), 'git.exe', {});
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
  const { readBoard, ...project } = localHomeProject({ home, name, git, enrolledOnly: false });
  return { ...project, board: readBoard(gh) };
}

/**
 * The listed project `name` of the home at `home`, checked with no GitHub read; with `enrolledOnly`, as the coordinator
 * keeps it, the entry must also be marked `"coordinated": true`. `readBoard(gh)` makes the one GitHub read its board
 * identity needs, the board owner's type, and refuses an owner that is neither a User nor an Organization.
 * @param {{ home: string, name: string, git?: (args: string[]) => string, enrolledOnly?: boolean,
 *   startupOrigin?: (folder: string, cloneRoots: string[]) => string }} options
 * @returns {{ root: string, repository: string, key: string, readBoard: (gh: (args: string[]) => string) => BoardIdentity }}
 */
export function localHomeProject({ home, name, git, enrolledOnly = true, startupOrigin }) {
  const listPath = join(home, '.agents', 'home-projects.json');
  const refuse = (cause) => new Error(`${listPath}: ${cause}`);
  const projects = readList(home, listPath, refuse);

  const entry = projects.find((candidate) => candidate.name === name);
  if (entry === undefined) throw refuse(`no project is named "${name}"`);
  if (enrolledOnly && entry.coordinated !== true) throw refuse(`project "${name}" is not marked "coordinated": true`);
  let folder;
  try {
    folder = statSync(entry.path).isDirectory();
  } catch {
    folder = false;
  }
  if (!folder) throw refuse(`project "${name}"'s path ${entry.path} is not an existing folder`);
  const key = projectKey(entry.path);

  let slug;
  if (startupOrigin) {
    const cloneRoots = projects.flatMap(({ path }) => [path, realPath(path)]);
    slug = githubRepositoryOf(startupOrigin(entry.path, cloneRoots));
    if (!slug || !GITHUB_REPOSITORY.test(slug)) throw refuse(`project "${name}"'s clone has no GitHub HTTPS or SSH fetch origin`);
  } else {
    const readGit = git ?? defaultRunner(gitExecutable(), 'git.exe', {});
    try {
      slug = deliveryOriginSlug(readGit(['-C', entry.path, 'config', '--get', 'remote.origin.url']).trim());
    } catch (error) {
      throw refuse(`project "${name}"'s clone has no github.com origin (${/** @type {Error} */ (error).message})`);
    }
  }
  if (slug.toLowerCase() !== entry.repository.toLowerCase()) {
    if (startupOrigin) throw refuse(`project "${name}"'s clone fetch origin does not name ${entry.repository}`);
    throw refuse(`project "${name}"'s clone origin is ${slug}, not ${entry.repository}`);
  }
  // The board tools read a listed board's cards in its owner's repository, so the two owners must agree.
  const [repositoryOwner, repositoryName] = entry.repository.split('/');
  if (repositoryOwner.toLowerCase() !== entry.board.owner.toLowerCase()) {
    throw refuse(`project "${name}"'s repository owner ${repositoryOwner} is not its board owner ${entry.board.owner}`);
  }

  return {
    root: entry.path,
    repository: entry.repository,
    key,
    readBoard(gh) {
      const answer = gh(['api', `users/${entry.board.owner}`, '--jq', '.type']).trim();
      const ownerType = OWNER_TYPES.get(answer);
      if (ownerType === undefined) {
        throw refuse(`project "${name}"'s board owner ${entry.board.owner} is a ${answer}, not a User or an Organization`);
      }
      return { owner: entry.board.owner, ownerType, project: entry.board.project, repository: repositoryName };
    },
  };
}
