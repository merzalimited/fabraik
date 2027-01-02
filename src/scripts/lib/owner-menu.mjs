// owner-menu.mjs: the owner-menu hooks' logic. Claude Code calls it on PermissionRequest and, for AskUserQuestion and
// ExitPlanMode, PostToolUse. Codex calls it on the exact request_user_input PreToolUse event, and the Antigravity Coordinator,
// through antigravityOwnerMenu, on its ask_question PreToolUse event. A Herdr job has FABRAIK_COORDINATED_JOB=1 with
// PRE_APPROVED_RUN_CARD and HC_TERMINAL_ID set. The sole local Claude Coordinator, marked FABRAIK_COORDINATED_COORDINATOR=1,
// can hand off only AskUserQuestion while the project's Herdr add-on is enabled.
//
// To prevent accidental routing to the owner, both job hooks deny unrecognized nonapproval headers before publication.
// Admission to the Inbox grants Chief no authority to answer.
// PermissionRequest records the admitted ask as `ask.json` in its own folder `<Herdr home>/data/fabraik-asks/<terminal>/<askId>/` and
// waits for `answer.json`, which the queue panel or the coordinator writes there. A Claude job ask records its main checkout
// as `repository`, or why it could not be read as `repositoryUnread`. A Claude job whose hook's operating root `root` is a Home
// records every ask's `worktree` and `repository`, and a deliver or marker menu's `version`, from its card's worktree of the
// project that Home lists under PRE_APPROVED_RUN_REPO, where the ask comes from the Home, that project's clone or that
// worktree. Where the Home names no such worktree, the ask comes from any other checkout, or the root's main checkout
// coordinates no project PRE_APPROVED_RUN_REPO names, it records the version and the repository as unread with that cause,
// never the Home's own. A held Codex job keeps its launch root as `repository` for capacity counting and records the
// enrolled clone separately as `productRepository`. Only a marker question binds its review to the verified worktree.
// A Coordinator ask records its own checkout and the terminal's generation, which must still match when taking an answer
// and when ending the ask. A permission ask records `whole`, true only where its
// `input` is the uncut command of a Bash call or url of a WebFetch call and its one-line display is that text exactly, with
// no newline, tab or doubled space, and records a call whose uncut text holds a
// credential-looking token, cut or not, as words saying so instead. A valid answer for this ask becomes the decision Claude Code receives, after
// `taken.json` records the take; an invalid one, an allow of a permission call the panel did not show whole included, is set aside as `rejected.json`
// and the wait goes on. The wait ends with no decision, so the menu stays the tab's, when PostToolUse wrote `end.json`, a
// newer ask of the terminal supersedes it, the terminal is no longer blocked or the time is up. A question or plan hook never
// writes "delivered": only PostToolUse, which sees what Claude received, writes that end. A permission, which no PostToolUse
// follows, gets its delivered end from its own hook just before it prints its decision.
//
// A job's tab offers a direction to the Queue panel in place of an approving choice (APPROVAL_DIRECTIONS). A job's ask
// stores that approving choice instead, on either runtime, so the panel offers it and an answer is checked against it, while
// Claude Code's decision returns the questions as the tool was given them. A Coordinator's question is stored as asked.
//
// PostToolUse ends the newest open ask whose questions, a job's swapped the same way, or plan this call carries by writing
// its `end.json`. No answer it sees is recorded as approval: the owner's approval of deferred findings or of a settings
// change is recorded only by `queue.mjs answer-menu`, before it answers the job. For Chief's Claude review approvals,
// the hook confirms delivery first and waits up to 30 seconds for the queue's settlement. Codex records a panel answer as
// sent only when the hook writes the result to stdout. Antigravity gets the answer only as a deny whose reason carries it, one
// JSON value per question, and never an approval, so its own review stays in charge.
//
// A Chief answer, `"by": "chief"` with its delegation window's id and rationale, is taken only for a Class-B checkpoint
// (chiefCheckpoint) and only under the queue's write lock, while the window is open and the audit, every line of it keeping
// the queue's audit schema, holds the window's `opened` line and the answer's one `answered` line, equal whole to the line
// this hook computes from the ask and answer with the SHA-256 of its exact bytes, within 2 KiB, the job has not already had,
// for a `B extra pass`, its CHIEF_EXTRA_PASS_CAP extra-pass answers or, for a `B simplify`, its one trim, and its ordinary
// decisions in the window stay within CHIEF_DECISION_CAP. Any other Chief answer is set aside.
//
// A job another computer launched here, which its launch marks with its Home's commit in FABRAIK_ADMITTED_HOME_COMMIT, rings
// the Herdr document `fabraik.inbox` after an ask is written, an answer is set aside or an end is written, so that computer's
// Inbox reads the asks again. A ring carries its time and nothing of the ask, and one that fails changes nothing here. The hook
// settles only once its last ring has ended.
//
// Seams: `env` (the marks and HERDR_APP_HOME), `root` (the Claude Code hook's operating root, never the job's shell folder),
// `git(args)` (git in the checkout, returning stdout), `hc(args)` and
// `herdrApp(args)` (resolving `{ code, stdout, stderr }`), `now()` (milliseconds), `sleep(ms)`, `duringTake()`, run under
// the queue's lock as a Chief answer is taken, and `connect(request, signal)`, which sends Herdr one JSON-RPC request and resolves
// to its reply, or gives up when `signal` aborts.

import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, normalize, parse, resolve, sep, win32 } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { containedEntry } from './checkout-context.mjs';
import { longRealpath } from './factory-sync.mjs';
import { homeProjectUse } from './home-project.mjs';
import { REPLY_MAX, redact, savedIdentity } from './merge-evidence.mjs';
import { LOCAL_HERDR_TERMINAL, treeSettings } from './runtimes.mjs';

/** @typedef {import('./board-claim.mjs').HerdrCommand} HerdrCommand */

export const APPROVE_LABEL = 'Yes, deliver';
// The approving options of a deferral, of testing gaps and of a settings question; an ask offering any records its product checkout.
const DEFER_LABEL = 'Merge and defer these findings';
const GAPS_LABEL = 'Merge and accept these testing gaps';
const SETTINGS_LABEL = 'Approve this settings change';
// A job menu offering this choice records the version, as a Claude deliver menu does.
const MARKER_REMOVED_LABEL = 'I removed the marker';
// The direction a job's tab offers for each, and the description the panel shows with the approving choice.
const APPROVAL_DIRECTIONS = new Map([
  ['Deferral: use the Queue panel', DEFER_LABEL],
  ['Testing gaps: use Queue panel', GAPS_LABEL],
  ['Settings: use the Queue panel', SETTINGS_LABEL],
]);
const PANEL_DESCRIPTION = 'Records your approval of exactly what this question names, then answers the job.';

// The choices of a permission prompt and of a plan, approving choice first.
const PERMISSION_LABELS = ['Allow once', 'Deny'];
const PLAN_LABELS = ['Approve plan', 'Keep planning'];
const DENIED = 'The owner denied this from the queue panel.';
const KEEP_PLANNING = 'The owner asked to keep planning.';
// The queue panel's credential refusal, owner-queue.mjs's CREDENTIAL_REPLY, which it does not export.
const CREDENTIAL = 'it looks like it holds a credential';
const NOT_WHOLE = 'the panel did not show this call whole, so it cannot allow it';
const DELIVERED = { reason: 'delivered', via: 'panel' };
// The hook's own wait limit, the `timeout` .claude/settings.json gives it.
const WAIT_LIMIT_MS = 86_400_000;
// Leave time for bounded identity reads and a clean native fallback before the Codex or Antigravity hook timeout; an
// overrun Antigravity hook fails the call with no native menu.
export const HELD_WAIT_MS = WAIT_LIMIT_MS - 60_000;
const LOOK_MS = 1000;
const STATUS_MS = 5000;
const ASK_MAX = 1024 * 1024;
const ANSWER_MAX = 64 * 1024;
const TERMINAL_NAME = /^[A-Za-z0-9_-]+$/;
const CARD_NUMBER = /^[1-9]\d*$/;
const ASK_ID = /^[a-f0-9]{32}$/;
const CODEX_QUESTION = 'request_user_input';
const ANTIGRAVITY_QUESTION = 'ask_question';
// What a held question's runtime is told of who answered it, by the answer's source.
const HELD_PREFIXES = {
  panel: 'Owner answered in Fabraik Queue:',
  coordinator: 'Coordinator relayed an answer in Fabraik Queue:',
  chief: 'Chief answered a delegated Class-B checkpoint in Fabraik Queue:',
};
const CHIEF_PREFIX = 'Chief, under Class-B delegation: ';
const EXTRA_PASS = 'B extra pass';
// CHIEF_EXTRA_PASS_CAP in .agents/herdr/fabraik-queue/queue.mjs.
const CHIEF_EXTRA_PASS_CAP = 2;
const EXTRA_PASS_SPENT = `the job's ${CHIEF_EXTRA_PASS_CAP} Chief extra-pass answers are spent: park the card or ask the owner`;
const TRIM = 'B simplify';
const TRIM_SPENT = "the job's one Chief trim is spent";
// The checkpoints of audit lines written before decision records, each a header and its exact choices, kept to read
// those lines; the checkpoint kinds each tab of an ordinary Class-B checkpoint is headed with; and owner choices outside
// the exact Claude approval questions. Mirror LEGACY_CHECKPOINTS,
// CHIEF_KINDS and OWNER_ONLY_LABELS in .agents/herdr/fabraik-queue/queue.mjs, which relays the answer by the same verdict.
const LEGACY_CHECKPOINTS = {
  [EXTRA_PASS]: ['Run one more pass', 'Park the card'],
  [TRIM]: ['Remove as proposed', 'Park the card'],
  'B trade-off': ['Option A', 'Option B'],
};
const CHIEF_KINDS = ['B plan', 'B repair', 'B test list', 'B doc align', 'B scope', 'B backlog'];
const OWNER_ONLY_LABELS = [APPROVE_LABEL, DEFER_LABEL, GAPS_LABEL, SETTINGS_LABEL, MARKER_REMOVED_LABEL];
const HEADER_HINT = 'Use B plan, B repair, B scope, B test list, B doc align or B backlog, B extra pass or B simplify alone, or Owner for human-only questions.';
const RATIONALE_MAX = 300;
// The ordinary decisions Chief may make for one job, its main checkout and card, in one window, an extra pass not one of
// them; CHIEF_DECISION_CAP in .agents/herdr/fabraik-queue/queue.mjs.
const CHIEF_DECISION_CAP = 10;
// The queue's limit on one audit line, AUDIT_LINE_MAX in .agents/herdr/fabraik-queue/queue.mjs.
const AUDIT_LINE_MAX = 2 * 1024;
// C0, DEL, C1 and the bidirectional controls, which could make a checkpoint read differently from its bytes.
// eslint-disable-next-line no-control-regex -- matching control characters is this pattern's purpose
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/;
// The queue's delegation files and write lock, as .agents/herdr/fabraik-queue/queue.mjs keeps them.
const QUEUE_FOLDER = 'fabraik-queue';
const DELEGATION_MAX = 1024 * 1024;
const AUDIT_MAX = 4 * 1024 * 1024;
const LOCK_STALE_MS = 60_000;
const LOCK_WAIT_MS = 2_000;
const LOCK_RETRY_MS = 50;
// The document whose new version tells another computer's Inbox to read this one's asks again.
const DOORBELL = 'fabraik.inbox';
const COMMIT_ID = /^[0-9a-f]{40}$/;
const RING_TRIES = 3;
const RING_LIMIT_MS = 3_000;

