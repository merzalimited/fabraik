// home-init.mjs — `fabraik init --home <tag>`: sets a Home up from one verified release. It builds the release's
// read-only cache, writes the three policy files and then the lock, and commits whichever of the four HEAD does not
// track. Nothing published is ever overwritten or deleted, so a rerun adopts what an interrupted run left.
// Exits: 0 something was published, committed or rebuilt; 1 refused with nothing written to the Home; 3 already set
// up; 4 incomplete.

import { spawnSync } from 'node:child_process';
import { linkSync, lstatSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { readRegular } from './fabraik-check.mjs';
import { loadRelease } from './fabraik-release.mjs';
import { MANIFEST_PATH, settingsWithSeats } from '../../src/scripts/lib/factory-sync.mjs';
import { homeRepositories } from '../../src/scripts/lib/home-project.mjs';
import { LOCK_PATH, buildCache, cacheRoot, committedLockState, localReadEnv, lockProblem, parseLock, renderLock, requireNoFetch, unbornHead } from './home-release.mjs';
import { LANE_POLICY_PATH, isWorkTreeRoot, lanePolicyRefusal, withoutRepositoryVariables } from './init.mjs';
import { starterLanePolicy } from './init-project-files.mjs';
import { SETTINGS_PATH, readSettingsFile, readSettingsHeader } from '../../src/scripts/lib/runtimes.mjs';

export const PROJECT_LIST_PATH = '.agents/home-projects.json';
// The Home policy allows no direct route; `products.default` holds the adopter's document locations for every enrolled product.
const { assets, reviewAssets, prose, releaseNotes, instructionRoots, citations } = JSON.parse(starterLanePolicy([]));
export const HOME_LANE_POLICY = `${JSON.stringify({
  schema: 1, direct: [], settingsSave: 'render', assets: [], reviewAssets: [], prose: [], releaseNotes: [], instructionRoots: [], citations: [],
  products: { default: { assets, reviewAssets, prose, releaseNotes, instructionRoots, citations } },
}, null, 2)}\n`;
const POLICY_FILES = [
  [PROJECT_LIST_PATH, '{"projects":[]}\n'],
  [SETTINGS_PATH, `${JSON.stringify({ version: 1, seats: {} }, null, 2)}\n`],
  [LANE_POLICY_PATH, HOME_LANE_POLICY],
];
const NO_IDENTITY = 'no Git identity for the Home commit; set user.name and user.email in the Home repository';

const message = (error) => /** @type {Error} */ (error).message;

// The Home's lock, or undefined where it has none; a lock under a linked folder, or one that is not a regular file, throws.
export function readLock(root) {
  let bytes;
  try {
    bytes = readRegular(root, LOCK_PATH);
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return undefined;
    throw error;
  }
  return parseLock(bytes);
}

// Throws the refusal sentence where the Home holds a lane policy the engine would refuse; an absent policy passes.
function judgePolicy(root, env) {
  if (lstatSync(join(root, LANE_POLICY_PATH), { throwIfNoEntry: false }) === undefined) return;
  const refusal = lanePolicyRefusal(root, readRegular(root, LANE_POLICY_PATH), env);
  if (refusal !== null) throw new Error(refusal);
}

// Judges the Home file at `path` that this run did not publish, which it adopts only if it is valid.
function judgeWinner(root, path, release, env) {
  if (path === LOCK_PATH) {
    const problem = lockProblem(parseLock(readRegular(root, LOCK_PATH)), release);
    if (problem !== null) throw new Error(problem);
  } else if (path === PROJECT_LIST_PATH) {
    homeRepositories(root);
  } else if (path === LANE_POLICY_PATH) {
    judgePolicy(root, env);
  } else {
    settingsWithSeats(readSettingsFile(root), release.manifest);
  }
}

/**
 * @param {{ target: string, tag: string, canonical: string, exec: (args: string[]) => string, log: (line: string) => void,
 *   env: Record<string, string | undefined>, platform: string, home: string }} options
 */
export async function runHomeInit({ target, tag, canonical, exec, log, env: handed, platform, home }) {
  const refuse = (cause) => {
    log(`init --home: refused (${cause}); nothing was written to the Home.`);
    return 1;
  };
  // Every Git read sees the objects a clone receives, with no replacement view and no fetch, and takes paths literally.
  // The probe runs first, so every later Git call is made by a Git that runs and can refuse a fetch.
  try {
    requireNoFetch(localReadEnv(handed));
  } catch (error) {
    return refuse(message(error));
  }
  const scoped = withoutRepositoryVariables(handed);
  if (scoped === undefined) return refuse('the Git environment could not be read');
  const env = localReadEnv(scoped);
  const root = resolve(target);
  const failure = (run) => new Error(/** @type {NodeJS.ErrnoException | undefined} */ (run.error)?.code ?? (run.stderr.trim().split('\n')[0] || `git exited with status ${run.status}`));
  /** @param {string[]} args */
  const git = (args) => {
    const run = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', env });
    if (run.status !== 0) throw failure(run);
    return run.stdout;
  };
  try {
    if (!isWorkTreeRoot(root, env)) return refuse(`${root} is not the top folder of a git repository`);
  } catch (error) {
    return refuse(`the identity of ${root} could not be verified: ${message(error)}`);
  }

  let lock;
  let settingsText;
  let head;
  let gitDir;
  let untracked;
  try {
    if (lstatSync(join(root, MANIFEST_PATH), { throwIfNoEntry: false }) !== undefined) throw new Error(`${MANIFEST_PATH} is present, so this repository holds an installed workflow, not a Home`);
    lock = readLock(root);
    if (lock?.mode === 'git') throw new Error('the Home uses a Git lock and cannot be initialized from a release');
    if (lock !== undefined && lock.tag !== tag) throw new Error(`the Home is locked to ${lock.tag}; init does not change a Home's lock`);
    homeRepositories(root);
    settingsText = readSettingsFile(root);
    readSettingsHeader(settingsText, SETTINGS_PATH);
    judgePolicy(root, env);
    gitDir = git(['rev-parse', '--absolute-git-dir']).trim();
    head = spawnSync('git', ['-C', root, 'rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], { encoding: 'utf8', env }).stdout.trim();
    // A detached HEAD passes (exit 1); a HEAD naming a ref outside refs/heads/ is no branch to commit the lock to.
    const symbolic = spawnSync('git', ['-C', root, 'symbolic-ref', '-q', 'HEAD'], { encoding: 'utf8', env });
    const notBranch = symbolic.status === 0 && !symbolic.stdout.trim().startsWith('refs/heads/') ? new Error(`HEAD names ${symbolic.stdout.trim()}, not a branch; check out a branch`) : undefined;
    if (head === '') {
      if (notBranch !== undefined) throw notBranch;
      if (!unbornHead((args) => spawnSync('git', ['-C', root, ...args], { env }))) throw new Error('HEAD does not resolve to a commit');
    }
    if (symbolic.status !== 0 && symbolic.status !== 1) throw failure(symbolic);
    // The committed lock is judged before the tracked-path reads, so a folder committed at the lock path is refused as irregular rather than
    // failing the missing-file probe on a path under the working lock.
    const committed = lock === undefined ? undefined : committedLockState(root, env, lock);
    if (committed === 'irregular') throw new Error(`the lock committed at HEAD is not a regular file; commit ${LOCK_PATH} as a regular file`);
    if (committed === 'differs') throw new Error(`lock differs from the lock committed at HEAD; restore ${LOCK_PATH} from Git history`);
    const paths = [...POLICY_FILES.map(([path]) => path), LOCK_PATH];
    const tracked = head === '' ? [] : git(['ls-tree', '-r', '-z', '--name-only', head, '--', ...paths]).split('\0').filter(Boolean);
    const missing = tracked.find((path) => lstatSync(join(root, path), { throwIfNoEntry: false }) === undefined);
    if (missing !== undefined) throw new Error(`${missing} is tracked at HEAD but missing; restore it from Git history`);
    untracked = paths.filter((path) => !tracked.includes(path));
    // Only a run that commits needs a branch; a cache-only run moves no ref.
    if (untracked.length > 0 && notBranch !== undefined) throw notBranch;
    if (untracked.length > 0) {
      try {
        for (const name of ['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT']) git(['var', name]);
      } catch {
        throw new Error(NO_IDENTITY);
      }
    }
  } catch (error) {
    return refuse(message(error));
  }

  let release;
  try {
    release = await loadRelease({ tag, exec, canonical });
    const problem = lock === undefined ? null : lockProblem(lock, release);
    if (problem !== null) throw new Error(problem);
    settingsWithSeats(settingsText, release.manifest);
  } catch (error) {
    return refuse(message(error));
  }

  let cache;
  try {
    cache = buildCache({ release, root: cacheRoot(handed, platform, home), platform });
  } catch (error) {
    return refuse(`the release cache could not be published: ${message(error)}`);
  }

  const { digest } = release.metadata;
  const verified = lock ?? { version: 1, canonical: release.manifest.canonical, commit: release.commit, ...release.metadata };
  const files = [...POLICY_FILES, [LOCK_PATH, renderLock(verified)]];
  const absent = files.filter(([path]) => lstatSync(join(root, path), { throwIfNoEntry: false }) === undefined);
  const cacheLine = `cache ${cache.folder} ${cache.built ? 'built' : 'verified'}`;
  if (absent.length === 0 && untracked.length === 0) {
    if (!cache.built) {
      log(`already set up: nothing written; the Home is locked to ${tag} (${digest}), ${cacheLine}, commit ${head}`);
      return 3;
    }
    log(`init --home: the Home is locked to ${tag} (${digest}), ${cacheLine}, commit ${head}`);
    return 0;
  }

  // Each file is staged inside the git folder and published by hard link, so a kill leaves no partial file in the Home.
  let staging;
  const published = [];
  const removeStaging = () => {
    try {
      rmSync(staging, { recursive: true, force: true });
      return undefined;
    } catch (error) {
      return `init --home: incomplete: the staging folder ${staging} could not be removed (${message(error)}); remove it`;
    }
  };
  try {
    staging = mkdtempSync(join(gitDir, 'fabraik-home-'));
    for (const [path, bytes] of absent) {
      // The preflight refused a linked .agents; a link placed after it is a known race limit that re-checking here could not close.
      mkdirSync(dirname(join(root, path)), { recursive: true });
      const staged = join(staging, basename(path));
      writeFileSync(staged, bytes, { flag: 'wx' });
      try {
        linkSync(staged, join(root, path));
        published.push(path);
      } catch (error) {
        if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'EEXIST') throw error;
      }
    }
    // Every Home path this run did not publish is judged against the release before anything is committed, whoever wrote it. A file edited after this judgement and before the commit is a known race limit.
    for (const [path] of files) if (!published.includes(path)) judgeWinner(root, path, release, env);
  } catch (error) {
    const stagingLine = staging === undefined ? undefined : removeStaging();
    if (published.length === 0) refuse(message(error));
    else log(`init --home: incomplete: ${published.join(', ')} written but the Home is not set up (${message(error)}); run fabraik init --home ${tag} again`);
    if (stagingLine !== undefined) log(stagingLine);
    return published.length === 0 && stagingLine === undefined ? 1 : 4;
  }

  let commit = head;
  let status = 0;
  if (untracked.length > 0) {
    try {
      const hooks = join(staging, 'hooks');
      mkdirSync(hooks);
      git(['add', '--', ...untracked]);
      git(['-c', `core.hooksPath=${hooks}`, 'commit', '--quiet', '-m', `Lock Fabraik Home to ${tag}`, '--', ...untracked]);
      commit = git(['rev-parse', 'HEAD']).trim();
    } catch (error) {
      log(`init --home: incomplete: the Home files are written but not committed (${message(error)}); run fabraik init --home ${tag} again`);
      status = 4;
    }
    // A Git filter or hook can change the lock on its way into the commit; both copies must hold the lock this run verified.
    if (status === 0 && untracked.includes(LOCK_PATH)) {
      let state;
      let unreadable;
      try {
        state = committedLockState(root, env, verified);
      } catch (error) {
        unreadable = message(error);
      }
      if (unreadable !== undefined) {
        log(`init --home: incomplete: the lock committed at HEAD could not be read (${unreadable}); run fabraik check to judge it`);
        status = 4;
      } else {
        let working;
        try {
          working = readLock(root);
        } catch {
          working = undefined;
        }
        if (state !== 'same' || !isDeepStrictEqual(working, verified)) {
          log(`init --home: incomplete: the lock committed at HEAD or the one in the checkout is not the lock this run verified; find what changed it before you rely on this Home`);
          status = 4;
        }
      }
    }
  }
  const stagingLine = removeStaging();
  if (stagingLine !== undefined) {
    log(stagingLine);
    return 4;
  }
  if (status === 0) log(`init --home: the Home is locked to ${tag} (${digest}), ${cacheLine}, commit ${commit}`);
  return status;
}
