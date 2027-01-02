#!/usr/bin/env node
// coordinator.mjs: the tools of a project's coordinator, run from the repository root.
//
//   node scripts/coordinator.mjs open --login <GitHub login> [--runtime <claude|codex|antigravity>]
//   node scripts/coordinator.mjs open [--runtime <claude|codex|antigravity>]
//   node scripts/coordinator.mjs check-enrollment --project <name>
//   node scripts/coordinator.mjs check-worker --project <name> --machine <machine> --home <absolute Home folder on that machine>
//   node scripts/coordinator.mjs prepare-worker --project <name> <card>
//   node scripts/coordinator.mjs cards [--project <name>] --login <GitHub login>
//   node scripts/coordinator.mjs unfinished [--project <name>] --login <GitHub login>
//   node scripts/coordinator.mjs start [--project <name>] <card> --login <GitHub login> [--runtime <claude|codex>] [--model <model> --effort <effort>]
//   node scripts/coordinator.mjs follow-main [--project <name>] <local-oid> <fetched-oid>
//   node scripts/coordinator.mjs bind-job
//   node scripts/coordinator.mjs forward [--project <name>] [--retry]
//   node scripts/coordinator.mjs forward-watch [--project <name>] --coordinator <address> --space <space id>
//   node scripts/coordinator.mjs launch --runtime <claude|antigravity> --login <GitHub login> --model <model> --effort <effort>
//   node scripts/coordinator.mjs launch --runtime codex --login <GitHub login>
//   node scripts/coordinator.mjs launch-job [NAME=value...] <program> [argument...]
//   node scripts/coordinator.mjs forward --login <GitHub login>
//   node scripts/coordinator.mjs reconcile [--project <name>] --login <GitHub login>
//   node scripts/coordinator.mjs batch <id>
//   node scripts/coordinator.mjs ack <id>
//   node scripts/coordinator.mjs wake
//   node scripts/coordinator.mjs sweep [--project <name>]
//
// `check-enrollment` reports prerequisites for a listed project in the home's integration checkout.
// `check-worker`, run from the same checkout on Linux or macOS, prints one JSON line saying whether a connected machine is ready
// for Claude Code jobs of a coordinated project: exit 0 ready, or 1 with the first check that failed. It only reads.
// The worker's Home may be ahead of or behind this Home's reviewed commit where the two differ in no script, hook, permission, seat,
// setting, project list, or ignore or attribute file but a Codex seat's model or effort, and this Home's fetched `origin/main` holds the
// worker's commit.
// `prepare-worker`, run from the same checkout on Linux or macOS, prepares card <card> of a coordinated project on the worker machine the
// lead file places it on. It makes or reuses a read-only copy of the Home's reviewed commit in that worker's Home, under
// `.git/fabraik-workflow`, and lets that copy decide. It fetches `origin/main` of that Home and of the project's clone there, and moves no
// branch. It prints one JSON line: exit 0 ready, with the reviewed commit, the one the worker's Home is at and the clone's fetched `main`, or
// 1 with one `code`:
//   platform       this machine or the worker is neither Linux nor macOS, or the worker has no Git 2.45 or later in /usr/bin, /bin,
//                  /usr/local/bin or /opt/homebrew/bin
//   lead           the lead file cannot be read, places the project on no worker, or gives that worker no `home`; `machine` is null where it
//                  names no machine
//   reviewed-home  the Home's reviewed commit cannot be read, turns Herdr off, does not run Claude Code, or does not coordinate the project
//                  with a repositoryId, a portable name and the path projects/<name>; or the Home's `origin` is no GitHub address over
//                  HTTPS or SSH, or holds a credential
//   capability     the reviewed commit does not declare `worker-job`
//   worker         the worker could not be asked, or its reply failed a check
//   github-cli     `gh` does not start from those four folders on the worker
//   home-fetch     `main` could not be fetched into the worker's Home from this Home's `origin`, or that Home's Git storage is linked,
//                  borrowed or relocated
//   home-commit    the worker's Home is not its own checkout on `main`, its fetched `origin/main` does not hold both its commit and the
//                  reviewed one, or this Home's fetched `origin/main` does not hold its commit; where the worker is newer, fetch here first
//   home-differs   a script, hook, permission, seat, setting, project list, or ignore or attribute file could not be verified in the worker's
//                  Home
//   home-changed   the worker's Home has changes or a submodule, or could not be read completely
//   pin-damaged    what stands in the copy's place is not an intact read-only copy; run it again if another preparation was under way,
//                  else a person must remove it
//   pin-failed     no verified copy could be made
//   clone          the project's clone in the worker's Home is not its own real folder, or fails the check a job's own startup makes of it,
//                  or its `origin` is not the listed GitHub repository
//   destination    the job's folder worktrees/<project>/job-<card> is already there, or a folder above it is a link or no folder
//   branch         the clone has a branch `job/<card>`, one below it, or one named `job`
//   npm-scripts    the worker's Claude Code settings do not turn npm install scripts off, or one of those files cannot be read
//   clone-fetch    `main` could not be fetched into the clone from its `origin`, or its Git storage is linked, borrowed or relocated
//   internal       the worker met an unexpected error
// The other `--project <name>` commands select an enrolled project from that checkout.
// `cards`, `unfinished` and `start` use that project's board under the home's own Coordinator. `start` refuses while the project's
// own space runs a Coordinator, and refuses a Codex job. `sweep` checks the clone before reading its GitHub delivery evidence.
//
// With live supervision, `wake` queues a Ready signal. Otherwise it sends the original fixed line, with no tracker request.
// `forward --login` observes native events and dispatches `reconcile` from verified code. The Coordinator reads a judgment
// revision through `batch` and confirms that exact revision with `ack`. A stale revision returns 4. `open`
// opens the coordinator as a Coordinator tab in the project's Herdr space. The login-less route, Herdr's chooser's and the
// queue panel's, uses the signed-in GitHub login; `open` alone opens the runtime saved as the project's default. `sweep`, run from the verified Coordinator, checks completed local jobs and retires their
// exact native records and panes. A project sweep also asks its placed worker to retire verified merged Claude jobs,
// keeping remote panes open. `cards` prints the startable Ready cards in build order,
// then each omitted Ready item and its board reason from the same read.
// `unfinished` prints each job whose card has a local branch job/N, a job worktree or an open draft pull request,
// one `#N <verdict>: <detail>` line in card order: running, held, elsewhere, stopped or continue. A held closed card's detail
// includes its sweep class. For a project the lead file places on a worker it also prints that project's live jobs there, by
// their addresses, and the jobs are unknown while that worker cannot be read. `start` starts card <card>'s job as a
// kept runtime session running the resume skill, in its own tab `job <card>`, as an hc child of the terminal it runs in.
// A fresh job uses the requested runtime, else its named model's runtime, else fetched main's `defaultJobRuntime`,
// else the live Coordinator's runtime, or under an Antigravity Coordinator Claude Code, or Codex where Claude Code is not
// installed. It runs on a named model and effort, else Claude on fetched main's coordinator model and effort (opus at medium
// where that coordinator is Antigravity, or is Codex with a model `CODEX_MODELS` lists) and Codex on its own settings. An existing session or live stopped job keeps its runtime and its recorded model and effort. Codex requires
// verified native hooks and a native Codex from a version-addressed mise install or the root-owned openai-codex package.
// `start` refuses a card whose job session
// still runs, an unfinished job whose verdict is not continue or stopped, and one that would take more running places than the
// cap allows: a job waiting on the owner takes none, nor does a job of another machine. The cap, the worker machines and the machine
// each project is placed on come from the machine's lead file, and one that places a project the home does not list, or on a machine
// that is no worker, refuses. `start --project` starts a project placed on a worker there: a fresh Claude Code job only, with `--login`
// naming the GitHub account the worker is signed in to, after preparing the worker as `prepare-worker` does. It keeps a launch journal in
// the machine's state folder until the job is proven running or Herdr refused the launch; while one stands, no start of that card runs.
// Where the card's job terminal is kept but its Claude is gone, as after a restart, `start` resumes the recorded session from
// its transcript under {CLAUDE_CONFIG_DIR or ~/.claude}/projects, or prints why it cannot and starts nothing.
// `follow-main` takes the cap lock to fast-forward the sole Coordinator's clean, idle project root at the stated full
// commit IDs. It reports one line and exits 0 when advanced or already current, 1 when unavailable or unauthorized,
// 2 for invalid arguments (usage on stderr), or 7 for a verified hold. On the worker machines the lead file names, any
// job record of a project the home coordinates and any unknown worker hold the home, and a project's own job records and the
// worker it is placed on, where that one is unknown, hold the project.
// `cards`, `unfinished` and `start` read GitHub through `ghExec`; when GitHub refuses a read for quota they make no further read,
// print `GitHub refused a coordinator tracker read for quota; repeat it after <ISO>.` and end with exit 6, without waiting or
// repeating. `bind-job` reads back the host's binding for the current Codex Herdr job. `forward-watch` verifies its own live
// record and the Coordinator's current identity before sending scoped job stop notices from Herdr events. It prints
// `forward-ready` after a validated snapshot and reconnects on stream failure. `forward`, run from the sole Coordinator,
// starts or reuses a verified watcher in the project's `job notes` tab. `--retry` replaces its verified finished failed watcher.
// `launch` runs the coordinator in this terminal, the program a Windows Coordinator tab runs, and
// ends with the runtime's exit status, or 1 where the runtime did not run or a signal ended it. `launch-job` runs <program> in this
// terminal with the leading NAME=value words set in its environment, the command a Windows job tab runs, and ends the same way.
//
// Exit 0 done; for `unfinished`, the list is complete. 1: it could not (the reason is on stdout); for `unfinished`, a read failed
// and the unfinished jobs are unknown, with no verdict printed; for `forward-watch`, recovery was exhausted, or identity
// verification or delivery failed. For `forward`, exit 0 means verified ready or verified empty after a watcher failure,
// 1 means supervision refused or the live inventory was unreadable, and 4 means watcher unavailable with confirmed live jobs.
// 3: the Herdr add-on is off on fetched main. 4 also means `wake` found no coordinator or `sweep` reports a hold
// (the reason is on stdout). 5: a Coordinator tab is already open. 6: GitHub refused a tracker read for quota
// (`cards`, `unfinished`, `start`): the line names the reset, and nothing was listed or started. 2: any other argument shape, refused
// before any call with the usage line on stderr.

