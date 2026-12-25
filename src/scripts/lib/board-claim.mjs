// board-claim.mjs — the claim of a picked card on the GitHub Projects tracker.
//
// Exit codes: 0 free, 1 refused (bad argument, runtime, hostname, tracker or a worker's claim), 2 could not confirm
// before any write, 3 not free, 4 another claim is first, 5 could not confirm after writing began.
// Every refusal happens before any `gh` call, except that `--project` reads the listed board owner's
// account type and refuses an answer that is neither a User nor an Organization, and that a worker's
// claim reads its credential first and is refused for its login or Home after the card's reads, before
// any write. With `--project`, run from a home, every read and write is on the board and repository of the project the home's
// `.agents/home-projects.json` lists under that name (homeProject, home-project.mjs). The free check judges the card read and the board
// read against the intake document exactly as the resume skill's hand claim steps do, which
// `references/claim-reads.md` holds. Claim mode then claims a free card as those steps do: the
// move to In progress, the assignee and the `Claim:` comment, in that order, then the card read
// again. Of the claims that read shows and the read before did not, the first in GitHub's comment
// order holds the card.
//
// A claim that carries a worker's marks, either `FABRAIK_ADMITTED_LOGIN` or `FABRAIK_ADMITTED_HOME_COMMIT`
// defined, writes only where both and `GH_HOST=github.com` are valid, gh is signed in as that login and the
// working folder is a Home on `main` at that commit with no change (worker-home.mjs). It reads the active account's
// credential once, before any other `gh` call, and every later call uses it, so a later account switch cannot
// change who writes. Only each of those calls' own environment holds it. The Home is checked once, right before the
// first write. `--check` is not guarded.
//
// `main(args, deps)` takes its `gh` executor, hostname, clock and output from `deps`, so a
// test needs no process and no `gh`.

import { execFile } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { hostname as machineHostname } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { CONFIGURED_BOARD, foldCardTextLine, isClaim, newestClaim } from './board.mjs';
import * as boardConfig from './board-config.mjs';
import { moveCards } from './board-move.mjs';
import { ghExec, isGitHubLogin, readGitHubLogin, runGh } from './gh-exec.mjs';
import { homeJobOf, workingHomeProject } from './home-project.mjs';
import { recordJobEvent } from './job-history.mjs';
import { parseWorktreeList } from './job-cards.mjs';
import { LOCAL_HERDR_TERMINAL } from './runtimes.mjs';
import { trackerOf } from './tracker.mjs';
import { reviewedHomeProblem, secureHomeGit } from './worker-home.mjs';

export const RUNTIMES = ['Claude Code', 'Codex', 'Claude Code cloud'];

const HOSTNAME = /^[A-Za-z0-9][A-Za-z0-9.-]*$/;
const ISSUE = /^[1-9]\d*$/;
const COMMIT = /^[0-9a-f]{40}([0-9a-f]{24})?$/;

export const BOARD_CLAIM_USAGE =
  'usage: node scripts/board-claim.mjs <issue#> --intake <file> --runtime "<Claude Code|Codex|Claude Code cloud>"\n' +
  '       node scripts/board-claim.mjs <issue#> --intake <file> --check\n' +
  '       node scripts/board-claim.mjs <issue#> --project <name> --intake <file> <--runtime "<name>"|--check>   from a home, on the board of the project <name> the home lists\n' +
  '       node scripts/board-claim.mjs --help   prints the modes, with no board read';

export const BOARD_CLAIM_HELP = [
  BOARD_CLAIM_USAGE,
  '',
  '  --intake <file>   the board intake the card was picked from, judged against the live reads',
  '  --runtime <name>  claim the card for this runtime, when it is free',
  '  --check           judge whether the card is free and write nothing',
  '  --project <name>  read and claim on the board and repository of the project <name> the home lists',
  '  exit codes: 0 free, 1 refused, 2 could not confirm, 3 not free, 4 another claim is first,',
  '              5 could not confirm after writing began',
].join('\n');

// A flag's value, which may not itself be a flag.
const valueAfter = (rest, i) => (i + 1 < rest.length && !rest[i + 1].startsWith('--') ? rest[i + 1] : undefined);

// Throws the refusal for any argument the usage does not name, and returns the call otherwise.
function parseArgs(args) {
  const [issue, ...rest] = args;
  if (!ISSUE.test(issue ?? '') || !Number.isSafeInteger(Number(issue))) throw new Error(`the first argument must be a card number\n${BOARD_CLAIM_USAGE}`);
  const call = { issue: Number(issue), check: false };
  for (let i = 0; i < rest.length; i += 1) {
    const flag = rest[i];
    if (flag === '--check' && !call.check) {
      call.check = true;
    } else if ((flag === '--intake' || flag === '--runtime' || flag === '--project') && call[flag.slice(2)] === undefined && valueAfter(rest, i) !== undefined) {
      call[flag.slice(2)] = valueAfter(rest, i);
      i += 1;
    } else {
      throw new Error(`unrecognised or repeated argument "${flag}"\n${BOARD_CLAIM_USAGE}`);
    }
  }
  if (call.intake === undefined) throw new Error(`--intake <file> is required\n${BOARD_CLAIM_USAGE}`);
  if (call.check === (call.runtime !== undefined)) throw new Error(`give exactly one of --runtime and --check\n${BOARD_CLAIM_USAGE}`);
  return call;
}

