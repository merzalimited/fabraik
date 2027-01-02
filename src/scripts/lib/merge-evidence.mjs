// Merge-on-evidence policy for a run session's card and origin repository. The board reads reviewHolds before
// consulting the card's marker. The guard's publishCheck keeps a run session's publish in its own checkout and origin,
// its push on its own branch, and its ready and merge off a card carrying show-me-first; a Herdr job also readies, merges and pushes main
// only at the head its review named. pullSettingsRefusal keeps every session's ready and merge off a pull request whose
// settings change past Tier 2 the owner has not approved. approvalReadiness is the write-up rule the guard, the
// approval writer and its preflight share.
// Git and GitHub reads are injected at the command boundary and default to SETTINGS_READ_TIMEOUT_MS per read.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, closeSync, constants, existsSync, fstatSync, lstatSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { longRealpath } from './factory-sync.mjs';
import { workerMarks } from './gh-exec.mjs';
import { jobQuestion, jobWorklog } from './home-project.mjs';
import { ghExecutable, gitExecutable } from './posix-shell.mjs';
import { parseReceipt } from './run-receipt.mjs';
import { CLAUDE_FALLBACK_MODELS, readSettingsHeader, SETTINGS_PATH } from './runtimes.mjs';

// The saved write-up in a job's review folder: its screenshot files, the HTML comments taken out before it is read,
// and whether its Evidence says there is no visual change.
export const SCREENSHOT = /^screenshot-\d+\.(?:png|jpe?g|gif|webp)$/i;
export const HTML_COMMENT = /<!--[\s\S]*?-->/g;
export const INVALID_ORIGIN_REPOSITORY_METADATA = 'unreadable origin repository: GitHub CLI returned invalid repository metadata';

// True when a line of the Evidence section reads `no visual change`, in any case, with an optional final full stop.
// `body` is the write-up with its HTML comments taken out.
export const saysNoVisualChange = (body) => {
  const evidence = body.split(/^## /m).find((section) => section.split(/\r?\n/, 1)[0].trim() === 'Evidence');
  return /^\s*no visual change\.?\s*$/im.test(evidence ?? '');
};

// A complete Markdown image whose target is a GitHub upload, capturing its alt text.
const UPLOADED_IMAGE_ALT = /!\[([^\]\n]*)\]\(https:\/\/github\.com\/user-attachments\/[^\s()]+\)/g;

const REFUSAL = 'a pre-approved run session ';
// One GraphQL reply carries up to 100 comment bodies; Node's 1 MiB default would refuse a valid read.
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;
// The time limit of each git, gh and classifier read a default runner or the settings verdict makes; the Antigravity
// guard's hook time limit must exceed the settings hold's reads at this limit, or Antigravity drops the hook unjudged.
export const SETTINGS_READ_TIMEOUT_MS = 15_000;
const STRICT_UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

const CARD_LABELS = 'labels(first: 100) { pageInfo { hasNextPage } nodes { name } }';

// The issue selection the card read asks for. Comments come oldest first; comments and labels each stop at 100, so a
// card with more is unavailable, never read in part: cardOf refuses more comments and cardMarked more labels.
const ISSUE_FIELDS = `
      state
      title
      body
      lastEditedAt
      comments(first: 100) { pageInfo { hasNextPage } nodes { author { login } editor { login } createdAt lastEditedAt url body } }
      ${CARD_LABELS}
    `;
const CARD_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  viewer { login }
  repository(owner: $owner, name: $name) {
    id
    issue(number: $number) {${ISSUE_FIELDS}}
  }
}`;

const CARD_MARKER_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    id
    issue(number: $number) {
      number
      ${CARD_LABELS}
    }
  }
}`;

const PINNED_PULL_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    id
    pullRequest(number: $number) {
      number state headRefName baseRefName headRepository { id }
      isCrossRepository headRefOid baseRefOid isDraft autoMergeRequest { enabledAt }
      isInMergeQueue isMergeQueueEnabled
    }
  }
}`;
const POST_READY_PULL_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    id
    pullRequest(number: $number) {
      number body headRefOid headRefName baseRefName state isDraft
      isCrossRepository headRepository { id } isInMergeQueue autoMergeRequest { enabledAt }
    }
  }
}`;
// The open pull requests of one branch, as the approval writer reads them: the connection's totalCount shows a
// reply that lists fewer than all of them.
export const APPROVAL_PULLS_QUERY = `query($owner: String!, $name: String!, $branch: String!) {
  repository(owner: $owner, name: $name) {
    id
    pullRequests(headRefName: $branch, states: OPEN, first: 100) {
      totalCount
      nodes {
        number url body state headRefName headRefOid baseRefName isCrossRepository
        headRepository { id } isInMergeQueue autoMergeRequest { enabledAt }
      }
    }
  }
}`;
const CODE_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const SETTING_UNAVAILABLE = 'pre-approved run setting unavailable on fetched main; fetch origin and verify .agents/factory-settings.json on main';
const CHECKOUT_BEHIND = `pre-approved run setting unreadable by the checkout at ${dirname(dirname(CODE_DIRECTORY))}, which is older than fetched main; bring that checkout up to date with fetched main, then retry`;

// The refusal where the running code's validator refused fetched main's settings at `oid`: the behind message when
// that code is strictly behind oid, with no commit of its own and at least one that only oid reaches, and otherwise
// the unavailable one. The running code is HEAD of the checkout holding this module, since a job worktree runs the
// code of the root checkout. A failed read or any other reply, a missing object, a directory outside a repository and
// unrelated history included, is not behind, and its text is dropped.
function settingsRefusal(git, oid) {
  let behind;
  try {
    behind = /^0\t[1-9]\d*$/.test(git(['-C', CODE_DIRECTORY, 'rev-list', '--left-right', '--count', `HEAD...${oid}`]).trim());
  } catch {
    behind = false;
  }
  return behind ? CHECKOUT_BEHIND : SETTING_UNAVAILABLE;
}

// A commit or object name as git prints it: 40 lowercase hex characters, or 64 in a SHA-256 repository.
export const COMMIT_TEXT = '(?:[0-9a-f]{40}|[0-9a-f]{64})';
const COMMIT = new RegExp(`^${COMMIT_TEXT}$`);

// The mode of the settings file in commit `oid`, or '' only where a listing that succeeded shows the commit has none. A
// failed listing throws git's own error, which can contain credentials.
/** @param {(args: string[]) => string} git @param {string} oid */
export const settingsModeAt = (git, oid) => git(['ls-tree', '--full-tree', '--format=%(objectmode)', oid, '--', '.agents/factory-settings.json']).trim();

// The settings header of the settings file in commit `oid`, defaulted where settingsModeAt shows the commit has none, with
// `oid`. Anything it cannot read throws a refusal worded for fetched main, so a caller reading another commit gives its own.
/** @param {(args: string[]) => string} git @param {string} oid */
export function readSettingsAt(git, oid) {
  let text;
  try {
    const mode = settingsModeAt(git, oid);
    if (mode) {
      if (mode !== '100644' && mode !== '100755') throw new Error('nonregular settings entry');
      text = git(['show', `${oid}:.agents/factory-settings.json`]);
    }
  } catch {
    // Child errors can contain credentials.
    throw new Error(SETTING_UNAVAILABLE);
  }
  let header;
  try {
    header = readSettingsHeader(text, '.agents/factory-settings.json');
  } catch {
    // Refusals can carry untrusted settings values; code older than fetched main refuses settings it does not know.
    throw new Error(settingsRefusal(git, oid));
  }
  return { ...header, oid };
}

// Pin one local fetched-main object so a ref moving between reads cannot mix settings versions, and give the settings
// header of its settings file (readSettingsHeader's result), where the file or a key is absent as the header defaults
// it. With `herdr`, the same settings must also turn the Herdr add-on on.
/** @param {{ git: (args: string[]) => string, herdr?: boolean }} options */
export function readFetchedSettings({ git, herdr = false }) {
  let oid;
  try {
    oid = git(['rev-parse', '--verify', '--quiet', 'refs/remotes/origin/main^{commit}']).trim();
    if (!new RegExp(`^${COMMIT_TEXT}$`).test(oid)) throw new Error('invalid fetched-main object');
  } catch {
    // Child errors can contain credentials.
    throw new Error(SETTING_UNAVAILABLE);
  }
  const settings = readSettingsAt(git, oid);
  if (herdr && !settings.herdr) throw Object.assign(new Error('Herdr add-on off on fetched main; herdr must be true in .agents/factory-settings.json on main'), { code: 'HERDR_OFF' });
  return settings;
}

// A configured model is eligible as review evidence only with cross-family review authorized. The settings reader admits
// crossFamilyReview only beside both runtimes, so that flag alone stands for both.
/** @param {ReturnType<typeof readSettingsHeader>} [settings] */
export function authorizedClaudeReviewFallback(settings) {
  return settings?.crossFamilyReview === true ? settings.claudeReviewFallback : undefined;
}

// A setting-approved stand-in counts only where cross-family review is authorized and the policy pre-approves it. As above,
// the reader admits crossFamilyReview only beside both runtimes.
/** @param {ReturnType<typeof readSettingsHeader>} [settings] */
export function authorizedAutoReviewFallback(settings) {
  return settings?.crossFamilyReview === true && settings.autoReviewFallback === true;
}

// Fetched main's wait level, one of WAIT_LEVELS: always where the file or the key is absent.
export const readWaitLevel = (options) => readFetchedSettings(options).waitForOwner;

// Fetched main's coordinator defaults to Claude with opus at medium. With `includeInstalled`, the result also holds the installed runtimes and `defaultJobRuntime`, null where the key is absent, from the same commit.
/** @typedef {{ git: (args: string[]) => string, herdr?: boolean }} CoordinatorRead */
/** @overload @param {CoordinatorRead & { includeInstalled: true }} options @returns {ReturnType<typeof readFetchedSettings>['coordinator'] & { installed: ReturnType<typeof readFetchedSettings>['runtimes'], defaultJobRuntime: ReturnType<typeof readFetchedSettings>['defaultJobRuntime'] }} */
/** @overload @param {CoordinatorRead & { includeInstalled?: false }} options @returns {ReturnType<typeof readFetchedSettings>['coordinator']} */
/** @param {CoordinatorRead & { includeInstalled?: boolean }} options */
export function readCoordinator(options) {
  const { coordinator, runtimes, defaultJobRuntime } = readFetchedSettings(options);
  return options.includeInstalled ? { ...coordinator, installed: runtimes, defaultJobRuntime } : coordinator;
}

// Fetched main's wait level once it lets finished work merge on its evidence: refuses,
// with code ALWAYS_WAITS, unless waitForOwner is on-screen or when-needed.
export function requireMergeOnEvidence({ git, herdr = false }) {
  return evidenceLevel(readFetchedSettings({ git, herdr })).waitForOwner;
}

/** @param {ReturnType<typeof readFetchedSettings>} settings */
function evidenceLevel(settings) {
  if (settings.waitForOwner !== 'on-screen' && settings.waitForOwner !== 'when-needed') throw Object.assign(new Error('pre-approved run disabled on fetched main; waitForOwner must be on-screen or when-needed in .agents/factory-settings.json on main'), { code: 'ALWAYS_WAITS' });
  return settings;
}

// The runner throws on its first call when lookup found no executable. A permissive read can retain bytes for later validation.
/** @type {(file: string | null, name: string, options: { cwd?: string, env?: NodeJS.ProcessEnv, strictUtf8?: boolean }) => (args: string[], captureBytes?: (bytes: Buffer) => void) => string} */
export function defaultRunner(file, name, { cwd, env, strictUtf8 = false }) {
  return (args, captureBytes) => {
    if (!file) throw new Error(`found no ${name} in an absolute PATH entry`);
    try {
      const result = execFileSync(file, args, { cwd, env, encoding: strictUtf8 || captureBytes ? 'buffer' : 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: SETTINGS_READ_TIMEOUT_MS, maxBuffer: MAX_OUTPUT_BYTES });
      if (typeof result === 'string') return result;
      if (strictUtf8) return STRICT_UTF8.decode(result);
      captureBytes?.(result);
      return result.toString('utf8');
    } catch (error) {
      throw Object.assign(new Error(/** @type {{ stderr?: string | Buffer }} */ (error).stderr?.toString().trim() || /** @type {Error} */ (error).message), { status: /** @type {{ status?: number | null }} */ (error).status });
    }
  };
}

const isText = (value) => typeof value === 'string';
const isTime = (value) => value === null || isText(value);
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

// Rules that make GitHub require checks the rule does not name.
const UNNAMED_RULE_TYPES = new Set(['workflows', 'code_scanning']);
const BUCKETS = new Set(['pass', 'fail', 'pending', 'skipping', 'cancel']);

const branchArgs = (baseRefName) => ['api', `repos/{owner}/{repo}/branches/${baseRefName}`];
export const rulesArgs = (baseRefName) => ['api', '--paginate', '--slurp', `repos/{owner}/{repo}/rules/branches/${baseRefName}`];

function classicRequired(branchReply) {
  const branch = JSON.parse(branchReply);
  if (!isObject(branch) || (!isObject(branch.protection) && !(branch.protection === undefined && branch.protected === false))) {
    throw new Error(`unreadable required status checks: branch protection ${JSON.stringify(branch?.protection ?? null)}`);
  }
  const classicChecks = branch.protection?.required_status_checks;
  const classic = classicChecks == null ? [] : classicChecks.contexts;
  if (!Array.isArray(classic) || !classic.every((name) => isText(name) && name !== '')) {
    throw new Error(`unreadable required set: classic required_status_checks ${JSON.stringify(classicChecks)}`);
  }
  return classic;
}

// The branch rules reply, parsed and validated: its flattened rules, each with a named type.
export function validRules(rulesReply) {
  const pages = JSON.parse(rulesReply);
  if (!Array.isArray(pages) || pages.length === 0 || !pages.every(Array.isArray)) {
    throw new Error(`unreadable required set: rules ${JSON.stringify(pages)}`);
  }
  const rules = pages.flat();
  for (const rule of rules) {
    if (!isText(rule?.type) || rule.type === '') throw new Error(`unreadable required set: rule ${JSON.stringify(rule)}`);
    if (rule.type === 'required_status_checks') {
      const checks = rule.parameters?.required_status_checks;
      if (!Array.isArray(checks) || !checks.every((check) => isText(check?.context) && check.context !== '')) {
        throw new Error(`unreadable required set: rule ${JSON.stringify(rule)}`);
      }
    }
  }
  return rules;
}

export function ruledRequired(rulesReply) {
  const ruled = [];
  for (const rule of validRules(rulesReply)) {
    if (rule.type === 'required_status_checks') {
      ruled.push(...rule.parameters.required_status_checks.map((check) => check.context));
    } else if (UNNAMED_RULE_TYPES.has(rule.type)) {
      ruled.push({ unnamed: rule.type });
    }
  }
  return ruled;
}

// The base branch's required checks, classic then ruled, each read awaited.
export async function awaitRequiredSet(baseRefName, read) {
  const classic = classicRequired(await read(branchArgs(baseRefName)));
  return { classic, ruled: ruledRequired(await read(rulesArgs(baseRefName))) };
}

export const requiredCheckArgs = (pr) => ['pr', 'checks', pr, '--required', '--json', 'name,bucket,link'];

// GitHub lists a required check only once it reports, so the independent set supplies missing names.
export function parseRequiredReports(output, required) {
  const checks = JSON.parse(output);
  if (!Array.isArray(checks)) throw new Error(`unreadable required checks: ${JSON.stringify(checks)}`);
  for (const check of checks) {
    if (!isText(check?.name) || check.name === '') {
      throw new Error(`unreadable name on required check: ${JSON.stringify(check)}`);
    }
    if (!BUCKETS.has(check.bucket)) {
      throw new Error(`unreadable bucket on required check ${JSON.stringify(check.name)}: ${JSON.stringify(check.bucket ?? null)}`);
    }
  }
  const reported = new Set(checks.map((check) => check.name));
  const unreported = [...required].filter((name) => !reported.has(name));
  return { checks, unreported };
}

// Read the single matching fetch/push destination without exposing remote diagnostics. Only the line terminator is
// removed, since a local path may begin or end with a space.
export function originRemote(git) {
  let pushUrls, fetchUrl;
  try {
    pushUrls = git(['remote', 'get-url', '--push', '--all', 'origin']).replace(/\r?\n$/, '').split(/\r?\n/);
    fetchUrl = git(['remote', 'get-url', 'origin']).replace(/\r?\n$/, '');
  } catch { throw new Error('origin remote is unreadable'); }
  if (pushUrls.length !== 1 || pushUrls[0] !== fetchUrl) {
    throw new Error('origin does not have exactly one push destination matching the repository it fetches from');
  }
  return fetchUrl;
}

