#!/usr/bin/env node
// owner-queue.mjs — prints what waits on the owner in this repository as one JSON document (format 1) on stdout, or,
// with `act`, writes one queue panel answer to a card, with `relay`, sends the owner's answer to a waiting merge to the
// project's coordinator, with `undo`, takes a put-aside, accepted or rejected card
// back, with `move`, moves a card on the board, with `show-first`, sets or removes a card's show-me-first marker, with
// `approve-deferral`, writes the owner's approval of a job's deferred findings, with `approve-settings`, writes the owner's
// approval of a pull request's settings change past Tier 2, or, with `report`, prints the report of
// one merge commit as one JSON document. Run from the repository root. Run from a Home root, `--projects` prints the
// Home's coordinated projects as `{"format":1,"projects":[{"name","path"}]}`, and `--project=<name> --clone=<path>`,
// alone or after `report --sha`, reads that enrolled project's queue or merge report from the board and repository the
// Home lists for it, running git in its clone, so the product needs no script of its own; after `act`, `relay`, `undo`,
// `move` or `show-first` it writes to that board and repository instead of the Home's own, `relay`'s line naming the
// project and `act` refusing `pick`. The project must be listed, coordinated, its clone `<path>` and its origin the
// listed repository, or the command refuses before any board read. `approve-deferral` takes no `--project`.
//
//   node scripts/owner-queue.mjs
//   node scripts/owner-queue.mjs --projects
//   node scripts/owner-queue.mjs --project=<name> --clone=<path>
//   node scripts/owner-queue.mjs act --card=<n> --action=<park|answer|keep|drop|pick> --version=<v> [--reply=<text>] [--proposal=<k>] [--project=<name> --clone=<path>]
//   node scripts/owner-queue.mjs relay --card=<key> --version=<v> --reply=<text> [--project=<name> --clone=<path>]
//   node scripts/owner-queue.mjs undo --card=<n> --action=<park|keep|drop> --record=<json> [--project=<name> --clone=<path>]
//   node scripts/owner-queue.mjs move --card=<n> --move=<ready|backlog|up|place> --version=<v> [--to=<k>] [--project=<name> --clone=<path>]
//   node scripts/owner-queue.mjs show-first --card=<n> --state=<on|off> [--project=<name> --clone=<path>]
//   node scripts/owner-queue.mjs approve-deferral --card=<n> --head=<40 lowercase hex> --review=<64 lowercase hex>
//   node scripts/owner-queue.mjs approve-settings --pull=<n> --head=<40 lowercase hex> --base=<64 lowercase hex>
//   node scripts/owner-queue.mjs report --sha=<40 or 64 lowercase hex> [--project=<name> --clone=<path>]
//
// Without an argument, and with `report`, it writes nothing. `act` writes only the action's route, and only where the queue read again
// still holds card <n> at version <v> and the action answers its item, `pick` making proposal <k> of a weekly retro a card; after park, keep or drop its last stdout line is
// `owner-queue: undo record <json>`. `relay` writes nothing to the card: where the queue read again still holds card
// <key>, a card number, at version <v> as a complete merge, it
// sends the queue panel answer line to the one receptive coordinator terminal with `hc send`. `undo` takes that record and writes the action's inverse only where the card is
// still as the action left it. `move` writes the move only where the board read again still holds card <n> at the
// version <v> the board section drew and the move fits it. `show-first` writes the marker only where the board read again
// holds card <n> in a column it applies to and the marker is not in that state already. `approve-deferral` writes the
// fabraik/owner-deferral commit status on <head> only where the one open pull request from job/<n> is at <head>, its
// body's review fingerprint is <review> and its review line balances and defers a finding, and not where that approval
// is already the latest; the coordinator copies <head> and <review> from the question the owner answered. `approve-settings`
// writes the fabraik/owner-settings commit status on <head> only where open pull request <n> of this repository is at
// <head>, based on main, and carries a settings change past Tier 2 whose policy, as fetched main gives it now, is <base>,
// and not where that approval is already the latest; it takes no `--project`. scripts/lib/owner-queue.mjs holds the reading and the
// routes. Each verb but `report`, `approve-deferral` and `approve-settings` reads the GitHub account with `gh api user --jq .login`; a
// failed read, or output that is not one login, leaves the account unknown, which the document tolerates, `act` and
// `undo` refuse and `move` and `show-first` do not need.
//
// Exit 0 whenever it printed a document, wrote or sent the answer, took it back, moved the card, set the marker, approved the deferral or approved the settings change. 1: it could not, or
// `act`, `relay`, `undo`, `move`, `show-first`, `approve-deferral` or `approve-settings` refused (the reason is one line on stderr). 2: any other argument shape, refused before any read with
// the usage line, `report`'s own for a `report` shape and the reads' own for a shape that opens with an option. The queue panel the Herdr add-on installs runs this command in
// each repository it lists. The environment variable FABRAIK_QUEUE_NOTIFICATIONS steers only the queue document read, with no argument or with
// `--project` and `--clone`: unset collects the document's `notifications` evidence and `omit` skips its reads and leaves the field out, as the
// panel's refresh asks; any other value refuses that read with exit 2 and a usage line before any read. Every other command ignores it.