/** @typedef {{ role: 'job' | 'coordinator', repository: string, terminal: string, terminalPid: number,
 *   terminalCreatedMs: number, card?: string, worktree?: string, productRepository?: string }} CodexQuestionIdentity */

// Claude Code returns a hook decision. Codex writes it through the supplied seam before recording the handoff.
/**
 * @param {any} input any because it is the hook's parsed JSON, checked below
 * @param {{ env: NodeJS.ProcessEnv, root?: string, git: (args: string[]) => string, hc: HerdrCommand, herdrApp?: HerdrCommand,
 *   now: () => number, sleep: (ms: number) => Promise<unknown>, codexEntryTime?: number,
 *   identifyCodex?: (input: unknown, scope: { root: string, terminal: string }) => Promise<CodexQuestionIdentity | undefined>,
 *   wakeJobQuestion?: (root: string, signal: AbortSignal) => Promise<unknown>,
 *   writeCodexDecision?: (output: unknown) => Promise<unknown>, duringTake?: () => void,
 *   connect?: (request: object, signal: AbortSignal) => Promise<unknown> }} seams
 * @returns {Promise<any>} any because it is the hook decision JSON written back
 */
export async function ownerMenu(input, { env, root, git, hc, herdrApp, now, sleep, codexEntryTime, identifyCodex, wakeJobQuestion, writeCodexDecision, duringTake, connect = hcConnect }) {
  const terminal = env.HC_TERMINAL_ID;
  if (terminal === undefined || !TERMINAL_NAME.test(terminal)) return undefined;
  if (!input || typeof input !== 'object' || typeof input.cwd !== 'string' || !input.tool_input || typeof input.tool_input !== 'object') return undefined;
  const { hook_event_name: event, tool_name: toolName } = input;
  const store = terminalStore(env, terminal, toolName === CODEX_QUESTION);
  if (store === undefined) return undefined;
  // A ring covers the one before it, which it stops, so none is left running when the last has ended.
  let bell;
  const ring = () => {
    bell?.stop();
    bell = ringInbox({ env, connect });
  };
  const context = { terminal, store, git, hc, now, sleep, duringTake, ring };
  if (toolName === CODEX_QUESTION) {
    return awaitHeldAnswer(input, { ...context, env, codexEntryTime, identifyCodex, wakeJobQuestion, writeCodexDecision });
  }
  // A pinned job keeps its existing route even if the Coordinator mark is also present.
  if (env.FABRAIK_COORDINATED_JOB === '1') {
    const card = env.PRE_APPROVED_RUN_CARD;
    if (!CARD_NUMBER.test(card ?? '')) return undefined;
    // Awaited inside the try, so the last ring is started before the finally awaits it.
    try {
      if (event === 'PermissionRequest') return await awaitAnswer(input, { ...context, card, repo: env.PRE_APPROVED_RUN_REPO, root });
      if (event === 'PostToolUse' && ['AskUserQuestion', 'ExitPlanMode'].includes(toolName)) return await endAsk(input, context);
      return undefined;
    } finally {
      await bell?.ended;
    }
  }
  // Only a native question can be answered for the Coordinator. Permission and plan decisions stay in its tab.
  if (env.FABRAIK_COORDINATED_COORDINATOR !== '1' || toolName !== 'AskUserQuestion' || !['PermissionRequest', 'PostToolUse'].includes(event)) return undefined;
  const questions = coordinatorQuestions(input.tool_input.questions);
  if (!questions) return undefined;
  const coordinator = await coordinatorIdentity({ terminal, git, hc, herdrApp });
  if (!coordinator) return undefined;
  const questionContext = { ...context, coordinator, questions };
  return event === 'PermissionRequest' ? awaitAnswer(input, questionContext) : endAsk(input, questionContext);
}

// Rings the doorbell of a job another computer launched, and undefined for any other job. `ended` resolves, and never rejects,
// once the ring has landed, failed, been stopped or run for RING_LIMIT_MS; the last two end its `hc connect` child.
function ringInbox({ env, connect }) {
  if (env.FABRAIK_COORDINATED_JOB !== '1' || !COMMIT_ID.test(env.FABRAIK_ADMITTED_HOME_COMMIT ?? '')) return undefined;
  const controller = new AbortController();
  const { signal } = controller;
  const stop = () => controller.abort();
  const stopped = new Promise((resolve) => { signal.addEventListener('abort', resolve, { once: true }); });
  const timer = setTimeout(stop, RING_LIMIT_MS);
  const request = (method, params) => connect({ jsonrpc: '2.0', id: 1, method, params }, signal);
  const rung = async () => {
    try {
      for (let tries = 0; tries < RING_TRIES; tries += 1) {
        const { result: { version } } = await request('doc.get', { name: DOORBELL });
        const { error } = await request('doc.set', { name: DOORBELL, value: { format: 1, at: Date.now() }, version });
        if (error?.data?.kind !== 'conflict') return;
      }
    } catch {
      // The ask files are the record; the session leaving `blocked` still makes the other computer read them.
    }
  };
  return { stop, ended: Promise.race([rung(), stopped]).finally(() => clearTimeout(timer)) };
}

