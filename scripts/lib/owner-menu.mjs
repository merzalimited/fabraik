// owner-menu.mjs: the owner-menu hooks' logic. Claude Code calls it on PermissionRequest and, for AskUserQuestion and
// ExitPlanMode, PostToolUse. Codex calls it on the exact request_user_input PreToolUse event, and the Antigravity Coordinator,
// through antigravityOwnerMenu, on its ask_question PreToolUse event. A Herdr job has FABRAIK_COORDINATED_JOB=1 with
// PRE_APPROVED_RUN_CARD and HC_TERMINAL_ID set. The sole local Claude Coordinator, marked FABRAIK_COORDINATED_COORDINATOR=1,
// can hand off only AskUserQuestion while the project's Herdr add-on is enabled.
//
// PermissionRequest records the ask as `ask.json` in its own folder `<Herdr home>/data/fabraik-asks/<terminal>/<askId>/` and
// waits for `answer.json`, which the queue panel or the coordinator writes there. A job ask records its main checkout
// as `repository`, or why it could not be read as `repositoryUnread`. A job session at a Home root records a deliver menu's
// `worktree`, `version` and `repository` from its card's worktree of the listed project PRE_APPROVED_RUN_REPO names. Where
// the Home names no such worktree, or its main checkout coordinates no project PRE_APPROVED_RUN_REPO names, it records the
// version and the repository as unread with that cause, never the Home's own. A Coordinator ask records that checkout and the terminal's
// generation, which must still match when taking an answer and when ending the ask. A permission ask records `whole`, true only where its
// `input` is the uncut command of a Bash call or url of a WebFetch call and its one-line display is that text exactly, with
// no newline, tab or doubled space, and records a call whose uncut text holds a
// credential-looking token, cut or not, as words saying so instead. A valid answer for this ask becomes the decision Claude Code receives, after
// `taken.json` records the take; an invalid one, an allow of a permission call the panel did not show whole included, is set aside as `rejected.json`
// and the wait goes on. The wait ends with no decision, so the menu stays the tab's, when PostToolUse wrote `end.json`, a
// newer ask of the terminal supersedes it, the terminal is no longer blocked or the time is up. A question or plan hook never
// writes "delivered": only PostToolUse, which sees what Claude received, writes that end. A permission, which no PostToolUse
// follows, gets its delivered end from its own hook just before it prints its decision.
//
// PostToolUse ends the newest open ask whose questions or plan this call carries by writing its `end.json`. No answer it
// sees is recorded as approval: a Herdr job's merge waits only on its card's show-me-first marker. Codex records a panel answer as
// sent only when the hook writes the result to stdout. Antigravity gets the answer only as a deny whose reason carries it, one
// JSON value per question, and never an approval, so its own review stays in charge.
//
// Seams: `env` (the marks and HERDR_APP_HOME), `git(args)` (git in the checkout, returning stdout), `hc(args)` and
// `herdrApp(args)` (resolving `{ code, stdout, stderr }`), `now()` (milliseconds) and `sleep(ms)`.

import { randomBytes } from 'node:crypto';
import { closeSync, constants, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, normalize, parse, resolve, sep, win32 } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { containedEntry } from './checkout-context.mjs';
import { longRealpath } from './factory-sync.mjs';
import { homeJobOf, listedProjects } from './home-project.mjs';
import { REPLY_MAX, redact, savedIdentity } from './merge-evidence.mjs';
import { LOCAL_HERDR_TERMINAL, treeSettings } from './runtimes.mjs';

/** @typedef {import('./board-claim.mjs').HerdrCommand} HerdrCommand */

export const APPROVE_LABEL = 'Yes, deliver';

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

/** @typedef {{ role: 'job' | 'coordinator', repository: string, terminal: string, terminalPid: number,
 *   terminalCreatedMs: number, card?: string, worktree?: string }} CodexQuestionIdentity */

