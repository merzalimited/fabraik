// init.mjs — what `fabraik init` reads before it installs the workflow into a customer repository, and the writes it
// plans from what it read, and the order it does all of it in.
//
// proveSource(source): the manifest of the copy being installed from, once every file it lists holds the bytes it
// records. A copy that differs from its own manifest installs nothing.
// readConfiguredBoard(target, board): the board a target is already configured for, or undefined where it holds no
// board configuration. The file is read as text and never imported or run: a file of the target is the customer's, and
// no code of the target runs here. For a non-GitHub tracker, only the exact text this command
// writes for it is recognised.
// preflight({ source, manifest, target, answers, env, read }): { refusals, state }. `read(path)` returns the bytes of a file
// of the copy being installed from; it defaults to reading `source` on disk. It reads and never writes, loads no file
// of the target as code and invokes none of its hooks (git reads the target's own configuration, as any git command
// does), and collects every refusal, so one run shows them all; the one exception is a path the ignore rules of the
// target hide, a document the answers link included, which is judged only where nothing else refused. `state` carries
// `answers`, the answers with every settings value a held settings file gives taken from it; `settingsBytes`, that
// file's bytes as the one read every judgement of it and the summary use, or undefined where none is held; `manualBytes`, the size of the manual the install would leave; `configuredBoard`, what readConfiguredBoard returned;
// `sharedWrites`, the manifest entries of the shared files the target lacks, which renderInstall writes without
// judging the target again; `hooksPath`, the hooks path in effect, or undefined where none is; and
// `directDocsGateHeld` and `directDocsHelperHeld`, whether each customer path held a regular file; `manifestHeld`, whether
// the preflight found the installed manifest, which decides whether the install writes its own and whether the run
// records a release; `manifestBytes`, the bytes of the manifest it judged, which are the receipt the install leaves; and
// `codexConfig`, the file as `capture` (activation.mjs) read it, its rendered data and normalization flag for
// a selected Codex runtime.
// That config is decoded and parsed using the distribution parser before any external mutation.
// renderInstall({ source, manifest, target, answers, board, state, release, read }): { writes, kept }, for a target the
// preflight accepted. `writes` are { path, data } in the order to write them, a shared file also carrying the `mode`
// its manifest entry gives it, the customer gate carrying executable mode 0755, a file merged with what the target holds
// carrying `prior`, the file as `capture` read it for the merge, and a manifest written where none is
// recording `release`, the proven release metadata, where one is given. Existing customer files are preserved except
// the manual's shared section, package.json and ignore additions, and the owner Codex configuration merge.
// If a retained helper changed or disappeared since preflight, renderInstall throws an incomplete-install error
// before planning the default gate. Only a regular file counts as
// existing: a write is still planned where something else stands, which can only have appeared since the preflight,
// and that write fails in applyInstall. `kept` holds one line for each existing file or
// package.json key that differs from what this command writes, and an existing gate when the default is declined.
// applyInstall({ target, manifest, writes, state, env }): puts `writes` live through `activate` (activation.mjs), which
// stages and checks them first, turns the hooks on where no hooks path is in effect, records the modes of shared files
// and the customer gate written, and requires the installed manifest check to find nothing. It resolves to undefined,
// or to the problem left once everything was installed and verified. Anything else rejects with an error whose
// `restored` says whether the target was put back as it stood; where it is false, the message names what was left.
// modeAdvice(paths): the one refusal for executable files whose mode a checkout that takes no mode from the disk has
// not recorded yet.
// runInit({ source, target, readAnswers, exec, log, env, yes, ask }): the exit code, and the one place the order of work is
// written: the target and the copy are judged, `readAnswers` is awaited, with the settings bytes read once (`undefined` where none, `null` where no regular file), for the validated answers, the preflight runs and must have read the same bytes,
// for a copy at a release tag that release is proven, the settings the install records are logged and confirmed (`yes`
// is the confirmation of a run with no terminal, `ask(question)` puts the question to a terminal, and a run with neither
// is refused with nothing written; a no exits 1 and an `ask` that rejects exits 2), the board is verified or created (other trackers have no
// GitHub Project), and only then is anything written: the reads the next steps need are made first, so a failed one
// writes nothing. A copy at one release tag must load as that published release
// with the same manifest entries, on a rerun as on a fresh install, and the commit its tag names must be the one the release
// attests. Every file installed from it is then read from that commit, with replacement objects disabled, never from the
// work tree. A fresh install's manifest records that release; a copy at several refuses; a copy at
// none, or not the top folder of its own git work tree, records none and says so. Every line for the customer goes to
// `log` and every GitHub call through `exec`. 0 is an install, 1 a refusal with nothing written or every written file
// put back, 2 answers that could not be read, 3 a target already installed, with nothing written, and 4 an incomplete
// run: a board whose creation failed or was not confirmed, an install that could not put back everything it changed, an
// install verified with a problem left after it, or any failure after this run created a board, which then ends on a
// line giving the project number to run again with. An install ends on the numbered steps left to the customer, which
// follow what was kept and list the starter pages the target still holds blank (the ones `fabraik check` reports, a
// kept page included); a failure to list them after the install is verified says so and exits 4.
//
// A refusal is a sentence saying what to change; proveSource and readConfiguredBoard throw theirs. preflight and
// applyInstall make their git calls with the `env` they are handed (default process.env). runInit hands them, and
// uses itself, the environment it was handed without the repository-scoped variables git lists (GIT_DIR,
// GIT_INDEX_FILE and the rest), so a variable its caller exported never points a call at another repository; it is
// the rule gitEnvironment (factory-sync.mjs) applies to process.env.

import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { activate, capture, indexRows } from './activation.mjs';
import { MANIFEST_PATH, entryState, honoursFileModes, parseManifest, readManifest, regionText, verifyManifest } from './factory-sync.mjs';
import {
  FORMAT_DOCUMENTS, FORMAT_PAGES, manualTail, noInterfacePage, pointerPage, starterCodingStandards, starterDesignSystem,
  starterGlossary, starterIndex, starterPages, starterProfile, starterTestingStrategy, starterTracker, STARTER_MARKER,
} from './init-documents.mjs';
import { createBoard, verifyBoard } from './init-board.mjs';
import { loadRelease, quote, requireReleaseRepository, validReleaseTag } from './fabraik-release.mjs';
import { localReadEnv, requireNoFetch, unbornHead } from './home-release.mjs';
import { KIND_LABELS, ROUTING_FIELD, ROUTING_OPTIONS } from './board-config.mjs';
import { askChoice, DIRECT_DOCS_DISCLOSURE, YES_NO } from './init-answers.mjs';
import { sameWindowsDirectory } from './init-paths.mjs';
import { insertSharedRegion, manualTailProblem } from './init-manual.mjs';
import { MANUAL_LIMIT, profileShapeProblem } from './repository-shape.mjs';
import {
  ATTRIBUTES_LINE, BROWSER_RULES, CODEX_CONFIG_NORMALIZATION_NOTICE, CODEX_CONFIG_PATH, STARTER_WORKFLOW, boardConfigParts, mergeCodexCompaction, mergeIgnore,
  mergePackage, starterBoardConfig, starterBrowserRule, starterDirectDocsGate, starterIgnore, starterPackage, starterSettings,
} from './init-project-files.mjs';
import { featureSummary, settingsSummary } from './init-features.mjs';
import { SETTINGS_PATH, checkContained, coordinatorRuntimesOf, isRecord, kindOf, leftOutCause, readSettingsHeader, treeSettings } from './runtimes.mjs';
import { parseSettings } from './seat-settings.mjs';

/** @typedef {Error & { identityTemp?: string, declined?: boolean, incomplete?: boolean, restored?: boolean, refused?: boolean }} InstallError */

const MANUAL = 'AGENTS.md';
const CLAUDE_FILE = 'CLAUDE.md';
const PROFILE_PATH = '.agents/REPOSITORY.md';
const GLOSSARY_PATH = 'GLOSSARY.md';
const INDEX_PATH = 'docs/README.md';
const TRACKER_PATH = 'docs/ISSUE-TRACKER.md';
const BOARD_CONFIG_PATH = 'scripts/lib/board-config.mjs';
const PACKAGE_PATH = 'package.json';
const WORKFLOW_PATH = '.github/workflows/tests.yml';
// home-release.mjs imports fabraik-release.mjs, which imports this module: only its functions are imported here, used at call time, never its constants.
const LOCK_PATH = '.agents/fabraik-lock.json';
const IGNORE_PATH = '.gitignore';
const ATTRIBUTES_PATH = '.gitattributes';
const DIRECT_DOCS_GATE = 'scripts/gates/pre-push-main';
const DIRECT_DOCS_HELPER = 'scripts/lib/docs-route.mjs';
const DIRECT_DOCS_SOURCE = 'scripts/lib/init-docs-route.mjs';
const CUSTOMER_GATE_ENTRY = { path: DIRECT_DOCS_GATE, executable: true };
const BROWSER_RULE_PATH = '.codex/rules/playwright.rules';
export const CARRIED_PATHS = ['scripts/doc-lint.mjs', 'scripts/lib/doc-lint.mjs', 'scripts/lib/doc-lint.test.mjs', 'scripts/lib/lint-config.mjs'];

// The three documents an answer may link instead of taking the starter; `path` is where the workflow reads each.
const STANDARDS = [
  { key: 'codingStandards', path: 'docs/CODING-STANDARDS.md', title: 'Coding standards', starter: starterCodingStandards },
  { key: 'testingStrategy', path: 'docs/TESTING-STRATEGY.md', title: 'Testing strategy', starter: starterTestingStrategy },
  { key: 'designSystem', path: 'docs/DESIGN-SYSTEM.md', title: 'Design system', starter: starterDesignSystem },
];
const DESIGN_SYSTEM_PATH = STANDARDS[2].path;
const STARTER = 'starter';

