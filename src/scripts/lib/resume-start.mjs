// Resume's ordinary opening steps as one command: the fetch, the local inventory, the check that this is the
// main checkout on main, clean and at the fetched commit, then the board intake, the open pull request list
// together, a recheck of the checkout, the sweep of finished jobs, and one document on stdout. Apart from that
// sweep it gathers evidence and acts on none of it. Anything else stops it with its own exit code and one stderr
// line naming the step, and a stop prints nothing on stdout, so no partial document exists that could read as
// complete; an incomplete sweep is no stop, and its own exit code says so. Apart from the fetch and the sweep it
// only reads, locally and through gh, and it writes only inside the folder it is given. From the home root,
// the preflight-only form checks the listed clone locally before the board claim. The full form prepares the
// exact fetched commit and installs dependencies with lifecycle scripts disabled after the claim.
// In the integration checkout, --repo-job prepares the claimed job with the repository hooks and npm scripts active.
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { accessSync, constants, lstatSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, delimiter, dirname, isAbsolute, join, relative, sep, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as boardConfig from './board-config.mjs';
import { INTAKE_EXIT } from './board.mjs';
import { homeConfigPreflight, homeGitLine, homeGitPath, jobSeams, sweepJobs } from './closeout-cleanup.mjs';
import { gitEnvironment, longRealpath } from './factory-sync.mjs';
import { ghStart, workerMarks } from './gh-exec.mjs';
import { admittedOrOrdinary, cloneHome, homeProjectUse, localHomeProject, portableProjectName } from './home-project.mjs';
import { recordJobEvent } from './job-history.mjs';
import { gitExecutable } from './posix-shell.mjs';
import { treeSettings } from './runtimes.mjs';
import { trackerOf } from './tracker.mjs';

export const RESUME_START_EXIT = Object.freeze({
  ordinary: 0,
  refused: 1,
  drift: 3,
  cleanupIncomplete: 4,
  driftAndCleanupIncomplete: 5,
  skippedBuildMetadataIncomplete: 6,
  fetch: 10,
  inventory: 11,
  linkedWorktree: 12,
  offMain: 13,
  notAtTarget: 14,
  changed: 15,
  intake: 16,
  pullRequests: 17,
  recheck: 18,
  save: 19,
});

const USAGE = 'usage: node scripts/resume-start.mjs <folder> > <folder>/resume-start.txt';

export const RESUME_START_HELP = `${USAGE}
       node scripts/resume-start.mjs --repo-job <issue> <claude|codex> <fetched-commit>
       node scripts/resume-start.mjs --home-job <project> <card> <claude|codex> --preflight-only
       node scripts/resume-start.mjs --home-job <project> <card> <claude|codex>
       node scripts/resume-start.mjs --help

Runs resume's opening steps from the main checkout: the fetch, the local inventory, the board intake into
<folder>/intake, the open pull request list, then the sweep of finished jobs. It saves the intake summary as <folder>/board-intake.txt and prints one document on stdout, with the
document's line count on stderr.

Exit 0: the main checkout is on main, clean and at the fetched commit, and the intake and the sweep are complete.
Exit 3: the same, and the intake reports drift.
Exit 4: as exit 0, except that the sweep is incomplete.
Exit 5: as exit 3, except that the sweep is incomplete.
Exit 1: the arguments were refused.
Any other exit is a stop, named on stderr, with nothing printed on stdout and no summary saved:
  10 the fetch                    15 the main checkout has changes
  11 a local inventory read       16 the board intake failed or is incomplete
  12 run in a linked worktree     17 the open pull request read
  13 not on main                  18 the checkout moved or changed during the reads
  14 not at the fetched commit    19 the intake summary could not be saved

From the integration checkout on main after claiming a job, --repo-job prepares the pinned fetched commit
and runs npm ci in the job worktree with Git hooks and the configured npm lifecycle policy.
Exit 0: the job worktree is ready.
Exit 1: repository startup stopped at the stage named on stderr.

From the home, use --preflight-only for a read-only check. The full home startup prepares the fetched main
commit and installs dependencies with lifecycle scripts disabled.
Exit 0: preflight passed, or the worktree is ready and the skipped build report is complete.
Exit 1: home startup stopped at the stage named on stderr.
Exit 6: installation succeeded and the skipped build metadata report is incomplete.`;

const PULL_REQUEST_READ = ['pr', 'list', '--author', '@me', '--state', 'open', '--json', 'number,title,headRefName,isDraft,url'];
const INTAKE_MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

/** @param {string[]} args */
function parseArgs(args) {
  if (args[0] === '--repo-job') {
    const [, issue, runtime, commit] = args;
    const stage = 'stopped at arguments: ';
    if (args.length !== 4) return { refusal: stage + 'expected --repo-job <issue> <claude|codex> <fetched-commit>' };
    if (!isDecimalIssue(issue)) return { refusal: stage + 'expected a positive issue number in decimal' };
    if (runtime !== 'claude' && runtime !== 'codex') return { refusal: stage + 'expected the claude or codex runtime' };
    if ((commit.length !== 40 && commit.length !== 64) || /[^0-9a-f]/.test(commit)) {
      return { refusal: stage + 'expected a full lowercase Git object ID' };
    }
    return { issue: Number(issue), runtime, commit };
  }
  if (args[0] === '--home-job' && (args.length === 4 || args.length === 5)) {
    const [, project, card, runtime, flag] = args;
    if (args.length === 5 && flag !== '--preflight-only') return { refusal: 'expected the --preflight-only flag' };
    const preflightOnly = flag === '--preflight-only';
    // Only a full Claude startup requires a portable project name.
    if (runtime === 'claude' && !preflightOnly && !portableProjectName(project)) {
      return { refusal: 'expected a portable project name' };
    }
    if (!isDecimalIssue(card)) return { refusal: 'expected a positive card number in decimal' };
    const issue = Number(card);
    if (runtime !== 'claude' && runtime !== 'codex') return { refusal: 'expected the claude or codex runtime' };
    return { project, issue, runtime, preflightOnly };
  }
  if (args.length !== 1) return { refusal: `expected one folder, got ${args.length} argument(s)` };
  const [arg] = args;
  if (arg === '--help') return { help: true };
  if (arg === '' || arg.startsWith('-')) return { refusal: `expected a folder, got ${JSON.stringify(arg)}` };
  return { folder: arg };
}

function isDecimalIssue(value) {
  const issue = Number(value);
  return Number.isSafeInteger(issue) && issue > 0 && String(issue) === value;
}

function executableFile(file) {
  try {
    if (!statSync(file).isFile()) return false;
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function startupGitExecutable(platform, env, cloneRoots) {
  let executable;
  const inspect = (path) => {
    if (cloneRoots.some((root) => withinPath(root, path)) || !executableFile(path)) return false;
    let physical;
    try {
      physical = longRealpath(path, platform);
    } catch {
      return false;
    }
    if (cloneRoots.some((root) => withinPath(root, physical))) return false;
    executable = physical;
    return true;
  };
  if (platform === 'win32') gitExecutable({ platform, env, exists: inspect });
  else (env.PATH ?? '').split(delimiter).filter(isAbsolute).some((dir) => inspect(join(dir, 'git')));
  return executable;
}

function preflightClone(folder, git, platform) {
  const held = homeConfigPreflight(git, { strict: true });
  if (held) throw new Error(held);
  const physical = (flag, check) => {
    const path = homeGitPath(git('rev-parse', '--path-format=absolute', flag));
    if (!path) throw new Error(`could not read the clone's ${check}`);
    return longRealpath(path, platform);
  };
  if (physical('--show-toplevel', 'top level') !== folder) throw new Error('the listed clone is not its physical Git top level');
  const gitDir = physical('--git-dir', 'Git directory');
  const commonDir = physical('--git-common-dir', 'common Git directory');
  if (gitDir !== commonDir) {
    throw new Error('the listed clone is a linked worktree');
  }
  if (lstatSync(join(folder, '.gitmodules'), { throwIfNoEntry: false })) throw new Error('the clone has a top-level .gitmodules entry');
  const index = git('ls-files', '--stage', '-z');
  const entries = index.stdout.split('\0');
  if (index.status !== 0 || index.stderr !== '' || entries.pop() !== '' || entries.some((entry) =>
    !/^(?:100644|100755|120000|160000) (?:[0-9a-f]{40}|[0-9a-f]{64}) [0-3]\t[\s\S]+$/.test(entry))) {
    throw new Error('git ls-files --stage did not return a complete index');
  }
  if (entries.some((entry) => entry.startsWith('160000 '))) throw new Error('git ls-files --stage lists a submodule');

  const origin = homeGitLine(git('remote', 'get-url', 'origin'));
  if (!origin) throw new Error('could not read the clone’s effective fetch origin');
  return { origin, commonDir };
}

// Disable object replacements so a verified object ID names the same tree during checkout and installation.
function startupGitEnvironment(options, settings = {}) {
  const gitEnv = gitEnvironment(undefined, options);
  const overrides = { ...settings, GIT_NO_REPLACE_OBJECTS: '1' };
  if (options.platform === 'win32') {
    for (const key of Object.keys(gitEnv)) {
      if (Object.hasOwn(overrides, key.toUpperCase())) delete gitEnv[key];
    }
  }
  return Object.assign(gitEnv, overrides);
}

function checkRepoHooks(git) {
  const result = git('config', '--get', 'core.hooksPath');
  if (homeGitLine(result) === '.githooks') return;
  if (result.status === 1 && result.stderr === '') throw new Error('core.hooksPath is unset');
  if (result.status === 0) throw new Error('expected core.hooksPath to equal .githooks');
  throw new Error(`expected core.hooksPath to equal .githooks: ${childFailure(result)}`);
}

function checkRepoWorktreeHooks(git, target) {
  checkRepoHooks(git);
  if (!lstatSync(join(target, '.githooks'), { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error('expected a physical .githooks directory at the worktree root');
  }
}

// What records the card's checkout witness for the coordinated Herdr job that has just created `worktree`, or undefined where
// none is recorded. It takes the checkout's identities now, before startup verifies the checkout, so the witness names only
// what was verified. The notice identifies the verified startup target, never the native record that failed proof.
/** @param {{ root: string, launchRoot: string, worktree: string, runtime: string, card: number, project?: string }} job */
function prepareRegistrationWitness({ root, launchRoot, worktree, runtime, card, project }, env, platform) {
  const marks = workerMarks(env);
  if (env.FABRAIK_COORDINATED_JOB !== '1' || (platform !== 'linux' && !(platform === 'darwin' && marks !== undefined))) return undefined;
  let notice;
  let witnessCause;
  try {
    if (!treeSettings(launchRoot).herdr) return undefined;
    if (runtime === 'claude' && marks === undefined) notice = { root: launchRoot, card, project };
    // Loaded only here, because the module is absent where Herdr is off.
    const cleanup = createRequire(import.meta.url)('./herdr-cleanup.mjs');
    witnessCause = cleanup.witnessCause;
    const expected = cleanup.registrationIdentities({ root, worktree });
    if (marks !== undefined) {
      if (!marks || runtime !== 'claude' || root === launchRoot) throw new Error('invalid worker marks');
      return { notice, witnessCause, record: () => cleanup.recordWorkerCheckout({ root, home: launchRoot, worktree, expected, env, marks }) };
    }
    return { notice, witnessCause, record: () => cleanup.recordRegistrationCheckoutWitness({ root, launchRoot, worktree, runtime, expected }) };
  } catch (error) {
    return { notice, witnessCause, record: async () => { throw error; } };
  }
}

// Runs what prepareRegistrationWitness returned, once startup has verified the checkout, so a startup that fails later
// still leaves a witness. No failure here changes startup's result.
/** @param {ReturnType<typeof prepareRegistrationWitness>} prepared @param {Pick<Console, 'error'>} output */
async function recordRegistrationWitness(prepared, output, worker = false) {
  if (!prepared) return;
  const { record, notice, witnessCause } = prepared;
  try {
    await record();
  } catch (error) {
    // Fixed text only: the error can quote a record's content.
    const fault = /** @type {{ witnessFault?: string } | null | undefined} */ (error)?.witnessFault ?? 'publication';
    const cause = (notice || fault === 'lock' || fault === 'existing' ? witnessCause?.(fault) : undefined)
      ?? 'the checkout or its record could not be verified or written';
    const next = worker ? 'worker retirement needs the original matching startup witness, otherwise clean up manually'
      : fault === 'existing' ? 'cleanup waits until the original witness is readable and matches' : 'the worktree HEAD check can record it';
    output.error(`resume-start: checkout witness not recorded: ${cause}; ${next}.`);
    if (notice) {
      try {
        const { wakeCoordinator, herdrCommand } = await import('./coordinator.mjs');
        const { root, card, project } = notice;
        if (await wakeCoordinator({ root, witness: { card, project, fault }, print: () => {},
          herdrApp: herdrCommand('herdr-app', 5000), hc: herdrCommand('hc', 5000) }) === 0) return;
      } catch {
        // Sending may already have succeeded. Never retry or relay the tool error.
      }
      output.error('resume-start: checkout witness notice: delivery to the Coordinator could not be confirmed.');
    }
  }
}

async function runRepoStartup({ issue, runtime, commit }, output, { cwd = process.cwd(), env = process.env, platform = process.platform, spawnSync: run = spawnSync } = {}) {
  let step = 'integration checkout';
  let target;
  const branch = `job/${issue}`;
  try {
    const root = longRealpath(cwd, platform);
    const executable = gitExecutable({ platform, env });
    if (!executable) throw new Error('no git.exe in an absolute PATH entry');
    const gitEnv = startupGitEnvironment({ executable, cwd: root, env, platform, spawnSync: run });
    /** @type {import('node:child_process').SpawnSyncOptionsWithStringEncoding} */
    const childOptions = { env: gitEnv, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] };
    const gitAt = (folder) => (...args) => run(executable, args, { ...childOptions, cwd: folder });
    const rootGit = gitAt(root);
    const gitPath = (flag) => {
      const path = homeGitPath(rootGit('rev-parse', '--path-format=absolute', flag));
      return path && longRealpath(path, platform);
    };
    const commonDir = gitPath('--git-common-dir');
    if (gitPath('--show-toplevel') !== root || !commonDir || gitPath('--git-dir') !== commonDir ||
        homeGitLine(rootGit('symbolic-ref', '--quiet', 'HEAD')) !== 'refs/heads/main') {
      throw new Error('run from the physical integration root on main');
    }

    step = 'fetched commit';
    const fetchedMain = 'refs/remotes/origin/main';
    if (homeGitLine(rootGit('rev-parse', '--verify', `${fetchedMain}^{commit}`)) !== commit) {
      throw new Error(`the supplied commit did not match ${fetchedMain}; refresh the fetched target and instructions`);
    }
    step = 'root hooks configuration';
    checkRepoHooks(rootGit);

    step = 'worktree destination';
    target = runtime === 'claude' ? checkWorktreeDestination(root, ['.claude', 'worktrees', `job-${issue}`], platform) :
      checkWorktreeDestination(dirname(root), ['jobs', String(issue)], platform);
    step = 'worktree add';
    const add = rootGit('worktree', 'add', '--quiet', '-b', branch, '--', target, commit);
    if (add.error || add.signal || add.status !== 0) {
      throw new Error(childFailure(add));
    }

    const jobGit = gitAt(target);
    const identity = { target, commonDir, branch, commit, platform };
    step = 'worktree identity';
    const recordWitness = prepareRegistrationWitness({ root, launchRoot: root, worktree: target, runtime, card: issue }, env, platform);
    verifyJobWorktree(jobGit, identity);
    await recordRegistrationWitness(recordWitness, output);
    // npm prepare can set core.hooksPath, so check it before installing as well as after.
    step = 'worktree hooks configuration';
    checkRepoWorktreeHooks(jobGit, target);
    step = 'npm project location';
    if (!lstatSync(join(target, 'package.json'), { throwIfNoEntry: false })?.isFile()) {
      throw new Error('expected a regular package.json at the worktree root');
    }

    step = 'npm global configuration';
    const options = { ...childOptions, cwd: target, maxBuffer: INTAKE_MAX_OUTPUT_BYTES };
    const command = ['npm'];
    const [npm, ...npmArgs] = platform === 'win32' ? (await import('../run-log.mjs')).spawnArgv(command, {
      run: (file, argv, resolverOptions) => run(file, argv, { ...resolverOptions, cwd: target, env: gitEnv }),
      env, platform,
    }) : command;
    // The job prefix would redirect npm's default global configuration path.
    const config = run(npm, [...npmArgs, '--workspaces=false', '--usage=false', 'config', 'get', 'globalconfig'], options);
    if (config.error || config.signal || config.status !== 0) throw new Error(childFailure(config));
    const configPath = config.stdout.replace(/\r?\n$/, '');
    const isAbsoluteConfigPath = platform === 'win32' ? win32.isAbsolute : isAbsolute;
    if (/[\r\n]/.test(configPath) || configPath.includes('\0') || !isAbsoluteConfigPath(configPath)) {
      throw new Error('npm did not return one absolute global configuration path');
    }

    step = 'npm ci';
    const installArgs = ['ci', '--prefix', target, '--globalconfig', configPath, '--dry-run=false', '--usage=false', '--package-lock-only=false'];
    const install = run(npm, [...npmArgs, ...installArgs], options);
    if (install.error || install.signal || install.status !== 0) {
      // Recognize npm's usage failure without forwarding subprocess output.
      const usageFailure = /^npm (?:error|ERR!) code EUSAGE\r?$/m.test(install.stderr ?? '');
      const failure = childFailure(install);
      throw new Error(usageFailure ? failure + ': npm error code EUSAGE' : failure);
    }

    step = 'worktree identity';
    verifyJobWorktree(jobGit, identity);
    step = 'worktree hooks configuration';
    checkRepoWorktreeHooks(jobGit, target);
    output.log(`job startup ready: ${target}`);
    recordJobEvent('start', { root: target, issue }, { env, output: (line) => output.error(line) });
    output.log(`commit: ${commit}`);
    return RESUME_START_EXIT.ordinary;
  } catch (error) {
    output.error(`resume-start: stopped at ${step}: ${failureText(error)}`);
    if (step === 'worktree add') output.error(`resume-start: attempted worktree: ${target} (branch ${branch})`);
    else if (target) output.error(`resume-start: retained worktree: ${target}`);
    return RESUME_START_EXIT.refused;
  }
}

// `listHome`, which no flag or variable sets, is the folder the project list is read from, the home unless given.
async function runHomeStartup({ project, issue, runtime, preflightOnly }, output, { cwd = process.cwd(), listHome = undefined, env = process.env, platform = process.platform, spawnSync: run = spawnSync } = {}) {
  let retained;
  const stop = (step, detail) => {
    output.error(`resume-start: stopped at ${step}: ${detail}`);
    if (retained) output.error(`resume-start: retained worktree: ${retained}`);
    return RESUME_START_EXIT.refused;
  };

  const gitVersionRequired = 'requires Git 2.41 or later from an absolute PATH entry';
  let step = 'the home startup preflight';
  try {
    const home = longRealpath(cwd, platform);
    let gitEnv;
    let gitAt;
    let clone;
    let commonDir;
    localHomeProject({
      home, listHome, name: project, enrolledOnly: false,
      startupOrigin(folder, cloneRoots) {
        step = 'Git startup prerequisite';
        const executable = startupGitExecutable(platform, env, cloneRoots);
        if (!executable) throw new Error(gitVersionRequired);
        const read = (args, childEnv) => {
          const result = run(executable, args, { cwd: home, env: childEnv, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: INTAKE_MAX_OUTPUT_BYTES });
          return {
            status: result.error ? null : result.status, signal: result.signal,
            stdout: result.stdout ?? '', stderr: result.stderr ?? '',
          };
        };
        const version = homeGitLine(read(['--version'], env))?.match(/^git version (\d+)\.(\d+)\.\d+(?:[.-][0-9A-Za-z.-]+| \([^\r\n]+\))?$/);
        if (!version || Number(version[1]) < 2 || (Number(version[1]) === 2 && Number(version[2]) < 41)) {
          throw new Error(gitVersionRequired);
        }

        step = 'the home startup preflight';
        gitEnv = startupGitEnvironment({ executable, cwd: home, env, platform, spawnSync: run }, { GIT_OPTIONAL_LOCKS: '0' });

        const root = homeGitPath(read(['rev-parse', '--path-format=absolute', '--show-toplevel'], gitEnv));
        if (!root || longRealpath(root, platform) !== home) throw new Error('run preflight from the physical Git top level of the home');
        gitAt = (folder) => (...args) => read(['-C', folder, ...args], gitEnv);
        clone = longRealpath(folder, platform);
        const inspected = preflightClone(clone, gitAt(clone), platform);
        commonDir = inspected.commonDir;
        return inspected.origin;
      },
    });
    if (preflightOnly) {
      output.log(`home startup preflight passed: ${clone}`);
      return RESUME_START_EXIT.ordinary;
    }

    const branch = `job/${issue}`;
    // Asked of the home the clone's position names, since a listed clone may lie outside this one. A clone that home
    // refuses throws, which stops startup at its present step.
    const enrolled = () => admittedOrOrdinary(homeProjectUse({ home: cloneHome(clone), find: { position: clone } })) !== null;
    // A coordinated Codex job for an enrolled project is launched at the home, so it works where a Claude job does.
    const atHome = runtime === 'claude' || (env.FABRAIK_COORDINATED_JOB === '1' && enrolled());
    const rootFolder = atHome ? home : clone;
    const destination = atHome ? ['worktrees', project, `job-${issue}`] : ['.claude', 'worktrees', `job-${issue}`];
    step = 'worktree destination';
    const target = checkWorktreeDestination(rootFolder, destination, platform);
    const cloneGit = gitAt(clone);
    step = 'Git fetch of main';
    const commit = fetchHomeCommit(cloneGit);
    step = 'worktree destination';
    checkWorktreeDestination(rootFolder, destination, platform);
    if (enrolled()) {
      step = 'job environment';
      const tracked = cloneGit('ls-tree', '-r', '--full-tree', '--name-only', '-z', commit);
      requireGitSuccess(tracked);
      const hasManifest = tracked.stdout.split('\0').some((path) => path === 'package.json' || path.endsWith('/package.json'));
      if (hasManifest && !npmScriptsOff(env)) {
        return stop(step, `npm_config_ignore_scripts is not true in this job's environment, so npm could run the project's prepare script and set core.hooksPath in ${clone}; add "env": {"npm_config_ignore_scripts": "true"} to the Home's .claude/settings.local.json (Claude Code), or land shell_environment_policy.set = { npm_config_ignore_scripts = "true" } in the Home's .codex/config.toml through a Home pull request (Codex), then start a new session`);
      }
    }
    step = 'worktree add';
    requireGitSuccess(cloneGit('-c', `core.hooksPath=${join(target, '.git', 'hooks')}`,
      '-c', 'hook.reference-transaction.enabled=false', 'worktree', 'add', '--no-checkout', '--no-track', '-b', branch,
      '--', target, commit));
    retained = target;

    const jobGit = gitAt(target);
    step = 'worktree configuration';
    const held = homeConfigPreflight(jobGit, { strict: true });
    if (held) throw new Error(held);
    step = 'worktree identity';
    const recordWitness = prepareRegistrationWitness({ root: clone, launchRoot: home, worktree: target, runtime, card: issue, project }, env, platform);
    verifyJobWorktree(jobGit, { target, commonDir, branch, commit, platform });
    await recordRegistrationWitness(recordWitness, output, workerMarks(env) !== undefined);
    step = 'fetched worktree tree';
    checkHomeTree(jobGit, commit.length);
    step = 'worktree restore';
    // The clone's configured checkout filters remain trusted for this restore.
    requireGitSuccess(jobGit('restore', `--source=${commit}`, '--staged', '--worktree', '--ignore-skip-worktree-bits',
      '--no-recurse-submodules', '--', '.'));

    step = 'npm project location';
    // Without a package.json there is nothing to install, and npm would otherwise adopt an ancestor's as its project.
    const packageEntry = lstatSync(join(target, 'package.json'), { throwIfNoEntry: false });
    if (packageEntry && !packageEntry.isFile()) {
      throw new Error('expected a regular package.json at the restored worktree root');
    }
    let rows = [];
    let gaps = [];
    if (packageEntry) {
      step = 'npm startup tools';
      const npm = await homeNpmTools({ home, clone, target, platform, env: gitEnv, run });
      step = 'npm private state';
      const scratch = mkdtempSync(join(home, '.resume-start-npm-'));
      try {
        const userConfig = join(scratch, 'user-config');
        writeFileSync(userConfig, '', { flag: 'wx' });
        Object.assign(npm.env, {
          npm_config_cache: join(scratch, 'cache'), npm_config_logs_dir: join(scratch, 'logs'),
          npm_config_userconfig: userConfig,
        });
        const childOptions = /** @type {const} */ ({ cwd: target, env: npm.env, encoding: 'utf8' });
        step = 'npm project location';
        const probe = run(npm.node, ['--eval', PROJECT_PREFIX_PROBE, npm.cli, ...npm.args], {
          ...childOptions, stdio: ['ignore', 'pipe', 'pipe'],
        });
        if (probe.error || probe.signal || probe.status !== 0 || probe.stderr !== '' || probe.stdout !== `${target}\n`) {
          throw new Error('npm did not confirm the restored worktree as its project root');
        }
        step = 'npm ci';
        const install = run(npm.node, [npm.cli, ...npm.args], {
          ...childOptions, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: INTAKE_MAX_OUTPUT_BYTES,
        });
        if (install.error || install.signal || install.status !== 0) throw new Error(childFailure(install));
      } finally {
        try {
          rmSync(scratch, { recursive: true, force: true });
        } catch {
          output.error(`resume-start: retained npm scratch: ${scratch}`);
        }
      }
      ({ rows, gaps } = await readSkippedBuilds(npm.cli, target, platform));
    }

    output.log(`home startup ready: ${target}`);
    recordJobEvent('start', { root: target, issue }, { env, output: (line) => output.error(line) });
    output.log(`commit: ${commit}`);
    if (!packageEntry) output.log('npm ci skipped: no package.json');
    else if (rows.length || !gaps.length) output.log(`Skipped build steps: ${rows.length}`);
    for (const row of rows) output.log(row);
    if (gaps.length) {
      for (const gap of gaps) output.error(`Skipped build metadata incomplete: ${gap}`);
      return RESUME_START_EXIT.skippedBuildMetadataIncomplete;
    }
    return RESUME_START_EXIT.ordinary;
  } catch (error) {
    return stop(step, step === 'Git startup prerequisite' ? gitVersionRequired : failureText(error));
  }
}

export function checkWorktreeDestination(root, components, platform) {
  let path = root;
  for (const [index, component] of components.entries()) {
    path = join(path, component);
    const entry = lstatSync(path, { throwIfNoEntry: false });
    if (!entry) continue;
    if (index === components.length - 1) throw new Error(`the worktree destination already exists: ${path}`);
    if (!entry.isDirectory() || longRealpath(path, platform) !== path) {
      throw new Error(`the worktree parent is redirected or is not a directory: ${path}`);
    }
  }
  return path;
}

function childFailure(result) {
  if (result.signal) return `child ended by signal ${result.signal}`;
  return result.error || result.status === null ? 'child spawn failed' : `child exited ${result.status}`;
}

function requireGitSuccess(read) {
  if (read.status !== 0) throw new Error(childFailure(read));
}

// Fetches the remote's `ref`, main unless named, from `source`, a remote name or URL, into the ref `destination` alone,
// and returns the commit it fetched. `destination` holds only letters, digits, `/`, `-` and `_`, so it is matched
// literally.
export function fetchHomeCommit(git, { source = 'origin', ref = 'refs/heads/main', destination = 'refs/remotes/origin/main' } = {}) {
  const fetch = git('fetch', '--porcelain', '--verbose', '--no-write-fetch-head', '--no-prune', '--no-prune-tags',
    '--no-tags', '--no-recurse-submodules', '--no-auto-maintenance', '--refmap=', source,
    `+${ref}:${destination}`);
  requireGitSuccess(fetch);
  const row = new RegExp(`^([ +*=]) ([0-9a-f]{40}|[0-9a-f]{64}) ([0-9a-f]{40}|[0-9a-f]{64}) ${destination}\\r?\\n$`).exec(fetch.stdout);
  if (!row || row[2].length !== row[3].length) {
    throw new Error(`git fetch did not return one complete success row for ${destination}`);
  }
  const commit = row[3];
  if (homeGitLine(git('rev-parse', '--verify', `${commit}^{commit}`)) !== commit) {
    throw new Error('the fetched object did not verify as the pinned commit');
  }
  return commit;
}

function verifyJobWorktree(git, { target, commonDir, branch, commit, platform }) {
  for (const [flag, expected, label] of [
    ['--show-toplevel', target, 'physical top level'],
    ['--git-common-dir', commonDir, 'common Git directory'],
  ]) {
    const path = homeGitPath(git('rev-parse', '--path-format=absolute', flag));
    if (!path || longRealpath(path, platform) !== expected) {
      throw new Error(`the worktree ${label} did not match the expected path`);
    }
  }
  if (homeGitLine(git('symbolic-ref', '--quiet', 'HEAD')) !== `refs/heads/${branch}`) {
    throw new Error('the worktree branch did not match the job branch');
  }
  if (homeGitLine(git('rev-parse', '--verify', 'HEAD^{commit}')) !== commit) {
    throw new Error('the worktree HEAD did not match the fetched commit');
  }
}

function checkHomeTree(git, oidLength) {
  const tree = git('ls-tree', '-r', '-z', 'HEAD');
  const records = tree.stdout.split('\0');
  if (tree.status !== 0 || tree.stderr !== '' || records.pop() !== '') {
    throw new Error('git ls-tree did not return a complete tree');
  }
  for (const record of records) {
    const entry = /^(100644 blob|100755 blob|120000 blob|160000 commit) ([0-9a-f]+)\t([\s\S]+)$/.exec(record);
    if (!entry || entry[2].length !== oidLength) throw new Error('git ls-tree returned an invalid tree record');
    if (entry[1] === '160000 commit') throw new Error('the fetched tree contains a submodule gitlink');
    const top = entry[3].split('/')[0];
    if (top.toLowerCase() === '.gitmodules') throw new Error('the fetched tree contains a top-level .gitmodules entry');
  }
}

const NODE_STARTUP_SETTINGS = new Set([
  'NODE_OPTIONS', 'NODE_PATH', 'NODE_COMPILE_CACHE', 'NODE_V8_COVERAGE', 'NODE_REDIRECT_WARNINGS', 'NODE_REPL_EXTERNAL_MODULE',
]);
const CERTIFICATE_FILES = new Set(['NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE', 'SSL_CERT_DIR', 'NPM_CONFIG_CAFILE']);

function withinPath(root, path) {
  const relation = relative(root, path);
  return relation !== '..' && !relation.startsWith(`..${sep}`) && !isAbsolute(relation);
}

// npm's own reading of an environment key: only the literal npm_config_ prefix counts, in any case.
function npmConfigKey(envKey) {
  if (!/^npm_config_/i.test(envKey)) return undefined;
  return envKey.slice('npm_config_'.length).replace(/(?!^)_/g, '-').toLowerCase();
}

// Whether `env` turns npm install scripts off: npm ignores an empty value, and every other spelling of the switch must say true.
/** @param {Record<string, unknown>} env */
export function npmScriptsOff(env) {
  const switches = Object.entries(env).filter(([key, value]) => value !== '' && npmConfigKey(key) === 'ignore-scripts');
  return switches.length > 0 && switches.every(([, value]) => value === 'true');
}

async function homeNpmTools({ home, clone, target, platform, env, run }) {
  const windows = platform === 'win32';
  const absolute = (path) => typeof path === 'string' &&
    (windows ? win32.isAbsolute(path) && win32.parse(path).root.length > 1 : isAbsolute(path));
  const trusted = (path) => {
    if (!absolute(path) || withinPath(clone, path) || withinPath(target, path)) return undefined;
    try {
      const physical = longRealpath(path, platform);
      if (!withinPath(clone, physical) && !withinPath(target, physical)) return physical;
    } catch {
      // A missing or unreadable candidate cannot be used as a startup tool.
    }
  };
  const trustedFile = (path) => {
    const physical = trusted(path);
    return physical && statSync(physical, { throwIfNoEntry: false })?.isFile() ? physical : undefined;
  };
  const node = trustedFile(process.execPath);
  const environmentValue = (name) => {
    const key = windows ? Object.keys(env).filter((key) => key.toUpperCase() === name.toUpperCase()).sort()[0] : name;
    return key === undefined ? undefined : env[key];
  };
  const entries = (environmentValue('PATH') ?? '').split(delimiter)
    .map((entry) => trusted(windows ? entry.replace(/^"(.*)"$/, '$1') : entry))
    .filter((entry) => entry !== undefined)
    .filter((entry) => statSync(entry, { throwIfNoEntry: false })?.isDirectory());
  const shell = windows ? environmentValue('ComSpec') : '/bin/sh';
  const physicalShell = trustedFile(shell);
  if (!node || !executableFile(node)) throw new Error('the running Node is outside the trusted toolchain');
  if (!shell || !physicalShell || !executableFile(physicalShell) || (windows &&
    (!/^cmd\.exe$/i.test(basename(shell)) || !/^cmd\.exe$/i.test(basename(physicalShell))))) {
    throw new Error('could not verify the trusted platform script shell');
  }

  const settings = {
    npm_config_ignore_scripts: 'true', npm_config_usage: 'false', npm_config_script_shell: shell,
    npm_config_git: 'git', npm_config_global: 'false', npm_config_location: 'project',
    npm_config_dry_run: 'false', npm_config_package_lock_only: 'false', npm_config_logs_max: '0', npm_config_timing: 'false',
  };
  const replaced = new Set([...Object.keys(settings), 'npm_config_cache', 'npm_config_logs_dir', 'npm_config_userconfig'].map((key) => key.toUpperCase()));
  const childEnv = Object.fromEntries(Object.entries(env).filter(([key, value]) => {
    const name = key.toUpperCase();
    return name !== 'PATH' && (!windows || name !== 'NODEFAULTCURRENTDIRECTORYINEXEPATH') &&
      !NODE_STARTUP_SETTINGS.has(windows ? name : key) &&
      !(name.startsWith('NPM_CONFIG_') && replaced.has(name.replaceAll('-', '_'))) &&
      (!(CERTIFICATE_FILES.has(windows || name === 'NPM_CONFIG_CAFILE' ? name : key)) || absolute(value));
  }));
  Object.assign(childEnv, settings, { PATH: [...new Set(entries)].join(delimiter) });
  if (windows) childEnv.NoDefaultCurrentDirectoryInExePath = '1';

  let cli;
  if (windows) {
    const { spawnArgv } = await import('../run-log.mjs');
    [, cli] = spawnArgv(['npm'], {
      run: (file, args, options) => run(file, args, { ...options, cwd: home, env: childEnv }),
      env: childEnv, platform, strict: true, execPath: node, trustedPath: trustedFile,
    });
  } else {
    const launcher = entries.map((dir) => join(dir, 'npm')).find((file) => {
      const physical = trustedFile(file);
      return physical && executableFile(physical);
    });
    if (launcher) {
      cli = [trustedFile(launcher), trustedFile(join(dirname(launcher), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'))]
        .find((path) => path && basename(path) === 'npm-cli.js');
    }
  }
  if (!cli || basename(cli).toLowerCase() !== 'npm-cli.js') throw new Error('could not resolve a trusted npm-cli.js');
  return {
    node, cli, env: childEnv,
    args: ['ci', '--ignore-scripts', `--script-shell=${shell}`, '--node-options=', '--git=git'],
  };
}

// npm's config load makes the same local-prefix decision as ci without dispatching an install.
const PROJECT_PREFIX_PROBE = `
const { createRequire } = require('node:module');
const { dirname } = require('node:path');
const [cli, ...args] = process.argv.slice(1);
const load = createRequire(cli);
const Config = load('@npmcli/config');
const definitions = load('@npmcli/config/lib/definitions');
const config = new Config({
  ...definitions, npmPath: dirname(dirname(cli)), argv: [process.execPath, cli, ...args], warn: false,
});
config.load().then(() => {
  if (config.get('global') || config.get('location') !== 'project') process.exitCode = 1;
  else process.stdout.write(config.localPrefix + '\\n');
}).catch(() => { process.exitCode = 1; });
`;

const INSTALLED_PLACEMENT = /(?:^|\/)node_modules\/(?:@[^/]+\/)?[^/]+$/;
const STORE_PATH = /(?:^|\/)node_modules\/\.store(?:\/|$)/;
const lifecycleScript = (scripts, event) => typeof scripts?.[event] === 'string' && scripts[event] !== '';

async function readSkippedBuilds(npmCliPath, target, platform) {
  const rows = [];
  const gaps = [];
  const visited = new Set();
  const load = createRequire(npmCliPath);
  let readdirScoped;
  let inventory;
  try {
    const Arborist = load('@npmcli/arborist');
    ({ readdirScoped } = load('@npmcli/fs'));
    const tree = await new Arborist({ path: target }).loadActual({
      forceActual: true, ignoreMissing: true, ignoreScripts: true, ignoreExtension: true,
    });
    inventory = tree.inventory;
    if (!(inventory instanceof Map) || inventory.get('') !== tree || typeof readdirScoped !== 'function') {
      throw new Error('missing native inventory');
    }
  } catch {
    return { rows, gaps: ['npm actual inventory could not be read'] };
  }

  for (const location of [...inventory.keys()].sort()) {
    const node = inventory.get(location);
    // eslint-disable-next-line no-restricted-syntax -- Arborist inventory metadata, read as a path value.
    const { realpath: packagePath } = node;
    const label = JSON.stringify(location || '.');
    const gap = (reason) => gaps.push(`${label}: ${reason}`);
    if (!withinPath(target, packagePath)) {
      gap('installed target is outside the worktree');
      continue;
    }
    if (node.isInStore || STORE_PATH.test(location) || STORE_PATH.test(relative(target, packagePath).split(sep).join('/'))) {
      gap('linked-store layout is unsupported');
      continue;
    }

    if (!visited.has(packagePath)) {
      visited.add(packagePath);
      try {
        const modules = join(packagePath, 'node_modules');
        if (lstatSync(modules, { throwIfNoEntry: false })) {
          if (!withinPath(target, longRealpath(modules, platform))) gap('node_modules directory is outside the worktree');
          else if ((await readdirScoped(modules)).includes('.store')) gap('linked-store layout is unsupported');
        }
      } catch {
        gap('node_modules directory read failed');
      }
    }
    if (node.errors.length || node.target?.errors.length) {
      gap('package metadata could not be read');
      continue;
    }
    if (!location || !INSTALLED_PLACEMENT.test(location)) continue;

    const { name, version, scripts, gypfile } = node.package;
    if (typeof name !== 'string' || !name || typeof version !== 'string' || !version) {
      gap('package name or version is missing');
      continue;
    }
    const preinstall = lifecycleScript(scripts, 'preinstall');
    let install = lifecycleScript(scripts, 'install');
    if (!install && !preinstall && gypfile !== false) {
      try {
        install = statSync(join(packagePath, 'binding.gyp'), { throwIfNoEntry: false })?.isFile() ?? false;
      } catch {
        gap('binding.gyp could not be read');
      }
    }
    const events = [];
    if (preinstall) events.push('preinstall');
    if (install) events.push('install');
    if (lifecycleScript(scripts, 'postinstall')) events.push('postinstall');
    if (lifecycleScript(scripts, 'prepare')) {
      if (node.isLink) events.push('prepare');
      else if (!node.isRegistryDependency) gap('source packaging unverified');
    }
    if (events.length) rows.push(`${label} ${JSON.stringify(`${name}@${version}`)}: ${events.join(', ')} (rebuild need unknown)`);
  }
  return { rows, gaps };
}

function runGit(args) {
  // By path on Windows, whose bare-name search reaches the working directory first.
  const git = gitExecutable();
  if (!git) throw new Error('no git.exe in an absolute PATH entry');
  return execFileSync(git, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

// The board intake as a child process: board.mjs makes synchronous GitHub calls after its started reads,
// which must not run in this process while the pull request read is in flight. Never rejects; a child
// that did not run to an exit code has status null.
function runIntake(folder) {
  const board = fileURLToPath(new URL('../board.mjs', import.meta.url));
  return new Promise((resolve) => {
    execFile(process.execPath, [board, '--intake', folder], { encoding: 'utf8', maxBuffer: INTAKE_MAX_OUTPUT_BYTES }, (error, stdout, stderr) => {
      if (!error) resolve({ status: 0, stdout, stderr });
      else if (typeof error.code === 'number') resolve({ status: error.code, stdout, stderr });
      else resolve({ status: null, stdout, stderr: `${stderr}${error.message}\n` });
    });
  });
}

const failureText = (error) => ((typeof error.stderr === 'string' && error.stderr.trim()) || error.message).replace(/\s*\n\s*/g, ' ');
const pathCount = (status) => status.trimEnd().split('\n').length;

function readInventory(git) {
  const target = git(['rev-parse', 'refs/remotes/origin/main']).trim();
  const head = git(['rev-parse', 'HEAD']).trim();
  const branch = git(['branch', '--show-current']).trim();
  const status = git(['status', '--porcelain']);
  const worktrees = git(['worktree', 'list', '--porcelain']);
  const gitDirs = git(['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir']).trim().split(/\r?\n/);
  if (gitDirs.length !== 2) throw new Error('git printed no git directory and common directory pair');
  return { target, head, branch, status, worktrees, linked: gitDirs[0] !== gitDirs[1] };
}

// The sweep of this checkout's finished jobs, a home's coordinated projects included, as closeout-cleanup --sweep
// runs it, after refusing a configuration that names a retired or unknown tracker.
async function sweepThisCheckout(config) {
  trackerOf(config);
  const seams = jobSeams();
  if (!seams) return { lines: ['closeout-cleanup: no usable executable for the sweep'], exitCode: 1 };
  return sweepJobs(seams);
}

// A sweep that throws is incomplete, never silent.
async function runSweep(sweep) {
  try {
    const { lines, exitCode } = await sweep();
    return { lines, incomplete: exitCode !== 0 };
  } catch (error) {
    return { lines: [`cleanup sweep: incomplete, it stopped: ${failureText(error)}`], incomplete: true };
  }
}

export async function main(args = process.argv.slice(2), dependencies = {}) {
  const output = dependencies.output ?? console;
  const parsed = parseArgs(args);
  if (parsed.refusal !== undefined) {
    output.error(`resume-start: ${parsed.refusal}`);
    output.error(USAGE);
    return RESUME_START_EXIT.refused;
  }
  if (parsed.help !== undefined) {
    output.log(RESUME_START_HELP);
    return RESUME_START_EXIT.ordinary;
  }
  if (parsed.commit !== undefined) return runRepoStartup(parsed, output, dependencies.repo);
  if (parsed.project !== undefined) return runHomeStartup(parsed, output, dependencies.home);
  const git = dependencies.git ?? runGit;
  const config = dependencies.config ?? boardConfig;
  const sweep = dependencies.sweep ?? (() => sweepThisCheckout(config));
  const intakeRead = dependencies.intake ?? runIntake;
  const pullRequestRead = dependencies.pullRequests ?? (() => ghStart(PULL_REQUEST_READ));
  const writeFile = dependencies.writeFile ?? writeFileSync;
  const stop = (code, step, detail) => {
    output.error(`resume-start: stopped at ${step}: ${detail}`);
    return code;
  };

  try {
    git(['fetch', '--no-prune', 'origin', 'main']);
  } catch (error) {
    return stop(RESUME_START_EXIT.fetch, 'the fetch', failureText(error));
  }
  let inventory;
  try {
    inventory = readInventory(git);
  } catch (error) {
    return stop(RESUME_START_EXIT.inventory, 'the local inventory', failureText(error));
  }
  const { target, head, branch, status, worktrees } = inventory;
  if (inventory.linked) return stop(RESUME_START_EXIT.linkedWorktree, 'the main checkout', 'this is a linked worktree, not the main checkout');
  if (branch !== 'main') return stop(RESUME_START_EXIT.offMain, 'the main checkout', `it is on ${branch || 'no branch'}, not main`);
  if (head !== target) return stop(RESUME_START_EXIT.notAtTarget, 'the main checkout', `HEAD ${head} is not the fetched commit ${target}`);
  if (status.trim()) return stop(RESUME_START_EXIT.changed, 'the main checkout', `it has ${pathCount(status)} changed or untracked path(s)`);

  const cardFolder = join(parsed.folder, 'intake');
  const documentPath = join(parsed.folder, 'board-intake.txt');
  const [intake, pullRequests] = await Promise.all([intakeRead(cardFolder), pullRequestRead()]);
  if (intake.status !== INTAKE_EXIT.complete && intake.status !== INTAKE_EXIT.drift) {
    if (intake.stderr.trim()) output.error(intake.stderr.trimEnd());
    return stop(RESUME_START_EXIT.intake, 'the board intake', intake.status === null ? 'it did not run to an exit code' : `exit ${intake.status}, so the read is not complete`);
  }
  let pullRequestList;
  try {
    pullRequestList = pullRequests();
    if (!Array.isArray(JSON.parse(pullRequestList))) throw new Error('gh returned no JSON list');
  } catch (error) {
    return stop(RESUME_START_EXIT.pullRequests, 'the open pull request read', failureText(error));
  }

  // The recheck comes before anything is saved or printed: evidence read from a checkout that moved or
  // changed during the reads is never handed over.
  let headNow;
  let branchNow;
  let statusNow;
  try {
    headNow = git(['rev-parse', 'HEAD']).trim();
    branchNow = git(['branch', '--show-current']).trim();
    statusNow = git(['status', '--porcelain']);
  } catch (error) {
    return stop(RESUME_START_EXIT.recheck, 'the closing recheck', failureText(error));
  }
  if (headNow !== target) return stop(RESUME_START_EXIT.recheck, 'the closing recheck', `HEAD moved to ${headNow} from the fetched commit ${target} during the reads`);
  if (branchNow !== 'main') return stop(RESUME_START_EXIT.recheck, 'the closing recheck', `the checkout left main for ${branchNow || 'no branch'} during the reads`);
  if (statusNow.trim()) return stop(RESUME_START_EXIT.recheck, 'the closing recheck', `${pathCount(statusNow)} path(s) changed during the reads`);

  try {
    writeFile(documentPath, intake.stdout);
  } catch (error) {
    return stop(RESUME_START_EXIT.save, 'saving the intake document', failureText(error));
  }
  // Only on confirmed evidence, and once nothing can stop the document: the sweep removes targets.
  const swept = await runSweep(sweep);

  const body = [
    `fetched commit: ${target}`,
    `branch: ${branch}`,
    `HEAD: ${head}`,
    'status: no change',
    'worktrees:',
    worktrees.trimEnd(),
    'main checkout: on main at the fetched commit, no change',
    `board intake: exit ${intake.status}, document ${documentPath}, card files ${cardFolder}`,
    intake.stderr.trimEnd(),
    'board intake summary:',
    intake.stdout.trimEnd(),
    'open pull requests:',
    pullRequestList.trimEnd(),
    ...swept.lines,
    `recheck before saving: on main at HEAD ${headNow}, no change`,
  ].filter((part) => part !== '').join('\n');
  const lineCount = body.split('\n').length + 1;
  output.log(`${body}\nresume-start: end of document, ${lineCount} line(s).`);
  output.error(`resume-start: ${lineCount} line(s) on stdout.`);
  if (intake.status === INTAKE_EXIT.drift) return swept.incomplete ? RESUME_START_EXIT.driftAndCleanupIncomplete : RESUME_START_EXIT.drift;
  return swept.incomplete ? RESUME_START_EXIT.cleanupIncomplete : RESUME_START_EXIT.ordinary;
}