import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { join } from 'node:path';
import { configuredTracker } from './lib/board.mjs';
import { classifyCard, homeConfigPreflight, runCommand } from './lib/closeout-cleanup.mjs';
import { gitEnvironment, longRealpath, MANIFEST_PATH, readManifest } from './lib/factory-sync.mjs';
import { isGitHubLogin, readGitHubLogin, runGh } from './lib/gh-exec.mjs';
import { checkableProjectName, coordinatedHomeProjects, listedProjects, localHomeProject, readEnrollmentProject, workingHome } from './lib/home-project.mjs';
import { sameFolder } from './lib/job-cards.mjs';
import { defaultRunner } from './lib/merge-evidence.mjs';
import { gitExecutable } from './lib/posix-shell.mjs';
import { proveCodexRecord } from './lib/process-inspection.mjs';
import { reconcileCoordinator, reconciliationBatch, monitorCoordinator, V4_UUID, checkEnrollment, checkWorker, chooseCodexHome, ENVIRONMENT_WORD, followMain, forwardAuthentication, forwardNotes, FULL_COMMIT, herdrCommand, launchCoordinator, launchJob, listCards, listUnfinished, openCoordinator, parseWorkerCheck, parseWorkerPreparation, pinCodexExecutable, prepareWorker, queryCodexPackage, readMiseCodex, readReviewedHome, requirePackagedCodex, requireResponderIdentity, selectCodex, startForwarder, startJob, sweepCoordinator, wakeCoordinator } from './lib/coordinator.mjs';
import { observeCodexBinding, readLiveCodexBinding } from './lib/herdr-binding.mjs';
import { lockMachineCap } from './lib/cap-lock.mjs';
import { leadFilePath, readFleet, readLead } from './lib/settings-state.mjs';
import { COORDINATOR_RUNTIMES, EFFORT_LEVELS, LOCAL_HERDR_TERMINAL, MODEL_NAME, readJobChoice, RUNTIMES } from './lib/runtimes.mjs';
import { repositoryRoot } from './pre-approved-run.mjs';

