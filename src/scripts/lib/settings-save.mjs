// settings-save.mjs — the settings save, `node scripts/settings.mjs main <changes>`: one batch of Tier 2 project
// settings changes landed on the remote's main as one commit, with no pull request; and the settings pull,
// `node scripts/settings.mjs pull <changes>`: one batch of project settings changes held for the owner, proposed as one
// draft pull request.
//
// A change is `<key>=<value>` for a settings key or `seat.<runtime>.<seat>.<setting>=<value>`; the value is read as
// JSON where it parses and as a string otherwise, and `default` removes the key. A later change to the same key wins.
//
// The save pins origin's one URL, refusing before any fetch, and again in its throwaway worktree before the push, a
// URL that can carry credentials or that a rewrite sends elsewhere for the fetch or the push, and fetches main from it
// into a private ref, never origin/main and with no tags. It refuses a main with no executable push gate or pre-push
// hook. It classifies the whole batch against that commit's committed settings, never the machine's, and refuses any
// change above Tier 2, naming its route, and any batch changing defaultJobRuntime beside another change, before any
// worktree or write; a batch that changes nothing saves nothing, and an adopter's change or clear of a stored seat override is a change even where the seat's effective value stays. It
// then makes a detached worktree of that commit in a reserved folder under git's common directory, whose add runs the
// checkout's own hooks unless it is an enrolled project's, writes the settings there from the pinned commit's settings
// blob, never the checked-out file, and renders them over the seat files and manifest reset to their pinned blobs (in the canonical repository it
// retunes the seat files instead, over the same reset; a defaultJobRuntime save renders nothing), checks the result is
// still Tier 2,
// and builds one commit from the written bytes over an index started from the pinned commit, with no hook and no clean
// filter, so it holds exactly those bytes on main's tree. It pushes that commit to
// main with the real pre-push hook forced on, so main's own gate judges it. It reports success only once a
// fresh fetch shows main holds the commit; a rejected push saved nothing, and a push it cannot confirm names the commit
// to look for. Every git command runs with replacement objects off.
//
// Every path removes what this save made, and only that: its worktree, its reservation and its private ref, with no
// global prune; a worktree whose registration cannot be read is reported, never deleted. Step lines go to
// `printProgress`; stdout holds only the outcome. Git's own output, origin's URL and the values the settings file holds
// are never printed.
//
// The pull pins origin's URL, reads origin's repository through gh and fetches main into its private ref as the save
// does, with no push gate check. It validates the batch once as the settings file it gives, refusing it whole, and
// commits that file alone over the pinned commit from a throwaway worktree that checks nothing out, so no filter the clone configures runs. It refuses a batch that main's classifier,
// at the pinned commit, or for an enrolled project this copy's, does not hold for the owner, and reads no GitHub status.
// It pushes the commit, with no hook, no tag and no force, to a new branch `settings/<16 hex>`, opens a draft pull request of it against main and reads its
// head back. stdout lists each changed key's old and new value with its effect, then one outcome: the pull request
// opened at its head with the status command and the approval command, or, for an adopter's structural key, the
// pointer to the update guide; a pushed branch with no confirmed pull request; or a pull request whose head could not
// be confirmed. Exit 0 only for the first.
//
// A save that tightens waitForOwner, planApproval or claudeReviewFallback records each such key's prior effective value
// as a `Settings-Prior: <key>=<JSON value>` trailer of its commit and names the undo command on stderr. The undo takes
// a commit of main's history with one parent whose trailers are all genuine tightenings, each trailer holding the value
// its parent had, while main still holds the commit's value of each key; it refuses otherwise, before any push or gh
// call, and sends only those keys' prior values through the pull, so the loosening waits for the owner.
//
// The status read, `node scripts/settings.mjs status [--json] --pull=<n>`, runs through ownedRun with the same origin pin
// and private-ref fetch, so it reads with replacement objects off and leaves no private ref. The list of open settings
// pull requests, `status --json` alone, runs through it with the origin pin and fetches nothing.
//
// Each run takes an optional `enrolled`, `{ name, clone }`: the Home's enrolled project whose clone `root` is. No code of
// that project then runs, since its clone's core.hooksPath can name a folder it commits: every git command has hooks off,
// and this copy's classifier judges in place of main's. The save's one push is the exception, because main's own pre-push
// hook and gate must judge it. Commands printed to be run from the Home then end with the project's quoted
// `--project=<name>` and `--clone=<path>`.

import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, sep } from 'node:path';
import { gitEnvironment, isGithubRepository, longRealpath, MANIFEST_PATH, parseManifest, renderSettings, retuneCanonicalSeats, settingsWithSeats } from './factory-sync.mjs';
import { parseWorktreeList, sameFolder } from './job-cards.mjs';
import { defaultRunner, originRemote, originRepository, settingsVerdict } from './merge-evidence.mjs';
import { gitExecutable } from './posix-shell.mjs';
import { checkWorktreeDestination, fetchHomeCommit } from './resume-start.mjs';
import { effectiveSettings, judge, readSettingsHeader, SEATS, SETTINGS_KEYS, SETTINGS_PATH, settingsChangeTiers } from './runtimes.mjs';
import { readProjectSettings } from './settings-state.mjs';

