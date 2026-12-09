// factory-sync.mjs — read and verify the factory manifest, `.agents/factory-manifest.json`: the shared
// workflow files every adopter carries byte for byte, apart from the seat setting values its own seat settings
// file names, each pinned in one of exactly two entry kinds.
//
//   { path, sha256[, executable: true] }         a regular file, hashed over its bytes; executable marks git mode
//                                                100755 and is absent for 100644
//   { path, region: 'factory-shared', sha256 }   the text strictly between the file's two region marker lines
//
// Every path is relative, POSIX and free of `.`, `..` and empty segments, and is checked before any read. A `.git`
// segment in any letter case is refused too: it would name a file inside a repository's own git directory, where
// the status check and the tree listings see nothing. A path holding a backslash is refused too: Windows reads it
// as a separator, so `..\x` would climb out of the tree.
// Disk state is read with lstat, so a symlink or directory where a file is expected is drift, never followed. The
// executable bit is read from the disk, except where the checkout does not honour file modes (core.fileMode false,
// as on Windows), whose disk cannot hold that bit: there it is read from git's index.
// No two paths name the same file on a case-insensitive or Unicode-normalising disk, and no path lies under another.
// Every malformed input throws with a named cause.
//
// No manifest lists the seat settings file, SETTINGS_PATH in runtimes.mjs, in any letter case or Unicode form,
// nor a path under it: that file is the repository's own. A manifest may hold `seatDefaults`, the shared value of
// each seat setting its repository overrides, in the nested form of the settings file's `seats` and naming only
// seat files the same manifest lists.
//
// A tree's settings file may name the runtimes it runs, may turn the Greptile add-on on, may turn the Herdr add-on on
// and may turn the documentation sweep off; leftOutCause in runtimes.mjs is the one answer to which entries those
// settings leave out of the tree, and the check and the render both ask it, each from the settings file's text. Every
// manifest keeps every entry, and the path of a left-out entry must hold nothing.
//
// verifyManifest reports anything a left-out entry's path holds, whatever its bytes, and nothing where it holds
// nothing. It holds every other entry to its record, with one exception: a seat the tree's settings file or the
// manifest's seatDefaults names. Such a seat verifies only when the settings named for it are the settings
// seatDefaults records for it, putting the recorded defaults back gives the bytes the entry records, and the values
// put back replaced the named ones; so its file is the shared bytes with exactly the named values in place and
// nothing else. seatDefaults is a witness the entry's hash checks, never trusted input. The settings file is read
// only as a regular file under no symlinked directory, and it and seatDefaults throw when malformed or when they
// name a seat the manifest does not list. A tree with neither takes the strict path alone, and a missing or changed
// file of a named runtime, of the add-on where it is on, or of the sweep where it is not off, is refused like any other.
//
// renderSettings applies the settings file of a tree to its seats, recording the values it replaced in the manifest. It
// reads no commit and needs no network. Every check runs
// before any write, so every refusal leaves the tree untouched: the manifest is a regular file under no symlinked
// directory, checked on its own before it is read; the tree's origin is not the manifest's canonical, whose seat
// lines are the defaults, while a tree with no origin proceeds; the settings file is read as verifyManifest reads
// it; and each seat the settings file or seatDefaults names is a regular file under no symlinked directory whose
// bytes, with its recorded defaults put back, are the bytes its entry records, so a seat changed outside its setting
// lines is refused by name and never overwritten, and whose named values give it no problem those shared bytes do
// not have. A recorded default of a seat whose runtime the settings file leaves out is skipped, its file neither
// read nor written, and dropped from the record. It then writes each seat whose bytes change, keeping its mode, and
// rewrites the manifest only when its bytes change: every top-level key it held in the order it held them, the
// `release` record among them, with `seatDefaults` directly before `entries` and left out when no seat is
// overridden. It returns the seats it wrote and whether it rewrote the manifest, so a settings file whose
// values equal the shared defaults, which changes the manifest alone, is told from a run that wrote nothing. A second
// run writes nothing. renderedSeats is its render without the disk: the seats and manifest a settings text gives over
// seat bytes its caller reads, which a push gate compares with a pushed commit. retuneCanonicalSeats is the canonical
// repository's counterpart, which edits the seat files themselves.

