#!/usr/bin/env node
// owner-queue.mjs — prints what waits on the owner in this repository as one JSON document (format 1) on stdout, or,
// with `act`, writes one queue panel answer to a card, with `relay`, sends the owner's answer to a waiting merge to the
// project's coordinator, with `undo`, takes a put-aside, accepted or rejected card
// back, with `move`, moves a card on the board, with `show-first`, sets or removes a card's show-me-first marker, with
// `approve-deferral`, writes an approval of deferred findings or testing gaps, with `prepare-approval`, prints whether
// that approval, or one of testing gaps or a settings change, can be asked, with `report`, prints the report of
// one merge commit as one JSON document, or, with `proof`, prints the test receipts and diff of one job version as one
// JSON document. Run from the repository root. Run from a Home root, `--projects` prints the Home's coordinated
// projects as `{"format":1,"projects":[{"name","path"}]}`, and `--project=<name> --clone=<path>`, alone or after
// `report` or `proof` and its options, reads that enrolled project's queue, merge report or job version from the board
// and repository the Home lists for it, running git in its clone, so the product needs no script of its own; after
// `act`, `relay`, `undo`,
// `move` or `show-first` it writes to that board and repository instead of the Home's own, `relay`'s line naming the
// project and `act` refusing `pick`. The project must be listed, coordinated, its clone `<path>` and its origin the
// listed repository, or the command refuses before any board read. `approve-deferral` takes the pair too, and so does
// `prepare-approval`, which reads the project from the Home holding this script or the pinned workflow snapshot it runs from,
// so it runs from any folder of that Home or from the enrolled clone; it refuses where that checkout is not a Home's top
// level holding its project list. Run from a snapshot, with or without the pair, `prepare-approval` first refuses one that
// differs from its commit.
//
//   node scripts/owner-queue.mjs
//   node scripts/owner-queue.mjs --projects
//   node scripts/owner-queue.mjs --project=<name> --clone=<path>
//   node scripts/owner-queue.mjs act --card=<n> --action=<park|answer|keep|drop|pick> --version=<v> [--reply=<text>] [--proposal=<k>] [--project=<name> --clone=<path>]
//   node scripts/owner-queue.mjs relay --card=<key> --version=<v> --reply=<text> [--project=<name> --clone=<path>]
//   node scripts/owner-queue.mjs undo --card=<n> --action=<park|keep|drop> --record=<json> [--project=<name> --clone=<path>]
//   node scripts/owner-queue.mjs move --card=<n> --move=<ready|backlog|up|place> --version=<v> [--to=<k>] [--project=<name> --clone=<path>]
//   node scripts/owner-queue.mjs show-first --card=<n> --state=<on|off> [--head=<40 lowercase hex> --identity=<40 lowercase hex>[,<40 lowercase hex>...]] [--project=<name> --clone=<path>]
//   node scripts/owner-queue.mjs approve-deferral --card=<n> --head=<40 lowercase hex> --review=<64 lowercase hex> --pull=<url> [--kind=testing-gaps --shown=<question text> | --kind=<deferral|testing-gaps> --shown=<question text> --terminal=<terminal> --ask-id=<id> --window=<id>] [--project=<name> --clone=<path>]
//   node scripts/owner-queue.mjs prepare-approval --card=<n> --kind=<deferral|testing-gaps|settings> [--project=<name> --clone=<path>]
//   node scripts/owner-queue.mjs report --sha=<40 or 64 lowercase hex> [--project=<name> --clone=<path>]
//   node scripts/owner-queue.mjs proof --card=<n> --head=<40 lowercase hex> --identity=<40 lowercase hex>[,<40 lowercase hex>...] [--project=<name> --clone=<path>]
//
// Without an argument, and with `report` or `proof`, it writes nothing. `act` writes only the action's route, and only
// where the queue read again still holds card <n> at version <v> and the action answers its item, `pick` making
// proposal <k> of a weekly retro a card; after park, keep or drop its last stdout line is `owner-queue: undo record
// <json>`. `relay` writes nothing to the card: where the queue read again still holds card
// <key>, a card number, at version <v> as a complete merge, it
// sends the queue panel answer line to the one receptive coordinator terminal with `hc send`. `undo` takes that record and writes the action's inverse only where the card is
// still as the action left it. `move` writes the move only where the board read again still holds card <n> at the
// version <v> the board section drew and the move fits it. `show-first` writes the marker only where the board read again
// holds card <n> in a column it applies to and the marker is not in that state already. With `--head` and `--identity`,
// which only `off` takes and only together, it removes the marker only where card <n>'s merge and its job's worktree are at
// that version, as `proof` names one, and adds it back where the job moved during the write. `approve-deferral` writes the
// fabraik/owner-deferral commit status on <head>, naming pull request <url> as its target, only where the one open pull
// request from job/<n> is on main at <head> with that URL and no auto-merge request or merge-queue entry, it and the
// saved write-up at <head> in the job worktree git registers on job/<n> pass the shared approval readiness, its body's
// review fingerprint is <review> and its review line balances and defers a finding, and not where that approval for that
// pull request is already the latest; the coordinator
// copies <head>, <review> and <url> from the question the owner answered. `prepare-approval` writes nothing: it reads what
// `approve-deferral` reads, and for `settings` the head's settings verdict, and prints one JSON line,
// `{"format":1,"verdict":"ready-to-ask","card","kind","pull","head","approval","covers"}` with `covers` the Approval covers
// line the question ends on, the same without `covers` where `verdict` is `already-approved`, or
// `{"format":1,"verdict":"repair-required","card","kind","head","causes":[{"reason","detail"}]}` naming every finding.
// `proof` prints `{"format":1,"receipts","diff"}`, each part `{"text","lines","shown"}`, its first lines, how many it has
// and how many are shown, or `{"unread"}` with the cause, only where job/<n>'s worktree is at <head> and its saved
// write-up's files have the ids `--identity` names, body.md's first and then each screenshot's; it makes no GitHub call.
// scripts/lib/owner-queue.mjs holds the reading and the routes. Each verb but `report`, `proof`, `approve-deferral` and
// `prepare-approval` reads the GitHub account with `gh api user --jq .login`; a failed read, or output that is not one
// login, leaves the account unknown, which the document tolerates, `act` and `undo` refuse and `move` and `show-first`
// do not need.
//
// Exit 0 whenever it printed a document, wrote or sent the answer, took it back, moved the card, set the marker or
// approved the deferral. 1: it could not, or `act`, `relay`, `undo`, `move`, `show-first`, `approve-deferral`,
// `prepare-approval` or `proof` refused (the reason is one line on stderr). `prepare-approval` exits 0 on ready-to-ask,
// 3 on already-approved and 4 on repair-required. A `show-first` naming a version exits 7 where the job moved during the
// write and the marker could not be put back, so it is off, and 8 where a label call failed and the marker is not known;
// once it has tried the removal, its exit 1 means only that the marker was put back. 2: any other argument shape, refused before any read with the usage
// line, `report`'s, `prepare-approval`'s and `proof`'s own for their shapes and the reads' own for a shape that opens
// with an option. The queue panel the Herdr add-on installs runs this command in each repository it lists. The
// environment variable FABRAIK_QUEUE_NOTIFICATIONS steers only the queue document read, with no argument or with
// `--project` and `--clone`: unset collects the document's `notifications` evidence and `omit` skips its reads and leaves the field out, as the
// panel's refresh asks; any other value refuses that read with exit 2 and a usage line before any read. Every other command ignores it.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { hostname } from 'node:os';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';
import { configuredTracker } from './lib/board.mjs';
import { ghExec, ghStart, readGitHubLogin } from './lib/gh-exec.mjs';
import { herdrCommand } from './lib/board-claim.mjs';
import { relayToCoordinator } from './lib/coordinator.mjs';
import { gitEnvironment, longRealpath } from './lib/factory-sync.mjs';
import { coordinatedHomeProjects, enrolledProject, workingHome } from './lib/home-project.mjs';
import { defaultRunner, PULL_URL, readCoordinator } from './lib/merge-evidence.mjs';
import { ACTIONS, FORMAT, MOVES, SHOW_FIRST_STATES, UNDOABLE, act, approveDeferral, collect, markShowFirst, moveOnBoard, prepareApproval, relayAnswer, report, undo, validApprovalSource, versionProof } from './lib/owner-queue.mjs';
import { gitExecutable } from './lib/posix-shell.mjs';
import { coordinatorRuntimesOf } from './lib/runtimes.mjs';
import { verifyWorkflowSnapshot, workflowRoots } from './lib/workflow-pin.mjs';