const USAGE = 'usage: node scripts/coordinator.mjs open --login <GitHub login> [--runtime <claude|codex|antigravity>] | open [--runtime <claude|codex|antigravity>] | check-enrollment --project <name> | check-worker --project <name> --machine <machine> --home <absolute Home folder on that machine> | prepare-worker --project <name> <card> | cards [--project <name>] --login <GitHub login> | unfinished [--project <name>] --login <GitHub login> | start [--project <name>] <card> --login <GitHub login> [--runtime <claude|codex>] [--model <model> --effort <effort>] | follow-main [--project <name>] <local-oid> <fetched-oid> (0 advanced/current, 1 unavailable/unauthorized, 2 invalid usage, 7 verified hold) | bind-job | forward [--project <name>] [--retry] | forward-watch [--project <name>] --coordinator <address> --space <space id> | launch --runtime <claude|antigravity> --login <GitHub login> --model <model> --effort <effort> | launch --runtime codex --login <GitHub login> | launch-job [NAME=value...] <program> [argument...] | sweep [--project <name>] | forward --login <GitHub login> | reconcile [--project <name>] --login <GitHub login> | batch <id> | ack <id> | wake';
const LOGIN = /^[A-Za-z0-9-]{1,39}$/;
const CARD = /^[1-9]\d*$/;
const SPACE = /^[A-Za-z0-9_-]+$/;
// One start can hold the cap lock through a slow worker's replies, and another project's start waits for it rather than being refused.
const START_LOCK_WAIT_MS = 90_000;
// The subcommands a home runs for an enrolled project, which take `--project <name>` straight after the subcommand.
const PROJECT_COMMANDS = ['start', 'cards', 'unfinished', 'forward', 'forward-watch', 'follow-main', 'sweep', 'reconcile'];
const CODEX_HOOK_CONFIG = '.codex/hooks.json';
const CODEX_GIT_GUARD = '.codex/hooks/block-unsafe-git.mjs';
const CODEX_QUESTION_HOOK = '.codex/hooks/owner-menu.mjs';

function installedFile(root, path) {
  const file = join(root, path);
  // eslint-disable-next-line no-restricted-syntax -- plain realpath: trust, self-check that the file is its own physical path
  if (!lstatSync(file).isFile() || realpathSync(file) !== file) throw new Error(`${path} must be a canonical regular file`);
  return file;
}

// This connection only initializes and makes one read request. It never starts a thread or a turn. It runs under
// `codexHome`, which `initialize` must report back. The responder check runs on the reply, while the app-server is still
// alive, and its refusal is returned for the caller to raise in order.
/** @param {'hooks/list' | 'thread/items/list'} request
 * @param {{ cwds: string[] } | { threadId: string, limit: number }} params
 * @param {{ executable: string, release: string }} pin
 * @param {string} codexHome
 * @returns {Promise<{ reply: { data?: unknown, nextCursor?: unknown }, responder: Error | undefined }>} */
async function readNativeAppServer(root, request, params, pin, codexHome) {
  const client = request === 'hooks/list' ? 'fabraik-hook-inspection' : 'fabraik-claim-history';
  const child = spawn(pin.executable, ['app-server', '--listen', 'stdio://'], { cwd: root, env: { ...process.env, CODEX_HOME: codexHome }, stdio: ['pipe', 'pipe', 'ignore'] });
  const closed = new Promise((resolve) => child.once('close', (code, signal) => resolve({ code, signal })));
  const exitCause = ({ code, signal }) => `app-server exited with ${signal ?? `code ${code}`}`;
  const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
  let timer;
  let result;
  let killed;
  let userAgent;
  try {
    result = await new Promise((resolve, reject) => {
      let method = 'initialize';
      let id = 1;
      let buffered = '';
      let bytes = 0;
      const decoder = new TextDecoder('utf-8', { fatal: true });
      timer = setTimeout(() => reject(new Error(`app-server timed out waiting for ${method}`)), 5_000);
      child.once('error', reject);
      child.stdin.on('error', reject);
      child.stdout.on('error', reject);
      void closed.then((exit) => reject(new Error(`${exitCause(exit)} while waiting for ${method}`)));
      child.stdout.on('data', (chunk) => {
        try {
          bytes += chunk.length;
          if (bytes > 1024 * 1024) throw new Error(`app-server ${request === 'hooks/list' ? 'hook inventory' : 'claim history'} exceeded 1 MiB`);
          const lines = (buffered + decoder.decode(chunk, { stream: true })).split('\n');
          buffered = lines.pop() ?? '';
          for (const line of lines) {
            const message = JSON.parse(line);
            if (typeof message?.method === 'string' && !('id' in message)) continue;
            if (message?.id !== id || typeof message.method !== 'undefined') throw new Error(`app-server returned an unexpected ${method} response`);
            if ('error' in message) throw new Error(`app-server ${method} failed with code ${message.error?.code ?? 'unknown'}`);
            const reply = message.result;
            if (!reply || typeof reply !== 'object' || Array.isArray(reply)) throw new Error(`app-server ${method} returned no result object`);
            if (method === request) {
              let responder;
              try {
                requireResponderIdentity({ pid: child.pid, executable: pin.executable, release: pin.release, client, userAgent });
              } catch (error) {
                responder = /** @type {Error} */ (error);
              }
              resolve({ reply, responder });
              return;
            }
            if (![reply.userAgent, reply.codexHome, reply.platformFamily, reply.platformOs].every((value) => typeof value === 'string' && value)) {
              throw new Error('app-server initialize returned incomplete server information');
            }
            if (reply.codexHome !== codexHome) throw new Error(`app-server used Codex home ${reply.codexHome}, not ${codexHome}`);
            userAgent = reply.userAgent;
            method = request;
            id = 2;
            send({ method: 'initialized' });
            send({ id, method, params });
          }
        } catch (error) {
          reject(error);
        }
      });
      send({ id, method, params: { clientInfo: { name: client, version: '1' }, capabilities: { experimentalApi: true } } });
    });
  } finally {
    clearTimeout(timer);
    child.stdin.destroy();
    child.stdout.destroy();
    killed = child.kill('SIGKILL');
    await closed;
  }
  const exit = await closed;
  if (exit.code !== 0 && !(killed && exit.signal === 'SIGKILL')) throw new Error(exitCause(exit));
  return result;
}

