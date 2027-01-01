// The Herdr machine check and setup. The check reports whether this machine runs a Herdr core, lists the repository in
// the queue panel on the release fetched main records for it and, for a clone a Home enrolls, for that Home, has the
// project's coordinator open in its Herdr space, and
// has the notifications the scheduler accepts, on Windows whether its per-user Run value reopens the coordinator at
// logon and, in a Home, no coordinated project keeps its own, and in a Home on Linux whether its one login unit is in
// place and no coordinated project keeps its own; it only reads. A clone a Home enrolls is checked at that Home. Setup adds
// the repository to the panel, refreshes a listed panel to the repository's newer release, and opens the project's coordinator through scripts/coordinator.mjs;
// on Linux it writes, enables and starts no service outside a Home, where it writes and enables the Home's one unit and
// disables the unit of each coordinated project, and on Windows it then writes that Run value and in a Home deletes the
// Run value of each coordinated project. It refuses before any change, an older repository, a clone and Home that
// disagree and a clone a Home enrolls included, and where the coordinator does not open it undoes its panel change and
// a first install's layout switch, but keeps a refreshed panel and reports it.
// Undo leaves Agents files in place if their ownership cannot be proved.
// Every machine read and change goes through `machine` (`run`, `start` and `sleep`), so a test scripts
// the machine.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, realpathSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { basename, dirname, isAbsolute, join, normalize, resolve, win32 } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { TextDecoder, isDeepStrictEqual } from 'node:util';
import { COORDINATOR_TAB, coordinatorTerminals, listSpaces } from '../../src/scripts/lib/herdr-roster.mjs';
import { MANIFEST_PATH, gitEnvironment, longRealpath, parseManifest, readManifest } from '../../src/scripts/lib/factory-sync.mjs';
import { ownedRecord, panelPaths, removeOwnedMod, runHerdr, writePanelRepositories, writeStaged } from './fabraik-herdr.mjs';
import { MAX_COMPARED_TAG, compareReleaseTags, quote, receiptProblem, requireReleaseRepository, validateReceipt } from './fabraik-release.mjs';
import { isGitHubLogin } from '../../src/scripts/lib/gh-exec.mjs';
import { enrollingHome, homeProjectUses, homeRepositories, projectsFromListBytes } from '../../src/scripts/lib/home-project.mjs';
import { onPath } from './init-paths.mjs';
import { sameDirectory } from './init.mjs';
import { readCoordinator } from '../../src/scripts/lib/merge-evidence.mjs';
import { checkContained, kindOf } from '../../src/scripts/lib/runtimes.mjs';

// Fixes ending in "then rerun" take the command that reports them.
const FIX_PGREP = 'check that pgrep runs, then rerun';
const FIX_MANAGER = 'check that `systemctl --user show-environment` answers from this login, then rerun herdr-check';
const FIX_PANEL = 'check that the Herdr home is readable, then rerun herdr-check';
const FIX_RETRY = 'correct the cause, then rerun herdr-setup';
const FIX_SETUP = 'run herdr-setup for this repository';
const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
// The heading of the key's section in reg.exe's export, which spells the hive out; the parser reads it in brackets.
const RUN_KEY_HEADING = `HKEY_CURRENT_USER${RUN_KEY.slice('HKCU'.length)}`;
const FIX_HC = 'check that hc server status answers, then rerun';
const FIX_REG = 'check that reg export of the Run key works, then rerun herdr-check';
// Windows runs a Run command only under this many characters.
const RUN_COMMAND_LIMIT = 260;
// The logon opener's wait for Herdr to answer, and how often it asks.
const HERDR_WAIT = 120_000;
const HERDR_POLL = 2000;
// The Windows wait for the coordinator a command opened to run, in setup and at logon: the tab's PowerShell wrapper starts node a moment after the tab opens.
const COORDINATOR_WAIT = 30_000;
const COORDINATOR_POLL = 2000;
// The one login unit a Home on Linux gets, whose first line marks it as setup's.
const HOME_UNIT = 'home-coordinator.service';
const HOME_UNIT_MARKER = '# Written by fabraik herdr-setup; rerun herdr-setup to change it.';

const messageOf = (error) => /** @type {Error} */ (error).message;
// The staged file a failed panel record write could not remove, as fabraik-herdr.mjs names it.
const remainsOf = (error) => /** @type {{ remains?: string }} */ (error).remains;
const present = (path) => lstatSync(path, { throwIfNoEntry: false }) !== undefined;
// A setup refusal: its cause and the fix it prints.
const refusal = (cause, fix) => Object.assign(new Error(cause), { fix });

const productionMachine = {
  platform: process.platform,
  // The node and the scripts/fabraik.mjs the Windows logon shim runs; the Run value names only the shim.
  node: process.execPath,
  fabraik: join(dirname(fileURLToPath(import.meta.url)), '..', 'fabraik.mjs'),
  account: userInfo(),
  // The coordinator's open command fetches main and asks Herdr to open a tab; every other command answers at once.
  run: (command, args, options) => spawnSync(command, args, { encoding: 'utf8', env: options.env, cwd: options.cwd, stdio: options.stdio, timeout: command === process.execPath ? 120_000 : 30_000 }),
  // The logon opener's own steps: Herdr starts detached, the poll waits without blocking, and a failure holds the window.
  start: (command, args) => new Promise((resume) => {
    const child = spawn(command, args, { detached: true, stdio: 'ignore' });
    child.once('error', (error) => resume({ error }));
    child.once('spawn', () => {
      child.unref();
      resume({});
    });
  }),
  now: () => Date.now(),
  sleep: (milliseconds) => new Promise((resume) => setTimeout(resume, milliseconds)),
  interactive: Boolean(process.stdin.isTTY),
  waitForLine: () => new Promise((resume) => {
    const lines = createInterface({ input: process.stdin });
    lines.once('line', () => lines.close());
    lines.once('close', resume);
  }),
};

const gitRunner = (machine) => (args) => machine.run('git', args, { env: { ...gitEnvironment(), GIT_OPTIONAL_LOCKS: '0' } });

// The realpath of Git's spelling of `target` where it is a repository's top folder, else a thrown error. Git's long
// spelling, not a Windows 8.3 short name the caller typed, is the one Herdr spaces and the Run value are matched on.
function repositoryRoot(gitRun, target) {
  // eslint-disable-next-line no-restricted-syntax -- plain realpath: uncompared, the typed target goes only to Git -C and sameDirectory
  const typed = realpathSync(resolve(target));
  const top = gitRun(['-C', typed, 'rev-parse', '--show-toplevel']);
  if (top.status !== 0 || !sameDirectory(top.stdout.trim(), typed)) throw new Error('target is not a git-worktree root');
  // eslint-disable-next-line no-restricted-syntax -- plain realpath: trust, resolves Git's own spelling of the root, which later checks compare
  return realpathSync(top.stdout.trim());
}

const herdrHome = (env, account) => resolve(env.HERDR_APP_HOME || join(account.homedir, '.config', 'herdr-app'));
// The environment systemctl and pgrep run under: the caller's PATH finds them.
const commandEnvironment = (env, account) => ({ ...(env.PATH && { PATH: env.PATH }), XDG_RUNTIME_DIR: `/run/user/${account.uid}` });

