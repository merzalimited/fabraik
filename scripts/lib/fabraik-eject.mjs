// Eject removes an installed repository's verified Fabraik stock files and its record and keeps everything else; this
// module is the one home of what eject may remove. It reads and writes the repository only through its own Git runner:
// the resolved executable, an empty hooks folder, no post-index-change or reference-transaction hook, whether in that
// folder or defined by the configuration, and no file monitor, so nothing the checkout configures runs.
import { spawnSync } from 'node:child_process';
import { lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, posix, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { readRegular, trustedRelease, trustedSeatDefaults } from './fabraik-check.mjs';
import { collision } from './fabraik-update.mjs';
import { CANONICAL, quote, requireReleaseRepository, validReleaseTag } from './fabraik-release.mjs';
import { MANIFEST_PATH, REGION_END, REGION_START, gitEnvironment, isGithubRepository, parseManifest, regionText, renderSeat, settingsWithSeats } from './factory-sync.mjs';
import { LOCK_PATH } from './home-release.mjs';
import { CARRIED_PATHS, CUSTOMER_PATHS, sameDirectory, sameEntries } from './init.mjs';
import { gitExecutable } from './posix-shell.mjs';
import { SETTINGS_PATH, checkContained, kindOf, leftOutCause, readSettingsFile, readSettingsHeader } from './runtimes.mjs';

const RECORD_FIELDS = ['canonical', 'entries', 'release', 'seatDefaults'];
const OPERATIONS = ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply', 'BISECT_LOG', 'sequencer'];
const KEPT = new Set([...CUSTOMER_PATHS, ...CARRIED_PATHS, SETTINGS_PATH]);
const REGULAR = ['100644', '100755'];
const SCRIPT = /\.(?:mjs|js|cjs)$/;
// A quoted specifier after from, import, import( or require(; a computed specifier is not seen.
const SPECIFIER = /\b(?:from|import|require)\s*\(?\s*(['"])([^'"\n]+)\1/g;
// The files a require of a specifier without its extension can reach.
const RESOLUTIONS = ['', '.js', '.cjs', '.mjs', '/index.js'];
// A removed path is named only whole: after the start of the text, whitespace, a quote, a backtick, =, ( or ./, and
// before the end of the text, whitespace, a quote, a backtick or one of ) ; , ] }.
const namesWhole = (text, path) => new RegExp(`(?<=^|[\\s'"\`=(]|\\./)${path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[\\s'"\`);,\\]}])`).test(text);

const failure = (status, message) => Object.assign(new Error(message), { status });
const refused = (message) => failure(1, message);
const unavailable = (message) => failure(4, message);
// A path is printed as it is unless it holds a character a reader could mistake for a line break or a quote.
const shown = (path) => (quote(path).slice(1, -1) === path ? path : quote(path));

/** @param {{ executable: string, root: string, hooks: string, env: NodeJS.ProcessEnv, spawn: typeof spawnSync }} options */
function ejectGit({ executable, root, hooks, env, spawn }) {
  const config = ['-c', `core.hooksPath=${hooks}`, '-c', 'hook.post-index-change.enabled=false', '-c', 'hook.reference-transaction.enabled=false', '-c', 'core.fsmonitor=false'];
  /** @param {string[]} args @param {{ input?: string, allow?: number[] }} [options] */
  return (args, { input, allow = [0] } = {}) => {
    const run = spawn(executable, [...config, '-C', root, ...args], { env, input, maxBuffer: Infinity });
    if (run.error || run.status === null || !allow.includes(run.status)) {
      // `detail` is Git's first error line, which a stop after removal quotes as Git wrote it.
      const detail = /** @type {NodeJS.ErrnoException | undefined} */ (run.error)?.code ?? (run.stderr.toString().trim().split('\n')[0] || `exit ${run.status}`);
      throw Object.assign(unavailable(`git ${args.find((arg) => !arg.startsWith('--'))} failed (${detail})`), { detail });
    }
    return { status: run.status, stdout: run.stdout, text: run.stdout.toString().trim() };
  };
}

/** One path Git prints, without only its trailing terminator, so a path holding a line break reads whole. @param {ReturnType<typeof ejectGit>} git @param {string[]} args */
const gitPath = (git, args) => git(['rev-parse', ...args]).stdout.toString().replace(/\n$/, '');

/** Rows of a NUL-separated Git listing, each as [fields, path]. @param {Buffer} listing */
const rows = (listing) => listing.toString().split('\0').filter(Boolean).map((row) => {
  const tab = row.indexOf('\t');
  return /** @type {[string[], string]} */ ([row.slice(0, tab).split(' '), row.slice(tab + 1)]);
});

/** @param {ReturnType<typeof ejectGit>} git @param {Set<string>} objects */
function readBlobs(git, objects) {
  const blobs = new Map();
  if (objects.size === 0) return blobs;
  const output = git(['cat-file', '--batch'], { input: `${[...objects].join('\n')}\n` }).stdout;
  let at = 0;
  for (const object of objects) {
    const end = output.indexOf(10, at);
    const [name, type, size] = output.subarray(at, end).toString().split(' ');
    if (name !== object || type !== 'blob') throw unavailable(`git cat-file could not read the blob ${object}`);
    const start = end + 1;
    blobs.set(object, output.subarray(start, start + Number(size)));
    at = start + Number(size) + 1;
  }
  return blobs;
}

/** The global refusals that need only the repository, before the release is loaded. @param {ReturnType<typeof ejectGit>} git @param {string} root */
function checkRepository(git, root) {
  if (lstatSync(join(root, LOCK_PATH), { throwIfNoEntry: false })) throw refused(`the target is a Fabraik Home (it holds ${LOCK_PATH}); eject runs in an installed repository`);
  const origin = git(['config', '--get', 'remote.origin.url'], { allow: [0, 1] }).text;
  if (isGithubRepository(origin, CANONICAL) || isGithubRepository(origin, 'merzalimited/fabraik')) throw refused('never eject the canonical repository; use an installed repository');
  if (git(['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], { allow: [0, 1] }).status !== 0) throw refused('HEAD has no commit; commit the installed release first');
  const operation = OPERATIONS.find((name) => {
    const place = gitPath(git, ['--git-path', name]);
    return lstatSync(isAbsolute(place) ? place : join(root, place), { throwIfNoEntry: false });
  });
  if (operation) throw refused(`a Git operation is in progress (${operation}); finish or abort it, then retry`);
  if (git(['for-each-ref', '--count=1', 'refs/replace/']).text) throw refused('replacement refs present');
  const index = rows(git(['ls-files', '--stage', '-z']).stdout);
  const unmerged = index.find(([fields]) => fields[2] !== '0');
  if (unmerged) throw refused(`${quote(unmerged[1])} is unmerged in the index; resolve it, then retry`);
  const marked = git(['ls-files', '-v', '-z']).stdout.toString().split('\0').find((row) => row && row[0] !== 'H');
  if (marked) throw refused(`${quote(marked.slice(2))} carries a skip-worktree or assume-unchanged mark; clear both marks, then retry`);
  return new Map(index.map(([[mode, object], path]) => [path, { mode, object }]));
}

/** The installed record and its attested release, refused unless each matches the other. @param {{ root: string, from?: string, exec: (args: string[]) => unknown }} options */
async function loadBaseline({ root, from, exec }) {
  checkContained(root, MANIFEST_PATH);
  const stat = lstatSync(join(root, MANIFEST_PATH), { throwIfNoEntry: false });
  if (!stat) throw refused(`${MANIFEST_PATH} is missing, so there is no installed release to eject`);
  if (!stat.isFile()) throw refused(`${MANIFEST_PATH} is not a regular file (${kindOf(stat)})`);
  const recordBytes = readFileSync(join(root, MANIFEST_PATH));
  // The readers' messages quote the values they refuse, so eject names only the file and its rule set.
  let local;
  try { local = parseManifest(recordBytes.toString('utf8'), MANIFEST_PATH); } catch {
    throw refused(`${MANIFEST_PATH} is not a valid release record (an entry, path, canonical or seatDefaults field breaks its rule); restore the record from the installed release`);
  }
  const extra = Object.keys(JSON.parse(recordBytes.toString('utf8'))).filter((field) => !RECORD_FIELDS.includes(field));
  if (extra.length) throw refused(`${MANIFEST_PATH} carries fields no release writes (${extra.map(quote).join(', ')}); restore the record from the installed release`);
  requireReleaseRepository(local.canonical);
  let previous;
  try {
    previous = await trustedRelease({ local, from, exec });
  } catch (error) {
    // trustedRelease marks a refusal of the record or of --from; any other failure is the release's own.
    const { message, refusal } = /** @type {Error & { refusal?: boolean }} */ (error);
    throw (refusal ? refused : unavailable)(`release baseline: ${message}`);
  }
  if (!sameEntries(local.entries, previous.manifest.entries)) throw refused(`${MANIFEST_PATH} lists entries that differ from the attested release ${previous.metadata.tag}; restore the record from that release`);
  const settingsText = readSettingsFile(root);
  let seatDefaults;
  try {
    readSettingsHeader(settingsText, SETTINGS_PATH);
    seatDefaults = trustedSeatDefaults(settingsText, previous);
  } catch {
    throw refused(`${SETTINGS_PATH} is not a valid settings file (a key, value or seat override breaks its rule); put the settings file right, then retry`);
  }
  if (!isDeepStrictEqual(local.seatDefaults, seatDefaults)) throw refused(`${MANIFEST_PATH} seatDefaults differ from the trusted rendering; run node scripts/factory-sync.mjs --render, commit, then retry`);
  return { previous, recordBytes, settingsText };
}

/**
 * Every reported path's verdict, each `{ verdict, cause? }`, and the deletion set: each stock file proven equal to its
 * expected rendering in HEAD, the index and on disk, and the record proven the same in all three views.
 * @param {{ root: string, previous: Awaited<ReturnType<typeof trustedRelease>>, recordBytes: Buffer, settingsText: string | undefined,
 *   head: Map<string, { mode: string, type: string, object: string }>, index: Map<string, { mode: string, object: string }>,
 *   blobs: Map<string, Buffer>, honoursModes: boolean }} state
 */
function classifyEject({ root, previous, recordBytes, settingsText, head, index, blobs, honoursModes }) {
  const settings = readSettingsHeader(settingsText, SETTINGS_PATH);
  const overrides = settingsWithSeats(settingsText, previous.manifest).seats;
  /** @type {Map<string, { verdict: string, cause?: string }>} */
  const verdicts = new Map();
  // Each folded tracked path's spellings in HEAD and the index; a second spelling names the same file on a disk that folds case.
  const spellings = new Map();
  for (const tracked of new Set([...head.keys(), ...index.keys()])) spellings.set(tracked.toLowerCase(), [...(spellings.get(tracked.toLowerCase()) ?? []), tracked]);
  const occupied = (path) => {
    if (head.has(path) || index.has(path)) return true;
    // A parent that is a file or cannot be read leaves the path's state unknown, which is never read as absent.
    try { return lstatSync(join(root, path), { throwIfNoEntry: false }) !== undefined; } catch { return true; }
  };

  /** The cause that stops `path` matching `expected`, as [verdict, cause], or null. @param {string} path @param {Buffer} expected @param {string} [mode] */
  const proof = (path, expected, mode) => {
    try { checkContained(root, path); collision(root, path); } catch (error) { return ['refuse ambiguous', /** @type {Error} */ (error).message]; }
    const alias = spellings.get(path.toLowerCase())?.find((other) => other !== path);
    if (alias !== undefined) return ['refuse ambiguous', `${quote(alias)} in HEAD or the index names the same file on a case-folding disk`];
    const committed = head.get(path); const staged = index.get(path);
    const stat = lstatSync(join(root, path), { throwIfNoEntry: false });
    if (!committed && !staged && !stat) return ['refuse ambiguous', 'missing from HEAD, the index and the disk'];
    if (!committed || !staged || !stat) return ['refuse ambiguous', `absent from ${[!committed && 'HEAD', !staged && 'the index', !stat && 'the disk'].filter(Boolean).join(' and ')}`];
    if (committed.type !== 'blob' || !REGULAR.includes(committed.mode) || !REGULAR.includes(staged.mode)) return ['refuse ambiguous', `not a regular file in HEAD (${committed.mode}) or the index (${staged.mode})`];
    if (!stat.isFile()) return ['refuse ambiguous', `${kindOf(stat)} on disk`];
    const views = [blobs.get(committed.object), blobs.get(staged.object), readFileSync(join(root, path))];
    if (!views.every((data) => data?.equals(expected))) return ['refuse modified', 'its bytes in HEAD, the index or on disk differ from the release'];
    const want = mode ?? committed.mode;
    if (committed.mode !== want || staged.mode !== want || (honoursModes && Boolean(stat.mode & 0o100) !== (want === '100755'))) return ['refuse modified', `its mode differs from ${want}`];
    return null;
  };
  const judge = (path, refusal, verdict) => verdicts.set(path, refusal ? { verdict: refusal[0], cause: refusal[1] } : { verdict });

  for (const entry of previous.manifest.entries) {
    if ('region' in entry) { verdicts.set(entry.path, { verdict: 'keep manual' }); continue; }
    if (leftOutCause(settings, entry.path) !== null) {
      judge(entry.path, occupied(entry.path) ? ['refuse ambiguous', 'left out by the settings, yet present in HEAD, the index or on disk'] : null, 'left out');
      continue;
    }
    const values = overrides.get(entry.path);
    const shared = /** @type {Buffer} */ (previous.files.get(entry.path));
    judge(entry.path, proof(entry.path, values ? renderSeat(entry.path, shared, values).data : shared, entry.executable ? '100755' : '100644'), 'remove');
  }
  judge(MANIFEST_PATH, proof(MANIFEST_PATH, recordBytes), 'remove record');

  const stockFolders = new Set(previous.manifest.entries.filter((entry) => !('region' in entry)).flatMap(({ path }) => {
    const parts = path.split('/');
    return parts.slice(1).map((_, at) => parts.slice(0, at + 1).join('/'));
  }));
  for (const path of new Set([...head.keys(), ...index.keys()])) {
    if (verdicts.has(path)) continue;
    if (KEPT.has(path)) verdicts.set(path, { verdict: 'keep customer-owned' });
    else if (path.split('/').slice(1).some((_, at) => stockFolders.has(path.split('/').slice(0, at + 1).join('/')))) verdicts.set(path, { verdict: 'keep custom' });
  }
  const deletion = new Set([...verdicts].filter(([, { verdict }]) => verdict === 'remove' || verdict === 'remove record').map(([path]) => path));
  return { verdicts, deletion };
}

/**
 * Each retained tracked file that names a path in the deletion set, with the path it names: a script's relative
 * specifier without its query or fragment, a workflow's or package.json's text naming the path whole, or a package.json
 * prepare script setting core.hooksPath to a folder the deletion empties.
 * @param {{ stock: Set<string>, deletion: Set<string>, index: Map<string, { mode: string, object: string }>, blobs: Map<string, Buffer> }} state
 */
function dependents({ stock, deletion, index, blobs }) {
  const found = new Map();
  for (const [path, { mode, object }] of index) {
    if (stock.has(path) || !REGULAR.includes(mode)) continue;
    const text = blobs.get(object)?.toString('utf8');
    if (text === undefined) continue;
    if (SCRIPT.test(path)) {
      for (const [, , specifier] of text.matchAll(SPECIFIER)) {
        if (!specifier.startsWith('./') && !specifier.startsWith('../')) continue;
        // Node resolves a specifier as a URL, so a query or fragment names the same module.
        const target = posix.normalize(posix.join(posix.dirname(path), specifier.replace(/[?#].*$/s, '')));
        const removed = RESOLUTIONS.map((ending) => `${target}${ending}`).find((candidate) => deletion.has(candidate));
        if (removed) { found.set(path, `imports ${removed}`); break; }
      }
      continue;
    }
    if (path !== 'package.json' && !path.startsWith('.github/workflows/')) continue;
    const named = [...deletion].find((removed) => namesWhole(text, removed));
    if (named) { found.set(path, `names ${named}`); continue; }
    if (path !== 'package.json') continue;
    let prepare;
    try { prepare = JSON.parse(text)?.scripts?.prepare; } catch { /* a package.json that does not parse has no prepare to read */ }
    const spelled = typeof prepare === 'string' ? /core\.hooksPath[\s=]+(['"]?)([^\s'";&|]+)\1/.exec(prepare)?.[2] : undefined;
    const folder = spelled === undefined ? undefined : posix.normalize(spelled).replace(/\/+$/, '');
    const held = folder ? [...index.keys()].filter((tracked) => tracked.startsWith(`${folder}/`)) : [];
    if (held.length && held.every((tracked) => deletion.has(tracked))) found.set(path, `prepare sets core.hooksPath to ${folder}, which eject empties`);
  }
  return found;
}

/**
 * The manual's shared region as eject reports it: absent only from a readable regular file with neither marker, and
 * unavailable when the manual is not a regular file or cannot be read, or its markers are not one start before one end.
 * @param {string} root @param {string} path
 */
function sharedRegion(root, path) {
  let text;
  try { text = readRegular(root, path).toString('utf8'); } catch (error) {
    return `unavailable: ${/** @type {NodeJS.ErrnoException} */ (error).code ?? /** @type {Error} */ (error).message}`;
  }
  const lines = text.split('\n');
  if (!lines.includes(REGION_START) && !lines.includes(REGION_END)) return 'absent';
  try { regionText(text, path); } catch (error) { return `unavailable: ${/** @type {Error} */ (error).message}`; }
  return 'present; remove it in the eject pull request as a reviewed edit';
}

/**
 * The reasons apply would refuse in this checkout, which a dry run reports without refusing, and the checked-out branch
 * ref, empty when HEAD is detached.
 * @param {ReturnType<typeof ejectGit>} git
 */
function applyProblems(git) {
  const problems = [];
  if (gitPath(git, ['--path-format=absolute', '--git-dir']) === gitPath(git, ['--path-format=absolute', '--git-common-dir'])) problems.push('this checkout is not a linked worktree; run eject in a worktree made for it');
  const remote = git(['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD'], { allow: [0, 1, 128] });
  const defaultBranch = remote.status === 0 && remote.text.startsWith('refs/remotes/origin/')
    && git(['show-ref', '--verify', '--quiet', remote.text], { allow: [0, 1] }).status === 0 ? remote.text.slice('refs/remotes/origin/'.length) : undefined;
  if (defaultBranch === undefined) problems.push('default branch unknown; run git remote set-head origin --auto');
  const branch = git(['symbolic-ref', '--quiet', 'HEAD'], { allow: [0, 1] });
  if (branch.status !== 0) problems.push('HEAD is detached; switch to a branch made for the eject');
  else if (!branch.text.startsWith('refs/heads/')) problems.push('HEAD is not on a local branch');
  else if (branch.text === 'refs/heads/main' || branch.text === `refs/heads/${defaultBranch}`) problems.push(`${branch.text} is main or the default branch; switch to a branch made for the eject`);
  return { problems, branch: branch.status === 0 ? branch.text : '' };
}

/** Tracked paths outside the stock set that differ between HEAD, the index and the disk. @param {ReturnType<typeof ejectGit>} git @param {Set<string>} stock */
function checkOtherPaths(git, stock) {
  const dirty = git(['status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=no', '--ignore-submodules=none']).stdout.toString()
    .split('\0').filter(Boolean).map((row) => row.slice(3)).filter((path) => !stock.has(path));
  if (dirty.length) throw refused(`tracked files outside the stock set differ between HEAD, the index and the disk (${dirty.map(quote).join(', ')}); commit or restore them, then retry`);
}

/**
 * Removes the deletion set with git rm and commits the result on `start`, moving only `branch` and only from `start`.
 * Before any change it rechecks everything classification relied on and refuses (exit 1) if anything moved; once
 * git rm has removed anything, a failure, or a removed path back on disk before the commit, stops with exit 4 and makes
 * no further change.
 * @param {{ git: ReturnType<typeof ejectGit>, root: string, start: string, branch: string, tag: string, stock: Set<string>, deletion: Set<string>,
 *   index: Map<string, { mode: string, object: string }>, blobs: Map<string, Buffer>, log: (line: string) => void,
 *   faults: { beforeBoundary?: () => void, afterRemove?: () => void } }} state
 */
function applyEject({ git, root, start, branch, tag, stock, deletion, index, blobs, log, faults }) {
  faults.beforeBoundary?.();
  const now = checkRepository(git, root);
  for (const path of deletion) {
    checkContained(root, path);
    const stat = lstatSync(join(root, path), { throwIfNoEntry: false });
    const pinned = /** @type {{ mode: string, object: string }} */ (index.get(path));
    if (!stat?.isFile() || !isDeepStrictEqual(now.get(path), pinned) || !readFileSync(join(root, path)).equals(/** @type {Buffer} */ (blobs.get(pinned.object)))) {
      throw refused(`${quote(path)} changed on disk or in the index since eject verified it; rerun eject`);
    }
  }
  if (git(['rev-parse', '--verify', 'HEAD^{commit}']).text !== start) throw refused(`HEAD moved from ${start} since eject verified it; rerun eject`);
  if (git(['symbolic-ref', '--quiet', 'HEAD'], { allow: [0, 1] }).text !== branch) throw refused(`the checked-out branch is no longer ${branch}; rerun eject`);
  checkOtherPaths(git, stock);

  const input = `${[...deletion].join('\0')}\0`;
  const stop = (/** @type {unknown} */ error) => {
    const detail = /** @type {{ detail?: string }} */ (error).detail ?? /** @type {Error} */ (error).message;
    let current;
    try { current = git(['rev-parse', '--verify', `${branch}^{commit}`]).text; } catch (readError) { current = `a commit Git could not read (${/** @type {{ detail?: string }} */ (readError).detail})`; }
    log(`eject stopped after git rm: ${detail}. Eject did not move ${branch}; it still holds ${current}. Untracked and ignored files were not touched. To restore the removed files, run git restore --source=${start} --staged --worktree :/ in this worktree.`);
    return 4;
  };
  try {
    git(['--literal-pathspecs', 'rm', '-q', '--pathspec-from-file=-', '--pathspec-file-nul'], { input });
  } catch (error) {
    let untouched = false;
    try {
      const after = new Map(rows(git(['ls-files', '--stage', '-z']).stdout).map(([[mode, object], path]) => [path, { mode, object }]));
      untouched = [...deletion].every((path) => isDeepStrictEqual(after.get(path), index.get(path)) && lstatSync(join(root, path), { throwIfNoEntry: false }));
    } catch { /* an index or disk Git cannot read leaves the removal unknown, which is never read as untouched */ }
    if (untouched) throw refused(`git rm refused the removal (${/** @type {{ detail?: string }} */ (error).detail})`);
    return stop(error);
  }
  let commit;
  try {
    faults.afterRemove?.();
    const left = [...deletion].find((path) => lstatSync(join(root, path), { throwIfNoEntry: false }));
    if (left !== undefined) throw new Error(`git rm left ${shown(left)} on disk`);
    const tree = git(['write-tree']).text;
    commit = git(['commit-tree', tree, '-p', start, '-m', `Eject Fabraik stock files of ${tag}`]).text;
    git(['update-ref', '-m', 'eject', branch, commit, start]);
  } catch (error) {
    return stop(error);
  }
  log(`ejected: ${deletion.size} paths removed in ${commit} on ${branch}; to roll back, run git revert --no-edit ${commit}`);
  return 0;
}

/**
 * Eject's command. With `dryRun` it reports each path's verdict and whether apply could run here, and changes nothing;
 * without it, it commits the removal of the deletion set on the checked-out branch. Exits 0 would proceed or ejected,
 * 1 refused with nothing changed, 2 usage, 4 the release or Git unavailable, or stopped after git rm. `env` and
 * `platform` choose the Git executable and its environment. `faults` is the test seam around apply's boundary and
 * `spawn` the one every Git run goes through; production passes neither.
 * @param {{ target: string, from?: string, dryRun?: boolean, exec: (args: string[]) => unknown, log: (line: string) => void, env: NodeJS.ProcessEnv, platform?: NodeJS.Platform,
 *   faults?: { beforeBoundary?: () => void, afterRemove?: () => void }, spawn?: typeof spawnSync }} options
 */
export async function runEject({ target, from, dryRun = false, exec, log, env, platform = process.platform, faults = {}, spawn = spawnSync }) {
  if (from !== undefined && !validReleaseTag(from)) { log('usage: --from must name a numbered release tag'); return 2; }
  const executable = gitExecutable({ platform, env });
  if (executable === null) { log('eject unavailable: local Git is unavailable; put the folder holding git.exe on PATH as an absolute path, then retry; nothing was changed'); return 4; }
  let hooks;
  try { hooks = mkdtempSync(join(tmpdir(), 'fabraik-eject-hooks-')); } catch (error) {
    log(`eject unavailable: temporary folder: ${/** @type {NodeJS.ErrnoException} */ (error).code}; nothing was changed`);
    return 4;
  }
  try {
    return await ejectRepository({ target, from, dryRun, exec, log, env, platform, executable, hooks, faults, spawn });
  } catch (error) {
    const { message, status = 1 } = /** @type {Error & { status?: number }} */ (error);
    log(`eject ${status === 4 ? 'unavailable' : 'refused'}: ${message}; nothing was changed`);
    return status;
  } finally {
    // A cleanup failure never replaces the result eject already reached.
    try { rmSync(hooks, { recursive: true, force: true }); } catch (error) { log(`note: the empty hooks folder ${quote(hooks)} could not be removed (${/** @type {NodeJS.ErrnoException} */ (error).code}); remove it by hand`); }
  }
}

/**
 * @param {{ target: string, from?: string, dryRun: boolean, exec: (args: string[]) => unknown, log: (line: string) => void, env: NodeJS.ProcessEnv, platform: NodeJS.Platform,
 *   executable: string, hooks: string, faults: { beforeBoundary?: () => void, afterRemove?: () => void }, spawn: typeof spawnSync }} options
 */
async function ejectRepository({ target, from, dryRun, exec, log, env, platform, executable, hooks, faults, spawn }) {
  let root;
  try {
    // eslint-disable-next-line no-restricted-syntax -- plain realpath: uncompared, the typed root goes to Git -C and sameDirectory and anchors every file read
    root = realpathSync(resolve(target));
  } catch (error) { throw refused(`the target cannot be read (${/** @type {NodeJS.ErrnoException} */ (error).code}); name the top folder of a Git worktree with --target DIR`); }
  let cleared;
  try { cleared = gitEnvironment(undefined, { executable, env, cwd: root, platform, spawnSync: spawn }); } catch (error) { throw unavailable(/** @type {Error} */ (error).message); }
  const git = ejectGit({ executable, root, hooks, env: { ...cleared, GIT_OPTIONAL_LOCKS: '0' }, spawn });
  const top = git(['rev-parse', '--show-toplevel'], { allow: [0, 128] });
  if (top.status !== 0 || !sameDirectory(top.text, root)) throw refused('the target is not the top folder of a Git worktree; name it with --target DIR');

  const index = checkRepository(git, root);
  const start = git(['rev-parse', '--verify', 'HEAD^{commit}']).text;
  const { previous, recordBytes, settingsText } = await loadBaseline({ root, from, exec });
  const stock = new Set([...previous.manifest.entries.filter((entry) => !('region' in entry)).map(({ path }) => path), MANIFEST_PATH]);
  checkOtherPaths(git, stock);
  const fileMode = git(['config', '--type=bool', '--get', 'core.fileMode'], { allow: [0, 1] });
  const head = new Map(rows(git(['ls-tree', '-r', '-z', '--full-tree', start]).stdout).map(([[mode, type, object], path]) => [path, { mode, type, object }]));

  const wanted = new Set();
  for (const path of stock) for (const view of [head.get(path), index.get(path)]) if (view && REGULAR.includes(view.mode)) wanted.add(view.object);
  for (const [path, { mode, object }] of index) if (!stock.has(path) && REGULAR.includes(mode) && (SCRIPT.test(path) || path === 'package.json' || path.startsWith('.github/workflows/'))) wanted.add(object);
  const blobs = readBlobs(git, wanted);

  const { verdicts, deletion } = classifyEject({ root, previous, recordBytes, settingsText, head, index, blobs, honoursModes: fileMode.status !== 0 || fileMode.text !== 'false' });
  for (const [path, cause] of dependents({ stock, deletion, index, blobs })) verdicts.set(path, { verdict: 'refuse dependent', cause: `${cause}, which eject removes or empties; repoint or remove that use in a commit of its own, then retry` });

  const sorted = [...verdicts].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  // Apply's commit lists the paths it removes, so only the dry run prints them.
  for (const [path, { verdict }] of sorted) if (dryRun || !deletion.has(path)) log(`${verdict} ${shown(path)}`);
  const refusals = sorted.filter(([, { cause }]) => cause !== undefined);
  for (const [path, { cause }] of refusals) log(`cause: ${quote(path)} ${cause}`);
  const counts = new Map();
  for (const [, { verdict }] of sorted) counts.set(verdict, (counts.get(verdict) ?? 0) + 1);
  log(`summary: ${[...counts].map(([verdict, count]) => `${count} ${verdict}`).join(', ')}`);
  for (const entry of previous.manifest.entries) if ('region' in entry) log(`${entry.path} shared region: ${sharedRegion(root, entry.path)}`);
  const hooksPath = git(['config', '--show-scope', '--get-all', 'core.hooksPath'], { allow: [0, 1] }).text.split('\n')
    .map((line) => line.split('\t')).filter(([scope, value]) => scope !== 'command' && value !== undefined);
  for (const [scope, value] of hooksPath) log(`core.hooksPath is set to ${quote(value)} in the ${scope} configuration; eject leaves Git configuration unchanged`);
  const { problems, branch } = applyProblems(git);
  if (dryRun) log(problems.length ? `apply would refuse here: ${problems.join('; ')}` : 'apply preconditions hold here');
  if (refusals.length) {
    log(`eject refused: ${refusals.length} ${refusals.length === 1 ? 'path stops' : 'paths stop'} the eject; nothing was changed`);
    return 1;
  }
  if (dryRun) {
    log(`eject --dry-run: would remove ${deletion.size} paths; nothing was changed`);
    return 0;
  }
  if (problems.length) throw refused(`apply cannot run here: ${problems.join('; ')}`);
  return applyEject({ git, root, start, branch, tag: previous.metadata.tag, stock, deletion, index, blobs, log, faults });
}
