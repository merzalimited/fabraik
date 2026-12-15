#!/usr/bin/env node
// settings.mjs — saves a batch of Tier 2 project settings changes straight to the remote's main, proposes a batch held
// for the owner as a draft pull request, reports where such a pull request stands, writes the owner's approval of a pull
// request's settings change past Tier 2, or saves this machine's Herdr job cap to its lead file.
// `state`: reads the shared cap, fetches origin's main, then prints one JSON line, `{ readAt, cap, schema, project }`: the cap,
// or `{ "problem": <cause> }` where it cannot be read, the settings schema and fetched main's project settings and seat
// values. Exit 0 when printed; 1, with only `{ cap }` on stdout, when main cannot be fetched or read, the reason on stderr.
// No refusal quotes the lead file or the settings file, which can hold a private value pasted into the wrong field.
// `main` and `state` take `--project=<name> --clone=<path>` together, to act on that enrolled project's clone of the
// working Home in place of this one.
// `main`: settings-save.mjs owns the save. Step lines go to stderr; stdout is exactly `Saved to main as <commit>` or
// `Nothing to save`. Exit 0 when saved or nothing changes; 1 when the batch is refused, the save fails or its landing
// cannot be confirmed, the reason on stderr.
// `pull`: settings-save.mjs owns the proposal, of this repository's main only, with no seat address. Step lines go to
// stderr; stdout lists each change and its effect, then one outcome. Exit 0 when the draft pull request is opened and its
// head read back; 1 when the batch is refused, the push fails, or no pull request or head is confirmed.
// `undo`: settings-save.mjs owns the undo of one tightening a `main` save recorded, which that save names on stderr; the
// commit must be a one-parent commit of main's history whose `Settings-Prior` lines are genuine tightenings main still
// holds. It opens a draft pull request restoring only those keys' prior values, with the pull's outcomes and exit codes;
// 1, with the reason on stderr and nothing pushed, where the commit is no such receipt.
// `status`: reads pull request <n> of origin's repository, based on main, through origin pinned as `pull` pins it and main
// fetched now, never moving origin/main, and fetches its head into a private ref, which must be the head GitHub reports.
// settingsProposal in settings-state.mjs measures its change. stdout lists each changed key's old and new value, then
// `Pull request #<n>: <status>`: pending with its hold (owed or approved with its head and policy, or none), applied,
// merged-not-read-back or closed, exit 0; or no-settings-change, exit 1. It prints no approval command. A failed or
// refused read exits 1 with the reason on stderr and nothing on stdout; a private ref it could not remove is named on
// stderr and turns the exit to 1.
// `approve-settings`: approveSettings in merge-evidence.mjs writes the fabraik/owner-settings commit status on <head>
// only where open pull request <n> of origin's repository is at <head>, based on main, and carries a settings change past
// Tier 2 whose policy, as fetched main gives it now, is <base>, and not where that approval is already the latest. Exit 0
// when written or already the latest, the line on stdout; 1 when refused, the reason as one line on stderr.
// `machine`: the cap, under the coordinator's cap lock, is a whole number from 1, or `off`, which skips the running-place
// count; a running coordinator applies it at its next start. Exit 0 when saved; 1 when this repository has Herdr off or
// lacks the Herdr add-on's files, or the save failed, the reason on stdout.
// Each exits 2 on a bad argument, before any file is read, the reason and usage on stderr.
// Run: node scripts/settings.mjs state | main <key>=<value|default>... | pull <key>=<value|default>...
//   | undo <40 lowercase hex> | status --pull=<n> | approve-settings --pull=<n> --head=<40 lowercase hex> --base=<64 lowercase hex> | machine cap=<whole number from 1|off>

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { gitEnvironment } from './lib/factory-sync.mjs';
import { runGh } from './lib/gh-exec.mjs';
import { enrolledProject } from './lib/home-project.mjs';
import { approveSettings, COMMIT_TEXT, defaultRunner, originRepository } from './lib/merge-evidence.mjs';
import { ghExecutable, gitExecutable } from './lib/posix-shell.mjs';
import { fetchHomeCommit } from './lib/resume-start.mjs';
import { SETTINGS_PATH, treeSettings } from './lib/runtimes.mjs';
import { fetchPinned, gitSteps, openSettingsPull, ownedRun, parseChanges, saveToMain, undoSettingsSave } from './lib/settings-save.mjs';
import { SETTINGS_SCHEMA, leadFilePath, parseCap, readCap, readProjectSettings, settingsProposal, writeCap } from './lib/settings-state.mjs';