// The user manager's environment as a map, or a thrown error naming why it could not be read.
function managerEnvironment(machine, env) {
  const run = machine.run('systemctl', ['--user', 'show-environment'], { env });
  if (run.status !== 0) throw new Error(run.stderr?.trim() || 'the user manager did not answer');
  return new Map(run.stdout.split('\n').filter((line) => line.includes('=')).map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
}

// The user's configuration folder: the manager's XDG_CONFIG_HOME, else the passwd home plus .config.
function configHome(manager, account) {
  const configured = manager.get('XDG_CONFIG_HOME');
  if (configured?.startsWith("$'")) throw new Error('XDG_CONFIG_HOME is escaped in the manager environment');
  return configured || join(account.homedir, '.config');
}

// Why fetched main keeps the coordinator from opening, as a cause and fix, or null where it lets it open.
function mainSettingProblem(git) {
  try {
    readCoordinator({ git, herdr: true });
    return null;
  } catch (error) {
    const { code } = /** @type {{ code?: string }} */ (error);
    if (code === 'HERDR_OFF') return { cause: 'the Herdr add-on is off on fetched main', fix: 'set herdr to true in .agents/factory-settings.json on main, then rerun' };
    return { cause: messageOf(error), fix: 'fetch origin and verify .agents/factory-settings.json on main, then rerun herdr-setup' };
  }
}

// A step's report line, its cause and fix, and whether it blocks the exit: 'done', 'not done' or 'unavailable'.
const done = (step, text = 'done') => ({ step, line: `${step}: ${text}`, state: 'done', cause: '', fix: '' });
const notDone = (step, cause, fix) => ({ step, line: `${step}: not done (${cause}); ${fix}`, state: 'not done', cause, fix });
const unavailable = (step, cause, fix) => ({ step, line: `${step}: unavailable (${cause}); ${fix}`, state: 'unavailable', cause, fix });

const herdrCoreInstalled = (env) => onPath(env, 'herdr-core') !== null;

// The Home unit setup writes: it waits for `herdr-app ls`, then opens the Home Coordinator in the Herdr space `spaceId`.
const homeUnitText = ({ herdrApp, node, spaceId, root, login }) => [
  HOME_UNIT_MARKER,
  '[Unit]',
  'Description=Fabraik Home coordinator',
  'PartOf=graphical-session.target',
  '',
  '[Service]',
  'Type=exec',
  String.raw`ExecStart=/bin/sh -c 'if [ ! -f "$$1" ] || [ ! -x "$$1" ]; then printf "Cannot execute Herdr app: %%s\\n" "$$1" >&2; exit 1; fi; until "$$1" ls >/dev/null 2>&1; do sleep 2; done; exec "$$@"' wait-for-herdr "${herdrApp}" do tab.new --space "${spaceId}" --name "Coordinator start" --folder "${root}" --argv '["${node}","scripts/coordinator.mjs","open","--login","${login}"]' --focus false`,
  '',
  '[Install]',
  'WantedBy=graphical-session.target',
  '',
].join('\n');

// The unit a coordinated project's own startup was saved as: its folder name lowercased, any character outside a unit name's plain set as `-`.
const projectUnitName = (path) => `${basename(path).toLowerCase().replace(/[^a-z0-9_.-]/g, '-')}-coordinator.service`;

// Where the user manager keeps the Home unit and the links that enable a unit for the graphical session.
function unitFiles(config) {
  const folder = join(config, 'systemd', 'user');
  return { folder, file: join(folder, HOME_UNIT), wants: join(folder, 'graphical-session.target.wants') };
}

function coreStep(machine, env, account, command) {
  const run = machine.run('pgrep', ['-u', String(account.uid), '-x', 'herdr-core'], { env });
  if (run.status === 0) return done('core');
  if (run.status === 1 && !herdrCoreInstalled(env)) return notDone('core', 'Herdr is not installed: no herdr-core on PATH', `install Herdr and start its core as steps 1 and 2 of the herdr-setup skill say, then rerun ${command}`);
  if (run.status === 1) return notDone('core', `no herdr-core process runs for ${account.username}`, `start Herdr from the graphical session, then rerun ${command}`);
  return unavailable('core', run.stderr?.trim() || 'pgrep did not answer', `${FIX_PGREP} ${command}`);
}

// Whether `hc server status` shows a core on Windows, which starts none and runs under the caller's whole environment.
function windowsCoreStep(machine, env, account, command) {
  const run = machine.run('hc', ['server', 'status'], { env });
  if (run.error?.code === 'ENOENT') return notDone('core', 'Herdr is not installed: no hc on PATH', `install Herdr as step 1 of the herdr-setup skill says, then rerun ${command}`);
  const parsed = (text) => {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  };
  const core = parsed(run.stdout);
  if (run.status === 0 && Number.isInteger(core?.pid) && core.pid > 0) return done('core');
  if (run.status === 5 && parsed(run.stderr)?.error?.kind === 'unavailable') return notDone('core', `no Herdr core runs for ${account.username}`, `open Herdr from the Start menu, then rerun ${command}`);
  const cause = run.status === 0 ? 'hc server status printed no core pid' : run.stderr?.trim() || run.error?.message || `hc server status exited ${run.status}`;
  return unavailable('core', cause, `${FIX_HC} ${command}`);
}

// The command that sets the machine up for the root checkout `root`, as a fix names it.
const setupCommand = (machine, root) => `node ${quote(machine.fabraik)} herdr-setup --target ${quote(root)}`;

// Git's id of a blob holding `bytes`, in the hash `id` is written in, so a file is compared with a commit's byte for byte.
const blobId = (bytes, id) => createHash(id.length === 64 ? 'sha256' : 'sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');

// The release adopted at the root checkout `root`, read through `git`: `{ canonical, receipt }` from the manifest fetched
// main holds, `receipt` null where it records no release. The root checkout's manifest must be the same bytes. Throws
// one of a fixed set of causes, never the manifest's own text, since the repository is untrusted.
function adoptedRelease(root, git) {
  const file = join(root, MANIFEST_PATH);
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat) throw new Error('missing');
  if (!stat.isFile()) throw new Error('not a regular file');
  let listed;
  try {
    listed = git(['ls-tree', 'refs/remotes/origin/main', '--', MANIFEST_PATH]);
  } catch {
    throw new Error('missing');
  }
  const [mode, type, id] = listed.trim().split(/\s+/);
  if (!id) throw new Error('missing');
  if (type !== 'blob' || (mode !== '100644' && mode !== '100755')) throw new Error('not a regular file');
  const bytes = readFileSync(file);
  if (blobId(bytes, id) !== id) throw new Error('differs between the root checkout and fetched main');
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    JSON.parse(text);
  } catch {
    throw new Error('not valid JSON');
  }
  let manifest;
  try {
    manifest = parseManifest(text, MANIFEST_PATH);
    requireReleaseRepository(manifest.canonical);
  } catch {
    throw new Error('malformed');
  }
  if (!Object.hasOwn(manifest, 'release')) return { canonical: manifest.canonical, receipt: null };
  const problem = receiptProblem(manifest.release) ?? (manifest.release.tag.length > MAX_COMPARED_TAG ? { field: 'tag' } : null);
  if (problem) throw new Error(`its release record is damaged (${problem.field})`);
  return { canonical: manifest.canonical, receipt: validateReceipt(manifest.release) };
}

// How the panel's release record `panelRelease` stands against the release fetched main records at the root checkout
// `repository` and, for a clone a Home enrolls, at that `home`: null where they match, `{ note }` where a root records no
// release, else the step's state, cause and fix, with the release to refresh to where the source's is newer or spelled
// otherwise. The source is the Home's release where there is a Home, else the repository's; a clone and its Home are in
// step where their tags are equal; where the Home records no release, a clone whose release differs from the panel's is
// told to update the Home, which records its release, never which release to adopt, since only its operator knows what
// the Home runs. `command` is the command whose rerun a fix names.
function releaseDrift({ repository, home, panelRelease, machine, command }) {
  const roots = home ? [repository, home] : [repository];
  const adopted = [];
  for (const root of roots) {
    try {
      adopted.push(adoptedRelease(root, gitReader(gitRunner(machine), root)));
    } catch (error) {
      return { state: 'unavailable', cause: `the release record of ${root} cannot be read: ${messageOf(error)}`, fix: `repair it as the update guide says, then rerun ${command}` };
    }
  }
  const unrecorded = roots.filter((_, index) => adopted[index].receipt === null);
  const notCompared = { note: `release not compared (${unrecorded.join(' and ')} records no release; the update guide's first step says how a release is recorded)` };
  const setup = setupCommand(machine, home ?? repository);
  const [clone, homeRelease] = adopted;
  if (homeRelease && clone.receipt && homeRelease.receipt && clone.receipt.tag !== homeRelease.receipt.tag) {
    return { state: 'not done', cause: `${repository} records release ${clone.receipt.tag}, but its Home ${home} records ${homeRelease.receipt.tag}`, fix: `adopt one release in both, then run ${setup}` };
  }
  const source = homeRelease ?? clone;
  const sourceRoot = home ?? repository;
  const panelTag = panelRelease.tag;
  if (source.receipt) {
    const { tag } = source.receipt;
    if (tag === panelTag) {
      if (!isDeepStrictEqual(panelRelease, source.receipt)) {
        return { state: 'not done', cause: `the panel's release record differs from the release ${sourceRoot} records for ${tag}`, fix: `run ${setup}`, refresh: { canonical: source.canonical, receipt: source.receipt } };
      }
      return unrecorded.length > 0 ? notCompared : null;
    }
    if (compareReleaseTags(tag, panelTag) < 0) {
      return { state: 'not done', cause: `the panel is on release ${panelTag}, but ${sourceRoot} records the older ${tag}`, fix: `adopt ${panelTag} in ${sourceRoot}, then run ${setup}` };
    }
    return { state: 'not done', cause: `the panel is on release ${panelTag}, but ${sourceRoot} records ${tag}`, fix: `run ${setup}`, refresh: { canonical: source.canonical, receipt: source.receipt } };
  }
  if (clone.receipt && clone.receipt.tag !== panelTag) {
    return { state: 'not done', cause: `the panel is on release ${panelTag}, but ${repository} records ${clone.receipt.tag} and its Home ${home} records no release`, fix: `update ${home} as the update guide says, which records its release, then run node ${quote(machine.fabraik)} herdr-check --target ${quote(repository)}` };
  }
  return notCompared;
}

