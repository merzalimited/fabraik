// Check is read-only and proves the installed baseline against a supported canonical release repository.
import { spawnSync } from 'node:child_process';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { MANIFEST_PATH, gitEnvironment, parseManifest, regionText, renderSeat, settingsWithSeats, verifyManifest } from '../../src/scripts/lib/factory-sync.mjs';
import { listReleases, loadRelease, quote, releaseOmitsSweep, requireReleaseRepository, SWEEP_OMISSIONS, validateReceipt, validReleaseTag } from './fabraik-release.mjs';
import { LOCK_PATH, cacheParentProblem, cacheRoot, committedLockState, gitRunFailure, lockProblem, parseLock, unbornHead, verifyCache } from './home-release.mjs';
import { STARTER_MARKER, starterPages } from './init-documents.mjs';
import { sameDirectory, sameEntries } from './init.mjs';
import { MANUAL_LIMIT } from '../../src/scripts/lib/repository-shape.mjs';
import { SETTINGS_PATH, checkContained, kindOf, readSettingsFile } from '../../src/scripts/lib/runtimes.mjs';

export function readRegular(target, path) {
  checkContained(target, path);
  const full = join(target, path);
  const stat = lstatSync(full);
  if (!stat.isFile()) throw new Error(`${path} is not a regular file (${kindOf(stat)})`);
  return readFileSync(full);
}

export function trustedSeatDefaults(settingsText, previous) {
  const defaults = new Map();
  for (const [path, values] of settingsWithSeats(settingsText, previous.manifest).seats) defaults.set(path, renderSeat(path, previous.files.get(path), values).replaced);
  return defaults;
}

// A refusal of the local record or of --from, as against a failure of the release itself.
const localRefusal = (message) => Object.assign(new Error(message), { refusal: true });

// The baseline is the release the manifest records, or --from TAG when no record exists, attested by loadRelease. Every
// error it throws because of the local record or --from carries `refusal: true`.
export async function trustedRelease({ local, from, exec }) {
  let receipt;
  try { receipt = local.release === undefined ? undefined : validateReceipt(local.release); } catch (error) { throw localRefusal(/** @type {Error} */ (error).message); }
  if (receipt && from !== undefined && from !== receipt.tag) throw localRefusal('--from disagrees with the recorded release tag');
  const tag = receipt?.tag ?? from;
  if (!tag) throw localRefusal('no installed release baseline; supply --from TAG for the release originally installed');
  const previous = await loadRelease({ tag, exec, canonical: local.canonical });
  if (receipt && !isDeepStrictEqual(receipt, previous.metadata)) throw localRefusal('release record differs from canonical release metadata; restore the release record');
  return previous;
}

// The settings text committed at HEAD, or undefined where HEAD is unborn or holds no settings entry.
function committedSettingsText(root, gitEnv) {
  /** @param {string[]} args */
  const git = (args) => spawnSync('git', ['-C', root, ...args], { env: gitEnv });
  const failure = (run) => new Error(`Git could not read ${SETTINGS_PATH} committed at HEAD (${/** @type {NodeJS.ErrnoException | undefined} */ (run.error)?.code ?? (run.stderr.toString().trim().split('\n')[0] || `exit ${run.status}`)})`);
  const head = git(['rev-parse', '--verify', '--quiet', 'HEAD^{commit}']);
  if (head.status === 1 && head.error === undefined) {
    if (unbornHead(git)) return undefined;
    throw new Error('HEAD does not resolve to a commit');
  }
  if (head.status !== 0) throw failure(head);
  const entry = git(['--literal-pathspecs', 'ls-tree', '-z', head.stdout.toString().trim(), '--', SETTINGS_PATH]);
  if (entry.status !== 0) throw failure(entry);
  const listed = entry.stdout.toString();
  if (listed === '') return undefined;
  const [mode, kind, oid] = listed.slice(0, listed.indexOf('\t')).split(' ');
  if (!['100644', '100755'].includes(mode) || kind !== 'blob') throw new Error(`${SETTINGS_PATH}: HEAD is not a regular-file blob; restore the committed settings and check again`);
  const blob = git(['cat-file', 'blob', oid]);
  if (blob.status !== 0) throw failure(blob);
  return blob.stdout.toString('utf8');
}

