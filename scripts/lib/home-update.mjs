// home-update.mjs — `fabraik update [<tag>]` in a Home: activates another verified release by committing the lock alone
// on the Home's branch. The active release and its cache are verified first, so a Home never advances from a damaged
// selection; the target is verified and its cache built or reused verified; then one commit holding only the new lock
// is built by plumbing from C0, the HEAD the run started on, and the branch moves to it only if it still names C0. No
// digest folder is ever altered or removed, so an older release stays resolvable and `update <older tag>` rolls back.
// The lock's canonical repository is the authority for every catalog and release read.
// The target's decisions print before activation; each crossed release's adopt lines print after exit 0, with no lane
// locked.
// An activation that changes the delivery-lane or Home coordinator contract is held while a job, live or retained, of a
// project the list committed at C0 coordinates remains, or a delivery record of its lane; on Linux and Windows every such
// lane stays locked from that read through the write.
//   holdsHomeLock(target): whether `target` holds a Home lock, as `check` decides a Home.
//   runHomeUpdate(options): 0 activated, 1 refused with the lock unchanged, 2 usage, 3 already at the target,
//     4 incomplete or the hold undecided, 7 held with the target's cache staged.
// Known limit: a lock moved out of band (`git revert`, `reset`, `merge` or `pull`) is not judged here.

