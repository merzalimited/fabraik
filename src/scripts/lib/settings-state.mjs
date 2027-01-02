// settings-state.mjs — the settings schema, the readers of the lead file's cap, workers, worker Home paths and placement, the machine and project snapshot, the classifier of a proposed
// change, the judged choices the Queue panel offers, and the reader of the change a settings pull request proposes. The project half is read from the repository's fetched main, or a commit the caller names; the machine half
// is the lead file's cap and a home's enrolled projects.
//
// Taking a snapshot writes nothing; writeCap saves the cap under the caller's lock. Every refusal is a thrown Error naming its cause, and git's own output is never
// echoed because it can hold credentials.

import { createHash, randomBytes } from 'node:crypto';
import { closeSync, constants, fchmodSync, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, posix as posixPath } from 'node:path';
import { TURN_LIMITS } from './check-agents.mjs';
import { gitEnvironment, MANIFEST_PATH, parseManifest, settingsWithSeats } from './factory-sync.mjs';
import { checkableProjectName, coordinatedHomeProjects } from './home-project.mjs';
import { CLASSIFIER_PATH, defaultRunner, readSettingsApproval, settingsVerdict } from './merge-evidence.mjs';
import { gitExecutable } from './posix-shell.mjs';
import { change, CLAUDE_FALLBACK_MODELS, CLAUDE_MODELS, CODEX_MODELS, effectiveSettings, EFFORT_LEVELS, isRecord, judge, kindOf, readSettingsHeader, RUNTIMES, SEATS, SETTINGS_KEYS, SETTINGS_PATH, settingsChangeTiers, SUPPLEMENTAL_REVIEWER_RUNTIMES, UNTIERED, WAIT_LEVELS } from './runtimes.mjs';
import { overrideProblems, parseSettings, SETTING_NAMES, seatSettingValues, substituteSeatSettings } from './seat-settings.mjs';

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

const DEFAULT_CAP = 5;

// A name Herdr can give a machine.
export const MACHINE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

// A folder below / on a Linux or macOS machine, written as Git prints it: absolute, normalized and with no trailing slash.
/** @param {unknown} path @returns {path is string} */
export const isWorkerHome = (path) => typeof path === 'string' && posixPath.isAbsolute(path) && posixPath.normalize(path) === path && !path.endsWith('/') && !/\p{Cc}/u.test(path);

// The machine's lead file, which holds this machine's cap, its worker machines, any Home path on each and where each project runs: <XDG_CONFIG_HOME or ~/.config>/fabraik/lead.json.
export const leadFilePath = (env = process.env) => join(env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'fabraik', 'lead.json');

// Why `value` is not an accepted cap, or undefined when it is: `'off'`, or a whole number from 1 to the largest exact one.
function capProblem(value) {
  if (value === 'off') return undefined;
  if (value === Infinity) return `cap is too large to store exactly; the largest is ${Number.MAX_SAFE_INTEGER}`;
  if (!Number.isInteger(value) || value < 1) return `cap must be a whole number from 1, or "off", not ${typeof value === 'number' ? String(value) : JSON.stringify(value)}`;
  if (value > Number.MAX_SAFE_INTEGER) return `cap is too large to store exactly; the largest is ${Number.MAX_SAFE_INTEGER}`;
  return undefined;
}

// The settings the lead file at `path` holds, empty when there is no file; throws, naming the cause, when it cannot be read.
/** @returns {Record<string, any>} */ // any because it is the parsed lead file, an untrusted object
function readLeadFile(path) {
  let entry;
  let regular;
  try {
    entry = lstatSync(path);
    // A symlink to a regular file reads; a dangling one, a directory or any other entry does not.
    regular = entry.isSymbolicLink() ? statSync(path, { throwIfNoEntry: false })?.isFile() : entry.isFile();
  } catch (error) {
    const { code, message } = /** @type {NodeJS.ErrnoException} */ (error);
    if (code === 'ENOENT') return {};
    throw new Error(`${path} cannot be read: ${code ?? message}`);
  }
  if (!regular) throw new Error(`${path} is not a regular file (${kindOf(entry)})`);
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    throw new Error(`${path} cannot be read: ${/** @type {NodeJS.ErrnoException} */ (error).code ?? /** @type {Error} */ (error).message}`);
  }
  let settings;
  try {
    settings = JSON.parse(text);
  } catch (error) {
    // The parser's message can quote the file's text, so it is dropped.
    throw new Error(`${path} is not JSON`);
  }
  if (!isRecord(settings)) throw new Error(`${path} must hold a JSON object`);
  return settings;
}