const USAGE = 'usage: node scripts/owner-queue.mjs [act --card=<n> --action=<park|answer|keep|drop|pick> --version=<v> [--reply=<text>] [--proposal=<k>] [--project=<name> --clone=<path>] | relay --card=<key> --version=<v> --reply=<text> [--project=<name> --clone=<path>] | undo --card=<n> --action=<park|keep|drop> --record=<json> [--project=<name> --clone=<path>] | move --card=<n> --move=<ready|backlog|up|place> --version=<v> [--to=<k>] [--project=<name> --clone=<path>] | show-first --card=<n> --state=<on|off> [--head=<40 lowercase hex> --identity=<40 lowercase hex>[,<40 lowercase hex>...]] [--project=<name> --clone=<path>] | approve-deferral --card=<n> --head=<40 lowercase hex> --review=<64 lowercase hex> --pull=<url> [--project=<name> --clone=<path>]]';
// The pair naming a Home's enrolled project, which the reads, `report`, `proof` and every write verb take.
const ENROLLED_OPTIONS = { project: { type: 'string' }, clone: { type: 'string' } };
const ACT_OPTIONS = { card: { type: 'string' }, action: { type: 'string' }, version: { type: 'string' }, reply: { type: 'string' }, proposal: { type: 'string' }, ...ENROLLED_OPTIONS };
const RELAY_OPTIONS = { card: { type: 'string' }, version: { type: 'string' }, reply: { type: 'string' }, ...ENROLLED_OPTIONS };
const UNDO_OPTIONS = { card: { type: 'string' }, action: { type: 'string' }, record: { type: 'string' }, ...ENROLLED_OPTIONS };
// A refused `report`, `prepare-approval` or `proof` shape prints its own usage line, so USAGE keeps the form the
// panel's other verbs are refused with.
const REPORT_USAGE = 'usage: node scripts/owner-queue.mjs report --sha=<40 or 64 lowercase hex> [--project=<name> --clone=<path>]';
const PREPARE_APPROVAL_USAGE = 'usage: node scripts/owner-queue.mjs prepare-approval --card=<n> --kind=<deferral|testing-gaps|settings> [--project=<name> --clone=<path>]';
const PROOF_USAGE = 'usage: node scripts/owner-queue.mjs proof --card=<n> --head=<40 lowercase hex> --identity=<40 lowercase hex>[,<40 lowercase hex>...] [--project=<name> --clone=<path>]';
const READ_USAGE = 'usage: node scripts/owner-queue.mjs [--projects | --project=<name> --clone=<path>]';
const NOTIFICATIONS_USAGE = 'usage: FABRAIK_QUEUE_NOTIFICATIONS is unset (collect notification evidence) or omit (skip it)';
const READ_OPTIONS = { projects: { type: 'boolean' }, ...ENROLLED_OPTIONS };
const MOVE_OPTIONS = { card: { type: 'string' }, move: { type: 'string' }, version: { type: 'string' }, to: { type: 'string' }, ...ENROLLED_OPTIONS };
const SHOW_FIRST_OPTIONS = { card: { type: 'string' }, state: { type: 'string' }, head: { type: 'string' }, identity: { type: 'string' }, ...ENROLLED_OPTIONS };
const APPROVE_DEFERRAL_OPTIONS = { card: { type: 'string' }, head: { type: 'string' }, review: { type: 'string' }, pull: { type: 'string' }, kind: { type: 'string' }, shown: { type: 'string' },
  terminal: { type: 'string' }, 'ask-id': { type: 'string' }, window: { type: 'string' }, ...ENROLLED_OPTIONS };
