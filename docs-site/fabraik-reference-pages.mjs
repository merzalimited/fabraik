// The three reference pages' tables, built from the files that define them: the manifest for what ships, the seat files for
// their models, and the runtimes module for the settings keys. Every fact comes through the helpers those files own.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { SEATS, SETTINGS_KEYS, SETTINGS_PATH, leftOutCause, runtimeOf } from '../scripts/lib/runtimes.mjs';
import { parseManifest } from '../scripts/lib/factory-sync.mjs';
import { seatSettingValues } from '../scripts/lib/seat-settings.mjs';

const MANIFEST_PATH = '.agents/factory-manifest.json';
const RUNTIMES_PATH = 'scripts/lib/runtimes.mjs';
const NOT_SET = "Not set (the session's own)";
const EVERY_INSTALL = 'Every install';
const RUNTIME_NAMES = { claude: 'Claude Code', codex: 'Codex' };

// A tree with every runtime and add-on on installs every entry; one setting change leaves out the entries it governs.
// The docs site's local level comes first, so the workflow only it leaves out reads as online-only.
const ALL_ON = { runtimes: ['claude', 'codex'], greptile: true, herdr: true, docSweep: true, docsSite: 'online' };
/** @type {[Partial<typeof ALL_ON>, string][]} */
const CONDITIONS = [
  [{ greptile: false }, 'Only where the Greptile add-on is on'],
  [{ herdr: false }, 'Only where the Herdr add-on is on'],
  [{ docSweep: false }, 'Left out where the documentation sweep is off'],
  [{ docsSite: 'local' }, 'Only where the docs site is online'],
  [{ docsSite: 'off' }, 'Only where the docs site is local or online'],
];

function manifestEntries(manifestText) {
  const refuse = (reason) => {
    throw new Error(`Cannot read ${MANIFEST_PATH}: ${reason}; restore it from main`);
  };
  try {
    return parseManifest(manifestText, MANIFEST_PATH).entries;
  } catch (error) {
    return refuse(/** @type {Error} */ (error).message);
  }
}

function conditionOf(file) {
  const found = CONDITIONS.find(([change]) => leftOutCause({ ...ALL_ON, ...change }, file) !== null);
  return found ? found[1] : null;
}

function seatRows(runtime, files, readFile) {
  const { directory, extension } = SEATS[runtime];
  return files
    .filter((file) => file.startsWith(`${directory}/`) && file.endsWith(extension))
    .map((file) => {
      const values = seatSettingValues(file, readFile(file));
      const row = { path: file, model: values.model ?? NOT_SET };
      if (runtime === 'claude') return { ...row, effort: values.effort ?? NOT_SET, maxTurns: values.maxTurns ?? NOT_SET };
      return { ...row, effort: values.model_reasoning_effort ?? NOT_SET };
    });
}

/** The rows of the three reference tables. `readFile(repositoryPath)` returns a Buffer. Throws naming the damaged file. */
export function referenceTables({ manifestText, readFile }) {
  const entries = manifestEntries(manifestText);
  const files = entries.map((entry) => entry.path);
  return {
    whatShips: entries.map((entry) => ({
      path: entry.path,
      runtime: RUNTIME_NAMES[runtimeOf(entry.path)] ?? EVERY_INSTALL,
      condition: conditionOf(entry.path),
      note: entry.executable ? 'Executable' : entry.region ? 'Shared region only' : null,
    })),
    seatModels: { claude: seatRows('claude', files, readFile), codex: seatRows('codex', files, readFile) },
    settingsKeys: { path: SETTINGS_PATH, keys: [...SETTINGS_KEYS] },
  };
}

const show = (cell) => (cell === null ? 'None' : String(cell));

const tableOf = (firstColumn, head, rows) => ({ firstColumn, head, rows });

// The data each document in docs-site/fabraik-reference/ imports: the defining file and one table per section it shows.
export function referencePages({ whatShips, seatModels, settingsKeys }) {
  const shipped = (runtime) => {
    const section = whatShips.filter((row) => row.runtime === runtime);
    return tableOf('path', ['File', 'Condition', 'Note'], section.map((row) => [row.path, show(row.condition), show(row.note)]));
  };
  return {
    'what-ships': {
      definedIn: MANIFEST_PATH,
      tables: { everyInstall: shipped(EVERY_INSTALL), claude: shipped(RUNTIME_NAMES.claude), codex: shipped(RUNTIME_NAMES.codex) },
    },
    'seat-models': {
      definedIn: MANIFEST_PATH,
      tables: {
        claude: tableOf(
          'path',
          ['Seat file', 'Model', 'Effort', 'Turn limit'],
          seatModels.claude.map((seat) => [seat.path, seat.model, seat.effort, seat.maxTurns].map(show)),
        ),
        codex: tableOf(
          'path',
          ['Seat file', 'Model', 'Effort'],
          seatModels.codex.map((seat) => [seat.path, seat.model, seat.effort].map(show)),
        ),
      },
    },
    'settings-keys': {
      definedIn: RUNTIMES_PATH,
      settingsPath: settingsKeys.path,
      tables: { keys: tableOf('key', ['Key'], settingsKeys.keys.map((key) => [key])) },
    },
  };
}

/** Writes the data imported by the reference documents from the repository above the site folder. */
export function referencePagesPlugin(context) {
  const root = path.join(context.siteDir, '..');
  return {
    name: 'fabraik-reference-pages',
    async loadContent() {
      const manifestText = readFileSync(path.join(root, MANIFEST_PATH), 'utf8');
      const readFile = (file) => readFileSync(path.join(root, file));
      return referencePages(referenceTables({ manifestText, readFile }));
    },
    async contentLoaded({ content, actions: { createData } }) {
      for (const [slug, page] of Object.entries(content)) await createData(`${slug}.json`, page);
    },
  };
}