// A read or an intake the check cannot judge; its message is the `Could not confirm` reason.
class Unconfirmed extends Error {}

// A failed gh call's reason on one line: its stderr where it printed one, else its message.
const failure = (err) => String(typeof err?.stderr === 'string' && err.stderr.trim() !== '' ? err.stderr : err?.message ?? err).trim().replace(/\s+/g, ' ');

function readJson(exec, args, what) {
  let out;
  try {
    out = exec(args);
  } catch (err) {
    throw new Unconfirmed(`the ${what} failed: ${failure(err)}`);
  }
  try {
    return JSON.parse(out);
  } catch {
    throw new Unconfirmed(`the ${what} returned malformed JSON`);
  }
}

// A comment's first line as the hand card read cuts it: after leading whitespace, up to the first CR or LF.
const firstLine = (body) => body.trimStart().split(/[\r\n]/)[0];

// The card read in `repo`, oldest comment first, and its lines in the hand read's form.
function readCard(exec, issue, repo) {
  const reply = readJson(exec, ['issue', 'view', String(issue), '--repo', repo, '--json', 'state,assignees,comments'], 'card read');
  const { state, assignees, comments } = reply ?? {};
  if (typeof state !== 'string' || !Array.isArray(assignees) || !assignees.every((a) => typeof a?.login === 'string')
    || !Array.isArray(comments) || !comments.every((c) => typeof c?.body === 'string')) {
    throw new Unconfirmed('the card read is incomplete: it lacks the state, the assignees or the comments');
  }
  const card = { state, assignees: assignees.map((a) => a.login), comments };
  const lines = [
    ['state', state],
    ['assignees', card.assignees],
    ...comments.flatMap((c, i) => (isClaim(c.body) ? [['claim', i + 1, c.author?.login, c.createdAt, c.url, firstLine(c.body)]] : [])),
    ['comments', comments.length],
  ];
  return { card, lines };
}

const BOARD_QUERY = 'query($owner: String! $repo: String! $issue: Int!) { repository(owner: $owner name: $repo) { issue(number: $issue) { parent { number } projectItems(first: 20) { totalCount nodes { project { number owner { ... on User { login } ... on Organization { login } } } fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { name } } } } } } }';

// The board read of the card in `repo`, in the hand read's form: one `board` line per project the card is on, then `boards`.
function readBoard(exec, issue, repo) {
  const [owner, name] = repo.split('/');
  const reply = readJson(exec, [
    'api', 'graphql',
    '-f', `owner=${owner}`, '-f', `repo=${name}`, '-F', `issue=${issue}`,
    '-f', `query=${BOARD_QUERY}`,
  ], 'board read');
  const items = reply?.data?.repository?.issue?.projectItems;
  if (!Array.isArray(items?.nodes)) throw new Unconfirmed('the board read is incomplete: it has no project list');
  const number = reply.data.repository.issue.parent?.number;
  return {
    lines: [
      ...items.nodes.map((node) => ['board', node?.project?.owner?.login, node?.project?.number, node?.fieldValueByName?.name]),
      ['boards', items.totalCount],
    ],
    // The card's parent card, where the read names a valid one; the history record leaves it out otherwise.
    parent: Number.isSafeInteger(number) && number > 0 ? number : undefined,
  };
}

const nonblank = (value) => typeof value === 'string' && value.trim() !== '';

// The card's column on the target's board, from a complete board read only.
function boardColumn(lines, { board, label }) {
  const boards = lines.slice(0, -1);
  const count = lines.at(-1)[1];
  if (!Number.isInteger(count) || count !== boards.length) throw new Unconfirmed(`the board read is incomplete: it counts ${JSON.stringify(count)} project(s) and lists ${boards.length}`);
  if (!boards.every(([, owner, number]) => nonblank(owner) && Number.isInteger(number) && number > 0)) {
    throw new Unconfirmed('the board read is incomplete: a project has no owner or number');
  }
  // GitHub logins ignore letter case, so the board read's owner may differ from the list's only by it.
  const matches = boards.filter(([, owner, number]) => owner.toLowerCase() === board.owner.toLowerCase() && number === board.project);
  if (matches.length !== 1) throw new Unconfirmed(`the board read is incomplete: ${matches.length} of its projects are the ${label}`);
  const column = matches[0][3];
  if (!nonblank(column)) throw new Unconfirmed(`the board read is incomplete: the card has no column on the ${label}`);
  return column;
}