// The manifest verifyManifest judges, and a finding for each present path, where the release `manifest` records left
// the documentation sweep out under the committed settings in `committedText`, as an update reads that omission from
// the settings committed at HEAD; settings text that does not parse is left to the settings reader's refusal.
function sweepJudgement(target, manifest, committedText) {
  let settings;
  try { settings = committedText === undefined ? undefined : JSON.parse(committedText); } catch { /* the settings reader refuses it */ }
  if (!releaseOmitsSweep(settings, manifest)) return { manifest, findings: [] };
  const findings = SWEEP_OMISSIONS.filter((path) => lstatSync(join(target, path), { throwIfNoEntry: false }) !== undefined)
    .map((path) => `${quote(path)} expected absent, because the installed release left the documentation sweep out under docSweep false; remove it`);
  return { manifest: { ...manifest, entries: manifest.entries.filter(({ path }) => !SWEEP_OMISSIONS.includes(path)) }, findings };
}

function trustedDrift(target, local, previous, gitEnv) {
  const findings = [];
  const entriesEqual = sameEntries(local.entries, previous.manifest.entries);
  if (!entriesEqual) findings.push('local manifest differs from the trusted release; restore the manifest from that release');
  const settingsText = readSettingsFile(target);
  const defaults = trustedSeatDefaults(settingsText, previous);
  if (!isDeepStrictEqual(local.seatDefaults, defaults)) findings.push('local seatDefaults differs from trusted rendering witnesses; run node scripts/factory-sync.mjs --render and check again');
  for (const entry of previous.manifest.entries) checkContained(target, entry.path);
  const judged = sweepJudgement(target, previous.manifest, committedSettingsText(target, gitEnv));
  for (const { path, actual } of verifyManifest(target, { ...judged.manifest, seatDefaults: defaults }, settingsText)) findings.push(`${quote(path)} differs (${quote(actual)}); review and restore its expected shared bytes, or render seat settings`);
  return [...findings, ...judged.findings];
}

// A Home holds a lock and a cache, no vendor tree: both are judged against the attested release, and nothing else is.
async function checkHome({ root, exec, log, env, platform, home, gitEnv }) {
  const refused = (cause) => { log(`lock: refused (${cause}); restore ${LOCK_PATH} from Git history`); log('cache: not judged, because the lock was refused'); return 1; };
  let lock;
  try { lock = parseLock(readRegular(root, LOCK_PATH)); } catch (error) {
    const message = /** @type {Error} */ (error).message;
    return refused(message.startsWith('lock ') ? message : `lock cannot be read: ${quote(message)}`);
  }
  let committed;
  try { committed = committedLockState(root, gitEnv, lock); } catch (error) {
    log(`lock: unavailable (${quote(/** @type {Error} */ (error).message)}); make the Home repository readable to Git, then check again`);
    log('cache: not judged, because the committed lock could not be read');
    return 4;
  }
  if (committed === 'untracked') {
    log(`lock: refused (lock is not committed at HEAD); run fabraik init --home ${lock.tag} to commit it`);
    log('cache: not judged, because the lock was refused');
    return 1;
  }
  if (committed === 'irregular') {
    log(`lock: refused (the lock committed at HEAD is not a regular file); commit ${LOCK_PATH} as a regular file`);
    log('cache: not judged, because the lock was refused');
    return 1;
  }
  if (committed === 'differs') return refused('lock differs from the lock committed at HEAD');
  let release;
  try { release = await loadRelease({ tag: lock.tag, exec, canonical: lock.canonical }); } catch (error) {
    log(`lock: unavailable (${quote(/** @type {Error} */ (error).message)}); sign in to gh and restore read access, then check again`);
    log('cache: not judged, because the release could not be verified');
    return 4;
  }
  const problem = lockProblem(lock, release);
  if (problem !== null) return refused(problem);
  log(`lock: healthy; ${lock.tag} ${lock.digest}, attested commit ${lock.commit}`);
  let folder;
  try { folder = join(cacheRoot(env, platform, home), release.metadata.digest.replace(':', '-')); } catch (error) {
    log(`cache: unavailable (${quote(/** @type {Error} */ (error).message)}); put the cache location right and check again`);
    return 4;
  }
  const remedy = `remove the folder after making it writable, then run fabraik init --home ${lock.tag}`;
  const parentProblem = cacheParentProblem(dirname(folder));
  if (parentProblem !== null) {
    log(`cache: ${parentProblem}, then run fabraik init --home ${lock.tag}`);
    return 1;
  }
  // Changed content is told before a mode that only catches accidents.
  const modeOnly = ({ cause }) => /writable$|^executable bit/.test(cause);
  const findings = verifyCache({ release, folder, platform }).sort((a, b) => Number(modeOnly(a)) - Number(modeOnly(b)));
  if (findings.length === 1 && findings[0].path === '.' && findings[0].cause === 'missing') {
    log(`cache: absent at ${folder}; run fabraik init --home ${lock.tag} to rebuild it`);
    return 1;
  }
  if (findings.length === 1 && findings[0].path === '.' && findings[0].cause === 'a link, not a folder') {
    log(`cache: ${folder} is a link; remove the link itself, removing nothing through it, then run fabraik init --home ${lock.tag}`);
    return 1;
  }
  for (const { path, cause } of findings) log(`cache: ${quote(path)} ${cause}; ${remedy}`);
  if (findings.length > 0) return 1;
  log(`cache: healthy; ${folder} verified, ${release.manifest.entries.length} files read-only`);
  return 0;
}

