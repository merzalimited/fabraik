// herdr-roster.mjs: the Coordinator roster Herdr lists. `listSpaces` reads the spaces, `coordinatorTerminals` the project's
// space and its Coordinator tab's terminals, each read as running or stopped. It loads without coordinator.mjs, so the
// cleanup and the identity callers read the roster without the whole coordinator.

import { posix as posixPath, win32 } from 'node:path';
import { hiddenCause, LAUNCH_PROGRAM, readableTerminal, readRecord } from './board-claim.mjs';
import { sameFolder } from './job-cards.mjs';

/** @typedef {import('./board-claim.mjs').HerdrCommand} HerdrCommand */

export const COORDINATOR_TAB = 'Coordinator';
// The coordinator runtime each Herdr foreground program name runs.
export const COORDINATOR_PROGRAMS = new Map([['claude', 'claude'], ['codex', 'codex'], ['agy', 'antigravity']]);
// The coordinator runtimes reached only at a Herdr status showing they can take a typed line.
export const STATUS_GATED = new Set(['codex', 'antigravity']);
// On macOS Herdr names a native Claude Code process after its versioned binary; it is Claude Code only where Herdr's
// status and the process's own first argument also say so.
const VERSION_NAME = /^\d+\.\d+\.\d+$/;
/** @param {any} record any because the record is Herdr's parsed JSON terminal record. @param {string} [platform] */
export const foregroundProgram = (record, platform = process.platform) => {
  const { name, argv } = record.foreground ?? {};
  return platform === 'darwin' && typeof name === 'string' && VERSION_NAME.test(name) && record.status?.app === 'claude-code'
    && Array.isArray(argv) && typeof argv[0] === 'string' && posixPath.basename(argv[0]) === 'claude' ? 'claude' : name;
};

// The spaces `herdr-app ls` lists, or throws when it fails or lists them in a shape this does not read.
export async function listSpaces(herdrApp) {
  const listing = await herdrApp(['ls']);
  if (listing.code !== 0) throw new Error(`herdr-app ls failed: ${listing.stderr.trim() || `exit ${listing.code}`}`);
  let spaces;
  try {
    spaces = JSON.parse(listing.stdout).spaces;
  } catch {
    throw new Error('herdr-app ls printed no readable space list');
  }
  const named = (value) => typeof value?.id === 'string' && typeof value.name === 'string';
  if (!Array.isArray(spaces) || !spaces.every((entry) => named(entry) && typeof entry.folder === 'string' && (entry.machine === null || typeof entry.machine === 'string')
    && Array.isArray(entry.tabs) && entry.tabs.every(named))) {
    throw new Error('herdr-app ls printed a space list this command does not read');
  }
  return spaces;
}

export const manySpaces = (here, root) => `Herdr spaces ${here.map(({ id }) => id).join(', ')} all have folder ${root}; close all but one.`;
/** @param {any[]} spaces @param {string} root @param {string} [platform] any because each space is Herdr's parsed JSON record. */
export const localProjectSpaces = (spaces, root, platform = process.platform) => spaces.filter(({ folder, machine }) => sameFolder(folder, root, platform) && machine === null);

// A same-process foreground only proves a tab stopped if it is a recognized interactive shell with nothing to run.
export const INTERACTIVE_SHELLS = new Set(['bash', 'dash', 'fish', 'ksh', 'sh', 'zsh']);
// Herdr starts the Coordinator tab as `<shell> -ic '"$@"; exec "$0" -i' <shell> <launch...>`; the launch argv is what follows.
export const herdrLaunchArgv = (argv) => (typeof argv[0] === 'string' && argv[0].startsWith('/') && INTERACTIVE_SHELLS.has(posixPath.basename(argv[0]))
  && argv[1] === '-ic' && argv[2] === '"$@"; exec "$0" -i' && argv[3] === argv[0] ? argv.slice(4) : argv);