// The intake document's facts about the card: its column, assignees and latest claim, from three
// anchored matches: the board line first, the end line last, and the card's summary section.
function readIntake(path, issue, { board: identity }) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (err) {
    throw new Unconfirmed(`the intake ${JSON.stringify(path)} could not be read: ${failure(err)}`);
  }
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();
  // The board line as board.mjs's intake prints it for this identity.
  const board = `${identity.owner}/${identity.repository} project ${identity.project}`;
  if (!lines[0]?.startsWith(`Board ${board} — `)) throw new Unconfirmed(`the intake's first line does not name the board ${board}`);
  if (lines.at(-1) !== `board intake: end of document, ${lines.length} line(s).`) {
    throw new Unconfirmed(`the intake does not end with the end line counting its ${lines.length} line(s)`);
  }
  const summaries = lines.findIndex((line) => line.startsWith('Card summaries: '));
  const heading = `=== #${issue} [`;
  const start = summaries < 0 ? -1 : lines.findIndex((line, i) => i > summaries && line.startsWith(heading));
  if (start < 0) throw new Unconfirmed(`the intake has no summary for #${issue}`);
  const end = lines.indexOf('', start);
  const section = lines.slice(start, end < 0 ? lines.length : end);

  const close = section[0].indexOf('] ', heading.length);
  const column = close < 0 ? '' : section[0].slice(heading.length, close);
  if (column.trim() === '') throw new Unconfirmed(`the intake's summary for #${issue} gives no column`);

  const assigneeLine = section.find((line) => line.startsWith('assignees: '))?.slice('assignees: '.length);
  const accounts = assigneeLine === 'none' ? [] : assigneeLine?.split(', ');
  if (accounts === undefined || !accounts.every((account) => /^@\S+$/.test(account))) {
    throw new Unconfirmed(`the intake's summary for #${issue} gives no readable assignees`);
  }

  const claimAt = section.findIndex((line) => line.startsWith('claim: '));
  const claimLine = section[claimAt] ?? '';
  const position = /^claim: comment ([1-9]\d*) of \d+$/.exec(claimLine)?.[1];
  let claim;
  if (/^claim: none in \d+ comment\(s\)$/.test(claimLine)) {
    claim = null;
  } else if (position !== undefined && section[claimAt + 1]?.startsWith('| ')) {
    const more = section.slice(claimAt + 2);
    const folded = more.findIndex((line) => !line.startsWith('|+ '));
    claim = { position: Number(position), lines: [section[claimAt + 1], ...more.slice(0, folded < 0 ? more.length : folded)] };
  } else {
    throw new Unconfirmed(`the intake's summary for #${issue} gives no latest claim: ${JSON.stringify(claimLine)}`);
  }
  return { column, assignees: accounts.map((account) => account.slice(1)), claim };
}

// Why complete reads show the card not free, or null when it is free.
function notFreeReason(card, column, intake) {
  if (card.state !== 'OPEN') return `the card is ${JSON.stringify(card.state)}`;
  if (column !== intake.column) return `the card is in ${JSON.stringify(column)}, not ${JSON.stringify(intake.column)} as at intake`;
  if (!isDeepStrictEqual([...card.assignees].sort(), [...intake.assignees].sort())) return 'the card\'s assignees differ from the intake\'s';
  // The intake's comment count is ignored: a comment that is not a claim does not change who holds the card.
  const newest = card.comments.findLastIndex((c) => isClaim(c.body));
  const claim = newest < 0 ? null : { position: newest + 1, lines: foldCardTextLine(firstLine(card.comments[newest].body)) };
  if (!isDeepStrictEqual(claim, intake.claim)) return 'the card\'s latest claim differs from the intake\'s';
  const held = card.comments.findIndex((c) => c.body.trimStart().startsWith('Needs owner:'));
  if (held >= 0) return `comment ${held + 1} begins "Needs owner:", which holds the card for the owner`;
  return null;
}

// The free check: the reads, each printed as `before:` lines, then the intake's facts as `intake:`
// lines, then the judgment with the card read's lines. Throws Unconfirmed for anything it cannot judge.
function freeCheck(call, target, exec, output) {
  const intake = readIntake(call.intake, call.issue, target);
  const { card, lines: cardLines } = readCard(exec, call.issue, target.repo);
  const { lines: boardLines, parent } = readBoard(exec, call.issue, target.repo);
  for (const line of [...cardLines, ...boardLines]) output.log(`before: ${JSON.stringify(line)}`);
  for (const line of [
    ['column', intake.column],
    ['assignees', intake.assignees],
    intake.claim === null ? ['claim', 'none'] : ['claim', intake.claim.position, ...intake.claim.lines],
  ]) output.log(`intake: ${JSON.stringify(line)}`);
  return { notFree: notFreeReason(card, boardColumn(boardLines, target), intake), before: cardLines, parent };
}