import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { gitExecutable } from './posix-shell.mjs';
import { checkContained, kindOf, leftOutCause, readSettingsFile, SETTINGS_PATH } from './runtimes.mjs';
import { overrideProblems, parseSettings, seatsByPath, seatsRecord, substituteSeatSettings } from './seat-settings.mjs';

export const MANIFEST_PATH = '.agents/factory-manifest.json';
export const REGION_START = '<!-- factory-shared:start -->';
export const REGION_END = '<!-- factory-shared:end -->';
const SHA256 = /^[0-9a-f]{64}$/;
const REPOSITORY = /^[^/\s]+\/[^/\s]+$/;
const GITHUB_REMOTE = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([^/]+\/[^/]+?)(?:\.git)?$/;

// The physical path of `path` in the long spelling Git prints, so a Windows 8.3 short name such as RUNNER~1 compares
// equal to its long form. Native resolution expands it; where native fails with EISDIR, as on a RAM-drive volume
// without a volume mapping, the plain resolution answers as before. Off Windows it is the plain resolution.
export function longRealpath(path, platform = process.platform) {
  // eslint-disable-next-line no-restricted-syntax -- plain realpath: not-windows, the off-Windows branch of longRealpath
  if (platform !== 'win32') return realpathSync(path);
  try {
    return realpathSync.native(path);
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'EISDIR') throw error;
    // eslint-disable-next-line no-restricted-syntax -- plain realpath: fallback, the EISDIR fallback of longRealpath, today's answer
    return realpathSync(path);
  }
}

// The owner/name a remote URL, in https or ssh form, names on github.com, or null.
export function githubRepositoryOf(url) {
  return url?.match(GITHUB_REMOTE)?.[1] ?? null;
}

// Whether a remote URL, in https or ssh form, is github.com/<repository>.
export function isGithubRepository(url, repository) {
  return githubRepositoryOf(url)?.toLowerCase() === repository.toLowerCase();
}

export function checkManifestPath(path) {
  if (typeof path !== 'string' || path.includes('\\') || path.split('/').some((segment) => ['', '.', '..', '.git'].includes(segment.toLowerCase()))) {
    throw new Error(
      `invalid manifest path ${JSON.stringify(path)}: it must be a relative POSIX path with no empty, ".", ".." or ".git" segment`,
    );
  }
  return path;
}

function checkEntry(entry) {
  const keys = entry && typeof entry === 'object' ? Object.keys(entry).sort().join(',') : '';
  const shaped =
    (keys === 'path,sha256' && SHA256.test(entry.sha256)) ||
    (keys === 'executable,path,sha256' && entry.executable === true && SHA256.test(entry.sha256)) ||
    (keys === 'path,region,sha256' && entry.region === 'factory-shared' && SHA256.test(entry.sha256));
  if (!shaped) {
    throw new Error(
      `malformed manifest entry ${JSON.stringify(entry)}: it must be { path, sha256[, executable: true] } or { path, region: "factory-shared", sha256 }`,
    );
  }
  checkManifestPath(entry.path);
}

export function readManifest(root) {
  let text;
  try {
    text = readFileSync(join(root, MANIFEST_PATH), 'utf8');
  } catch (error) {
    throw new Error(`cannot read ${MANIFEST_PATH} (${/** @type {NodeJS.ErrnoException} */ (error).code ?? /** @type {Error} */ (error).message})`, { cause: error });
  }
  return parseManifest(text, MANIFEST_PATH);
}

// The path as a case-insensitive, Unicode-normalising disk compares it.
const folded = (path) => path.normalize('NFC').toLowerCase();

// Refuses a seat path among paths that is not a file entry among entries; what names the record that held it, and
// remedy, when given, ends the refusal.
function checkSeatsListed(paths, entries, what, remedy = '') {
  for (const path of paths) {
    if (!entries.some((entry) => entry.path === path && !('region' in entry))) {
      throw new Error(`${what} names the seat ${path}, which is not a file entry of the manifest${remedy}`);
    }
  }
}