// The panel as the check reads it for the root checkout `repository`, whose membership is read at `root`, its Home where
// a Home enrolls it; `enrollment` is why the Home that enrolls it could not be read.
function panelStep({ root, repository, enrollment, home, machine }) {
  const { panel, record } = panelPaths(home);
  try {
    if (!present(panel)) return notDone('panel', `no queue panel at ${quote(panel)}`, FIX_SETUP);
    const owned = ownedRecord(record, panel);
    if (!owned) return notDone('panel', `${quote(panel)} does not match the panel ${quote(record)} records`, 'move it aside, then run herdr-setup for this repository');
    if (enrollment) return unavailable('panel', enrollment, 'correct the project list of the Home that enrolls this repository, then rerun herdr-check');
    if (!owned.repositories.includes(root)) return notDone('panel', `the panel lists ${owned.repositories.map(quote).join(', ')} but not ${quote(root)}`, FIX_SETUP);
    const drift = releaseDrift({ repository, home: root === repository ? null : root, panelRelease: owned.release, machine, command: 'herdr-check' });
    if (drift === null) return done('panel');
    if ('note' in drift) return done('panel', `done, ${drift.note}`);
    return drift.state === 'unavailable' ? unavailable('panel', drift.cause, drift.fix) : notDone('panel', drift.cause, drift.fix);
  } catch (error) {
    return unavailable('panel', messageOf(error), FIX_PANEL);
  }
}

// The folder whose panel membership, coordinator and startup the check reads for the root checkout `repository`: the
// Home the panel lists that enrolls it, else itself, a repository that Home refuses included; with `enrollment`, why that
// Home's list could not be read.
function operationalRoot(repository, home) {
  const { panel, record } = panelPaths(home);
  let owned;
  try {
    owned = present(panel) ? ownedRecord(record, panel) : null;
  } catch {
    // The panel step reads the record again and reports why it cannot.
    return { root: repository };
  }
  try {
    const enrolled = owned && enrollingHome(repository, owned.repositories);
    return { root: enrolled?.use === 'usable' ? enrolled.home : repository };
  } catch (error) {
    return { root: repository, enrollment: messageOf(error) };
  }
}

// The root checkout of the worktree whose top folder is `root`: the parent of its common git folder where it is a linked
// worktree, else `root`.
function rootCheckout(gitRun, root) {
  const dirs = gitRun(['-C', root, 'rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir']);
  if (dirs.status !== 0) throw new Error(dirs.stderr?.trim() || 'git did not name the repository folder');
  const [gitDir, commonDir] = dirs.stdout.trim().split('\n');
  // eslint-disable-next-line no-restricted-syntax -- plain realpath: trust, a plain resolution of Git output, as repositoryRoot's, which the panel lists
  return gitDir === commonDir ? root : realpathSync(dirname(commonDir));
}

// `command` (`herdr-app` or `hc`) run through the machine under the caller's environment, as coordinator.mjs calls it.
const herdrTool = (machine, env, command) => async (args) => {
  const run = machine.run(command, args, { env });
  return { code: run.status, stdout: run.stdout ?? '', stderr: run.stderr || run.error?.message || '' };
};

// The layout the Herdr window shows, as `herdr-app status` reports it, or null where no window answers.
function shownLayout(machine, env) {
  const status = machine.run('herdr-app', ['status'], { env });
  try {
    const { layout } = JSON.parse(status.stdout);
    return status.status === 0 && typeof layout === 'string' ? layout : null;
  } catch {
    return null;
  }
}

// The Herdr spaces whose folder is `root` on this machine.
const localSpaces = (spaces, root) => spaces.filter(({ folder, machine: host }) => folder === root && host === null);

// Why `here`, the local spaces of `root`, are not exactly one, with the fix; null where there is one.
function spaceCount(here, root) {
  if (here.length > 1) return { cause: `Herdr spaces ${here.map(({ id }) => id).join(', ')} all have folder ${root}`, fix: 'close all but one, then rerun herdr-check' };
  if (here.length === 0) return { cause: `no Herdr space has folder ${root}`, fix: FIX_SETUP };
  return null;
}

// The coordinator as the open command judges it: a Coordinator tab in the one local space whose folder is the root.
async function coordinatorStep({ root, machine, env }) {
  if (machine.platform === 'win32') return windowsCoordinatorStep({ root, machine, env });
  let spaces;
  try {
    spaces = await listSpaces(herdrTool(machine, env, 'herdr-app'));
  } catch (error) {
    return unavailable('coordinator', messageOf(error), 'check that herdr-app answers in this login, then rerun herdr-check');
  }
  const here = localSpaces(spaces, root);
  const bad = spaceCount(here, root);
  if (bad) return notDone('coordinator', bad.cause, bad.fix);
  if (!here[0].tabs.some(({ name }) => name === COORDINATOR_TAB)) return notDone('coordinator', `space ${here[0].id} has no ${COORDINATOR_TAB} tab`, FIX_SETUP);
  return done('coordinator');
}

// On Windows the coordinator is its Herdr tab with a terminal that runs.
async function windowsCoordinatorStep({ root, machine, env }) {
  let found;
  try {
    found = await coordinatorTerminals({ root, herdrApp: herdrTool(machine, env, 'herdr-app'), hc: herdrTool(machine, env, 'hc'), platform: 'win32' });
  } catch (error) {
    return unavailable('coordinator', messageOf(error), 'check that herdr-app and hc answer in this login, then rerun herdr-check');
  }
  if (!found.space) return notDone('coordinator', `no Herdr space has folder ${root}`, FIX_SETUP);
  if (!found.tab) return notDone('coordinator', `space ${found.space.id} has no ${COORDINATOR_TAB} tab`, FIX_SETUP);
  if (!found.terminals.some(({ running }) => running)) return notDone('coordinator', `the ${COORDINATOR_TAB} tab ${found.tab.id} runs no coordinator`, FIX_SETUP);
  return done('coordinator');
}

// Re-reads the Windows coordinator step every COORDINATOR_POLL until it is done or COORDINATOR_WAIT has passed on the
// machine's clock, the time the reads take included; whether it ran.
async function waitForCoordinator({ root, machine, env }) {
  const deadline = machine.now() + COORDINATOR_WAIT;
  for (;;) {
    const step = await windowsCoordinatorStep({ root, machine, env });
    if (step.state === 'done') return { running: true };
    if (machine.now() >= deadline) return { running: false, cause: step.cause };
    await machine.sleep(COORDINATOR_POLL);
  }
}

