#!/usr/bin/env node
// fabraik.mjs - install from this distribution, check/update an installed named release, install the Herdr queue
// panel or standalone docs builder from a named release, set up a Fabraik Home locked to a named release, activate
// another release in a Home, or set up and check this machine's Herdr panel entry and coordinator.
//   init [--target <dir>] [--answers <file>] [--yes]
//   init --home <tag> [--target <dir>]
//   check [--target <dir>] [--from <tag>]
//   update <tag> [--target <dir>] [--from <tag>] [--answers <file>]
//   update [<tag>] [--target <dir>]          in a Home; with no tag, the newest release by publish time
//   docs <tag> [--target <dir>]
//   move-cards --answers <file> [--target <dir>]
//   herdr <tag> [--repository <dir>]...
//   herdr-setup [--target <dir>]
//   herdr-check [--target <dir>]
//   herdr-login --target <dir> --login <login>
// Init validates this copy before reading answers, and fetches only the configured board and, for a fresh install from
// a copy at a release tag, that published release.
// Check is noninteractive and validates canonical release assets before release-relative observations.
// Init: 0 installed, 1 refused, 2 usage/answers, 3 already installed, 4 incomplete.
// Init --home: 0 published, committed or rebuilt, 1 refused without writes to the Home, 2 usage, 3 already set up,
// 4 incomplete. It asks no questions and takes no answers file.
// Update: 0 updated, 1 refused without writes, 2 usage/answers, 3 verified no-op, 4 incomplete.
// Update in a Home: 0 activated, 1 refused with the lock unchanged, 2 usage, 3 already at the target, 4 incomplete or
// the hold undecided, 7 held. It takes no --from or --answers.
// Check: 0 healthy, 1 actionable findings, 2 usage, 4 any category unavailable.
// Docs: 0 installed, 1 refused without writes, 2 usage, 3 verified no-op, 4 incomplete.
// Move-cards: 0 moved, 1 refused without writes, 2 usage/answers, 4 incomplete. Its answers file holds one `board` object.
// Herdr: 0 installed, 1 refused without writes, 2 usage, 4 incomplete.
// Herdr-setup: 0 set up, 1 refused or rolled back, 2 usage, 3 already set up and nothing changed, 4 incomplete.
// Herdr-check: 0 every step done, 1 a step not done, 2 usage, 4 a step unavailable.
// Herdr-login: the Windows logon opener the Run value starts; 0 the coordinator is open, 2 usage, 4 Herdr did not answer, else the
// coordinator's own status.

import { homedir } from 'node:os';
import { createInterface } from 'node:readline/promises';
import { lstatSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { ghExec, isGitHubLogin } from './lib/gh-exec.mjs';
import { runInit } from './lib/init.mjs';
import { runHomeInit } from './lib/home-init.mjs';
import { holdsHomeLock } from './lib/home-update.mjs';
import { runUpdate, validUpdateTags } from './lib/fabraik-update.mjs';
import { runCheck } from './lib/fabraik-check.mjs';
import { runDocs } from './lib/fabraik-docs.mjs';
import { runMove } from './lib/fabraik-move.mjs';
import { runHerdr } from './lib/fabraik-herdr.mjs';
import { askAtTerminal, confirmAtTerminal, parseAnswers, validateBoard } from './lib/init-answers.mjs';
import { installedTools } from './lib/init-paths.mjs';
import { SETTINGS_PATH, checkContained, isRecord, kindOf, readSettingsHeader, refusal } from './lib/runtimes.mjs';
import { MANIFEST_PATH, readManifest } from './lib/factory-sync.mjs';
import { CANONICAL, quote, requireReleaseRepository, validReleaseTag } from './lib/fabraik-release.mjs';

const distribution = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const USAGE = 'usage: node scripts/fabraik.mjs init [--target <dir>] [--answers <file>] [--yes] | init --home <tag> [--target <dir>] | check [--target <dir>] [--from <tag>] | update <tag> [--target <dir>] [--from <tag>] [--answers <file>] | update [<tag>] [--target <dir>] (in a Home) | docs <tag> [--target <dir>] | move-cards --answers <file> [--target <dir>] | herdr <tag> [--repository <dir>]... | herdr-setup [--target <dir>] | herdr-check [--target <dir>] | herdr-login --target <dir> --login <login>';

function report(line) {
  if (line.startsWith('usage:')) console.error(line);
  else console.log(line);
}

/** @typedef {{ command: string, tag?: string, target?: string, answers?: string, from?: string, home?: string, repository?: string[], login?: string, yes?: boolean }} Arguments */

/** @param {string[]} argv @returns {Arguments | undefined} */
function readArguments(argv) {
  try {
    /** @type {import('node:util').ParseArgsOptionsConfig} */
    const options = { target: { type: 'string' }, answers: { type: 'string' }, from: { type: 'string' }, home: { type: 'string' }, repository: { type: 'string', multiple: true }, login: { type: 'string' }, yes: { type: 'boolean' } };
    const { values: parsed, positionals, tokens = [] } = parseArgs({ args: argv, options, allowPositionals: true, tokens: true });
    const values = /** @type {Omit<Arguments, 'command' | 'tag'>} */ (parsed);
    const [command, tag] = positionals;
    const named = tokens.flatMap((token) => token.kind === 'option' && token.name !== 'repository' ? [token.name] : []);
    // The tag is optional to update only in a Home, which releaseCommand decides once the target is known.
    if (!(command === 'update' ? [1, 2] : [['docs', 'herdr'].includes(command) ? 2 : 1]).includes(positionals.length) || !['init', 'check', 'update', 'docs', 'move-cards', 'herdr', 'herdr-setup', 'herdr-check', 'herdr-login'].includes(command) || new Set(named).size !== named.length || Object.values(values).flat().some((value) => value === '' || String(value).startsWith('--'))) return undefined;
    if (command === 'herdr' ? values.target !== undefined || values.from !== undefined || values.answers !== undefined : values.repository !== undefined) return undefined;
    if (['docs', 'herdr-setup', 'herdr-check', 'herdr-login'].includes(command) && (values.from !== undefined || values.answers !== undefined)) return undefined;
    if (command === 'herdr-login' ? values.target === undefined || !isGitHubLogin(values.login) : values.login !== undefined) return undefined;
    if (command === 'init' && values.from !== undefined) return undefined;
    if (command !== 'init' && values.yes !== undefined) return undefined;
    if (values.home !== undefined && (command !== 'init' || values.answers !== undefined || values.yes !== undefined || !validReleaseTag(values.home))) return undefined;
    if (command === 'check' && values.answers !== undefined) return undefined;
    if (command === 'move-cards' && (values.answers === undefined || values.from !== undefined)) return undefined;
    return { ...values, command, tag };
  } catch {
    return undefined;
  }
}

/** @param {string} path */
function readAnswersText(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    throw new Error(`The answers file ${path} could not be read (${/** @type {NodeJS.ErrnoException} */ (error).code}). Nothing was written.`);
  }
}