import { spawnSync } from 'node:child_process';
import { lstatSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { readRegular } from './fabraik-check.mjs';
import { adoptLines, decisionLines, listReleases, loadRelease, quote, validReleaseTag } from './fabraik-release.mjs';
import { MANIFEST_PATH, settingsWithSeats } from '../../src/scripts/lib/factory-sync.mjs';
import { ghExec } from '../../src/scripts/lib/gh-exec.mjs';
import { readLock } from './home-init.mjs';
import { LOCK_PATH, buildCache, cacheParentProblem, cacheRoot, committedLockState, localReadEnv, lockProblem, parseLock, renderLock, requireNoFetch, verifyCache } from './home-release.mjs';
import { isWorkTreeRoot, withoutRepositoryVariables } from './init.mjs';
import { readSettingsFile } from '../../src/scripts/lib/runtimes.mjs';
import { NO_HOOKS } from '../../src/scripts/lib/settings-save.mjs';
import { DELIVERY_LANE_CONTRACT } from '../../src/scripts/lib/workflow-pin.mjs';

const WAIT_FOR_UPDATE = 'for any running `fabraik update` to finish';
const REVIEW_LOCK = 'the lock with `git diff --cached` and `git diff`, saving any edit you mean to keep';
const RESTORE_LOCK = `\`git restore --staged --worktree -- ${LOCK_PATH}\``;
const LEFTOVER_FILE = 'A leftover .agents/.fabraik-lock.json.update-* file is safe to delete once no update runs';
const SAFE_REPAIR = `wait ${WAIT_FOR_UPDATE}; review ${REVIEW_LOCK}; then run ${RESTORE_LOCK}. ${LEFTOVER_FILE}`;
const DISAGREE = 'the lock committed at HEAD, its staged entry and the lock in the checkout disagree';

const message = (error) => /** @type {Error} */ (error).message;

/** @param {string} target */
export function holdsHomeLock(target) {
  try {
    return lstatSync(join(resolve(target), LOCK_PATH), { throwIfNoEntry: false }) !== undefined;
  } catch {
    // A lock path that cannot be looked at is no Home's, as `check` decides.
    return false;
  }
}

/**
 * @param {{ root: string, tag?: string, exec: (args: string[]) => string, log: (line: string) => void,
 *   env: Record<string, string | undefined>, platform: string, home: string,
 *   herdrApp?: import('../../src/scripts/lib/board-claim.mjs').HerdrCommand, hc?: import('../../src/scripts/lib/board-claim.mjs').HerdrCommand,
 *   gh?: (args: string[]) => string, deliveryState?: Omit<import('../../src/scripts/lib/coordinator.mjs').DeliveryState, 'platform'> }} options
 */
export async function runHomeUpdate({ root, tag, exec, log, env: handed, platform, home, herdrApp, hc, gh = ghExec, deliveryState }) {
  if (tag !== undefined && !validReleaseTag(tag)) {
    log('usage: update in a Home takes an optional numbered release tag');
    return 2;
  }
  const refuse = (cause) => {
    log(`update: refused (${cause}); the lock is unchanged.`);
    return 1;
  };
  const disagree = (status, reason) => {
    let repair = SAFE_REPAIR;
    let separator = ';';
    if (status === 1 && reason === 'bytes') {
      try {
        const fields = git(['check-attr', '-z', 'working-tree-encoding', '--', LOCK_PATH]).split('\0');
        if (fields.length === 4 && fields[0] === LOCK_PATH && fields[1] === 'working-tree-encoding' && fields[3] === ''
          && fields[2] !== '' && !/^(?:set|unset|unspecified|utf-?8)$/i.test(fields[2])) {
          separator = '.';
          repair = `working-tree-encoding is set on the lock. Wait ${WAIT_FOR_UPDATE}. Review ${REVIEW_LOCK}. Locate the attributes file with \`git rev-parse --git-path info/attributes\`, create it if absent, and append \`${LOCK_PATH} !working-tree-encoding\` on a new line. Then run ${RESTORE_LOCK} and retry. ${LEFTOVER_FILE}`;
        }
      } catch {
        // A failed attribute lookup leaves the generic repair available.
      }
    }
    log(`update: ${status === 1 ? 'refused' : 'incomplete'} (${DISAGREE})${separator} ${repair}.`);
    return status;
  };
  // Every Git read sees only local objects with no replacement view, and takes paths literally, as `init --home` reads.
  try {
    requireNoFetch(localReadEnv(handed));
  } catch (error) {
    return refuse(message(error));
  }
  const scoped = withoutRepositoryVariables(handed);
  if (scoped === undefined) return refuse('the Git environment could not be read');
  const env = localReadEnv(scoped);
  /** @param {string[]} args @param {import('node:child_process').SpawnSyncReturns<string | Buffer>} run */
  const gitFailure = (args, run) => new Error(`git ${args[args[0] === '-c' ? 2 : 0]} failed: ${/** @type {NodeJS.ErrnoException | undefined} */ (run.error)?.code ?? (run.stderr.toString().trim().split('\n')[0] || `exit ${run.status}`)}`);
  // No fsmonitor hook of the checkout runs, as none of its index or ref hooks does.
  /** @param {string} folder */
  const gitIn = (folder) => /** @param {string[]} args @param {{ input?: string | Buffer }} [options] */ (args, { input } = {}) => {
    const run = spawnSync('git', ['-C', folder, '-c', 'core.fsmonitor=false', ...args], { encoding: 'utf8', input, env });
    if (run.status !== 0) throw gitFailure(args, run);
    return run.stdout;
  };
  // The same run for output that is bytes, not text, and has no size cap.
  /** @param {string} folder */
  const gitBytesIn = (folder) => /** @param {string[]} args */ (args) => {
    const run = spawnSync('git', ['-C', folder, '-c', 'core.fsmonitor=false', ...args], { env, maxBuffer: Infinity });
    if (run.status !== 0) throw gitFailure(args, run);
    return run.stdout;
  };
  const git = gitIn(root);
  const gitBytes = gitBytesIn(root);

  // 1. Preconditions: C0's lock, its staged entry and the working lock agree.
  let c0;
  let branch;
  let entry;
  let lock;
  try {
    if (!isWorkTreeRoot(root, env)) throw new Error(`${root} is not the top folder of a git repository`);
    if (lstatSync(join(root, MANIFEST_PATH), { throwIfNoEntry: false }) !== undefined) throw new Error('target holds both a Home lock and an installed manifest; keep only one of them');
    const head = spawnSync('git', ['-C', root, 'rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], { encoding: 'utf8', env });
    if (head.status !== 0) throw new Error('HEAD does not resolve to a commit');
    c0 = head.stdout.trim();
    const symbolic = spawnSync('git', ['-C', root, 'symbolic-ref', '-q', 'HEAD'], { encoding: 'utf8', env });
    if (symbolic.status !== 0 || !symbolic.stdout.startsWith('refs/heads/')) throw new Error('HEAD is not on a branch; check out the Home branch');
    // Only Git's line ending is dropped, so a branch is named exactly as Git printed it.
    branch = symbolic.stdout.replace(/\n$/, '').slice('refs/heads/'.length);
    try {
      for (const name of ['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT']) git(['var', name]);
    } catch {
      throw new Error('no Git identity for the Home commit; set user.name and user.email in the Home repository');
    }
    const listed = git(['ls-tree', '-z', c0, '--', LOCK_PATH]);
    if (listed === '') throw new Error('the lock is not committed at HEAD; run fabraik init --home to commit it');
    const [mode, , oid] = listed.slice(0, listed.indexOf('\t')).split(' ');
    if (mode !== '100644' && mode !== '100755') throw new Error(`the lock committed at HEAD is not a regular file; commit ${LOCK_PATH} as a regular file`);
    entry = { mode, oid };
    // Read as bytes, so a lock that is not UTF-8 is refused as such rather than decoded.
    const committed = spawnSync('git', ['-C', root, 'cat-file', 'blob', oid], { env });
    if (committed.status !== 0) throw new Error('the lock committed at HEAD could not be read');
    lock = parseLock(committed.stdout);
    if (lock.mode === 'git') throw new Error('the Home uses a Git lock and cannot be updated to a release');
  } catch (error) {
    return refuse(message(error));
  }
  // The staged entry is one stage-0 entry with C0's mode and blob. The working lock, a regular file, agrees when its bytes
  // equal C0's blob or that blob with CR LF line endings, and where core.fileMode is true its owner-execute bit is set
  // exactly when the staged mode is 100755. Attributes inform advice only; no configured conversion runs and the index
  // is not refreshed. A rewrite that changes only line endings may be overwritten.
  const mismatch = () => {
    if (git(['ls-files', '--stage', '-z', '--', LOCK_PATH]) !== `${entry.mode} ${entry.oid} 0\t${LOCK_PATH}\0`) return 'other';
    let working;
    let mode;
    try {
      working = readRegular(root, LOCK_PATH);
      mode = lstatSync(join(root, LOCK_PATH)).mode;
    } catch {
      return 'other';
    }
    const blob = gitBytes(['cat-file', 'blob', entry.oid]);
    if (!working.equals(blob) && !working.equals(Buffer.from(blob.toString('latin1').replace(/\n/g, '\r\n'), 'latin1'))) return 'bytes';
    if (git(['config', '--type=bool', '--default', 'true', '--get', 'core.fileMode']).trim() !== 'true') return null;
    return ((mode & 0o100) !== 0) === (entry.mode === '100755') ? null : 'other';
  };
  try {
    const reason = mismatch();
    if (reason !== null) return disagree(1, reason);
  } catch (error) {
    return refuse(message(error));
  }

  // 2. Target, and 3. the active release and its cache.
  let releases;
  let active;
  try {
    releases = cacheRoot(handed, platform, home);
    if (tag === undefined) {
      const newest = (await listReleases({ exec, canonical: lock.canonical })).at(-1);
      if (newest === undefined) throw new Error(`the release catalog of ${lock.canonical} lists no release`);
      tag = newest.tag;
      log(`update: no tag given; newest release by publish time is ${tag}`);
    }
    active = await loadRelease({ tag: lock.tag, exec, canonical: lock.canonical });
    const problem = lockProblem(lock, active);
    if (problem !== null) throw new Error(problem);
  } catch (error) {
    return refuse(message(error));
  }
  const activeFolder = join(releases, active.metadata.digest.replace(':', '-'));
  // The remedies `check` gives for the same findings.
  const parentProblem = cacheParentProblem(releases);
  if (parentProblem !== null) {
    log(`cache: ${parentProblem}, then run fabraik init --home ${lock.tag}`);
    return refuse(`the active release's cache ${activeFolder} does not verify`);
  }
  const findings = verifyCache({ release: active, folder: activeFolder, platform });
  if (findings.length === 1 && findings[0].path === '.' && findings[0].cause === 'a link, not a folder') {
    log(`cache: ${activeFolder} is a link; remove the link itself, removing nothing through it, then run fabraik init --home ${lock.tag}`);
    return refuse(`the active release's cache ${activeFolder} does not verify`);
  }
  if (findings.length > 0) {
    for (const { path, cause } of findings) log(`cache: ${quote(path)} ${cause}; remove the folder after making it writable, then run fabraik init --home ${lock.tag}`);
    return refuse(`the active release's cache ${activeFolder} does not verify`);
  }
  if (tag === lock.tag) {
    log(`update: already at ${tag}; nothing written, the lock is unchanged.`);
    return 3;
  }

  // 4. The target release, judged against the Home's settings, and its cache.
  let next;
  let cache;
  try {
    next = await loadRelease({ tag: /** @type {string} */ (tag), exec, canonical: lock.canonical });
    for (const line of decisionLines(next)) log(line);
    settingsWithSeats(readSettingsFile(root), next.manifest);
    cache = buildCache({ release: next, root: releases, platform });
  } catch (error) {
    return refuse(message(error));
  }
  const verified = { ...lock, canonical: next.manifest.canonical, commit: next.commit, ...next.metadata };
  const bytes = renderLock(verified);

  // Steps 6 to 9, run once the hold allows.
  const activate = async () => {
    // 6. An edit made to the staged entry or the working lock during verification is caught; a moved branch is left to
    // the compare-and-swap below.
    try {
      const reason = mismatch();
      if (reason !== null) return disagree(1, reason);
    } catch (error) {
      return refuse(message(error));
    }

    // 7. One commit on C0 holding only the new lock, built with no index; the branch moves only from C0.
    let commit;
    let blob;
    try {
      blob = git(['hash-object', '-w', '--no-filters', '--stdin'], { input: bytes }).trim();
      const [folderName, fileName] = LOCK_PATH.split('/');
      /** @param {string} treeish @param {string} name @param {string} replacement */
      const withEntry = (treeish, name, replacement) => {
        const listing = gitBytes(['ls-tree', '-z', treeish]);
        const entries = [];
        let from = 0;
        for (let end = listing.indexOf(0); end !== -1; from = end + 1, end = listing.indexOf(0, from)) entries.push(listing.subarray(from, end));
        const at = entries.findIndex((line) => line.subarray(line.indexOf(9) + 1).equals(Buffer.from(name)));
        if (at === -1) throw new Error(`${name} is not in ${treeish}`);
        entries[at] = Buffer.from(replacement);
        return git(['mktree', '-z'], { input: Buffer.concat(entries.map((line) => Buffer.concat([line, Buffer.alloc(1)]))) }).trim();
      };
      const folderTree = withEntry(`${c0}:${folderName}`, fileName, `${entry.mode} blob ${blob}\t${fileName}`);
      const tree = withEntry(c0, folderName, `040000 tree ${folderTree}\t${folderName}`);
      commit = git(['commit-tree', tree, '-p', c0, '-m', `Lock Fabraik Home to ${tag}`]).trim();
      try {
        git([...NO_HOOKS, 'update-ref', '-m', `fabraik update: lock ${tag}`, `refs/heads/${branch}`, commit, c0]);
      } catch (error) {
        return refuse(`${branch} moved since this update began, so the activation was not committed (${message(error)}); run fabraik check, then update again`);
      }
    } catch (error) {
      return refuse(message(error));
    }
    log(`update: ${branch} now locks ${tag}; updating the checkout`);

    // 8. The checkout follows only while HEAD is the new commit and the staged entry and working lock are still C0's.
    try {
      if (git(['rev-parse', 'HEAD']).trim() !== commit || mismatch() !== null) return disagree(4, null);
      git([...NO_HOOKS, 'update-index', '--cacheinfo', `${entry.mode},${blob},${LOCK_PATH}`]);
      // Written beside the lock, so the rename stays on one filesystem.
      const written = join(root, '.agents', `.fabraik-lock.json.update-${process.pid}`);
      writeFileSync(written, bytes, { flag: 'wx', mode: entry.mode === '100755' ? 0o755 : 0o644 });
      renameSync(written, join(root, LOCK_PATH));
    } catch (error) {
      log(`update: incomplete: ${branch} locks ${tag} but the checkout could not be updated (${message(error)}); ${SAFE_REPAIR}.`);
      return 4;
    }

    // 9. Both copies hold the lock this run verified.
    let state;
    let working;
    let staged;
    try {
      state = committedLockState(root, scoped, verified);
      working = readLock(root);
      staged = git(['ls-files', '--stage', '-z', '--', LOCK_PATH]);
    } catch (error) {
      log(`update: incomplete: the lock could not be read back (${message(error)}); run fabraik check to judge it`);
      return 4;
    }
    if (state !== 'same' || !isDeepStrictEqual(working, verified) || staged !== `${entry.mode} ${blob} 0\t${LOCK_PATH}\0`) {
      log('update: incomplete: the lock committed at HEAD or the one in the checkout is not the lock this run verified; find what changed it before you rely on this Home');
      return 4;
    }
    log(`update: the Home is locked to ${tag} (${next.metadata.digest}), cache ${cache.folder} ${cache.built ? 'built' : 'verified'}, commit ${commit}`);
    return 0;
  };

  const activateUnlessHeld = async () => {
    // 5. The hold. Each contract is judged alone by its bytes, presence included, in the active and target releases.
    const coordinator = await import('../../src/scripts/lib/coordinator.mjs');
    /** @param {string} path */
    const contractChanged = (path) => {
      const bytesOf = (release) => release.manifest.entries.find((listed) => listed.path === path)?.sha256;
      return bytesOf(active) !== bytesOf(next);
    };
    const laneChanged = contractChanged(DELIVERY_LANE_CONTRACT);
    if (!laneChanged && !contractChanged(coordinator.HOME_COORDINATOR_CONTRACT)) return activate();
    const held = (cause) => {
      log(`update: held (${cause}); the lock is unchanged and ${tag}'s cache is staged at ${cache.folder}; update again once it drains.`);
      return 7;
    };
    /** @type {number | undefined} */
    let activated;
    // The coordinator's reads take the platform as Node names it.
    const nodePlatform = /** @type {NodeJS.Platform} */ (platform);
    try {
      const projects = coordinator.committedCoordinatedProjects(git, c0, root);
      if (projects.length === 0) return activate();
      const { herdrCommand } = await import('../../src/scripts/lib/board-claim.mjs');
      const job = await coordinator.firstProjectJob({ hc: hc ?? herdrCommand('hc', 5_000), spaces: await coordinator.listSpaces(herdrApp ?? herdrCommand('herdr-app', 5_000)), projects, platform: nodePlatform });
      if (job !== undefined) return held(`a job of project ${job.name} is live or retained in terminal ${job.address}`);
      // Two enrolled clones of one repository share its lane, which is locked once.
      const lanes = [...new Map(projects.map(({ name, path, repository }) => {
        const lane = coordinator.deliveryLaneRecords({ git: gitIn(path), gh, state: { ...deliveryState, platform: nodePlatform } });
        if (lane.repo.toLowerCase() !== repository.toLowerCase()) throw new Error(`project "${name}"'s clone origin is ${lane.repo}, not ${repository}`);
        return [lane.context.lockPath, lane];
      })).values()];
      const laneHold = () => lanes.map((lane) => coordinator.deliveryLaneHold(lane, laneChanged)).find((hold) => hold !== undefined);
      const decide = async () => {
        const hold = laneHold();
        if (hold !== undefined) return held(hold.reason.replace(/\.$/, ''));
        return (activated = await activate());
      };
      // Only Linux and Windows keep a locked delivery lane; elsewhere the lanes are read again just before the write.
      if (platform !== 'linux' && platform !== 'win32') return await decide();
      /** @param {number} at @returns {Promise<number>} */
      const lockedFrom = (at) => (at === lanes.length ? decide() : coordinator.withDeliveryLaneLocked(lanes[at].context, () => lockedFrom(at + 1)));
      return await lockedFrom(0);
    } catch (error) {
      // A lock released with an error after the activation ran leaves that activation's outcome standing.
      if (activated !== undefined) return activated;
      log(`update: incomplete (the hold could not be decided: ${message(error)}); the lock is unchanged.`);
      return 4;
    }
  };
  const status = await activateUnlessHeld();
  // Read only once every delivery lane is unlocked; a failed read is an `adopt: unavailable` line, never another exit.
  if (status === 0) for (const line of await adoptLines({ previous: active, next, from: lock.canonical, to: lock.canonical, exec })) log(line);
  return status;
}
