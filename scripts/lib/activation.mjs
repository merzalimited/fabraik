// activation.mjs — how `fabraik init` and `fabraik update` put planned files live: every file is staged and checked
// first, published by hard link over a backup of what it replaces, and the target is put back as it stood unless
// every check passes.
//
// capture(root, path): the regular file at `path` as { data, mode, dev, ino, nlink }, or null where nothing stands
// there; anything else, or a path beneath a linked or file parent, throws.
// indexRows(root, paths, env) and parseRows(listing): each path's index rows ("mode object stage", one line a stage),
// keyed by path, read from Git or parsed from `ls-files --stage -z` output; a path the index lacks has no key.
// activate({ root, writes, removals, manifest, plannedManifestBytes, hooksPath, recheck, indexEntries, priorRows, env }):
// - `writes` are { path, data, mode?, prior } and `removals` { path, prior }, `prior` being what capture returned when
//   the plan was made. A write with no mode takes the default mode the process gives a new file.
// - `manifest` is { entries, seatDefaults? }, the verified entries every staged file of an entry's path must agree with.
// - `plannedManifestBytes` is the installed manifest the activation must leave.
// - `hooksPath`, where given, is called just before core.hooksPath is set to .githooks and throws if that may not be.
// - `recheck`, where given, is called before the final check and again as the last step before success, and throws if
//   the plan no longer holds.
// - `indexEntries` are the manifest file entries, and the customer gate, whose index modes are recorded where the
//   checkout takes no mode from the disk; `priorRows` are their rows as indexRows read them when the plan was made.
// It resolves to { done: true }, { done: true, problem } where only removing the activation folder failed after every
// check passed, { restored: true, cause, touched } where the target was put back (`touched` says whether anything had
// changed in it), or { restored: false, cause, kept } where each line of `kept` names what was left as it now stands.
//
// Known limits: a Git command that stages a path of a batch this run attempted to record, after the index read before
// recording and before this run reads its rows back at once after recording, is indistinguishable from this run's own
// write; where that read-back fails, the window runs to the restore, but only for a row equal to the one this run
// attempted to record. Either way its row is put back to the one read before recording. A process killed outright,
// rather than signalled, leaves the activation folder and any backups in it for the customer. An install or update
// checks project and activation-folder paths at chosen points, for containment and, where it records one, identity, but
// a check and the operation after it are separate path-based calls, so a process that replaces a folder or file in the
// project meanwhile can make the run read, write, move or remove through that change; an install or update assumes
// nothing else rearranges the project while it runs.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { MANIFEST_PATH, honoursFileModes, parseManifest, recordIndexModes, regionText, verifyManifest } from '../../src/scripts/lib/factory-sync.mjs';
import { checkContained, kindOf } from '../../src/scripts/lib/runtimes.mjs';
import { substituteSeatSettings } from '../../src/scripts/lib/seat-settings.mjs';

const HOOKS_KEY = 'core.hooksPath';
const HOOKS_PATH = '.githooks';
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP', ...(process.platform === 'win32' ? ['SIGBREAK'] : [])];

