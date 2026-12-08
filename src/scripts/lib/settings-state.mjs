// settings-state.mjs — the settings schema, the cap reader, and the machine and project snapshot. The project half is read
// from the repository's fetched main; the machine half is the lead file's cap and a home's enrolled projects.
//
// Taking a snapshot writes nothing. Every refusal is a thrown Error naming its cause, and git's own output is never
// echoed because it can hold credentials.

import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { TURN_LIMITS } from './check-agents.mjs';
import { gitEnvironment, MANIFEST_PATH, parseManifest, settingsWithSeats } from './factory-sync.mjs';
import { coordinatedHomeProjects } from './home-project.mjs';
import { defaultRunner } from './merge-evidence.mjs';
import { gitExecutable } from './posix-shell.mjs';
import { MAX_CAP } from './pre-approved-run.mjs';
import { CLAUDE_FALLBACK_MODELS, CLAUDE_MODELS, CODEX_MODELS, EFFORT_LEVELS, kindOf, readSettingsHeader, RUNTIMES, SEATS, SETTINGS_PATH, WAIT_LEVELS } from './runtimes.mjs';
import { overrideProblems, SETTING_NAMES, seatSettingValues, substituteSeatSettings } from './seat-settings.mjs';

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

const DEFAULT_CAP = 4;

// The shared cap from the file at `path`: DEFAULT_CAP when there is none; throws, naming the cause, when it cannot be read.
export function readCap(path) {
  let entry;
  try {
    entry = lstatSync(path);
  } catch (error) {
    const { code, message } = /** @type {NodeJS.ErrnoException} */ (error);
    if (code === 'ENOENT') return DEFAULT_CAP;
    throw new Error(`${path} cannot be read: ${code ?? message}`);
  }
  // A symlink to a regular file reads; a dangling one, a directory or any other entry does not.
  if (!(entry.isSymbolicLink() ? statSync(path, { throwIfNoEntry: false })?.isFile() : entry.isFile())) throw new Error(`${path} is not a regular file (${kindOf(entry)})`);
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
    throw new Error(`${path} is not JSON: ${/** @type {Error} */ (error).message}`);
  }
  const cap = settings?.cap;
  if (!Number.isInteger(cap) || cap < 1 || cap > MAX_CAP) throw new Error(`${path} must set cap to a whole number from 1 to ${MAX_CAP}, not ${JSON.stringify(cap)}`);
  return cap;
}

export const SETTINGS_SCHEMA = Object.freeze({
  efforts: EFFORT_LEVELS,
  waitLevels: WAIT_LEVELS,
  claudeFallbackModels: CLAUDE_FALLBACK_MODELS,
  seats: Object.freeze({
    claude: Object.freeze({ models: CLAUDE_MODELS, settings: SETTING_NAMES.claude, turnCaps: Object.freeze(Object.fromEntries(TURN_LIMITS)) }),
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
  if (runtime !== 'claude') return state;
  const cap = TURN_LIMITS.get(seat);
  return { ...state, turnCap: cap === undefined ? null : Math.min(cap, shipped.maxTurns) };
}

/**
 * Fetched main's project settings and seat values, with the time they were read.
 * @param {{ root: string, git?: (args: string[], captureBytes?: (bytes: Buffer) => void) => string, configHome?: string, home?: string, now?: () => number }} options
 */
export async function readSettingsState({
  root,
  git = defaultRunner(gitExecutable(), 'git.exe', { cwd: root, env: gitEnvironment() }),
  configHome = process.env.XDG_CONFIG_HOME || join(homedir(), '.config'),
  home,
  now = Date.now,
}) {
  const oid = fetchedMain(git, root);
  const settingsBytes = fileAt(git, oid, SETTINGS_PATH);
  const settingsText = settingsBytes?.toString('utf8');
  const manifestBytes = fileAt(git, oid, MANIFEST_PATH);
  if (manifestBytes === undefined) throw new Error(`${MANIFEST_PATH} is missing at fetched main ${oid}`);
  const manifest = parseManifest(manifestBytes.toString('utf8'), MANIFEST_PATH);
  const header = readSettingsHeader(settingsText, SETTINGS_PATH);
  const { seats: overrides } = settingsWithSeats(settingsText, manifest);

  const seats = RUNTIMES.filter((runtime) => header.runtimes.includes(runtime)).flatMap((runtime) => {
    const { directory, extension } = SEATS[runtime];
    return manifest.entries
      .filter(({ path }) => path.startsWith(`${directory}/`) && path.endsWith(extension))
      .map((entry) => ({ entry, seat: entry.path.slice(directory.length + 1, -extension.length) }))
      .sort((a, b) => (a.seat < b.seat ? -1 : 1))
      .map(({ entry, seat }) => readSeat(git, oid, runtime, seat, entry, overrides.get(entry.path) ?? {}, manifest.seatDefaults.get(entry.path) ?? {}));
  });

  const capPath = join(configHome, 'fabraik', 'lead.json');
  return {
    snapshot: {
      readAt: new Date(now()).toISOString(),
      machine: {
        cap: { value: readCap(capPath), path: capPath },
        enrolledProjects: home === undefined
          ? { state: 'not-applicable', cause: 'no home given' }
          : { state: 'read', names: coordinatedHomeProjects(home).map(({ name }) => name) },
      },
      project: {
        oid,
        runtimes: header.runtimes,
        settings: {
          waitForOwner: header.waitForOwner,
          planApproval: header.settings.planApproval === true,
          claudeReviewFallback: header.claudeReviewFallback,
          supplementalReviewer: header.supplementalReviewer,
          greptile: header.greptile,
          herdr: header.herdr,
          deliveryLane: header.deliveryLane,
          docSweep: header.docSweep,
          workflowGuides: header.workflowGuides,
          docsSite: header.docsSite,
          crossFamilyReview: header.crossFamilyReview,
          coordinator: header.coordinator,
          externalReviewUnavailable: header.settings.externalReviewUnavailable ?? null,
        },
        seats,
      },
    },
  };
}
