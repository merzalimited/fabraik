// coordinator.mjs: the tools of a project's coordinator. `openCoordinator` opens the coordinator as a Coordinator tab in the
// project's Herdr space; `listCards` lists Ready candidates and omissions; `listUnfinished` lists the unfinished jobs
// with the verdict their card and Herdr give; `startJob` starts one card's job as a
// kept session running the resume skill, in its own tab `job N`, as the verified coordinator's own hc child, or resumes the recorded
// session of a kept job terminal whose program has gone. The coordinator reads the
// tracker through these tools, so a read GitHub refuses for quota reaches it as a line naming the reset.
// scripts/coordinator.mjs is the command. Herdr and tracker calls are injected here.

import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { accessSync, closeSync, constants, fstatSync, fsyncSync, lstatSync, mkdirSync, mkdtempSync, opendirSync, openSync, readFileSync, readdirSync, readlinkSync, readSync, realpathSync, renameSync, rmdirSync, statSync, unlinkSync, writeFileSync, writeSync } from 'node:fs';
import { homedir, tmpdir, userInfo } from 'node:os';
import { basename, dirname, isAbsolute, join, normalize, posix as posixPath, relative, resolve, sep, win32 } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { classifyTerminal, herdrCommand, hiddenCause, isHerdrTimeout, isLive, jobTerminalListing, jobTerminals, LAUNCH_PROGRAM, readableTerminal, readRecord } from './board-claim.mjs';
import { moveCards } from './board-move.mjs';
import { assertFieldSchema, assertProject, boardFieldsQuery, CONFIGURED_BOARD, CONFIGURED_KINDS, fetchBoard, fetchCardDetails, isClaim, isContentUnresolved, newestClaim, normalizeItem, sortForDisplay } from './board.mjs';
import { jobSeams, sweepJobs, validMergeTimestamp, workerMayRetire } from './closeout-cleanup.mjs';
import { classifyLsofStderr, nativeCodexLaunch, parseLsof, parsePs, pathRelation } from './process-inspection.mjs';
import { gitEnvironment, githubRepositoryOf, longRealpath } from './factory-sync.mjs';
import { recordJobEvent } from './job-history.mjs';
import { checkableProjectName, deliveryOriginSlug, homeJobOf, homeProjectUses, launchableEntryAt, listedProjects, portableProjectName, projectsFromListBytes, readJobPolicy } from './home-project.mjs';
import { ghExec, readGitHubLogin } from './gh-exec.mjs';
import { checkedWorkerLaunch, homeJobPrompt, jobTerminalName, placedJobArgv, publishCleanupRecord, RESUMED_LABELS, verifyCodexCheckoutWitness, witnessCause } from './herdr-cleanup.mjs';
import { checkedCodexPlacement, jobLaunchMarks, readCodexBinding, readLiveCodexBinding, RUN_START, validateCodexBinding, WORKFLOW_ROOT_MARK } from './herdr-binding.mjs';
import { DELIVERY_PROCESS_EXITED, deliveryProcessStart, integrationGitDir } from './herdr-checkout.mjs';
import { COORDINATOR_PROGRAMS, COORDINATOR_TAB, coordinatorTabAddresses, coordinatorTabTerminals, coordinatorTerminals, foregroundProgram, INTERACTIVE_SHELLS, interactiveShellName, interpretCoordinatorTerminal,
  isIdleInteractiveShell, isLaunchCommand, listSpaces, localProjectSpaces, manySpaces, readCoordinatorTerminal, STATUS_GATED } from './herdr-roster.mjs';
import { FULL_COMMIT, JOB_BRANCH, jobBranchCards, oneLine, parseWorktreeList, readOf, registeredJobWorktrees, sameFolder } from './job-cards.mjs';
import { aclGrantsOthers, changeableAncestor, checkLeadFile, leadStateFolder, lockLeadFile, openLeadFile } from './cap-lock.mjs';
import { awaitRequiredSet, cardIneligibility, defaultRunner, OriginLookupUnavailable, originRepository, parseRequiredReports, publishCheck,
  readCardMarker, readCoordinator, readFetchedSettings, readOrigin, readSettingsAt, redact, requiredCheckArgs, rulesArgs, settingsModeAt, showFirstAmong, SHOW_FIRST, validRules } from './merge-evidence.mjs';
import { coordinatedWatchIsLive, defaultStateDir, platformProcessTable, queueNodeId, SETTLE_AFTER_MS, watchRecordPath } from './merge-watch.mjs';
import { activeCodexJobQuestion } from './owner-menu.mjs';
import { gitExecutable } from './posix-shell.mjs';
import { insideWindowsProfile, isCanonicalLeadFolder, managedPath, readManagedRecordSnapshot, readyBoardOmission, readyOnBoard } from './pre-approved-run.mjs';
import { claudeSessionOf, CODEX_MODELS, coordinatorRuntimesOf, EFFORT_LEVELS, isRecord, jobRuntimeUnder, LOCAL_HERDR_TERMINAL, MODEL_NAME, readSettingsHeader, SETTINGS_PATH } from './runtimes.mjs';
import { isWorkerHome, MACHINE } from './settings-state.mjs';
import { cardRef } from './tracker.mjs';
import { checkoutAtVersion, CODEX_SHARED_CONTRACTS, contractChanges, DELIVERY_LANE_CONTRACT, onReviewedMain, pinCapabilities, queueRecoveryMode, repairWorkflowSnapshot, selectWorkflowVersion, STORE, verifyJobPin, verifyWorkflowSnapshot, workflowDrift, workflowStore } from './workflow-pin.mjs';

export { herdrCommand, homeJobPrompt };
export { deliveryProcessStart };
// home-update.mjs reads the spaces through this module.
export { listSpaces };

/** @typedef {import('./board-claim.mjs').HerdrCommand} HerdrCommand */
/** @typedef {import('./herdr-binding.mjs').CodexBinding} CodexBinding */

const TURNED_OFF = 'HERDR_OFF';

const coordinatorPrompt = (login) => `Coordinate this project from its Herdr space: read .agents/skills/resume/references/herdr-lead.md whole and follow its "Coordinator" section.\n${JSON.stringify({ login })}`;

// What starts the coordinator for `login` on `runtime` with the `model` and `effort` of `coordinator`: the `NAME=value` words of its
// environment, its program and its arguments, the prompt last.
/** @param {string} runtime @param {{ model?: string, effort?: string }} coordinator @param {string} login */
function coordinatorCommand(runtime, { model, effort }, login) {
  const prompt = coordinatorPrompt(login);
  if (runtime === 'antigravity') return { environment: ['FABRAIK_COORDINATED_COORDINATOR=1'], program: 'agy', args: ['--mode', 'auto', '--model', model, '--effort', effort, '-i', prompt] };
  return runtime === 'codex'
    ? { environment: ['FABRAIK_COORDINATED_COORDINATOR=1'], program: 'codex', args: ['--no-daemon', '--enable', 'default_mode_request_user_input', '--', prompt] }
    : { environment: [`ANTHROPIC_MODEL=${model}`, `CLAUDE_CODE_EFFORT_LEVEL=${effort}`, 'FABRAIK_COORDINATED_COORDINATOR=1'],
      program: 'claude', args: ['--permission-mode', 'auto', '--', prompt] };
}

// Runs the coordinator in this terminal, as a Windows Coordinator tab does through `coordinator.mjs launch`: the prompt reaches the
// runtime as one argument, past Herdr's PowerShell wrapping. Returns the runtime's exit status; 1, printed why, where it did not
// run, and 1 where a signal ended it.
/** @param {Record<string, any>} options any because the options are the launcher's injected seams and settings, read by name. */
export function launchCoordinator({ runtime, login, model, effort, env, spawn, print }) {
  const { environment, program, args } = coordinatorCommand(runtime, { model, effort }, login);
  return runWithEnvironment({ environment, program, args, env, spawn, print, refusal: 'Coordinator not started' });
}

// Runs `program` with `args` in this terminal, the `NAME=value` words of `environment` set over `env`. Returns its exit status; 1,
// printed why under `refusal`, where it did not run, and 1 where a signal ended it.
function runWithEnvironment({ environment, program, args, env, spawn, print, refusal }) {
  const words = Object.fromEntries(environment.map((word) => {
    const at = word.indexOf('=');
    return [word.slice(0, at), word.slice(at + 1)];
  }));
  const run = spawn(program, args, { stdio: 'inherit', env: { ...env, ...words } });
  if (run.error) {
    print(`${refusal}: ${program} did not run: ${run.error.message}`);
    return 1;
  }
  return run.status ?? 1;
}

// Starts a job's program in this terminal, as a Windows job tab does through `coordinator.mjs launch-job`: the leading `NAME=value`
// words of `command` are its environment, the next word its program and the rest its arguments. Same returns as launchCoordinator.
/** @param {{ command: string[], env: NodeJS.ProcessEnv, spawn: Function, print: (line: string) => void }} options */
export function launchJob({ command, env, spawn, print }) {
  const marks = command.findIndex((word) => !ENVIRONMENT_WORD.test(word));
  return runWithEnvironment({ environment: command.slice(0, marks), program: command[marks], args: command.slice(marks + 1), env, spawn, print, refusal: 'Job not started' });
}

export { FULL_COMMIT };
// On Windows a launch folder must be a full path naming the root or the worktree; nothing is resolved, so a drive-less or missing folder never matches.
export const sameLaunchFolder = (folder, path, platform) => (platform === 'win32' ? typeof folder === 'string' && normalize(folder).toLowerCase() === path.toLowerCase() : folder === path);
// Whether the Windows folder `folder` is `root` or inside it, compared as resolved paths with case folded.
const insideFolder = (folder, root) => win32.isAbsolute(folder) && (win32.resolve(folder).toLowerCase() + '\\').startsWith(win32.resolve(root).toLowerCase().replace(/\\?$/, '\\'));

// The one local space whose folder is the project's root: `{ space }`, `{ space: undefined }` where there is none, or `{ code }`
// after printing why the project cannot be told from its space.
async function projectSpace({ root, herdrApp, print, platform = process.platform, inventoryFailure = /** @type {string | undefined} */ (undefined) }) {
  let spaces;
  try {
    spaces = await listSpaces(herdrApp);
  } catch (error) {
    print(inventoryFailure ?? /** @type {Error} */ (error).message);
    return { code: 1 };
  }
  const here = localProjectSpaces(spaces, root, platform);
  if (here.length > 1) {
    print(manySpaces(here, root));
    return { code: 1 };
  }
  return { space: here[0] };
}

async function closeStoppedCoordinatorTab(herdrApp, id) {
  const closed = await herdrApp(['do', 'tab.close', '--id', id]);
  if (closed.code !== 0) {
    throw new Error(`herdr-app could not close the stopped ${COORDINATOR_TAB} tab ${id}: ${closed.stderr.trim() || `exit ${closed.code}`}`);
  }
}

// A last-tab close would close the space. Confirm both tab identities before rechecking and closing the original.
async function verifySoleCoordinatorReplacement({ root, herdrApp, hc, platform, spaceId, tabId, terminals, reply }) {
  let opened;
  try {
    opened = JSON.parse(reply);
  } catch {
    throw new Error('herdr-app tab.new returned no readable replacement identity');
  }
  if (opened?.space !== spaceId || typeof opened.tab !== 'string' || !opened.tab || opened.tab === tabId
    || typeof opened.terminal !== 'string' || !opened.terminal) {
    throw new Error('herdr-app tab.new returned no distinct replacement tab and terminal in the original space');
  }

  const spaces = await listSpaces(herdrApp);
  const here = localProjectSpaces(spaces, root, platform);
  if (here.length > 1) throw new Error(manySpaces(here, root));
  const [space] = here;
  if (space?.id !== spaceId || spaces.filter(({ id }) => id === spaceId).length !== 1) {
    throw new Error(`herdr-app ls no longer uniquely identifies the project space ${spaceId}`);
  }
  const coordinatorTabs = space.tabs.filter(({ name }) => name === COORDINATOR_TAB);
  const old = coordinatorTabs.find(({ id }) => id === tabId);
  const replacement = coordinatorTabs.find(({ id }) => id === opened.tab);
  const allTabs = spaces.flatMap(({ tabs }) => tabs);
  if (coordinatorTabs.length !== 2 || !old || !replacement
    || [old, replacement].some(({ id }) => allTabs.filter((tab) => tab.id === id).length !== 1)) {
    throw new Error(`herdr-app ls does not uniquely show both ${COORDINATOR_TAB} tabs ${tabId} and ${opened.tab} in space ${spaceId}`);
  }
  const addresses = coordinatorTabAddresses(old);
  if (addresses.size !== terminals.length || terminals.some(({ address }) => !addresses.has(address))) {
    throw new Error(`herdr-app ls shows different terminals in the original ${COORDINATOR_TAB} tab ${tabId}`);
  }
  const replacementAddresses = coordinatorTabAddresses(replacement);
  if (replacementAddresses.size !== 1 || !replacementAddresses.has(opened.terminal)) {
    throw new Error(`herdr-app ls does not show ${opened.terminal} as the sole terminal in the replacement tab ${opened.tab}`);
  }
  const listedAddresses = allTabs.flatMap(({ terminals }) => Array.isArray(terminals) ? terminals.map((entry) => entry?.terminal) : []);
  if ([...addresses, opened.terminal].some((address) => listedAddresses.filter((listed) => listed === address).length !== 1)) {
    throw new Error('herdr-app ls shows ambiguous original or replacement terminal addresses');
  }
  for (const address of addresses) {
    if ((await readCoordinatorTerminal(hc, address, platform)).running) {
      throw new Error(`the original ${COORDINATOR_TAB} terminal ${address} is now running`);
    }
  }
}

// Opens the coordinator in the project's space as a Coordinator tab, or in a new space named for the folder, using the installed
// runtime chosen for this open or the one saved on fetched main. The listing and the opening share `capLock`, so two opens
// cannot both create a tab. A Coordinator tab with a running or starting program, or one whose process Herdr does not show, is kept; one in which every terminal is positively
// stopped (finished, or a kept shell) is replaced. On `platform` win32 the tab runs `node` on this project's
// `coordinator.mjs launch`, since Herdr wraps a Windows tab's argv in single-quoted PowerShell, which can pass neither
// `/usr/bin/env` nor the prompt's double quotes; a `node` or `root` holding a single quote is refused before any call. Exit 0
// opened; 1 opening or cleanup failed; 3 the Herdr add-on is off on main; 5 a Coordinator tab with a running terminal is already open.
/** @param {{ root: string, login: string, runtimeOverride?: string, git: (args: string[]) => string, herdrApp: HerdrCommand, hc: HerdrCommand, capLock: <T>(work: () => Promise<T>) => Promise<T>, platform?: string, node?: string, print: (line: string) => void }} options */
export async function openCoordinator({ root, login, runtimeOverride, git, herdrApp, hc, capLock, platform = process.platform,
  node = process.execPath, print }) {
  const windows = platform === 'win32';
  const quoted = windows ? [node, root].find((path) => path.includes("'")) : undefined;
  if (quoted !== undefined) {
    print(`Coordinator not opened: ${quoted} holds a single quote, which a Windows Herdr tab cannot pass.`);
    return 1;
  }
  try {
    git(['fetch', '--no-prune', 'origin', 'main']);
  } catch (error) {
    const { status } = /** @type {Error & { status?: number }} */ (error);
    print(`Coordinator not opened: git fetch --no-prune origin main failed${status === undefined ? '' : ` with exit ${status}`}.`);
    return 1;
  }
  let coordinator;
  try {
    coordinator = readCoordinator({ git, herdr: true, includeInstalled: true });
  } catch (error) {
    const { message, code } = /** @type {Error & { code?: string }} */ (error);
    print(`Coordinator not opened: ${message}`);
    return code === TURNED_OFF ? 3 : 1;
  }
  const runtime = runtimeOverride ?? coordinator.runtime;
  if (!coordinatorRuntimesOf(coordinator, coordinator.installed).includes(runtime)) {
    print(`Coordinator not opened: runtime ${runtime} is not installed in the project settings on fetched main.`);
    return 1;
  }
  try {
    return await capLock(async () => {
      let found;
      try {
        found = await coordinatorTerminals({ root, herdrApp, hc, platform, occupancy: true });
      } catch (error) {
        print(/** @type {Error} */ (error).message);
        return 1;
      }
      const { space, tab, terminals } = found;
      const soleTab = tab && space.tabs.length === 1;
      if (tab) {
        if (terminals.length === 0) {
          print(`Coordinator not opened: herdr-app ls lists the ${COORDINATOR_TAB} tab ${tab.id} with no terminal to prove stopped.`);
          return 1;
        }
        if (terminals.some(({ running }) => running)) {
          print(`The ${COORDINATOR_TAB} tab ${tab.id} is already open in space ${space.id}; use it.`);
          return 5;
        }
        if (!soleTab) await closeStoppedCoordinatorTab(herdrApp, tab.id);
      }
      const session = runtime === 'claude' ? claudeSessionOf(coordinator) : coordinator;
      const { environment, program, args } = coordinatorCommand(runtime, session, login);
      const argv = JSON.stringify(windows
        ? [node, win32.join(root, 'scripts', 'coordinator.mjs'), 'launch', '--runtime', runtime, '--login', login,
          ...(runtime === 'codex' ? [] : ['--model', session.model, '--effort', session.effort])]
        : [LAUNCH_PROGRAM, ...environment, program, ...args]);
      const spaceName = windows ? win32.basename(root) : basename(root);
      const opened = await herdrApp(space
        ? ['do', 'tab.new', '--space', space.id, '--name', COORDINATOR_TAB, '--folder', root, '--argv', argv]
        : ['do', 'space.new', '--name', spaceName, '--folder', root, '--tab', COORDINATOR_TAB, '--machine', '', '--argv', argv]);
      if (opened.code !== 0) {
        print(`Coordinator not opened: herdr-app could not open it: ${opened.stderr.trim() || `exit ${opened.code}`}`);
        return 1;
      }
      if (soleTab) {
        try {
          await verifySoleCoordinatorReplacement({ root, herdrApp, hc, platform, spaceId: space.id, tabId: tab.id, terminals, reply: opened.stdout });
          await closeStoppedCoordinatorTab(herdrApp, tab.id);
        } catch (error) {
          print(`Herdr reported that the Coordinator opened. The original tab ${tab.id} was left for cleanup: ${/** @type {Error} */ (error).message}`);
          return 1;
        }
      }
      if (tab) print(`Replaced the ${COORDINATOR_TAB} tab ${tab.id}, in which nothing ran.`);
      print(`Coordinator opened in ${space ? `space ${space.id}` : `a new space named ${spaceName}`}.`);
      return 0;
    });
  } catch (error) {
    print(`Coordinator not opened: ${/** @type {Error} */ (error).message}`);
    return 1;
  }
}

// What the tracker tools take: the raw `gh` the reads run and where the command prints. `readBoard`, for a project a home
// coordinates, reads that project's board identity through the gated `gh`, so a quota refusal there ends the command as any
// other tracker read does, and `cardKinds` gives the kinds its epics are told by, or why they cannot be; without them the
// tools read and judge the configured board.
/** @typedef {{ rawGh: (args: string[]) => string, print: (line: string) => void, readBoard?: (gh: (args: string[]) => string) => import('./board.mjs').BoardIdentity,
 *   cardKinds?: ReturnType<typeof import('./home-project.mjs').localHomeProject>['cardKinds'] }} TrackerTools */

// The card kinds of tools that carry none: the configured board's, judged by the configured kinds.
/** @type {NonNullable<TrackerTools['cardKinds']>} */
const configuredCardKinds = (configured) => ({ kinds: configured });

// The exit a command takes where GitHub refused one of its tracker reads for quota.
const HELD_EXIT = 6;

// `rawGh` through `ghExec`, as `{ gh, check, ended }`. A read GitHub refuses for quota records the reset GitHub named before it
// throws, so a refusal the card detail read swallows into an unavailable entry still leaves the record, and every later read of
// the command throws before it reaches GitHub; nothing is repeated. `gh` is marked `onePagePerRequest`, so the board reader asks
// one page per call and that check runs before each page. `check` throws where a read was refused; `ended(print)` prints the
// reset and returns exit 6, or returns undefined.
/** @param {(args: string[]) => string} rawGh */
function trackerGate(rawGh) {
  /** @type {number | undefined} */
  let until;
  const check = () => {
    if (until !== undefined) throw Object.assign(new Error('GitHub refused a tracker read for quota'), { code: 'TRACKER_HELD', until });
  };
  return {
    gh: Object.assign((args) => {
      check();
      try {
        return ghExec(args, rawGh);
      } catch (error) {
        const { code, resetAt } = /** @type {Error & { code?: string, resetAt?: number }} */ (error);
        if (code === 'GH_QUOTA') until = resetAt;
        throw error;
      }
    }, { onePagePerRequest: true }),
    check,
    ended(print) {
      if (until === undefined) return undefined;
      print(`GitHub refused a coordinator tracker read for quota; repeat it after ${new Date(until).toISOString()}.`);
      return HELD_EXIT;
    },
  };
}

// Listing and launch use the same board walk. Unresolved content makes the whole selection unknown.
/** @param {(args: string[]) => string} gh @param {(line: string) => void} print @param {import('./board.mjs').BoardIdentity | undefined} board
 * @param {import('./board.mjs').CardKinds} kinds */
function startableCards(gh, print, board, kinds) {
  const rows = fetchBoard(gh, { board, kinds });
  if (rows.some(isContentUnresolved)) {
    print('The board read holds unresolved card content, so the startable Ready cards are unknown; ask again.');
    return undefined;
  }
  const candidates = [];
  const omissions = [];
  for (const row of sortForDisplay(rows.filter((item) => item.status === 'Ready'))) {
    const card = normalizeItem(row);
    const reason = readyBoardOmission(card, kinds) || (card.parked && 'parked') || (cardIneligibility(card) && 'proposal');
    if (!reason) {
      candidates.push({ number: card.number, title: card.title });
      continue;
    }
    // Drafts and pull requests have no issue number. Keep free text out of omission lines.
    if (reason === 'unnumbered') {
      const ref = typeof row.id === 'string' && /^[A-Za-z0-9_-]+$/.test(row.id) ? `item ${row.id}` : `board row ${row.boardPosition + 1}`;
      omissions.push({ ref, reason });
    } else {
      omissions.push({ ref: cardRef(card.number), reason });
    }
  }
  return { candidates, omissions, rows };
}

// Prints candidates in build order, then one reason per omitted Ready row. Exit 0; 1 when unknown, a coordinated
// project's unknown card kinds included, refused before any read of its board where its declared kinds, from its clone's
// fetched-main .agents/card-kinds.json or its entry, show them; 6 when GitHub refused a read for quota.
/** @param {TrackerTools} tools */
export async function listCards({ print, ...tracker }) {
  const unknown = (verdict) => print(`The startable Ready cards are unknown: ${oneLine(verdict.unread)}`);
  const before = tracker.cardKinds?.(CONFIGURED_KINDS);
  if (before?.unread !== undefined) {
    unknown(before);
    return 1;
  }
  const gate = trackerGate(tracker.rawGh);
  let cards;
  try {
    const identity = tracker.readBoard?.(gate.gh);
    const verdict = (tracker.cardKinds ?? configuredCardKinds)(CONFIGURED_KINDS, identity);
    if (verdict.unread !== undefined) {
      unknown(verdict);
      return 1;
    }
    cards = startableCards(gate.gh, print, identity, verdict.kinds);
  } catch (error) {
    const ended = gate.ended(print);
    if (ended === undefined) throw error;
    return ended;
  }
  const ended = gate.ended(print);
  if (ended !== undefined) return ended;
  if (!cards) return 1;
  if (cards.candidates.length === 0) print('There is no startable Ready card.');
  for (const { number, title } of cards.candidates) print(`${cardRef(number)} ${title}`);
  for (const { ref, reason } of cards.omissions) print(`Omitted ${ref} (${reason})`);
  return 0;
}

// The Home's own settings decide Herdr and the runtimes for every project it coordinates. `source` names where they were read.
/** @param {{ herdr: boolean, runtimes: readonly string[] }} settings @param {string} source */
function checkMainHerdrSetting({ herdr, runtimes }, source) {
  if (!herdr) throw new Error(`The herdr setting is false or absent on ${source}.`);
  if (!runtimes.includes('claude')) {
    throw new Error(`The runtimes setting on ${source} lists ${runtimes.join(', ')}. Home requires Claude Code.`);
  }
}

function checkEnrollmentBoard(project, gh) {
  const { owner, project: number } = project.board;
  const listedBoard = `${owner} project ${number}`;
  const board = project.readBoard((args) => {
    try {
      return gh(args);
    } catch {
      throw new Error(`The GitHub board owner type is unavailable for ${listedBoard}.`);
    }
  });
  const fieldsUnavailable = () => new Error(`The GitHub board fields are unavailable for ${listedBoard}.`);
  let reply;
  try {
    reply = JSON.parse(gh(['api', 'graphql', '--raw-field', `query=${boardFieldsQuery(board)}`]));
  } catch {
    throw fieldsUnavailable();
  }
  if (reply?.errors !== undefined) throw fieldsUnavailable();
  try {
    const { project: { fields } } = assertProject(reply, owner, number, board.ownerType);
    assertFieldSchema(fields);
  } catch (error) {
    throw new Error(`${listedBoard}: ${reasonOf(error)}`);
  }
}

// The card kinds the project declares, from its clone's fetched-main .agents/card-kinds.json or else its entry, refused with
// their cause where they cannot be used; types only on an organization's board. `ignoredEntry` is called where the file is read
// and the entry records cardKinds too.
/** @param {ReturnType<typeof import('./home-project.mjs').readEnrollmentProject>} project @param {(args: string[]) => string} gh
 * @param {() => void} ignoredEntry */
function checkEnrollmentCardKinds(project, gh, ignoredEntry) {
  const declared = project.declaredCardKinds();
  if (declared.unread !== undefined) throw new Error(declared.unread);
  if (declared.source === 'file' && project.cardKinds !== undefined) ignoredEntry();
  if (declared.kinds.types !== undefined && project.readBoard(gh).ownerType !== 'organization') {
    const declaring = declared.source === 'file' ? "The clone's fetched main .agents/card-kinds.json" : "The entry's cardKinds";
    throw new Error(`${declaring} declares types, which only an organization's board has.`);
  }
}

/** @param {{ root: string, herdrApp: HerdrCommand, hc: HerdrCommand, print: (line: string) => void }} options */
async function enrollmentWarnings({ root, herdrApp, hc, print }) {
  const unavailable = 'WARN Herdr warnings unavailable. The local project inventory could not be verified.';
  let spaces;
  let space;
  const platform = process.platform;
  try {
    spaces = await listSpaces(herdrApp);
    const here = localProjectSpaces(spaces, root, platform);
    if (here.length > 1) throw new Error();
    [space] = here;
  } catch {
    print(unavailable);
    return;
  }
  if (!space) return;

  let incomplete = false;
  try {
    const { terminals } = await coordinatorTabTerminals({ spaces, coordinatorSpace: space, hc, platform });
    if (terminals.some(({ state, running }) => state === 'live' && running)) {
      print('WARN A Coordinator is running in the project’s own Herdr space.');
    }
  } catch {
    incomplete = true;
  }
  try {
    const jobs = await jobTerminals(hc, ['fabraik.role=job', `fabraik.space=${space.id}`], true);
    for (const { address, state } of jobs) {
      const codex = await readRecord(hc, address, 'identify the retained job runtime', (native) => {
        if (native.address !== address || native.state !== state || !['live', 'finished'].includes(state)
          || native.labels?.['fabraik.role'] !== 'job' || native.labels['fabraik.space'] !== space.id) throw new Error();
        return isCodexJobRecord({ native });
      });
      if (!codex) continue;
      print('WARN The project’s Herdr space has a retained Codex job.');
      break;
    }
  } catch {
    incomplete = true;
  }
  if (incomplete) print(unavailable);
}

/** @param {{ readProject: () => ReturnType<typeof import('./home-project.mjs').readEnrollmentProject>, gh: (args: string[]) => string,
 *   herdrApp: HerdrCommand, hc: HerdrCommand, print: (line: string) => void }} options */
export async function checkEnrollment({ readProject, gh, herdrApp, hc, print }) {
  let failed = false;
  /** @template T @param {string} label @param {() => T} probe */
  const check = (label, probe) => {
    try {
      const result = probe();
      print(`PASS ${label}`);
      return result;
    } catch (error) {
      failed = true;
      const detail = diagnosticDetail(reasonOf(error));
      print(`FAIL ${label}. ${detail}`);
    }
  };
  const project = check('Home list entry', readProject);
  const listed = () => {
    if (!project) throw new Error('Unavailable without a verified Home list entry.');
    return project;
  };
  const origin = check('Clone origin', () => listed().checkClone());
  check('Repository ID', () => {
    if (origin === undefined) throw new Error('Unavailable without a verified clone origin.');
    listed().checkRepositoryId(gh, origin);
  });
  check('Claude Code', () => {
    const probe = spawnSync('claude', ['--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5_000, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 });
    if (probe.status !== 0 || !/\b\d+\.\d+\.\d+\b/.test(probe.stdout)) throw new Error('Could not read a version from claude --version.');
  });
  check('Main Herdr setting', () => checkMainHerdrSetting(listed().readPolicy(), "the Home's fetched main"));
  check('Board schema', () => checkEnrollmentBoard(listed(), gh));
  let ignoredEntry = false;
  check('Card kinds', () => {
    if (origin === undefined) throw new Error('Unavailable without a verified clone origin.');
    checkEnrollmentCardKinds(listed(), gh, () => { ignoredEntry = true; });
  });
  if (ignoredEntry) print("WARN The entry's cardKinds is ignored: the clone's fetched main declares .agents/card-kinds.json. Remove cardKinds from the entry.");
  check('Folder key', () => {
    const { key, sharedKey, placement } = listed();
    if (placement) throw new Error(placement);
    if (!key) throw new Error('The listed clone folder does not produce a project key.');
    if (sharedKey) throw new Error(`The key "${key}" belongs to another coordinated project. Rename a clone folder.`);
  });
  if (project) await enrollmentWarnings({ root: project.root, herdrApp, hc, print });
  else print('WARN Herdr warnings unavailable without a verified Home list entry.');
  return failed ? 1 : 0;
}

// What the reviewed commit of the Home at `home` says of a worker whose Home is at `workerHome`: the `commit`, its coordinated
// `projects` with their worker paths, and its `settings`. Worker paths are compared as text, since this machine cannot resolve them.
/** @param {{ git: (args: string[]) => string, home: string, workerHome: string }} options */
export function readReviewedHome({ git, home, workerHome }) {
  // A Git older than 2.45 refuses the option and ignores GIT_NO_LAZY_FETCH, so it is refused before any read of a Home object.
  try {
    git(['--no-lazy-fetch', 'version']);
  } catch {
    throw new Error('Git 2.45 or later is needed on this machine, so that reading the Home fetches nothing.');
  }
  const commit = selectWorkflowVersion({ cwd: home });
  const settings = treeEntry(git, commit, SETTINGS_PATH);
  if (settings && !['100644', '100755'].includes(settings.mode)) throw new Error(`${commit}:${SETTINGS_PATH}: the settings are not a regular file`);
  return {
    commit,
    projects: committedCoordinatedProjects(git, commit, workerHome, (path) => path),
    settings: readSettingsHeader(settings && git(['cat-file', 'blob', settings.object]), SETTINGS_PATH),
  };
}

/** @typedef {(args: string[]) => { status?: number | null, stdout?: string }} FinishedHerdrCommand */

// The JSON one finished `hc` run printed. A parse error quotes its input, so the refusal is fixed text.
/** @param {ReturnType<FinishedHerdrCommand>} run @param {string} what */
function hcReply({ status, stdout }, what) {
  if (status !== 0) throw new Error(`hc could not ${what}.`);
  try {
    return JSON.parse(/** @type {string} */ (stdout));
  } catch {
    throw new Error(`hc gave no JSON reply when asked to ${what}.`);
  }
}

// The `hc` words that run the command `words` on `machine`, which may take `timeout` seconds and gets the NAME=value words of `env`.
/** @param {string} machine @param {string[]} words @param {{ timeout?: number, env?: string[] }} [options] */
const workerCommand = (machine, words, { timeout = 30, env = [] } = {}) =>
  ['exec', '--on', machine, '--json', '--timeout', String(timeout), ...env.flatMap((word) => ['--env', word]), '--', ...words];

// What `tool` printed on the worker, from the finished `hc` run of its workerCommand: `stdout` as text, and `stderr` as the base64
// hc sent, which only tells whether there was any. No refusal carries the worker's text.
/** @param {ReturnType<FinishedHerdrCommand>} run @param {string} tool */
function workerOutput(run, tool) {
  const reply = hcReply(run, `run ${tool} on the worker`);
  if (reply?.timed_out !== false) throw new Error(`The worker's ${tool} command timed out.`);
  if (reply.signal !== null) throw new Error(`A signal ended the worker's ${tool} command.`);
  if (reply.code !== 0) throw new Error(`The worker's ${tool} command failed${Number.isInteger(reply.code) ? ` with exit code ${reply.code}` : ''}.`);
  if (reply.truncated !== false) throw new Error(`The output of the worker's ${tool} command was cut short.`);
  const stdout = Buffer.from(String(reply.stdout), 'base64');
  // Decoding skips characters that are not base64, so only the same text encoded again proves it whole.
  if (stdout.toString('base64') !== reply.stdout) throw new Error(`The output of the worker's ${tool} command is not valid base64.`);
  const text = stdout.toString('utf8');
  // Decoding replaces bytes that are not UTF-8, so the same proof applies.
  if (!Buffer.from(text, 'utf8').equals(stdout)) throw new Error(`The output of the worker's ${tool} command is not valid UTF-8.`);
  return { stdout: text, stderr: reply.stderr };
}

// Runs one command on `machine` (see workerCommand) and returns its workerOutput.
/** @param {FinishedHerdrCommand} hc @param {string} machine @param {Parameters<typeof workerCommand>[2]} [options] */
const workerReader = (hc, machine, options) => (/** @type {string[]} */ words) => workerOutput(hc(workerCommand(machine, words, options)), words[0]);

// The tools a worker needs, each with the lowest version it may have where one is set.
/** @type {[string, number[]?][]} */
const WORKER_TOOLS = [['git', [2, 45, 0]], ['node', [26, 15, 1]], ['gh'], ['claude']];

// Node.js marks a prerelease with `-` after the number, and Git with `.rc`. A prerelease comes before the version it names.
/** @param {ReturnType<typeof workerReader>} read @param {string} tool @param {number[]} [floor] */
function checkWorkerTool(read, tool, floor) {
  const match = /(\d+)\.(\d+)\.(\d+)(-|\.rc)?/.exec(read([tool, '--version']).stdout);
  if (!match) throw new Error(`Could not read a version from ${tool} --version on the worker.`);
  if (!floor) return;
  const version = match.slice(1, 4).map(Number);
  const prerelease = match[4] !== undefined;
  const differs = version.findIndex((part, index) => part !== floor[index]);
  if (differs === -1 ? prerelease : version[differs] < floor[differs]) {
    throw new Error(`The worker has ${prerelease ? 'a prerelease of ' : ''}${tool} ${version.join('.')}; it needs ${floor.join('.')} or later.`);
  }
}

// Proves `folder` is the top of a clone with its own .git folder.
/** @param {(folder: string, args: string[]) => { stdout: string }} gitIn @param {string} folder */
function checkWorkerClone(gitIn, folder) {
  const [top, gitDir, common] = gitIn(folder, ['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-dir', '--git-common-dir'])
    .stdout.split('\n');
  if (top !== folder) throw new Error(`${folder} on the worker is not the real top folder of a clone.`);
  if (gitDir !== `${folder}/.git`) throw new Error(`${folder} on the worker does not use its own .git folder.`);
  if (common !== `${folder}/.git`) throw new Error(`${folder} on the worker shares another repository's Git folder.`);
}

// The check and cause that each code of reportHome in worker-home.mjs stands for.
/** @type {Map<unknown, { check: string, cause: string }>} */
const HOME_REFUSALS = new Map([
  ['platform', { check: 'git', cause: 'The worker is neither Linux nor macOS, or has no Git 2.45 or later in /usr/bin, /bin, /usr/local/bin or /opt/homebrew/bin.' }],
  ['home-commit', { check: 'checkout', cause: "The worker's Home is not its own checkout on main, or its fetched origin/main does not hold both its commit and the reviewed one." }],
  ['home-differs', { check: 'checkout', cause: "The worker's Home differs from the reviewed commit in a script, hook, permission, seat, setting, project list, or ignore or attribute file, or one of those files could not be verified." }],
  ['home-changed', { check: 'clean', cause: "The worker's Home has changes or a submodule, or could not be read completely." }],
  ['internal', { check: 'checkout', cause: "The check of the worker's Home met an unexpected error." }],
]);

// The check and cause of each refusal this machine itself gives a Home check. A worker that answers one of these codes gave no usable reply.
/** @type {Map<unknown, { check: string, cause: string }>} */
const HOME_ANSWER_REFUSALS = new Map([
  ['home-program', { check: 'checkout', cause: "The reviewed commit's scripts/lib/worker-home.mjs could not be read on this machine." }],
  ['home-reply', { check: 'checkout', cause: "The check of the worker's Home gave no usable reply." }],
  ['home-head', { check: 'checkout', cause: "The check of the worker's Home gave no usable commit." }],
  ['home-unheld', { check: 'checkout', cause: "The worker's Home is at a commit that the fetched origin/main of this machine's Home does not hold. Fetch origin here, then run the check again." }],
]);

// Judges the worker's Home against `judged` with the worker-home.mjs of the reviewed `commit`, run there. It returns the `head` the Home is
// at where it is sound and this machine's Home holds that commit on its reviewed main, else the refusal's `code`, a key of one of the two maps
// above and never other text of the worker. prepareWorker sends its own call, because there a failure before the worker is asked has another code.
/** @param {{ git: (args: string[]) => string, home: string, hc: FinishedHerdrCommand, machine: string, workerHome: string, commit: string, judged: string }} options
 * @returns {{ code: string, head?: undefined } | { code?: undefined, head: string }} */
function confirmWorkerHome({ git, home, hc, machine, workerHome, commit, judged }) {
  let text;
  try {
    text = git(['cat-file', 'blob', `${commit}:scripts/lib/worker-home.mjs`]);
  } catch {
    return { code: 'home-program' };
  }
  const request = randomUUID();
  // The timeout stays below the 120 seconds runCommand allows the whole call.
  const { stdout, stderr } = workerReader(hc, machine, { timeout: 90, env: PREPARATION_ENV })(['node', '--input-type=module', '--eval',
    `${text}\nreportHome(...process.argv.slice(1));\n`, request, workerHome, judged]);
  let reply;
  try {
    reply = JSON.parse(stdout);
  } catch {
    // Refused below, as any reply that answers no request.
  }
  if (stderr !== '' || reply?.request !== request || (reply.code !== null && !HOME_REFUSALS.has(reply.code))) return { code: 'home-reply' };
  if (reply.code !== null) return { code: reply.code };
  if (typeof reply.head !== 'string' || !FULL_COMMIT.test(reply.head)) return { code: 'home-head' };
  try {
    if (onReviewedMain({ cwd: home, commit: reply.head })) return { head: reply.head };
  } catch {
    // Git cannot compare a commit this machine does not hold.
  }
  return { code: 'home-unheld' };
}

const sameGitHubName = (name, other) => name.toLowerCase() === other.toLowerCase();

// What the words after `check-worker` ask for, or undefined for any other shape.
/** @param {string[]} words @returns {{ project: string, machine: string, workerHome: string } | undefined} */
export function parseWorkerCheck(words) {
  const [projectFlag, project, machineFlag, machine, homeFlag, workerHome] = words;
  if (words.length === 6 && projectFlag === '--project' && checkableProjectName(project) && machineFlag === '--machine' && MACHINE.test(machine)
    && homeFlag === '--home' && isWorkerHome(workerHome)) {
    return { project, machine, workerHome };
  }
  return undefined;
}

// What the words after `prepare-worker` ask for, or undefined for any other shape.
/** @param {string[]} words @returns {{ project: string, card: number } | undefined} */
export function parseWorkerPreparation(words) {
  const [projectFlag, project, card] = words;
  if (words.length === 3 && projectFlag === '--project' && checkableProjectName(project) && /^[1-9]\d*$/.test(card) && Number.isSafeInteger(Number(card))) {
    return { project, card: Number(card) };
  }
  return undefined;
}

// Whether `machine`, whose Home is at `workerHome`, can take a Claude Code job of `project`. It prints one JSON line and returns 0
// when ready, else 1 with the first `check` that failed and its `cause`, which never holds the worker's text. `readHome` gives
// readReviewedHome's result, `home` is this machine's Home, which `git` reads, and `gh` reads GitHub on this machine. Everything it runs
// on the worker is a read.
/** @param {{ readHome: () => ReturnType<typeof readReviewedHome>, git: (args: string[]) => string, home: string, project: string, machine: string,
 *   workerHome: string, hc: FinishedHerdrCommand, gh: (args: string[]) => string, print: (line: string) => void, platform: NodeJS.Platform }} options */
export function checkWorker({ readHome, git: homeGit, home, project, machine, workerHome, hc, gh, print, platform }) {
  const subject = { machine, project, runtime: 'claude' };
  const read = workerReader(hc, machine);
  const gitIn = (folder, args) => read(['git', '-C', folder, '--no-lazy-fetch', '--no-optional-locks', ...args]);
  let check = 'home';
  try {
    if (platform === 'win32') throw new Error('check-worker does not run on Windows.');
    const { commit, projects, settings } = readHome();

    check = 'entry';
    const entry = projects.find(({ name }) => name === project);
    if (!entry) throw new Error('The reviewed project list does not mark this project "coordinated": true.');
    if (entry.repositoryId === undefined) throw new Error('The project\'s entry records no repositoryId.');
    if (!portableProjectName(project)) throw new Error('The project\'s name cannot be a folder name on every machine.');
    const clone = `${workerHome}/projects/${project}`;
    if (entry.path !== clone) throw new Error(`The project's entry does not place its clone at ${clone}; record its path as projects/${project}.`);

    check = 'settings';
    checkMainHerdrSetting(settings, "the Home's reviewed commit");

    check = 'machine';
    const machines = hcReply(hc(['machine', 'ls', '--json']), 'list its machines')?.machines;
    if (!Array.isArray(machines)) throw new Error('hc gave no list of machines.');
    const named = machines.filter((row) => row?.name === machine);
    if (named.length !== 1) throw new Error(`hc lists ${named.length} machines named ${machine}; exactly one is needed.`);
    if (named[0].state !== 'connected') throw new Error(`hc does not show ${machine} as connected.`);

    for (const [tool, floor] of WORKER_TOOLS) {
      check = tool;
      checkWorkerTool(read, tool, floor);
    }

    check = 'checkout';
    const { code } = confirmWorkerHome({ git: homeGit, home, hc, machine, workerHome, commit, judged: commit });
    const refusal = HOME_REFUSALS.get(code) ?? HOME_ANSWER_REFUSALS.get(code);
    if (refusal) {
      check = refusal.check;
      throw new Error(refusal.cause);
    }

    check = 'clone';
    checkWorkerClone(gitIn, clone);

    check = 'repository';
    const git = (args) => gitIn(clone, args).stdout;
    const origin = readOrigin({ git });
    if (!sameGitHubName(deliveryOriginSlug(origin), entry.repository)) throw new Error(`The worker's clone has another origin than ${entry.repository}.`);
    // The worker's own text could hold a token, and a program's arguments are visible to others on this machine.
    const repository = originRepository({ git: () => `https://github.com/${entry.repository}.git`, exec: gh });
    if (!sameGitHubName(repository.nameWithOwner, entry.repository)) throw new Error(`GitHub gives the clone's origin another name than ${entry.repository}.`);
    if (repository.id !== entry.repositoryId) throw new Error("GitHub gives the clone's origin another ID than the entry's repositoryId.");

    check = 'account';
    const localLogin = readGitHubLogin(gh);
    if (localLogin === null) throw new Error('The GitHub account signed in on this machine could not be read.');
    const workerLogin = readGitHubLogin((args) => read(['gh', ...args, '--hostname', 'github.com']).stdout);
    if (workerLogin === null) throw new Error('The GitHub account signed in on the worker could not be read.');
    if (!sameGitHubName(workerLogin, localLogin)) throw new Error('The worker is signed in to another GitHub account than this machine.');

    print(JSON.stringify({ ...subject, ready: true, commit }));
    return 0;
  } catch (error) {
    print(JSON.stringify({ ...subject, ready: false, check, cause: diagnosticDetail(reasonOf(error)) }));
    return 1;
  }
}

// Keeps inherited Node settings from acting before the sent text runs. They are NODE_STARTUP_SETTINGS of resume-start.mjs but
// for NODE_REPL_EXTERNAL_MODULE, which has no effect on `--eval`, and are repeated because importing that module would add it to every
// copy list that holds this one.
const PREPARATION_ENV = ['NODE_NO_WARNINGS=1', 'NODE_OPTIONS=', 'NODE_PATH=', 'NODE_COMPILE_CACHE=', 'NODE_V8_COVERAGE=', 'NODE_REDIRECT_WARNINGS='];
// The refusal codes a worker may send; the others are this machine's own.
const PREPARATION_REFUSALS = ['platform', 'github-cli', 'home-fetch', 'home-commit', 'home-differs', 'home-changed', 'pin-damaged', 'pin-failed', 'internal', 'clone', 'destination',
  'branch', 'npm-scripts', 'clone-fetch'];

// Whether the worker the lead file places `project` on is ready for the job of `card`, which a verified copy of the Home's reviewed
// commit on that worker decides, once the worker has fetched from this Home's own address; this Home must also hold the commit the worker's
// Home is at on its fetched main. It prints one JSON line and returns 0 when ready, else 1 with a refusal `code` alone, since a cause or the
// worker's text may hold a credential. `home` is this machine's Home, `git` reads it, and `readHome` gives readReviewedHome's result for the
// worker's Home path.
/** @param {{ readFleet: () => import('./settings-state.mjs').Fleet, readHome: (workerHome: string) => ReturnType<typeof readReviewedHome>,
 *   git: (args: string[]) => string, home: string, project: string, card: number, hc: FinishedHerdrCommand, print: (line: string) => void,
 *   platform: NodeJS.Platform }} options */
export function prepareWorker({ readFleet, readHome, git, home, project, card, hc, print, platform }) {
  /** @type {string | null} */
  let machine = null;
  const report = (/** @type {object} */ verdict) => print(JSON.stringify({ machine, project, runtime: 'claude', card, ...verdict }));
  let code = 'platform';
  try {
    if (platform !== 'darwin' && platform !== 'linux') throw new Error('prepare-worker runs only on macOS and Linux.');

    code = 'lead';
    const { placement, homes } = readFleet();
    machine = placement.get(project) ?? null;
    const workerHome = machine === null ? undefined : homes.get(machine);
    if (machine === null || workerHome === undefined) throw new Error('The lead file gives no worker Home for this project.');

    code = 'reviewed-home';
    const { commit, projects, settings } = readHome(workerHome);
    checkMainHerdrSetting(settings, "the Home's reviewed commit");
    // The entry conditions of checkWorker, repeated because it names each one's cause and this command prints none.
    const entry = projects.find(({ name }) => name === project);
    if (!entry || entry.repositoryId === undefined || !portableProjectName(project) || entry.path !== `${workerHome}/projects/${project}`) {
      throw new Error('The reviewed project list does not coordinate this project at its worker path.');
    }

    code = 'capability';
    if (!pinCapabilities({ cwd: home, commit }).has('worker-job')) throw new Error('The reviewed commit declares no worker jobs.');

    code = 'reviewed-home';
    const address = readOrigin({ git });
    if (!githubRepositoryOf(address)) throw new Error("The Home's origin is no GitHub address over HTTPS or SSH.");
    const text = git(['cat-file', 'blob', `${commit}:scripts/lib/worker-home.mjs`]);

    code = 'worker';
    const request = randomUUID();
    // The timeout stays below the 120 seconds runCommand allows the whole call.
    const { stdout, stderr } = workerReader(hc, machine, { timeout: 90, env: PREPARATION_ENV })(['node', '--input-type=module', '--eval',
      `${text}\nawait reportPreparation(...process.argv.slice(1));\n`, request, address, workerHome, project, String(card), commit]);
    if (stderr !== '') throw new Error('The worker printed an error.');
    const reply = JSON.parse(stdout);
    if (reply.request !== request) throw new Error('The worker answered another request.');
    if (reply.ready === false && PREPARATION_REFUSALS.includes(reply.code)) {
      code = reply.code;
      throw new Error('The worker is not ready.');
    }
    const { homeMain, cloneMain } = reply;
    if (reply.ready !== true || reply.commit !== commit || ![homeMain, cloneMain].every((id) => typeof id === 'string' && FULL_COMMIT.test(id))) {
      throw new Error('The worker gave no valid verdict.');
    }

    // The worker's own fetched main could be made to hold any commit. A commit this Home does not have throws here.
    code = 'home-commit';
    if (!onReviewedMain({ cwd: home, commit: homeMain })) throw new Error("The worker's Home is at a commit this Home's fetched main does not hold.");
    report({ ready: true, commit, homeMain, cloneMain });
    return 0;
  } catch {
    report({ ready: false, code });
    return 1;
  }
}

// A Coordinator can keep its native tab in another space. Its exact running record supplies the launch root.
async function verifySweepCoordinator({ root, herdrApp, hc, parent }) {
  const refuse = () => new Error('HC_TERMINAL_ID does not identify the sole running Coordinator launched from this integration root');
  if (!LOCAL_HERDR_TERMINAL.test(parent ?? '')) throw refuse();
  const spaces = await listSpaces(herdrApp);
  const tabs = spaces.flatMap((space) => space.tabs.map((tab) => ({ space, tab })));
  if (tabs.some(({ tab }) => !Array.isArray(tab.terminals))
      || tabs.flatMap(({ tab }) => tab.terminals).filter(({ terminal }) => terminal === parent).length !== 1) throw refuse();
  const running = [];
  for (const { space, tab } of tabs) {
    if (space.machine !== null || tab.name !== COORDINATOR_TAB) continue;
    for (const address of coordinatorTabAddresses(tab)) {
      const terminal = await readRecord(hc, address, 'verify the running Coordinator and launch folder', (record) => {
        if (record?.address !== address || typeof record.cwd !== 'string') throw refuse();
        return sameLaunchFolder(record.cwd, root, process.platform) ? interpretCoordinatorTerminal(address, record) : undefined;
      });
      if (terminal?.hidden) throw new Error(hiddenCause(address));
      if (terminal?.running) running.push({ terminal, tab, space });
    }
  }
  const [match] = running;
  if (running.length !== 1 || match.terminal.address !== parent || !match.tab.id || !match.space.id
      || tabs.filter(({ tab }) => tab.id === match.tab.id).length !== 1
      || spaces.filter(({ id }) => id === match.space.id).length !== 1
      || ![...COORDINATOR_PROGRAMS.values()].includes(match.terminal.runtime ?? COORDINATOR_PROGRAMS.get(match.terminal.foregroundName))) throw refuse();
  const { terminals, hiddenFinished } = await jobTerminalListing(hc, [], true);
  const listed = terminals.filter(({ address }) => address === parent);
  if (hiddenFinished !== 0 || listed.length !== 1 || listed[0].state !== match.terminal.state
      || !sameLaunchFolder(listed[0].cwd, root, process.platform)
      || listed[0].created_ms !== undefined && listed[0].created_ms !== match.terminal.createdMs) throw refuse();
}

// The sweep's one reader of a live job record: `undefined` keeps the job, a function is the check to repeat immediately
// before the stop. A job Herdr shows with no foreground is admitted only as a Codex job of a verified merged pull request
// whose process `proveCodexProcess` proves against the witnessed thread and the record's Codex home.
export function sweepStopAllowed(raw, witness, selector, proveCodexProcess) {
  if (raw?.state !== 'live') return undefined;
  const { runtime } = witness;
  try {
    if (raw.foreground == null) {
      if (selector?.cls !== 'merged-pr') return undefined;
      if (classifyTerminal(raw).activity !== 'hidden' || !hiddenCodexJob(raw)) return undefined;
      if (runtime !== 'codex') return undefined;
      if (raw.status?.app !== 'codex') return undefined;
      if (!['idle', 'done'].includes(raw.status.state)) return undefined;
      const codexHome = raw.labels?.['fabraik.codexhome'];
      if (typeof codexHome !== 'string' || codexHome === '') return undefined;
      const reverify = proveCodexProcess({ native: raw, codexHome, thread: witness.sessionId });
      return typeof reverify === 'function' ? reverify : undefined;
    }
    const terminal = interpretCoordinatorTerminal(raw.address, raw);
    const statusApp = runtime === 'claude' ? 'claude-code' : runtime;
    if (terminal.running && raw.foreground.name === runtime && raw.status?.app === statusApp
        && ['idle', 'done'].includes(raw.status.state)) return () => {};
    return !terminal.running && isRestoredShell(raw.argv) && raw.foreground.pid === raw.pid ? () => {} : undefined;
  } catch {
    return undefined;
  }
}

// A worker never supplies diagnostic text. A timed-out or malformed answer may follow a partial removal.
const WORKER_HOLDS = new Map([
  ['platform', 'the worker platform or Git is unsupported'], ['clone', 'the project clone failed preflight'],
  ['home-commit', 'the worker Home or the launch commit is not on reviewed main'],
  ['home-unheld', 'the worker Home or the launch commit is not on reviewed main'],
  ['home-differs', 'a guard file of the worker Home could not be verified'], ['home-changed', 'the worker Home changed'],
  ['pin-damaged', 'the launch pin is missing or damaged'], ['pin-failed', 'the launch pin could not be verified'],
  ['lock', 'cleanup is already running'], ['witness', 'the original worker startup witness is missing or conflicts'],
  ['delivery', 'the GitHub account, claim, closed card or merged pull request could not be verified'],
  ['generation', 'the original terminal generation could not be confirmed'], ['activity', 'the job is not ready to stop'],
  ['checkout', 'the checkout is dirty, changed or could not be verified'], ['checkpoint', 'the saved cleanup proof conflicts or could not be written'],
  ['stop', 'the job stop could not be confirmed'], ['remove', 'worktree removal could not be confirmed'],
  ['branch', 'branch removal could not be confirmed'], ['terminal', 'terminal removal could not be confirmed'],
]);

async function sweepWorker({ root, project, git, fleet, workerReads, workerExec, authorize, print }) {
  let machine;
  let cause = 'the worker placement could not be read';
  let held = false;
  const hold = (reason, card = '') => {
    held = true;
    print(`cleanup sweep: worker ${machine ?? 'unknown'}${card}: held: ${reason}.`);
  };
  try {
    const lead = fleet();
    machine = lead.placement.get(project);
    if (!machine || machine === 'local') return false;
    const home = lead.homes.get(machine);
    if (!home) throw new Error();
    cause = 'the reviewed Home and current project placement could not be confirmed';
    const { commit, projects, settings } = readReviewedHome({ git, home: root, workerHome: home });
    checkMainHerdrSetting(settings, 'the reviewed Home');
    const entry = projects.find(({ name }) => name === project);
    const clone = join(root, 'projects', project);
    const local = launchableEntryAt(root, clone, settings.runtimes);
    if (!entry || entry.path !== `${home}/projects/${project}` || local.name !== project
        || !isDeepStrictEqual(projectIdentity({ ...entry, path: clone }), projectIdentity(local))
        || !pinCapabilities({ cwd: root, commit }).has('worker-job')) throw new Error();
    const { repositoryId } = local;
    const state = await workerJobs([machine], workerReads);
    const { jobs, unknown } = /** @type {WorkerState} */ (state.get(machine));
    if (unknown !== undefined) {
      hold(unknown);
      return true;
    }
    const read = workerReader(workerExec, machine, { timeout: 90, env: PREPARATION_ENV });
    const hc = workerReads.hc(WORKER_READ_MS);
    for (const job of jobs.filter(({ repository }) => repository === repositoryId || repository === undefined)) {
      const card = Number(job.name);
      const label = Number.isSafeInteger(card) ? ` #${card}` : '';
      try {
        cause = 'the job inventory or launch is ambiguous';
        if (!label || !job.repository) throw new Error();
        const { record } = await readJob(hc, job.address);
        if (!workerMayRetire(record, 'darwin')) {
          if (record.state !== 'live' || record.status?.state !== 'working') hold(WORKER_HOLDS.get('activity'), label);
          continue;
        }
        const address = job.address.slice(machine.length + 1);
        // The worker supplies this label, so nothing uses it before all three checks pass.
        const launch = record.labels['fabraik.workflow'];
        if (!FULL_COMMIT.test(launch) || !onReviewedMain({ cwd: root, commit: launch })
            || !pinCapabilities({ cwd: root, commit: launch }).has('worker-job')) throw new Error();
        const expected = checkedWorkerLaunch({ ...record, address }, { address, home, project, repositoryId, card, commit: launch });
        const { records } = await cardRecords(hc, { repositoryId, card, worker: machine });
        const { records: own } = await cardRecords(workerOwnList(hc, machine), { repositoryId, card });
        if (records?.length !== 1 || own?.length !== 1 || records[0].address !== job.address || own[0].address !== address
            || ![records[0], own[0]].every((row) => row.live === job.live && row.live === (record.state === 'live')
              && row.name === record.name && row.cwd === home)) throw new Error();
        cause = 'the reviewed Home and current project placement could not be confirmed';
        const { code, head } = confirmWorkerHome({ git, home: root, hc: workerExec, machine, workerHome: home, commit, judged: launch });
        if (code !== undefined) {
          hold(WORKER_HOLDS.get(code) ?? cause, label);
          continue;
        }
        cause = 'the Coordinator or placement changed before retirement';
        const text = git(['cat-file', 'blob', `${commit}:scripts/lib/worker-home.mjs`]);
        await authorize();
        const current = fleet();
        if (current.placement.get(project) !== machine || current.homes.get(machine) !== home || selectWorkflowVersion({ cwd: root }) !== commit) throw new Error();
        cause = 'retirement could not be confirmed, check the worker before retrying';
        const request = randomUUID();
        const { stdout, stderr } = read(['node', '--input-type=module', '--eval', `${text}\nawait reportRetirement(...process.argv.slice(1));\n`,
          request, home, project, String(card), launch, head, JSON.stringify(expected)]);
        const reply = JSON.parse(stdout);
        if (stderr !== '' || reply.request !== request) throw new Error();
        if (reply.retired === true) print(`cleanup sweep: worker ${machine}${label}: retired.`);
        else hold(WORKER_HOLDS.get(reply.code) ?? cause, label);
      } catch {
        hold(cause, label);
      }
    }
  } catch {
    hold(cause);
  }
  return held;
}

/** @param {{ root: string, project?: string, fleet?: () => import('./settings-state.mjs').Fleet, workerReads?: WorkerReads, workerExec?: FinishedHerdrCommand, git: (args: string[]) => string, herdrApp: HerdrCommand, hc: HerdrCommand, recheck?: () => Promise<void>, parent?: string, print: (line: string) => void, proveCodexProcess: (proof: { native: Record<string, unknown>, codexHome: string, thread: string }) => unknown }} options */
export async function sweepCoordinator({ root, project, fleet, workerReads, workerExec, git, herdrApp, hc, parent, print, proveCodexProcess, recheck }) {
  if (longRealpath(root) !== root) throw new Error('run sweep from the canonical integration root');
  integrationGitDir(root, git);
  const seams = jobSeams();
  if (!seams) throw new Error('Git is unavailable for cleanup');
  const authorize = async () => {
    await recheck?.();
    return verifySweepCoordinator({ root, herdrApp, hc, parent });
  };
  const result = await sweepJobs(seams, { root, project, authorize,
    liveStopAllowed: (raw, witness, selector) => sweepStopAllowed(raw, witness, selector, proveCodexProcess) });
  for (const line of result.lines) print(line);
  if (project && fleet && workerReads && workerExec && (result.exitCode === 0 || result.exitCode === 4)) {
    const held = await sweepWorker({ root, project, git, fleet, workerReads, workerExec, authorize, print });
    if (held && !recheck && !result.exitCode) return 4;
  }
  return result.exitCode;
}

const WAKE_LINE = 'A card moved to Ready.';
const JOB_QUESTION_WAKE = 'A job is waiting for an answer in the queue.';

// What a running terminal is: its runtime where it runs under the Windows launcher and Herdr reports its status, else the
// runtime its foreground runs, else its foreground.
const programOf = ({ runtime, status, foregroundName }) => runtime && status != null ? runtime : COORDINATOR_PROGRAMS.get(foregroundName) ?? foregroundName;

// A job question or witness failure wakes the sole receptive live Coordinator. Only Ready moves queue locally.
// Exit 0 queued or sent, 4 no suitable target or invalid notice, 1 a Herdr reply could not be read or the send failed.
/** @param {{ root: string, herdrApp: HerdrCommand, hc: HerdrCommand, print: (line: string) => void, platform?: NodeJS.Platform,
 *   jobQuestion?: boolean, witness?: { card: number, project?: string, fault: string } }} options */
export async function wakeCoordinator({ root, herdrApp, hc, print, platform = process.platform, jobQuestion = false, witness }) {
  const direct = jobQuestion || witness !== undefined;
  let line = jobQuestion ? JOB_QUESTION_WAKE : WAKE_LINE;
  if (witness !== undefined) {
    const { card, project, fault } = witness;
    const cause = witnessCause(fault);
    if (!cause || !Number.isSafeInteger(card) || card < 1
        || (project !== undefined && (typeof project !== 'string' || !portableProjectName(project)))) return 4;
    line = `Fabraik job${project === undefined ? '' : ' ' + project} #${card}: checkout witness not recorded: ${cause}.`;
    // Startup reports only a fixed fallback. Native status and delivery errors can contain private text.
    print = () => {};
  }
  let found;
  try {
    found = await coordinatorTerminals({ root, herdrApp, hc, platform });
  } catch (error) {
    print(`The coordinator is not woken: ${/** @type {Error} */ (error).message}`);
    return /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT' ? 4 : 1;
  }
  const running = found.terminals.filter(({ state, running }) => state === 'live' && running);
  if (!direct && running.length === 1) {
    const store = reconciliationStore(root);
    try {
      if (store.exists() && await store.update(({ monitor, signals }) => {
        if (!monitor.active) return false;
        checkMonitor(monitor, monitor, Date.now());
        verifyGeneration(monitor, running[0], programOf(running[0]));
        if (monitor.space !== found.space?.id) throw new Error('foreign monitor space');
        signals.push({ fact: 'ready', id: randomUUID() });
        return true;
      })) {
        print('Queued Ready reconciliation.');
        return 0;
      }
    } catch (error) {
      print(`Reconciliation unavailable: ${reasonOf(error)}`);
    }
  }
  const claudes = running.filter((terminal) => programOf(terminal) === 'claude');
  const gated = claudes.length === 0 ? running.find((terminal) => STATUS_GATED.has(programOf(terminal))) : undefined;
  if ((direct || gated) && running.length > 1) {
    print('The coordinator is not woken: more than one terminal is running in the Coordinator tab, so the target is ambiguous.');
    return 4;
  }

  let target = claudes.find(({ status }) => (direct ? ['idle', 'done', 'working'].includes(status) : status !== 'blocked'));
  if (gated && ['idle', 'done', 'working'].includes(gated.status)) target = gated;
  if (!target) {
    const blocked = claudes[0] ?? (gated?.status === 'blocked' ? gated : undefined);
    if (blocked) print(`The coordinator ${blocked.address} is asking the owner; it reads the board once the owner has answered.`);
    else if (gated?.status !== undefined) print(`The coordinator ${gated.address} is not woken: its status is ${JSON.stringify(gated.status)}.`);
    else if (running.length > 0) print('The coordinator is still starting; it reads the board at its start.');
    else print(`No coordinator is running Claude in ${found.tab ? `the ${COORDINATOR_TAB} tab ${found.tab.id}` : `a ${COORDINATOR_TAB} tab`}; open it with coordinator.mjs open.`);
    return 4;
  }
  const sent = await hc(['send', target.address, line]);
  if (sent.code !== 0) {
    print(`The coordinator is not woken: hc send ${target.address} failed: ${sent.stderr.trim() || `exit ${sent.code}`}`);
    return 1;
  }
  print(`Woke the coordinator ${target.address}.`);
  return 0;
}

// Sends the queue panel's answer `line` to the project's one receptive coordinator: the only terminal running in the
// Coordinator tab, where it is Claude Code not asking the owner or Codex or Antigravity that is idle or done, a Windows coordinator
// running under the launcher read by its runtime once Herdr reports its status. Any other tab sends nothing; an answer
// never reaches a guessed or busy terminal. The caller's `hc` runs without HC_TERMINAL_ID, so the
// line arrives bare, as the coordinator takes the panel's answer. Resolves `{ code, message }`, the message one line:
// 0 sent; 4 no receptive coordinator; 1 a Herdr reply could not be read or the send failed.
/** @param {{ root: string, herdrApp: HerdrCommand, hc: HerdrCommand, line: string, platform?: NodeJS.Platform }} options */
export async function relayToCoordinator({ root, herdrApp, hc, line, platform = process.platform }) {
  let found;
  try {
    found = await coordinatorTerminals({ root, herdrApp, hc, platform });
  } catch (error) {
    return { code: /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT' ? 4 : 1, message: `the answer is not sent: ${/** @type {Error} */ (error).message}` };
  }
  const running = found.terminals.filter(({ state, running }) => state === 'live' && running);
  if (running.length !== 1) {
    const where = found.tab ? `the ${COORDINATOR_TAB} tab ${found.tab.id}` : `a ${COORDINATOR_TAB} tab`;
    return { code: 4, message: running.length === 0
      ? `the answer is not sent: no coordinator is running in ${where}; answer in your coordinator chat`
      : `the answer is not sent: ${running.length} terminals are running in ${where}, so the coordinator is ambiguous` };
  }
  const [target] = running;
  const program = programOf(target);
  const receptive = program === 'claude' ? target.status !== 'blocked'
    : STATUS_GATED.has(program) && ['idle', 'done'].includes(target.status);
  if (!receptive) {
    const why = program === 'claude' || STATUS_GATED.has(program) ? `its status is ${JSON.stringify(target.status ?? null)}` : 'it is still starting';
    return { code: 4, message: `the answer is not sent: the coordinator ${target.address} cannot take it now, as ${why}; answer in your coordinator chat` };
  }
  const sent = await hc(['send', target.address, line]);
  if (sent.code !== 0) return { code: 1, message: `the answer is not sent: hc send ${target.address} failed: ${sent.stderr.trim().split(/\r?\n/, 1)[0] || `exit ${sent.code}`}` };
  return { code: 0, message: `sent to the coordinator ${target.address}` };
}

// The first call binds both native generations. Every later call verifies them so an address reused by a different terminal
// cannot receive or send job notes under the original identity.
/** @param {{ root: string, coordinatorRoot: string, herdrApp: HerdrCommand, hc: HerdrCommand, coordinator: string, space: string, watcher: string | undefined, print: (line: string) => void }} options */
export function forwardAuthentication({ root, coordinatorRoot, herdrApp, hc, coordinator, space, watcher, print }) {
  let watcherCreated;
  let coordinatorCreated;
  return async () => {
    try {
      if (!watcher || !LOCAL_HERDR_TERMINAL.test(watcher) || watcher === coordinator) {
        throw new Error(`HC_TERMINAL_ID names no distinct local watcher for coordinator ${coordinator}.`);
      }
      const record = await readRecord(hc, watcher, 'verify the watcher identity', (native) => native);
      if (record?.address !== watcher || record.state !== 'live') throw new Error(`watcher ${watcher} has no matching live record.`);
      if (record.labels?.['fabraik.role'] !== 'forwarder') throw new Error(`watcher ${watcher} has no forwarder role.`);
      if (record.labels?.['fabraik.space'] !== space) throw new Error(`watcher ${watcher} is outside space ${space}.`);
      if (record.parent !== coordinator) throw new Error(`watcher ${watcher} is not a child of coordinator ${coordinator}.`);
      if (!positiveNumber(record.created_ms) || (watcherCreated !== undefined && watcherCreated !== record.created_ms)) {
        throw new Error(`watcher ${watcher} has an invalid or changed creation generation.`);
      }
      const { coordinator: recipient } = await soleCoordinator({ root, coordinatorRoot, herdrApp, hc, space, parent: coordinator });
      if (!positiveNumber(recipient.createdMs) || (coordinatorCreated !== undefined && coordinatorCreated !== recipient.createdMs)) {
        throw new Error(`coordinator ${coordinator} has an invalid or changed creation generation.`);
      }
      watcherCreated = record.created_ms;
      coordinatorCreated = recipient.createdMs;
      return true;
    } catch (error) {
      print(`Job notes refused: ${reasonOf(error)}`);
      return false;
    }
  };
}

const FORWARD_STATUS = new Set(['idle', 'working', 'done', 'blocked', 'error']);
const FORWARD_EVENTS = new Set(['created', 'restarted', 'labels', 'keep', 'lost', 'finished', 'removed', 'status', 'turn']);
const PENDING_NOTES = 64;
const NOTES_PER_SEND = 8;
const FORWARD_READY = 'forward-ready';
const FORWARD_PAUSED = 'forward-paused';
const SNAPSHOT_WAIT_MS = 3_000;
const FORWARD_BACKOFF_MS = [250, 1_000];
const FORWARD_HEALTHY_MS = 30_000;
const FORWARD_READY_WAIT_MS = 12_000;
const FORWARD_QUIET_MINUTES = 45;
const FORWARD_QUIET_MS = FORWARD_QUIET_MINUTES * 60_000;
const FORWARD_QUIET_FACT = `quiet for ${FORWARD_QUIET_MINUTES} minutes while working`;

/** @typedef {(ms: number, signal?: AbortSignal) => Promise<unknown>} ForwardDelay */
const forwardDelay = (ms, signal) => delay(ms, undefined, { signal });

/** @typedef {{ address: string, generation: number, parent: string, card: string, state: 'live' | 'finished',
 *   status: string | null, turn: number, coveredTurn: number, keep: boolean, lost: boolean, quietSince?: number, message?: string, announcedTurn?: number }} WatchedJob */
// quietSince: undefined opens the quiet window at the next heartbeat, a finite value is when it opened, Infinity means this
// window's notice was sent. A status event counts as activity even when the state is unchanged: Herdr sends one when the
// status message or a background record changes, as a healthy long turn does. The message is kept only to see whether a
// refresh brought news, and is never printed or sent.
/** @typedef {{ address: string, generation: number, stop: number, card: string, fact: string, turn: number }} JobNote */

const malformedForward = (field, address = '') => new Error(`malformed ${field}${address ? ` for ${address}` : ''}.`);

function forwardLocalAddress(address) {
  if (typeof address === 'string') {
    if (LOCAL_HERDR_TERMINAL.test(address)) return true;
    const [machine, terminal, ...extra] = address.split('/');
    if (extra.length === 0 && MACHINE.test(machine)
        && !LOCAL_HERDR_TERMINAL.test(machine) && LOCAL_HERDR_TERMINAL.test(terminal)) return false;
  }
  throw malformedForward('address');
}

// Whether the watch covers terminal `address`. Herdr shows a bare parent only for this machine's own child, so a remote terminal
// with any other parent is foreign, and none of its other fields is read.
const forwardAdmits = (address, parent) => forwardLocalAddress(address) || (typeof parent === 'string' && LOCAL_HERDR_TERMINAL.test(parent));

const forwardScope = (labels, space) => labels?.['fabraik.role'] === 'job' && labels['fabraik.space'] === space;

function forwardCard(labels, address) {
  const card = labels['fabraik.card'];
  if (typeof card !== 'string' || !/^[1-9]\d*$/.test(card) || !positiveNumber(Number(card))) {
    throw malformedForward('card', address);
  }
  return card;
}

function forwardStatus(status, address) {
  if (status === null) return null;
  if (isRecord(status) && FORWARD_STATUS.has(status.state)) return status.state;
  throw malformedForward('state', address);
}

function forwardTurn(turn, address) {
  if (!Number.isSafeInteger(turn) || turn < 0) throw malformedForward('turn', address);
  return turn;
}

/** @returns {WatchedJob} */
function watchedJob(record, address, space) {
  if (record?.address !== address) throw malformedForward('address');
  const { labels, parent, created_ms: generation, state, keep } = record;
  if (!forwardScope(labels, space)) throw malformedForward('scope', address);
  if (typeof parent !== 'string' || !LOCAL_HERDR_TERMINAL.test(parent) || parent === address) throw malformedForward('parent', address);
  if (!positiveNumber(generation)) throw malformedForward('generation', address);
  if (state !== 'live' && state !== 'finished') throw malformedForward('state', address);
  if (typeof keep !== 'boolean') throw malformedForward('keep', address);
  const card = forwardCard(labels, address);
  const status = forwardStatus(record.status, address);
  const turn = forwardTurn(record.turn, address);
  const lost = state === 'live' && record.pid === null && typeof record.reason === 'string' && record.reason !== 'spawn_pending';
  return { address, generation, parent, card, state, status, turn, keep, lost, coveredTurn: status === 'done' ? turn : -1,
    message: record.status?.msg };
}

function forwardWireLine(line) {
  try {
    const message = JSON.parse(line);
    if (isRecord(message)) return message;
  } catch {
    // The raw line can contain terminal-controlled text.
  }
  throw malformedForward('event stream');
}

function forwardSnapshot(snapshot, space) {
  if (!Array.isArray(snapshot.terminals) || !Number.isSafeInteger(snapshot.seq) || snapshot.seq < 0) {
    throw malformedForward('snapshot');
  }
  /** @type {Map<string, WatchedJob>} */
  const jobs = new Map();
  for (const record of snapshot.terminals) {
    const address = record?.address;
    if (!forwardAdmits(address, record?.parent)) continue;
    if (jobs.has(address)) throw new Error(`duplicate address for ${address}.`);
    jobs.set(address, watchedJob(record, address, space));
  }
  return jobs;
}

/** @param {WatchedJob} job @param {string} fact @param {number} turn */
function coverForwardTurn(job, fact, turn) {
  if (turn <= job.coveredTurn) return;
  job.coveredTurn = turn;
  return fact;
}

/** @param {Map<string, WatchedJob>} jobs */
function observeForwardEvent(jobs, type, address, data, coordinator, space) {
  if (type === 'created' || type === 'restarted') {
    jobs.set(address, watchedJob(data, address, space));
    return;
  }
  const job = jobs.get(address);
  if (type === 'labels') {
    if (!isRecord(data?.labels)) throw malformedForward('scope', address);
    if (!forwardScope(data.labels, space)) jobs.delete(address);
    else if (data.record !== undefined) {
      const added = watchedJob(data.record, address, space);
      if (added.card !== forwardCard(data.labels, address)) throw malformedForward('card', address);
      jobs.set(address, added);
    } else if (job) job.card = forwardCard(data.labels, address);
    return;
  }
  if (type === 'removed') {
    jobs.delete(address);
    return;
  }
  if (!job || job.state === 'finished') return;
  const remote = remoteMachine(address) !== undefined;
  const inherited = remote || job.parent !== coordinator;
  switch (type) {
    case 'keep':
      if (typeof data?.keep !== 'boolean') throw malformedForward('keep', address);
      job.keep = data.keep;
      return;
    case 'lost':
      if (job.lost) return;
      job.lost = true;
      return 'lost';
    case 'finished':
      job.state = 'finished';
      job.status = null;
      if (inherited) return 'finished';
      return;
    case 'status': {
      const status = forwardStatus(data?.status, address);
      const before = job.status;
      job.quietSince = undefined;
      job.message = data.status?.msg;
      if (status === 'working') job.announcedTurn = undefined;
      if (status === before) return;
      job.status = status;
      if (status === 'done' || (inherited && (status === 'blocked' || status === 'error'))) {
        // Core emits status before the increment for leaving working.
        const turn = forwardTurn(job.turn + Number(before === 'working'), address);
        const fact = coverForwardTurn(job, status, turn);
        return status === 'done' ? fact : status;
      }
      return;
    }
    case 'turn': {
      const turn = forwardTurn(data?.turn, address);
      const state = data?.state === null ? null : forwardStatus({ state: data?.state }, address);
      if (turn <= job.turn) return;
      job.turn = turn;
      job.quietSince = undefined;
      if (turn === job.announcedTurn) job.coveredTurn = turn;
      // A remote blocked or error turn is still uncovered only where a gap hid its status event.
      if (state === 'idle' || state === 'done' || (remote && (state === 'blocked' || state === 'error'))) return coverForwardTurn(job, state, turn);
    }
  }
}

// Refreshes can prove a transition only for the same native generation.
/** @param {WatchedJob} before @param {WatchedJob} after */
function refreshedForwardFact(before, after, coordinator) {
  const remote = remoteMachine(after.address) !== undefined;
  const inherited = remote || before.parent !== coordinator;
  if (after.state === 'finished') return inherited ? 'finished' : undefined;
  after.coveredTurn = before.coveredTurn;
  if (after.turn === before.turn && after.status === before.status && after.message === before.message) after.quietSince = before.quietSince;
  if (after.keep && after.lost && !before.lost) return 'lost';
  // Herdr mirrors a remote status before its turn, so a stop that left working at the same turn still has that increment to come.
  const stopTurn = after.turn + Number(remote && before.status === 'working' && after.turn === before.turn);
  if (after.status === 'blocked' || after.status === 'error') {
    if (!inherited) return;
    const changedStatus = after.status !== before.status;
    if (!changedStatus && after.turn <= before.turn) return;
    const fact = coverForwardTurn(after, after.status, stopTurn);
    return changedStatus ? after.status : fact;
  }
  if (after.turn < before.turn || (after.turn === before.turn && after.status === before.status)) return;
  if (after.status === 'done') return coverForwardTurn(after, after.status, stopTurn);
  if (after.turn === before.turn) return;
  if (after.status === 'idle') return coverForwardTurn(after, after.status, after.turn);
  if (after.status === null || after.status === 'working') return coverForwardTurn(after, 'outcome unavailable', after.turn);
}

/** @typedef {{ next(): Promise<{ done?: boolean, value?: string | void }>, return?(): Promise<unknown> }} ForwardLineIterator */
/** @param {{ hc: HerdrCommand, events: (args: string[]) => { [Symbol.asyncIterator](): ForwardLineIterator }, coordinator: string,
 *   space: string, print: (line: string) => void, authenticate: () => Promise<boolean>, coordinatorRoot?: string, root?: string, repository?: string,
 *   env?: NodeJS.ProcessEnv, wallNow?: () => number, now?: () => number, delay?: ForwardDelay }} options */
export async function forwardNotes({ hc, events, coordinator, space, print, authenticate, coordinatorRoot, root = coordinatorRoot,
  repository = claimRepository(), env, wallNow = Date.now, now = () => performance.now(), delay: wait = forwardDelay }) {
  if (!await authenticate()) return 1;
  /** @type {Map<string, JobNote>} */
  const pending = new Map();
  const store = coordinatorRoot && reconciliationStore(coordinatorRoot, env);
  let monitored = false;
  let recovery;
  let reported = new Set();
  async function handoff(notes, supervise = false, snapshot = jobs) {
    if (!store) return false;
    try {
      if (!store.exists()) {
        if (!monitored) return false;
        throw new Error('monitor registration disappeared');
      }
      if (!await authenticate()) throw new Error('watcher identity changed');
      const parent = await readCoordinatorTerminal(hc, coordinator);
      const result = await store.update((state) => {
        const { monitor } = state;
        verifyGeneration(monitor, parent, programOf(parent));
        if (!freshHeartbeat(monitor, wallNow())) throw new Error('stale monitor heartbeat');
        if (supervise) {
          const current = new Set(state.reports.filter((item) => item.root === root && item.space === space)
            .map((item) => `${item.repository} ${item.ref}: ${oneLine(item.reason)}`));
          for (const line of current) if (!reported.has(line)) print(line);
          if ([...current].some((line) => !reported.has(line))) print(marker);
          reported = current;
        }
        if (!monitor.active && supervise && monitor.space === space) {
          if (parent.status === 'working') monitor.supervisor = 'working';
          if (['idle', 'done'].includes(parent.status) && monitor.supervisor === 'working') monitor.supervisor = 'idle';
          if (monitor.supervisor === 'idle' && monitor.proof === 'alive') monitor.active = true;
        }
        if (!monitor.active) {
          if (monitored || (!monitor.proof && (state.pending || state.signals.length))) throw new Error('monitor stopped with outstanding work');
          return false;
        }
        if (supervise) {
          for (const ack of state.acknowledged) {
            ack.observations = ack.observations.filter((item) => {
              if (item.root !== root || item.space !== space || item.repository !== repository) return true;
              const job = snapshot.get(item.address);
              return !!job && job.generation === item.created_ms && Number(job.card) === item.card && job.turn <= item.turn;
            });
          }
          trimAcknowledgments(state);
        }
        for (const { address, generation, card, turn, fact } of notes) {
          const signal = { root, repository, space, address, created_ms: generation, card: Number(card), turn, fact };
          const known = [...state.signals, ...state.pending?.observations ?? [], ...state.next?.observations ?? [],
            ...state.acknowledged.flatMap((entry) => entry.observations)];
          if (!known.some((item) => isDeepStrictEqual(item, signal))) state.signals.push(signal);
        }
        return true;
      });
      monitored = result;
      if (result) recovery = undefined;
      return result;
    } catch (error) {
      const cause = reasonOf(error);
      print(`Reconciliation unavailable: ${cause}`);
      if (supervise && recovery !== cause && await authenticate()) {
        const reply = await hc(['send', coordinator, 'Fabraik reconciliation unavailable. Revalidate pending work and resume manual checks.']);
        if (reply.code === 0) recovery = cause;
      }
      return false;
    }
  }
  /** @type {JobNote[]} */
  let active = [];
  /** @type {Promise<void> | undefined} */
  let delivery;
  let failed = false;
  let marker = 'forward-starting';
  const stopped = /** @type {PromiseWithResolvers<void>} */ (Promise.withResolvers());
  /** @param {JobNote} note */
  const notice = ({ address, card, fact }) => `Fabraik job watch ${space}: card #${card} terminal ${address}: ${fact}.`;
  /** @param {string} reason @param {JobNote[]} [extra] */
  function unavailable(reason, extra = []) {
    failed = true;
    const affected = [...active, ...pending.values(), ...extra];
    print(`Job notes unavailable: ${reason}${affected.length ? ` ${affected.map(notice).join(' | ')}` : ''}`);
    print(`${FORWARD_PAUSED}: ${reason}`);
    stopped.resolve();
  }
  async function deliver() {
    try {
      while (!failed && pending.size) {
        const entries = [...pending.entries()].slice(0, NOTES_PER_SEND);
        for (const [key] of entries) pending.delete(key);
        active = entries.map(([, note]) => note);
        const line = active.map(notice).join(' | ');
        try {
          if (!await authenticate()) {
            if (!failed) unavailable('send identity could not be verified.');
            return;
          }
          if (failed) return;
          if (store && await handoff(active)) {
            print(line);
            print(marker);
            continue;
          }
          if (store && !await authenticate()) return unavailable('send identity could not be verified.');
          const { code } = await hc(['send', coordinator, line]);
          if (failed) return;
          if (code === 9) {
            print(`${marker.split(':', 1)[0]}: Deferred while the Coordinator is blocked: ${line}`);
            print(marker);
          } else if (code !== 0) unavailable(`hc send failed with exit ${code}.`);
        } catch {
          if (!failed) unavailable('hc send could not complete.');
        } finally {
          active = [];
        }
      }
    } finally {
      delivery = undefined;
    }
  }

  let connection = 0;
  let hasSnapshot = false;
  /** @type {Map<string, WatchedJob>} */
  let jobs = new Map();
  // The live remote jobs that left the watch, so one that returns after a dropped link repeats no stop.
  /** @type {Map<string, WatchedJob>} */
  const vanished = new Map();
  /** @param {WatchedJob} job */
  function enqueue({ address, card, generation, turn, coveredTurn }, stop, fact) {
    if (!fact || failed) return;
    const note = { address, generation, stop, card, fact, turn: Math.max(turn, coveredTurn) };
    const key = [connection, address, generation, stop, fact].join('/');
    if (pending.has(key)) return;
    if (pending.size === PENDING_NOTES) {
      unavailable('pending queue overflow.', [note]);
      return;
    }
    pending.set(key, note);
    delivery ??= deliver();
  }

  /** @param {string} address @param {WatchedJob | undefined} before @param {WatchedJob | undefined} after @param {number} stop */
  function reconcileRemote(address, before, after, stop) {
    const known = before ?? vanished.get(address);
    vanished.delete(address);
    if (known && after?.generation === known.generation) {
      if (known.state !== 'live') return;
      const fact = refreshedForwardFact(known, after, coordinator);
      // Herdr mirrors a status before its turn, so the next turn event belongs to a stop a refresh announced.
      if (fact === after.status) after.announcedTurn = after.turn + 1;
      enqueue(after, stop, fact);
      return;
    }
    if (before?.state === 'live') enqueue(before, stop, 'outcome unavailable');
    if (!after) {
      if (known?.state === 'live') vanished.set(address, known);
      return;
    }
    if (after.state !== 'live') return;
    if (after.status === 'blocked' || after.status === 'error' || after.status === 'done' || (after.status === 'idle' && after.turn > 0)) {
      after.coveredTurn = after.turn;
      after.announcedTurn = after.turn + 1;
      enqueue(after, stop, after.status);
    }
  }

  async function refresh(snapshot) {
    const refreshed = forwardSnapshot(snapshot, space);
    if (store) {
      const facts = [];
      for (const job of refreshed.values()) {
        const fact = job.lost ? 'lost' : job.state === 'finished' ? 'finished' : job.status;
        if (!fact || fact === 'working' || (fact === 'idle' && !job.turn)) continue;
        facts.push({ ...job, fact });
      }
      await handoff(facts, true, refreshed);
    }
    if (!hasSnapshot) {
      jobs = refreshed;
      hasSnapshot = true;
      return;
    }
    for (const [address, before] of jobs) {
      if (remoteMachine(address) !== undefined || before.state === 'finished') continue;
      const after = refreshed.get(address);
      if (!after || after.generation !== before.generation) enqueue(before, snapshot.seq, 'outcome unavailable');
      else enqueue(after, snapshot.seq, refreshedForwardFact(before, after, coordinator));
    }
    for (const after of refreshed.values()) {
      if (remoteMachine(after.address) !== undefined || after.state !== 'live' || after.parent !== coordinator || jobs.get(after.address)?.generation === after.generation) continue;
      if (after.status === 'done' || (after.status === 'idle' && after.turn > 0)) {
        after.coveredTurn = after.turn;
        enqueue(after, snapshot.seq, after.status);
      }
    }
    for (const address of new Set([...jobs.keys(), ...refreshed.keys()])) {
      if (remoteMachine(address) !== undefined) reconcileRemote(address, jobs.get(address), refreshed.get(address), snapshot.seq);
    }
    jobs = refreshed;
  }

  let failures = 0;
  /** @param {ForwardLineIterator} stream */
  async function consume(stream, started) {
    const timer = new AbortController();
    let first;
    try {
      first = await Promise.race([stream.next(), wait(Math.max(0, SNAPSHOT_WAIT_MS - (now() - started)), timer.signal).then(() => null)]);
    } finally {
      timer.abort();
    }
    if (failed) return;
    if (first === null) return 'timed out waiting for Herdr subscription snapshot.';
    if (first.done) return 'hc events ended before Herdr subscribed.';
    const snapshot = forwardWireLine(first.value);
    if (snapshot.channel !== null) throw malformedForward('snapshot');
    await refresh(snapshot);
    if (failed) return;
    let floor = snapshot.seq;
    marker = FORWARD_READY;
    print(marker);
    while (!failed) {
      const line = await stream.next();
      if (failed) return;
      if (line.done) return 'hc events ended.';
      const { jsonrpc, method, params } = forwardWireLine(line.value);
      if (jsonrpc !== '2.0' || !isRecord(params)) throw malformedForward('event stream');
      if (method !== 'event' && method !== 'missed' && method !== 'heartbeat') continue;
      const { seq, type, terminal: address, data } = params;
      if (!Number.isSafeInteger(seq) || seq < 0) throw malformedForward('sequence');
      if (method !== 'heartbeat' && seq > floor) {
        if (method === 'missed') await refresh(params);
        else if (FORWARD_EVENTS.has(type)) {
          const before = jobs.get(address);
          const record = type === 'labels' ? data?.record : data;
          const carriesRecord = type === 'created' || type === 'restarted' || (type === 'labels' && record !== undefined);
          const admitted = forwardAdmits(address, carriesRecord ? record?.parent : undefined);
          if (carriesRecord && !admitted) jobs.delete(address);
          else if (before || admitted) {
            const fact = observeForwardEvent(jobs, type, address, data, coordinator, space);
            const job = jobs.get(address);
            if (fact && job) enqueue(job, seq, fact);
            else if (store && job && ((type === 'status' && ['blocked', 'error'].includes(job.status ?? '')) || type === 'finished')) {
              await handoff([{ ...job, fact: type === 'finished' ? 'finished' : job.status }]);
            }
          }
          if (remoteMachine(address) !== undefined && (carriesRecord || type === 'removed')) {
            reconcileRemote(address, before, jobs.get(address), seq);
          }
        }
        floor = seq;
      }
      if (method === 'heartbeat') {
        if (store) await handoff([], true);
        for (const job of jobs.values()) {
          if (job.state !== 'live' || job.lost || job.status !== 'working') continue;
          job.quietSince ??= now();
          if (now() - job.quietSince < FORWARD_QUIET_MS) continue;
          job.quietSince = Infinity;
          enqueue(job, seq, FORWARD_QUIET_FACT);
        }
      }
      if (failures && now() - started >= FORWARD_HEALTHY_MS) failures = 0;
    }
  }

  const eventArgs = ['events', '--label', 'fabraik.role=job', '--label', `fabraik.space=${space}`, '--json'];
  print(marker);
  while (!failed) {
    /** @type {ForwardLineIterator | undefined} */
    let stream;
    let reason;
    const started = now();
    connection++;
    try {
      stream = events(eventArgs)[Symbol.asyncIterator]();
      reason = await Promise.race([consume(stream, started), stopped.promise]);
    } catch (error) {
      reason = reasonOf(error);
    } finally {
      await stream?.return?.();
    }
    if (failed) break;
    if (failures === FORWARD_BACKOFF_MS.length) {
      await delivery;
      if (!failed) unavailable(reason);
      break;
    }
    marker = `forward-recovering: ${reason}`;
    print(marker);
    await Promise.race([wait(FORWARD_BACKOFF_MS[failures++]), stopped.promise]);
  }
  await delivery;
  return 1;
}

const NOTES_TAB = 'job notes';

function forwarderIdentity(record, parent, space) {
  const { address, state, parent: owner, labels, created_ms: generation, exit_code: exit } = record ?? {};
  if (typeof address !== 'string' || !LOCAL_HERDR_TERMINAL.test(address) || address === parent) {
    throw new Error('the watcher has no distinct local terminal address.');
  }
  if (labels?.['fabraik.role'] !== 'forwarder' || labels['fabraik.space'] !== space || owner !== parent
      || typeof owner !== 'string' || !LOCAL_HERDR_TERMINAL.test(owner) || owner === address) {
    throw new Error(`watcher ${address} conflicts with the expected forwarder role, space ${space} or parent ${parent}.`);
  }
  if (!positiveNumber(generation) || (state !== 'live' && state !== 'finished')) {
    throw new Error(`watcher ${address} has an invalid creation generation or state.`);
  }
  return { address, generation, state, exit };
}

function forwardHcError(stderr) {
  try {
    return JSON.parse(stderr)?.error;
  } catch {
    return undefined;
  }
}

/** @param {HerdrCommand} hc */
async function namedForwarder(hc, name) {
  const reply = await hc(['get', name, '--json']);
  if (reply.code === 0) return JSON.parse(reply.stdout);
  const error = forwardHcError(reply.stderr);
  if (error?.kind !== 'not_found') throw new Error(`hc get ${name} failed: ${error?.message ?? (reply.stderr.trim() || `exit ${reply.code}`)}`);
}

function forwardMarker(lines) {
  return lines.findLast((line) => line === FORWARD_READY || line === 'forward-starting'
    || line.startsWith('forward-recovering:') || line.startsWith(`${FORWARD_PAUSED}:`));
}

/** @param {HerdrCommand} hc */
async function forwardScreen(hc, address) {
  const read = await hc(['read', address, '--lines', '5']);
  if (read.code !== 0) throw new Error(`hc read ${address} failed: ${read.stderr.trim() || `exit ${read.code}`}`);
  return read.stdout.trim().split(/\r?\n/).map((line) => line.trim());
}

/** @typedef {(args: string[], remainingMs: number) => ReturnType<HerdrCommand>} ReadinessHc */
function forwardReadiness(now, readinessHc) {
  const deadline = now() + FORWARD_READY_WAIT_MS;
  const timeout = 'the watcher showed no forward-ready by the readiness deadline.';
  /** @type {HerdrCommand} */
  const hc = (args) => {
    const remaining = deadline - now();
    if (remaining <= 0) throw new Error(timeout);
    return readinessHc(args, Math.ceil(remaining));
  };
  return { deadline, hc, timeout };
}

/** @param {{ candidate: ReturnType<typeof forwarderIdentity>, parent: string, space: string,
 *   now: () => number, delay: ForwardDelay, readiness: ReturnType<typeof forwardReadiness> }} options */
async function observeForwarder({ candidate, parent, space, now, delay: wait, readiness }) {
  const { address, generation } = candidate;
  const { deadline, hc, timeout } = readiness;
  try {
    while (now() < deadline) {
      const lines = await forwardScreen(hc, address);
      const marker = forwardMarker(lines);
      if (marker?.startsWith(`${FORWARD_PAUSED}:`)) return marker;
      if (marker === FORWARD_READY) {
        const record = await readRecord(hc, address, 'verify readiness', (native) => native);
        const current = forwarderIdentity(record, parent, space);
        if (current.address !== address || current.generation !== generation) return `watcher ${address} changed identity or generation.`;
        if (current.state !== 'live') return `watcher ${address} is no longer live (exit ${current.exit}).`;
        return now() < deadline ? undefined : timeout;
      }
      if (candidate.state === 'finished') {
        return `watcher ${address} finished (exit ${candidate.exit}) before readiness: ${lines.at(-1) || 'no screen output.'}`;
      }
      const remaining = deadline - now();
      if (remaining > 0) await wait(Math.min(100, remaining));
    }
    return timeout;
  } catch (error) {
    return reasonOf(error);
  }
}

/** @param {HerdrCommand} hc */
async function forwardUnavailable(hc, space, cause, print) {
  const terminals = await jobTerminals(hc, ['fabraik.role=job', `fabraik.space=${space}`]);
  let live = false;
  for (const { address, state, parent } of terminals) {
    if (!forwardAdmits(address, parent)) continue;
    if (state !== 'live') throw new Error(`live inventory for space ${space} has no live state for ${address}.`);
    live = true;
  }
  print(`${live ? FORWARD_PAUSED : 'forward-empty'} in space ${space}: ${cause}`);
  return live ? 4 : 0;
}

/** @param {HerdrCommand} hc */
async function removeForwarder(hc, address, print) {
  const removed = await hc(['rm', address]);
  if (removed.code !== 0) throw new Error(`hc rm ${address} failed: ${removed.stderr.trim() || `exit ${removed.code}`}`);
  print(`Removed the finished note forwarder ${address}.`);
}

// Supervises one scoped child in the project notes tab, including when the scope starts empty.
// Exit 0 verified ready or unavailable with no live watched jobs, 4 unavailable with confirmed live ones, 1 refusal or unreadable inventory.
/** @param {{ root: string, coordinatorRoot?: string, herdrApp: HerdrCommand, hc: HerdrCommand, parent: string | undefined,
 *   project?: string, retry?: boolean, login?: string, events?: (args: string[]) => AsyncIterable<string>, commandId?: string, wallNow?: () => number,
 *   env?: NodeJS.ProcessEnv, runScope?: (request: { project?: string, login: string, commandId: string }) => Promise<number>, monitorGit?: (args: string[]) => string, onReady?: () => void, print: (line: string) => void, now?: () => number, delay?: ForwardDelay, readinessHc?: ReadinessHc }} options */
export async function startForwarder(options) {
  const { root, coordinatorRoot = root, herdrApp, hc, parent, project, print,
    retry = false, now = () => performance.now(), delay: wait = forwardDelay, readinessHc = hc } = options;
  if (options.login) return retainReconciliation({ ...options, coordinatorRoot, commandId: options.commandId ?? randomUUID() });
  // The parent is typed into the watch's command line, so only an address Herdr gives passes.
  if (!parent || !LOCAL_HERDR_TERMINAL.test(parent)) {
    print('Job notes not started: HC_TERMINAL_ID names no coordinator terminal.');
    return 1;
  }
  const { space, code } = await projectSpace({ root, herdrApp, print });
  if (code !== undefined) return code;
  if (!space) {
    print(`No Herdr space has folder ${root}; open the coordinator first.`);
    return 1;
  }
  const scope = space.id;
  const name = `watch-${sha256(scope).slice(0, 26)}`;
  try {
    const { currentSpace } = await soleCoordinator({ root, coordinatorRoot, herdrApp, hc, space: scope, parent });
    const existingReadiness = forwardReadiness(now, readinessHc);
    const named = await namedForwarder(existingReadiness.hc, name);
    const candidates = named ? [named] : [];
    if (!named) {
      // An earlier launcher used different names. Account for its scoped terminals before starting a child.
      for (const { address } of await jobTerminals(hc, ['fabraik.role=forwarder', `fabraik.space=${scope}`], true)) {
        if (!forwardLocalAddress(address)) continue;
        const record = await readRecord(hc, address, 'verify the scoped forwarder', (native) => native);
        if (record?.address !== address) throw new Error(`hc get did not return scoped watcher ${address}.`);
        candidates.push(record);
      }
    }
    for (const record of candidates) {
      const candidate = forwarderIdentity(record, record.state === 'finished' ? record.parent : parent, scope);
      if (candidate.state === 'live') {
        if (!named) throw new Error(`scoped watcher ${candidate.address} is already live under its earlier name.`);
        const cause = await observeForwarder({ candidate, parent, space: scope, now, delay: wait, readiness: existingReadiness });
        if (cause) return await forwardUnavailable(hc, scope, cause, print);
        options.onReady?.();
        print(`The note forwarder ${candidate.address} is already running.`);
        return 0;
      }
    }

    for (const record of candidates) {
      const { address, generation, exit } = forwarderIdentity(record, record.parent, scope);
      if (record.parent === parent && exit !== 0) {
        const lines = await forwardScreen(existingReadiness.hc, address);
        const marker = forwardMarker(lines);
        const paused = marker?.startsWith(`${FORWARD_PAUSED}:`);
        const cause = `the note forwarder ${address} stopped with exit ${exit}: ${paused ? marker : lines.at(-1) || 'no screen output.'}`;
        if (!retry || (!paused && !Number.isInteger(exit))) return await forwardUnavailable(hc, scope, cause, print);
        print(cause);
      }
      const current = await readRecord(hc, address, 'verify the finished forwarder before removal', (native) => native);
      const identity = forwarderIdentity(current, record.parent, scope);
      if (identity.address !== address || identity.generation !== generation || identity.state !== 'finished') {
        throw new Error(`watcher ${address} changed identity or state before removal.`);
      }
      await removeForwarder(hc, address, print);
    }

    const retainedTab = currentSpace.tabs.find(({ id, name: tabName }) => tabName === NOTES_TAB
      && candidates.some(({ labels }) => labels?.['herdr.tab'] === id));
    const { tab, helpPane } = retainedTab ? { tab: retainedTab, helpPane: undefined }
      : await openHelpTab({ root, herdrApp, space: scope, tabs: currentSpace.tabs, tabName: NOTES_TAB });
    const projectArgs = project === undefined ? [] : ['--project', project];
    const launched = await hc(['run', '--bg', '--parent', parent, '--name', name, '--cwd', coordinatorRoot,
      '--label', `herdr.space=${scope}`, '--label', `herdr.tab=${tab.id}`, '--label', 'fabraik.role=forwarder', '--label', `fabraik.space=${scope}`,
      '--json', '--', process.execPath, join(coordinatorRoot, 'scripts', 'coordinator.mjs'), 'forward-watch', ...projectArgs, '--coordinator', parent, '--space', scope]);

    const launchedReadiness = forwardReadiness(now, readinessHc);
    let candidate;
    if (launched.code === 0) {
      const address = launchedAddress(launched, parent, 'hc run returned no distinct local forwarder terminal');
      const record = await readRecord(launchedReadiness.hc, address, 'bind the launched forwarder identity', (native) => native);
      candidate = forwarderIdentity(record, parent, scope);
      if (candidate.address !== address) throw new Error(`hc get did not return launched watcher ${address}.`);
    } else {
      const error = forwardHcError(launched.stderr);
      if (error?.kind !== 'name_taken') throw new Error(`hc run failed: ${error?.message ?? (launched.stderr.trim() || `exit ${launched.code}`)}`);
      const winner = await namedForwarder(launchedReadiness.hc, name);
      if (!winner) throw new Error(`the winning watcher ${name} could not be found.`);
      candidate = forwarderIdentity(winner, parent, scope);
    }
    const { address } = candidate;
    if (helpPane && launched.code === 0) {
      try {
        await closeAdoptedHelpPane({ root, herdrApp, space: scope, tab: tab.id, tabName: NOTES_TAB, helpPane, address });
      } catch (error) {
        print(`The ${NOTES_TAB} Help pane ${helpPane} was kept: ${reasonOf(error)}.`);
      }
    }
    const cause = await observeForwarder({ candidate, parent, space: scope, now, delay: wait, readiness: launchedReadiness });
    if (cause) return await forwardUnavailable(hc, scope, cause, print);
    options.onReady?.();
    print(`${launched.code === 0 ? 'Started' : 'Found'} the note forwarder ${address} in tab ${NOTES_TAB}.`);
    return 0;
  } catch (error) {
    print(`Job notes not started: ${reasonOf(error)}`);
    return 1;
  }
}

// Every job terminal record of card `card` in space `space`, finished ones included: its native record and its state, or a
// throw where `readJob` refuses one.
async function jobRecords({ hc, space, card }) {
  const records = [];
  for (const { address, state } of await jobTerminals(hc, ['fabraik.role=job', `fabraik.space=${space}`, `fabraik.card=${card}`], true)) {
    const live = isLive(address, state);
    const { record: native, job } = await readJob(hc, address, live);
    records.push({ address, live, native, ...job });
  }
  return records;
}

// The diagnosis kind of a live job terminal the coordinator has stopped, from its `fabraik.stopped` label, or undefined where
// it has none or the job is `working` again.
const stoppedKind = ({ labels, status }) => (status === 'working' ? undefined : labels?.['fabraik.stopped'] || undefined);

// The machine a terminal address names, the text before its first `/`, or undefined for a terminal of this machine.
const remoteMachine = (address) => (address.includes('/') ? address.slice(0, address.indexOf('/')) : undefined);

// `readableTerminal` over the record `hc get` gave for terminal `address`, or throws where it is another terminal's.
function interpretExact(record, address) {
  if (record.address !== address) throw new Error();
  return readableTerminal(record);
}

// Whether a record with no foreground is a labelled Codex job in the launch form, the only one a process proof can settle.
const hiddenCodexJob = ({ labels, argv }) => labels?.['fabraik.role'] === 'job' && labels['fabraik.runtime'] === 'codex' && argv[0] === LAUNCH_PROGRAM;
const unprovenHidden = (job, record) => job.activity === 'hidden' && !hiddenCodexJob(record);

// Job terminal `address` as `{ record, job }`, for a caller that may act on it. Throws, naming the terminal, where Herdr
// shows no process for a job no process proof can settle, or where one listed live (`live`) is not live by its own record.
async function readJob(hc, address, live = false) {
  const read = await readRecord(hc, address, 'tell whether it is running and its status',
    (record) => ({ record, job: interpretExact(record, address) }));
  if (live && read.record.state !== 'live') throw new Error(`hc ls listed terminal ${address} live, but its record is ${read.record.state}`);
  if (unprovenHidden(read.job, read.record)) throw new Error(hiddenCause(address));
  return read;
}

// Whether a job terminal takes a running place: running a program, not `blocked` on the owner and not stopped (see stoppedKind).
const takesPlace = ({ running, status, labels }) => running && status !== 'blocked' && !stoppedKind({ labels, status });

// The time one observation of the worker machines has in total.
const WORKER_READ_MS = 2_000;

// `list` in at most `room` characters, a longer one ending in an ellipsis.
const cutList = (list, room) => list.length > room ? `${list.slice(0, room - 1)}…` : list;

/** @typedef {{ hc: (ms: number) => HerdrCommand, clock: () => number }} WorkerReads */
/** @typedef {{ address: string, name: string, repository?: string, takesPlace: boolean, live: boolean, program?: 'claude' | 'shell', stopped?: unknown }} WorkerJob */
/** @typedef {{ jobs: WorkerJob[], unknown?: undefined } | { jobs?: undefined, unknown: string }} WorkerState */

// What the live record of a worker's job shows: 'claude' running, or the 'shell' kept once its program is gone, whatever command
// that shell now runs; undefined where it shows neither or lacks a positive terminal or foreground process ID. The worker may
// run Linux or macOS, so both forms are read.
/** @returns {'claude' | 'shell' | undefined} */
function workerProgram(record) {
  if (!positiveNumber(record.pid) || !positiveNumber(record.foreground?.pid)) return;
  if (foregroundProgram(record, 'darwin') === 'claude') return 'claude';
  const { argv, status } = record;
  return status === null && isIdleInteractiveShell(interactiveShellName(argv[0], 'linux'), argv, 'linux') ? 'shell' : undefined;
}

// The job records, live and finished, of each worker machine of `names`, each job named by its card or, with no valid card label,
// its address, and with the repository its record names, its `program` where it is `live` (see workerProgram) and, unless it is
// `working`, its `stopped` label as supplied and unchecked, or why that worker is unknown, in fixed words because nothing a
// worker supplies is printed unchecked. One listing serves every worker, then every exact read starts together, each with the time left as its command is created, so a stalled one
// costs only its own worker. A reply counts only when it is received before the one deadline of the observation.
/** @param {readonly string[]} names @param {WorkerReads} reads @returns {Promise<Map<string, WorkerState>>} */
async function workerJobs(names, { hc, clock }) {
  const deadline = clock() + WORKER_READ_MS;
  const tooLate = new Error('it did not answer in time');
  const inTime = () => { if (clock() >= deadline) throw tooLate; };
  const causeOf = (error, cause) => (error === tooLate || isHerdrTimeout(error) ? tooLate.message : cause);
  const all = (unknown) => new Map(names.map((name) => [name, { unknown }]));
  let listing;
  try {
    listing = await jobTerminalListing(hc(WORKER_READ_MS), ['fabraik.role=job'], true);
    inTime();
  } catch (error) {
    return all(causeOf(error, 'Herdr could not list its jobs'));
  }
  const { terminals, machines, hiddenFinished } = listing;
  if (hiddenFinished !== 0 || !Array.isArray(machines)) return all('Herdr gave an incomplete job list');
  const readExact = async ({ address, state }) => {
    // Whole milliseconds, because a limit of 0 means none to herdrCommand.
    const left = Math.floor(deadline - clock());
    if (left < 1) throw tooLate;
    return readRecord(hc(left), address, 'read a worker job', (record) => {
      const job = interpretExact(record, address);
      if (unprovenHidden(job, record)) throw new Error();
      const { 'fabraik.role': role, 'fabraik.repository': repository, 'fabraik.card': card } = job.labels;
      if (role !== 'job' || (state === 'finished' && record.state === 'live')) throw new Error();
      if (repository !== undefined && (typeof repository !== 'string' || !repository.trim())) throw new Error();
      const live = record.state === 'live';
      return { address, name: typeof card === 'string' && /^[1-9][0-9]*$/.test(card) ? card : address, repository, takesPlace: takesPlace(job),
        live, program: live ? workerProgram(record) : undefined,
        stopped: job.status === 'working' ? undefined : job.labels['fabraik.stopped'] };
    }).finally(inTime);
  };
  /** @returns {Promise<WorkerState>} */
  const observe = async (name) => {
    const [machine, ...others] = machines.filter((row) => row?.name === name);
    if (!machine || others.length > 0) return { unknown: 'Herdr does not list that machine exactly once' };
    if (machine.state !== 'connected') return { unknown: 'Herdr does not show it connected' };
    const rows = terminals.filter(({ address }) => remoteMachine(address) === name);
    if (new Set(rows.map(({ address }) => address)).size !== rows.length
      || rows.some(({ address, state }) => !LOCAL_HERDR_TERMINAL.test(address.slice(name.length + 1)) || (state !== 'live' && state !== 'finished'))) {
      return { unknown: 'Herdr gave an unreadable list of its jobs' };
    }
    try {
      return { jobs: await Promise.all(rows.map(readExact)) };
    } catch (error) {
      return { unknown: causeOf(error, 'one of its job records could not be read or is not valid') };
    }
  };
  return new Map(await Promise.all(names.map(async (name) => /** @type {[string, WorkerState]} */ ([name, await observe(name)]))));
}

/** @typedef {{ name: string, repositoryId?: string }} DependentProject */

// The first job, live or retained, that the known workers of `workers` hold of `projects` in their order, as
// `{ name, address, worker }`, matched by repository ID; a project or a job with none matches nothing.
/** @param {Map<string, WorkerState>} workers @param {readonly DependentProject[]} projects */
function firstWorkerJob(workers, projects) {
  for (const { name, repositoryId } of projects) {
    if (repositoryId === undefined) continue;
    for (const [worker, { jobs = [] }] of workers) {
      const job = jobs.find(({ repository }) => repository === repositoryId);
      if (job) return { name, address: job.address, worker };
    }
  }
  return undefined;
}

// The stopped kinds herdr-stopped-job.md defines, the only ones a worker's label is printed for.
/** @type {Set<unknown>} */
const STOPPED_KINDS = new Set(['limit', 'tracker', 'overload', 'report', 'question', 'unknown', 'parked']);

/** @typedef {{ address: string, program: 'claude' | 'shell', stopped: unknown }} RemoteJob */

// The live jobs of `project` on the worker `fleet` places it on, card -> its jobs in terminal order, or undefined, with no worker
// read, where there is no project or it is not placed on a worker. Throws, in words that repeat no worker text, where the worker
// is unknown or one of those jobs has no valid card or cannot be shown running or stopped.
/** @param {{ fleet?: () => import('./settings-state.mjs').Fleet, workerReads: WorkerReads, project?: DependentProject }} options */
async function placedJobs({ fleet, workerReads, project }) {
  if (!project) return undefined;
  const machine = fleet?.().placement.get(project.name);
  if (machine === undefined || machine === 'local') return undefined;
  const { name, repositoryId } = project;
  if (repositoryId === undefined) throw new Error(`project ${name} records no repository ID, so its jobs on worker ${machine} cannot be told apart`);
  const { jobs, unknown } = /** @type {WorkerState} */ ((await workerJobs([machine], workerReads)).get(machine));
  if (unknown !== undefined) throw new Error(`worker ${machine} is unknown: ${unknown}`);
  /** @type {Map<number, RemoteJob[]>} */
  const remote = new Map();
  // Herdr numbers terminals in digits that sort as text, so of two addresses the longer is the later one.
  const own = jobs.filter(({ live, repository }) => live && repository === repositoryId)
    .sort((a, b) => a.address.length - b.address.length || (a.address < b.address ? -1 : 1));
  for (const { address, name: label, program, stopped } of own) {
    const card = Number(label);
    if (!Number.isSafeInteger(card)) throw new Error(`terminal ${address} on worker ${machine} has no valid card label`);
    if (program === undefined || (program === 'claude' && stopped !== undefined && !STOPPED_KINDS.has(stopped))) {
      throw new Error(`terminal ${address} on worker ${machine} cannot be shown running or stopped`);
    }
    remote.set(card, [...(remote.get(card) ?? []), { address, program, stopped }]);
  }
  return remote;
}

// This machine's job terminals that take a running place (see takesPlace), each as its card `name` and its exact record. That
// record decides, so one that
// ended after it was listed takes none. Codex reports an active native question as working; only the exact unanswered ask frees its place,
// and for a job Herdr shows with no foreground only when `proveCodexProcess` also proves its process.
// A job just started takes a place. A terminal with no card label in its `hc get` record is named by its address.
async function placesTaken(hc, now, proveCodexProcess) {
  const taken = [];
  for (const { address, state } of await jobTerminals(hc, ['fabraik.role=job'])) {
    if (remoteMachine(address) !== undefined || !isLive(address, state)) continue;
    const { record, job } = await readJob(hc, address);
    if (takesPlace(job) && !codexQuestionFreesPlace(record, address, now, proveCodexProcess)) {
      taken.push({ name: job.labels?.['fabraik.card'] ?? address, record });
    }
  }
  return taken;
}

// Whether the counted job of `record` has merged in its current run. Only a home's job, one with a `fabraik.repository`
// label, is read; any other keeps its place unread. Its clone is the home list's entry of that ID. The clone's origin must
// name the entry's repository, compared locally; GitHub, asked only by the list's name since the clone's own address could
// hold a token in a program argument others can see, must confirm that name, in any letter case, and the ID.
// `merged` where the one merged pull request of its card's branch holds every head the clone shows and merged after the run
// started, at the later of the terminal's creation and its `fabraik.continued` label; not `merged` where there is none, it
// is older or the record names no card; `unverified`, saying why, where that cannot be told.
/** @returns {{ merged?: boolean, unverified?: string }} */
function mergedJob(record, { root, coordinatorRoot, git, gh, platform }) {
  const { 'fabraik.card': label, 'fabraik.repository': repository, 'fabraik.continued': continued } = record.labels ?? {};
  if (repository === undefined) return { merged: false };
  if ([label, repository, continued].some((value) => value !== undefined && typeof value !== 'string')) {
    return { unverified: 'its record has a label that is not text' };
  }
  if (!/^[1-9]\d*$/.test(label)) return { merged: false };
  const card = Number(label);
  const branch = `job/${card}`;
  const { dirname, join } = platform === 'win32' ? win32 : posixPath;
  let cause = 'its clone could not be read';
  try {
    const entry = listedProjects(coordinatorRoot)?.find(({ repositoryId }) => repositoryId === repository);
    if (!entry) return { unverified: 'the home list has no project of its repository' };
    if (platform === 'win32' && !windowsAbsolutePath(entry.path)) return { unverified: cause };
    const clone = entry.path;
    const cloneGit = sameFolder(clone, root, platform) ? git
      : defaultRunner(gitExecutable({ platform }), 'git.exe', { cwd: clone, env: gitEnvironment() });
    const origin = readOrigin({ git: cloneGit });
    const slug = deliveryOriginSlug(origin);
    cause = "its clone's origin could not be confirmed as the home list's repository";
    if (!sameGitHubName(slug, entry.repository)) return { unverified: cause };
    const address = `https://github.com/${entry.repository}.git`;
    const { nameWithOwner: repo } = verifyDeliveryOrigin({ git: () => address, gh, origin: address, slug: entry.repository, binding: undefined, bound: repository });
    const layout = join(coordinatorRoot, 'worktrees', entry.name);
    cause = 'its job branch could not be read';
    const tip = jobBranchCards(cloneGit).has(card) ? cloneGit(['rev-parse', '--verify', `refs/heads/${branch}^{commit}`]).trim() : undefined;
    cause = 'its worktrees could not be read';
    const listing = cloneGit(['worktree', 'list', '--porcelain', '-z']);
    const checkout = registeredJobWorktrees(clone, () => listing, platform, [layout]).get(card);
    // A checkout attached to another branch is not found by card, so the card's job folders are read too.
    const folders = [join(clone, '.claude', 'worktrees', `job-${card}`), join(dirname(clone), 'jobs', `${card}`),
      join(layout, `job-${card}`), join(layout, `${card}`)];
    const records = /** @type {import('./job-cards.mjs').WorktreeRecord[]} */ (parseWorktreeList(listing, platform));
    if (records.some((worktree) => worktree.branch !== undefined && worktree.branch !== `refs/heads/${branch}`
      && folders.some((folder) => sameFolder(worktree.path, folder, platform)))) return { unverified: 'its checkout is on another branch' };
    cause = 'its merged pull requests could not be read';
    const listed = JSON.parse(gh(['pr', 'list', '--repo', `github.com/${repo}`, '--state', 'merged', '--head', branch, '--json', 'number,headRefOid']));
    if (!Array.isArray(listed) || !listed.every((row) => positiveNumber(row?.number) && typeof row.headRefOid === 'string' && FULL_COMMIT.test(row.headRefOid))) {
      return { unverified: cause };
    }
    if (listed.length === 0) return { merged: false };
    const heads = [tip, checkout?.head].filter((head) => head !== undefined);
    const matches = listed.filter(({ headRefOid }) => heads.every((head) => head === headRefOid));
    if (matches.length !== 1) {
      return { unverified: matches.length ? 'more than one merged pull request matches it' : 'no merged pull request matches its branch and checkout' };
    }
    cause = 'its pull request could not be confirmed';
    const pull = exactDeliveryPull(gh, repo, { pr: matches[0].number, head: matches[0].headRefOid, branch, base: 'main' });
    if (pull.state !== 'MERGED') return { unverified: cause };
    if (!validMergeTimestamp(pull.mergedAt)) return { unverified: 'its merge time is not a canonical UTC time' };
    const starts = [record.created_ms, ...(continued === undefined ? [] : [/^\d+$/.test(continued) ? Number(continued) : NaN])];
    if (!starts.every(positiveNumber)) return { unverified: 'the start of its current run could not be read' };
    return { merged: Date.parse(pull.mergedAt) > Math.max(...starts) };
  } catch {
    return { unverified: cause };
  }
}

// Whether a Codex binding matches a job record's card, creation time, parent and run start.
const bindingMatches = (binding, { labels, created_ms: created, parent }) => String(binding.card) === labels?.['fabraik.card']
  && binding.terminalCreatedMs === created && binding.parentAddress === parent && binding.runStart === labels['fabraik.runstart'];

// The Codex binding of a job record when it matches the record, else undefined.
function matchedCodexBinding(record, address) {
  try {
    const binding = readCodexBinding({ root: record.cwd, address });
    return bindingMatches(binding, record) ? binding : undefined;
  } catch {
    return undefined;
  }
}

// True only when the record's binding matches and `proveCodexProcess` proves the terminal's process for the binding's thread
// under its `fabraik.codexhome`, returning a re-verifier function; any throw is false.
function codexJobProven(record, address, proveCodexProcess) {
  const codexHome = record.labels?.['fabraik.codexhome'];
  if (typeof codexHome !== 'string' || codexHome === '' || !proveCodexProcess) return false;
  const binding = matchedCodexBinding(record, address);
  if (!binding) return false;
  try {
    return typeof proveCodexProcess({ native: record, codexHome, thread: binding.threadId }) === 'function';
  } catch {
    return false;
  }
}

function codexQuestionFreesPlace(record, address, now, proveCodexProcess) {
  const { cwd: root, labels, foreground, status, pid, created_ms: created } = record;
  const card = labels?.['fabraik.card'];
  if (record.address !== address || !LOCAL_HERDR_TERMINAL.test(address) || record.state !== 'live'
      || labels?.['fabraik.role'] !== 'job' || labels?.['fabraik.runtime'] !== 'codex'
      || status?.app !== 'codex' || status.state !== 'working'
      || typeof root !== 'string' || typeof card !== 'string') return false;
  // Herdr can show a live Codex job with no foreground; then only its proven process shows it is the job.
  if (foreground != null && (foreground.name !== 'codex' || foreground.pid !== pid)) return false;
  if (!activeCodexJobQuestion({ root, address, card, pid, created, now })) return false;
  return foreground == null ? codexJobProven(record, address, proveCodexProcess) : matchedCodexBinding(record, address) !== undefined;
}

// Registered job worktrees by card: card -> the worktree's path.
/** @param {ReturnType<typeof registeredJobWorktrees>} worktrees */
const jobWorktreePaths = (worktrees) => new Map([...worktrees].map(([card, { path }]) => [card, path]));
const registeredWorktrees = (root, git, platform = process.platform) => jobWorktreePaths(registeredJobWorktrees(root, git, platform));
const DRAFT_LIMIT = 100;
const DRAFT_READ = ['pr', 'list', '--state', 'open', '--draft', '--json', 'number,headRefName', '--limit', String(DRAFT_LIMIT)];
// The Status columns a job is underway in; a card in any other column is held there.
const UNDERWAY_STATUSES = ['Ready', 'In progress', 'In review', 'Awaiting push'];
// The column a Herdr job waits in only for the show-me-first marker; an unmarked card there waits on the owner.
const AWAITING_PUSH = 'Awaiting push';
// A second copy of owner-queue.mjs's, whose import graph this tool does not take on.
const CLOUD_RUNTIME = 'Claude Code cloud';

// The cards with a local branch job/N, a registered job worktree or an open draft pull request from a branch job/N, and those of
// `remoteCards`, in card order: card → `{ branch, worktree, draft }`, with the worktree's registered path and the pull request's number. Given
// `repository`, the draft read names that github.com repository instead of the one gh infers from the checkout.
/** @param {{ worktrees: Map<number, string>, git: (args: string[]) => string, gh: (args: string[]) => string, repository?: string, remoteCards?: Iterable<number> }} reads */
function jobSources({ worktrees, git, gh, repository, remoteCards = [] }) {
  /** @type {Map<number, { branch: boolean, worktree: string | undefined, draft: number | undefined }>} */
  const sources = new Map();
  const of = (card) => {
    let source = sources.get(card);
    if (!source) sources.set(card, (source = { branch: false, worktree: undefined, draft: undefined }));
    return source;
  };
  for (const card of jobBranchCards(git)) of(card).branch = true;
  for (const [card, path] of worktrees) of(card).worktree = path;
  for (const card of remoteCards) of(card);
  const drafts = readOf('the open draft pull requests', () => JSON.parse(gh(repository ? [...DRAFT_READ, '--repo', `github.com/${repository}`] : DRAFT_READ)));
  if (!Array.isArray(drafts) || !drafts.every((pull) => Number.isInteger(pull?.number) && typeof pull.headRefName === 'string')) {
    throw new Error('the open draft pull requests could not be read: gh pr list printed no list of pull requests');
  }
  if (drafts.length >= DRAFT_LIMIT) throw new Error(`the open draft pull requests could not all be read: gh pr list reached its limit of ${DRAFT_LIMIT}`);
  for (const { number, headRefName } of drafts) {
    const card = JOB_BRANCH.exec(headRefName)?.[1];
    if (card && of(Number(card)).draft === undefined) of(Number(card)).draft = number;
  }
  return new Map([...sources].sort(([a], [b]) => a - b));
}

// The address of a live terminal running a program for each card of `worktrees` (card → its job worktree): one labelled as
// the card's job in space `space`, where there is one, on any machine or with `localOnly` on this one, or one of this machine whose folder is the card's job worktree or inside it. Each is
// judged by their native activity, with marked Windows launchers also considered for explicit runtime verification.
// A running holder wins over a stopped job; `hidden` marks a labelled Codex job Herdr shows with no foreground. Throws when a
// listing cannot be read or `readJob` refuses a listed or matched terminal.
/** @param {{ hc: HerdrCommand, space: string | undefined, worktrees: Map<number, string | undefined>, except?: string, platform?: NodeJS.Platform, stoppedWindowsLaunchers?: boolean, localOnly?: boolean }} options */
async function runningTerminals({ hc, space, worktrees, except, platform = process.platform, stoppedWindowsLaunchers = false, localOnly = false }) {
  /** @type {Map<number, { address: string, stopped: string | undefined, hidden: boolean }>} */
  const running = new Map();
  const read = new Map();
  const judge = async (address, card) => {
    if (address === except && except !== undefined) return;
    if (!read.has(address)) {
      const { record, job } = await readJob(hc, address, true);
      // Classify the marked launcher before checking its foreground so an ambiguous record cannot fall through to replacement.
      const launcher = stoppedWindowsLaunchers && stoppedKind(job) && isLaunchCommand(record.argv, 'launch-job')
        && windowsAbsolutePath(record.argv[0]);
      read.set(address, { ...job, running: job.running || Boolean(launcher), hidden: job.activity === 'hidden' });
    }
    const state = read.get(address);
    const owner = card ?? Number(state.labels?.['fabraik.card']);
    if (!state.running || !worktrees.has(owner)) return;
    const stopped = stoppedKind(state);
    const previous = running.get(owner);
    if (!previous || (previous.stopped && !stopped)) running.set(owner, { address, stopped, hidden: state.hidden });
  };
  if (space) {
    for (const { address, state } of await jobTerminals(hc, ['fabraik.role=job', `fabraik.space=${space}`])) {
      if (localOnly && remoteMachine(address) !== undefined) continue;
      if (isLive(address, state)) await judge(address, undefined);
    }
  }
  for (const { address, state, cwd } of await jobTerminals(hc, [])) {
    if (remoteMachine(address) !== undefined || !isLive(address, state)) continue;
    if (read.has(address) && cwd === undefined) continue;
    if (typeof cwd !== 'string') throw new Error(`hc ls listed terminal ${address} with no readable folder`);
    for (const [card, path] of worktrees) {
      if (path && (platform === 'win32' ? insideFolder(cwd, path) : cwd === path || cwd.startsWith(path + sep))) await judge(address, card);
    }
  }
  return running;
}

// The verdict on each card of `sources` (see jobSources), in card order, as `{ card, verdict, detail }` and, on `stopped`,
// the terminal's `address`, the first that applies after the card is known and its comments were read: `running` where
// `running` (see runningTerminals) or a Claude job of `remote` (see placedJobs) names a terminal that is not stopped; `held` where its board card in `cards`
// is closed or a proposal, its comments in `details` (fetchCardDetails) hold one whose first line starts `Needs owner:`, its
// column is not one of UNDERWAY_STATUSES, or it is in AWAITING_PUSH without the show-me-first marker; `stopped` where one of them names a terminal the coordinator has stopped, with its kind,
// and no hold applies; `elsewhere` where it has only a draft pull request and its newest claim names no claim, another
// machine than `hostname` or a cloud build; else `continue`, naming its sources. A terminal of this machine is named before a
// remote one, and every remote terminal the verdict does not name ends its detail. An open card is in `cards` only
// from the board read, so one absent from it throws, as does one whose comments could not be read, whose older comments
// were not read and the answer depends on them, or a card in AWAITING_PUSH with a label that is not text.
function unfinishedVerdicts({ root, sources, cards, details, running, remote, hostname, classify }) {
  return [...sources].map(([card, { branch, worktree, draft }]) => {
    /** @type {RemoteJob[]} */
    const remoteJobs = remote?.get(card) ?? [];
    const verdict = (kind, detail, address) => {
      const others = remoteJobs.filter((job) => job.address !== address).map(({ address: other, program, stopped }) =>
        `terminal ${other}${program === 'shell' ? ' no longer runs its job' : stopped ? ` stopped: ${stopped}` : ''}`);
      return { card, verdict: kind, detail: [detail, ...others].filter(Boolean).join(', '), ...(kind === 'stopped' && { address }) };
    };
    const local = running.get(card);
    const terminals = [...(local ? [local] : []), ...remoteJobs.filter(({ program }) => program === 'claude')];
    const terminal = terminals.find(({ stopped }) => !stopped) ?? terminals[0];
    const board = cards.get(card);
    if (!board) throw new Error(`card ${cardRef(card)} is open but not on the board read`);
    const read = details.get(card);
    if (read.unavailable !== undefined) throw new Error(`card ${cardRef(card)}'s comments could not be read: ${read.unavailable}`);
    if (terminal && !terminal.stopped) return verdict('running', `terminal ${terminal.address}`, terminal.address);
    if (board.state !== 'OPEN') {
      if (!classify) return verdict('held', 'its card is closed');
      const classed = branch || worktree ? classify(card, { branch }) : undefined;
      return verdict('held', `its card is closed, sweep class ${classed?.cls ?? 'unknown'}`);
    }
    if (cardIneligibility(board)) return verdict('held', 'its card is a proposal');
    if (read.comments.some((comment) => comment.trimStart().startsWith('Needs owner:'))) return verdict('held', 'its card has a Needs owner: comment');
    // A Needs owner: comment or the newest claim may be among the older comments.
    if (read.commentsUnavailable !== null) throw new Error(`card ${cardRef(card)}'s older comments were not read: ${read.commentsUnavailable}`);
    if (!UNDERWAY_STATUSES.includes(board.status)) return verdict('held', `its card is in ${board.status}`);
    if (board.status === AWAITING_PUSH && !showFirstAmong(card, board.labels)) return verdict('held', `its card is in ${AWAITING_PUSH} without show-me-first`);
    if (terminal) return verdict('stopped', `${terminal.stopped}, terminal ${terminal.address}`, terminal.address);
    if (!branch && !worktree && remoteJobs.length === 0) {
      const { machine, runtime } = newestClaim(read.comments);
      const pull = `draft pull request ${cardRef(draft)}`;
      if (machine === undefined) return verdict('elsewhere', `${pull}, no claim names this machine`);
      if (machine !== hostname || runtime === CLOUD_RUNTIME) return verdict('elsewhere', `${pull}, claimed by ${[machine, runtime].filter(Boolean).join(', ')}`);
    }
    const named = [branch && `branch job/${card}`, worktree && `worktree ${relative(root, worktree)}`, draft !== undefined && `draft pull request ${cardRef(draft)}`];
    return verdict('continue', named.filter(Boolean).join(', '));
  });
}

// The verdicts of unfinishedVerdicts on the unfinished jobs, or on card `only`'s alone where it is given, an empty list where
// there is none. It reads the repository's job branches and worktrees through `git`, the open draft pull requests, the board
// and the comments of each card found through the gated `gh`, and Herdr through `hc`. A card missing from the board read is
// read from its issue: a closed one enters `cards` as closed, an open one throws in unfinishedVerdicts, and one whose issue cannot
// be read throws here, naming the card and the cause; it throws, naming the cause, where any read fails. `remote` is the
// project's jobs on its worker (see placedJobs); where it is given, no other remote terminal is judged.
/** @param {{ root: string, git: (args: string[]) => string, gate: ReturnType<typeof trackerGate>, board?: import('./board.mjs').BoardIdentity, hc: HerdrCommand, space: string | undefined, hostname: string, only?: number, platform?: NodeJS.Platform, worktrees: Map<number, string>, repository?: string, except?: string, stoppedWindowsLaunchers?: boolean, classify?: (card: number, source: { branch: boolean }) => { cls: string } | undefined, remote?: Map<number, RemoteJob[]> }} reads */
async function unfinishedJobs({ root, git, gate, board, hc, space, hostname, only, platform = process.platform,
  worktrees, repository, except, stoppedWindowsLaunchers, classify, remote }) {
  const { gh } = gate;
  const sources = jobSources({ worktrees, git, gh, repository, remoteCards: remote?.keys() });
  if (only !== undefined) for (const card of sources.keys()) if (card !== only) sources.delete(card);
  if (sources.size === 0) return [];
  const numbers = [...sources.keys()];
  const cards = new Map(readOf('the board', () => fetchBoard(gh, { board })).map(normalizeItem).map((card) => [card.number, card]));
  for (const card of numbers) {
    if (cards.has(card)) continue;
    const { state } = readOf(`card ${cardRef(card)}'s issue`, () => JSON.parse(gh(['issue', 'view', String(card), '--repo', claimRepository(board), '--json', 'state'])));
    if (state === 'CLOSED') cards.set(card, { state });
  }
  const details = fetchCardDetails(gh, numbers, undefined, board);
  gate.check();
  const running = await runningTerminals({ hc, space, except, platform, stoppedWindowsLaunchers, localOnly: remote !== undefined,
    worktrees: new Map([...sources].map(([card, { worktree }]) => [card, worktree])) });
  return unfinishedVerdicts({ root, sources, cards, details, running, remote, hostname, classify });
}

const verdictLine = ({ card, verdict, detail }) => `${cardRef(card)} ${verdict}: ${detail}`;

// Prints one line per unfinished job in card order, `#N <verdict>: <detail>` (see unfinishedVerdicts), or that there is none.
// A job is unfinished where its card has a local branch job/N, a job worktree or an open draft pull request, or where `fleet`
// places `project` on a worker that holds a live job of it, read through `workerReads` (see placedJobs). A held closed card
// includes its sweep class, or unknown when there is no local proof. Exit 0 complete;
// 1 where any read fails or answers what it does not read: it prints `Unfinished jobs unknown: <cause>` and no verdict, since
// a job that cannot be seen is not gone.
/** @param {TrackerTools & { root: string, herdrApp: HerdrCommand, hc: HerdrCommand, git: (args: string[]) => string, hostname: string, platform?: NodeJS.Platform, classify?: (card: number, source: { branch: boolean, head?: string, gh: ReturnType<typeof trackerGate>['gh'] }) => { cls: string }, fleet?: () => import('./settings-state.mjs').Fleet, workerReads?: WorkerReads, project?: DependentProject }} options */
export async function listUnfinished({ root, herdrApp, hc, git, hostname, print, platform = process.platform, classify, fleet, workerReads = { hc: () => hc, clock: () => performance.now() }, project, ...tracker }) {
  const gate = trackerGate(tracker.rawGh);
  let verdicts;
  try {
    const here = localProjectSpaces(await listSpaces(herdrApp), root, platform);
    if (here.length > 1) throw new Error(manySpaces(here, root));
    const remote = await placedJobs({ fleet, workerReads, project });
    const board = tracker.readBoard?.(gate.gh);
    const registered = registeredJobWorktrees(root, git, platform);
    verdicts = await unfinishedJobs({ root, git, gate, board, hc, space: here[0]?.id, hostname, platform, remote,
      worktrees: jobWorktreePaths(registered),
      classify: (card, { branch }) => classify?.(card, { branch, head: registered.get(card)?.head, gh: gate.gh }) });
  } catch (error) {
    const ended = gate.ended(print);
    if (ended !== undefined) return ended;
    print(`Unfinished jobs unknown: ${oneLine(/** @type {Error} */ (error).message)}`);
    return 1;
  }
  const ended = gate.ended(print);
  if (ended !== undefined) return ended;
  if (verdicts.length === 0) print('There is no unfinished job.');
  for (const verdict of verdicts) print(verdictLine(verdict));
  return 0;
}

export const V4_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const RUNTIME_NAMES = { claude: 'Claude Code', codex: 'Codex' };
const CODEX_JOB_FLAGS = ['--no-daemon', '--enable', 'default_mode_request_user_input'];
// The launch word that runs a Codex job under its preflight's Codex home, after the job marks and before the executable.
const CODEX_HOME_WORD = 'CODEX_HOME=';
// The capability of a workflow version whose own Codex hooks run from its store copy.
const CODEX_HOOK_DISPATCH = 'codex-hook-dispatch';
const CODEX_LAUNCH_HELD = 'Codex child launch is held pending job binding and guard activation';
export const ENVIRONMENT_WORD = /^[A-Za-z_][A-Za-z0-9_]*=/;
// Leaves the store's copy of `commit` verified, repairing it, which prints the paths it moves, where it fails the check.
function ensureWorkflowSnapshot(root, commit, dir) {
  try {
    verifyWorkflowSnapshot({ cwd: root, commit, dir });
  } catch {
    repairWorkflowSnapshot({ cwd: root, commit });
  }
}

// A home's Codex hooks, ready to launch: the check functions exist and the hooks report ready with a verifiable Codex executable
// and the absolute Codex home its app-server ran under.
async function readyCodexHooks({ checkCodexHooks, observeCodexBinding, root }) {
  if (!checkCodexHooks || !observeCodexBinding) throw new Error(CODEX_LAUNCH_HELD);
  const hooks = await checkCodexHooks({ root });
  if (hooks?.status !== 'ready' || !isCodexExecutablePath(hooks.executable) || !CODEX_RELEASE.test(hooks.release)
    || typeof hooks.codexHome !== 'string' || !isAbsolute(hooks.codexHome) || resolve(hooks.codexHome) !== hooks.codexHome
    || typeof hooks.verifyExecutable !== 'function') throw new Error(CODEX_LAUNCH_HELD);
  return hooks;
}

// Why a pinned Codex job record cannot carry on at its bound workflow version, or '' when it can: the record's version
// matches the binding and is on the reviewed main. A home's job on a version without its own hook dispatch runs the home
// checkout's hooks, so that checkout must also be at the version.
function codexPinCause({ owner, address, native, binding }) {
  const workflow = recordWorkflow({ address, native, labels: native.labels });
  if (!workflow?.commit) return workflow?.cause ?? `its record ${address} carries no workflow version`;
  if (workflow.commit !== binding.workflow) return `its record ${address} carries the workflow version ${workflow.commit}, not its bound ${binding.workflow}`;
  if (!onReviewedMain({ cwd: owner, commit: binding.workflow })) return `its workflow version ${binding.workflow} is not on the reviewed origin/main`;
  if (binding.version === 2 && !pinCapabilities({ cwd: owner, commit: binding.workflow }).has(CODEX_HOOK_DISPATCH)
    && !checkoutAtVersion({ cwd: owner, commit: binding.workflow })) {
    return `the home ${owner} is not checked out at its workflow version ${binding.workflow} with no tracked file changed`;
  }
  return '';
}

// The notice for the job of card `card` that keeps the workflow version `commit` while a shared contract of `runtime`'s jobs
// differs in the checkout at `owner` or cannot be compared, also printed; undefined where none does.
/** @param {{ owner: string, card: number, commit: string, runtime: 'claude' | 'codex', print: (line: string) => void }} options */
function workflowDriftNotice({ owner, card, commit, runtime, print }) {
  let drifted;
  try {
    drifted = workflowDrift({ cwd: owner, commit, root: owner, runtime }).join(', ');
  } catch (error) {
    drifted = `shared contracts (they could not be compared: ${/** @type {Error} */ (error).message})`;
  }
  if (!drifted) return undefined;
  const mergeWatch = 'node "$FABRAIK_WORKFLOW_ROOT/scripts/merge-watch.mjs"';
  const queued = runtime === 'codex' ? `, or with ${mergeWatch} --queue-withdraw <n> <head> <entry-id> where it is queued` : '';
  const notice = `Workflow drift: the integration checkout's ${drifted} differ from this job's workflow version ${commit}, which it keeps, so its delivery stays stopped. `
    + `Recover by withdrawing with gh pr ready <n> --undo while the pull request is still open${queued}, then running ${mergeWatch} <n> until no record is retained; `
    + 'only then are its records removed and a new job started.';
  print(`Card ${card}'s job is told: ${notice}`);
  return notice;
}

// The workflow version one job record claims: `{ commit, mark }` from the workflow root mark its retained launch argv
// carries, through env or a Windows tab's launch-job command at either the pinned or the root's script, which its
// `fabraik.workflow` label must match; `{ commit }` from the label alone where Herdr kept no launch argv, as on a restored
// shell; null for a pre-pin record, which has neither; or `{ cause }`, which never quotes the mark or label, since a worker may
// have written them.
function recordWorkflow({ address, native, labels }) {
  const label = labels?.['fabraik.workflow'];
  const argv = Array.isArray(native?.argv) ? native.argv : [];
  const windowsLauncher = isLaunchCommand(argv, 'launch-job');
  const launched = windowsLauncher || argv[0] === LAUNCH_PROGRAM;
  const first = windowsLauncher ? 3 : 1;
  const program = argv.findIndex((word, i) => i >= first && !ENVIRONMENT_WORD.test(word));
  const environment = launched ? argv.slice(first, program === -1 ? argv.length : program) : [];
  const marks = environment.filter((word) => word.startsWith(WORKFLOW_ROOT_MARK)).map((word) => word.slice(WORKFLOW_ROOT_MARK.length));
  if (marks.length > 1) return { cause: `its record ${address} carries more than one workflow root mark` };
  const [mark] = marks;
  if (mark !== undefined) {
    const commit = windowsLauncher ? win32.basename(mark) : basename(mark);
    if (!FULL_COMMIT.test(commit)) return { cause: `its record ${address} carries a workflow root mark that names no commit` };
    if (label !== commit) return { cause: `its record ${address} carries a workflow root mark that its fabraik.workflow label does not match` };
    return { commit, mark };
  }
  if (label === undefined) return null;
  if (launched) return { cause: `its record ${address} carries a fabraik.workflow label but no workflow root mark` };
  if (typeof label !== 'string' || !FULL_COMMIT.test(label)) return { cause: `its record ${address} carries a fabraik.workflow label that is no commit` };
  return { commit: label };
}

/** @typedef {{ status: 'ready', executable: string, release: string, codexHome: string, verifyExecutable: () => void }} CodexHookPreflight */

const isCodexExecutablePath = (path) => typeof path === 'string' && isAbsolute(path) && resolve(path) === path && basename(path) === 'codex';
const CODEX_RELEASE = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const ELF_MAGIC = Buffer.from([0x7f, 0x45, 0x4c, 0x46]);
// `pacman -Q openai-codex`: the full version, then its pkgver without the epoch and pkgrel.
const CODEX_PACKAGE_QUERY = /^openai-codex ((?:\d+:)?([^\s/-]+)-[^\s/-]+)$/;

// A versioned install keeps a normal update from replacing the executable that answered hooks/list.
/** @param {string} executable
 * @param {(release: string) => string} findRelease
 * @returns {string} */
export function requireVersionedCodex(executable, findRelease) {
  const diagnosis = 'the native executable does not match a version-addressed mise Codex installation';
  if (!isCodexExecutablePath(executable)) throw new Error(diagnosis);
  const releaseDir = dirname(dirname(executable));
  const release = basename(releaseDir);
  if (!CODEX_RELEASE.test(release) || executable !== join(releaseDir, 'bin', 'codex')) throw new Error(diagnosis);
  try {
    if (lstatSync(executable).isFile() && realpathSync.native(executable) === executable) {
      accessSync(executable, constants.X_OK);
      if (findRelease(release) === releaseDir) return release;
    }
  } catch (cause) {
    throw new Error(diagnosis, { cause });
  }
  throw new Error(diagnosis);
}

// The Codex the preflight runs: the one mise selects for the integration root, whose refusal stands, else the packaged one.
/** @param {{ which: () => string | null, findRelease: (release: string) => string, queryPackage: () => { executable: string, release: string } }} sources
 * @returns {{ executable: string, release: string }} */
export function selectCodex({ which, findRelease, queryPackage }) {
  const executable = which();
  if (executable !== null) return { executable, release: requireVersionedCodex(executable, findRelease) };
  try {
    return queryPackage();
  } catch (error) {
    throw new Error(`no Codex installation the preflight can verify: mise selects none for the integration root, and ${/** @type {Error} */ (error).message}`);
  }
}

// The stat of `path` once it and every folder above it are root's alone: owned by root, writable by neither group nor
// others and no symbolic link, with `path` a regular file or a folder as `file` says. Throws `<path> <cause>` otherwise.
function rootOnlyStat(path, file, lstat) {
  let leaf;
  for (let current = path, wantFile = file; ; current = dirname(current), wantFile = false) {
    let stat;
    try {
      stat = lstat(current, { bigint: true });
    } catch (error) {
      const { code, message } = /** @type {NodeJS.ErrnoException} */ (error);
      throw new Error(`${current} is unreadable (${code ?? message})`);
    }
    if (stat.isSymbolicLink()) throw new Error(`${current} is a symbolic link`);
    if (wantFile ? !stat.isFile() : !stat.isDirectory()) throw new Error(`${current} is not a ${wantFile ? 'regular file' : 'folder'}`);
    if (Number(stat.uid) !== 0) throw new Error(`${current} is not owned by root`);
    if ((Number(stat.mode) & 0o022) !== 0) throw new Error(`${current} is writable by group or others`);
    leaf ??= stat;
    if (current === '/') return leaf;
  }
}

// Whether the file at `path` that `stat` describes starts with the ELF magic. The open follows no link and never
// blocks, so a swapped link or a pipe cannot stand in for the file.
function isNativeFile(path, stat) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const opened = fstatSync(fd, { bigint: true });
    if (!opened.isFile() || opened.dev !== stat.dev || opened.ino !== stat.ino) return false;
    const magic = Buffer.alloc(ELF_MAGIC.length);
    return readSync(fd, magic, 0, magic.length, 0) === magic.length && magic.equals(ELF_MAGIC);
  } finally {
    closeSync(fd);
  }
}

// The `openai-codex` package's file list and version, read only once pacman, its configuration and its local database
// are root's alone, so no user can make the query report a file it did not install.
/** @returns {{ files: string[], query: string }} */
export function queryCodexPackage({ lstat = lstatSync, run }) {
  const trusted = (path, file) => {
    try {
      rootOnlyStat(path, file, lstat);
    } catch (error) {
      throw new Error(`package query is not trustworthy: ${/** @type {Error} */ (error).message}`);
    }
  };
  trusted('/usr/bin/pacman', true);
  trusted('/etc/pacman.conf', true);
  trusted('/var/lib/pacman/local', false);
  // The absolute program and the bare environment keep PATH, LD_PRELOAD and the like out of the query.
  const pacman = (action) => run('/usr/bin/pacman', ['--root', '/', '--config', '/etc/pacman.conf', '--dbpath', '/var/lib/pacman/', action, 'openai-codex'],
    { env: { LC_ALL: 'C', PATH: '/usr/bin' }, timeout: 5000, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 });
  const files = pacman('-Qlq').split('\n').filter((line) => line !== '');
  const query = pacman('-Q').trim();
  const full = CODEX_PACKAGE_QUERY.exec(query)?.[1];
  if (!full) throw new Error(`package query reported ${query}, not an openai-codex version`);
  const entry = `/var/lib/pacman/local/openai-codex-${full}`;
  trusted(entry, false);
  trusted(`${entry}/files`, true);
  return { files, query };
}

// The one native `codex` the package lists, with its release. Every listed `codex` must be root's alone before any
// byte of one is read, so a pipe or a user's file is refused before it is opened.
/** @param {string[]} files
 * @param {string} query
 * @returns {{ executable: string, release: string }} */
export function requirePackagedCodex(files, query, { lstat = lstatSync, native = isNativeFile } = {}) {
  const candidates = files.filter((path) => basename(path) === 'codex' && !path.endsWith('/')).map((path) => {
    if (!isCodexExecutablePath(path)) throw new Error(`the openai-codex package lists ${path}, which is not a canonical path`);
    try {
      return { path, stat: rootOnlyStat(path, true, lstat) };
    } catch (error) {
      throw new Error(`the openai-codex package's ${path} is not root's alone: ${/** @type {Error} */ (error).message}`);
    }
  });
  const natives = candidates.filter(({ path, stat }) => native(path, stat));
  if (natives.length !== 1) throw new Error(`the openai-codex package lists ${natives.length} native codex executables, not one`);
  const release = CODEX_PACKAGE_QUERY.exec(query)?.[2];
  if (!release || !CODEX_RELEASE.test(release)) throw new Error(`the openai-codex package version in ${query} is not a Codex release`);
  return { executable: natives[0].path, release };
}

// The canonical regular file at `executable`, or undefined where it is not one or cannot be read.
function canonicalCodexFile(executable, lstat, realpath) {
  try {
    if (!isCodexExecutablePath(executable) || realpath(executable) !== executable) return undefined;
    const stat = lstat(executable, { bigint: true });
    return stat.isFile() ? stat : undefined;
  } catch {
    return undefined;
  }
}

// Pins the selected file by device, inode, change time and size before it runs; `verifyExecutable` then requires that
// same file, unchanged and now native. Known limits: a mise-selected file runs once in the preflight, as its owner,
// before the native check refuses it; a native file at the pinned path that re-executes a different file in the same
// process while keeping its arguments and version passes; a replacement put back before the final check, or made after it and before
// Herdr's process opens the path, is not observed; a same-user PATH can shadow `mise`.
/** @param {string} executable
 * @param {string} release
 * @returns {{ executable: string, release: string, verifyExecutable: () => void }} */
// eslint-disable-next-line no-restricted-syntax -- plain realpath: trust, self-check that the pinned file is its own physical path
export function pinCodexExecutable(executable, release, { lstat = lstatSync, realpath = realpathSync.native, native = isNativeFile } = {}) {
  const pinned = canonicalCodexFile(executable, lstat, realpath);
  if (!pinned) throw new Error(`native Codex executable ${executable} is not a canonical regular file`);
  const verifyExecutable = () => {
    const stat = canonicalCodexFile(executable, lstat, realpath);
    if (!stat || stat.dev !== pinned.dev || stat.ino !== pinned.ino || stat.ctimeNs !== pinned.ctimeNs || stat.size !== pinned.size) throw new Error(`native Codex executable ${executable} changed since the preflight`);
    if (!native(executable, stat)) throw new Error(`native Codex executable ${executable} is not a native executable`);
  };
  return { executable, release, verifyExecutable };
}

// The physical path of the Codex home a Codex job runs under: a set `CODEX_HOME`, else the account folder Omarchy's
// switcher prints, else `~/.codex`. `accountHome` returns the switcher's output, or null where no switcher is installed.
/** @param {NodeJS.ProcessEnv} env
 * @param {string} userHome
 * @param {() => string | null} accountHome
 * @returns {string} */
export function chooseCodexHome(env, userHome, accountHome) {
  let chosen = env.CODEX_HOME ?? '';
  if (chosen && !isAbsolute(chosen)) throw new Error(`CODEX_HOME ${chosen} is not an absolute path`);
  if (!chosen) {
    let output;
    try {
      output = accountHome();
    } catch (error) {
      throw new Error(`Codex home chooser failed: ${/** @type {Error} */ (error).message}`);
    }
    if (output && (!isAbsolute(output) || resolve(output) !== output || !statSync(output, { throwIfNoEntry: false })?.isDirectory())) {
      throw new Error(`Codex home chooser printed ${output}, not an existing absolute folder`);
    }
    chosen = output || join(userHome, '.codex');
  }
  let physical;
  try {
    physical = realpathSync.native(chosen);
  } catch {
    physical = undefined;
  }
  if (physical === undefined || !statSync(physical).isDirectory()) throw new Error(`Codex home ${chosen} is not an existing folder`);
  return physical;
}

// Text from a failure, safe to print: secrets redacted, URLs and control characters replaced, at most 300 characters.
/** @param {string} text */
function diagnosticDetail(text) {
  return redact(text).replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '[URL]')
    .replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, ' ').slice(0, 300);
}

// The executable `mise which codex` selects, or null where mise is absent or affirmatively selects none. `run` runs
// mise with its arguments and returns its output. A lookup that did not finish is refused, never read as no selection;
// so is a nonzero exit while `mise ls --current` lists a Codex or cannot answer, as a configuration mise cannot read.
// A configuration failure is named by a fixed reason; mise's text beyond its first stderr line is never printed.
/** @param {(args: string[]) => string} run
 * @returns {string | null} */
export function readMiseCodex(run) {
  try {
    return run(['which', 'codex']).trim() || null;
  } catch (error) {
    const { code, status, signal, message, stderr } = /** @type {NodeJS.ErrnoException & { status?: number | null, signal?: string | null, stderr?: string | Buffer }} */ (error);
    if (code === 'ENOENT') return null;
    if (typeof status !== 'number') throw new Error(`mise which codex failed: ${signal ?? code ?? message}`);
    try {
      const selected = JSON.parse(run(['ls', '--current', '--json', 'codex']));
      if (Array.isArray(selected) && selected.length === 0) return null;
    } catch {
      // mise could not answer either: refuse below with the cause of the first failure
    }
    const lines = String(stderr ?? '').split(/\r?\n/);
    const cause = lines.some((line) => line.startsWith('mise ERROR Config files in ') && line.includes('are not trusted')) ? 'mise configuration is not trusted'
      : lines.some((line) => line.includes('Invalid TOML') || line.includes('TOML parse error')) ? 'mise configuration is invalid'
        : diagnosticDetail(lines[0]).trim();
    throw new Error(`mise which codex failed: ${cause || `exit status ${status}`}`);
  }
}

// Refuses the app-server that answered unless its process is still the pinned file as started: no child processes,
// the exact start arguments and the pinned release in its user agent.
/** @param {{ pid: number | undefined, executable: string, release: string, client: string, userAgent: unknown }} responder */
export function requireResponderIdentity({ pid, executable, release, client, userAgent }, { read = (path) => readFileSync(path, 'utf8'), list = (path) => readdirSync(path) } = {}) {
  const cause = () => {
    try {
      if (list(`/proc/${pid}/task`).some((tid) => read(`/proc/${pid}/task/${tid}/children`).trim() !== '')) return 'it has child processes';
      const words = read(`/proc/${pid}/cmdline`).split('\0');
      if (words.at(-1) === '') words.pop();
      if (!isDeepStrictEqual(words, [executable, 'app-server', '--listen', 'stdio://'])) return 'its command line differs from its start';
    } catch (error) {
      const { code, message } = /** @type {NodeJS.ErrnoException} */ (error);
      return `its process evidence is unreadable (${code ?? message})`;
    }
    if (typeof userAgent !== 'string' || !userAgent.startsWith(`${client}/${release} `)) return `it reports ${userAgent}, not ${client}/${release}`;
    return '';
  };
  const refused = cause();
  if (refused) throw new Error(`native Codex app-server is not the pinned executable: ${refused}`);
}

// A Codex record with a lost label must not fall through to the historic Claude session-label path.
function isCodexJobRecord({ native }) {
  const argv = Array.isArray(native.argv) ? native.argv : [];
  const executable = argv[0] === LAUNCH_PROGRAM ? argv.slice(1).find((arg) => typeof arg === 'string' && !arg.includes('=')) : argv[0];
  return native.labels?.['fabraik.runtime'] === 'codex' || native.agent === 'codex' || native.foreground?.name === 'codex'
    || (typeof executable === 'string' && basename(executable) === 'codex');
}

const jobRuntimeName = (name) => name === 'claude' || name === 'codex' ? name : undefined;

// Trust the foreground of a stopped job only when its available runtime evidence agrees.
function stoppedJobRuntime({ argv, foreground, labels, agent }, root, platform, node) {
  const windows = platform === 'win32';
  const launcher = windows && isLaunchCommand(argv, 'launch-job');
  const program = launcher || argv[0] === LAUNCH_PROGRAM
    ? argv.slice(launcher ? 3 : 1).find((arg) => typeof arg === 'string' && !ENVIRONMENT_WORD.test(arg))
    : argv[0];
  const retained = typeof program === 'string'
    ? jobRuntimeName(windows ? win32.basename(program).toLowerCase().replace(/\.exe$/, '') : basename(program))
    : undefined;

  let runtime = jobRuntimeName(foreground.name);
  if (launcher) {
    // The tab runs the coordinator of the job's own recorded workflow version in this root's store, whose common dir is the
    // integration root's `.git`, or the root's for a job launched before pins; the record's mark never names the path.
    const workflow = recordWorkflow({ address: '', native: { argv }, labels });
    const scripts = [win32.join(root, 'scripts', 'coordinator.mjs'),
      ...(workflow?.mark ? [win32.join(root, '.git', STORE, /** @type {string} */ (workflow.commit), 'scripts', 'coordinator.mjs')] : [])];
    if (retained !== 'claude' || !windowsAbsolutePath(argv[0]) || !windowsAbsolutePath(node) || !sameFolder(argv[0], node, 'win32')
      || !windowsAbsolutePath(argv[1]) || !scripts.some((script) => sameFolder(argv[1], script, 'win32'))) return undefined;
    const live = foreground.argv;
    if (runtime === undefined && isLaunchCommand(live, 'launch-job') && typeof foreground.name === 'string'
      && foreground.name.toLowerCase() === win32.basename(argv[0]).toLowerCase()
      && windowsAbsolutePath(live[0]) && sameFolder(live[0], argv[0], 'win32')
      && windowsAbsolutePath(live[1]) && sameFolder(live[1], argv[1], 'win32')
      && argv.every((arg) => typeof arg === 'string') && isDeepStrictEqual(live.slice(2), argv.slice(2))) {
      runtime = retained;
    }
  }

  if (runtime === 'codex' && labels?.['fabraik.session'] !== undefined) return undefined;
  const label = labels?.['fabraik.runtime'];
  const reportedAgent = jobRuntimeName(agent);
  if ((retained === undefined || retained === runtime) && (label === undefined || label === runtime)
    && (reportedAgent === undefined || reportedAgent === runtime)) return runtime;
  return undefined;
}

/** @param {{ root: string, card: number, space: string, address: string, herdrApp: HerdrCommand, hc: HerdrCommand, codexHome: string, projectRoot?: string, repositoryId?: string, prior?: CodexBinding, adopted?: string, parent?: string, argv?: string[], replacement?: boolean, launchTab?: string, running?: boolean, choice?: { model: string, effort: string }, proveProcess?: (proof: { native: unknown, codexHome: string, thread: string }) => () => void }} options
 * `codexHome` is the preflight's Codex home, which a `fabraik.codexhome` label or launch word recording one must name,
 * the label first since a restored shell keeps only its labels; a job recorded before either existed carries none and is
 * admitted as before, with no agreement claimed.
 * `projectRoot` and `repositoryId` are a home's enrolled project and its verified repository, which the binding must name;
 * `running` proves a stopped job, and `replacement` a replacement, live on its exact launch and its native Codex process,
 * which `proveProcess` throws to refuse and which nothing proves without it; `choice` is the predecessor's recorded model and effort,
 * which a replacement's labels must carry, with its `fabraik.codexhome` label. A retained home job must also hold its bound placement.
 * `prior` is the predecessor's binding, whose version and identity a replacement's must keep; `adopted` is the workflow version a
 * version 1 predecessor takes, so its replacement's must be version 3 at that commit.
 * `launchTab` is the tab a version 2 replacement was launched in, which its binding must name; the other versions name no tab.
 * Returns the binding, `reverify`, the re-verifier the process proof returned, which throws once the proven process has
 * changed; undefined on the predecessor path, which proves no process, and `space`, the project space a version 2
 * predecessor's placement read listed. */
async function boundCodexJob(native, receipt, options) {
  const { root, card, space, address, herdrApp, hc, codexHome, projectRoot, repositoryId, prior, adopted, parent, argv, replacement = false, launchTab, running = false, choice, proveProcess } = options;
  if (receipt == null) throw new Error(`the Codex binding at ${address} is unavailable`);
  const binding = validateCodexBinding(receipt, root, address);
  const labels = native?.labels;
  if (native?.address !== address || native.keep !== true || native.cwd !== root
    || native.created_ms !== binding.terminalCreatedMs || native.parent !== binding.parentAddress
    || (parent !== undefined && native.parent !== parent) || binding.card !== card
    || labels?.['fabraik.role'] !== 'job' || labels['fabraik.space'] !== space || labels['herdr.space'] !== space
    || labels['fabraik.runtime'] !== 'codex' || labels['fabraik.card'] !== String(card) || labels['fabraik.runstart'] !== binding.runStart) {
    throw new Error(`the Codex binding does not match the native job record at ${address}`);
  }
  const kept = prior && adopted !== undefined ? { ...prior, version: 3, workflow: adopted } : prior;
  if (kept && (binding.version !== kept.version || binding.repositoryId !== kept.repositoryId || binding.runStart !== kept.runStart || binding.threadId !== kept.threadId
    || binding.projectRoot !== kept.projectRoot || binding.spaceId !== kept.spaceId || binding.tabId !== (kept.version === 2 ? launchTab : kept.tabId) || binding.workflow !== kept.workflow)) {
    throw new Error(`the Codex binding at ${address} does not preserve the original repository, run, thread, project, space, tab and workflow version`);
  }
  if (projectRoot !== undefined && (binding.version !== 2 || binding.projectRoot !== projectRoot)) {
    throw new Error(`the Codex binding at ${address} is for the project ${binding.projectRoot ?? 'of no home'}, not ${projectRoot}`);
  }
  if (repositoryId !== undefined && binding.repositoryId !== repositoryId) {
    throw new Error(`the Codex binding at ${address} is for the repository ${binding.repositoryId}, not ${repositoryId}`);
  }
  if (binding.version === 2 && labels['fabraik.repository'] !== binding.repositoryId) {
    throw new Error(`the Codex job at ${address} is labelled for the repository ${labels['fabraik.repository'] ?? 'of no label'}, not ${binding.repositoryId}`);
  }
  if (binding.version === 3 && labels['fabraik.workflow'] !== binding.workflow) {
    throw new Error(`the Codex job at ${address} is labelled for the workflow version ${labels['fabraik.workflow'] ?? 'of no label'}, not ${binding.workflow}`);
  }
  if (!Array.isArray(native.argv) || !native.argv.every((arg) => typeof arg === 'string')) {
    throw new Error(`the Codex job at ${address} has unreadable native launch arguments`);
  }
  // A pinned job launches with the store copy of its bound commit, and a home's, version 2, also with its repository.
  const workflowRoot = binding.version !== 1 ? join(workflowStore(root), /** @type {string} */ (binding.workflow)) : undefined;
  const marks = workflowRoot === undefined ? jobLaunchMarks(card, binding.runStart) : jobLaunchMarks(card, binding.runStart, workflowRoot, binding.version === 2 ? binding.repositoryId : undefined);
  const foreign = native.argv.slice(0, marks.length).find((word) => word.startsWith(WORKFLOW_ROOT_MARK) && word !== `${WORKFLOW_ROOT_MARK}${workflowRoot}`);
  if (workflowRoot !== undefined && foreign !== undefined) {
    throw new Error(`the Codex job at ${address} carries the workflow root mark ${foreign.slice(WORKFLOW_ROOT_MARK.length)}, not ${workflowRoot}`);
  }
  const labelledHome = labels['fabraik.codexhome'];
  if (labelledHome !== undefined && labelledHome !== codexHome) {
    throw new Error(`the Codex job at ${address} ran under Codex home ${labelledHome}, not the selected ${codexHome}`);
  }
  const recordedHome = native.argv[marks.length]?.startsWith(CODEX_HOME_WORD) ? native.argv[marks.length] : undefined;
  if (recordedHome !== undefined && recordedHome !== `${CODEX_HOME_WORD}${codexHome}`) {
    throw new Error(`the Codex job at ${address} ran under Codex home ${recordedHome.slice(CODEX_HOME_WORD.length)}, not the selected ${codexHome}`);
  }
  const launched = recordedHome === undefined ? marks : [...marks, recordedHome];
  const executable = native.argv[launched.length];
  const expected = argv ?? [...launched, isCodexExecutablePath(executable) ? executable : 'codex', ...CODEX_JOB_FLAGS];
  const hasLaunch = (!argv || native.argv.length === argv.length) && expected.every((arg, i) => native.argv[i] === arg);
  // Herdr can show a live Codex job with no foreground, so only its proven native process shows it running.
  let reverify;
  const unproven = () => {
    if (!hasLaunch || native.state !== 'live') return 'lacks its expected native Codex launch';
    if (!proveProcess) return 'lacks its proven native Codex process';
    try {
      reverify = proveProcess({ native, codexHome, thread: binding.threadId });
    } catch (error) {
      return `lacks its proven native Codex process (${/** @type {Error} */ (error).message})`;
    }
    return typeof reverify === 'function' ? undefined : 'lacks its proven native Codex process (the proof returned no re-verifier)';
  };
  if (running) {
    const cause = unproven();
    if (cause) throw new Error(`the stopped Codex job at ${address} ${cause}`);
  } else if (replacement) {
    const cause = unproven();
    if (cause) throw new Error(`the replacement at ${address} ${cause}`);
    if (labels['fabraik.model'] !== choice?.model || labels['fabraik.effort'] !== choice?.effort) {
      throw new Error(`the replacement at ${address} does not carry its predecessor's fabraik.model and fabraik.effort labels`);
    }
    if (labels['fabraik.codexhome'] !== codexHome) {
      throw new Error(`the replacement at ${address} does not carry the fabraik.codexhome label ${codexHome}`);
    }
  } else {
    // Herdr can restore an idle shell in the same kept terminal, replacing its original argv.
    const shell = isRestoredShell(native.argv);
    const idle = shell && native.state === 'live' && !interpretCoordinatorTerminal(address, native).running;
    if ((!idle && !(native.state === 'finished' && (hasLaunch || (!argv && shell)))) || (argv && !hasLaunch)) {
      throw new Error(`the Codex predecessor at ${address} is not a confirmed stopped record`);
    }
  }
  let placed;
  if (binding.version === 2 && !replacement) {
    // The missing-tab exception is taken only by a finished record whose herdr.tab label names its bound tab.
    const finished = native.state === 'finished' && labels['herdr.tab'] === binding.tabId;
    placed = await checkedCodexPlacement(binding, { herdrApp, hc, finished });
  }
  return { binding, reverify, space: placed };
}

// The issue repository of the cards on `board`.
const claimRepository = (board = CONFIGURED_BOARD) => `${board.owner}/${board.repository}`;
const nonempty = (value) => typeof value === 'string' && value.trim().length > 0;

function readClaimState(gh, card, board, kinds) {
  const { state, assignees, comments } = readOf('the claim card', () => JSON.parse(gh([
    'issue', 'view', String(card), '--repo', claimRepository(board), '--json', 'state,assignees,comments',
  ])));
  if (typeof state !== 'string' || !Array.isArray(assignees) || !assignees.every((entry) => nonempty(entry?.login))
    || !Array.isArray(comments) || !comments.every((entry) => typeof entry?.body === 'string')) {
    throw new Error('the card state, assignees or comments are incomplete');
  }
  const rows = fetchBoard(gh, { board, kinds });
  const cards = rows.filter(({ content }) => content?.number === card);
  if (cards.length !== 1 || !nonempty(cards[0].id) || rows.some(isContentUnresolved)) {
    throw new Error('the board does not show one unambiguous card');
  }
  const [item] = cards;
  const logins = assignees.map(({ login }) => login).sort();
  const index = comments.findLastIndex(({ body }) => isClaim(body));
  return { state, board: { ...normalizeItem(item), id: item.id }, logins, comments, claim: comments[index], position: index + 1 };
}

function claimStateEligible(read, status, login, kinds) {
  const { state, board, logins, comments } = read;
  return state === 'OPEN' && board.status === status && !cardIneligibility(board)
    && readyOnBoard({ ...board, status: 'Ready', assignees: [] }, kinds)
    && isDeepStrictEqual([...board.assignees].sort(), logins) && logins.every((assignee) => assignee === login)
    && !comments.some(({ body }) => body.trimStart().startsWith('Needs owner:'));
}

function verifiedClaim(read, { card, runStart }, login, board, kinds) {
  if (!nonempty(login) || !claimStateEligible(read, 'In progress', login, kinds)) throw new Error('the card is not eligible for stale claim repair');
  const { claim, comments } = read;
  const prefix = `https://github.com/${claimRepository(board)}/issues/${card}#issuecomment-`;
  const claimedAt = Date.parse(claim?.createdAt);
  if (!nonempty(claim?.id) || claim.author?.login !== login || !RUN_START.test(claim.createdAt)
    || !(claimedAt >= Date.parse(runStart)) || new Date(claimedAt).toISOString() !== claim.createdAt.replace('Z', '.000Z')
    || newestClaim([claim.body]).runtime !== 'Codex'
    || typeof claim.url !== 'string' || !claim.url.startsWith(prefix) || !/^[1-9]\d*$/.test(claim.url.slice(prefix.length))
    || comments.filter((comment) => comment.id === claim.id || comment.url === claim.url).length !== 1) {
    throw new Error('the card has no unique current claim by this Codex job account since its run start');
  }
}

// An enrolled project's job claims from the home, so its claim command must name that project, and only that one, as one
// bare word where the name is shell-safe or in double quotes.
function verifyClaimHistory(items, binding, { claim, position, comments }, login, project) {
  if (!Array.isArray(items) || !items.every((entry) => nonempty(entry?.item?.id) && nonempty(entry.item.type) && nonempty(entry.turnId))
    || new Set(items.map(({ item }) => item.id)).size !== items.length) throw new Error('Codex claim history contains malformed or duplicate items');
  const name = project === undefined ? '' : RegExp.escape(project);
  const scope = project === undefined ? '' : ` --project (?:${/^[A-Za-z0-9_./:@%+,=-]+$/.test(project) ? `${name}|` : ''}"${name}")`;
  const command = new RegExp(`^/usr/bin/bash -lc 'node scripts/board-claim\\.mjs ${binding.card}${scope} --intake [A-Za-z0-9_./-]+ --runtime (?:Codex|"Codex")'$`);
  const matches = items.filter(({ item, completedAtMs }) => item.type === 'commandExecution' && typeof item.command === 'string'
    && command.exec(item.command)?.[0] === item.command
    && !(Number.isSafeInteger(completedAtMs) && completedAtMs > 0 && completedAtMs < binding.terminalCreatedMs));
  const [entry] = matches;
  const completed = entry?.completedAtMs;
  if (matches.length !== 1 || entry.item.cwd !== binding.root || entry.item.status !== 'completed' || entry.item.exitCode !== 0
    || entry.outputDeferred || !Number.isSafeInteger(completed) || completed < binding.terminalCreatedMs
    || completed < Date.parse(binding.runStart) || completed < Date.parse(claim.createdAt)
    || (entry.startedAtMs != null && (!Number.isSafeInteger(entry.startedAtMs) || entry.startedAtMs > completed))
    || typeof entry.item.aggregatedOutput !== 'string') throw new Error('no unique completed native Codex claim command proves this run');

  const lines = entry.item.aggregatedOutput.trimEnd().split(/\r?\n/);
  const wrote = `wrote: ${JSON.stringify(['claim', claim.body, claim.url])}`;
  const after = `after: ${JSON.stringify(['claim', position, login, claim.createdAt, claim.url, claim.body.trimStart().split(/[\r\n]/, 1)[0]])}`;
  const outcome = `outcome: Free: the session's own claim, comment ${position} at ${claim.url}, is the first new claim, so it holds the card`;
  const count = Number(/^after: \["comments",([1-9]\d*)\]$/.exec(lines.at(-2) ?? '')?.[1]);
  const writes = lines.filter((line) => line.startsWith('wrote: ["claim",'));
  const afterClaims = lines.filter((line) => line.startsWith('after: ["claim",')
    && (line.startsWith(`after: ["claim",${position},`) || line.includes(JSON.stringify(claim.url))));
  if (lines.at(-1) !== outcome || lines.filter((line) => line.startsWith('outcome: ')).length !== 1
    || !Number.isSafeInteger(count) || count < position || count > comments.length
    || writes.length !== 1 || writes[0] !== wrote || afterClaims.length !== 1 || afterClaims[0] !== after
    || lines.indexOf(wrote) >= lines.indexOf(after)) throw new Error('the Codex claim receipt does not match the newest tracker claim');
}

function repairedClaimState(read, before, kinds) {
  return claimStateEligible(read, 'Ready', undefined, kinds) && read.board.id === before.board.id && isDeepStrictEqual(read.claim, before.claim);
}

function repairClaim(gh, card, login, before, print, board, kinds) {
  let step = 'remove the assignee';
  let writeFailure;
  try {
    if (before.logins.length) gh(['issue', 'edit', String(card), '--repo', claimRepository(board), '--remove-assignee', login]);
    step = 'move the card to Ready';
    moveCards([{ issueNumber: card, statusName: 'Ready' }], gh, undefined, board);
  } catch (error) {
    writeFailure = `could not confirm the attempt to ${step}: ${oneLine(/** @type {Error} */ (error).message)}`;
  }
  let readBack;
  try {
    readBack = readClaimState(gh, card, board, kinds);
  } catch (error) {
    throw new Error(`${writeFailure ? `${writeFailure}; ` : ''}stale claim repair read-back failed: ${oneLine(/** @type {Error} */ (error).message)}`);
  }
  if (writeFailure || !repairedClaimState(readBack, before, kinds)) {
    throw new Error(`${writeFailure ? `${writeFailure}; ` : ''}stale claim repair read-back shows ${readBack.state}, ${readBack.board.status}, assignees ${JSON.stringify(readBack.logins)}; eligibility for resume is unconfirmed`);
  }
  print(`Card ${card}'s stale Codex claim was repaired and verified Ready and unassigned.`);
  return readBack;
}

// What a retained job prints when the owner named a model and effort.
const KEPT_CHOICE_LINE = (card) => `Card ${card} keeps the model and effort it started on; a named choice applies only to a job that starts fresh.`;

// Herdr restores a terminal whose job ended as a lone interactive shell, which carries no launch arguments.
function isRestoredShell(argv) {
  return argv.length === 1 && INTERACTIVE_SHELLS.has(basename(argv[0]));
}

// The model and effort a Codex job's record labels carry, or undefined where it carries neither and runs on Codex's own settings; they must equal the pair its launch `argv` carries. Between the job flags, with the `resume <thread>` of a job resumed on its bound `thread`, and the first `--`, a launch may carry only the `-m <model> -c model_reasoning_effort=<effort>` a start writes; a restored shell carries no launch and the labels stand alone.
function recordedCodexChoice(labels, argv, thread) {
  const model = labels?.['fabraik.model'];
  const effort = labels?.['fabraik.effort'];
  const launch = argv.slice(0, argv.includes('--') ? argv.indexOf('--') : argv.length);
  const shell = isRestoredShell(argv);
  const written = shell ? [] : launch.slice(launch.indexOf(CODEX_JOB_FLAGS.at(-1)) + 1);
  const carried = written[0] === 'resume' && written[1] === thread ? written.slice(2) : written;
  if (carried.length > 0 && !(carried.length === 4 && carried[0] === '-m' && carried[2] === '-c' && carried[3].startsWith('model_reasoning_effort='))) {
    throw new Error(`its launch arguments carry ${carried.join(' ')}, not the one -m <model> -c model_reasoning_effort=<effort> a start writes; its record was kept`);
  }
  const argvModel = carried[1];
  const argvEffort = carried[3]?.slice('model_reasoning_effort='.length);
  if (model === undefined && effort === undefined) {
    if (argvModel === undefined) return undefined;
    throw new Error(`its launch arguments carry ${argvModel} and ${argvEffort} but its record has no fabraik.model and fabraik.effort labels; its record was kept`);
  }
  if (effort === undefined) throw new Error('its record carries fabraik.model but no fabraik.effort; its record was kept');
  if (model === undefined) throw new Error('its record carries fabraik.effort but no fabraik.model; its record was kept');
  if (!CODEX_MODELS.includes(model) || !EFFORT_LEVELS.includes(effort)) {
    throw new Error(`its fabraik.model and fabraik.effort labels ${model} and ${effort} are not a Codex model and effort; its record was kept`);
  }
  if (shell) return { model, effort };
  if (argvModel === undefined) {
    throw new Error(`its fabraik.model and fabraik.effort labels ${model} and ${effort} disagree with its launch arguments, which carry none; its record was kept`);
  }
  if (argvModel !== model || argvEffort !== effort) {
    throw new Error(`its fabraik.model and fabraik.effort labels ${model} and ${effort} disagree with its launch arguments ${argvModel} and ${argvEffort}; its record was kept`);
  }
  return { model, effort };
}

// The session card `card`'s job `records` hold, and whether it can be resumed: `{ session, runStart, workflow, model?, effort?, repository? }`, its workflow
// `{ commit, mark? }` or undefined for a pre-pin job (see recordWorkflow) and its recorded fabraik.model and fabraik.effort, both
// absent for a job recorded before they were labelled and then taken from the one model and effort its records' launch arguments carry
// (ANTHROPIC_MODEL and CLAUDE_CODE_EFFORT_LEVEL entries before the first `claude` element) and its fabraik.repository label, absent
// for a job no home bound to a repository, or `{ session, cause }` where the records disagree,
// a label is malformed, or `transcript(session)` finds no regular transcript file ('file'; 'link' or undefined refuse). The
// session is checked as a v4 UUID before it names any path.
function recordedSession(records, transcript) {
  const recorded = (label, of = records) => [...new Set(of.map(({ labels }) => labels?.[label]))];
  const sessions = recorded('fabraik.session');
  const runStarts = recorded('fabraik.runstart');
  const [session] = sessions;
  const [runStart] = runStarts;
  if (sessions.length > 1) {
    return { session, cause: `its records carry different sessions (${records.map(({ address, labels }) => `${address} ${labels?.['fabraik.session']}`).join(', ')})` };
  }
  if (typeof session !== 'string' || !V4_UUID.test(session)) return { session, cause: 'its fabraik.session label is no v4 UUID' };
  if (runStarts.length > 1) return { session, cause: `its records carry different run starts (${runStarts.join(', ')})` };
  if (typeof runStart !== 'string' || !RUN_START.test(runStart)) {
    return { session, cause: `its fabraik.runstart label ${runStart} is not a run start in the YYYY-MM-DDTHH:MM:SSZ form` };
  }
  let kind;
  try {
    kind = transcript(session);
  } catch (error) {
    return { session, cause: `its transcript ${session}.jsonl could not be looked for: ${/** @type {Error} */ (error).message}` };
  }
  if (kind === 'link') return { session, cause: `its transcript ${session}.jsonl is a symbolic link, not a file` };
  if (kind !== 'file') return { session, cause: `no Claude project folder holds its transcript ${session}.jsonl` };
  // The labelled records form the pair; each is judged against its own launch arguments, which must carry the pair when they hold `claude`, and the unlabelled records' launch arguments against that pair.
  const choosing = records.filter(({ labels }) => labels?.['fabraik.model'] !== undefined || labels?.['fabraik.effort'] !== undefined);
  const models = recorded('fabraik.model', choosing);
  const efforts = recorded('fabraik.effort', choosing);
  const [model] = models;
  const [effort] = efforts;
  if (models.length > 1) return { session, cause: `its records carry different fabraik.model labels (${models.join(', ')})` };
  if (model !== undefined && !(typeof model === 'string' && MODEL_NAME.test(model))) return { session, cause: `its fabraik.model label ${model} is not a model name` };
  if (efforts.length > 1) return { session, cause: `its records carry different fabraik.effort labels (${efforts.join(', ')})` };
  if (effort !== undefined && !EFFORT_LEVELS.includes(effort)) return { session, cause: `its fabraik.effort label ${effort} is not one of ${EFFORT_LEVELS.join(', ')}` };
  if (model !== undefined && effort === undefined) return { session, cause: 'its record carries fabraik.model but no fabraik.effort' };
  if (effort !== undefined && model === undefined) return { session, cause: 'its record carries fabraik.effort but no fabraik.model' };
  for (const record of choosing) {
    const launched = launchedChoice([record]);
    if (launched?.cause) return { session, cause: launched.cause };
    const { 'fabraik.model': labelled, 'fabraik.effort': level } = record.labels;
    if (launched === undefined && Array.isArray(record.native?.argv) && record.native.argv.includes('claude')) {
      return { session, cause: `its fabraik.model and fabraik.effort labels ${labelled} and ${level} disagree with its launch arguments, which carry none` };
    }
    if (launched && (launched.model !== labelled || launched.effort !== level)) {
      return { session, cause: `its fabraik.model and fabraik.effort labels ${labelled} and ${level} disagree with its launch arguments ${launched.model} and ${launched.effort}` };
    }
  }
  const launch = launchedChoice(records.filter((record) => !choosing.includes(record)));
  if (launch?.cause) return { session, cause: launch.cause };
  if (launch && model !== undefined && (launch.model !== model || launch.effort !== effort)) {
    return { session, cause: `its fabraik.model and fabraik.effort labels ${model} and ${effort} disagree with its launch arguments ${launch.model} and ${launch.effort}` };
  }
  const claims = records.map(recordWorkflow);
  const refused = claims.find((claim) => claim?.cause);
  if (refused) return { session, cause: refused.cause };
  const versions = [...new Set(claims.map((claim) => claim?.commit))];
  if (versions.length > 1) {
    return { session, cause: `its records carry different workflow versions (${records.map(({ address }, i) => `${address} ${claims[i]?.commit ?? 'none'}`).join(', ')})` };
  }
  const workflow = claims.find((claim) => claim?.mark) ?? claims[0] ?? undefined;
  const repositories = recorded('fabraik.repository');
  if (repositories.length > 1) return { session, cause: 'its records carry different fabraik.repository labels' };
  return { session, runStart, workflow, model: model ?? launch?.model, effort: effort ?? launch?.effort, repository: repositories[0] };
}

// The model and effort the launch arguments of job `records` carry, as `{ model, effort }`; undefined where no record's carry either, or `{ cause }` where one repeats a variable, is a half pair, malformed, or the pairs differ.
function launchedChoice(records) {
  const pairs = [];
  for (const { native } of records) {
    const argv = Array.isArray(native?.argv) ? native.argv : [];
    const runtime = argv.indexOf('claude');
    const launch = runtime < 0 ? argv : argv.slice(0, runtime);
    const entries = (variable) => launch.filter((arg) => typeof arg === 'string' && arg.startsWith(`${variable}=`));
    const repeated = ['ANTHROPIC_MODEL', 'CLAUDE_CODE_EFFORT_LEVEL'].find((variable) => entries(variable).length > 1);
    if (repeated) return { cause: `its launch arguments carry ${repeated} more than once` };
    const [model] = entries('ANTHROPIC_MODEL');
    const [effort] = entries('CLAUDE_CODE_EFFORT_LEVEL');
    if (model === undefined && effort === undefined) continue;
    if (effort === undefined) return { cause: 'its launch arguments carry ANTHROPIC_MODEL but no CLAUDE_CODE_EFFORT_LEVEL' };
    if (model === undefined) return { cause: 'its launch arguments carry CLAUDE_CODE_EFFORT_LEVEL but no ANTHROPIC_MODEL' };
    const name = model.slice('ANTHROPIC_MODEL='.length);
    const level = effort.slice('CLAUDE_CODE_EFFORT_LEVEL='.length);
    if (!MODEL_NAME.test(name)) return { cause: `its launch arguments carry ${model}, which is not a model name` };
    if (!EFFORT_LEVELS.includes(level)) return { cause: `its launch arguments carry ${effort}, which is not one of ${EFFORT_LEVELS.join(', ')}` };
    pairs.push({ model: name, effort: level });
  }
  const [first] = pairs;
  const other = pairs.find(({ model, effort }) => model !== first.model || effort !== first.effort);
  if (other) return { cause: `its records were launched on different models and efforts (${first.model} at ${first.effort}, ${other.model} at ${other.effort})` };
  return first;
}

// Ends and removes the replacement terminal `address`; undefined, or why it could not.
async function removeReplacement(hc, address) {
  for (const step of ['kill', 'rm']) {
    const done = await hc([step, address]);
    if (done.code !== 0) return `hc ${step} ${address} failed: ${done.stderr.trim() || `exit ${done.code}`}`;
  }
  return undefined;
}

// The prompts a job session starts with, and is resumed with after a restart.
export const jobPrompt = (card) => `Run the resume skill for card #${card} as a Herdr job.`;
// A path the shell would split or expand is one single-quoted word, each embedded quote written '\''.
const shellWord = (text) => (/^[A-Za-z0-9_./:@%+,=-]+$/.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`);
// A home job, given its `home` and project `name`, reads its waits through its project and its home job worktree.
const resumePrompt = (card, homeJob) => `Your session was resumed after a restart. If you were waiting on the owner, first re-run node scripts/board.mjs ${homeJob ? `--project ${homeJob.name} --waits ${card} --worktree ${shellWord(join(homeJob.home, 'worktrees', homeJob.name, `job-${card}`))}` : `--waits ${card}`} --herdr; if it still names show-me-first, ask again through your question menu with the answer I removed the marker. If it names settings or check, follow the merge route in .agents/skills/resume/references/herdr-job.md, whose verdict for your delivery phase decides whether to ask that question again. Otherwise carry on with card #${card}.`;
const bindFirst = 'First run exactly node scripts/coordinator.mjs bind-job from the integration root. Stop if it fails. ';

// The coordinator setting of fetched main, or a throw naming the specific fault: readCoordinator redacts the validator's refusal for the guard, and the coordinator's own output may name it (doc-lint and the fabraik check print the same refusals).
function coordinatorSetting(git) {
  try {
    return readCoordinator({ git, includeInstalled: true });
  } catch (error) {
    let text;
    try {
      text = git(['show', 'refs/remotes/origin/main:.agents/factory-settings.json']);
    } catch {
      throw error;
    }
    readSettingsHeader(text, '.agents/factory-settings.json on fetched main');
    throw error;
  }
}

// The project space as listed now, its sole running Coordinator terminal and that terminal's runtime, or a throw where
// terminal `parent` is not the one running Claude, Codex or Antigravity Coordinator in the space of `coordinatorRoot` (see
// coordinatorTerminals) or the project space is not `space`. Where only a fresh Claude Code start would accept that
// terminal, as for a version-named one on macOS, it throws `claudeStartRemedy` instead where one is given.
/** @param {{ root: string, coordinatorRoot?: string, herdrApp: HerdrCommand, hc: HerdrCommand, space: string, parent: string, platform?: string, freshClaudeStart?: boolean, claudeStartRemedy?: string }} options */
async function soleCoordinator({ root, coordinatorRoot = root, herdrApp, hc, space, parent, platform = process.platform, freshClaudeStart = false, claudeStartRemedy }) {
  const { space: currentSpace, terminals } = await coordinatorTerminals({ root, coordinatorRoot, herdrApp, hc, platform });
  const running = terminals.filter((terminal) => terminal.running);
  const [coordinator] = running;
  const runtimeBy = (field) => coordinator?.runtime ?? COORDINATOR_PROGRAMS.get(coordinator?.[field]);
  const sole = (runtime) => currentSpace?.id === space && running.length === 1 && [...COORDINATOR_PROGRAMS.values()].includes(runtime)
    && coordinator.address === parent;
  const runtime = runtimeBy(freshClaudeStart ? 'program' : 'foregroundName');
  if (!sole(runtime)) {
    if (claudeStartRemedy && sole(runtimeBy('program'))) throw new Error(claudeStartRemedy);
    throw new Error(`HC_TERMINAL_ID ${parent} is not the sole running Claude, Codex or Antigravity Coordinator in space ${space}`);
  }
  return { currentSpace, coordinator, runtime };
}

/** @typedef {{ readFile: (field: string, limit: number) => Buffer, readLink: (field: string) => string, imageStat?: () => { uid: number, mode: number, file: boolean }, openFiles?: () => string[], close: () => void }} ProcessHandle */
/** @typedef {{ run: (tool: string, argv: string[], input?: string) => { status: number | null, stdout: string, stderr: string }, openProcess?: (pid: number) => ProcessHandle, socket?: string, callerPid?: number, accountHome?: () => string, resolveWindowsPath?: (path: string, kind: 'file' | 'directory') => string, longPath?: (path: string) => string }} ManualProcessOps */
/** @typedef {{ address: string, cwd: string, pid: number }} ManualTerminal */
// A Codex job whose stored version, binding, process and checkout witness were proven: the root it was launched at, the
// `root` being judged, its proven program, and `recheck`, which throws once its process proof, binding or witness has
// changed. A job a home launched also has `recheckPlacement`, which rejects once the `hc` it is given and Herdr no longer
// place the job in its bound tab.
/** @typedef {{ launchRoot: string, root: string, program: string, recheck: () => void, recheckPlacement?: (hc: HerdrCommand) => Promise<unknown> }} SettlingCodex */
/** @typedef {Record<string, unknown> & { labels: Record<string, string> }} CodexJobRecord */
// A job the observation must still prove settled; on Windows also its recorded `launch` argv and its project `root`, and
// for a Codex job its `codex` proof.
/** @typedef {{ card: number, worktree: string, mark: string, commit: string, launch?: string[], root?: string, codex?: SettlingCodex }} SettlingJob */
/** @typedef {ManualTerminal & { createdMs: number, reason: string | null }} PosixTerminal */
/** @typedef {{ pid: number, instance: string }} PosixHolder */

// Reads one Linux process. `imageStat` describes the image it runs, not the link to it, and `openFiles` gives the link text of
// every open descriptor; one that cannot be read throws, since a shorter list would hide an open file.
export function openLinuxProcess(pid) {
  const directory = openSync(`/proc/${pid}`, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  // Resolve every scoped read from the open process directory so PID reuse cannot redirect it.
  const path = (field) => `/proc/self/fd/${directory}/${field}`;
  return {
    readFile(field, limit) {
      const bytes = Buffer.alloc(limit + 1);
      const fd = openSync(path(field), constants.O_RDONLY);
      try {
        let length = 0;
        while (length < bytes.length) {
          const count = readSync(fd, bytes, length, bytes.length - length, null);
          if (count === 0) return bytes.subarray(0, length);
          length += count;
        }
        throw new Error();
      } finally {
        closeSync(fd);
      }
    },
    readLink: (field) => readlinkSync(path(field)),
    imageStat() {
      const image = statSync(path('exe'));
      return { uid: image.uid, mode: image.mode, file: image.isFile() };
    },
    openFiles() {
      // The folder stays open while its links are read, since this process's own list names the descriptor that reads it.
      const descriptors = opendirSync(path('fd'));
      try {
        const links = [];
        for (let entry = descriptors.readSync(); entry; entry = descriptors.readSync()) links.push(readlinkSync(path(`fd/${entry.name}`)));
        return links;
      } finally {
        descriptors.closeSync();
      }
    },
    close: () => closeSync(directory),
  };
}

const MAX_WINDOWS_OBSERVER_INPUT = 256 * 1024;
const MAX_WINDOWS_OBSERVER_OUTPUT = 4 * 1024 * 1024;

const windowsAbsolutePath = (path) => nonempty(path) && win32.parse(path).root.length > 1 && win32.isAbsolute(path);

// The long, physical spelling of a Windows path that settlement compares, so an 8.3 alias names its own folder or file.
/** @param {string} path */
export function windowsSettlementPath(path) {
  if (!windowsAbsolutePath(path)) throw new Error();
  return longRealpath(path, 'win32');
}

/** @type {ManualProcessOps} */
const nativeManualProcessOps = {
  run(tool, args, input) {
    if (tool === 'ps' || tool === 'lsof') {
      return spawnSync(tool === 'ps' ? '/bin/ps' : '/usr/sbin/lsof', args, {
        encoding: 'utf8', timeout: 5_000, maxBuffer: 8 * 1024 * 1024, env: { LC_ALL: 'C', TZ: 'UTC' },
      });
    }
    return spawnSync(tool, args, {
      input, encoding: 'utf8', timeout: 5_000, maxBuffer: MAX_WINDOWS_OBSERVER_OUTPUT, windowsHide: true,
    });
  },
  openProcess: openLinuxProcess,
  get socket() {
    return process.env.HC_TERMINAL_SOCKET;
  },
  accountHome: () => userInfo().homedir,
  resolveWindowsPath(path, kind) {
    if (!windowsAbsolutePath(path)) throw new Error();
    const physical = realpathSync.native(path);
    const entry = lstatSync(physical);
    if (kind === 'directory' ? !entry.isDirectory() : !entry.isFile()) throw new Error();
    if (kind === 'file') accessSync(physical, constants.X_OK);
    return physical;
  },
  longPath: windowsSettlementPath,
};

/** @param {HerdrCommand} hc */
async function terminalHolders(hc) {
  const reply = await hc(['server', 'status', '--json']);
  if (reply.code !== 0 || reply.stderr !== '') throw new Error();
  const holders = JSON.parse(reply.stdout)?.holders;
  if (!Array.isArray(holders) || !holders.length) throw new Error();
  const entries = holders.map((holder) => ({ pid: holder?.pid, instance: holder?.instance }));
  const pids = entries.map(({ pid }) => pid);
  if (!pids.every(positiveNumber) || new Set(pids).size !== pids.length) throw new Error();
  return entries;
}

/** @param {HerdrCommand} hc @returns {Promise<PosixHolder[]>} */
async function posixHolders(hc) {
  const holders = await terminalHolders(hc);
  const instances = holders.map(({ instance }) => instance);
  if (!instances.every(nonempty) || new Set(instances).size !== instances.length) throw new Error();
  return holders.sort((left, right) => left.pid - right.pid);
}

const WINDOWS_MANUAL_PROBE = String.raw`
from contextlib import ExitStack
import ctypes
from ctypes import wintypes
import importlib.machinery
import importlib.util
import json
import math
import ntpath
import os
from pathlib import Path
import sys

# The metadata snapshot has no argv, environment or directory data.
class ProcessEntry(ctypes.Structure):
    _fields_ = [
        ('size', wintypes.DWORD), ('usage', wintypes.DWORD), ('pid', wintypes.DWORD),
        ('heap', ctypes.c_size_t), ('module', wintypes.DWORD), ('threads', wintypes.DWORD),
        ('parent', wintypes.DWORD), ('priority', wintypes.LONG), ('flags', wintypes.DWORD),
        ('image', wintypes.WCHAR * 260),
    ]


def close_handle(close, handle):
    if not close(handle):
        raise OSError()


def process_table():
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    snapshot = kernel.CreateToolhelp32Snapshot
    snapshot.argtypes = (wintypes.DWORD, wintypes.DWORD)
    snapshot.restype = wintypes.HANDLE
    first = kernel.Process32FirstW
    next_entry = kernel.Process32NextW
    for enumerate_entry in (first, next_entry):
        enumerate_entry.argtypes = (wintypes.HANDLE, ctypes.POINTER(ProcessEntry))
        enumerate_entry.restype = wintypes.BOOL
    close = kernel.CloseHandle
    close.argtypes = (wintypes.HANDLE,)
    close.restype = wintypes.BOOL

    handle = snapshot(0x00000002, 0)  # TH32CS_SNAPPROCESS
    if handle == ctypes.c_void_p(-1).value:
        raise OSError()
    try:
        entry = ProcessEntry()
        entry.size = ctypes.sizeof(entry)
        row = first(handle, ctypes.byref(entry))
        table = {}
        while row:
            if entry.pid in table:
                raise OSError()
            table[entry.pid] = (entry.parent, entry.image)
            row = next_entry(handle, ctypes.byref(entry))
        if not table or ctypes.get_last_error() != 18:  # ERROR_NO_MORE_FILES
            raise OSError()
        return table
    finally:
        close_handle(close, handle)


HERDR_PROMPT = "$global:__hc_prompt = $function:prompt; function global:prompt { $p = & $global:__hc_prompt; $l = $ExecutionContext.SessionState.Path.CurrentLocation; if ($l.Provider.Name -eq 'FileSystem') { try { [Environment]::CurrentDirectory = $l.ProviderPath } catch {} }; $p }"
POWERSHELL = {'powershell.exe', 'pwsh.exe'}


def idle_shell(image, argv):
    if not argv or ntpath.basename(argv[0]).casefold() != image:
        return False
    if image == 'cmd.exe':
        return len(argv) == 1
    if len(argv) == 4 and argv[1:3] == ['-NoExit', '-Command'] and argv[3] == HERDR_PROMPT:
        return True
    flags = [arg.casefold() for arg in argv[1:]]
    return len(set(flags)) == len(flags) and set(flags) <= {'-nologo', '-noprofile', '-noexit'}


def load_psutil():
    if sys.platform != 'win32' or ctypes.sizeof(ctypes.c_void_p) != 8:
        raise OSError()
    executable = Path(sys.executable)
    if (not executable.is_absolute() or executable.resolve() != executable
            or executable.parent.name.casefold() != 'scripts' or not executable.is_file()):
        raise OSError()
    root = executable.parent.parent
    config = root / 'pyvenv.cfg'
    site = root / 'Lib' / 'site-packages'
    package = site / 'psutil'
    initializer = package / '__init__.py'
    if (config.resolve() != config or not config.is_file()
            or site.resolve() != site or not site.is_dir()
            or package.resolve() != package or not package.is_dir()
            or initializer.resolve() != initializer or not initializer.is_file()):
        raise OSError()
    # A redirected package entry could load code outside the verified package.
    directories = [package]
    while directories:
        for entry in directories.pop().iterdir():
            if entry.resolve(strict=True) != entry:
                raise OSError()
            if entry.is_dir():
                directories.append(entry)
            elif not entry.is_file():
                raise OSError()
    spec = importlib.machinery.PathFinder.find_spec('psutil', [str(site)])
    if (spec is None or spec.origin is None or Path(spec.origin).resolve() != initializer
            or spec.submodule_search_locations is None
            or list(spec.submodule_search_locations) != [str(package)]):
        raise OSError()
    module = importlib.util.module_from_spec(spec)
    sys.modules['psutil'] = module
    exec(compile(initializer.read_bytes(), str(initializer), 'exec'), module.__dict__)
    if module.__version__ != '7.2.2':
        raise OSError()
    return module


PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
SYNCHRONIZE = 0x100000
WAIT_TIMEOUT = 0x102
UNIX_EPOCH_FILETIME = 116_444_736_000_000_000


def observe():
    psutil = load_psutil()

    request = json.load(sys.stdin)
    holders = set(request['holders'])
    terminals = request['terminals']
    launches = request['launches']
    if not set(launches) <= {terminal['pid'] for terminal in terminals}:
        raise OSError()
    socket = os.environ['HC_TERMINAL_SOCKET']
    if not socket:
        raise OSError()

    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    open_process = kernel.OpenProcess
    open_process.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
    open_process.restype = wintypes.HANDLE
    get_times = kernel.GetProcessTimes
    get_times.argtypes = (wintypes.HANDLE,) + (ctypes.POINTER(wintypes.FILETIME),) * 4
    get_times.restype = wintypes.BOOL
    query_image = kernel.QueryFullProcessImageNameW
    query_image.argtypes = (wintypes.HANDLE, wintypes.DWORD, wintypes.LPWSTR, ctypes.POINTER(wintypes.DWORD))
    query_image.restype = wintypes.BOOL
    wait = kernel.WaitForSingleObject
    wait.argtypes = (wintypes.HANDLE, wintypes.DWORD)
    wait.restype = wintypes.DWORD
    close = kernel.CloseHandle
    close.argtypes = (wintypes.HANDLE,)
    close.restype = wintypes.BOOL

    def live_creation(handle):
        created, exited, kernel_time, user_time = (wintypes.FILETIME() for _ in range(4))
        if not get_times(handle, ctypes.byref(created), ctypes.byref(exited),
                         ctypes.byref(kernel_time), ctypes.byref(user_time)):
            raise OSError()
        ticks = (created.dwHighDateTime << 32 | created.dwLowDateTime) - UNIX_EPOCH_FILETIME
        if ticks <= 0 or wait(handle, 0) != WAIT_TIMEOUT:
            raise OSError()
        return ticks

    def scoped(table):
        children = {}
        for pid, (parent, _) in table.items():
            if pid:
                children.setdefault(parent, []).append(pid)
        rows = {}
        creators = {}
        holder_rows = {}
        counts = {}
        for terminal in terminals:
            root = terminal['pid']
            creator, _ = table[root]
            if creator not in holders or creator not in table or not table[creator][1]:
                raise OSError()
            creators[root] = creator
            holder_rows[creator] = table[creator]
            pending = [root]
            counts[root] = 0
            while pending:
                pid = pending.pop()
                if pid in rows:
                    raise OSError()
                parent, image = table[pid]
                if not image:
                    raise OSError()
                rows[pid] = {'rootPid': root, 'pid': pid, 'ppid': parent, 'image': image}
                counts[root] += 1
                pending.extend(children.get(pid, []))
        if holder_rows.keys() & rows.keys():
            raise OSError()
        return rows, creators, holder_rows, counts

    def confirmed_creation(pid):
        ticks = live_creation(handles[pid])
        if ticks != creation[pid]:
            raise OSError()
        return ticks

    def confirmed_process(pid):
        # psutil caches create_time per Process instance. Compare a fresh value at epoch float precision.
        process = psutil.Process(pid)
        started = process.create_time()
        epoch = confirmed_creation(pid) / 10_000_000
        if not math.isfinite(started) or started <= 0 or abs(started - epoch) > math.ulp(epoch):
            raise OSError()
        return process, started

    def checked(pid, read, creator=None):
        if creator is not None:
            confirmed_creation(creator)
        process, _ = confirmed_process(pid)
        result = read(process)
        confirmed_process(pid)
        if creator is not None:
            confirmed_creation(creator)
        return result

    # The executable the kernel loaded, read on the held handle; unlike psutil's exe(), it never falls back to argv.
    def native_image(pid):
        confirmed_creation(pid)
        buffer = ctypes.create_unicode_buffer(32_768)
        size = wintypes.DWORD(len(buffer))
        if not query_image(handles[pid], 0, buffer, ctypes.byref(size)):
            raise OSError()
        confirmed_creation(pid)
        return buffer[:size.value]

    # Every workflow root entry of the raw environment block, read to its first empty entry as psutil does; psutil's
    # environ() keeps only the last of a duplicate name.
    def workflow_roots(process):
        entries = psutil._psplatform.cext.proc_environ(process.pid).split('\0')
        entries = entries[:entries.index('')] if '' in entries else entries
        return [entry.partition('=')[2] for entry in entries
                if '=' in entry and entry.partition('=')[0].casefold() == 'fabraik_workflow_root']

    def activity(rows, creators, counts, epochs):
        roots = []
        idle = set()
        for terminal in terminals:
            pid = terminal['pid']
            creator = creators[pid]
            env = checked(pid, psutil.Process.environ, creator)
            if env.get('HC_TERMINAL_ID') != terminal['address'] or env.get('HC_TERMINAL_SOCKET') != socket:
                raise OSError()
            image = rows[pid]['image'].casefold()
            if counts[pid] == 1 and (image == 'cmd.exe' or image in POWERSHELL):
                if idle_shell(image, checked(pid, psutil.Process.cmdline)):
                    idle.add(pid)
            roots.append({'pid': pid, 'creatorPid': creator, 'creatorBirth': epochs[creator],
                          'verified': True, 'idle': pid in idle})
        launched = []
        for pid in launches:
            image = native_image(pid)
            argv = checked(pid, psutil.Process.cmdline, creators[pid])
            children = [{'pid': child, 'workflow': checked(child, workflow_roots, pid)}
                        for child in sorted(rows) if rows[child]['ppid'] == pid]
            launched.append({'pid': pid, 'image': image, 'argv': argv, 'children': children})
        directories = [{'pid': pid, 'path': checked(pid, psutil.Process.cwd)}
                       for pid in sorted(rows) if pid not in idle]
        return roots, directories, launched

    selected = scoped(process_table())
    rows, creators, holder_rows, counts = selected
    with ExitStack() as held:
        # Holding each handle keeps its numerical PID bound to the same process object.
        handles = {}
        for pid in sorted(rows.keys() | holder_rows.keys()):
            handle = open_process(PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE, False, pid)
            if not handle:
                raise OSError()
            held.callback(close_handle, close, handle)
            handles[pid] = handle
        creation = {pid: live_creation(handle) for pid, handle in handles.items()}

        if scoped(process_table()) != selected:
            raise OSError()
        if any(creation[row['ppid']] > creation[pid] for pid, row in rows.items()):
            raise OSError()
        epochs = {pid: confirmed_process(pid)[1] for pid in handles}
        roots, directories, launched = activity(rows, creators, counts, epochs)
        if activity(rows, creators, counts, epochs) != (roots, directories, launched) or scoped(process_table()) != selected:
            raise OSError()
        for pid in handles:
            confirmed_creation(pid)
        sample = [dict(rows[pid], birth=epochs[pid], image=rows[pid]['image'].casefold()) for pid in sorted(rows)]
        return {'before': sample, 'after': sample, 'roots': roots, 'directories': directories, 'launches': launched}


try:
    print(json.dumps(observe(), allow_nan=False, separators=(',', ':')))
except Exception:
    sys.exit(1)
`;

const windowsBirth = (value) => Number.isFinite(value) && value > 0;

// Require a complete tree for each observed root, exactly one directory per active process, and one launch fact, naming
// exactly its direct children, per requested launch.
/** @param {unknown} stdout @param {ManualTerminal[]} terminals @param {number[]} holders @param {number[]} requested */
function readWindowsActivity(stdout, terminals, holders, requested) {
  if (typeof stdout !== 'string' || Buffer.byteLength(stdout) > MAX_WINDOWS_OBSERVER_OUTPUT) throw new Error();
  const raw = JSON.parse(stdout);
  if (!hasKeys(raw, 'after,before,directories,launches,roots')) throw new Error();
  const { before, after, roots, directories, launches } = raw;
  if (![before, after, roots, directories, launches].every(Array.isArray) || !isDeepStrictEqual(before, after)) throw new Error();
  const expected = new Set(terminals.map(({ pid }) => pid));
  if (roots.length !== expected.size || expected.size !== terminals.length) throw new Error();
  const rows = new Map();
  for (const row of before) {
    if (!hasKeys(row, 'birth,image,pid,ppid,rootPid') || !positiveNumber(row.pid) || !positiveNumber(row.ppid)
      || !expected.has(row.rootPid) || !windowsBirth(row.birth) || !nonempty(row.image) || rows.has(row.pid)) throw new Error();
    rows.set(row.pid, row);
  }
  const idle = new Set();
  const rootPids = new Set();
  for (const root of roots) {
    if (!hasKeys(root, 'creatorBirth,creatorPid,idle,pid,verified') || !expected.has(root.pid) || rootPids.has(root.pid)
      || root.verified !== true || typeof root.idle !== 'boolean' || !holders.includes(root.creatorPid)
      || rows.has(root.creatorPid) || !windowsBirth(root.creatorBirth)) throw new Error();
    const row = rows.get(root.pid);
    if (row?.rootPid !== root.pid || row.ppid !== root.creatorPid || root.creatorBirth > row.birth) throw new Error();
    if (root.idle) {
      if (!['cmd.exe', 'powershell.exe', 'pwsh.exe'].includes(row.image.toLowerCase())) throw new Error();
      idle.add(root.pid);
    }
    rootPids.add(root.pid);
  }

  const children = new Map();
  for (const row of rows.values()) {
    const { pid, ppid, rootPid, birth } = row;
    if (pid === rootPid) continue;
    const parent = rows.get(ppid);
    if (idle.has(rootPid) || parent?.rootPid !== rootPid || parent.birth > birth) throw new Error();
    if (!children.has(ppid)) children.set(ppid, []);
    children.get(ppid).push(pid);
  }
  const pending = [...rootPids];
  let reachable = 0;
  while (pending.length) {
    const pid = pending.pop();
    reachable += 1;
    for (const child of children.get(pid) ?? []) pending.push(child);
  }
  if (reachable !== rows.size || directories.length !== rows.size - idle.size) throw new Error();

  const workingDirectories = new Map();
  for (const directory of directories) {
    if (!hasKeys(directory, 'path,pid') || !rows.has(directory.pid) || idle.has(directory.pid)
      || workingDirectories.has(directory.pid) || !windowsAbsolutePath(directory.path)) throw new Error();
    workingDirectories.set(directory.pid, directory.path);
  }

  const strings = (value) => Array.isArray(value) && value.every((entry) => typeof entry === 'string');
  /** @type {Map<number, { image: string, argv: string[], children: { pid: number, workflow: string[] }[] }>} */
  const facts = new Map();
  const launchPids = launches.map((launch) => launch?.pid);
  if (!launchPids.every((pid) => typeof pid === 'number') || !isDeepStrictEqual(launchPids.sort(byNumber), [...requested].sort(byNumber))) throw new Error();
  for (const launch of launches) {
    if (!hasKeys(launch, 'argv,children,image,pid') || !windowsAbsolutePath(launch.image) || !strings(launch.argv) || !launch.argv.length || !Array.isArray(launch.children)
      || !launch.children.every((child) => hasKeys(child, 'pid,workflow') && strings(child.workflow))) throw new Error();
    const expected = [...rows.values()].filter(({ ppid }) => ppid === launch.pid).map(({ pid }) => pid).sort(byNumber);
    if (!isDeepStrictEqual(launch.children.map(({ pid }) => pid).sort(byNumber), expected)) throw new Error();
    facts.set(launch.pid, launch);
  }
  return { rows, idle, workingDirectories, launches: facts };
}

const byNumber = (left, right) => left - right;
// Containment in a folder in its exact spelling, so a folder differing only in letter case stays outside.
const insideExactly = (path, folder) => path === folder || path.startsWith(folder.endsWith('\\') ? folder : folder + '\\');

// The settlement order every platform shares: a settling job holds while its live process is not `bound` to its recorded
// version, then while its processes are not `within` the folders it may use; otherwise its terminal is exempt from the holder search.
/**
 * @template T
 * @template {{ address: string }} J
 * @param {Map<T, J>} settling
 * @param {{ bound: (key: T, job: J) => boolean, within: (key: T, job: J) => boolean }} checks
 * @returns {{ held?: { address: string, reason: string }, exempt: Set<T> }}
 */
function settledJobs(settling, { bound, within }) {
  /** @type {Set<T>} */
  const exempt = new Set();
  for (const [key, job] of settling) {
    if (!bound(key, job)) return { held: { address: job.address, reason: NOT_BOUND }, exempt };
    if (!within(key, job)) return { held: { address: job.address, reason: NOT_SETTLED }, exempt };
    exempt.add(key);
  }
  return { exempt };
}

// Known limit: the hold, an accident-catcher, resolves the launcher's program and folders but takes the pinned script by
// its recorded spelling and the Claude child by its image name, so a registration a junction redirects to another
// checkout outside the project root, a damaged pinned copy or a same-named substitute child passes.
// The first terminal that holds the root, with the named reason where it is a settling job that has not settled. A settling
// job is settled when its launcher runs the configured `node` with its recorded argv and waits on its sole child,
// claude.exe, whose environment names its mark once, and every process of its tree works inside its own worktree, the
// launcher, blocked while Claude lives, also at its project root.
/**
 * @param {ManualProcessOps} ops @param {ManualTerminal[]} terminals @param {string[]} folders @param {number[]} holders
 * @param {string} node @param {Map<string, Required<SettlingJob>>} [settling]
 * @returns {{ address: string, reason?: string } | undefined}
 */
function windowsManualWorktreeHolder(ops, terminals, folders, holders, node, settling = new Map()) {
  const { accountHome, resolveWindowsPath } = ops;
  if (!accountHome || !resolveWindowsPath) throw new Error();
  const canonical = (path, kind) => {
    if (!windowsAbsolutePath(path)) throw new Error();
    const physical = resolveWindowsPath(path, kind);
    if (!windowsAbsolutePath(physical)) throw new Error();
    return physical;
  };
  const home = canonical(accountHome(), 'directory');
  const expected = win32.join(home, '.local', 'share', 'fabraik', 'root-observer', 'Scripts', 'python.exe');
  const interpreter = canonical(expected, 'file');
  if (!sameFolder(interpreter, expected, 'win32')) throw new Error();

  if (terminals.some(({ address, pid }) => !LOCAL_HERDR_TERMINAL.test(address) || !positiveNumber(pid))
    || new Set(terminals.map(({ pid }) => pid)).size !== terminals.length) throw new Error();
  const settlingPids = new Map([...settling].map(([address, job]) => {
    const terminal = terminals.find((entry) => entry.address === address);
    if (!terminal) throw new Error();
    return [terminal.pid, { address, ...job }];
  }));
  const launches = [...settlingPids.keys()];
  const input = JSON.stringify({ holders, terminals: terminals.map(({ address, pid }) => ({ address, pid })), launches });
  if (Buffer.byteLength(input) > MAX_WINDOWS_OBSERVER_INPUT) throw new Error();
  const { status, stdout, stderr } = ops.run(interpreter, ['-I', '-B', '-S', '-c', WINDOWS_MANUAL_PROBE], input);
  if (status !== 0 || stderr !== '') throw new Error();

  const { rows, idle, workingDirectories, launches: facts } = readWindowsActivity(stdout, terminals, holders, launches);
  let exempt = new Set();
  if (settlingPids.size) {
    const { longPath } = ops;
    if (!longPath) throw new Error();
    const settled = settledJobs(settlingPids, {
      bound(pid, { mark, launch }) {
        const { image, argv, children } = /** @type {NonNullable<ReturnType<typeof facts.get>>} */ (facts.get(pid));
        if (!isDeepStrictEqual(argv, launch) || children.length !== 1 || new Set([image, node, launch[0]].map(longPath)).size !== 1) return false;
        const [child] = children;
        return rows.get(child.pid).image.toLowerCase() === 'claude.exe' && isDeepStrictEqual(child.workflow, [mark]);
      },
      within(pid, { worktree, root }) {
        const [folder, launchRoot] = [longPath(worktree), longPath(root)];
        if (insideExactly(launchRoot, folder)) return false;
        return [...rows.values()].filter(({ rootPid }) => rootPid === pid).every((row) => {
          const directory = longPath(workingDirectories.get(row.pid));
          return insideExactly(directory, folder) || (row.pid === pid && directory === launchRoot);
        });
      },
    });
    if (settled.held) return settled.held;
    exempt = settled.exempt;
  }

  const registered = folders.map((folder) => canonical(folder, 'directory'));
  const inside = (path) => registered.some((folder) => insideFolder(path, folder));
  const active = new Set();
  for (const [pid, path] of workingDirectories) {
    if (inside(canonical(path, 'directory'))) active.add(rows.get(pid).rootPid);
  }
  const address = terminals.find(({ pid, cwd }) => !exempt.has(pid) && !idle.has(pid)
    && (active.has(pid) || inside(launchFolder(cwd, (path) => canonical(path, 'directory'), win32))))?.address;
  return address === undefined ? undefined : { address };
}

const MANUAL_PS_FIELDS = ['pid=', 'ppid=', 'pgid=', 'tpgid=', 'tty=', 'lstart='];
const PS_BIRTH = /^[A-Z][a-z]{2} [A-Z][a-z]{2} +[0-9]{1,2} [0-9]{2}:[0-9]{2}:[0-9]{2} [0-9]{4}$/;
// eslint-disable-next-line no-control-regex -- lsof paths with control characters or backslash escapes are ambiguous
const PRINTED_PATH_ESCAPE = /[\\\x00-\x1f\x7f]/u;
// The working-folder link of a process inside Chromium's Linux sandbox, which chroots to its helper's fdinfo folder.
const CHROMIUM_SANDBOX_FOLDER = /^\/proc\/[1-9][0-9]*\/fdinfo$/u;

function manualDirectory(path) {
  if (!posixPath.isAbsolute(path)) throw new Error();
  // eslint-disable-next-line no-restricted-syntax -- plain realpath: not-windows, manualDirectory takes lsof and /proc values
  const canonical = realpathSync(path);
  if (!lstatSync(canonical).isDirectory()) throw new Error();
  return canonical;
}

// A deleted launch folder, such as a removed job worktree, is judged by its nearest existing ancestor with the
// missing part kept; any other resolution error still refuses.
function launchFolder(path, resolve, paths) {
  const missing = [];
  for (let folder = path; ; folder = paths.dirname(folder)) {
    try {
      return paths.join(resolve(folder), ...missing);
    } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'ENOENT' || paths.dirname(folder) === folder) throw error;
      // A dangling link or junction still exists as an entry, so it is no missing folder.
      if (lstatSync(paths.join(paths.dirname(folder), paths.basename(folder)), { throwIfNoEntry: false })) throw error;
      missing.unshift(paths.basename(folder));
    }
  }
}

const hasControllingTerminal = ({ tty }) => !/^\?+$/.test(tty);
const byNativePid = (left, right) => Number(left.pid) - Number(right.pid);
const inForeground = (terminal, row) => row.tty === terminal.tty && row.pgid === terminal.tpgid;

/** @param {{ ops: ManualProcessOps, terminals: PosixTerminal[], holders: PosixHolder[], coordinatorPid: number, platform: NodeJS.Platform }} options */
function posixScope({ ops, terminals, holders, coordinatorPid, platform }) {
  const { status, stdout, stderr } = ops.run('ps', ['-ww', '-A', ...MANUAL_PS_FIELDS.flatMap((field) => ['-o', field])]);
  // The last column is process birth here, and opaque argv in the shared process parser.
  const rows = status === 0 && stderr === '' ? parsePs(stdout) : null;
  if (!rows?.length) throw new Error();
  const byPid = new Map(rows.map((row) => [row.pid, row]));
  if (byPid.size !== rows.length) throw new Error();
  const birth = (row) => {
    if (!row || !positiveNumber(Number(row.pid)) || !PS_BIRTH.test(row.args)) throw new Error();
    const time = Date.parse(`${row.args} GMT`);
    if (!Number.isFinite(time)) throw new Error();
    return time;
  };

  const parents = holders.map(({ pid }) => {
    const row = byPid.get(String(pid));
    birth(row);
    return /** @type {NonNullable<typeof row>} */ (row);
  });
  const parentPids = new Set(parents.map(({ pid }) => pid));
  const roots = rows.filter((row) => parentPids.has(row.ppid) && row.pid === row.pgid && hasControllingTerminal(row)).sort(byNativePid);
  if (!isDeepStrictEqual(roots.map(({ pid }) => Number(pid)), terminals.map(({ pid }) => pid))) throw new Error();

  const children = Map.groupBy(rows, ({ ppid }) => ppid);
  const ttys = new Set();
  const groups = roots.map((terminal) => {
    if (birth(terminal) < birth(byPid.get(terminal.ppid))
      || !positiveNumber(Number(terminal.tpgid)) || ttys.has(terminal.tty)) throw new Error();
    ttys.add(terminal.tty);
    const foreground = rows.filter((row) => inForeground(terminal, row));
    if (!foreground.length || foreground.some((member) => member.tpgid !== terminal.tpgid)) throw new Error();
    // A command can detach into its own session and keep working in a worktree, so every descendant counts; the
    // terminal itself counts only while it is in the foreground. The Coordinator's own descendants are this check's
    // own processes and change between reads, so its terminal is never expanded.
    const tree = new Set([terminal, ...foreground]);
    if (Number(terminal.pid) !== coordinatorPid) {
      for (const row of tree) for (const child of children.get(row.pid) ?? []) tree.add(child);
    }
    if (!inForeground(terminal, terminal)) tree.delete(terminal);
    const members = [...tree].sort(byNativePid);
    if (members.some((member) => birth(member) < birth(terminal))) throw new Error();
    return { terminal, members };
  });
  const chain = [];
  if (platform === 'darwin') {
    const seen = new Set();
    let pid = String(ops.callerPid ?? process.pid);
    while (pid !== String(coordinatorPid)) {
      const row = byPid.get(pid);
      if (!row || seen.has(pid) || birth(row) < birth(byPid.get(row.ppid))) throw new Error();
      seen.add(pid);
      chain.push(row);
      pid = row.ppid;
    }
  }
  return { parents, groups, chain };
}

/** @typedef {ReturnType<typeof posixScope>} PosixScope */
/** @typedef {PosixScope['parents'][number]} NativeProcessRow */

/** @param {ProcessHandle} handle @param {NativeProcessRow} row @param {boolean} mayExit */
function linuxGeneration(handle, row, mayExit) {
  const stat = handle.readFile('stat', 16 * 1024).toString('utf8');
  const end = stat.lastIndexOf(') ');
  if (!stat.startsWith(`${row.pid} (`) || end < row.pid.length + 2) throw new Error();
  const fields = stat.slice(end + 2).trimEnd().split(' ');
  const [state, ppid, pgid, session, device, tpgid] = fields;
  const start = Number(fields[19]);
  // An unreaped single-threaded member keeps its stat identity but has no cwd and nothing left running.
  const exited = state === 'Z';
  if (!state || /[Xx]/.test(state) || (exited && (!mayExit || fields[17] !== '1')) || ppid !== row.ppid || pgid !== row.pgid || tpgid !== row.tpgid
    || !positiveNumber(Number(session)) || !Number.isSafeInteger(Number(device)) || !positiveNumber(start)) throw new Error();
  return { start, session, device, exited };
}

/** @param {ProcessHandle} handle @param {string} field */
function linuxProcessFields(handle, field) {
  const bytes = handle.readFile(field, 1024 * 1024);
  if (bytes.length === 0 || bytes.at(-1) !== 0) throw new Error();
  return bytes.subarray(0, -1).toString('utf8').split('\0');
}

/** @param {ManualProcessOps} ops @param {string[]} pids @param {'ucomm=' | 'args='} field */
function darwinProcessValues(ops, pids, field) {
  const { status, stdout, stderr } = ops.run('ps', ['-ww', '-p', pids.join(','), '-o', 'pid=', '-o', field]);
  if (status !== 0 || stderr !== '') throw new Error();
  const expected = new Set(pids);
  const values = new Map();
  for (const line of stdout.replace(/\n$/, '').split('\n')) {
    const row = /^ *(\d+) +(.+)$/.exec(line);
    if (!row || !expected.delete(row[1])) throw new Error();
    values.set(row[1], row[2]);
  }
  if (expected.size) throw new Error();
  return values;
}

/** @param {ManualProcessOps} ops @param {string[]} pids @param {string[]} folders */
function darwinForegroundDirectories(ops, pids, folders) {
  const { status, stdout, stderr } = ops.run('lsof', ['-nP', '-a', '-p', pids.join(','), '-d', 'cwd', '-Fpcfn']);
  const warnings = classifyLsofStderr(stderr);
  // lsof also exits 1 when it prints a mount warning alongside usable results.
  const processes = status === 0 || (status === 1 && warnings.mounts?.length) ? parseLsof(stdout) : null;
  if (!processes || !warnings.mounts) throw new Error();
  const expected = new Set(pids);
  const directories = new Map();
  const relevant = [...folders];
  for (const { pid, files } of processes) {
    const [cwd] = files;
    if (!expected.delete(pid) || files.length !== 1 || cwd.fd !== 'cwd'
      || typeof cwd.name !== 'string' || !nonempty(cwd.name) || PRINTED_PATH_ESCAPE.test(cwd.name)) throw new Error();
    const directory = manualDirectory(cwd.name);
    directories.set(pid, directory);
    relevant.push(cwd.name, directory);
  }
  if (expected.size || warnings.mounts.some((mount) => !posixPath.isAbsolute(mount) || PRINTED_PATH_ESCAPE.test(mount)
    || relevant.some((path) => pathRelation(posixPath.normalize(mount), path) !== 'unrelated'))) throw new Error();
  return directories;
}

// A per-process observation failure on Linux, carrying only its terminal address, PID and errno code, never a message or path.
class ProcessObservationError extends Error {
  /** @param {string} address @param {string} pid @param {string} code */
  constructor(address, pid, code) {
    super();
    this.address = address;
    this.pid = pid;
    this.code = code;
  }
}

// A job terminal the root update cannot read, carrying its address, printed only in Herdr's plain address form, and a cause
// from a fixed set, never Herdr's stderr.
class TerminalRecordError extends Error {
  /** @param {string} address @param {'record unreadable' | 'duplicate record' | 'listings disagree' | 'Codex process unproven'} cause */
  constructor(address, cause) {
    const printable = /^[A-Za-z0-9_:.-]{1,64}$/.test(address) ? address : 'unprintable';
    super(`terminal ${printable} ${cause}`);
    this.address = printable;
    this.cause = cause;
  }
}

/** @template T @param {(pid: string) => string} addressOf @param {string} pid @param {() => T} work @returns {T} */
function attribute(addressOf, pid, work) {
  try {
    return work();
  } catch (error) {
    const { code } = /** @type {{ code?: string }} */ (error);
    throw new ProcessObservationError(addressOf(pid), pid, /^E[A-Z0-9]+$/u.test(code ?? '') ? /** @type {string} */ (code) : 'none');
  }
}

/** @param {PosixScope} scope @param {Map<string, ProcessHandle>} handles @param {(pid: string) => string} addressOf */
function linuxScopeGenerations(scope, handles, addressOf) {
  const rows = new Map([...scope.parents, ...scope.groups.flatMap(({ terminal, members }) => [terminal, ...members])].map((row) => [row.pid, row]));
  const generations = new Map();
  const fixed = new Set([...scope.parents, ...scope.groups.map(({ terminal }) => terminal)].map(({ pid }) => pid));
  for (const [pid, row] of rows) {
    generations.set(pid, attribute(addressOf, pid, () => {
      const handle = handles.get(pid);
      if (!handle) throw new Error();
      return linuxGeneration(handle, row, !fixed.has(pid));
    }));
  }
  // A descendant may run in its own session; only the foreground group must share the terminal's session and device.
  for (const { terminal, members } of scope.groups) {
    attribute(addressOf, terminal.pid, () => {
      const root = generations.get(terminal.pid);
      const foreground = members.filter((row) => inForeground(terminal, row));
      if (root.session !== terminal.pid || Number(root.device) === 0 || generations.get(terminal.ppid).start > root.start
        || foreground.every(({ pid }) => generations.get(pid).exited)
        || foreground.some(({ pid }) => {
          const member = generations.get(pid);
          return member.session !== root.session || member.device !== root.device;
        })
        || members.some(({ pid }) => generations.get(pid).start < root.start)) throw new Error();
    });
  }
  return generations;
}

// Whether `process`, a childless direct child of the proven Codex `program` at its `launchRoot`, is one of Codex's two
// helpers, unaltered and with none of its `openFiles` at or below that root or the judged `root`. Reads only until one fact
// fails.
/** @param {ProcessHandle} process @param {string[]} openFiles @param {SettlingCodex} codex */
function passiveCodexHelper(process, openFiles, { launchRoot, root, program }) {
  const { imageStat } = process;
  if (!imageStat) throw new Error();
  const exe = process.readLink('exe');
  const name = posixPath.basename(exe);
  const forms = name === 'node_repl' ? [[exe], [exe, '--require-browser-access']]
    : name === 'codex-code-mode-host' && posixPath.dirname(exe) === posixPath.dirname(program) ? [[exe, '--listen', 'grpc+stdio://']] : [];
  if (!forms.length) return false;
  const argv = linuxProcessFields(process, 'cmdline');
  if (!forms.some((form) => isDeepStrictEqual(argv, form))) return false;
  const { uid, mode, file } = imageStat();
  return file && uid === 0 && (mode & 0o022) === 0 && !openFiles.some((path) => beneath(path, launchRoot) || beneath(path, root));
}

// The terminal holding the root as `{ address, reason? }`, or undefined. A `settling` job is settled, and holds nothing,
// only when its process environment carries its workflow root mark and every live process of its terminal works in its
// worktree; otherwise it holds with the reason. A settled job's `timers` entry holds nothing while every live process of
// that terminal runs exactly the timer's argv in the job's worktree. Settlement is read on Linux only.
// A settling Codex job may also keep, exactly at the root it was launched at, Codex itself and its passive helpers; both
// samples must agree on them, and its proof is rechecked after the second. None of its processes, wherever it works, may
// have open one of `changedPaths`, the absolute paths the update changes in the root.
// A sandboxed child of a settling Claude job, whose working folder reads `EACCES` (non-dumpable) or `/proc/<pid>/fdinfo` that no
// longer resolves (Chromium's sandbox), counts as inside its worktree when every parent up to the terminal works there or is
// itself such a child, the job is one of `enrolledJobs` and the root has no job worktree; with that chain it otherwise holds
// with its PID and errno.
/** @param {{ ops: ManualProcessOps, terminals: PosixTerminal[], folders: string[], platform: NodeJS.Platform, coordinatorPid: number, scope: PosixScope, currentScope: () => PosixScope, enterStage: (stage: string) => void, settling?: Map<string, { worktree: string, mark: string, codex?: SettlingCodex }>, timers?: Map<string, { job: string, argv: string[] }>, enrolledJobs?: Set<string>, changedPaths: Set<string> }} options
 * @returns {{ address: string, reason?: string } | undefined} */
function posixManualWorktreeHolder({ ops, terminals, folders, platform, coordinatorPid, scope, currentScope, enterStage, changedPaths, settling = new Map(), timers = new Map(), enrolledJobs = new Set() }) {
  const linux = platform === 'linux';
  const groups = scope.groups.filter(({ terminal }) => Number(terminal.pid) !== coordinatorPid);
  const pidOf = (address) => {
    const terminal = terminals.find((entry) => entry.address === address);
    if (!terminal) throw new Error();
    return String(terminal.pid);
  };
  // A group member reports its terminal's address, a parent process none.
  const addressOf = (pid) => {
    const group = scope.groups.find(({ terminal, members }) => terminal.pid === pid || members.some((row) => row.pid === pid));
    return terminals.find((entry) => group && String(entry.pid) === group.terminal.pid)?.address ?? 'none';
  };
  const attributed = (pid, work) => attribute(addressOf, pid, work);
  const settlingPids = new Map([...settling].map(([address, job]) => [pidOf(address), { address, ...job }]));
  const timerPids = new Map([...timers].map(([address, timer]) => [pidOf(address), { job: pidOf(timer.job), argv: timer.argv }]));
  enterStage('working directories');
  const canonicalFolders = groups.length ? folders.map(manualDirectory) : [];
  const inWorktree = (path) => typeof path === 'string' && canonicalFolders.some((folder) => beneath(path, folder));
  const verifyScope = () => {
    if (!isDeepStrictEqual(scope, currentScope())) throw new Error();
  };
  /** @type {Map<string, ProcessHandle>} */
  const handles = new Map();
  /** @type {Set<string>} */
  const exited = new Set();
  const live = (members) => members.filter(({ pid }) => !exited.has(pid));
  // A settling job's own terminal process counts even while a child owns its foreground, since its runtime may run there.
  const judged = ({ terminal, members }) => live(settlingPids.has(terminal.pid) && !members.includes(terminal) ? [terminal, ...members] : members);
  const handle = (pid) => {
    const process = handles.get(pid);
    if (!process) throw new Error();
    return process;
  };
  // The working folder of `pid`, or the errno of the sandbox form a `sandboxed` process may take.
  /** @param {string} pid @param {boolean} sandboxed @returns {{ directory: string } | { exception: 'EACCES' | 'ENOENT' }} */
  const linuxDirectory = (pid, sandboxed) => attributed(pid, () => {
    let link;
    try {
      link = handle(pid).readLink('cwd');
    } catch (error) {
      if (sandboxed && /** @type {NodeJS.ErrnoException} */ (error).code === 'EACCES') return { exception: 'EACCES' };
      throw error;
    }
    try {
      return { directory: manualDirectory(link) };
    } catch (error) {
      if (sandboxed && CHROMIUM_SANDBOX_FOLDER.test(link) && /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return { exception: 'ENOENT' };
      throw error;
    }
  });
  const sample = () => {
    /** @type {Map<string, boolean>} */
    const bound = new Map();
    if (linux) {
      enterStage('terminal markers');
      const socket = ops.socket;
      if (!nonempty(socket)) throw new Error();
      for (const { address, pid } of terminals) {
        attributed(String(pid), () => {
          const markers = linuxProcessFields(handle(String(pid)), 'environ');
          for (const [key, value] of [['HC_TERMINAL_ID', address], ['HC_TERMINAL_SOCKET', socket]]) {
            const matched = markers.filter((entry) => entry.startsWith(`${key}=`));
            if (matched.length !== 1 || matched[0] !== `${key}=${value}`) throw new Error();
          }
          const job = settlingPids.get(String(pid));
          if (job) bound.set(String(pid), isDeepStrictEqual(markers.filter((entry) => entry.startsWith(WORKFLOW_ROOT_MARK)), [`${WORKFLOW_ROOT_MARK}${job.mark}`]));
        });
      }
    }
    const idle = new Set();
    const possibleShells = groups.flatMap(({ terminal, members }) => {
      const running = live(members);
      return terminal.pid === terminal.tpgid && running.length === 1 && running[0].pid === terminal.pid ? [terminal.pid] : [];
    });
    if (possibleShells.length) {
      enterStage('shell detection');
      if (!linux) verifyScope();
      const images = linux
        ? new Map(possibleShells.map((pid) => [pid, attributed(pid, () => posixPath.basename(handle(pid).readLink('exe')))]))
        : darwinProcessValues(ops, possibleShells, 'ucomm=');
      const shells = possibleShells.filter((pid) => INTERACTIVE_SHELLS.has(images.get(pid)));
      if (!linux && shells.length) verifyScope();
      const args = !linux && shells.length ? darwinProcessValues(ops, shells, 'args=') : new Map();
      /** @param {string[]} argv */
      const named = (argv) => {
        if (!argv[0]) throw new Error();
        return argv;
      };
      for (const pid of shells) {
        const argv = linux ? attributed(pid, () => named(linuxProcessFields(handle(pid), 'cmdline'))) : named(args.get(pid).split(' '));
        if ((linux || argv.every((arg) => arg && !/\s|\\/u.test(arg)))
          && isIdleInteractiveShell(images.get(pid), argv, platform)) idle.add(pid);
      }
    }
    const active = groups.filter(({ terminal }) => !idle.has(terminal.pid));
    // A settling job and its timer are judged on every live member, idle or not.
    const observed = groups.filter(({ terminal }) => !idle.has(terminal.pid) || settlingPids.has(terminal.pid) || timerPids.has(terminal.pid));
    const pids = observed.flatMap((group) => judged(group).map(({ pid }) => pid));
    // Only a settling Claude job's non-terminal members may take a sandbox form.
    const sandboxable = new Set(observed.flatMap(({ terminal, members }) => settlingPids.has(terminal.pid) && !settlingPids.get(terminal.pid)?.codex
      ? members.filter(({ pid }) => pid !== terminal.pid).map(({ pid }) => pid) : []));
    enterStage('working directories');
    if (!linux && pids.length) verifyScope();
    /** @type {Map<string, 'EACCES' | 'ENOENT'>} */
    const exceptions = new Map();
    /** @type {Map<string, string>} */
    let directories = new Map();
    if (linux) {
      for (const pid of pids) {
        const read = linuxDirectory(pid, sandboxable.has(pid));
        if ('exception' in read) exceptions.set(pid, read.exception);
        else directories.set(pid, read.directory);
      }
    } else if (pids.length) {
      directories = darwinForegroundDirectories(ops, pids, [...folders, ...canonicalFolders]);
    }
    // The processes a settling Codex job may keep at its launch root.
    /** @type {Set<string>} */
    const rooted = new Set();
    // The processes of a settling Codex job with a changed file open.
    /** @type {Set<string>} */
    const holdingChanged = new Set();
    for (const group of groups) {
      const codex = settlingPids.get(group.terminal.pid)?.codex;
      if (!codex) continue;
      const members = judged(group);
      for (const { pid, ppid } of members) {
        const files = attributed(pid, () => {
          const { openFiles } = handle(pid);
          if (!openFiles) throw new Error();
          return openFiles();
        });
        if (files.some((path) => changedPaths.has(path))) holdingChanged.add(pid);
        if (directories.get(pid) !== codex.launchRoot) continue;
        if (pid === group.terminal.pid || (ppid === group.terminal.pid && !members.some((member) => member.ppid === pid)
          && attributed(pid, () => passiveCodexHelper(handle(pid), files, codex)))) rooted.add(pid);
      }
    }
    const launches = new Map();
    for (const { terminal, members } of active) {
      if (!live(members).some(({ pid }) => inWorktree(directories.get(pid)))) {
        const launch = terminals.find(({ pid }) => String(pid) === terminal.pid);
        if (!launch) throw new Error();
        launches.set(terminal.pid, launchFolder(launch.cwd, manualDirectory, posixPath));
      }
    }
    /** @type {Map<string, boolean>} */
    const commands = new Map();
    if (timerPids.size) enterStage('wait timers');
    for (const { terminal, members } of groups) {
      const timer = timerPids.get(terminal.pid);
      if (timer) commands.set(terminal.pid, live(members).every(({ pid }) => attributed(pid, () => isDeepStrictEqual(linuxProcessFields(handle(pid), 'cmdline'), timer.argv))));
    }
    return { idle, directories, exceptions, rooted, holdingChanged, launches, bound, commands };
  };

  try {
    enterStage('process identity');
    if (linux) {
      const { openProcess } = ops;
      if (!openProcess) throw new Error();
      const pids = new Set([...scope.parents, ...scope.groups.flatMap(({ terminal, members }) => [terminal, ...members])].map(({ pid }) => pid));
      for (const pid of pids) handles.set(pid, attributed(pid, () => openProcess(Number(pid))));
    } else {
      verifyScope();
    }
    const generations = linux ? linuxScopeGenerations(scope, handles, addressOf) : undefined;
    for (const [pid, generation] of generations ?? []) if (generation.exited) exited.add(pid);
    const verify = () => {
      enterStage('process recheck');
      // The scope is read first so a changed process is attributed from the generations read after it.
      const unchanged = isDeepStrictEqual(scope, currentScope());
      if (linux) {
        const current = linuxScopeGenerations(scope, handles, addressOf);
        for (const [pid, generation] of generations ?? []) {
          if (!isDeepStrictEqual(generation, current.get(pid))) attributed(pid, () => { throw new Error(); });
        }
      }
      if (!unchanged) throw new Error();
    };
    const first = sample();
    verify();
    const second = sample();
    verify();
    enterStage('Codex job recheck');
    for (const { codex } of settlingPids.values()) codex?.recheck();
    enterStage('sample comparison');
    // A sandbox form that appears, vanishes or changes between the samples names its process and errno.
    for (const [pid, code] of [...second.exceptions, ...first.exceptions]) {
      if (first.exceptions.get(pid) !== second.exceptions.get(pid)) attributed(pid, () => { throw Object.assign(new Error(), { code }); });
    }
    if (!isDeepStrictEqual(first, second)) throw new Error();
    const groupOf = (pid) => {
      const group = groups.find(({ terminal }) => terminal.pid === pid);
      if (!group) throw new Error();
      return group;
    };
    // Each parent of `pid` up to and including its terminal is a live member of `group` that works inside `folder` or is
    // itself a sandbox form, which the terminal never is. Rows read one by one can race into a parent cycle, so the walk
    // takes at most one step per member.
    /** @param {PosixScope['groups'][number]} group @param {string} pid @param {string} folder */
    const chained = (group, pid, folder) => {
      const members = judged(group);
      let row = members.find((member) => member.pid === pid);
      for (let step = 0; row && step < members.length; step += 1) {
        const { ppid } = row;
        row = members.find((member) => member.pid === ppid);
        if (!row) return false;
        if (second.exceptions.has(row.pid)) continue;
        const directory = second.directories.get(row.pid);
        if (typeof directory !== 'string' || !beneath(directory, folder)) return false;
        if (row.pid === group.terminal.pid) return true;
      }
      return false;
    };
    enterStage('working directories');
    /** @type {Set<string>} */
    const accepted = new Set();
    /** @type {{ address: string, reason: string } | undefined} */
    let sandboxHold;
    for (const [pid, code] of second.exceptions) {
      const group = /** @type {PosixScope['groups'][number]} */ (groups.find(({ members }) => members.some((row) => row.pid === pid)));
      const job = /** @type {{ address: string, worktree: string }} */ (settlingPids.get(group.terminal.pid));
      const folder = manualDirectory(job.worktree);
      if (!chained(group, pid, folder)) throw new ProcessObservationError(job.address, pid, code);
      if (enrolledJobs.has(job.address) && folders.length === 0) accepted.add(pid);
      else sandboxHold ??= { address: job.address, reason: `process ${pid} has a working folder that could not be verified (stage: working directories; errno: ${code})` };
    }
    if (sandboxHold) return sandboxHold;
    const within = (pid, worktree) => {
      const folder = manualDirectory(worktree);
      return judged(groupOf(pid)).every((member) => !second.holdingChanged.has(member.pid)
        && (accepted.has(member.pid) || second.rooted.has(member.pid) || beneath(/** @type {string} */ (second.directories.get(member.pid)), folder)));
    };
    const { held, exempt } = settledJobs(settlingPids, { bound: (pid) => second.bound.get(pid) === true, within: (pid, { worktree }) => within(pid, worktree) });
    if (held) return held;
    for (const [pid, { job }] of timerPids) {
      if (second.commands.get(pid) && within(pid, /** @type {{ worktree: string }} */ (settlingPids.get(job)).worktree)) exempt.add(pid);
    }
    const holder = groups.find(({ terminal, members }) => !exempt.has(terminal.pid) && !second.idle.has(terminal.pid)
      && (live(members).some(({ pid }) => inWorktree(second.directories.get(pid))) || inWorktree(second.launches.get(terminal.pid))));
    const address = holder && terminals.find(({ pid }) => String(pid) === holder.terminal.pid)?.address;
    return address === undefined ? undefined : { address };
  } finally {
    for (const process of handles.values()) process.close();
  }
}

const SETTLED_ROOT_ADVANCE = 'settled-root-advance';
const NOT_SETTLED = 'not yet settled in its worktree';
const PREDATES_SETTLEMENT = 'its workflow version predates settled root updates';
const NOT_BOUND = 'its live process is not bound to its recorded workflow version';
/** @typedef {Map<string, { commit: string, runtime: 'claude' | 'codex' }>} JobPins */
const COPY_UNVERIFIED = 'its stored workflow version could not be verified';
const WITNESS_UNPROVEN = 'its checkout witness is missing or does not match; run its HEAD check again';
// Why a Codex job holds where nothing settles one: on macOS and Windows.
const CODEX_HOLDS = 'Codex jobs hold the root in this release';
const SETTLED_PLATFORMS_ONLY = 'settled root updates are verified only on Linux and Windows in this release';

// The store of the repository the runner `run` acts in, `<common-dir>/fabraik-workflow` as workflowStore reads it, joined
// in `platform`'s form.
const storeOf = (run, platform) => () => (platform === 'win32' ? win32 : posixPath).join(run(['rev-parse', '--path-format=absolute', '--git-common-dir']).trim(), STORE);

// What a pinned, live Codex job launched at `launchRoot` still has to prove before the process observation: its stored
// workflow copy, its binding, process and placement, and the witness of `worktree`, its card's registered checkout.
// Returns its proof, or the fixed reason of the first that fails; no error text leaves here, since these errors name
// paths and Herdr's own words. Only reads: a damaged copy holds and is never repaired.
/** @param {{ native: CodexJobRecord, address: string, card: number, worktree: string, mark: string, space: string, root: string, git: (args: string[]) => string, launchRoot: string, herdrApp: HerdrCommand, hc: HerdrCommand, proveCodexProcess?: (proof: { native: Record<string, unknown>, codexHome: string, thread: string }) => unknown }} options
 * @returns {Promise<{ reason: string, codex?: undefined } | { codex: SettlingCodex, reason?: undefined }>} */
async function provenCodexJob({ native, address, card, worktree, mark, space, root, git, launchRoot, herdrApp, hc, proveCodexProcess }) {
  try {
    verifyJobPin({ env: { FABRAIK_WORKFLOW_ROOT: mark }, cwd: launchRoot, drift: false, runtime: 'codex' });
  } catch {
    return { reason: COPY_UNVERIFIED };
  }
  const readBinding = () => readCodexBinding({ root: launchRoot, address });
  const standalone = launchRoot === root;
  let binding;
  let reverify;
  let program;
  try {
    // boundCodexJob itself refuses a proof that returns no re-verifier.
    const proveProcess = /** @type {((proof: { native: unknown, codexHome: string, thread: string }) => () => void) | undefined} */ (proveCodexProcess);
    ({ binding, reverify } = await boundCodexJob(native, readBinding(), { root: launchRoot, card, space, address, herdrApp, hc,
      codexHome: native.labels['fabraik.codexhome'], ...(standalone ? {} : { projectRoot: root }), running: true, proveProcess }));
    program = nativeCodexLaunch(native.argv)?.program;
    if (!program || (standalone && binding.version !== 3)) return { reason: NOT_BOUND };
  } catch {
    return { reason: NOT_BOUND };
  }
  const verifyWitness = () => verifyCodexCheckoutWitness(binding, { worktree, git });
  try {
    verifyWitness();
  } catch {
    return { reason: WITNESS_UNPROVEN };
  }
  return { codex: { launchRoot, root, program, recheck() {
    reverify();
    if (!isDeepStrictEqual(readBinding(), binding)) throw new Error();
    verifyWitness();
  }, ...(binding.version === 2 && { recheckPlacement: (liveHc) => checkedCodexPlacement(binding, { herdrApp, hc: liveHc }) }) } };
}

// Unlike cap accounting, a blocked or stopped-but-running job still uses its project. A running job is `held` with the
// first one's named reason, or, on Linux and Windows, `settling` when its record binds it to the `store` copy of its
// recorded version, on Windows through a `launch-job` launcher of that copy's script, and its card has a registered
// worktree, which the native observation and the version's capability marker must still prove. A Codex job settles only
// where the caller passes `codex`, as follow-main does on Linux, with `git` bound to `root` and the `launchRoot` its jobs
// start at, and only once provenCodexJob proves it; elsewhere it is `held`. `timers` are the local
// terminals that look like a settling job's own wait timer. `pins` maps each job record that claims a workflow version to
// that commit and the job's runtime; `unpinned` is the first job record that claims none; `invalid` is the cause of the first unreadable claim.
// A live job Herdr shows with no foreground counts only when `proveCodexProcess` proves its Codex process. A job terminal
// that cannot be read, or that the listings disagree about, throws a TerminalRecordError naming it.
/** @param {{ hc: HerdrCommand, space: string, root: string, worktrees: Map<number, string>, platform: NodeJS.Platform, store: () => string, coordinator?: { address: string, pid: number, createdMs: number }, codex?: { git: (args: string[]) => string, launchRoot: string, herdrApp: HerdrCommand }, proveCodexProcess?: (proof: { native: Record<string, unknown>, codexHome: string, thread: string }) => unknown }} options */
async function rootJobActivity({ hc, space, root, worktrees, platform, store, coordinator, codex, proveCodexProcess }) {
  const index = (rows) => {
    const terminals = new Map();
    for (const row of rows) {
      const { address, state, cwd } = row ?? {};
      if (!nonempty(address)) throw new Error('hc ls returned an unreadable or conflicting terminal identity');
      if (terminals.has(address)) throw new TerminalRecordError(address, 'duplicate record');
      if (!['live', 'finished'].includes(state) || !nonempty(cwd)) throw new TerminalRecordError(address, 'record unreadable');
      terminals.set(address, row);
    }
    return terminals;
  };
  const projectJobs = index(await jobTerminals(hc, ['fabraik.role=job', `fabraik.space=${space}`], true));
  // An unrelated terminal of another machine holds nothing here, so its row need not be readable.
  const liveTerminals = index((await jobTerminals(hc, [])).filter(({ address }) => remoteMachine(address) === undefined || projectJobs.has(address)));
  const folders = [...worktrees.values()];
  for (const [address, { state, cwd }] of projectJobs) {
    const listed = liveTerminals.get(address);
    if (state === 'live' ? listed?.state !== 'live' || !sameFolder(listed.cwd, cwd, platform) : listed?.state === 'live') {
      throw new TerminalRecordError(address, 'listings disagree');
    }
  }

  /** @type {{ address: string, reason: string } | undefined} */
  let held;
  let unpinned;
  let invalid;
  let storePath;
  /** @type {JobPins} */
  const pins = new Map();
  /** @type {Map<string, SettlingJob>} */
  const settling = new Map();
  // The pinned Codex jobs with a registered worktree, by address, each with its native record.
  /** @type {Map<string, SettlingJob & { native: CodexJobRecord }>} */
  const codexJobs = new Map();
  /** @type {{ address: string, parent: unknown, name: unknown, argv: unknown }[]} */
  const waits = [];
  /** @type {ManualTerminal[]} */
  const manual = [];
  /** @type {PosixTerminal[]} */
  const local = [];
  const candidates = new Map(projectJobs);
  if (folders.length > 0 && coordinator) {
    for (const [address, row] of liveTerminals) {
      if (row.state === 'live' && LOCAL_HERDR_TERMINAL.test(address)) candidates.set(address, row);
    }
  }
  for (const [address, { state, cwd }] of candidates) {
    const live = isLive(address, state);
    const job = projectJobs.has(address);
    let unproven = false;
    try {
      await readRecord(hc, address, 'verify the terminal identity and activity', (record) => {
        if (record.address !== address || record.state !== state || !nonempty(record.cwd) || !sameFolder(record.cwd, cwd, platform)
          || (job && (record.labels?.['fabraik.role'] !== 'job' || record.labels['fabraik.space'] !== space))) throw new Error();
        const workflow = job ? recordWorkflow({ address, native: record, labels: record.labels }) : undefined;
        if (job) {
          if (!workflow) unpinned ??= address;
          else if (workflow.commit === undefined) invalid ??= workflow.cause;
          else pins.set(address, { commit: workflow.commit, runtime: isCodexJobRecord({ native: record }) ? 'codex' : 'claude' });
        }
        if (!live) return;
        if (job) {
          const terminal = readableTerminal(record);
          if (unprovenHidden(terminal, record)) throw new Error();
          const { running } = terminal;
          // Herdr can show a live Codex job with no foreground; then only its proven process shows it is the job.
          if (terminal.activity === 'hidden' && !codexJobProven(record, address, proveCodexProcess)) {
            unproven = true;
            return;
          }
          // Herdr names a runtime's process `claude` but its status app `claude-code`.
          const managed = ['claude', 'codex'].includes(record.foreground?.name) || ['claude-code', 'codex'].includes(record.status?.app);
          let active;
          if (platform === 'win32') {
            const shell = ['powershell', 'pwsh', 'cmd'].includes(win32.basename(record.argv[0]).toLowerCase().replace(/\.exe$/, ''));
            const nativeObservation = folders.length > 0 && LOCAL_HERDR_TERMINAL.test(address);
            // The job wrapper can be its own cached foreground while it waits for its runtime.
            const { argv } = record.foreground;
            active = (running && (!shell || !nativeObservation || managed)) || (isLaunchCommand(record.argv, 'launch-job') && Array.isArray(argv)
              && nonempty(argv[0]) && argv.every((arg) => typeof arg === 'string') && isLaunchCommand(argv, 'launch-job'));
          } else {
            active = running && (managed || !INTERACTIVE_SHELLS.has(interactiveShellName(record.argv[0], platform)));
          }
          if (active) {
            const reason = (() => {
              const codexJob = isCodexJobRecord({ native: record });
              if (codexJob && !codex) return CODEX_HOLDS;
              // The macOS observer cannot bind a live process to its launch, so the platform decides first.
              if (platform !== 'linux' && platform !== 'win32') return SETTLED_PLATFORMS_ONLY;
              if (!workflow) return PREDATES_SETTLEMENT;
              // A label-only record stays a retained claim, but nothing binds its live process to the version.
              if (workflow.mark === undefined || workflow.commit === undefined) return NOT_BOUND;
              const windows = platform === 'win32';
              storePath ??= store();
              if (workflow.mark !== (windows ? win32 : posixPath).join(storePath, workflow.commit)) return NOT_BOUND;
              // A Windows job's terminal process is its launcher, which must run the pinned copy's own script.
              if (windows && (!isLaunchCommand(record.argv, 'launch-job') || record.argv[1] !== win32.join(workflow.mark, 'scripts', 'coordinator.mjs'))) return NOT_BOUND;
              const card = Number(record.labels['fabraik.card']);
              const worktree = worktrees.get(card);
              // The worktree choice rests on the launch's own card: among the leading environment words, as `launchJob` reads
              // them, exactly one must be the card word, and its text must be the label's exact card text.
              if (windows) {
                const end = record.argv.findIndex((word, i) => i >= 3 && !ENVIRONMENT_WORD.test(word));
                const launchCards = record.argv.slice(3, end === -1 ? undefined : end).filter((word) => word.startsWith('PRE_APPROVED_RUN_CARD='));
                const cardText = String(card);
                if (launchCards.length !== 1 || launchCards[0] !== `PRE_APPROVED_RUN_CARD=${cardText}` || record.labels['fabraik.card'] !== cardText) return NOT_SETTLED;
              }
              if (worktree === undefined || !LOCAL_HERDR_TERMINAL.test(address)) return NOT_SETTLED;
              const pinned = { card, worktree, mark: workflow.mark, commit: workflow.commit };
              if (codexJob) codexJobs.set(address, { ...pinned, native: record });
              else settling.set(address, { ...pinned, ...(windows ? { launch: record.argv, root } : {}) });
              return undefined;
            })();
            if (reason !== undefined) {
              held ??= { address, reason };
              return;
            }
          }
        }
        if (coordinator && folders.length > 0 && LOCAL_HERDR_TERMINAL.test(address)) {
          if (address === coordinator.address) {
            if (record.pid !== coordinator.pid || record.created_ms !== coordinator.createdMs) throw new Error();
          }
          if (platform === 'win32') {
            if (address !== coordinator.address) {
              if (!positiveNumber(record.pid) || !windowsAbsolutePath(cwd)) throw new Error();
              manual.push({ address, cwd, pid: record.pid });
            }
          } else {
            const { pid, created_ms: createdMs, reason = null } = record;
            if (!positiveNumber(pid) || !positiveNumber(createdMs) || !posixPath.isAbsolute(cwd)
              || (reason !== null && typeof reason !== 'string')) throw new Error();
            local.push({ address, pid, cwd, createdMs, reason });
            if (!job) waits.push({ address, parent: record.parent, name: record.name, argv: record.argv });
          }
        }
      });
    } catch {
      throw new TerminalRecordError(address, 'record unreadable');
    }
    if (unproven) throw new TerminalRecordError(address, 'Codex process unproven');
    const pinnedCodex = codexJobs.get(address);
    if (codex && pinnedCodex) {
      const { native, ...job } = pinnedCodex;
      const proof = await provenCodexJob({ ...codex, native, address, card: job.card, worktree: job.worktree, mark: job.mark, space, root, hc, proveCodexProcess });
      if (proof.codex) settling.set(address, { ...job, codex: proof.codex });
      else held ??= { address, reason: proof.reason };
    }
  }
  local.sort(byNativePid);
  /** @type {Map<string, { job: string, argv: string[] }>} */
  const timers = new Map();
  for (const { address, parent, name, argv } of waits) {
    const job = typeof parent === 'string' ? settling.get(parent) : undefined;
    if (job && name === jobTerminalName(root, `-job-${job.card}-wait`) && Array.isArray(argv) && argv.length === 2
      && argv[0] === 'sleep' && typeof argv[1] === 'string' && /^[0-9]+$/.test(argv[1])) timers.set(address, { job: /** @type {string} */ (parent), argv });
  }
  return { held, settling, timers, pins, unpinned, invalid, manual, local };
}

const HOME_PROJECT_LIST = '.agents/home-projects.json';
const PRODUCT_STOP_GATE = 'scripts/gates/stop';
// The home side of the coordinator a project's jobs run under: its cleanup, which also holds RESUMED_LABELS.
export const HOME_COORDINATOR_CONTRACT = 'scripts/lib/herdr-cleanup.mjs';

// The `ls-tree` entry of `path` at `commit` as `{ mode, type, object }`, undefined only where Git lists the commit without it.
function treeEntry(git, commit, path) {
  const line = git(['ls-tree', '-z', '--full-tree', '--end-of-options', `${commit}^{commit}`, '--', path]).split('\0')
    .find((entry) => entry.slice(entry.indexOf('\t') + 1) === path);
  if (line === undefined) return undefined;
  const [mode, type, object] = line.slice(0, line.indexOf('\t')).split(' ');
  return { mode, type, object };
}

// The coordinated projects of the home list committed at `commit`, a refused one left out, `[]` only where Git lists no
// `.agents` or no list in it. `.agents` must be a folder and the list a regular file that passes the home list's whole
// validation. A `projects/<name>` path resolves under the home at `home`, and `realPathOf` is projectsFromListBytes' own.
/** @param {(args: string[]) => string} git @param {string} commit @param {string} home @param {(path: string) => string} [realPathOf] */
export function committedCoordinatedProjects(git, commit, home, realPathOf) {
  const refuse = (cause) => new Error(`${commit}:${HOME_PROJECT_LIST}: ${cause}`);
  const agents = treeEntry(git, commit, '.agents');
  if (agents === undefined) return [];
  if (agents.mode !== '040000' || agents.type !== 'tree') throw refuse('.agents is not a folder');
  const list = treeEntry(git, commit, HOME_PROJECT_LIST);
  if (list === undefined) return [];
  if (!['100644', '100755'].includes(list.mode) || list.type !== 'blob') throw refuse('the list is not a regular file');
  const entries = projectsFromListBytes(git(['cat-file', 'blob', list.object]), refuse, home, realPathOf);
  return homeProjectUses(home, entries).filter(({ use }) => use === 'usable').map(({ entry }) => entry);
}

// The fields of a coordinated home list entry that place and identify its project, as checkEntry in home-project.mjs
// validates them. `name` pairs entries and `coordinated` is true in both lists, so neither is compared; any other field,
// `cardKinds` included, is metadata a job's root and repository do not rest on.
/** @param {{ path: string, repository: string, repositoryId?: string, board: { owner: string, project: number, tracker?: string } }} entry */
const projectIdentity = ({ path, repository, repositoryId, board }) =>
  ({ path, repository, repositoryId, tracker: board.tracker, owner: board.owner, project: board.project });

// The entries of `from` and `to`, two committed lists of coordinated projects, whose project changes between them:
// paired by name, one only a list holds or whose identity differs, from each list holding it.
export function changedCoordinatedProjects(from, to) {
  const kept = (entry, other) => other.some((candidate) => candidate.name === entry.name
    && isDeepStrictEqual(projectIdentity(candidate), projectIdentity(entry)));
  return [...from.filter((entry) => !kept(entry, to)), ...to.filter((entry) => !kept(entry, from))];
}

// The first job, live or retained, of `projects` in their order, as `{ name, address }`, read from the Herdr `spaces`.
/** @param {{ hc: HerdrCommand, spaces: Awaited<ReturnType<typeof listSpaces>>, projects: { name: string, path: string }[], platform: NodeJS.Platform }} options */
export async function firstProjectJob({ hc, spaces, projects, platform }) {
  for (const { name, path } of projects) {
    const here = localProjectSpaces(spaces, path, platform);
    if (here.length > 1) throw new Error(manySpaces(here, path));
    if (here.length === 0) continue;
    const [job] = await jobTerminals(hc, ['fabraik.role=job', `fabraik.space=${here[0].id}`], true);
    if (job) return { name, address: job.address };
  }
  return undefined;
}

// The hold the delivery lane `lane` (deliveryLaneRecords) puts on a shared contract change as `{ code: 7, reason }`, or
// undefined: a readiness or merge-watch record holds any change, a retained receipt only a delivery-lane contract change.
/** @param {ReturnType<typeof deliveryLaneRecords>} lane @param {boolean} laneChanged */
export function deliveryLaneHold(lane, laneChanged) {
  const held = (reason) => ({ code: 7, reason });
  if (lane.readiness()) return held('a delivery readiness record must drain before a shared contract changes.');
  if (lane.watcher()) return held('a merge-watch record must drain before a shared contract changes.');
  if (laneChanged && lane.receipt()) {
    return held('a retained delivery receipt must settle before the delivery-lane contract changes; this goes to the owner.');
  }
  return undefined;
}

/** @typedef {(projects: readonly DependentProject[]) => Promise<ReturnType<typeof firstWorkerJob>>} WorkerRecord */

// The drain a root owes before it moves from `localOid` to `fetchedOid`, read through `git` bound to that root, which
// follow-main and start share. `pendingDrain(records)` judges the root's job records `{ pins, unpinned, invalid }`: the
// shared-contract drain of each pinned version and, for a change from local main, of every Codex pin, every unpinned
// record, each coordinated project's job and the delivery lane; then the home drain, which holds while a job is live or retained of a project
// either list coordinates where the home coordinator contract changes, or of a project whose coordinated entry the
// project list adds, removes or changes in an identity field. It returns undefined
// where nothing is owed, else `{ code, reason }`: 7 holds, 1 where the decision cannot be read. `gitDir`, `localChanges`,
// `lane` and `laneHold` expose the reads it cached for the locked recheck. `verified` is passed to deliveryLaneRecords.
// `ownerGit`, bound to the repository that owns the root's workflow versions, `git` unless a home owns them, reads each
// pinned version's comparison, from the pin to that repository's fetched main; `ownerGitDir` exposes its git directory.
// `dependentProjects` gives the projects whose jobs on another machine depend on the root: `project`, where the root is a
// project's own, and each one either list coordinates. `drainedProjects` gives those whose jobs there the change itself
// drains: all of them, even none, where a shared or home coordinator contract changes, else the changed entries of the
// project list, and undefined where nothing drains. `workerRecord`, given by a start, finds the first such job of the
// projects it is passed, and is called only where a contract or list change is found and no local record holds it.
/** @param {{ root: string, git: (args: string[]) => string, ownerGit?: (args: string[]) => string, gh: (args: string[]) => string, deliveryState?: Omit<DeliveryState, 'platform'>, verified?: VerifiedDeliveryRepository, hc: HerdrCommand, herdrApp: HerdrCommand, platform: NodeJS.Platform, localOid: string, fetchedOid: string, project?: DependentProject, workerRecord?: WorkerRecord }} options */
function rootDrain({ root, git, ownerGit = git, gh, deliveryState, verified, hc, herdrApp, platform, localOid, fetchedOid, project, workerRecord }) {
  let gitDir;
  let ownerGitDir;
  let localChanges;
  let lane;
  let spaces;
  const lists = new Map();
  const listAt = (commit) => {
    if (!lists.has(commit)) lists.set(commit, committedCoordinatedProjects(git, commit, root));
    return lists.get(commit);
  };
  /** @returns {DependentProject[]} */
  const dependentProjects = () => [...(project ? [project] : []), ...listAt(localOid), ...listAt(fetchedOid)];
  const held = (reason) => ({ code: 7, reason });
  const pinHold = (record) => held(`retained job record ${record} must drain before the workflow pin contract changes.`);
  const projectJob = async (projects) => firstProjectJob({ hc, spaces: (spaces ??= await listSpaces(herdrApp)), projects, platform });
  const laneHold = () => deliveryLaneHold(lane, localChanges.includes(DELIVERY_LANE_CONTRACT));
  // A pinned job runs its own commit's contracts, so its runtime's are compared from that commit; every other record, a
  // coordinated project's job and the delivery lane run the root's, so they hold only a change of either runtime's from
  // local main. A pinned Codex job also holds a change of the Codex contracts from local main, even where its pin equals
  // fetched main.
  /** @param {{ pins: JobPins, unpinned?: string, invalid?: string }} records */
  const contractDrain = async ({ pins, unpinned, invalid }) => {
    if (invalid) return { code: 1, reason: `${invalid}.` };
    gitDir ??= git(['rev-parse', '--absolute-git-dir']).trim();
    if (pins.size) {
      ownerGitDir ??= ownerGit(['rev-parse', '--absolute-git-dir']).trim();
      const ownerFetched = ownerGit === git ? fetchedOid : ownerGit(['rev-parse', '--verify', 'refs/remotes/origin/main^{commit}']).trim();
      for (const [address, { commit, runtime }] of pins) {
        if (contractChanges({ cwd: ownerGitDir, from: commit, to: ownerFetched, runtimes: [runtime] }).length) return pinHold(address);
      }
    }
    localChanges ??= contractChanges({ cwd: gitDir, from: localOid, to: fetchedOid, runtimes: ['claude', 'codex'] });
    if (!localChanges.length) return undefined;
    const codex = [...pins].find(([, { runtime }]) => runtime === 'codex');
    if (codex && contractChanges({ cwd: gitDir, from: localOid, to: fetchedOid, runtimes: ['codex'] }).length) return pinHold(codex[0]);
    const holder = unpinned ?? (await projectJob(listAt(localOid)))?.address ?? (workerRecord && (await workerRecord(dependentProjects()))?.address);
    if (holder) return pinHold(holder);
    lane ??= deliveryLaneRecords({ git, gh, state: { ...deliveryState, platform }, verified });
    return laneHold();
  };
  const homeChanges = () => {
    const changes = (path) => !isDeepStrictEqual(treeEntry(git, localOid, path), treeEntry(git, fetchedOid, path));
    return { contractChanges: changes(HOME_COORDINATOR_CONTRACT),
      changed: changes(HOME_PROJECT_LIST) ? changedCoordinatedProjects(listAt(localOid), listAt(fetchedOid)) : [] };
  };
  const drainedProjects = () => {
    // The drain check has read this comparison by now; were it not read, this throws and the update stops.
    if (localChanges.length) return dependentProjects();
    const { contractChanges, changed } = homeChanges();
    if (contractChanges) return dependentProjects();
    return changed.length ? changed : undefined;
  };
  const homeDrain = async () => {
    const { contractChanges, changed } = homeChanges();
    if (!contractChanges && !changed.length) return undefined;
    const compared = contractChanges ? [...listAt(localOid), ...listAt(fetchedOid)] : changed;
    const projects = [];
    for (const entry of compared) {
      if (!projects.some(({ path }) => path === entry.path)) projects.push(entry);
    }
    // A project whose ID changes at one path is one local space but two IDs on a worker, so every entry is matched there.
    const job = (await projectJob(projects)) ?? (await workerRecord?.(compared));
    if (!job) return undefined;
    return held(`${changed.some(({ name }) => name === job.name) ? "the home's project list changes" : 'a home coordinator contract changes'} while a job of project ${job.name} is live or retained.`);
  };
  return {
    ownerGitDir: () => (ownerGitDir ??= ownerGit(['rev-parse', '--absolute-git-dir']).trim()),
    localChanges: () => localChanges,
    lane: () => lane,
    laneHold,
    dependentProjects,
    drainedProjects,
    /** @param {{ pins: JobPins, unpinned?: string, invalid?: string }} records */
    pendingDrain: async (records) => {
      try {
        return (await contractDrain(records)) ?? (await homeDrain());
      } catch (error) {
        return { code: 1, reason: reasonOf(error) };
      }
    },
  };
}

// The drain `root`'s follow-main would owe now, read through `git` bound to it and `ownerGit` bound to the owner of its
// workflow versions, as rootDrain says: undefined where local main and fetched main agree or nothing is owed, else
// rootDrain's `{ code, reason }`, code 1 where it cannot be read. It reads only the pins of the job records, so it
// settles no Codex job. `project` and `workerRecord` are rootDrain's own.
/** @param {{ root: string, git: (args: string[]) => string, ownerGit?: (args: string[]) => string, gh: (args: string[]) => string, deliveryState?: Omit<DeliveryState, 'platform'>, verified?: VerifiedDeliveryRepository, hc: HerdrCommand, herdrApp: HerdrCommand, platform: NodeJS.Platform, project?: DependentProject, workerRecord?: WorkerRecord, proveCodexProcess?: (proof: { native: Record<string, unknown>, codexHome: string, thread: string }) => unknown }} options */
async function pendingRootDrain({ root, git, ownerGit = git, gh, deliveryState, verified, hc, herdrApp, platform, project, workerRecord, proveCodexProcess }) {
  try {
    const ref = (name) => {
      try {
        return git(['rev-parse', '--verify', '--quiet', name]).trim();
      } catch (error) {
        if (/** @type {{ status?: number }} */ (error).status !== 1) throw error;
        return undefined;
      }
    };
    const localOid = ref('refs/heads/main');
    const fetchedOid = ref('refs/remotes/origin/main');
    if (!localOid || !fetchedOid || localOid === fetchedOid) return undefined;
    const here = localProjectSpaces(await listSpaces(herdrApp), root, platform);
    if (here.length > 1) throw new Error(manySpaces(here, root));
    const records = here.length
      ? await rootJobActivity({ hc, space: here[0].id, root, worktrees: registeredWorktrees(root, git, platform), platform, store: storeOf(ownerGit, platform), proveCodexProcess })
      : { pins: new Map() };
    return await rootDrain({ root, git, ownerGit, gh, deliveryState, verified, hc, herdrApp, platform, localOid, fetchedOid, project, workerRecord }).pendingDrain(records);
  } catch (error) {
    return { code: 1, reason: reasonOf(error) };
  }
}

// A fresh start waits out the drain its root's follow-main owes, and a project's also the home's. It resolves to the line
// that pauses the start, or undefined where nothing does.
/** @param {{ card: number, root: string, coordinatorRoot: string, git: (args: string[]) => string, homeGit: (args: string[]) => string, entry?: DependentProject, verified?: VerifiedDeliveryRepository, workers: ReadonlyMap<string, unknown>, workerReads: WorkerReads, rawGh: (args: string[]) => string, deliveryState?: Omit<DeliveryState, 'platform'>, hc: HerdrCommand, herdrApp: HerdrCommand, platform: NodeJS.Platform, proveCodexProcess?: (proof: { native: Record<string, unknown>, codexHome: string, thread: string }) => unknown }} options */
async function freshStartPause({ card, root, coordinatorRoot, git, homeGit, entry, verified, workers, workerReads, rawGh, deliveryState, hc, herdrApp, platform, proveCodexProcess }) {
  // One observation serves every scope. An unknown worker pauses no start, since follow-main still holds the update.
  /** @type {ReturnType<typeof workerJobs> | undefined} */
  let observation;
  /** @type {WorkerRecord | undefined} */
  const workerRecord = workers.size === 0 ? undefined
    : async (projects) => firstWorkerJob(await (observation ??= workerJobs([...workers.keys()], workerReads)), projects);
  // The project's lane read reuses the caller's verified identity rather than reading and looking up the origin again.
  const scopes = [{ root, git, ownerGit: coordinatorRoot === root ? git : homeGit, whose: '', verified,
    project: entry && { name: entry.name, repositoryId: entry.repositoryId } }];
  if (coordinatorRoot !== root) scopes.push({ root: coordinatorRoot, git: homeGit, ownerGit: homeGit, whose: ` in the home ${coordinatorRoot}`, verified: undefined, project: undefined });
  for (const scope of scopes) {
    const pending = await pendingRootDrain({ ...scope, gh: rawGh, deliveryState, hc, herdrApp, platform, workerRecord, proveCodexProcess });
    if (pending) {
      return pending.code === 7
        ? `Card ${card} not started: fresh starts pause while a workflow contract change drains${scope.whose}; ${pending.reason}`
        : `Card ${card} not started: the workflow drain${scope.whose} could not be read: ${pending.reason}`;
    }
  }
  return undefined;
}

// The caller has preflighted root ownership, operations, collisions, delivery artifacts and activation at these refs.
// A home updating the project at `root` passes its own root as `coordinatorRoot`, whose space holds the sole Coordinator.
// `gh` and `deliveryState` locate the repository's delivery lane, read only when a shared contract changes, on `platform`,
// and then locked on Linux and Windows; a caller that supplies no `gh` cannot advance such a change. A home names its coordinated projects in
// `enrolledProjects`, each with a `git` runner bound to its clone, whose jobs hold this root until settled in that clone.
// The home owns its projects' workflow versions, so their stores and capabilities, and a project-scoped update's own
// retained pins, are read in the home.
// `fleet` reads the machine's lead file and `workerReads` its workers, at most once, last before the native recheck and the
// write. Without `project`, both are read only where the change drains jobs, as rootDrain's `drainedProjects` says,
// and then an unknown worker, or any record there of a drained project, holds the root. With it, the name and repository ID
// of the project at `root`, any record of that project holds, an unknown worker holds only where that project is placed on
// it, and `onWorkerUnknown` is told that cause.
/** @param {{ root: string, coordinatorRoot?: string, herdrApp: HerdrCommand, hc: HerdrCommand, parent?: string, capLock: <T>(work: () => Promise<T>) => Promise<T>, git: (args: string[]) => string, gh?: (args: string[]) => string, deliveryState?: Omit<DeliveryState, 'platform'>, print: (line: string) => void, platform?: NodeJS.Platform, localOid: string, fetchedOid: string, recheckMain?: () => void, recheckAuthority?: () => Promise<void>, manualProcessOps?: ManualProcessOps, enrolledProjects?: () => { name: string, root: string, git: (args: string[]) => string }[], fleet?: () => import('./settings-state.mjs').Fleet, workerReads?: WorkerReads, project?: DependentProject, onWorkerUnknown?: (cause: string) => void, node?: string, proveCodexProcess?: (proof: { native: Record<string, unknown>, codexHome: string, thread: string }) => unknown }} options */
export async function followMain({ root, coordinatorRoot = root, herdrApp, hc, parent, capLock, git, gh = () => { throw new Error('no GitHub command can read the repository identity'); }, deliveryState, print, platform = process.platform, localOid, fetchedOid, recheckMain, recheckAuthority, manualProcessOps = nativeManualProcessOps, enrolledProjects = () => [], fleet, workerReads = { hc: () => hc, clock: () => performance.now() }, project, onWorkerUnknown, node = process.execPath, proveCodexProcess }) {
  const REPORT_LIMIT = 300;
  const report = (code, line) => {
    print(oneLine(line).slice(0, REPORT_LIMIT));
    return code;
  };
  if (!parent) return report(1, 'Root update unavailable: HC_TERMINAL_ID names no coordinator terminal.');
  // Only constants, the terminal address, PID and errno code of a ProcessObservationError and the terminal address and
  // code-owned cause of a TerminalRecordError, never an error's text or a path.
  let stage = 'job inventory';
  const terminalUnavailable = (error) => report(1, `Root update unavailable: terminal worktree activity could not be verified (stage: ${stage}${error instanceof ProcessObservationError
    ? `; terminal: ${error.address}; pid: ${error.pid}; errno: ${error.code}`
    : error instanceof TerminalRecordError ? `; terminal: ${error.address}; cause: ${error.cause}` : ''}).`);
  const hold = (reason) => report(7, `Root update held: ${reason}`);
  const ownerGit = coordinatorRoot === root ? git
    : (args) => execFileSync('git', args, { cwd: coordinatorRoot, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
  const drain = rootDrain({ root, git, ownerGit, gh, deliveryState, hc, herdrApp, platform, localOid, fetchedOid, project });
  // The one read of the workers: `read` is false where none is configured or, without `project`, nothing drains, and `code`
  // is that of the hold it reported.
  const workerHold = async (knownLead) => {
    // Neither a lead file no drain needs nor a project list no worker needs is read, so a broken one stops no such update.
    const drained = project ? undefined : drain.drainedProjects();
    if (!project && !drained) return { read: false };
    const lead = knownLead ?? fleet?.();
    if (!lead?.workers.size) return { read: false };
    const projects = drained ?? drain.dependentProjects();
    const workers = await workerJobs([...lead.workers.keys()], workerReads);
    for (const [worker, { unknown }] of workers) {
      if (unknown !== undefined && (!project || lead.placement.get(project.name) === worker)) {
        const cause = `worker ${worker} is unknown: ${unknown}`;
        if (project) onWorkerUnknown?.(cause);
        return { read: true, code: hold(`${cause}.`) };
      }
    }
    const job = firstWorkerJob(workers, projects);
    return { read: true, code: job && hold(`a job of project ${job.name} is live or retained in terminal ${job.address} on worker ${job.worker}.`) };
  };
  const inventoryFailure = 'Root update unavailable: the local Herdr project space could not be verified.';
  try {
    const { space, code } = await projectSpace({ root, herdrApp, platform, inventoryFailure, print: (line) => report(1, line) });
    if (code !== undefined) return code;
    if (!space) {
      if (project && localOid !== fetchedOid) {
        const lead = fleet?.();
        if (lead?.workers.has(lead.placement.get(project.name) ?? 'local')) {
          const { code: held } = await workerHold(lead);
          if (held !== undefined) return held;
        }
      }
      return report(1, 'Root update unavailable: no local Herdr space identifies the project root.');
    }
    // A start must wait until the job inventory and the Git write are both settled.
    return await capLock(async () => {
      // The early managed check can reuse the Coordinator detail. The final observation reads fresh records.
      const details = new Map();
      /** @type {HerdrCommand} */
      const observe = (args) => {
        if (args[0] !== 'get') return hc(args);
        const address = args[1];
        if (!details.has(address)) details.set(address, hc(args));
        return details.get(address);
      };
      const sole = await soleCoordinator({ root, coordinatorRoot, herdrApp, hc: observe, space: space.id, parent, platform }).catch(() => undefined);
      if (!sole) return report(1, 'Root update unavailable: the sole Coordinator could not be verified for this terminal.');
      const { coordinator } = sole;
      const worktrees = registeredWorktrees(root, git, platform);
      const store = storeOf(ownerGit, platform);
      // A pinned Codex job of any of these spaces is launched at the coordinator's own root; one launched elsewhere holds.
      const settlesCodex = (run) => platform === 'linux' ? { codex: { git: run, launchRoot: coordinatorRoot, herdrApp } } : {};
      /** @type {Awaited<ReturnType<typeof rootJobActivity>>} */
      let initial;
      try {
        initial = await rootJobActivity({ hc: observe, space: space.id, root, worktrees, platform, store, ...settlesCodex(git), proveCodexProcess });
      } catch (error) {
        return terminalUnavailable(error);
      }
      // A coordinated project's jobs carry that project's space, so they hold this root through their own inventory, each
      // judged against its own clone's registered worktrees.
      /** @type {{ name: string, root: string, git: (args: string[]) => string, space: string, activity: Awaited<ReturnType<typeof rootJobActivity>> }[]} */
      const projects = [];
      const seenSpaces = new Set([space.id]);
      for (const project of enrolledProjects()) {
        const { space: projectSpaceOf, code: projectCode } = await projectSpace({ root: project.root, herdrApp, platform, inventoryFailure, print: (line) => report(1, line) });
        if (projectCode !== undefined) return projectCode;
        if (!projectSpaceOf) continue;
        if (seenSpaces.has(projectSpaceOf.id)) return report(1, inventoryFailure);
        seenSpaces.add(projectSpaceOf.id);
        const projectWorktrees = registeredWorktrees(project.root, project.git, platform);
        /** @type {Awaited<ReturnType<typeof rootJobActivity>>} */
        let activity;
        try {
          activity = await rootJobActivity({ hc: observe, space: projectSpaceOf.id, root: project.root, worktrees: projectWorktrees, platform,
            store, ...settlesCodex(project.git), proveCodexProcess });
        } catch (error) {
          return terminalUnavailable(error);
        }
        projects.push({ ...project, space: projectSpaceOf.id, activity });
      }
      const read = (...args) => git(args).trim();
      const holdTerminal = (address) => hold(`a live job or worktree holder is running in terminal ${address}.`);
      const holdJob = ({ address, reason }) => hold(`the live job in terminal ${address} is running: ${reason}.`);
      const holdProject = (name, { address, reason }) => hold(`a live job of project ${name} is running in terminal ${address}${reason ? `: ${reason}` : ''}.`);
      // A settling job's version must declare that its code supports a root that moves under it, and a Codex job's also that
      // its hooks run from its own stored copy and not from that root. Its Stop hook still runs the product gate of the root
      // it was launched at, so a change of that file holds that root.
      const settlementHold = (settling) => {
        try {
          for (const [address, { commit, codex }] of settling) {
            const capabilities = pinCapabilities({ cwd: drain.ownerGitDir(), commit });
            if (!capabilities.has(SETTLED_ROOT_ADVANCE) || (codex && !capabilities.has(CODEX_HOOK_DISPATCH))) return holdJob({ address, reason: PREDATES_SETTLEMENT });
            if (codex?.launchRoot === root && !isDeepStrictEqual(treeEntry(git, localOid, PRODUCT_STOP_GATE), treeEntry(git, fetchedOid, PRODUCT_STOP_GATE))) {
              return holdJob({ address, reason: `the update changes ${PRODUCT_STOP_GATE}, which its Stop hook runs from this root` });
            }
          }
          return undefined;
        } catch (error) {
          return report(1, `Root update unavailable: ${reasonOf(error)}`);
        }
      };
      // An unreadable workflow claim of a project job leaves the drain unreadable, which no job's hold may hide.
      const projectInvalid = (activities) => {
        const unreadable = activities.find(({ invalid }) => invalid);
        return unreadable && report(1, `Root update unavailable: ${unreadable.invalid}.`);
      };
      // The first project job that holds this root in `activities`, aligned with `projects`, reported, or undefined.
      const projectHold = (activities) => {
        for (const [index, project] of projects.entries()) {
          if (activities[index].held) return holdProject(project.name, activities[index].held);
        }
        for (const { settling } of activities) {
          const settlement = settlementHold(settling);
          if (settlement !== undefined) return settlement;
        }
        return undefined;
      };
      const drainHold = async (records) => {
        const pending = await drain.pendingDrain(records);
        return pending && report(pending.code, `Root update ${pending.code === 7 ? 'held' : 'unavailable'}: ${pending.reason}`);
      };
      const main = 'refs/heads/main';
      const recordedRefsMatch = () => read('rev-parse', '--verify', main) === localOid
        && read('rev-parse', '--verify', 'refs/remotes/origin/main') === fetchedOid;
      const status = () => read('status', '--porcelain', '--untracked-files=all', '--ignore-submodules=none');
      const onMain = () => {
        try {
          return read('symbolic-ref', '--quiet', '--no-recurse', 'HEAD') === main;
        } catch (error) {
          if (/** @type {{ status?: number }} */ (error).status !== 1) throw error;
          return false;
        }
      };
      if (!sameFolder(git(['rev-parse', '--show-toplevel']).replace(/\r?\n$/, ''), root, platform)) {
        throw new Error('the checkout does not match the canonical project root');
      }
      if (!onMain()) return hold('the root is not attached to main.');
      if (!recordedRefsMatch()) return hold('the recorded main refs no longer match.');
      if (status()) return hold('the root checkout is dirty.');
      if (localOid === fetchedOid) return report(0, `Root already current at ${localOid}.`);
      // An unreadable workflow claim leaves the drain unreadable, which no job's hold may hide.
      if (initial.invalid) return drainHold(initial);
      const initialInvalid = projectInvalid(projects.map(({ activity }) => activity));
      if (initialInvalid !== undefined) return initialInvalid;
      if (initial.held) return holdJob(initial.held);
      const initialSettlement = settlementHold(initial.settling);
      if (initialSettlement !== undefined) return initialSettlement;

      if (read('cat-file', '-t', fetchedOid) !== 'commit') throw new Error('fetched main does not name a commit');
      try {
        git(['merge-base', '--is-ancestor', localOid, fetchedOid]);
      } catch (error) {
        if (/** @type {{ status?: number }} */ (error).status !== 1) throw error;
        return hold('local main is not an ancestor of fetched main.');
      }
      const initialHold = await drainHold(initial);
      if (initialHold !== undefined) return initialHold;
      const initialProjectHold = projectHold(projects.map(({ activity }) => activity));
      if (initialProjectHold !== undefined) return initialProjectHold;

      // Repeats the last native observation, which a worker read can outlast; undefined where there is nothing to observe. Its
      // last step is synchronous, so nothing changes unseen between it and the write.
      /** @type {(() => Promise<number | undefined>) | undefined} */
      let recheckNative;
      try {
        stage = 'job inventory';
        const currentWorktrees = registeredWorktrees(root, git, platform);
        const current = await rootJobActivity({ hc, space: space.id, root, worktrees: currentWorktrees, platform, store, coordinator, ...settlesCodex(git), proveCodexProcess });
        if (current.invalid) return drainHold(current);
        if (current.held) return holdJob(current.held);
        const currentSettlement = settlementHold(current.settling);
        if (currentSettlement !== undefined) return currentSettlement;
        const currentHold = await drainHold(current);
        if (currentHold !== undefined) return currentHold;
        const currentProjects = [];
        for (const project of projects) {
          currentProjects.push(await rootJobActivity({ hc, space: project.space, root: project.root,
            worktrees: registeredWorktrees(project.root, project.git, platform), platform, store, coordinator, ...settlesCodex(project.git), proveCodexProcess }));
        }
        const currentInvalid = projectInvalid(currentProjects);
        if (currentInvalid !== undefined) return currentInvalid;
        const currentProjectHold = projectHold(currentProjects);
        if (currentProjectHold !== undefined) return currentProjectHold;
        // A settling project job is proven settled in its own clone's worktree by the same observation, which reads every
        // local terminal once whichever inventory listed it; only this root's worktrees count as holding it.
        const settling = new Map([...current.settling, ...currentProjects.flatMap((activity) => [...activity.settling])]);
        const timers = new Map([...current.timers, ...currentProjects.flatMap((activity) => [...activity.timers])]);
        /** @type {Map<string, PosixTerminal>} */
        const observed = new Map();
        for (const terminal of [current, ...currentProjects].flatMap((activity) => activity.local)) {
          if (observed.has(terminal.address) && !isDeepStrictEqual(observed.get(terminal.address), terminal)) throw new Error();
          observed.set(terminal.address, terminal);
        }
        const local = [...observed.values()].sort(byNativePid);
        const folders = [...currentWorktrees.values()];
        if (platform === 'win32') {
          stage = 'native process observation';
          let manual = current.manual;
          if (settling.size) {
            // A settling project job is a terminal of its project's inventory, so every inventory's terminals are observed.
            /** @type {Map<string, ManualTerminal>} */
            const merged = new Map();
            for (const terminal of [current, ...currentProjects].flatMap((activity) => activity.manual)) {
              if (merged.has(terminal.address) && !isDeepStrictEqual(merged.get(terminal.address), terminal)) throw new Error();
              merged.set(terminal.address, terminal);
            }
            manual = [...merged.values()].sort(byNativePid);
          }
          if (manual.length) {
            recheckNative = async () => {
              // rootJobActivity records each Windows settling job's launch and project root.
              const holder = windowsManualWorktreeHolder(manualProcessOps, manual, folders, (await terminalHolders(hc)).map(({ pid }) => pid),
                node, /** @type {Map<string, Required<SettlingJob>>} */ (settling));
              if (holder?.reason) return holdJob({ address: holder.address, reason: holder.reason });
              return holder && holdTerminal(holder.address);
            };
            const found = await recheckNative();
            if (found !== undefined) return found;
          }
        } else if (folders.length || settling.size) {
          if ((platform !== 'linux' && platform !== 'darwin')
            || !local.some(({ address }) => address === coordinator.address)) throw new Error();
          /** @type {Set<string>} */
          let changedPaths = new Set();
          if ([...settling.values()].some(({ codex }) => codex)) {
            stage = 'changed files';
            const canonicalRoot = manualDirectory(root);
            changedPaths = new Set(git(['diff', '--name-only', '-z', '--no-renames', localOid, fetchedOid]).split('\0')
              .filter(Boolean).map((path) => posixPath.join(canonicalRoot, path)));
          }
          stage = 'Herdr server list';
          const holders = await posixHolders(hc);
          const options = { ops: manualProcessOps, terminals: local, holders, coordinatorPid: coordinator.pid, platform };
          const currentScope = () => posixScope(options);
          stage = 'process table';
          const scope = currentScope();
          if (platform === 'darwin') {
            stage = 'job inventory';
            const confirmed = await rootJobActivity({ hc, space: space.id, root, worktrees: currentWorktrees, platform, store, coordinator, proveCodexProcess });
            if (confirmed.invalid) return drainHold(confirmed);
            if (confirmed.held) return holdJob(confirmed.held);
            const confirmedHold = await drainHold(confirmed);
            if (confirmedHold !== undefined) return confirmedHold;
            if (!isDeepStrictEqual(current.local, confirmed.local)) throw new Error();
            stage = 'Herdr server list';
            if (!isDeepStrictEqual(holders, await posixHolders(hc))) throw new Error();
          }
          // One observation of the processes in `scope`: the report of the hold it finds, or undefined.
          /** @param {PosixScope} scope */
          const observeHolder = (scope) => {
            const holder = posixManualWorktreeHolder({ ...options, folders, scope, currentScope, enterStage: (next) => { stage = next; }, changedPaths,
              settling, timers, enrolledJobs: new Set(currentProjects.flatMap((activity) => [...activity.settling.keys()])) });
            if (holder?.reason) return holdJob({ address: holder.address, reason: holder.reason });
            if (holder) return platform === 'darwin' ? hold('a live worktree holder is running.') : holdTerminal(holder.address);
            return undefined;
          };
          const found = observeHolder(scope);
          if (found !== undefined) return found;
          recheckNative = async () => {
            // Herdr's listing is an asynchronous command, which the synchronous recheck inside the observation cannot await.
            stage = 'Codex job recheck';
            for (const { codex } of settling.values()) await codex?.recheckPlacement?.(hc);
            // A job's processes can change while its tab is looked up, so they are observed again after it.
            stage = 'process table';
            return observeHolder(currentScope());
          };
          if ([...settling.values()].some(({ codex }) => codex?.recheckPlacement)) {
            const foundAfterLookup = await recheckNative();
            if (foundAfterLookup !== undefined) return foundAfterLookup;
          }
        }
      } catch (error) {
        return terminalUnavailable(error);
      }

      // Native observation can outlast the early Git checks. Verify the branch closest to the write.
      const advance = () => {
        recheckMain?.();
        if (!recordedRefsMatch()) return hold('the recorded main refs no longer match.');
        if (status()) return hold('the root checkout is dirty.');
        if (!onMain()) return hold('the root is not attached to main.');
        try {
          git(['-c', 'core.hooksPath=', '-c', 'gc.auto=0', 'merge', '--ff-only', '--no-overwrite-ignore', fetchedOid]);
        } catch {
          const names = (...args) => read(...args).split('\n').filter(Boolean).join(', ');
          const tip = read('rev-parse', '--verify', main);
          const failure = (staged, changed) => `Root update unavailable: the fast-forward to ${fetchedOid} failed; main is at ${tip}; `
            + `staged: ${staged}; changed: ${changed}; nothing was reset or restored.`;
          // Each list gets half the room the report leaves, so a long staged list cannot cut off the changed one.
          const room = Math.floor((REPORT_LIMIT - failure('', '').length) / 2);
          return report(1, failure(cutList(names('diff', '--cached', '--name-only'), room), cutList(names('diff', '--name-only'), room)));
        }
        if (!onMain() || read('rev-parse', '--verify', main) !== fetchedOid || status()) {
          throw new Error('the root tip or clean status could not be verified after the fast-forward');
        }
        return report(0, `Root advanced from ${localOid} to ${fetchedOid}.`);
      };
      // Every write takes this order: the workers, the native recheck after any read of them, then with nothing asynchronous
      // after it the check of the delivery locks where they are held, the lane hold where one applies, the Git checks and the
      // fast-forward.
      /** @param {typeof drain.laneHold} [laneHold] @param {() => void} [checkLocks] */
      const write = async (laneHold, checkLocks) => {
        const { read: workersRead, code: workerCode } = await workerHold();
        if (workerCode !== undefined) return workerCode;
        if (recheckAuthority) await recheckAuthority();
        if (workersRead || recheckAuthority) {
          try {
            const found = await recheckNative?.();
            if (found !== undefined) return found;
          } catch (error) {
            return terminalUnavailable(error);
          }
        }
        checkLocks?.();
        const lane = laneHold?.();
        return lane ? hold(lane.reason) : advance();
      };
      if (!drain.localChanges().length) return await write();
      // Only Linux, macOS and Windows keep a locked delivery lane, as withDeliveryReceiptForUpdate reads it; elsewhere the drain's
      // lane hold is read again, with no lane created or locked.
      if (platform !== 'linux' && platform !== 'darwin' && platform !== 'win32') return await write(drain.laneHold);
      // A contract change waits out any delivery: under the lane's locks no reservation, watcher or receipt can appear
      // between the drain checks and the write. Nothing is archived, settled or deleted here.
      return await withDeliveryLaneLocked(drain.lane().context, (checkLocks) => write(drain.laneHold, checkLocks));
    });
  } catch (error) {
    return report(1, `Root update unavailable: ${reasonOf(error)}`);
  }
}

// Tab `tabName` with id `tabId` as `herdr-app ls` shows it now, with every listed tab, or a throw unless it shows that tab
// once, in the project's space `space`.
/** @param {{ root: string, herdrApp: HerdrCommand, space: string, tabId: string, tabName: string, platform?: string }} options */
async function listOwnTab({ root, herdrApp, space, tabId, tabName, platform = process.platform }) {
  const spaces = await listSpaces(herdrApp);
  const [here] = localProjectSpaces(spaces, root, platform);
  const tabs = spaces.flatMap(({ tabs }) => tabs);
  const ownTab = here?.tabs.find(({ id, name }) => id === tabId && name === tabName);
  if (here?.id !== space || !ownTab || tabs.filter(({ id }) => id === tabId).length !== 1) {
    throw new Error(`herdr-app ls does not uniquely show ${tabName} as ${tabId} in space ${space}`);
  }
  return { ownTab, tabs };
}

// Tab `tabName` of space `space`, found among `tabs` or opened holding only a Help pane, which `helpPane` names when it was
// opened; a throw names why it could not be opened.
/** @param {{ root: string, herdrApp: HerdrCommand, space: string, tabs: { id: string, name: string }[], tabName: string, platform?: string }} options */
async function openHelpTab({ root, herdrApp, space, tabs, tabName, platform = process.platform }) {
  const tab = tabs.find(({ name: open }) => open === tabName);
  if (tab) return { tab, helpPane: undefined };
  // Herdr opens a shell by default. The bundled Help mod occupies a pane without starting a terminal.
  const opened = await herdrApp(['do', 'tab.new', '--space', space, '--name', tabName, '--folder', root, '--focus', 'false', '--mod', 'help']);
  if (opened.code !== 0) throw new Error(opened.stderr.trim() || `exit ${opened.code}`);
  const created = JSON.parse(opened.stdout);
  if (created?.space !== space || typeof created.tab !== 'string' || !created.tab
    || tabs.some(({ id }) => id === created.tab) || typeof created.pane !== 'string' || !created.pane) {
    throw new Error('herdr-app tab.new returned no distinct job tab and Help pane in the project space');
  }
  return { tab: (await listOwnTab({ root, herdrApp, space, tabId: created.tab, tabName, platform })).ownTab, helpPane: /** @type {string} */ (created.pane) };
}

// The local terminal address `hc run --json` reply `launched` names, distinct from `parent`, or throws `refusal`.
/** @param {{ stdout: string }} launched @param {string | undefined} parent @param {string} refusal @returns {string} */
function launchedAddress(launched, parent, refusal) {
  const address = JSON.parse(launched.stdout)?.address;
  if (typeof address !== 'string' || !LOCAL_HERDR_TERMINAL.test(address) || address === parent) throw new Error(refusal);
  return address;
}

// Closes Help pane `helpPane` once the app shows terminal `address`, which `hc run` started in tab `tab`; a throw names why
// the pane was kept.
/** @param {{ root: string, herdrApp: HerdrCommand, space: string, tab: string, tabName: string, helpPane: string, address: string, platform?: string }} options */
async function closeAdoptedHelpPane({ root, herdrApp, space, tab, tabName, helpPane, address, platform = process.platform }) {
  // Close the Help pane only after the app has adopted the terminal in this tab.
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (attempt > 0) await delay(100);
    const { ownTab, tabs } = await listOwnTab({ root, herdrApp, space, tabId: tab, tabName, platform });
    if (!Array.isArray(ownTab.terminals)) throw new Error(`herdr-app ls returned no terminal list for ${tabName}`);
    if (tabs.some(({ terminals }) => Array.isArray(terminals) && terminals.some((entry) => entry?.pane === helpPane))) {
      throw new Error(`herdr-app ls shows Help pane ${helpPane} as a terminal`);
    }
    if (ownTab.terminals.some((entry) => entry?.terminal === address && typeof entry.pane === 'string' && entry.pane)) {
      const closed = await herdrApp(['do', 'pane.close', JSON.stringify({ pane: helpPane })]);
      if (closed.code !== 0) throw new Error(`herdr-app pane.close failed: ${closed.stderr.trim() || `exit ${closed.code}`}`);
      return;
    }
  }
  throw new Error(`herdr-app ls did not show ${address} in ${tabName}`);
}

// The machine the lead file `lead` places `project` on, which is this one where it names none.
const placementOf = (project, lead) => (project && lead?.placement.get(project.name)) ?? 'local';

// The launch journal of card `card` of repository `repositoryId`: the key names no worker, so a changed placement still meets it.
const launchJournalPath = (stateFolder, repositoryId, card) => join(stateFolder, `launch-${createHash('sha256').update(repositoryId).digest('hex')}-${card}.json`);

// The launch journals standing in `stateFolder`, each as its `path` and the `card` its name gives, as text. None is read.
function standingLaunches(stateFolder) {
  let names;
  try {
    names = readdirSync(stateFolder);
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return [];
    throw error;
  }
  return names.flatMap((name) => {
    const card = /^launch-[0-9a-f]{64}-([0-9]+)\.json$/.exec(name)?.[1];
    return card === undefined ? [] : [{ path: join(stateFolder, name), card }];
  });
}

// The launch journal at `path`: undefined where there is none, and { unreadable: true } where it is not a private, whole
// version 1 journal.
function readLaunchJournal(path) {
  try {
    const journal = readManagedRecordSnapshot(path).value;
    if (journal?.version === 1 && ['project', 'worker', 'workerHome', 'name'].every((field) => nonempty(journal[field]))
      && isRecord(journal.labels) && Array.isArray(journal.argv) && journal.argv.every((word) => typeof word === 'string')
      && journal.startedAt !== undefined) return journal;
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return undefined;
  }
  return { unreadable: true };
}

// The line that refuses card `card` because `journal`, at `path`, holds it; `found` says why a readable one still does.
const journalHeld = (card, journal, path, found) => `Card ${card} not started: an earlier launch ${journal.unreadable ? 'is unresolved: its journal cannot be read' : `on worker ${journal.worker} is unresolved: ${found}`}. Nothing was started. The journal is ${path}.`;

// Whether a journal at `path` holds card `card` inside the cap lock, printed where one does: another start can have written it
// after this start's first read.
function journalStands({ path, card, print }) {
  const journal = readLaunchJournal(path);
  if (journal) print(journalHeld(card, journal, path, 'another start wrote it while this one waited'));
  return journal !== undefined;
}

// Deletes the settled launch journal at `path` and returns whether it is gone. It never throws, because a failure must not hide
// what the start found out about the job.
function deleteLaunchJournal(path) {
  try {
    unlinkSync(path);
    return true;
  } catch (error) {
    return /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT';
  }
}

const journalLeft = (card, path) => `The journal ${path} could not be deleted and still holds card ${card}.`;

// Settles the launch journal of card `card` of the home's project `entry` before anything else of its start: undefined where
// none stands, else the start's exit code. Only the read under the cap lock decides, because another start may have been
// launching at the first one. Where the project is still placed as the journal says, a start that is not `automatic` clears it
// once its job is proven, which starts nothing and exits 0. A journal that still stands holds the card.
/** @param {{ path: string, card: number, entry: { name: string, repositoryId: string }, automatic: boolean, fleet?: () => import('./settings-state.mjs').Fleet, workerReads: WorkerReads, capLock: <T>(work: () => Promise<T>) => Promise<T>, print: (line: string) => void }} options */
async function settleLaunchJournal({ path, card, entry, automatic, fleet, workerReads, capLock, print }) {
  if (!readLaunchJournal(path)) return undefined;
  /** @returns {Promise<{ address?: string, found?: string }>} */
  const settle = async (journal) => {
    let lead;
    try {
      lead = fleet?.();
    } catch {
      return { found: 'the lead file cannot be read' };
    }
    if (lead?.placement.get(entry.name) !== journal.worker || lead?.homes.get(journal.worker) !== journal.workerHome) return { found: 'the project is no longer placed there' };
    if (automatic) return { found: 'an automatic round does not settle it' };
    return await provenJob(journal, { hc: workerReads.hc, repositoryId: entry.repositoryId, card });
  };
  let locked = false;
  try {
    return await capLock(async () => {
      locked = true;
      const journal = readLaunchJournal(path);
      if (!journal) {
        print(`Card ${card} not started: the earlier launch was settled while the start waited; start the card again.`);
        return 1;
      }
      const { address, found } = journal.unreadable ? {} : await settle(journal);
      if (address) {
        const deleted = deleteLaunchJournal(path);
        print(`Card ${card} is already running at ${address} from an earlier launch; ${deleted ? 'its journal is cleared and ' : ''}nothing was started.`);
        if (!deleted) print(journalLeft(card, path));
        return 0;
      }
      print(journalHeld(card, journal, path, found));
      return 1;
    });
  } catch (error) {
    if (locked) throw error;
    print(`Card ${card} not started: an earlier launch is unresolved, and the launch lock is not free, so another start may hold it: ${oneLine(reasonOf(error))}. Nothing was started. The journal is ${path}.`);
    return 1;
  }
}

// Makes the names `folder` holds durable.
function flushFolderToDisk(folder) {
  const descriptor = openSync(folder, constants.O_RDONLY | constants.O_DIRECTORY);
  try {
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
}

// Writes the launch journal `journal` at `path`, private and durable, or throws. Each folder above the state folder is flushed up
// to the account's home folder, which predates Fabraik, or to the filesystem root where the state folder lies outside it: other
// code makes those folders without flushing them.
function writeLaunchJournal(path, journal, flushFolder) {
  const account = longRealpath(homedir());
  let folder = longRealpath(dirname(path));
  do {
    folder = dirname(folder);
    flushFolder(folder);
  } while (folder !== account && folder !== dirname(folder));
  publishCleanupRecord(path, Buffer.from(`${JSON.stringify(journal)}\n`, 'utf8'), () => {});
}

// What a proof found where the list of a card's records is incomplete, a read ran out of time or the complete list is empty.
const INCOMPLETE_LIST = 'an incomplete job list';
const NO_ANSWER = 'no answer in time';
const NO_RECORD = 'no job record';

// The job records, live and finished, that any machine holds of card `card` of repository `repositoryId`, or of every card or
// repository where that one is not given, as `records`, each `{ address, live, name, cwd }`, or as `found` why there is no complete
// list; with `worker`, a list is complete only while that machine is connected. A state other than `live` or `finished` makes the list incomplete. `hc` must be limited to WORKER_READ_MS
// or less: Herdr drops a machine that takes over 3 s to answer from the list, yet still shows it connected, so our side must give
// up first. A worker that drops and reconnects within that limit can still leave a complete-looking list without its records, so
// a placed start takes an empty list as permission only once workerOwnList names no job it has not read. A local start, an
// automatic round's inventory and the adoption of a standing journal accept that limit.
/** @param {HerdrCommand} hc @param {{ repositoryId?: string, card?: number, worker?: string }} key
 * @returns {Promise<{ records: { address: string, live: boolean, name: unknown, cwd: unknown }[], found?: undefined } | { records?: undefined, found: string }>} */
async function cardRecords(hc, { repositoryId, card, worker }) {
  try {
    const { terminals, machines, hiddenFinished } = await jobTerminalListing(hc, ['fabraik.role=job',
      ...(repositoryId === undefined ? [] : [`fabraik.repository=${repositoryId}`]), ...(card === undefined ? [] : [`fabraik.card=${card}`])], true);
    if (hiddenFinished !== 0 || new Set(terminals.map(({ address }) => address)).size !== terminals.length
      || terminals.some(({ state }) => state !== 'live' && state !== 'finished')) return { found: INCOMPLETE_LIST };
    if (worker !== undefined) {
      const rows = machines.filter((row) => row?.name === worker);
      if (rows.length !== 1 || rows[0].state !== 'connected') return { found: INCOMPLETE_LIST };
    }
    return { records: terminals.map(({ address, state, name, cwd }) => ({ address, live: state === 'live', name, cwd })) };
  } catch (error) {
    return { found: isHerdrTimeout(error) ? NO_ANSWER : INCOMPLETE_LIST };
  }
}

// An `hc` for cardRecords whose `hc ls` runs on `machine` itself, so the reply is that worker's own list. Its own addresses are bare;
// it also lists its peers' terminals under the peer's name, which belong to no job of this worker and are dropped.
// `hc` must be limited as for cardRecords. The two flags go before the labels.
/** @param {HerdrCommand} hc @param {string} machine @returns {HerdrCommand} */
const workerOwnList = (hc, machine) => async ([list, ...words]) => {
  const flags = ['--all', '--json'];
  const { code, stdout } = await hc(workerCommand(machine, ['hc', list, ...flags, ...words.filter((word) => !flags.includes(word))], { timeout: WORKER_READ_MS / 1000 }));
  const reply = JSON.parse(workerOutput({ status: code, stdout }, 'hc').stdout);
  const terminals = reply.terminals.filter(({ address }) => typeof address !== 'string' || [undefined, '', machine].includes(remoteMachine(address)));
  return { code: 0, stdout: JSON.stringify({ ...reply, terminals }), stderr: '' };
};

// What the job records `records` show a card already has, or undefined where there is none.
function describeRecords(records) {
  if (records.length === 0) return undefined;
  const [{ address, live }] = records;
  return records.length > 1 ? `${records.length} job records` : `${address}, which ${live ? 'is live' : 'has finished'}`;
}

// The same of the records a worker holds.
const foundOnWorker = (records) => describeRecords(records.filter(({ address }) => remoteMachine(address) !== undefined));

// Proves the one live job that `journal` launched: its `address`, or in fixed words what was `found` instead. `hc` gives a command
// limited to the milliseconds it is told. The parent is not compared, because an earlier Coordinator may have launched the job.
/** @param {any} journal any because it is a journal readLaunchJournal checked. @param {{ hc: (ms: number) => HerdrCommand, repositoryId: string, card: number }} options
 * @returns {Promise<{ address: string, found?: undefined } | { address?: undefined, found: string }>} */
async function provenJob(journal, { hc, repositoryId, card }) {
  const { records, found } = await cardRecords(hc(WORKER_READ_MS), { repositoryId, card, worker: journal.worker });
  if (!records) return { found };
  if (records.length === 0) return { found: NO_RECORD };
  const [row] = records;
  if (records.length > 1 || !row.live) return { found: /** @type {string} */ (describeRecords(records)) };
  const { address } = row;
  const unmatched = `${address}, which does not match this launch`;
  if (remoteMachine(address) !== journal.worker) return { found: unmatched };
  const notRunning = `${address}, which shows no running Claude job`;
  try {
    const refusal = await readRecord(hc(PLACED_READ_MS), address, 'prove the launched job', (record) => {
      if (record.state === 'finished') return `${address}, which has finished`;
      if (record.labels['fabraik.stopped'] !== undefined) return `${address}, which is stopped`;
      if (workerProgram(record) !== 'claude') return notRunning;
      const matches = record.address === address && record.state === 'live'
        && [row, record].every(({ name, cwd }) => name === journal.name && cwd === journal.workerHome)
        && Object.entries(journal.labels).every(([label, value]) => !label.startsWith('fabraik.') || record.labels[label] === value)
        && isDeepStrictEqual(record.argv, journal.argv);
      return matches ? undefined : unmatched;
    });
    return refusal ? { found: refusal } : { address };
  } catch (error) {
    return { found: isHerdrTimeout(error) ? NO_ANSWER : notRunning };
  }
}

const alreadyHeld = (card, found) => `Card ${card} not started: it already has ${found}; nothing was started.`;

// Prints why card `card` is not a startable Ready card of `board` and returns the start's exit code, or returns undefined where
// it is one. A read that fails for a reason other than GitHub's quota throws.
/** @param {{ card: number, gate: ReturnType<typeof trackerGate>, print: (line: string) => void, board: import('./board.mjs').BoardIdentity | undefined, kinds: import('./board.mjs').CardKinds }} options */
function startableRefusal({ card, gate, print, board, kinds }) {
  let cards;
  try {
    cards = startableCards(gate.gh, print, board, kinds);
  } catch (error) {
    const ended = gate.ended(print);
    if (ended === undefined) throw error;
    return ended;
  }
  const ended = gate.ended(print);
  if (ended !== undefined) return ended;
  if (!cards) return 1;
  if (!cards.candidates.some(({ number }) => number === card)) {
    print(`Card ${card} is not a startable Ready card.`);
    return 1;
  }
  return undefined;
}

const runStartOf = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

// The limits of a placed start's Herdr calls: a read, a call that creates something, and the whole confirmation of its launch.
const PLACED_READ_MS = 5_000;
const PLACED_CREATE_MS = 30_000;
const CONFIRMATION_MS = 15_000;
const CONFIRMATION_PAUSE_MS = 500;

// The kinds of error by which `hc run` says that it started nothing.
const REFUSED_LAUNCHES = new Set(['invalid_params', 'invalid_template', 'config', 'name_taken', 'not_found', 'machine_unknown', 'unknown_method', 'needs_update']);

// The kind of REFUSED_LAUNCHES that `hc run`'s reply gives, or undefined, which leaves the outcome unknown.
/** @param {{ code: number, stderr: string }} reply @returns {string | undefined} */
function refusedLaunch({ code, stderr }) {
  if (code === 0) return undefined;
  try {
    const kind = JSON.parse(stderr)?.error?.kind;
    return REFUSED_LAUNCHES.has(kind) ? kind : undefined;
  } catch {
    return undefined;
  }
}

// `run`, limited to `ms`, with no reply's stderr, whatever its exit code: a placed start or a placed project's round prints no text
// Herdr or a worker supplied.
/** @param {string} tool @param {(ms: number) => HerdrCommand} run @param {number} ms @returns {HerdrCommand} */
const quietHerdr = (tool, run, ms) => async (args) => {
  let reply;
  try {
    reply = await run(ms)(args);
  } catch (error) {
    throw isHerdrTimeout(error) ? error : new Error(`${tool} ${args[0]} did not complete`);
  }
  return { ...reply, stderr: '' };
};

// What placed starts use beside WorkerReads: `herdrApp` limited to the milliseconds it is told, `exec` for one finished `hc exec`,
// `prepare` for prepareWorker's one line and exit code for a card, `pause`, and `gh`, the runner of every tracker read, bound to github.com.
/** @typedef {{ herdrApp: (ms: number) => HerdrCommand, exec: FinishedHerdrCommand, prepare: (print: (line: string) => void, card: number) => number, pause: (ms: number) => Promise<unknown>, gh: (args: string[]) => string }} WorkerAdapter */

// Prepares the worker once for `subject`: `homeMain`, the commit its Home is at, where it is ready for `commit`, else `refusal`, the code it
// refuses with, which is `unreadable-reply` for any reply but the one expected line.
/** @param {WorkerAdapter['prepare']} prepare @param {{ machine: string, project: string, card: number }} subject @param {string} commit
 *  @returns {{ refusal: string, homeMain?: undefined } | { refusal?: undefined, homeMain: string }} */
function preparationRefusal(prepare, subject, commit) {
  /** @type {string[]} */
  const lines = [];
  prepare((line) => lines.push(line), subject.card);
  const unreadable = { refusal: 'unreadable-reply' };
  if (lines.length !== 1) return unreadable;
  let reply;
  try {
    reply = JSON.parse(lines[0]);
  } catch {
    return unreadable;
  }
  const { machine, ...job } = { ...subject, runtime: 'claude' };
  if (Object.entries(job).some(([field, value]) => reply?.[field] !== value)) return unreadable;
  // A refusal can come before the worker is known, so it need not name one.
  if (reply.ready === false && typeof reply.code === 'string') return { refusal: reply.code };
  const { homeMain } = reply;
  return reply.ready === true && reply.machine === machine && reply.commit === commit && typeof homeMain === 'string' && FULL_COMMIT.test(homeMain)
    ? { homeMain } : unreadable;
}

// The bare space and tab ids of tab `tabName` on `machine`: `tab` of `space` where they are given, else opened, with the space
// where there is none. Throws where Herdr does not show them opened there. The ids are bare because a label that holds a
// prefixed one opens a phantom space.
/** @param {{ herdrApp: HerdrCommand, machine: string, space?: { id: string }, tab?: { id: string }, name: string, folder: string, tabName: string }} options */
async function openWorkerTab({ herdrApp, machine, space, tab, name, folder, tabName }) {
  const bare = (id) => {
    if (typeof id !== 'string' || !id.startsWith(`${machine}/`) || id.length === machine.length + 1) throw new Error(`herdr-app gave no id of ${machine}`);
    return id.slice(machine.length + 1);
  };
  if (space && tab) return { space: bare(space.id), tab: bare(tab.id) };
  const opened = await herdrApp(space
    ? ['do', 'tab.new', '--space', space.id, '--name', tabName, '--folder', folder, '--focus', 'false', '--mod', 'help']
    : ['do', 'space.new', '--name', name, '--folder', folder, '--tab', tabName, '--machine', machine, '--focus', 'false']);
  if (opened.code !== 0) throw new Error(`exit ${opened.code}`);
  const created = JSON.parse(opened.stdout);
  if (space && created.space !== space.id) throw new Error('herdr-app opened the tab in another space');
  return { space: bare(created.space), tab: bare(created.tab) };
}

// Repeats provenJob for at most CONFIRMATION_MS after a launch. A reply received at or after that deadline does not count.
// After a launch Herdr `refused`, a complete empty list ends it once the worker's own list, read within the same deadline, is
// complete and empty too; until then the result is an incomplete list. Returns the last result that counted.
/** @param {any} journal any because it is the journal of the launch. @param {{ workerReads: WorkerReads, pause: WorkerAdapter['pause'], refused: boolean, repositoryId: string, card: number }} options */
async function confirmLaunch(journal, { workerReads: { hc, clock }, pause, refused, repositoryId, card }) {
  const deadline = clock() + CONFIRMATION_MS;
  // Whole milliseconds, because a limit of 0 means none to herdrCommand.
  const left = () => Math.floor(deadline - clock());
  const limited = (ms) => async (args) => {
    const rest = left();
    if (rest < 1) throw new Error('the confirmation ran out of time');
    return hc(Math.min(ms, rest))(args);
  };
  /** @type {Awaited<ReturnType<typeof provenJob>>} */
  let last = { found: NO_ANSWER };
  while (left() >= 1) {
    const proof = await provenJob(journal, { hc: limited, repositoryId, card });
    if (proof.address && clock() < deadline) return proof;
    if (left() < 1) break;
    last = proof;
    if (refused && proof.found === NO_RECORD) {
      last = { found: INCOMPLETE_LIST };
      const { records } = await cardRecords(workerOwnList(limited(WORKER_READ_MS), journal.worker), { repositoryId, card });
      if (left() < 1) break;
      if (records?.length === 0) return proof;
    }
    await pause(Math.min(CONFIRMATION_PAUSE_MS, left()));
  }
  return last;
}

// Whether a fresh start is Codex before the Coordinator's own runtime is known: the request or named model says so, or
// neither is given and the setting does.
const freshStartIsCodex = ({ runtimeOverride, jobChoice, defaultJobRuntime }) => runtimeOverride === 'codex' || jobChoice?.runtime === 'codex'
  || (!runtimeOverride && !jobChoice && defaultJobRuntime === 'codex');

// Starts card `card` of the home's project `entry` fresh, as one Claude Code job on `machine`, the worker the lead file places it on,
// whose Home is `workerHome`. It returns the start's exit code after printing the line that says why; a throw is a refusal the
// caller prints. Outside the cap lock it proves the reviewed list entry, the repository's name and ID on GitHub, the card, the owed
// drains, the worker's preparation, its Claude Code and its GitHub login. Under the lock it proves what another start or a person may
// have changed since, that the combined job list holds no record of the card and that the worker's own list names no job but those
// just read, then opens the job's tab, writes the launch journal and runs `hc run --on` once. The cap counts the worker's running jobs
// and each standing launch journal of any project that names this worker or cannot be believed, since its job may be running. An
// `automatic` start also refuses beside a live job that is or may be the project's and, before the journal, rechecks its round and
// the placement and then, last, refuses where the worker's cap or any worker's Home is no longer what the count read. Only a proven
// live job, or a refusal by Herdr that left no record in either list, clears the journal; the command's own reply never proves a
// start. A journal that cannot be deleted is named in a line after the outcome. Every Herdr call is limited.
async function startPlacedJob({ machine, workerHome, workers, entry, stateFolder, journalPath, lockedLead, automatic, settings, root, coordinatorRoot, repository, card, login, runtimeOverride, jobChoice,
  parent, newSessionId, now, workerReads, worker, flushFolder, capLock, git, homeGit, print, deliveryState, platform, proveCodexProcess, readBoard, cardKinds }) {
  const refuse = (cause) => {
    print(`Card ${card} not started: ${cause}`);
    return 1;
  };
  if (platform === 'win32') return refuse('a job on a worker cannot be started from Windows.');
  if (freshStartIsCodex({ runtimeOverride, jobChoice, defaultJobRuntime: settings.defaultJobRuntime })) {
    return refuse(runtimeOverride || jobChoice ? 'a job on a worker runs Claude Code only.'
      : 'defaultJobRuntime is codex, and a job on a worker runs Claude Code only; start it with --runtime claude.');
  }
  if (!settings.installed.includes('claude')) return refuse('the job runtime claude is not installed on fetched main');
  if (!login) return refuse('a job on a worker needs --login.');
  if (!workerHome) return refuse(`worker ${machine} has no home in lead.json; set workers.${machine}.home.`);

  const { repositoryId } = entry;
  const notReady = (cause) => refuse(`worker ${machine} is not ready for project ${entry.name}: ${cause}.`);
  const hc = quietHerdr('hc', workerReads.hc, PLACED_READ_MS);
  const herdrApp = quietHerdr('herdr-app', worker.herdrApp, PLACED_READ_MS);

  // The worker prepares and claims from the reviewed list, so an uncommitted change here would send the job elsewhere.
  const commit = selectWorkflowVersion({ cwd: coordinatorRoot });
  const reviewed = committedCoordinatedProjects(homeGit, commit, coordinatorRoot).find(({ name }) => name === entry.name);
  if (!reviewed || !isDeepStrictEqual(projectIdentity(reviewed), projectIdentity(entry))) {
    return refuse(`the home's project list holds an unreviewed change to project ${entry.name}; commit it through review or undo it, then start the card again.`);
  }
  const { space, code } = await projectSpace({ root, herdrApp, print, platform, inventoryFailure: `Card ${card} not started: the Herdr spaces could not be read.` });
  if (code !== undefined) return code;
  if (!space) {
    print(`No Herdr space has folder ${root}; open the coordinator first.`);
    return 1;
  }

  const gate = trackerGate(worker.gh);
  try {
    const live = originRepository({ git: () => `https://github.com/${entry.repository}.git`, exec: gate.gh });
    if (!sameGitHubName(live.nameWithOwner, entry.repository) || live.id !== repositoryId) {
      return refuse(`GitHub gives ${entry.repository} another name or ID than the home's project list holds.`);
    }
    const board = readBoard?.(gate.gh);
    if (jobSources({ worktrees: registeredWorktrees(root, git), git, gh: gate.gh, repository }).has(card)) {
      return refuse('it already has a branch, a worktree or a draft pull request, and a job on a worker is only started fresh.');
    }
    const { kinds, unread } = (cardKinds ?? configuredCardKinds)(CONFIGURED_KINDS, board);
    if (unread !== undefined) return refuse(oneLine(unread));
    const refusal = startableRefusal({ card, gate, print, board, kinds });
    if (refusal !== undefined) return refusal;
    const detail = /** @type {NonNullable<ReturnType<ReturnType<typeof fetchCardDetails>['get']>>} */ (fetchCardDetails(gate.gh, [card], undefined, board).get(card));
    // That read turns a quota refusal into an unavailable card.
    const ended = gate.ended(print);
    if (ended !== undefined) return ended;
    if (detail.unavailable !== undefined || detail.commentsUnavailable !== null) return refuse('its owner comments could not be read.');
    if (detail.comments.some((comment) => comment.trimStart().startsWith('Needs owner:'))) return refuse('it carries a Needs owner: comment.');
  } catch (error) {
    return gate.ended(print) ?? refuse(oneLine(reasonOf(error)));
  }
  const pause = await freshStartPause({ card, root, coordinatorRoot, git, homeGit, entry, verified: undefined, workers, workerReads, rawGh: worker.gh, deliveryState, hc, herdrApp, platform, proveCodexProcess });
  if (pause) {
    print(pause);
    return 1;
  }

  const { refusal: unprepared, homeMain } = preparationRefusal(worker.prepare, { machine, project: entry.name, card }, commit);
  if (unprepared !== undefined) return refuse(`worker ${machine} could not prepare the job: ${unprepared}.`);
  const read = workerReader(worker.exec, machine);
  try {
    checkWorkerTool(read, 'claude');
  } catch {
    return notReady('claude --version gave no version there');
  }
  const workerLogin = readGitHubLogin((args) => read(['/usr/bin/env', 'PATH=/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin', 'GH_PAGER=cat', 'gh', ...args, '--hostname', 'github.com']).stdout);
  if (workerLogin === null) return notReady('its signed-in GitHub account could not be read');
  if (!sameGitHubName(workerLogin, login)) return notReady('it is signed in to another GitHub account than --login names');

  return await capLock(async () => {
    lockedLead();
    if (journalStands({ path: journalPath, card, print })) return 1;
    if (selectWorkflowVersion({ cwd: coordinatorRoot }) !== commit) return refuse('the home moved to another version while the start waited; start the card again.');
    // Counts the worker's places, then reads the lead file, so the cap and Homes are never older than the count.
    const { jobs, unknown } = /** @type {WorkerState} */ ((await workerJobs([machine], workerReads)).get(machine));
    if (unknown !== undefined) return refuse(`worker ${machine} is unknown: ${unknown}; starts for projects placed on it wait.`);
    const lead = lockedLead();
    const taken = jobs.filter((job) => job.takesPlace).map(({ name }) => name);
    for (const { path, card: launched } of standingLaunches(stateFolder)) {
      const journal = readLaunchJournal(path);
      if (!journal) continue;
      // Its worker counts only where its labels give its own file name, compared as they are, since a label of another type proves
      // nothing, and the lead file enrols that worker with the journal's own Home.
      const believed = !journal.unreadable && journal.labels['fabraik.card'] === launched && nonempty(journal.labels['fabraik.repository'])
        && launchJournalPath(stateFolder, journal.labels['fabraik.repository'], launched) === path
        && lead.homes.get(journal.worker) === journal.workerHome;
      if (!believed || journal.worker === machine) taken.push(`${launched} (launch unresolved)`);
    }
    const limit = lead.workers.get(machine);
    if (limit !== 'off' && taken.length >= limit) {
      return refuse(`${taken.length} of ${limit} running places on worker ${machine} are taken (cards ${cutList(taken.join(', '), 100)}).`);
    }
    const { records } = await cardRecords(workerReads.hc(WORKER_READ_MS), { repositoryId, card, worker: machine });
    const incomplete = 'the job list for the card is incomplete; start the card again.';
    if (!records) return refuse(incomplete);
    const recorded = describeRecords(records);
    if (recorded) {
      print(alreadyHeld(card, recorded));
      return 1;
    }
    const { records: ownRecords } = await cardRecords(workerOwnList(workerReads.hc(WORKER_READ_MS), machine), {});
    if (!ownRecords || ownRecords.some(({ address }) => !jobs.some((job) => job.address === `${machine}/${address}`))
      || jobs.some(({ name, repository: of }) => name === String(card) && of === repositoryId)) return refuse(incomplete);
    if (automatic && jobs.some(({ live, repository: of }) => live && of === repositoryId)) return refuse(`project ${entry.name} already has a live job on worker ${machine}.`);
    if (automatic && jobs.some(({ live, repository: of }) => live && of === undefined)) return refuse(`a live job on worker ${machine} names no repository, so it may be a job of project ${entry.name}.`);

    const folder = `${workerHome}/projects/${entry.name}`;
    let spaces;
    let unread = "the Coordinator of the project's own space could not be read";
    try {
      if ((await coordinatorTerminals({ root, herdrApp, hc, platform })).terminals.some(({ running }) => running)) {
        return refuse(`${root} is coordinated from the home, but its own space ${space.id} still runs a Coordinator; close it first.`);
      }
      unread = `terminal ${parent} could not be shown to be the sole running Coordinator of the home`;
      await soleCoordinator({ root, coordinatorRoot, herdrApp, hc, space: space.id, parent, platform, freshClaudeStart: true });
      unread = "the card's job records on this machine could not be read";
      // A standalone Coordinator's job names no repository, so the list above misses it.
      const own = describeRecords(await jobRecords({ hc, space: space.id, card }));
      if (own) {
        print(alreadyHeld(card, own));
        return 1;
      }
      unread = `the Coordinator tabs on worker ${machine} could not be read`;
      spaces = await listSpaces(herdrApp);
      for (const coordinatorSpace of spaces.filter((entry) => entry.machine === machine && [workerHome, folder].includes(entry.folder))) {
        // Read as macOS, which inspects no process of this machine.
        const { terminals } = await coordinatorTabTerminals({ spaces, coordinatorSpace, hc, platform: 'darwin' });
        if (terminals.some(({ running }) => running)) return refuse(`project ${entry.name} already has a Coordinator on worker ${machine}; close it first.`);
      }
    } catch {
      return refuse(`${unread}.`);
    }

    // A space of this machine may have the text of the worker's folder.
    const here = spaces.filter((entry) => entry.machine === machine && entry.folder === folder);
    if (here.length > 1) return notReady(`${here.length} Herdr spaces there have its folder; close all but one`);
    const tabName = `job ${card}`;
    const tabs = here[0]?.tabs.filter((tab) => tab.name === tabName) ?? [];
    if (tabs.length > 1) return notReady(`${tabs.length} tabs there are named ${tabName}; close all but one`);
    let place;
    try {
      place = await openWorkerTab({ herdrApp: quietHerdr('herdr-app', worker.herdrApp, PLACED_CREATE_MS), machine, space: here[0], tab: tabs[0], name: entry.name, folder, tabName });
    } catch {
      return notReady(`tab ${tabName} could not be opened there`);
    }

    const name = jobTerminalName(root, `-job-${card}`);
    const session = newSessionId();
    const runStart = runStartOf(now());
    const { model, effort } = jobChoice ?? claudeSessionOf(settings);
    const labels = { 'herdr.space': place.space, 'herdr.tab': place.tab, 'fabraik.role': 'job', 'fabraik.space': space.id, 'fabraik.card': String(card), 'fabraik.session': session,
      'fabraik.workflow': commit, 'fabraik.model': model, 'fabraik.effort': effort, 'fabraik.repository': repositoryId, 'fabraik.runstart': runStart };
    const argv = placedJobArgv(workerHome, entry.name, labels, login, homeMain);
    const journal = { version: 1, project: entry.name, worker: machine, workerHome, name, labels, argv, startedAt: runStart };
    if (automatic) {
      await automatic.recheck({ hc, herdrApp });
      // The places are not counted again: another read of the worker could miss a job and would outlast the recheck's proof of the
      // registration. So the cap and Homes the count used must still hold.
      const after = lockedLead();
      if (after.workers.get(machine) !== lead.workers.get(machine) || !isDeepStrictEqual(after.homes, lead.homes)) {
        return refuse(`the running limit of worker ${machine} or a worker's Home changed while the start waited; start the card again.`);
      }
    }
    try {
      writeLaunchJournal(journalPath, journal, flushFolder);
    } catch {
      return refuse('the launch journal could not be written; nothing was started.');
    }
    let refused;
    try {
      // Without --outlive-parent the job would end with the Coordinator.
      refused = refusedLaunch(await workerReads.hc(PLACED_CREATE_MS)(['run', '--on', machine, '--bg', '--outlive-parent', '--name', name, '--cwd', workerHome,
        ...Object.entries(labels).flatMap(([label, value]) => ['--label', `${label}=${value}`]), '--json', '--', ...argv]));
    } catch {
      // The job may have started all the same, so only the confirmation decides.
    }
    const { address, found } = await confirmLaunch(journal, { workerReads, pause: worker.pause, refused: refused !== undefined, repositoryId, card });
    if (address) {
      automatic?.placed(address);
      const deleted = deleteLaunchJournal(journalPath);
      print(`Card ${card}'s job session ${name} is running in tab ${tabName} on worker ${machine} at ${address}, requesting model ${model} at effort ${effort}.`);
      if (!deleted) print(journalLeft(card, journalPath));
      return 0;
    }
    if (refused && found === NO_RECORD) {
      const deleted = deleteLaunchJournal(journalPath);
      refuse(`Herdr refused the launch on worker ${machine} (${refused}); nothing was started.`);
      if (!deleted) print(journalLeft(card, journalPath));
      return 1;
    }
    print(`Card ${card}'s start on worker ${machine} has an unknown outcome: ${found}. A job may be running. The journal ${journalPath} holds the card.`);
    return 1;
  });
}

// Starts card `card`'s job as a kept session running the resume skill, an hc child of terminal `parent`, the coordinator's,
// in tab `job <card>` of the project's space, opened when it is not. The session starts under the run mark `now()`, the
// binding to this one card and the coordinated-job mark FABRAIK_COORDINATED_JOB=1; its model and effort are `jobChoice` when the owner names one for a fresh job of either runtime, else what `claudeSessionOf` makes of fetched main's `coordinator` setting for Claude and Codex's own settings for Codex; a Claude job's `fabraik.model` and `fabraik.effort` labels always record them, a Codex job's only when a choice was named. A `jobChoice` whose model runs on the other runtime is refused (exit 1) before anything starts, and a continued job ignores it. It is not observed: it is reported as starting.
// Refused, exit 1, before any GitHub read where `parent` is missing, that setting cannot be read (the cause is printed) or a live terminal of the card is
// running a program for it. Before any tab, a card with a job branch, worktree or draft pull request (see listUnfinished) starts
// only on the verdict `continue` or `stopped`, `hostname` naming this machine, and is refused, naming its verdict, on any other or where a
// read fails; a card with none needs a startable Ready card or a verified same-parent Codex stale claim. Under `capLock`, with a
// whole-number cap, it counts running places, this machine's live job terminals running that are not blocked on the owner, and refuses at
// that many of them, first freeing, one at a time until fewer remain, the place of each home job whose merge is verified in its
// current run (see mergedJob) and naming each whose merge could not be verified; a cap of `off` skips the count. The cap is the one `fleet` gives, or `cap()` for a caller without `fleet`. It verifies the parent is the project's sole running Coordinator on an installed
// runtime and rereads recorded jobs and registered worktree holders before choosing the runtime. A new job uses the
// requested runtime, else its named model's runtime, else what `jobRuntimeUnder` gives for fetched main's `defaultJobRuntime` and the live Coordinator's runtime. Existing jobs keep their runtime. A conflicting request refuses
// before any mutation. Launching Codex requires a preflight and binding reader. An unreadable reply, record, cap or
// lock refuses, naming its cause. Exit 0 started the session.
// On `stopped` it continues that live terminal under the same cap check: in one `hc label` call it removes the `fabraik.stopped`
// label and records the continuation as `fabraik.continued`, then sends `Carry on with card #N.` with no force; a failed label or
// send prints its cause and exits 1, no label put back.
// A Codex job not proven to be unpinned first passes the hook preflight and its binding, process and version checks,
// has that version's store copy repaired, and is told of any drift in the same message.
// After a restart, Claude resumes the recorded session and removes the old records after the replacement's labels match.
// Codex resumes the bound native thread on its recorded workflow version, or on local main where it recorded none, observes
// its replacement's own binding outside the cap lock, and reacquires it to recheck eligibility and both records before
// removing the predecessor. Failed Codex proof leaves both records available.
// A home coordinating the project at `root` from `coordinatorRoot` reads and moves the board `readBoard` names, verifies `parent`
// in its own space and opens tabs in the project's. The job takes its coordinator setting and installed runtimes from the
// home's fetched main, through `homeGit`, and before any Herdr call it refuses, exit 1, unless the home's list holds an entry
// for the clone at `root` that launchableEntry admits. Under `capLock`, before any label, send or run, it refuses, exit 1,
// while the project's own space runs a Coordinator, and off Linux refuses any Codex job, fresh, recorded or stopped, whose
// binding needs a Coordinator in the project's space. A fresh start pauses, exit 1, while its root's follow-main owes a drain, and a
// project's also while the home's does, read through `homeGit` bound to `coordinatorRoot`. A home's job is bound to the
// GitHub id of the project's origin: it refuses, exit 1, an origin that is not the github.com repository `repository`
// names or whose id is not the entry's repositoryId, a recorded session whose fabraik.repository label is not that id and a workflow version without project-bound
// publication, and launches the job with PRE_APPROVED_RUN_REPO=<id> and the label fabraik.repository=<id>. The home owns
// that job's workflow version: it is pinned in the home's store and launched at the home's root with homeJobPrompt. A fresh
// Codex job there checks the home's hooks first, and refuses, exit 1, unless the home is checked out at that version with no
// tracked file changed.
// `fleet` reads the machine's lead file. A home's project it places on a worker never starts here: startPlacedJob starts it on
// that worker, reading through `workerReads` and `worker`. The first read picks that route and the one read inside
// the lock gives the placement, caps and workers used, so a placement that changed in between refuses. A launch journal under
// `stateFolder` holds a home's card on either route, before any other check (see settleLaunchJournal); a placed start writes it
// through `flushFolder`. A project that runs here
// also refuses a card a worker's record holds; the list that looks for one runs only where the lead file names workers. It
// otherwise reads the workers only where a contract or list drain is owed, which a job record there that depends on the root
// pauses.
/** @param {TrackerTools & { automatic?: { recheck: (limited?: { hc: HerdrCommand, herdrApp: HerdrCommand }) => Promise<void>, reserve: () => Promise<void>, confirm: (address: string, args: string[]) => Promise<void>, placed: (address: string) => void }, root: string, coordinatorRoot?: string, repository?: string, homeGit?: (args: string[]) => string, deliveryState?: Omit<DeliveryState, 'platform'>, card: number, login?: string, runtimeOverride?: 'claude' | 'codex', jobChoice?: { model: string, effort: string, runtime: 'claude' | 'codex' }, herdrApp: HerdrCommand, hc: HerdrCommand, parent: string | undefined, hostname: string, transcript: (session: string) => 'file' | 'link' | undefined, newSessionId: () => string, now: () => number, cap?: () => number | 'off', fleet?: () => ReturnType<typeof import('./settings-state.mjs').readLead>, workerReads?: WorkerReads, worker?: WorkerAdapter, stateFolder?: string, flushFolder?: (folder: string) => void, capLock: <T>(work: () => Promise<T>) => Promise<T>, git: (args: string[]) => string, platform?: NodeJS.Platform, node?: string, checkCodexHooks?: (options: { root: string }) => CodexHookPreflight | Promise<CodexHookPreflight>, readCodexBinding?: (options: { root: string, address: string, wait: boolean }) => CodexBinding | null | Promise<CodexBinding | null>, readCodexClaimHistory?: (options: { root: string, threadId: string }, preflight: CodexHookPreflight) => unknown | Promise<unknown>, proveCodexProcess?: (proof: { native: unknown, codexHome: string, thread: string }) => () => void }} options */
export async function startJob({ automatic, root, coordinatorRoot = root, repository, card, login, runtimeOverride, jobChoice, herdrApp, hc, parent, hostname, transcript, newSessionId, now, cap, fleet, workerReads = { hc: () => hc, clock: () => performance.now() }, worker, stateFolder = leadStateFolder(), flushFolder = flushFolderToDisk, capLock, git, print, deliveryState,
  homeGit = (args) => execFileSync('git', args, { cwd: coordinatorRoot, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' }),
  platform = process.platform, node = process.execPath, checkCodexHooks, readCodexBinding: observeCodexBinding, readCodexClaimHistory, proveCodexProcess, readBoard, cardKinds, ...tracker }) {
  if (!parent) {
    print(`Card ${card} not started: HC_TERMINAL_ID names no coordinator terminal.`);
    return 1;
  }
  let settings;
  let entry;
  let machine = 'local';
  /** @type {ReturnType<NonNullable<typeof fleet>> | undefined} */
  let placedLead;
  /** @type {string | undefined} */
  let journalPath;
  try {
    settings = coordinatorSetting(coordinatorRoot === root ? git : homeGit);
    if (coordinatorRoot !== root) {
      entry = launchableEntryAt(coordinatorRoot, root, settings.installed);
      journalPath = launchJournalPath(stateFolder, entry.repositoryId, card);
      const held = await settleLaunchJournal({ path: journalPath, card, entry, automatic: automatic !== undefined, fleet, workerReads, capLock, print });
      if (held !== undefined) return held;
      if (fleet) {
        placedLead = fleet();
        machine = placementOf(entry, placedLead);
      }
    }
  } catch (error) {
    print(`Card ${card} not started: ${/** @type {Error} */ (error).message}`);
    return 1;
  }
  // The first act of either route inside the cap lock.
  const lockedLead = () => {
    // A caller without `fleet` gives `cap`.
    const lead = fleet?.() ?? { cap: /** @type {() => number | 'off'} */ (cap)(), workers: new Map(), homes: new Map(), placement: new Map() };
    if (placementOf(entry, lead) !== machine || (machine !== 'local' && lead.homes.get(machine) !== placedLead?.homes.get(machine))) throw new Error(`the placement of project ${entry?.name} changed while the start waited; start the card again.`);
    return lead;
  };
  if (machine !== 'local') {
    try {
      return await startPlacedJob({ machine, workerHome: placedLead?.homes.get(machine), workers: placedLead?.workers, entry, stateFolder, journalPath, lockedLead, automatic, settings, root, coordinatorRoot,
        repository, card, login, runtimeOverride, jobChoice, parent, newSessionId, now, workerReads, worker, flushFolder, capLock, git, homeGit, print, deliveryState, platform, proveCodexProcess, readBoard, cardKinds });
    } catch (error) {
      print(`Card ${card} not started: ${/** @type {Error} */ (error).message}`);
      return 1;
    }
  }
  const { space, code } = await projectSpace({ root, herdrApp, print, platform });
  if (code !== undefined) return code;
  if (!space) {
    print(`No Herdr space has folder ${root}; open the coordinator first.`);
    return 1;
  }
  const name = jobTerminalName(root, `-job-${card}`);
  let earlierRecords;
  try {
    earlierRecords = await jobRecords({ hc, space: space.id, card });
  } catch (error) {
    print(`Card ${card} not started: ${/** @type {Error} */ (error).message}`);
    return 1;
  }
  const running = earlierRecords.find((record) => record.running && !stoppedKind(record));
  if (running) {
    print(`Card ${card} not started: terminal ${running.address} is still running a program for it; hc read ${running.address} shows it.`);
    return 1;
  }
  const gate = trackerGate(tracker.rawGh);
  /** @type {import('./board.mjs').BoardIdentity | undefined} */
  let board;
  let unfinished;
  let earlierWorktree;
  const stoppedWindowsLaunchers = runtimeOverride !== undefined && platform === 'win32';
  try {
    board = readBoard?.(gate.gh);
    const worktrees = registeredWorktrees(root, git);
    earlierWorktree = worktrees.get(card);
    [unfinished] = await unfinishedJobs({ root, git, gate, board, hc, space: space.id, hostname, only: card, worktrees, repository, stoppedWindowsLaunchers });
  } catch (error) {
    const ended = gate.ended(print);
    if (ended !== undefined) return ended;
    print(`Card ${card} not started: ${oneLine(/** @type {Error} */ (error).message)}`);
    return 1;
  }
  if (automatic && (unfinished || earlierRecords.length)) {
    print(`Card ${card} not started: a job already exists, automatic reconciliation cannot resume or repair it.`);
    return 1;
  }
  const prebranchCodex = !unfinished && earlierRecords.some(isCodexJobRecord);
  // A fresh start and a stopped Codex job's pre-branch claim repair judge the board's epics, so a coordinated project's
  // unreadable card kinds stop them; resuming an unfinished job never judges epics and is unaffected.
  /** @type {import('./board.mjs').CardKinds | undefined} */
  let kinds;
  if (!unfinished) {
    const verdict = (cardKinds ?? configuredCardKinds)(CONFIGURED_KINDS, board);
    if (verdict.unread !== undefined) {
      print(`Card ${card} not started: ${oneLine(verdict.unread)}`);
      return 1;
    }
    kinds = verdict.kinds;
    if (!prebranchCodex) {
      const refusal = startableRefusal({ card, gate, print, board, kinds: verdict.kinds });
      if (refusal !== undefined) return refusal;
    }
  } else if (unfinished.verdict !== 'continue' && unfinished.verdict !== 'stopped') {
    print(`Card ${card} is not started: ${unfinished.verdict}: ${unfinished.detail}.`);
    return 1;
  }
  const stopped = unfinished?.verdict === 'stopped' ? unfinished : undefined;
  // The count and the launch share the cap lock, so two starts cannot both take the last place, and a product Coordinator
  // opened while the start waits for the lock still refuses it.
  try {
    const result = await capLock(async () => {
      const { cap: limit, workers } = lockedLead();
      // The path is set only for a home's project.
      if (journalPath && journalStands({ path: journalPath, card, print })) return 1;
      if (entry && workers.size > 0) {
        const { records } = await cardRecords(workerReads.hc(WORKER_READ_MS), { repositoryId: entry.repositoryId, card });
        if (!records) {
          print(`Card ${card} not started: the job list for the card is incomplete; start the card again.`);
          return 1;
        }
        const found = foundOnWorker(records);
        if (found) {
          print(alreadyHeld(card, found));
          return 1;
        }
      }
      if (coordinatorRoot !== root && (await coordinatorTerminals({ root, herdrApp, hc, platform })).terminals.some(({ running }) => running)) {
        print(`Card ${card} not started: ${root} is coordinated from the home, but its own space ${space.id} still runs a Coordinator; close it first.`);
        return 1;
      }
      if (limit !== 'off') {
        if (!Number.isInteger(limit) || limit < 1) throw new Error(`the cap must be a whole number of at least 1 or "off", not ${JSON.stringify(limit)}`);
        const taken = await placesTaken(hc, now, proveCodexProcess);
        const unverified = [];
        for (const job of [...taken]) {
          if (taken.length < limit) break;
          const merge = mergedJob(job.record, { root, coordinatorRoot, git, gh: gate.gh, platform });
          if (merge.merged) taken.splice(taken.indexOf(job), 1);
          else if (merge.unverified) unverified.push(`Card ${job.name} keeps its place: its merge could not be verified: ${merge.unverified}.`);
        }
        if (taken.length >= limit) {
          const ended = gate.ended(print);
          if (ended !== undefined) return ended;
          print(`Card ${card} not started: ${taken.length} of ${limit} running places are taken (cards ${taken.map(({ name }) => name).join(', ')}); a job waiting on the owner takes none.`);
          unverified.forEach((line) => print(line));
          return 1;
        }
      }
      const fresh = !unfinished && earlierRecords.length === 0;
      const codexByDefault = !runtimeOverride && !jobChoice && settings.defaultJobRuntime === 'codex';
      const { currentSpace, coordinator, runtime } = await soleCoordinator({ root, coordinatorRoot, herdrApp, hc, space: space.id, parent, platform,
        freshClaudeStart: fresh && !freshStartIsCodex({ runtimeOverride, jobChoice, defaultJobRuntime: settings.defaultJobRuntime }),
        claudeStartRemedy: fresh && codexByDefault && settings.installed.includes('claude')
          ? 'defaultJobRuntime is codex, and on macOS this Coordinator starts Claude Code jobs only; start it with --runtime claude.' : undefined });
      if (coordinatorRoot === root && !coordinatorRuntimesOf(settings, settings.installed).includes(runtime)) {
        throw new Error(`the Coordinator runtime ${runtime} is not installed on fetched main`);
      }

      const worktree = registeredWorktrees(root, git).get(card);
      const holders = await runningTerminals({ hc, space: space.id, worktrees: new Map([[card, worktree]]), stoppedWindowsLaunchers });
      const holder = holders.get(card);
      const records = await jobRecords({ hc, space: space.id, card });
      const runningJob = records.find((record) => record.running && !stoppedKind(record));
      const activeAddress = holder && !holder.stopped ? holder.address : runningJob?.address;
      if (activeAddress) {
        print(`Card ${card} not started: terminal ${activeAddress} is still running a program for it.`);
        return 1;
      }
      // A worker's record under this space's label would otherwise be continued or resumed as a job of this machine.
      const onWorker = entry && foundOnWorker(records);
      if (onWorker) {
        print(alreadyHeld(card, onWorker));
        return 1;
      }
      if (worktree !== earlierWorktree) throw new Error('the registered worktree changed since the card was read');
      const old = records.map(({ address }) => address);
      if (earlierRecords.length !== old.length || earlierRecords.some(({ address }) => !old.includes(address))
        || holder?.address !== stopped?.address
        || (holder && stopped?.detail !== `${holder.stopped}, terminal ${holder.address}`)) {
        throw new Error('the job terminal records changed since the card was read');
      }
      const requireJobRuntime = (jobRuntime) => {
        if (runtimeOverride !== undefined && runtimeOverride !== jobRuntime) {
          throw new Error(`the recorded job runtime is ${jobRuntime}; using ${runtimeOverride} would switch an existing job's runtime`);
        }
        if (!settings.installed.includes(jobRuntime)) throw new Error(`the job runtime ${jobRuntime} is not installed on fetched main`);
      };
      const recordedRuntime = prebranchCodex || records.some(isCodexJobRecord)
        ? 'codex' : records.length > 0 ? 'claude' : undefined;
      if (coordinatorRoot !== root && platform !== 'linux' && (runtimeOverride === 'codex' || jobChoice?.runtime === 'codex'
        || (recordedRuntime ?? runtimeOverride ?? jobChoice?.runtime ?? jobRuntimeUnder(runtime, settings)) === 'codex')) {
        print(`Card ${card} not started: a Codex job in a project the home coordinates cannot bind to its coordinator; start it as a Claude Code job.`);
        return 1;
      }
      // A failed origin lookup or an origin off github.com throws, refused below as the card not started.
      let verified;
      let origin;
      let slug;
      if (coordinatorRoot !== root) {
        // The effective origin must name the enrolled github.com repository before any provider lookup, and the lookup must read that same origin.
        origin = readOrigin({ git });
        slug = deliveryOriginSlug(origin);
        const enrolled = repository?.toLowerCase();
        if (slug.toLowerCase() !== enrolled) {
          print(`Card ${card} not started: the origin of ${root} is ${slug}, not the enrolled ${repository}.`);
          return 1;
        }
        verified = originRepository({ git, exec: gate.gh, origin });
        if (!deliveryIdentity(verified)) {
          print(`Card ${card} not started: GitHub did not return a usable repository identity for the origin of ${root}.`);
          return 1;
        }
        if (verified.nameWithOwner.toLowerCase() !== enrolled) {
          print(`Card ${card} not started: the origin of ${root} is ${slug} on GitHub as ${verified.nameWithOwner}, not the enrolled ${repository}.`);
          return 1;
        }
        if (verified.id !== entry?.repositoryId) {
          print(`Card ${card} not started: GitHub gives the origin of ${root} the repository ID ${verified.id}, not the enrolled entry's ${entry?.repositoryId}.`);
          return 1;
        }
      }
      // A home's Codex job must be bound to this project and its verified repository.
      const homeProof = entry ? { projectRoot: root, repositoryId: /** @type {{ id: string }} */ (verified).id } : {};
      // A fresh start waits out an owed workflow drain; a recorded job resumes.
      if (!stopped && records.length === 0) {
        const pause = await freshStartPause({ card, root, coordinatorRoot, git, homeGit, entry, verified: verified && { id: verified.id, repo: verified.nameWithOwner, slug },
          workers, workerReads, rawGh: tracker.rawGh, deliveryState, hc, herdrApp, platform, proveCodexProcess });
        if (pause) {
          print(pause);
          return 1;
        }
        // The effective origin can still change after this check, so the bound publication hook and delivery verify the repository binding again before acting.
        if (verified) {
          let current;
          try {
            current = readOrigin({ git });
          } catch {
            print(`Card ${card} not started: the origin of ${root} could not be read after the workflow drain; nothing was started.`);
            return 1;
          }
          if (current !== origin) {
            print(`Card ${card} not started: the origin of ${root} changed while the workflow drain was read; nothing was started.`);
            return 1;
          }
        }
      }
      if (stopped) {
        // A stopped Codex job Herdr shows with no foreground is not continued in place, and no resume is promised: hc kill closes a Home job's tab.
        if (holder?.hidden) {
          print(`Card ${card}'s stopped Codex job ${stopped.address} was not continued in place: Herdr does not show its process; nothing was sent. hc kill ${stopped.address} stops it.`);
          return 1;
        }
        if (runtimeOverride !== undefined) {
          const address = stopped.address;
          const { record: native, job } = await readJob(hc, address);
          // No process proof runs here, so this recheck refuses a hidden Codex job too.
          if (job.activity === 'hidden') throw new Error(hiddenCause(address));
          const jobRuntime = native.state === 'live' && holder
            && stoppedKind(job) === holder.stopped && stoppedJobRuntime(native, root, platform, node);
          if (!jobRuntime) throw new Error(`the recorded job runtime at ${address} could not be verified`);
          requireJobRuntime(jobRuntime);
        }
        const stoppedBinding = verified && (await readRecord(hc, stopped.address, 'verify the stopped job repository binding', (record) => record))?.labels?.['fabraik.repository'];
        if (verified && stoppedBinding !== verified.id) {
          print(`Card ${card}'s stopped job ${stopped.address} was not continued: its record is bound to ${stoppedBinding ?? 'no repository'}, not ${repository} (${verified.id}); nothing was sent.`);
          return 1;
        }
        let driftNotice;
        /** @type {Promise<CodexBinding | null> | undefined} */
        let bindingRead;
        // Both users share one read, and its failure.
        const readBinding = () => (bindingRead ??= (async () => (observeCodexBinding ? observeCodexBinding({ root: coordinatorRoot, address: stopped.address, wait: false }) : null))());
        // Losing its launch and label does not make a Codex job unpinned: only a readable launch naming no workflow root, or
        // its own version 1 binding, proves that. A home's job is always pinned.
        const provenUnpinned = async () => {
          const native = records.find(({ address }) => address === stopped.address)?.native;
          if (entry || !native || recordWorkflow({ address: stopped.address, native, labels: native.labels }) !== null) return false;
          if (nativeCodexLaunch(native.argv)) return true;
          try {
            const binding = validateCodexBinding(await readBinding(), coordinatorRoot, stopped.address);
            return binding.version === 1 && bindingMatches(binding, native);
          } catch {
            return false;
          }
        };
        if (recordedRuntime === 'codex' && !await provenUnpinned()) {
          // A pinned Codex job carries on only where it was bound, live on its exact launch and re-verified process, at a
          // workflow version codexPinCause admits, whose store copy is intact before its stop label is cleared.
          const { codexHome } = await readyCodexHooks({ checkCodexHooks, observeCodexBinding, root: coordinatorRoot });
          const address = stopped.address;
          let cause;
          try {
            const native = await readRecord(hc, address, 'verify the stopped Codex job binding', (record) => record);
            const receipt = await readBinding();
            const { binding, reverify } = await boundCodexJob(native, receipt, { root: coordinatorRoot, card, space: space.id, address, herdrApp, hc, codexHome, ...homeProof, running: true, proveProcess: proveCodexProcess });
            cause = codexPinCause({ owner: coordinatorRoot, address, native, binding });
            if (!cause) {
              reverify();
              const commit = /** @type {string} */ (binding.workflow);
              ensureWorkflowSnapshot(coordinatorRoot, commit, join(workflowStore(coordinatorRoot), commit));
              driftNotice = workflowDriftNotice({ owner: coordinatorRoot, card, commit, runtime: 'codex', print });
            }
          } catch (error) {
            cause = /** @type {Error} */ (error).message;
          }
          if (cause) {
            print(`Card ${card}'s stopped job ${address} was not continued: ${cause}; nothing was sent. hc rm ${old.join(' and hc rm ')} lets start begin card ${card} afresh.`);
            return 1;
          }
        }
        // The labels go first and are not put back: a failed send leaves the job counted again, the safe side.
        const cleared = await hc(['label', stopped.address, 'fabraik.stopped=', `fabraik.continued=${now()}`]);
        const sent = cleared.code === 0 ? await hc(['send', stopped.address, `Carry on with card #${card}.${driftNotice ? ` ${driftNotice}` : ''}`]) : cleared;
        if (sent.code !== 0) {
          print(`Card ${card} not continued: hc ${cleared.code === 0 ? 'send' : 'label'} ${stopped.address} failed: ${sent.stderr.trim() || `exit ${sent.code}`}${sent.code === 9 ? ' (blocked)' : ''}.`);
          return 1;
        }
        print(`Card ${card}'s stopped job ${stopped.address} was told to carry on.`);
        if (jobChoice) print(KEPT_CHOICE_LINE(card));
        return 0;
      }
      const recorded = recordedRuntime === 'claude' ? recordedSession(records, transcript) : undefined;
      if (recorded?.cause) {
        print(`Card ${card}'s session ${recorded.session} could not be resumed: ${recorded.cause}; nothing was started. hc rm ${old.join(' and hc rm ')} lets start begin card ${card} as a new session.`);
        return 1;
      }
      if (verified && recorded && recorded.repository !== verified.id) {
        print(`Card ${card}'s session ${recorded.session} could not be resumed: its record is bound to ${recorded.repository ?? 'no repository'}, not ${repository} (${verified.id}); nothing was started. hc rm ${old.join(' and hc rm ')} lets start begin card ${card} afresh.`);
        return 1;
      }
      const jobRuntime = recordedRuntime ?? runtimeOverride ?? jobChoice?.runtime ?? jobRuntimeUnder(runtime, settings);
      requireJobRuntime(jobRuntime);
      if (jobChoice && recordedRuntime === undefined && jobChoice.runtime !== jobRuntime) {
        throw new Error(`the model ${jobChoice.model} runs only a ${RUNTIME_NAMES[jobChoice.runtime]} job, not this ${RUNTIME_NAMES[jobRuntime]} job`);
      }
      const verifyPrebranchStart = async (step) => {
        const liveParent = await coordinatorTerminals({ root, coordinatorRoot, herdrApp, hc, platform });
        const live = liveParent.terminals.filter(({ running }) => running);
        if (liveParent.space?.id !== space.id || live.length !== 1 || !isDeepStrictEqual(live[0], coordinator)) {
          throw new Error(`the sole native Coordinator changed before ${step}`);
        }
        const other = await runningTerminals({ hc, space: space.id, worktrees: new Map([[card, undefined]]) });
        if (other.has(card)) throw new Error(`a competing job holder appeared before ${step}`);
        const worktrees = registeredWorktrees(root, git);
        if (jobSources({ worktrees, git, gh: gate.gh, repository }).has(card)) throw new Error(`a job source appeared before ${step}`);
      };
      let codexPreflight;
      let predecessor;
      let prebranchReady;
      let pin;
      let adopted;
      let dispatchesHooks;
      const owner = coordinatorRoot;
      if (jobRuntime === 'codex') {
        // An enrolled project's Codex job runs at the home's root, so the hooks it loads and its binding are the home's.
        const hooks = await readyCodexHooks({ checkCodexHooks, observeCodexBinding, root: owner });
        codexPreflight = hooks;
        const observe = /** @type {NonNullable<typeof observeCodexBinding>} */ (observeCodexBinding);
        if (records.length > 0) {
          if (records.length !== 1 || (!prebranchCodex && unfinished?.verdict !== 'continue')) {
            throw new Error('Codex recovery requires an eligible job and one stopped predecessor');
          }
          const [{ address, native, live }] = records;
          if (prebranchCodex && live !== (native.state === 'live')) throw new Error('the stopped Codex job record has conflicting native states');
          const receipt = await observe({ root: owner, address, wait: false });
          const proof = { root: owner, card, space: space.id, address, herdrApp, hc, codexHome: hooks.codexHome, ...homeProof };
          const unpinned = (reason) => {
            print(`Card ${card}'s Codex job could not be resumed: ${reason}; nothing was started. hc rm ${old.join(' and hc rm ')} lets start begin card ${card} afresh.`);
            return 1;
          };
          let binding;
          let placed;
          try {
            ({ binding, space: placed } = await boundCodexJob(native, receipt, proof));
          } catch (error) {
            if (!entry) throw error;
            return unpinned(/** @type {Error} */ (error).message);
          }
          predecessor = { binding, argv: native.argv, live: native.state === 'live', choice: recordedCodexChoice(native.labels, native.argv, binding.threadId), tabs: placed?.tabs };
          if (binding.version === 2) {
            // The placement read alone decides the tab: a renamed bound tab or another job tab changes nothing.
            const bound = placed.tabs.find(({ id }) => id === binding.tabId);
            if (bound && bound.name !== `job ${card}`) return unpinned(`its bound tab ${binding.tabId} is named ${bound.name}, not job ${card}; rename it first`);
            const foreign = placed.tabs.find(({ id, name }) => name === `job ${card}` && id !== binding.tabId);
            if (foreign) return unpinned(`tab job ${card} is ${foreign.id}, not its bound tab ${binding.tabId}; close it first`);
          }
          // A pinned job resumes on the workflow version its binding and record carry, and a version 1 job whose record claims
          // none takes local main. Either is admitted, and its capabilities read, before its store copy is made and before the
          // stale claim repair writes the tracker.
          if (binding.version === 1) {
            const claim = recordWorkflow({ address, native, labels: native.labels });
            if (claim) return unpinned(`its binding names no workflow version, but ${claim.cause ?? `its record ${address} carries the workflow version ${claim.commit}`}`);
            adopted = selectWorkflowVersion({ cwd: owner });
          } else {
            const cause = codexPinCause({ owner, address, native, binding });
            if (cause) return unpinned(cause);
          }
          const commit = adopted ?? /** @type {string} */ (binding.workflow);
          dispatchesHooks = pinCapabilities({ cwd: owner, commit }).has(CODEX_HOOK_DISPATCH);
          pin = { commit, dir: join(workflowStore(owner), commit) };
          ensureWorkflowSnapshot(owner, commit, pin.dir);
          if (prebranchCodex) {
            const { gh } = gate;
            const before = readClaimState(gh, card, board, kinds);
            if (claimStateEligible(before, 'Ready', undefined, kinds)) {
              prebranchReady = before;
            } else {
              if (binding.parentAddress !== parent) throw new Error('the stopped Codex job belongs to a different Coordinator; the stale claim was kept');
              if (!readCodexClaimHistory) throw new Error('native Codex claim history is unavailable');
              verifiedClaim(before, binding, login, board, kinds);
              const items = await readCodexClaimHistory({ root: owner, threadId: binding.threadId }, codexPreflight);
              verifyClaimHistory(items, binding, before, login, entry?.name);
              await verifyPrebranchStart('stale claim repair');
              const latest = await jobRecords({ hc, space: space.id, card });
              if (!isDeepStrictEqual(latest, records)) throw new Error('the job records changed before stale claim repair');
              const confirmed = await observe({ root: owner, address, wait: false });
              if (!isDeepStrictEqual(confirmed, binding)) throw new Error('the Codex binding changed before stale claim repair');
              const current = readClaimState(gh, card, board, kinds);
              if (!isDeepStrictEqual(current, before)) throw new Error('the tracker card or claim changed before stale claim repair');
              prebranchReady = repairClaim(gh, card, login, before, print, board, kinds);
            }
          }
        }
      }
      // A job runs its workflow from the store's verified copy of one commit: a fresh start's local main, a resume's
      // recorded commit, or local main for the resume of a job that recorded none. A resumed Codex job's is chosen above. The
      // home owns an enrolled project's workflow version, and its checkout must be at the commit a fresh Codex job there takes.
      if (jobRuntime === 'claude' || !pin) {
        const store = workflowStore(owner);
        if (recorded?.workflow) {
          const { commit, mark } = recorded.workflow;
          const dir = join(store, commit);
          if (mark !== undefined && mark !== dir) {
            print(`Card ${card}'s session ${recorded.session} could not be resumed: its workflow root mark ${mark} is not ${dir}; nothing was started. hc rm ${old.join(' and hc rm ')} lets start begin card ${card} as a new session.`);
            return 1;
          }
          // Like a fresh start's, the recorded version must be on the reviewed main before any of it is written or run.
          let reviewed;
          try {
            reviewed = onReviewedMain({ cwd: owner, commit });
            if (reviewed) ensureWorkflowSnapshot(owner, commit, dir);
          } catch (error) {
            print(`Card ${card}'s session ${recorded.session} could not be resumed: its workflow version ${commit} cannot be read (${/** @type {Error} */ (error).message}); nothing was started. `
              + 'Owner route: confirm this repository and the job\'s original watch-state directory; on GitHub convert its pull request to draft, turn off auto-merge '
              + 'and remove its forwarding hook; wait for the old watch to end; from the root checkout, with XDG_STATE_HOME set so that directory is the state directory, '
              + `run node scripts/merge-watch.mjs <n>; confirm the original record file is absent before hc rm ${old.join(' and hc rm ')}.`);
            return 1;
          }
          if (!reviewed) {
            print(`Card ${card}'s session ${recorded.session} could not be resumed: its workflow version ${commit} is not on the reviewed origin/main; nothing was started. hc rm ${old.join(' and hc rm ')} lets start begin card ${card} as a new session.`);
            return 1;
          }
          pin = { commit, dir };
        } else {
          const commit = selectWorkflowVersion({ cwd: owner });
          if (entry && jobRuntime === 'codex' && !checkoutAtVersion({ cwd: owner, commit })) {
            print(`Card ${card} not started: the home ${owner} is not checked out at its workflow version ${commit} with no tracked file changed; nothing was started.`);
            return 1;
          }
          pin = { commit, dir: join(store, commit) };
          ensureWorkflowSnapshot(owner, commit, pin.dir);
        }
        if (verified && !pinCapabilities({ cwd: owner, commit: pin.commit }).has('project-bound-publish')) {
          print(`Card ${card} not started: its workflow version ${pin.commit} predates project-bound publication.`);
          return 1;
        }
      }
      const { commit: workflow, dir: workflowRoot } = /** @type {{ commit: string, dir: string }} */ (pin);
      const driftNotice = recorded || predecessor ? workflowDriftNotice({ owner, card, commit: workflow, runtime: jobRuntime, print }) : undefined;
      if (codexPreflight) dispatchesHooks ??= pinCapabilities({ cwd: owner, commit: workflow }).has(CODEX_HOOK_DISPATCH);
      await automatic?.recheck();
      const tabName = `job ${card}`;
      const failed = (reply) => reply.stderr.trim() || `exit ${reply.code}`;
      let tab;
      let helpPane;
      try {
        ({ tab, helpPane } = await openHelpTab({ root, herdrApp, space: space.id, tabs: predecessor?.tabs ?? currentSpace.tabs, tabName, platform }));
      } catch (error) {
        print(`Card ${card} not started: tab ${tabName} could not be opened: ${/** @type {Error} */ (error).message}`);
        return 1;
      }
      const runStart = predecessor?.binding.runStart ?? recorded?.runStart ?? runStartOf(now());
      const launch = async (runtimeLabels, argv) => {
        const args = ['run', '--bg', '--keep', '--parent', coordinator.address, '--outlive-parent', '--name', name, '--cwd', owner,
          '--label', `herdr.space=${space.id}`, '--label', `herdr.tab=${tab.id}`, '--label', 'fabraik.role=job', '--label', `fabraik.space=${space.id}`,
          '--label', `fabraik.card=${card}`, ...runtimeLabels.flatMap((label) => ['--label', label]), '--label', `fabraik.runstart=${runStart}`, '--json', '--', ...argv];
        if (automatic) {
          await automatic.recheck();
          await automatic.reserve();
        }
        const launched = await hc(args);
        if (automatic && launched.code === 0) await automatic.confirm(launchedAddress(launched, parent, 'unconfirmed job launch'), args);
        if (launched.code !== 0 || !helpPane) return launched;
        try {
          await closeAdoptedHelpPane({ root, herdrApp, space: space.id, tab: tab.id, tabName, helpPane,
            address: launchedAddress(launched, parent, 'hc run returned no distinct local job terminal'), platform });
        } catch (error) {
          print(`Card ${card}'s Help pane ${helpPane} was kept: ${/** @type {Error} */ (error).message}.`);
        }
        return launched;
      };
      const marks = jobLaunchMarks(card, runStart, workflowRoot, verified?.id);
      if (codexPreflight) {
        const { executable, codexHome, verifyExecutable } = codexPreflight;
        const thread = predecessor?.binding.threadId;
        const resumeText = resumePrompt(card, entry && { home: owner, name: entry.name });
        const prompt = thread ? resumeText : entry ? homeJobPrompt(card, entry.name) : jobPrompt(card);
        const deliveryGuidance = 'For delivery follow the Codex Herdr job route in .agents/skills/resume/references/herdr-job.md. Merge only with the pinned merge once the required checks pass; only the waits its merge route names wait for the owner.'
          + (dispatchesHooks
            ? ' Run every merge-watch command as node "$FABRAIK_WORKFLOW_ROOT/scripts/merge-watch.mjs", and the approval preflight as node "$FABRAIK_WORKFLOW_ROOT/scripts/owner-queue.mjs" prepare-approval.' : '');
        const choice = predecessor ? predecessor.choice : jobChoice;
        const argv = [...marks, `${CODEX_HOME_WORD}${codexHome}`, executable, ...CODEX_JOB_FLAGS, ...(thread ? ['resume', thread] : []),
          ...(choice ? ['-m', choice.model, '-c', `model_reasoning_effort=${choice.effort}`] : []),
          '--', `${bindFirst}${prompt} ${driftNotice ? `${driftNotice} ` : ''}${deliveryGuidance}`];
        if (predecessor?.live) {
          const address = predecessor.binding.terminalAddress;
          const native = await readRecord(hc, address, 'recheck the idle Codex predecessor', (record) => record);
          await boundCodexJob(native, predecessor.binding, { root: owner, card, space: space.id, address, herdrApp, hc, codexHome, ...homeProof, argv: predecessor.argv });
          if (native.state === 'live') {
            const killed = await hc(['kill', address]);
            if (killed.code !== 0) throw new Error(`hc kill ${address} failed: ${failed(killed)}`);
          }
        }
        if (prebranchReady) {
          await verifyPrebranchStart('Codex recovery launch');
          if (!isDeepStrictEqual(readClaimState(gate.gh, card, board, kinds), prebranchReady)) {
            throw new Error('the Ready tracker card or claim changed before Codex recovery launch');
          }
        }
        verifyExecutable();
        // Every Codex job carries its workflow version as a label, and a home's also its repository.
        const bound = [...(verified ? [`fabraik.repository=${verified.id}`] : []), `fabraik.workflow=${workflow}`];
        const launched = await launch(['fabraik.runtime=codex', `fabraik.codexhome=${codexHome}`, ...(choice ? [`fabraik.model=${choice.model}`, `fabraik.effort=${choice.effort}`] : []), ...bound], argv);
        if (launched.code !== 0) throw new Error(`hc run failed: ${failed(launched)}`);
        if (predecessor) {
          let address;
          try {
            address = JSON.parse(launched.stdout)?.address;
          } catch {
            // Keep the predecessor when the exact replacement is unknown.
          }
          if (typeof address !== 'string' || !LOCAL_HERDR_TERMINAL.test(address) || address === predecessor.binding.terminalAddress || address === parent) {
            throw new Error('hc run did not return a distinct local replacement address; the previous Codex record was kept');
          }
          return { predecessor, adopted, address, argv, prebranchReady, codexPreflight, launchTab: tab.id };
        }
        print(`Card ${card}'s Codex job session ${name} is starting in tab ${tabName}${choice ? `, requesting model ${choice.model} at effort ${choice.effort}` : ''}: hc get ${name} --json shows it.`);
        return 0;
      }
      const session = recorded ? recorded.session : newSessionId();
      const fallback = claudeSessionOf(settings);
      const { model, effort } = recorded ? { model: recorded.model ?? fallback.model, effort: recorded.effort ?? fallback.effort } : jobChoice ?? fallback;
      const labels = { 'fabraik.card': String(card), 'fabraik.session': session, 'fabraik.runstart': runStart, 'fabraik.workflow': workflow, 'fabraik.model': model, 'fabraik.effort': effort };
      // Windows has no /usr/bin/env: its tab runs the pinned version's launch-job command, which sets the same marks.
      const launcher = platform === 'win32' ? [node, win32.join(workflowRoot, 'scripts', 'coordinator.mjs'), 'launch-job'] : marks.slice(0, 1);
      const run = (claude) => launch([`fabraik.session=${session}`, `fabraik.workflow=${workflow}`, `fabraik.model=${model}`, `fabraik.effort=${effort}`,
        ...(verified ? [`fabraik.repository=${verified.id}`] : [])], [...launcher, ...marks.slice(1), `ANTHROPIC_MODEL=${model}`,
        `CLAUDE_CODE_EFFORT_LEVEL=${effort}`, 'claude', '--permission-mode', 'auto', ...claude]);
      if (!recorded) {
        const launched = await run(['--session-id', session, '--', entry ? homeJobPrompt(card, entry.name) : jobPrompt(card)]);
        if (launched.code !== 0) {
          print(`Card ${card} not started: hc run failed: ${failed(launched)}`);
          return 1;
        }
        print(`Card ${card}'s job session ${name} is starting in tab ${tabName} with session ${session}, requesting model ${model} at effort ${effort}, not yet confirmed: hc get ${name} --json shows it.`);
        return 0;
      }

      const unresumed = `Card ${card}'s session ${session} could not be resumed: `;
      const kept = `the old record ${old.join(', ')} is kept, so start ${card} tries again`;
      // hc kill is final for a kept terminal and keeps its record and labels, so the old record stays until the replacement is confirmed.
      for (const { address } of records.filter(({ live }) => live)) {
        const killed = await hc(['kill', address]);
        if (killed.code !== 0) {
          print(`${unresumed}hc kill ${address} failed: ${failed(killed)}; nothing was started, and ${kept}.`);
          return 1;
        }
      }
      const resumed = resumePrompt(card, entry && { home: coordinatorRoot, name: entry.name });
      const launched = await run(['--resume', session, '--', driftNotice ? `${resumed} ${driftNotice}` : resumed]);
      if (launched.code !== 0) {
        print(`${unresumed}hc run failed: ${failed(launched)}; ${kept}.`);
        return 1;
      }
      let replacement;
      try {
        replacement = JSON.parse(launched.stdout).address;
      } catch {
        // An unreadable reply leaves the replacement unknown, refused below.
      }
      if (typeof replacement !== 'string') {
        print(`${unresumed}hc run printed no address to confirm its replacement ${name} by; ${kept}, and hc ls --label fabraik.card=${card} --all --json shows what runs.`);
        return 1;
      }
      let mismatch;
      try {
        const carried = await readRecord(hc, replacement, 'show its labels', (record) => record.labels);
        const expected = verified ? { ...labels, 'fabraik.repository': verified.id } : labels;
        const confirmed = verified ? [...RESUMED_LABELS, 'fabraik.repository'] : RESUMED_LABELS;
        mismatch = confirmed.filter((label) => carried?.[label] !== expected[label]).map((label) => `${label} ${carried?.[label]}, not ${expected[label]}`).join('; ');
      } catch (error) {
        mismatch = /** @type {Error} */ (error).message;
      }
      if (mismatch) {
        const removal = await removeReplacement(hc, replacement);
        print(`${unresumed}its replacement ${replacement} carries ${mismatch}; ${removal ? `the replacement was not removed (${removal})` : 'the replacement was removed'}, and ${kept}.`);
        return 1;
      }
      if (recorded.model) {
        if (jobChoice) print(KEPT_CHOICE_LINE(card));
      } else {
        print(`Card ${card} started before its model and effort were recorded, so it resumes on ${model} at effort ${effort}${jobChoice ? '; a named choice applies only to a job that starts fresh.' : '.'}`);
      }
      // The replacement carries the label, so a pre-pin job now records local main.
      if (!recorded.workflow) print(`Card ${card}'s job had no recorded workflow version; its replacement records local main ${workflow} as its workflow version.`);
      const unremoved = [];
      for (const address of old) {
        const removed = await hc(['rm', address]);
        if (removed.code !== 0) unremoved.push(`hc rm ${address} failed: ${failed(removed)}`);
      }
      print(`Card ${card}'s job session ${name} is resuming session ${session} in tab ${tabName}, not yet confirmed: hc get ${replacement} --json shows it.`);
      if (unremoved.length === 0) return 0;
      print(`Its old record is not all removed: ${unremoved.join('; ')}.`);
      return 1;
    });
    if (typeof result === 'number') return result;

    const { predecessor, adopted, address, argv, prebranchReady, codexPreflight, launchTab } = result;
    const prior = predecessor.binding;
    const original = prior.terminalAddress;
    try {
      const observation = { root: coordinatorRoot, address };
      const receipt = await observeCodexBinding?.({ ...observation, wait: true })
        ?? await observeCodexBinding?.({ ...observation, wait: false });
      const { codexHome } = codexPreflight;
      const proof = { root: coordinatorRoot, card, space: space.id, address, herdrApp, hc, codexHome, parent, prior, adopted, launchTab, argv, replacement: true, choice: predecessor.choice, proveProcess: proveCodexProcess };
      const replacement = await readRecord(hc, address, 'read the Codex replacement', (record) => record);
      const { binding } = await boundCodexJob(replacement, receipt, proof);
      await capLock(async () => {
        const worktrees = registeredWorktrees(root, git);
        if (!prebranchReady && worktrees.get(card) !== earlierWorktree) throw new Error('the registered worktree changed during Codex recovery');
        const [current] = await unfinishedJobs({ root, git, gate, board, hc, space: space.id, hostname, only: card, worktrees, repository, except: address });
        if ((current && current.verdict !== 'continue') || (!prebranchReady && (!current || current.detail !== unfinished?.detail))) {
          throw new Error(`the eligible job sources or holders changed during Codex recovery${current ? ` (${current.detail})` : ''}`);
        }
        let reverify;
        const verifyCleanupRecords = async () => {
          if (prebranchReady) {
            const holders = await runningTerminals({ hc, space: space.id, except: address, worktrees: new Map([[card, worktrees.get(card)]]) });
            if (holders.has(card)) throw new Error('a competing job holder appeared during Codex recovery');
          }
          const records = await jobRecords({ hc, space: space.id, card });
          const old = records.find((record) => record.address === original);
          const next = records.find((record) => record.address === address);
          if (records.length !== 2 || old?.native.state !== 'finished' || old.live || !next?.live || stoppedKind(next)) {
            throw new Error('the Codex predecessor and replacement are no longer the only stopped and running records');
          }
          await boundCodexJob(old.native, prior, { root: coordinatorRoot, card, space: space.id, address: original, herdrApp, hc, codexHome, argv: predecessor.argv });
          ({ reverify } = await boundCodexJob(next.native, binding, proof));
        };
        // The replacement can finish claiming while Herdr reads are in flight.
        await verifyCleanupRecords();
        if (prebranchReady) {
          const claimState = readClaimState(gate.gh, card, board, kinds);
          if (isDeepStrictEqual(claimState, prebranchReady)) {
            if (current) throw new Error('a job source appeared without a verified replacement claim');
          } else {
            if (claimState.board.id !== prebranchReady.board.id || claimState.position <= prebranchReady.position || claimState.logins.length !== 1) {
              throw new Error('the Ready card changed without a new claim on the same board item');
            }
            verifiedClaim(claimState, binding, login, board, kinds);
            const { id, url } = claimState.claim;
            if (prebranchReady.comments.some((comment) => comment.id === id || comment.url === url)) {
              throw new Error('the replacement claim was already present before launch');
            }
            if (!readCodexClaimHistory) throw new Error('native Codex claim history is unavailable');
            const items = await readCodexClaimHistory({ root: coordinatorRoot, threadId: binding.threadId }, codexPreflight);
            verifyClaimHistory(items, binding, claimState, login, entry?.name);
            await verifyCleanupRecords();
            if (!isDeepStrictEqual(readClaimState(gate.gh, card, board, kinds), claimState)) {
              throw new Error('the tracker card or claim changed before Codex predecessor cleanup');
            }
          }
        }
        // The replacement's process is re-verified after the last tracker read, just before its predecessor is removed.
        reverify();
        const removed = await hc(['rm', original]);
        if (removed.code !== 0) throw new Error(`hc rm ${original} failed: ${removed.stderr.trim() || `exit ${removed.code}`}`);
      });
      if (jobChoice) {
        print(predecessor.choice
          ? KEPT_CHOICE_LINE(card)
          : `Card ${card}'s Codex job has no recorded model and effort, so Codex chooses them as it resumes; a named choice applies only to a job that starts fresh.`);
      }
      if (adopted) print(`Card ${card}'s Codex job had no recorded workflow version and now keeps ${adopted}.`);
      print(`Card ${card}'s Codex job resumed its bound thread ${prior.threadId} at ${address}.`);
      return 0;
    } catch (error) {
      const ended = gate.ended(print);
      if (ended !== undefined) return ended;
      print(`Card ${card}'s Codex replacement ${address} could not be confirmed: ${/** @type {Error} */ (error).message}; the previous record ${original} was kept.`);
      return 1;
    }
  } catch (error) {
    print(`Card ${card} not started: ${/** @type {Error} */ (error).message}`);
    return gate.ended(print) ?? 1;
  }
}

const DELIVERY_PR_FIELDS = 'number,url,state,isDraft,isCrossRepository,headRefName,headRefOid,baseRefName,autoMergeRequest,mergedAt,mergeCommit';
const DELIVERY_PROBE_MS = 5_000;
const DELIVERY_CLEANUP_MS = 50_000;
const DELIVERY_CONTENTION = 'Waiting for another delivery in this repository';
const DELIVERY_PENDING = 'Waiting for delivery readiness.';
const DELIVERY_CLEANUP = 'Waiting for the previous merge watch to finish cleaning up.';
const DELIVERY_LABEL = 'fabraik.delivery';
const DELIVERY_REPO = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;
const deliveryIdentity = ({ id, nameWithOwner }) => DELIVERY_REPO.test(nameWithOwner) && id.length <= 256;
const DELIVERY_HEAD = /^[a-f0-9]{40}$/;
const DELIVERY_DIGEST = /^[a-f0-9]{64}$/;
const positiveNumber = (value) => Number.isSafeInteger(value) && value > 0;
const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const entryAt = (path) => lstatSync(path, { throwIfNoEntry: false });
const beneath = (path, parent) => path === parent || path.startsWith(parent + sep);
const hasKeys = (value, keys) => isRecord(value) && Object.keys(value).sort().join(',') === keys;
const deliveryUid = () => /** @type {() => number} */ (process.getuid)();
const deliveryError = (reason) => new Error(reason.startsWith('Delivery stopped:') ? reason : `Delivery stopped: ${reason}`);
const reasonOf = (error) => error instanceof Error ? error.message : String(error);

// On Windows the delivery's nearest claude.exe ancestor is the job's Claude Code only when the job terminal's
// foreground started it.
function windowsJobClaude(table, pid, foregroundPid) {
  const seen = new Set();
  let current = pid;
  while (!seen.has(current)) {
    seen.add(current);
    const row = table.find((entry) => entry.pid === current);
    if (!row) return false;
    if (row.name?.toLowerCase() === 'claude.exe') return row.ppid === foregroundPid;
    current = row.ppid;
  }
  return false;
}

function sameDeliveryProcess({ pid, start }, readProcessStart) {
  try {
    return readProcessStart(pid) === start;
  } catch {
    return false;
  }
}

function verifyDeliveryOrigin({ git, gh, origin, slug, binding, bound }) {
  const verified = originRepository({ git, exec: gh, origin });
  const { id, nameWithOwner: repo } = verified;
  if (!deliveryIdentity(verified) || repo.toLowerCase() !== slug.toLowerCase()
    || (binding && binding.repositoryId !== id) || (bound !== undefined && bound !== id)) {
    throw deliveryError('GitHub could not verify the explicit origin repository.');
  }
  return verified;
}

// Capture the Herdr generation independently of whichever program currently has foreground focus.
// Herdr's seen and pinned labels are mutable display metadata.
function deliveryGeneration(terminal) {
  const { address, cwd, created_ms, parent, pid, labels } = terminal ?? {};
  const {
    [DELIVERY_LABEL]: delivery, 'herdr.seen': ignoredSeen, 'herdr.pinned': ignoredPinned, ...generationLabels
  } = labels ?? {};
  return { address, cwd, created_ms, parent, pid, labels: generationLabels, delivery };
}

function sameDeliveryRow(original, current) {
  return original.address === current.address && original.cwd === current.cwd && original.created_ms === current.created_ms
    && original.parent === current.parent && isDeepStrictEqual(original.labels, current.labels);
}

function labelState(value) {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

// On Windows, which has no owner ids or folder modes, the lane must lie inside the user profile, as the cap lock's folder must.
function checkedLaneDirectory(path, create, { accountHome, platform }) {
  if (!managedPath(path)) throw deliveryError('the delivery lane path must be physical and absolute.');
  if (!entryAt(path) && create) {
    try {
      mkdirSync(path, { mode: 0o700 });
    } catch (error) {
      const { code } = /** @type {NodeJS.ErrnoException} */ (error);
      if (code === 'ENOENT') throw deliveryError(`the delivery lane parent folder ${dirname(path)} does not exist.`);
      if (code !== 'EEXIST') throw error;
    }
  }
  if (!entryAt(path)) return false;
  if (!isCanonicalLeadFolder(path, platform)) throw deliveryError('the delivery lane directory must be owned and private.');
  if (platform === 'win32' && !insideWindowsProfile(accountHome, path)) throw deliveryError('the delivery lane directory must be inside the user profile on Windows.');
  return true;
}

function checkedStateDirectory(path, { accountHome, excluded, platform }) {
  const posix = platform !== 'win32';
  // macOS volumes are case-insensitive, so the excluded folders match in any spelling.
  const fold = (value) => (platform === 'darwin' ? value.toLowerCase() : value);
  const ancestorRefusal = 'the merge-watch state directory has an ancestor another account can change.';
  if (!managedPath(path) || excluded.some((folder) => (posix ? beneath(fold(path), fold(folder)) : insideFolder(path, folder)))) {
    throw deliveryError('the merge-watch state path is within a writable job or temporary directory.');
  }
  if (entryAt(path)) {
    if (!isCanonicalLeadFolder(path, platform)) throw deliveryError('the merge-watch state directory must be physical, owned and private.');
    // On macOS the folder's own access control list can let another account change the state records.
    if (process.platform === 'darwin' && aclGrantsOthers(execFileSync('/bin/ls', ['-lde', path], { encoding: 'utf8' }), userInfo().username, true)) throw deliveryError('the merge-watch state directory must be physical, owned and private.');
    if (platform === 'darwin' && changeableAncestor(path)) throw deliveryError(ancestorRefusal);
    if (!posix && !insideWindowsProfile(accountHome, path)) throw deliveryError('the merge-watch state directory must be inside the user profile on Windows.');
    return true;
  }
  if (!beneath(path, accountHome)) throw deliveryError('the missing merge-watch state directory has no verified account-state ancestor.');
  let existing = path;
  while (!entryAt(existing)) existing = dirname(existing);
  const ancestor = lstatSync(existing);
  // eslint-disable-next-line no-restricted-syntax -- plain realpath: trust, self-check that the existing ancestor is its own physical path
  if (!ancestor.isDirectory() || (posix && (ancestor.uid !== deliveryUid() || (ancestor.mode & 0o022) !== 0)) || realpathSync(existing) !== existing) {
    throw deliveryError('the merge-watch state ancestor must be physical and owned by this account.');
  }
  // On macOS the nearest existing ancestor's own access control list and its ancestors must also keep other accounts out.
  if (platform === 'darwin' && (changeableAncestor(existing) || (process.platform === 'darwin' && aclGrantsOthers(execFileSync('/bin/ls', ['-lde', existing], { encoding: 'utf8' }), userInfo().username, true)))) {
    throw deliveryError(ancestorRefusal);
  }
  return false;
}

function optionalDeliveryRecordSnapshot(path, platform) {
  try {
    return readManagedRecordSnapshot(path, { platform });
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return undefined;
    throw deliveryError('a delivery record is unreadable or is not an owned private file.');
  }
}

const optionalDeliveryRecord = (path, platform) => optionalDeliveryRecordSnapshot(path, platform)?.value;

function writeDeliveryRecord(path, value) {
  writeFileSync(path, JSON.stringify(value), { flag: 'wx', mode: 0o600 });
}

function validDeliveryProcess(value) {
  return hasKeys(value, 'pid,start') && positiveNumber(value.pid) && typeof value.start === 'string' && /^\d+$/.test(value.start);
}

function validDeliveryReceipt(receipt, { id, repo, slug, watchDigest }) {
  return hasKeys(receipt, 'base,branch,card,head,holder,pr,repo,repositoryId,watchDigest')
    && receipt.repositoryId === id && typeof receipt.repo === 'string' && DELIVERY_REPO.test(receipt.repo)
    && (repo === undefined ? receipt.repo.toLowerCase() === slug.toLowerCase() : receipt.repo === repo) && positiveNumber(receipt.card) && positiveNumber(receipt.pr)
    && receipt.branch === `job/${receipt.card}` && typeof receipt.base === 'string' && /^\S+$/.test(receipt.base)
    && typeof receipt.head === 'string' && DELIVERY_HEAD.test(receipt.head) && validDeliveryProcess(receipt.holder)
    && typeof receipt.watchDigest === 'string' && DELIVERY_DIGEST.test(receipt.watchDigest) && receipt.watchDigest === watchDigest;
}

function exactDeliveryPull(gh, repo, { pr, head, branch, base }) {
  const reply = JSON.parse(gh(['pr', 'view', '--repo', `github.com/${repo}`, String(pr), '--json', DELIVERY_PR_FIELDS]));
  const request = reply?.autoMergeRequest;
  const timestamp = (value) => typeof value === 'string' && Number.isFinite(Date.parse(value));
  const mergeOid = reply?.mergeCommit?.oid;
  if (!reply || reply.number !== pr || reply.url !== `https://github.com/${repo}/pull/${pr}`
    || reply.headRefName !== branch || reply.headRefOid !== head || !DELIVERY_HEAD.test(head) || reply.baseRefName !== base
    || reply.isCrossRepository !== false || typeof reply.isDraft !== 'boolean' || !['OPEN', 'MERGED', 'CLOSED'].includes(reply.state)
    || !(request === null || (timestamp(request?.enabledAt) && typeof request?.enabledBy?.login === 'string'
      && /^[A-Za-z0-9-]+$/.test(request.enabledBy.login) && ['MERGE', 'SQUASH', 'REBASE'].includes(request.mergeMethod)))
    || (reply.state === 'MERGED' && (!timestamp(reply.mergedAt) || typeof mergeOid !== 'string' || !DELIVERY_HEAD.test(mergeOid)))) {
    throw deliveryError('GitHub could not confirm the exact pull request on its checked head.');
  }
  return reply;
}

async function deliveryPause(sleep, ms, signal) {
  signal.throwIfAborted();
  await sleep(ms, undefined, { signal });
  signal.throwIfAborted();
}

// The cleanup a retained watcher record of `receipt` still needs. A pinned caller gets the repair-first order,
// with the owner route, for a commit that cannot be read, as a separate alternative naming the record's watch-state directory.
function retainedWatchCleanup(receipt, { pinned, watchStateDir }) {
  const target = `${receipt.repo}#${receipt.pr}`;
  const needed = `previous pull request ${target} still needs its merge-watch cleanup.`;
  if (!pinned) return `${needed} In the original job run \`node scripts/merge-watch.mjs ${receipt.pr}\` once its old watch has ended.`;
  return `${needed} Recover in this order: 1. resume its job, which repairs the snapshot of that job's workflow version; `
    + `2. while ${target} is still open, in that job run \`gh pr ready ${receipt.pr} --undo\`; `
    + `3. there run \`node "$FABRAIK_WORKFLOW_ROOT/scripts/merge-watch.mjs" ${receipt.pr}\` until no record is retained; `
    + '4. only then remove its records and start a new job. '
    + 'Only when that job\'s workflow version cannot be read, take the owner route instead: '
    + `1. confirm the repository ${receipt.repo} and the original watch-state directory ${watchStateDir}, which this record was read from; `
    + `2. on GitHub convert ${target} to draft, turn off its auto-merge and remove its forwarding hook; `
    + '3. wait for the old watch to end; '
    + `4. from the root checkout, with XDG_STATE_HOME=${dirname(watchStateDir)} so that directory is the state directory, run \`node scripts/merge-watch.mjs ${receipt.pr}\`; `
    + '5. confirm the original record file is absent before removing the predecessor.';
}

function checkedDeliveryWatch(receipt, context) {
  try {
    return context.watchStatus(receipt.repo);
  } catch {
    throw deliveryError(retainedWatchCleanup(receipt, context));
  }
}

const unverifiedPreviousDeliveryPull = (target) => deliveryError(`GitHub could not confirm the exact previous pull request ${target} on its recorded head. Check that pull request in its original job before retrying delivery.`);

function checkedPreviousDeliveryPull({ pull }, receipt) {
  try {
    return pull(receipt);
  } catch {
    throw unverifiedPreviousDeliveryPull(`${receipt.repo}#${receipt.pr}`);
  }
}

// A hosted pull request and a checked local watcher record are separate prerequisites for letting the next job publish.
async function settleDeliveryReceipt(context, receipt) {
  const { label, assertLive, waitTo, now } = context;
  const target = `${receipt.repo}#${receipt.pr}`;
  let awaitedCleanup = false;
  const cleanup = async () => {
    const status = () => checkedDeliveryWatch(receipt, context);
    const retained = () => deliveryError(retainedWatchCleanup(receipt, context));
    const live = status();
    if (live === undefined) return;
    if (!live || awaitedCleanup) throw retained();
    awaitedCleanup = true;
    await label('waiting', { repo: receipt.repo, pr: receipt.pr, reason: DELIVERY_CLEANUP });
    const deadline = now() + DELIVERY_CLEANUP_MS;
    do {
      await waitTo(Math.min(deadline, now() + DELIVERY_PROBE_MS));
      const remaining = status();
      if (remaining === undefined) return;
      if (!remaining) break;
    } while (now() < deadline);
    throw retained();
  };

  await cleanup();
  const anchor = now();
  for (let check = 0; ; check += 1) {
    await assertLive();
    const previous = checkedPreviousDeliveryPull(context, receipt);
    if (previous.state === 'MERGED' || previous.state === 'CLOSED' || (previous.isDraft && previous.autoMergeRequest === null)) {
      await cleanup();
      return previous.state;
    }
    if (previous.isDraft || previous.autoMergeRequest === null) {
      throw unverifiedPreviousDeliveryPull(target);
    }
    if (check === 0) {
      await label('waiting', { repo: receipt.repo, pr: receipt.pr, reason: `Waiting for GitHub to settle previous pull request ${target}.` });
    }
    const window = SETTLE_AFTER_MS[SETTLE_AFTER_MS.length - 1];
    await waitTo(anchor + (SETTLE_AFTER_MS[check] ?? window * (check - SETTLE_AFTER_MS.length + 2)));
  }
}

// Compare inode identities as bigints, including the identity returned with a managed record snapshot.
const recordAt = (path) => lstatSync(path, { bigint: true, throwIfNoEntry: false });
const sameDeliveryInode = (first, second) => first && second && first.dev === second.dev && first.ino === second.ino;
// The record lock beside a readiness record, named from its inode so that a replacement record has no holder.
const recordLockPath = (folder, record) => join(folder, `ready-${record.dev}-${record.ino}.lock`);

function requireExitedDeliveryHolder({ pid, start }, { signalProcess, readProcessStart }) {
  const unverified = () => deliveryError('could not verify that the previous delivery holder exited.');
  try {
    signalProcess(pid, 0);
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ESRCH') return;
    throw unverified();
  }
  let current;
  try {
    current = readProcessStart(pid);
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException | null | undefined} */ (error)?.code === DELIVERY_PROCESS_EXITED) return;
    throw unverified();
  }
  if (typeof current !== 'string' || !/^\d+$/.test(current)) throw unverified();
  if (current === start) throw deliveryError('the previous delivery holder is still running.');
}

async function withReceiptWriteLock({ lane, receiptLockPath, signal }, work) {
  if (!lane(false)) throw deliveryError('the delivery lane is unavailable.');
  const lock = await lockLeadFile(receiptLockPath, { waitMs: 0, signal });
  if (!lock) throw deliveryError('the delivery receipt lock is held by another command.');
  try {
    return await work(lock);
  } finally {
    lock.release();
  }
}

// `work`'s result, run holding the delivery lane `context`'s delivery lock and then its receipt write lock, both checked
// first; the lane is created if absent. A held delivery lock throws, naming the delivery to finish. `work` is given a function
// that checks both locks again, throwing where either lock file was changed, for use after anything that took time.
/** @template T @param {ReturnType<typeof deliveryLaneRecords>['context']} context @param {(checkLocks: () => void) => T | Promise<T>} work */
export async function withDeliveryLaneLocked(context, work) {
  context.lane(true);
  const lock = await lockLeadFile(context.lockPath, { waitMs: 0 });
  if (!lock) throw new Error('the delivery lock is held. Finish the current delivery before updating.');
  try {
    return await withReceiptWriteLock({ ...context, signal: undefined }, async (receiptLock) => {
      const checkLocks = () => {
        lock.check();
        receiptLock.check();
      };
      checkLocks();
      return await work(checkLocks);
    });
  } finally {
    lock.release();
  }
}

function checkSettledReceipt(context, prior, checkLocks) {
  checkLocks();
  if (!context.lane(false)) throw deliveryError('the delivery lane is unavailable.');
  if (checkedDeliveryWatch(prior.value, context) !== undefined) throw deliveryError(retainedWatchCleanup(prior.value, context));
  const current = context.readReceiptSnapshot();
  if (!current || !sameDeliveryInode(current, prior) || !current.bytes.equals(prior.bytes)) {
    throw deliveryError('the previous delivery receipt changed during settlement.');
  }
}

function archiveDeliveryReceipt(context, prior, checkLocks) {
  const { receiptPath, output } = context;
  if (!context.checkReceiptDirectory()) throw deliveryError('the previous delivery receipt changed during settlement.');
  const folder = mkdtempSync(`${receiptPath.slice(0, -'.json'.length)}.retired-`);
  const archive = join(folder, 'receipt.json');
  let moved = false;
  try {
    if (!checkedStateDirectory(folder, context.state)) throw deliveryError('the delivery receipt archive directory is unavailable.');
    checkSettledReceipt(context, prior, checkLocks);
    renameSync(receiptPath, archive);
    moved = true;
  } finally {
    if (!moved) rmdirSync(folder);
  }
  output.log(`Archived the previous delivery receipt at ${archive}`);
}

/**
 * @typedef {{
 *   platform?: NodeJS.Platform, accountHome?: string, lockRoot?: string, watchStateDir?: string,
 *   readProcessTable?: () => ReturnType<typeof platformProcessTable>, readProcessStart?: (pid: number) => string,
 *   signalProcess?: (pid: number, signal: 0) => void,
 * }} DeliveryState
 */

/** @param {DeliveryState} overrides */
function deliveryStorage(overrides) {
  const {
    platform = process.platform, accountHome = userInfo().homedir,
    lockRoot = platform === 'win32' ? win32.join(accountHome, 'AppData', 'Local', 'fabraik-delivery')
      : platform === 'darwin' ? join(accountHome, 'Library', 'Application Support', 'fabraik-delivery') : `/tmp/fabraik-delivery-${userInfo().uid}`,
    watchStateDir = defaultStateDir(), readProcessTable = () => platformProcessTable(platform),
    readProcessStart = (target) => deliveryProcessStart(target, platform), signalProcess = process.kill,
  } = overrides;
  return { platform, accountHome, lockRoot, watchStateDir, readProcessTable, readProcessStart, signalProcess,
    excludeSystemTemp: overrides.accountHome === undefined && platform !== 'win32' };
}

function deliveryRecordContext({ id, repo, slug, inventory, storage, watchPresenceOnly = false }) {
  const { platform, accountHome, lockRoot, watchStateDir, excludeSystemTemp, readProcessTable } = storage;
  const windows = platform === 'win32';
  // eslint-disable-next-line no-restricted-syntax -- plain realpath: trust, self-check that the account home is canonical
  if (!managedPath(accountHome) || realpathSync(accountHome) !== accountHome || (!windows && lstatSync(accountHome).uid !== deliveryUid())) {
    throw deliveryError('the operating-system account home could not be verified.');
  }
  const excluded = [lockRoot, ...inventory.map(({ path }) => path)];
  if (excludeSystemTemp) excluded.push('/tmp', '/var/tmp', '/dev/shm');
  // macOS resolves /tmp and /var/tmp to these, so a state path spelled through them is system temporary space too.
  if (platform === 'darwin') excluded.push('/private/tmp', '/private/var/tmp');
  const state = { accountHome, excluded, platform };
  const joinPath = windows ? win32.join : join;
  const receiptFolder = joinPath(accountHome, '.local', 'state', 'fabraik-merge-watch');
  const key = sha256(id);
  const laneFolder = joinPath(lockRoot, key);
  const lane = (create) => checkedLaneDirectory(lockRoot, create, state) && checkedLaneDirectory(laneFolder, create, state);
  const lockPath = joinPath(laneFolder, 'delivery.lock');
  const receiptLockPath = joinPath(laneFolder, 'receipt-write.lock');
  const readyPath = joinPath(laneFolder, 'ready.json');
  const receiptPath = joinPath(receiptFolder, `delivery-${key}.json`);
  const watchDigest = sha256(watchStateDir);
  const checkReceiptDirectory = () => checkedStateDirectory(receiptFolder, state);
  const prepareReceiptDirectory = () => {
    if (!checkReceiptDirectory()) {
      mkdirSync(receiptFolder, { recursive: true, mode: 0o700 });
      checkReceiptDirectory();
    }
  };
  const waitLogPath = joinPath(receiptFolder, `delivery-waits-${key}.jsonl`);
  const checkWatchDirectory = () => checkedStateDirectory(watchStateDir, state);
  checkWatchDirectory();
  const contextRecord = { id, repo, slug, watchDigest };
  const readReceiptSnapshot = () => {
    if (!checkReceiptDirectory()) return undefined;
    const record = optionalDeliveryRecordSnapshot(receiptPath, platform);
    if (record !== undefined && !validDeliveryReceipt(record.value, contextRecord)) {
      throw deliveryError('the previous delivery receipt does not match the verified repository and merge-watch state context.');
    }
    return record;
  };
  const readReceipt = () => readReceiptSnapshot()?.value;
  const watchStatus = (name) => {
    if (!checkWatchDirectory()) return undefined;
    if (watchPresenceOnly) return entryAt(watchRecordPath(watchStateDir, name)) ? true : undefined;
    return coordinatedWatchIsLive(watchStateDir, name, readProcessTable, platform);
  };
  return { state, lane, lockPath, receiptLockPath, readyPath, receiptPath, watchDigest, checkReceiptDirectory,
    prepareReceiptDirectory, waitLogPath, readReceiptSnapshot, readReceipt, watchStatus };
}

// The delivery lane of the repository `git` reads, verified by one provider read of the origin's identity, with
// presence checks for the records a shared contract change must wait on. A caller that has already verified the origin
// passes that identity as `verified`, and the lane is built from it with no origin read or provider lookup.
/** @typedef {{ id: string, repo: string, slug: string }} VerifiedDeliveryRepository */
/** @param {{ git: (args: string[]) => string, gh: (args: string[]) => string, state?: DeliveryState, verified?: VerifiedDeliveryRepository }} options */
export function deliveryLaneRecords({ git, gh, state, verified }) {
  const storage = deliveryStorage(state ?? {});
  const inventory = parseWorktreeList(git(['worktree', 'list', '--porcelain', '-z']), storage.platform);
  if (!inventory) throw deliveryError('the Git worktree inventory could not be verified.');
  if (storage.platform === 'win32') for (const entry of inventory) entry.path = normalize(entry.path);
  const { id, repo, slug } = verified ?? discoverDeliveryRepository({ git, gh });
  const context = deliveryRecordContext({ id, repo, slug, inventory, storage, watchPresenceOnly: true });
  return { storage, repo, context,
    readiness: () => context.lane(false) && entryAt(context.readyPath) !== undefined,
    watcher: () => context.watchStatus(repo) !== undefined,
    receipt: () => context.checkReceiptDirectory() && entryAt(context.receiptPath) !== undefined };
}

/** @param {{ git: (args: string[]) => string, gh: (args: string[]) => string }} options @returns {VerifiedDeliveryRepository} */
function discoverDeliveryRepository({ git, gh }) {
  const origin = readOrigin({ git });
  const slug = deliveryOriginSlug(origin);
  if (!DELIVERY_REPO.test(slug)) throw deliveryError('the origin is not an explicit github.com repository.');
  const { id, nameWithOwner: repo } = verifyDeliveryOrigin({ git, gh, origin, slug, binding: undefined, bound: undefined });
  return { id, repo, slug };
}

/**
 * @param {{ git: (args: string[]) => string, gh: (args: string[]) => string, log: (line: string) => void, state?: DeliveryState }} options
 * @param {() => number | Promise<number>} apply
 */
export async function withDeliveryReceiptForUpdate({ git, gh, log, state }, apply) {
  const { storage, repo, context: records, readiness, watcher, receipt } = deliveryLaneRecords({ git, gh, state });
  const { platform, readProcessStart, signalProcess } = storage;
  const context = { ...records, output: { log }, pinned: false, readProcessStart, signalProcess, watchStateDir: storage.watchStateDir };
  const requireNoReadiness = () => {
    if (readiness()) {
      throw deliveryError('a delivery readiness record still exists. Finish the reservation on its delivery host before updating.');
    }
  };
  const watcherRefusal = () => deliveryError('the merge-watch record could not be confirmed absent. Finish its cleanup on the original watch host before updating.');
  const requireNoWatcher = () => {
    let present;
    try {
      present = watcher();
    } catch {
      throw watcherRefusal();
    }
    if (present) throw watcherRefusal();
  };

  if (platform !== 'linux' && platform !== 'darwin' && platform !== 'win32') {
    requireNoReadiness();
    if (receipt()) {
      throw deliveryError('a delivery receipt still exists. Run the update on the original delivery host with its original account and state directory.');
    }
    requireNoWatcher();
    return apply();
  }

  context.lane(true);
  const lock = await lockLeadFile(context.lockPath, { waitMs: 0 });
  if (!lock) throw deliveryError('the delivery lock is held. Finish the current delivery before updating.');
  try {
    return await withReceiptWriteLock({ ...context, signal: undefined }, async (receiptLock) => {
      const checkLocks = () => {
        lock.check();
        receiptLock.check();
        requireNoReadiness();
      };
      checkLocks();
      requireNoWatcher();
      const prior = context.readReceiptSnapshot();
      if (prior) {
        const previous = exactDeliveryPull(gh, repo, prior.value);
        if (previous.state === 'OPEN') {
          throw deliveryError('the previous pull request is still open. Resolve it in its original job before updating.');
        }
        requireExitedDeliveryHolder(prior.value.holder, context);
        archiveDeliveryReceipt(context, prior, checkLocks);
      }
      return apply();
    });
  } finally {
    lock.release();
  }
}

// One line per hold that asks for the lock in the lane's wait log: when it asked, took it (null if it never did) and let go.
async function holdDelivery(context) {
  const { now, repo, card, prepareReceiptDirectory, waitLogPath, output } = context;
  const wait = { repo, card, requested: null, acquired: null, ended: 'stopped' };
  // A function of its own: a throw is not allowed in the `finally` below.
  const appendWaitLine = () => {
    const iso = (ms) => new Date(ms).toISOString();
    const text = `${JSON.stringify({ repo, card, requested: iso(wait.requested), acquired: wait.acquired === null ? null : iso(wait.acquired), released: iso(now()), ended: wait.ended })}\n`;
    prepareReceiptDirectory();
    const fd = openSync(waitLogPath, constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND | constants.O_NONBLOCK | (constants.O_NOFOLLOW ?? 0), 0o600);
    try {
      if (writeSync(fd, text) < Buffer.byteLength(text)) throw new Error('the wait log line was only partly written');
    } finally {
      closeSync(fd);
    }
  };
  try {
    const result = await holdDeliveryLane(context, wait);
    wait.ended = 'released';
    return result;
  } finally {
    if (wait.requested !== null) {
      try {
        appendWaitLine();
      } catch (error) {
        output.error(`Delivery wait not recorded: ${reasonOf(error)}`);
      }
    }
  }
}

async function holdDeliveryLane(context, wait) {
  const { lane, lockPath, readyPath, generation, processIdentity, signal, label, assertLive, verifyPin, now, waitTo, lockRecord, platform } = context;
  lane(true);
  await assertLive();
  wait.requested = now();
  let lock = await lockLeadFile(lockPath, { waitMs: 0, signal });
  if (lock === undefined) {
    await label('waiting', { reason: DELIVERY_CONTENTION });
    do {
      await assertLive();
      lock = await lockLeadFile(lockPath, { signal });
    } while (lock === undefined);
  }
  wait.acquired = now();
  const temporary = `${readyPath}.${randomUUID()}`;
  let prepared;
  let ready;
  let recordFd;
  let readyLock;
  let published = false;
  try {
    await assertLive();
    if (optionalDeliveryRecord(readyPath, platform) !== undefined) unlinkSync(readyPath);
    await withReceiptWriteLock(context, async (receiptLock) => {
      lock.check();
      receiptLock.check();
      const prior = context.readReceiptSnapshot();
      if (!prior) return;
      const previous = await settleDeliveryReceipt(context, prior.value);
      await assertLive();
      requireExitedDeliveryHolder(prior.value.holder, context);
      const checkLocks = () => {
        lock.check();
        receiptLock.check();
      };
      if (previous === 'OPEN') {
        checkSettledReceipt(context, prior, checkLocks);
        if (!context.codex) unlinkSync(context.receiptPath);
      } else {
        if (previous === 'CLOSED' && checkedPreviousDeliveryPull(context, prior.value).state === 'OPEN') {
          throw deliveryError(`the previous pull request ${prior.value.repo}#${prior.value.pr} reopened during settlement. Resolve it in its original job before retrying delivery.`);
        }
        archiveDeliveryReceipt(context, prior, checkLocks);
      }
    });
    lock.check();
    await assertLive();
    const { delivery, ...terminal } = generation;
    ready = { terminal, worktree: context.worktree, process: processIdentity, origin: context.origin, repositoryId: context.id };
    writeDeliveryRecord(temporary, ready);
    prepared = recordAt(temporary);
    recordFd = openLeadFile(temporary, platform);
    const record = fstatSync(recordFd, { bigint: true });
    if (!sameDeliveryInode(record, prepared)) throw deliveryError('the delivery reservation record could not be locked.');
    // A readiness probe may still hold a leftover lock at this name, so wait while the job is live.
    do {
      await assertLive();
      readyLock = await lockRecord(recordLockPath(dirname(readyPath), record), { signal });
    } while (readyLock === undefined);
    await label('clear-waiting');
    await assertLive();
    // A shared contract can change while the job waits for the lane.
    verifyPin();
    renameSync(temporary, readyPath);
    published = true;
    for (;;) {
      checkLeadFile(recordFd, readyPath, platform);
      readyLock.check();
      await waitTo(now() + DELIVERY_PROBE_MS);
      lock.check();
    }
  } catch (error) {
    const requestedRelease = signal.aborted
      && (error === signal.reason || (error instanceof Error && error.cause === signal.reason));
    if (!published || !requestedRelease) throw error;
    await context.liveRow();
    return 0;
  } finally {
    try {
      if (published && recordFd !== undefined) {
        const owned = fstatSync(recordFd, { bigint: true });
        if (sameDeliveryInode(recordAt(readyPath), owned) && isDeepStrictEqual(optionalDeliveryRecord(readyPath, platform), ready)
          && sameDeliveryInode(recordAt(readyPath), owned)) unlinkSync(readyPath);
      } else if (sameDeliveryInode(recordAt(temporary), prepared)) {
        unlinkSync(temporary);
      }
    } finally {
      try {
        // The record lock's file stays: a probe may still be about to lock it, and a reused inode reuses it.
        readyLock?.release();
      } finally {
        try {
          if (recordFd !== undefined) closeSync(recordFd);
        } finally {
          lock.release();
        }
      }
    }
  }
}

// Claude has no binding locator. An unclassified lane is only a hint; a record for this job requires full proof.
async function localDeliveryLease({ lockRoot, accountHome, platform, worktree, generation, origin, assertLive, signal }, id) {
  const where = { accountHome, platform };
  if (!checkedLaneDirectory(lockRoot, false, where)) return undefined;
  const keys = id ? [sha256(id)] : readdirSync(lockRoot).filter((key) => DELIVERY_DIGEST.test(key));
  let match;
  for (const key of keys) {
    const folder = join(lockRoot, key);
    const readyPath = join(folder, 'ready.json');
    let original;
    let ready;
    try {
      if (!checkedLaneDirectory(folder, false, where)) continue;
      original = recordAt(readyPath);
      if (!original) continue;
      ready = optionalDeliveryRecord(readyPath, platform);
    } catch (error) {
      if (id) throw error;
      continue;
    }
    if (ready === undefined) continue;
    if (!id && (ready?.worktree !== worktree || ready?.terminal?.address !== generation.address)) continue;
    if (!hasKeys(ready, 'origin,process,repositoryId,terminal,worktree') || !validDeliveryProcess(ready.process)
      || typeof ready.repositoryId !== 'string' || !/^\S{1,256}$/.test(ready.repositoryId) || sha256(ready.repositoryId) !== key
      || typeof ready.origin !== 'string' || !isRecord(ready.terminal) || !managedPath(ready.worktree)) {
      throw deliveryError('the local delivery readiness record is invalid.');
    }
    if (!sameDeliveryRow(generation, ready.terminal) || ready.terminal.pid !== generation.pid || ready.worktree !== worktree) continue;
    if (ready.origin !== origin) throw deliveryError('the local origin changed since the delivery reservation.');
    await assertLive();
    const released = 'the original delivery process has released its reservation.';
    for (const path of [join(folder, 'delivery.lock'), recordLockPath(folder, original)]) {
      const unlocked = await lockLeadFile(path, { shared: true, waitMs: 0, create: false, signal }).catch((error) => {
        throw deliveryError(`the delivery reservation lock could not be verified: ${error.message}`);
      });
      if (unlocked !== undefined) {
        unlocked.release();
        throw deliveryError(released);
      }
    }
    if (!sameDeliveryInode(recordAt(readyPath), original) || !isDeepStrictEqual(optionalDeliveryRecord(readyPath, platform), ready)
      || !sameDeliveryInode(recordAt(readyPath), original)) throw deliveryError(released);
    if (match) throw deliveryError('more than one reservation matches this delivery job.');
    match = ready;
  }
  return match;
}

async function deliveryReadiness(context, seconds, initialDelivery) {
  const deadline = context.now() + seconds * 1_000;
  let unchanged = true;
  for (;;) {
    const row = await context.assertLive();
    if (await context.readLease()) {
      context.verifyPin();
      context.output.log('Delivery ready.');
      return 0;
    }
    const state = labelState(row.delivery);
    const expired = context.now() >= deadline;
    unchanged &&= row.delivery === initialDelivery;
    if (state?.phase === 'stopped' && typeof state.reason === 'string' && (!unchanged || expired)) throw deliveryError(state.reason);
    if (expired) {
      context.output.log(state?.phase === 'waiting' && typeof state.reason === 'string' ? state.reason : DELIVERY_PENDING);
      return 75;
    }
    await context.waitTo(Math.min(deadline, context.now() + DELIVERY_PROBE_MS));
  }
}

async function observeDeliveryPull(context, { pr, head, arm = false }) {
  if (arm && context.codex) throw deliveryError('only the current Claude delivery holder can arm a delivery.');
  const holder = await context.requireLease();
  const target = { pr, head, branch: `job/${context.card}`, base: context.base };
  const reply = context.pull(target);
  if (arm) {
    const { id, repo, card, watchDigest } = context;
    const receipt = { repositoryId: id, repo, card, ...target, watchDigest, holder: holder.process };
    if (reply.state !== 'OPEN' || reply.isDraft) throw deliveryError('a delivery can only be armed on the exact ready pull request.');
    // The job merges its checked head itself, so an auto-merge request, whoever queued it, could merge past that check.
    if (reply.autoMergeRequest !== null) throw deliveryError('a delivery can only be armed on a pull request with no auto-merge request.');
    await withReceiptWriteLock(context, async (lock) => {
      await context.requireLease(holder);
      lock.check();
      context.prepareReceiptDirectory();
      try {
        writeDeliveryRecord(context.receiptPath, receipt);
      } catch (error) {
        if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'EEXIST') throw error;
        const prior = context.readReceipt();
        // The same holder rearming the same pull request on a repaired head replaces its own receipt.
        if (!isDeepStrictEqual(prior, receipt)) {
          if (!isDeepStrictEqual({ ...prior, head }, receipt)) throw deliveryError('another armed pull request still owns the delivery receipt.');
          const temporary = `${context.receiptPath}.${randomUUID()}`;
          writeDeliveryRecord(temporary, receipt);
          if (!isDeepStrictEqual(context.readReceipt(), prior)) {
            unlinkSync(temporary);
            throw deliveryError('the armed delivery receipt changed.');
          }
          lock.check();
          renameSync(temporary, context.receiptPath);
        }
      }
      await context.requireLease(holder);
    });
  }
  if (reply.state === 'CLOSED') throw deliveryError('GitHub confirmed that the pull request closed without merging.');
  // The exact delivery read verified this card's pull request, so a merged one is the job's merge and an open one its delivery.
  recordJobEvent(reply.state === 'MERGED' ? 'merge' : 'deliver', { root: context.worktree, issue: context.card, repository: { value: context.repo, source: 'observed' }, pr }, { env: context.env });
  await context.requireLease(holder);
  await context.label(reply.state === 'MERGED' ? 'merged' : 'open', { repo: context.repo, pr });
  return 0;
}

async function watchHeldDelivery(context, pr) {
  const holder = await context.requireLease();
  const receipt = context.readReceipt();
  if (context.codex || !receipt || receipt.pr !== pr || receipt.card !== context.card || !isDeepStrictEqual(receipt.holder, holder.process)) {
    throw deliveryError('the exact pull request is not armed by the current Claude delivery holder.');
  }
  const { repo } = receipt;
  const check = async () => {
    await context.requireLease(holder);
    if (!isDeepStrictEqual(context.readReceipt(), receipt)) throw deliveryError('the armed delivery receipt changed.');
  };
  // Loss of the holder follows the watch's ordinary stop path, which owns forwarder and hook cleanup.
  const monitor = async () => {
    try {
      for (;;) {
        await context.waitTo(context.now() + DELIVERY_PROBE_MS);
        await check();
      }
    } catch (error) {
      return reasonOf(error);
    }
  };
  const beforeForward = async () => {
    await check();
    const verified = context.verifyOrigin();
    if (verified.id !== holder.repositoryId || verified.nameWithOwner !== repo) {
      throw deliveryError('GitHub did not confirm the armed repository.');
    }
    await check();
  };
  let watchReason;
  // The pull request is the armed one, verified by the delivery's own reads, so its watch start is the job's delivery.
  recordJobEvent('deliver', { root: context.worktree, issue: context.card, repository: { value: repo, source: 'observed' }, pr }, { env: context.env });
  const result = await context.watch(String(pr), {
    output: { error: (line) => context.output.error(line), log: (line) => { watchReason = line; } },
    ghExec: context.ghRead, now: context.now, untilSignal: monitor, stateDir: context.watchStateDir,
    coordinated: { repo, beforeForward, head: receipt.head },
  });
  if (result !== 0) throw deliveryError(watchReason ?? 'the merge watch did not complete.');
  await check();
  if (context.watchStatus(repo) !== undefined) throw deliveryError('the merge watch record still needs cleanup.');
  if (context.pull(receipt).state !== 'OPEN') throw deliveryError('GitHub has not confirmed that the exact pull request is still open on its armed head.');
  await context.requireLease(holder);
  await context.label('open', { repo, pr });
  context.output.log(watchReason ?? `required checks passed on ${receipt.head}`);
  return 0;
}

const QUEUE_TIMELINE_LIMIT = 12;
const QUEUE_TIMELINE_FIELDS = `timelineItems(last: ${QUEUE_TIMELINE_LIMIT}, itemTypes: [ADDED_TO_MERGE_QUEUE_EVENT, MERGED_EVENT, REMOVED_FROM_MERGE_QUEUE_EVENT]) {
  pageInfo { hasPreviousPage }
  nodes {
    __typename
    ... on AddedToMergeQueueEvent { id }
    ... on MergedEvent { id commit { oid } }
    ... on RemovedFromMergeQueueEvent { id reason }
  }
}`;

const QUEUE_PULL_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    id
    pullRequest(number: $number) {
      id number state isDraft isCrossRepository headRepository { id }
      headRefName headRefOid baseRefName autoMergeRequest { enabledAt }
      mergedAt mergeCommit { oid }
      isMergeQueueEnabled isInMergeQueue
      mergeQueueEntry { id state pullRequest { id number headRefOid } }
      ${QUEUE_TIMELINE_FIELDS}
    }
  }
}`;

const ENQUEUE_PULL_MUTATION = `mutation($pull: ID!, $head: GitObjectID!) {
  enqueuePullRequest(input: { pullRequestId: $pull, expectedHeadOid: $head }) {
    mergeQueueEntry { id pullRequest { id number headRefOid ${QUEUE_TIMELINE_FIELDS} } }
  }
}`;

const DEQUEUE_PULL_MUTATION = `mutation($pull: ID!) {
  dequeuePullRequest(input: { id: $pull }) {
    mergeQueueEntry { id }
  }
}`;

// Entry identity uses the nested pull request head. GitHub's entry headCommit identifies the synthetic merge group.
function queueEntryMatches(entry, pull) {
  return queueNodeId(entry?.id) && entry.pullRequest?.id === pull.id
    && entry.pullRequest?.number === pull.number && entry.pullRequest?.headRefOid === pull.headRefOid;
}

function queueTimeline(pull) {
  const timeline = pull?.timelineItems;
  const nodes = timeline?.nodes;
  if (!Array.isArray(nodes) || nodes.length > QUEUE_TIMELINE_LIMIT || typeof timeline.pageInfo?.hasPreviousPage !== 'boolean') return;
  const ids = new Set();
  for (const node of nodes) {
    if (!queueNodeId(node?.id) || ids.has(node.id)
      || !['AddedToMergeQueueEvent', 'MergedEvent', 'RemovedFromMergeQueueEvent'].includes(node.__typename)) return;
    ids.add(node.id);
  }
  return { nodes, hasPreviousPage: timeline.pageInfo.hasPreviousPage };
}

function queueAdmission(before, after) {
  if (!before || !after) return;
  const boundary = before.nodes.at(-1);
  if (!boundary && (before.hasPreviousPage || after.hasPreviousPage)) return;
  const index = boundary ? after.nodes.findIndex(({ id, __typename }) => id === boundary.id && __typename === boundary.__typename) : -1;
  if ((boundary && index === -1) || after.nodes.length !== index + 2) return;
  const addition = after.nodes.at(-1);
  if (addition.__typename === 'AddedToMergeQueueEvent' && !before.nodes.some(({ id }) => id === addition.id)) return addition.id;
}

function queueAdmissionReceipt(repositoryId, pull, entryId, additionEventId) {
  return sha256(JSON.stringify([repositoryId, pull.id, pull.headRefOid, entryId, additionEventId]));
}

async function queueResponse(request, args) {
  try {
    const reply = JSON.parse(await request(args));
    if (reply?.errors === undefined) return reply?.data;
  } catch {
    // A lost reply leaves GitHub's outcome unknown, including for a request which reached the provider.
  }
}

// Main's merge queue rule in a rules reply: `squash` for exactly one squash queue rule, `none` for a readable reply with
// no queue rule, and `unknown` for anything else, an unreadable reply included.
function mainQueueRule(rulesReply) {
  let rules;
  try {
    rules = validRules(rulesReply);
  } catch {
    return 'unknown';
  }
  const queues = rules.filter((rule) => rule.type === 'merge_queue');
  if (queues.length === 0) return 'none';
  return queues.length === 1 && queues[0].parameters?.merge_method === 'SQUASH' ? 'squash' : 'unknown';
}

async function queueRequiredReports(pr, read) {
  let rules = '';
  const { classic, ruled } = await awaitRequiredSet('main', async (args) => {
    const reply = await read(args);
    if (args.at(-1) === 'repos/{owner}/{repo}/rules/branches/main') rules = reply;
    return reply;
  });
  if (mainQueueRule(rules) !== 'squash') {
    throw deliveryError('GitHub could not confirm one effective native squash merge queue on main.');
  }
  if (ruled.some((entry) => typeof entry !== 'string')) {
    throw deliveryError('the effective required check set includes a rule that does not name its checks.');
  }
  const required = new Set([...classic, ...ruled]);
  if (required.size === 0) throw deliveryError('GitHub reported no configured required checks on main.');
  let reports;
  try {
    reports = await read(requiredCheckArgs(String(pr)));
  } catch (error) {
    const { code, stderr } = /** @type {{ code?: number, stderr?: string }} */ (error);
    if (code !== 1 || !/^no (?:required )?checks reported on the /.test(stderr ?? '')) throw error;
    reports = '[]';
  }
  return parseRequiredReports(reports, required);
}

async function submitQueuePull({ pr, head }, pull, { card, binding, worktree, git, exec, read, env, assertLive, verifyPin, observe, confirm, output, target, repositoryId }) {
  if (!pull || pull.headRefOid !== head || pull.state !== 'OPEN' || pull.isDraft !== false
    || pull.isMergeQueueEnabled !== true || pull.isInMergeQueue !== false || pull.mergeQueueEntry !== null || pull.autoMergeRequest !== null) {
    throw deliveryError('GitHub could not confirm the job’s exact ready pull request on its pinned head with an available merge queue.');
  }
  const { checks, unreported } = await queueRequiredReports(pr, read);
  const rejected = checks.find(({ bucket }) => bucket === 'fail' || bucket === 'cancel');
  if (rejected) throw deliveryError(`required check ${JSON.stringify(rejected.name)} reported ${rejected.bucket}.`);
  const pending = [...unreported, ...checks.filter(({ bucket }) => bucket === 'pending').map(({ name }) => name)];
  if (pending.length > 0) {
    output.log(`Required checks pending for ${target}: ${JSON.stringify(pending)}`);
    return 75;
  }
  const refusal = publishCheck('merge', '', {
    ...(binding ? { codexHerdr: { ...binding, worktree } } : { coordinated: true, boundCard: String(card) }),
    cwd: worktree, pinnedPull: { number: String(pr), head }, completeCard: true, git, exec, env,
  });
  if (refusal) throw deliveryError(refusal);
  await assertLive();
  if (git(['rev-parse', 'HEAD']).trim() !== head) throw deliveryError('the checked-out head changed before queue submission.');

  const before = queueTimeline(pull);
  // A shared contract can change while GitHub's checks are read.
  verifyPin();
  const result = await queueResponse(exec, ['api', 'graphql', '-f', `query=${ENQUEUE_PULL_MUTATION}`, '-f', `pull=${pull.id}`, '-f', `head=${head}`]);
  const entry = result?.enqueuePullRequest?.mergeQueueEntry;
  const admittedEntryId = queueEntryMatches(entry, pull) ? entry.id : undefined;
  if (admittedEntryId !== undefined) {
    const additionEventId = queueAdmission(before, queueTimeline(entry.pullRequest));
    if (additionEventId !== undefined) {
      const receipt = queueAdmissionReceipt(repositoryId, pull, admittedEntryId, additionEventId);
      return confirm('open', `Enqueued ${target} as ${admittedEntryId} (admission receipt ${receipt})`);
    }
  }

  const { pull: observed } = await observe(pull.id);
  const found = observed?.mergeQueueEntry;
  const currentEntryId = observed?.state === 'OPEN' && observed.headRefOid === head
    && observed.isInMergeQueue === true && queueEntryMatches(found, observed) ? found.id : undefined;
  if (currentEntryId !== undefined && (admittedEntryId === undefined || currentEntryId === admittedEntryId)) {
    const additionEventId = queueAdmission(before, queueTimeline(observed));
    if (additionEventId !== undefined) {
      const receipt = queueAdmissionReceipt(repositoryId, pull, currentEntryId, additionEventId);
      return confirm('open', `Observed queue entry for ${target} as ${currentEntryId} (admission receipt ${receipt})`);
    }
  }
  if (currentEntryId !== undefined) output.log(`Observed current queue entry for ${target} as ${currentEntryId}.`);
  else if (admittedEntryId !== undefined) output.log(`Observed queue entry in the enqueue reply for ${target} as ${admittedEntryId}.`);
  output.log(`Unknown queue submission for ${target}. Check the exact pull request and its queue entry before submitting again.`);
  return 74;
}

function observeQueueStatus({ head, entryId, admissionReceipt }, pull, { marked, confirm, output, target, pullTarget, repositoryId }) {
  if (marked) {
    throw deliveryError(pull.state === 'MERGED'
      ? `observed a merge of ${target} while the card carries ${SHOW_FIRST}. Hold closeout.`
      : `the card for ${target} carries ${SHOW_FIRST}. Verify and withdraw the recorded entry if it is still queued.`);
  }
  if (pull.headRefOid !== head) throw deliveryError(`the pull request head changed for ${target}.`);
  const entry = pull.mergeQueueEntry;
  if (pull.state === 'MERGED') {
    if (entryId === undefined || pull.isInMergeQueue !== false || entry !== null
      || typeof pull.mergedAt !== 'string' || !Number.isFinite(Date.parse(pull.mergedAt))
      || typeof pull.mergeCommit?.oid !== 'string' || !DELIVERY_HEAD.test(pull.mergeCommit.oid)) {
      throw deliveryError(`GitHub could not confirm an exact merge for ${target}. Hold closeout.`);
    }
    const merge = `GitHub merged ${pullTarget} at ${pull.mergedAt} as ${pull.mergeCommit.oid}.`;
    const timeline = queueTimeline(pull);
    const anchor = admissionReceipt !== undefined && DELIVERY_DIGEST.test(admissionReceipt)
      ? timeline?.nodes.findIndex(({ id, __typename }) => __typename === 'AddedToMergeQueueEvent'
        && queueAdmissionReceipt(repositoryId, pull, entryId, id) === admissionReceipt) ?? -1 : -1;
    if (timeline && anchor !== -1) {
      const suffix = timeline.nodes.slice(anchor + 1);
      if (suffix.some((event) => event.__typename === 'AddedToMergeQueueEvent'
        || (event.__typename === 'RemovedFromMergeQueueEvent' && typeof event.reason === 'string'
          && event.reason.trim() !== '' && event.reason !== 'merged'))) {
        throw deliveryError(`${merge} GitHub replaced or evicted the recorded attempt for entry ${entryId}. Hold closeout.`);
      }
      if (suffix.length === 2
        && suffix.some((event) => event.__typename === 'MergedEvent' && event.commit?.oid === pull.mergeCommit.oid)
        && suffix.some((event) => event.__typename === 'RemovedFromMergeQueueEvent' && event.reason === 'merged')) {
        return confirm('merged', `${merge} Confirmed the attempt for entry ${entryId} from its admission receipt (addition event ${timeline.nodes[anchor].id}).`);
      }
    }
    output.log(`${merge} The recorded attempt for entry ${entryId} is uncertain. Hold closeout and verify its queue history in GitHub.`);
    return 74;
  }
  if (pull.state !== 'OPEN') throw deliveryError(`the pull request for ${target} is closed.`);
  if (pull.isInMergeQueue === false && entry === null) {
    throw deliveryError(entryId === undefined ? `GitHub found no occupied entry for ${target}.` : `GitHub no longer queues ${target}. Check whether the entry was evicted before retrying.`);
  }
  if (entryId !== undefined && queueNodeId(entry?.id) && entry.id !== entryId) {
    throw deliveryError(`GitHub replaced the recorded entry for ${target} with ${entry.id}.`);
  }
  if (pull.isInMergeQueue !== true || !queueEntryMatches(entry, pull)) {
    throw deliveryError(`GitHub could not verify the occupied entry for ${target}.`);
  }
  if (entry.state === 'UNMERGEABLE') throw deliveryError(`GitHub reported an unmergeable queue entry for ${target}.`);
  if (!['QUEUED', 'AWAITING_CHECKS', 'MERGEABLE', 'LOCKED'].includes(entry.state)) {
    output.log(`Unknown queue entry state for ${target}. Check the GitHub queue before continuing.`);
    return 74;
  }
  if (entryId === undefined) return confirm('open', `Observed queue entry for ${target} as ${entry.id}`);
  output.log(`Still queued: ${target}`);
  return 75;
}

async function withdrawQueuePull(entryId, pull, { assertLive, exec, observe, confirm, output, target }) {
  if (pull.state !== 'OPEN' || pull.isInMergeQueue !== true || pull.mergeQueueEntry?.id !== entryId
    || !queueEntryMatches(pull.mergeQueueEntry, pull)) {
    throw deliveryError(`GitHub did not verify the same occupied entry for ${target}. Check for a replacement or merge before retrying.`);
  }
  await assertLive();
  // GitHub dequeues by pull request ID. The read checks the recorded entry before the mutation, and verification detects a merge race.
  const result = await queueResponse(exec, ['api', 'graphql', '-f', `query=${DEQUEUE_PULL_MUTATION}`, '-f', `pull=${pull.id}`]);
  const { pull: observed } = await observe(pull.id);
  if (observed?.state === 'MERGED') {
    throw deliveryError(`a merge won the withdrawal race for ${target}. Hold closeout.`);
  }
  if (result?.dequeuePullRequest?.mergeQueueEntry?.id === entryId && observed?.state === 'OPEN'
    && observed.isInMergeQueue === false && observed.mergeQueueEntry === null) {
    return confirm('open', `Withdrawn ${target}`, { record: false });
  }
  output.log(`Unknown queue withdrawal for ${target}. Check the exact pull request and its queue entry before retrying.`);
  return 74;
}

/** @typedef {{ mode: 'queue-submit', pr: number, head: string } | { mode: 'queue-status', pr: number, head: string, entryId?: string, admissionReceipt?: string } | { mode: 'queue-withdraw', pr: number, head: string, entryId: string }} QueueForm */

async function runQueueDelivery(/** @type {QueueForm} */ options, { card, binding, worktree, verified, git, gh, ghRead, env, assertLive, verifyPin, label, output }) {
  const { mode, pr, head } = options;
  const entryId = mode === 'queue-submit' ? undefined : options.entryId;
  const { id, nameWithOwner: repo } = verified;
  const pullTarget = `${repo}#${pr} at ${head}`;
  const target = entryId === undefined ? pullTarget : `${pullTarget} (entry ${entryId})`;
  const ghEnv = { ...env, GH_HOST: 'github.com', GH_REPO: `github.com/${repo}` };
  const exec = (args) => gh(args, ghEnv);
  const read = (args) => ghRead(args, ghEnv);
  const [owner, name] = repo.split('/');
  const observe = async (expectedId = undefined) => {
    const data = await queueResponse(read, ['api', 'graphql', '-f', `query=${QUEUE_PULL_QUERY}`, '-f', `owner=${owner}`, '-f', `name=${name}`, '-F', `number=${pr}`]);
    const repository = data?.repository;
    const pull = repository?.pullRequest;
    if (!repository || !pull) return {};
    if (repository.id !== id || pull.number !== pr || !queueNodeId(pull.id) || (expectedId !== undefined && pull.id !== expectedId)
      || pull.baseRefName !== 'main' || pull.headRefName !== `job/${card}` || pull.headRepository?.id !== id || pull.isCrossRepository !== false) {
      return { refused: true };
    }
    if (typeof pull.headRefOid !== 'string' || !DELIVERY_HEAD.test(pull.headRefOid) || !['OPEN', 'MERGED', 'CLOSED'].includes(pull.state)) return {};
    return { pull };
  };
  // A verified admission or merge of this card's pull request is a job history event; a withdrawal is neither.
  const confirm = async (phase, message, { record = true } = {}) => {
    if (record) recordJobEvent(phase === 'merged' ? 'merge' : 'deliver', { root: worktree, issue: card, repository: { value: repo, source: 'observed' }, pr }, { env });
    try {
      await label(phase, { repo, pr });
    } catch (error) {
      output.error(`Could not update the Herdr delivery label: ${reasonOf(error)}`);
    }
    output.log(message);
    return 0;
  };
  await assertLive();
  const { pull, refused } = await observe();
  if (refused) throw deliveryError(`GitHub could not confirm the exact pull request for ${target}.`);
  const context = { card, binding, worktree, git, exec, read, env, assertLive, verifyPin, observe, confirm, output, target, pullTarget, repositoryId: id };
  if (mode === 'queue-submit') return submitQueuePull(options, pull, context);
  const unknown = () => {
    output.log(`Unknown queue status for ${target}. Verify the pull request and card marker before continuing.`);
    return 74;
  };
  if (!pull) return unknown();
  let marked;
  try {
    marked = readCardMarker(card, { exec, repository: verified });
  } catch {
    return unknown();
  }
  return mode === 'queue-status'
    ? observeQueueStatus({ head, entryId, admissionReceipt: options.admissionReceipt }, pull, { ...context, marked })
    : withdrawQueuePull(entryId, pull, context);
}

const ROUTE_UNVERIFIED = 'The live job or its origin repository could not be verified.';

// The verdict line on stdout, and the hold's fixed sentence on stderr; exit 0 only for `queue` or `reserved`.
function routeVerdict(output, verdict, sentence = '') {
  if (sentence) output.error(sentence);
  output.log(verdict);
  return verdict === 'hold' ? 1 : 0;
}

// Read-only: the delivery route of a verified job. Only an opt-out on fetched main, the home's for a home job, with one
// confirmed native squash queue rule takes the queue; no queue rule reserves the lane. GitHub's error text is never printed.
async function deliveryRoute({ git, home, ghRead, env, repo, output }) {
  let settings;
  try {
    settings = home ? readJobPolicy({ cwd: home, home, herdr: true }) : readFetchedSettings({ git, herdr: true });
  } catch (error) {
    return routeVerdict(output, 'hold', reasonOf(error));
  }
  let rules;
  try {
    rules = await ghRead(rulesArgs('main'), { ...env, GH_HOST: 'github.com', GH_REPO: `github.com/${repo}` });
  } catch {
    return routeVerdict(output, 'hold', 'GitHub\'s rules for main could not be read.');
  }
  const queue = mainQueueRule(rules);
  if (queue === 'none') return routeVerdict(output, 'reserved');
  if (queue === 'unknown') return routeVerdict(output, 'hold', 'GitHub did not confirm one native squash merge queue rule on main, or that none applies.');
  if (settings.deliveryLane === false) return routeVerdict(output, 'queue');
  return routeVerdict(output, 'hold', 'GitHub\'s merge queue is active on main: set deliveryLane to false in .agents/factory-settings.json on main to deliver through it.');
}

/** @typedef {{ mode: 'hold' } | { mode: 'watch', pr: number } | { mode: 'pr', pr: number, head: string, arm: boolean } | { mode: 'ready', seconds: number } | { mode: 'route' } | QueueForm} DeliveryForm */

// The shared launcher supplies its watcher callback. State overrides are in-process fixture seams only.
export async function runDelivery(/** @type {DeliveryForm} */ options, dependencies) {
  const {
    cwd = process.cwd(), gitExec: git = (args) => execFileSync('git', args, { cwd, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe', timeout: 15_000 }),
    hc = herdrCommand('hc', 5_000), herdrApp = herdrCommand('herdr-app', 5_000), env = process.env, ghExec: gh, ghRead, output, watch,
    pid = process.pid, now = Date.now, sleep = delay,
    readLiveCodexBinding: liveBinding = readLiveCodexBinding, readDeliveryLease = localDeliveryLease, untilSignal = () => new Promise(() => {}),
  } = dependencies;
  const storage = deliveryStorage(dependencies);
  const { platform, accountHome, lockRoot, watchStateDir, readProcessTable, readProcessStart, signalProcess } = storage;
  const controller = new AbortController();
  const { signal } = controller;
  let label;
  try {
    const windows = platform === 'win32';
    if (platform !== 'linux' && platform !== 'darwin' && !windows) throw deliveryError('coordinated delivery requires Linux.');
    const address = env.HC_TERMINAL_ID;
    if (!LOCAL_HERDR_TERMINAL.test(address ?? '')) throw deliveryError('HC_TERMINAL_ID must name the local Herdr job.');
    const terminal = () => readRecord(hc, address, 'verify the delivery job', (value) => value);
    const live = await terminal();
    const generation = deliveryGeneration(live);
    const labels = generation.labels;
    const codex = labels['fabraik.runtime'] === 'codex';
    // Only a Claude Code job delivers on macOS and Windows.
    if (codex && platform !== 'linux') throw deliveryError('coordinated delivery requires Linux.');
    const card = Number(labels['fabraik.card']);
    const runStart = labels['fabraik.runstart'];
    if (live?.state !== 'live' || generation.address !== address || !positiveNumber(generation.pid)
      || !positiveNumber(generation.created_ms) || labels['fabraik.role'] !== 'job'
      || !/^[1-9]\d*$/.test(labels['fabraik.card'] ?? '') || !positiveNumber(card)
      || !RUN_START.test(runStart ?? '') || !Number.isFinite(Date.parse(runStart))
      || (codex ? labels['fabraik.session'] !== undefined : labels['fabraik.runtime'] !== undefined || !V4_UUID.test(labels['fabraik.session'] ?? ''))) {
      throw deliveryError('Herdr could not verify the live job generation.');
    }
    // Git and Herdr print Windows paths with forward slashes; compare them in the host's own form.
    const hostPath = (path) => windows && typeof path === 'string' ? normalize(path) : path;
    const worktree = hostPath(git(['rev-parse', '--show-toplevel']).trim());
    const inventory = parseWorktreeList(git(['worktree', 'list', '--porcelain', '-z']))?.map((entry) => Object.assign(entry, { path: hostPath(entry.path) }));
    const root = dependencies.root ?? inventory?.[0]?.path;
    // A home job's Claude stays at its home, which owns its workflow version and policy; the product keeps its Git.
    const homeJob = homeJobOf(worktree);
    const owner = homeJob?.home ?? root;
    // eslint-disable-next-line no-restricted-syntax -- plain realpath: trust, delivery gate self-check that the listed root is canonical
    if (!inventory || !managedPath(root) || realpathSync(root) !== root || root !== inventory[0].path
      // eslint-disable-next-line no-restricted-syntax -- plain realpath: trust, delivery gate check of the launch folder the coordinator set from Git's spelling
      || !managedPath(worktree) || worktree !== realpathSync(cwd)
      || inventory.filter((entry) => entry.path === worktree && entry.branch === `refs/heads/job/${card}`).length !== 1
      // Herdr keeps cwd as the launch folder; on Linux and macOS only the live Claude foreground shows the worktree the job entered,
      // and on Windows the delivery's process chain proves the job instead.
      // A home job's launch folder and Claude are its home's root, and its worktree is its enrolled entry's,
      // bound by its own native label alone, never by an environment mark.
      || (codex ? (homeJob ? generation.cwd !== homeJob.home || labels['fabraik.repository'] !== homeJob.entry.repositoryId
        : generation.cwd !== root)
        : (homeJob ? !sameLaunchFolder(generation.cwd, homeJob.home, platform)
            || labels['fabraik.repository'] !== homeJob.entry.repositoryId
          : !sameLaunchFolder(generation.cwd, root, platform) && !sameLaunchFolder(generation.cwd, worktree, platform))
          || (windows ? !windowsJobClaude(readProcessTable(), pid, live.foreground?.pid)
            : foregroundProgram(live, platform) !== 'claude' || live.foreground.cwd !== (homeJob?.home ?? worktree)))) {
      throw deliveryError('the native job does not match its registered physical worktree.');
    }

    // A home's Codex job always runs pinned; a standalone one is pinned unless its binding, read below, is version 1.
    const homeCodex = codex && homeJob !== null;
    if (homeCodex && env.FABRAIK_COORDINATED_JOB !== '1') throw deliveryError('a home\'s Codex job delivers only as a coordinated job.');
    let pinned = codex ? homeCodex : env.FABRAIK_COORDINATED_JOB === '1';
    // A pinned caller's label keeps its whole reason, so the readiness check that reports it never cuts the recovery short.
    label = async (phase, details = {}, stopped = false) => {
      let terminalRow;
      try {
        terminalRow = await terminal();
      } catch (error) {
        if (stopped) return;
        throw error;
      }
      const current = deliveryGeneration(terminalRow);
      if (!sameDeliveryRow(generation, current) || (!stopped && (terminalRow?.state !== 'live' || current.pid !== generation.pid))) {
        if (stopped) return;
        throw deliveryError('the Herdr job generation changed.');
      }
      const currentPhase = labelState(current.delivery)?.phase;
      if (stopped && currentPhase === 'merged') return;
      if (phase === 'waiting' && currentPhase !== undefined && currentPhase !== 'waiting' && currentPhase !== 'stopped') return;
      if (phase === 'clear-waiting' && currentPhase !== 'waiting') return;
      const { reason, ...target } = details;
      const value = { phase, ...target, ...(reason && { reason: pinned ? oneLine(reason) : oneLine(reason).slice(0, 500) }) };
      const marked = await hc(['label', address, `${DELIVERY_LABEL}=${phase === 'clear-waiting' ? '' : JSON.stringify(value)}`]);
      if (marked.code !== 0) throw deliveryError('Herdr could not update the current delivery label.');
    };

    // A home's Codex job is bound at its home to this product clone, by a version 2 binding only it carries.
    const binding = codex ? await liveBinding({ root: owner, hc }) : undefined;
    pinned ||= binding !== undefined && binding.version !== 1;
    if (binding && (binding.card !== card || binding.runStart !== runStart
      || binding.terminalAddress !== address || binding.terminalCreatedMs !== generation.created_ms
      || binding.parentAddress !== generation.parent || binding.threadId !== env.CODEX_THREAD_ID
      || (homeJob ? binding.version !== 2 || binding.projectRoot !== root : binding.version === 2))) {
      throw deliveryError('the live Codex binding does not match the delivery job.');
    }
    if (binding?.version === 1 && (labels['fabraik.workflow'] !== undefined || env.FABRAIK_WORKFLOW_ROOT
      || nativeCodexLaunch(live.argv)?.workflowRoot !== undefined)) {
      throw deliveryError('the live Codex binding records no workflow version, but the job\'s label, environment or recorded launch names one.');
    }
    if (pinned && env.FABRAIK_COORDINATED_JOB !== '1') throw deliveryError('a pinned Codex job delivers only as a coordinated job.');

    // A pinned job verifies its workflow version before any lane, lock, lease or merge-queue access: a Claude job here at
    // the head of its reserve and readiness routes, and a Codex job in every mode. Drift stops all of these but a Codex
    // job's queue withdrawal and status, which submit nothing. The reservation and the queue submission verify it again
    // right before they publish, and readiness right before it answers; an unpinned job has nothing to verify.
    const verifyPin = () => pinned
      ? verifyJobPin({ env, cwd: owner, drift: !queueRecoveryMode(options.mode), runtime: codex ? 'codex' : 'claude' }) : undefined;
    const pin = codex || options.mode === 'hold' || options.mode === 'ready' ? verifyPin() : undefined;

    const origin = readOrigin({ git });
    const slug = deliveryOriginSlug(origin);
    if (!DELIVERY_REPO.test(slug)) throw deliveryError('the origin is not an explicit github.com repository.');
    // A home's Codex job delivers only from its bound tab, and every pinned Codex job only on the version its binding and
    // label name.
    if (binding && homeJob) await checkedCodexPlacement(binding, { herdrApp, hc });
    if (binding && pinned) {
      if (pin?.commit !== binding.workflow) throw deliveryError('the pinned workflow version is not the one the live Codex binding records.');
      if (labels['fabraik.workflow'] !== binding.workflow) throw deliveryError('the job\'s workflow label does not name the version the live Codex binding records.');
    }
    // A Claude job the Home bound to an enrolled project delivers only where its origin verifies as that repository id.
    // The binding is the one on the job's own Herdr record; an environment mark may repeat it but never drop or change it.
    const recordedRepository = labels['fabraik.repository'];
    if (recordedRepository !== undefined && env.PRE_APPROVED_RUN_REPO !== undefined && env.PRE_APPROVED_RUN_REPO !== recordedRepository) {
      throw deliveryError('the delivery environment names a repository other than the one the job record is bound to.');
    }
    const bound = recordedRepository ?? env.PRE_APPROVED_RUN_REPO;
    const verifyOrigin = () => verifyDeliveryOrigin({ git, gh, origin, slug, binding, bound });

    const processIdentity = { pid, start: readProcessStart(pid) };
    const liveRow = async () => {
      const current = await terminal();
      const row = deliveryGeneration(current);
      if (current?.state !== 'live' || !sameDeliveryRow(generation, row) || row.pid !== generation.pid || !sameDeliveryProcess(processIdentity, readProcessStart)) {
        throw deliveryError('the original delivery process or Herdr job is no longer live.');
      }
      return row;
    };
    const assertLive = async () => {
      signal.throwIfAborted();
      const row = await liveRow();
      signal.throwIfAborted();
      return row;
    };
    const waitTo = async (deadline) => {
      while (now() < deadline) {
        await deliveryPause(sleep, Math.min(DELIVERY_PROBE_MS, deadline - now()), signal);
        await assertLive();
      }
    };
    if (options.mode !== 'pr') {
      void untilSignal().then((name) => controller.abort(deliveryError(`stopped by ${name}.`)));
    }
    if (options.mode === 'route' || options.mode === 'queue-submit' || options.mode === 'queue-status' || options.mode === 'queue-withdraw') {
      const originGh = (args) => gh(args, { ...env, GH_HOST: 'github.com', GH_REPO: `github.com/${slug}` });
      let verified;
      try {
        if (!binding) {
          if (codex) throw deliveryError('native queue delivery requires a live Codex job binding.');
          if (!pinned || verifyJobPin({ env, cwd: owner, drift: true }).commit !== labels['fabraik.workflow']) {
            throw deliveryError('native queue delivery requires the pinned workflow version of the live Claude job.');
          }
        }
        verified = verifyDeliveryOrigin({ git, gh: originGh, origin, slug, binding, bound });
      } catch (error) {
        if (options.mode === 'route') return routeVerdict(output, 'hold', ROUTE_UNVERIFIED);
        if (options.mode === 'queue-submit' || !(error instanceof OriginLookupUnavailable)) throw error;
        output.log(`Unknown queue status for ${slug}#${options.pr}: ${error.message}`);
        return 74;
      }
      if (options.mode === 'route') return await deliveryRoute({ git, home: homeJob?.home, ghRead, env, repo: verified.nameWithOwner, output });
      return await runQueueDelivery(options, { card, binding, worktree, verified, git, gh, ghRead, env, assertLive, verifyPin, label, output });
    }
    const leaseContext = { lockRoot, accountHome, platform, worktree, generation, origin, assertLive, signal };
    if (options.mode === 'ready') {
      if (bound !== undefined) verifyOrigin();
      const readLease = () => readDeliveryLease(leaseContext, binding?.repositoryId ?? bound);
      return await deliveryReadiness({ now, output, assertLive, waitTo, readLease, verifyPin }, options.seconds, generation.delivery);
    }

    if (options.mode === 'hold') {
      await assertLive();
      await label('waiting', { reason: DELIVERY_PENDING });
    }
    let id;
    let repo;
    let base;
    if (options.mode === 'watch') {
      if (codex) throw deliveryError('only the current Claude delivery holder can start an armed merge watch.');
      if (bound !== undefined) verifyOrigin();
      const local = await readDeliveryLease(leaseContext, bound);
      if (!local) throw deliveryError('the current job has no matching live delivery reservation.');
      id = local.repositoryId;
    } else {
      const verified = verifyOrigin();
      ({ id, nameWithOwner: repo, defaultBranch: base } = verified);
    }

    const records = deliveryRecordContext({ id, repo, slug, inventory, storage });
    const requireLease = async (expected) => {
      const ready = await readDeliveryLease(leaseContext, id);
      if (!ready || (expected && !isDeepStrictEqual(ready, expected))) throw deliveryError('the current job has no matching live delivery reservation.');
      return ready;
    };
    const pull = (target) => exactDeliveryPull(gh, target.repo ?? repo, target);
    const context = { ...records, id, base, repo, card, codex, worktree, generation, origin, processIdentity, signal,
      label, assertLive, verifyPin, liveRow, waitTo, requireLease, readProcessStart, signalProcess,
      output, env, pull, now, watch, gh, ghRead, verifyOrigin, watchStateDir, pinned, platform, lockRecord: dependencies.lockRecord ?? lockLeadFile };
    if (options.mode === 'hold') return await holdDelivery(context);
    if (options.mode === 'pr') return await observeDeliveryPull(context, options);
    return await watchHeldDelivery(context, options.pr);
  } catch (error) {
    // The route form prints only its verdict line, whatever failed before its branch.
    if (options.mode === 'route') return routeVerdict(output, 'hold', ROUTE_UNVERIFIED);
    const reason = deliveryError(reasonOf(error)).message;
    if (label && options.mode !== 'ready') {
      try {
        await label('stopped', { reason }, true);
      } catch (markError) {
        output.error(reasonOf(markError));
      }
    }
    output.log(reason);
    return 1;
  } finally {
    controller.abort(deliveryError('the delivery command ended.'));
  }
}

// Reconciliation records are hints and receipts. Every effect still needs fresh authority and inventory.
const RECONCILIATION_LIMIT = 1_048_576;
const validSpace = (space) => nonempty(space) && /^[A-Za-z0-9_-]+$/.test(space);
const validMonitor = (monitor) => isRecord(monitor) && LOCAL_HERDR_TERMINAL.test(monitor.address)
  && positiveNumber(monitor.created_ms) && validSpace(monitor.space) && [...COORDINATOR_PROGRAMS.values()].includes(monitor.runtime)
  && V4_UUID.test(monitor.commandId) && typeof monitor.active === 'boolean' && Number.isSafeInteger(monitor.heartbeat)
  && monitor.heartbeat >= 0 && ['working', 'idle', 'alive', undefined].includes(monitor.proof)
  && [undefined, 'working', 'idle'].includes(monitor.supervisor);
const sameScope = (a, b) => a.root === b.root && a.repository === b.repository && a.space === b.space;
const sameMonitor = (a, b) => a.address === b.address && a.created_ms === b.created_ms && a.space === b.space
  && a.runtime === b.runtime && a.commandId === b.commandId;
const freshHeartbeat = ({ heartbeat }, now) => heartbeat > 0 && heartbeat <= now && now - heartbeat < FORWARD_HEALTHY_MS;

export function readReconciliationState(bytes, root) {
  if (bytes.length > RECONCILIATION_LIMIT) throw new Error('oversized reconciliation state');
  const malformed = new Error('malformed reconciliation state');
  let state;
  try {
    state = JSON.parse(new TextDecoder('utf8', { fatal: true }).decode(bytes));
  } catch {
    throw malformed;
  }
  if (!hasKeys(state, 'acknowledged,monitor,next,pending,reports,reservations,root,signals,version') || state.version !== 1
      || !validMonitor(state.monitor)) throw malformed;
  if (state.root !== root) throw new Error('foreign reconciliation state');
  let projects;
  const validScope = (item) => isRecord(item) && nonempty(item.root) && isAbsolute(item.root) && validSpace(item.space)
    && nonempty(item.repository) && DELIVERY_REPO.test(item.repository) && (item.repositoryId === undefined || nonempty(item.repositoryId));
  const enrolled = (item) => {
    if (item.root === root) return true;
    projects ??= listedProjects(root) ?? [];
    return projects.some((project) => project.coordinated && project.path === item.root
      && project.repository.toLowerCase() === item.repository.toLowerCase()
      && (!item.repositoryId || project.repositoryId === item.repositoryId));
  };
  const scope = (item) => {
    if (!validScope(item)) return false;
    if (!enrolled(item)) throw new Error('foreign reconciliation scope');
    return true;
  };
  const list = (items, validate) => Array.isArray(items) && items.every(validate);
  const validTurn = (item) => positiveNumber(item.card) && positiveNumber(item.created_ms)
    && Number.isSafeInteger(item.turn) && item.turn >= 0 && nonempty(item.fact) && nonempty(item.address);
  const observation = (item) => scope(item) && validTurn(item);
  const batch = (item) => item === null || (hasKeys(item, 'candidates,delivery,gaps,id,jobs,observations,omissions,scopes')
    && V4_UUID.test(item.id) && ['sent', 'unsent', 'uncertain'].includes(item.delivery)
    && list(item.scopes, scope) && item.scopes.length > 0
    && list(item.observations, (fact) => observation(fact) && item.scopes.some((entry) => sameScope(fact, entry)))
    && list(item.candidates, (card) => positiveNumber(card?.number) && item.scopes.some((entry) => sameScope(card, entry)))
    && list(item.jobs, (job) => positiveNumber(job?.card) && item.scopes.some((entry) => sameScope(job, entry)))
    && list(item.omissions, (itemOmitted) => nonempty(itemOmitted?.ref) && nonempty(itemOmitted.reason)
      && item.scopes.some((entry) => sameScope(itemOmitted, entry))) && list(item.gaps, nonempty));
  if (!batch(state.pending) || !batch(state.next) || (state.next && (!state.pending || state.pending.id === state.next.id || state.next.delivery !== 'unsent'))
      || !list(state.signals, (signal) => signal?.fact === 'ready' ? V4_UUID.test(signal.id) : observation(signal))
      || !list(state.reservations, (entry) => scope(entry) && positiveNumber(entry.card) && V4_UUID.test(entry.launch)
        && nonempty(entry.repositoryId) && (entry.address === undefined ? entry.created_ms === undefined
          : LOCAL_HERDR_TERMINAL.test(entry.address) && positiveNumber(entry.created_ms)))
      || !list(state.reports, (report) => validScope(report) && nonempty(report.ref) && nonempty(report.reason))
      || (state.monitor.current !== undefined && !list(state.monitor.current, (entry) => validScope(entry)
        && ['round', 'scan'].includes(entry.source) && typeof entry.digest === 'string' && DELIVERY_DIGEST.test(entry.digest)))
      || !list(state.acknowledged, (ack) => V4_UUID.test(ack?.id) && ack.id !== state.pending?.id && ack.id !== state.next?.id
        && list(ack.observations, (item) => validScope(item) && validTurn(item)) && nonempty(ack.digest))) throw malformed;
  state.reports = state.reports.filter(enrolled);
  if (state.monitor.current) state.monitor.current = state.monitor.current.filter(enrolled);
  for (const ack of state.acknowledged) ack.observations = ack.observations.filter(enrolled);
  trimAcknowledgments(state);
  return state;
}

function reconciliationStore(root, env = process.env) {
  const folder = leadStateFolder(env);
  const stem = join(folder, `reconcile-${sha256(root)}`);
  const path = stem + '.json';
  const read = () => {
    const fd = openLeadFile(path);
    try {
      if (fstatSync(fd).size > RECONCILIATION_LIMIT) throw new Error('oversized reconciliation state');
      return readReconciliationState(readFileSync(fd), root);
    } finally {
      closeSync(fd);
    }
  };
  const exists = () => !!entryAt(path);
  /** @param {Function} change @param {object} [initial] */
  const update = async (change, initial) => {
    if (initial) mkdirSync(folder, { mode: 0o700, recursive: true });
    const lock = await lockLeadFile(stem + '.lock');
    if (!lock) throw new Error('reconciliation state is locked');
    try {
      const state = initial && !exists() ? structuredClone(initial) : read();
      const before = JSON.stringify(state);
      const result = change(state);
      const text = JSON.stringify(state);
      if (before !== text || initial) {
        readReconciliationState(Buffer.from(text), root);
        const temporary = path + '.' + randomUUID();
        writeFileSync(temporary, text, { mode: 0o600, flag: 'wx' });
        try {
          lock.check();
          renameSync(temporary, path);
        } catch (error) {
          unlinkSync(temporary);
          throw error;
        }
      }
      return result;
    } finally {
      lock.release();
    }
  };
  return { exists, read, update };
}

function checkMonitor(monitor, expected, now) {
  if (!sameMonitor(monitor, expected)) throw new Error('Coordinator monitor generation changed');
  if (!freshHeartbeat(monitor, now)) throw new Error('stale reconciliation heartbeat');
  if (!monitor.active) throw new Error('reconciliation monitor is inactive');
}

function verifyGeneration(monitor, coordinator, runtime) {
  if (monitor.address !== coordinator.address || monitor.created_ms !== coordinator.createdMs || monitor.runtime !== runtime
      || !coordinator.running || coordinator.state !== 'live') throw new Error('Coordinator identity or generation changed');
}

async function reconciliationAuthority(options, monitor) {
  const root = options.coordinatorRoot;
  const { coordinator, runtime } = await soleCoordinator({ ...options, root, space: monitor.space });
  verifyGeneration(monitor, coordinator, runtime);
  return coordinator;
}

// Keep the version 1 receipt readable by an earlier monitor across a root update.
const batchDigest = ({ scopes, observations, candidates, jobs, omissions, gaps }) =>
  sha256(JSON.stringify({ scopes, observations, candidates, jobs, omissions, gaps }));

// Keep recent duplicate receipts even after their turns have advanced. A current turn never ages out by count.
function trimAcknowledgments(state) {
  const recent = state.acknowledged.length - 64;
  state.acknowledged = state.acknowledged.filter(({ observations }, index) => observations.length || index >= recent);
}

// A delivery can combine independent decisions. Compare each at its source, without changing an outstanding revision.
function observeDecision({ monitor }, scope, source, evidence, target = '') {
  const matches = (entry) => entry.source === source && sameScope(entry, scope);
  const previous = monitor.current?.find(matches);
  if (!evidence && !previous) return false;
  const digest = evidence && sha256(JSON.stringify([target, scope, evidence.candidates, evidence.jobs, evidence.omissions, evidence.gaps],
    (key, value) => key === 'nativeStatus' ? undefined : value));
  if (previous?.digest === digest) return false;
  monitor.current = (monitor.current ?? []).filter((entry) => !matches(entry));
  if (!evidence) return false;
  monitor.current.push({ ...scope, source, digest });
  return true;
}

function queueJudgment(state, scope, evidence) {
  const { observations = [], candidates = [], jobs = [], omissions = [], gaps = [] } = evidence;
  const scoped = (items) => items.map((item) => ({ ...scope, ...item }));
  const content = { scopes: [scope], observations, candidates: scoped(candidates), jobs: scoped(jobs), omissions: scoped(omissions), gaps };
  const slot = state.pending ? 'next' : 'pending';
  const batch = state[slot] ??= { id: randomUUID(), delivery: 'unsent', ...content };
  if (batch.scopes === content.scopes) return;
  for (const [field, items] of Object.entries(content)) {
    for (const item of items) if (!batch[field].some((previous) => isDeepStrictEqual(previous, item))) batch[field].push(item);
  }
}

export async function reconciliationBatch(options) {
  const { coordinatorRoot, id, command, print } = options;
  const store = reconciliationStore(coordinatorRoot);
  const { monitor } = store.read();
  await reconciliationAuthority(options, monitor);
  return store.update((state) => {
    if (!sameMonitor(monitor, state.monitor)) throw new Error('Coordinator monitor generation changed');
    const { pending } = state;
    if (command === 'ack' && state.acknowledged.some((ack) => ack.id === id)) {
      print(`Already acknowledged ${id}.`);
    } else if (pending?.id !== id) {
      print(`Batch ${id} is not pending.`);
      return 4;
    } else if (command === 'batch') {
      print(JSON.stringify(pending));
    } else {
      // The watcher reports once per quiet window, and one turn can have several windows.
      const observations = pending.observations.filter((item) => item.fact !== FORWARD_QUIET_FACT);
      state.acknowledged.push({ id, observations, digest: batchDigest(pending) });
      trimAcknowledgments(state);
      state.pending = state.next;
      state.next = null;
      return `Acknowledged ${id}.`;
    }
    return 0;
  }).then((result) => {
    if (typeof result !== 'string') return result;
    print(result);
    return 0;
  });
}

async function notifyJudgment(options, store, expected) {
  const { wallNow = Date.now, hc, parent, print } = options;
  const recipient = await reconciliationAuthority(options, expected);
  if (recipient.status === 'blocked' || (STATUS_GATED.has(expected.runtime) && !['idle', 'done', 'working'].includes(recipient.status))) return;
  // A crash after the send may have delivered it. Reconcile again before retrying this same revision.
  const id = await store.update(({ monitor, pending }) => {
    checkMonitor(monitor, expected, wallNow());
    if (!pending || pending.delivery === 'sent') return;
    pending.delivery = 'uncertain';
    return pending.id;
  });
  if (!id) return;
  let reply;
  try {
    reply = await hc(['send', parent, `Fabraik judgment batch ${id}.`]);
  } catch {
    print(`Delivery of judgment batch ${id} is uncertain.`);
    return;
  }
  await store.update(({ monitor, pending }) => {
    checkMonitor(monitor, expected, wallNow());
    if (pending?.id === id) pending.delivery = reply.code === 0 ? 'sent' : reply.code === 9 ? 'unsent' : 'uncertain';
  });
}

// Only a complete post-sweep absence settles a stopped turn. A reused or unreadable address still needs judgment.
async function observationsAfterSweep(hc, signals, swept, gaps) {
  const facts = signals.filter(({ fact }) => fact !== 'ready');
  const stopped = (item) => ['done', 'idle', 'finished'].includes(item.fact) && swept.has(item.root);
  if (!facts.some(stopped)) return facts;
  try {
    const { terminals, hiddenFinished, machines } = await jobTerminalListing(hc, ['fabraik.role=job'], true);
    const addresses = new Set();
    if (hiddenFinished !== 0 || !Array.isArray(machines)) throw new Error('incomplete terminal inventory');
    for (const { address, state } of terminals) {
      forwardLocalAddress(address);
      if (addresses.has(address) || !['live', 'finished'].includes(state)) throw new Error('ambiguous terminal inventory');
      addresses.add(address);
    }
    return facts.filter((item) => {
      if (!stopped(item) || addresses.has(item.address)) return true;
      const machine = remoteMachine(item.address);
      if (!machine) return false;
      const workers = machines.filter((row) => row?.name === machine);
      return workers.length !== 1 || workers[0].state !== 'connected';
    });
  } catch (error) {
    gaps.push('Cannot verify stopped job retirement: ' + reasonOf(error));
    return facts;
  }
}

async function retainReconciliation(options) {
  const { root, commandId, login, env, print, events, wallNow = Date.now, runScope, monitorGit } = options;
  const store = reconciliationStore(root, env);
  const unavailable = (error) => print(`Reconciliation unavailable: ${oneLine(reasonOf(error))}`);
  let registered = false;
  let ready = false;
  let refreshed = false;
  let failure;
  let running;
  try {
    const loaded = monitorGit && recordedMain(monitorGit).localOid;
    if (monitorGit) verifierCommand(root, monitorGit, root, loaded);
    const { space } = await projectSpace(options);
    if (!space) throw new Error('no unambiguous Coordinator space');
    const { coordinator, runtime } = await soleCoordinator({ ...options, space: space.id });
    const expected = { address: coordinator.address, created_ms: coordinator.createdMs, runtime, space: space.id, commandId };
    const initial = { ...expected, heartbeat: wallNow(), active: false, proof: coordinator.status === 'working' ? 'working' : undefined };
    await store.update((state) => {
      if (options.reentry) {
        checkMonitor(state.monitor, expected, wallNow());
        ready = true;
      } else if (!sameMonitor(state.monitor, expected) || !freshHeartbeat(state.monitor, wallNow())) {
        state.monitor = { ...initial, current: state.monitor.current };
        if (state.pending?.delivery === 'sent') state.pending.delivery = 'uncertain';
      }
    }, options.reentry ? undefined : { version: 1, root, monitor: initial, signals: [], pending: null, next: null, acknowledged: [], reports: [], reservations: [] });
    registered = true;
    const supervise = async () => {
      let verified = false;
      const code = await startForwarder({ ...options, login: undefined, onReady: () => { verified = true; } });
      if (code !== 0 || !verified) throw new Error('supervised job notes unavailable');
    };
    await supervise();
    const watcher = async () => {
      const native = await namedForwarder(options.hc, `watch-${sha256(space.id).slice(0, 26)}`);
      const candidate = forwarderIdentity(native, expected.address, space.id);
      if (candidate.state !== 'live' || forwardMarker(await forwardScreen(options.hc, candidate.address)) !== FORWARD_READY) {
        throw new Error('job notes supervision lost');
      }
      return candidate;
    };
    const supervisor = await watcher();
    const scan = async (snapshot) => {
      const { signals } = snapshot;
      const scope = { root, repository: claimRepository(), space: space.id };
      const projects = [undefined, ...(listedProjects(root) ?? []).filter(({ coordinated }) => coordinated)];
      const outcomes = [];
      const swept = new Set();
      for (const entry of projects) {
        const project = entry?.name;
        await reconciliationAuthority(options, expected);
        checkMonitor(store.read().monitor, expected, wallNow());
        if (monitorGit) verifierCommand(root, monitorGit, root, loaded);
        const status = await runScope({ project, login, commandId });
        if (monitorGit && recordedMain(monitorGit).localOid !== loaded) {
          // Resume the same foreground command from the new checkout before dispatching another scope.
          refreshed = true;
          return;
        }
        const observed = entry ? { root: entry.path, repository: entry.repository, repositoryId: entry.repositoryId, space: space.id } : scope;
        let gap;
        if (status === 6) gap = 'GitHub quota exhausted. Follow the reported reset before resuming reconciliation.';
        else if (status !== 0 && status !== 4) gap = `${project ?? root}: reconciliation unavailable (exit ${status}).`;
        else swept.add(observed.root);
        outcomes.push({ observed, gap });
        if (status === 6) break;
      }
      const gaps = [];
      const facts = await observationsAfterSweep(options.hc, signals, swept, gaps);
      await store.update((state) => {
        checkMonitor(state.monitor, expected, wallNow());
        state.signals = state.signals.filter((entry) => !signals.some((signal) => isDeepStrictEqual(signal, entry)));
        for (const { observed, gap } of outcomes) {
          if (observeDecision(state, observed, 'scan', gap ? { gaps: [gap] } : null)) gaps.push(gap);
        }
        if (gaps.length || facts.length) {
          const scopes = [scope];
          for (const { root, repository, space } of facts) {
            const item = { root, repository, space };
            if (!scopes.some((entry) => sameScope(entry, item))) scopes.push(item);
          }
          for (const entry of scopes) {
            const observations = facts.filter((fact) => sameScope(entry, fact));
            if (observations.length || (entry === scope && gaps.length)) queueJudgment(state, entry, { observations, gaps: entry === scope ? gaps : [] });
          }
        }
      });
    };
    const tick = async (first) => {
      if (!isDeepStrictEqual(supervisor, await watcher())) throw new Error('job notes supervisor changed');
      const current = await reconciliationAuthority(options, expected);
      const snapshot = await store.update((state) => {
        const { monitor } = state;
        if (!sameMonitor(monitor, expected)) throw new Error('monitor replaced');
        if (!freshHeartbeat(monitor, wallNow())) throw new Error('stale monitor heartbeat');
        monitor.heartbeat = wallNow();
        if (!monitor.active) {
          if (current.status === 'working') monitor.proof = 'working';
          if (['idle', 'done'].includes(current.status) && monitor.proof === 'working') monitor.proof = 'alive';
        }
        return state;
      });
      if (!snapshot.monitor.active || running) return;
      const startup = !ready;
      if (startup) {
        print('reconciliation-ready');
        ready = true;
      }
      const needsScan = startup || first || snapshot.signals.length || snapshot.pending?.delivery === 'uncertain';
      if (!needsScan && snapshot.pending?.delivery !== 'unsent') return;
      const reconcile = async () => {
        if (needsScan) await scan(snapshot);
        if (!refreshed) await notifyJudgment(options, store, expected);
      };
      if (monitorGit) {
        // The foreground subscription continues to attest liveness while a scope process runs.
        running = reconcile().catch((error) => { failure = error; }).finally(() => { running = undefined; });
      } else await reconcile();
    };
    let first = true;
    for await (const line of events(['events', '--json'])) {
      const message = forwardWireLine(line);
      if (first ? message.channel !== null || !Array.isArray(message.terminals) :
        message.jsonrpc !== '2.0' || !Number.isSafeInteger(message.params?.seq)) throw malformedForward('monitor stream');
      if (failure) throw failure;
      if (refreshed) {
        checkMonitor(store.read().monitor, expected, wallNow());
        registered = false;
        return 0;
      }
      await tick(first || message.method === 'missed');
      first = false;
    }
    throw new Error('hc events ended');
  } catch (error) {
    unavailable(error);
  } finally {
    if (registered) {
      try {
        await store.update(({ monitor }) => {
          if (monitor.commandId !== commandId) return;
          monitor.active = false;
          delete monitor.proof;
          delete monitor.supervisor;
        });
      } catch (error) {
        unavailable(error);
      }
    }
    await running;
  }
  return 1;
}

const GUARD_DEPENDENCIES = new Set([...CODEX_SHARED_CONTRACTS, '.agents/factory-settings.json',
  '.agents/plugins/fabraik-guard/hooks.json', 'scripts/antigravity-guard.mjs', 'scripts/antigravity-owner-menu.mjs', 'scripts/run-log.mjs',
  ...['unsafe-git', 'checkout-context', 'factory-sync', 'home-project', 'herdr-checkout', 'merge-evidence', 'herdr-cleanup',
    'run-marks', 'run-folder', 'runtimes', 'handoff-check', 'owner-menu', 'codex-hook-adapters', 'test-output-filter',
    'job-cards', 'seat-settings', 'check-agents', 'gh-exec', 'tracker', 'run-receipt', 'herdr-binding', 'herdr-roster',
    'review-pair-native', 'review-result', 'cap-lock', 'pre-approved-run', 'board-claim', 'board-config', 'board-rules',
    'board', 'board-move', 'cli-flags', 'job-history', 'worker-home', 'child-dispatch-archive', 'child-dispatch-store',
    'child-dispatch-screen'].map((name) => `scripts/lib/${name}.mjs`),
  'scripts/lib/workflow-capabilities.json']);
const MANIFEST = '.agents/factory-manifest.json';
const diffOptions = ['--no-ext-diff', '--no-textconv', '--no-renames', '--ignore-submodules=none'];
const changedFiles = (git, base, head) => git(['diff', ...diffOptions, '--name-only', '-z', base, head]).split('\0').filter(Boolean);

/** @param {string} strategy */
function declaresManifestRebuild(strategy) {
  const sections = strategy.split(/^## Generated files[ \t]*\r?$/m);
  if (sections.length !== 2) return false;
  const generated = sections[1].split(/^#/m, 1)[0];
  if (/^[ \t]*(?:```|~~~)|<!--/m.test(generated)) return false;
  const tables = generated.match(/^\|.*(?:\r?\n\|.*)*/gm);
  if (tables?.length !== 1) return false;
  const [header, divider, ...rows] = tables[0].split(/\r?\n/);
  if (!/^\|\s*Generated file\s*\|\s*Rebuild command\s*\|\s*$/.test(header)
    || !/^\|\s*---+\s*\|\s*---+\s*\|\s*$/.test(divider)) return false;
  const entries = rows.filter((row) => row.includes(MANIFEST));
  if (entries.length !== 1) return false;
  const cells = entries[0].split('|').map((cell) => cell.trim());
  if (cells.length !== 4 || cells[1] !== '`' + MANIFEST + '`' || cells[3]) return false;
  const command = cells[2].replace(/^stage the changed `src\/` sources, then /, '');
  const script = /^`node (?!-)(?:\.\/)?((?:[\w.-]+\/)*[\w.-]+\.mjs)`$/.exec(command);
  return !!script && !script[1].split('/').some((part) => part === '.' || part === '..');
}

function hashesOnly(git, base, head, names, fetched) {
  const strategy = git(['show', `${fetched}:docs/TESTING-STRATEGY.md`]);
  if (!declaresManifestRebuild(strategy)) return false;
  if (git(['diff', '--summary', base, head, '--', MANIFEST])) return false;
  const patch = git(['diff', '-U2', '--no-color', '--no-ext-diff', '--no-textconv', base, head, '--', MANIFEST]);
  const digest = /^\s*"sha256":\s*"[0-9a-f]{64}",?\s*$/;
  let pairs = 0;
  for (const hunk of patch.split(/^@@ .* @@.*$/m).slice(1)) {
    let path;
    const lines = hunk.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.startsWith(' ')) {
        const match = /^ +"path":\s*"([^"]+)",?\s*$/.exec(line);
        // Both installed skill copies share one authored source.
        if (match) path = match[1].replace(/^\.claude\/skills\//, '.agents/skills/');
      } else if (line.startsWith('-') || line.startsWith('+')) {
        if (!path || !names.includes(`src/${path}`) || !line.startsWith('-') || !digest.test(line.slice(1))
          || !lines[i + 1]?.startsWith('+') || !digest.test(lines[++i].slice(1))) return false;
        path = undefined;
        pairs++;
      }
    }
  }
  return pairs > 0;
}

// Whether commit `head` changes only the value of `defaultJobRuntime` in the settings file `base` also holds. It compares the
// parsed objects, because effective values would hide a companion key written at its default. It throws where either side
// is missing or refused by the strict reader.
function defaultJobRuntimeOnly(git, base, head) {
  const [before, after] = [base, head].map((oid) => {
    const mode = settingsModeAt(git, oid);
    if (!mode) throw new Error('no settings file');
    const { defaultJobRuntime, ...others } = readSettingsAt(git, oid).settings;
    return { mode, defaultJobRuntime, others };
  });
  return before.mode === after.mode && before.defaultJobRuntime !== after.defaultJobRuntime && isDeepStrictEqual(before.others, after.others);
}

function activationHold(git, local, fetched) {
  if (local === fetched) return;
  const commits = git(['rev-list', '--parents', `${local}..${fetched}`]).trim().split('\n');
  for (const commit of commits) {
    const [head, base] = commit.split(' ');
    if (!FULL_COMMIT.test(base) || !FULL_COMMIT.test(head)) return 'activation cannot be resolved for an incoming commit';
    const names = changedFiles(git, base, head);
    for (const name of names) {
      const path = name.replace(/^src\//, '');
      if (name === SETTINGS_PATH && names.length === 1) {
        try {
          if (defaultJobRuntimeOnly(git, base, head)) continue;
        } catch {
          // An unreadable side proves nothing, so the hold below stands.
        }
      }
      if (GUARD_DEPENDENCIES.has(path) || /^(?:\.claude\/(?:settings[^/]*\.json$|hooks\/)|\.codex\/|\.githooks\/|scripts\/gates\/)/.test(path)) {
        return `guard activation needs judgment for ${name}`;
      }
      if (path === MANIFEST) {
        try {
          if (name === MANIFEST && hashesOnly(git, base, head, names, fetched)) continue;
        } catch {
          return 'manifest change is unreadable for activation';
        }
        return 'manifest change is structural or its hash-only proof is unavailable';
      }
    }
  }
}

function checkoutRegistry(git) {
  const records = parseWorktreeList(git(['worktree', 'list', '--porcelain', '-z']));
  if (!records) throw new Error('unreadable checkout registry');
  return records;
}

function cleanCheckout(git, head, owner) {
  const [admin, common, actual] = git(['rev-parse', '--path-format=absolute', '--absolute-git-dir', '--git-common-dir', 'HEAD']).trimEnd().split('\n');
  if (!FULL_COMMIT.test(head) || actual !== head) throw new Error('checkout HEAD changed');
  if (!sameFolder(common, join(owner, '.git'), process.platform)) throw new Error('foreign verifier checkout');
  for (const marker of ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'BISECT_LOG', 'rebase-apply', 'rebase-merge', 'sequencer', 'index.lock']) {
    if (entryAt(join(admin, marker))) throw new Error(`checkout operation in progress: ${marker}`);
  }
  if (git(['-c', 'core.fsmonitor=false', '--no-optional-locks', 'status', '--porcelain', '--untracked-files=all', '--ignore-submodules=none'])
      || /^[a-zS] /m.test(git(['ls-files', '-v', '-z']).split('\0').join('\n'))) throw new Error('checkout is dirty or has hidden index flags');
}

function verifyMain({ root, git, localOid, fetchedOid }) {
  integrationGitDir(root, git);
  const main = checkoutRegistry(git).filter(({ branch }) => branch === 'refs/heads/main');
  if (main.length !== 1 || !sameFolder(main[0].path, root, process.platform) || main[0].HEAD !== localOid
      || 'locked' in main[0] || 'prunable' in main[0] || git(['symbolic-ref', '--no-recurse', 'HEAD']).trim() !== 'refs/heads/main'
      || !FULL_COMMIT.test(fetchedOid) || git(['rev-parse', '--verify', 'refs/remotes/origin/main']).trim() !== fetchedOid) {
    throw new Error('main checkout ownership, branch or recorded commits changed');
  }
  cleanCheckout(git, localOid, root);
  if (localOid === fetchedOid) return;
  git(['merge-base', '--is-ancestor', localOid, fetchedOid]);
  const ignored = git(['ls-files', '--others', '--ignored', '--exclude-standard', '-z']).split('\0').filter(Boolean);
  if (ignored.length) {
    const incoming = changedFiles(git, localOid, fetchedOid);
    const collision = ignored.find((path) => incoming.some((name) => path === name || path.startsWith(name + '/') || name.startsWith(path + '/')));
    if (collision) throw new Error(`incoming file collides with ignored path ${collision}`);
  }
}

const PULL_FIELDS = 'number,state,isCrossRepository,baseRefName,headRefName,headRefOid,isDraft,changedFiles';

function openJobPulls(gh, repository) {
  const pulls = JSON.parse(gh(['pr', 'list', '--repo', `github.com/${repository}`, '--state', 'open', '--json', PULL_FIELDS, '--limit', '100']));
  if (!Array.isArray(pulls) || pulls.length >= 100 || new Set(pulls.map((pull) => pull?.number)).size !== pulls.length
    || pulls.some((pull) => !positiveNumber(pull?.number) || !nonempty(pull.headRefName) || pull.state !== 'OPEN'
      || typeof pull.isCrossRepository !== 'boolean' || typeof pull.isDraft !== 'boolean' || !FULL_COMMIT.test(pull.headRefOid))) {
    throw new Error('open pull request inventory incomplete');
  }
  return pulls.filter((pull) => JOB_BRANCH.test(pull.headRefName));
}

function pullPaths(gh, repository, pull) {
  const { number, changedFiles: count } = pull;
  if (pull.isCrossRepository || pull.baseRefName !== 'main' || !positiveNumber(count) || count > 3000) {
    throw new Error('unverified identity, base or file count');
  }
  const paths = new Set();
  const names = new Set();
  for (let page = 1; page <= Math.ceil(count / 100); page++) {
    const files = JSON.parse(gh(['api', '--method', 'GET', `/repos/${repository}/pulls/${number}/files?per_page=100&page=${page}`, '--hostname', 'github.com']));
    if (!Array.isArray(files) || files.length !== Math.min(100, count - names.size)) throw new Error('incomplete file count');
    for (const file of files) {
      if (!nonempty(file?.filename) || names.has(file.filename) || !nonempty(file.status)
          || (['renamed', 'copied'].includes(file.status) && !nonempty(file.previous_filename))) throw new Error('missing or duplicate file name');
      names.add(file.filename);
      paths.add(file.filename);
      if (file.previous_filename) paths.add(file.previous_filename);
    }
  }
  const after = JSON.parse(gh(['pr', 'view', String(number), '--repo', `github.com/${repository}`, '--json', PULL_FIELDS]));
  if (names.size !== count || !isDeepStrictEqual(after, pull)) throw new Error('pull identity, head or count changed');
  return { ...pull, paths: [...paths] };
}

function worktreeEvidence({ git, fetchedOid }, path, gaps, card) {
  const local = (args) => git(['-c', 'core.fsmonitor=false', '-C', path, '--no-optional-locks', ...args]);
  const readHead = () => local(['rev-parse', 'HEAD']).trim();
  const head = readHead();
  const base = local(['merge-base', 'origin/main', head]).trim();
  if (![head, base].every((oid) => FULL_COMMIT.test(oid))) throw new Error('missing worktree head or base');
  const committed = changedFiles(local, base, head);
  const modes = local(['diff', ...diffOptions, '--raw', '-z', base, head]).split('\0').filter(Boolean);
  const changes = local(['status', '--porcelain=v2', '-z', '--untracked-files=all', '--ignore-submodules=none']).split('\0').filter(Boolean);
  const hidden = local(['ls-files', '-v', '-z']).split('\0').filter((entry) => /^[a-zS] /.test(entry));
  if (hidden.length) gaps.push(`#${card}: hidden index changes`);
  try {
    if (changes.some((entry) => entry.includes(MANIFEST)) || (committed.includes(MANIFEST) && !hashesOnly(local, base, head, committed, fetchedOid))) {
      gaps.push(`#${card}: manifest overlap requires judgment`);
    }
  } catch (error) {
    gaps.push(`#${card}: manifest proof unavailable: ${reasonOf(error)}`);
  }
  if (readHead() !== head) gaps.push(`#${card}: moving worktree head`);
  return { path, head, base, committed, modes, changes, hidden };
}

function planPaths(directory, card) {
  if (!entryAt(directory)) return [];
  if (longRealpath(directory) !== directory) throw new Error('noncanonical worklog');
  const files = readdirSync(directory).filter((file) =>
    (file.startsWith(`job-${card}-`) || file.startsWith(`job_${card}-`)) && /[-.]plan(?:[-.].*)?\.md$/.test(file));
  const nested = join(directory, 'job');
  if (entryAt(nested)) {
    if (longRealpath(nested) !== nested) throw new Error('noncanonical job worklog');
    const name = `${card}-plan.md`;
    if (entryAt(join(nested, name))) files.push(join('job', name));
  }
  const plans = [];
  for (const file of files) {
    const path = join(directory, file);
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.size > RECONCILIATION_LIMIT) throw new Error('unreadable or oversized plan');
    const text = readFileSync(path, 'utf8');
    // Retain possible edits as data. Only the Coordinator judges which paths are actually in scope.
    plans.push({ path, paths: [...new Set([...text.matchAll(/`([^`\r\n]+)`/g)].map((match) => match[1]))] });
  }
  return plans;
}

function siblingEvidence(options, inventory, gh) {
  const { jobs, pulls, worktrees, gaps, scope } = inventory;
  for (const job of jobs) {
    const { card } = job;
    const path = worktrees.get(card);
    const directories = [];
    if (options.project) directories.push(join(options.coordinatorRoot, '.claude/worklog', options.project.name));
    if (path) {
      directories.push(join(path, '.claude/worklog'));
      try {
        job.worktree = worktreeEvidence(options, path, gaps, card);
      } catch (error) {
        gaps.push(`#${card}: worktree ${reasonOf(error)}`);
      }
    } else if (!job.launch) gaps.push(`#${card}: no registered local worktree, remote changes unknown`);
    job.plans = [];
    for (const directory of directories) {
      try {
        job.plans.push(...planPaths(directory, card));
      } catch (error) {
        gaps.push(`#${card}: worklog ${directory}: ${reasonOf(error)}`);
      }
    }
    job.pulls = [];
    for (const pull of pulls.filter((item) => item.headRefName === `job/${card}`)) {
      try {
        job.pulls.push(pullPaths(gh, scope.repository, pull));
      } catch (error) {
        gaps.push(`#${card}, pull #${pull.number}: ${reasonOf(error)}`);
      }
    }
  }
}

function repositoryScope(options, gate, space) {
  const { root, git, repository, project } = options;
  const origin = readOrigin({ git });
  const slug = deliveryOriginSlug(origin);
  if (repository && slug.toLowerCase() !== repository.toLowerCase()) throw new Error('clone origin differs from enrollment');
  const verified = originRepository({ git, exec: gate.gh, origin });
  if (verified.nameWithOwner.toLowerCase() !== slug.toLowerCase() || verified.defaultBranch !== 'main'
      || (project && verified.id !== project.repositoryId)) throw new Error('repository identity changed');
  return { root, space, repository: verified.nameWithOwner, repositoryId: verified.id };
}

// The board and its Ready cards (see startableCards), or a throw where they cannot be read.
function readyCards(options, { gh }) {
  const board = options.readBoard?.(gh);
  const kinds = (options.cardKinds ?? configuredCardKinds)(CONFIGURED_KINDS, board);
  if (kinds.unread) throw new Error(kinds.unread);
  const ready = startableCards(gh, options.print, board, kinds.kinds);
  if (!ready) throw new Error('unresolved board content');
  return { board, ready };
}

// The omissions of a round that `cause` stops from starting any Ready card.
const allOmitted = ({ candidates, omissions }, cause) => [...omissions, ...candidates.map(({ number }) => ({ ref: cardRef(number), reason: cause }))];

// A fixed cause, because the error can carry text Herdr or a worker supplied.
const UNREAD_WORKER_JOBS = "worker jobs unknown: this project's job records on its worker could not be read";

// The evidence one automatic round decides on. Where the project's jobs on its worker cannot be read, `unavailable` is the cause,
// which holds every Ready card and is reported for each. A placed project's Herdr calls are limited and repeat no reply's stderr.
/** @returns {Promise<Record<string, any>>} any because its jobs and pull requests are parsed replies read by name. */
async function automaticInventory(options, scope, store, gate) {
  const { root, git, project, fleet, workerReads, stateFolder, hostname } = options;
  const { gh } = gate;
  const { board, ready } = readyCards(options, gate);
  const machine = placementOf(project, fleet?.());
  const hc = machine === 'local' ? options.hc : quietHerdr('hc', workerReads.hc, PLACED_READ_MS);
  const unavailable = (cause) => ({ unavailable: cause, scope, machine, jobs: [], pulls: [], candidates: [], gaps: [cause], omissions: allOmitted(ready, cause) });
  const cards = new Map();
  const running = new Map();
  const gaps = [];
  for (const row of ready.rows.map(normalizeItem)) {
    if (!positiveNumber(row.number)) continue;
    if (cards.has(row.number)) throw new Error(`duplicate board card #${row.number}`);
    cards.set(row.number, row);
    if (row.state === 'OPEN' && ['In progress', 'In review', 'Awaiting push'].includes(row.status)) running.set(row.number, { card: row.number });
  }
  const worktrees = registeredWorktrees(root, git);
  let remote;
  try {
    remote = await placedJobs({ fleet, workerReads, project });
  } catch (error) {
    return unavailable(reasonOf(error));
  }
  const unfinished = await unfinishedJobs({ root, git, gate, board, hc, space: scope.space, hostname, worktrees, repository: scope.repository, remote });
  for (const job of unfinished) {
    if (job.detail === 'its card is closed' || cards.get(job.card)?.status === 'Backlog') continue;
    running.set(job.card, job);
  }
  const pulls = openJobPulls(gh, scope.repository);
  for (const { headRefName } of pulls) {
    const card = Number(headRefName.slice(4));
    if (!positiveNumber(card)) throw new Error('invalid job pull identity');
    const row = cards.get(card);
    if (row?.state !== 'CLOSED' && row?.status !== 'Backlog' && !running.has(card)) running.set(card, { card });
  }
  let terminals;
  try {
    const listing = await jobTerminalListing(hc, ['fabraik.role=job'], true);
    if (listing.hiddenFinished !== 0) throw new Error('incomplete terminal inventory');
    ({ terminals } = listing);
  } catch (error) {
    if (machine === 'local') throw error;
    return unavailable(UNREAD_WORKER_JOBS);
  }
  const visible = new Set();
  const liveCards = new Set();
  const remoteGaps = [];
  const readRow = async ({ address, state }, read) => {
    if (!isLive(address, state)) {
      if (state !== 'finished') throw new Error(`unknown terminal state for ${address}`);
      return;
    }
    const { record } = await readJob(read, address, true);
    const labels = record.labels;
    const remoteRow = remoteMachine(address) !== undefined;
    if (labels?.['fabraik.role'] !== 'job' || !validSpace(labels['fabraik.space'])
        || (remoteRow && labels['fabraik.repository'] !== scope.repositoryId)) throw new Error(`unknown terminal scope for ${address}`);
    if (labels['fabraik.space'] !== scope.space && labels['fabraik.repository'] !== scope.repositoryId
        && (record.cwd !== root || labels['fabraik.repository'] !== undefined) && ![...worktrees.values()].includes(record.cwd)) return;
    const card = Number(forwardCard(labels, address));
    if (!positiveNumber(record.created_ms)) throw new Error(`unknown terminal generation for ${address}`);
    visible.add(`${address}:${record.created_ms}`);
    running.set(card, { ...running.get(card), card, address, created_ms: record.created_ms, nativeStatus: record.status?.state });
    const repositoryId = labels['fabraik.repository'];
    if (remoteRow) remoteGaps.push(`#${card}: remote worktree at ${address} is unreadable locally`);
    if (repositoryId === scope.repositoryId || (repositoryId === undefined && !remoteRow && labels['fabraik.space'] === scope.space
      && (record.cwd === root || (worktrees.has(card) && record.cwd === worktrees.get(card))))) {
      liveCards.add(card);
    }
  };
  for (const row of terminals.filter(({ address }) => remoteMachine(address) === undefined)) await readRow(row, hc);
  const remoteRows = terminals.filter(({ address }) => remoteMachine(address) !== undefined);
  if (remoteRows.length) {
    // Another project's worker job must not hold this one, so only the rows this repository's own list also holds are read.
    try {
      const { records, found } = await cardRecords(workerReads.hc(WORKER_READ_MS), { repositoryId: scope.repositoryId, worker: machine === 'local' ? undefined : machine });
      if (!records) throw new Error(found);
      for (const row of remoteRows) {
        if (records.some(({ address }) => address === row.address)) await readRow(row, workerReads.hc(WORKER_READ_MS));
      }
    } catch {
      return unavailable(UNREAD_WORKER_JOBS);
    }
  }
  // Whether card `card` can no longer be underway: closed, or back in Backlog. A card off the board is read from its issue.
  const released = (card) => {
    const row = cards.get(card);
    if (row) return row.state === 'CLOSED' || row.status === 'Backlog';
    return JSON.parse(gh(['issue', 'view', String(card), '--repo', scope.repository, '--json', 'state']))?.state === 'CLOSED';
  };
  const { reservations } = store.read();
  const settled = new Set();
  for (const reservation of reservations) {
    const { card, address, created_ms: created, repositoryId, launch } = reservation;
    if (repositoryId !== scope.repositoryId) continue;
    const accounted = address ? visible.has(`${address}:${created}`) : liveCards.has(card);
    if (accounted || released(card)) {
      settled.add(launch);
      continue;
    }
    running.set(card, { ...running.get(card), ...reservation });
    if (!address) gaps.push(`#${card}: launch outcome uncertain`);
  }
  if (settled.size) await store.update((state) => {
    state.reservations = state.reservations.filter(({ launch }) => !settled.has(launch));
  });
  // A launch journal is the reservation of a start on a worker. Its name alone gives the card, so an unreadable one holds too.
  for (const { path, card: name } of standingLaunches(stateFolder)) {
    const card = Number(name);
    if (path !== launchJournalPath(stateFolder, scope.repositoryId, name) || liveCards.has(card) || released(card)) continue;
    running.set(card, { ...running.get(card), card });
    gaps.push(`#${card}: launch outcome uncertain`);
  }
  const numbers = [...new Set([...ready.candidates.map(({ number }) => number), ...running.keys()])];
  const details = fetchCardDetails(gh, numbers, undefined, board);
  gate.check();
  const omissions = [...ready.omissions];
  const candidates = [];
  for (const candidate of ready.candidates) {
    const { number } = candidate;
    const detail = details.get(number);
    const missing = detail?.unavailable ?? detail?.commentsUnavailable;
    if (!detail || missing != null) {
      const reason = `owner comments unreadable: ${missing ?? 'missing details'}`;
      omissions.push({ ref: cardRef(number), reason });
      gaps.push(`#${number}: ${reason}`);
    } else if (detail.comments.some((comment) => comment.trimStart().startsWith('Needs owner:'))) {
      omissions.push({ ref: cardRef(number), reason: 'Needs owner: outstanding on-card hold' });
    } else if (running.has(number)) {
      omissions.push({ ref: cardRef(number), reason: 'job underway' });
    } else candidates.push({ ...candidate, body: detail.body });
  }
  if (candidates.length) gaps.push(...remoteGaps);
  const jobs = [...running.values()].map((job) => {
    const detail = details.get(job.card);
    if (!detail || detail.unavailable || detail.commentsUnavailable) gaps.push(`#${job.card}: card details unavailable`);
    const row = cards.get(job.card);
    return { ...job, title: row?.title, status: row?.status, body: detail?.body };
  });
  return { scope, machine, candidates, jobs, gaps, omissions, worktrees, pulls };
}

function automaticStart(options, scope, store, gate, inventory) {
  const { hc, parent, monitor, wallNow = Date.now, git, fleet, cap, now } = options;
  const card = inventory.candidates[0].number;
  const launch = randomUUID();
  const reservation = { ...scope, card, launch };
  let placed;
  const verify = (state) => {
    checkMonitor(state.monitor, monitor, wallNow());
    if (state.reservations.some((entry) => entry.repositoryId === scope.repositoryId)) throw new Error('a sibling launch is reserved');
  };
  return {
    // A start on a worker gives its own `limited` Herdr runners, because it holds the cap lock through this.
    recheck: async (limited) => {
      const current = { ...options, ...limited };
      const lead = fleet?.();
      if (placementOf(options.project, lead) !== inventory.machine) throw new Error('project placement changed');
      if (!isDeepStrictEqual(repositoryScope(options, gate, scope.space), scope)) throw new Error('repository changed');
      const fresh = await automaticInventory(current, scope, store, gate);
      if (fresh.unavailable) throw new Error(fresh.unavailable);
      if (fresh.jobs.length || !isDeepStrictEqual(fresh.candidates[0], inventory.candidates[0])) throw new Error('sibling inventory, owner hold or board order changed');
      // A worker's own cap was counted before this recheck.
      const limit = inventory.machine === 'local' ? lead?.cap ?? cap() : 'off';
      if (limit !== 'off') {
        const taken = await placesTaken(hc, now, options.proveCodexProcess);
        const outstanding = store.read().reservations.filter((entry) => !taken.some(({ record }) =>
          record.address === entry.address && record.created_ms === entry.created_ms));
        if (taken.length + outstanding.length >= limit) throw new Error('machine cap reached or a place is reserved');
      }
      options.verifyCode?.();
      verifyMain(options);
      if (readOrigin({ git }) !== options.origin) throw new Error('origin changed before launch');
      if (options.project && (await coordinatorTerminals({ root: options.root, herdrApp: current.herdrApp, hc: current.hc, platform: options.platform ?? process.platform })).terminals.some(({ running }) => running)) {
        throw new Error('the enrolled project now runs its own Coordinator');
      }
      await reconciliationAuthority(current, monitor);
      verify(store.read());
    },
    reserve: () => store.update((state) => {
      verify(state);
      state.reservations.push(reservation);
    }),
    confirm: async (address, args) => {
      const record = await readRecord(hc, address, 'confirm the launched job', (native) => native);
      const labels = args.filter((_, i) => args[i - 1] === '--label');
      if (record?.address !== address || record.state !== 'live' || !positiveNumber(record.created_ms) || record.parent !== parent
          || record.cwd !== options.coordinatorRoot || !record.keep || record.name !== args[args.indexOf('--name') + 1]
          || !isDeepStrictEqual(record.argv, args.slice(args.indexOf('--') + 1)) || labels.some((pair) => {
            const at = pair.indexOf('=');
            return record.labels?.[pair.slice(0, at)] !== pair.slice(at + 1);
          })) throw new Error(`#${card} launch identity could not be confirmed`);
      await store.update((state) => {
        checkMonitor(state.monitor, monitor, wallNow());
        const entry = state.reservations.find((item) => item.launch === launch);
        if (!entry) throw new Error('launch reservation disappeared');
        Object.assign(entry, { address, created_ms: record.created_ms });
      });
    },
    // A start on a worker reserves through its launch journal, so its job is kept only for this round.
    placed: (address) => { placed = { ...reservation, address }; },
    launched: () => placed ?? store.read().reservations.find((entry) => entry.repositoryId === scope.repositoryId && entry.card === card),
  };
}

async function recordRound(options, scope, inventory, store, held) {
  const { candidates, jobs, omissions, gaps } = inventory;
  const reports = [...omissions, ...candidates.map(({ number }) => ({
    ref: cardRef(number), reason: gaps.join(', ') || `overlap judgment with ${jobs.map(({ card }) => '#' + card).join(', ')}`,
  }))].map((report) => ({ ...scope, ...report }));
  await store.update((state) => {
    checkMonitor(state.monitor, options.monitor, options.wallNow());
    for (const report of reports) {
      if (!state.reports.some((entry) => isDeepStrictEqual(entry, report))) options.print(`${scope.repository} ${report.ref}: ${oneLine(report.reason)}`);
    }
    state.reports = [...state.reports.filter((report) => !sameScope(report, scope)), ...reports];
    const target = options.localOid === options.fetchedOid ? '' : options.fetchedOid;
    if (observeDecision(state, scope, 'round', held ? inventory : null, target)) queueJudgment(state, scope, inventory);
  });
}

// Entry after the target-code sweep. Moving main ends this process's round.
export async function reconcileRound(input) {
  const options = { wallNow: Date.now, workerReads: { hc: () => input.hc, clock: () => performance.now() }, stateFolder: leadStateFolder(input.env), ...input };
  const { root, coordinatorRoot, monitor, git, localOid, fetchedOid, print, wallNow } = options;
  const store = reconciliationStore(coordinatorRoot, options.env);
  const gate = trackerGate(options.rawGh);
  let scope = { root, space: monitor.space, repository: options.repository ?? claimRepository() };
  const unavailable = (reason) => {
    print(`Reconciliation unavailable: ${oneLine(reason)}`);
    return 1;
  };
  const authorize = async () => {
    await reconciliationAuthority(options, monitor);
    checkMonitor(store.read().monitor, monitor, wallNow());
    options.verifyCode?.();
  };
  try {
    await authorize();
    const { space } = await projectSpace(options);
    if (!space) throw new Error('project space unavailable');
    scope.space = space.id;
    const homeGit = options.homeGit ?? ((args) => execFileSync('git', args, {
      cwd: coordinatorRoot, encoding: 'utf8', env: { ...gitEnvironment(), GIT_NO_REPLACE_OBJECTS: '1' }, stdio: 'pipe',
    }));
    const activation = () => {
      if (root !== coordinatorRoot) {
        const target = homeGit(['rev-parse', 'origin/main']).trim();
        const homeHold = activationHold(homeGit, homeGit(['rev-parse', 'main']).trim(), target);
        if (homeHold) return `Home ${target}: ${homeHold}`;
      }
      return activationHold(git, localOid, fetchedOid);
    };
    const hold = activation();
    if (hold) {
      await recordRound(options, scope, { jobs: [], candidates: [], omissions: [], gaps: [hold] }, store, true);
      print(`Reconciliation held: ${hold}`);
      return 4;
    }
    verifyMain(options);
    if (localOid !== fetchedOid) {
      const lines = [];
      /** @type {string | undefined} */
      let workerUnknown;
      const result = await (options.followMain ?? followMain)({ ...options, gh: gate.gh,
        print: (line) => { print(line); lines.push(line); },
        onWorkerUnknown: (cause) => { workerUnknown = cause; },
        recheckAuthority: () => reconciliationAuthority(options, monitor),
        recheckMain: () => {
          checkMonitor(store.read().monitor, monitor, wallNow());
          options.verifyCode?.();
          verifyMain(options);
          const reason = activation();
          if (reason) throw new Error(reason);
        } });
      if (gate.ended(print)) return HELD_EXIT;
      if (result !== 0) {
        const reason = lines.join(' ') || `root update ${result === 7 ? 'held' : 'unavailable'}`;
        let omissions = [];
        if (workerUnknown) {
          try {
            omissions = allOmitted(readyCards(options, gate).ready, workerUnknown);
          } catch {
            // The hold is recorded without its cards.
          }
          if (gate.ended(print)) return HELD_EXIT;
        }
        await recordRound(options, scope, { jobs: [], candidates: [], omissions, gaps: [reason] }, store, true);
        if (result !== 7) return unavailable(reason);
        print(`Reconciliation held: ${reason}`);
        return 4;
      }
      verifyMain({ ...options, localOid: fetchedOid });
      return 0;
    }
    scope = repositoryScope(options, gate, space.id);
    options.origin = readOrigin({ git });
    const inventory = await automaticInventory(options, scope, store, gate);
    const { candidates, jobs, gaps, omissions } = inventory;
    if (!jobs.length && candidates.length) {
      const card = candidates[0].number;
      const reasons = [];
      const automatic = automaticStart(options, scope, store, gate, inventory);
      const result = await startJob({ ...options, card, automatic, print: (line) => { reasons.push(line); print(line); } });
      if (result === HELD_EXIT || gate.ended(print)) return HELD_EXIT;
      if (result !== 0) {
        gaps.push(reasons.join(' ') || `#${card}: launch unavailable`);
      } else {
        candidates.shift();
        const launched = automatic.launched();
        if (!launched?.address) throw new Error(`#${card} launch unconfirmed`);
        jobs.push(launched);
      }
    }
    if (jobs.length && candidates.length) siblingEvidence(options, inventory, gate.gh);
    if (gate.ended(print)) return HELD_EXIT;
    const held = gaps.length || candidates.length || omissions.some(({ reason }) => reason === 'parked');
    await recordRound(options, scope, inventory, store, held);
    if (held) {
      print(`Reconciliation held: ${gaps.join(' ') || (candidates.length ? 'sibling overlap needs judgment' : 'parked card needs judgment')}`);
      return 4;
    }
    print('Reconciliation complete.');
    return 0;
  } catch (error) {
    if (gate.ended(print)) return HELD_EXIT;
    try {
      await recordRound(options, scope, { jobs: [], candidates: [], omissions: [], gaps: [reasonOf(error)] }, store, true);
    } catch (failure) {
      return unavailable(`${reasonOf(error)}; ${reasonOf(failure)}`);
    }
    return unavailable(reasonOf(error));
  }
}

function verifierCommand(home, git, path, target) {
  const reader = (args) => git(['-C', path, ...args]);
  if (longRealpath(path) !== path) throw new Error('noncanonical verifier checkout');
  cleanCheckout(reader, target, home);
  const command = join(path, 'scripts', 'coordinator.mjs');
  if (longRealpath(command) !== command || !/^100(?:644|755) blob /.test(reader(['ls-tree', target, '--', 'scripts/coordinator.mjs']))
      || !readFileSync(command, 'utf8').includes('reconcile')) throw new Error('verified reconciliation command unavailable');
  return command;
}

function recordedMain(git) {
  const [localOid, fetchedOid] = git(['rev-parse', 'refs/heads/main^{commit}', 'refs/remotes/origin/main^{commit}']).trim().split('\n');
  if (![localOid, fetchedOid].every((id) => FULL_COMMIT.test(id))) throw new Error('main commit unreadable');
  return { localOid, fetchedOid };
}

/** @returns {Promise<number>} */
async function runReconciliationProcess(command, { project, login, commandId }, revision = '', refresh = false) {
  const args = [refresh ? 'forward' : 'reconcile', ...(project ? ['--project', project] : []), '--login', login];
  const child = spawn(process.execPath, [command, ...args], { stdio: ['ignore', 'inherit', 'inherit'],
    env: { ...process.env, FABRAIK_RECONCILE_COMMAND: commandId, FABRAIK_RECONCILE_REVISION: revision, GIT_NO_REPLACE_OBJECTS: '1' } });
  return await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code) => resolve(code ?? 1));
  });
}

// The runtime retains one foreground command. After an update it waits for the new observer, keeping its ancestry.
export async function monitorCoordinator(options) {
  const { root, monitorGit, login } = options;
  const inherited = process.env.FABRAIK_RECONCILE_COMMAND;
  const commandId = inherited ?? randomUUID();
  const runScope = (scope) => runReconciliationProcess(join(root, 'scripts', 'coordinator.mjs'), scope);
  let result = await retainReconciliation({ ...options, runScope, commandId, reentry: !!inherited });
  if (inherited) return result;
  while (result === 0) {
    const { localOid, fetchedOid } = recordedMain(monitorGit);
    verifyMain({ root, git: monitorGit, localOid, fetchedOid });
    const command = verifierCommand(root, monitorGit, root, fetchedOid);
    result = await runReconciliationProcess(command, { login, commandId, project: undefined }, '', true);
  }
  return result;
}

// The old process only selects a checkout and waits. In particular it never reads the board after advancing main.
/** @param {{ worker: WorkerAdapter, root: string, herdrApp: HerdrCommand, hc: HerdrCommand, parent: string | undefined, print: (line: string) => void,
 *   proveCodexProcess: (proof: { native: Record<string, unknown>, codexHome: string, thread: string }) => unknown }
 *   & Record<string, any>} options any because the other options are the command's injected seams, read by name. */
export async function reconcileCoordinator(options) {
  const { coordinatorRoot: home, homeGit, git, root, project, login, print } = options;
  const store = reconciliationStore(home);
  const { monitor } = store.read();
  const { commandId } = monitor;
  const request = { login, project: project?.name, commandId };
  const revision = process.env.FABRAIK_RECONCILE_REVISION;
  const authorize = async () => {
    await reconciliationAuthority(options, monitor);
    checkMonitor(store.read().monitor, monitor, Date.now());
    if (process.env.FABRAIK_RECONCILE_COMMAND && process.env.FABRAIK_RECONCILE_COMMAND !== commandId) throw new Error('monitor replaced');
  };
  await authorize();
  integrationGitDir(home, homeGit);
  if (project) integrationGitDir(root, git);
  if (!revision) {
    const origin = readOrigin({ git });
    const slug = deliveryOriginSlug(origin);
    if (slug.toLowerCase() !== (options.repository ?? claimRepository()).toLowerCase()) throw new Error('board and origin repository differ');
    git(['fetch', '--no-prune', 'origin', 'main']);
    const refs = recordedMain(git);
    const target = project ? recordedMain(homeGit).fetchedOid : refs.fetchedOid;
    const registry = checkoutRegistry(homeGit);
    const jobs = new Set(registeredWorktrees(home, homeGit).values());
    let verifier;
    let created;
    let result;
    for (const record of registry) {
      if (record.HEAD !== target || 'locked' in record || 'prunable' in record || jobs.has(record.path)
          || (record.path !== home && !('detached' in record))) continue;
      try {
        verifierCommand(home, homeGit, record.path, target);
        verifier = record.path;
        break;
      } catch {
        // Leave an ineligible checkout intact and try the next registered checkout.
      }
    }
    try {
      if (!verifier) {
        await authorize();
        verifier = join(longRealpath(tmpdir()), `fabraik-verifier-${randomUUID()}`);
        homeGit(['-c', 'core.hooksPath=', 'worktree', 'add', '--detach', verifier, target]);
        created = verifier;
      }
      const invoke = async (directory, versions) => {
        await authorize();
        const command = verifierCommand(home, homeGit, directory, target);
        return await runReconciliationProcess(command, request, JSON.stringify({ ...versions, target, origin }));
      };
      result = await invoke(verifier, refs);
      if (result === 0 && refs.localOid !== refs.fetchedOid) {
        verifyMain({ root, git, ...refs, localOid: refs.fetchedOid });
        result = await invoke(home, { ...refs, localOid: refs.fetchedOid });
      }
    } finally {
      if (created) {
        try {
          await authorize();
          verifierCommand(home, homeGit, created, target);
          homeGit(['worktree', 'remove', created]);
        } catch (error) {
          print(`Reconciliation unavailable: verifier preserved at ${created}: ${reasonOf(error)}`);
          result = 1;
        }
      }
    }
    return result;
  }
  const { localOid, fetchedOid, target, origin } = JSON.parse(revision);
  const path = resolve(import.meta.dirname, '..', '..');
  const verifyCode = () => {
    const current = recordedMain(homeGit);
    if (current.fetchedOid !== target || origin !== readOrigin({ git })
        || (options.repository ?? claimRepository()).toLowerCase() !== deliveryOriginSlug(origin).toLowerCase()) {
      throw new Error('verified Coordinator revision or repository changed');
    }
    verifierCommand(home, homeGit, path, target);
    if (!isDeepStrictEqual(project ? recordedMain(git) : current, { localOid, fetchedOid })) throw new Error('recorded main refs changed');
  };
  const recheck = async () => {
    await authorize();
    verifyCode();
    checkMonitor(store.read().monitor, monitor, Date.now());
  };
  await recheck();
  const reasons = [];
  const report = (line) => { print(line); reasons.push(line); };
  const sweep = await sweepCoordinator({ ...options, root: home, project: project?.name, git: homeGit, recheck, print: report });
  if (sweep !== 0) {
    const reason = reasons.join(' ') || 'incomplete sweep';
    const scope = { root, repository: options.repository ?? claimRepository(), space: (await projectSpace(options)).space?.id ?? monitor.space };
    await store.update((state) => {
      checkMonitor(state.monitor, monitor, Date.now());
      const evidence = { gaps: [reason] };
      if (observeDecision(state, scope, 'round', evidence, fetchedOid)) queueJudgment(state, scope, evidence);
    });
    print(`Reconciliation ${sweep === 4 ? 'held' : 'unavailable'}: ${reason}`);
    return sweep;
  }
  await recheck();
  // An enrolled project's sweep may use the isolated Home verifier while Home activation holds all fresh starts.
  if (project && recordedMain(homeGit).localOid !== target) {
    const scope = { root, repository: options.repository, space: (await projectSpace(options)).space?.id ?? monitor.space };
    const cause = 'Home main has not advanced to the verified target';
    await store.update((state) => {
      checkMonitor(state.monitor, monitor, Date.now());
      const evidence = { gaps: [cause] };
      if (observeDecision(state, scope, 'round', evidence, target)) queueJudgment(state, scope, evidence);
    });
    print(`Reconciliation held: ${cause}`);
    return 4;
  }
  let supervised = false;
  const code = await startForwarder({ ...options, login: undefined, project: project?.name, onReady: () => { supervised = true; } });
  if (code !== 0 || !supervised) throw new Error('job notes supervision unavailable');
  return await reconcileRound({ ...options, monitor, localOid, fetchedOid, verifyCode });
}