// The manifest held in text, validated; label names where the text came from in every error.
export function parseManifest(text, label) {
  let manifest;
  try {
    manifest = JSON.parse(text);
  } catch (error) {
    throw new Error(`${label} is not valid JSON (${/** @type {Error} */ (error).message})`);
  }
  const { canonical, entries } = manifest ?? {};
  if (!REPOSITORY.test(canonical) || !Array.isArray(entries)) {
    throw new Error(`malformed ${label}: it must hold canonical "owner/repo" and entries [...]`);
  }
  entries.forEach(checkEntry);
  // Keyed by each path folded: files maps the key to its path, directories maps each folded ancestor directory to a
  // path beneath it.
  const files = new Map();
  const directories = new Map();
  for (const { path } of entries) {
    const key = folded(path);
    const other = files.get(key);
    if (other === path) throw new Error(`${label} lists ${path} more than once`);
    if (other !== undefined) {
      throw new Error(`${label} lists ${other} and ${path}, which name the same file on a case-insensitive or Unicode-normalising disk`);
    }
    files.set(key, path);
    for (let slash = key.indexOf('/'); slash !== -1; slash = key.indexOf('/', slash + 1)) directories.set(key.slice(0, slash), path);
  }
  const reserved = folded(SETTINGS_PATH);
  const settingsPath = files.get(reserved) ?? directories.get(reserved);
  if (settingsPath !== undefined) {
    throw new Error(
      `${label} lists ${settingsPath}, which names the seat settings file ${SETTINGS_PATH} or lies under it; that file is the repository's own and no manifest may list it`,
    );
  }
  for (const [key, path] of files) {
    const under = directories.get(key);
    if (under !== undefined) throw new Error(`${label} lists ${path} and ${under}, and ${under} lies under ${path}`);
  }
  const seatDefaults = manifest.seatDefaults === undefined ? new Map() : seatsByPath(manifest.seatDefaults, `${label} seatDefaults`);
  checkSeatsListed(seatDefaults.keys(), entries, `${label} seatDefaults`);
  return { ...manifest, seatDefaults };
}

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

// The line indexes of the region's two marker lines, each of which must stand alone on exactly one line, start
// before end.
function regionBounds(lines, path) {
  const at = (marker) => lines.flatMap((line, index) => (line === marker ? [index] : []));
  const [starts, ends] = [at(REGION_START), at(REGION_END)];
  if (starts.length !== 1 || ends.length !== 1 || starts[0] > ends[0]) {
    throw new Error(
      `${path}: malformed region markers: "${REGION_START}" and "${REGION_END}" must each stand alone on exactly one line, start before end (found ${starts.length} start and ${ends.length} end)`,
    );
  }
  return [starts[0], ends[0]];
}

// The text strictly between the region's two marker lines.
export function regionText(text, path) {
  const lines = text.split('\n');
  const [start, end] = regionBounds(lines, path);
  return lines.slice(start + 1, end).map((line) => `${line}\n`).join('');
}

// The text with everything strictly between its marker lines replaced by region; the rest stays byte for byte.
export function replaceRegion(text, region, path) {
  const lines = text.split('\n');
  const [start, end] = regionBounds(lines, path);
  return `${lines.slice(0, start + 1).join('\n')}\n${region}${lines.slice(end).join('\n')}`;
}

// Whether root's checkout honours file modes; a tree outside any repository, or one with core.fileMode unset (git
// config exits 1), does. Any other failed lookup is refused, never read as a checkout that honours file modes.
export function honoursFileModes(root) {
  const run = spawnSync('git', ['-C', root, 'config', '--type=bool', 'core.fileMode'], { encoding: 'utf8', env: gitEnvironment() });
  if (run.status === 0) return run.stdout.trim() !== 'false';
  if (run.status === 1) return true;
  throw new Error(`cannot read core.fileMode in ${root} (${/** @type {NodeJS.ErrnoException | undefined} */ (run.error)?.code ?? run.stderr.trim().split('\n')[0]})`);
}