// Sends `request` through one `hc connect` child, which answers it and ends once its input closes.
const hcConnect = (request, signal) => new Promise((resolve, reject) => {
  const child = execFile('hc', ['connect'], { encoding: 'utf8', signal, killSignal: 'SIGKILL' }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
  // An hc that ends before it reads its input fails its own run, never the hook.
  const stdin = /** @type {import('node:stream').Writable} */ (child.stdin);
  stdin.on('error', () => {});
  stdin.end(`${JSON.stringify(request)}\n`);
}).then((stdout) => JSON.parse(/** @type {string} */ (stdout)));

async function coordinatorIdentity({ terminal, git, hc, herdrApp }) {
  try {
    const repository = enabledHerdrRoot(git);
    if (!repository) return undefined;
    // Herdr-off installs omit the roster module.
    const { coordinatorTerminals } = await import('./herdr-roster.mjs');
    const { terminals } = await coordinatorTerminals({ root: repository, herdrApp, hc });
    const running = terminals.filter((entry) => entry.running);
    const [coordinator] = running;
    if (running.length !== 1 || coordinator.address !== terminal || (coordinator.runtime ?? coordinator.foregroundName) !== 'claude') return undefined;
    const { pid: terminalPid, createdMs: terminalCreatedMs } = coordinator;
    if (!Number.isSafeInteger(terminalPid) || terminalPid <= 0 || !Number.isSafeInteger(terminalCreatedMs) || terminalCreatedMs <= 0) return undefined;
    return { role: 'coordinator', repository, terminalPid, terminalCreatedMs };
  } catch {
    return undefined;
  }
}

function enabledHerdrRoot(git) {
  const common = git(['rev-parse', '--path-format=absolute', '--git-common-dir']).trim();
  if (!isAbsolute(common)) return undefined;
  const root = normalize(dirname(common));
  return treeSettings(root).herdr ? root : undefined;
}

// --- The ask -------------------------------------------------------------------------------------------------------

const kindOf = (toolName) => (toolName === 'AskUserQuestion' ? 'question' : toolName === 'ExitPlanMode' ? 'plan' : 'permission');

// Whether `questions` is AskUserQuestion's list: each with question text, a header, a multiSelect flag and labelled options.
const wellFormed = (questions) => Array.isArray(questions) && questions.length > 0 && questions.every((q) => q && typeof q.question === 'string'
  && typeof q.header === 'string' && typeof q.multiSelect === 'boolean' && Array.isArray(q.options) && q.options.length > 0
  && q.options.every((option) => option && typeof option.label === 'string'))
  && new Set(questions.map((q) => q.question)).size === questions.length;

// Keep credential-looking text in the native question, outside the queue's durable store.
function coordinatorQuestions(questions) {
  if (!wellFormed(questions)) return undefined;
  const visible = questions.map(({ question, header, multiSelect, options }) => ({
    question, header, multiSelect,
    options: options.map(({ label, description }) => ({ label, ...(typeof description === 'string' && { description }) })),
  }));
  return visible.some(credentialQuestion) ? undefined : visible;
}

function credentialQuestion({ id, question, header, options }) {
  return [id ?? '', question, header, ...options.flatMap(({ label, description }) => [label, description ?? ''])]
    .some((value) => redact(value) !== value);
}

const nonempty = (value) => typeof value === 'string' && value.trim() !== '';
const positiveInteger = (value) => Number.isSafeInteger(value) && value > 0;
const distinct = (values) => new Set(values).size === values.length;

// A job's `questions` with each direction option swapped for its approving choice. A question the swap would give two
// identical labels, which the queue refuses, stays as asked.
function restoreApproval(questions) {
  return questions.map((q) => {
    const options = q.options.map((option) => (APPROVAL_DIRECTIONS.has(option.label)
      ? { ...option, label: APPROVAL_DIRECTIONS.get(option.label), description: PANEL_DESCRIPTION } : option));
    return distinct(options.map(({ label }) => label)) ? { ...q, options } : q;
  });
}

function codexQuestions(questions) {
  if (!Array.isArray(questions) || questions.length < 1 || questions.length > 3 || !questions.every((q) => isRecord(q)
      && nonempty(q.id) && nonempty(q.question) && nonempty(q.header) && !q.isSecret && !q.is_secret
      && Array.isArray(q.options) && q.options.length > 0 && q.options.every((option) => isRecord(option)
        && nonempty(option.label) && typeof option.description === 'string')
      && distinct(q.options.map(({ label }) => label)) && !credentialQuestion(q))
      || !distinct(questions.map(({ id }) => id))) return undefined;
  return questions.map(({ id, question, header, options }) => ({
    id, question, header, multiSelect: false, options: options.map(({ label, description }) => ({ label, description })),
  }));
}

const offers = (question, label) => question.options.some((option) => option.label === label);

function validJobHeaders(questions) {
  return questions.every(({ header, question, options, multiSelect }) => header === 'Owner' || CHIEF_KINDS.includes(header)
    || options.some(({ label }) => OWNER_ONLY_LABELS.includes(label))
    || ENDS_ON_APPROVAL_LINE.test(question.slice(question.lastIndexOf('\n') + 1))
    || (questions.length === 1 && !multiSelect && [EXTRA_PASS, TRIM].includes(header) && options.length >= 2 && options.length <= 4));
}

// The deliver question of `questions`: undefined where none offers APPROVE_LABEL, `{ question }` for the one
// single-choice question that does with no repeated choice, or `{ cause }` saying why the menu is no deliver question whose
// version the hook can capture.
function deliverQuestion(questions) {
  const offering = questions.filter((q) => offers(q, APPROVE_LABEL));
  if (offering.length === 0) return undefined;
  if (offering.length === 1 && !offering[0].multiSelect) {
    const labels = offering[0].options.map((option) => option.label);
    if (new Set(labels).size < labels.length) return { cause: 'the deliver question must not repeat a choice' };
    return { question: offering[0] };
  }
  return { cause: `the menu must hold exactly one single-choice question offering "${APPROVE_LABEL}"` };
}

// The version the job shows the owner now: its HEAD and the identity of its saved card there.
function currentVersion({ card, git }, cwd) {
  const head = git(['rev-parse', '--verify', 'HEAD']).trim();
  return { head, identity: savedIdentity(card, cwd, head, git) };
}

// The checkout a job's ask belongs to, with git run there: where a coordinated project the Home list at the hook's operating
// root `root` names records the repositoryId `repo`, the worktree of card `card` the Home answers usable for it, and otherwise
// the top level of the session's own checkout, reached from `cwd` in its own spelling, never git's resolved name of it, as for a
// Home's own job in a linked worktree of the Home, so an ask from a subfolder names the same checkout; another spelling
// of the same checkout, such as a symlink, is a different checkout to the extra-pass cap. The list is read from `root`, never
// `cwd`, which the job controls. The listed worktree is taken only where `cwd`'s own checkout is the Home, the listed clone or
// that worktree, so a second project's clone or worktree under the same Home is refused. A Home naming no such worktree
// for that project throws, and so does a main checkout, whose git folder is its common git folder, where `repo` is set and
// no coordinated project records it, its project list readable or not, so the version and the repository are unread rather
// than the Home's own. Git for Windows can end its lines CRLF.
function deliverCheckout({ card, repo, git, root }, cwd) {
  const project = homeProjectUse({ home: root, find: { repositoryId: repo } });
  // A project the Home refuses is deliberately treated as one it does not list.
  if (project.use !== 'usable') {
    if (repo) {
      const [gitDir, commonDir] = git(['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir']).trim().split(/\r?\n/);
      if (gitDir === commonDir) throw new Error(`the Home ${root} coordinates no project with repository ${repo}`);
    }
    return { worktree: resolve(cwd, git(['rev-parse', '--show-cdup']).trim()), git };
  }
  const { entry: listed } = project;
  const elsewhere = `the ask's folder ${cwd} is in no checkout of the Home ${root} or its project ${listed.name}`;
  let toplevel;
  let commonDir;
  try {
    [toplevel, commonDir] = git(['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir']).trim().split(/\r?\n/);
  } catch (error) {
    throw new Error(`${elsewhere}: ${/** @type {Error} */ (error).message}`);
  }
  const answer = homeProjectUse({ home: root, find: { job: join(root, 'worktrees', listed.name, `job-${card}`) } });
  if (answer.use !== 'usable') throw new Error(`the Home ${root} names no worktree of card ${card} for repository ${repo}`);
  const { job } = answer;
  const same = (path, target) => samePath(path, target, process.platform);
  if (!same(toplevel, root) && !(same(dirname(commonDir), listed.path) && (same(toplevel, listed.path) || same(toplevel, job.worktree)))) {
    throw new Error(elsewhere);
  }
  return { worktree: job.worktree, git: (args) => git(['-C', job.worktree, ...args]) };
}

// The job's main checkout, the parent folder of its common git folder, or why it could not be read.
function repositoryOf(git) {
  try {
    return { repository: dirname(git(['rev-parse', '--path-format=absolute', '--git-common-dir']).trim()) };
  } catch (error) {
    return { repositoryUnread: /** @type {Error} */ (error).message.slice(0, REPLY_MAX) };
  }
}

// What an ask records of the tool call `toolName` made with `toolInput`, by kind.
function askContent(kind, toolName, toolInput) {
  if (kind === 'question') return { questions: restoreApproval(toolInput.questions) };
  if (kind === 'plan') return { plan: toolInput.plan };
  const shown = toolName === 'Bash' ? toolInput.command : toolName === 'WebFetch' ? toolInput.url : undefined;
  const summary = String(toolInput.command ?? toolInput.file_path ?? toolInput.url ?? JSON.stringify(toolInput));
  const input = summary.slice(0, REPLY_MAX);
  if (redact(summary) !== summary || redact(input) !== input) return { input: `Not shown here: ${CREDENTIAL}`, whole: false };
  return { input, whole: typeof shown === 'string' && shown === input && input === input.replace(/\s+/g, ' ').trim() };
}

async function awaitAnswer(input, context) {
  const { terminal, store, now, sleep, coordinator, ring } = context;
  const kind = kindOf(input.tool_name);
  const toolInput = input.tool_input;
  if (kind === 'question' && !wellFormed(toolInput.questions)) return undefined;
  if (kind === 'plan' && typeof toolInput.plan !== 'string') return undefined;
  const jobContent = coordinator ? undefined : askContent(kind, input.tool_name, toolInput);
  if (jobContent?.questions && !validJobHeaders(jobContent.questions)) {
    return { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'deny', message: HEADER_HINT } } };
  }
  let version;
  let repository;
  let checkout = { worktree: input.cwd, git: context.git };
  const jobQuestions = !coordinator && kind === 'question' ? toolInput.questions : [];
  const deliver = deliverQuestion(jobQuestions);
  const versioned = deliver !== undefined || jobQuestions.some((q) => offers(q, MARKER_REMOVED_LABEL));
  // Every job ask, whatever its kind, records its job's own checkout.
  if (!coordinator) {
    // Where deliverCheckout throws, the product checkout the ask belongs to is unknown, so its repository is unread too.
    try {
      checkout = deliverCheckout(context, input.cwd);
    } catch (error) {
      const cause = /** @type {Error} */ (error).message.slice(0, REPLY_MAX);
      if (versioned) version = { versionUnread: cause };
      repository = { repositoryUnread: cause };
    }
    if (deliver?.cause) version = { versionUnread: deliver.cause };
    else if (versioned && !version) {
      try {
        version = { version: currentVersion({ card: context.card, git: checkout.git }, checkout.worktree) };
      } catch (error) {
        version = { versionUnread: /** @type {Error} */ (error).message.slice(0, REPLY_MAX) };
      }
    }
  }
  const id = randomBytes(16).toString('hex');
  const folder = join(store, id);
  mkdirSync(folder, { recursive: true });
  const askedAt = now();
  const content = coordinator ? { worktree: coordinator.repository, questions: context.questions, ...coordinator }
    : { worktree: checkout.worktree, card: context.card, ...jobContent, ...version, ...(repository ?? repositoryOf(checkout.git)) };
  const ask = { format: 1, id, terminal, pid: process.pid, kind, toolName: input.tool_name, ...content, askedAt };
  writeAtomic(join(folder, 'ask.json'), `${JSON.stringify(ask)}\n`);
  ring();

  const started = now();
  let statusAt = started;
  for (;;) {
    await sleep(LOOK_MS);
    if (existsSync(join(folder, 'end.json')) || supersededBy(store, id, askedAt)) return undefined;
    if (now() - statusAt >= STATUS_MS) {
      statusAt = now();
      if (!(await blocked(context))) return undefined;
    }
    if (now() - started >= WAIT_LIMIT_MS) return undefined;
    const answerFile = join(folder, 'answer.json');
    if (!existsSync(answerFile)) continue;
    if (coordinator && !(await blocked(context))) return undefined;
    let decision;
    let chief = false;
    try {
      const text = readCapped(answerFile, ANSWER_MAX);
      decision = decide(ask, toolInput, text);
      const record = JSON.parse(text);
      chief = record.by === 'chief';
      if (chief) {
        // Chief's bytes are taken only from a single-link regular file, and they must be the bytes decided on.
        if (readCodexFile(answerFile, ANSWER_MAX) !== text) throw new Error("Chief's answer changed while it was read");
        if (!takeChiefAnswer({ store, folder, ask, bytes: text, record, now, duringTake: context.duringTake })) continue;
      }
    } catch (error) {
      // The queue links Chief's staged answer into place before removing the staging name, so its read waits that out.
      if (chief && lstatSync(answerFile, { throwIfNoEntry: false })?.nlink !== 1) continue;
      writeAtomic(join(folder, 'rejected.json'), `${JSON.stringify({ format: 1, reason: /** @type {Error} */ (error).message })}\n`);
      unlinkSync(answerFile);
      ring();
      continue;
    }
    if (!chief) writeAtomic(join(folder, 'taken.json'), `${JSON.stringify({ takenAt: now() })}\n`);
    if (kind === 'permission') {
      writeAtomic(join(folder, 'end.json'), `${JSON.stringify(DELIVERED)}\n`);
      ring();
    }
    return { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } };
  }
}

