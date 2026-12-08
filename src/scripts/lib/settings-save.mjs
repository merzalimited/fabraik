// settings-save.mjs — the settings save, `node scripts/settings.mjs main <changes>`: one batch of Tier 2 project
// settings changes landed on the remote's main as one commit, with no pull request.
//
// A change is `<key>=<value>` for a settings key or `seat.<runtime>.<seat>.<setting>=<value>`; the value is read as
// JSON where it parses and as a string otherwise, and `default` removes the key. A later change to the same key wins.
//
// The save pins origin's one URL and fetches main from it into a private ref, never origin/main and with no tags, and
// refuses a main with no executable push gate or pre-push hook. It classifies the whole batch against that commit and
// refuses any change above Tier 2, naming its route, before any worktree or write; a batch that changes nothing saves
// nothing. It then makes a detached worktree of that commit in a reserved folder under git's common directory, whose
// add runs the checkout's own hooks, writes and renders the settings there (in the canonical repository it retunes
// the seat files instead), checks the result is still Tier 2, commits once and pushes that commit to main with the
// real pre-push hook forced on, so main's own gate judges it. It reports success only once a fresh fetch shows main
// holds the commit; a rejected push saved nothing, and a push it cannot confirm names the commit to look for.
//
// Every path removes what this save made, and only that: its worktree, its reservation and its private ref, with no
// global prune. Step lines go to `printProgress`; stdout holds only the outcome. Git's own output and the values the
// settings file holds are never printed.

import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gitEnvironment, isGithubRepository, longRealpath, MANIFEST_PATH, readManifest, renderSettings, retuneCanonicalSeats } from './factory-sync.mjs';
import { originRemote } from './merge-evidence.mjs';
import { gitExecutable } from './posix-shell.mjs';
import { checkWorktreeDestination, fetchHomeCommit } from './resume-start.mjs';
import { readSettingsFile, SEATS, SETTINGS_KEYS, SETTINGS_PATH, settingsChangeTiers } from './runtimes.mjs';
import { readSettingsState } from './settings-state.mjs';

const ROUTES = Object.freeze({
  3: 'a loosening: a pull request with the owner\'s sign-off',
  4: 'an add-on change: a pull request with sign-off',
});
const NO_ROUTE = 'no settings route here: main has no push gate; use a pull request';
const GATE_PATHS = ['scripts/gates/pre-push-main', '.githooks/pre-push'];
const RESERVATIONS = 'fabraik-settings';
// The pre-push hook's own sentence for a refusal by main's gate.
const GATE_REFUSED = 'refused this push or could not be run';

/** @typedef {{ address: string, proposal: { scope: 'project', key: string, runtime?: string, seat?: string, setting?: string, value?: unknown } }} Change */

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
 * @param {{ root: string, print: (line: string) => void, printError: (line: string) => void, printProgress: (line: string) => void }} options
 */