const CLAIM_COLUMN = 'In progress';

// The time as `date -u +%Y-%m-%dT%H:%MZ` prints it: the minute is cut, never rounded.
const claimTime = (date) => `${date.toISOString().slice(0, 16)}Z`;

// A worker's Home that failed its check right before the claim's first write; its message is the refusal code.
class HomeRefused extends Error {}

// `exec` for a worker's claim, checking its Home once, right before the first write. moveCards makes only GraphQL reads
// before it writes, so any other call counts as that write.
function homeCheckedExec(exec, { home, commit }) {
  let checked = false;
  return (args) => {
    if (!checked && !(args[0] === 'api' && args[1] === 'graphql')) {
      const problem = reviewedHomeProblem(home, commit);
      if (problem) throw new HomeRefused(problem);
      checked = true;
    }
    return exec(args);
  };
}

const claimsOf = (lines) => lines.filter(([kind]) => kind === 'claim');

// The claim of a free card: its three writes in order, each printed as a `wrote:` line once made,
// then the card read again, printed as `after:` lines and judged against the read before the claim.
// Returns the exit: 0 the session's own claim holds the card, 4 another claim is first, 5 a write
// failed, with no later write made, or the card read again cannot confirm the hold. Throws HomeRefused,
// with nothing written, where `exec` does.
function claim(call, { board, repo }, exec, { hostname, now }, before, output) {
  const body = `Claim: ${hostname}, ${call.runtime}, ${claimTime(now())}`;
  const wrote = (line) => output.log(`wrote: ${JSON.stringify(line)}`);
  const unconfirmed = (reason) => {
    output.log(`outcome: Could not confirm: ${reason}`);
    return 5;
  };
  /** @type {[string, () => unknown][]} */
  const writes = [
    ['the move to In progress', () => {
      const [{ skipped }] = moveCards([{ issueNumber: call.issue, statusName: CLAIM_COLUMN }], exec, 'Status', board);
      wrote(['column', CLAIM_COLUMN, ...(skipped ? ['already there'] : [])]);
    }],
    ['the assignee write', () => {
      exec(['issue', 'edit', String(call.issue), '--repo', repo, '--add-assignee', '@me']);
      wrote(['assignee', '@me']);
    }],
    ['the claim comment', () => exec(['api', '-X', 'POST', `repos/${repo}/issues/${call.issue}/comments`, '-f', `body=${body}`])],
  ];
  let reply;
  for (const [what, write] of writes) {
    try {
      reply = write();
    } catch (err) {
      // moveCards wraps what its executor throws and keeps it as the cause.
      const thrown = err instanceof HomeRefused ? err : /** @type {Error} */ (err).cause;
      if (thrown instanceof HomeRefused) throw thrown;
      return unconfirmed(`${what} failed, and no later write was made: ${failure(err)}`);
    }
  }

  // GitHub's "Create an issue comment" reply gives the new comment's id and address. Without them
  // the session cannot know its own claim, though the comment may well have been posted.
  let created;
  try {
    created = JSON.parse(/** @type {string} */ (reply));
  } catch {
    created = null;
  }
  const id = created?.id;
  const address = created?.html_url;
  if (!Number.isSafeInteger(id) || id <= 0 || !nonblank(address)) {
    wrote(['claim', body]);
    return unconfirmed('the claim comment was posted, but GitHub\'s reply gives no comment id and address to know it by');
  }
  wrote(['claim', body, address]);

  let after;
  try {
    after = readCard(exec, call.issue, repo);
  } catch (err) {
    if (!(err instanceof Unconfirmed)) throw err;
    return unconfirmed(err.message);
  }
  for (const line of after.lines) output.log(`after: ${JSON.stringify(line)}`);
  const claims = claimsOf(after.lines);
  if (!claims.every(([, , , , url]) => nonblank(url))) return unconfirmed('the card read after the claim is incomplete: a claim has no address');
  // A claim the read before the claim showed is history; the order of the rest is GitHub's alone.
  const history = new Set(claimsOf(before).map(([, , , , url]) => url));
  const fresh = claims.filter(([, , , , url]) => !history.has(url));
  const own = fresh.findIndex(([, , , , url]) => url.endsWith(`#issuecomment-${id}`));
  if (own < 0) return unconfirmed(`the card read after the claim shows no claim at ${address}`);
  if (own > 0) {
    output.log(`outcome: Another claim is first: comment ${fresh[0][1]} at ${fresh[0][4]} precedes the session's own claim, comment ${fresh[own][1]}`);
    return 4;
  }
  output.log(`outcome: Free: the session's own claim, comment ${fresh[0][1]} at ${address}, is the first new claim, so it holds the card`);
  return 0;
}