/** The Coordinator terminal a held native question comes from, for the named runtime.
 * @returns {Promise<CodexQuestionIdentity | undefined>} */
export async function heldCoordinatorIdentity({ root, cwd, address, hc, herdrApp, platform, runtime }) {
  const windows = platform === 'win32';
  const antigravity = runtime === 'antigravity';
  const launcherPath = win32.join(root, 'scripts', 'coordinator.mjs');
  const sameRoot = antigravity ? (path) => samePath(path, root, platform) : (path) => (windows ? typeof path === 'string' && win32.isAbsolute(path)
    && win32.normalize(path).toLowerCase() === root.toLowerCase() : path === root);
  const isLauncher = antigravity ? (path) => samePath(path, launcherPath, platform)
    : (path) => typeof path === 'string' && win32.normalize(path).toLowerCase() === launcherPath.toLowerCase();
  if (!sameRoot(cwd) || (!antigravity && !windows && realpathSync.native(root) !== root)) return undefined;
  const { COORDINATOR_PROGRAMS, coordinatorTerminals } = await import('./herdr-roster.mjs');
  let record;
  const readRosterTerminal = async (args) => {
    const result = await hc(args);
    if (args[1] === address && result.code === 0) record = JSON.parse(result.stdout);
    return result;
  };
  const { terminals } = await coordinatorTerminals({ root, herdrApp, hc: readRosterTerminal, platform });
  const running = terminals.filter((entry) => entry.running);
  const [coordinator] = running;
  // A foreground program names its runtime, as agy names antigravity.
  if (running.length !== 1 || coordinator.address !== address
      || (coordinator.runtime ?? COORDINATOR_PROGRAMS.get(coordinator.foregroundName) ?? coordinator.foregroundName) !== runtime
      || record?.address !== address || record.state !== 'live' || !sameRoot(record.cwd) || record.status?.app !== runtime
      // Herdr shows Antigravity working while its hook holds the call, and idle once Esc cancels the turn.
      || (antigravity && record.status.state !== 'working')) return undefined;
  // Herdr can keep the interactive shell as the terminal process on POSIX too.
  const { pid: terminalPid, cwd: foregroundCwd, argv } = record.foreground;
  const { createdMs: terminalCreatedMs } = coordinator;
  if (!Number.isSafeInteger(terminalPid) || terminalPid < 1 || !Number.isSafeInteger(terminalCreatedMs) || terminalCreatedMs < 1) return undefined;
  if (windows) {
    const [node, launcher, command, runtimeFlag, launched, loginFlag, login, ...extra] = argv;
    // Antigravity's launch alone carries the settings model and effort.
    const [modelFlag, model, effortFlag, effort, ...rest] = extra;
    const settingsWords = antigravity
      ? modelFlag === '--model' && nonempty(model) && effortFlag === '--effort' && nonempty(effort) && !rest.length : !extra.length;
    if (typeof node !== 'string' || win32.basename(node).toLowerCase() !== 'node.exe' || !isLauncher(launcher)
        || command !== 'launch' || runtimeFlag !== '--runtime' || launched !== runtime || loginFlag !== '--login'
        || typeof login !== 'string' || !login || !settingsWords || !sameRoot(foregroundCwd)) return undefined;
  } else if (foregroundCwd !== undefined && !sameRoot(foregroundCwd)) return undefined;
  return { role: 'coordinator', terminal: address, terminalPid, terminalCreatedMs, repository: root };
}

// Whether `path` names the same file or folder as `target`, an 8.3 alias read as the long name it stands for.
function samePath(path, target, platform) {
  if (typeof path !== 'string' || !(platform === 'win32' ? win32.isAbsolute(path) : isAbsolute(path))) return false;
  try {
    return longRealpath(path, platform) === longRealpath(target, platform);
  } catch {
    return false;
  }
}

// Whether another ask of the terminal was asked after this one; an unreadable one supersedes nothing.
const supersededBy = (store, id, askedAt) => readdirSync(store).some((other) => other !== id && (readAsk(store, other)?.askedAt ?? -Infinity) > askedAt);

async function awaitHeldAnswer(input, context) {
  const { env, git, terminal, store, now, sleep, codexEntryTime, identifyCodex, wakeJobQuestion, writeCodexDecision, duringTake } = context;
  const deadline = (codexEntryTime ?? now()) + HELD_WAIT_MS;
  const job = env.FABRAIK_COORDINATED_JOB === '1';
  const card = env.PRE_APPROVED_RUN_CARD;
  if ((job ? !CARD_NUMBER.test(card ?? '') : env.FABRAIK_COORDINATED_COORDINATOR !== '1')
      || input.hook_event_name !== 'PreToolUse' || !nonempty(input.turn_id) || !nonempty(input.tool_use_id)
      || Object.hasOwn(input, 'agent_id') || Object.hasOwn(input, 'agent_type') || !identifyCodex || !writeCodexDecision) return;
  const questions = codexQuestions(input.tool_input.questions);
  if (!questions) return;
  let root;
  try {
    root = enabledHerdrRoot(git);
  } catch {
    return;
  }
  if (!root) return;
  const identify = () => identifyCodex(input, { root, terminal });
  const identity = await identify();
  if (!identity || identity.role !== (job ? 'job' : 'coordinator') || identity.repository !== root || identity.terminal !== terminal
      || !positiveInteger(identity.terminalPid) || !positiveInteger(identity.terminalCreatedMs)
      || (job && (identity.card !== card || !identity.worktree))) return;
  const restored = job ? restoreApproval(questions) : questions;
  if (job && !validJobHeaders(restored)) {
    await writeCodexDecision({ hookSpecificOutput: {
      hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: HEADER_HINT,
    } });
    return;
  }
  let review;
  if (job && questions.some((q) => offers(q, MARKER_REMOVED_LABEL))) {
    const worktree = identity.worktree;
    try {
      review = { version: currentVersion({ card, git: (args) => git(['-C', worktree, ...args]) }, worktree) };
    } catch {
      review = { versionUnread: "the job's commit or saved review could not be read" };
    }
  }
  const published = publishHeldAsk(store, { toolName: CODEX_QUESTION, identity, worktree: identity.worktree ?? root, review,
    questions: restored, askedAt: now(), deadline });
  if (!published) return;
  const { ask, folder } = published;

  const wake = new AbortController();
  const notifying = job && wakeJobQuestion?.(root, wake.signal).catch(() => {});
  try {
    const decide = async (answers, via) => {
      await writeCodexDecision({ hookSpecificOutput: {
        hookEventName: 'PreToolUse', permissionDecision: 'deny',
        permissionDecisionReason: `${HELD_PREFIXES[via]} ${JSON.stringify({ answers: Object.fromEntries(Object.entries(answers)
          .map(([id, answer]) => [id, { answers: [answer] }])) })}`,
      } });
      return 'sent-to-codex';
    };
    await waitForHeldAnswer({ ask, store, folder, identify, identity, now, sleep, decide, wake, tool: 'Codex', duringTake });
  } finally {
    wake.abort();
    await (notifying || undefined);
  }
}

// The hook-held ask of `toolName` written to `store`, or undefined where its deadline has passed or it is over ASK_MAX.
function publishHeldAsk(store, { toolName, identity, worktree, questions, askedAt, deadline, review = {} }) {
  if (askedAt >= deadline) return undefined;
  const id = randomBytes(16).toString('hex');
  const folder = join(store, id);
  const ask = { format: 1, id, pid: process.pid, kind: 'question', toolName, ...identity, worktree, questions, ...review, askedAt, deadline };
  const contents = JSON.stringify(ask) + '\n';
  if (Buffer.byteLength(contents) > ASK_MAX) return undefined;
  const askFile = join(folder, 'ask.json');
  codexEntry(askFile);
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  codexEntry(askFile);
  writeAtomic(askFile, contents);
  return { ask, folder };
}

/**
 * Holds the Antigravity Coordinator's native ask_question call until the queue answers it, then writes the answer as a deny
 * through `writeDecision`. Any other call, or a wait that ends unanswered, writes nothing, so the native menu shows. The
 * seams ownerMenu also takes keep its shapes and the Antigravity-only ones are optional, so either hook fits one caller.
 * @param {any} payload any because it is Antigravity's parsed PreToolUse JSON, checked below
 * @param {{ env: NodeJS.ProcessEnv, git: (args: string[]) => string, hc: HerdrCommand, herdrApp?: HerdrCommand,
 *   now: () => number, sleep: (ms: number) => Promise<unknown>, entryTime?: number, platform?: string,
 *   writeDecision?: (output: { decision: 'deny', reason: string }) => Promise<unknown> }} seams
 */