// null where the disk holds the executable bit; otherwise each indexed path's git mode, keyed by path, since a
// checkout that does not honour file modes, as on Windows, keeps that bit only in the index. Of a path's several
// merge-stage rows, a mode that is not a regular file mode wins.
export function indexModes(root) {
  if (honoursFileModes(root)) return null;
  const listing = git(root, 'ls-files', '-s', '-z');
  if (listing === null) throw new Error(`cannot read the index modes of ${root}, whose checkout does not honour file modes`);
  const modes = new Map();
  for (const line of listing.split('\0').filter(Boolean)) {
    const tab = line.indexOf('\t');
    const path = line.slice(tab + 1);
    const mode = line.slice(0, line.indexOf(' '));
    const held = modes.get(path);
    if (held === undefined || held === '100644' || held === '100755') modes.set(path, mode);
  }
  return modes;
}

// The entry's state on disk: { value } holding the file or region hash, plus, for a file entry,
// whether the owner may execute it, which is what git records as mode 100755, read from modes, the index modes,
// where the checkout does not honour file modes (an unindexed path there is not executable); or { problem } naming
// why no value of the entry's kind exists at its path.
export function entryState(root, entry, modes = indexModes(root)) {
  const full = join(root, checkManifestPath(entry.path));
  let stat;
  try {
    stat = lstatSync(full);
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT' || /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOTDIR') return { problem: 'missing' };
    throw error;
  }
  if (!stat.isFile()) return { problem: `not a regular file (${kindOf(stat)})` };
  const indexed = modes?.get(entry.path);
  if (indexed !== undefined && indexed !== '100644' && indexed !== '100755') return { problem: `index mode ${indexed}` };
  const value = valueOf(entry, readFileSync(full));
  if ('region' in entry) return { value };
  return { value, executable: modes ? indexed === '100755' : (stat.mode & 0o100) !== 0 };
}

const modeName = (executable) => (executable ? 'executable' : 'not executable');

// The value the entry records for a file's bytes: the region hash or the file hash.
function valueOf(entry, data) {
  return sha256('region' in entry ? regionText(data.toString('utf8'), entry.path) : data);
}

// The settings a settings file's text holds, as parseSettings returns them, `seats` being a Map from seat path to the
// values the file names; an undefined text is a tree with no settings file. Refuses text that fails the file's own
// validation or names a seat the manifest does not list as a file; remedy, when given, ends that last refusal.
export function settingsWithSeats(text, manifest, remedy) {
  const settings = parseSettings(text, SETTINGS_PATH);
  checkSeatsListed(settings.seats.keys(), manifest.entries, SETTINGS_PATH, remedy);
  return settings;
}

const NOT_RENDERED = 'seat settings not rendered; run node scripts/factory-sync.mjs --render';

// The value an overridden seat's file stands for, which is the entry's record only when the file is the shared
// bytes with exactly the named values in place: the hash of its bytes with the recorded defaults put back, why
// they cannot be put back, or NOT_RENDERED when the settings named and the defaults recorded are not the same
// settings, or the values the defaults replaced are not the named ones. named holds the settings file's values
// for the seat and recorded the manifest's defaults for it; a seat only one of them knows has none in the other.
function overriddenSeatValue(root, entry, named = {}, recorded = {}) {
  const names = (values) => Object.keys(values).sort().join(',');
  if (names(named) !== names(recorded)) return NOT_RENDERED;
  let restored;
  try {
    restored = substituteSeatSettings(entry.path, readFileSync(join(root, entry.path)), recorded);
  } catch (error) {
    return /** @type {Error} */ (error).message;
  }
  const value = sha256(restored.data);
  const rendered = Object.entries(named).every(([name, namedValue]) => restored.replaced[name] === namedValue);
  return value !== entry.sha256 || rendered ? value : NOT_RENDERED;
}