// What a worker's marks admit, undefined for a claim that carries neither FABRAIK_ mark, or null for marks
// that are not all valid.
function workerMarks() {
  const { FABRAIK_ADMITTED_LOGIN: login, FABRAIK_ADMITTED_HOME_COMMIT: commit, GH_HOST: host } = process.env;
  if (login === undefined && commit === undefined) return undefined;
  return isGitHubLogin(login) && COMMIT.test(commit ?? '') && host === 'github.com' ? { login, commit } : null;
}

// The active account's credential, or undefined where it cannot be read. Neither it nor the failed read's error, which
// could hold it, is reported.
function readCredential(exec) {
  try {
    return exec(['auth', 'token', '--hostname', 'github.com']).trim() || undefined;
  } catch {
    return undefined;
  }
}

export function main(args = process.argv.slice(2), deps = {}) {
  const output = deps.output ?? console;
  if (args.includes('--help')) {
    if (args.length > 1) {
      output.error(`board-claim: --help takes no other argument\n${BOARD_CLAIM_USAGE}`);
      return 1;
    }
    output.log(BOARD_CLAIM_HELP);
    return 0;
  }
  const refuse = (reason) => {
    output.error(`board-claim: ${reason}`);
    return 1;
  };
  let call;
  try {
    call = parseArgs(args);
  } catch (err) {
    return refuse(/** @type {Error} */ (err).message);
  }
  if (call.runtime !== undefined && !RUNTIMES.includes(call.runtime)) {
    return refuse(`--runtime must be exactly one of ${RUNTIMES.map((name) => `"${name}"`).join(', ')}`);
  }
  // The hostname only enters the claim comment, so a check never needs it.
  const hostname = deps.hostname ?? machineHostname();
  if (!call.check && !HOSTNAME.test(hostname)) {
    return refuse(`the hostname ${JSON.stringify(hostname)} cannot go into a claim comment`);
  }
  try {
    trackerOf(boardConfig);
  } catch (err) {
    return refuse(/** @type {Error} */ (err).message);
  }
  const refuseWorker = (code) => refuse(`this worker's claim was refused before any write: ${code}`);
  const gh = deps.ghExec ?? ghExec;
  let exec = gh;
  // A worker's claim secures Git and holds its credential before the project lookup, which starts both programs.
  let worker;
  const marks = call.check ? undefined : workerMarks();
  if (marks !== undefined) {
    if (marks === null) return refuseWorker('marks');
    // eslint-disable-next-line no-restricted-syntax -- plain realpath: not-windows, secureHomeGit refuses Windows
    const home = realpathSync(process.cwd());
    const problem = secureHomeGit(home);
    if (problem) return refuseWorker(problem);
    const credential = readCredential(gh);
    if (credential === undefined) return refuseWorker('login');
    const run = (args) => runGh(args, { ...process.env, GH_TOKEN: credential });
    exec = (args) => gh(args, run);
    worker = { ...marks, home };
  }
  // The board and repository every read and write uses: the configured ones, or with --project the listed entry's,
  // resolved before any board read.
  let target = { board: CONFIGURED_BOARD, repo: `${boardConfig.BOARD_OWNER}/${boardConfig.BOARD_REPOSITORY}`, label: 'configured board' };
  if (call.project !== undefined) {
    try {
      const { board, repository, root } = workingHomeProject(call.project, exec);
      target = { board, repo: repository, label: `board of project "${call.project}"`, root };
    } catch (err) {
      return refuse(/** @type {Error} */ (err).message);
    }
  }
  let notFree;
  let before;
  let parent;
  try {
    ({ notFree, before, parent } = freeCheck(call, target, exec, output));
  } catch (err) {
    if (!(err instanceof Unconfirmed)) throw err;
    output.log(`outcome: Could not confirm: ${err.message}`);
    return 2;
  }
  if (notFree !== null) {
    output.log(`outcome: Not free: ${notFree}`);
    return 3;
  }
  if (call.check) {
    output.log('outcome: Free: the card is open, in its intake column, with its intake assignees and latest claim and no owner question');
    return 0;
  }
  // GitHub logins ignore letter case.
  if (worker && readGitHubLogin(exec)?.toLowerCase() !== worker.login.toLowerCase()) return refuseWorker('login');
  let status;
  try {
    status = claim(call, target, worker ? homeCheckedExec(exec, worker) : exec, { hostname, now: deps.now ?? (() => new Date()) }, before, output);
  } catch (err) {
    if (!(err instanceof HomeRefused)) throw err;
    return refuseWorker(err.message);
  }
  if (status === 0) {
    // The claim's exit and output stay as they are: a refused record only prints its one failure line.
    recordJobEvent('claim', { root: target.root ?? process.cwd(), repository: { value: target.repo, source: 'declared' }, issue: call.issue, parent },
      { env: deps.env, output: (line) => output.error(line) });
  }
  return status;
}