export async function antigravityOwnerMenu(payload, { env, git, hc, herdrApp, now, sleep, entryTime, platform = process.platform, writeDecision }) {
  const terminal = env.HC_TERMINAL_ID;
  if (!writeDecision || env.FABRAIK_COORDINATED_COORDINATOR !== '1' || env.FABRAIK_COORDINATED_JOB !== undefined || !LOCAL_HERDR_TERMINAL.test(terminal ?? '')
      || !isRecord(payload) || payload.hookEventName !== 'PreToolUse' || !isRecord(payload.toolCall)
      || payload.toolCall.name !== ANTIGRAVITY_QUESTION || !nonempty(payload.toolCall.id) || !nonempty(payload.conversationId)
      || !isRecord(payload.toolCall.args)) return;
  const questions = antigravityQuestions(payload.toolCall.args.questions);
  const store = terminalStore(env, terminal, true);
  if (!questions || store === undefined) return;
  let root;
  try {
    const enabled = enabledHerdrRoot(git);
    if (!enabled) return;
    root = longRealpath(enabled, /** @type {NodeJS.Platform} */ (platform));
  } catch {
    return;
  }
  // An unreadable identity counts as a changed one, which ends the wait.
  const identify = () => heldCoordinatorIdentity({ root, cwd: payload.cwd, address: terminal, hc, herdrApp, platform, runtime: 'antigravity' })
    .catch(() => undefined);
  const identity = await identify();
  if (!identity) return;
  const published = publishHeldAsk(store, { toolName: ANTIGRAVITY_QUESTION, identity, worktree: root, questions, askedAt: now(),
    deadline: (entryTime ?? now()) + HELD_WAIT_MS });
  if (!published) return;
  const { ask, folder } = published;
  const decide = async (answers, via) => {
    // One JSON value per line, so a label or text holding a new line cannot add an answer line.
    const lines = questions.map(({ id }, index) => `A${index + 1}: ${JSON.stringify(answers[id])}`);
    await writeDecision({ decision: 'deny', reason: [HELD_PREFIXES[via], ...lines].join('\n') });
    return 'sent-to-antigravity';
  };
  await waitForHeldAnswer({ ask, store, folder, identify, identity, now, sleep, decide, tool: 'Antigravity', answerOf: listedAnswer });
}

// Antigravity's ask_question list as hook-held questions keyed q1, q2 and on, or undefined where it breaks the native schema,
// repeats a question or an option, or holds credential-looking text.
function antigravityQuestions(questions) {
  if (!Array.isArray(questions) || questions.length < 1 || !questions.every((q) => isRecord(q) && nonempty(q.question)
      && Array.isArray(q.options) && q.options.length >= 2 && q.options.every(nonempty) && distinct(q.options)
      && (q.is_multi_select === undefined || typeof q.is_multi_select === 'boolean'))
      || !distinct(questions.map(({ question }) => question))) return undefined;
  const held = questions.map(({ question, options, is_multi_select: multiSelect = false }, index) => ({
    id: `q${index + 1}`, question, header: `Question ${index + 1}`, multiSelect, options: options.map((label) => ({ label })),
  }));
  return held.some(credentialQuestion) ? undefined : held;
}

// Holds a native question of the named tool until the queue answers it; decide delivers the answers, keyed by question id,
// and returns the reason it ended. Only a Codex question carries a job wake to stop once its answer is taken. A Chief answer is
// taken through takeChiefAnswer, which runs `duringTake` under the queue's lock.
async function waitForHeldAnswer({ ask, store, folder, identify, identity, now, sleep, decide, wake = /** @type {AbortController | undefined} */ (undefined), tool, answerOf = joinedAnswer, duringTake = undefined }) {
  const answerFile = join(folder, 'answer.json');
  const endFile = join(folder, 'end.json');
  const current = () => now() < ask.deadline && !codexEntry(endFile).entry && isDeepStrictEqual(newestCodexAsk(store), ask);
  let statusAt = ask.askedAt;
  for (;;) {
    await sleep(LOOK_MS);
    if (!current()) return;
    // The queue links its staged answer into place before removing the staging name.
    const hasAnswer = codexEntry(answerFile, { allowHardlink: true }).entry?.nlink === 1;
    if (hasAnswer || now() - statusAt >= STATUS_MS) {
      statusAt = now();
      if (!isDeepStrictEqual(await identify(), identity) || !current()) return;
    }
    if (!hasAnswer) continue;
    const setAside = (reason) => {
      const rejected = join(folder, 'rejected.json');
      codexEntry(rejected);
      writeAtomic(rejected, JSON.stringify({ format: 1, reason }) + '\n');
      unlinkSync(answerFile);
    };
    let answers;
    let via;
    let bytes;
    let record;
    try {
      bytes = readCodexFile(answerFile, ANSWER_MAX);
      record = answerRecord(ask, bytes);
      onlyKeys(record, answerKeys(record, ['format', 'askId', 'by', 'answers']), 'the answer');
      answers = questionAnswers(ask.questions, record, 'id', answerOf);
      via = record.by;
    } catch {
      if (codexEntry(answerFile, { allowHardlink: true }).entry?.nlink !== 1) continue;
      setAside(`invalid ${tool} question answer`);
      continue;
    }
    if (now() >= ask.deadline) return;
    const taken = join(folder, 'taken.json');
    if (codexEntry(taken).entry) return;
    if (via === 'chief') {
      let took;
      try {
        took = takeChiefAnswer({ store, folder, ask, bytes, record, now, duringTake });
      } catch (error) {
        setAside(/** @type {Error} */ (error).message);
        continue;
      }
      if (!took) continue;
    } else writeAtomic(taken, JSON.stringify({ takenAt: now() }) + '\n');
    wake?.abort();
    const reason = await decide(answers, via);
    codexEntry(endFile);
    writeAtomic(endFile, JSON.stringify({ reason, via }) + '\n');
    return;
  }
}

// The machine-wide cap discounts only the newest pending question of this exact live job.
export function activeCodexJobQuestion({ root, address, card, pid, created, now }) {
  const store = terminalStore(process.env, address, true);
  if (store === undefined) return false;
  try {
    const ask = newestCodexAsk(store);
    const at = now();
    if (ask?.kind !== 'question' || ask.toolName !== CODEX_QUESTION || ask.role !== 'job'
        || ask.terminal !== address || ask.repository !== root || ask.card !== card || typeof ask.worktree !== 'string'
        || !isAbsolute(ask.worktree) || ask.worktree === root
        || !positiveInteger(pid) || ask.terminalPid !== pid || !positiveInteger(created) || ask.terminalCreatedMs !== created
        || !positiveInteger(ask.pid) || !positiveInteger(ask.askedAt) || !positiveInteger(ask.deadline)
        || ask.askedAt > at || ask.deadline <= at || ask.deadline - ask.askedAt > HELD_WAIT_MS
        || !codexQuestions(ask.questions)) return false;
    process.kill(ask.pid, 0);
    return ['answer.json', 'taken.json', 'end.json'].every((name) => !codexEntry(join(store, ask.id, name)).entry);
  } catch {
    return false;
  }
}

function newestCodexAsk(store) {
  codexEntry(join(store, 'ask.json'));
  const asks = readdirSync(store).filter((id) => ASK_ID.test(id)).map((id) => readAsk(store, id, readCodexFile))
    .filter(Boolean).sort((a, b) => b.askedAt - a.askedAt);
  return asks[0]?.askedAt === asks[1]?.askedAt ? undefined : asks[0];
}

// Whether Herdr shows the terminal blocked on the owner; an unreadable status counts as not blocked, which ends the wait.
async function blocked({ hc, terminal, coordinator }) {
  const reply = await hc(['get', terminal, '--json']);
  try {
    if (reply.code !== 0) return false;
    const record = JSON.parse(reply.stdout);
    return record.status?.state === 'blocked' && (!coordinator || (record.state === 'live' && record.address === terminal
      && record.pid === coordinator.terminalPid && record.created_ms === coordinator.terminalCreatedMs));
  } catch {
    return false;
  }
}

// --- Answers -------------------------------------------------------------------------------------------------------

// The owner's words as one line, refused as the queue panel refuses a reply.
function replyWords(text) {
  const words = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  if (words === '' || [...words].length > REPLY_MAX) throw new Error(`an answer's text needs 1 to ${REPLY_MAX} characters`);
  if (redact(words) !== words) throw new Error(CREDENTIAL);
  return words;
}

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function onlyKeys(record, allowed, what) {
  const extra = Object.keys(record).filter((key) => !allowed.includes(key));
  if (extra.length > 0) throw new Error(`${what} holds keys it may not: ${extra.join(', ')}`.slice(0, REPLY_MAX));
}

// The checked answer entry for question `q`: the chosen labels in option order and the text, if any.
function chosenAnswer(q, entry) {
  if (!isRecord(entry)) throw new Error(`the answer to "${q.header}" is not a record`);
  onlyKeys(entry, ['choices', 'text'], `the answer to "${q.header}"`);
  const labels = q.options.map((option) => option.label);
  const choices = entry.choices ?? [];
  if (!Array.isArray(choices) || ('choices' in entry && choices.length === 0)) throw new Error(`the choices for "${q.header}" are not a list of labels`);
  if (choices.some((choice) => !labels.includes(choice)) || new Set(choices).size !== choices.length) {
    throw new Error(`the choices for "${q.header}" are not distinct labels it offers`);
  }
  const text = 'text' in entry ? [replyWords(entry.text)] : [];
  if (choices.length + text.length === 0) throw new Error(`"${q.header}" has no choice and no text`);
  if (!q.multiSelect && choices.length + text.length !== 1) throw new Error(`"${q.header}" takes one choice or a text`);
  return { chosen: labels.filter((label) => choices.includes(label)), text };
}

// The value Claude receives for question `q` from its answer entry: the chosen labels in option order, then the text.
/** @returns {unknown} */
function joinedAnswer(q, entry) {
  const { chosen, text } = chosenAnswer(q, entry);
  return [...chosen, ...text].join(', ');
}

// The value Antigravity receives: a single-select answer as joinedAnswer gives it, a multi-select one as its chosen labels
// in option order with the typed words only when given, so a label holding a comma stays apart from two labels.
function listedAnswer(q, entry) {
  if (!q.multiSelect) return joinedAnswer(q, entry);
  const { chosen, text } = chosenAnswer(q, entry);
  return { choices: chosen, ...(text.length > 0 && { text: text[0] }) };
}

// The answers Claude receives for a question ask from answer record `record`, keyed by question text.
function questionAnswers(questions, record, key = 'question', answerOf = joinedAnswer) {
  if (!isRecord(record.answers)) throw new Error('the answer holds no answers record');
  const keys = questions.map((q) => q[key]);
  onlyKeys(record.answers, keys, 'the answers record');
  const missing = keys.filter((value) => !Object.hasOwn(record.answers, value));
  if (missing.length > 0) throw new Error(`the answers record misses ${missing.length} question(s)`);
  return Object.fromEntries(questions.map((q) => [q[key], answerOf(q, record.answers[q[key]])]));
}