const USAGE = [
  'usage: node scripts/settings.mjs main <key>=<value|default> | seat.<runtime>.<seat>.<setting>=<value|default> ... [--project=<name> --clone=<path>]',
  'usage: node scripts/settings.mjs state [--project=<name> --clone=<path>]',
  'usage: node scripts/settings.mjs pull <key>=<value|default> ...',
  'usage: node scripts/settings.mjs undo <40 lowercase hex>',
  'usage: node scripts/settings.mjs status --pull=<n>',
  'usage: node scripts/settings.mjs approve-settings --pull=<n> --head=<40 lowercase hex> --base=<64 lowercase hex>',
  'usage: node scripts/settings.mjs machine cap=<whole number from 1|off>',
];
// The cap lock is a Herdr add-on file, so it is loaded only after the tree's settings turn Herdr on.
const CAP_LOCK = new URL('./lib/cap-lock.mjs', import.meta.url);
// Half the queue's 120 second deadline for a settings read.
const FETCH_TIMEOUT_MS = 60_000;

// gh as publication starts it, from an absolute PATH entry on Windows, never from the checkout, unless the tests'
// BOARD_TOOLKIT_GH names it.
const ghRunner = (root, env) => (env.BOARD_TOOLKIT_GH ? (ghArgs) => runGh(ghArgs, env) : defaultRunner(ghExecutable({ env }), 'gh.exe', { cwd: root, env }));

// `args` without the enrolled project's `--project=<name> --clone=<path>` pair, and that pair, or null where only one of
// them is given or either is empty.
function takeEnrolled(args) {
  const rest = args.filter((arg) => !arg.startsWith('--project=') && !arg.startsWith('--clone='));
  const named = (/** @type {string} */ option) => args.filter((arg) => arg.startsWith(`--${option}=`)).map((arg) => arg.slice(option.length + 3));
  const [project, clone] = [named('project'), named('clone')];
  if (project.length === 0 && clone.length === 0) return { rest, enrolled: undefined };
  return project.length === 1 && clone.length === 1 && project[0] !== '' && clone[0] !== '' ? { rest, enrolled: { project: project[0], clone: clone[0] } } : null;
}

// Fetched main's project settings, read from `root` after fetching origin's main. A reader's refusal can quote the settings
// file, so a fixed sentence naming the file stands in for it. A fetch that outruns `fetchTimeoutMs` is a failed fetch, so
// the reader still prints the cap inside the queue's own deadline.
function fetchedProject(root, fetchTimeoutMs) {
  const executable = gitExecutable();
  if (!executable) throw new Error('found no git.exe in an absolute PATH entry');
  const fetched = spawnSync(executable, ['fetch', '--no-tags', 'origin', '+refs/heads/main:refs/remotes/origin/main'],
    { cwd: root, env: { ...gitEnvironment(), GIT_NO_LAZY_FETCH: '1' }, stdio: 'ignore', timeout: fetchTimeoutMs });
  if (fetched.error || fetched.status !== 0) throw new Error('main could not be fetched from origin');
  try {
    return readProjectSettings({ root }).snapshot;
  } catch {
    throw new Error(`the settings on fetched main cannot be read; repair ${SETTINGS_PATH} there through a pull request`);
  }
}

// The shared cap and fetched main's project settings as one JSON line. The cap is read first and apart: one that cannot be
// read is its problem, a fixed sentence naming the lead file, since the reader's refusal can quote it; a project that
// cannot be read prints the cap alone before the throw.
function printState(root, env, print, fetchTimeoutMs) {
  const lead = leadFilePath(env);
  let cap;
  try {
    cap = readCap(lead);
  } catch {
    cap = { problem: `${lead} cannot be read: make it a readable JSON object whose cap is a whole number from 1, or "off"` };
  }
  let project;
  try {
    project = fetchedProject(root, fetchTimeoutMs);
  } catch (error) {
    print(JSON.stringify({ cap }));
    throw error;
  }
  print(JSON.stringify({ readAt: new Date().toISOString(), cap, schema: SETTINGS_SCHEMA, project }));
}

const COMMIT = new RegExp(`^${COMMIT_TEXT}$`);
const PULL_STATES = ['OPEN', 'CLOSED', 'MERGED'];

// Whether `text` is a positive pull request number a JavaScript number holds exactly.
const isPullNumber = (text) => /^[1-9]\d*$/.test(text ?? '') && Number.isSafeInteger(Number(text));