// A Herdr command line, `hc` or `herdr-app`, run with its arguments: its exit code and output.
/** @typedef {(args: string[]) => Promise<{ code: number, stdout: string, stderr: string }>} HerdrCommand */

// A Herdr command line, `hc` or `herdr-app`: resolves its exit code and output, and rejects when it cannot run or, with a
// `timeout` in ms, runs past it. The limit is kept here, not in execFile, whose late kill discards the output yet reports exit 0.
export const herdrCommand = (executable, timeout = 0) => (commandArgs) => new Promise((resolve, reject) => {
  let timer;
  let timedOut = false;
  const child = execFile(executable, commandArgs, { encoding: 'utf8' }, (error, stdout, stderr) => {
    clearTimeout(timer);
    if (timedOut) reject(new Error(`${[executable, ...commandArgs].join(' ')} timed out after ${timeout} ms`));
    else if (error && typeof error.code !== 'number') reject(error);
    else resolve({ code: error ? error.code : 0, stdout, stderr });
  });
  if (timeout > 0) {
    timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeout);
  }
});

// Whether `error` is the timeout herdrCommand itself reports for an `hc` read. It matches the whole message, because a failed
// command's error can end in worker text that reads like one.
export const isHerdrTimeout = (error) => error instanceof Error && /^hc (?:ls|get) [^:]* timed out after \d+ ms$/.test(error.message);

// The `hc ls` listing with the labels `labels` (`key=value` words), including finished records where `all`.
// Throws when the list cannot be read or a row has no nonblank address. `machines` is as Herdr gave it, unvalidated.
export async function jobTerminalListing(hc, labels, all = false) {
  const listing = await hc(['ls', ...labels.flatMap((label) => ['--label', label]), ...(all ? ['--all'] : []), '--json']);
  try {
    if (listing.code !== 0) throw new Error();
    const { terminals, machines, hidden_finished: hiddenFinished } = JSON.parse(listing.stdout);
    if (!Array.isArray(terminals) || terminals.some((terminal) => !nonblank(terminal?.address))) throw new Error();
    return { terminals, machines, hiddenFinished };
  } catch {
    throw new Error(`hc ls could not list the job terminals: ${listing.stderr.trim() || (listing.code === 0 ? 'unreadable reply' : `exit ${listing.code}`)}`);
  }
}

export async function jobTerminals(hc, labels, all = false) {
  return (await jobTerminalListing(hc, labels, all)).terminals;
}

// The `hc get --json` record of terminal `address` as `interpret` reads it, or throws, naming what it could not do (`reading`).
// Another machine supplies the stderr of a remote read, so no error of one repeats it.
export async function readRecord(hc, address, reading, interpret) {
  const remote = address.includes('/');
  const refusal = (cause) => new Error(`hc get ${address} could not ${reading}: ${cause}`);
  let read;
  try {
    read = await hc(['get', address, '--json']);
  } catch (error) {
    if (!remote || isHerdrTimeout(error)) throw error;
    throw refusal('the command did not complete');
  }
  try {
    if (read.code !== 0) throw new Error();
    return interpret(JSON.parse(read.stdout));
  } catch {
    throw refusal((!remote && read.stderr.trim()) || (read.code === 0 ? 'unreadable reply' : `exit ${read.code}`));
  }
}

// The program `startJob` launches a job through; Herdr's record keeps it as `argv[0]` until the program is lost.
export const LAUNCH_PROGRAM = '/usr/bin/env';

// Whether the `hc ls` entry of terminal `address` is live, or throws, naming the address, where its state is no string.
export function isLive(address, state) {
  if (typeof state !== 'string') throw new Error(`hc ls listed terminal ${address} with no readable state`);
  return state === 'live';
}

/** @typedef {'finished' | 'running' | 'hidden' | 'resting' | 'unknown'} Activity */