import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { hostname } from 'node:os';
import { parseArgs } from 'node:util';
import { configuredTracker } from './lib/board.mjs';
import { ghExec, ghStart, readGitHubLogin } from './lib/gh-exec.mjs';
import { herdrCommand } from './lib/board-claim.mjs';
import { relayToCoordinator } from './lib/coordinator.mjs';
import { coordinatedHomeProjects, enrolledProject, workingHome } from './lib/home-project.mjs';
import { readCoordinator } from './lib/merge-evidence.mjs';
import { ACTIONS, FORMAT, MOVES, SHOW_FIRST_STATES, UNDOABLE, act, approveDeferral, approveSettings, collect, markShowFirst, moveOnBoard, relayAnswer, report, undo } from './lib/owner-queue.mjs';
import { gitExecutable } from './lib/posix-shell.mjs';
import { coordinatorRuntimesOf } from './lib/runtimes.mjs';

const USAGE = 'usage: node scripts/owner-queue.mjs [act --card=<n> --action=<park|answer|keep|drop|pick> --version=<v> [--reply=<text>] [--proposal=<k>] [--project=<name> --clone=<path>] | relay --card=<key> --version=<v> --reply=<text> [--project=<name> --clone=<path>] | undo --card=<n> --action=<park|keep|drop> --record=<json> [--project=<name> --clone=<path>] | move --card=<n> --move=<ready|backlog|up|place> --version=<v> [--to=<k>] [--project=<name> --clone=<path>] | show-first --card=<n> --state=<on|off> [--project=<name> --clone=<path>] | approve-deferral --card=<n> --head=<40 lowercase hex> --review=<64 lowercase hex>]';
// The pair naming a Home's enrolled project, which the reads, `report` and every write verb but `approve-deferral` take.
const ENROLLED_OPTIONS = { project: { type: 'string' }, clone: { type: 'string' } };
const ACT_OPTIONS = { card: { type: 'string' }, action: { type: 'string' }, version: { type: 'string' }, reply: { type: 'string' }, proposal: { type: 'string' }, ...ENROLLED_OPTIONS };
const RELAY_OPTIONS = { card: { type: 'string' }, version: { type: 'string' }, reply: { type: 'string' }, ...ENROLLED_OPTIONS };
const UNDO_OPTIONS = { card: { type: 'string' }, action: { type: 'string' }, record: { type: 'string' }, ...ENROLLED_OPTIONS };
// A refused `report` or `approve-settings` shape prints its own usage line, so USAGE keeps the form the panel's other verbs are
// refused with.
const REPORT_USAGE = 'usage: node scripts/owner-queue.mjs report --sha=<40 or 64 lowercase hex> [--project=<name> --clone=<path>]';
const APPROVE_SETTINGS_USAGE = 'usage: node scripts/owner-queue.mjs approve-settings --pull=<n> --head=<40 lowercase hex> --base=<64 lowercase hex>';
const READ_USAGE = 'usage: node scripts/owner-queue.mjs [--projects | --project=<name> --clone=<path>]';
const NOTIFICATIONS_USAGE = 'usage: FABRAIK_QUEUE_NOTIFICATIONS is unset (collect notification evidence) or omit (skip it)';
const READ_OPTIONS = { projects: { type: 'boolean' }, ...ENROLLED_OPTIONS };
const MOVE_OPTIONS = { card: { type: 'string' }, move: { type: 'string' }, version: { type: 'string' }, to: { type: 'string' }, ...ENROLLED_OPTIONS };
const SHOW_FIRST_OPTIONS = { card: { type: 'string' }, state: { type: 'string' }, ...ENROLLED_OPTIONS };
const APPROVE_DEFERRAL_OPTIONS = { card: { type: 'string' }, head: { type: 'string' }, review: { type: 'string' } };
const APPROVE_SETTINGS_OPTIONS = { pull: { type: 'string' }, head: { type: 'string' }, base: { type: 'string' } };
const REPORT_OPTIONS = { sha: { type: 'string' }, ...ENROLLED_OPTIONS };
const CARD = /^[1-9]\d*$/;
const DIGEST = /^[0-9a-f]{64}$/;
const HEAD = /^[0-9a-f]{40}$/;
const COMMIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