const REPORT_OPTIONS = { sha: { type: 'string' }, ...ENROLLED_OPTIONS };
const PREPARE_APPROVAL_OPTIONS = { card: { type: 'string' }, kind: { type: 'string' }, ...ENROLLED_OPTIONS };
const PROOF_OPTIONS = { card: { type: 'string' }, head: { type: 'string' }, identity: { type: 'string' }, ...ENROLLED_OPTIONS };
const APPROVAL_KINDS = ['deferral', 'testing-gaps', 'settings'];
// The exit code of each `prepare-approval` verdict.
const PREPARED_EXITS = { 'ready-to-ask': 0, 'already-approved': 3, 'repair-required': 4 };
// The exit code and the stderr words of each end of a `show-first` naming a version that did not finish.
const UNFINISHED_RELEASES = { 'left off': { code: 7, words: 'left off' }, unknown: { code: 8, words: 'not confirmed' } };
const CARD = /^[1-9]\d*$/;
const DIGEST = /^[0-9a-f]{64}$/;
const HEAD = /^[0-9a-f]{40}$/;
const IDENTITY = /^[0-9a-f]{40}(?:,[0-9a-f]{40})*$/;
const COMMIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
// The checkout this script's code comes from and the one holding it, which differ in a job's pinned workflow snapshot.
const { code, operating } = workflowRoots(new URL('./lib/workflow-pin.mjs', import.meta.url).href);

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