// The tools an init answers file is judged by: this machine's PATH, with the runtimes a held settings file names, and
// whether it names Antigravity as reviewer or coordinator, in place of what the PATH shows, so a file that leaves them out
// is judged by what governs. `settingsBytes` are the ones runInit read once: none (undefined), a path that is no regular
// file (null) or bytes that do not parse leave the PATH to judge, and init refuses that file itself.
/** @param {Buffer | null | undefined} settingsBytes */
function answersTools(settingsBytes) {
  const tools = installedTools(process.env);
  if (!settingsBytes) return tools;
  try {
    const { runtimes, supplementalReviewer, coordinator } = readSettingsHeader(settingsBytes.toString('utf8'), SETTINGS_PATH);
    return { ...tools, claude: runtimes.includes('claude'), codex: runtimes.includes('codex'), gemini: supplementalReviewer?.runtime === 'antigravity' || coordinator.runtime === 'antigravity' };
  } catch {
    return tools;
  }
}

/** @param {Buffer | null | undefined} settingsBytes */
function readAnswersFile(path, settingsBytes) {
  return parseAnswers(readAnswersText(path), path, answersTools(settingsBytes));
}

// The board a move-cards run is answered with: a file of one `board` object that names no tracker, because the command
// moves cards onto GitHub and the tracker is what it switches.
function readMoveBoard(path) {
  const text = readAnswersText(path);
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error(`${path}: is not valid JSON`);
  }
  if (!isRecord(raw)) throw refusal(path, 'file', 'must hold one JSON object', raw);
  for (const key of Object.keys(raw)) {
    if (key !== 'board') throw refusal(path, 'file', 'holds a key besides board', key);
  }
  if (isRecord(raw.board) && raw.board.tracker !== undefined) throw refusal(path, 'board.tracker', 'is refused, because move-cards moves onto GitHub and sets the tracker itself', raw.board.tracker);
  return validateBoard(raw.board, path);
}

/** @param {string[]} missing */
async function readUpdateAnswers(missing) {
  const { answers: file } = /** @type {Arguments} */ (options);
  if (file !== undefined) return JSON.parse(readFileSync(file, 'utf8'));
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  const questions = {
    runtimes: 'Which runtimes should this repository use? Enter ["claude"], ["codex"] or ["claude","codex"]: ',
    greptile: 'Enable the Greptile add-on? Enter true or false: ',
    docSweep: 'Enable the documentation sweep? Enter true or false: ',
    planApproval: 'Require owner approval before building a plan? Enter true or false: ',
  };
  try {
    /** @type {Record<string, unknown>} */
    const answers = {};
    for (const key of missing) answers[key] = JSON.parse(await terminal.question(questions[key]));
    return answers;
  } finally { terminal.close(); }
}