// Customer copies of Fabraik's own two manuals: a repair to either manual is judged for its template in the same job.
const SWEEP_TEMPLATES = [{ path: 'docs/DOC-SWEEP.md', template: 'scripts/lib/init-doc-sweep.md' }, { path: 'docs/SWEEP-TRIAGE.md', template: 'scripts/lib/init-sweep-triage.md' }];
// The documents written only where the answers turn the documentation sweep on.
const SWEEP_DOCUMENTS = [...SWEEP_TEMPLATES.map(({ path }) => path), ...FORMAT_PAGES];

export const CUSTOMER_PATHS = [
  PROFILE_PATH, GLOSSARY_PATH, INDEX_PATH, ...STANDARDS.map((document) => document.path), TRACKER_PATH, BOARD_CONFIG_PATH, PACKAGE_PATH,
  WORKFLOW_PATH, IGNORE_PATH, ATTRIBUTES_PATH, BROWSER_RULE_PATH, CODEX_CONFIG_PATH, DIRECT_DOCS_GATE, DIRECT_DOCS_HELPER, ...SWEEP_DOCUMENTS,
];

const PROJECT_NUMBER = /^[1-9]\d*$/;
const OWNER_KINDS = { user: 'a personal account', organization: 'an organisation' };
const CODE_FILE = /\.(?:js|mjs|cjs|jsx|ts|mts|cts|tsx)$/;
const HOOKS_KEY = 'core.hooksPath';
const HOOKS_PATH = '.githooks';

// Only the bytes are held to the manifest. Whether a file is executable is the manifest entry's to say, never the
// disk's, so a copy on a file system that keeps no modes still proves.
export function proveSource(source) {
  const manifest = readManifest(source);
  const differing = manifest.entries.flatMap((entry) => {
    const { value, problem } = entryState(source, entry, null);
    return value === entry.sha256 ? [] : [`${entry.path} (${problem ?? 'changed'})`];
  });
  if (differing.length > 0) {
    throw new Error(`This copy of the workflow differs from its own manifest, ${MANIFEST_PATH}, so nothing was installed from it: ${differing.join(', ')}. Take a fresh copy and run again.`);
  }
  return manifest;
}