// Every entry whose disk state differs from its record, as { path, expected, actual }; actual is the
// disk value or the problem that stands in for it, for an overridden seat what overriddenSeatValue gives, or, for
// a file whose bytes match, its executable state. An entry the settings file leaves out differs whenever its path
// holds anything. A manifest passed without seatDefaults records none. The tree is judged by settingsText, the text of
// a settings file or undefined for none: its own settings file unless the caller hands another.
export function verifyManifest(root, manifest = readManifest(root), settingsText = readSettingsFile(root)) {
  const settings = settingsWithSeats(settingsText, manifest);
  const modes = indexModes(root);
  const { seats: overrides } = settings;
  const defaults = manifest.seatDefaults ?? new Map();
  return manifest.entries.flatMap((entry) => {
    const { value, problem, executable } = entryState(root, entry, modes);
    const cause = leftOutCause(settings, entry.path);
    if (cause !== null) {
      return problem === 'missing' ? [] : [{ path: entry.path, expected: `absent (${cause})`, actual: value ?? problem }];
    }
    const overridden = value !== undefined && (overrides.has(entry.path) || defaults.has(entry.path));
    const actual = overridden ? overriddenSeatValue(root, entry, overrides.get(entry.path), defaults.get(entry.path)) : value ?? problem;
    if (actual !== entry.sha256) return [{ path: entry.path, expected: entry.sha256, actual }];
    if (executable === undefined || executable === (entry.executable === true)) return [];
    return [{ path: entry.path, expected: modeName(entry.executable), actual: modeName(executable) }];
  });
}

// The manifest's entries in the same order, each re-recorded from disk; an entry with no value of its kind
// on disk cannot be recorded and throws.
export function computeEntries(root, manifest = readManifest(root)) {
  const modes = indexModes(root);
  return manifest.entries.map((entry) => {
    const { value, problem, executable } = entryState(root, entry, modes);
    if (problem) throw new Error(`cannot record ${entry.path}: ${problem}`);
    if ('region' in entry) return { ...entry, sha256: value };
    return { path: entry.path, sha256: value, ...(executable ? { executable: true } : {}) };
  });
}

let localEnvVars;

// The environment for every git call: this process's, with credential prompts off and without every
// repository-scoped variable git itself lists (GIT_DIR, GIT_INDEX_FILE and the rest), which an inherited
// environment would otherwise use to point a call at another repository, index or object store. A caller may bound the
// variable listing with a timeout in milliseconds.
/** @param {number} [timeout]
 * @param {{ executable: string, env: NodeJS.ProcessEnv, cwd: string, platform: NodeJS.Platform,
 *   spawnSync: (file: string, args: string[], options: import('node:child_process').SpawnSyncOptionsWithStringEncoding) =>
 *     import('node:child_process').SpawnSyncReturns<string> }} [options] */
export function gitEnvironment(timeout, options) {
  let names = options ? undefined : localEnvVars;
  if (!names) {
    const run = options?.spawnSync ?? spawnSync;
    const list = run(options?.executable ?? 'git', ['rev-parse', '--local-env-vars'], {
      cwd: options?.cwd, env: options?.env, stdio: ['ignore', 'pipe', 'pipe'],
      encoding: 'utf8', timeout, killSignal: 'SIGKILL',
    });
    if (list.error || list.status !== 0) {
      let cause;
      if (!options) {
        cause = /** @type {NodeJS.ErrnoException | undefined} */ (list.error)?.code ?? list.stderr?.trim() ?? list.status;
      } else if (list.signal) cause = `signal ${list.signal}`;
      else if (list.error || list.status === null) cause = 'spawn failed';
      else cause = `exit status ${list.status}`;
      throw new Error(`cannot list git's repository-scoped variables (${cause})`);
    }
    names = list.stdout.split(/\r?\n/).filter(Boolean);
    if (options) {
      if (list.stderr !== '' || !/^(?:[A-Z][A-Z0-9_]*\r?\n)+$/.test(list.stdout)) {
        throw new Error("git returned an incomplete list of repository-scoped variables");
      }
    } else localEnvVars = names;
  }
  const env = { ...(options?.env ?? process.env) };
  const fold = (name) => (options?.platform ?? process.platform) === 'win32' ? name.toUpperCase() : name;
  const clear = new Set([...names, 'GIT_TERMINAL_PROMPT']);
  for (const name of Object.keys(env)) {
    if (clear.has(fold(name))) delete env[name];
  }
  env.GIT_TERMINAL_PROMPT = '0';
  return env;
}