// The values of `args` as `options` names them, or null where it holds any other option or an operand.
function strictValues(args, options) {
  try {
    // Every option the verbs declare is a string option.
    return /** @type {Record<string, string | undefined>} */ (parseArgs({ args, options, strict: true, allowPositionals: false }).values);
  } catch {
    return null;
  }
}

// The `act` request, or null for any other shape: a positive card number, a panel action and a version of 64 lowercase
// hex, an optional reply, a proposal number for a pick and for no other action, and optionally one enrolled project,
// with no other option or operand.
function readAct(args) {
  const values = strictValues(args, ACT_OPTIONS);
  if (values === null) return null;
  const { card, action, version, reply, proposal } = values;
  if (!CARD.test(card ?? '') || !ACTIONS.includes(action ?? '') || !DIGEST.test(version ?? '')) return null;
  if (action === 'pick' ? !CARD.test(proposal ?? '') : proposal !== undefined) return null;
  return withEnrolled(values, { card: Number(card), action, version, reply, ...(proposal === undefined ? {} : { proposal: Number(proposal) }) });
}

// The `relay` request, or null for any other shape: a card number, a version of 64 lowercase hex, a reply and
// optionally one enrolled project, with no other option or operand.
function readRelay(args) {
  const values = strictValues(args, RELAY_OPTIONS);
  if (values === null) return null;
  const { card, version, reply } = values;
  const enrolled = readEnrolled(values);
  if (enrolled === null) return null;
  if (!('project' in enrolled)) configuredTracker();
  if (!CARD.test(card ?? '') || !DIGEST.test(version ?? '') || reply === undefined) return null;
  return { card: Number(card), version, reply, ...enrolled };
}

// The relay to the project's coordinator. Herdr names a send's sender from HC_TERMINAL_ID, so the send runs without it
// and arrives bare, the form the coordinator takes as the panel's.
const coordinatorRelay = (root) => (line) => {
  delete process.env.HC_TERMINAL_ID;
  return relayToCoordinator({ root, herdrApp: herdrCommand('herdr-app'), hc: herdrCommand('hc'), line });
};

// The `undo` request, or null for any other shape: a positive card number, an action Undo takes back, a non-empty
// record and optionally one enrolled project, with no other option or operand.
function readUndo(args) {
  const values = strictValues(args, UNDO_OPTIONS);
  if (values === null) return null;
  const { card, action, record } = values;
  if (!CARD.test(card ?? '') || !UNDOABLE.includes(action ?? '') || !record) return null;
  return withEnrolled(values, { card: Number(card), action: /** @type {string} */ (action), record });
}

// The `move` request, or null for any other shape: a positive card number, a board move and a version of 64 lowercase
// hex, a place number for a `place` move and for no other move, and optionally one enrolled project, with no other
// option or operand.
function readMove(args) {
  const values = strictValues(args, MOVE_OPTIONS);
  if (values === null) return null;
  const { card, move, version, to } = values;
  if (!CARD.test(card ?? '') || !MOVES.includes(move ?? '') || !DIGEST.test(version ?? '')) return null;
  if (move === 'place' ? !CARD.test(to ?? '') : to !== undefined) return null;
  return withEnrolled(values, { card: Number(card), move, version, ...(to === undefined ? {} : { to: Number(to) }) });
}

// The `show-first` request, or null for any other shape: a positive card number, a marker state and optionally one
// enrolled project, with no other option or operand.
function readShowFirst(args) {
  const values = strictValues(args, SHOW_FIRST_OPTIONS);
  if (values === null) return null;
  const { card, state } = values;
  if (!CARD.test(card ?? '') || !SHOW_FIRST_STATES.includes(state ?? '')) return null;
  return withEnrolled(values, { card: Number(card), state });
}