// This machine's cap in the settings of the lead file at `path`: a whole number or 'off', DEFAULT_CAP when there is none; throws where it is not one.
/** @returns {number | 'off'} */
function capOf(path, settings) {
  if (!('cap' in settings)) return DEFAULT_CAP;
  const problem = capProblem(settings.cap);
  if (problem) throw new Error(`${path} ${problem.replace(/^cap must be /, 'must set cap to ').replace(/^cap is too large/, 'sets cap too large')}`);
  return settings.cap;
}

// The shared cap from the file at `path`: a whole number or 'off', DEFAULT_CAP when there is none; throws, naming the cause, when it cannot be read.
export const readCap = (path) => capOf(path, readLeadFile(path));

/** @typedef {{ workers: Map<string, number | 'off'>, homes: Map<string, string>, placement: Map<string, string> }} Fleet */
/** @typedef {() => readonly string[] | null} ListedNames */

// The worker machines, each with its cap, the Home path of each worker that sets one, and the machine each placed project runs on,
// 'local' being this one, in the settings of the lead file at `path`. It throws, naming the file and the rule, on any other shape
// and on a placed project missing from the names `listed` gives, since a misspelt name would run that project here. It quotes only a checked name, never another value.
/** @param {string} path @param {Record<string, any>} settings @param {ListedNames | null} listed @returns {Fleet} */ // any because it is the parsed lead file, an untrusted object
function fleetOf(path, { workers = {}, placement = {} }, listed) {
  const refuse = (rule) => new Error(`${path} ${rule}`);
  if (!isRecord(workers)) throw refuse('must set workers to a JSON object');
  if (!isRecord(placement)) throw refuse('must set placement to a JSON object');
  /** @type {Fleet} */
  const fleet = { workers: new Map(), homes: new Map(), placement: new Map() };
  for (const [name, worker] of Object.entries(workers)) {
    if (!MACHINE.test(name)) throw refuse('names a worker that is not a machine name');
    if (name === 'local') throw refuse('names a worker local, which means this machine');
    if (!isRecord(worker)) throw refuse(`must set worker ${name} to a JSON object`);
    const cap = 'cap' in worker ? worker.cap : DEFAULT_CAP;
    if (capProblem(cap)) throw refuse(`must set the cap of worker ${name} to a whole number from 1 to ${Number.MAX_SAFE_INTEGER}, or "off"`);
    fleet.workers.set(name, cap);
    if ('home' in worker) {
      if (!isWorkerHome(worker.home)) throw refuse(`must set the home of worker ${name} to a normalized absolute path below /, with no trailing slash or control character`);
      fleet.homes.set(name, worker.home);
    }
  }
  const placed = Object.entries(placement);
  const names = placed.length > 0 ? listed?.() : undefined;
  for (const [project, machine] of placed) {
    const named = checkableProjectName(project) ? `project ${project}` : 'a project';
    if (machine !== 'local' && !fleet.workers.has(machine)) throw refuse(`places ${named} on a machine that is neither local nor one of its workers`);
    if (names && !names.includes(project)) throw refuse(`places ${named}, which the Home's project list does not hold`);
    fleet.placement.set(project, machine);
  }
  return fleet;
}

// The workers, Home paths and placement of the lead file at `path`, as fleetOf reads them, all empty when there is no file.
/** @param {string} path @param {ListedNames | null} [listed] @returns {Fleet} */
export const readFleet = (path, listed = null) => fleetOf(path, readLeadFile(path), listed);