function answerRecord(ask, text) {
  const record = JSON.parse(text);
  if (!isRecord(record) || record.format !== 1) throw new Error('the answer is not a format 1 record');
  if (record.askId !== ask.id) throw new Error('the answer names another ask');
  if (!['panel', 'coordinator', 'chief'].includes(record.by)) throw new Error('the answer names no panel, coordinator or Chief');
  if (record.by === 'chief' && !(typeof record.window === 'string' && ASK_ID.test(record.window))) throw new Error("Chief's answer names no delegation window");
  return record;
}

// The keys an answer record of `record`'s source may hold: `keys`, and a Chief answer's window and rationale.
const answerKeys = (record, keys) => (record.by === 'chief' ? [...keys, 'window', 'rationale'] : keys);

// The decision answer text `text` gives ask `ask`, whose tool call carried `toolInput`, or throws why it is refused.
function decide(ask, toolInput, text) {
  const record = answerRecord(ask, text);
  if (ask.kind === 'question') {
    onlyKeys(record, answerKeys(record, ['format', 'askId', 'by', 'answers']), 'the answer');
    const answers = questionAnswers(ask.questions, record);
    return { behavior: 'allow', updatedInput: { questions: toolInput.questions, answers: record.by === 'chief'
      ? Object.fromEntries(Object.entries(answers).map(([question, value]) => [question, `${CHIEF_PREFIX}${value}`])) : answers } };
  }
  onlyKeys(record, ['format', 'askId', 'by', 'choice', 'text'], 'the answer');
  if (('choice' in record) === ('text' in record)) throw new Error('the answer needs exactly one of a choice and a text');
  const [approve, decline] = ask.kind === 'plan' ? PLAN_LABELS : PERMISSION_LABELS;
  if ('text' in record) return { behavior: 'deny', message: replyWords(record.text) };
  if (record.choice === approve) {
    if (ask.kind === 'plan') return { behavior: 'allow', updatedInput: toolInput };
    if (ask.whole !== true) throw new Error(NOT_WHOLE);
    return { behavior: 'allow' };
  }
  if (record.choice === decline) return { behavior: 'deny', message: ask.kind === 'plan' ? KEEP_PLANNING : DENIED };
  throw new Error('the answer\'s choice is not one this menu offers');
}

// --- Chief answers -------------------------------------------------------------------------------------------------

// A repository or worktree path Chief's checkpoint may name: 1 to 200 printable ASCII characters holding no credential.
const isCheckpointPlace = (value) => typeof value === 'string' && /^[\x20-\x7e]{1,200}$/.test(value) && redact(value) === value;

// Chief's rationale: 1 to 300 printable characters, not all blank, holding no credential.
const isRationale = (value) => typeof value === 'string' && value.trim() !== '' && [...value].length <= RATIONALE_MAX
  && !CONTROL_CHARACTER.test(value) && redact(value) === value;
const spendsExtraPass = (decisions) => decisions.some((decision) => decision.header === EXTRA_PASS);
const spendsTrim = (decisions) => decisions.some((decision) => decision.header === TRIM);
// How many of `decisions` are ordinary: every one but an extra pass.
const ordinaryDecisions = (decisions) => decisions.filter((decision) => decision.header !== EXTRA_PASS).length;
// A line of a question that ends on an approval line. Mirrors ENDS_ON_APPROVAL_LINE, built from
// APPROVAL_LINE, in .agents/herdr/fabraik-queue/queue.mjs.
const APPROVAL_LINE = /^Approval covers card ([1-9]\d*), (https:\/\/[^\s/]+\/[^\s/]+\/[^\s/]+\/pull\/([1-9]\d*)), commit ([0-9a-f]{40}) and (review|settings policy) ([0-9a-f]{64})\.$/;

const ENDS_ON_APPROVAL_LINE = new RegExp(`(?:^| )${APPROVAL_LINE.source.slice(1)}`);

// The decision record Chief's answer `record` gives `ask`, `{ decisions, rationale }`, or throws why the ask is Class A and
// stays the owner's, or why the answer is refused: a job's question whose every tab is single-choice with distinct labels and
// string descriptions where it has them, its text free of credentials and of control characters but line feeds in the
// question, and every tab of 2 to 4 options, each headed with a CHIEF_KINDS kind or the ask one `B extra pass` or
// `B simplify` tab alone. Only the exact Claude deferral and testing-gaps questions can offer an approval and end on their
// review line; no line of any other question ends on an approval line. The ask
// carries no version, its card and checkout are read and plain; each tab answered by one of its choices and no text, recorded as its header,
// its options with any descriptions and the choice; and the answer's rationale. Mirrors `checkpointQuestions` and
// `chiefCheckpoint` in .agents/herdr/fabraik-queue/queue.mjs, so the relay and the hook give one verdict.
function chiefCheckpoint(ask, record) {
  const classA = (why) => new Error(`Chief answers only a Class-B checkpoint, and ${why}`);
  if (ask.kind !== 'question' || ask.role === 'coordinator') throw classA('this is no job question');
  const { questions } = ask;
  if (!Array.isArray(questions) || questions.length === 0 || questions.some((q) => q.multiSelect !== false)) {
    throw classA('a tab of this ask is not single-choice');
  }
  const labels = (q) => q.options.map((option) => option.label);
  if (questions.some((q) => q.options.some((option) => option.description !== undefined && typeof option.description !== 'string')
      || new Set(labels(q)).size !== q.options.length)) {
    throw classA("a tab's choices are not distinct labels with text descriptions");
  }
  const [first] = questions;
  const line = first.question.split('\n').at(-1).match(APPROVAL_LINE);
  const approval = ask.toolName === 'AskUserQuestion' && ask.role === undefined && questions.length === 1
    && ((first.header === 'Testing gaps' && isDeepStrictEqual(labels(first), [GAPS_LABEL, 'Park the card']))
      || (first.header === 'Deferral' && isDeepStrictEqual(labels(first), [DEFER_LABEL, 'Run one more pass', 'Park the card'])))
    && line?.[1] === ask.card && line?.[5] === 'review';
  const texts = questions.flatMap((q) => [q.header,
    ...q.options.flatMap((option) => [option.label, ...(option.description === undefined ? [] : [option.description])])]);
  if (questions.some(({ question }) => redact(question) !== question || CONTROL_CHARACTER.test(question.replaceAll('\n', '')))
      || texts.some((value) => typeof value !== 'string' || redact(value) !== value || CONTROL_CHARACTER.test(value))) {
    throw classA('its text holds a credential or a control character');
  }
  const alone = questions.length === 1 && [EXTRA_PASS, TRIM].includes(questions[0].header);
  if (!approval && !questions.every((q) => (alone || CHIEF_KINDS.includes(q.header)) && q.options.length >= 2 && q.options.length <= 4)) {
    throw classA('a tab is no listed checkpoint kind of 2 to 4 choices, nor the ask one B extra pass or B simplify tab alone');
  }
  if (!approval && questions.some((q) => labels(q).some((label) => OWNER_ONLY_LABELS.includes(label)))) throw classA('a tab offers a choice only the owner makes');
  if ((!approval && questions.some((q) => q.question.split('\n').some((line) => ENDS_ON_APPROVAL_LINE.test(line)))) || ask.version !== undefined || ask.versionUnread !== undefined) {
    throw classA('it carries an approval line or a version');
  }
  if (!CARD_NUMBER.test(ask.card ?? '') || !isCheckpointPlace(ask.repository) || !isCheckpointPlace(ask.worktree) || ask.repositoryUnread !== undefined) {
    throw classA('its card or checkout is unread or not plain');
  }
  const decisions = questions.map((q) => {
    const entry = record.answers[[CODEX_QUESTION, ANTIGRAVITY_QUESTION].includes(ask.toolName) ? q.id : q.question];
    if (Object.keys(entry).join() !== 'choices' || entry.choices.length !== 1) throw classA('Chief may pick only one of its choices');
    if (['Testing gaps', 'Deferral'].includes(q.header) && entry.choices[0] !== q.options[0].label) {
      throw classA('Chief may pick only the approving choice');
    }
    const options = q.options.map(({ label, description }) => ({ label, ...(description !== undefined && { description }) }));
    return { header: q.header, options, choice: entry.choices[0] };
  });
  if (!Object.hasOwn(record, 'rationale')) throw new Error("Chief's answer gives no rationale");
  if (!isRationale(record.rationale)) throw new Error(`Chief's rationale must be 1 to ${RATIONALE_MAX} printable characters with no credential`);
  return { decisions, rationale: record.rationale };
}

// The window record's keys, and its Chief's keys with their checks, as `readDelegation` in
// .agents/herdr/fabraik-queue/queue.mjs reads them.
const DELEGATION_KEYS = ['format', 'window', 'state', 'chief', 'openedAt', 'until'];
const CHIEF_FIELDS = {
  address: (value) => typeof value === 'string' && TERMINAL_NAME.test(value),
  createdMs: Number.isSafeInteger,
  pid: (value) => Number.isSafeInteger(value) && value > 0,
  start: (value) => typeof value === 'string' && CARD_NUMBER.test(value),
};

// The audit line schema `readAudit` in .agents/herdr/fabraik-queue/queue.mjs applies, mirrored so the hook takes only from
// an audit the queue reads: each line's fields after `format` and `event`, by event, with their checks. An `answered` line
// holds its decision record; one written before decision records holds its legacy checkpoint and label instead.
const isWindowId = (value) => typeof value === 'string' && ASK_ID.test(value);
const isChief = (chief) => isRecord(chief) && Object.keys(chief).every((key) => Object.hasOwn(CHIEF_FIELDS, key))
  && Object.entries(CHIEF_FIELDS).every(([key, check]) => check(chief[key]));
const isAnswerHash = (value) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
// A checkpoint's text as an audit line records it: free of control characters and credentials.
const isDecisionText = (value) => typeof value === 'string' && !CONTROL_CHARACTER.test(value) && redact(value) === value;
// One tab's decision an `answered` line records: its header, its options with any descriptions, and the label chosen.
const isDecision = (decision) => isRecord(decision) && Object.keys(decision).every((key) => ['header', 'options', 'choice'].includes(key))
  && isDecisionText(decision.header) && Array.isArray(decision.options) && decision.options.every((option) => isRecord(option)
    && Object.keys(option).every((key) => ['label', 'description'].includes(key)) && isDecisionText(option.label)
    && (option.description === undefined || isDecisionText(option.description)))
  && decision.options.some((option) => option.label === decision.choice);