export async function saveToMain(changes, { root, print, printError, printProgress }) {
  const executable = gitExecutable();
  if (!executable) {
    printError('settings: found no git.exe in an absolute PATH entry; nothing was saved.');
    return 1;
  }
  const env = gitEnvironment();
  const run = (cwd, args) => {
    const result = spawnSync(executable, args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { status: result.error ? null : result.status, signal: result.signal, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
  };
  const owned = { ref: `refs/${RESERVATIONS}/${randomBytes(8).toString('hex')}`, reservation: '', worktree: false };
  let code;
  try {
    code = await save(changes, { root, run, owned, print, printError, printProgress });
  } catch (error) {
    printError(`settings: ${/** @type {Error} */ (error).message}; nothing was saved.`);
    code = 1;
  }
  const left = removeOwned(root, run, owned);
  for (const what of left) printError(`settings: ${what} could not be removed; remove it by hand.`);
  return left.length > 0 ? 1 : code;
}

async function save(changes, { root, run, owned, print, printError, printProgress }) {
  const ok = (cwd, args, failure) => {
    const result = run(cwd, args);
    if (result.status !== 0) throw new Error(failure);
    return result.stdout.trim();
  };

  printProgress('Reading main from the remote');
  const url = originRemote((args) => ok(root, args, 'origin remote is unreadable'));
  let pinned;
  try {
    pinned = fetchHomeCommit((...args) => run(root, args), { source: url, destination: owned.ref });
  } catch {
    throw new Error('main could not be fetched from origin');
  }
  for (const path of GATE_PATHS) {
    if (!ok(root, ['ls-tree', pinned, '--', path], 'main could not be read').startsWith('100755 blob ')) {
      printError(`settings: ${NO_ROUTE}.`);
      return 1;
    }
  }

  printProgress('Checking the changes');
  let classify;
  try {
    ({ classify } = await readSettingsState({ root, oid: pinned }));
  } catch {
    // The readers' refusals can quote the settings file, so a fixed sentence stands in for them.
    throw new Error('the settings on main cannot be read, so no change can be classified; repair them through a pull request');
  }
  const refusals = [];
  const saved = changes.filter(({ address, proposal }) => {
    let verdict;
    try {
      verdict = classify(proposal);
    } catch (error) {
      refusals.push(`${address}: ${/** @type {Error} */ (error).message}`);
      return false;
    }
    if (verdict.outcome === 'unchanged') return false;
    if (verdict.tier !== 2) refusals.push(`${address} is ${ROUTES[Math.min(verdict.tier, 4)]}`);
    return true;
  });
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
  const commonDir = longRealpath(ok(root, ['rev-parse', '--path-format=absolute', '--git-common-dir'], 'the git directory could not be read'));
  const tree = checkWorktreeDestination(commonDir, [RESERVATIONS, owned.ref.slice(owned.ref.lastIndexOf('/') + 1)], process.platform);
  owned.reservation = tree;
  const added = run(root, ['worktree', 'add', '--detach', '--', tree, pinned]);
  owned.worktree = registered(root, run, tree);
  if (added.status !== 0 || !owned.worktree) throw new Error('the throwaway copy of main could not be made');

  printProgress('Writing the settings');
  const before = readSettingsFile(tree);
  const settings = JSON.parse(before ?? '{"version":1,"seats":{}}');
  const canonical = isGithubRepository(url, readManifest(tree).canonical);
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
  const written = [];
  if (saved.some(({ proposal }) => !canonical || proposal.key !== 'seats')) {
    writeFileSync(join(tree, SETTINGS_PATH), `${JSON.stringify(settings, null, 2)}\n`);
    written.push(SETTINGS_PATH);
  }
  if (canonical) {
    if (retunes.size > 0) written.push(...retuneCanonicalSeats(tree, retunes));
  } else {
    const rendered = renderSettings(tree);
    written.push(...rendered.seats, ...(rendered.manifest ? [MANIFEST_PATH] : []));
  }

  printProgress('Committing the save');
  // The changes are judged again from the written file, as main's gate will judge them.
  const tiers = settingsChangeTiers(before, readSettingsFile(tree));
  if (tiers.some(({ key, tier }) => tier !== 2 || (canonical && key === 'seats'))) throw new Error('the written settings are not a Tier 2 change of main\'s');
  ok(tree, ['add', '--', ...written], 'the save could not be staged');
  ok(tree, ['commit', '-q', '-m', `Save settings: ${saved.map(({ address }) => address).join(', ')}`], 'the save could not be committed');
  const sha = ok(tree, ['rev-parse', '--verify', 'HEAD^{commit}'], 'the saved commit could not be read');
  if (ok(tree, ['rev-parse', '--verify', `${sha}^`], 'the saved commit could not be read') !== pinned) throw new Error('the save is not one commit on main');

  printProgress('Pushing to main, where its push gate judges the save');
  const push = run(tree, ['-c', 'core.hooksPath=.githooks', 'push', '--no-follow-tags', url, `${sha}^{object}:refs/heads/main`]);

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
    return 0;
  }
  if (push.status !== 0 && holds === 1) {
    let report = 'settings: main refused the push, so nothing was saved';
    if (main !== pinned) report += '; main moved while the save was made, so run it again';
    else if (!canonical && push.stderr.includes(GATE_REFUSED)) report += '; if main\'s push gate predates the settings save, copy scripts/gates/pre-push-main from the current release, or add its settings case to a custom gate';
    printError(`${report}.`);
    return 1;
  }
  printError(`settings: the save may have landed as \`${sha}\`; check main before running it again.`);
  return 1;
}

// Sets an own property, or removes it for `undefined`.
function put(target, name, value) {
  if (value === undefined) delete target[name];
  else Object.defineProperty(target, name, { value, writable: true, enumerable: true, configurable: true });
}

// Whether git lists `path` as one of the checkout's worktrees.
function registered(root, run, path) {
  const listing = run(root, ['worktree', 'list', '--porcelain']);
  return listing.status === 0 && listing.stdout.split('\n').includes(`worktree ${path}`);
}

// Removes the worktree, reservation and private ref this save made, and returns what is left of them.
function removeOwned(root, run, owned) {
  const left = [];
  if (owned.worktree) {
    run(root, ['worktree', 'remove', '--force', owned.reservation]);
    if (registered(root, run, owned.reservation)) left.push(`the throwaway worktree at ${owned.reservation}`);
  }
  if (owned.reservation !== '' && !left.length) {
    rmSync(owned.reservation, { recursive: true, force: true });
    if (existsSync(owned.reservation)) left.push(`the reserved folder ${owned.reservation}`);
  }
  run(root, ['update-ref', '-d', owned.ref]);
  const ref = run(root, ['for-each-ref', owned.ref]);
  if (ref.status !== 0 || ref.stdout !== '') left.push(`the private ref ${owned.ref}`);
  return left;
}