// A plain Git runner in `folder`: the Git is resolved first (on Windows only an absolute PATH entry's git.exe, never
// the working directory), every spawn uses it, and the repository variables the environment carries are cleared.
/** @param {string} folder
 * @param {{ platform?: NodeJS.Platform, env?: NodeJS.ProcessEnv,
 *   exists?: (path: any) => boolean, // any because tests inject partial stand-ins for the node functions
 *   spawnSync?: (...args: any[]) => any, // any because tests inject partial stand-ins for the node functions
 *   execFileSync?: (...args: any[]) => any }} [options] */ // any because tests inject partial stand-ins for the node functions
export function gitRunner(folder, { platform = process.platform, env = process.env, exists = existsSync, spawnSync: spawn = spawnSync, execFileSync: execFile = execFileSync } = {}) {
  const executable = gitExecutable({ platform, env, exists });
  if (!executable) throw new Error('local Git is unavailable');
  const cleared = gitEnvironment(5000, { executable, env, cwd: folder, platform, spawnSync: spawn });
  return (args) => execFile(executable, args, { cwd: folder, env: cleared, encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });
}

function git(root, ...args) {
  const run = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', env: gitEnvironment() });
  return run.status === 0 ? run.stdout.trim() : null;
}

// Refuses a path of the tree at root that lies under a symlinked directory or holds anything but a regular file,
// before any read of it; returns its lstat.
function checkRegularFile(root, path) {
  checkContained(root, path);
  const stat = lstatSync(join(root, path), { throwIfNoEntry: false });
  if (!stat?.isFile()) throw new Error(`${path} is not a regular file (${stat ? kindOf(stat) : 'missing'})`);
  return stat;
}

// Clears whatever is at the path, so the new file never writes through an existing one.
function clear(full) {
  let stat;
  try {
    stat = lstatSync(full);
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return;
    throw error;
  }
  if (stat.isDirectory()) rmdirSync(full);
  else unlinkSync(full);
}

const NAMED_AFTER_UPDATE = 'a value only a newer copy of the shared workflow admits can be named after the release update that installs it';

// A seat's shared bytes with the values its settings name in place, as { data, replaced }, replaced holding the
// values that were there. Refuses values that give the seat a problem its shared bytes do not have: this copy
// judges what the settings file names and nothing else, so a default it does not know stops nothing.
export function renderSeat(path, shared, values) {
  const rendered = substituteSeatSettings(path, shared, values);
  const problems = overrideProblems(path, shared, rendered.data);
  if (problems.length > 0) {
    throw new Error(`${SETTINGS_PATH}: the settings named for ${path} introduce: ${problems.join('; ')}; ${NAMED_AFTER_UPDATE}`);
  }
  return rendered;
}

function writeRegular(full, data, mode) {
  clear(full);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, data);
  chmodSync(full, mode);
}

// Count the complete argv conservatively for Windows quoting, keeping each path or cacheinfo pair together.
function indexGitBatches(root, args, units) {
  const cost = (argv) => argv.reduce((total, argument) => total + 2 * argument.length + 3, 0);
  const prefixCost = 1 + cost(['git', '-C', root, ...args]);
  const batches = [];
  let batch = [...args];
  let batchCost = prefixCost;
  for (const unit of units) {
    const unitCost = cost(unit);
    if (prefixCost + unitCost > 30000) throw new Error('a single index-recording Git argument unit exceeds 30000 UTF-16 units');
    if (batchCost + unitCost > 30000) {
      batches.push(batch);
      batch = [...args];
      batchCost = prefixCost;
    }
    batch.push(...unit);
    batchCost += unitCost;
  }
  if (batch.length > args.length) batches.push(batch);
  return batches;
}