const ROUTES = Object.freeze({
  3: 'a loosening: a pull request with the owner\'s sign-off',
  4: 'an add-on change: a pull request with sign-off',
});
const NO_ROUTE = 'no settings route here: main has no push gate; use a pull request';
const GATE_PATHS = ['scripts/gates/pre-push-main', '.githooks/pre-push'];
const RESERVATIONS = 'fabraik-settings';
// The pre-push hook's own sentence for a refusal by main's gate.
const GATE_REFUSED = 'refused this push or could not be run';
const REWRITTEN = 'a URL rewrite sends the save to another repository than origin\'s';
// Runs a git command that would run a hook of the checkout's with none. A later `-c core.hooksPath` wins over it.
export const NO_HOOKS = ['-c', 'core.hooksPath=/dev/null'];
const NO_SETTINGS = '{"version":1,"seats":{}}';
const NOT_HELD = 'nothing here needs a pull request; use main';
// The keys whose tightening a save records for an undo, and the trailer that records one.
const RECEIPT_KEYS = ['waitForOwner', 'planApproval', 'claudeReviewFallback'];
const PRIOR = 'Settings-Prior: ';
// The pull request body's file, written in the run's reservation.
const PULL_BODY = 'settings-pull-body.md';
// The keys an adopter's update installs or removes files for, so its draft needs the update guide's steps before CI passes.
const STRUCTURAL = ['runtimes', 'herdr', 'greptile', 'docsSite'];
const STRUCTURAL_POINTER = 'This draft holds only the settings change. Before CI can pass, follow \'Settings chosen at install\' in Fabraik\'s Update an install guide on this branch, then approve the head that results.';
// What each key's new effective value does, drawn from the "What it does" column of the settings reference.
const EFFECTS = Object.freeze({
  waitForOwner: () => 'sets when finished work waits for you',
  planApproval: (on) => (on ? 'each plan waits for your approval before building' : 'plans no longer wait for your approval'),
  claudeReviewFallback: (fallback) => (fallback === null ? 'no Claude review fallback' : `Claude review seats on Codex-built jobs fall back to Antigravity \`${fallback.model}\``),
  autoReviewFallback: (on) => (on ? 'where cross-family review is on for both runtimes, a routine code-tier review outside a Home job whose Codex reviewer refuses a changed reviewer charter uses a Claude Code stand-in without asking you' : 'a routine review whose Codex reviewer refuses a changed reviewer charter asks you before a stand-in runs'),
  supplementalReviewer: (reviewer) => (reviewer === null ? 'the supplemental review uses the repository\'s existing supplemental seat' : `the supplemental review runs on Antigravity \`${reviewer.model}\` where available`),
  runtimes: (runtimes) => `installs files for \`${runtimes.join(', ')}\` only`,
  herdr: (on) => `${on ? 'installs' : 'removes'} the Herdr add-on`,
  greptile: (on) => `${on ? 'installs' : 'removes'} the external review add-on`,
  docsSite: (level) => `sets the docs site to \`${level}\``,
  crossFamilyReview: (on) => `${on ? 'records' : 'withdraws'} your authorization of cross-family review`,
  deliveryLane: (on) => `Herdr jobs deliver ${on ? 'one at a time' : "through GitHub's native squash merge queue once GitHub confirms that queue on main"}`,
  coordinator: () => 'sets the Herdr coordinator\'s runtime, model and effort',
  defaultJobRuntime: (runtime) => (runtime === null ? 'a fresh job follows its coordinator again, and under Antigravity that is Claude Code where it is installed' : `a fresh job starts on \`${runtime}\` unless that start names another runtime or model`),
  externalReviewUnavailable: (until) => {
    if (until === null) return 'clears it';
    return until === true ? 'records the external review as unavailable until the key is removed' : `records the external review as unavailable until \`${until}\``;
  },
  jobHistory: (on) => `turns per-job history records ${on ? 'on' : 'off'}`,
  securityProfile: (profile) => (profile === 'personal-tool'
    ? 'security review trusts the owner\'s devices and enforces credential custody and the stated threat model'
    : 'security review restores strict checks for customer and multi-tenant risks'),
  securityProfiles: () => 'an entry sets an enrolled project\'s security review profile only where that project has no settings file; an entry and a project settings file together are unresolved, which stops that project\'s reviews',
});

/** @typedef {{ address: string, proposal: { scope: 'project', key: string, runtime?: string, seat?: string, setting?: string, value?: unknown } }} Change */
/** @typedef {{ name: string, clone: string }} Enrolled */

// What a printed command ends with for an enrolled project: its pair, each argument quoted whole for a POSIX shell.
const pairOf = (/** @type {Enrolled | undefined} */ enrolled) => (enrolled === undefined ? ''
  : [`--project=${enrolled.name}`, `--clone=${enrolled.clone}`].map((word) => ` '${word.replaceAll("'", "'\\''")}'`).join(''));

/**
 * The changes `node scripts/settings.mjs main` takes, one per address, each as { address, proposal } where proposal is
 * what the settings classifier judges. Throws, naming the argument, on one that is no change.
 * @param {string[]} args @returns {Change[]}
 */