// The `approve-settings` request, or null for any other shape: a positive pull request number a JavaScript number holds
// exactly, a head of 40 lowercase hex and a settings policy of 64 lowercase hex, with no other option or operand.
function readApproval(args) {
  let values;
  try {
    values = parseArgs({ args, options: { pull: { type: 'string' }, head: { type: 'string' }, base: { type: 'string' } }, strict: true, allowPositionals: false }).values;
  } catch {
    return null;
  }
  const { pull, head, base } = values;
  if (!isPullNumber(pull) || !/^[0-9a-f]{40}$/.test(head ?? '') || !/^[0-9a-f]{64}$/.test(base ?? '')) return null;
  return { pull: Number(pull), head: /** @type {string} */ (head), base: /** @type {string} */ (base) };
}

// The `status` request's pull request number, or null for any other shape: `--pull=<n>` with no other option or operand.
function readStatus(args) {
  let pull;
  try {
    pull = parseArgs({ args, options: { pull: { type: 'string' } }, strict: true, allowPositionals: false }).values.pull;
  } catch {
    return null;
  }
  return isPullNumber(pull) ? Number(pull) : null;
}

// Pull request `number` of `repository` as GitHub reports it now, or a thrown line, quoting nothing from gh's reply, for
// one it cannot read or that is not from that repository into main.
function readPull(number, gh, { host, nameWithOwner }) {
  const label = `pull request #${number}`;
  let view;
  try {
    view = JSON.parse(gh(['pr', 'view', String(number), '--repo', `${host}/${nameWithOwner}`, '--json', 'number,state,baseRefName,headRefOid,isCrossRepository,mergedAt,mergeCommit']));
  } catch {
    throw new Error(`${label} of ${nameWithOwner} cannot be read`);
  }
  const merged = view?.state === 'MERGED';
  if (view?.number !== number || !PULL_STATES.includes(view.state) || !COMMIT.test(view.headRefOid ?? '')
    || merged !== (typeof view.mergedAt === 'string') || (merged && !COMMIT.test(view.mergeCommit?.oid ?? ''))) {
    throw new Error(`${label} of ${nameWithOwner} cannot be read`);
  }
  if (view.isCrossRepository !== false) throw new Error(`${label} is not from ${nameWithOwner}`);
  if (view.baseRefName !== 'main') throw new Error(`${label} is not based on main`);
  return { state: view.state, head: view.headRefOid, mergeCommit: merged ? view.mergeCommit.oid : undefined };
}

// The `status` read of pull request `number`, as the contract at the top of this file says.
function printStatus(number, { root, gh, print, printError }) {
  return ownedRun(root, printError, ({ run, git, owned }) => {
    try {
      const url = gitSteps(root, run).destination(root);
      const baseline = fetchPinned(root, run, owned, url);
      const repository = originRepository({ git, exec: gh, origin: url });
      if (repository.host === undefined) throw new Error(`origin names no GitHub host for ${repository.nameWithOwner}`);
      const pull = readPull(number, gh, repository);
      owned.head = `${owned.ref}-head`;
      let head;
      try {
        head = fetchHomeCommit((...args) => run(root, args), { source: url, ref: `refs/pull/${number}/head`, destination: owned.head });
      } catch {
        throw new Error(`the head of pull request #${number} could not be fetched from origin`);
      }
      if (head !== pull.head) throw new Error(`pull request #${number} is at ${head} on origin, not the ${pull.head} GitHub reports; run status again`);
      const { delta, status, hold } = settingsProposal({ git, exec: gh, repository, baseline, pull });
      for (const { key, from, to } of delta) print(`${key}: ${JSON.stringify(from) ?? 'none'} -> ${JSON.stringify(to) ?? 'none'}`);
      let held = '';
      if (hold !== undefined) held = hold.state === 'none' ? '; hold: none' : `; hold: ${hold.state} at ${head}, policy ${hold.policy}`;
      print(`Pull request #${number}: ${status}${held}`);
      return status === 'no-settings-change' ? 1 : 0;
    } catch (error) {
      printError(`settings: ${/** @type {Error} */ (error).message}`);
      return 1;
    }
  });
}

