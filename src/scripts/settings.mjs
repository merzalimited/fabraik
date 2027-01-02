#!/usr/bin/env node
// settings.mjs — saves a batch of Tier 2 project settings changes straight to the remote's main, proposes a batch held
// for the owner as a draft pull request, reports where such a pull request stands, writes the owner's approval of a pull
// request's settings change past Tier 2, prints the security profile of an enrolled project's job, or saves this
// machine's Herdr job cap to its lead file.
// `state`: reads the shared cap, fetches origin's main, then prints one JSON line, `{ readAt, cap, schema, project }`: the cap,
// or `{ "problem": <cause> }` where it cannot be read, the settings schema and fetched main's project settings and seat
// values, with `choices`: each value the Queue panel offers that main does not already hold, as `{ key, value, tier,
// direction }` from the classifier, null for the key left out. An enrolled clone with neither settings nor manifest
// prints `{ readAt, cap, project: { homeGoverned: true } }`. Exit 0 when printed; 1, with only `{ cap }` on
// stdout, when main cannot be fetched or read, the reason on stderr.
// No refusal quotes the lead file or the settings file, which can hold a private value pasted into the wrong field.
// `main`, `state`, `pull`, `undo` and `status` take `--project=<name> --clone=<path>` together, to act on that enrolled
// project's clone of the working Home in place of this one. They then run none of the project's code but the pre-push hook
// and push gate that judge a `main` save: its hooks are off, this copy's classifier judges a pull request's change in
// place of its main's, and the `status` and `undo` commands they print carry the pair. A clone whose origin git sends
// to another repository than the listed one, by a URL rewrite, exits 1 before any fetch or write.
// `main`: settings-save.mjs owns the save. Step lines go to stderr; stdout is exactly `Saved to main as <commit>` or
// `Nothing to save`. Exit 0 when saved or nothing changes; 1 when the batch is refused, the save fails or its landing
// cannot be confirmed, the reason on stderr.
// `pull`: settings-save.mjs owns the proposal, with no seat address. Step lines go to stderr; stdout lists each
// change and its effect, then one outcome. Exit 0 when the draft pull request is opened and its head read back; 1 when the batch is refused, the push fails, or no pull request or head is confirmed.
// `undo`: settings-save.mjs owns the undo of one tightening a `main` save recorded, which that save names on stderr; the
// commit must be a one-parent commit of main's history whose `Settings-Prior` lines are genuine tightenings main still
// holds. It opens a draft pull request restoring only those keys' prior values, with the pull's outcomes and exit codes;
// 1, with the reason on stderr and nothing pushed, where the commit is no such receipt.
// `status`: reads pull request <n> of origin's repository, based on main, through origin pinned as `pull` pins it and main
// fetched now, never moving origin/main, and fetches its head into a private ref, which must be the head GitHub reports.
// settingsProposal in settings-state.mjs measures its change. stdout lists each changed key's old and new value, then
// `Pull request #<n>: <status>`: pending with its hold (owed or approved with its head and policy, none or unknown), applied,
// merged-not-read-back or closed, exit 0; or no-settings-change, exit 1. For an enrolled project whose own main carries a
// settings classifier other than this copy's, the hold is unknown, no approval is read, and the pending line is followed by
// one line saying that main decides whether an approval is needed. It prints no approval command. A failed or
// refused read exits 1 with the reason on stderr and nothing on stdout; a private ref it could not remove is named on
// stderr and turns the exit to 1. With `--json`, stdout is one line in place of that text, with the same exit codes:
// `{ number, url, state, hold, changes }`, where `url` is built from origin and <n>, `state` is the status, `hold` is
// owed, approved, none or unknown, or null where the pull request is not pending, and `changes` lists `{ key, from, to }`.
// `status --json` alone fetches nothing and prints `{ "repository", "pulls": [<n>, ...] }`, `repository` being
// `https://<host>/<owner>/<name>` as the links above are built, and the numbers newest first: the open pull requests from
// origin's repository into main whose branch is one `pull` names. Exit 1, with nothing on stdout, where GitHub's list
// cannot be read or is not whole.
// `approve-settings`: approveSettings in merge-evidence.mjs writes the fabraik/owner-settings commit status on <head>
// only where open pull request <n> of origin's repository is at <head>, based on main, and carries a settings change past
// Tier 2 whose policy, as fetched main gives it now, is <base>, and, where `--url=<pull request URL>` is given, whose URL is that one, and not where that approval is already the latest. Exit 0
// when written or already the latest, the line on stdout; 1 when refused, the reason as one line on stderr.
// `profile`: jobSecurityProfile in home-project.mjs owns the value, for the job of the enrolled project `<name>` on
// `job/<N>`, read at the job's own base and the working Home's main, fetched now with hooks off. It fetches nothing in the
// project's clone. Exit 0 with the project's line and the profile line on stdout; 1 with the one unresolved line, its fixed
// cause quoting no settings; 2 with nothing on stdout and the reason on stderr where the Home does not admit the project or
// clone, or not exactly one worktree is on that branch.
// `machine`: the cap, under the coordinator's cap lock, is a whole number from 1, or `off`, which skips the running-place
// count; a running coordinator applies it at its next start. Exit 0 when saved; 1 when this repository has Herdr off or
// lacks the Herdr add-on's files, or the save failed, the reason on stdout.
// Each exits 2 on a bad argument, before any file is read, the reason and usage on stderr.
// Run: node scripts/settings.mjs state | main <key>=<value|default>... | pull <key>=<value|default>...
//   | undo <40 lowercase hex> | status [--json] --pull=<n> | status --json | approve-settings --pull=<n> --head=<40 lowercase hex> --base=<64 lowercase hex> [--url=<pull request URL>] [--project=<name> --clone=<path>]
//   | profile --project=<name> --clone=<path> --issue=<N> | machine cap=<whole number from 1|off>