// Keep these checks in step with the scheduler's independently installed notification reader.
const NOTIFICATION_MAX_BYTES = 1024 * 1024;
const notificationKeys = (value, keys) => typeof value === 'object' && value !== null && !Array.isArray(value)
  && Object.keys(value).sort().join() === [...keys].sort().join();
const notificationPath = (value) => typeof value === 'string' && isAbsolute(value) && normalize(value) === value;

function notificationDirectory(path) {
  const info = lstatSync(path);
  // eslint-disable-next-line no-restricted-syntax -- plain realpath: not-windows, getuid self-check of the notification folder, POSIX only
  if (!info.isDirectory() || info.uid !== /** @type {() => number} */ (process.getuid)() || realpathSync(path) !== path) throw new Error('notification directory unavailable');
}

function notificationFile(fd, path) {
  const info = fstatSync(fd);
  const named = lstatSync(path);
  if (!info.isFile() || info.uid !== /** @type {() => number} */ (process.getuid)() || info.nlink !== 1 || (info.mode & 0o777) !== 0o600
    || !named.isFile() || named.dev !== info.dev || named.ino !== info.ino || named.nlink !== 1
    // eslint-disable-next-line no-restricted-syntax -- plain realpath: not-windows, getuid self-check of the notification file, POSIX only
    || realpathSync(path) !== path) throw new Error('notification file unavailable');
  return info;
}

function readNotificationJson(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (notificationFile(fd, path).size > NOTIFICATION_MAX_BYTES) throw new Error('notification state oversized');
    const bytes = Buffer.alloc(NOTIFICATION_MAX_BYTES + 1);
    let used = 0;
    let size;
    while ((size = readSync(fd, bytes, used, bytes.length - used, null)) > 0) {
      used += size;
      if (used > NOTIFICATION_MAX_BYTES) throw new Error('notification state oversized');
    }
    notificationFile(fd, path);
    return JSON.parse(bytes.subarray(0, used).toString('utf8'));
  } finally { closeSync(fd); }
}

function notificationMorning(value) {
  if (!notificationKeys(value, ['time', 'timeZone'])
    || typeof value.time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value.time)
    || typeof value.timeZone !== 'string' || /^[+-]/.test(value.timeZone)) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: value.timeZone }).format(); return true; }
  catch { return false; }
}

function notificationConfiguration(configHome) {
  const path = join(configHome, 'fabraik', 'notifications.json');
  let config;
  try { config = readNotificationJson(path); }
  catch (error) { if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return null; throw error; }
  if (!notificationKeys(config, ['format', 'login', 'claudeConfigDir', 'trustedDirectory', 'morning']) || config.format !== 1
    || !isGitHubLogin(config.login) || !notificationMorning(config.morning)
    || !notificationPath(config.claudeConfigDir) || !notificationPath(config.trustedDirectory)) throw new Error('notification configuration unavailable');
  notificationDirectory(config.claudeConfigDir);
  notificationDirectory(config.trustedDirectory);
  if (readdirSync(config.trustedDirectory).length !== 0) throw new Error('notification configuration unavailable');
  for (let parent = config.trustedDirectory;; parent = dirname(parent)) {
    const marker = join(parent, '.git');
    if ((existsSync(marker) && (!lstatSync(marker).isDirectory() || existsSync(join(marker, 'HEAD'))))
      || (existsSync(join(parent, 'HEAD')) && existsSync(join(parent, 'objects')) && existsSync(join(parent, 'refs')))) {
      throw new Error('notification configuration unavailable');
    }
    if (dirname(parent) === parent) break;
  }
  return config;
}

function notificationsStep(manager, managerFailure, account) {
  if (managerFailure) return unavailable('notifications', managerFailure, FIX_MANAGER);
  let config;
  try {
    config = configHome(manager, account);
  } catch (error) {
    return unavailable('notifications', messageOf(error), FIX_MANAGER);
  }
  try {
    return done('notifications', notificationConfiguration(config) ? 'on' : 'off');
  } catch (error) {
    return notDone('notifications', messageOf(error), `correct \`${join(config, 'fabraik', 'notifications.json')}\` as herdr-setup step 5 says`);
  }
}

// The command the logon shim runs to reopen the coordinator at logon: `node` runs `fabraik` for the repository at `root`.
export const restartCommand = ({ node, fabraik, root, login }) => `"${node}" "${fabraik}" herdr-login --target "${root}" --login ${login}`;
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const runValueName = (root) => `Fabraik coordinator ${win32.basename(root)} ${sha256(root).slice(0, 8)}`;

// The logon shim setup writes for the repository at `root`, the file recording its hash, its bytes (cmd reads `%` in a
// batch file, so each is doubled) and the Run data, which names only the shim. cmd reads a batch file in the OEM code page,
// so the first line, pure ASCII, switches it to UTF-8 before the command line holds a non-ASCII path. The second line turns
// delayed expansion off, since cmd strips `!` from a line when the user has turned it on.
function logonShim({ root, home, machine, login }) {
  const shim = join(panelPaths(home).state, `logon-${sha256(root).slice(0, 8)}.cmd`);
  return { shim, record: `${shim}.sha256`, bytes: Buffer.from(`@chcp 65001 >nul\r\n@setlocal DisableDelayedExpansion\r\n@${restartCommand({ node: machine.node, fabraik: machine.fabraik, root, login }).replaceAll('%', '%%')}\r\n`), data: `"${shim}"` };
}

// The bytes of `path`, null where it is absent; throws where it cannot be read.
function readIfPresent(path) {
  try {
    return readFileSync(path);
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') return null;
    throw error;
  }
}

const regExe = (env) => win32.join(env.SystemRoot, 'System32', 'reg.exe');