/** @param {string[]} args @param {{ root?: string, env?: NodeJS.ProcessEnv, print?: (line: string) => void, printError?: (line: string) => void, printProgress?: (line: string) => void, enrolled?: (request: { project: string, clone: string }) => { root: string }, loadCapLock?: () => Promise<{ lockMachineCap: (work: () => unknown, env: NodeJS.ProcessEnv) => Promise<unknown> }>, fetchTimeoutMs?: number }} [dependencies] */
export async function main(args, {
  root = fileURLToPath(new URL('..', import.meta.url)),
  env = process.env,
  print = console.log,
  printError = console.error,
  printProgress = console.error,
  enrolled = enrolledProject,
  loadCapLock = () => import('./lib/cap-lock.mjs'),
  fetchTimeoutMs = FETCH_TIMEOUT_MS,
} = {}) {
  const usage = () => USAGE.forEach((line) => printError(line));
  if (args[0] === 'main' || args[0] === 'state') {
    const target = takeEnrolled(args.slice(1));
    let changes;
    try {
      if (target === null) throw new Error('--project and --clone are used together, each with a value');
      if (args[0] === 'main') changes = parseChanges(target.rest);
      else if (target.rest.length > 0) throw new Error(`state takes no argument but --project and --clone, not ${target.rest[0]}`);
    } catch (error) {
      printError(/** @type {Error} */ (error).message);
      usage();
      return 2;
    }
    try {
      const folder = target?.enrolled ? enrolled(target.enrolled).root : root;
      if (args[0] === 'main') return await saveToMain(changes, { root: folder, print, printError, printProgress });
      printState(folder, env, print, fetchTimeoutMs);
      return 0;
    } catch (error) {
      printError(`settings: ${/** @type {Error} */ (error).message}`);
      return 1;
    }
  }
  if (args[0] === 'pull') {
    let changes;
    try {
      changes = parseChanges(args.slice(1));
      const seat = changes.find(({ proposal }) => proposal.key === 'seats');
      if (seat) throw new Error(`${seat.address} is a seat setting, which needs no pull request: save it with node scripts/settings.mjs main`);
    } catch (error) {
      printError(/** @type {Error} */ (error).message);
      usage();
      return 2;
    }
    return openSettingsPull(changes, { root, gh: ghRunner(root, env), print, printError, printProgress });
  }
  if (args[0] === 'undo') {
    if (args.length !== 2 || !/^[0-9a-f]{40}$/.test(args[1])) {
      usage();
      return 2;
    }
    return undoSettingsSave(args[1], { root, gh: ghRunner(root, env), print, printError, printProgress });
  }
  if (args[0] === 'status') {
    const pull = readStatus(args.slice(1));
    if (pull === null) {
      usage();
      return 2;
    }
    return printStatus(pull, { root, gh: ghRunner(root, env), print, printError });
  }
  if (args[0] === 'approve-settings') {
    const request = readApproval(args.slice(1));
    if (request === null) {
      usage();
      return 2;
    }
    try {
      approveSettings({ ...request, git: defaultRunner(gitExecutable(), 'git.exe', { cwd: root, env }), exec: ghRunner(root, env), print });
      return 0;
    } catch (error) {
      printError(/** @type {Error} */ (error).message.replace(/\s*[\r\n]+\s*/g, ' '));
      return 1;
    }
  }
  const token = args.length === 2 && args[0] === 'machine' && args[1].startsWith('cap=') ? args[1].slice('cap='.length) : undefined;
  if (token === undefined) {
    usage();
    return 2;
  }
  let value;
  try {
    value = parseCap(token);
  } catch (error) {
    printError(/** @type {Error} */ (error).message);
    usage();
    return 2;
  }
  try {
    if (!treeSettings(root).herdr) {
      print('The cap is a machine-wide Herdr setting and this repository has Herdr turned off: change it from a repository with Herdr turned on.');
      return 1;
    }
    let lock;
    try {
      lock = await loadCapLock();
    } catch (error) {
      const { code, url } = /** @type {{ code?: string, url?: string }} */ (error);
      if (code !== 'ERR_MODULE_NOT_FOUND' || url !== CAP_LOCK.href) throw error;
      print('This repository turns Herdr on but lacks the Herdr add-on\'s files: install them, then retry.');
      return 1;
    }
    await lock.lockMachineCap(() => writeCap(leadFilePath(env), value), env);
  } catch (error) {
    const { message, saved } = /** @type {Error & { saved?: boolean }} */ (error);
    print(saved ? `The cap is saved and applies at once, but ${message}, so a crash may undo it.` : message);
    return 1;
  }
  print('Saved on this machine. Applies at once.');
  return 0;
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2));
}