// What readFleet gives and this machine's cap, from one read of the file.
/** @param {string} path @param {ListedNames | null} [listed] @returns {Fleet & { cap: number | 'off' }} */
export function readLead(path, listed = null) {
  const settings = readLeadFile(path);
  return { cap: capOf(path, settings), ...fleetOf(path, settings, listed) };
}

// The cap a command-line token names: a whole number from 1 written without a sign, zeros or exponent, or 'off'. Never rounds.
/** @param {string} token @returns {number | 'off'} */
export function parseCap(token) {
  if (token === 'off') return token;
  const whole = /^[1-9][0-9]*$/.test(token);
  const problem = capProblem(whole ? Number(token) : token);
  if (problem) throw new Error(whole ? `${problem} (got ${token})` : problem);
  return Number(token);
}

// Saves `value` as the cap of the lead file at `path`, keeping its other keys, and returns 'durable' or throws. It runs only
// under the cap lock. No refusal quotes the file. A throw whose `saved` is true means the value is visible but its folder
// flush failed. The folder flush is written here, not taken from herdr-cleanup.mjs, because a file every install receives
// cannot import a Herdr file.
/** @param {string} path @param {number | 'off'} value @param {{ open?: typeof openSync, fsync?: typeof fsyncSync, rename?: typeof renameSync }} [seams] @returns {'durable'} */
export function writeCap(path, value, { open = openSync, fsync = fsyncSync, rename = renameSync } = {}) {
  const problem = capProblem(value);
  if (problem) throw new Error(problem);
  const folder = dirname(path);
  /** @type {Record<string, any>} */ // any because it is the parsed lead file, an untrusted object
  let root = {};
  let keptMode = 0o600;
  let entry;
  try {
    entry = lstatSync(path, { bigint: true });
  } catch (error) {
    const { code, message } = /** @type {NodeJS.ErrnoException} */ (error);
    if (code !== 'ENOENT') throw new Error(`${path} cannot be read: ${code ?? message}`);
  }
  if (entry === undefined) mkdirSync(folder, { recursive: true, mode: 0o700 });
  else {
    if (entry.isSymbolicLink()) throw new Error(`${path} is a symbolic link; the cap is saved only to a regular file`);
    if (!entry.isFile()) throw new Error(`${path} is not a regular file`);
    const changed = new Error(`${path} changed while it was being read; nothing was saved`);
    let file;
    try {
      // The descriptor is the file that is read, since O_NOFOLLOW is zero on Windows and the entry could change after lstat.
      try {
        file = open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      } catch (error) {
        if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ELOOP') throw changed;
        throw error;
      }
      const opened = fstatSync(file, { bigint: true });
      if (!opened.isFile() || opened.dev !== entry.dev || opened.ino !== entry.ino) throw changed;
      keptMode = Number(opened.mode & 0o777n);
      /** @type {[object, string][]} */
      const rewritten = [];
      /** @type {any} */ // any because it is whatever the file holds
      let parsed;
      // The TypeScript library does not yet declare the reviver's third argument, `context`, so the reviver is passed through unknown.
      const reviver = /** @this {object} @param {string} key @param {unknown} number @param {{ source?: string }} context */ function (key, number, context) {
        if (typeof number === 'number' && context.source !== JSON.stringify(number)) rewritten.push([this, key]);
        return number;
      };
      let bytes;
      try {
        bytes = readFileSync(file);
      } catch (error) {
        const { code, message } = /** @type {NodeJS.ErrnoException} */ (error);
        throw new Error(`${path} cannot be read: ${code ?? message}`);
      }
      try {
        parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes), /** @type {(key: string, value: unknown) => unknown} */ (/** @type {unknown} */ (reviver)));
      } catch {
        throw new Error(`${path} is not JSON`);
      }
      if (!isRecord(parsed)) throw new Error(`${path} must hold a JSON object`);
      // The root's own cap is replaced by the save; any other number that would change on rewrite is refused.
      if (rewritten.some(([holder, key]) => holder !== parsed || key !== 'cap')) throw new Error(`${path} holds a number the save would rewrite; nothing was saved`);
      root = parsed;
    } finally {
      if (file !== undefined) closeSync(file);
    }
  }
  root.cap = value;
  const text = `${JSON.stringify(root, null, 2)}\n`;

  const stage = `${path}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
  let staged = false;
  try {
    const file = open(stage, constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW | constants.O_WRONLY, 0o600);
    staged = true;
    try {
      writeFileSync(file, text);
      if (keptMode !== 0o600 && process.platform !== 'win32') fchmodSync(file, keptMode);
      fsync(file);
    } finally {
      closeSync(file);
    }
    rename(stage, path);
  } catch (error) {
    if (staged) {
      try {
        unlinkSync(stage);
      } catch { /* the stage is already gone */ }
    }
    throw error;
  }

  if (process.platform !== 'win32') {
    try {
      const directory = open(folder, constants.O_RDONLY);
      try {
        fsync(directory);
      } finally {
        closeSync(directory);
      }
    } catch (error) {
      throw Object.assign(new Error(`${folder} could not be flushed to disk (${/** @type {NodeJS.ErrnoException} */ (error).code ?? 'unknown'})`), { saved: true });
    }
  }
  return 'durable';
}

export const SETTINGS_SCHEMA = Object.freeze({
  efforts: EFFORT_LEVELS,
  waitLevels: WAIT_LEVELS,
  claudeFallbackModels: CLAUDE_FALLBACK_MODELS,
  seats: Object.freeze({
    claude: Object.freeze({ models: CLAUDE_MODELS, settings: SETTING_NAMES.claude, turnCaps: Object.freeze({ ...TURN_LIMITS }) }),
    codex: Object.freeze({ models: CODEX_MODELS, settings: SETTING_NAMES.codex }),
  }),
});

const FETCHED_MAIN = 'refs/remotes/origin/main';
const REGULAR_MODES = ['100644', '100755'];

// The file at `path` in commit `oid`, or undefined where the commit has none. readFetchedSettings is not reused: its
// refusals hide the cause and it reads only the settings file.
/** @param {(args: string[], captureBytes?: (bytes: Buffer) => void) => string} git @param {string} oid @param {string} path @returns {Buffer | undefined} */
function fileAt(git, oid, path) {
  const unreadable = new Error(`settings state unavailable: ${path} cannot be read at fetched main ${oid}`);
  let mode;
  try {
    mode = git(['ls-tree', '--full-tree', '--format=%(objectmode)', oid, '--', path]).trim();
  } catch {
    throw unreadable;
  }
  if (mode === '') return undefined;
  if (!REGULAR_MODES.includes(mode)) throw new Error(`${path} at fetched main ${oid} is not a regular file (mode ${mode})`);
  /** @type {Buffer | undefined} */
  let bytes;
  try {
    git(['show', `${oid}:${path}`], (data) => { bytes = data; });
  } catch {
    throw unreadable;
  }
  return bytes;
}

/** @param {(args: string[]) => string} git @param {string} root @returns {string} */
function fetchedMain(git, root) {
  try {
    return git(['rev-parse', '--verify', '--quiet', `${FETCHED_MAIN}^{commit}`]).trim();
  } catch (error) {
    const { status } = /** @type {{ status?: number | null }} */ (error);
    if (status === 1) throw new Error(`settings state unavailable: no fetched main (${FETCHED_MAIN}); fetch origin and retry`);
    throw new Error(`settings state unavailable: git could not read the repository at ${root} (${typeof status === 'number' ? `exit status ${status}` : 'git did not start'})`);
  }
}

// One seat of the manifest at fetched main: its shipped values, its saved override and what differs. The integrity
// rules apply what overriddenSeatValue (factory-sync.mjs) applies to the disk, over the bytes at `oid`.
function readSeat(git, oid, runtime, seat, entry, named, recorded) {
  const { path } = entry;
  const bytes = fileAt(git, oid, path);
  if (bytes === undefined) throw new Error(`${path} is listed by the manifest but missing at fetched main ${oid}`);
  const names = (values) => Object.keys(values).sort().join(',');
  const notRendered = new Error(`${path} at fetched main ${oid}: seat settings not rendered`);
  if (names(named) !== names(recorded)) throw notRendered;
  const restored = substituteSeatSettings(path, bytes, recorded);
  if (!Object.entries(named).every(([name, value]) => restored.replaced[name] === value)) throw notRendered;
  if (sha256(restored.data) !== entry.sha256) throw new Error(`${path} at fetched main ${oid} does not match its manifest fingerprint`);
  const problems = overrideProblems(path, restored.data, bytes);
  if (problems.length > 0) throw new Error(`${path} at fetched main ${oid}: ${problems.join('; ')}`);
  const shipped = seatSettingValues(path, restored.data);
  const changed = Object.keys(named).filter((name) => named[name] !== shipped[name]).sort();
  const state = { runtime, seat, path, shipped, override: { ...named }, changed };
  if (runtime !== 'claude') return { state, shared: restored.data };
  const cap = TURN_LIMITS[seat];
  if (cap !== undefined && !Number.isInteger(shipped.maxTurns)) throw new Error(`${path} at fetched main ${oid}: maxTurns is missing, so its turn cap cannot be read`);
  return { state: { ...state, turnCap: cap === undefined ? null : Math.min(cap, shipped.maxTurns) }, shared: restored.data };
}

/** @param {{ root: string, oid?: string, git?: (args: string[], captureBytes?: (bytes: Buffer) => void) => string }} options */
function projectFiles({
  root,
  oid: pinned,
  git = defaultRunner(gitExecutable(), 'git.exe', { cwd: root, env: { ...gitEnvironment(), GIT_NO_LAZY_FETCH: '1' } }),
}) {
  const oid = pinned ?? fetchedMain(git, root);
  const settingsText = fileAt(git, oid, SETTINGS_PATH)?.toString('utf8');
  const manifestBytes = fileAt(git, oid, MANIFEST_PATH);
  return { git, oid, settingsText, manifestBytes };
}

/**
 * The project half of readSettingsState, which reads nothing of the machine: fetched main's, or commit `oid`'s, stored
 * settings, the repository its manifest names canonical, its project snapshot and the classifier of a project change.
 * @param {Parameters<typeof projectFiles>[0]} options
 */
export function readProjectSettings(options) {
  return projectSettings(projectFiles(options));
}

// Only an enrolled project without either file is governed by its Home. The panel must never offer defaults for a
// missing settings file as if the project had saved them.
/** @param {{ root: string, enrolled: boolean }} options */
export function readPanelProject({ root, enrolled }) {
  const files = projectFiles({ root });
  if (files.settingsText === undefined) {
    if (enrolled && files.manifestBytes === undefined) return null;
    throw new Error(`${SETTINGS_PATH} is missing at fetched main ${files.oid}`);
  }
  return projectSettings(files);
}

/** @param {ReturnType<typeof projectFiles>} files */
function projectSettings({ git, oid, settingsText, manifestBytes }) {
  if (manifestBytes === undefined) throw new Error(`${MANIFEST_PATH} is missing at fetched main ${oid}`);
  const manifest = parseManifest(manifestBytes.toString('utf8'), MANIFEST_PATH);
  const header = readSettingsHeader(settingsText, SETTINGS_PATH);
  const { seats: overrides } = settingsWithSeats(settingsText, manifest);

  const read = RUNTIMES.filter((runtime) => header.runtimes.includes(runtime)).flatMap((runtime) => {
    const { directory, extension } = SEATS[runtime];
    return manifest.entries
      .filter(({ path }) => path.startsWith(`${directory}/`) && path.endsWith(extension))
      .map((entry) => ({ entry, seat: entry.path.slice(directory.length + 1, -extension.length) }))
      .sort((a, b) => (a.seat < b.seat ? -1 : 1))
      .map(({ entry, seat }) => readSeat(git, oid, runtime, seat, entry, overrides.get(entry.path) ?? {}, manifest.seatDefaults.get(entry.path) ?? {}));
  });
  const seats = read.map(({ state }) => state);

  // Validates a proposed project change through the readers that judge the real files, then gives its tier and direction.
  const classify = (/** @type {Record<string, any>} */ proposal) => { // any because a proposal is untrusted input, checked below
    const { scope, key, value } = proposal;
    if (scope !== 'project') throw new Error(`unknown settings scope ${JSON.stringify(scope)}`);

    const proposed = structuredClone(header.settings);
    // Own properties only, so a name such as __proto__ is an ordinary key that reaches the readers, never a prototype write.
    const own = (/** @type {Record<string, any>} */ target, /** @type {string} */ name) => { // any because the target is a parsed settings object
      if (!Object.hasOwn(target, name)) Object.defineProperty(target, name, { value: {}, writable: true, enumerable: true, configurable: true });
      return target[name];
    };
    const seatChange = key === 'seats';
    const { runtime, seat, setting } = proposal;
    const stated = seatChange ? read.find((entry) => entry.state.runtime === runtime && entry.state.seat === seat) : undefined;
    // A removal of an address the readers would refuse is judged as that address present, so they refuse it with their own cause.
    const known = seatChange ? stated !== undefined && SETTING_NAMES[runtime].includes(setting) : SETTINGS_KEYS.includes(key);
    const written = value === undefined && !known ? true : value;
    const set = (/** @type {Record<string, any>} */ target, /** @type {string} */ name) => { // any because the target is a parsed settings object
      if (written === undefined) delete target[name];
      else Object.defineProperty(target, name, { value: written, writable: true, enumerable: true, configurable: true });
    };
    if (seatChange) set(own(own(own(proposed, 'seats'), runtime), seat), setting);
    else set(proposed, key);
    const text = JSON.stringify(proposed);
    const { seats: proposedSeats } = settingsWithSeats(text, manifest);
    const after = readSettingsHeader(text, SETTINGS_PATH);

    if (seatChange) {
      // The readers refuse an unknown seat before this point, so stated is defined here.
      const { state, shared } = /** @type {NonNullable<typeof stated>} */ (stated);
      const values = proposedSeats.get(state.path) ?? {};
      const problems = overrideProblems(state.path, shared, substituteSeatSettings(state.path, shared, values).data);
      if (problems.length > 0) throw new Error(`${state.path}: ${problems.join('; ')}`);
      return (values[setting] ?? state.shipped[setting]) === (state.override[setting] ?? state.shipped[setting]) ? { outcome: 'unchanged' } : change(2);
    }
    const from = { runtimes: header.runtimes, ...effectiveSettings(header) }[key];
    const to = { runtimes: after.runtimes, ...effectiveSettings(after) }[key];
    if (JSON.stringify(from) === JSON.stringify(to)) return { outcome: 'unchanged' };
    return UNTIERED.includes(key) ? { outcome: 'untiered' } : judge(key, from, to);
  };

  // The classifier compares against its own state, so a caller editing what is returned changes no later answer.
  return {
    classify,
    stored: structuredClone(header.settings),
    canonical: manifest.canonical,
    snapshot: structuredClone({ oid, runtimes: header.runtimes, settings: effectiveSettings(header), seats }),
  };
}

// The project values the Queue panel offers: null leaves the key out, and `stored` gives the value the settings file holds
// for any other. A reviewer runtime stands for its default model. projectChoices leaves out a job runtime the project
// has not installed, which the classifier would throw on.
/** @type {{ key: string, values: readonly (string | boolean | null)[], stored?: (value: string | boolean) => unknown }[]} */
const OFFERED = [
  { key: 'waitForOwner', values: WAIT_LEVELS },
  { key: 'planApproval', values: [true, false] },
  { key: 'claudeReviewFallback', values: [null, ...CLAUDE_FALLBACK_MODELS], stored: (model) => ({ runtime: 'antigravity', model }) },
  { key: 'supplementalReviewer', values: [null, ...SUPPLEMENTAL_REVIEWER_RUNTIMES], stored: (runtime) => ({ runtime }) },
  { key: 'defaultJobRuntime', values: [null, ...RUNTIMES] },
];

/**
 * Each offered value that would change the project readProjectSettings read, with the tier and direction its classifier gives.
 * @param {Pick<ReturnType<typeof readProjectSettings>, 'classify' | 'snapshot'>} project
 */
export function projectChoices({ classify, snapshot }) {
  return OFFERED.flatMap(({ key, values, stored = (value) => value }) => values.flatMap((value) => {
    if (key === 'defaultJobRuntime' && typeof value === 'string' && !snapshot.runtimes.includes(value)) return [];
    const { outcome, tier, direction } = classify({ scope: 'project', key, value: value === null ? undefined : stored(value) });
    return outcome === 'unchanged' ? [] : [{ key, value, tier, direction }];
  }));
}

/**
 * Fetched main's project settings and seat values, with the time they were read; with `oid`, those of that commit,
 * which the caller has fetched, in place of fetched main.
 * @param {{ root: string, oid?: string, git?: (args: string[], captureBytes?: (bytes: Buffer) => void) => string, configHome?: string, home?: string, now?: () => number }} options
 */
export async function readSettingsState({
  root,
  oid,
  git,
  configHome = process.env.XDG_CONFIG_HOME || join(homedir(), '.config'),
  home,
  now = Date.now,
}) {
  const project = readProjectSettings({ root, oid, git });
  const capPath = leadFilePath({ XDG_CONFIG_HOME: configHome });
  const cap = readCap(capPath);
  const enrolled = home === undefined ? undefined : coordinatedHomeProjects(home).map(({ name }) => name);

  const classify = (/** @type {Record<string, any>} */ proposal) => { // any because a proposal is untrusted input, checked below
    const { scope, key, value } = proposal;
    if (scope !== 'machine') return project.classify(proposal);
    if (key !== 'cap' && key !== 'enrolledProjects') throw new Error(`unknown machine setting ${JSON.stringify(key)}`);
    if (key === 'cap') {
      const problem = capProblem(value);
      if (problem) throw new Error(problem);
      return value === cap ? { outcome: 'unchanged' } : change(1);
    }
    if (!Array.isArray(value) || value.some((name) => typeof name !== 'string' || name === '') || new Set(value).size !== value.length) throw new Error('enrolledProjects must be a list of distinct project names');
    return JSON.stringify(value) === JSON.stringify(enrolled) ? { outcome: 'unchanged' } : change(1);
  };

  return {
    classify,
    snapshot: structuredClone({
      readAt: new Date(now()).toISOString(),
      machine: {
        cap: { value: cap, path: capPath },
        enrolledProjects: home === undefined
          ? { state: 'not-applicable', cause: 'no home given' }
          : { state: 'read', names: /** @type {string[]} */ (enrolled) },
      },
      project: project.snapshot,
    }),
  };
}

/**
 * The settings change pull request `pull` proposes, read with `git` from this repository's commits, where `baseline` is
 * main fetched now and `pull.head` the head fetched and matched to the one GitHub reports. Its `delta` is each key whose
 * effective value differs between the anchor and the head: the anchor is the merge base of the head with main for an
 * open or closed pull request, and with the merge commit's first parent for a merged one, whose merge commit must be in
 * main's history or it is `merged-not-read-back` with no delta. An empty delta is `no-settings-change`. A merged change
 * is `applied` only where main holds every proposed value, and `merged-not-read-back` otherwise; an open one is
 * `pending` with its hold: `owed` or `approved` as the owner's approval at the head, read through `exec` from
 * `repository`, names the policy main gives it now, with that policy, or `none` where main's classifier holds nothing. With
 * `enrolled`, the Home's enrolled project the repository is, this copy's classifier judges in place of main's, which is
 * never run; where main's classifier file is missing or not this copy's, the hold is `unknown`, with no verdict reached
 * and no approval read.
 * The anchor's and head's settings file alone is read, through the header and seat-settings readers, which open no seat
 * file, so a draft adding a runtime whose seat files it does not yet install reads; a settings file or anchor that cannot
 * be read throws one fixed line, and a failed verdict or approval read throws its own.
 * @param {{ git: (args: string[], captureBytes?: (bytes: Buffer) => void) => string, exec: (args: string[]) => string, repository: { nameWithOwner: string, host?: string }, baseline: string, pull: { state: 'OPEN' | 'CLOSED' | 'MERGED', head: string, mergeCommit?: string }, enrolled?: { name: string, clone: string } }} input
 */
export function settingsProposal({ git, exec, repository, baseline, pull: { state, head, mergeCommit }, enrolled }) {
  const unreadable = new Error(`the settings change at ${head} is unreadable: its settings, or the history they are measured from, cannot be read`);
  const settingsAt = (/** @type {string} */ oid) => {
    try {
      const text = fileAt(git, oid, SETTINGS_PATH)?.toString('utf8');
      parseSettings(text, SETTINGS_PATH);
      const header = readSettingsHeader(text, SETTINGS_PATH);
      return /** @type {Record<string, unknown>} */ ({ runtimes: header.runtimes, ...effectiveSettings(header) });
    } catch {
      // The readers' refusals can quote the head's bytes, so a fixed line stands in for them.
      throw unreadable;
    }
  };
  if (state === 'MERGED' && !inHistory(git, /** @type {string} */ (mergeCommit), baseline, unreadable)) return { delta: [], status: 'merged-not-read-back' };
  let anchor;
  try {
    anchor = git(['merge-base', head, state === 'MERGED' ? `${mergeCommit}^1` : baseline]).trim();
  } catch {
    throw unreadable;
  }
  const [from, to] = [anchor, head].map(settingsAt);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const delta = Object.keys(to).filter((key) => !same(from[key], to[key])).map((key) => ({ key, from: from[key], to: to[key] }));
  if (delta.length === 0) return { delta, status: 'no-settings-change' };
  if (state === 'CLOSED') return { delta, status: 'closed' };
  if (state === 'MERGED') {
    const main = settingsAt(baseline);
    return { delta, status: delta.every(({ key, to: value }) => same(main[key], value)) ? 'applied' : 'merged-not-read-back' };
  }
  // The project's own classifier is only compared by its bytes, never run.
  const differs = enrolled !== undefined && !fileAt(git, baseline, CLASSIFIER_PATH)?.equals(readFileSync(new URL('./runtimes.mjs', import.meta.url)));
  if (differs) return { delta, status: 'pending', hold: { state: 'unknown' } };
  const verdict = settingsVerdict({ git, head, repository, baseline, judge: enrolled && settingsChangeTiers });
  if (verdict.change !== 'held') return { delta, status: 'pending', hold: { state: 'none' } };
  const approved = readSettingsApproval(head, { exec, repository }) === verdict.policy;
  return { delta, status: 'pending', hold: { state: approved ? 'approved' : 'owed', policy: verdict.policy } };
}

// Whether `commit` is in the history of `baseline`. A commit this clone lacks is not, since main's history is fetched
// whole; any other failed read throws `unreadable`.
function inHistory(git, commit, baseline, unreadable) {
  // Both reads exit 1 for their plain no: not an ancestor, and no such commit.
  const no = (error) => /** @type {{ status?: number | null }} */ (error).status === 1;
  try {
    git(['merge-base', '--is-ancestor', commit, baseline]);
    return true;
  } catch (error) {
    if (no(error)) return false;
  }
  try {
    git(['rev-parse', '--verify', '--quiet', `${commit}^{commit}`]);
  } catch (error) {
    if (no(error)) return false;
  }
  throw unreadable;
}