// Records each file entry's executable bit in root's index, where the checkout does not honour file modes and so
// keeps that bit only there; returns at once where it does. Region entries are not recorded. Just before each
// `update-index` batch runs it calls `attempting`, where given, with that batch's rows by path, each as
// `ls-files --stage` gives it ("mode object 0"), so a batch never reached reports none.
export function recordIndexModes(root, entries, attempting) {
  if (honoursFileModes(root)) return;
  const files = entries.filter((entry) => !('region' in entry));
  const refusal = (paths, executable, cause) => new Error(
    `cannot record ${paths.join(', ')} as ${modeName(executable)} in the index of ${root}, whose checkout does not honour file modes`,
    { cause },
  );
  for (const { path, executable } of files) {
    try {
      checkContained(root, path);
      if (!lstatSync(join(root, path)).isFile()) throw new Error(`${path} is not a regular file`);
    } catch (cause) {
      throw refusal([path], executable === true, cause);
    }
  }
  const groups = [];
  for (const executable of [true, false]) {
    const paths = files.filter((entry) => (entry.executable === true) === executable).map(({ path }) => path);
    const hashes = [];
    try {
      for (const batch of indexGitBatches(root, ['hash-object', '-w', '--'], paths.map((path) => [path]))) {
        const output = git(root, ...batch);
        const ids = output === null ? [] : output.split(/\r?\n/);
        if (ids.length !== batch.length - 3 || ids.some((id) => !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(id))) {
          throw new Error('Git did not return one valid object ID per file');
        }
        hashes.push(...ids);
      }
      const mode = executable ? '100755' : '100644';
      const units = paths.map((path, i) => ['--cacheinfo', `${mode},${hashes[i]},${path}`]);
      groups.push({ executable, paths, rows: paths.map((path, i) => [path, `${mode} ${hashes[i]} 0`]), batches: indexGitBatches(root, ['update-index', '--add'], units) });
    } catch (cause) {
      throw refusal(paths, executable, cause);
    }
  }
  // Hash every group and validate every batch before staging anything; native cacheinfo retains conflict refusal.
  for (const { executable, paths, rows, batches } of groups) {
    let next = 0;
    for (const batch of batches) {
      // A batch is `update-index --add` and then one `--cacheinfo` pair a row, in the group's order.
      const count = (batch.length - 2) / 2;
      attempting?.(new Map(rows.slice(next, next + count)));
      next += count;
      if (git(root, ...batch) === null) throw refusal(paths, executable);
    }
  }
}

/**
 * The render of `settingsText`, a settings file's text or undefined for none, over a tree whose parsed manifest is
 * `manifest`, as { files, manifestText }: `files` maps each seat path whose bytes the render changes to its rendered
 * { data, mode }, keeping the mode `read` gave, and `manifestText` is the manifest the render records. `read(path)`
 * gives a seat's { data, mode } in that tree, refusing anything but a regular file; it is asked only for a seat the
 * settings file or seatDefaults names whose runtime the settings keep. It writes nothing and refuses as renderSettings
 * does, apart from the origin, which only a tree on disk has.
 */
export function renderedSeats({ manifest, settingsText, read }) {
  const settings = settingsWithSeats(settingsText, manifest);
  const { seats: overrides } = settings;
  const recorded = manifest.seatDefaults;

  const defaults = new Map();
  const files = new Map();
  for (const path of [...new Set([...overrides.keys(), ...recorded.keys()])].sort()) {
    if (leftOutCause(settings, path) !== null) continue;
    const { data, mode } = read(path);
    const restored = substituteSeatSettings(path, data, recorded.get(path) ?? {});
    if (sha256(restored.data) !== manifest.entries.find((entry) => entry.path === path).sha256) {
      throw new Error(`${path}: its bytes outside its setting lines are not the shared file the manifest records, so no settings can be rendered into it; put the seat file back as the last update or render left it, then run node scripts/factory-sync.mjs --render`);
    }
    const rendered = renderSeat(path, restored.data, overrides.get(path) ?? {});
    if (overrides.has(path)) defaults.set(path, rendered.replaced);
    if (!rendered.data.equals(data)) files.set(path, { data: rendered.data, mode });
  }
  const pairs = [];
  for (const [key, value] of Object.entries(manifest)) {
    if (key === 'seatDefaults') continue;
    if (key === 'entries' && defaults.size > 0) pairs.push(['seatDefaults', seatsRecord(defaults)]);
    pairs.push([key, value]);
  }
  return { files, manifestText: `${JSON.stringify(Object.fromEntries(pairs), null, 2)}\n` };
}