export function readConfiguredBoard(target, board) {
  const { owner, ownerType, repository } = board;
  const full = join(target, BOARD_CONFIG_PATH);
  if (!existsSync(full)) return undefined;
  const text = readFileSync(full, 'utf8');
  if (board.tracker !== undefined) {
    if (text !== starterBoardConfig(board)) {
      const tracker = board.tracker === 'linear' ? `the linear tracker for the team ${board.team}` : board.tracker === 'jira' ? `the Jira tracker for project ${board.jira.project} at ${board.jira.site}` : board.tracker === 'azure' ? `the Azure tracker for project ${board.azure.project} in ${board.azure.organization}` : 'the markdown tracker';
      throw new Error(`${BOARD_CONFIG_PATH}: the repository already holds a board configuration this command did not write for ${owner}/${repository} as ${OWNER_KINDS[ownerType]} on ${tracker}. Nothing was run and nothing was written. Move the file aside and run again.`);
    }
    return { ...board };
  }
  const { before, after } = boardConfigParts({ owner, ownerType, repository });
  const digits = text.startsWith(before) && text.endsWith(after) ? text.slice(before.length, text.length - after.length) : '';
  const project = Number(digits);
  if (PROJECT_NUMBER.test(digits) && Number.isSafeInteger(project)) return { owner, ownerType, repository, project };
  try {
    const projectLine = text.startsWith(before) ? text.slice(before.length).split('\n')[0] : '';
    const configuredDigits = projectLine.endsWith(';') ? projectLine.slice(0, -1) : '';
    const configuredProject = Number(configuredDigits);
    if (!PROJECT_NUMBER.test(configuredDigits) || !Number.isSafeInteger(configuredProject)) {
      throw new Error('the file does not match the supported generated header, identity and project-number format');
    }
    const exports = { routingField: 'ROUTING_FIELD', routingOptions: 'ROUTING_OPTIONS', parkedLane: 'PARKED_LANE', kindLabels: 'KIND_LABELS' };
    const lines = text.split('\n');
    const configuration = Object.fromEntries(Object.entries(exports).map(([key, name]) => {
      const prefix = `export const ${name} = `;
      const matches = lines.filter((line) => line.startsWith(prefix));
      if (matches.length !== 1 || !matches[0].endsWith(';')) throw new Error(`expected one complete ${name} export line`);
      return [key, JSON.parse(matches[0].slice(prefix.length, -1))];
    }));
    const { routingField, routingOptions, parkedLane, kindLabels } = configuration;
    if (!(routingField === null && isDeepStrictEqual(routingOptions, []))
      && !(routingField === ROUTING_FIELD && isDeepStrictEqual(routingOptions, ROUTING_OPTIONS))) {
      throw new Error('ROUTING_FIELD and ROUTING_OPTIONS must be the canonical pair or null and []');
    }
    const exactKeys = (value, keys) => isRecord(value) && isDeepStrictEqual(Object.keys(value).sort(), [...keys].sort());
    // eslint-disable-next-line no-control-regex -- Profile names must reject control characters before rendering literal slots.
    const name = (value) => typeof value === 'string' && value !== '' && value.trim() === value && !/[\x00-\x1f\x7f-\x9f"\\]/.test(value);
    if (parkedLane !== null && (!exactKeys(parkedLane, ['field', 'option']) || !Object.values(parkedLane).every(name)
      || parkedLane.field === 'Status' || parkedLane.field === routingField)) {
      throw new Error('PARKED_LANE must be null or a valid field/option pair distinct from Status and routing');
    }
    if (!exactKeys(kindLabels, Object.keys(KIND_LABELS)) || !Object.values(kindLabels).every(name)
      || new Set(Object.values(kindLabels)).size !== Object.keys(KIND_LABELS).length) {
      throw new Error('KIND_LABELS must map exactly the supported kind keys to unique valid label names');
    }
    if (text !== starterBoardConfig({ ...board, project: configuredProject }, configuration)) {
      throw new Error('the bytes differ from the supported generated format');
    }
    return { owner, ownerType, repository, project: configuredProject, configuration };
  } catch (cause) {
    throw new Error(`${BOARD_CONFIG_PATH}: the repository already holds a board configuration this command did not write for ${owner}/${repository} as ${OWNER_KINDS[ownerType]}: ${/** @type {Error} */ (cause).message}. Nothing was run and nothing was written. Use the supported generated format with the correct identity and configuration, or use this alternative: Move the file aside and run again naming its project number.`, { cause });
  }
}

export function modeAdvice(paths) {
  return `These files hold the bytes of this install and are not recorded as executable: ${paths.join(', ')}. This checkout takes no file mode from the disk (core.fileMode is false). Record their mode, which stages them and changes no byte of them, then run again: git update-index --add --chmod=+x -- ${paths.map((path) => `"${path}"`).join(' ')}`;
}

const sharedEntries = (manifest) => manifest.entries.filter((entry) => !('region' in entry));

const diskReader = (source) => (path) => readFileSync(join(source, path));

// Only a regular file counts as held. The preflight refuses anything else at a path this command keeps or writes, so
// something else found there later appeared after it: its write is planned, and fails when it is made. A parent that
// is no longer a folder throws, so nothing is read through a link out of the target.
const holdsFile = (root, path) => {
  checkContained(root, path);
  return lstatSync(join(root, path), { throwIfNoEntry: false })?.isFile() === true;
};

const textAt = (root, path) => (holdsFile(root, path) ? readFileSync(join(root, path), 'utf8') : undefined);

const sourcePackage = (read) => JSON.parse(read(PACKAGE_PATH).toString('utf8'));

const writesBrowserRule = (answers) => answers.webInterface && answers.runtimes.includes('codex');

// What this command writes at the fixed path of a standards document: nothing where the answer is that path itself,
// since the document already sits where the workflow reads it. No design system answer means no user interface.
function documentText({ key, path, title, starter }, answers) {
  const answer = answers[key];
  if (answer === undefined) return noInterfacePage();
  if (answer === STARTER) return starter();
  return answer === path ? undefined : pointerPage(title, path, answer);
}

const sharedSection = (read) => regionText(read(MANUAL).toString('utf8'), MANUAL);

// The manual the install would leave, with the file the target holds now, returned as `prior`: the one read the manual
// is merged from, so a write is held against the file it was built from.
function plannedManual(read, target, answers) {
  const prior = capture(target, MANUAL);
  return { ...insertSharedRegion(prior?.data.toString('utf8'), sharedSection(read), manualTail(answers), answers.board.repository), prior };
}

// The paths the answers name as documents the target already holds.
const linkedDocuments = (answers) => STANDARDS.map(({ key }) => answers[key]).filter((answer) => answer !== undefined && answer !== STARTER);

// Steps 1 and 2: the paths nothing later may read or plan a write at. A parent folder that is a link would take a
// write away from its path, possibly outside the repository; verifyManifest reports a shared file beneath one as
// missing, which would plan that write. A link standing at the path itself would do the same to a file written
// there, and verifyManifest refuses one at a shared path. A sweep-off install judges nothing at the sweep documents;
// a Claude-only install does not inspect the owner Codex config.
function blockedPaths(target, manifest, answers, refusals) {
  const blocked = new Set();
  const customerPaths = CUSTOMER_PATHS.filter((path) =>
    (answers.docSweep || !SWEEP_DOCUMENTS.includes(path)) && (path !== CODEX_CONFIG_PATH || answers.runtimes.includes('codex')));
  const writable = [...sharedEntries(manifest).map((entry) => entry.path), MANUAL, MANIFEST_PATH, SETTINGS_PATH, ...CARRIED_PATHS, ...customerPaths];
  for (const path of new Set([...writable, ...linkedDocuments(answers)])) {
    try {
      checkContained(target, path);
    } catch {
      blocked.add(path);
      const advice = path === CODEX_CONFIG_PATH ? 'Replace the linked or non-directory parent with a real folder' : 'Put a real folder there';
      refusals.push(`${path}: a parent folder of this path is a link or a file, so nothing is read or written there. ${advice} and run again.`);
    }
  }
  for (const path of [MANUAL, MANIFEST_PATH, SETTINGS_PATH, ...customerPaths]) {
    const stat = blocked.has(path) ? undefined : lstatSync(join(target, path), { throwIfNoEntry: false });
    if (stat && !stat.isFile()) {
      blocked.add(path);
      const advice = path === CODEX_CONFIG_PATH ? 'Replace it with a regular file' : 'Move it aside';
      refusals.push(`${path}: this command keeps or writes a regular file at this path, and it holds ${kindOf(stat)}. ${advice} and run again.`);
    }
  }
  return blocked;
}

// Step 3. Returns whether the target holds a manifest at all, the bytes it judged, and the seat defaults a manifest it can
// read records.
function judgeManifest(target, manifest, blocked, refusals) {
  if (blocked.has(MANIFEST_PATH) || !existsSync(join(target, MANIFEST_PATH))) return { installed: false };
  let held;
  let bytes;
  try {
    bytes = readFileSync(join(target, MANIFEST_PATH));
    held = parseManifest(bytes.toString('utf8'), MANIFEST_PATH);
    if (!isDeepStrictEqual([held.canonical, held.entries], [manifest.canonical, manifest.entries])) {
      refusals.push(`${MANIFEST_PATH}: the repository already holds a manifest, and it differs from the one this copy installs. It was left as it is. Updating an install is not what this command does: a repository that already carries the workflow is brought up to date with \`fabraik update\`, as docs/INSTALL.md says.`);
    }
  } catch (error) {
    refusals.push(`${MANIFEST_PATH}: the repository already holds a manifest this command cannot read (${/** @type {Error} */ (error).message}). It was left as it is. Move it aside and run again.`);
  }
  return { installed: true, bytes, seatDefaults: held?.seatDefaults };
}

// Step 4. An existing settings file is the record and is never rewritten, so it must agree with the answers that govern
// installation, on the settings keys the answers give: a key they leave out takes the file's own value (`settledAnswers`),
// and a value the answers give is judged against what governs with it. `text` is the file as preflight read it, undefined
// where none is held, and `unread` the error where it could not be read.
// Returns whether the target holds a settings file that can be read.
function judgeSettings(text, unread, answers, installed, blocked, refusals) {
  if (blocked.has(SETTINGS_PATH)) return false;
  try {
    if (unread !== undefined) throw unread;
    if (text === undefined) return false;
    const { seats } = parseSettings(text, SETTINGS_PATH);
    const { settings, runtimes, greptile, herdr, docSweep, docsSite, crossFamilyReview, waitForOwner, coordinator, supplementalReviewer } = readSettingsHeader(text, SETTINGS_PATH);
    const way = 'An existing settings file is the record and is never rewritten: change it or the answer and run again.';
    const gives = (key) => answers.given.includes(key);
    const differs = (key, held, given, shown) => {
      refusals.push(`${SETTINGS_PATH}: it holds ${key} ${shown ?? JSON.stringify(held)}, and the answers give ${JSON.stringify(given)}. ${way}`);
    };
    if (seats.size > 0 && !installed) {
      refusals.push(`${SETTINGS_PATH}: it names seat settings while the repository holds no manifest, so they are settings for seats that are not installed. Take them out and run again; they can be named once the workflow is installed.`);
    }
    if (gives('runtimes') && !isDeepStrictEqual([...runtimes], [...answers.runtimes])) {
      refusals.push(`${SETTINGS_PATH}: it names the runtimes ${runtimes.join(' and ')}, and the answers name ${answers.runtimes.join(' and ')}. ${way}`);
    }
    if (gives('greptile') && greptile !== answers.greptile) {
      refusals.push(`${SETTINGS_PATH}: it turns the Greptile add-on ${greptile ? 'on' : 'off'}, and the answers turn it ${answers.greptile ? 'on' : 'off'}. ${way}`);
    }
    if (gives('herdr') && herdr !== answers.herdr) {
      refusals.push(`${SETTINGS_PATH}: it turns the Herdr add-on ${herdr ? 'on' : 'off'}, and the answers turn it ${answers.herdr ? 'on' : 'off'}. ${way}`);
    }
    const given = answers.crossFamilyReview === true;
    if (gives('crossFamilyReview') && crossFamilyReview !== given) {
      refusals.push(`${SETTINGS_PATH}: it ${crossFamilyReview ? 'records' : 'does not record'} the authorization of cross-family review, and the answers ${given ? 'give' : 'do not give'} it. ${way}`);
    }
    // A tracker other than GitHub runs no sweep, so answers that put the cards there turn it off whether or not they give it.
    if ((gives('docSweep') || answers.board.tracker !== undefined) && docSweep !== answers.docSweep) {
      refusals.push(`${SETTINGS_PATH}: it turns the documentation sweep ${docSweep ? 'on' : 'off'}, and the answers turn it ${answers.docSweep ? 'on' : 'off'}. ${way}`);
    }
    if (gives('docsSite') && docsSite !== answers.docsSite) {
      refusals.push(`${SETTINGS_PATH}: it turns the docs site ${docsSite}, and the answers turn it ${answers.docsSite}. ${way}`);
    }
    // Whether the settings would name the Antigravity reviewer: only with both runtimes and cross-family review, each the
    // answers' where they give it and the file's where they leave it out.
    const holdsReviewer = supplementalReviewer?.runtime === 'antigravity';
    const effectiveRuntimes = gives('runtimes') ? answers.runtimes : runtimes;
    const effectiveCross = gives('crossFamilyReview') ? given : crossFamilyReview;
    const wantsReviewer = answers.gemini && effectiveRuntimes.length > 1 && effectiveCross;
    if (gives('gemini') && holdsReviewer !== wantsReviewer) differs('gemini', holdsReviewer, wantsReviewer);
    // A coordinator runs only with Herdr, which the file turns off where the answers leave herdr out.
    const effectiveHerdr = gives('herdr') ? answers.herdr : herdr;
    if (gives('coordinator') && !effectiveHerdr) {
      refusals.push(`${SETTINGS_PATH}: it turns the Herdr add-on off, and the answers give the coordinator ${JSON.stringify(answers.coordinator)}, which runs only with Herdr. ${way}`);
    } else if (gives('coordinator') && coordinator.runtime !== answers.coordinator) {
      differs('coordinator', coordinator.runtime, answers.coordinator, settings.coordinator === undefined ? 'unset' : undefined);
    }
    // The launcher's own rule (scripts/lib/coordinator.mjs): a coordinator runs only on a runtime the settings install.
    if (effectiveHerdr && !coordinatorRuntimesOf(coordinator, runtimes).includes(coordinator.runtime)) {
      refusals.push(`${SETTINGS_PATH}: it runs the Herdr coordinator on ${coordinator.runtime}${settings.coordinator === undefined ? ' by default' : ''}, which its runtimes, ${runtimes.join(' and ')}, do not include, so the coordinator could not start. ${way}`);
    }
    if (gives('waitForOwner') && waitForOwner !== answers.waitForOwner) {
      differs('waitForOwner', waitForOwner, answers.waitForOwner, settings.waitForOwner === undefined ? 'unset' : undefined);
    }
    const planApproval = settings.planApproval === true;
    if (gives('planApproval') && planApproval !== answers.planApproval) {
      differs('planApproval', planApproval, answers.planApproval, settings.planApproval === undefined ? 'unset' : undefined);
    }
    return true;
  } catch (error) {
    refusals.push(`${/** @type {Error} */ (error).message}. Nothing was written. Put the settings file right, or move it aside, and run again.`);
    return false;
  }
}

// The answers a held settings file governs: every settings key takes the file's effective value, so what the answers
// leave out is what the file already says. With no readable file the answers stand, and a refusal is judgeSettings's.
function settledAnswers(answers, text) {
  if (text === undefined) return answers;
  let held;
  try {
    held = readSettingsHeader(text, SETTINGS_PATH);
  } catch {
    return answers;
  }
  const { crossFamilyReview, coordinator, ...rest } = answers;
  return {
    ...rest,
    runtimes: held.runtimes, greptile: held.greptile, herdr: held.herdr, docSweep: held.docSweep, docsSite: held.docsSite,
    waitForOwner: held.waitForOwner, planApproval: held.settings.planApproval === true, gemini: held.supplementalReviewer?.runtime === 'antigravity',
    ...(held.herdr ? { coordinator: held.coordinator.runtime } : {}),
    ...(held.runtimes.length > 1 ? { crossFamilyReview: held.crossFamilyReview } : {}),
  };
}

function sharedRefusal({ path, expected, actual }, answers) {
  const found = `${path}: a shared file of this install belongs at this path: expected ${expected}, found ${actual}.`;
  if (path !== CLAUDE_FILE) return `${found} No file is overwritten: move or remove what is there and run again.`;
  const why = answers.runtimes.includes('claude') ? 'The CLAUDE.md this install writes loads AGENTS.md.' : 'An install without Claude Code holds no CLAUDE.md.';
  return `${found} Move the content of that file into AGENTS.md, remove the file and run again. ${why}`;
}

// Step 5. A target is judged by `settingsText`, the held settings file preflight read, or, with no readable one, by the
// settings this install would write for the answers.
// `seatDefaults` is what the manifest of the target records, so a seat the customer overrode and rendered is judged
// as the installed manifest check judges it: the record is a witness the hash of the entry checks, never trusted.
// Returns the entries of the shared files to write.
function judgeSharedPaths(target, manifest, answers, settingsText, seatDefaults, blocked, refusals) {
  const entries = sharedEntries(manifest);
  let differences;
  try {
    differences = verifyManifest(target, { canonical: manifest.canonical, entries, seatDefaults }, settingsText ?? starterSettings(answers)).filter(({ path }) => !blocked.has(path));
  } catch (error) {
    refusals.push(`The shared files of the repository could not be checked, so nothing was written: ${/** @type {Error} */ (error).message}`);
    return [];
  }
  const unset = ({ expected, actual }) => expected === 'executable' && actual === 'not executable';
  // The state a stopped install leaves in a checkout that takes no file mode from the disk: written, not yet indexed.
  const unrecorded = differences.some(unset) && !honoursFileModes(target) ? differences.filter(unset) : [];
  const sharedWrites = [];
  for (const difference of differences) {
    const entry = entries.find(({ path }) => path === difference.path);
    if (difference.actual === 'missing' && difference.expected === entry.sha256) sharedWrites.push(entry);
    else if (!unrecorded.includes(difference)) refusals.push(sharedRefusal(difference, answers));
  }
  if (unrecorded.length > 0) refusals.push(modeAdvice(unrecorded.map(({ path }) => path)));
  return sharedWrites;
}

// Step 6. A manual that already holds the same shared section is never rewritten, so the part after that section,
// which is the customer's, is judged here. Returns the size in bytes of the manual the install would leave.
function judgeManual(read, target, answers, sharedWrites, blocked, refusals) {
  if (blocked.has(MANUAL)) return undefined;
  try {
    const { text, changed } = plannedManual(read, target, answers);
    const exists = (path) => existsSync(join(target, path)) || sharedWrites.some((entry) => entry.path === path);
    const fault = changed ? undefined : manualTailProblem(text, exists);
    if (fault) {
      refusals.push(`${MANUAL} already holds the shared section, and the part after it would fail the installed test: ${fault} Nothing in the file was changed. Put that part right and run again.`);
    }
    const bytes = Buffer.byteLength(text);
    if (bytes >= MANUAL_LIMIT) {
      refusals.push(`${MANUAL}: the manual this install would leave is ${bytes} bytes, and it must stay under ${MANUAL_LIMIT}, the size the installed test and Codex allow. Shorten the part of the manual above the shared section, or move text of it into a linked document, and run again.`);
    }
    return bytes;
  } catch (error) {
    refusals.push(/** @type {Error} */ (error).message);
    return undefined;
  }
}

function judgeDocument(target, document, answers, blocked, refusals) {
  const { key, path, title } = document;
  const answer = answers[key];
  if (blocked.has(path) || blocked.has(answer)) return;
  const held = textAt(target, path);
  if (path === DESIGN_SYSTEM_PATH && held !== undefined && answers.userInterface === (held === noInterfacePage())) {
    refusals.push(answers.userInterface
      ? `${path}: this page records that the project has no user interface, and the answers say it has one. Remove the page, or answer that the project has no user interface, and run again.`
      : `${path}: the answers say the project has no user interface, and this file is not the page that records that. Move it aside, or answer that the project has a user interface, and run again.`);
    return;
  }
  if (answer === undefined || answer === STARTER) return;
  if (!lstatSync(join(target, answer), { throwIfNoEntry: false })?.isFile()) {
    refusals.push(`${answer}: the answer for the document "${title}" names this path, and the repository holds no regular file there. Nothing was written. Answer with the path of the document, or with "starter".`);
    return;
  }
  if (answer !== path && held !== undefined && held !== pointerPage(title, path, answer)) {
    refusals.push(`${path}: the answer for the document "${title}" links ${answer}, and this path already holds a file that is not the pointer page to it. Either answer with the fixed path itself, ${path}, which keeps that file as the document, or move that file aside, and run again.`);
  }
}

// Step 7. An existing customer-owned file is kept only where it is compatible with the answers and cannot fail an
// installed check, whether or not the target is already installed. Every judgement compares text. Returns the board
// the target is already configured for.
function judgeCustomerFiles(read, target, answers, blocked, refusals) {
  const profile = blocked.has(PROFILE_PATH) ? undefined : textAt(target, PROFILE_PATH);
  const shapeFault = profile === undefined ? undefined : profileShapeProblem(profile);
  if (shapeFault) refusals.push(`${PROFILE_PATH}: ${shapeFault} The installed test would fail on this file. Put it right, or move it aside, and run again.`);

  for (const document of STANDARDS) judgeDocument(target, document, answers, blocked, refusals);

  if (writesBrowserRule(answers) && !blocked.has(BROWSER_RULE_PATH) && textAt(target, BROWSER_RULE_PATH)?.includes(BROWSER_RULES) === false) {
    refusals.push(`${BROWSER_RULE_PATH}: it does not hold, whole, the two rules this command writes, which make Codex ask before a browser run. Move it aside, run again, and add the rules of the project beneath the two this command writes.`);
  }

  for (const path of CARRIED_PATHS) {
    const stat = blocked.has(path) ? undefined : lstatSync(join(target, path), { throwIfNoEntry: false });
    if (stat && !(stat.isFile() && readFileSync(join(target, path)).equals(read(path)))) {
      refusals.push(`${path}: the repository already holds this file, and it is not, byte for byte, the one this copy installs. The installed checks run or import it, so a different one can fail them. Move the file aside, run again, and make the changes of the project in the file this command writes.`);
    }
  }

  if (blocked.has(BOARD_CONFIG_PATH)) return undefined;
  try {
    const configured = readConfiguredBoard(target, answers.board);
    if (configured && answers.board.project !== undefined && configured.project !== answers.board.project) {
      refusals.push(`${BOARD_CONFIG_PATH}: it names project ${configured.project}, and the answers name project ${answers.board.project}. Nothing was written. Answer with the number the file holds, or move the file aside, and run again.`);
    }
    return configured;
  } catch (error) {
    refusals.push(/** @type {Error} */ (error).message);
    return undefined;
  }
}

// Step 8.
function judgePackage(read, target, answers, blocked, refusals) {
  const text = blocked.has(PACKAGE_PATH) ? undefined : textAt(target, PACKAGE_PATH);
  if (text === undefined) return;
  try {
    mergePackage(text, sourcePackage(read), answers.runtimes, answers.docSweep);
  } catch (error) {
    refusals.push(/** @type {Error} */ (error).message);
  }
}

function judgeCodexConfig(target, answers, blocked, refusals) {
  if (!answers.runtimes.includes('codex') || blocked.has(CODEX_CONFIG_PATH)) return undefined;
  const prior = capture(target, CODEX_CONFIG_PATH);
  let held;
  if (prior !== null) {
    try {
      held = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(prior.data);
    } catch {
      refusals.push(`${CODEX_CONFIG_PATH}: the configuration could not be read as UTF-8, so nothing was written. Repair or replace it with valid UTF-8 and run again.`);
      return undefined;
    }
  }
  try {
    const { text: data, normalized } = mergeCodexCompaction(held);
    if (held !== data && (prior?.nlink ?? 0) > 1) {
      refusals.push(`${CODEX_CONFIG_PATH}: the configuration is hard-linked and needs a change, so nothing was written. Replace the link with an independent file and run again.`);
      return undefined;
    }
    return { prior, data, normalized };
  } catch (error) {
    refusals.push(/** @type {Error} */ (error).message);
    return undefined;
  }
}

const gitConfig = (target, env, ...args) => spawnSync('git', ['-C', target, 'config', ...args], { encoding: 'utf8', env });

// Step 9. Read with no scope flag, so a value set for the system, the user, the repository or the worktree is seen: a
// local value this command set would silently override one of the others. Returns the value in effect.
function judgeHooksPath(target, env, refusals) {
  const run = gitConfig(target, env, '--show-origin', '-z', '--get', HOOKS_KEY);
  if (run.status === 1) return undefined;
  if (run.status !== 0) {
    refusals.push(`${HOOKS_KEY}: the hooks path in effect could not be read (${/** @type {NodeJS.ErrnoException | undefined} */ (run.error)?.code ?? run.stderr.trim().split('\n')[0]}), so nothing was written.`);
    return undefined;
  }
  // With -z git prints the origin, a NUL, the value and a NUL, and leaves the origin's path unquoted.
  const [origin, value] = run.stdout.split('\0');
  if (value !== HOOKS_PATH) {
    refusals.push(`${HOOKS_KEY}: the hooks path in effect is "${value}", set in ${origin}, and the hooks of this install run from ${HOOKS_PATH}. Nothing was written. Unset it there, or move those hooks into ${HOOKS_PATH}, and run again.`);
  }
  return value;
}

// Step 10. The paths are the ones renderInstall plans, so what an install writes is decided in one place, and the
// documents the answers link, which a pointer page or the workflow itself reads and which must therefore reach a
// commit; only the paths are read, so the project number, which may not be known yet, is not needed. git answers by
// the rules as they stand, before this install adds its own to the ignore file, and it leaves out a path the
// repository tracks. A rule that begins with "!" shows a path again, and git reports it like one that hides. The
// rules this install adds begin with ".claude/*", so a linked document there that git does not track is judged too,
// once nothing is hidden by the rules as they stand; where git ignores case, a rule also hides the other spellings of
// its folder.
function judgeIgnored({ source, read, manifest, target, answers, state, env }, refusals) {
  const linked = linkedDocuments(answers);
  const written = renderInstall({ source, read, manifest, target, answers, board: answers.board, state }).writes.map(({ path }) => path);
  judgeHidden(target, env, [...new Set([...written, ...linked])], linked, refusals);
  if (refusals.length === 0) judgeUntracked(target, env, linked, refusals);
}

function judgeHidden(target, env, paths, linked, refusals) {
  if (paths.length === 0) return;
  const run = spawnSync('git', ['-C', target, 'check-ignore', '-v', '-z', '--stdin'], { encoding: 'utf8', env, input: paths.map((path) => `${path}\0`).join('') });
  if (run.status === 1) return;
  if (run.status !== 0) {
    refusals.push(`The ignore rules of the repository could not be read (${/** @type {NodeJS.ErrnoException | undefined} */ (run.error)?.code ?? run.stderr.trim().split('\n')[0]}), so nothing was written.`);
    return;
  }
  const fields = run.stdout.split('\0');
  for (let at = 0; at + 3 < fields.length; at += 4) {
    const [origin, line, rule, path] = fields.slice(at, at + 4);
    if (rule.startsWith('!')) continue;
    const hidden = `${path}: the ignore rules of the repository hide this path (${origin} line ${line}: ${rule})`;
    refusals.push(linked.includes(path)
      ? `${hidden}, so the document the answers name there would stay out of every commit. Nothing was written. Take that rule out, or narrow it, or answer with a document the repository commits, and run again.`
      : `${hidden}, so a file written there would stay out of every commit. Nothing was written. Take that rule out, or narrow it, and run again.`);
  }
}

function judgeUntracked(target, env, linked, refusals) {
  const foldsCase = gitConfig(target, env, '--type=bool', '--get', 'core.ignorecase').stdout.trim() === 'true';
  const underClaude = (document) => (foldsCase ? document.toLowerCase() : document).startsWith('.claude/');
  for (const path of new Set(linked.filter(underClaude))) {
    const run = spawnSync('git', ['--literal-pathspecs', '-C', target, 'ls-files', '--error-unmatch', '--', path], { encoding: 'utf8', env });
    if (run.status === 0) continue;
    if (run.status !== 1) {
      refusals.push(`The index of the repository could not be read (${/** @type {NodeJS.ErrnoException | undefined} */ (run.error)?.code ?? run.stderr.trim().split('\n')[0]}), so nothing was written.`);
      return;
    }
    refusals.push(`${path}: the answer names this document, git does not track it, and the ignore rules this install adds for .claude/ can hide it, so it could stay out of every commit. Nothing was written. Commit the document, or move it out of .claude/, and run again.`);
  }
}

// Whether HEAD's tree holds an entry at the lock path, read with no replacement view and no fetch. A Git older than
// 2.45 cannot refuse a fetch, so it reads nothing here and the working-copy check decides: a known limit. An unborn
// HEAD commits nothing; a HEAD that does not resolve, or a tree Git cannot read, adds a refusal, since either could
// hold a lock.
function commitsLock(target, env, refusals) {
  const read = localReadEnv(env);
  try {
    requireNoFetch(read);
  } catch {
    return false;
  }
  const head = spawnSync('git', ['-C', target, 'rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], { env: read });
  if (head.status !== 0) {
    if (!unbornHead((args) => spawnSync('git', ['-C', target, ...args], { env: read }))) {
      refusals.push(`${LOCK_PATH}: HEAD does not resolve to a commit, so init cannot rule out a Fabraik Home; repair HEAD, then run init again`);
    }
    return false;
  }
  const run = spawnSync('git', ['-C', target, 'ls-tree', '--name-only', 'HEAD', '--', LOCK_PATH], { encoding: 'utf8', env: read });
  if (run.status !== 0) {
    const cause = /** @type {NodeJS.ErrnoException | undefined} */ (run.error)?.code ?? (run.stderr.trim().split('\n').findLast(Boolean) || `exit ${run.status}`);
    refusals.push(`${LOCK_PATH}: HEAD's tree could not be read without fetching (${cause}), so init cannot rule out a Fabraik Home; fetch any missing objects or put Git right, then run init again`);
    return false;
  }
  return run.stdout !== '';
}

export function preflight({ source, manifest, target, answers: asked, env = process.env, read = diskReader(source) }) {
  const refusals = [];
  // Read once: every judgement of the held file, the summary and the later binding use these bytes. blockedPaths refuses
  // a path that holds no regular file, so nothing is judged for one here.
  let settingsBytes;
  let settingsUnread;
  try {
    settingsBytes = capture(target, SETTINGS_PATH)?.data;
  } catch (error) {
    settingsUnread = error;
  }
  const settingsText = settingsBytes?.toString('utf8');
  const answers = settledAnswers(asked, settingsText);
  const blocked = blockedPaths(target, manifest, answers, refusals);
  // Any entry at the lock path marks a Home. A linked or file .agents blocks the manifest path above, so nothing is read through it.
  // A lock HEAD commits but the checkout deleted marks one too. An older Git or an unborn HEAD leaves the decision to
  // the working-copy check, a known limit; a HEAD that does not resolve, or a tree that cannot be read, refuses.
  if (!blocked.has(MANIFEST_PATH) && (lstatSync(join(target, LOCK_PATH), { throwIfNoEntry: false }) !== undefined || commitsLock(target, env, refusals))) refusals.push(`${LOCK_PATH}: this repository is a Fabraik Home; ordinary init would add a workflow tree beside its lock`);
  const { installed, bytes: manifestBytes, seatDefaults } = judgeManifest(target, manifest, blocked, refusals);
  const hasSettings = judgeSettings(settingsText, settingsUnread, asked, installed, blocked, refusals);
  const sharedWrites = judgeSharedPaths(target, manifest, answers, hasSettings ? settingsText : undefined, seatDefaults, blocked, refusals);
  const manualBytes = judgeManual(read, target, answers, sharedWrites, blocked, refusals);
  const configuredBoard = judgeCustomerFiles(read, target, answers, blocked, refusals);
  judgePackage(read, target, answers, blocked, refusals);
  const codexConfig = judgeCodexConfig(target, answers, blocked, refusals);
  if (answers.directDocs !== false && !blocked.has(DIRECT_DOCS_GATE) && !blocked.has(DIRECT_DOCS_HELPER)) {
    const gate = textAt(target, DIRECT_DOCS_GATE);
    if (gate === undefined) {
      const helper = textAt(target, DIRECT_DOCS_HELPER);
      if (helper !== undefined && helper !== read(DIRECT_DOCS_SOURCE).toString('utf8')) {
        refusals.push(`${DIRECT_DOCS_HELPER}: this path already holds a different helper, so no default gate was installed. Keep it and decline the default gate, or move it aside and run again.`);
      }
    } else if (gate === starterDirectDocsGate(linkedDocuments(answers)) && !honoursFileModes(target)) {
      const indexed = spawnSync('git', ['-C', target, 'ls-files', '--stage', '-z', '--', DIRECT_DOCS_GATE], { encoding: 'utf8', env });
      if (indexed.status !== 0) refusals.push(`${DIRECT_DOCS_GATE}: its index mode could not be read, so nothing was written.`);
      else if (!indexed.stdout.startsWith('100755 ')) refusals.push(modeAdvice([DIRECT_DOCS_GATE]));
    }
  }
  const hooksPath = judgeHooksPath(target, env, refusals);
  const state = {
    answers, settingsBytes, settingsUnread: settingsUnread !== undefined, manualBytes, configuredBoard, sharedWrites, hooksPath, codexConfig, manifestHeld: installed, manifestBytes,
    directDocsGateHeld: !blocked.has(DIRECT_DOCS_GATE) && holdsFile(target, DIRECT_DOCS_GATE),
    directDocsHelperHeld: !blocked.has(DIRECT_DOCS_HELPER) && holdsFile(target, DIRECT_DOCS_HELPER),
  };
  // renderInstall is for a target nothing above refused, so only then is there a list of writes to judge.
  if (refusals.length === 0) judgeIgnored({ source, read, manifest, target, answers, state, env }, refusals);
  return { refusals, state };
}

// The first path segment of every code file this install holds: the shared files the answers install, by the rule
// verifyManifest leaves a path out by, and the four carried files.
function codeFolders(manifest, answers) {
  const settings = parseSettings(starterSettings(answers), SETTINGS_PATH);
  const installed = sharedEntries(manifest)
    .map((entry) => entry.path)
    .filter((path) => leftOutCause(settings, path) === null);
  return [...new Set([...installed, ...CARRIED_PATHS].filter((path) => CODE_FILE.test(path)).map((path) => `${path.split('/')[0]}/`))];
}

/** @param {{ key: string, value?: unknown, expected?: unknown }} difference */
function packageNotice({ key, value, expected }, manifest, answers) {
  if (key !== 'scripts.lint') return `${PACKAGE_PATH}: ${key} is kept as ${JSON.stringify(value)}; the workflow expects ${JSON.stringify(expected)}.`;
  return `${PACKAGE_PATH}: your lint script is kept. The stop gate, the pre-push hook and the tests workflow run it. This install adds code files under ${codeFolders(manifest, answers).join(', ')}; if your lint reads them by rules that do not fit them it fails, so leave those folders out of what it reads.`;
}

const SETTINGS_MOVED = '.agents/factory-settings.json changed after the settings were shown';
const SETTINGS_MOVED_REFUSAL = `${SETTINGS_MOVED}, so nothing was installed. Run again to see the settings as they now stand.`;
const SETTINGS_MOVED_WHILE_ANSWERING_REFUSAL = `${SETTINGS_PATH} changed while the answers were being read, so nothing was installed. Run again to answer against the settings as they now stand.`;

// The bytes at the settings path now: undefined where nothing stands there, and null where it is not a regular file in
// contained folders, or cannot be read.
function settingsAt(target) {
  try {
    return capture(target, SETTINGS_PATH)?.data;
  } catch {
    return null;
  }
}

// Whether the settings path no longer holds what the summary showed: nothing on a fresh plan, `state.settingsBytes` on a
// held one. Anything but a regular file in contained folders counts as moved.
const settingsMoved = (target, state) => {
  const now = settingsAt(target);
  return now === null || (now === undefined ? state.settingsBytes !== undefined : state.settingsBytes?.equals(now) !== true);
};

const OWN_FILE = 'kept, it is your own file.';
const MANUAL_NOTICE = 'kept, it is your own manual. The sweep-scope check reads its table headed "| May edit | Never edit |" from the base commit, so keep that table in it.';
const WORKFLOW_NOTICE = 'kept, it is your own workflow. This command cannot tell whether it reports a check named test, which the deliver steps wait for on a ready pull request. Require test in a ruleset only after you have seen a check of exactly that name reported.';
const ATTRIBUTES_NOTICE = `kept, it is your own file. This command cannot tell whether it keeps line-feed line endings for the workflow files: in an attributes file a later rule overrides an earlier one, so the default "${ATTRIBUTES_LINE}" can be missing from it or undone by another of its rules. A workflow file checked out with carriage-return line endings, as a Windows clone commonly does, stops matching its fingerprint and the installed manifest check fails. Keep that line in the file, with no rule after it that sets eol for a workflow path.`;

/** @param {{ source: string, read?: (path: string) => Buffer, manifest: ReturnType<typeof readManifest>, target: string, answers: ReturnType<typeof import('./init-answers.mjs').validateAnswers>, board: ReturnType<typeof import('./init-answers.mjs').validateBoard>, state: ReturnType<typeof preflight>['state'], release?: unknown }} install */
export function renderInstall({ source, manifest, target, answers, board, state, release, read = diskReader(source) }) {
  const writes = [];
  const kept = [];
  const absent = (path) => !holdsFile(target, path);
  // A file this command writes whole: written where absent, and named with `notice` where one that differs is kept.
  const whole = (path, data, notice = OWN_FILE) => {
    const held = textAt(target, path);
    if (held === undefined) writes.push({ path, data });
    else if (held !== data) kept.push(`${path}: ${notice}`);
  };
  // A file this command adds to: written only where the merge changed it, and only over the file it was read from.
  const merged = (path, prior, data) => {
    if (prior?.data.toString('utf8') !== data) writes.push({ path, data, prior });
  };

  // First, because it is the record that stops a second board being created.
  if (absent(BOARD_CONFIG_PATH)) writes.push({ path: BOARD_CONFIG_PATH, data: starterBoardConfig(board) });
  for (const { path, executable } of state.sharedWrites) {
    writes.push({ path, data: read(path), mode: executable ? 0o755 : 0o644 });
  }
  const manual = plannedManual(read, target, answers);
  if (manual.changed) writes.push({ path: MANUAL, data: manual.text, prior: manual.prior });
  if (!state.manifestHeld) writes.push({ path: MANIFEST_PATH, data: `${JSON.stringify({ canonical: manifest.canonical, ...(release === undefined ? {} : { release }), entries: manifest.entries }, null, 2)}\n` });
  // The settings file must still be what the summary showed: absent on a fresh plan, the held bytes otherwise.
  if (settingsMoved(target, state)) throw Object.assign(new Error(SETTINGS_MOVED_REFUSAL), { refused: true });
  if (state.settingsBytes === undefined) writes.push({ path: SETTINGS_PATH, data: starterSettings(answers) });
  for (const path of CARRIED_PATHS) {
    if (absent(path)) writes.push({ path, data: read(path) });
  }

  const profile = starterProfile(answers);
  whole(PROFILE_PATH, profile, `kept. Its visual verification row was left as it is. For the answers given, this command writes there: ${/** @type {RegExpMatchArray} */ (profile.match(/^\| visual verification \| (.*) \|$/m))[1]}`);
  whole(GLOSSARY_PATH, starterGlossary());
  whole(INDEX_PATH, starterIndex(answers));
  for (const document of STANDARDS) {
    const text = documentText(document, answers);
    if (text === undefined) kept.push(`${document.path}: ${OWN_FILE}`);
    else whole(document.path, text);
  }
  whole(TRACKER_PATH, starterTracker(board, state.configuredBoard?.configuration));
  if (answers.docSweep) {
    for (const { path, template } of SWEEP_TEMPLATES) whole(path, read(template).toString('utf8'), MANUAL_NOTICE);
    for (const { path, starter } of FORMAT_DOCUMENTS) whole(path, starter());
  }

  const heldPackage = capture(target, PACKAGE_PATH);
  if (heldPackage === null) {
    writes.push({ path: PACKAGE_PATH, data: starterPackage(sourcePackage(read), { repository: board.repository, runtimes: answers.runtimes, docSweep: answers.docSweep }) });
  } else {
    const result = mergePackage(heldPackage.data.toString('utf8'), sourcePackage(read), answers.runtimes, answers.docSweep);
    merged(PACKAGE_PATH, heldPackage, result.text);
    kept.push(...result.kept.map((key) => packageNotice(key, manifest, answers)));
  }
  whole(WORKFLOW_PATH, STARTER_WORKFLOW, WORKFLOW_NOTICE);
  const heldIgnore = capture(target, IGNORE_PATH);
  merged(IGNORE_PATH, heldIgnore, heldIgnore === null ? starterIgnore() : mergeIgnore(heldIgnore.data.toString('utf8')));
  whole(ATTRIBUTES_PATH, `${ATTRIBUTES_LINE}\n`, ATTRIBUTES_NOTICE);
  if (writesBrowserRule(answers)) whole(BROWSER_RULE_PATH, starterBrowserRule());
  if (state.codexConfig !== undefined) {
    const { prior, data, normalized } = state.codexConfig;
    merged(CODEX_CONFIG_PATH, prior, data);
    if (normalized) kept.push(CODEX_CONFIG_NORMALIZATION_NOTICE);
  }
  const gate = state.directDocsGateHeld ? textAt(target, DIRECT_DOCS_GATE) : undefined;
  if (state.directDocsGateHeld) {
    if (gate !== starterDirectDocsGate(linkedDocuments(answers)) || answers.directDocs === false) {
      kept.push(`${DIRECT_DOCS_GATE}: kept, it is your own gate; its behavior is unverified. Any helper is preserved without execution.`);
    }
  } else if (answers.directDocs !== false) {
    const helper = read(DIRECT_DOCS_SOURCE).toString('utf8');
    if (state.directDocsHelperHeld && textAt(target, DIRECT_DOCS_HELPER) !== helper) {
      throw incompleteInstall(`${DIRECT_DOCS_HELPER}: the helper changed or disappeared since the preflight, so no default gate was installed. Keep your helper and decline the default gate, or restore the distribution helper and run again.`);
    }
    if (!state.directDocsHelperHeld) writes.push({ path: DIRECT_DOCS_HELPER, data: helper });
    writes.push({ path: DIRECT_DOCS_GATE, data: starterDirectDocsGate(linkedDocuments(answers)), mode: 0o755 });
  }
  return { writes, kept };
}

const incompleteInstall = (message) => Object.assign(new Error(message), { incomplete: true });

export async function applyInstall({ target, manifest, writes, state, env = process.env }) {
  const written = new Set(writes.map(({ path }) => path));
  const indexEntries = [
    ...manifest.entries.filter((entry) => !('region' in entry) && written.has(entry.path)),
    ...(written.has(DIRECT_DOCS_GATE) ? [CUSTOMER_GATE_ENTRY] : []),
  ];
  // The hooks path the preflight found unset must still be unset when this run sets it.
  const recheckHooks = () => {
    const refusals = [];
    const value = judgeHooksPath(target, env, refusals);
    if (value !== undefined) throw new Error(`${HOOKS_KEY} was set to "${value}" since the preflight, so it was not changed`);
    if (refusals.length > 0) throw new Error(`${HOOKS_KEY} could not be read again before it was set`);
  };
  // What the owner confirmed: the settings this install writes, or else the held bytes.
  const confirmed = Buffer.from(writes.find(({ path }) => path === SETTINGS_PATH)?.data ?? /** @type {Buffer} */ (state.settingsBytes));
  const recheckSettings = () => {
    if (capture(target, SETTINGS_PATH)?.data.equals(confirmed) !== true) throw new Error(SETTINGS_MOVED);
  };
  let result;
  try {
    result = await activate({
      root: target,
      // A merged file keeps the mode of the file it replaces.
      writes: writes.map(({ path, data, mode, prior }) => ({ path, data, mode: mode ?? prior?.mode, prior: prior ?? null })),
      manifest: { entries: manifest.entries },
      plannedManifestBytes: writes.find(({ path }) => path === MANIFEST_PATH)?.data ?? state.manifestBytes,
      hooksPath: state.hooksPath === undefined ? recheckHooks : undefined,
      recheck: recheckSettings,
      indexEntries,
      priorRows: indexRows(target, indexEntries.map(({ path }) => path), env),
      env,
    });
  } catch (error) {
    result = { restored: true, cause: /** @type {Error} */ (error).message };
  }
  if ('done' in result) return result.problem;
  throw Object.assign(new Error(result.restored
    ? `The install was refused and the previous files were restored: ${result.cause}.`
    : `The install was refused and not everything could be put back: ${result.cause}. Left as they now stand: ${result.kept.join('; ')}. Check each, then run again.`), { restored: result.restored });
}

const NEXT = {
  install: 'Run `npm install` and commit `package-lock.json`, which the `tests` workflow needs.',
  lint: 'Run `npm run lint`, and if it reports files this install wrote, leave those folders out of what your lint reads.',
  pullRequest: 'Commit the install on a branch and open it as a pull request: the pre-push hook refuses a push that creates `main`, and direct pushes require a qualifying gate already on remote `main`.',
  ourPullRequest: 'Commit the install on a branch without `.github/workflows/tests.yml` and push it, then commit that workflow alone and push again, and open the pull request: a repository that has never run a workflow can miss one that first arrives in a push of more than 300 files, the pre-push hook refuses a push that creates `main`, and direct pushes require a qualifying gate already on remote `main`.',
  ourCheck: 'Mark the pull request ready and see the `tests` workflow report the check named `test`.',
  theirCheck: 'Mark the pull request ready and look for a check named `test` from your own workflow; if none is reported, add a job named `test` to it before any ruleset requires `test`.',
  rulesets: 'Only then set up the two branch rulesets and require `test`, as the `shared-files` skill says under "What a repository needs".',
  autoMerge: 'Turn on the repository\'s "Allow auto-merge" setting, for example with `gh repo edit --enable-auto-merge` run from the repository root: delivery queues GitHub auto-merge, which GitHub refuses while the setting is off.',
  sweep: 'Require the check named `sweep-scope` beside `test`, then create the documentation sweep and its day-after triage as weekly cloud routines on your Claude account, each as its manual says under "Routine configuration", and record their schedule in the documentation routines row of `.agents/REPOSITORY.md`.',
  hooks: 'Have each runtime trust the hooks.',
  labels: 'Create any missing GitHub issue-kind labels named by `KIND_LABELS` in `scripts/lib/board-config.mjs`.',
  linear: 'Set up the Linear team and the key file as the "Team setup" section of `docs/LINEAR-CARDS.md` says, then run `node scripts/board.mjs` to check them.',
  jira: 'Validate the Jira project mappings and set up the private credential file as `docs/JIRA-CARDS.md` says, then run `node scripts/board.mjs` to check them.',
  azure: 'Validate the existing Azure Boards project mappings and set up the private credential file as `docs/AZURE-CARDS.md` says, then run `node scripts/board.mjs` to check them.',
};

const posixQuoted = (text) => `'${text.replaceAll("'", "'\\''")}'`;

// The line that says this machine still owes Herdr setup and names the command, which targets the integration
// checkout: the first entry of the worktree list, never the linked worktree `target` may be.
export function herdrSetupLine({ source, target, env }) {
  const listing = spawnSync('git', ['-C', target, 'worktree', 'list', '--porcelain', '-z'], { encoding: 'utf8', env });
  if (listing.status !== 0) throw new Error(`The integration checkout could not be read (${gitFailure(listing)}), so the Herdr setup command could not be named.`);
  const checkout = listing.stdout.split('\0')[0].slice('worktree '.length);
  return `This machine still owes Herdr setup unless herdr-check reports every step done: install Herdr and start its core as steps 1 and 2 of the herdr-setup skill say, where not done; then, once this change is on main, run node ${posixQuoted(join(source, 'scripts/fabraik.mjs'))} herdr-setup --target ${posixQuoted(checkout)}; herdr-check the same way reports each step.`;
}

// What is left to the customer after an install, one numbered line a step. The check named `test` is named as ready to
// require only where the workflow that reports it is the starter one, and the two-push step is for a starter workflow
// the last commit does not yet hold. What was kept is read from `kept` as the whole notice renderInstall gives for it.
// `pages` are the starter pages the target still holds blank, the ones `fabraik check` reports.
function nextSteps({ pages, kept, manifest, answers, workflowCommitted, herdrLine }) {
  // Markdown has no label setup; Linear, Jira and Azure have provider mappings and a private credential file to set up.
  const trackerSteps = { markdown: [], linear: [NEXT.linear], jira: [NEXT.jira], azure: [NEXT.azure] }[answers.board.tracker] ?? [NEXT.labels];
  const workflowKept = kept.includes(`${WORKFLOW_PATH}: ${WORKFLOW_NOTICE}`);
  const steps = [
    NEXT.install,
    ...(kept.includes(packageNotice({ key: 'scripts.lint' }, manifest, answers)) ? [NEXT.lint] : []),
    workflowKept || workflowCommitted ? NEXT.pullRequest : NEXT.ourPullRequest,
    workflowKept ? NEXT.theirCheck : NEXT.ourCheck,
    NEXT.rulesets,
    NEXT.autoMerge,
    ...(answers.docSweep ? [NEXT.sweep] : []),
    NEXT.hooks,
    ...trackerSteps,
    ...(pages.length > 0 ? [`Fill the starter pages: ${pages.join(', ')}.`] : []),
    ...(answers.herdr ? [herdrLine] : []),
  ];
  return steps.map((step, at) => `${at + 1}. ${step}`);
}

// Whether two spellings name one directory; on Windows a folder's 8.3 short name and its long name are the same one.
export function sameDirectory(left, right) {
  // eslint-disable-next-line no-restricted-syntax -- plain realpath: not-windows, the POSIX branch of sameDirectory
  return process.platform === 'win32' ? sameWindowsDirectory(left, right) : realpathSync(left) === realpathSync(right);
}

// Whether `target` is the top folder of a git work tree. git names that folder by its real path.
export function isWorkTreeRoot(target, env) {
  const run = spawnSync('git', ['-C', target, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', env });
  return run.status === 0 && sameDirectory(run.stdout.replace(/\n$/, ''), target);
}

// `env` without the repository-scoped variables git lists, whatever the case of their names (Windows reads them in any
// case), or undefined where git cannot be asked for them.
export function withoutRepositoryVariables(env) {
  const list = spawnSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8', env });
  if (list.status !== 0) return undefined;
  const scoped = list.stdout.split('\n').filter(Boolean);
  return Object.fromEntries(Object.entries(env).filter(([name]) => !scoped.includes(name.toUpperCase())));
}

const gitFailure = (run) => run.error?.code ?? (run.stderr.trim().split('\n')[0] || `exit ${run.status}`);

// The one release tag at the HEAD of `source` and the commit it names, or undefined where no release tag points there,
// HEAD has no commit yet, or `source` is not the top folder of its own git work tree, so a copy inside another
// repository never borrows its tags. A folder with no `.git` entry is never that top folder; where one stands, a git
// call that fails refuses instead of reading as no tag. `env` disables replacement objects, so the commit is the one
// the tag names and no object substituted for it.
function sourceTag(source, env) {
  if (lstatSync(join(source, '.git'), { throwIfNoEntry: false }) === undefined) return undefined;
  const unread = (run) => new Error(`The release tag of this copy of the workflow could not be read (${gitFailure(run)}), so nothing was installed. Check that git can read ${source} and run again.`);
  const top = spawnSync('git', ['-C', source, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', env });
  if (top.status !== 0) throw unread(top);
  if (!sameDirectory(top.stdout.replace(/\n$/, ''), source)) return undefined;
  const head = spawnSync('git', ['-C', source, 'rev-parse', '--verify', '--quiet', 'HEAD'], { encoding: 'utf8', env });
  if (head.status === 1) return undefined;
  if (head.status !== 0) throw unread(head);
  const listed = spawnSync('git', ['-C', source, 'tag', '--no-column', '--points-at', head.stdout.trim()], { encoding: 'utf8', env });
  if (listed.status !== 0) throw unread(listed);
  const tags = listed.stdout.split('\n').filter(validReleaseTag);
  if (tags.length > 1) throw new Error(`This copy of the workflow is at several release tags (${tags.join(', ')}), so nothing was installed. Install from a copy at exactly one release tag.`);
  if (tags.length === 0) return undefined;
  const named = spawnSync('git', ['-C', source, 'rev-parse', '--verify', `refs/tags/${tags[0]}^{commit}`], { encoding: 'utf8', env });
  if (named.status !== 0) throw unread(named);
  return { tag: tags[0], commit: named.stdout.trim() };
}

// The bytes of `paths` as the commit holds them, read by the one `git cat-file --batch` call: a path the commit lacks
// is undefined, and is refused only when asked for.
function blobsAt(source, commit, paths, env) {
  const run = spawnSync('git', ['-C', source, 'cat-file', '--batch'], { env, input: paths.map((path) => `${commit}:${path}\n`).join(''), maxBuffer: 1 << 30 });
  if (run.status !== 0) {
    throw new Error(`The files of release commit ${commit} could not be read (${gitFailure({ ...run, stderr: String(run.stderr) })}), so nothing was installed. Check that git can read ${source} and run again.`);
  }
  const out = run.stdout;
  const blobs = new Map();
  let at = 0;
  for (const path of paths) {
    const end = out.indexOf('\n', at);
    const [, type, size] = out.subarray(at, end).toString('utf8').split(' ');
    at = end + 1;
    if (type === 'missing') {
      blobs.set(path, undefined);
    } else {
      blobs.set(path, type === 'blob' ? out.subarray(at, at + Number(size)) : undefined);
      at += Number(size) + 1;
    }
  }
  return blobs;
}

// A reader of the files of the proven commit, whatever the work tree holds: the paths every install consumes are read
// at once, and any other path when it is asked for. A path the commit lacks refuses only when it is asked for.
function commitReader(source, commit, preload, env) {
  const blobs = blobsAt(source, commit, [...new Set(preload)], env);
  return (path) => {
    let bytes = blobs.get(path);
    if (!blobs.has(path)) {
      const run = spawnSync('git', ['-C', source, 'cat-file', 'blob', `${commit}:${path}`], { env, maxBuffer: 1 << 30 });
      bytes = run.status === 0 ? run.stdout : undefined;
    }
    if (bytes === undefined) throw Object.assign(new Error(`${path} is not in release commit ${commit}, so nothing was installed. Take a fresh copy of that release and run again.`), { refused: true });
    return bytes;
  };
}

// Whether two manifest entry lists hold the same entries, compared deeply, whatever their order. Relies on parseManifest having rejected duplicate paths.
export const sameEntries = (left, right) => left.length === right.length && right.every((entry) => left.some((other) => isDeepStrictEqual(entry, other)));

// The metadata of the published release this copy of the workflow is. A copy at a release tag is that release only where
// the release loads, its manifest entries are the copy's own, and the commit the tag names is the one the release
// attests; anything else throws the refusal.
async function provenRelease({ tag, commit, manifest, exec }) {
  try {
    const { canonical } = manifest;
    try {
      requireReleaseRepository(canonical);
    } catch (error) {
      throw new Error(`its manifest names ${quote(canonical)}, an unsupported canonical release repository`, { cause: error });
    }
    const release = await loadRelease({ tag, exec, canonical });
    if (!sameEntries(manifest.entries, release.manifest.entries)) throw new Error('its manifest differs from the one published with that release');
    if (release.commit !== commit) throw new Error(`the tag names commit ${commit}, and the release attests ${release.commit}`);
    return release.metadata;
  } catch (error) {
    throw new Error(`This copy of the workflow is at release tag ${tag}, and it cannot be proven to be that release (${/** @type {Error} */ (error).message}), so nothing was installed. Take a fresh copy of that release and run again.`);
  }
}

const CONFIRM_QUESTION = 'Write these settings and install the workflow? (yes/no)';
const SETTINGS_DECLINED = 'Nothing was written to the repository and no board was created. Run again and answer the questions as you want them recorded.';
const NO_CONFIRMATION = 'No terminal is attached to confirm these settings, and --yes was not given, so nothing was written to the repository and no board was created. Read the settings above, then run again with --yes to accept them.';

/** @param {{ source: string, target: string, readAnswers: (settingsBytes?: Buffer | null) => Promise<any>, exec: any, log: (line: string) => unknown, env?: NodeJS.ProcessEnv, yes?: boolean, ask?: (question: string) => Promise<string> }} input any because the answers are the validated object and exec the GitHub call, both of which the callers and tests stand in for */
export async function runInit({ source, target, readAnswers, exec, log, env: handed = process.env, yes = false, ask }) {
  const env = withoutRepositoryVariables(handed);
  let atRoot;
  let atSource;
  try {
    atRoot = env !== undefined && isWorkTreeRoot(target, env);
    atSource = atRoot && sameDirectory(target, source);
  } catch (error) {
    if (/** @type {InstallError} */ (error).identityTemp !== undefined) {
      log(`The temporary directory ${JSON.stringify(/** @type {InstallError} */ (error).identityTemp)} could not be removed after checking directory identity, so nothing was installed. Remove that directory when no check is running, then run again.`);
    } else {
      const interpreter = process.platform === 'win32' ? ' and that Windows PowerShell is available' : '';
      log(`Directory identity could not be verified, so nothing was installed. Check that the source and target folders exist and are accessible${interpreter}, then run again.`);
    }
    return 1;
  }

  if (!atRoot) {
    log(`${target} is not the top folder of a git repository, so nothing was installed. Run \`git init\` there, or name the top folder of the repository, and run again.`);
    return 1;
  }
  if (atSource) {
    log(`${target} is the copy of the workflow this command installs from, so nothing was installed. Name the repository to install into and run again.`);
    return 1;
  }

  let manifest;
  try {
    manifest = proveSource(source);
  } catch (error) {
    log(/** @type {Error} */ (error).message);
    return 1;
  }
  let answers;
  // The settings path is read once, here: the answers are judged from these bytes, and the preflight's own read must agree.
  const answered = settingsAt(target);
  try {
    answers = await readAnswers(answered);
  } catch (error) {
    log(/** @type {Error} */ (error).message);
    return /** @type {InstallError} */ (error).declined === true ? 1 : 2;
  }

  // Replacement objects never stand in for a commit of the copy. A copy at a release tag is read from the commit its tag
  // names, and the proof below holds that commit to the one the release attests; a copy the tag cannot be read for
  // refuses at the proof, where it always has.
  const sourceEnv = { ...env, GIT_NO_REPLACE_OBJECTS: '1' };
  let tagged;
  let taggedError;
  let read = diskReader(source);
  try {
    tagged = sourceTag(source, sourceEnv);
    if (tagged !== undefined) {
      read = commitReader(source, tagged.commit, [...manifest.entries.map((entry) => entry.path), MANUAL, PACKAGE_PATH, ...CARRIED_PATHS], sourceEnv);
    }
  } catch (error) {
    taggedError = error;
  }

  let preflighted;
  try {
    preflighted = preflight({ source, manifest, target, answers, env, read });
  } catch (error) {
    if (/** @type {InstallError} */ (error).refused !== true) throw error;
    log(/** @type {Error} */ (error).message);
    return 1;
  }
  const { refusals, state } = preflighted;
  // Nothing at the path, its bytes, or a path that is no regular file: both reads must find the same, and a path neither
  // read could use is left to the preflight's own refusal.
  const preflightSaw = state.settingsUnread ? null : state.settingsBytes;
  if (!(answered instanceof Buffer && preflightSaw instanceof Buffer ? answered.equals(preflightSaw) : answered === preflightSaw)) {
    log(SETTINGS_MOVED_WHILE_ANSWERING_REFUSAL);
    return 1;
  }
  // A held settings file governs the install, so everything after this reads the answers it settled.
  answers = state.answers;
  if (state.manualBytes !== undefined) {
    log(`${MANUAL} is ${state.manualBytes} bytes of the ${MANUAL_LIMIT} the installed test and Codex allow (the shared section is ${Buffer.byteLength(sharedSection(read))}). Keep your own part a short index that points to other documents.`);
  }
  if (refusals.length > 0) {
    refusals.forEach((refusal) => log(refusal));
    return 1;
  }
  // A copy at a release tag is proven on every run; only a target the preflight found no manifest in gets one from this
  // run, so only then is the release it records kept.
  const fresh = !state.manifestHeld;
  let release;
  try {
    if (taggedError !== undefined) throw taggedError;
    if (tagged !== undefined) {
      const proven = await provenRelease({ ...tagged, manifest, exec });
      if (fresh) release = proven;
    }
  } catch (error) {
    log(/** @type {Error} */ (error).message);
    return 1;
  }

  // The reads the next steps need can fail, so they are made before anything is created or written.
  let committed;
  let herdrLine;
  try {
    committed = spawnSync('git', ['-C', target, 'rev-parse', '--verify', '--quiet', `HEAD:${WORKFLOW_PATH}`], { encoding: 'utf8', env });
    if (committed.status !== 0 && committed.status !== 1) {
      throw new Error(`The last commit of the repository could not be read (${gitFailure(committed)}), so the next steps could not be chosen and nothing was installed.`);
    }
    if (answers.herdr) herdrLine = herdrSetupLine({ source, target, env });
  } catch (error) {
    log(/** @type {Error} */ (error).message);
    return 1;
  }

  // The settings are shown, and confirmed, before any board is created or any file is written.
  settingsSummary({ text: state.settingsBytes?.toString('utf8') ?? starterSettings(answers), held: state.settingsBytes !== undefined, gemini: answers.gemini }).forEach((line) => log(line));
  if (yes) {
    log('Confirmed by --yes.');
  } else if (ask === undefined) {
    log(NO_CONFIRMATION);
    return 1;
  } else {
    let confirmed;
    try {
      confirmed = await askChoice(ask, CONFIRM_QUESTION, YES_NO);
    } catch (error) {
      log(/** @type {Error} */ (error).message);
      return 2;
    }
    if (!confirmed) {
      log(SETTINGS_DECLINED);
      return 1;
    }
  }

  if (settingsMoved(target, state)) {
    log(SETTINGS_MOVED_REFUSAL);
    return 1;
  }

  const { owner, ownerType, repository } = answers.board;
  // A Markdown, Linear, Jira or Azure install has no GitHub Project to create or verify.
  const projectless = answers.board.tracker !== undefined;
  let project = state.configuredBoard?.project ?? answers.board.project;
  const created = !projectless && project === undefined;
  try {
    if (created) project = createBoard(exec, { owner, ownerType, title: repository });
    else if (!projectless) verifyBoard(exec, { owner, ownerType, project }, state.configuredBoard?.configuration);
  } catch (error) {
    log(/** @type {Error} */ (error).message);
    // A creation that failed may have left a project on GitHub; a failed check of a board found there left nothing.
    return created ? 4 : 1;
  }
  if (created) log(`created GitHub Project ${project} under ${owner}`);

  let installed;
  let alreadyInstalled;
  let problem;
  try {
    try {
      installed = renderInstall({ source, read, manifest, target, answers, board: projectless ? answers.board : { owner, ownerType, repository, project }, state, release });
    } catch (error) {
      // A target that changed since the preflight fails a read or containment check here, before any live change, so
      // it is refused; a programming error is not, and still escapes.
      if (!(error instanceof TypeError || error instanceof ReferenceError) && /** @type {InstallError} */ (error).incomplete !== true) {
        Object.assign(/** @type {InstallError} */ (error), { refused: true });
      }
      throw error;
    }
    installed.kept.forEach((notice) => log(notice));
    alreadyInstalled = installed.writes.length === 0 && state.hooksPath === HOOKS_PATH;
    if (!alreadyInstalled) problem = await applyInstall({ target, manifest, writes: installed.writes, state, env });
    else {
      /** @type {string | undefined} */
      let change = 'changed or disappeared since the preflight';
      try {
        if (capture(target, MANIFEST_PATH)?.data.equals(state.manifestBytes) === true) change = undefined;
      } catch (error) {
        change = `can no longer be read (${/** @type {Error} */ (error).message})`;
      }
      if (change !== undefined) {
        throw Object.assign(new Error(`${MANIFEST_PATH}: the installed manifest ${change}, so nothing was written and this was not reported as already installed. Run again.`), { refused: true });
      }
      // No activation binds the settings on this route, so they are compared here, last.
      if (settingsMoved(target, state)) throw Object.assign(new Error(SETTINGS_MOVED_REFUSAL), { refused: true });
    }
  } catch (error) {
    const { incomplete, restored, refused } = /** @type {InstallError} */ (error);
    if (!created && incomplete !== true && restored === undefined && refused !== true) throw error;
    log(/** @type {Error} */ (error).message);
    // Last, so the command a stopped install may end on stays at the end of its own line.
    if (created) log(`This run created GitHub Project ${project} under ${owner}. The board exists. Run again with "project": ${project} in place of "create": true.`);
    return (restored === true || refused === true) && !created ? 1 : 4;
  }
  const gateWritten = installed.writes.some(({ path }) => path === DIRECT_DOCS_GATE);
  log(DIRECT_DOCS_DISCLOSURE);
  if (answers.board.tracker === 'azure') log('Local documentation gate: Azure setup does not install this gate. Existing gates are preserved.');
  else if (answers.directDocs === false) log('Local documentation gate: default installation declined. Declining does not disable an existing gate.');
  else if (gateWritten) log('Local documentation gate: installed.');
  else log('Local documentation gate: existing gate preserved; behavior is unverified.');
  log('GitHub bypass readiness: unverified.');
  if (alreadyInstalled) {
    log('already installed: nothing written');
    if (herdrLine !== undefined) log(herdrLine);
    return 3;
  }
  if (fresh && release === undefined) log('Release record: none, because this copy of the workflow is not at a release tag, so check and update need --from TAG.');
  log(`installed: ${installed.writes.length} files written`);
  if (problem !== undefined) log(problem);
  try {
    const blank = (path) => capture(target, path)?.data.toString('utf8').includes(STARTER_MARKER) === true;
    const pages = starterPages(target, answers.docSweep).filter(blank);
    nextSteps({ ...installed, pages, manifest, answers, workflowCommitted: committed.status === 0, herdrLine }).forEach((step) => log(step));
    featureSummary({ settings: treeSettings(target), github: !projectless, azure: answers.board.tracker === 'azure', gate: gateWritten ? 'written' : holdsFile(target, DIRECT_DOCS_GATE) ? 'kept' : 'absent' }).forEach((line) => log(line));
  } catch (error) {
    log(`installed and verified, but the next steps could not be listed (${/** @type {Error} */ (error).message})`);
    return 4;
  }
  return problem === undefined ? 0 : 4;
}