// The one job state of `record`, an `hc get --json` terminal record, decided by the record's own `state`. `finished`: its
// program has ended. `running`: its foreground is a known runtime or a different process from the terminal, or it keeps the
// job launch form. `hidden`: it is live but Herdr shows no foreground, so it cannot be shown stopped; it counts as in use,
// and never permits an action or names a runtime. `resting`: its foreground is the terminal's own process and none of
// the above, as a kept shell's is. `unknown`: its state or a field a live record needs cannot be read, so the caller must refuse.
/** @param {any} record any because it is Herdr's parsed JSON terminal record. @returns {{ activity: Activity, running: boolean, status: string | undefined, labels: any }} */
export function classifyTerminal(record) {
  const labels = record?.labels;
  const as = (activity, status) => ({ activity, running: activity === 'running' || activity === 'hidden', status, labels });
  if (record?.state === 'finished') return as('finished');
  if (record?.state !== 'live') return as('unknown');
  const { pid, argv, foreground, status } = record;
  if (!Number.isInteger(pid) || !Array.isArray(argv) || typeof argv[0] !== 'string'
    || (status !== null && typeof status?.state !== 'string')) return as('unknown');
  if (foreground == null) return pid > 0 && argv[0] !== '' && argv.every((arg) => typeof arg === 'string') ? as('hidden', status?.state) : as('unknown');
  if (!Number.isInteger(foreground.pid)) return as('unknown');
  const runtime = foreground.name === 'claude' || foreground.name === 'codex';
  return as(runtime || foreground.pid !== pid || argv[0] === LAUNCH_PROGRAM ? 'running' : 'resting', status?.state);
}

// The classification of a record, or a throw where it is `unknown`: for `readRecord` callbacks, which name the refusal.
export function readableTerminal(record) {
  const terminal = classifyTerminal(record);
  if (terminal.activity === 'unknown') throw new Error();
  return terminal;
}

// Why a read that comes before an action refuses a `hidden` terminal. Thrown outside a `readRecord` callback, which would
// replace it with `unreadable reply`.
export const hiddenCause = (address) => `terminal ${address} is live but Herdr does not show its process; hc get ${address} --json shows its record`;

/** @typedef {import('./board-rules.mjs').Observation} Observation */
/** @typedef {(args: string[]) => { status: number | null, stdout: string, stderr: string }} GitRunner */
/** @typedef {{ readDir: (path: string) => string[], stat: (path: string) => { isFile(): boolean, mtime: Date }, readFile: (path: string, encoding: 'utf8') => string }} WorklogReads */

// Why the newest claim in `detail` cannot be checked on `hostname`, or its time where it can.
/** @returns {{ cause: string, claimedAt?: undefined } | { cause?: undefined, claimedAt: Date }} */
function claimCheck(detail, hostname) {
  if (detail.unavailable !== undefined) return { cause: `comments not read: ${detail.unavailable}` };
  const { machine, runtime, time } = newestClaim(detail.comments);
  if (machine === undefined) {
    return { cause: detail.commentsUnavailable === null ? 'no claim names a machine' : `comments not read: ${detail.commentsUnavailable}` };
  }
  // newestClaim ends the first line at a line feed only, so a lone carriage return still ends it here.
  const written = time?.split('\r')[0];
  // The time must read back exactly as written, which refuses another form and a date such as 30 February.
  const claimedAt = new Date(written ?? NaN);
  if (Number.isNaN(claimedAt.getTime()) || claimTime(claimedAt) !== written) return { cause: 'claim time unreadable' };
  if (machine !== hostname || runtime === 'Claude Code cloud') return { cause: `claimed on ${machine}, ${runtime}; this machine cannot check it` };
  return { claimedAt };
}

// Whether a live Herdr job terminal of `card`, launched from the integration checkout `checkout`, is running its job, as
// `classifyTerminal` judges its `hc get` record, which must name the same terminal. Every listed terminal is judged: a running
// one answers at once, and one that cannot be judged (a live local one with no launch folder, a record of another terminal or
// an `unknown` one) leaves the card unavailable only when none runs.
/** @param {HerdrCommand} hc */
async function jobLiveness(hc, card, checkout) {
  try {
    /** @type {string | null} */
    let unreadable = null;
    for (const { address, state, cwd } of await jobTerminals(hc, ['fabraik.role=job', `fabraik.card=${card}`])) {
      try {
        if (!LOCAL_HERDR_TERMINAL.test(address) || (typeof cwd === 'string' && cwd !== checkout) || !isLive(address, state)) continue;
        if (typeof cwd !== 'string') throw new Error(`hc ls gave job terminal ${address} no launch folder`);
        const read = await readRecord(hc, address, 'tell whether it is running and its status',
          (record) => (record.address !== address ? null : readableTerminal(record)));
        if (read === null) throw new Error(`hc get ${address} returned another terminal`);
        if (read.running) return { running: address };
      } catch (error) {
        if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') throw error;
        unreadable ??= /** @type {Error} */ (error).message;
      }
    }
    return unreadable === null ? { running: null } : { unavailable: unreadable };
  } catch (error) {
    const { code, message } = /** @type {NodeJS.ErrnoException} */ (error);
    return { unavailable: code === 'ENOENT' ? 'hc is not available' : message };
  }
}

const errorCode = (error) => /** @type {NodeJS.ErrnoException} */ (error).code ?? /** @type {Error} */ (error).message;