// Applies the settings file of the tree at root to its seats, per the contract at the top of this file. Returns the
// seat paths whose bytes it changed, sorted, and whether it rewrote the manifest, as { seats, manifest }.
export function renderSettings(root) {
  // eslint-disable-next-line no-restricted-syntax -- plain realpath: uncompared, the root the settings are read under
  const tree = realpathSync(root);
  checkRegularFile(tree, MANIFEST_PATH);
  const manifest = readManifest(tree);
  const origin = git(tree, 'remote', 'get-url', 'origin');
  if (isGithubRepository(origin, manifest.canonical)) {
    throw new Error(`the origin is the canonical github.com/${manifest.canonical}, whose seat lines are the defaults: a retune there edits the seat file, and no settings file is rendered`);
  }
  const { files, manifestText } = renderedSeats({
    manifest,
    settingsText: readSettingsFile(tree),
    read: (path) => ({ mode: checkRegularFile(tree, path).mode & 0o777, data: readFileSync(join(tree, path)) }),
  });

  for (const [path, { data, mode }] of files) writeRegular(join(tree, path), data, mode);
  const manifestChanged = manifestText !== readFileSync(join(tree, MANIFEST_PATH), 'utf8');
  if (manifestChanged) writeRegular(join(tree, MANIFEST_PATH), manifestText, 0o644);
  return { seats: [...files.keys()], manifest: manifestChanged };
}

/**
 * Retunes seats in the canonical repository at root, whose seat lines are the defaults: `seats` maps each seat path
 * to the values it takes. Each seat's installed copy and its source under src/ must be identical and the bytes its
 * manifest entry records; both get the new values in their setting lines, and the manifest gets the seat's new hash on
 * its hash line, so no other byte changes. Refuses a tree whose origin is not the manifest's canonical, and a value
 * that gives the seat a problem its bytes do not have, before any write. Returns every path it wrote.
 */
export function retuneCanonicalSeats(root, seats) {
  // eslint-disable-next-line no-restricted-syntax -- plain realpath: uncompared, the root the seats are read under
  const tree = realpathSync(root);
  checkRegularFile(tree, MANIFEST_PATH);
  const manifestText = readFileSync(join(tree, MANIFEST_PATH), 'utf8');
  const manifest = parseManifest(manifestText, MANIFEST_PATH);
  if (!isGithubRepository(git(tree, 'remote', 'get-url', 'origin'), manifest.canonical)) {
    throw new Error(`the origin is not the canonical github.com/${manifest.canonical}: a seat there is retuned through its settings file`);
  }
  const lines = manifestText.split('\n');
  const writes = [];
  for (const [path, values] of seats) {
    const entry = manifest.entries.find((candidate) => candidate.path === path && !('region' in candidate));
    if (!entry) throw new Error(`${path} is not a file entry of ${MANIFEST_PATH}`);
    const source = `src/${path}`;
    const modes = [checkRegularFile(tree, path).mode & 0o777, checkRegularFile(tree, source).mode & 0o777];
    const data = readFileSync(join(tree, path));
    if (!data.equals(readFileSync(join(tree, source))) || sha256(data) !== entry.sha256) {
      throw new Error(`${path}: its source, its installed copy and its manifest record differ, so it cannot be retuned`);
    }
    const rendered = substituteSeatSettings(path, data, values).data;
    const problems = overrideProblems(path, data, rendered);
    if (problems.length > 0) throw new Error(`${path}: the retune introduces: ${problems.join('; ')}`);
    const at = lines.indexOf(`      "path": ${JSON.stringify(path)},`);
    if (at === -1 || lines[at + 1] !== `      "sha256": "${entry.sha256}"`) throw new Error(`${MANIFEST_PATH}: no hash line found for ${path}`);
    lines[at + 1] = `      "sha256": "${sha256(rendered)}"`;
    writes.push([path, rendered, modes[0]], [source, rendered, modes[1]]);
  }
  for (const [path, data, mode] of writes) writeRegular(join(tree, path), data, mode);
  writeRegular(join(tree, MANIFEST_PATH), lines.join('\n'), checkRegularFile(tree, MANIFEST_PATH).mode & 0o777);
  return [...writes.map(([path]) => path), MANIFEST_PATH];
}