function distributionRepository() {
  checkContained(distribution, MANIFEST_PATH);
  const stat = lstatSync(resolve(distribution, MANIFEST_PATH), { throwIfNoEntry: false });
  if (!stat) return CANONICAL;
  if (!stat.isFile()) throw new Error(`${MANIFEST_PATH} is not a regular file (${kindOf(stat)})`);
  const { canonical } = readManifest(distribution);
  requireReleaseRepository(canonical);
  return canonical;
}

/** @param {Arguments} options */
async function releaseCommand(options) {
  const { command, tag } = options;
  const target = options.target ?? process.cwd();
  const home = command === 'update' && holdsHomeLock(target);
  if (command === 'update' && (home ? options.from !== undefined || options.answers !== undefined : tag === undefined)) {
    console.error(USAGE);
    return 2;
  }
  let canonical;
  // The commands own their usage responses. Read the distribution only for valid tags, and never for a Home, whose
  // lock names its canonical repository.
  if (!home && (command === 'update' ? validUpdateTags(tag, options.from) : validReleaseTag(tag))) {
    try {
      canonical = distributionRepository();
    } catch (error) {
      report(`${command}: refused (${quote(/** @type {Error} */ (error).message)}); nothing was written. Restore the distribution's ${MANIFEST_PATH} and retry.`);
      return 1;
    }
  }
  const release = { canonical, tag, exec: ghExec, log: report };
  if (command === 'herdr') return runHerdr({ ...release, repositories: options.repository ?? [], env: process.env });
  if (command === 'docs') return runDocs({ ...release, target });
  return runUpdate({ ...release, target, source: distribution, from: options.from, readAnswers: options.answers !== undefined || process.stdin.isTTY ? readUpdateAnswers : undefined, env: process.env, platform: process.platform, home: homedir() });
}

const options = readArguments(process.argv.slice(2));
if (!options || (options.command === 'init' && options.home === undefined && options.answers === undefined && !process.stdin.isTTY)) {
  console.error(USAGE);
  process.exitCode = 2;
} else if (options.command === 'move-cards') {
  let board;
  try {
    board = readMoveBoard(options.answers);
  } catch (error) {
    report(/** @type {Error} */ (error).message);
  }
  process.exitCode = board === undefined ? 2 : runMove({ target: options.target ?? process.cwd(), board, exec: ghExec, log: report });
} else if (['update', 'docs', 'herdr'].includes(options.command)) {
  process.exitCode = await releaseCommand(options);
} else if (options.command === 'herdr-setup') {
  // Loaded lazily: the other commands run from a distribution without `.agents/`, which queue.mjs imports.
  const { runHerdrSetup } = await import('./lib/fabraik-herdr-setup.mjs');
  process.exitCode = await runHerdrSetup({ target: options.target ?? process.cwd(), env: process.env, exec: ghExec, log: report });
} else if (options.command === 'herdr-check') {
  const { runHerdrCheck } = await import('./lib/fabraik-herdr-setup.mjs');
  process.exitCode = await runHerdrCheck({ target: options.target ?? process.cwd(), env: process.env, log: report });
} else if (options.command === 'herdr-login') {
  const { runHerdrLogin } = await import('./lib/fabraik-herdr-setup.mjs');
  process.exitCode = await runHerdrLogin({ target: /** @type {string} */ (options.target), login: /** @type {string} */ (options.login), env: process.env, log: report });
} else if (options.command === 'init' && options.home !== undefined) {
  let canonical;
  try {
    canonical = distributionRepository();
  } catch (error) {
    report(`init --home: refused (${quote(/** @type {Error} */ (error).message)}); nothing was written. Restore the distribution's ${MANIFEST_PATH} and retry.`);
  }
  process.exitCode = canonical === undefined ? 1 : await runHomeInit({ target: options.target ?? process.cwd(), tag: options.home, canonical, exec: ghExec, log: report, env: process.env, platform: process.platform, home: homedir() });
} else if (options.command === 'check') {
  process.exitCode = await runCheck({ target: options.target ?? process.cwd(), from: options.from, exec: ghExec, log: report, env: process.env, platform: process.platform, home: homedir() });
} else {
  const { answers } = options;
  const target = options.target ?? process.cwd();
  process.exitCode = await runInit({
    source: distribution,
    target,
    readAnswers: answers === undefined ? () => askAtTerminal({ input: process.stdin, output: process.stdout }, target) : async (settingsBytes) => readAnswersFile(answers, settingsBytes),
    exec: ghExec,
    log: console.log,
    env: process.env,
    yes: options.yes === true,
    ask: process.stdin.isTTY ? confirmAtTerminal({ input: process.stdin, output: process.stdout }) : undefined,
  });
}