// The newest of `claimedAt` and the modified times of the regular files directly in the worklog folder of `worktree`, judged
// without following links, and the last step its worklog records; or why the folder cannot be read. A home job's folder in
// its home holds every job of its project, so there only card `card`'s own files count, its log and its plan; its review
// and cross-review entries are folders, which never count. An entry that vanishes between the listing and its stat is
// skipped.
/**
 * @param {Date} claimedAt
 * @param {WorklogReads} reads
 * @param {{ parseReceipt: (line: string) => unknown, worklogFileName: (branch: string) => string }} runLog
 */
function worklogActivity(card, worktree, claimedAt, reads, runLog) {
  const { readDir, stat, readFile } = reads;
  const { parseReceipt, worklogFileName } = runLog;
  if (worktree === undefined) return { activeAt: claimedAt, lastStep: 'no job worktree here' };
  let homeJob;
  try {
    homeJob = homeJobOf(worktree);
  } catch (error) {
    return { cause: `worklog unreadable: ${errorCode(error)}` };
  }
  const folder = homeJob?.worklog ?? join(worktree, '.claude', 'worklog');
  const receiptName = worklogFileName(`job/${card}`);
  const cardOwns = (name) => name === receiptName || name === `job-${card}-plan.md`;
  let activeAt = claimedAt;
  let receipt;
  try {
    for (const name of readDir(folder)) {
      if (homeJob && !cardOwns(name)) continue;
      let file;
      try {
        file = stat(join(folder, name));
      } catch (error) {
        if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') continue;
        throw error;
      }
      if (name === receiptName) receipt = file;
      if (file.isFile() && file.mtime > activeAt) activeAt = file.mtime;
    }
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'ENOENT') return { cause: `worklog unreadable: ${errorCode(error)}` };
  }
  if (receipt === undefined) return { activeAt, lastStep: 'no step recorded' };
  if (!receipt.isFile()) return { activeAt, lastStep: 'worklog unreadable: not a regular file' };
  let text;
  try {
    text = readFile(join(folder, receiptName), 'utf8');
  } catch (error) {
    const absent = /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT';
    return { activeAt, lastStep: absent ? 'no step recorded' : `worklog unreadable: ${errorCode(error)}` };
  }
  const step = text.split('\n').map(parseReceipt).findLast((parsed) => parsed !== null);
  return { activeAt, lastStep: step ? `${step.label}, ${step.outcome}, completed ${step.completed}` : 'no step recorded' };
}

// One observation per card of `claims`, from its newest claim in `details`: not checkable where the claim cannot be read or
// names another machine or a cloud build, which reads neither Herdr nor any file; else the liveness of its Herdr job
// terminal, its last activity and its last recorded step. `git worktree list` is read once, and only for a checkable claim.
/**
 * @param {{ claims: { number: number }[], details: Map<number, unknown>, hostname: string, now: Date, rungit: GitRunner, hc: HerdrCommand } & WorklogReads} options
 * @returns {Promise<Map<number, Observation>>}
 */
export async function observeClaims({ claims, details, hostname, now, rungit, hc, readDir, stat, readFile }) {
  // run-log.mjs has a top-level await, and the guard loads herdr-binding.mjs, which imports this module, with a synchronous require.
  const runLog = await import('../run-log.mjs');
  /** @type {Map<number, Observation>} */
  const observations = new Map();
  /** @type {import('./job-cards.mjs').WorktreeRecord[] | null | undefined} */
  let worktrees;
  for (const { number } of claims) {
    const { cause, claimedAt } = claimCheck(details.get(number), hostname);
    if (claimedAt === undefined) {
      observations.set(number, { checkable: false, cause });
      continue;
    }
    if (worktrees === undefined) {
      const listing = rungit(['worktree', 'list', '--porcelain', '-z']);
      worktrees = listing.status === 0 ? parseWorktreeList(listing.stdout) : null;
    }
    if (worktrees === null) {
      observations.set(number, { checkable: false, cause: 'git worktree list could not be read' });
      continue;
    }
    const branch = `job/${number}`;
    const onBranch = worktrees.filter((record) => record.branch === `refs/heads/${branch}`);
    if (onBranch.length > 1) {
      observations.set(number, { checkable: false, cause: `${branch} is checked out in more than one worktree` });
      continue;
    }
    const liveness = await jobLiveness(hc, number, worktrees[0].path);
    const activity = worklogActivity(number, onBranch[0]?.path, claimedAt, { readDir, stat, readFile }, runLog);
    if (activity.cause !== undefined) {
      observations.set(number, { checkable: false, cause: activity.cause });
      continue;
    }
    const { activeAt, lastStep } = activity;
    observations.set(number, { checkable: true, liveness, activeAt, quietMs: now.getTime() - activeAt.getTime(), lastStep });
  }
  return observations;
}