const ANSWERED_SUBJECT = {
  window: isWindowId, at: Number.isSafeInteger, askId: isWindowId, terminal: (value) => typeof value === 'string' && TERMINAL_NAME.test(value),
  repository: isCheckpointPlace, worktree: isCheckpointPlace, card: (value) => typeof value === 'string' && CARD_NUMBER.test(value),
};
const AUDIT_EVENTS = {
  opened: { window: isWindowId, chief: isChief, openedAt: Number.isSafeInteger, until: Number.isSafeInteger },
  closed: { window: isWindowId, at: Number.isSafeInteger },
  answered: { ...ANSWERED_SUBJECT, decisions: (value) => Array.isArray(value) && value.length > 0 && value.every(isDecision),
    rationale: isRationale, answer: isAnswerHash },
  withdrawn: { window: isWindowId, askId: isWindowId, at: Number.isSafeInteger },
};
const LEGACY_ANSWERED = {
  ...ANSWERED_SUBJECT, checkpoint: (value) => typeof value === 'string' && Object.hasOwn(LEGACY_CHECKPOINTS, value),
  label: (value) => typeof value === 'string', answer: isAnswerHash,
};

// The lines of the audit `text`, or throws why it cannot be read: an unfinished last line or a line that is not one of
// AUDIT_EVENTS whole, within AUDIT_LINE_MAX; a refusal names the line's number and a field the code defines, never the line's
// own text, a key or a parser message. A legacy `answered` line reads as one decision, its checkpoint and label as
// the header and choice. Mirrors `readAudit` in .agents/herdr/fabraik-queue/queue.mjs.
function auditLines(text) {
  const unread = (cause) => new Error(`the Chief delegation audit cannot be read: ${cause}`);
  const lines = text.split('\n');
  if (lines.pop() !== '') throw unread(`line ${lines.length + 1}: it is unfinished`);
  return lines.map((entry, index) => {
    try {
      if (Buffer.byteLength(entry) + 1 > AUDIT_LINE_MAX) throw new Error(`it is over ${AUDIT_LINE_MAX} bytes`);
      let line;
      try {
        line = JSON.parse(entry);
      } catch {
        throw new Error('it is not JSON');
      }
      if (!isRecord(line) || line.format !== 1 || typeof line.event !== 'string' || !Object.hasOwn(AUDIT_EVENTS, line.event)) {
        throw new Error('it is no audit event');
      }
      const legacy = line.event === 'answered' && !Object.hasOwn(line, 'decisions');
      const fields = legacy ? LEGACY_ANSWERED : AUDIT_EVENTS[line.event];
      if (Object.keys(line).some((key) => key !== 'format' && key !== 'event' && !Object.hasOwn(fields, key))) throw new Error('it holds a key it may not');
      const wrong = Object.keys(fields).find((field) => !fields[field](line[field]));
      if (wrong !== undefined) throw new Error(`its ${wrong} is missing or invalid`);
      if (!legacy) return line;
      if (!LEGACY_CHECKPOINTS[line.checkpoint].includes(line.label)) throw new Error('its label is not one of its checkpoint');
      const { checkpoint, label, ...subject } = line;
      return { ...subject, decisions: [{ header: checkpoint, choice: label }] };
    } catch (error) {
      throw unread(`line ${index + 1}: ${/** @type {Error} */ (error).message}`);
    }
  });
}

// The window record `text` holds, or throws why it cannot be read, which reads as off. Mirrors `readDelegation` in
// .agents/herdr/fabraik-queue/queue.mjs, so the hook takes only under a record the relay reads.
function windowRecord(text) {
  try {
    let record;
    try {
      record = JSON.parse(text);
    } catch {
      throw new Error('it is not JSON');
    }
    if (!isRecord(record)) throw new Error('it is not a JSON object');
    const keys = record.state === 'off' ? [...DELEGATION_KEYS, 'closedAt'] : DELEGATION_KEYS;
    if (Object.keys(record).some((key) => !keys.includes(key))) throw new Error('it holds a key it may not');
    const { chief } = record;
    if (!isRecord(chief)) throw new Error('its chief is missing or invalid');
    if (Object.keys(chief).some((key) => !Object.hasOwn(CHIEF_FIELDS, key))) throw new Error('its chief holds a key it may not');
    const valid = {
      format: record.format === 1,
      window: typeof record.window === 'string' && ASK_ID.test(record.window),
      state: record.state === 'on' || record.state === 'off',
      ...Object.fromEntries(Object.entries(CHIEF_FIELDS).map(([key, check]) => [`chief ${key}`, check(chief[key])])),
      openedAt: Number.isSafeInteger(record.openedAt),
      until: Number.isSafeInteger(record.until),
      closedAt: record.state === 'on' || Number.isSafeInteger(record.closedAt),
    };
    const wrong = Object.keys(valid).find((field) => !valid[field]);
    if (wrong !== undefined) throw new Error(`its ${wrong} is missing or invalid`);
    return record;
  } catch (error) {
    throw new Error(`the Chief delegation record cannot be read: ${/** @type {Error} */ (error).message}; delegation is off`);
  }
}

// Shared by the hook and the external writer, under the same queue lock. Each reconstructs the decision
// independently and checks the entire audit, including the unwithdrawn answer's exact bytes and the window cap.
function checkedChiefAnswer({ queue, ask, bytes, record, now }) {
  const read = (name, max, what) => {
    try {
      return readCodexFile(join(queue, name), max, 'it');
    } catch (error) {
      throw new Error(`the Chief delegation ${what} cannot be read: ${/** @type {Error} */ (error).message}`);
    }
  };
  const window = windowRecord(read('delegation.json', DELEGATION_MAX, 'record'));
  if (window.state !== 'on') throw new Error('delegation is off');
  if (now() >= window.until) throw new Error('the delegation window has expired');
  if (window.window !== record.window) throw new Error('the answer names another delegation window than the open one');
  // The hook's own line for the checked ask and answer, held to the relay's limit as the relay writes it, at this time.
  const own = { format: 1, event: 'answered', window: record.window, at: now(), askId: ask.id, terminal: ask.terminal,
    repository: ask.repository, worktree: ask.worktree, card: ask.card, ...chiefCheckpoint(ask, record), answer: sha256(bytes) };
  if (Buffer.byteLength(`${JSON.stringify(own)}\n`) > AUDIT_LINE_MAX) throw new Error(`its decision record is over ${AUDIT_LINE_MAX} bytes`);
  const lines = auditLines(read('delegation-audit.jsonl', AUDIT_MAX, 'audit'));
  if (!lines.some((line) => line.event === 'opened' && line.window === record.window)) {
    throw new Error('the Chief delegation audit holds no opening line for this window');
  }
  const withdrawn = (line) => lines.some((other) => other.event === 'withdrawn' && other.window === line.window && other.askId === line.askId);
  const answered = lines.filter((line) => line.event === 'answered' && line.window === record.window && line.askId === ask.id);
  const [line] = answered;
  if (answered.length !== 1 || line.answer !== own.answer || withdrawn(line)) {
    throw new Error("Chief's answer has no one unwithdrawn audit line holding its hash");
  }
  // The stored line is matched whole, at the time it records.
  if (!isDeepStrictEqual(line, { ...own, at: line.at })) throw new Error("Chief's answer does not match its audit line");
  // The extra-pass cap, mirroring `extraPassSpent` in .agents/herdr/fabraik-queue/queue.mjs: only the line this take
  // matched is left out, so an earlier answer to this same ask counts.
  if (spendsExtraPass(own.decisions) && lines.filter((other) => other !== line && other.event === 'answered' && spendsExtraPass(other.decisions)
      && other.repository === ask.repository && other.worktree === ask.worktree && other.card === ask.card
      && !withdrawn(other)).length >= CHIEF_EXTRA_PASS_CAP) throw new Error(EXTRA_PASS_SPENT);
  // The trim cap, mirroring `trimSpent` in .agents/herdr/fabraik-queue/queue.mjs: only the line this take matched is left
  // out, so an earlier answer to this same ask counts.
  if (spendsTrim(own.decisions) && lines.some((other) => other !== line && other.event === 'answered' && spendsTrim(other.decisions)
      && other.repository === ask.repository && other.card === ask.card && !withdrawn(other))) throw new Error(TRIM_SPENT);
  // The decision cap, mirroring `requireWithinCap` in .agents/herdr/fabraik-queue/queue.mjs: the job's unwithdrawn lines in
  // the window, its own matched line among them, counted per question, a legacy line as one, an extra pass as none.
  const spent = lines.filter((other) => other.event === 'answered' && other.window === record.window && other.repository === ask.repository
    && other.card === ask.card && !withdrawn(other)).reduce((sum, other) => sum + ordinaryDecisions(other.decisions), 0);
  if (spent > CHIEF_DECISION_CAP) throw new Error(`it would take its job past ${CHIEF_DECISION_CAP} Chief decisions in this window`);
  return { window, line };
}

// A busy lock leaves the answer waiting. A refusal sets it aside.
function takeChiefAnswer({ store, folder, ask, bytes, record, now, duringTake = () => {} }) {
  const queue = join(dirname(dirname(dirname(store))), QUEUE_FOLDER);
  return withQueueLock(queue, () => {
    const { window } = checkedChiefAnswer({ queue, ask, bytes, record, now });
    duringTake();
    // The checks above can outlast the window.
    const takenAt = now();
    if (takenAt >= window.until) throw new Error('the delegation window has expired');
    writeAtomic(join(folder, 'taken.json'), `${JSON.stringify({ takenAt })}\n`);
    return true;
  });
}