export function parseChanges(args) {
  if (args.length === 0) throw new Error('name at least one change');
  const changes = new Map();
  for (const arg of args) {
    const at = arg.indexOf('=');
    if (at <= 0) throw new Error(`${JSON.stringify(arg)} is not <key>=<value>`);
    const address = arg.slice(0, at);
    const text = arg.slice(at + 1);
    let value;
    if (text !== 'default') {
      try {
        value = JSON.parse(text);
      } catch {
        value = text;
      }
    }
    const parts = address.split('.');
    let proposal;
    if (parts.length === 4 && parts[0] === 'seat' && parts.every(Boolean)) {
      const [, runtime, seat, setting] = parts;
      proposal = { scope: 'project', key: 'seats', runtime, seat, setting, value };
    } else if (SETTINGS_KEYS.includes(address) && address !== 'seats') proposal = { scope: 'project', key: address, value };
    else throw new Error(`${JSON.stringify(address)} is neither a settings key nor seat.<runtime>.<seat>.<setting>`);
    changes.delete(address);
    changes.set(address, { address, proposal });
  }
  return [...changes.values()];
}

/**
 * Saves `changes`, as parseChanges gives them, to the remote main of the checkout at `root`, as the contract at the
 * top of this file says. Returns the exit status: 0 saved or nothing to save, 1 refused, failed or unconfirmed.
 * @param {Change[]} changes
 * @param {{ root: string, print: (line: string) => void, printError: (line: string) => void, printProgress: (line: string) => void, enrolled?: Enrolled }} options
 */
export async function saveToMain(changes, { root, print, printError, printProgress, enrolled }) {
  return ownedRun(root, printError, (context) => save(changes, { ...context, root, print, printError, printProgress, enrolled }), enrolled);
}

/**
 * Proposes `changes`, as parseChanges gives them with no seat address, to the remote main of the checkout at `root` as
 * one draft pull request opened through `gh`, as the contract at the top of this file says. Returns the exit status: 0
 * opened and read back, 1 refused, failed or unconfirmed.
 * @param {Change[]} changes
 * @param {{ root: string, gh: (args: string[]) => string, print: (line: string) => void, printError: (line: string) => void, printProgress: (line: string) => void, enrolled?: Enrolled }} options
 */
export async function openSettingsPull(changes, { root, gh, print, printError, printProgress, enrolled }) {
  return ownedRun(root, printError, (context) => propose(changes, { ...context, root, gh, print, printError, printProgress, enrolled }), enrolled);
}

/**
 * Undoes the tightening `commit` recorded, as the contract at the top of this file says, by opening a draft pull request
 * through `gh` that restores only the keys of its `Settings-Prior` trailers. Returns the exit status as openSettingsPull does.
 * @param {string} commit
 * @param {{ root: string, gh: (args: string[]) => string, print: (line: string) => void, printError: (line: string) => void, printProgress: (line: string) => void, enrolled?: Enrolled }} options
 */
export async function undoSettingsSave(commit, { root, gh, print, printError, printProgress, enrolled }) {
  return ownedRun(root, printError, (context) => {
    const { changes, pinned } = priorChanges(commit, { ...context, root });
    return propose(changes, { ...context, root, gh, print, printError, printProgress, pinned, enrolled });
  }, enrolled);
}