// Claude Code returns a hook decision. Codex writes it through the supplied seam before recording the handoff.
/**
 * @param {any} input any because it is the hook's parsed JSON, checked below
 * @param {{ env: NodeJS.ProcessEnv, git: (args: string[]) => string, hc: HerdrCommand, herdrApp?: HerdrCommand,
 *   now: () => number, sleep: (ms: number) => Promise<unknown>, codexEntryTime?: number,
 *   identifyCodex?: (input: unknown, scope: { root: string, terminal: string }) => Promise<CodexQuestionIdentity | undefined>,
 *   wakeJobQuestion?: (root: string, signal: AbortSignal) => Promise<unknown>,
 *   writeCodexDecision?: (output: unknown) => Promise<unknown> }} seams
 * @returns {Promise<any>} any because it is the hook decision JSON written back
 */
export async function ownerMenu(input, { env, git, hc, herdrApp, now, sleep, codexEntryTime, identifyCodex, wakeJobQuestion, writeCodexDecision }) {
  const terminal = env.HC_TERMINAL_ID;
  if (terminal === undefined || !TERMINAL_NAME.test(terminal)) return undefined;
  if (!input || typeof input !== 'object' || typeof input.cwd !== 'string' || !input.tool_input || typeof input.tool_input !== 'object') return undefined;
  const { hook_event_name: event, tool_name: toolName } = input;
  const store = terminalStore(env, terminal, toolName === CODEX_QUESTION);
  if (store === undefined) return undefined;
  const context = { terminal, store, git, hc, now, sleep };
  if (toolName === CODEX_QUESTION) {
    return awaitHeldAnswer(input, { ...context, env, codexEntryTime, identifyCodex, wakeJobQuestion, writeCodexDecision });
  }
  // A pinned job keeps its existing route even if the Coordinator mark is also present.
  if (env.FABRAIK_COORDINATED_JOB === '1') {
    const card = env.PRE_APPROVED_RUN_CARD;
    if (!CARD_NUMBER.test(card ?? '')) return undefined;
    if (event === 'PermissionRequest') return awaitAnswer(input, { ...context, card, repo: env.PRE_APPROVED_RUN_REPO });
    if (event === 'PostToolUse' && ['AskUserQuestion', 'ExitPlanMode'].includes(toolName)) return endAsk(input, context);
    return undefined;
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

// The deliver question of `questions`: undefined where none offers APPROVE_LABEL (an ordinary menu), `{ question }` for the one
// single-choice question that does with no repeated choice, or `{ cause }` saying why the menu is no deliver question whose
// version the hook can capture.
function deliverQuestion(questions) {
  const offering = questions.filter((q) => q.options.some((option) => option.label === APPROVE_LABEL));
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

// The checkout a deliver menu's version is read from, with git run there: where a coordinated project `cwd`'s Home list
// names records the repositoryId `repo`, the worktree of card `card` that homeJobOf confirms for it, and otherwise the
// session's own `cwd`, as for a Home's own job in a linked worktree of the Home. A Home naming no such worktree for that
// project throws, and so does a main checkout, whose git folder is its common git folder, where `repo` is set and no
// coordinated project records it, its project list readable or not, so the version and the repository are unread rather
// than the Home's own.
function deliverCheckout({ card, repo, git }, cwd) {
  const projects = listedProjects(cwd);
  const listed = projects?.find((entry) => entry.coordinated === true && entry.repositoryId !== undefined
    && entry.repositoryId === repo);
  if (!listed) {
    if (repo) {
      const [gitDir, commonDir] = git(['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir']).trim().split('\n');
      if (gitDir === commonDir) throw new Error(`the Home ${cwd} coordinates no project with repository ${repo}`);
    }
    return { worktree: cwd, git };
  }
  const job = homeJobOf(join(cwd, 'worktrees', listed.name, `job-${card}`), cwd);
  if (!job) throw new Error(`the Home ${cwd} names no worktree of card ${card} for repository ${repo}`);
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
  if (kind === 'question') return { questions: toolInput.questions };
  if (kind === 'plan') return { plan: toolInput.plan };
  const shown = toolName === 'Bash' ? toolInput.command : toolName === 'WebFetch' ? toolInput.url : undefined;
  const summary = String(toolInput.command ?? toolInput.file_path ?? toolInput.url ?? JSON.stringify(toolInput));
  const input = summary.slice(0, REPLY_MAX);
  if (redact(summary) !== summary || redact(input) !== input) return { input: `Not shown here: ${CREDENTIAL}`, whole: false };
  return { input, whole: typeof shown === 'string' && shown === input && input === input.replace(/\s+/g, ' ').trim() };
}

async function awaitAnswer(input, context) {
  const { terminal, store, now, sleep, coordinator } = context;
  const kind = kindOf(input.tool_name);
  const toolInput = input.tool_input;
  if (kind === 'question' && !wellFormed(toolInput.questions)) return undefined;
  if (kind === 'plan' && typeof toolInput.plan !== 'string') return undefined;
  let version;
  let repository;
  let checkout = { worktree: input.cwd, git: context.git };
  const deliver = !coordinator && kind === 'question' ? deliverQuestion(toolInput.questions) : undefined;
  if (deliver?.cause) version = { versionUnread: deliver.cause };
  else if (deliver) {
    // Where deliverCheckout throws, the product checkout the ask belongs to is unknown, so its repository is unread too.
    try {
      checkout = deliverCheckout(context, input.cwd);
    } catch (error) {
      const cause = /** @type {Error} */ (error).message.slice(0, REPLY_MAX);
      version = { versionUnread: cause };
      repository = { repositoryUnread: cause };
    }
    if (!version) {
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
    : { worktree: checkout.worktree, card: context.card, ...askContent(kind, input.tool_name, toolInput), ...version, ...(repository ?? repositoryOf(checkout.git)) };
  const ask = { format: 1, id, terminal, pid: process.pid, kind, toolName: input.tool_name, ...content, askedAt };
  writeAtomic(join(folder, 'ask.json'), `${JSON.stringify(ask)}\n`);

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
    try {
      decision = decide(ask, toolInput, readCapped(answerFile, ANSWER_MAX));
    } catch (error) {
      writeAtomic(join(folder, 'rejected.json'), `${JSON.stringify({ format: 1, reason: /** @type {Error} */ (error).message })}\n`);
      unlinkSync(answerFile);
      continue;
    }
    writeAtomic(join(folder, 'taken.json'), `${JSON.stringify({ takenAt: now() })}\n`);
    if (kind === 'permission') writeAtomic(join(folder, 'end.json'), `${JSON.stringify(DELIVERED)}\n`);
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
  const { env, git, terminal, store, now, sleep, codexEntryTime, identifyCodex, wakeJobQuestion, writeCodexDecision } = context;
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
  const published = publishHeldAsk(store, { toolName: CODEX_QUESTION, identity, worktree: identity.worktree ?? root, questions,
    askedAt: now(), deadline });
  if (!published) return;
  const { ask, folder } = published;

  const wake = new AbortController();
  const notifying = job && wakeJobQuestion?.(root, wake.signal).catch(() => {});
  try {
    const decide = async (answers, via) => {
      const prefix = via === 'panel' ? 'Owner answered in Fabraik Queue:' : 'Coordinator relayed an answer in Fabraik Queue:';
      await writeCodexDecision({ hookSpecificOutput: {
        hookEventName: 'PreToolUse', permissionDecision: 'deny',
        permissionDecisionReason: `${prefix} ${JSON.stringify({ answers: Object.fromEntries(Object.entries(answers)
          .map(([id, answer]) => [id, { answers: [answer] }])) })}`,
      } });
      return 'sent-to-codex';
    };
    await waitForHeldAnswer({ ask, store, folder, identify, identity, now, sleep, decide, wake, tool: 'Codex' });
  } finally {
    wake.abort();
    await (notifying || undefined);
  }
}

// The hook-held ask of `toolName` written to `store`, or undefined where its deadline has passed or it is over ASK_MAX.
function publishHeldAsk(store, { toolName, identity, worktree, questions, askedAt, deadline }) {
  if (askedAt >= deadline) return undefined;
  const id = randomBytes(16).toString('hex');
  const folder = join(store, id);
  const ask = { format: 1, id, pid: process.pid, kind: 'question', toolName, ...identity, worktree, questions, askedAt, deadline };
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
    const prefix = via === 'panel' ? 'Owner answered in Fabraik Queue:' : 'Coordinator relayed an answer in Fabraik Queue:';
    // One JSON value per line, so a label or text holding a new line cannot add an answer line.
    const lines = questions.map(({ id }, index) => `A${index + 1}: ${JSON.stringify(answers[id])}`);
    await writeDecision({ decision: 'deny', reason: [prefix, ...lines].join('\n') });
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
// and returns the reason it ended. Only a Codex question carries a job wake to stop once its answer is taken.
async function waitForHeldAnswer({ ask, store, folder, identify, identity, now, sleep, decide, wake = /** @type {AbortController | undefined} */ (undefined), tool, answerOf = joinedAnswer }) {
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
    let answers;
    let via;
    try {
      const record = answerRecord(ask, readCodexFile(answerFile, ANSWER_MAX));
      onlyKeys(record, ['format', 'askId', 'by', 'answers'], 'the answer');
      answers = questionAnswers(ask.questions, record, 'id', answerOf);
      via = record.by;
    } catch {
      if (codexEntry(answerFile, { allowHardlink: true }).entry?.nlink !== 1) continue;
      const rejected = join(folder, 'rejected.json');
      codexEntry(rejected);
      writeAtomic(rejected, JSON.stringify({ format: 1, reason: `invalid ${tool} question answer` }) + '\n');
      unlinkSync(answerFile);
      continue;
    }
    if (now() >= ask.deadline) return;
    wake?.abort();
    const taken = join(folder, 'taken.json');
    if (codexEntry(taken).entry) return;
    writeAtomic(taken, JSON.stringify({ takenAt: now() }) + '\n');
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
  if (record.by !== 'panel' && record.by !== 'coordinator') throw new Error('the answer names no panel or coordinator');
  return record;
}

// The decision answer text `text` gives ask `ask`, whose tool call carried `toolInput`, or throws why it is refused.
function decide(ask, toolInput, text) {
  const record = answerRecord(ask, text);
  if (ask.kind === 'question') {
    onlyKeys(record, ['format', 'askId', 'by', 'answers'], 'the answer');
    return { behavior: 'allow', updatedInput: { questions: toolInput.questions, answers: questionAnswers(toolInput.questions, record) } };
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

// --- After the tool ------------------------------------------------------------------------------------------------

async function endAsk(input, context) {
  const { store, coordinator, terminal } = context;
  const toolInput = input.tool_input;
  const { answers, ...asked } = toolInput;
  const matchesSubject = (ask) => (coordinator ? ask.role === coordinator.role && ask.repository === coordinator.repository
    && ask.terminal === terminal && ask.terminalPid === coordinator.terminalPid && ask.terminalCreatedMs === coordinator.terminalCreatedMs
    : ask.role !== 'coordinator');
  const matches = (ask) => matchesSubject(ask) && (input.tool_name === 'AskUserQuestion'
    ? ask.kind === 'question' && ask.toolName !== CODEX_QUESTION && isDeepStrictEqual(ask.questions, coordinator ? context.questions : asked.questions)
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
    writeAtomic(join(folder, 'end.json'), `${JSON.stringify(sentByPanel(ask, folder, toolInput, answers) ? DELIVERED : { reason })}\n`);
  }
}

// Whether the answer Claude received is the one this ask's hook took from the panel or the coordinator.
function sentByPanel(ask, folder, toolInput, answers) {
  if (!existsSync(join(folder, 'taken.json'))) return false;
  try {
    const sent = decide(ask, toolInput, readCapped(join(folder, 'answer.json'), ANSWER_MAX));
    return ask.kind === 'plan' ? sent.behavior === 'allow' : isDeepStrictEqual(sent.updatedInput?.answers, answers);
  } catch {
    return false;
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

function codexEntry(path, { allowHardlink = false } = {}) {
  const { root } = parse(path);
  const entry = containedEntry(root, path.slice(root.length).split(sep));
  if (!allowHardlink && entry.entry && entry.entry.nlink !== 1) throw new Error('the Codex question entry has another link');
  return entry;
}

function readCodexFile(path, max) {
  const { entry } = codexEntry(path);
  if (!entry || entry.size > max) throw new Error('the Codex question entry is missing or oversized');
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const opened = fstatSync(fd);
    if (!opened.isFile() || opened.nlink !== 1 || opened.dev !== entry.dev || opened.ino !== entry.ino) throw new Error('the Codex question entry changed');
    const bytes = Buffer.alloc(entry.size + 1);
    let length = 0;
    while (length < bytes.length) {
      const count = readSync(fd, bytes, length, bytes.length - length, null);
      if (count === 0) return bytes.toString('utf8', 0, length);
      length += count;
    }
    throw new Error('the Codex question entry is oversized');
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