export const interactiveShellName = (program, platform = process.platform) => (platform === 'win32' ? win32 : posixPath).basename(program).replace(/^-/, '');
export const isIdleInteractiveShell = (name, argv, platform = process.platform) => {
  const [program, ...options] = argv;
  const shell = interactiveShellName(program, platform);
  return INTERACTIVE_SHELLS.has(shell) && shell === name.replace(/^-/, '')
    && options.every((option) => ['-i', '-l', '-li', '--login'].includes(option));
};
// Herdr's wrapper of a Windows tab's argv; its foreground, not its argv, tells a running coordinator from its `-NoExit` shell.
const isPowerShellWrapper = ([program, noExit, command]) => win32.basename(program).toLowerCase() === 'powershell.exe' && noExit === '-NoExit'
  && command === '-Command';
// The Windows launcher puts the command verb immediately after the coordinator script.
export const isLaunchCommand = (argv, verb = 'launch') => Array.isArray(argv) && typeof argv[1] === 'string' && !argv[1].startsWith('-') && win32.basename(argv[1]).toLowerCase() === 'coordinator.mjs'
  && argv[2] === verb;
// The Coordinator terminal `record` describes, or a throw where it cannot be read as running or stopped. `hidden` marks a live
// one Herdr shows with no foreground (see classifyTerminal): it reads as running, and the caller refuses it before an action.
/** @param {string} address @param {any} record @param {string} [platform] any because the record is Herdr's parsed JSON terminal record. */
export function interpretCoordinatorTerminal(address, record, platform = process.platform) {
  const { activity, ...state } = readableTerminal(record);
  const hidden = activity === 'hidden';
  const foregroundName = record.foreground?.name;
  // A status gated coordinator whose Herdr status names another program has no readable status, as a null one has none.
  const own = COORDINATOR_PROGRAMS.get(foregroundName ?? '');
  if (record.state === 'live' && own && STATUS_GATED.has(own) && typeof record.status?.app === 'string' && record.status.app !== own) state.status = undefined;
  if (record.state === 'live') {
    if (record.pid <= 0 || !record.argv[0] || !record.argv.every((arg) => typeof arg === 'string')) throw new Error();
  }
  if (record.state === 'live' && !hidden) {
    if (record.foreground.pid <= 0 || typeof foregroundName !== 'string' || !foregroundName) throw new Error();
    const [program] = record.argv;
    if (platform === 'win32' && isPowerShellWrapper(record.argv)) {
      // Running is only Node on this project's launch command in the wrapper's foreground; another program the shell started is neither a coordinator nor a stopped tab.
      if (state.running ? foregroundName !== 'node.exe' || !isLaunchCommand(record.foreground.argv) : (foregroundName !== 'powershell.exe' || record.foreground.pid !== record.pid || record.status !== null)) throw new Error();
    } else if (!COORDINATOR_PROGRAMS.has(foregroundName) && program !== LAUNCH_PROGRAM) {
      if (!INTERACTIVE_SHELLS.has(interactiveShellName(program))) throw new Error();
      if (!state.running) {
        // Herdr keeps the launch arguments after its wrapper execs an interactive shell at the same PID.
        const argv = Object.hasOwn(record.foreground, 'argv') ? record.foreground.argv : record.argv;
        if (record.status !== null || !Array.isArray(argv) || !argv[0] || !argv.every((arg) => typeof arg === 'string')) throw new Error();
        if (!isIdleInteractiveShell(foregroundName, argv)) throw new Error();
      }
    }
  }
  const launched = !hidden && platform === 'win32' && state.running && isPowerShellWrapper(record.argv) ? record.foreground.argv[record.foreground.argv.indexOf('--runtime') + 1] : undefined;
  // A live coordinator program runs even as the terminal's own process, as a directly started agy is.
  return { address, state: record.state, foregroundName, program: foregroundProgram(record, platform), pid: record.pid, createdMs: record.created_ms,
    ...(launched && { runtime: launched }), ...state, ...(hidden && { hidden: true }), ...(record.state === 'live' && COORDINATOR_PROGRAMS.has(foregroundName) && { running: true }) };
}