/** @param {{ target: string, from?: string, exec: (args: string[]) => string, log: (line: string) => void, env?: Record<string, string | undefined>, platform?: string, home?: string }} options */
export async function runCheck({ target, from, exec, log, env = {}, platform = process.platform, home = '' }) {
  if (from !== undefined && !validReleaseTag(from)) { log('usage: --from must name a numbered release tag'); return 2; }
  let root;
  let gitEnv;
  // A Git that cannot be spawned or is ended by a signal is its own cause. Known limit: a Git killed between this probe and gitEnvironment's identical listing keeps the listing's own message.
  const probe = spawnSync('git', ['rev-parse', '--local-env-vars']);
  const cannotRun = gitRunFailure(probe);
  if (cannotRun !== null) {
    log(`check unavailable: Git could not be run (${cannotRun}); install Git, then check again`);
    return 4;
  }
  try {
    // eslint-disable-next-line no-restricted-syntax -- plain realpath: uncompared, the typed root goes to Git -C and sameDirectory and anchors later file reads
    root = realpathSync(resolve(target));
    gitEnv = { ...gitEnvironment(), GIT_OPTIONAL_LOCKS: '0' };
    const git = spawnSync('git', ['-C', root, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', env: gitEnv });
    if (git.status !== 0 || !sameDirectory(git.stdout.trim(), root)) throw new Error('target is not a git-worktree root');
  } catch (error) {
    log(`check unavailable: ${quote(/** @type {Error} */ (error).message)}; name the top folder of an accessible git worktree with --target DIR`);
    return 4;
  }
  let holdsLock;
  try {
    holdsLock = lstatSync(join(root, LOCK_PATH), { throwIfNoEntry: false }) !== undefined;
  } catch {
    // A lock path check cannot look at is no Home's; the installed check reports that folder unavailable, as it did before Homes.
    holdsLock = false;
  }
  if (holdsLock) {
    if (from !== undefined) { log('usage: --from names the release of an installed workflow, and a Home names its release in its lock'); return 2; }
    if (lstatSync(join(root, MANIFEST_PATH), { throwIfNoEntry: false }) !== undefined) { log('check refused: target holds both a Home lock and an installed manifest; keep only one of them'); return 1; }
    return checkHome({ root, exec, log, env, platform, home, gitEnv });
  }
  let local;
  let previous;
  let baselineProblem;
  try {
    local = parseManifest(readRegular(root, MANIFEST_PATH).toString('utf8'), MANIFEST_PATH);
    requireReleaseRepository(local.canonical);
    previous = await trustedRelease({ local, from, exec });
  } catch (error) { baselineProblem = /** @type {Error} */ (error).message; }

  let actionable = false;
  let unavailable = false;
  const report = (category, findings) => {
    if (findings.length) { actionable = true; for (const finding of findings) log(`${category}: ${finding}`); }
    else log(`${category}: healthy; no action needed`);
  };
  const blanks = [];
  for (const path of starterPages(root)) {
    try {
      if (readRegular(root, path).toString('utf8').includes(STARTER_MARKER)) blanks.push(`${quote(path)} is still a blank starter; complete its repository-specific instructions and remove the starter marker`);
    } catch (error) { unavailable = true; blanks.push(`${quote(path)} missing or unreadable (${quote(/** @type {Error} */ (error).message)}); restore or complete this customer-owned document`); }
  }
  report('blanks', blanks);
  try {
    if (previous && local) report('drift', trustedDrift(root, local, previous, gitEnv));
    else {
      unavailable = true;
      log(`drift: release-relative state unavailable (${quote(baselineProblem)}); supply or restore the trusted baseline and check again`);
      if (local) {
        for (const entry of local.entries) checkContained(root, entry.path);
        const settingsText = readSettingsFile(root);
        const judged = sweepJudgement(root, local, committedSettingsText(root, gitEnv));
        const differences = verifyManifest(root, judged.manifest, settingsText);
        log(`drift: local manifest-relative observations only, ${differences.length + judged.findings.length} differences; this does not verify release bytes`);
        for (const { path, actual } of differences) log(`drift: local observation ${quote(path)} ${quote(actual)}; restore or review against the installed release`);
        for (const finding of judged.findings) log(`drift: local observation ${finding}`);
      }
    }
  } catch (error) { unavailable = true; log(`drift: unavailable (${quote(/** @type {Error} */ (error).message)}); restore accessible regular shared files and validated settings, then check again`); }

  if (!previous) {
    unavailable = true;
    log(`lag: unavailable (${quote(baselineProblem)}); supply --from TAG when no record exists, or restore the recorded baseline and retry`);
  } else {
    try {
      const catalog = await listReleases({ exec, canonical: previous.manifest.canonical });
      const at = catalog.findIndex((release) => release.id === previous.metadata.id && release.tag === previous.metadata.tag && release.publishedAt === previous.publishedAt);
      if (at < 0) throw new Error('installed release is absent from the complete eligible catalog');
      const count = catalog.length - at - 1;
      if (count > 0) actionable = true;
      log(`lag: ${count} published releases after ${previous.metadata.tag}; latest ${catalog.at(-1).tag} (publication count, including prereleases); ${count ? 'review release decisions and run fabraik update TAG on your decision' : 'no action needed'}`);
    } catch (error) { unavailable = true; log(`lag: unavailable (${quote(/** @type {Error} */ (error).message)}); restore GitHub read access or the complete canonical catalog and retry`); }
  }
  try {
    const manual = readRegular(root, 'AGENTS.md');
    const shared = Buffer.byteLength(regionText(manual.toString('utf8'), 'AGENTS.md'));
    const near = manual.length >= Math.ceil(0.9 * MANUAL_LIMIT);
    if (near) actionable = true;
    const state = manual.length >= MANUAL_LIMIT ? 'at or above' : near ? 'near' : 'below warning for';
    log(`manual: root AGENTS.md ${manual.length} bytes, shared region ${shared} bytes; ${state} ${MANUAL_LIMIT} bytes, Codex default combined allowance; ${near ? 'shorten the root manual and link supporting documents' : 'no action needed'}. This root measurement does not establish the configured allowance or the complete loaded context.`);
  } catch (error) { unavailable = true; log(`manual: unavailable (${quote(/** @type {Error} */ (error).message)}); restore readable AGENTS.md with its shared-region markers and check again`); }
  return unavailable ? 4 : actionable ? 1 : 0;
}