// The `show-first` request, or null for any other shape: a positive card number, a marker state, for `off` optionally a
// version, its head of 40 lowercase hex and its identity as `proof` takes it, never one alone, and optionally one enrolled
// project, with no other option or operand.
function readShowFirst(args) {
  const values = strictValues(args, SHOW_FIRST_OPTIONS);
  if (values === null) return null;
  const { card, state, head, identity } = values;
  if (!CARD.test(card ?? '') || !SHOW_FIRST_STATES.includes(state ?? '')) return null;
  if (head === undefined && identity === undefined) return withEnrolled(values, { card: Number(card), state });
  if (state !== 'off' || !HEAD.test(head ?? '') || !IDENTITY.test(identity ?? '')) return null;
  return withEnrolled(values, { card: Number(card), state, head, identity });
}

// The `approve-deferral` request, or null for any other shape: a positive card number, a head of 40 lowercase hex, a
// review fingerprint of 64 lowercase hex and a pull request URL. An owner supplies the question only for testing gaps.
// Chief supplies an explicit kind, the question and all three delivery coordinates.
// Both forms take an optional enrolled project.
function readApproveDeferral(args) {
  const values = strictValues(args, APPROVE_DEFERRAL_OPTIONS);
  if (values === null) return null;
  const { card, head, review, pull, kind = 'deferral', shown, terminal, 'ask-id': askId, window } = values;
  if (!CARD.test(card ?? '') || !HEAD.test(head ?? '') || !DIGEST.test(review ?? '') || !PULL_URL.test(pull ?? '')) return null;
  if (terminal !== undefined && values.kind === undefined) return null;
  if (!validApprovalSource({ kind, shown, terminal, askId, window })) return null;
  return withEnrolled(values, { card: Number(card), terminal, askId, window, head: /** @type {string} */ (head), review: /** @type {string} */ (review), pull: /** @type {string} */ (pull), kind: /** @type {'deferral' | 'testing-gaps'} */ (kind), shown });
}

// The `prepare-approval` request, or null for any other shape: a positive card number, an approval kind and optionally
// one enrolled project, with no other option or operand.
function readPrepareApproval(args) {
  const values = strictValues(args, PREPARE_APPROVAL_OPTIONS);
  if (values === null) return null;
  const { card, kind } = values;
  if (!CARD.test(card ?? '') || !APPROVAL_KINDS.includes(kind ?? '')) return null;
  return withEnrolled(values, { card: Number(card), kind: /** @type {'deferral' | 'testing-gaps' | 'settings'} */ (kind) });
}

