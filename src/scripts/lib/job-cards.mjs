// job-cards.mjs: which cards have a job, read from git. `parseWorktreeList` reads git's worktree registry,
// `registeredJobWorktrees` the registered job worktrees by card and `jobBranchCards` the cards with a local branch job/N;
// the coordinator and the cleanup read the same identification.

import { basename, isAbsolute, posix as posixPath, win32 } from 'node:path';

export const JOB_BRANCH_REF = /^refs\/heads\/job\/([1-9]\d*)$/;
export const JOB_BRANCH = /^job\/([1-9]\d*)$/;
// A literal, not merge-evidence's COMMIT_TEXT: merge-evidence loads this module through home-project before it defines that.
export const FULL_COMMIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
export const oneLine = (text) => text.replace(/\s*[\r\n]+\s*/g, ' ').trim();
const WORKTREE_ATTRIBUTES = new Set(['HEAD', 'branch', 'detached', 'bare', 'locked', 'prunable']);

// The records of `git worktree list --porcelain -z`, the main worktree first, each { path, ...attributes } with an
// attribute's value '' when it has none; null when any record is unreadable.
/** @typedef {{ path: string, [attribute: string]: string | undefined }} WorktreeRecord */
/** @param {string} stdout @param {NodeJS.Platform} [platform] */
export function parseWorktreeList(stdout, platform = process.platform) {
  const fields = stdout.split('\0');
  if (fields.pop() !== '') return null;
  /** @type {WorktreeRecord[]} */
  const records = [];
  /** @type {WorktreeRecord | null} */
  let record = null;
  for (const field of fields) {
    if (field === '') {
      if (!record) return null;
      records.push(record);
      record = null;
      continue;
    }
    const space = field.indexOf(' ');
    const key = space === -1 ? field : field.slice(0, space);
    const value = space === -1 ? '' : field.slice(space + 1);
    if (!record) {
      if (key !== 'worktree' || !(platform === 'win32' ? win32.isAbsolute : isAbsolute)(value)) return null;
      record = { path: value };
    } else if (WORKTREE_ATTRIBUTES.has(key) && !(key in record)) {
      record[key] = value;
    } else {
      return null;
    }
  }
  return record || records.length === 0 ? null : records;
}
// Herdr lists a Windows folder with forward slashes and its own drive letter case, so on win32 the folder and the root
// compare as resolved Windows paths with case folded; an empty or relative folder resolves against no directory, so it matches no root.
export const sameFolder = (folder, root, platform) => (platform === 'win32' ? win32.isAbsolute(folder) && win32.resolve(folder).toLowerCase() === win32.resolve(root).toLowerCase() : folder === root);

// What `work` returns, or a throw naming `what` could not be read and why.
export function readOf(what, work) {
  try {
    return work();
  } catch (error) {
    throw new Error(`${what} could not be read: ${oneLine(/** @type {Error} */ (error).message)}`);
  }
}

// Registered job worktrees by card. A job branch names its card, wherever it is registered. A detached job must be in
// one of the two job layouts or a child `job-<N>` or `<N>` of a folder `layouts` adds. Git paths and card identities
// must be unambiguous.
// On win32 git prints forward-slash paths: each is read in its Windows form and layouts and duplicates compare as Windows folders.
/** @param {string} root @param {(args: string[]) => string} git @param {NodeJS.Platform} [platform] @param {string[]} [layouts] */
export function registeredJobWorktrees(root, git, platform = process.platform, layouts = []) {
  const windows = platform === 'win32';
  const { dirname, join, normalize } = windows ? win32 : posixPath;
  const records = readOf('the worktrees', () => parseWorktreeList(git(['worktree', 'list', '--porcelain', '-z']), platform));
  if (!records) throw new Error('the worktrees could not be read: git worktree list printed an unreadable registry');
  const legacy = join(root, '.claude', 'worktrees');
  const siblings = join(dirname(root), 'jobs');
  const paths = [];
  /** @type {Map<number, { path: string, head: string, detached: boolean }>} */
  const worktrees = new Map();
  for (const record of records) {
    const { HEAD, branch } = record;
    const path = windows ? normalize(record.path) : record.path;
    if (join(path) !== path || paths.some((known) => sameFolder(known, path, platform))) throw new Error(`the worktree path ${path} is malformed or registered more than once`);
    paths.push(path);
    if ('bare' in record) continue;
    const detached = 'detached' in record;
    if (!FULL_COMMIT.test(HEAD) || (detached ? record.detached !== '' || 'branch' in record : !branch?.startsWith('refs/heads/'))) {
      throw new Error(`the worktree record for ${path} has no valid HEAD and branch or detached state`);
    }
    const folder = windows ? win32.basename(path) : basename(path);
    const parent = dirname(path);
    const layoutCard = (sameFolder(parent, siblings, platform) ? /^([1-9]\d*)$/
      : sameFolder(parent, legacy, platform) ? /^job-([1-9]\d*)$/
        : layouts.some((layout) => sameFolder(parent, layout, platform)) ? /^(?:job-)?([1-9]\d*)$/ : null)?.exec(folder)?.[1];
    const branchCard = JOB_BRANCH_REF.exec(branch ?? '')?.[1];
    if (branchCard && layoutCard && branchCard !== layoutCard) {
      throw new Error(`the worktree ${path} identifies different cards by path and branch ${branch}`);
    }
    const card = Number(detached ? layoutCard : branchCard);
    if (!card) continue;
    if (worktrees.has(card)) throw new Error(`more than one worktree is registered for card ${card}`);
    worktrees.set(card, { path, head: HEAD, detached });
  }
  return worktrees;
}

// The cards with a local branch job/N.
export function jobBranchCards(git) {
  /** @type {Set<number>} */
  const cards = new Set();
  for (const ref of readOf('the job branches', () => git(['for-each-ref', '--format=%(refname)', 'refs/heads/job/'])).split(/\r?\n/)) {
    const card = JOB_BRANCH_REF.exec(ref)?.[1];
    if (card) cards.add(Number(card));
  }
  return cards;
}