/** @returns {Promise<import('./lib/coordinator.mjs').CodexHookPreflight>} */
async function checkCodexHooks({ root }) {
  try {
    if (process.platform !== 'linux') throw new Error('Codex Herdr jobs require Linux');
    // eslint-disable-next-line no-restricted-syntax -- plain realpath: trust, self-check that the integration root is canonical
    if (realpathSync(root) !== root) throw new Error('the integration root is not canonical');
    installedFile(root, MANIFEST_PATH);
    const { entries } = readManifest(root);
    for (const path of [CODEX_HOOK_CONFIG, CODEX_GIT_GUARD, CODEX_QUESTION_HOOK]) {
      const file = installedFile(root, path);
      const entry = entries.find((candidate) => candidate.path === path);
      if (!entry || 'region' in entry) throw new Error(`${path} has no whole-file entry in ${MANIFEST_PATH}`);
      if (createHash('sha256').update(readFileSync(file)).digest('hex') !== entry.sha256) throw new Error(`${path} differs from ${MANIFEST_PATH}`);
    }
    const mise = (args) => execFileSync('mise', args, {
      cwd: root, env: { ...process.env, MISE_OFFLINE: '1' }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 5_000, killSignal: 'SIGKILL', maxBuffer: 4 * 1024,
    }).trim();
    const which = () => readMiseCodex((args) => mise(args));
    const queryPackage = () => {
      const { files, query } = queryCodexPackage({ run: (file, args, options) => execFileSync(file, args, { ...options, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) });
      return requirePackagedCodex(files, query);
    };
    const selected = selectCodex({ which, findRelease: (release) => mise(['where', `codex@${release}`]), queryPackage });
    const pin = pinCodexExecutable(selected.executable, selected.release);
    const accountHome = () => {
      try {
        return execFileSync('omarchy-agent-account-home', ['codex'], {
          encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 5_000, killSignal: 'SIGKILL', maxBuffer: 4 * 1024,
        }).trim();
      } catch (error) {
        if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return null;
        throw error;
      }
    };
    const codexHome = chooseCodexHome(process.env, homedir(), accountHome);
    const { reply: { data }, responder } = await readNativeAppServer(root, 'hooks/list', { cwds: [root] }, pin, codexHome);
    if (!Array.isArray(data) || data.length !== 1 || data[0]?.cwd !== root) throw new Error('hooks/list did not report exactly the integration root');
    const { hooks, errors } = data[0];
    if (!Array.isArray(hooks) || !Array.isArray(errors)) throw new Error('hooks/list returned an incomplete inventory');
    if (errors.length > 0) throw new Error('hooks/list could not read every configured hook');

    const projectSource = join(root, CODEX_HOOK_CONFIG);
    const expected = [
      { label: 'project Bash guard', key: `${projectSource}:pre_tool_use:0:0`, sourcePath: projectSource, source: 'project', eventName: 'preToolUse',
        matcher: 'Bash', command: 'node "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.codex/hooks/block-unsafe-git.mjs"' },
      { label: 'project Codex question hook', key: `${projectSource}:pre_tool_use:2:0`, sourcePath: projectSource, source: 'project', eventName: 'preToolUse',
        matcher: '^request_user_input$', timeoutSec: 86_400,
        command: 'node "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.codex/hooks/owner-menu.mjs"' },
    ];
    for (const hook of hooks) {
      if (typeof hook?.key !== 'string' || !hook.key || typeof hook.enabled !== 'boolean'
        || !['managed', 'trusted', 'untrusted', 'modified'].includes(hook.trustStatus)) throw new Error('hooks/list returned a malformed registration');
    }
    for (const { label, ...registration } of expected) {
      const matches = hooks.filter((hook) => hook.key === registration.key || (hook.eventName === registration.eventName
        && hook.sourcePath === registration.sourcePath && hook.matcher === registration.matcher));
      if (matches.length !== 1) throw new Error(`hooks/list reported ${matches.length} registrations for the ${label}`);
      const [hook] = matches;
      if (hook.handlerType !== 'command' || hook.async !== false
        || Object.entries(registration).some(([key, value]) => hook[key] !== value)) throw new Error(`the ${label} differs from the required registration`);
      if (!hook.enabled || hook.trustStatus !== 'trusted') throw new Error(`the ${label} is ${hook.enabled ? hook.trustStatus : 'disabled'}`);
    }
    const prompting = hooks.find((hook) => hook.enabled && ['untrusted', 'modified'].includes(hook.trustStatus));
    if (prompting) throw new Error(`enabled registration ${prompting.key} is ${prompting.trustStatus}`);
    if (responder) throw responder;
    pin.verifyExecutable();
    return { status: 'ready', executable: pin.executable, release: pin.release, codexHome, verifyExecutable: pin.verifyExecutable };
  } catch (error) {
    throw new Error(`Codex native hook preflight failed. ${/** @type {Error} */ (error).message}. Inspect /hooks in Codex for the exact definitions.`);
  }
}

/** @param {{ root: string, threadId: string }} options
 * @param {import('./lib/coordinator.mjs').CodexHookPreflight} preflight */
async function readCodexClaimHistory({ root, threadId }, preflight) {
  const limit = 20;
  preflight.verifyExecutable();
  const { reply: { data, nextCursor }, responder } = await readNativeAppServer(root, 'thread/items/list', { threadId, limit }, preflight, preflight.codexHome);
  if (responder) throw responder;
  preflight.verifyExecutable();
  if (!Array.isArray(data) || data.length > limit || nextCursor !== null) throw new Error('Codex claim history did not return one complete bounded page');
  return data;
}

// The stdout lines of a streaming `hc` command run with `args`, read from its start; ending the iteration stops the command.
/** @param {string[]} args @returns {AsyncIterable<string>} */
function herdrLines(args) {
  const child = spawn('hc', args, { stdio: ['ignore', 'pipe', 'inherit'] });
  const started = once(child, 'spawn');
  const closed = new Promise((resolve) => child.once('close', resolve));
  const reader = createInterface({ input: child.stdout });
  // The iterator is taken at once so the lines printed before the first read are kept.
  const lines = reader[Symbol.asyncIterator]();
  return {
    [Symbol.asyncIterator]: () => ({
      next: async () => {
        await started;
        return lines.next();
      },
      return: async () => {
        child.kill();
        reader.close();
        await closed;
        return { done: true, value: undefined };
      },
    }),
  };
}

// The command, its operands and the enrolled project it names, or undefined for any other shape.
/** @returns {{ command: 'check-enrollment', project: string } | { command: 'check-worker', project: string, machine: string, workerHome: string } | { command: 'prepare-worker', project: string, card: number } | (NonNullable<ReturnType<typeof parseOperands>> & { project?: string }) | undefined} */
function parse(args) {
  const [command, ...words] = args;
  if (command === 'check-enrollment') {
    const [flag, project] = words;
    if (words.length === 2 && flag === '--project' && checkableProjectName(project)) {
      return { command, project };
    }
    return undefined;
  }
  if (command === 'check-worker') {
    const request = parseWorkerCheck(words);
    return request && { command, ...request };
  }
  if (command === 'prepare-worker') {
    const request = parseWorkerPreparation(words);
    return request && { command, ...request };
  }
  if (PROJECT_COMMANDS.includes(command) && words[0] === '--project') {
    const project = words[1];
    if (typeof project !== 'string' || project === '' || project.startsWith('-')) return undefined;
    if (command === 'reconcile' && !checkableProjectName(project)) return undefined;
    if (command === 'forward' && words[2] === '--login') return undefined;
    const options = parseOperands(command, words.slice(2));
    return options && { ...options, project };
  }
  return parseOperands(command, words);
}

// The command and its operands, or undefined for any other shape.
/** @returns {{ command: 'start', card: number, login: string, runtimeOverride?: 'claude' | 'codex', choice?: { model: string, effort: string } } | { command: 'follow-main', localOid: string, fetchedOid: string } | { command: 'launch-job', words: string[] } | { command: 'wake' } | { command: 'sweep' } | { command: 'bind-job' } | { command: 'forward', retry: boolean, login?: string } | { command: 'reconcile', login: string } | { command: 'batch', id: string } | { command: 'ack', id: string } | { command: 'forward-watch', coordinator: string, space: string } | { command: 'launch', runtime: string, login: string, model?: string, effort?: string } | { command: 'open', login?: string, runtimeOverride?: string } | { command: 'cards', login: string } | { command: 'unfinished', login: string } | undefined} */
function parseOperands(command, rest) {
  if (command === 'follow-main' && rest.length === 2 && rest.every((oid) => FULL_COMMIT.test(oid))) {
    return { command, localOid: rest[0], fetchedOid: rest[1] };
  }
  if (command === 'wake' && rest.length === 0) return { command };
  if (command === 'sweep' && rest.length === 0) return { command };
  if (command === 'bind-job' && rest.length === 0) return { command };
  if ((command === 'batch' || command === 'ack') && rest.length === 1 && V4_UUID.test(rest[0])) return { command, id: rest[0] };
  if ((command === 'forward' || command === 'reconcile') && rest.length === 2 && rest[0] === '--login' && isGitHubLogin(rest[1])) {
    return command === 'forward' ? { command, login: rest[1], retry: false } : { command, login: rest[1] };
  }
  if (command === 'forward' && (rest.length === 0 || (rest.length === 1 && rest[0] === '--retry'))) {
    return { command, retry: rest.length === 1 };
  }
  if (command === 'forward-watch' && rest.length === 4 && rest[0] === '--coordinator' && LOCAL_HERDR_TERMINAL.test(rest[1]) && rest[2] === '--space' && SPACE.test(rest[3])) {
    return { command, coordinator: rest[1], space: rest[3] };
  }
  if (command === 'launch-job' && rest.some((word) => !ENVIRONMENT_WORD.test(word))) return { command, words: rest };
  if (command === 'launch' && rest[0] === '--runtime' && rest[2] === '--login' && isGitHubLogin(rest[3])) {
    if (rest[1] === 'codex' && rest.length === 4) return { command, runtime: rest[1], login: rest[3] };
    if (rest[1] !== 'codex' && COORDINATOR_RUNTIMES.includes(rest[1]) && rest.length === 8 && rest[4] === '--model' && MODEL_NAME.test(rest[5]) && rest[6] === '--effort'
      && EFFORT_LEVELS.includes(rest[7])) {
      return { command, runtime: rest[1], login: rest[3], model: rest[5], effort: rest[7] };
    }
  }
  if (command === 'start' && CARD.test(rest[0]) && Number.isSafeInteger(Number(rest[0])) && rest[1] === '--login' && LOGIN.test(rest[2])) {
    const start = { command, card: Number(rest[0]), login: rest[2] };
    if (rest.length === 3) return start;
    const override = rest[3] === '--runtime' && RUNTIMES.includes(rest[4]) ? { runtimeOverride: rest[4] } : undefined;
    if (rest.length === 5 && override) return { ...start, ...override };
    const choiceAt = override ? 5 : 3;
    if (rest.length === choiceAt + 4 && rest[choiceAt] === '--model' && rest[choiceAt + 2] === '--effort') {
      return { ...start, ...override, choice: { model: rest[choiceAt + 1], effort: rest[choiceAt + 3] } };
    }
  }
  if ((command === 'open' || command === 'cards' || command === 'unfinished') && rest.length === 2 && rest[0] === '--login' && LOGIN.test(rest[1])) {
    return { command, login: rest[1] };
  }
  if (command === 'open' && rest.length === 4 && rest[0] === '--login' && LOGIN.test(rest[1]) && rest[2] === '--runtime' && COORDINATOR_RUNTIMES.includes(rest[3])) {
    return { command, login: rest[1], runtimeOverride: rest[3] };
  }
  if (command === 'open' && rest.length === 0) return { command };
  if (command === 'open' && rest.length === 2 && rest[0] === '--runtime' && COORDINATOR_RUNTIMES.includes(rest[1])) {
    return { command, runtimeOverride: rest[1] };
  }
  return undefined;
}

// The Home integration root this process runs in, with a `git` runner carrying `variables`, or a throw naming `command`.
/** @param {string} command @param {NodeJS.ProcessEnv} [variables] */
function homeRoot(command, variables) {
  try {
    const git = defaultRunner(gitExecutable(), 'git.exe', { env: { ...gitEnvironment(5_000), ...variables } });
    const home = longRealpath(process.cwd());
    if (![repositoryRoot(git), workingHome(git)].every((path) => sameFolder(home, longRealpath(path), process.platform))) throw new Error();
    return { home, git };
  } catch {
    throw new Error(`Run ${command} from the Home integration root.`);
  }
}

// Only `gh api` takes --hostname; the origin lookup names github.com in the origin it is given.
const githubGh = (args) => runGh(args[0] === 'api' && !args.includes('--hostname') ? [...args, '--hostname', 'github.com'] : args, { ...process.env, GH_PROMPT_DISABLED: '1' });

async function main(args) {
  const options = parse(args);
  if (!options) {
    console.error(USAGE);
    return 2;
  }
  const print = (line) => console.log(line);
  if (options.command === 'check-enrollment') {
    return checkEnrollment({ readProject: () => readEnrollmentProject({ ...homeRoot('check-enrollment'), name: options.project }), print, gh: githubGh,
      herdrApp: herdrCommand('herdr-app', 5_000), hc: herdrCommand('hc', 5_000) });
  }
  if (options.command === 'check-worker') {
    const { project, machine, workerHome } = options;
    // Covers every Git read this command makes on this machine, `selectWorkflowVersion`'s included.
    process.env.GIT_NO_LAZY_FETCH = '1';
    // Read only where it is used, so that a folder which is not the Home is refused with a check.
    const root = () => homeRoot('check-worker', { GIT_NO_REPLACE_OBJECTS: '1' });
    return checkWorker({ project, machine, workerHome, home: process.cwd(), print, gh: githubGh, platform: process.platform, hc: (args) => runCommand('hc', args),
      readHome: () => readReviewedHome({ ...root(), workerHome }), git: (args) => root().git(args) });
  }
  if (options.command === 'prepare-worker') {
    const { project, card } = options;
    // Covers every Git read this command makes on this machine, `pinCapabilities`' included.
    process.env.GIT_NO_LAZY_FETCH = '1';
    // Read only where it is used, so that a folder which is not the Home is refused with a code.
    const root = () => homeRoot('prepare-worker', { GIT_NO_REPLACE_OBJECTS: '1' });
    return prepareWorker({ project, card, home: process.cwd(), print, platform: process.platform, hc: (args) => runCommand('hc', args),
      readFleet: () => readFleet(leadFilePath()), readHome: (workerHome) => readReviewedHome({ ...root(), workerHome }), git: (args) => root().git(args) });
  }
  let jobChoice;
  if (options.command === 'start' && options.choice) {
    try {
      jobChoice = readJobChoice(options.choice.model, options.choice.effort);
    } catch (error) {
      print(`Card ${options.card} not started: ${/** @type {Error} */ (error).message}`);
      return 2;
    }
  }
  const automatic = options.command === 'reconcile' || options.command === 'batch' || options.command === 'ack'
    || (options.command === 'forward' && options.login !== undefined);
  try {
    if (automatic) process.env.GIT_NO_REPLACE_OBJECTS = '1';
    if (options.command === 'bind-job') {
      if (process.platform !== 'linux') throw new Error('Codex Herdr binding requires Linux');
      const cwd = process.cwd();
      // eslint-disable-next-line no-restricted-syntax -- plain realpath: not-windows, bind-job refuses every platform but Linux
      const root = realpathSync(repositoryRoot());
      if (cwd !== root) throw new Error('run bind-job from the canonical integration root');
      const binding = await readLiveCodexBinding({ root, hc: herdrCommand('hc', 5_000) });
      print(`Bound Codex Herdr job #${binding.card} at ${binding.terminalAddress} to thread ${binding.threadId}.`);
      return 0;
    }
    if (options.command === 'launch') return launchCoordinator({ ...options, env: process.env, spawn: spawnSync, print });
    if (options.command === 'launch-job') return launchJob({ command: options.words, env: process.env, spawn: spawnSync, print });
    if (options.command === 'sweep') {
      const git = defaultRunner(gitExecutable(), 'git.exe', { env: { ...gitEnvironment(), GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1' } });
      return await sweepCoordinator({ root: process.cwd(), project: options.project, git,
        fleet: () => readFleet(leadFilePath()), workerReads: { hc: (ms) => herdrCommand('hc', ms), clock: () => performance.now() },
        workerExec: (args) => runCommand('hc', args),
        herdrApp: herdrCommand('herdr-app', 5_000), hc: herdrCommand('hc', 5_000), parent: process.env.HC_TERMINAL_ID, print, proveCodexProcess: proveCodexRecord });
    }
    const chooser = options.command === 'open' && options.login === undefined;
    const repository = repositoryRoot();
    const canonical = automatic || chooser || options.command === 'follow-main';
    // eslint-disable-next-line no-restricted-syntax -- plain realpath: trust, resolves Git's root for the chooser's root check, whose cwd Herdr supplies
    const coordinatorRoot = canonical ? realpathSync(repository) : repository;
    if (automatic && longRealpath(process.cwd()) !== coordinatorRoot) throw new Error('run from the canonical Coordinator root');
    if (options.command === 'batch' || options.command === 'ack') {
      return await reconciliationBatch({ ...options, coordinatorRoot, herdrApp: herdrCommand('herdr-app'), hc: herdrCommand('hc'), parent: process.env.HC_TERMINAL_ID, print });
    }
    if (automatic && options.project) {
      const clone = coordinatedHomeProjects(coordinatorRoot).find(({ name }) => name === options.project)?.root;
      if (!clone || longRealpath(clone) !== clone) throw new Error('no canonical coordinated clone');
      const read = (...args) => runCommand('git', ['-C', clone, ...args], { env: { ...gitEnvironment(), GIT_NO_REPLACE_OBJECTS: '1' } });
      const hold = homeConfigPreflight(read, { strict: true });
      if (hold) throw new Error(hold);
      if (lstatSync(join(clone, '.gitmodules'), { throwIfNoEntry: false })) throw new Error('clone has a .gitmodules file');
      const index = read('ls-files', '--stage', '-z');
      const entries = index.stdout?.split('\0');
      if (index.status !== 0 || index.stderr !== '' || !entries || entries.pop() !== '' || entries.some((entry) =>
        !/^(?:100644|100755|120000) (?:[0-9a-f]{40}|[0-9a-f]{64}) [0-3]\t[\s\S]+$/.test(entry))) throw new Error('clone index unavailable or has a submodule');
    }
    // A home acts for its enrolled project on that project's clone and board, from the home's own Coordinator, so the project
    // comes from the list in the checkout that Coordinator is verified in. Its board is read only by the tracker tools.
    const project = options.project === undefined ? undefined
      : localHomeProject({ home: coordinatorRoot, name: options.project, git: defaultRunner(gitExecutable(), 'git.exe', { env: gitEnvironment() }) });
    // eslint-disable-next-line no-restricted-syntax -- plain realpath: herdr-folder, the list path is matched against Herdr spaces
    const root = project === undefined ? coordinatorRoot : canonical ? realpathSync(project.root) : project.root;
    // eslint-disable-next-line no-restricted-syntax -- plain realpath: trust, the chooser's check that it opens from the repository root
    if (chooser && root !== realpathSync(process.cwd())) {
      throw new Error('open with the signed-in GitHub login from the repository root');
    }
    if (!automatic) process.chdir(root);
    const herdrApp = herdrCommand('herdr-app');
    if (options.command === 'wake') return await wakeCoordinator({ root, herdrApp, hc: herdrCommand('hc'), print });
    if (options.command === 'forward') {
      const supervision = { root, coordinatorRoot, herdrApp, hc: herdrCommand('hc'),
        parent: process.env.HC_TERMINAL_ID, project: options.project, retry: options.retry, print,
        readinessHc: (args, remainingMs) => herdrCommand('hc', remainingMs)(args) };
      if (options.login) return await monitorCoordinator({ ...supervision, login: options.login, events: herdrLines,
        monitorGit: defaultRunner(gitExecutable(), 'git.exe', { env: { ...gitEnvironment(), GIT_NO_REPLACE_OBJECTS: '1' } }) });
      return await startForwarder(supervision);
    }
    if (options.command === 'forward-watch') {
      const { coordinator, space } = options;
      const hc = herdrCommand('hc');
      const authenticate = forwardAuthentication({ root, coordinatorRoot, herdrApp, hc, coordinator, space, watcher: process.env.HC_TERMINAL_ID, print });
      return await forwardNotes({ hc, events: herdrLines, coordinator, space, print, authenticate, coordinatorRoot, root, repository: project?.repository });
    }
    const gitAt = (folder) => (gitArgs) => execFileSync('git', gitArgs, { cwd: folder,
      env: automatic || options.command === 'follow-main' ? { ...gitEnvironment(), GIT_NO_REPLACE_OBJECTS: '1' } : gitEnvironment(),
      encoding: 'utf8', stdio: 'pipe', timeout: 60_000, maxBuffer: 64 * 1024 * 1024 });
    const git = gitAt(root);
    // The names a placement may hold, given only for a project-scoped command: a Home's own update must not be blocked by a
    // placement added with the project it brings in.
    const listedNames = project === undefined ? null : () => listedProjects(coordinatorRoot)?.map(({ name }) => name) ?? null;
    const workerReads = { hc: (ms) => herdrCommand('hc', ms), clock: () => performance.now() };
    if (options.command === 'follow-main') {
      return await followMain({ ...options, root, coordinatorRoot, herdrApp, hc: herdrCommand('hc'), parent: process.env.HC_TERMINAL_ID,
        capLock: lockMachineCap, git, gh: runGh, print, proveCodexProcess: proveCodexRecord,
        fleet: () => readFleet(leadFilePath(), listedNames), workerReads,
        // Always given, so the project name in `options` never reaches followMain.
        project: project && { name: /** @type {string} */ (options.project), repositoryId: project.repositoryId }, ...(options.project === undefined && { enrolledProjects: () => coordinatedHomeProjects(coordinatorRoot).map(({ name, root: clone }) => ({ name, root: clone, git: gitAt(clone) })) }) });
    }
    if (options.command === 'open') {
      // Opening from the Herdr chooser reads the configured tracker first, so a retired one is refused.
      if (chooser) configuredTracker();
      const login = options.login ?? readGitHubLogin(runGh);
      if (login === null) throw new Error('gh gave no GitHub login');
      return await openCoordinator({ root, login, runtimeOverride: options.runtimeOverride, git, herdrApp, hc: herdrCommand('hc'),
        capLock: lockMachineCap, print });
    }
    const tracker = { rawGh: runGh, print, readBoard: project?.readBoard, cardKinds: project?.cardKinds };
    if (options.command === 'cards') return await listCards(tracker);
    if (options.command === 'unfinished') {
      const observeGit = (...args) => runCommand('git', args, { env: gitEnvironment() });
      const enrolledRepo = project && `github.com/${project.repository.toLowerCase()}`;
      return await listUnfinished({ root, herdrApp, hc: herdrCommand('hc'), git, hostname: hostname(), ...tracker,
        fleet: () => readFleet(leadFilePath(), listedNames), workerReads,
        project: project && { name: /** @type {string} */ (options.project), repositoryId: project.repositoryId },
        rawGh: (args) => runGh(args, { ...process.env, GH_PROMPT_DISABLED: '1' }),
        classify: (card, { branch, head, gh }) => {
          let tip;
          if (branch) {
            const read = observeGit('show-ref', '--verify', '--hash', `refs/heads/job/${card}`);
            if (read.status !== 0 || read.stderr !== '' || !FULL_COMMIT.test(read.stdout.trim())) return { cls: 'unknown' };
            tip = read.stdout.trim();
          }
          return classifyCard({ issue: String(card), head, tip }, { git: observeGit, run: (_command, args) => {
            if (enrolledRepo && args[args.indexOf('--repo') + 1]?.toLowerCase() !== enrolledRepo) {
              return { status: 1, stdout: '', stderr: '' };
            }
            try {
              return { status: 0, stdout: gh(args), stderr: '' };
            } catch {
              // The tracker gate retains any quota refusal for listUnfinished to report.
              return { status: 1, stdout: '', stderr: '' };
            }
          } });
        } });
    }
    // What `{session}.jsonl` is in Claude's project folders: 'link' where any is a symbolic link, else 'file' where any is a
    // regular file, else undefined. startJob passes only a session it checked as a v4 UUID.
    const transcript = (session) => {
      const projects = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'projects');
      let folders;
      try {
        folders = readdirSync(projects, { withFileTypes: true }).filter((entry) => entry.isDirectory());
      } catch (error) {
        if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return undefined;
        throw error;
      }
      let kind;
      for (const folder of folders) {
        let found;
        try {
          found = lstatSync(join(projects, folder.name, `${session}.jsonl`));
        } catch (error) {
          if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') continue;
          throw error;
        }
        if (found.isSymbolicLink()) return 'link';
        if (found.isFile()) kind = 'file';
      }
      return kind;
    };
    const shared = { root, coordinatorRoot, repository: project?.repository, herdrApp, hc: herdrCommand('hc'), parent: process.env.HC_TERMINAL_ID, hostname: hostname(), transcript, newSessionId: randomUUID,
      now: Date.now, fleet: () => readLead(leadFilePath(), listedNames), workerReads,
      capLock: (work) => lockMachineCap(work, process.env, START_LOCK_WAIT_MS), git, homeGit: gitAt(coordinatorRoot), checkCodexHooks, readCodexBinding: observeCodexBinding, readCodexClaimHistory, proveCodexProcess: proveCodexRecord, ...tracker };
    const worker = { herdrApp: (ms) => herdrCommand('herdr-app', ms), exec: (words) => runCommand('hc', words), pause: delay, gh: githubGh,
      prepare: (report, card) => {
        // As for the prepare-worker command, whose Git reads these are. They name the Home's folder, which this process may have left.
        process.env.GIT_NO_LAZY_FETCH = '1';
        const reviewedGit = defaultRunner(gitExecutable(), 'git.exe', { cwd: coordinatorRoot, env: { ...gitEnvironment(5_000), GIT_NO_REPLACE_OBJECTS: '1' } });
        return prepareWorker({ project: /** @type {string} */ (options.project), card, home: coordinatorRoot, print: report, platform: process.platform, hc: (words) => runCommand('hc', words),
          readFleet: () => readFleet(leadFilePath()), readHome: (workerHome) => readReviewedHome({ git: reviewedGit, home: coordinatorRoot, workerHome }), git: reviewedGit });
      } };
    if (options.command === 'reconcile') {
      return await reconcileCoordinator({ ...shared, worker, login: options.login, rawGh: githubGh, workerExec: (args) => runCommand('hc', args),
        project: project && { name: options.project, repositoryId: project.repositoryId },
        enrolledProjects: () => project ? [] : coordinatedHomeProjects(coordinatorRoot).map(({ name, root: clone }) => ({ name, root: clone, git: gitAt(clone) })) });
    }
    const { card, login, runtimeOverride } = options;
    return await startJob({ ...shared, worker, card, login, runtimeOverride, jobChoice });
  } catch (error) {
    const command = options.command === 'bind-job' ? 'Codex bind read-back' : 'Coordinator command';
    const reason = /** @type {Error} */ (error).message;
    if (options.command === 'follow-main') print(`Root update unavailable: ${reason.replace(/\s*[\r\n]+\s*/g, ' ').slice(0, 270)}`);
    else if (automatic) print(`Reconciliation unavailable: ${reason.replace(/\s*[\r\n]+\s*/g, ' ').slice(0, 500)}`);
    else if (options.command === 'forward-watch') print(`Job notes refused: ${reason}`);
    else print(`${command} stopped: ${reason}`);
    return 1;
  }
}

process.exitCode = await main(process.argv.slice(2));