// An ended ask can also supersede this answer. A tie across terminals leaves the latest question ambiguous.
function requireLatestQuestion(stores, ask) {
  for (const terminal of readdirSync(stores)) {
    const store = join(stores, terminal);
    if (!TERMINAL_NAME.test(terminal) || !lstatSync(store).isDirectory()) throw new Error('unreadable question store');
    for (const id of readdirSync(store)) {
      if (terminal === ask.terminal && id === ask.id) continue;
      const other = readAsk(store, id, readCodexFile);
      if (!other || !ASK_ID.test(id) || other.terminal !== terminal) throw new Error('unreadable question in the queue');
      if (other.askedAt < ask.askedAt || (other.role === 'coordinator' && other.card === undefined)) continue;
      if (typeof other.card !== 'string' || !CARD_NUMBER.test(other.card)
          || (other.card === ask.card && (typeof other.repository !== 'string' || !isAbsolute(other.repository) || other.repository === ask.repository))) {
        throw new Error('the latest question for this card is ambiguous or has changed');
      }
    }
  }
}

// Called immediately before the single status write. Keep all Git, process and network reads outside this lock.
export function requireChiefDelivery({ terminal, askId, window, root, worktree, card, kind, shown, registered }) {
  const store = terminalStore(process.env, terminal);
  if (!store) throw new Error('the question store is unavailable');
  const folder = join(store, askId);
  const queue = join(dirname(dirname(dirname(store))), QUEUE_FOLDER);
  const confirmed = withQueueLock(queue, () => {
    const machine = JSON.parse(readCodexFile(join(queue, 'machine.json'), DELEGATION_MAX));
    if (!Array.isArray(machine?.repositories) || !machine.repositories.includes(registered)) {
      throw new Error('the queue no longer registers this checkout');
    }
    const ask = readAsk(store, askId, readCodexFile);
    if (!ask || !Number.isSafeInteger(ask.pid) || ask.pid <= 0 || ask.terminal !== terminal || ask.repository !== root || ask.worktree !== worktree || ask.card !== String(card)
        || !wellFormed(ask.questions) || ask.questions[0].header !== (kind === 'deferral' ? 'Deferral' : 'Testing gaps') || ask.questions[0].question !== shown) {
      throw new Error('the delivered question does not match this job’s approval request');
    }
    const bytes = readCodexFile(join(folder, 'answer.json'), ANSWER_MAX);
    const record = answerRecord(ask, bytes);
    if (record.by !== 'chief' || record.window !== window) throw new Error('the answer is not from this Chief window');
    decide(ask, ask, bytes);
    const proof = checkedChiefAnswer({ queue, ask, bytes, record, now: Date.now });
    const take = JSON.parse(readCodexFile(join(folder, 'taken.json'), ASK_MAX));
    const end = JSON.parse(readCodexFile(join(folder, 'end.json'), ASK_MAX));
    if (!Number.isSafeInteger(take?.takenAt) || !isDeepStrictEqual(take, { takenAt: take.takenAt })
        || proof.line.at < Math.max(ask.askedAt, proof.window.openedAt) || take.takenAt < proof.line.at || !isDeepStrictEqual(end, DELIVERED)) {
      throw new Error('the approval answer has no matching Claude delivery receipt');
    }
    requireLatestQuestion(dirname(store), ask);
    const now = Date.now();
    if (now < take.takenAt || now >= take.takenAt + 20_000 || now >= proof.window.until) throw new Error('the Chief approval time has expired');
    return true;
  });
  if (!confirmed) throw new Error('the queue is busy, so Chief delivery cannot be confirmed');
}

// Runs `work` holding the queue's write lock `<queue>/write.lock`, or returns false where another holder keeps it past the
// wait. Mirrors `withWriteLock` in .agents/herdr/fabraik-queue/queue.mjs, its protocol and times, so the hook's take and the
// queue's writes, `delegate off` among them, are ordered.
function withQueueLock(queue, work) {
  if (!lstatSync(queue).isDirectory()) throw new Error(`${queue} is not a real folder`);
  const lock = join(queue, 'write.lock');
  const giveUp = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    try {
      mkdirSync(lock);
      break;
    } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'EEXIST') throw error;
    }
    let held;
    try {
      held = Date.now() - statSync(lock).mtimeMs;
    } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') continue;
      throw error;
    }
    if (held > LOCK_STALE_MS) rmSync(lock, { recursive: true, force: true });
    else if (Date.now() >= giveUp) return false;
    else Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, LOCK_RETRY_MS);
  }
  try {
    return work();
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

const sha256 = (text) => createHash('sha256').update(text).digest('hex');

// --- After the tool ------------------------------------------------------------------------------------------------

async function endAsk(input, context) {
  const { store, coordinator, terminal, ring } = context;
  const toolInput = input.tool_input;
  const { answers, ...asked } = toolInput;
  const matchesSubject = (ask) => (coordinator ? ask.role === coordinator.role && ask.repository === coordinator.repository
    && ask.terminal === terminal && ask.terminalPid === coordinator.terminalPid && ask.terminalCreatedMs === coordinator.terminalCreatedMs
    : ask.role !== 'coordinator');
  const matches = (ask) => matchesSubject(ask) && (input.tool_name === 'AskUserQuestion'
    ? ask.kind === 'question' && ask.toolName !== CODEX_QUESTION
      && isDeepStrictEqual(ask.questions, coordinator ? context.questions : wellFormed(asked.questions) && restoreApproval(asked.questions))
    : ask.kind === 'plan' && ask.plan === asked.plan);
  const open = (existsSync(store) ? readdirSync(store) : [])
    .filter((id) => !existsSync(join(store, id, 'end.json')))
    .map((id) => readAsk(store, id))
    .filter((ask) => ask && matches(ask))
    .sort((a, b) => b.askedAt - a.askedAt);
  const ask = open[0];
  if (ask) {
    const folder = join(store, ask.id);
    const reason = coordinator ? "answered in the Coordinator's tab" : "answered in the job's tab";
    const sent = sentByPanel(ask, folder, toolInput, answers);
    writeAtomic(join(folder, 'end.json'), `${JSON.stringify(sent ? DELIVERED : { reason })}\n`);
    ring();
    if (sent && sent.record.by === 'chief' && ['Testing gaps', 'Deferral'].includes(ask.questions[0].header)) {
      return awaitSettlement(folder, ask.questions[0].header, { window: sent.record.window, askId: ask.id, answer: sha256(sent.bytes), approved: true }, context);
    }
  }
}

// Delivery alone cannot approve a merge. Only the external writer can confirm the exact status by readback.
async function awaitSettlement(folder, header, expected, { now, sleep }) {
  const path = join(folder, 'settlement.json');
  const deadline = now() + 30_000;
  while (now() < deadline) {
    try {
      if (lstatSync(path, { throwIfNoEntry: false })) {
        if (isDeepStrictEqual(JSON.parse(readCodexFile(path, ANSWER_MAX)), expected)) return undefined;
        break;
      }
    } catch {
      break;
    }
    const remaining = deadline - now();
    if (remaining > 0) await sleep(Math.min(remaining, LOOK_MS));
  }
  const retry = header === 'Deferral' ? 'Owner defer' : 'Owner gaps';
  return { hookSpecificOutput: { hookEventName: 'PostToolUse',
    additionalContext: `Chief approval was not confirmed. Recheck the normal approval verdict. If approval is still needed, ask the owner again with the header "${retry}" and keep all other question fields unchanged.` } };
}

// The answer the hook took, only if Claude received precisely its decision.
function sentByPanel(ask, folder, toolInput, answers) {
  if (!existsSync(join(folder, 'taken.json'))) return undefined;
  try {
    const bytes = readCapped(join(folder, 'answer.json'), ANSWER_MAX);
    const sent = decide(ask, toolInput, bytes);
    const matches = ask.kind === 'plan' ? sent.behavior === 'allow' : isDeepStrictEqual(sent.updatedInput?.answers, answers);
    return matches ? { record: answerRecord(ask, bytes), bytes } : undefined;
  } catch {
    return undefined;
  }
}

// --- Files ---------------------------------------------------------------------------------------------------------

// The ask record in folder `id` of `store`, or undefined where it is missing, oversized or not an ask.
function readAsk(store, id, read = readCapped) {
  try {
    const ask = JSON.parse(read(join(store, id, 'ask.json'), ASK_MAX));
    return isRecord(ask) && ask.format === 1 && ask.id === id && Number.isFinite(ask.askedAt) ? ask : undefined;
  } catch {
    return undefined;
  }
}

function terminalStore(env, terminal, codex = false) {
  let home = resolve(env.HERDR_APP_HOME || join(homedir(), '.config', 'herdr-app'));
  if (codex) {
    try {
      // eslint-disable-next-line no-restricted-syntax -- plain realpath: uncompared, made physical before a link-refusing walk, then joined
      home = realpathSync(home);
    } catch (error) {
      // A missing home can be created after the usual physical path checks.
      if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'ENOENT') return undefined;
    }
  }
  return join(home, 'data', 'fabraik-asks', terminal);
}

function codexEntry(path, { allowHardlink = false, subject = 'the Codex question entry' } = {}) {
  const { root } = parse(path);
  const entry = containedEntry(root, path.slice(root.length).split(sep));
  if (!allowHardlink && entry.entry && entry.entry.nlink !== 1) throw new Error(`${subject} has another link`);
  return entry;
}

function readCodexFile(path, max, subject = 'the Codex question entry') {
  const { entry } = codexEntry(path, { subject });
  if (!entry || entry.size > max) throw new Error(`${subject} is missing or oversized`);
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const opened = fstatSync(fd);
    if (!opened.isFile() || opened.nlink !== 1 || opened.dev !== entry.dev || opened.ino !== entry.ino) throw new Error(`${subject} changed`);
    const bytes = Buffer.alloc(entry.size + 1);
    let length = 0;
    while (length < bytes.length) {
      const count = readSync(fd, bytes, length, bytes.length - length, null);
      if (count === 0) return bytes.toString('utf8', 0, length);
      length += count;
    }
    throw new Error(`${subject} is oversized`);
  } finally {
    closeSync(fd);
  }
}

function readCapped(path, max) {
  if (statSync(path).size > max) throw new Error(`${path} is over ${max} bytes`);
  return readFileSync(path, 'utf8');
}

// Writes `text` to `path` through a rename, so no reader sees part of it.
function writeAtomic(path, text) {
  const staged = `${path}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  writeFileSync(staged, text);
  renameSync(staged, path);
}