// The Home holding this script: its own checkout or, in a pinned workflow snapshot, the checkout that owns the snapshot,
// where its real path is that checkout's git top level and holds the Home's project list.
function scriptHome() {
  const home = longRealpath(operating);
  let top;
  try {
    top = longRealpath(workingHome(defaultRunner(gitExecutable(), 'git.exe', { cwd: home, env: gitEnvironment() })));
  } catch {
    top = undefined;
  }
  if (top !== home || !existsSync(join(home, '.agents', 'home-projects.json'))) throw new Error('run the Home\'s own scripts/owner-queue.mjs');
  return home;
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

// The `proof` request, or null for any other shape: a positive card number, a head of 40 lowercase hex, an identity of
// one or more ids of 40 lowercase hex joined by commas and, optionally, one enrolled project, with no other option or
// operand.
function readProof(args) {
  const values = strictValues(args, PROOF_OPTIONS);
  if (values === null) return null;
  const { card, head, identity } = values;
  if (!CARD.test(card ?? '') || !HEAD.test(head ?? '') || !IDENTITY.test(identity ?? '')) return null;
  return withEnrolled(values, { card: Number(card), head: /** @type {string} */ (head), identity: /** @type {string} */ (identity) });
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
  else if (verb === 'prepare-approval') request = readPrepareApproval(args.slice(1));
  else if (verb === 'report') request = readReport(args.slice(1));
  else if (verb === 'proof') request = readProof(args.slice(1));
  if (request === null) {
    const usages = { report: REPORT_USAGE, 'prepare-approval': PREPARE_APPROVAL_USAGE, proof: PROOF_USAGE };
    // Only the object's own keys name a verb, never an inherited property such as `constructor`.
    output.error(Object.hasOwn(usages, verb) ? usages[verb] : verb?.startsWith('--') ? READ_USAGE : USAGE);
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
    if (verb === 'prepare-approval' && code !== operating) verifyWorkflowSnapshot({ cwd: operating, commit: basename(code), dir: code });
    // An enrolled project is read from its clone, and read and written on the GitHub board its Home lists.
    const { project, clone, ...fields } = /** @type {{ project?: string, clone?: string }} */ (request);
    // `prepare-approval` reads the Home holding this script, so it runs from the enrolled clone too.
    const home = project === undefined ? undefined : verb === 'prepare-approval' ? scriptHome() : workingHome();
    const enrolled = project === undefined ? null : enrolledProject({ project, clone: /** @type {string} */ (clone), home });
    // The configured tracker is read unless the request names an enrolled project, so a retired one is refused.
    if (enrolled === null) configuredTracker();
    const folder = enrolled?.root ?? root;
    const git = gitExecutable();
    if (git === null) throw new Error('found no git.exe in an absolute PATH entry');
    // An undefined `maxBuffer` would lift Node's default limit, so it and `timeout` are passed only where they are given.
    const run = (gitArgs, /** @type {{ maxBuffer?: number, timeout?: number }} */ { maxBuffer, timeout } = {}) => execFileSync(git, gitArgs, {
      cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...(maxBuffer === undefined ? {} : { maxBuffer }), ...(timeout === undefined ? {} : { timeout }),
    });
    if (verb === 'report') {
      const { sha } = /** @type {NonNullable<ReturnType<typeof readReport>>} */ (fields);
      return report({ sha, executor: ghExec, run, fetch, repositoryName: enrolled?.repository }).then((document) => {
        output.log(JSON.stringify(document, null, 2));
        return 0;
      }, refuse);
    }
    if (verb === 'proof') {
      const document = versionProof({ .../** @type {NonNullable<ReturnType<typeof readProof>>} */ (fields), root: folder, run });
      output.log(JSON.stringify(document, null, 2));
      return 0;
    }
    if (verb === 'approve-deferral') {
      approveDeferral({ .../** @type {NonNullable<ReturnType<typeof readApproveDeferral>>} */ (fields), output, executor: ghExec, repositoryName: enrolled?.repository, readBoard: enrolled?.readBoard, root: folder, run });
      return 0;
    }
    if (verb === 'prepare-approval') {
      const prepared = prepareApproval({ .../** @type {NonNullable<ReturnType<typeof readPrepareApproval>>} */ (fields), executor: ghExec, repositoryName: enrolled?.repository, root: folder, run });
      output.log(JSON.stringify(prepared));
      return PREPARED_EXITS[prepared.verdict];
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
      ...(!reading ? { login: readGitHubLogin() } : { start: ghStart, home }),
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
    else if (verb === 'show-first') {
      const marking = /** @type {NonNullable<ReturnType<typeof readShowFirst>>} */ (fields);
      const end = markShowFirst({ ...readers, ...marking, output });
      if (end !== undefined) {
        const { code, words } = UNFINISHED_RELEASES[end];
        output.error(`owner-queue: card ${marking.card}: show-me-first ${words}`);
        return code;
      }
    }
    else moveOnBoard({ ...readers, .../** @type {NonNullable<ReturnType<typeof readMove>>} */ (fields), output });
    return 0;
  } catch (error) {
    return refuse(error);
  }
}

if (import.meta.main) {
  process.exitCode = await main();
}