// The `approve-deferral` request, or null for any other shape: a positive card number, a head of 40 lowercase hex and a
// review fingerprint of 64 lowercase hex, with no other option or operand.
function readApproveDeferral(args) {
  const values = strictValues(args, APPROVE_DEFERRAL_OPTIONS);
  if (values === null) return null;
  const { card, head, review } = values;
  if (!CARD.test(card ?? '') || !HEAD.test(head ?? '') || !DIGEST.test(review ?? '')) return null;
  return { card: Number(card), head: /** @type {string} */ (head), review: /** @type {string} */ (review) };
}

// The `approve-settings` request, or null for any other shape: a positive pull request number, a head of 40 lowercase hex
// and a settings policy of 64 lowercase hex, with no other option or operand.
function readApproveSettings(args) {
  const values = strictValues(args, APPROVE_SETTINGS_OPTIONS);
  if (values === null) return null;
  const { pull, head, base } = values;
  if (!CARD.test(pull ?? '') || !HEAD.test(head ?? '') || !DIGEST.test(base ?? '')) return null;
  return { pull: Number(pull), head: /** @type {string} */ (head), base: /** @type {string} */ (base) };
}

// A Home's enrolled project as `--project` and `--clone` name it, `{}` where neither is given, or null where only one is
// or either is empty.
/** @param {{ project?: string, clone?: string }} values */
function readEnrolled({ project, clone }) {
  if (project === undefined && clone === undefined) return {};
  return project && clone ? { project, clone } : null;
}

// `request` with the enrolled project `values` name, or null where readEnrolled refuses them.
/** @template T @param {{ project?: string, clone?: string }} values @param {T} request */
function withEnrolled(values, request) {
  const enrolled = readEnrolled(values);
  return enrolled === null ? null : { ...request, ...enrolled };
}

// The request of a read that opens with an option, or null for any other shape: `--projects` alone, or one enrolled
// project, with no other option or operand.
function readHomeRead(args) {
  const values = strictValues(args, READ_OPTIONS);
  if (values === null) return null;
  const { projects, ...enrolled } = values;
  if (projects !== undefined) return args.length === 1 ? { projects: true } : null;
  const request = readEnrolled(enrolled);
  return request?.project === undefined ? null : request;
}

// The `report` request, or null for any other shape: one merge commit of 40 or 64 lowercase hex and, optionally, one
// enrolled project, with no other option or operand.
function readReport(args) {
  const values = strictValues(args, REPORT_OPTIONS);
  if (values === null || !COMMIT.test(values.sha ?? '')) return null;
  return withEnrolled(values, { sha: values.sha });
}