// The data of the per-user Run value `name`, null where it is absent; throws where reg.exe does not say. The key is read
// from reg.exe's UTF-16 export, which is independent of the console's code page and writes names and data exactly as
// stored. The whole key is read, so a missing value reads the same in any display language. One known limit: a string
// value whose data holds a line break is refused as unreadable.
function runValueData(machine, env, name) {
  const folder = mkdtempSync(join(tmpdir(), 'fabraik-run-key-'));
  try {
    const file = join(folder, 'run.reg');
    const exported = machine.run(regExe(env), ['export', RUN_KEY, file, '/y'], { env });
    if (exported.status !== 0) throw new Error(exported.stderr?.trim() || exported.error?.message || `reg export exited ${exported.status}`);
    const bytes = readFileSync(file);
    if (bytes[0] !== 0xff || bytes[1] !== 0xfe) throw new Error('reg export did not write UTF-16');
    return stringValue(bytes.subarray(2).toString('utf16le'), name);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

// The string value `name` in the Run key's section of a reg.exe export, null where absent. A value of another type, its
// continued lines included, and the default value never match; a line that is none of the forms reg.exe writes is refused.
// The value name is compared as exported, since a value name built from a Windows folder name holds no `\` or `"`.
// An unreadable line is named by its number, since another program's data may hold a credential.
function stringValue(text, name) {
  const unread = (number) => new Error(`reg export wrote a line herdr-setup does not read: line ${number}`);
  const unescape = (quoted) => quoted.replace(/\\(["\\])/g, '$1');
  const lines = text.split(/\r?\n/);
  let index = lines.indexOf(`[${RUN_KEY_HEADING}]`);
  if (index === -1) throw new Error('reg export did not list the key');
  let found = null;
  for (index += 1; index < lines.length && !lines[index].startsWith('['); index += 1) {
    const line = lines[index];
    if (line === '') continue;
    const value = /^(?:"((?:[^"\\]|\\["\\])*)"|@)=(.*)$/s.exec(line);
    if (value === null) throw unread(index + 1);
    const [, key, data] = value;
    const string = /^"((?:[^"\\]|\\["\\])*)"$/.exec(data);
    if (string !== null) {
      if (key === name) found = unescape(string[1]);
    } else {
      if (!/^(?:dword:[0-9a-f]{8}|hex(?:\([0-9a-f]+\))?:(?:[0-9a-f]{2}(?:,[0-9a-f]{2})*,?)?\\?)$/i.test(data)) throw unread(index + 1);
      for (let last = line; last.endsWith('\\'); ) {
        if (index + 1 >= lines.length || !/^ +[0-9a-f]{2}(?:,[0-9a-f]{2})*,?\\?$/i.test(lines[index + 1])) throw unread(index + (index + 1 >= lines.length ? 1 : 2));
        last = lines[++index];
      }
    }
  }
  return found;
}

// The projects a Home's `answers` find usable; a refused project's own unit or Run value is left alone.
/** @param {NonNullable<ReturnType<typeof homeProjectUses>>} answers */
const usableProjects = (answers) => answers.filter(({ use }) => use === 'usable').map(({ entry }) => ({ name: entry.name, root: entry.path }));

// The names of the Run values still present for the coordinated projects of the Home at `home` whose folder exists on
// this machine, the Home's own value left out.
function coordinatedRunValues(projects, home, machine, env) {
  const own = runValueName(home);
  return projects
    .filter(({ root }) => existsSync(root))
    .map(({ root }) => runValueName(longRealpath(root, machine.platform)))
    .filter((name) => name !== own && runValueData(machine, env, name) !== null);
}

// Whether the per-user Run value reopens the coordinator, read with reg.exe and compared, never run; in a Home also
// whether no coordinated project keeps its own.
function restartStep({ root, machine, env }) {
  const name = runValueName(root);
  /** @type {{ name: string, root: string }[] | null} */
  let projects = null;
  try {
    if (homeRepositories(root) !== null) projects = usableProjects(homeProjectUses(root) ?? []);
  } catch (error) {
    return unavailable('restart', messageOf(error), 'correct .agents/home-projects.json, then rerun herdr-check');
  }
  try {
    const read = machine.run('gh', ['api', 'user', '--jq', '.login'], { env });
    const login = read.stdout?.trim() ?? '';
    if (read.status !== 0 || !isGitHubLogin(login)) return unavailable('restart', 'gh gave no GitHub login', 'run gh auth login, then rerun herdr-check');
    const { shim, record, bytes, data: expected } = logonShim({ root, home: herdrHome(env, machine.account), machine, login });
    const data = runValueData(machine, env, name);
    if (data === null) return notDone('restart', `no Run value ${name}`, FIX_SETUP);
    if (data !== expected) return notDone('restart', `the Run value ${name} runs ${data}, not ${expected}`, FIX_SETUP);
    let written;
    let recorded;
    try {
      written = readIfPresent(shim);
      recorded = written === null ? null : readIfPresent(record);
    } catch (error) {
      return unavailable('restart', messageOf(error), FIX_PANEL);
    }
    if (written === null) return notDone('restart', `no logon shim at ${quote(shim)}`, FIX_SETUP);
    if (recorded === null) return notDone('restart', `no recorded hash at ${quote(record)}`, FIX_SETUP);
    if (recorded.toString('utf8').trim() !== sha256(written)) return notDone('restart', `the logon shim ${quote(shim)} no longer matches the hash ${quote(record)} records`, FIX_SETUP);
    if (!written.equals(bytes)) return notDone('restart', `the logon shim ${quote(shim)} differs from the shim herdr-setup writes`, FIX_SETUP);
    const remaining = projects ? coordinatedRunValues(projects, root, machine, env) : [];
    return remaining.length === 0 ? done('restart') : notDone('restart', `coordinated projects keep their own Run values ${remaining.join(', ')}`, FIX_SETUP);
  } catch (error) {
    return unavailable('restart', messageOf(error), FIX_REG);
  }
}

// The id of the one local Herdr space whose folder is `root`, as the unit's `--space` takes it; throws naming why not.
async function homeSpaceId({ root, machine, env }) {
  const here = localSpaces(await listSpaces(herdrTool(machine, env, 'herdr-app')), root);
  const bad = spaceCount(here, root);
  if (bad) throw new Error(bad.cause);
  return plainSpaceId(here[0]);
}

function plainSpaceId({ id }) {
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error(`Herdr space id ${quote(id)} is not a plain id`);
  return id;
}

// Whether the Home's one login unit is in place and enabled and no coordinated project keeps its own enabled, read and
// never run; null outside a Home.
async function startupStep({ root, env, machine, manager, managerFailure }) {
  let projects;
  try {
    if (homeRepositories(root) === null) return null;
    projects = usableProjects(homeProjectUses(root) ?? []);
  } catch (error) {
    return unavailable('startup', messageOf(error), 'correct .agents/home-projects.json, then rerun herdr-check');
  }
  if (managerFailure) return unavailable('startup', managerFailure, FIX_MANAGER);
  try {
    const herdrApp = onPath(env, 'herdr-app');
    if (herdrApp === null) return unavailable('startup', 'no herdr-app on PATH', 'check that herdr-app is on PATH in this login, then rerun herdr-check');
    const read = machine.run('gh', ['api', 'user', '--jq', '.login'], { env });
    const login = read.stdout?.trim() ?? '';
    if (read.status !== 0 || !isGitHubLogin(login)) return unavailable('startup', 'gh gave no GitHub login', 'run gh auth login, then rerun herdr-check');
    let folders;
    try {
      folders = unitFiles(configHome(manager, machine.account));
    } catch (error) {
      return unavailable('startup', messageOf(error), FIX_MANAGER);
    }
    const { file, wants } = folders;
    const here = localSpaces(await listSpaces(herdrTool(machine, env, 'herdr-app')), root);
    const bad = spaceCount(here, root);
    if (bad) return notDone('startup', bad.cause, bad.fix);
    const expected = homeUnitText({ herdrApp, node: process.execPath, spaceId: plainSpaceId(here[0]), root, login });
    if (!present(file)) return notDone('startup', `no unit at ${quote(file)}`, FIX_SETUP);
    if (readFileSync(file, 'utf8') !== expected) return notDone('startup', `${quote(file)} differs from the unit herdr-setup writes`, FIX_SETUP);
    if (!present(join(wants, HOME_UNIT))) return notDone('startup', `${HOME_UNIT} is not enabled`, FIX_SETUP);
    const own = projects.find((project) => projectUnitName(project.root) !== HOME_UNIT && present(join(wants, projectUnitName(project.root))));
    if (own) return notDone('startup', `${projectUnitName(own.root)} of project ${own.name} is still enabled`, FIX_SETUP);
    return done('startup');
  } catch (error) {
    return unavailable('startup', messageOf(error), 'check that herdr-app and gh answer in this login, then rerun herdr-check');
  }
}

// The check's step reports for the root checkout `repository`, read at `root`, its Home where a Home enrolls it: four, on
// Windows five, and in a Home on Linux five.
async function machineSteps({ root, repository, enrollment, env, machine }) {
  const { account } = machine;
  if (machine.platform === 'win32') {
    return [
      windowsCoreStep(machine, env, account, 'herdr-check'),
      panelStep({ root, repository, enrollment, home: herdrHome(env, account), machine }),
      await coordinatorStep({ root, machine, env }),
      done('notifications', 'off (notifications run on Linux only)'),
      restartStep({ root, machine, env }),
    ];
  }
  const runEnvironment = commandEnvironment(env, account);
  let manager = new Map();
  let managerFailure;
  try {
    manager = managerEnvironment(machine, runEnvironment);
  } catch (error) {
    managerFailure = messageOf(error);
  }
  const startup = await startupStep({ root, env, machine, manager, managerFailure });
  return [
    coreStep(machine, runEnvironment, account, 'herdr-check'),
    panelStep({ root, repository, enrollment, home: herdrHome(env, account), machine }),
    await coordinatorStep({ root, machine, env }),
    notificationsStep(manager, managerFailure, account),
    ...(startup ? [startup] : []),
  ];
}

const gitReader = (gitRun, root) => (args) => {
  const run = gitRun(['-C', root, ...args]);
  if (run.status !== 0) throw new Error(run.stderr);
  return run.stdout;
};

export async function runHerdrCheck({ target, env, machine = productionMachine, log }) {
  const gitRun = gitRunner(machine);
  let repository;
  try {
    repository = rootCheckout(gitRun, repositoryRoot(gitRun, target));
  } catch (error) {
    log(`herdr-check: unavailable (${quote(messageOf(error))}); name the top folder of a repository with --target DIR`);
    return 4;
  }
  const { root, enrollment } = operationalRoot(repository, herdrHome(env, machine.account));
  const steps = await machineSteps({ root, repository, enrollment, env, machine });
  for (const step of steps) log(step.line);
  if (steps.some((step) => step.state === 'unavailable')) return 4;
  return steps.some((step) => step.state === 'not done') ? 1 : 0;
}

// The Run value setup writes on Windows with its logon shim, and the data the value holds now (null where absent);
// throws a refusal where the data is too long for Windows or reg.exe does not answer.
function restartValue({ root, home, env, machine, login }) {
  const name = runValueName(root);
  const shim = logonShim({ root, home, machine, login });
  if (shim.data.length >= RUN_COMMAND_LIMIT) throw refusal(`the Run command is ${shim.data.length} characters; it must be under ${RUN_COMMAND_LIMIT}`, 'move the Herdr home to a shorter path, then rerun herdr-setup');
  try {
    return { name, ...shim, current: runValueData(machine, env, name) };
  } catch (error) {
    throw refusal(`reg.exe at ${regExe(env)} did not answer: ${messageOf(error)}`, FIX_RETRY);
  }
}

// Every machine read setup makes before its first change, in the plan's order, as what it will change and the login it
// opens the coordinator for; throws a refusal.
function preflight({ root, env, machine }) {
  const { account } = machine;
  const windows = machine.platform === 'win32';
  const runEnvironment = commandEnvironment(env, account);
  const core = windows ? windowsCoreStep(machine, env, account, 'herdr-setup') : coreStep(machine, runEnvironment, account, 'herdr-setup');
  if (core.state !== 'done') throw refusal(`core ${core.state}: ${core.cause}`, core.fix);
  const read = machine.run('gh', ['api', 'user', '--jq', '.login'], { env });
  const login = read.stdout?.trim() ?? '';
  if (read.status !== 0 || !isGitHubLogin(login)) throw refusal('gh gave no GitHub login', 'run gh auth login, then rerun herdr-setup');
  const home = herdrHome(env, account);
  const restart = windows ? restartValue({ root, home, env, machine, login }) : null;
  const projects = homeProjects(root);
  const startup = windows || projects === null ? null : homeStartup({ projects, root, env, machine, runEnvironment });
  let retiring = [];
  if (windows && projects !== null) {
    try {
      retiring = coordinatedRunValues(projects, root, machine, env);
    } catch (error) {
      throw refusal(`reg.exe at ${regExe(env)} did not answer: ${messageOf(error)}`, FIX_RETRY);
    }
  }

  const { panel, record } = panelPaths(home);
  /** @type {{ previous: string[] } | { refresh: true, canonical: string, expectedReceipt: ReturnType<typeof validateReceipt>, expectedRecord: object, repositories: string[] } | { canonical: string, expectedReceipt: ReturnType<typeof validateReceipt> } | null} */
  let panelChange = null;
  if (present(panel)) {
    // The record is read once: the refresh is bound to the record this decision read.
    const owned = ownedRecord(record, panel);
    if (!owned) throw refusal(`${panel} does not match the panel ${record} records`, 'move it aside, then rerun herdr-setup');
    let enrolled;
    try {
      enrolled = enrollingHome(root, owned.repositories);
    } catch (error) {
      throw refusal(messageOf(error), 'correct the project list of the Home that enrolls this repository, then rerun herdr-setup');
    }
    // A Home that lists this repository without enrolling it does not own its machine setup, so setup goes on here.
    if (enrolled.use === 'usable') throw refusal(`${root} is enrolled in Home ${enrolled.home}; machine setup runs there`, `run ${setupCommand(machine, enrolled.home)}`);
    const drift = releaseDrift({ repository: root, home: null, panelRelease: owned.release, machine, command: 'herdr-setup' });
    const listed = owned.repositories.includes(root);
    if (drift?.refresh) {
      const { canonical, receipt } = drift.refresh;
      panelChange = { refresh: true, canonical, expectedReceipt: receipt, expectedRecord: owned, repositories: listed ? owned.repositories : [...owned.repositories, root] };
    } else if (drift && 'state' in drift) {
      throw refusal(drift.cause, drift.fix);
    } else if (!listed) {
      panelChange = { previous: owned.repositories };
    }
  } else {
    const fix = `run node <distribution>/scripts/fabraik.mjs herdr <tag> --repository ${quote(root)} with this repository's release, then rerun herdr-setup`;
    try {
      checkContained(root, MANIFEST_PATH);
      const stat = lstatSync(join(root, MANIFEST_PATH), { throwIfNoEntry: false });
      if (!stat?.isFile()) throw new Error(`${MANIFEST_PATH} is not a regular file (${stat ? kindOf(stat) : 'missing'})`);
      const { canonical, release } = readManifest(root);
      requireReleaseRepository(canonical);
      panelChange = { canonical, expectedReceipt: validateReceipt(release) };
    } catch (error) {
      throw refusal(`no queue panel and no release record to install it from (${messageOf(error)})`, fix);
    }
  }
  return { home, panelChange, login, restart, startup, retiring };
}

// The coordinated projects of the Home at `root`, null outside a Home; throws a refusal where the list is invalid.
function homeProjects(root) {
  try {
    return homeRepositories(root) === null ? null : usableProjects(homeProjectUses(root) ?? []);
  } catch (error) {
    throw refusal(messageOf(error), 'correct .agents/home-projects.json, then rerun herdr-setup');
  }
}

// What setup changes for a Home on Linux; throws a refusal before any change where the herdr-app or the manager is
// unusable, a path would need escaping in the unit, or a unit setup did not write holds the name.
function homeStartup({ projects, root, env, machine, runEnvironment }) {
  const herdrApp = onPath(env, 'herdr-app');
  if (herdrApp === null) throw refusal('no herdr-app on PATH', 'install Herdr as step 1 of the herdr-setup skill says, then rerun herdr-setup');
  for (const path of [root, process.execPath, herdrApp]) {
    if (/["'\\$%]|\p{Cc}/u.test(path)) throw refusal(`${quote(path)} holds a character the Home unit cannot carry`, 'move it to a path without quotes, backslashes, $, % or control characters, then rerun herdr-setup');
  }
  let files;
  try {
    files = unitFiles(configHome(managerEnvironment(machine, runEnvironment), machine.account));
  } catch (error) {
    throw refusal(`the user manager's configuration folder is unknown: ${messageOf(error)}`, FIX_MANAGER.replace('herdr-check', 'herdr-setup'));
  }
  if (present(files.file) && readFileSync(files.file, 'utf8').split('\n')[0] !== HOME_UNIT_MARKER) {
    throw refusal(`${quote(files.file)} was not written by herdr-setup`, 'move it aside, then rerun herdr-setup');
  }
  const listed = projectsFromListBytes(readFileSync(join(root, '.agents', 'home-projects.json'), 'utf8'), (cause) => new Error(cause), root);
  for (const { root: path } of projects) {
    const other = listed.find((entry) => entry.path !== path && projectUnitName(entry.path) === projectUnitName(path));
    if (other) throw refusal(`${path} and ${other.path} share the unit name ${projectUnitName(path)}`, 'rename one clone folder, then rerun herdr-setup');
  }
  return { projects, herdrApp, files, runEnvironment };
}

// Writes the Home unit where its bytes differ, enables it, and disables each coordinated project's own unit that is
// enabled; whether it changed anything. Throws naming the step that failed.
async function installStartup({ root, env, machine, login, startup }) {
  const { projects, herdrApp, files, runEnvironment } = startup;
  const systemctl = (...args) => {
    const run = machine.run('systemctl', ['--user', ...args], { env: runEnvironment });
    if (run.status !== 0) throw new Error(`systemctl --user ${args.join(' ')} failed: ${run.stderr?.trim() || run.error?.message || `exit ${run.status}`}`);
  };
  let spaceId;
  try {
    spaceId = await homeSpaceId({ root, machine, env });
  } catch (error) {
    throw new Error(`reading the Home's Herdr space failed: ${messageOf(error)}`);
  }
  const text = homeUnitText({ herdrApp, node: process.execPath, spaceId, root, login });
  const differs = !present(files.file) || readFileSync(files.file, 'utf8') !== text;
  if (differs) {
    try {
      mkdirSync(files.folder, { recursive: true });
      writeFileSync(files.file, text);
    } catch (error) {
      throw new Error(`writing ${quote(files.file)} failed: ${messageOf(error)}`);
    }
  }
  const enabling = differs || !present(join(files.wants, HOME_UNIT));
  if (enabling) {
    systemctl('daemon-reload');
    systemctl('enable', HOME_UNIT);
  }
  const retiring = projects.map(({ root: path }) => projectUnitName(path)).filter((name) => name !== HOME_UNIT && present(join(files.wants, name)));
  for (const name of retiring) systemctl('disable', '--', name);
  return enabling || retiring.length > 0;
}

// Why the coordinator's open command did not open it: its last stdout line, else from stderr the error line a
// module-load failure prints (Node ends it with a version banner), else stderr's last line that is not the banner,
// cut to 500 characters.
function openFailure({ status, stdout, stderr }) {
  const lines = (text) => (text ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
  const errors = lines(stderr);
  const cause = lines(stdout).at(-1) ?? errors.find((line) => /^[A-Za-z]*Error\b[^:]*:/.test(line)) ?? errors.filter((line) => !/^Node\.js v\d/.test(line)).at(-1);
  return cause?.slice(0, 500) ?? `scripts/coordinator.mjs open exited ${status} with no message`;
}

export async function runHerdrSetup({ target, env, exec, machine = productionMachine, log }) {
  const refuse = (cause, fix) => {
    log(`herdr-setup: refused (${quote(cause)}); nothing was changed; ${fix}`);
    return 1;
  };
  const gitRun = gitRunner(machine);
  let root;
  try {
    root = repositoryRoot(gitRun, target);
  } catch (error) {
    return refuse(messageOf(error), 'name the top folder of the root checkout with --target DIR');
  }
  const dirs = gitRun(['-C', root, 'rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir']);
  if (dirs.status !== 0) return refuse(dirs.stderr?.trim() || 'git did not name the repository folder', 'name the top folder of the root checkout with --target DIR');
  const [gitDir, commonDir] = dirs.stdout.trim().split('\n');
  if (gitDir !== commonDir) return refuse(`${root} is a linked worktree`, 'name the root checkout with --target DIR, then rerun herdr-setup');
  // The coordinator takes the parent of the common git folder as the root.
  // eslint-disable-next-line no-restricted-syntax -- plain realpath: trust, both sides are plain resolutions of Git output
  if (realpathSync(dirname(commonDir)) !== root) return refuse(`the git folder ${commonDir} is not inside ${root}`, "run herdr-setup at the repository's root checkout, whose .git folder is inside it");
  const git = gitReader(gitRun, root);
  const problem = mainSettingProblem(git);
  if (problem) return refuse(problem.cause, problem.fix);
  if (machine.platform !== 'linux' && machine.platform !== 'win32') return refuse(`herdr-setup sets up Linux and Windows machines only, not ${machine.platform}`, 'run herdr-setup on the Linux machine that runs Herdr');
  const command = join(root, 'scripts', 'coordinator.mjs');
  if (!statSync(command, { throwIfNoEntry: false })?.isFile()) return refuse('this checkout has no scripts/coordinator.mjs', 'bring the root checkout up to date with main, then rerun herdr-setup');
  let plan;
  try {
    plan = preflight({ root, env, machine });
  } catch (error) {
    return refuse(messageOf(error), /** @type {{ fix?: string }} */ (error).fix ?? FIX_RETRY);
  }
  const { home, panelChange, login, restart, startup, retiring } = plan;

  // This run's own effects, each with what it leaves and how to undo it, undone newest first; the undo returns what
  // it could not undo.
  const undo = [];
  // The panel's list as it stands now; throws where the record cannot be read or is not owned.
  const currentList = () => {
    const { panel, record } = panelPaths(home);
    const owned = ownedRecord(record, panel);
    if (!owned) throw new Error(`${panel} does not match the panel ${record} records`);
    return owned.repositories;
  };
  const withoutRoot = () => currentList().filter((listed) => listed !== root);
  // The release a refresh installed, which no undo removes; null where this run refreshed nothing.
  /** @type {string | null} */
  let refreshed = null;
  const keptRefresh = (remains) => `the queue panel was refreshed to release ${refreshed} and is kept; ${remains.length > 0 ? `the undo left in place ${remains.join(', ')}` : 'nothing else was left'}`;
  const undoAll = () => {
    const remains = [];
    for (const { leaves, revert } of undo.reverse()) {
      try {
        revert(remains);
      } catch (error) {
        const left = remainsOf(error);
        remains.push(`${leaves} (${quote(messageOf(error))})`, ...(left ? [left] : []));
      }
    }
    return remains;
  };
  const rollBack = (step, cause, staged) => {
    const remains = [...(staged ? [staged] : []), ...undoAll()];
    if (refreshed !== null) {
      log(`herdr-setup: incomplete (${step} failed: ${quote(cause)}); ${keptRefresh(remains)}; ${FIX_RETRY}`);
      return 4;
    }
    if (remains.length > 0) {
      log(`herdr-setup: incomplete (${step} failed: ${quote(cause)}); the undo left in place ${remains.join(', ')}; undo those by hand, then rerun herdr-setup`);
      return 4;
    }
    log(`herdr-setup: rolled back (${step} failed: ${quote(cause)}); ${FIX_RETRY}`);
    return 1;
  };

  try {
    if (panelChange && 'previous' in panelChange) {
      writePanelRepositories({ home, repositories: [...panelChange.previous, root] });
      undo.push({ leaves: `${root} in the queue panel's list`, revert: () => writePanelRepositories({ home, repositories: withoutRoot() }) });
    } else if (panelChange && 'refresh' in panelChange) {
      const { canonical, expectedReceipt, expectedRecord, repositories } = panelChange;
      const status = await runHerdr({ tag: expectedReceipt.tag, canonical, expectedReceipt, expectedRecord, repositories, env: { ...env, HERDR_APP_HOME: home }, exec, run: machine.run, log });
      if (status === 4) {
        log('herdr-setup: incomplete (the panel refresh stopped part way as the herdr line says); follow that line, then rerun herdr-setup');
        return 4;
      }
      if (status !== 0) {
        log(`herdr-setup: refused (the panel refresh was refused as the herdr line says); nothing was changed; ${FIX_RETRY}`);
        return 1;
      }
      refreshed = expectedReceipt.tag;
    } else if (panelChange) {
      const paths = panelPaths(home);
      const created = new Set([paths.panel, paths.record, paths.tabs, paths.spaces, paths.layout, ...paths.staging]
        .filter((path) => !present(path)));
      const stateCreated = !present(paths.state);
      const installEnv = { ...env, HERDR_APP_HOME: home };
      const shown = shownLayout(machine, installEnv);
      /** @type {import('./fabraik-herdr.mjs').TrackedMod[]} */
      const tracked = [];
      const status = await runHerdr({
        ...panelChange, tag: panelChange.expectedReceipt.tag, repositories: [root], env: installEnv, exec, run: machine.run, log,
        onTrackedMod: (mod) => {
          for (const path of mod.paths) created.delete(path);
          tracked.push(mod);
        },
      });
      if (status !== 0 && status !== 4) throw new Error('the panel install was refused as the herdr line says');
      undo.push({
        leaves: `the queue panel files under ${home}`,
        revert: (remains) => {
          // An unfinished record cannot show that another repository was added to this panel.
          let listed = [root];
          try {
            listed = currentList();
          } catch {
            // Continue with undo of this install's files.
          }
          if (listed.length !== 1 || listed[0] !== root) return writePanelRepositories({ home, repositories: listed.filter((repository) => repository !== root) });
          // Leave the fabraik layout before removing any of its files.
          if (shown !== null && shown !== 'fabraik' && shownLayout(machine, installEnv) === 'fabraik') {
            const back = machine.run('herdr-app', ['do', 'layout.switch', '--name', shown], { env: installEnv });
            if (back.status !== 0) throw new Error(`herdr-app did not switch the window back to the ${shown} layout: ${back.stderr?.trim() || back.stdout?.trim() || back.error?.message || `exit ${back.status}`}`);
          }
          let modStagingLeft = false;
          for (const { paths: [target, ...staging], write } of tracked) {
            for (const path of [target, ...staging]) {
              try {
                if (write?.path === path) removeOwnedMod(path, write.identity, write.hashes);
                else if (present(path)) throw new Error('this setup did not create it');
              } catch (error) {
                remains.push(`${quote(path)} (${quote(messageOf(error))})`);
                if (path !== target) modStagingLeft = true;
              }
            }
          }
          for (const path of created) rmSync(path, { recursive: true, force: true });
          if (stateCreated && !modStagingLeft && present(paths.state)) rmdirSync(paths.state);
        },
      });
      if (status === 4) throw new Error('the panel install stopped part way as the herdr line says');
    }
  } catch (error) {
    return rollBack('the panel', messageOf(error), remainsOf(error));
  }

  // Exit 0 opened the tab and 5 found it open; scripts/coordinator.mjs documents the others.
  const opened = machine.run(process.execPath, [command, 'open', '--login', login], { env, cwd: root });
  for (const line of (opened.stdout ?? '').split('\n')) if (line.trim()) log(line);
  if (opened.status === null) {
    const remains = undoAll();
    const undone = refreshed !== null ? keptRefresh(remains) : remains.length > 0 ? `the undo left in place ${remains.join(', ')}` : 'the panel change was undone';
    log(`herdr-setup: incomplete (scripts/coordinator.mjs open did not finish: ${quote(opened.error?.message ?? opened.signal ?? 'no exit status')}); ${undone}; it is unknown whether the Coordinator tab opened, so read the project's Herdr space, then rerun herdr-setup`);
    return 4;
  }
  if (opened.status !== 0 && opened.status !== 5) return rollBack('opening the coordinator', openFailure(opened));

  // The shim, its hash record and then the Run value are written once the coordinator is open, each only where it
  // does not already hold its bytes.
  let shimChanged = false;
  if (restart) {
    try {
      mkdirSync(dirname(restart.shim), { recursive: true });
      for (const [path, bytes] of [[restart.shim, restart.bytes], [restart.record, Buffer.from(`${sha256(restart.bytes)}\n`)]]) {
        /** @type {Buffer | null} */
        let current = null;
        // A link is never trusted for its target's bytes: the staged write replaces it.
        if (lstatSync(path, { throwIfNoEntry: false })?.isFile()) {
          try {
            current = readIfPresent(path);
          } catch {
            // An unreadable file is written over, or its write names the cause.
          }
        }
        if (current === null || !current.equals(bytes)) {
          writeStaged(`${path}.new`, path, bytes);
          shimChanged = true;
        }
      }
    } catch (error) {
      log(`herdr-setup: incomplete (writing the logon shim failed: ${messageOf(error)}); the panel entry and the coordinator's tab are left in place; correct the cause, then rerun herdr-setup`);
      return 4;
    }
  }
  const writesRunValue = restart !== null && restart.current !== restart.data;
  if (writesRunValue) {
    const added = machine.run(regExe(env), ['add', RUN_KEY, '/v', restart.name, '/t', 'REG_SZ', '/d', restart.data, '/f'], { env });
    if (added.status !== 0) {
      log(`herdr-setup: incomplete (writing the Run value failed: ${added.stderr?.trim() || added.error?.message || `reg add exited ${added.status}`}); the panel entry and the coordinator's tab are left in place; ${FIX_RETRY}`);
      return 4;
    }
  }

  // A coordinated project's own Run value is deleted once the Home's own is in place.
  for (const name of retiring) {
    const deleted = machine.run(regExe(env), ['delete', RUN_KEY, '/v', name, '/f'], { env });
    if (deleted.status !== 0) {
      log(`herdr-setup: incomplete (deleting the Run value ${name} failed: ${deleted.stderr?.trim() || deleted.error?.message || `reg delete exited ${deleted.status}`}); the panel entry and the coordinator's tab are left in place; ${FIX_RETRY}`);
      return 4;
    }
  }

  let startupChanged = false;
  if (startup) {
    try {
      startupChanged = await installStartup({ root, env, machine, login, startup });
    } catch (error) {
      log(`herdr-setup: incomplete (${messageOf(error)}); the panel entry and the coordinator's tab are left in place; ${FIX_RETRY}`);
      return 4;
    }
  }

  if (machine.platform === 'win32' && opened.status === 0) {
    await waitForCoordinator({ root, machine, env });
  }

  // Closing a coordinator that runs is not this command's, so a step the final check does not find leaves both effects.
  const steps = await machineSteps({ root, repository: root, enrollment: undefined, env, machine });
  for (const { line } of steps) log(line);
  const failing = steps.filter((report) => report.step !== 'notifications' && report.state !== 'done');
  if (failing.length > 0) {
    log(`herdr-setup: incomplete (the final check reports ${failing.map((report) => `${report.step} ${report.state}`).join(', ')}); the panel entry and the coordinator's tab are left in place; correct each step the check reports, then rerun herdr-check`);
    return 4;
  }
  if (undo.length === 0 && refreshed === null && opened.status === 5 && !shimChanged && !writesRunValue && !startupChanged && retiring.length === 0) {
    log(`herdr-setup: already set up for ${quote(root)}; nothing changed`);
    return 3;
  }
  log(`herdr-setup: set up ${quote(root)}: the queue panel lists it and its coordinator is open`);
  return 0;
}

// The command the per-user Run value starts at logon: it opens Herdr where no window answers, waits for it, opens the
// coordinator, waits for it to run and returns its exit code, where a failure holds the window at a terminal so the
// cause stays readable.
/** @typedef {{ interactive: boolean, node: string, now: () => number, waitForLine: () => unknown, sleep: (milliseconds: number) => unknown, run: (command: string, args: string[], options: object) => { status: number | null, error?: Error, signal?: string | null }, start: (command: string, args: string[]) => { error?: Error } | undefined | Promise<{ error?: Error } | undefined> }} LoginMachine */
/** @param {{ target: string, login: string, env: object, machine?: LoginMachine, log: (line: string) => void }} options */
export async function runHerdrLogin({ target, login, env, machine = productionMachine, log }) {
  if (!isGitHubLogin(login)) {
    log(`herdr-login: ${quote(login)} is not a GitHub login`);
    return 2;
  }
  const fail = async (status, cause) => {
    if (cause) log(cause);
    log('herdr-login: the coordinator did not open; this window stays open until Enter');
    if (machine.interactive) await machine.waitForLine();
    return status;
  };
  const answering = () => machine.run('herdr-app', ['ls'], { env }).status === 0;
  if (!answering()) {
    log('herdr-login: no Herdr window answers; starting Herdr');
    const started = await machine.start('herdr-app', []);
    if (started?.error) return fail(4, `herdr-login: Herdr could not be started: ${started.error.message}`);
    const deadline = machine.now() + HERDR_WAIT;
    while (!answering()) {
      if (machine.now() >= deadline) return fail(4, `herdr-login: Herdr did not answer within ${HERDR_WAIT / 1000} seconds; open Herdr from the Start menu, then ${FIX_SETUP}`);
      await machine.sleep(HERDR_POLL);
    }
  }
  const opened = machine.run(machine.node, [win32.join(target, 'scripts', 'coordinator.mjs'), 'open', '--login', login], { env, cwd: target, stdio: 'inherit' });
  if (opened.status === 5) return 0;
  if (opened.status !== 0) {
    return fail(opened.status ?? 1, opened.status === null ? `herdr-login: scripts/coordinator.mjs open did not run: ${opened.error?.message ?? opened.signal ?? 'no exit status'}` : undefined);
  }
  const coordinator = await waitForCoordinator({ root: target, machine, env });
  return coordinator.running ? 0 : fail(4, `herdr-login: the coordinator did not start: ${coordinator.cause}`);
}