export function capture(root, path) {
  checkContained(root, path);
  const full = join(root, path);
  const stat = lstatSync(full, { bigint: true, throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile()) throw new Error(`${path} is not a regular file (${kindOf(stat)}); restore a regular file and retry`);
  return { data: readFileSync(full), mode: Number(stat.mode & 0o777n), dev: stat.dev, ino: stat.ino, nlink: Number(stat.nlink) };
}

/** @param {Buffer | string} listing */
export function parseRows(listing) {
  const rows = new Map();
  for (const row of listing.toString().split('\0').filter(Boolean)) {
    const tab = row.indexOf('\t');
    const path = row.slice(tab + 1);
    rows.set(path, rows.has(path) ? `${rows.get(path)}\n${row.slice(0, tab)}` : row.slice(0, tab));
  }
  return rows;
}

const gitFailure = (run) => run.error?.code ?? (String(run.stderr).trim().split('\n')[0] || `exit ${run.status}`);

export function indexRows(root, paths, env) {
  // With no path after `--`, ls-files would list the whole index.
  if (paths.length === 0) return new Map();
  const run = spawnSync('git', ['--literal-pathspecs', '-C', root, 'ls-files', '--stage', '-z', '--', ...paths], { encoding: 'utf8', env });
  if (run.status !== 0) throw new Error(`the index rows of ${paths.join(', ')} could not be read (${gitFailure(run)})`);
  return parseRows(run.stdout);
}

// A path in the activation folder's `staged` or `backup` tree, relative to the root that holds the folder.
const inActivation = (folder, tree, path) => `${basename(folder)}/${tree}/${path}`;

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

// The value a manifest entry records for the planned bytes: a region's hash, or a file's hash with any seat values
// put back to the defaults the release records.
function plannedValue(entry, data, seatDefaults) {
  if ('region' in entry) return sha256(regionText(data.toString('utf8'), entry.path));
  const defaults = seatDefaults?.get(entry.path);
  return sha256(defaults === undefined ? data : substituteSeatSettings(entry.path, data, defaults).data);
}

// Refuses a live file that is no longer the one the plan read: only the same regular file, with the same link count,
// mode and bytes, is moved aside.
function checkUnchanged(path, full, prior, action) {
  const stat = lstatSync(full, { bigint: true, throwIfNoEntry: false });
  if (stat?.isSymbolicLink()) throw new Error(`${path} is a symlink that appeared since the preflight, so nothing was written through it; remove the link`);
  if (stat?.isFile() && stat.nlink > 1n && Number(stat.nlink) !== prior.nlink) {
    throw new Error(`${path} is hard-linked, so it was not ${action}; replace the link with an independent file`);
  }
  if (!stat?.isFile() || stat.dev !== prior.dev || stat.ino !== prior.ino || Number(stat.nlink) !== prior.nlink
    || Number(stat.mode & 0o777n) !== prior.mode || !readFileSync(full).equals(prior.data)) {
    throw new Error(`${path} changed since it was read, so it was not ${action}`);
  }
}

function absentOrRefuse(path, full) {
  const stat = lstatSync(full, { throwIfNoEntry: false });
  if (stat?.isSymbolicLink()) throw new Error(`${path} is a symlink that appeared since the preflight, so nothing was written through it; remove the link`);
  if (stat) throw new Error(`${path} appeared since the preflight, so it was not overwritten; move it aside`);
}

/**
 * @param {{ root: string, writes: { path: string, data: Buffer | string, mode?: number, prior: ReturnType<typeof capture> }[],
 *   removals?: { path: string, prior: NonNullable<ReturnType<typeof capture>> }[],
 *   manifest: { entries: { path: string, sha256: string, executable?: boolean, region?: string }[], seatDefaults?: Map<string, Record<string, string>> },
 *   plannedManifestBytes: Buffer | string, hooksPath?: () => void, recheck?: () => void,
 *   indexEntries?: { path: string, executable?: boolean }[], priorRows?: Map<string, string>, env?: NodeJS.ProcessEnv }} activation
 * @returns {Promise<{ done: true, problem?: string } | { restored: true, cause: string, touched: boolean } | { restored: false, cause: string, kept: string[] }>}
 */
export async function activate({ root, writes, removals = [], manifest, plannedManifestBytes, hooksPath, recheck, indexEntries = [], priorRows = new Map(), env = process.env }) {
  const planned = writes.map((write) => ({ ...write, data: Buffer.from(write.data) }));
  const plannedReceipt = Buffer.from(plannedManifestBytes);
  let signal;
  const listeners = SIGNALS.map((name) => {
    const listener = () => { signal ??= name; };
    process.on(name, listener);
    return /** @type {const} */ ([name, listener]);
  });
  let folder;
  // Every live change, in the order made: a backup of a replaced or removed file, with the identity of the file moved
  // aside, a published file, or a created folder; a backup's or folder's identity is missing where it could not be read
  // once made.
  /** @type {({ kind: 'backup', path: string, backup: string, dev?: bigint, ino?: bigint } | { kind: 'published', path: string } | { kind: 'folder', path: string, dev?: bigint, ino?: bigint })[]} */
  const done = [];
  const staged = new Map();
  let writtenRows;
  // The index rows of each batch this run attempted to record, by path; a path of a batch it never reached has none.
  const attemptedRows = new Map();
  let indexTouched = false;
  let hooksSet = false;
  try {
    folder = mkdtempSync(join(root, '.fabraik-activation-'));
    for (const { path, data, mode } of planned) {
      const full = join(folder, 'staged', path);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, data, mode === undefined ? { flag: 'wx' } : { flag: 'wx', mode });
      if (mode !== undefined) chmodSync(full, mode);
      const { dev, ino } = lstatSync(full, { bigint: true });
      staged.set(path, { full, dev, ino });
    }
    // Publication and restore both link, so a file system without hard links refuses before any live change; a run
    // that publishes nothing and moves nothing aside never links, so it makes no probe.
    if (staged.size > 0 || removals.length > 0) {
      const probe = staged.values().next().value?.full ?? join(folder, 'probe');
      if (staged.size === 0) writeFileSync(probe, '', { flag: 'wx' });
      try {
        linkSync(probe, join(folder, 'link-probe'));
      } catch (error) {
        throw new Error(`this file system does not support hard links (${/** @type {NodeJS.ErrnoException} */ (error).code ?? /** @type {Error} */ (error).message}), which activation needs to put files live and back`);
      }
      unlinkSync(join(folder, 'link-probe'));
    }

    const modes = honoursFileModes(root);
    const entries = new Map(manifest.entries.map((entry) => [entry.path, entry]));
    for (const { path, data, mode } of planned) {
      const record = staged.get(path);
      const { full } = record;
      checkContained(root, inActivation(folder, 'staged', path));
      // Checked now, not as written, so restore's ownership test compares the mode that passed this check.
      const current = lstatSync(full, { bigint: true });
      if (current.dev !== record.dev || current.ino !== record.ino) throw new Error(`${path}: the staged file was replaced after it was written`);
      record.mode = current.mode;
      if (!readFileSync(full).equals(data)) throw new Error(`${path}: the staged file differs from the bytes planned for it`);
      const entry = entries.get(path);
      if (entry !== undefined && plannedValue(entry, data, manifest.seatDefaults) !== entry.sha256) throw new Error(`${path}: the bytes planned for it differ from the verified manifest`);
      if (modes && mode !== undefined && ((current.mode & 0o100n) !== 0n) !== ((mode & 0o100) !== 0)) {
        throw new Error(`${path}: the staged file's mode differs from the planned mode ${mode.toString(8)}`);
      }
    }

    // The receipt as it stands, read only through folders that are still folders, which must be the planned bytes.
    const checkReceipt = () => {
      const receipt = capture(root, MANIFEST_PATH);
      if (receipt === null) throw new Error(`${MANIFEST_PATH}: the installed manifest is missing`);
      if (!receipt.data.equals(plannedReceipt)) throw new Error(`${MANIFEST_PATH}: the installed manifest differs from the planned receipt`);
      return receipt.data;
    };
    if (!planned.some(({ path }) => path === MANIFEST_PATH)) checkReceipt();

    const publish = (path, full) => {
      checkContained(root, path);
      checkContained(root, inActivation(folder, 'staged', path));
      linkSync(staged.get(path).full, full);
      done.push({ kind: 'published', path });
    };
    const moveAside = (path, full, prior, action) => {
      checkContained(root, path);
      checkUnchanged(path, full, prior, action);
      const backup = join(folder, 'backup', path);
      mkdirSync(dirname(backup), { recursive: true });
      checkContained(root, path);
      renameSync(full, backup);
      /** @type {{ kind: 'backup', path: string, backup: string, dev?: bigint, ino?: bigint }} */
      const change = { kind: 'backup', path, backup };
      done.push(change);
      // Read from the backup, not the preflight, since a file saved over the path before the rename is what moved.
      checkContained(root, inActivation(folder, 'backup', path));
      const { dev, ino } = lstatSync(backup, { bigint: true });
      Object.assign(change, { dev, ino });
      checkUnchanged(path, backup, prior, action);
    };
    for (const { path, prior } of planned) {
      const full = join(root, path);
      if (!prior) {
        checkContained(root, path);
        absentOrRefuse(path, full);
        for (let parent = dirname(path), missing = []; ; parent = dirname(parent)) {
          if (parent === '.' || lstatSync(join(root, parent), { throwIfNoEntry: false })) {
            for (const created of missing.reverse()) {
              checkContained(root, created);
              mkdirSync(join(root, created));
              /** @type {{ kind: 'folder', path: string, dev?: bigint, ino?: bigint }} */
              const change = { kind: 'folder', path: created };
              done.push(change);
              const { dev, ino } = lstatSync(join(root, created), { bigint: true });
              Object.assign(change, { dev, ino });
            }
            break;
          }
          missing.push(parent);
        }
        try {
          publish(path, full);
        } catch (error) {
          if (/** @type {NodeJS.ErrnoException} */ (error).code === 'EEXIST') absentOrRefuse(path, full);
          throw error;
        }
      } else {
        moveAside(path, full, prior, 'overwritten');
        publish(path, full);
      }
    }
    for (const { path, prior } of removals) moveAside(path, join(root, path), prior, 'removed');

    if (!modes) {
      const paths = indexEntries.map(({ path }) => path);
      const current = indexRows(root, paths, env);
      const moved = paths.find((path) => current.get(path) !== priorRows.get(path));
      if (moved !== undefined) throw new Error(`${moved}: its index row changed since it was read`);
      let failure;
      try {
        // Its hash-object -w writes loose objects; a rollback leaves them unreferenced, for git gc to remove.
        recordIndexModes(root, indexEntries, (rows) => {
          for (const [path, row] of rows) attemptedRows.set(path, row);
          indexTouched = true;
        });
      } catch (error) {
        failure = error;
      }
      // Where no batch ran, the index is as read, so there is nothing to read back.
      if (failure !== undefined && !indexTouched) throw failure;
      // Read back at once, before any other Git command, so the restore can tell this run's rows from a later change.
      writtenRows = indexRows(root, paths, env);
      if (failure !== undefined) throw failure;
      for (const { path, executable } of indexEntries) {
        const expected = executable === true ? '100755' : '100644';
        const rows = writtenRows.get(path);
        if (rows === undefined || !/^\d+ [0-9a-f]+ 0$/.test(rows) || !rows.startsWith(`${expected} `)) {
          throw new Error(`${path}: the index records ${rows === undefined ? 'no row' : `mode ${rows.split(' ')[0]}`} for it, and the plan gives it ${expected}`);
        }
      }
    }

    if (hooksPath !== undefined) {
      hooksPath();
      const run = spawnSync('git', ['-C', root, 'config', '--local', HOOKS_KEY, HOOKS_PATH], { encoding: 'utf8', env });
      if (run.status !== 0) throw new Error(`${HOOKS_KEY} could not be set to ${HOOKS_PATH} (${gitFailure(run)})`);
      hooksSet = true;
    }
    recheck?.();
    const installed = parseManifest(checkReceipt().toString('utf8'), MANIFEST_PATH);
    for (const entry of installed.entries) checkContained(root, entry.path);
    let differences;
    try {
      differences = verifyManifest(root, installed);
    } catch (error) {
      throw new Error(`the installed manifest check could not be run (${/** @type {Error} */ (error).message})`);
    }
    if (differences.length > 0) {
      throw new Error(`the installed manifest check still finds a difference: ${differences.map(({ path, expected, actual }) => `${path}: expected ${expected}, found ${actual}`).join('; ')}`);
    }
    // A signal is delivered to its listener only once the event loop turns, so the run yields here to receive it.
    await new Promise(setImmediate);
    if (signal !== undefined) throw new Error(`interrupted by ${signal}`);
    // Again, since the final check read the tree after the first call: a change made meanwhile keeps every fingerprint.
    recheck?.();
  } catch (caught) {
    const cause = /** @type {Error} */ (caught).message;
    if (folder === undefined) return { restored: true, cause, touched: false };
    const kept = restore({ root, folder, done, planned, staged, indexEntries, priorRows, writtenRows, attemptedRows, indexTouched, hooksSet, env });
    return kept.length === 0 ? { restored: true, cause, touched: done.length > 0 || indexTouched || hooksSet } : { restored: false, cause, kept };
  } finally {
    for (const [name, listener] of listeners) process.removeListener(name, listener);
  }
  try {
    rmSync(folder, { recursive: true, force: true });
  } catch (error) {
    return { done: true, problem: `installed and verified, but the folder ${folder} with the remaining activation files could not be removed (${/** @type {Error} */ (error).message}); check its contents and delete it` };
  }
  return { done: true };
}