// The exit code, or for `report`, `relay` and the queue document read a promise of it, the verbs that wait on another
// program or a started read. `relay` sends
// through `relay(line)`, the project's coordinator unless given.
export function main(args = process.argv.slice(2), output = console, relay = undefined) {
  const verb = args[0];
  const root = process.cwd();
  const refuse = (error) => {
    output.error(`owner-queue: ${/** @type {Error} */ (error).message.replace(/\s*[\r\n]+\s*/g, ' ')}`);
    return 1;
  };
  /** @type {object | null} */
  let request = null;
  if (args.length === 0) request = {};
  else if (verb.startsWith('--')) request = readHomeRead(args);
  else if (verb === 'act') request = readAct(args.slice(1));
  else if (verb === 'relay') {
    try {
      request = readRelay(args.slice(1));
    } catch (error) {
      return refuse(error);
    }
  }
  else if (verb === 'undo') request = readUndo(args.slice(1));
  else if (verb === 'move') request = readMove(args.slice(1));
  else if (verb === 'show-first') request = readShowFirst(args.slice(1));
  else if (verb === 'approve-deferral') request = readApproveDeferral(args.slice(1));
  else if (verb === 'approve-settings') request = readApproveSettings(args.slice(1));
  else if (verb === 'report') request = readReport(args.slice(1));
  if (request === null) {
    output.error(verb === 'report' ? REPORT_USAGE : verb === 'approve-settings' ? APPROVE_SETTINGS_USAGE : verb?.startsWith('--') ? READ_USAGE : USAGE);
    return 2;
  }
  // The read verb collects the queue document; `--projects` lists the Home's projects instead.
  const reading = args.length === 0 || (verb.startsWith('--') && !('projects' in request));
  const setting = process.env.FABRAIK_QUEUE_NOTIFICATIONS;
  if (reading && setting !== undefined && setting !== 'omit') {
    output.error(NOTIFICATIONS_USAGE);
    return 2;
  }
  try {
    if ('projects' in request) {
      const projects = coordinatedHomeProjects(workingHome()).map(({ name, root: path }) => ({ name, path }));
      output.log(JSON.stringify({ format: FORMAT, projects }, null, 2));
      return 0;
    }
    // An enrolled project is read from its clone, and read and written on the GitHub board its Home lists.
    const { project, clone, ...fields } = /** @type {{ project?: string, clone?: string }} */ (request);
    const enrolled = project === undefined ? null : enrolledProject({ project, clone: /** @type {string} */ (clone) });
    // The configured tracker is read unless the request names an enrolled project, so a retired one is refused.
    if (enrolled === null) configuredTracker();
    const folder = enrolled?.root ?? root;
    const git = gitExecutable();
    if (git === null) throw new Error('found no git.exe in an absolute PATH entry');
    const run = (gitArgs) => execFileSync(git, gitArgs, { cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    if (verb === 'report') {
      const { sha } = /** @type {NonNullable<ReturnType<typeof readReport>>} */ (fields);
      return report({ sha, executor: ghExec, run, fetch, repositoryName: enrolled?.repository }).then((document) => {
        output.log(JSON.stringify(document, null, 2));
        return 0;
      }, refuse);
    }
    if (verb === 'approve-deferral') {
      approveDeferral({ .../** @type {NonNullable<ReturnType<typeof readApproveDeferral>>} */ (fields), output, executor: ghExec });
      return 0;
    }
    if (verb === 'approve-settings') {
      approveSettings({ .../** @type {NonNullable<ReturnType<typeof readApproveSettings>>} */ (fields), output, executor: ghExec, git: run });
      return 0;
    }
    // The read verb on GitHub reads the login with the board's opening reads, started together through `ghStart`.
    const readers = {
      root: folder,
      executor: ghExec,
      run,
      readFile: (path) => readFileSync(path),
      listFolder: readdirSync,
      fileTime: (path) => statSync(path).mtime.toISOString(),
      hostname: hostname(),
      notifications: !reading || setting === undefined,
      ...(!reading ? { login: readGitHubLogin() } : { start: ghStart }),
      ...(enrolled !== null && { board: enrolled.readBoard(ghExec), repositoryName: enrolled.repository, project }),
    };
    if (verb === 'relay') {
      return relayAnswer({ ...readers, .../** @type {NonNullable<ReturnType<typeof readRelay>>} */ (fields), relay: relay ?? coordinatorRelay(root), output }).then(() => 0, refuse);
    }
    if (reading) {
      return collect(readers).then((document) => {
        // An enrolled project's coordinator is its Home's, not one its clone's settings name, so its board names that
        // instead of a saved default.
        if (enrolled !== null && document.board !== null) {
          document.board.coordinator = { unread: 'this project is enrolled in a Home, which runs its coordinator' };
        } else if (document.board !== null) {
          try {
            const coordinator = readCoordinator({ git: run, herdr: true, includeInstalled: true });
            document.board.coordinator = { runtime: coordinator.runtime, installed: coordinatorRuntimesOf(coordinator, coordinator.installed) };
          } catch (error) {
            document.board.coordinator = { unread: /** @type {Error} */ (error).message };
          }
        }
        output.log(JSON.stringify(document, null, 2));
        return 0;
      }, refuse);
    }
    if (verb === 'act') act({ ...readers, .../** @type {NonNullable<ReturnType<typeof readAct>>} */ (fields), output });
    else if (verb === 'undo') undo({ ...readers, .../** @type {NonNullable<ReturnType<typeof readUndo>>} */ (fields), output });
    else if (verb === 'show-first') markShowFirst({ ...readers, .../** @type {NonNullable<ReturnType<typeof readShowFirst>>} */ (fields), output });
    else moveOnBoard({ ...readers, .../** @type {NonNullable<ReturnType<typeof readMove>>} */ (fields), output });
    return 0;
  } catch (error) {
    return refuse(error);
  }
}

if (import.meta.main) {
  process.exitCode = await main();
}