// Runs `work` with git, and removes what it made, as the contract at the top of this file says, adding any leftover to
// its exit status. `owned.head` is a second private ref a status read fetches a pull request head into.
export async function ownedRun(root, printError, work, /** @type {Enrolled | undefined} */ enrolled = undefined) {
  const executable = gitExecutable();
  if (!executable) {
    printError('settings: found no git.exe in an absolute PATH entry; nothing was saved.');
    return 1;
  }
  // No replacement object changes what the save reads or what it pushes.
  const env = { ...gitEnvironment(), GIT_NO_REPLACE_OBJECTS: '1' };
  const hooks = enrolled === undefined ? [] : NO_HOOKS;
  const run = (cwd, args) => {
    const result = spawnSync(executable, [...hooks, ...args], { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { status: result.error ? null : result.status, signal: result.signal, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
  };
  // A blob's exact bytes, which a text read would alter where they are not UTF-8.
  const blobBytes = (object) => {
    const result = spawnSync(executable, [...hooks, 'cat-file', 'blob', object], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
    if (result.error || result.status !== 0) throw new Error('main could not be read');
    return result.stdout;
  };
  const owned = { ref: `refs/${RESERVATIONS}/${randomBytes(8).toString('hex')}`, reservation: '', worktree: false, head: '' };
  let code;
  try {
    const runner = defaultRunner(executable, 'git.exe', { cwd: root, env: { ...env, GIT_NO_LAZY_FETCH: '1' } });
    const git = (/** @type {string[]} */ args, /** @type {((bytes: Buffer) => void) | undefined} */ captureBytes) => runner([...hooks, ...args], captureBytes);
    code = await work({ run, blobBytes, git, owned });
  } catch (error) {
    printError(`settings: ${/** @type {Error} */ (error).message}; nothing was saved.`);
    code = 1;
  }
  const left = removeOwned(root, run, owned);
  for (const what of left) printError(`settings: ${what} could not be removed; remove it by hand.`);
  return left.length > 0 ? 1 : code;
}

async function save(changes, { root, run, blobBytes, git, owned, print, printError, printProgress, enrolled }) {
  const { ok, destination } = gitSteps(root, run);

  printProgress('Reading main from the remote');
  const url = destination(root);
  const pinned = fetchPinned(root, run, owned, url);
  for (const path of GATE_PATHS) {
    if (!ok(root, ['ls-tree', pinned, '--', path], 'main could not be read').startsWith('100755 blob ')) {
      printError(`settings: ${NO_ROUTE}.`);
      return 1;
    }
  }

  printProgress('Checking the changes');
  const project = pinnedProject(root, pinned, git);
  const { classify, stored } = project;
  const canonical = isGithubRepository(url, project.canonical);
  const refusals = [];
  const saved = changes.filter(({ address, proposal }) => {
    let verdict;
    try {
      verdict = classify(proposal);
    } catch (error) {
      refusals.push(`${address}: ${/** @type {Error} */ (error).message}`);
      return false;
    }
    if (verdict.outcome === 'unchanged') {
      // An adopter's seat change keeps its effective value yet changes the file when it alters or clears a stored override.
      if (canonical || proposal.key !== 'seats') return false;
      const { runtime, seat, setting, value } = proposal;
      const overrides = stored.seats?.[runtime]?.[seat];
      return overrides !== undefined && Object.hasOwn(overrides, setting) && overrides[setting] !== value;
    }
    if (verdict.outcome === 'untiered') refusals.push(`${address} has no tier: change it with node scripts/settings.mjs pull`);
    else if (verdict.tier !== 2) refusals.push(`${address} is ${ROUTES[Math.min(verdict.tier, 4)]}`);
    return true;
  });
  if (saved.length > 1 && saved.some(({ proposal }) => proposal.key === 'defaultJobRuntime')) refusals.push('defaultJobRuntime is saved alone: save the other changes separately');
  if (refusals.length > 0) {
    for (const refusal of refusals) printError(`settings: ${refusal}.`);
    printError('settings: the batch was refused whole, so nothing was saved.');
    return 1;
  }
  if (saved.length === 0) {
    print('Nothing to save');
    return 0;
  }

  printProgress('Preparing a throwaway copy of main');
  const tree = throwawayCopy(root, run, ok, owned, pinned);

  printProgress('Writing the settings');
  const before = pinnedSettings(root, run, ok, pinned);
  const settings = JSON.parse(before ?? NO_SETTINGS);
  const retunes = new Map();
  for (const { proposal: { key, runtime, seat, setting, value } } of saved) {
    if (key !== 'seats') put(settings, key, value);
    else if (canonical) {
      const { directory, extension } = SEATS[runtime];
      const path = `${directory}/${seat}${extension}`;
      retunes.set(path, { ...retunes.get(path), [setting]: value });
    } else {
      settings.seats ??= {};
      settings.seats[runtime] ??= {};
      settings.seats[runtime][seat] ??= {};
      put(settings.seats[runtime][seat], setting, value);
      if (Object.keys(settings.seats[runtime][seat]).length === 0) delete settings.seats[runtime][seat];
      if (Object.keys(settings.seats[runtime]).length === 0) delete settings.seats[runtime];
    }
  }
  // Writes `path`'s blob on main to the worktree as a new regular file and returns its bytes, or undefined where main
  // has no such path; anything else main holds there is refused.
  const restore = (path) => {
    const listed = ok(root, ['ls-tree', pinned, '--', path], 'main could not be read');
    if (listed === '') return undefined;
    const [mode, type] = listed.split(/\s/);
    if (type !== 'blob' || !['100644', '100755'].includes(mode)) throw new Error(`${path} is not a regular file on main`);
    const data = blobBytes(`${pinned}:${path}`);
    writeAnew(join(tree, path), data, mode === '100755' ? 0o755 : 0o644);
    return data;
  };
  // The render and the retune read the manifest, its seat files and, in the canonical repository, their sources from
  // disk, so each starts as its pinned blob. A seat main leaves out is one the render skips, but the retune reads both
  // files of each seat it retunes, so main must hold them.
  // main's manifest was read when the changes were classified, so it is there.
  const manifest = /** @type {Buffer} */ (restore(MANIFEST_PATH));
  for (const { path } of parseManifest(manifest.toString('utf8'), MANIFEST_PATH).entries) {
    if (!Object.values(SEATS).some(({ directory, extension }) => path.startsWith(`${directory}/`) && path.endsWith(extension))) continue;
    for (const file of canonical ? [path, `src/${path}`] : [path]) {
      if (restore(file) === undefined && retunes.has(path)) throw new Error(`${file} is not a regular file on main`);
    }
  }
  const written = [];
  let after = before;
  if (saved.some(({ proposal }) => !canonical || proposal.key !== 'seats')) {
    after = `${JSON.stringify(settings, null, 2)}\n`;
    writeAnew(join(tree, SETTINGS_PATH), after);
    written.push(SETTINGS_PATH);
  }
  if (canonical) {
    if (retunes.size > 0) written.push(...retuneCanonicalSeats(tree, retunes));
  } else if (!saved.some(({ proposal }) => proposal.key === 'defaultJobRuntime')) {
    const rendered = renderSettings(tree);
    written.push(...rendered.seats, ...(rendered.manifest ? [MANIFEST_PATH] : []));
  }

  printProgress('Committing the save');
  // The changes are judged again from the written text, as main's gate will judge them.
  const tiers = settingsChangeTiers(before, after);
  if (tiers.some(({ key, tier }) => tier !== 2 || (canonical && key === 'seats'))) throw new Error('the written settings are not a Tier 2 change of main\'s');
  // The written bytes become blobs with no clean filter, and one commit on main is built from them by plumbing over an
  // index started from the pinned commit, so nothing a checkout hook staged is in it. An index write runs the
  // post-index-change hook and a ref update the reference-transaction hook, so the index writes that build the tree,
  // write-tree's included, and the ref update run with none, and the index main's gate reads matches the commit.
  ok(tree, [...NO_HOOKS, 'read-tree', pinned], 'the save could not be staged');
  for (const path of new Set(written)) {
    const blob = ok(tree, ['hash-object', '-w', '--no-filters', '--', path], 'the save could not be staged');
    const mode = ok(tree, ['ls-tree', pinned, '--', path], 'main could not be read').split(' ')[0] || '100644';
    ok(tree, [...NO_HOOKS, 'update-index', '--add', '--cacheinfo', `${mode},${blob},${path}`], 'the save could not be staged');
  }
  const saveTree = ok(tree, [...NO_HOOKS, 'write-tree'], 'the save could not be staged');
  const prior = effective(before);
  const receipt = tiers.filter(({ key, direction }) => RECEIPT_KEYS.includes(key) && direction === 'tighten').map(({ key }) => `${PRIOR}${key}=${JSON.stringify(prior[key])}`);
  const message = [`Save settings: ${saved.map(({ address }) => address).join(', ')}`, ...(receipt.length > 0 ? [receipt.join('\n')] : [])];
  const sha = ok(tree, ['commit-tree', saveTree, '-p', pinned, ...message.flatMap((paragraph) => ['-m', paragraph])], 'the save could not be committed');
  // main's gate refuses a push whose tree is not HEAD's ("the pushed commit is not the checked-out content").
  ok(tree, [...NO_HOOKS, 'update-ref', '--no-deref', 'HEAD', sha, pinned], 'the save could not be committed');
  // The index entries written from blobs carry no file stat, so the gate's diff would refresh the index and write it,
  // running the post-index-change hook, which could stage a change the gate then refuses. Refreshed here with no hook,
  // the index matches the commit and the written files, and the gate's read writes nothing.
  ok(tree, [...NO_HOOKS, 'update-index', '-q', '--refresh'], 'the save could not be staged');

  printProgress('Pushing to main, where its push gate judges the save');
  // The worktree loads configuration the checkout does not, such as a conditional include, so the push is checked there too.
  if (destination(tree) !== url) throw new Error(REWRITTEN);
  const push =run(tree, ['-c', 'core.hooksPath=.githooks', 'push', '--no-follow-tags', url, `${sha}^{object}:refs/heads/main`]);

  printProgress('Confirming main holds the save');
  let main;
  try {
    main = fetchHomeCommit((...args) => run(root, args), { source: url, destination: owned.ref });
  } catch {
    main = null;
  }
  const holds = main === null ? null : run(root, ['merge-base', '--is-ancestor', sha, main]).status;
  if (holds === 0) {
    print(`Saved to main as ${sha}`);
    if (receipt.length > 0) printProgress(`Undo the tightening with: node scripts/settings.mjs undo ${sha}${pairOf(enrolled)}`);
    return 0;
  }
  if (push.status !== 0 && holds === 1) {
    let report = 'settings: main refused the push, so nothing was saved';
    if (main !== pinned) report += '; main moved while the save was made, so run it again';
    else if (!canonical && push.stderr.includes(GATE_REFUSED)) report += '; if main\'s push gate predates the settings save, replace the gate with this release\'s starter gate through a pull request, or add the settings case to a custom gate';
    printError(`${report}.`);
    return 1;
  }
  printError(`settings: the save may have landed as \`${sha}\`; check main before running it again.`);
  return 1;
}

// `pinned`, where given, is the main the caller fetched and validated the changes against, which the proposal builds on
// in place of a fresh fetch.
async function propose(changes, { root, run, blobBytes, git, gh, owned, print, printError, printProgress, pinned: validated, enrolled }) {
  const { ok, destination } = gitSteps(root, run);

  printProgress('Reading main from the remote');
  const url = destination(root);
  const repository = originRepository({ git, exec: gh, origin: url });
  if (repository.host === undefined) throw new Error(`origin names no GitHub host for ${repository.nameWithOwner}`);
  const where = `${repository.host}/${repository.nameWithOwner}`;
  const pinned = validated ?? fetchPinned(root, run, owned, url);

  printProgress('Checking the changes');
  const project = pinnedProject(root, pinned, git);
  const before = pinnedSettings(root, run, ok, pinned);
  const settings = JSON.parse(before ?? NO_SETTINGS);
  for (const { address, proposal: { value } } of changes) put(settings, address, value);
  const after = `${JSON.stringify(settings, null, 2)}\n`;
  const from = effective(before);
  let to;
  try {
    // The whole batch is judged as the one file it gives, so a change valid only beside another in it is admitted.
    to = effective(after);
    settingsWithSeats(after, parseManifest(blobBytes(`${pinned}:${MANIFEST_PATH}`).toString('utf8'), MANIFEST_PATH));
  } catch (error) {
    printError(`settings: ${/** @type {Error} */ (error).message}`);
    printError('settings: the batch was refused whole, so nothing was saved.');
    return 1;
  }

  printProgress('Preparing a throwaway copy of main');
  const tree = throwawayCopy(root, run, ok, owned, pinned, false);

  printProgress('Committing the settings change');
  const title = `Settings: ${changes.map(({ address }) => address).join(', ')}`;
  mkdirSync(dirname(join(tree, SETTINGS_PATH)), { recursive: true });
  writeAnew(join(tree, SETTINGS_PATH), after);
  // The commit is built by plumbing over an index started from the pinned commit, with no hook and no clean filter, as
  // the save's is, so it holds the written settings file and nothing a checkout hook staged.
  ok(tree, [...NO_HOOKS, 'read-tree', pinned], 'the settings change could not be staged');
  const blob = ok(tree, ['hash-object', '-w', '--no-filters', '--', SETTINGS_PATH], 'the settings change could not be staged');
  const mode = ok(root, ['ls-tree', pinned, '--', SETTINGS_PATH], 'main could not be read').split(' ')[0] || '100644';
  ok(tree, [...NO_HOOKS, 'update-index', '--add', '--cacheinfo', `${mode},${blob},${SETTINGS_PATH}`], 'the settings change could not be staged');
  const proposalTree = ok(tree, [...NO_HOOKS, 'write-tree'], 'the settings change could not be staged');
  const sha = ok(tree, ['commit-tree', proposalTree, '-p', pinned, '-m', title], 'the settings change could not be committed');
  const verdict = settingsVerdict({ git, head: sha, repository, baseline: pinned, judge: enrolled && settingsChangeTiers });
  if (verdict.change !== 'held') {
    printError(`settings: ${NOT_HELD}.`);
    return 1;
  }

  const lines = [`Settings change for ${where}:`];
  let structural = false;
  for (const { address } of changes) {
    if (JSON.stringify(from[address]) === JSON.stringify(to[address])) continue;
    lines.push(`- ${address}: ${JSON.stringify(from[address]) ?? 'none'} -> ${JSON.stringify(to[address]) ?? 'none'}`, `  ${EFFECTS[address](to[address])}`);
    if (address === 'waitForOwner' && from.herdr) lines.push('  Herdr jobs ignore this and keep their show-me-first hold');
    structural ||= STRUCTURAL.includes(address);
  }
  const body = join(tree, PULL_BODY);
  writeAnew(body, `${lines.join('\n')}\n`);

  printProgress(`Pushing the settings change to a new branch of ${where}`);
  const branch = `settings/${owned.ref.slice(owned.ref.lastIndexOf('/') + 1)}`;
  // The worktree loads configuration the checkout does not, such as a conditional include, so the push is checked there too.
  if (destination(tree) !== url) throw new Error(REWRITTEN);
  const push = run(tree, [...NO_HOOKS, 'push', '--no-follow-tags', url, `${sha}^{object}:refs/heads/${branch}`]);
  if (push.status !== 0) {
    printError(`settings: ${branch} could not be pushed to ${where}, so no pull request was opened; check for that branch before running pull again.`);
    return 1;
  }

  // From here the branch exists, so a failure is an outcome naming it, never a thrown "nothing was saved".
  printProgress('Opening the draft pull request');
  let number;
  try {
    number = Number(/\/pull\/([1-9]\d*)\s*$/.exec(gh(['pr', 'create', '--repo', where, '--head', branch, '--base', 'main', '--draft', '--title', title, '--body-file', body]))?.[1]);
  } catch {
    number = NaN;
  }
  lines.forEach((line) => print(line));
  if (!Number.isSafeInteger(number)) {
    print(`Pushed ${branch} to ${where}, but no pull request was confirmed: check that branch for a draft before running pull again`);
    return 1;
  }
  const status = `node scripts/settings.mjs status --pull=${number}${pairOf(enrolled)}`;
  let view;
  try {
    view = JSON.parse(gh(['pr', 'view', String(number), '--repo', where, '--json', 'number,state,isDraft,baseRefName,headRefOid']));
  } catch {
    view = undefined;
  }
  if (view?.number !== number || view.state !== 'OPEN' || view.isDraft !== true || view.baseRefName !== 'main' || view.headRefOid !== sha) {
    print(`Opened #${number}, but its head could not be confirmed: ${status}`);
    return 1;
  }
  print(`Opened draft pull request #${number} at ${sha}`);
  print(status);
  if (structural && !isGithubRepository(url, project.canonical)) print(STRUCTURAL_POINTER);
  else {
    // approve-settings judges against origin/main, which this run never moves.
    print(`To approve it, ${enrolled === undefined ? '' : `in ${enrolled.name}'s own clone `}run \`git fetch origin\` first, then:`);
    print(`node scripts/settings.mjs approve-settings --pull=${number} --head=${sha} --base=${verdict.policy}`);
  }
  return 0;
}

// The effective settings of a settings file text.
function effective(text) {
  const header = readSettingsHeader(text, SETTINGS_PATH);
  return { runtimes: header.runtimes, ...effectiveSettings(header) };
}

// The changes that restore the prior values `commit`'s trailers record, with the main fetched now that they were
// validated against, or a thrown refusal naming why `commit` is no tightening receipt still current on that main.
function priorChanges(commit, { root, run, owned }) {
  const { ok, destination } = gitSteps(root, run);
  const pinned = fetchPinned(root, run, owned, destination(root));
  const parents = run(root, ['rev-list', '--parents', '-n', '1', commit]);
  if (parents.status !== 0 || parents.stdout.trim().split(' ').length !== 2) throw new Error('that commit is not a one-parent commit of main');
  const parent = parents.stdout.trim().split(' ')[1];
  if (run(root, ['merge-base', '--is-ancestor', commit, pinned]).status !== 0) throw new Error('that commit is not in the history of main');
  const priors = new Map();
  for (const line of ok(root, ['log', '-1', '--format=%B', commit], 'that commit could not be read').split('\n')) {
    if (!line.startsWith(PRIOR)) continue;
    const at = line.indexOf('=');
    const key = line.slice(PRIOR.length, at);
    if (at === -1 || !RECEIPT_KEYS.includes(key) || priors.has(key)) throw new Error(`that commit's ${PRIOR.trim()} lines are not one per tightening key`);
    try {
      priors.set(key, JSON.parse(line.slice(at + 1)));
    } catch {
      throw new Error(`that commit's ${PRIOR.trim()} line for ${key} is not JSON`);
    }
  }
  if (priors.size === 0) throw new Error('that commit records no tightening: it has no Settings-Prior line');
  const read = (rev) => {
    try {
      return effective(pinnedSettings(root, run, ok, rev));
    } catch {
      throw new Error('the settings of that commit, its parent or main cannot be read');
    }
  };
  const [before, after, current] = [parent, commit, pinned].map(read);
  for (const [key, value] of priors) {
    if (JSON.stringify(before[key]) === JSON.stringify(after[key]) || judge(key, before[key], after[key]).direction !== 'tighten') throw new Error(`that commit did not tighten ${key}`);
    if (JSON.stringify(value) !== JSON.stringify(before[key])) throw new Error(`that commit's ${key} line is not the value its parent held`);
    if (JSON.stringify(current[key]) !== JSON.stringify(after[key])) throw new Error(`main no longer holds the value that commit saved for ${key}`);
  }
  return { changes: [...priors].map(([key, value]) => ({ address: key, proposal: { scope: 'project', key, value } })), pinned };
}

// The git steps both routes run from `root`: `ok` runs a command, throwing `failure` where it fails, and gives its
// trimmed output; `destination` gives origin's pinned URL as `cwd`'s configuration resolves it.
export function gitSteps(root, run) {
  const ok = (cwd, args, failure) => {
    const result = run(cwd, args);
    if (result.status !== 0) throw new Error(failure);
    return result.stdout.trim();
  };
  // One line of output exactly as git wrote it, for an address whose folder name may begin or end with a space.
  const line = (cwd, args) => {
    const result = run(cwd, args);
    if (result.status !== 0) throw new Error('origin remote is unreadable');
    return result.stdout.replace(/\r?\n$/, '');
  };

  // origin's one URL as git resolves it with `cwd`'s configuration. A relative local path is prefixed with the
  // checkout's folder as text, which the worktree would otherwise resolve against itself; git does every lookup, links
  // and the .git suffix included, and both checks pass it identical text. No refusal quotes the URL, which can hold a
  // credential.
  const destination = (cwd) => {
    const named = originRemote((args) => line(cwd, args));
    let resolved = named;
    if (isLocalPath(named)) {
      // git expands a leading ~ itself, and Windows reads a path rooted without a drive or server from the current
      // drive, and a drive letter with no separator after it from that drive's current folder, where the worktree's
      // can differ from the checkout's. A single leading backslash is refused on every platform, so one rule holds
      // everywhere.
      if (/^~|^\\(?!\\)/.test(named) || (process.platform === 'win32' && /^\/(?!\/)|^[a-z]:(?![\\/])/i.test(named))) {
        throw new Error('origin\'s local path must be a full path or relative to the checkout');
      }
      if (!isAbsolute(named)) resolved = `${root}${sep}${named}`;
    } else if (carriesCredentials(named)) throw new Error('origin\'s URL carries credentials; remove them from it and use a credential helper');
    // The fetch and the push name the URL itself, which git rewrites again: the fetch by `insteadOf`, the push by a
    // matching `pushInsteadOf` first.
    const pushRewrites = run(cwd, ['config', '-z', '--get-regexp', '^url\\..*\\.pushinsteadof$']);
    if (pushRewrites.status !== 0 && pushRewrites.status !== 1) throw new Error('origin remote is unreadable');
    const pushRewritten = pushRewrites.stdout.split('\0').some((entry) => entry.includes('\n') && resolved.startsWith(entry.slice(entry.indexOf('\n') + 1)));
    if (pushRewritten || line(cwd, ['ls-remote', '--get-url', resolved]) !== resolved) throw new Error(REWRITTEN);
    return resolved;
  };
  return { ok, destination };
}

// main fetched now from `url` into the run's private ref, never origin/main and with no tags.
export function fetchPinned(root, run, owned, url) {
  try {
    return fetchHomeCommit((...args) => run(root, args), { source: url, destination: owned.ref });
  } catch {
    throw new Error('main could not be fetched from origin');
  }
}

// The project settings of the pinned commit, as readProjectSettings gives them.
function pinnedProject(root, pinned, git) {
  try {
    return readProjectSettings({ root, oid: pinned, git });
  } catch {
    // The readers' refusals can quote the settings file, so a fixed sentence stands in for them.
    throw new Error('the settings on main cannot be read, so no change can be classified; repair them through a pull request');
  }
}

// A detached worktree of the pinned commit in the run's reservation under git's common directory, recorded as owned. A
// proposal checks nothing out (`checkout` false), since a checkout would run the filters the clone configures and the
// proposal builds its commit by plumbing and writes only the files it names.
function throwawayCopy(root, run, ok, owned, pinned, checkout = true) {
  const commonDir = longRealpath(ok(root, ['rev-parse', '--path-format=absolute', '--git-common-dir'], 'the git directory could not be read'));
  const tree = checkWorktreeDestination(commonDir, [RESERVATIONS, owned.ref.slice(owned.ref.lastIndexOf('/') + 1)], process.platform);
  owned.reservation = tree;
  const added = run(root, ['worktree', 'add', '--detach', ...(checkout ? [] : ['--no-checkout']), '--', tree, pinned]);
  owned.worktree = registered(root, run, tree);
  if (added.status !== 0 || owned.worktree !== true) throw new Error('the throwaway copy of main could not be made');
  return tree;
}

// The pinned commit's settings text, or undefined where it has none. It is the pinned blob, never the checkout, which
// a hook or a smudge filter can change.
function pinnedSettings(root, run, ok, pinned) {
  if (ok(root, ['ls-tree', pinned, '--', SETTINGS_PATH], 'main could not be read') === '') return undefined;
  const blob = run(root, ['cat-file', 'blob', `${pinned}:${SETTINGS_PATH}`]);
  if (blob.status !== 0) throw new Error('main could not be read');
  return blob.stdout;
}

// Sets an own property, or removes it for `undefined`.
function put(target, name, value) {
  if (value === undefined) delete target[name];
  else Object.defineProperty(target, name, { value, writable: true, enumerable: true, configurable: true });
}

// Whether `url` can carry credentials: any query or fragment, a password in its userinfo, or any userinfo over http,
// https or git, where the user name can be a token.
// Whether a remote address that is not a local path carries a credential, judged on the inner address of a
// `<transport>::<address>` form. An scp-like host:path holds no password, since git ends its host at the first colon.
function carriesCredentials(url) {
  const inner = url.replace(/^[a-z][a-z0-9+.-]*::/i, '');
  if (/[?#]/.test(inner)) return true;
  const authority = /^([a-z][a-z0-9+.-]*):\/\/([^/]*)/i.exec(inner);
  const at = authority?.[2].lastIndexOf('@') ?? -1;
  return authority !== null && at !== -1 && (authority[2].slice(0, at).includes(':') || /^(?:https?|git)$/i.test(authority[1]));
}

// Whether git reads `url` as a local path, by its own rule: no scheme, and no colon before the first slash, as an
// scp-like host:path has, apart from a Windows drive letter.
function isLocalPath(url) {
  if (url.includes('://')) return false;
  const colon = url.indexOf(':');
  const slash = url.indexOf('/');
  return colon === -1 || (slash !== -1 && slash < colon) || (process.platform === 'win32' && /^[a-z]:/i.test(url));
}

// Writes `data` to `file` as a new file, so a symlink or hard link left at that path is replaced, never written through.
function writeAnew(file, data, mode) {
  rmSync(file, { force: true });
  writeFileSync(file, data, { mode });
}

// Whether git lists `path` as one of the checkout's worktrees, or 'unverified' when the listing cannot be read.
function registered(root, run, path) {
  const listing = run(root, ['worktree', 'list', '--porcelain', '-z']);
  const records = listing.status === 0 ? parseWorktreeList(listing.stdout) : null;
  return records === null ? 'unverified' : records.some((record) => sameFolder(record.path, path, process.platform));
}

// Removes the worktree, reservation and private refs this save made, and returns what is left of them.
function removeOwned(root, run, owned) {
  const left = [];
  if (owned.worktree) {
    run(root, ['worktree', 'remove', '--force', owned.reservation]);
    if (registered(root, run, owned.reservation) !== false) left.push(`the throwaway worktree at ${owned.reservation}`);
  }
  if (owned.reservation !== '' && !left.length) {
    try {
      rmSync(owned.reservation, { recursive: true, force: true });
    } catch {
      // What the removal could not delete is reported below.
    }
    if (existsSync(owned.reservation)) left.push(`the reserved folder ${owned.reservation}`);
  }
  for (const ref of [owned.ref, owned.head].filter(Boolean)) {
    run(root, [...NO_HOOKS, 'update-ref', '-d', ref]);
    const listed = run(root, ['for-each-ref', ref]);
    if (listed.status !== 0 || listed.stdout !== '') left.push(`the private ref ${ref}`);
  }
  return left;
}