import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { gitEnvironment } from './lib/factory-sync.mjs';
import { runGh } from './lib/gh-exec.mjs';
import { ENROLLED_PROJECT_MARKER, enrolledProject, fetchedMainEnvironment, fetchedMainGit, homeProjectUse, jobSecurityProfile, jobWorktree, projectBase, workingHome } from './lib/home-project.mjs';
import { approveSettings, COMMIT_TEXT, defaultRunner, originRepository, PULL_URL, readSettingsAt } from './lib/merge-evidence.mjs';
import { ghExecutable, gitExecutable } from './lib/posix-shell.mjs';
import { fetchHomeCommit } from './lib/resume-start.mjs';
import { RUNTIMES, SETTINGS_PATH, treeSettings } from './lib/runtimes.mjs';
import { fetchPinned, gitSteps, NO_HOOKS, openSettingsPull, ownedRun, parseChanges, saveToMain, undoSettingsSave } from './lib/settings-save.mjs';
import { SETTINGS_SCHEMA, leadFilePath, parseCap, projectChoices, readCap, readPanelProject, settingsProposal, writeCap } from './lib/settings-state.mjs';

const USAGE = [
  'usage: node scripts/settings.mjs main <key>=<value|default> | seat.<runtime>.<seat>.<setting>=<value|default> ... [--project=<name> --clone=<path>]',
  'usage: node scripts/settings.mjs state [--project=<name> --clone=<path>]',
  'usage: node scripts/settings.mjs pull <key>=<value|default> ... [--project=<name> --clone=<path>]',
  'usage: node scripts/settings.mjs undo <40 lowercase hex> [--project=<name> --clone=<path>]',
  'usage: node scripts/settings.mjs status [--json] --pull=<n> [--project=<name> --clone=<path>]',
  'usage: node scripts/settings.mjs status --json [--project=<name> --clone=<path>]',
  'usage: node scripts/settings.mjs approve-settings --pull=<n> --head=<40 lowercase hex> --base=<64 lowercase hex> [--url=<pull request URL>] [--project=<name> --clone=<path>]',
  'usage: node scripts/settings.mjs profile --project=<name> --clone=<path> --issue=<N>',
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

// Fetched main's settings and judged choices or its Home-governed marker. Fetch with hooks off for an enrolled
// clone. A reader's refusal can quote the settings
// file, so a fixed sentence naming the file stands in for it. A fetch that outruns `fetchTimeoutMs` is a failed fetch, so
// the reader still prints the cap inside the queue's own deadline.
function fetchedProject(root, fetchTimeoutMs, enrolled) {
  const executable = gitExecutable();
  if (!executable) throw new Error('found no git.exe in an absolute PATH entry');
  const fetched = spawnSync(executable, [...(enrolled ? NO_HOOKS : []), 'fetch', '--no-tags', 'origin', '+refs/heads/main:refs/remotes/origin/main'],
    { cwd: root, env: { ...gitEnvironment(), GIT_NO_LAZY_FETCH: '1' }, stdio: 'ignore', timeout: fetchTimeoutMs });
  if (fetched.error || fetched.status !== 0) throw new Error('main could not be fetched from origin');
  try {
    const project = readPanelProject({ root, enrolled });
    return project === null ? { project: { homeGoverned: true } }
      : { schema: SETTINGS_SCHEMA, project: { ...project.snapshot, choices: projectChoices(project) } };
  } catch {
    throw new Error(`the settings on fetched main cannot be read; repair ${SETTINGS_PATH} there through a pull request`);
  }
}

// The shared cap and fetched main's project state as one JSON line. The cap is read first and apart: one that cannot be
// read is its problem, a fixed sentence naming the lead file, since the reader's refusal can quote it; a project that
// cannot be read prints the cap alone before the throw.
function printState(root, env, print, fetchTimeoutMs, enrolled) {
  const lead = leadFilePath(env);
  let cap;
  try {
    cap = readCap(lead);
  } catch {
    cap = { problem: `${lead} cannot be read: make it a readable JSON object whose cap is a whole number from 1, or "off"` };
  }
  let state;
  try {
    state = fetchedProject(root, fetchTimeoutMs, enrolled);
  } catch (error) {
    print(JSON.stringify({ cap }));
    throw error;
  }
  print(JSON.stringify({ readAt: new Date().toISOString(), cap, ...state }));
}

const COMMIT = new RegExp(`^${COMMIT_TEXT}$`);
const PULL_STATES = ['OPEN', 'CLOSED', 'MERGED'];

// Whether `text` is a positive pull request number a JavaScript number holds exactly.
const isPullNumber = (text) => /^[1-9]\d*$/.test(text ?? '') && Number.isSafeInteger(Number(text));

// The `approve-settings` request, or null for any other shape: a positive pull request number a JavaScript number holds
// exactly, a head of 40 lowercase hex and a settings policy of 64 lowercase hex, and optionally the pull request URL the owner was
// shown, with no other option or operand.
function readApproval(args) {
  let values;
  try {
    values = parseArgs({ args, options: { pull: { type: 'string' }, head: { type: 'string' }, base: { type: 'string' }, url: { type: 'string' } }, strict: true, allowPositionals: false }).values;
  } catch {
    return null;
  }
  const { pull, head, base, url } = values;
  if (!isPullNumber(pull) || !/^[0-9a-f]{40}$/.test(head ?? '') || !/^[0-9a-f]{64}$/.test(base ?? '')) return null;
  if (url !== undefined && !PULL_URL.test(url)) return null;
  return { pull: Number(pull), head: /** @type {string} */ (head), base: /** @type {string} */ (base), url };
}

// The `status` request, `{ pull, json }`, or null for any other shape: `--pull=<n>`, `--json` or both, with no other option
// or operand. `pull` is undefined for `--json` alone.
function readStatus(args) {
  let values;
  try {
    values = parseArgs({ args, options: { pull: { type: 'string' }, json: { type: 'boolean', default: false } }, strict: true, allowPositionals: false }).values;
  } catch {
    return null;
  }
  const { pull, json } = values;
  if (pull === undefined) return json ? { pull, json } : null;
  return isPullNumber(pull) ? { pull: Number(pull), json } : null;
}

// origin's repository as `gh` reads it, at the GitHub host origin names, or a thrown line where origin names none.
function githubRepository({ git, gh, origin }) {
  const repository = originRepository({ git, exec: gh, origin });
  const { host, nameWithOwner } = repository;
  if (host === undefined) throw new Error(`origin names no GitHub host for ${nameWithOwner}`);
  return { ...repository, host };
}

// The branch `pull` pushes, and the rows asked of GitHub: a full page may not be the whole list.
const PULL_BRANCH = /^settings\/[0-9a-f]{16}$/;
const LISTED_ROWS = 1000;

// The numbers of the open settings pull requests of `repository` into main, newest first, or a thrown line, quoting
// nothing from gh's reply, for a list it cannot read or that may not be whole. The rows are filtered here because
// GitHub's search index, which its own head filter reads, can lag a new pull request.
function openPulls(gh, { host, nameWithOwner }) {
  const unreadable = new Error(`the open pull requests of ${nameWithOwner} cannot be read`);
  let rows;
  try {
    rows = JSON.parse(gh(['pr', 'list', '--repo', `${host}/${nameWithOwner}`, '--state', 'open', '--base', 'main', '--limit', String(LISTED_ROWS), '--json', 'number,headRefName,isCrossRepository']));
  } catch {
    throw unreadable;
  }
  if (!Array.isArray(rows) || !rows.every((row) => Number.isSafeInteger(row?.number) && row.number > 0 && typeof row.headRefName === 'string' && typeof row.isCrossRepository === 'boolean')) throw unreadable;
  if (rows.length >= LISTED_ROWS) throw new Error(`${nameWithOwner} has ${LISTED_ROWS} or more open pull requests into main, so the list may be incomplete`);
  return rows.filter(({ headRefName, isCrossRepository }) => !isCrossRepository && PULL_BRANCH.test(headRefName)).map(({ number }) => number).sort((a, b) => b - a);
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

// The address of `repository` as the links of its pull requests are built.
const repositoryAddress = ({ host, nameWithOwner }) => `https://${host}/${nameWithOwner}`;

// The `status` read of pull request `number`, or of the open list where it is undefined, as the contract at the top of this
// file says.
function printStatus({ pull: number, json }, { root, gh, print, printError, enrolled }) {
  return ownedRun(root, printError, ({ run, git, owned }) => {
    try {
      const url = gitSteps(root, run).destination(root);
      if (number === undefined) {
        const repository = githubRepository({ git, gh, origin: url });
        print(JSON.stringify({ repository: repositoryAddress(repository), pulls: openPulls(gh, repository) }));
        return 0;
      }
      const baseline = fetchPinned(root, run, owned, url);
      const repository = githubRepository({ git, gh, origin: url });
      const pull = readPull(number, gh, repository);
      owned.head = `${owned.ref}-head`;
      let head;
      try {
        head = fetchHomeCommit((...args) => run(root, args), { source: url, ref: `refs/pull/${number}/head`, destination: owned.head });
      } catch {
        throw new Error(`the head of pull request #${number} could not be fetched from origin`);
      }
      if (head !== pull.head) throw new Error(`pull request #${number} is at ${head} on origin, not the ${pull.head} GitHub reports; run status again`);
      const { delta, status, hold } = settingsProposal({ git, exec: gh, repository, baseline, pull, enrolled });
      if (json) {
        // The link is built from the checked origin and the asked number, never read from GitHub's reply.
        print(JSON.stringify({ number, url: `${repositoryAddress(repository)}/pull/${number}`, state: status, hold: hold?.state ?? null, changes: delta }));
      } else {
        for (const { key, from, to } of delta) print(`${key}: ${JSON.stringify(from) ?? 'none'} -> ${JSON.stringify(to) ?? 'none'}`);
        let held = '';
        if (hold !== undefined) held = `; hold: ${hold.state}${hold.policy === undefined ? '' : ` at ${head}, policy ${hold.policy}`}`;
        print(`Pull request #${number}: ${status}${held}`);
        if (hold?.state === 'unknown') print('This project\'s own main decides whether an approval is needed: its settings rule differs from this release\'s.');
      }
      return status === 'no-settings-change' ? 1 : 0;
    } catch (error) {
      printError(`settings: ${/** @type {Error} */ (error).message}`);
      return 1;
    }
  }, enrolled);
}

// The `profile` request, or null for any other shape: the enrolled pair and one issue number, with no other option or
// operand.
function readProfile(args) {
  const target = takeEnrolled(args);
  const issue = target?.rest.length === 1 ? /^--issue=([1-9]\d*)$/.exec(target.rest[0])?.[1] : undefined;
  return target?.enrolled === undefined || issue === undefined ? null : { ...target.enrolled, issue };
}

// The commit the home's main is at on its origin now, or null where it cannot be fetched.
function fetchedHomeMain(home, fetchTimeoutMs) {
  const executable = gitExecutable();
  if (!executable) return null;
  const env = fetchedMainEnvironment();
  try {
    return fetchHomeCommit((...args) => spawnSync(executable, [...NO_HOOKS, ...args], { cwd: home, env, encoding: 'utf8', timeout: fetchTimeoutMs }));
  } catch {
    return null;
  }
}

// The runtimes the home's settings at `homeMain` name, or every runtime, which admits the fewest projects, where they
// cannot be read.
function homeRuntimes(home, homeMain) {
  if (homeMain === null) return RUNTIMES;
  try {
    return readSettingsAt(fetchedMainGit(home), homeMain).runtimes;
  } catch {
    return RUNTIMES;
  }
}

// The `profile` command, as the contract at the top of this file says. A refusal to admit the job throws.
function printProfile({ project, clone, issue }, { env, print, fetchTimeoutMs }) {
  const home = workingHome();
  const { root } = enrolledProject({ project, clone, home });
  const homeMain = fetchedHomeMain(home, fetchTimeoutMs);
  const answer = homeProjectUse({ home, find: { clone: root, runtimes: homeRuntimes(home, homeMain) } });
  if (answer.use !== 'usable') throw new Error(answer.cause);
  const { entry } = answer;
  const worktree = jobWorktree(root, issue);
  let base;
  try {
    base = projectBase(fetchedMainGit(worktree));
  } catch {
    base = null;
  }
  const { value, line } = jobSecurityProfile({ home, entry, base, homeMain, gh: ghRunner(root, env) });
  if (value !== undefined) print(`${ENROLLED_PROJECT_MARKER}${entry.name}`);
  print(line);
  return value === undefined ? 1 : 0;
}

// The commands that act on a project's main, each reading its arguments, without the enrolled pair, as its request: null
// for a usage error, or a throw naming the argument.
const PROJECT_COMMANDS = {
  state: (args) => {
    if (args.length > 0) throw new Error(`state takes no argument but --project and --clone, not ${args[0]}`);
    return {};
  },
  main: parseChanges,
  pull: (args) => {
    const changes = parseChanges(args);
    const seat = changes.find(({ proposal }) => proposal.key === 'seats');
    if (seat) throw new Error(`${seat.address} is a seat setting, which needs no pull request: save it with node scripts/settings.mjs main`);
    return changes;
  },
  undo: (args) => (args.length === 1 && /^[0-9a-f]{40}$/.test(args[0]) ? args[0] : null),
  status: readStatus,
};

/** @param {string[]} args @param {{ root?: string, env?: NodeJS.ProcessEnv, print?: (line: string) => void, printError?: (line: string) => void, printProgress?: (line: string) => void, enrolled?: (request: { project: string, clone: string }) => { root: string }, loadCapLock?: () => Promise<{ lockMachineCap: (work: () => unknown, env: NodeJS.ProcessEnv) => Promise<unknown> }>, fetchTimeoutMs?: number }} [dependencies] */
export async function main(args, {
  root = fileURLToPath(new URL('..', import.meta.url)),
  env = process.env,
  print = console.log,
  printError = console.error,
  printProgress = console.error,
  enrolled = (named) => enrolledProject({ ...named, home: workingHome() }),
  loadCapLock = () => import('./lib/cap-lock.mjs'),
  fetchTimeoutMs = FETCH_TIMEOUT_MS,
} = {}) {
  const usage = () => USAGE.forEach((line) => printError(line));
  if (Object.hasOwn(PROJECT_COMMANDS, args[0] ?? '')) {
    const target = takeEnrolled(args.slice(1));
    let request;
    try {
      if (target === null) throw new Error('--project and --clone are used together, each with a value');
      request = PROJECT_COMMANDS[args[0]](target.rest);
    } catch (error) {
      printError(/** @type {Error} */ (error).message);
      usage();
      return 2;
    }
    if (request === null) {
      usage();
      return 2;
    }
    try {
      const named = target?.enrolled;
      const folder = named ? enrolled(named).root : root;
      const project = named && { name: named.project, clone: named.clone };
      if (args[0] === 'state') {
        printState(folder, env, print, fetchTimeoutMs, named !== undefined);
        return 0;
      }
      if (args[0] === 'main') return await saveToMain(request, { root: folder, print, printError, printProgress, enrolled: project });
      const gh = ghRunner(folder, env);
      if (args[0] === 'pull') return await openSettingsPull(request, { root: folder, gh, print, printError, printProgress, enrolled: project });
      if (args[0] === 'undo') return await undoSettingsSave(request, { root: folder, gh, print, printError, printProgress, enrolled: project });
      return await printStatus(request, { root: folder, gh, print, printError, enrolled: project });
    } catch (error) {
      printError(`settings: ${/** @type {Error} */ (error).message}`);
      return 1;
    }
  }
  if (args[0] === 'approve-settings') {
    const target = takeEnrolled(args.slice(1));
    let request;
    try {
      if (target === null) throw new Error('--project and --clone are used together, each with a value');
      request = readApproval(target.rest);
    } catch (error) {
      printError(/** @type {Error} */ (error).message);
      usage();
      return 2;
    }
    if (request === null) {
      usage();
      return 2;
    }
    try {
      const named = target.enrolled;
      const folder = named ? enrolled(named).root : root;
      const baseGit = defaultRunner(gitExecutable(), 'git.exe', { cwd: folder, env });
      const git = named ? (gitArgs) => baseGit([...NO_HOOKS, ...gitArgs]) : baseGit;
      approveSettings({ ...request, git, exec: ghRunner(folder, env), print });
      return 0;
    } catch (error) {
      printError(/** @type {Error} */ (error).message.replace(/\s*[\r\n]+\s*/g, ' '));
      return 1;
    }
  }
  if (args[0] === 'profile') {
    const request = readProfile(args.slice(1));
    if (request === null) {
      printError('profile takes --project, --clone and --issue together, each once with a value, and nothing else');
      usage();
      return 2;
    }
    try {
      return printProfile(request, { env, print, fetchTimeoutMs });
    } catch (error) {
      printError(`settings: ${/** @type {Error} */ (error).message}`);
      return 2;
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