export function readOrigin({ git }) {
  const fetchUrl = originRemote(git);
  if (/[?#]/.test(fetchUrl)) throw new Error('admission origin must not contain query or fragment credentials');
  const scpOrigin = /^(?:[^/@:\s]+@)?[^/@:\s]+:\/?[^/@:\s]+\/[^/@:\s]+$/;
  if (!scpOrigin.test(fetchUrl)) {
    if (!/^(?:https?|ssh|git):\/\//i.test(fetchUrl)) throw new Error('admission origin URL is invalid');
    let originUrl;
    try {
      originUrl = new URL(fetchUrl);
    } catch {
      throw new Error('admission origin URL is invalid');
    }
    if (!originUrl.hostname || !/^\/[^/@:\s]+\/[^/@:\s]+$/.test(originUrl.pathname)) throw new Error('admission origin URL is invalid');
    if (originUrl.password || (['http:', 'https:', 'git:'].includes(originUrl.protocol) && originUrl.username)) {
      throw new Error('admission origin must not contain credentials');
    }
  }
  return fetchUrl;
}

// The GitHub host of origin's fetch URL `fetchUrl`, lower-cased, a host under github.com, such as ssh.github.com, read as
// github.com as gh normalises it, or undefined for a URL that names no host, such as a local path.
function originHost(fetchUrl) {
  let host = /^(?:[^/@:\s]+@)?([^/@:\s]+):(?!\/\/)/.exec(fetchUrl)?.[1];
  if (host === undefined) {
    try {
      host = new URL(fetchUrl).hostname || undefined;
    } catch {
      return undefined;
    }
  }
  return host?.toLowerCase().replace(/^.+\.github\.com$/, 'github.com');
}

export class OriginLookupUnavailable extends Error {}

// Publication retains its existing remote reads; a prepared origin must still match before provider lookup.
/** @param {{ git: (args: string[]) => string, exec: (args: string[]) => string, origin?: string }} options */
export function originRepository({ git, exec, origin }) {
  const fetchUrl = originRemote(git);
  if (origin !== undefined && origin !== fetchUrl) throw new Error('origin changed since repository preparation');
  let reply;
  try {
    reply = exec(['repo', 'view', '--json', 'id,nameWithOwner,defaultBranchRef', '--', fetchUrl]);
  } catch (error) {
    const cause = /** @type {{ message?: unknown } | null | undefined} */ (error)?.message;
    if (cause === 'found no gh.exe in an absolute PATH entry') {
      // Reconstruct the validated fixed reason because the child Error object remains untrusted.
      throw new OriginLookupUnavailable(cause);
    }
    throw new OriginLookupUnavailable('unreadable origin repository: the GitHub CLI lookup failed; check that gh is installed on PATH and can access the repository');
  }
  let repository;
  try {
    repository = JSON.parse(reply);
  } catch {
    throw new OriginLookupUnavailable('unreadable origin repository: GitHub CLI returned invalid JSON');
  }
  const defaultBranch = repository?.defaultBranchRef?.name;
  if (!isText(repository?.id) || !/^\S+$/.test(repository.id)
    || !isText(repository.nameWithOwner) || !/^[^/\s]+\/[^/\s]+$/.test(repository.nameWithOwner)
    || !isText(defaultBranch) || !/^\S+$/.test(defaultBranch)) {
    throw new OriginLookupUnavailable(INVALID_ORIGIN_REPOSITORY_METADATA);
  }
  return { id: repository.id, nameWithOwner: repository.nameWithOwner, host: originHost(fetchUrl), defaultBranch, origin: fetchUrl };
}

// Writes `text` to a file in a fresh temporary folder, passes its path to `write`, and removes the folder after.
export function withBodyFile(text, write) {
  const folder = mkdtempSync(join(tmpdir(), 'merge-evidence-body-'));
  try {
    const file = join(folder, 'body.md');
    writeFileSync(file, text);
    return write(file);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

// Returns { login, issue } for one card of `repository` from what a read answered, or throws when the
// reply is for another repository, is malformed, or has more comments than one read holds.
function cardOf(card, { login, repositoryId, issue }, repository) {
  if (repositoryId !== repository.id) {
    throw new Error(`the card read answered for repository ${JSON.stringify(repositoryId)}, not origin's ${repository.nameWithOwner}`);
  }
  const wellFormed = isText(login) && isText(issue?.state) && isText(issue.title) && isTime(issue.lastEditedAt)
    && typeof issue.comments?.pageInfo?.hasNextPage === 'boolean' && Array.isArray(issue.comments.nodes)
    && issue.comments.nodes.every((comment) => isText(comment?.body) && isText(comment.createdAt) && isTime(comment.lastEditedAt) && isText(comment.url));
  if (!wellFormed) throw new Error(`unreadable card read for card ${card} in ${repository.nameWithOwner}`);
  if (issue.comments.pageInfo.hasNextPage) throw new Error(`card ${card} has more than 100 comments, so its comments cannot all be read`);
  return { login, issue };
}

function readCardReply(card, { exec, repository }, query) {
  const [owner, name] = repository.nameWithOwner.split('/');
  return JSON.parse(exec(['api', 'graphql', '-f', `query=${query}`, '-f', `owner=${owner}`, '-f', `name=${name}`, '-F', `number=${card}`]));
}

// Returns { login, issue } for one card of `repository`. Native delivery requires a complete GraphQL reply.
export function readCard(card, { exec, repository, complete = false }) {
  const reply = readCardReply(card, { exec, repository }, CARD_QUERY);
  if (complete && reply?.errors !== undefined) throw new Error('GitHub returned an incomplete card read');
  const answered = reply?.data?.repository;
  return cardOf(card, { login: reply?.data?.viewer?.login, repositoryId: answered?.id, issue: answered?.issue }, repository);
}

// Whether card `card`, as a read answers it, carries a label isShowFirst matches, or a throw naming the card where its
// labels cannot all be read: absent, malformed, or more than one read holds.
function cardMarked(card, issue) {
  const labels = issue.labels;
  if (typeof labels?.pageInfo?.hasNextPage !== 'boolean' || !Array.isArray(labels.nodes) || !labels.nodes.every((label) => isText(label?.name))) {
    throw new Error(`unreadable labels on card ${card}`);
  }
  if (labels.pageInfo.hasNextPage) throw new Error(`card ${card} has more than 100 labels, so its labels cannot all be read`);
  return labels.nodes.some((label) => isShowFirst(label.name));
}

export function readCardMarker(card, { exec, repository }) {
  const reply = readCardReply(card, { exec, repository }, CARD_MARKER_QUERY);
  const answered = reply?.data?.repository;
  if (reply?.errors !== undefined || answered?.id !== repository.id || answered?.issue?.number !== card) {
    throw new Error(`GitHub returned an incomplete or mismatched marker read for card ${card}`);
  }
  return cardMarked(card, answered.issue);
}

// Why a card, as a read answers it, cannot be delivered, or '' when it is open and not a proposal.
export const cardIneligibility = (issue) => {
  if (issue.state !== 'OPEN') return 'the card is closed';
  return issue.title.startsWith('Proposed: ') ? 'the card is still a proposal' : '';
};

// Text that quotes error output or a command, such as a job's reason, may carry a credential, so each credential shape in it becomes `[redacted]`: GitHub's token prefixes,
// Anthropic keys, a bearer token, a URL's user information and the value of a secret-named parameter. The URL pattern
// starts at the scheme's last letter, which matches the same addresses in linear time.
const CREDENTIALS = [
  [/\bgh[pousr]_[A-Za-z0-9]+/g, '[redacted]'],
  [/\bgithub_pat_\w+/g, '[redacted]'],
  [/\bsk-ant-[\w-]+/g, '[redacted]'],
  [/\b(bearer\s+)\S+/gi, '$1[redacted]'],
  [/([a-z][0-9+.-]*:\/\/)[^\s/@]+@/gi, '$1[redacted]@'],
  [/(token|secret|password|key)=[^\s&]+/gi, '$1=[redacted]'],
];
export const redact = (text) => CREDENTIALS.reduce((redacted, [pattern, replacement]) => redacted.replace(pattern, replacement), text);

export const REPLY_MAX = 500;

// The marker by which the owner holds a card for their own answer, whatever the wait level.
export const SHOW_FIRST = 'show-me-first';

// Whether label `name` is that marker: its name, trimmed and lower-cased, is SHOW_FIRST.
const isShowFirst = (name) => name.trim().toLowerCase() === SHOW_FIRST;

// Whether any of a card's `labels` is that marker, or a throw naming the card where one is not text, so an unreadable
// label is never read as an absent marker.
export const showFirstAmong = (card, labels) => {
  if (!labels.every(isText)) throw new Error(`unreadable labels on card ${card}`);
  return labels.some(isShowFirst);
};

// The reasons finished work waits for the owner, in the order they are reported: the five a write-up holds, which
// waitReasons reads, then the three withHolds adds.
export const WAIT_REASONS = ['check', 'screenshot', 'beyond-card', 'sign-off', 'hard-to-undo', 'on-screen', 'settings', SHOW_FIRST];

// The line that follows them where fetched main's wait level is always.
export const EVERY_CARD_WAITS = 'every card waits for you: waitForOwner is always';

// The write-up's reasons a Herdr job still waits on: the ones the job itself must put right.
export const HERDR_HOLDS = ['check', 'screenshot'];

// `reasons`, held reasons in WAIT_REASONS order, with what the wait level, the settings verdict and the card add:
// on-screen where the level is on-screen and the work is on screen, settings where `settingsHeld` says a settings change
// past Tier 2 is unapproved (settingsOwed), SHOW_FIRST where the card carries that marker, then EVERY_CARD_WAITS where
// the level is always. With `herdr`, for a job a Herdr coordinator started, only the settings change and the card's
// marker hold for the owner: of `reasons` only HERDR_HOLDS are kept, and the wait level adds nothing.
export function withHolds(reasons, { level, onScreen, marked, settingsHeld = false, herdr = false }) {
  const held = new Set(herdr ? [...reasons].filter((reason) => HERDR_HOLDS.includes(reason)) : reasons);
  if (!herdr && level === 'on-screen' && onScreen) held.add('on-screen');
  if (settingsHeld) held.add('settings');
  if (marked) held.add(SHOW_FIRST);
  const ordered = WAIT_REASONS.filter((reason) => held.has(reason));
  return !herdr && level === 'always' ? [...ordered, EVERY_CARD_WAITS] : ordered;
}

// The review line's two forms, as the pull request template defines them: six fields, or nine with the add-on's three.
const COUNT = String.raw`(0|[1-9]\d*)`;
const REVIEW_LINE = new RegExp(`^Review: tier=(document|code|sign-off) rounds=${COUNT} raised=${COUNT} fixed=${COUNT} dismissed=${COUNT} deferred=${COUNT}`
  + `(?: greptile_rounds=${COUNT} greptile_raised=${COUNT} greptile_true=${COUNT})?$`);
// `owner-approved` is the job's own claim that the owner approved the stand-in, and `setting-approved` its claim that the
// governing policy pre-approves it; the reviewer verifies either, as it does an outage. The classifier admits
// `setting-approved` only on the native `completed=claude-code unavailable=codex` line, at the code tier, where its
// caller says that policy authorizes autoReviewFallback.
const FALLBACK_CAUSE = '(quota|login|service|owner-approved|setting-approved)';
const FALLBACK_LINE = new RegExp(String.raw`^Primary review fallback: completed=(?:codex unavailable=claude-code|(claude-code) unavailable=codex) cause=${FALLBACK_CAUSE} evidence=([\s\S]*)$`, 'u');
const ANTIGRAVITY_FALLBACK_LINE = new RegExp(String.raw`^Primary review fallback: completed=antigravity model=(\S+) unavailable=claude-code cause=${FALLBACK_CAUSE} evidence=([\s\S]*)$`, 'u');
const GREPTILE_OWNER_SKIP = 'Greptile review: skipped by owner';
const INVISIBLE_EVIDENCE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
// A plain opening character keeps hidden markup or formatting from standing in for an outage observation.
const PLAIN_EVIDENCE_START = /^\p{White_Space}*(?!\p{Default_Ignorable_Code_Point})[\p{L}\p{N}]/u;
const DETAILS_TAG = /<(\/)details[ \t\n\f\r]*>|<details(?:[ \t\n\f\r](?:[^"'<>]|"[^"]*"|'[^']*')*)?\/?>/gi;

// The indices of `lines` outside fenced code blocks; an unclosed fence runs to the end.
export const unfencedIndices = (lines) => {
  let fence;
  return lines.flatMap((line, at) => {
    if (fence === undefined) {
      fence = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
      return fence === undefined ? [at] : [];
    }
    const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)?.[1];
    if (close?.[0] === fence[0] && /** @type {string} */ (close).length >= fence.length) fence = undefined;
    return [];
  });
};

// The write-up with its fenced code blocks taken out, line by line.
const withoutFences = (text) => {
  const lines = text.split(/\r?\n/);
  return unfencedIndices(lines).map((at) => lines[at]).join('\n');
};

const hasUnclosedHtmlComment = (body) => body.replace(HTML_COMMENT, '').includes('<!--');

// Remove comments and fenced examples before assessing review declarations.
export const readable = (body) => withoutFences(body.replace(HTML_COMMENT, ''));

// The body with each HTML comment blanked to spaces of its length, line breaks kept, so its lines keep their places.
const maskedComments = (body) => body.replace(HTML_COMMENT, (comment) => comment.replace(/[^\r\n]/g, ' '));

// An unclosed comment can hide a receipt. Otherwise check each readable line, trimmed at its end.
export const hasPublishedReceipt = (body) => !hasUnclosedHtmlComment(body)
  && readable(body).split('\n').some((line) => parseReceipt(line.trimEnd()) !== null);

// An ATX heading's text, without its marker and closing sequence, and a setext heading's underline.
const ATX_HEADING = /^ {0,3}#{1,6}[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
const SETEXT_UNDERLINE = /^ {0,3}(?:=+|-+)[ \t]*$/;
const SECTION_START = /^## /m;
const sectionName = (section) => section.split(/\r?\n/, 1)[0].trim();

// The lines of the section headed `## <name>`, or undefined when the write-up has none; throws, naming the write-up as
// `source`, when it has more than one or heads one in any other form than `## <name>`, which the split would miss.
const sectionLines = (text, name, source) => {
  const all = text.split(/\r?\n/);
  const misheaded = all.some((line, at) => !(line.startsWith('## ') && line.slice(3).trim() === name)
    && (ATX_HEADING.exec(line)?.[1] === name
      || (/^ {0,3}\S/.test(line) && line.trim() === name && SETEXT_UNDERLINE.test(all[at + 1] ?? ''))));
  if (misheaded) throw new Error(`${source} has a ${name} heading that is not written as ## ${name}`);
  const sections = text.split(SECTION_START).slice(1).filter((section) => sectionName(section) === name);
  if (sections.length > 1) throw new Error(`${source} has more than one ${name} section`);
  return sections[0]?.split(/\r?\n/).slice(1);
};

// A details block interrupts prose and keeps its contents raw until a blank line.
const RAW_DETAILS_START = /(?:^|\n) {0,3}<\/?details(?=[ \t\n\v\f\r]|\/?>|$)/i;

function* activeDetailsTags(text) {
  const proseTokens = new RegExp(/\\[\\`<]|(`+)|/.source + DETAILS_TAG.source, 'gi');
  const backtickRuns = /`+/g;
  const emptyAtxHeading = /^ {0,3}#{1,6}$/;
  const thematicBreak = /^ {0,3}([*_-])(?:[ \t]*\1){2,}[ \t]*$/;
  for (const block of text.split(/\n(?:[ \t]*\n)+/)) {
    const rawStart = block.search(RAW_DETAILS_START);
    const prose = rawStart === -1 ? block : block.slice(0, rawStart);
    const lines = prose.split('\n');
    const proseParts = [];
    let start = 0;
    for (const [index, line] of lines.entries()) {
      if (ATX_HEADING.test(line) || emptyAtxHeading.test(line)
        || SETEXT_UNDERLINE.test(line) || thematicBreak.test(line)) {
        proseParts.push(lines.slice(start, index).join('\n'), line);
        start = index + 1;
      }
    }
    proseParts.push(lines.slice(start).join('\n'));
    for (const part of proseParts) {
      proseTokens.lastIndex = 0;
      let token;
      while ((token = proseTokens.exec(part))) {
        const [value, opener, closing] = token;
        if (value.startsWith('<')) yield closing;
        if (!opener) continue;
        // Inside a code span, a backslash does not escape the closing delimiter.
        backtickRuns.lastIndex = proseTokens.lastIndex;
        let closer;
        while ((closer = backtickRuns.exec(part))) {
          if (closer[0].length !== opener.length) continue;
          proseTokens.lastIndex = backtickRuns.lastIndex;
          break;
        }
      }
    }
    if (rawStart !== -1) {
      for (const [, closing] of block.slice(rawStart).matchAll(DETAILS_TAG)) yield closing;
    }
  }
}

// Evidence inside collapsed content cannot disclose a declaration or its reviewed head visibly.
/** @param {string} [line] */
const detailsBalancedBefore = (text, name, line) => {
  const sections = text.split(SECTION_START);
  const heading = sections.findIndex((section, index) => index > 0 && sectionName(section) === name);
  if (heading === -1) return false;
  const prefix = sections.slice(0, heading);
  if (line !== undefined) {
    const lines = sections[heading].split(/\r?\n/);
    const at = lines.indexOf(line, 1);
    if (at === -1) return false;
    prefix.push(lines.slice(0, at).join('\n'));
  }
  let depth = 0;
  for (const closing of activeDetailsTags(prefix.join('## '))) {
    depth += closing ? -1 : 1;
    if (depth < 0) return false;
  }
  return depth === 0;
};

/** @typedef {{ model: string } | null} ClaudeReviewFallback */

// The cause and evidence of a fallback declaration, whether Antigravity completed it and whether it is Claude Code's
// stand-in for Codex. An Antigravity line counts only where its model is admitted and matches the authorized fallback.
/** @param {ClaudeReviewFallback} [claudeReviewFallback] */
const fallbackEvidence = (line, claudeReviewFallback) => {
  const native = FALLBACK_LINE.exec(line);
  if (native) return { cause: native[2], evidence: native[3], antigravity: false, claudeForCodex: native[1] !== undefined };
  const [, model, cause, evidence] = ANTIGRAVITY_FALLBACK_LINE.exec(line) ?? [];
  return CLAUDE_FALLBACK_MODELS.includes(model) && model === claudeReviewFallback?.model
    ? { cause, evidence, antigravity: true, claudeForCodex: false } : undefined;
};

// The Review section's single review line and its fields, which are null where it has none, several or a malformed one.
const reviewFields = (lines) => {
  const reviewLines = lines.filter((line) => line.startsWith('Review: '));
  return { reviewLine: reviewLines[0], fields: reviewLines.length === 1 ? REVIEW_LINE.exec(reviewLines[0].trimEnd()) : null };
};

// The deferred count of the readable write-up's review line, 0n where the line cannot be read.
const deferredFindings = (text, source) => BigInt(reviewFields(sectionLines(text, 'Review', source) ?? []).fields?.[6] ?? 0);

// The deferred count of the write-up's review line, or null where the line cannot be read or its raised count is not
// its fixed, dismissed and deferred counts together.
export const balancedDeferred = (body, source) => {
  const { fields } = reviewFields(sectionLines(readable(body), 'Review', source) ?? []);
  if (!fields) return null;
  const [raised, fixed, dismissed, deferred] = fields.slice(3, 7).map(BigInt);
  return raised === fixed + dismissed + deferred ? deferred : null;
};

// Both actors share this context. Only an owner's approval of deferred findings can carry to another head.
export const DEFERRAL_CONTEXT = 'fabraik/owner-deferral';
const DEFERRAL_DESCRIPTION = /^(?:Owner approved (?:(1) deferred finding|([2-9]|[1-9]\d+) deferred findings)|Chief approved (?:(1) (tracked|structured) deferral|([2-9]|[1-9]\d+) (tracked|structured) deferrals)|(?:Owner|Chief) accepted disclosed testing gaps) at review ([0-9a-f]{64})$/;
const STATUS_STATES = ['error', 'failure', 'pending', 'success'];
const isStatus = (status) => isObject(status) && isText(status.context) && STATUS_STATES.includes(status.state);
const ofContext = (statuses, context) => statuses.filter((status) => status.context.toLowerCase() === context);

const DISCLOSED_LINE = /^(Failed|Untested):[ \t]*(.*?)[ \t]*$/;
// The label and value of each line among `lines` that discloses a Failed or Untested result: `none`, with an optional
// final full stop, discloses nothing, nor does the `Untested: run-before-merge` sentinel; a blank value does.
const disclosures = (lines) => lines.flatMap((line, at) => {
  const [, label, value] = DISCLOSED_LINE.exec(line) ?? [];
  return label === undefined || isNone(value) || (label === 'Untested' && value === 'run-before-merge')
    ? [] : [{ at, label, value }];
});

// The write-up's raw Failed and Untested lines that disclose a result, in body order, read outside fenced blocks with
// HTML comments masked so the lines keep their places. It throws, naming the write-up as `source`, where a comment
// changes such a line or the comment-free reading the assessor uses would give other lines, or where that reading
// finds a line after a line break other than a line feed, since an approval binds to the lines shown in the question.
// A write-up with no Failed or Untested line discloses nothing.
export const disclosedLines = (body, source) => {
  const raw = body.split(/\r?\n/);
  const masked = maskedComments(body).split(/\r?\n/);
  const kept = unfencedIndices(masked);
  const selected = disclosures(kept.map((at) => masked[at]));
  const differs = (read) => read.length !== selected.length
    || read.some(({ label, value }, at) => label !== selected[at].label || value !== selected[at].value);
  const text = readable(body);
  if (selected.some(({ at }) => masked[kept[at]] !== raw[kept[at]]) || differs(disclosures(text.split('\n')))) {
    throw new Error(`${source} has a Failed or Untested line an HTML comment changes, which an approval cannot cover`);
  }
  if (differs(disclosures(text.split(/[\n\r\u2028\u2029]/)))) {
    throw new Error(`${source} has a Failed or Untested line after a line break other than a line feed, which an approval cannot cover`);
  }
  return selected.map(({ at }) => raw[kept[at]]);
};

// The lowercase hex SHA-256 of the write-up's disclosed Failed and Untested lines and then its lines from its one `## Review`
// line through its last non-empty line, each followed by a line feed, line endings read as line feeds, so empty lines
// ending the write-up change nothing while any change to a disclosed line, a finding, disposition, count, blank line or
// later text changes it; a write-up disclosing nothing hashes its Review suffix alone. The template keeps Review last and
// the Decision card in Evidence. It throws unless that line is the Review heading the readers use, where a line above it
// holds `]:`, since a link or footnote defined there would change what Review shows, and where an HTML comment changes a
// disclosed line.
export const reviewFingerprint = (body, source) => {
  const lines = body.split(/\r?\n/);
  const start = lines.indexOf('## Review');
  if (start === -1 || lines.lastIndexOf('## Review') !== start
    || sectionLines(readable(body), 'Review', source) === undefined
    || sectionLines(readable(lines.with(start, '').join('\n')), 'Review', source) !== undefined) {
    throw new Error(`${source} needs exactly one ## Review line, the heading its Review section is read from`);
  }
  if (lines.slice(0, start).some((line) => line.includes(']:'))) {
    throw new Error(`${source} holds \`]:\` above its ## Review line, as a link or footnote definition does, which an approval cannot cover`);
  }
  let end = lines.length;
  while (lines[end - 1] === '') end -= 1;
  return createHash('sha256').update(`${[...disclosedLines(body, source), ...lines.slice(start, end)].join('\n')}\n`).digest('hex');
};

// An approval that no later read makes usable: a trusted reply's successful entry is malformed, or, for a merged pull
// request, an entry was not recorded before the merge, a head's status history is longer than one read or an earlier head
// that could have held one cannot be read. It approves nothing and refuses nothing.
class UnusableApproval extends Error {}

// `text`'s time in milliseconds, or NaN unless it is exactly a whole UTC second, as GitHub writes one, on a real date.
const utcSecond = (text) => {
  const time = isText(text) && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(text) ? Date.parse(text) : NaN;
  return Number.isFinite(time) && new Date(time).toISOString() === text.replace('Z', '.000Z') ? time : NaN;
};

// The fields `description` matches in the approval for context `context` at `head`, with the status's
// `target_url` (null where it has none), as { fields, url }, or null where no status has that context or its latest state
// is not success. It throws a one-line reason for a reply it cannot trust, a URL that is neither absent nor text or a
// description that does not match, so an unreadable approval never reads as given or as absent. The throw for a
// malformed description or URL is an UnusableApproval.
function readApproval(head, context, description, { exec, repository }, replaceChief = false) {
  const unreadable = `the commit status of ${head} is unreadable`;
  let reply;
  try {
    reply = JSON.parse(decodeReviewText(exec(['api', `repos/${repository.nameWithOwner}/commits/${head}/status?per_page=100`]), 'the commit status'));
  } catch {
    throw new Error(unreadable);
  }
  const statuses = reply?.statuses;
  if (reply?.sha !== head || !Number.isInteger(reply.total_count) || reply.total_count < 0 || reply.total_count > 100
    || !Array.isArray(statuses) || statuses.length !== reply.total_count || !statuses.every(isStatus)) {
    throw new Error(unreadable);
  }
  const entries = ofContext(statuses, context);
  if (entries.length > 1) throw new Error(`the commit status of ${head} holds more than one ${context} entry`);
  const [entry] = entries;
  // Only a fresh owner decision can replace malformed Chief evidence. An unreadable reply still stops the write.
  if (replaceChief && typeof entry?.description === 'string' && entry.description.startsWith('Chief ')
      && (!description.test(entry.description) || !isText(entry.target_url) || !PULL_URL.test(entry.target_url))) return null;
  return statusApproval(entry, { head, context, description });
}

// What one status entry of `context` at `head` records, or undefined for no entry, as readApproval answers it.
function statusApproval(entry, { head, context, description }) {
  if (entry?.state !== 'success') return null;
  const fields = isText(entry.description) ? description.exec(entry.description) : null;
  if (!fields) throw new UnusableApproval(`the ${context} status of ${head} has a malformed description`);
  const url = entry.target_url ?? null;
  if (url !== null && !isText(url)) throw new UnusableApproval(`the ${context} status of ${head} has a malformed URL`);
  return { fields, url };
}

// Only an older owner approval of a count can omit the pull request URL. Testing gaps have count 0n.
// A Chief approval of a count also names the kind of deferral record it covers.
/** @returns {{ actor: string, chiefKind?: 'tracked' | 'structured', count: bigint, fingerprint: string, pull: string | null } | null} */
export function readDeferralApproval(head, runners, replaceChief = false) {
  return deferralOf(head, readApproval(head, DEFERRAL_CONTEXT, DEFERRAL_DESCRIPTION, runners, replaceChief));
}

/** @returns {ReturnType<typeof readDeferralApproval>} */
function deferralOf(head, approval) {
  if (!approval) return null;
  const [description, one, many, chiefOne, singularKind, chiefMany, pluralKind, fingerprint] = approval.fields;
  const chiefKind = singularKind ?? pluralKind;
  const actor = description.startsWith('Chief ') ? 'Chief' : 'Owner';
  const count = BigInt(one ?? many ?? chiefOne ?? chiefMany ?? 0);
  if ((count === 0n || actor === 'Chief') && approval.url === null) {
    const kind = count === 0n ? 'testing gaps' : `${chiefKind} deferrals`;
    throw new UnusableApproval(`the ${DEFERRAL_CONTEXT} status of ${head} is malformed: its approval of ${kind} names no pull request`);
  }
  return { actor, count, fingerprint, pull: approval.url, ...(chiefKind && { chiefKind }) };
}

// A pull request's URL, as the approval records it.
export const PULL_URL = /^https:\/\/[^/\s]+\/[^/\s]+\/[^/\s]+\/pull\/[1-9]\d*$/;
// readDeferralApproval's approval, where a URL that is not a pull request's is malformed too. The commands that ask for
// and write an approval read such a URL as naming another pull request, so that a new approval can replace it.
function readNamedApproval(head, runners) {
  return namedApproval(head, readDeferralApproval(head, runners));
}

/** @param {ReturnType<typeof readDeferralApproval>} approval */
function namedApproval(head, approval) {
  if (approval !== null && approval.pull !== null && !PULL_URL.test(approval.pull)) {
    throw new UnusableApproval(`the ${DEFERRAL_CONTEXT} status of ${head} has a malformed URL`);
  }
  return approval;
}
const CHECK_STATES = ['EXPECTED', 'ERROR', 'FAILURE', 'PENDING', 'SUCCESS'];
// The force pushes both queries below read, each with the deferral approval's state and URL of the head it replaced.
const FORCE_PUSH_NODES = `nodes { ... on HeadRefForcePushedEvent { beforeCommit { oid status { context(name: "${DEFERRAL_CONTEXT}") { state targetUrl } } } } }`;
// The open pull requests of one branch and each one's newest 100 force pushes, oldest first, with the deferral approval's
// state and URL of the head each replaced.
const DEFERRAL_CARRY_QUERY = `query($owner: String!, $name: String!, $branch: String!) {
  repository(owner: $owner, name: $name) {
    id
    pullRequests(states: OPEN, headRefName: $branch, first: 100) {
      nodes {
        number url baseRefName headRefOid isCrossRepository
        timelineItems(last: 100, itemTypes: [HEAD_REF_FORCE_PUSHED_EVENT]) {
          ${FORCE_PUSH_NODES}
        }
      }
    }
  }
}`;
// The newest 100 force pushes of one pull request, merged or not, as DEFERRAL_CARRY_QUERY reads them, and whether GitHub
// holds earlier ones.
const MERGED_PUSHES_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    id
    pullRequest(number: $number) {
      timelineItems(last: 100, itemTypes: [HEAD_REF_FORCE_PUSHED_EVENT]) {
        pageInfo { hasPreviousPage }
        ${FORCE_PUSH_NODES}
      }
    }
  }
}`;

// Whether `event` is a force push naming its earlier head: null, or a commit.
const namesEarlierHead = (event) => isObject(event) && event.beforeCommit !== undefined
  && (event.beforeCommit === null || (isText(event.beforeCommit.oid) && COMMIT.test(event.beforeCommit.oid)));

// Whether `event` is a force push as DEFERRAL_CARRY_QUERY reads it: its earlier head null, or a commit with no status, no
// deferral status or one in a known state whose URL is null or a pull request's.
const isForcePush = (event) => {
  if (!namesEarlierHead(event)) return false;
  if (event.beforeCommit === null) return true;
  const { status } = event.beforeCommit;
  const context = status?.context;
  return status === null || context === null || (isObject(context) && CHECK_STATES.includes(context.state)
    && (context.targetUrl === null || (isText(context.targetUrl) && PULL_URL.test(context.targetUrl))));
};

// The merge bases of `commit` and fetched main, none where they share no history.
function mergeBases(git, commit) {
  try {
    return git(['--no-replace-objects', 'merge-base', '--all', 'refs/remotes/origin/main', commit]).split('\n').filter(Boolean);
  } catch (error) {
    if (/** @type {{ status?: number | null }} */ (error).status === 1) return [];
    throw error;
  }
}

// `commit`'s raw change against `base`: git's reversible quoted paths, modes and blobs, submodules and binary files included.
const rawChange = (git, base, commit) => git(['--no-replace-objects', '-c', 'core.quotePath=true', 'diff-tree', '-r', '--raw', '--no-abbrev',
  '--no-renames', '--ignore-submodules=none', base, commit]);

// The approval of deferred findings the one open pull request of card `card` holds for its head `head`, given `atHead`,
// the usable approval at `head` naming a pull request, or null where `head` has no usable one. The pull request is read once from
// GitHub, with the earlier heads of its force pushes and their approval; `atHead` counts where it names this pull request,
// and with none the newest earlier approval must be an owner's deferral naming it, with git showing the identical change
// at both heads, each against its one merge base with fetched main; an approval of testing gaps never carries from an
// earlier head. `number` is the pinned pull request's, undefined where the caller has none. It throws one line for a reply
// it cannot trust, a pull request that is not exactly one on main at `head` with that number, or an approved commit that is
// not local.
/** @param {string} head @param {number | string} card @param {number | string | undefined} number @param {ReturnType<typeof readDeferralApproval>} atHead @param {{ git: (args: string[]) => string, exec: (args: string[]) => string, repository: { id: string, nameWithOwner: string } }} runners @returns {ProposedApproval | null} */
function pullApproval(head, card, number, atHead, { git, exec, repository }) {
  const unreadable = `the open pull requests of job/${card} are unreadable`;
  const [owner, name] = repository.nameWithOwner.split('/');
  let reply;
  try {
    reply = JSON.parse(decodeReviewText(exec(['api', 'graphql', '-f', `query=${DEFERRAL_CARRY_QUERY}`, '-f', `owner=${owner}`, '-f', `name=${name}`,
      '-f', `branch=job/${card}`]), 'the pull request read'));
  } catch {
    throw new Error(unreadable);
  }
  const answered = reply?.data?.repository;
  const nodes = answered?.pullRequests?.nodes;
  if (reply?.errors !== undefined || answered?.id !== repository.id || !Array.isArray(nodes)
    || !nodes.every((node) => isObject(node) && typeof node.isCrossRepository === 'boolean')) throw new Error(unreadable);
  const own = nodes.filter((node) => !node.isCrossRepository);
  if (own.length !== 1) throw new Error(`job/${card} needs exactly one open pull request from this repository, and has ${own.length}`);
  const [pull] = own;
  const events = pull.timelineItems?.nodes;
  if (!Number.isInteger(pull.number) || !isText(pull.url) || !PULL_URL.test(pull.url) || !isText(pull.baseRefName) || !isText(pull.headRefOid) || !Array.isArray(events)
    || !events.every(isForcePush)) {
    throw new Error(unreadable);
  }
  if (pull.baseRefName !== 'main') throw new Error(`pull request #${pull.number} is on ${pull.baseRefName}, not main`);
  if (pull.headRefOid !== head) throw new Error(`pull request #${pull.number} head ${pull.headRefOid} does not match the checked HEAD ${head}: push it first`);
  if (number !== undefined && String(pull.number) !== String(number)) throw new Error(`pull request #${pull.number} is not the pinned pull request #${number}`);
  if (atHead) return atHead.pull === pull.url ? atHead : null;
  const earlier = events.map((event) => event.beforeCommit).findLast((before) => before !== null && before.oid !== head && before.status?.context?.state === 'SUCCESS');
  if (earlier === undefined || earlier.status.context.targetUrl !== pull.url) return null;
  const approved = readDeferralApproval(earlier.oid, { exec, repository });
  if (!approved || approved.actor === 'Chief' || approved.count === 0n || approved.pull !== pull.url) return null;
  let approvedBases;
  try {
    approvedBases = mergeBases(git, earlier.oid);
  } catch (error) {
    const cause = /** @type {Error} */ (error).message.replace(/\s+/g, ' ').trim();
    throw new Error(`the approved commit ${earlier.oid} cannot be compared with main: ${cause}; where it is missing, run git fetch origin ${earlier.oid}`);
  }
  const headBases = mergeBases(git, head);
  if (approvedBases.length !== 1 || headBases.length !== 1
    || rawChange(git, approvedBases[0], earlier.oid) !== rawChange(git, headBases[0], head)) return null;
  return approved;
}

// The approval of deferred findings or testing gaps for the head `head` of card `card`, or null. An
// older approval at `head` that names no pull request counts, as it always did; every other answer is pullApproval's. A
// malformed status at `head` does not end the read: a carried approval is returned with that error as `malformed`, which
// deferralCovered throws for a write-up it does not cover, and where none carries the error is thrown, with the cause
// added where the carry itself cannot be read.
/** @param {string} head @param {number | string} card @param {number | string | undefined} number @param {Parameters<typeof pullApproval>[4]} runners @returns {ProposedApproval | null} */
function deferralApprovalFor(head, card, number, runners) {
  let atHead;
  try {
    atHead = readNamedApproval(head, runners);
  } catch (error) {
    if (!(error instanceof UnusableApproval)) throw error;
    let carried;
    try {
      carried = pullApproval(head, card, number, null, runners);
    } catch (unread) {
      throw new Error(`${error.message}; no earlier approval could be read: ${/** @type {Error} */ (unread).message}`);
    }
    if (carried === null) throw error;
    return { ...carried, malformed: error };
  }
  if (atHead?.pull === null) return atHead;
  return pullApproval(head, card, number, atHead, runners);
}

// The owner's approval of a settings change past Tier 2: a commit status of this context on the approved head, naming
// the settings policy it approves.
export const SETTINGS_CONTEXT = 'fabraik/owner-settings';
const SETTINGS_DESCRIPTION = /^Owner approved settings change at policy ([0-9a-f]{64})$/;

// The settings policy the owner's approval at `head` names, or null, as readApproval reads it, on the host of
// `repository` where it names one, as origin's does; the queue's configured repository names none.
/** @param {string} head @param {{ exec: (args: string[]) => string, repository: { nameWithOwner: string, host?: string } }} runners @returns {string | null} */
export function readSettingsApproval(head, { exec, repository }) {
  const { host } = repository;
  const onHost = host === undefined ? exec : (args) => exec([...args, '--hostname', host]);
  return readApproval(head, SETTINGS_CONTEXT, SETTINGS_DESCRIPTION, { exec: onHost, repository })?.fields[1] ?? null;
}

// The classifier fetched main judges a settings change by, in every read that decides a merge or records an approval. A
// pull request's own copy is never read.
export const CLASSIFIER_PATH = 'scripts/lib/runtimes.mjs';
const REGULAR_MODES = ['100644', '100755'];
// One line for every failure, since a git or classifier error can quote the settings bytes it read.
const SETTINGS_VERDICT_UNAVAILABLE = 'the settings change cannot be judged: fetch origin, then verify .agents/factory-settings.json and scripts/lib/runtimes.mjs on fetched main and at the head';
// Imports fetched main's classifier, read from stdin with the two settings texts, as one data: module, and prints the
// tiers it gives as JSON, or "refused" where it refuses the change. It exits 3 where main exports no settingsChangeTiers.
const CLASSIFIER_LOADER = `let input = '';
for await (const chunk of process.stdin) input += chunk;
const { source, before, after } = JSON.parse(input);
const { settingsChangeTiers } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
if (typeof settingsChangeTiers !== 'function') process.exit(3);
let tiers;
try {
  tiers = settingsChangeTiers(before, after);
} catch {
  tiers = 'refused';
}
process.stdout.write(JSON.stringify(tiers));`;

// The `{ mode, oid }` of each of `paths` present in the tree of `commit`, read past local replacement objects.
function treeEntries(git, commit, paths) {
  const entries = new Map();
  const listed = git(['--no-replace-objects', 'ls-tree', '--full-tree', '--format=%(objectmode) %(objectname) %(path)', '--end-of-options', commit, '--', ...paths]);
  for (const line of listed.split('\n').filter(Boolean)) {
    const [, mode, oid, path] = /^(\d{6}) (\S+) (.+)$/.exec(line) ?? [];
    if (!paths.includes(path) || !COMMIT.test(oid) || entries.has(path)) throw new Error('unreadable tree entry');
    entries.set(path, { mode, oid });
  }
  return entries;
}

// What `judge` gives for the two settings texts, or 'refused' where it throws, as CLASSIFIER_LOADER prints it.
function judgedHere(judge, { before, after }) {
  try {
    return judge(before, after);
  } catch {
    return 'refused';
  }
}

// The raw change of `head`'s settings file against fetched main's, or against commit `baseline`'s where it is given:
// `none` for the same blob in regular files, both absent included; `held` for an entry that is not a regular file, or a
// change that main's classifier, or `judge` in its place where given, judges past Tier 2 or refuses; otherwise `clear`.
// A change also gives main's settings blob id (`none` where absent) and classifier blob id, the context its policy
// binds. Every failure throws SETTINGS_VERDICT_UNAVAILABLE.
/** @typedef {(before: string | undefined, after: string | undefined) => { tier: number }[]} SettingsJudge */
/** @param {(args: string[]) => string} git @param {string} head @param {string} [baseline] @param {SettingsJudge} [judge] @returns {{ change: 'none' } | { change: 'clear' | 'held', settings: string, classifier: string }} */
function judgeSettingsChange(git, head, baseline, judge) {
  try {
    const main = baseline ?? git(['--no-replace-objects', 'rev-parse', '--verify', '--quiet', 'refs/remotes/origin/main^{commit}']).trim();
    if (!COMMIT.test(main)) throw new Error('invalid fetched-main object');
    const atMain = treeEntries(git, main, [SETTINGS_PATH, CLASSIFIER_PATH]);
    const before = atMain.get(SETTINGS_PATH);
    const after = treeEntries(git, head, [SETTINGS_PATH]).get(SETTINGS_PATH);
    const nonregular = [before, after].some((entry) => entry !== undefined && !REGULAR_MODES.includes(entry.mode));
    if (!nonregular && before?.oid === after?.oid) return { change: 'none' };
    const classifier = atMain.get(CLASSIFIER_PATH);
    if (classifier === undefined || !REGULAR_MODES.includes(classifier.mode)) throw new Error('no regular classifier on fetched main');
    const context = { settings: before?.oid ?? 'none', classifier: classifier.oid };
    if (nonregular) return { change: 'held', ...context };
    const text = (entry) => entry && git(['--no-replace-objects', 'cat-file', 'blob', entry.oid]);
    const texts = { source: text(classifier), before: text(before), after: text(after) };
    const tiers = judge ? judgedHere(judge, texts) : JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', CLASSIFIER_LOADER],
      { input: JSON.stringify(texts), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: SETTINGS_READ_TIMEOUT_MS, maxBuffer: MAX_OUTPUT_BYTES }));
    if (tiers === 'refused') return { change: 'held', ...context };
    if (!Array.isArray(tiers) || !tiers.every((entry) => isObject(entry) && Number.isInteger(entry.tier))) throw new Error('invalid tiers');
    return { change: tiers.some((entry) => entry.tier >= 3) ? 'held' : 'clear', ...context };
  } catch {
    throw new Error(SETTINGS_VERDICT_UNAVAILABLE);
  }
}

// The lowercase hex SHA-256 of the repository's name, lower-cased, fetched main's settings blob id and its classifier
// blob id, one per line: everything beside the head that decides a settings change and its classification.
const settingsPolicy = (repository, { settings, classifier }) =>
  createHash('sha256').update(`${repository.nameWithOwner.toLowerCase()}\n${settings}\n${classifier}`).digest('hex');

// The settings verdict of `head` in `repository`: its raw change, as judgeSettingsChange gives it against fetched main
// or `baseline`, and the policy an owner's approval of it must name, null where nothing changed. The Chief writer and a Home's settings
// and prepare-approval reads use a trusted local `judge` to avoid executing project code. The policy still names main's
// classifier. The merge guard and the settings approval writer use main's classifier: where
// the Home's release and the project's judge a change differently, the merge path still decides by main's copy, so the
// difference can delay a merge and never let one through.
/** @param {{ git: (args: string[]) => string, head: string, repository: { nameWithOwner: string }, baseline?: string, judge?: SettingsJudge }} input */
export function settingsVerdict({ git, head, repository, baseline, judge }) {
  const judged = judgeSettingsChange(git, head, baseline, judge);
  return { change: judged.change, policy: judged.change === 'none' ? null : settingsPolicy(repository, judged) };
}

// Whether `head`'s settings change holds for the owner: `none` or `clear` as its raw change is, `owed` where it is held
// and no approval at `head` names its policy, `approved` where one does. `repository` gives the pull request's
// repository and is called only for a held change.
/** @typedef {{ git: (args: string[]) => string, exec: (args: string[]) => string, repository: () => { nameWithOwner: string, host?: string } }} SettingsRunners */
/** @param {string} head @param {SettingsRunners} runners @returns {'none' | 'clear' | 'owed' | 'approved'} */
function settingsCoverage(head, { git, exec, repository }) {
  const judged = judgeSettingsChange(git, head);
  if (judged.change !== 'held') return judged.change;
  const origin = repository();
  return readSettingsApproval(head, { exec, repository: origin }) === settingsPolicy(origin, judged) ? 'approved' : 'owed';
}

/** @param {string} head @param {SettingsRunners} runners */
export const settingsOwed = (head, runners) => settingsCoverage(head, runners) === 'owed';

// One line for a pull request gh selects outside origin's repository, quoting nothing from gh's reply.
const OTHER_REPOSITORY_PULL = "gh pr ready and gh pr merge are judged against origin's fetched main, which gives the settings policy, and gh selects a pull request of another repository here: run gh repo set-default with origin's repository, then retry";

// The guard's settings refusal for `gh pr ready` (kind `ready`, never `--undo`) or `gh pr merge` (kind `merge`) of the
// pull request `selector` names, the current branch's where it is undefined, judged at the head GitHub reports for it
// with `git` and `exec` run where the command runs: a pull request gh selects outside origin's repository, its host,
// owner and name, whose fetched main gives the policy, is refused, a held change the owner's approval at that head does
// not cover is refused, and any merge is refused unless `pin`, its --match-head-commit, is that head, since gh can arm
// an auto-merge without --auto where a merge queue is required, so the merge, or the auto-merge when it is armed, is
// checked against the head judged now (AGENTS.md owner gate 2). '' admits. A read that fails refuses, so a hold it
// cannot judge never reads as clear.
/** @param {{ kind: 'ready' | 'merge', selector?: string, pin?: string, git: (args: string[]) => string, exec: (args: string[]) => string }} input */
export function pullSettingsRefusal({ kind, selector, pin, git, exec }) {
  const action = kind === 'ready' ? 'gh pr ready marks' : 'gh pr merge merges';
  let pull;
  try {
    pull = JSON.parse(exec(['pr', 'view', ...(selector === undefined ? [] : [selector]), '--json', 'number,headRefOid,url']));
  } catch {
    pull = undefined;
  }
  const head = pull?.headRefOid;
  const [, host, selected] = (isText(pull?.url) ? /^https:\/\/([^/]+)\/([^/]+\/[^/]+)\/pull\/[1-9]\d*$/.exec(pull.url) : null) ?? [];
  if (!Number.isInteger(pull?.number) || !isText(head) || !COMMIT.test(head) || selected === undefined) {
    return `${action} nothing whose pull request it cannot read: name an open pull request of this repository`;
  }
  let origin;
  try {
    origin = originRepository({ git, exec });
  } catch (error) {
    return `${action} nothing: ${/** @type {Error} */ (error).message}`;
  }
  if (host.toLowerCase() !== origin.host || selected.toLowerCase() !== origin.nameWithOwner.toLowerCase()) return OTHER_REPOSITORY_PULL;
  try {
    git(['--no-replace-objects', 'cat-file', '-e', `${head}^{commit}`]);
  } catch {
    return `${action} nothing before the head ${head} of pull request #${pull.number} is local, since its settings file is judged there: fetch it`;
  }
  let coverage;
  try {
    coverage = settingsCoverage(head, { git, exec, repository: () => origin });
  } catch (error) {
    return `${action} nothing: ${/** @type {Error} */ (error).message}`;
  }
  if (coverage === 'owed') {
    return `${action} nothing while pull request #${pull.number} holds a settings change past Tier 2 that the owner's approval at its head ${head} does not cover (AGENTS.md owner gate 2)`;
  }
  if (kind === 'merge' && pin !== head) {
    return `gh pr merge, or the auto-merge it can arm, merges whatever head the pull request has when it lands, so it runs only pinned to the head judged now: add --match-head-commit ${head}`;
  }
  return '';
}

/**
 * Writes the owner's approval of the settings change past Tier 2 that pull request `pull` carries: the commit status
 * SETTINGS_CONTEXT on `head`, its description naming `base`, the settings policy the owner was shown. The repository is
 * origin's, as originRepository reads it, and every gh call names it and its host, so gh never acts on a repository it
 * picks by default or on another GitHub host's repository of the same name. It writes only where the pull request is open there, from the same repository, based on main and at `head`,
 * the head is local, its settings change is held and `base` is the policy fetched main gives it now. Prints
 * `pull request #<n>: settings change approved at <head>`, or `already approved` where the latest status at `head`
 * already names that policy and it wrote nothing. Throws, writing nothing, for any other pull request, head or policy,
 * an unreadable reply, or a failed write. Where `url` is given, the pull request must also be the one at that URL.
 * @param {{ pull: number, head: string, base: string, url?: string, git: (args: string[]) => string, exec: (args: string[]) => string, print: (line: string) => void }} request
 */
export function approveSettings({ pull, head, base, url, git, exec, print }) {
  const repository = originRepository({ git, exec });
  const { nameWithOwner, host } = repository;
  if (host === undefined) throw new Error(`origin names no GitHub host for ${nameWithOwner}`);
  const label = `pull request #${pull}`;
  let view;
  try {
    view = JSON.parse(exec(['pr', 'view', String(pull), '--repo', `${host}/${nameWithOwner}`, '--json', 'number,url,state,isCrossRepository,baseRefName,headRefOid']));
  } catch (error) {
    throw new Error(`${label} cannot be read: ${/** @type {Error} */ (error).message}`);
  }
  if (view?.number !== pull || view.state !== 'OPEN') throw new Error(`${label} is not open in ${nameWithOwner}`);
  if (url !== undefined && view.url !== url) throw new Error(`${label} is ${view.url}, not ${url}`);
  if (view.isCrossRepository !== false) throw new Error(`${label} is not from ${nameWithOwner}`);
  if (view.baseRefName !== 'main') throw new Error(`${label} is not based on main`);
  if (view.headRefOid !== head) throw new Error(`${label} is at ${view.headRefOid}, not ${head}: ask the owner about its current head`);
  try {
    git(['--no-replace-objects', 'cat-file', '-e', `${head}^{commit}`]);
  } catch {
    throw new Error(`the head ${head} of ${label} is not local: fetch it`);
  }
  const verdict = settingsVerdict({ git, head, repository });
  if (verdict.change !== 'held') throw new Error(`${label} holds no settings change past Tier 2 at ${head}`);
  if (verdict.policy !== base) throw new Error(`the settings policy is now ${verdict.policy}, not ${base}: ask the owner about the current policy`);
  if (readSettingsApproval(head, { exec, repository }) === base) {
    print(`${label}: settings change already approved at ${head}`);
    return;
  }
  try {
    exec(['api', `repos/${nameWithOwner}/statuses/${head}`, '--hostname', host, '-f', 'state=success', '-f', `context=${SETTINGS_CONTEXT}`, '-f', `description=Owner approved settings change at policy ${base}`]);
  } catch (error) {
    throw new Error(`${label}: the settings approval was not written: ${/** @type {Error} */ (error).message}`);
  }
  print(`${label}: settings change approved at ${head}`);
}

// Whether `approval` covers the write-up: an approval of a count names its deferred count, and an approval of testing
// gaps, count 0n, a write-up testingGapsEligible admits; either names its review fingerprint. An approval of a count never
// covers a body deferring none or with an unreadable review line, since it counts at least one. An approval carried past a
// malformed status, `malformed`, throws that error for a write-up it does not cover.
/** @param {ProposedApproval | null} approval */
export function deferralCovered(body, source, approval) {
  if (approval === null) return false;
  const counted = approval.count === 0n ? testingGapsEligible(body, source) : approval.count === deferredFindings(readable(body), source);
  const covered = counted && (approval.actor !== 'Chief' || (approval.count === 0n
    ? onlyUntested(body, source) : approval.chiefKind === chiefDeferralKind(approval.count, trackedFollowUps(body, source))))
    && approval.fingerprint === reviewFingerprint(body, source);
  if (!covered && approval.malformed !== undefined) throw approval.malformed;
  return covered;
}

// Chief never accepts a Failed result, even one that passed on rerun.
export const onlyUntested = (body, source) => disclosedLines(body, source).every((line) => line.startsWith('Untested:'));

// The approval that would cover the write-up's own review, or null where its fingerprint cannot be taken, so none can.
/** @returns {ProposedApproval | null} */
export function ownReviewApproval(body, source) {
  try {
    return { count: deferredFindings(readable(body), source), fingerprint: reviewFingerprint(body, source) };
  } catch {
    return null;
  }
}

// The force pushes MERGED_PUSHES_QUERY reads for pull request `number`, as { nodes, pageInfo }.
function mergedForcePushes(number, { exec, repository }) {
  const [owner, name] = repository.nameWithOwner.split('/');
  try {
    const reply = JSON.parse(decodeReviewText(exec(['api', 'graphql', '-f', `query=${MERGED_PUSHES_QUERY}`, '-f', `owner=${owner}`, '-f', `name=${name}`,
      '-F', `number=${number}`]), 'the force-push read'));
    const { nodes, pageInfo } = reply.data.repository.pullRequest.timelineItems;
    if (reply.errors === undefined && reply.data.repository.id === repository.id && nodes.every(namesEarlierHead)
      && typeof pageInfo.hasPreviousPage === 'boolean') return { nodes, pageInfo };
  } catch {
    // Unreadable, as a reply of another shape is.
  }
  throw new Error(`the force pushes of pull request #${number} are unreadable`);
}

// Whether `covers` accepts any deferral approval in the whole status history of `head`, the one read the report makes of
// a head, since a later status may have replaced the one that stood at the merge. An entry, in any state, not recorded
// strictly before `mergedAt` throws, since the report does not judge a status it cannot place before the merge; where
// either time is unreadable a later read may settle it. `shown` says some force push shows a deferral status there, so
// a history holding none conflicts with them.
function historyCovers(head, covers, shown, { exec, repository, mergedAt }) {
  const unreadable = `the status history of ${head} is unreadable`;
  let history;
  try {
    history = JSON.parse(decodeReviewText(exec(['api', `repos/${repository.nameWithOwner}/commits/${head}/statuses?per_page=100`]), 'the status history'));
  } catch {
    throw new Error(unreadable);
  }
  if (!Array.isArray(history) || !history.every(isStatus)) throw new Error(unreadable);
  const entries = ofContext(history, DEFERRAL_CONTEXT);
  const judged = { head, context: DEFERRAL_CONTEXT, description: DEFERRAL_DESCRIPTION };
  const covered = entries.some((entry) => {
    const recorded = utcSecond(entry.created_at);
    if (!(recorded < mergedAt)) {
      throw new (recorded >= mergedAt ? UnusableApproval : Error)(`the ${DEFERRAL_CONTEXT} status of ${head} is not shown to be recorded before the merge`);
    }
    return covers(namedApproval(head, deferralOf(head, statusApproval(entry, judged))), head);
  });
  if (covered) return true;
  if (history.length >= 100) throw new UnusableApproval(`the status history of ${head} is longer than one read, so an earlier owner approval cannot be ruled out`);
  if (shown && entries.length === 0) throw new Error(unreadable);
  return false;
}

// Why a merged pull request's held `check` cannot be called unapproved, as { cause, lasting }, `lasting` where no later
// read changes it, or undefined where GitHub shows that no approval could have covered `own`, its own review. An
// approval that covers it is a cause too, since this proves neither its part in the merge nor a carry. As in the live
// carry, only an owner's approval of a count carries, so only then are the force pushes read, before any history. The merged head
// and then each earlier head they name are read once each, whatever the heads before it held.
/** @returns {{ cause: string, lasting?: true } | undefined} */
export function unverifiedApproval(pull, own, { exec, repository }) {
  const { number, url, headRefOid, mergedAt } = pull;
  const runners = { exec, repository, mergedAt: utcSecond(mergedAt) };
  // Only at the merged head may an approval name no pull request, as at a live HEAD.
  const covers = (approval, head) => approval !== null && (approval.pull === url || (head === headRefOid && approval.pull === null))
    && approval.count === own.count && approval.fingerprint === own.fingerprint
    && (approval.actor !== 'Chief' || (head === headRefOid && deferralCovered(pull.body, `pull request #${number}`, approval)));
  /** @returns {{ cause: string, lasting: true }} */
  const recordedAt = (head) => ({ cause: `the ${DEFERRAL_CONTEXT} status of ${head} records an approval of this review, which this report does not verify`, lasting: true });
  try {
    if (!isText(headRefOid) || !COMMIT.test(headRefOid)) throw new Error(`the merged head of pull request #${number} is unreadable`);
    const { nodes, pageInfo } = own.count === 0n ? { nodes: [], pageInfo: { hasPreviousPage: false } } : mergedForcePushes(number, runners);
    const earlier = nodes.toReversed().map((push) => push.beforeCommit);
    const shown = new Set(earlier.filter((commit) => commit?.status?.context).map((commit) => commit.oid));
    const gone = `an earlier head of pull request #${number} cannot be read, with any owner approval it held`;
    // A null earlier head has no oid: it stays in its place as undefined.
    for (const oid of new Set([headRefOid, ...earlier.map((commit) => commit?.oid)])) {
      if (oid === undefined) throw new UnusableApproval(gone);
      if (historyCovers(oid, covers, shown.has(oid), runners)) return recordedAt(oid);
    }
    if (pageInfo.hasPreviousPage) throw new UnusableApproval(gone);
    return undefined;
  } catch (error) {
    return { cause: /** @type {Error} */ (error).message, ...(error instanceof UnusableApproval && { lasting: true }) };
  }
}

// The counts of a review line's fields, and whether they hold: at least one round, the raised count exactly the fixed,
// dismissed and deferred counts together, and the add-on's counts nested within them.
const reviewCounts = (fields) => {
  const [rounds, raised, fixed, dismissed, deferred, onRounds = 0n, onRaised = 0n, onTrue = 0n] = fields.slice(2).filter((count) => count !== undefined).map(BigInt);
  const nested = onRounds <= rounds && onTrue <= onRaised && onTrue <= fixed + deferred
    && onRaised - onTrue <= dismissed && (onRounds > 0n || onRaised === 0n);
  return { rounds, deferred, onRounds, valid: rounds >= 1n && raised === fixed + dismissed + deferred && nested };
};

const LINE_BREAK = /\r\n|[\n\r\p{Zl}\p{Zp}]/u;
const LABEL_START = /^\p{Default_Ignorable_Code_Point}*(Review|Failed|Untested):/u;
const READ_LABEL = /^(?:Review: |Failed:|Untested:)/;

// The refusal naming where the write-up's label lines read differently, or undefined where they agree: the raw lines,
// split at every line break, that begin with a Review, Failed or Untested label must equal in order the label lines of the
// guard's reading (readable), and that reading split at every line break, as the assessor's multiline reading sees it,
// may show no more. It names the first that differs by its label and its number counting every line break, never its
// text, which can carry a secret: a raw line where it stands, unless a line only the guard reads stands before it, which
// is named instead, and a line only the guard reads at the first raw line after the last agreeing one that ends with it.
// Plain text shows no default-ignorable character, so one before a label still begins the line.
export const labelLineConflict = (body, source) => {
  const refusal = (label, place) => `${source} shows the ${label} label ${place}, counting every line break, differently in its plain text and the guard's reading: rewrite that line`;
  const raw = body.split(LINE_BREAK);
  const plain = raw.flatMap((line, at) => (LABEL_START.test(line) ? [{ line, number: at + 1 }] : []));
  const text = readable(body);
  const read = text.split('\n').filter((line) => READ_LABEL.test(line));
  const separated = text.split(LINE_BREAK).filter((line) => READ_LABEL.test(line));
  const differs = plain.findIndex(({ line }, at) => line !== read[at]);
  if (differs !== -1) {
    const after = plain[differs - 1]?.number ?? 0;
    const parsed = read[differs];
    const hidden = parsed === undefined ? -1 : raw.findIndex((line, index) => index >= after && index < plain[differs].number - 1 && line.endsWith(parsed));
    if (hidden !== -1) return refusal(parsed.slice(0, parsed.indexOf(':')), `at line ${hidden + 1}`);
    return refusal(/** @type {RegExpExecArray} */ (LABEL_START.exec(plain[differs].line))[1], `at line ${plain[differs].number}`);
  }
  const shown = read.length > plain.length ? read : separated;
  const at = read.length > plain.length ? plain.length : separated.findIndex((line, index) => line !== read[index]);
  if (at === -1) return undefined;
  const after = plain[at - 1]?.number ?? 0;
  const found = raw.findIndex((line, index) => index >= after && line.endsWith(shown[at]));
  return refusal(shown[at].slice(0, shown[at].indexOf(':')), found === -1 ? `after line ${after}` : `at line ${found + 1}`);
};

// Whether the write-up's Review block is one plain review deferring nothing, read with no review policy: exactly one
// review line in the guard's reading, in its Review section, with valid counts and deferred=0.
const zeroDeferredReview = (body, source) => {
  const text = readable(body);
  const { fields } = reviewFields(sectionLines(text, 'Review', source) ?? []);
  if (!fields || text.split('\n').filter((line) => line.startsWith('Review: ')).length !== 1) return false;
  const counts = reviewCounts(fields);
  return counts.valid && counts.deferred === 0n;
};

// Both actors need the same write-up for testing-gaps approval: no unclosed HTML comment anywhere, as the verdict
// and the published receipt read it, no label line read differently (labelLineConflict), a settled zeroDeferredReview
// whose review line is first in its section, no fallback declaration or Greptile owner skip anywhere in the raw
// write-up or the guard's reading of it, comments and fenced code included, at any tier, and both its Failed and
// Untested labels with at least one disclosed line, none of them blank.
export const testingGapsEligible = (body, source) => {
  if (hasUnclosedHtmlComment(body) || labelLineConflict(body, source) !== undefined || !zeroDeferredReview(body, source)) return false;
  const text = readable(body);
  const reviewFirst = (sectionLines(text, 'Review', source) ?? []).find((line) => line.trim() !== '')?.startsWith('Review: ') === true;
  const declared = [body, text].some((part) => part.includes(GREPTILE_OWNER_SKIP) || part.includes('Primary review fallback:'));
  const disclosed = disclosedLines(body, source);
  return !declared && reviewSettled(text, source).settled && reviewFirst && /^Failed:/m.test(text) && /^Untested:/m.test(text)
    && disclosed.length > 0 && disclosed.every((line) => !blankValue(line.slice(line.indexOf(':') + 1)));
};

// Carry the validated fallback declarations for comparison between the saved and published bodies.
// `autoReviewFallback` is whether the governing policy authorizes a code-tier `setting-approved` stand-in.
// `deferralLifted` is whether the approval covers the write-up's deferred findings, the one cause it lifts.
/** @param {boolean} [greptile] @param {ClaudeReviewFallback} [claudeReviewFallback] @param {boolean} [autoReviewFallback] @param {boolean} [deferralLifted] */
const reviewSettled = (text, source, greptile, claudeReviewFallback, autoReviewFallback, deferralLifted = false) => {
  const lines = sectionLines(text, 'Review', source) ?? [];
  const { reviewLine, fields } = reviewFields(lines);
  if (!fields) return { settled: false };
  const { rounds, deferred, onRounds, valid } = reviewCounts(fields);
  if (!valid || (deferred !== 0n && !deferralLifted)) return { settled: false };

  const after = lines.indexOf(reviewLine) + 1;
  const collapsed = lines.findIndex((line, at) => at >= after && line.startsWith('<details>'));
  const declarations = lines.slice(after, collapsed === -1 ? undefined : collapsed).filter((line) => line.trim() !== '');
  // Scan the whole section so a duplicate or misplaced declaration cannot pass as an ordinary review.
  const markers = lines.filter((line) => line.trimStart().startsWith('Primary review fallback:')).length;
  const signOff = fields[1] === 'sign-off';
  const greptileMarkers = signOff ? lines.filter((line) => line.trimStart().startsWith('Greptile review:')) : [];
  if (declarations.length === 0 && markers === 0 && !greptileMarkers.some((line) => line.trim() === GREPTILE_OWNER_SKIP)) {
    return { settled: true };
  }
  // The nested counts already require zero add-on findings when there are zero add-on rounds.
  const [fallback, greptileSkip] = declarations;
  const addOnFields = fields[7] !== undefined;
  const parsed = markers === 1 ? fallbackEvidence(fallback, claudeReviewFallback) : undefined;
  const declared = parsed?.cause !== 'setting-approved' || (autoReviewFallback === true && fields[1] === 'code' && parsed.claudeForCodex)
    ? parsed : undefined;
  const eligible = onRounds === 0n && (signOff
    ? greptile === true && addOnFields && declarations.length === 2
        && greptileMarkers.length === 1 && greptileSkip === GREPTILE_OWNER_SKIP
      || greptile === false && !addOnFields && declarations.length === 1 && greptileMarkers.length === 0
    : fields[1] === 'code' && declarations.length === 1);
  // The external review cannot account for the Antigravity primary round.
  const afterExternal = declared?.antigravity === true && signOff && greptile === true && onRounds > 0n && rounds > onRounds
    && declarations.length === 1 && greptileMarkers.length === 0;
  // An owner's deferral approval never settles a sign-off fallback, which needs deferred=0.
  const evidence = (eligible || afterExternal) && !(signOff && deferred !== 0n) && declared?.evidence;
  if (evidence && PLAIN_EVIDENCE_START.test(evidence) && !INVISIBLE_EVIDENCE.test(evidence)
    && lines.find((line) => line.trim() !== '') === reviewLine && detailsBalancedBefore(text, 'Review')) {
    return { settled: true, reviewLine, fallback, greptileSkip, acceptedSignOffFallback: signOff };
  }
  return { settled: false };
};

// The values of the write-up's `<label>:` lines; a write-up with none is unreadable, never clear.
const lineValues = (text, label, source) => {
  const values = [...text.matchAll(new RegExp(`^${label}:[ \\t]*(.*?)[ \\t]*$`, 'gm'))].map((match) => match[1]);
  if (values.length === 0) throw new Error(`${source} has no ${label}: line`);
  return values;
};
const reviewedCommitLine = (text, source) => {
  const lines = (sectionLines(text, 'Evidence', source) ?? []).filter((line) => line.trimStart().startsWith('Reviewed commit:'));
  return lines.length === 1 ? lines[0] : undefined;
};

// The full commit ID named by the assessed text's single Reviewed commit line under Evidence.
const reviewedCommit = (text, source) => {
  const line = reviewedCommitLine(text, source);
  const commit = line === undefined ? undefined : /^Reviewed commit: (\S+)$/.exec(line.trimEnd())?.[1];
  return commit !== undefined && COMMIT.test(commit) ? commit : undefined;
};

// Mask comments to keep their contents from joining pieces of a declaration into a line the reader never saw.
const literalEvidence = (body) => withoutFences(maskedComments(body));

const signOffFallbackVisible = (body, text, source, review, greptile, claudeReviewFallback) => {
  const literal = literalEvidence(body);
  const { reviewLine, fallback, greptileSkip } = reviewSettled(literal, source, greptile, claudeReviewFallback);
  const headLine = reviewedCommitLine(literal, source);
  return reviewLine === review.reviewLine && fallback !== undefined && fallback === review.fallback
    && greptileSkip === review.greptileSkip && headLine !== undefined && headLine === reviewedCommitLine(text, source)
    && activeDetailsTags(fallback).next().done === true && detailsBalancedBefore(literal, 'Evidence', headLine);
};

// The refusal a Herdr publication of `head` meets where `source` names, as `reviewed`, no single reviewed commit or
// another commit, or undefined where it names `head`.
const reviewLapse = (source, reviewed, head) => {
  if (reviewed === undefined) return `publishes only the head its review named, and ${source} names no single Reviewed commit line in ## Evidence`;
  return reviewed === head ? undefined : `publishes only the head its review named: the review covered ${reviewed}, not ${head}. Check ${source}.`;
};
// A line reading `none`, with an optional final full stop, is clear; any other value is not.
const isNone = (value) => /^none\.?$/i.test(value);
// A value with no letter, number, punctuation or symbol shows nothing, so it is blank, Unicode spaces and format
// characters included.
const blankValue = (value) => !/[\p{L}\p{N}\p{P}\p{S}]/u.test(value);
const SAVED_WRITE_UP = 'the saved write-up';

const RUN_BEFORE_MERGE_LABEL = /^[ \t>*`_-]*Run-before-merge[ \t]*:/im;
const CHECK_NAME = '[A-Za-z0-9](?:[A-Za-z0-9 ._()/+-]*[A-Za-z0-9._()/+-])?';
const DNS_LABEL = '[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?';
const RESULT_LINK = String.raw`https://${DNS_LABEL}(?:\.${DNS_LABEL})+/[A-Za-z0-9._/-]+(?:#[A-Za-z0-9._-]+)?`;
const RUN_BEFORE_MERGE = new RegExp(String.raw`^Run-before-merge: (${CHECK_NAME}) \| (?:pending|(passed|failed) \| (${COMMIT_TEXT}) \| ${RESULT_LINK})$`);
const CHECK_SUMMARY = /^(?:Passed|Failed|Untested):[ \t]*(.*?)[ \t]*$/gm;

function postReadySummaries(literal, source, name, status) {
  const decision = /^<summary>Decision card<\/summary>[ \t]*\r?\n([\s\S]*?)^<\/details>[ \t]*$/m.exec(literal);
  const outsideDecision = decision ? literal.replace(decision[0], '</details>') : literal;
  const evidence = (sectionLines(outsideDecision, 'Evidence', source) ?? []).join('\n');
  const summaries = [...evidence.matchAll(CHECK_SUMMARY)];
  if (summaries.length !== [...outsideDecision.matchAll(CHECK_SUMMARY)].length
    || !summaries.every(([line]) => detailsBalancedBefore(outsideDecision, 'Evidence', line))) return false;
  if (decision) {
    const mirrored = [...decision[1].matchAll(CHECK_SUMMARY)].map(([line]) => line);
    if (mirrored.length !== summaries.length || !summaries.every(([line]) => mirrored.includes(line))) return false;
  }
  const values = ['Passed:', 'Failed:', 'Untested:'].map((label) => summaries.filter(([line]) => line.startsWith(label)));
  if (!values.every((lines) => lines.length === 1)) return false;
  const [[[, passed]], [[, failed]], [[, untested]]] = values;
  return status === 'pending' ? untested === 'run-before-merge'
    : isNone(untested) && (status === 'passed' ? passed.includes(name) : failed.includes(name));
}

// Undefined is ordinary evidence; null is a declaration that cannot support a phase verdict.
function postReadyRecord(body, text, source, reviewed, head) {
  const declarations = text.split('\n').filter((line) => RUN_BEFORE_MERGE_LABEL.test(line));
  if (declarations.length === 0) return undefined;
  if (declarations.length !== 1 || reviewed === undefined || reviewed !== head || !body.isWellFormed()) return null;
  const [record] = declarations;
  const fields = RUN_BEFORE_MERGE.exec(record);
  if (!fields) return null;
  const [, name, result, settledHead] = fields;
  const status = result ?? 'pending';
  if (settledHead !== undefined && settledHead !== head) return null;
  const literal = literalEvidence(body);
  const headLine = reviewedCommitLine(literal, source);
  if (headLine === undefined || headLine !== reviewedCommitLine(text, source)
    || !detailsBalancedBefore(literal, 'Evidence', headLine) || !detailsBalancedBefore(literal, 'Evidence', record)
    || !postReadySummaries(literal, source, name, status)) return null;
  return { record, status };
}

// The reasons a write-up holds finished work for the owner, in WAIT_REASONS order. `body` is the write-up and
// `screenshots` the names of the screenshot files saved in its review folder. Pure: it reads nothing, and throws,
// naming the write-up as `source` and what is missing, for a write-up it cannot read: no Failed, Untested or Undo line,
// an Undo answer that is not easy or hard, no Not done section, a Review or Not done section given twice or under a
// heading in any other form than `## <name>`, an Evidence section given twice or under another heading, or an HTML
// comment with no closing `-->` anywhere, inline code and fenced blocks included.
export function waitReasons(body, screenshots, source = SAVED_WRITE_UP) {
  return assessReviewBody(body, screenshots, source).reasons;
}

// A line that opens or begins a review findings record, however damaged. Each branch scans the line once, so a long
// malformed one cannot stall the guard: the lookahead refuses a stray backtick before the label is sought.
const RECORD_CLAIM = /^\s*(?:`{3,}(?=[^`]*$)[^`]*fabraik-review-findings|~{3}.*fabraik-review-findings|\{"format":1,"findings":)/;
const RECORD_PLACE = ['<details>', '', '<summary>Review findings</summary>', ''];
const DISPOSITIONS = ['fixed', 'dismissed', 'deferred'];
const holdsOnly = (value, keys) => typeof value === 'object' && value !== null && !Array.isArray(value)
  && Object.keys(value).sort().join() === [...keys].sort().join();

// The findings of a record's JSON text, or a throw saying why it is not one. Every key is closed and ids rise.
export function parseReviewFindings(text) {
  let record;
  try {
    record = JSON.parse(text);
  } catch {
    throw new Error('it is not valid JSON');
  }
  if (!holdsOnly(record, ['format', 'findings']) || record.format !== 1 || !Array.isArray(record.findings)) {
    throw new Error('it must hold only "format":1 and a "findings" list');
  }
  let last = 0;
  return record.findings.map((entry, at) => {
    const refuse = (why) => new Error(`finding ${at + 1} ${why}`);
    const deferred = entry?.disposition === 'deferred';
    if (!holdsOnly(entry, deferred ? ['id', 'disposition', 'followUp'] : ['id', 'disposition'])) {
      throw refuse('must hold only id, disposition and, only where deferred, followUp');
    }
    const { id, disposition, followUp } = entry;
    if (!DISPOSITIONS.includes(disposition)) throw refuse('has a disposition other than fixed, dismissed or deferred');
    const number = typeof id === 'string' && /^F[1-9]\d{0,5}$/.test(id) ? Number(id.slice(1)) : 0;
    if (number <= last) throw refuse('needs an id F<number> above the one before it');
    last = number;
    if (deferred && followUp !== 'accepted-wont-fix' && !(Number.isSafeInteger(followUp) && followUp > 0)) {
      throw refuse('needs its follow-up card number');
    }
    return deferred ? { id, disposition, followUp } : { id, disposition };
  });
}

export const renderReviewRecord = (findings) =>
  ['```json fabraik-review-findings', JSON.stringify({ format: 1, findings }), '```'].join('\n');

// The raised, fixed, dismissed and deferred counts of the findings.
export const dispositionCounts = (findings) =>
  [findings.length, ...DISPOSITIONS.map((name) => findings.filter(({ disposition }) => disposition === name).length)];

// The canonical block and its findings, or null where no line claims a record; it throws, naming the write-up as
// `source`, unless the one record is whole, canonical, in its place and counted by the one visible Review: line.
function reviewRecord(body, source) {
  const claims = body.split(LINE_BREAK).filter((line) => RECORD_CLAIM.test(line)).length;
  if (claims === 0) return null;
  const refuse = (why) => new Error(`${source} has a damaged review findings record: ${why}. Render it again with node scripts/job-evidence.mjs and copy the whole block`);
  const raw = body.split(/\r?\n/);
  const at = raw.findIndex((line) => RECORD_CLAIM.test(line));
  const masked = maskedComments(body).split(/\r?\n/);
  const plain = unfencedIndices(masked);
  const heading = plain.findLast((line) => line < at && masked[line].startsWith('## '));
  if (claims !== 2 || !RECORD_CLAIM.test(raw[at + 1] ?? '') || heading === undefined
    || raw.indexOf('## Review') !== heading || raw.lastIndexOf('## Review') !== heading
    || !RECORD_PLACE.every((line, index) => masked[at - 4 + index] === line && plain.includes(at - 4 + index))) {
    throw refuse('it must stand once, whole, directly under the Review findings summary');
  }
  let findings;
  try {
    findings = parseReviewFindings(raw[at + 1]);
  } catch (error) {
    throw refuse(/** @type {Error} */ (error).message);
  }
  const block = renderReviewRecord(findings);
  if (masked.slice(at, at + 3).join('\n') !== block) throw refuse('it is not in the form the renderer writes');
  const text = readable(body);
  const section = sectionLines(text, 'Review', source) ?? [];
  const { stray, depth } = detailsBalance(section.join('\n'));
  if (stray > 0 || depth > 0) throw refuse('its Review section must close every <details> block it opens');
  const labels = text.split(LINE_BREAK).filter((line) => LABEL_START.exec(line)?.[1] === 'Review');
  const { reviewLine, fields } = reviewFields(section);
  if (labels.length !== 1 || section.find((line) => line.trim() !== '') !== reviewLine || !detailsBalancedBefore(text, 'Review')) {
    throw refuse('the body needs one visible Review: line, first in its Review section');
  }
  if (fields?.slice(3, 7).join() !== dispositionCounts(findings).join()) throw refuse('its entries do not match the counts of the Review: line');
  return { block, findings };
}

// Only the writer checks the live board. The structured record and disclosures remain verifiable at merge.
// An empty list means every deferral was explicitly accepted. Null means Chief cannot approve the record.
/** @returns {number[] | null} */
export function trackedFollowUps(body, source) {
  const record = reviewRecord(body, source);
  if (!record || disclosedLines(body, source).length !== 0) return null;
  const deferred = record.findings.filter(({ disposition }) => disposition === 'deferred');
  const numbers = deferred.map(({ followUp }) => followUp).filter((value) => typeof value === 'number');
  return deferred.length > 0 && new Set(numbers).size === numbers.length ? numbers : null;
}

// The record's deferred count includes marked findings, which have no issue number.
/** @param {bigint} count @param {number[] | null} numbers */
export function chiefDeferralKind(count, numbers) {
  if (numbers === null) return null;
  return BigInt(numbers.length) === count ? 'tracked' : 'structured';
}

const recordMismatch = (saved, published) =>
  `${saved} and ${published} carry different review findings records: publish the saved write-up again`;

/** @typedef {{ greptile: boolean, head?: string }} SignOffFallback */

// A fallback without a known delivery head is a historical candidate whose delivery eligibility is unproven.
// `claudeReviewFallback` is the eligible setting from validated repository settings, and `autoReviewFallback` whether
// they authorize a setting-approved stand-in, as authorizedAutoReviewFallback reads them; a Home job's caller passes false.
// `deferralApproval` is the approval deferralApprovalFor read for the head, or the one approvalReadiness proposes
// for the body's own review, which lifts only the deferral cause and the disclosed Failed and Untested lines its
// fingerprint covers. `settled` is whether the Review block settles under that approval and the fallback policy.
/** @typedef {{ signOffFallback?: SignOffFallback, head?: string, beforeReady?: boolean, claudeReviewFallback?: ClaudeReviewFallback,
 *   autoReviewFallback?: boolean, deferralApproval?: ProposedApproval | null }} ReviewAssessment */
/** @param {ReviewAssessment} options */
export function assessReviewBody(body, screenshots, source = SAVED_WRITE_UP, options = {}) {
  const { signOffFallback, head, beforeReady, claudeReviewFallback, autoReviewFallback, deferralApproval } = options;
  if (hasUnclosedHtmlComment(body)) throw new Error(`${source} has an unclosed HTML comment`);
  const recordBlock = reviewRecord(body, source)?.block ?? null;
  const text = readable(body);
  const failed = lineValues(text, 'Failed', source);
  const untested = lineValues(text, 'Untested', source);
  const undo = lineValues(text, 'Undo', source);
  if (!undo.every((value) => /^(?:easy|hard)\b/.test(value))) throw new Error(`${source} has an Undo: line that is neither easy nor hard`);
  const notDone = sectionLines(text, 'Not done', source);
  if (notDone === undefined) throw new Error(`${source} has no Not done section`);
  const reviewed = reviewedCommit(text, source);
  const postReady = postReadyRecord(body, text, source, reviewed, head ?? signOffFallback?.head ?? reviewed);
  const historical = signOffFallback !== undefined && signOffFallback.head === undefined && reviewed !== undefined && body.isWellFormed();
  const current = signOffFallback?.head !== undefined && reviewed === signOffFallback.head;
  const greptile = current || historical ? signOffFallback?.greptile : undefined;
  const deferralLifted = deferralApproval !== undefined && deferralCovered(body, source, deferralApproval);
  let review = reviewSettled(text, source, greptile, claudeReviewFallback, autoReviewFallback, deferralLifted);
  if (review.acceptedSignOffFallback
    && !signOffFallbackVisible(body, text, source, review, greptile, claudeReviewFallback)) review = { settled: false };
  // Mask comments so pieces of a code-tier declaration cannot join into fallback evidence.
  if (!review.acceptedSignOffFallback && review.fallback !== undefined
    && reviewSettled(literalEvidence(body), source, greptile, claudeReviewFallback, autoReviewFallback, deferralLifted).fallback !== review.fallback) {
    review = { settled: false };
  }
  const { settled, reviewLine, fallback, greptileSkip, acceptedSignOffFallback } = review;
  const onScreen = !saysNoVisualChange(text);
  const held = new Set();
  const pendingForReady = beforeReady && postReady?.status === 'pending' && untested.every((value) => value === 'run-before-merge');
  // A covering approval clears a disclosed line its fingerprint holds, never a blank value or the sentinel, which the
  // fingerprint leaves out so the pending-to-passed rewrite keeps the approved digest.
  const clearsFailed = (value) => isNone(value) || (deferralLifted && !blankValue(value));
  const clearsUntested = (value) => isNone(value) || (deferralLifted && !blankValue(value) && value !== 'run-before-merge');
  if (!failed.every(clearsFailed) || (!untested.every(clearsUntested) && !pendingForReady) || !settled || !hasPublishedReceipt(text)
    || (postReady !== undefined && postReady?.status !== 'passed' && !pendingForReady)) held.add('check');
  if (screenshots.length === 0 && onScreen) held.add('screenshot');
  if (notDone.join('\n').trim() !== 'Nothing') held.add('beyond-card');
  if (/^Review: tier=sign-off /m.test(text)) held.add('sign-off');
  if (undo.some((value) => value.startsWith('hard'))) held.add('hard-to-undo');
  return { reasons: WAIT_REASONS.filter((reason) => held.has(reason)), settled, reviewLine, fallback, greptileSkip, onScreen, reviewed, postReady,
    acceptedSignOffFallback, unprovenSignOffFallback: historical && acceptedSignOffFallback === true, recordBlock };
}

// The screenshot files among `names`, in numeric order.
const screenshotNames = (names) => names.filter((name) => SCREENSHOT.test(name)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));

// Replaced screenshots need new attachments even when their names stayed the same.
function unattachedAlt(published, screenshots, hashes) {
  const alts = new Set([...published.matchAll(UPLOADED_IMAGE_ALT)].map((image) => image[1]));
  return screenshots.map((name, at) => `${name.slice(0, name.lastIndexOf('.'))} ${hashes[at]}`).find((alt) => !alts.has(alt));
}

// Capture the response used to read the body so the sign-off exception can verify it without a second read.
function publishedBody(number, exec) {
  let body;
  /** @type {Buffer | undefined} */
  let bytes;
  try {
    body = JSON.parse(exec(['pr', 'view', number, '--json', 'body'], (response) => { bytes = response; })).body;
  } catch (error) {
    throw new Error(`could not read the published body of pull request #${number}: ${/** @type {Error} */ (error).message}`);
  }
  if (!isText(body)) throw new Error(`the published body of pull request #${number} is not text`);
  return { body, bytes };
}

// The review folder of card `card` at `head` in the worklog of the job checkout `worktree`, a home job's in its home;
// a job its home refuses throws.
/** @param {NodeJS.ProcessEnv} [env] */
const jobReviewFolder = (card, worktree, head, env) => join(jobWorklog(jobQuestion(worktree, env)), `job_${card}-review-${head}`);

/** @param {Buffer | string} value */
export function decodeReviewText(value, source) {
  try {
    if (typeof value !== 'string') return STRICT_UTF8.decode(value);
    if (value.isWellFormed()) return value;
  } catch {
    // The source is safe to report without printing the corrupt response.
  }
  throw new Error(`${source} is not valid UTF-8`);
}

// Read the saved card's review folder, screenshot names and body assessment for the given head. Given `deferral`, a
// write-up that defers a finding, or defers none and discloses a Failed or Untested line, is assessed with the approval
// it reads, which the result carries as deferralApproval; one carried past a malformed status throws where it does not
// cover the write-up, as deferralCovered says.
/** @param {ReviewAssessment} assessment @param {() => ReviewAssessment['deferralApproval']} [deferral] */
function savedCard(card, cwd, head, assessment, strictText, deferral) {
  const folder = jobReviewFolder(card, cwd, head);
  const bodyFile = join(folder, 'body.md');
  let bytes;
  let names;
  try {
    bytes = readFileSync(bodyFile);
    names = readdirSync(folder);
  } catch (error) {
    throw new Error(`${folder} holds no readable saved write-up (${/** @type {NodeJS.ErrnoException} */ (error).code ?? /** @type {Error} */ (error).message})`);
  }
  const screenshots = screenshotNames(names);
  const body = strictText ? decodeReviewText(bytes, SAVED_WRITE_UP) : bytes.toString('utf8');
  const deferralApproval = deferral && (deferredFindings(readable(body), SAVED_WRITE_UP) > 0n || disclosedLines(body, SAVED_WRITE_UP).length > 0)
    ? deferral() : undefined;
  const review = assessReviewBody(body, screenshots, SAVED_WRITE_UP, { ...assessment, deferralApproval });
  if (!strictText && review.acceptedSignOffFallback) decodeReviewText(bytes, `saved write-up ${bodyFile}`);
  return { folder, screenshots, ...review, deferralApproval };
}

// The identity of the saved card of card `card` at `head` in the job checkout `cwd`, read from its worklog, a home job's
// from its home: the `git hash-object --no-filters` values of its body.md and then each screenshot in numeric order,
// comma-joined as the Waiting version line writes them, by absolute path as the owner queue hashes them. `git` runs in
// `cwd`. It throws for a folder it cannot read.
export function savedIdentity(card, cwd, head, git) {
  const folder = jobReviewFolder(card, cwd, head);
  const files = ['body.md', ...screenshotNames(readdirSync(folder))];
  return git(['hash-object', '--no-filters', '--', ...files.map((name) => join(folder, name))]).trim().split(/\r?\n/).join(',');
}

// The holds in the saved write-up of card `card` at HEAD in the job checkout `cwd`, read with the `screenshot-<n>` files from
// `job_<card>-review-<head>/` in its worklog, a home job's in its home.
// The sign-off fallback follows fetched main's Greptile setting and its reviewed commit must match HEAD.
// An Antigravity fallback counts only for the model authorized by fetched main's settings.
// A declared post-Ready check holds the bare path, permits Ready on a current pending or passing record, and
// permits merge only after the current passing record matches a verified pull request snapshot.
// Given `pull`, { number, headRefOid }, its head must be HEAD and reasons in the published body hold too, since the
// owner and the review read that body. Both copies must carry the same review findings record or neither one, or it
// throws. Fallback declarations must match. The sign-off fallback Review line must
// also match for Antigravity or with Greptile off. Work on screen, declared by either copy, waits under screenshot while an image
// `screenshot-<k> <hash>` of the folder is missing from that body, as unattachedAlt reads it. The work is on screen
// where the write-up, or given `pull` either copy, does not say no visual change. withHolds adds what wait level
// `level` and whether the card carries the marker, `marked`, hold, in Herdr mode where `herdr` is set. `settingsHeld` is
// settingsOwed's verdict on HEAD, which withHolds adds on every route. In Herdr mode a saved write-up that defers a
// finding, or defers none and discloses a Failed or Untested line, reads the approval from the origin
// repository at HEAD. Only an owner's deferral approval can carry from an earlier head (deferralApprovalFor).
// Every body assessed is judged with that approval. A settings change past Tier 2 reads the owner's settings approval
// there on every route. Otherwise no status is read. It
// throws for a folder with no readable write-up, a head other than HEAD, a published body it cannot fetch, a write-up or
// published body the assessor cannot read, a damaged review findings record included, a settings change it cannot judge,
// an approval reply it cannot trust, or a malformed approval status at HEAD where no carried approval covers each body
// assessed.
/** @typedef {{ beforeReady?: boolean, beforeMerge?: number, greptile?: boolean, claudeReviewFallback?: ClaudeReviewFallback, autoReviewFallback?: boolean, herdr?: boolean }} WaitEvidenceOptions */

/** @type {(card, cwd, runners: { git, exec? }, pull, options: WaitEvidenceOptions) =>
 * { reasons: string[], onScreen: boolean, settingsHeld: boolean, readyStatus?: 'pending' | 'passed' }} */
export function reviewHolds(card, cwd, { git, exec }, pull, { beforeReady, beforeMerge, greptile, claudeReviewFallback, autoReviewFallback, herdr }) {
  const head = git(['rev-parse', 'HEAD']).trim();
  if (pull && pull.headRefOid !== head) throw new Error(`pull request #${pull.number} head ${pull.headRefOid} does not match the checked HEAD ${head}`);
  const signOffFallback = greptile === undefined ? undefined : { greptile, head };
  const assessment = { signOffFallback, head, beforeReady, claudeReviewFallback, autoReviewFallback };
  let origin;
  const repository = () => (origin ??= originRepository({ git, exec }));
  const deferral = herdr ? () => deferralApprovalFor(head, card, beforeMerge ?? pull?.number, { git, exec, repository: repository() }) : undefined;
  const saved = savedCard(card, cwd, head, assessment, beforeReady || beforeMerge !== undefined, deferral);
  const settingsHeld = settingsOwed(head, { git, exec, repository });
  const { reasons, onScreen, postReady } = saved;
  const checkHeld = { reasons: ['check', ...reasons], onScreen, settingsHeld, readyStatus: undefined };
  if (beforeReady) return postReady?.status === 'pending' || postReady?.status === 'passed'
    ? { reasons, onScreen, settingsHeld, readyStatus: postReady.status } : checkHeld;
  if (beforeMerge !== undefined && postReady?.status !== 'passed') return checkHeld;
  if (beforeMerge === undefined && postReady !== undefined) return checkHeld;
  const number = beforeMerge ?? pull?.number;
  if (number === undefined) return { reasons, onScreen, settingsHeld, readyStatus: undefined };
  const published = beforeMerge === undefined ? publishedBody(number, exec) : postReadyPull(card, number, head, { git, exec });
  if (published === undefined) return checkHeld;
  const merged = pullReviewHolds(saved, published, number, { ...assessment, deferralApproval: saved.deferralApproval }, beforeMerge !== undefined, () =>
    git(['hash-object', '--no-filters', '--', ...saved.screenshots.map((name) => `${saved.folder}/${name}`)]).trim().split(/\r?\n/));
  return { ...merged, settingsHeld, readyStatus: undefined };
}

function pullReviewHolds(saved, { body: published, bytes }, number, assessment, beforeMerge, screenshotHashes) {
  const { reasons, screenshots } = saved;
  const source = `the published body of pull request #${number}`;
  const publishedReview = assessReviewBody(published, screenshots, source, assessment);
  if (saved.recordBlock !== publishedReview.recordBlock) throw new Error(recordMismatch(SAVED_WRITE_UP, source));
  // Ordinary delivery checks encoding for this exception; pinned delivery checks every body before head validation.
  if (publishedReview.acceptedSignOffFallback) {
    if (bytes !== undefined) decodeReviewText(bytes, source);
    decodeReviewText(published, source);
  }
  const held = new Set([...reasons, ...publishedReview.reasons]);
  // An approval read for the saved write-up's deferral must cover the published body too, so dropping a finding holds.
  if (assessment.deferralApproval !== undefined && !deferralCovered(published, source, assessment.deferralApproval)) held.add('check');
  if (beforeMerge ? saved.postReady?.record !== publishedReview.postReady?.record : publishedReview.postReady !== undefined) held.add('check');
  if (saved.fallback !== publishedReview.fallback || saved.greptileSkip !== publishedReview.greptileSkip) held.add('check');
  const matchReviewLine = [saved, publishedReview].some((review) => review.acceptedSignOffFallback
    && (assessment.signOffFallback?.greptile === false || ANTIGRAVITY_FALLBACK_LINE.test(review.fallback ?? '')));
  if (matchReviewLine && saved.reviewLine !== publishedReview.reviewLine) held.add('check');
  const onScreen = saved.onScreen || publishedReview.onScreen;
  if (screenshots.length > 0 && onScreen && unattachedAlt(published, screenshots, screenshotHashes()) !== undefined) held.add('screenshot');
  return { reasons: [...held], onScreen };
}

function postReadyPull(card, number, head, { git, exec }) {
  const origin = originRepository({ git, exec });
  const [owner, name] = origin.nameWithOwner.split('/');
  const unreadable = 'the pull request snapshot is unreadable';
  let reply;
  try {
    reply = JSON.parse(decodeReviewText(exec(['api', 'graphql', '-f', `query=${POST_READY_PULL_QUERY}`,
      '-f', `owner=${owner}`, '-f', `name=${name}`, '-F', `number=${number}`]), 'the pull request snapshot'));
  } catch {
    throw new Error(unreadable);
  }
  const repository = reply?.data?.repository;
  const pull = repository?.pullRequest;
  if (reply?.errors !== undefined || repository?.id !== origin.id || pull?.number !== number
    || !isText(pull.body) || !isText(pull.headRefOid) || !COMMIT.test(pull.headRefOid)
    || !isText(pull.headRefName) || !isText(pull.baseRefName) || !['OPEN', 'CLOSED', 'MERGED'].includes(pull.state)
    || ![pull.isDraft, pull.isCrossRepository, pull.isInMergeQueue].every((value) => typeof value === 'boolean')
    || (pull.headRepository !== null && (!isObject(pull.headRepository) || !isText(pull.headRepository.id)))
    || (pull.autoMergeRequest !== null && (!isObject(pull.autoMergeRequest) || !isTime(pull.autoMergeRequest.enabledAt)))) {
    throw new Error(unreadable);
  }
  const body = decodeReviewText(pull.body, 'the pull request body');
  if (pull.state !== 'OPEN' || pull.isDraft || pull.isCrossRepository || pull.headRepository?.id !== origin.id
    || pull.headRefName !== `job/${card}` || pull.baseRefName !== 'main' || pull.headRefOid !== head
    || pull.isInMergeQueue || pull.autoMergeRequest !== null) return undefined;
  return { body, bytes: undefined };
}

// The bytes of `file`, refused unless it is a regular file with one link, opened without following a link, no larger
// than MAX_OUTPUT_BYTES and unchanged while it is read; a throw names the file and why.
export function boundedBytes(file) {
  const descriptor = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const entry = fstatSync(descriptor);
    if (!entry.isFile() || entry.nlink !== 1 || entry.size > MAX_OUTPUT_BYTES) throw new Error('expected a bounded regular file');
    const bytes = readFileSync(descriptor);
    const current = lstatSync(file);
    if (bytes.length !== entry.size || entry.dev !== current.dev || entry.ino !== current.ino || entry.ctimeMs !== current.ctimeMs) {
      throw new Error('file changed during capture');
    }
    return bytes;
  } catch (error) {
    throw new Error(`${file} is unreadable: ${/** @type {Error} */ (error).message}`);
  } finally {
    closeSync(descriptor);
  }
}

// The saved write-up of card `card` at `head`, in the review folder of the job checkout `cwd`'s worklog, as text; a throw
// names the folder where it holds no readable write-up.
/** @param {NodeJS.ProcessEnv} [env] */
export function savedWriteUp(card, cwd, head, env) {
  const folder = jobReviewFolder(card, cwd, head, env);
  const bodyFile = join(folder, 'body.md');
  let bytes;
  try {
    bytes = boundedBytes(bodyFile);
  } catch (error) {
    throw new Error(`${folder} holds no readable saved write-up (${/** @type {Error} */ (error).message})`);
  }
  return decodeReviewText(bytes, `saved write-up ${bodyFile}`);
}

// The version deliver.md's squash showed, read in the session checkout by `git` with replacement refs disabled, as the
// pre-push gate reads them: { head, tree, base, squash } where HEAD has the tree of ORIG_HEAD and one parent, fetched
// main, which must be an ancestor of ORIG_HEAD. A mismatch returns { why }. Where the
// worktree has no ORIG_HEAD file Git resolves a ref of that name, or refs/remotes/ORIG_HEAD/HEAD, instead, so a ref of
// exactly one of those names refuses; any other ref below one, such as refs/heads/ORIG_HEAD/notes, is not one Git
// resolves. Git exits 1 where ORIG_HEAD names no commit and where the parent is not an ancestor; any other failed read throws.
function squashedVersion(git) {
  const read = (...args) => git(['--no-replace-objects', ...args]).trim();
  const names = ['refs/ORIG_HEAD', 'refs/tags/ORIG_HEAD', 'refs/heads/ORIG_HEAD', 'refs/remotes/ORIG_HEAD', 'refs/remotes/ORIG_HEAD/HEAD'];
  if (read('for-each-ref', '--format=%(refname)', ...names).split(/\r?\n/).some((line) => names.includes(line))) {
    return { why: 'a ref named ORIG_HEAD exists, so ORIG_HEAD is ambiguous' };
  }
  let head;
  try {
    head = read('rev-parse', '--verify', '--quiet', 'ORIG_HEAD^{commit}');
  } catch (error) {
    if (/** @type {{ status?: number | null }} */ (error).status !== 1) throw error;
    return { why: 'there is no ORIG_HEAD, so no version it showed' };
  }
  const [squash, ...parents] = read('rev-list', '--parents', '-n', '1', 'HEAD').split(/\s+/);
  if (parents.length !== 1) return { why: `HEAD has ${parents.length} parents, not one` };
  const [parent] = parents;
  const fetched = read('rev-parse', '--verify', '--quiet', 'refs/remotes/origin/main^{commit}');
  if (parent !== fetched) return { why: `HEAD's parent ${parent} is not fetched main ${fetched}` };
  const [pushed, shown] = read('rev-parse', 'HEAD^{tree}', `${head}^{tree}`).split(/\r?\n/);
  if (pushed !== shown) return { why: `HEAD's tree is not the tree of ${head}` };
  try {
    git(['--no-replace-objects', 'merge-base', '--is-ancestor', parent, head]);
  } catch (error) {
    if (/** @type {{ status?: number | null }} */ (error).status !== 1) throw error;
    return { why: `fetched main ${parent} is not an ancestor of ${head}` };
  }
  return { head, tree: shown, base: parent, squash };
}

// Why the pre-push gate on the remote's main would not judge a push from the session checkout, read by `git` from any
// folder inside it, or undefined where it would: Git runs the pre-push hook from core.hooksPath, relative to the
// worktree top, exactly as set, read with --null so only the one NUL Git ends it with is removed, so that must be
// .githooks, HEAD's .githooks fetched main's, the top's working-tree .githooks unchanged and, off Windows, where Git
// runs only a hook the session user may execute, the top's pre-push `executable`. Unchanged is judged by bytes and
// modes, never by Git's index, whose stat, assume-unchanged, skip-worktree and monitor answers a checkout's settings
// can make report an edit clean: fetched main's .githooks, listed with --full-tree so from any folder, must hold only
// regular files, `listHooks` must find the same names at the top, each a regular file and, off Windows, where Git
// records the execute bit from disk, executable exactly where fetched main's mode is 100755, and hash-object
// --no-filters must give each the oid fetched main's tree holds. Git exits 1 where core.hooksPath is unset; any other
// failed read throws.
function gateLapse(git, { platform, executable, listHooks }) {
  let hooksPath;
  try {
    hooksPath = git(['config', '--null', '--get', 'core.hooksPath']).replace(/\0$/, '');
  } catch (error) {
    if (/** @type {{ status?: number | null }} */ (error).status !== 1) throw error;
  }
  if (hooksPath !== '.githooks') return 'core.hooksPath is not .githooks';
  const [pushed, fetched] = git(['--no-replace-objects', 'rev-parse', 'HEAD:.githooks', 'refs/remotes/origin/main:.githooks']).trim().split(/\r?\n/);
  if (pushed !== fetched) return "HEAD's .githooks is not fetched main's";
  const top = git(['rev-parse', '--show-toplevel']).replace(/\r?\n$/, '');
  // Under -z each entry is `<mode> <type> <oid>\t<name>` ended by a NUL, the name unquoted and slash-separated.
  const tree = git(['--no-replace-objects', 'ls-tree', '--full-tree', '-r', '-z', 'refs/remotes/origin/main:.githooks']).split('\0').filter(Boolean).map((entry) => {
    const tab = entry.indexOf('\t');
    const [mode, type, oid] = entry.slice(0, tab).split(' ');
    return { mode, type, oid, name: entry.slice(tab + 1) };
  });
  if (tree.some(({ mode, type }) => type !== 'blob' || (mode !== '100644' && mode !== '100755'))) return ".githooks is not fetched main's";
  const folder = join(top, '.githooks');
  const disk = listHooks(folder);
  const modes = new Map(tree.map(({ name, mode }) => [name, mode]));
  if (disk.some(({ file }) => !file) || disk.length !== modes.size || !disk.every(({ name }) => modes.has(name))) return '.githooks has uncommitted changes';
  if (platform !== 'win32' && disk.some(({ name, executable: bit }) => bit !== (modes.get(name) === '100755'))) return '.githooks has uncommitted changes';
  const hashed = git(['hash-object', '--no-filters', '--', ...tree.map(({ name }) => join(folder, ...name.split('/')))]).split(/\r?\n/);
  if (tree.some(({ oid }, index) => hashed[index] !== oid)) return '.githooks has uncommitted changes';
  if (platform !== 'win32' && !executable(join(top, '.githooks', 'pre-push'))) return '.githooks/pre-push is not executable';
  return undefined;
}

// Whether `path` is a file the session user may execute, as Git asks before running a hook; a missing file is not.
function isExecutable(path) {
  if (statSync(path, { throwIfNoEntry: false })?.isFile() !== true) return false;
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

// Every entry below `folder` other than a folder, with its slash-separated name relative to `folder`, whether it is a
// regular file and, for a regular file, whether its owner execute bit is set, the bit Git records as mode 100755; a
// symbolic link is listed, never followed, so it is not a file, and a `folder` that is not a directory, a link to one
// included, is listed as one unnamed entry that is not a file.
function readHooks(folder) {
  if (lstatSync(folder, { throwIfNoEntry: false })?.isDirectory() !== true) return [{ name: '', file: false }];
  const walk = (at, prefix) => readdirSync(at, { withFileTypes: true }).flatMap((entry) => {
    const path = join(at, entry.name);
    const name = `${prefix}${entry.name}`;
    if (entry.isDirectory()) return walk(path, `${name}/`);
    return entry.isFile() ? [{ name, file: true, executable: (lstatSync(path).mode & 0o100) !== 0 }] : [{ name, file: false }];
  });
  return walk(folder, '');
}

function readPinnedPull(number, origin, exec) {
  const [owner, name] = origin.nameWithOwner.split('/');
  const reply = JSON.parse(exec(['api', 'graphql', '-f', `query=${PINNED_PULL_QUERY}`, '-f', `owner=${owner}`, '-f', `name=${name}`, '-F', `number=${number}`]));
  const repository = reply?.data?.repository;
  const pull = repository?.pullRequest;
  if (reply?.errors !== undefined || repository?.id !== origin.id || pull?.number !== Number(number)) {
    throw new Error(`could not verify pull request #${number} in origin ${origin.nameWithOwner}`);
  }
  return pull;
}

/** @typedef {{ reason: string, detail: string }} ReadinessFinding */
/** @typedef {{ actor?: string, chiefKind?: 'tracked' | 'structured', count: bigint, fingerprint: string, malformed?: Error }} ProposedApproval */

// The finding a ready, merge or approval meets on pull request `pull` of card `card`, or undefined where none: one that
// is not open from job/<card> of the repository `repositoryId` into main, and one carrying an auto-merge request or a
// merge-queue entry, which would merge it without the judgement this check guards. A field of the wrong type conflicts.
/** @returns {ReadinessFinding | undefined} */
export function pullDeliveryConflict(pull, card, repositoryId) {
  if (pull.state !== 'OPEN' || pull.baseRefName !== 'main' || pull.headRefName !== `job/${card}` || pull.isCrossRepository !== false
    || !isText(pull.headRepository?.id) || pull.headRepository.id !== repositoryId) {
    return { reason: 'pull-request', detail: `acts only on an open pull request from job/${card} of origin into main: #${pull.number} is not one` };
  }
  if (pull.autoMergeRequest !== null || pull.isInMergeQueue !== false) {
    return { reason: 'queued-delivery', detail: `acts only on a pull request with no auto-merge request or merge-queue entry: #${pull.number} has one; disable it first` };
  }
  return undefined;
}

const RUN_BEFORE_MERGE_SENTINEL = /^Untested:[ \t]*run-before-merge[ \t]*$/m;

// The depth of the details blocks `text` opens and leaves unclosed, as activeDetailsTags reads its tags.
const detailsDepth = (text) => {
  let depth = 0;
  for (const closing of activeDetailsTags(text)) depth += closing ? -1 : 1;
  return depth;
};

// The closing tags `text` holds with no details block open, each stray and leaving the depth at zero, and the depth of
// the blocks it leaves unclosed, its tags read in order as activeDetailsTags reads them.
const detailsBalance = (text) => {
  let depth = 0;
  let stray = 0;
  for (const closing of activeDetailsTags(text)) {
    if (!closing) depth += 1;
    else if (depth > 0) depth -= 1;
    else stray += 1;
  }
  return { stray, depth };
};

// Whether the write-up's Review section holds a non-empty line after its first `<details>` line that is outside any
// details block and opens none, so the review shows text no collapsed block holds.
const reviewTextOutsideBlock = (text, source) => {
  const lines = sectionLines(readable(text), 'Review', source) ?? [];
  const first = lines.findIndex((line) => line.startsWith('<details>'));
  if (first === -1) return false;
  return lines.some((line, at) => {
    if (at <= first || line.trim() === '') return false;
    const before = detailsDepth(lines.slice(first, at).join('\n'));
    return before <= 0 && detailsDepth(lines.slice(first, at + 1).join('\n')) <= before;
  });
};

/**
 * The findings that keep the saved write-up `saved` and the published body `published`, each [source, text], from a
 * ready or merge of `head` (`stage` `ready` or `merge`) or from approval of them (`approval`). Pure: it
 * reads nothing itself. At `ready` and `merge` a reader's throw on a body passes to the caller; at `approval` none does.
 *
 * At `ready` and `merge` it runs a Herdr job's publication checks in order and returns the first finding alone, its
 * detail the guard's refusal: both bodies name `head` as their reviewed commit, the published body carries a run-log
 * receipt, both carry the same review findings record or neither carries one, a damaged record throwing, and, at
 * `merge`, the deferral, label-line, Review block, testing-gaps approval and run-before-merge checks.
 * `approval` and `staleApproval` are the caller's thunks giving the approval for the head (deferralApprovalFor)
 * and the approval status at the head (readDeferralApproval), each called only where the check reaches it, so a refusal
 * before it reads no status. An approval carried past a malformed status that does not cover a body throws that status's
 * error, as deferralCovered says.
 *
 * At `approval` it returns every finding, saved body before published within each check: reviewed-commit, receipt,
 * review-unreadable (the first throw of the assessor, a damaged review findings record's included, then the review
 * fingerprint), label-line, review-unsettled,
 * review-layout (text outside the collapsed block, then a stray closing details tag, then a details block left open),
 * disclosure, body-drift, run-before-merge (the sentinel without a matching pending record, then a record that has not
 * passed without the sentinel, then records the two bodies carry differently where neither reads the sentinel) and
 * not-approvable for `kind` `deferral`, `testing-gaps` or `settings`, the last where a body deferring nothing
 * discloses lines testingGapsEligible refuses and where `settingsVerdict`, the settings verdict of `head`, is not a held
 * change. Each body is judged as the owner's approval of its own review
 * would settle it, so review-unsettled is the assessor's settlement under that approval and, for a body deferring
 * nothing, also the plain review delivery's merge requires (zeroDeferredReview). `policy` is the review policy of the
 * job, { greptile, claudeReviewFallback, autoReviewFallback }, and the checks after review-unreadable read only the
 * bodies both readers could read.
 * @param {{ stage: 'ready' | 'merge' | 'approval', head: string, saved: [string, string], published: [string, string],
 *   policy?: { greptile?: boolean, claudeReviewFallback?: ClaudeReviewFallback, autoReviewFallback?: boolean }, kind?: 'deferral' | 'testing-gaps' | 'settings',
 *   approval?: () => ProposedApproval | null, staleApproval?: () => { count: bigint } | null,
 *   settingsVerdict?: { change: 'none' | 'clear' | 'held', policy: string | null } }} inputs
 * @returns {ReadinessFinding[]}
 */
export function approvalReadiness({ stage, head, saved, published, policy = {}, kind, approval, staleApproval, settingsVerdict }) {
  const bodies = [saved, published];
  if (stage !== 'approval') {
    const found = publicationFinding(stage, head, bodies, approval, /** @type {NonNullable<typeof staleApproval>} */ (staleApproval));
    return found === undefined ? [] : [found];
  }
  /** @type {ReadinessFinding[]} */
  const findings = [];
  const add = (reason, detail) => findings.push({ reason, detail });
  for (const [source, text] of bodies) {
    // A section the reader cannot read is left to the assessor, which names it as review-unreadable.
    let reviewed;
    try {
      reviewed = reviewedCommit(readable(text), source);
    } catch {
      continue;
    }
    const lapse = reviewLapse(source, reviewed, head);
    if (lapse) add('reviewed-commit', lapse);
  }
  for (const [source, text] of bodies) {
    if (!hasPublishedReceipt(readable(text))) add('receipt', `publishes nothing: ${source} carries no run-log receipt`);
  }
  const { greptile, claudeReviewFallback, autoReviewFallback } = policy;
  const signOffFallback = greptile === undefined ? undefined : { greptile, head };
  const reads = bodies.map(([source, text]) => {
    /** @type {string | undefined} */
    let fingerprint;
    let unreadable;
    try {
      fingerprint = reviewFingerprint(text, source);
    } catch (error) {
      unreadable = error;
    }
    try {
      const own = fingerprint === undefined ? null : { count: deferredFindings(readable(text), source), fingerprint };
      const assessed = assessReviewBody(text, [], source, { signOffFallback, head, beforeReady: true, claudeReviewFallback, autoReviewFallback, deferralApproval: own });
      if (unreadable !== undefined) throw unreadable;
      return { assessed, fingerprint };
    } catch (error) {
      add('review-unreadable', /** @type {Error} */ (error).message);
      return undefined;
    }
  });
  const read = bodies.filter((_, at) => reads[at] !== undefined);
  for (const [source, text] of read) {
    const conflict = labelLineConflict(text, source);
    if (conflict !== undefined) add('label-line', conflict);
  }
  bodies.forEach(([source, text], at) => {
    const settled = reads[at]?.assessed.settled;
    if (settled === false || (settled && deferredFindings(readable(text), source) === 0n && !zeroDeferredReview(text, source))) {
      add('review-unsettled', `${source} has a Review block that is unreadable, unbalanced or unsettled`);
    }
  });
  for (const [source, text] of read) {
    if (reviewTextOutsideBlock(text, source)) {
      add('review-layout', `${source} has text after the first <details> of its ## Review section outside a collapsed block: move it inside the block`);
    }
  }
  const balances = read.map(([source, text]) => ({ source, ...detailsBalance((sectionLines(readable(text), 'Review', source) ?? []).join('\n')) }));
  for (const { source, stray } of balances) {
    if (stray > 0) add('review-layout', `${source} closes a <details> block of its ## Review section that it never opened: remove the stray </details>`);
  }
  for (const { source, depth } of balances) {
    if (depth > 0) add('review-layout', `${source} leaves a <details> block of its ## Review section unclosed: close it`);
  }
  for (const [source, text] of read) {
    if ([...readable(text).matchAll(/^(?:Failed|Untested):[ \t]*(.*?)[ \t]*$/gm)].some(([, value]) => blankValue(value))) {
      add('disclosure', `${source} leaves its Failed or Untested line blank`);
    }
  }
  const [[savedSource], [publishedSource]] = bodies;
  if (read.length === 2 && reads[0]?.fingerprint !== reads[1]?.fingerprint) {
    add('body-drift', `${savedSource} and ${publishedSource} differ in their Review or disclosed Failed and Untested lines: publish the saved write-up again`);
  }
  // A pending record lets the approval be asked on the draft before Ready, where the declared check settles; merge
  // still refuses any sentinel.
  const sentinel = (text) => RUN_BEFORE_MERGE_SENTINEL.test(readable(text));
  const unmatched = bodies.find(([, text], at) => {
    if (reads[at] === undefined || !sentinel(text)) return false;
    const postReady = reads[at].assessed.postReady;
    return postReady?.status !== 'pending' || reads[1 - at]?.assessed.postReady?.record !== postReady.record;
  });
  if (unmatched !== undefined) {
    add('run-before-merge', `${unmatched[0]} reads Untested: run-before-merge without one valid pending Run-before-merge record matching the other body under ## Evidence`);
  }
  bodies.forEach(([source, text], at) => {
    const postReady = reads[at]?.assessed.postReady;
    if (reads[at] !== undefined && !sentinel(text) && postReady !== undefined && postReady?.status !== 'passed') {
      add('run-before-merge', `${source} carries a Run-before-merge record that has not passed while its Untested line does not read run-before-merge`);
    }
  });
  // Merge holds records that differ between the bodies, as pullReviewHolds compares them before merge.
  if (read.length === 2 && !bodies.some(([, text]) => sentinel(text))
    && reads[0]?.assessed.postReady?.record !== reads[1]?.assessed.postReady?.record) {
    add('run-before-merge', `${savedSource} and ${publishedSource} carry different Run-before-merge records: publish the saved write-up again`);
  }
  for (const [source, text] of read) {
    if (kind === 'testing-gaps') {
      if (!testingGapsEligible(text, source)) {
        add('not-approvable', `${source} is not one valid review deferring nothing, first in its section, with disclosed testing gaps, no unclosed HTML comment and no fallback or owner skip line: an approval cannot cover it`);
      }
    } else if (kind === 'deferral') {
      const deferred = balancedDeferred(text, source);
      if (deferred === null) add('not-approvable', `${source} has no review line that balances`);
      else if (deferred === 0n) add('not-approvable', `${source} defers no finding`);
    } else if (kind === 'settings') {
      // Merging a body that defers nothing and discloses a line needs an approval of testing gaps.
      if (deferredFindings(readable(text), source) === 0n && disclosedLines(text, source).length > 0 && !testingGapsEligible(text, source)) {
        add('not-approvable', `${source} discloses Failed or Untested lines that no approval of testing gaps can cover`);
      }
    }
  }
  if (kind === 'settings' && settingsVerdict?.change !== 'held') {
    add('not-approvable', `the pull request holds no settings change past Tier 2 at ${head}`);
  }
  return findings;
}

// The first finding a Herdr job's ready or merge of `head` meets on the saved write-up and the published body, its
// detail the guard's refusal, or undefined where none holds.
/** @returns {ReadinessFinding | undefined} */
function publicationFinding(stage, head, bodies, approval, staleApproval) {
  const [[savedSource, saved], [publishedSource, publishedText]] = bodies;
  const finding = (reason, detail) => ({ reason, detail });
  // The saved write-up and the published body each name the one commit their review covered, and it is HEAD.
  const published = readable(publishedText);
  const lapse = reviewLapse(savedSource, reviewedCommit(readable(saved), savedSource), head)
    ?? reviewLapse(publishedSource, reviewedCommit(published, publishedSource), head);
  if (lapse) return finding('reviewed-commit', lapse);
  if (!hasPublishedReceipt(published)) return finding('receipt', `publishes nothing: ${publishedSource} carries no run-log receipt`);
  if (reviewRecord(saved, savedSource)?.block !== reviewRecord(publishedText, publishedSource)?.block) {
    return finding('review-record', `publishes nothing: ${recordMismatch(savedSource, publishedSource)}`);
  }
  if (stage !== 'merge') return undefined;
  // A merge of deferred findings needs both bodies' Failed and Untested lines and an approval of the
  // exact review and disclosed lines each body carries, at HEAD or carried for an owner approval of the identical change in this
  // pull request, and no merge passes where every body leaves a Failed or Untested line blank; a blank in one body
  // alone fails the approval, which both bodies must match. A merge deferring nothing needs each body's raw Review,
  // Failed and Untested lines to read as the guard reads them, naming the first that differs by its place, and its
  // Review block to be one plain review deferring nothing; its disclosed lines need approval of testing
  // gaps at HEAD naming this pull request, and clear bodies refuse an approval of testing gaps left at HEAD, which no
  // longer matches them. The run-before-merge sentinel never merges, approved or not.
  const conflict = bodies.map(([source, body]) => labelLineConflict(body, source)).find((refusal) => refusal !== undefined);
  if (bodies.some(([source, body]) => deferredFindings(readable(body), source) > 0n)) {
    try {
      for (const [source, body] of bodies) ['Failed', 'Untested'].forEach((label) => lineValues(readable(body), label, source));
    } catch {
      return finding('disclosure', 'merges nothing while a body deferring a finding lacks its Failed or Untested line');
    }
    if (bodies.every(([source, body]) => ['Failed', 'Untested'].some((label) => lineValues(readable(body), label, source).some(blankValue)))) {
      return finding('disclosure', 'merges nothing while a body deferring a finding leaves its Failed or Untested line blank');
    }
    const approved = approval();
    if (!bodies.every(([source, body]) => deferralCovered(body, source, approved))) {
      return finding('approval', "merges nothing while an owner-deferred finding lacks the owner's approval of that review at HEAD");
    }
  } else if (conflict) {
    return finding('label-line', `merges nothing while ${conflict}`);
  } else if (!bodies.every(([source, body]) => zeroDeferredReview(body, source))) {
    return finding('review-unsettled', 'merges nothing while a Review block it must judge is unreadable, unbalanced or unsettled');
  } else if (bodies.some(([source, body]) => disclosedLines(body, source).length > 0)) {
    const approved = approval();
    if (!bodies.every(([source, body]) => deferralCovered(body, source, approved))) {
      return finding('approval', 'merges nothing while a disclosed Failed or Untested line lacks approval of that review at HEAD');
    }
  } else if (staleApproval()?.count === 0n) {
    return finding('approval', 'merges nothing while the approval of testing gaps at HEAD no longer matches its review');
  }
  if (bodies.some(([, body]) => RUN_BEFORE_MERGE_SENTINEL.test(readable(body)))) {
    return finding('run-before-merge', 'merges nothing while an Untested line still reads run-before-merge');
  }
  return undefined;
}

/** @typedef {{ worktree: string, card: number, repositoryId: string, runStart: string, contractHold?: () => string }} CodexDeliveryBinding `contractHold` is a pinned job's: why it may only withdraw, or '' */
/** @typedef {{ env?: NodeJS.ProcessEnv, exec?, git?, platform?: NodeJS.Platform, exists?: typeof existsSync, executable?: (path: string) => boolean, listHooks?: (folder: string) => { name: string, file: boolean, executable?: boolean }[] }} PublicationObservations */
/** @typedef {PublicationObservations & { boundCard?, coordinated?: boolean, appJob?, codexHerdr?: CodexDeliveryBinding, bound?: { repositoryId: string, worktree: () => string }, completeCard?: boolean, pinnedPull?: { number: string, head?: string }, pinnedSource?: string, undo?: boolean, cwd, repository?: string }} PublicationOptions */

// The guard keeps a run session's publish in its own checkout and origin and its push on its own branch, and refuses a
// ready, a merge or a direct push to main while the card carries show-me-first; a Herdr job's ready, merge and direct
// push also need the head its review named, its merge of deferred findings an approval at HEAD or an owner approval carried
// to it (deferralApprovalFor) of that review and its disclosed Failed and Untested lines, its merge deferring nothing its
// label lines read as plain text shows them and a valid Review block, approval of testing gaps at HEAD for
// any disclosed line and none at HEAD for clear bodies, its merge no Untested line reading run-before-merge, and its
// ready and merge of a settings change past Tier 2 the owner's approval at HEAD (pullSettingsRefusal judges every other
// session's), and, judged last, its ready and merge a pinned pull request open from job/<card> of origin into main with
// no auto-merge request or merge-queue entry (pullDeliveryConflict). The write-up checks are approvalReadiness's. `cwd` is the directory the publish runs in, and an injected `git` receives it as its second argument. Given
// `repository`, the owner/name a home ready or merge names, gh acts on that repository and `cwd`'s origin must be it.
// A pinned Codex job's ready, merge and direct push also need its `contractHold` to be empty.
// Withdrawal to draft, a ready whose `undo` is true as gh reads its final --undo, need not satisfy the publication policy.
/** @type {(kind, segment, options: PublicationOptions) => string} */
export function publishCheck(kind, segment, options) {
  return publicationDecision(kind, segment, options);
}

// The git and gh runners a publish reads with in `cwd`: an injected `git` receives `cwd` as its second argument, and
// otherwise git runs past replacement objects for a Herdr job; given `repository`, the owner/name a home form names, gh
// acts on it on github.com.
/** @param {{ cwd?: string, env?: NodeJS.ProcessEnv, git?: (args: string[], cwd?: string) => string, exec?: (args: string[]) => string, platform?: NodeJS.Platform, exists?: typeof existsSync, repository?: string, herdr?: boolean, strictUtf8?: boolean }} options */
export function publicationRunners({ cwd, env = process.env, git, exec, platform = process.platform, exists = existsSync, repository, herdr = false, strictUtf8 = false }) {
  const lookup = { platform, env, exists };
  return {
    git: git ? (args) => git(args, cwd) : defaultRunner(gitExecutable(lookup), 'git.exe', { cwd, env: herdr ? { ...env, GIT_NO_REPLACE_OBJECTS: '1' } : env }),
    exec: exec ?? defaultRunner(ghExecutable(lookup), 'gh.exe', {
      cwd, env: repository === undefined ? env : { ...env, GH_HOST: 'github.com', GH_REPO: `github.com/${repository}` }, strictUtf8,
    }),
  };
}

// A placed Claude job needs its inherited github.com host to claim. Only an own-branch push or an explicit Home
// form supplies the job here. Its marks grant no authority over the checkout, origin or reviewed head.
/** @param {NodeJS.ProcessEnv} env @param {Pick<PublicationOptions, 'coordinated' | 'boundCard' | 'bound'> | null} job */
export function publicationOverride(env, job) {
  if (env.GH_REPO !== undefined) return 'GH_REPO';
  if (env.GH_HOST === undefined) return undefined;
  if (job?.coordinated && job.boundCard && job.bound?.repositoryId && workerMarks(env)) return undefined;
  return 'GH_HOST';
}

/** @param {string} kind @param {string} segment @param {PublicationOptions} options @returns {string} */
function publicationDecision(kind, segment, options) {
  const { boundCard, coordinated = false, appJob, codexHerdr, bound, completeCard = false, pinnedPull, pinnedSource,
    undo = false, env = process.env, exec, git, platform = process.platform, exists = existsSync, executable = isExecutable, listHooks = readHooks, cwd,
    repository } = options;
  const refuse = (why) => `${REFUSAL}${why}`;
  // A Herdr job's direct push to main is its mark's one form. Every other push must land on its own branch of origin.
  const direct = kind === 'push' && (codexHerdr ? pinnedSource !== undefined : coordinated && segment === 'git push origin HEAD:main');
  const workerRoute = kind === 'push' ? !direct : repository !== undefined;
  const named = publicationOverride(env, workerRoute ? options : null);
  if (named) return refuse(`publishes nothing with ${named} set: gh would act on what it names, not on origin`);
  try {
    const herdr = coordinated || !!codexHerdr;
    const runners = publicationRunners({ cwd, env, git, exec, platform, exists, repository, herdr, strictUtf8: !!codexHerdr });
    if (codexHerdr) {
      try {
        const top = runners.git(['rev-parse', '--show-toplevel']).replace(/\r?\n$/, '');
        if (realpathSync.native(top) !== codexHerdr.worktree) return refuse('publishes only from its bound worktree');
      } catch {
        return refuse('could not verify its bound worktree');
      }
    }
    // An unbound draft needs no card, so only gh judges where it opens.
    let card = '';
    if (kind !== 'create' || boundCard !== undefined || appJob || codexHerdr) {
      const head = runners.git(appJob ? ['symbolic-ref', '--quiet', 'HEAD'] : ['symbolic-ref', '--quiet', '--short', 'HEAD']).trim();
      if (appJob && head !== `refs/heads/job/${appJob.card}`) return refuse('publishes only its bound card');
      card = appJob ? String(appJob.card) : /^job\/([1-9]\d*)$/.exec(head)?.[1] ?? '';
      if (!card) return refuse(`publishes only from a job branch, and HEAD is ${JSON.stringify(head)}`);
      if ((boundCard !== undefined && card !== boundCard) || (codexHerdr && card !== String(codexHerdr.card))) {
        return refuse('publishes only its bound card');
      }
    }
    if (kind === 'push' && !direct) {
      const words = segment.split(/\s+/);
      const args = words.slice(words.indexOf('push') + 1);
      const [remote, ...refspecs] = args.filter((word) => !word.startsWith('-'));
      if (refspecs.some((refspec) => refspec.startsWith('+'))) {
        return refuse('pushes no forced refspec: a leading + overwrites the branch like --force (use --force-with-lease)');
      }
      const own = [`job/${card}`, `refs/heads/job/${card}`];
      const mainForm = codexHerdr ? ' or main as `git push --no-follow-tags origin <squash>^{object}:refs/heads/main`'
        : coordinated ? ' or main as `git push origin HEAD:main`' : '';
      const elsewhere = refuse(`pushes only its own branch job/${card} to origin, naming ${own.join(', ')} or HEAD as the destination${mainForm}`);
      // Without a colon a refspec names its source as the destination too; an empty source deletes the destination.
      const lands = (refspec) => (refspec.includes(':') ? !refspec.startsWith(':') && own.includes(refspec.slice(refspec.lastIndexOf(':') + 1)) : refspec === 'HEAD' || own.includes(refspec));
      if (args.some((word) => /^(?:--all|--mirror|--delete|-d|--prune|--tags|--follow-tags|--repo(?:=.*)?)$/.test(word)) || (remote !== undefined && remote !== 'origin')) return elsewhere;
      if (!refspecs.every(lands)) return elsewhere;
      if (refspecs.length === 0) {
        // Git names the remote branch a push with no destination goes to, and exits 128 where none is set.
        let target;
        try {
          target = runners.git(['rev-parse', '--abbrev-ref', '@{push}']).trim();
        } catch (error) {
          if (/** @type {{ status?: number | null }} */ (error).status !== 128) throw error;
        }
        if (target !== `origin/job/${card}`) return elsewhere;
      }
    }
    if (appJob && !codexHerdr) {
      try {
        const topLevel = runners.git(['rev-parse', '--show-toplevel']).replace(/\r?\n$/, '');
        if (realpathSync.native(topLevel) !== appJob.worktree) return refuse('publishes only from its bound worktree');
      } catch {
        return refuse('could not verify its bound worktree');
      }
    }
    if (bound) {
      try {
        const topLevel = runners.git(['rev-parse', '--show-toplevel']).replace(/\r?\n$/, '');
        if (longRealpath(topLevel) !== longRealpath(bound.worktree())) return refuse('publishes only from its registered job checkout');
      } catch {
        return refuse('could not verify its registered job checkout');
      }
    }
    const origin = originRepository(runners);
    if (codexHerdr && origin.id !== codexHerdr.repositoryId) return refuse('publishes only in its bound origin repository');
    if (bound && origin.id !== bound.repositoryId) return refuse('publishes only in its bound origin repository');
    if (repository !== undefined) {
      if (origin.nameWithOwner.toLowerCase() !== repository.toLowerCase()) {
        return refuse(`publishes only in the named repository ${repository}, and the worktree's origin is ${origin.nameWithOwner}`);
      }
    } else {
      const acting = JSON.parse(runners.exec(['repo', 'view', '--json', 'id']));
      if (acting?.id !== origin.id) return refuse(`publishes only where gh acts on origin, ${origin.nameWithOwner}, and here it acts on ${JSON.stringify(acting?.id)}`);
    }
    if (kind === 'push') {
      // Git exits 1 with no output where the key is unset; any other failure refuses.
      let refspecs = '';
      try {
        refspecs = runners.git(['config', '--get-all', 'remote.origin.push']).trim();
      } catch (error) {
        if (/** @type {{ status?: number | null }} */ (error).status !== 1) throw error;
      }
      if (refspecs) return refuse(`pushes nothing while remote.origin.push is set, since it can send the push to another branch: ${refspecs.split(/\r?\n/).join(', ')}`);
    }
    // Taking a pull request back to draft reads no card or write-up, so work can always be withdrawn, whatever holds it.
    if (kind === 'create' || (kind === 'push' && !direct) || (kind === 'ready' && undo)) return '';
    const hold = codexHerdr?.contractHold?.();
    if (hold) return refuse(`publishes nothing: ${hold}`);
    // The saved write-up sits in the worklog of the worktree top, wherever in the worktree the publish runs.
    const reviewBase = () => (codexHerdr ? codexHerdr.worktree : runners.git(['rev-parse', '--show-toplevel']).replace(/\r?\n$/, ''));
    let heldAction = `${kind === 'ready' ? 'marks ready' : 'merges'} nothing while a wait reason holds for HEAD`;
    let pinned;
    if (direct) {
      const shown = squashedVersion(runners.git);
      if ('why' in shown && shown.why !== undefined) return refuse(`pushes main only as the one commit deliver.md squashes from the version it showed: ${shown.why}`);
      if (pinnedSource !== undefined && (!('squash' in shown) || shown.squash !== pinnedSource)) {
        return refuse('pushes main only when the literal source object matches the checked-out squash');
      }
      const ungated = gateLapse(runners.git, { platform, executable, listHooks });
      if (ungated !== undefined) return refuse(`pushes main only where the pre-push hook on the remote's main judges it: ${ungated}`);
      // The saved write-up of the version the squash was made from names that version as the one its review covered.
      const lapse = reviewLapse(SAVED_WRITE_UP, reviewedCommit(readable(savedWriteUp(card, reviewBase(), shown.head)), SAVED_WRITE_UP), shown.head);
      if (lapse) return refuse(lapse);
      heldAction = `pushes nothing to main while a wait reason holds for ${shown.head}`;
    } else if (herdr) {
      const { number, head } = /** @type {NonNullable<typeof pinnedPull>} */ (pinnedPull);
      const pr = readPinnedPull(number, origin, runners.exec);
      pinned = pr;
      if (!isText(pr.headRefOid) || !COMMIT.test(pr.headRefOid) || (head !== undefined && pr.headRefOid !== head)) {
        return refuse(`acts only on a pull request with a matching full head commit: #${number} has a different or unreadable head`);
      }
      const localHead = runners.git(['rev-parse', 'HEAD']).trim();
      if (pr.headRefOid !== localHead) throw new Error(`pull request #${number} head ${pr.headRefOid} does not match the checked HEAD ${localHead}`);
      const publishedSource = `the published body of pull request #${number}`;
      const [finding] = approvalReadiness({
        stage: /** @type {'ready' | 'merge'} */ (kind), head: localHead,
        saved: [SAVED_WRITE_UP, savedWriteUp(card, reviewBase(), localHead)],
        published: [publishedSource, decodeReviewText(publishedBody(number, runners.exec).body, publishedSource)],
        approval: () => deferralApprovalFor(localHead, card, number, { git: runners.git, exec: runners.exec, repository: origin }),
        staleApproval: () => readDeferralApproval(localHead, { exec: runners.exec, repository: origin }),
      });
      if (finding !== undefined) return refuse(finding.detail);
      // HEAD's settings change past Tier 2 needs the owner's approval at HEAD of fetched main's policy; the merge is
      // pinned to HEAD, so GitHub refuses it where the head has moved since this judgement.
      if (settingsOwed(localHead, { git: runners.git, exec: runners.exec, repository: () => origin })) {
        return refuse(`${kind === 'ready' ? 'marks ready' : 'merges'} nothing while HEAD holds a settings change past Tier 2 that the owner's approval at HEAD does not cover`);
      }
    }
    let read;
    try {
      read = readCard(card, { exec: runners.exec, repository: origin, complete: completeCard || !!codexHerdr });
    } catch (error) {
      return refuse(`could not read card ${card}: ${/** @type {Error} */ (error).message}`);
    }
    if (cardMarked(card, read.issue)) return refuse(`${heldAction}: ${SHOW_FIRST}`);
    // Only after every other check passed: an open pull request of job/<card> into main with nothing set to merge it.
    const conflict = pinned === undefined ? undefined : pullDeliveryConflict(pinned, card, origin.id);
    return conflict === undefined ? '' : refuse(conflict.detail);
  } catch (error) {
    return refuse(`publishes nothing: ${/** @type {Error} */ (error).message}`);
  }
}