// Puts back what this run changed, newest first, and returns a line for each thing it left as it now stands. A file,
// index row or hooks path someone changed after this run wrote it is theirs, and is kept, with the file it replaced
// left in the activation folder.
function restore({ root, folder, done, planned, staged, indexEntries, priorRows, writtenRows, attemptedRows, indexTouched, hooksSet, env }) {
  const kept = [];
  const name = basename(folder);
  const inFolder = (backup) => `${name}/${backup.slice(folder.length + 1).replaceAll('\\', '/')}`;
  const failed = (error) => /** @type {Error} */ (error).message;

  if (hooksSet) {
    try {
      const value = spawnSync('git', ['-C', root, 'config', '--local', '--get', HOOKS_KEY], { encoding: 'utf8', env });
      if (value.status !== 0 || value.stdout.trim() !== HOOKS_PATH) {
        kept.push(`${HOOKS_KEY} (changed after this run set it to ${HOOKS_PATH}, so it was left as it is)`);
      } else {
        const unset = spawnSync('git', ['-C', root, 'config', '--local', '--unset', HOOKS_KEY], { encoding: 'utf8', env });
        if (unset.status !== 0) kept.push(`${HOOKS_KEY} (set to ${HOOKS_PATH} by this run, and it could not be unset: ${gitFailure(unset)})`);
      }
    } catch (error) {
      kept.push(`${HOOKS_KEY} (set to ${HOOKS_PATH} by this run, and it could not be read: ${failed(error)})`);
    }
  }

  if (indexTouched) {
    const paths = indexEntries.map(({ path }) => path);
    try {
      const current = indexRows(root, paths, env);
      // Only the rows of the batches this run attempted are its own: as read back, or, where the read-back after
      // recording failed, as attempted, as Known limits says.
      const ours = writtenRows ?? attemptedRows;
      const lines = [];
      for (const path of paths) {
        const rows = current.get(path);
        const prior = priorRows.get(path);
        // A path no batch that ran covers, or whose row still stands as read before recording, has nothing to undo.
        if (!attemptedRows.has(path) || rows === prior) continue;
        if (rows !== ours.get(path)) {
          kept.push(`the index row of ${path} (changed after this run recorded it, so it was left as it is)`);
          continue;
        }
        const object = (rows ?? prior ?? '').split(' ')[1] ?? '';
        lines.push(`0 ${'0'.repeat(object.length)}\t${path}`, ...(prior?.split('\n') ?? []).map((row) => `${row}\t${path}`));
      }
      if (lines.length > 0) {
        const run = spawnSync('git', ['-C', root, 'update-index', '--index-info'], { encoding: 'utf8', env, input: `${lines.join('\n')}\n` });
        if (run.status !== 0) throw new Error(gitFailure(run));
      }
    } catch (error) {
      kept.push(`the index rows of ${paths.join(', ')} (they could not be put back: ${failed(error)})`);
    }
  }

  // Each published path left as it stands, with why.
  const keptPaths = new Map();
  for (const change of [...done].reverse()) {
    // A path whose parent has become a symlink since is left as it stands, so nothing is removed or written through it.
    const full = join(root, change.path);
    if (change.kind === 'folder') {
      try {
        checkContained(root, change.path);
        const stat = lstatSync(full, { bigint: true, throwIfNoEntry: false });
        // A folder already gone counts as removed.
        if (stat === undefined) continue;
        // A link, file or other folder now at the path is not the folder this run made; removing it could take another's.
        if (!stat.isDirectory()) kept.push(`${change.path} (a folder this run created, now ${kindOf(stat)}, so it was left as it stands)`);
        else if (change.dev === undefined) kept.push(`${change.path} (a folder this run created, whose identity could not be read, so it was left as it stands)`);
        else if (stat.dev !== change.dev || stat.ino !== change.ino) kept.push(`${change.path} (a folder this run created, now replaced by another folder, so it was left as it stands)`);
        else rmdirSync(full);
      } catch (error) {
        kept.push(`${change.path} (a folder this run created, and it could not be removed: ${failed(error)})`);
      }
      continue;
    }
    if (change.kind === 'published') {
      const { data } = /** @type {{ data: Buffer }} */ (planned.find(({ path }) => path === change.path));
      const ours = staged.get(change.path);
      let reason;
      try {
        checkContained(root, change.path);
        const stat = lstatSync(full, { bigint: true, throwIfNoEntry: false });
        // Ownership is the staged file itself, unchanged: the same file, mode and bytes.
        if (stat?.isFile() && stat.dev === ours.dev && stat.ino === ours.ino && stat.mode === ours.mode && readFileSync(full).equals(data)) {
          unlinkSync(full);
        } else {
          reason = 'changed after this run wrote it, so it was left as it is';
        }
      } catch (error) {
        reason = `this run's file could not be removed: ${failed(error)}`;
      }
      if (reason !== undefined) {
        // The staged copy is the kept file's second link, which a retry would refuse as a hard-linked file. It is removed
        // only through folders that are still folders, and only while it is still the file this run staged.
        try {
          checkContained(root, inActivation(folder, 'staged', change.path));
          const copy = lstatSync(ours.full, { bigint: true, throwIfNoEntry: false });
          if (copy?.isFile() && copy.dev === ours.dev && copy.ino === ours.ino) unlinkSync(ours.full);
          else if (copy !== undefined) reason += `; its staged copy ${inFolder(ours.full)} was left as it stands: it is no longer the file this run staged`;
        } catch (error) {
          reason += `; its staged copy ${inFolder(ours.full)} was left as it stands: ${failed(error)}`;
        }
        keptPaths.set(change.path, reason);
      }
      continue;
    }
    if (keptPaths.has(change.path)) {
      kept.push(`${change.path} (${keptPaths.get(change.path)}; the file it replaced is ${inFolder(change.backup)})`);
      keptPaths.delete(change.path);
      continue;
    }
    try {
      checkContained(root, change.path);
      checkContained(root, inActivation(folder, 'backup', change.path));
      // Only the file this run moved aside is put back; another at the backup path, even with its bytes, is not.
      const stat = lstatSync(change.backup, { bigint: true, throwIfNoEntry: false });
      if (change.dev === undefined) {
        kept.push(`${change.path} (its previous file was not put back: ${inFolder(change.backup)} could not be identified once moved aside, so it was left as it stands)`);
      } else if (stat?.isFile() && stat.dev === change.dev && stat.ino === change.ino) {
        linkSync(change.backup, full);
        unlinkSync(change.backup);
      } else {
        kept.push(`${change.path} (its previous file was not put back: ${inFolder(change.backup)} is no longer the file this run moved aside, so it was left as it stands)`);
      }
    } catch (error) {
      kept.push(`${change.path} (its previous file could not be put back, and it is ${inFolder(change.backup)}: ${failed(error)})`);
    }
  }
  // What remains is a path planned as absent, which had no file to put back.
  for (const [path, reason] of keptPaths) kept.push(`${path} (${reason})`);

  if (kept.length === 0) {
    try {
      rmSync(folder, { recursive: true, force: true });
    } catch (error) {
      kept.push(`${name} (the activation folder could not be removed: ${failed(error)})`);
    }
  } else {
    kept.push(`${name} (the activation folder, which holds what is named above)`);
  }
  return kept;
}