// Coordinator terminal `address` (see interpretCoordinatorTerminal), or a throw naming the cause. A hidden terminal is refused
// by name unless `occupancy`, which is only for a caller that takes no action on a running terminal.
/** @param {HerdrCommand} hc @param {string} address @param {string} [platform] @param {boolean} [occupancy] */
export const readCoordinatorTerminal = async (hc, address, platform = process.platform, occupancy = false) => {
  const result = await readRecord(hc, address, 'tell whether the Coordinator terminal is running',
    (record) => record.address === address
      ? { terminal: interpretCoordinatorTerminal(address, record, platform) }
      : { returnedAddress: record.address });
  if ('returnedAddress' in result) {
    const returned = result.returnedAddress;
    if (typeof returned !== 'string' || !returned) {
      throw new Error(`hc get ${address} returned a record with an unreadable terminal address`);
    }
    throw new Error(`hc get ${address} returned a record for terminal ${JSON.stringify(returned)}`);
  }
  if (result.terminal.hidden && !occupancy) throw new Error(hiddenCause(address));
  return result.terminal;
};

export function coordinatorTabAddresses(tab) {
  if (!Array.isArray(tab.terminals) || !tab.terminals.every((entry) => typeof entry?.terminal === 'string' && entry.terminal.length > 0)) {
    throw new Error(`herdr-app ls lists the ${COORDINATOR_TAB} tab ${tab.id} with terminals this command does not read`);
  }
  const addresses = new Set(tab.terminals.map(({ terminal }) => terminal));
  if (addresses.size !== tab.terminals.length) throw new Error(`herdr-app ls lists duplicate terminals in the ${COORDINATOR_TAB} tab ${tab.id}`);
  return addresses;
}

// The project space, the Coordinator tab of the coordinator's space (undefined where there is none) and the tab's terminals, each
// `{ address, state, running, foregroundName, program, status, pid, createdMs }` as `hc get` reads it, `program` being the Claude Code name a
// version-named macOS process proves, read only by a fresh Claude Code start, or throws, naming the cause, when
// either space is ambiguous, the coordinator's space holds more than one Coordinator tab, a tab or terminal identity is ambiguous,
// or a record cannot prove that the terminal is running or stopped on `platform`. The coordinator's space is the one whose
// folder is `coordinatorRoot`: the project's own unless a home coordinates the project at `root`, whose space still holds its tabs.
// A live terminal Herdr shows with no foreground throws unless `occupancy`, where it reads as running; that is only for a
// caller that takes no action on a running terminal.
/** @param {{ root: string, coordinatorRoot?: string, herdrApp: HerdrCommand, hc: HerdrCommand, platform?: string, occupancy?: boolean }} options */
export async function coordinatorTerminals({ root, coordinatorRoot = root, herdrApp, hc, platform = process.platform, occupancy = false }) {
  const spaces = await listSpaces(herdrApp);
  const soleSpace = (folder) => {
    const here = localProjectSpaces(spaces, folder, platform);
    if (here.length > 1) throw new Error(manySpaces(here, folder));
    return here[0];
  };
  const coordinatorSpace = soleSpace(coordinatorRoot);
  const space = coordinatorRoot === root ? coordinatorSpace : soleSpace(root);
  return { space, ...await coordinatorTabTerminals({ spaces, coordinatorSpace, hc, platform, occupancy }) };
}

// The tab half of `coordinatorTerminals`, with the same `occupancy`.
/** @param {{ spaces: Awaited<ReturnType<typeof listSpaces>>, coordinatorSpace: Awaited<ReturnType<typeof listSpaces>>[number] | undefined, hc: HerdrCommand, platform: string, occupancy?: boolean }} options */
export async function coordinatorTabTerminals({ spaces, coordinatorSpace, hc, platform, occupancy = false }) {
  const tabs = coordinatorSpace?.tabs.filter(({ name }) => name === COORDINATOR_TAB) ?? [];
  if (tabs.length > 1) {
    throw new Error(`herdr-app ls lists ${tabs.length} ${COORDINATOR_TAB} tabs (${tabs.map(({ id }) => id).join(', ')}) in space ${coordinatorSpace.id}; close all but one`);
  }
  const [tab] = tabs;
  if (!tab) return { tab, terminals: [] };
  if (!tab.id || spaces.flatMap(({ tabs }) => tabs).filter(({ id }) => id === tab.id).length !== 1) {
    throw new Error(`herdr-app ls lists an ambiguous ${COORDINATOR_TAB} tab identity in space ${coordinatorSpace.id}`);
  }
  const terminals = [];
  for (const address of coordinatorTabAddresses(tab)) {
    terminals.push(await readCoordinatorTerminal(hc, address, platform, occupancy));
  }
  return { tab, terminals };
}
