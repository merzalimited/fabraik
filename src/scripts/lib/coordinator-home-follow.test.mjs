// coordinator-home-follow.test.mjs: a home coordinator's follow-main of its projects, the settled-job holds on it, and an enrolled start's use of the Home's settings.
// Fixtures shared with the other coordinator test files are in coordinator-fixtures.mjs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { closeSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { lockLeadFile } from './cap-lock.mjs';
import { changedCoordinatedProjects, followMain, HOME_COORDINATOR_CONTRACT } from './coordinator.mjs';
import { gitEnvironment } from './factory-sync.mjs';
import { repairWorkflowSnapshot } from './workflow-pin.mjs';
import { OFF_LINUX, settingsText, gitFor, space, withCoordinator, RESET_SECONDS, committedRoot, pinGit, pinMark, WORKFLOW_CAPABILITIES,
  BOUND_CAPABILITIES, liveRecord, agyRecord, wireFixture, WIRE_COORDINATOR_GET, ENROLLED_OWNER, HOME_KIND_LABELS, homeListing, projectFolder, writeHomeList,
  writeCoordinatedList, NO_TERMINALS, launchesReplacement, resumeOptions, commitWorkflow, workflowRepository, retainedArgv, workflowLabels, addRetained,
  pinnedFixture, ROOT_ADVANCED, settledJobFollow, nativeArgv, codex, forwardWatcherRecord, enrolledRepository, homeJobFixture, runLabels,
  changingCalls, repoLookups, NODE_REPL_PID, oweContractDrain, enrolledIssue, enrolledBoardPage, homeRootBehind, FRESH_STARTS_PAUSE, deliveryWorld, DELIVERY_ORIGIN, DELIVERY_ID, DELIVERY_REPO, DELIVERY_LOCK_LEAF,
  addWorkerJob, jobFixture } from './coordinator-fixtures.mjs';
/** @typedef {import('./coordinator-fixtures.mjs').SettledChild} SettledChild */

// new behaviour
test("coordinator home: follow-main --project updates the project's clone, not the home", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, main: homeOid, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'],
    hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS } });
  writeHomeList(root);
  const clone = join(dirname(root), 'enrolled');
  const localOid = pinGit(clone, 'rev-parse', 'refs/heads/main');
  pinGit(clone, 'commit', '--allow-empty', '-m', 'Fetched main');
  const fetchedOid = pinGit(clone, 'rev-parse', 'refs/heads/main');
  pinGit(clone, 'update-ref', 'refs/remotes/origin/main', fetchedOid);
  pinGit(clone, 'reset', '--hard', localOid);
  const followed = run(['follow-main', '--project', 'enrolled', localOid, fetchedOid], { HC_TERMINAL_ID: 't0' });
  const report = followed.stdout + followed.stderr;
  assert.equal(followed.status, 0, report);
  assert.match(report, ROOT_ADVANCED);
  assert.equal(pinGit(clone, 'rev-parse', 'refs/heads/main'), fetchedOid);
  assert.equal(pinGit(root, 'rev-parse', 'refs/heads/main'), homeOid, "the home's main stays");
});

// existing behaviour
test("coordinator home: follow-main --project is not held by another enrolled project's live job", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Job t5 of `other` is live in its own space; `--project enrolled` judges only enrolled's root and jobs, so it still updates.
  const listing = (_name, home) => ({ spaces: [withCoordinator(space('sphome', 'Wire Project', [], null, home)),
    space('spenrolled', 'enrolled', [], null, join(dirname(home), 'enrolled')),
    space('spother', 'other', [['tbjob5', 'job 5']], null, join(dirname(home), 'other'))] });
  const listed = JSON.stringify({ terminals: [{ address: 't5', state: 'live', cwd: '/other' }] });
  const record = JSON.stringify({ ...liveRecord({ state: 'live' }), address: 't5', cwd: '/other',
    labels: { 'fabraik.role': 'job', 'fabraik.space': 'spother' } });
  const { root, main: homeOid, run } = wireFixture(t, { listing, projects: ['enrolled', 'other'],
    hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, 'ls:--label:fabraik.role=job:--label:fabraik.space=spother:--all:--json': listed, 'ls:--json': listed, 'get:t5:--json': record } });
  const entry = (name, project) => ({ name, path: join(dirname(root), name), repository: `${ENROLLED_OWNER}/${name}`,
    board: { tracker: 'github', owner: ENROLLED_OWNER, project }, coordinated: true });
  mkdirSync(join(root, '.agents'), { recursive: true });
  writeFileSync(join(root, '.agents', 'home-projects.json'), JSON.stringify({ projects: [entry('enrolled', 7), entry('other', 8)] }));
  const clone = join(dirname(root), 'enrolled');
  const localOid = pinGit(clone, 'rev-parse', 'refs/heads/main');
  pinGit(clone, 'commit', '--allow-empty', '-m', 'Fetched main');
  const fetchedOid = pinGit(clone, 'rev-parse', 'refs/heads/main');
  pinGit(clone, 'update-ref', 'refs/remotes/origin/main', fetchedOid);
  pinGit(clone, 'reset', '--hard', localOid);
  const followed = run(['follow-main', '--project', 'enrolled', localOid, fetchedOid], { HC_TERMINAL_ID: 't0' });
  const report = followed.stdout + followed.stderr;
  assert.equal(followed.status, 0, report);
  assert.equal(pinGit(clone, 'rev-parse', 'refs/heads/main'), fetchedOid);
  assert.equal(pinGit(root, 'rev-parse', 'refs/heads/main'), homeOid, "the home's main stays");
});

// Commits the home's project list as `edit` changes its parsed projects.
function editCoordinatedList(home, edit) {
  const path = join(home, '.agents', 'home-projects.json');
  const list = JSON.parse(readFileSync(path, 'utf8'));
  edit(list.projects);
  writeFileSync(path, JSON.stringify(list));
  pinGit(home, 'commit', '-am', 'Edit the home project list');
}

// new behaviour
test("coordinator home: follow-main holds the home's root while a job of an enrolled project uses it", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // The job belongs to the second of two coordinated projects, the first being idle. Its folder is only compared between its
  // listing and its record, so any one absolute path serves. A live job holds the home's root while fetched main changes
  // the home's project list, here the job's own project's board number; a retained one while it changes a shared contract,
  // the capability marker included.
  const listing = (name, home) => ({ spaces: [withCoordinator(space('sphome', name, [], null, home)),
    space('spenrolled', 'enrolled', [], null, join(dirname(home), 'enrolled')),
    space('spother', 'other', [['tbjob5', 'job 5']], null, join(dirname(home), 'other'))] });
  const cwd = '/other';
  const listed = (state) => JSON.stringify({ terminals: [{ address: 't5', state, cwd }] });
  const record = (state) => JSON.stringify({ ...liveRecord({ state }), address: 't5', cwd,
    labels: { 'fabraik.role': 'job', 'fabraik.space': 'spother' } });
  const jobKey = 'ls:--label:fabraik.role=job:--label:fabraik.space=spother:--all:--json';
  const empty = (root) => pinGit(root, 'commit', '--allow-empty', '-m', 'Fetched main');
  for (const { label, status, report, replies, commit } of [
    { label: 'retained', status: 7, report: /retained job record t5\b/,
      replies: { [jobKey]: listed('finished'), 'get:t5:--json': record('finished') },
      commit: (root) => {
        mkdirSync(join(root, 'scripts', 'lib'), { recursive: true });
        writeFileSync(join(root, 'scripts', 'lib', 'workflow-pin.mjs'), '// pin\n');
        pinGit(root, 'add', 'scripts/lib/workflow-pin.mjs');
        pinGit(root, 'commit', '-m', 'Fetched main');
      } },
    { label: 'capability', status: 7, report: /retained job record t5\b/,
      replies: { [jobKey]: listed('finished'), 'get:t5:--json': record('finished') },
      commit: (root) => {
        mkdirSync(join(root, 'scripts', 'lib'), { recursive: true });
        writeFileSync(join(root, WORKFLOW_CAPABILITIES), BOUND_CAPABILITIES);
        pinGit(root, 'add', WORKFLOW_CAPABILITIES);
        pinGit(root, 'commit', '-m', 'Fetched main');
      } },
    { label: 'idle', status: 0, report: ROOT_ADVANCED, replies: {}, commit: empty },
    { label: 'live', status: 7, report: /^live: Root update held: the home's project list changes while a job of project other is live or retained\.$/m,
      commit: (root) => editCoordinatedList(root, (projects) => { projects[1].board.project = 9; }),
      replies: { [jobKey]: listed('live'), 'ls:--json': listed('live'), 'get:t5:--json': record('live') } },
  ]) {
    const { root, run } = wireFixture(t, { listing, projects: ['enrolled', 'other'],
      hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, ...replies } });
    writeCoordinatedList(root, ['enrolled', 'other']);
    const { localOid, fetchedOid } = homeRootBehind(root, () => commit(root));
    const followed = run(['follow-main', localOid, fetchedOid], { HC_TERMINAL_ID: 't0' });
    const said = `${label}: ${followed.stdout}${followed.stderr}`;
    assert.equal(followed.status, status, said);
    assert.match(said, report, said);
    assert.equal(pinGit(root, 'rev-parse', 'refs/heads/main'), status === 0 ? fetchedOid : localOid, said);
  }
});

// new behaviour
test("coordinator home: follow-main leaves the home's root untouched when an enrolled project shares its Herdr space", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Herdr lists the enrolled project's folder under the home's own space id, so no read of it could show that project's jobs.
  const listing = (name, home) => ({ spaces: [withCoordinator(space('sphome', name, [], null, home)),
    space('sphome', 'enrolled', [], null, join(dirname(home), 'enrolled'))] });
  const { root, run } = wireFixture(t, { listing, projects: ['enrolled'], hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS } });
  writeCoordinatedList(root, ['enrolled']);
  const { localOid, fetchedOid } = homeRootBehind(root, () => pinGit(root, 'commit', '--allow-empty', '-m', 'Fetched main'));
  const followed = run(['follow-main', localOid, fetchedOid], { HC_TERMINAL_ID: 't0' });
  const said = followed.stdout + followed.stderr;
  assert.equal(followed.status, 1, said);
  assert.ok(said.includes('Root update unavailable: the local Herdr project space could not be verified.'), said);
  assert.equal(pinGit(root, 'rev-parse', 'refs/heads/main'), localOid, said);
});

// new behaviour
test("coordinator home: follow-main leaves the home's root untouched when its project list names a project twice", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS } });
  writeCoordinatedList(root, ['enrolled', 'enrolled']);
  const { localOid, fetchedOid } = homeRootBehind(root, () => pinGit(root, 'commit', '--allow-empty', '-m', 'Fetched main'));
  const followed = run(['follow-main', localOid, fetchedOid], { HC_TERMINAL_ID: 't0' });
  const said = followed.stdout + followed.stderr;
  assert.equal(followed.status, 1, said);
  assert.ok(said.startsWith('Root update unavailable:'), said);
  assert.ok(said.includes('is listed more than once'), said);
  assert.equal(pinGit(root, 'rev-parse', 'refs/heads/main'), localOid, said);
});

// new behaviour
test("coordinator home: follow-main leaves the home's root untouched when its project list cannot be read", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS } });
  mkdirSync(join(root, '.agents'), { recursive: true });
  writeFileSync(join(root, '.agents', 'home-projects.json'), '{');
  const { localOid, fetchedOid } = homeRootBehind(root, () => pinGit(root, 'commit', '--allow-empty', '-m', 'Fetched main'));
  const followed = run(['follow-main', localOid, fetchedOid], { HC_TERMINAL_ID: 't0' });
  const said = followed.stdout + followed.stderr;
  assert.equal(followed.status, 1, said);
  assert.ok(said.startsWith('Root update unavailable:'), said);
  assert.ok(said.includes('home-projects.json'), said);
  assert.equal(pinGit(root, 'rev-parse', 'refs/heads/main'), localOid, said);
});

// The two home drain holds, as the plan fixes them, naming the first project in list order whose job is live or retained.
const HOME_LIST_HOLD = (name) => `Root update held: the home's project list changes while a job of project ${name} is live or retained.`;

const HOME_CONTRACT_HOLD = (name) => `Root update held: a home coordinator contract changes while a job of project ${name} is live or retained.`;

// The first line of a follow-main report, or the whole output where none starts as one.
const rootReport = (output) => output.split('\n').find((line) => line.startsWith('Root ')) ?? output;

// Commits a home coordinator contract, the coordinator's cleanup module, to the home `root`.
function commitHomeCleanup(root) {
  mkdirSync(join(root, 'scripts', 'lib'), { recursive: true });
  writeFileSync(join(root, 'scripts', 'lib', 'herdr-cleanup.mjs'), '// cleanup\n');
  pinGit(root, 'add', 'scripts/lib/herdr-cleanup.mjs');
  pinGit(root, 'commit', '-m', 'Change the home coordinator contract');
}

// Runs follow-main against a live Codex job Herdr shows with no foreground, through the real process proof; as in the
// workflow contract's guard test, only the job's /proc entry and /proc/locks are redirected. `locked` says whether the
// redirected /proc/locks shows the process holding the thread writer lock.
function followMainOnCodexJobWithoutForeground(t, locked) {
  const scratch = realpathSync.native(mkdtempSync(join(tmpdir(), 'coordinator-codex-proof-')));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const pid = 2147483647;
  const thread = '7c1e2a90-5b3d-4f6e-8a21-c4d9e0f1a2b3';
  const runStart = '2026-11-27T10:00:00Z';
  const jobFolder = join(scratch, 'job');
  const codexHome = join(scratch, 'codex-home');
  const binary = join(scratch, 'bin', 'codex');
  for (const folder of [jobFolder, dirname(binary), join(codexHome, 'thread-writer-locks')]) mkdirSync(folder, { recursive: true });
  // The absolute launch file, unchanged since Herdr created the terminal.
  writeFileSync(binary, '', { mode: 0o755 });
  const created = Math.floor(lstatSync(binary).ctimeMs);
  // Codex holds an exclusive flock on its thread writer lock, a single-link file unchanged since its birth.
  const lock = join(codexHome, 'thread-writer-locks', `${thread}.lock`);
  closeSync(openSync(lock, 'wx', 0o600));
  const command = [binary, '--no-daemon', '--enable', 'default_mode_request_user_input'];
  const record = { address: 't5', state: 'live', keep: true, cwd: jobFolder, created_ms: created, parent: 't1', pid, reason: null,
    argv: ['/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${runStart}`, 'PRE_APPROVED_RUN_CARD=5', 'FABRAIK_COORDINATED_JOB=1', ...command],
    foreground: null, status: { app: 'codex', state: 'working' },
    labels: { 'fabraik.role': 'job', 'fabraik.space': 'spproject1', 'fabraik.card': '5', 'fabraik.runstart': runStart,
      'fabraik.runtime': 'codex', 'fabraik.codexhome': codexHome } };
  // The job's Codex binding, as the host writes it, from t5's own folder, creation time and parent.
  const state = join(scratch, 'state');
  const bindDir = join(state, 'fabraik-lead', 'codex-delivery');
  mkdirSync(bindDir, { recursive: true, mode: 0o700 });
  writeFileSync(join(bindDir, `bind-${createHash('sha256').update(`${jobFolder}\0t5`).digest('hex')}.json`), JSON.stringify({
    version: 1, root: jobFolder, repositoryId: 'R_proof', card: 5, runStart, terminalAddress: 't5', terminalCreatedMs: created,
    parentAddress: 't1', threadId: thread }), { mode: 0o600 });
  const observed = join(scratch, 'proc');
  mkdirSync(observed);
  writeFileSync(join(observed, 'stat'), [`${pid} (codex)`, 'S', 1, pid, 2, 1, pid, ...Array(13).fill(0), 123].join(' '));
  writeFileSync(join(observed, 'cmdline'), `${command.join('\0')}\0`);
  writeFileSync(join(observed, 'locks'), locked ? `1: FLOCK  ADVISORY  WRITE ${pid} 00:20:${lstatSync(lock).ino} 0 EOF\n` : '');
  const preload = join(scratch, 'observe-process.mjs');
  writeFileSync(preload, `import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const proc = ${JSON.stringify(`/proc/${pid}`)};
const observed = ${JSON.stringify(observed)};
const observedPath = (path) => {
  if (path === '/proc/locks') return observed + '/locks';
  if (typeof path !== 'string' || (path !== proc && !path.startsWith(proc + '/'))) return path;
  return observed + path.slice(proc.length);
};
for (const name of ['readFileSync', 'readdirSync', 'readlinkSync', 'lstatSync', 'statSync']) {
  const read = fs[name];
  fs[name] = (path, ...args) => read(observedPath(path), ...args);
}
const nativeRealpath = fs.realpathSync.native;
fs.realpathSync.native = (path, ...args) => nativeRealpath(observedPath(path), ...args);
syncBuiltinESMExports();
`);
  const listed = JSON.stringify({ terminals: [{ address: 't5', state: 'live', cwd: jobFolder }] });
  const { root, main, run } = wireFixture(t, {
    listing: (name, folder) => ({ spaces: [withCoordinator(space('spproject1', name, [['tbjob5', 'job 5']], null, folder))] }),
    hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, 'ls:--json': listed,
      'ls:--label:fabraik.role=job:--label:fabraik.space=spproject1:--all:--json': listed, 'get:t5:--json': JSON.stringify(record) },
  });
  pinGit(root, 'commit', '--allow-empty', '-m', 'Fetched main');
  const fetchedOid = pinGit(root, 'rev-parse', 'refs/heads/main');
  pinGit(root, 'update-ref', 'refs/remotes/origin/main', fetchedOid);
  pinGit(root, 'reset', '--hard', main);
  const followed = run(['follow-main', main, fetchedOid], { HC_TERMINAL_ID: 't0', XDG_STATE_HOME: state, NODE_OPTIONS: `--import=${preload}` });
  const said = followed.stdout + followed.stderr;
  return { code: followed.status, report: rootReport(said), said, mainNow: pinGit(root, 'rev-parse', 'refs/heads/main'), main };
}

// existing behaviour: the real process proof proves the job, which is pinned to no workflow version, so the root is held.
test('331 the follow-main command holds the root on a live Codex job with no foreground that its real process proof proves', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { code, report, said, mainNow, main } = followMainOnCodexJobWithoutForeground(t, true);
  assert.deepStrictEqual({ code, report },
    { code: 7, report: 'Root update held: the live job in terminal t5 is running: its workflow version predates settled root updates.' }, said);
  assert.equal(mainNow, main, said);
});

// existing behaviour: with no process holding the thread writer lock in /proc/locks, the proof fails and the command refuses.
test('331 the follow-main command refuses a live Codex job with no foreground whose real process proof fails', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { code, report, said, mainNow, main } = followMainOnCodexJobWithoutForeground(t, false);
  assert.deepStrictEqual({ code, report },
    { code: 1, report: 'Root update unavailable: terminal worktree activity could not be verified (stage: job inventory; terminal: t5; cause: Codex process unproven).' }, said);
  assert.equal(mainNow, main, said);
});

// new behaviour: a fresh start waits out a contract drain its own root or, for a project, its home's root still owes
test("ANTI-REGRESSION: a pending contract drain pauses fresh starts in its scope and its home's projects, and still resumes a recorded job", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Own scope: card 5's retained job is pinned to local main, and origin/main changes a shared contract after it, so the
  // root's follow-main would hold. A fresh start of card 6 pauses; card 5's own resume continues.
  const ownScope = async (card) => {
    const root = workflowRepository(t);
    const local = oweContractDrain(root);
    repairWorkflowSnapshot({ cwd: root, commit: local });
    pinGit(root, 'branch', 'job/5');
    const job = pinnedFixture(root);
    addRetained(job, 't11', retainedArgv([pinMark(root, local)]), workflowLabels(local));
    launchesReplacement(job, 't20', workflowLabels(local));
    const git = (args) => execFileSync('git', args, { cwd: root, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
    const code = await job.start(card, { git, ...resumeOptions('file') });
    return { code, launches: job.runs().length, paused: job.lines.some((line) => line.includes(FRESH_STARTS_PAUSE)), said: job.lines.join(' | ') };
  };
  // Home scope: the home's origin/main changes only its coordinator contract while project other keeps a retained job t5,
  // so the home's follow-main would hold; a fresh start of the enrolled project's card 5 pauses.
  const projectStart = () => {
    const listing = (name, home, enrolled) => ({ spaces: [withCoordinator(space('sphome', name, [], null, home)),
      space('spenrolled', 'enrolled', [['tbjob5', 'job 5']], null, projectFolder(home, 'enrolled', enrolled)),
      space('spother', 'other', [['tbotherjob5', 'job 5']], null, projectFolder(home, 'other', enrolled))] });
    const listed = JSON.stringify({ terminals: [{ address: 't5', state: 'finished', cwd: '/other' }] });
    const record = JSON.stringify({ ...liveRecord({ state: 'finished' }), address: 't5', cwd: '/other',
      labels: { 'fabraik.role': 'job', 'fabraik.space': 'spother' } });
    const { root, calls, run } = wireFixture(t, { listing, projects: ['enrolled', 'other'], enrolled: true, useRealGit: true,
      hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, run: JSON.stringify({ address: 't10' }),
        'ls:--label:fabraik.role=job:--label:fabraik.space=spother:--all:--json': listed, 'get:t5:--json': record },
      tracker: { nodes: [], comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage([enrolledIssue(5)]) } } });
    writeCoordinatedList(root, ['enrolled', 'other'], true);
    homeRootBehind(root, () => commitHomeCleanup(root));
    const ran = run(['start', '--project', 'enrolled', '5', '--login', 'owner'], { HC_TERMINAL_ID: 't0' });
    const said = `${ran.stdout}${ran.stderr}`;
    return { code: ran.status, launches: calls().filter(({ tool, args }) => tool === 'hc' && args[0] === 'run').length,
      paused: said.includes(FRESH_STARTS_PAUSE), said };
  };
  const observed = { ownScopeFreshStart: await ownScope(6), projectFreshStart: projectStart(), ownScopeResume: await ownScope(5) };
  const reports = Object.entries(observed).map(([row, { said }]) => `${row}: ${said}`).join('\n');
  assert.deepStrictEqual(Object.fromEntries(Object.entries(observed).map(([row, { said: _said, ...rest }]) => [row, rest])), {
    ownScopeFreshStart: { code: 1, launches: 0, paused: true },
    projectFreshStart: { code: 1, launches: 0, paused: true },
    ownScopeResume: { code: 0, launches: 1, paused: false },
  }, reports);
});

// new behaviour: a project-only change of a Codex shared contract holds that project's root, and pauses its fresh starts,
// while a Codex job pinned to the unchanged home is retained in its space; a Claude-only change there advances. Oracle:
// card #607's criterion 3, a hold "when a merge touches `CODEX_SHARED_CONTRACTS`". Recurring cost: two settled
// follow-main fixtures in process and one wire start, no network.
test("ANTI-REGRESSION: 607 coordinator home: a project-only Codex contract change holds that project's root and pauses its fresh starts while a Home-pinned Codex job is retained", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const from = '{"hooks":{}}\n';
  const to = '{"hooks":{"Stop":[]}}\n';
  const follow = async (path) => {
    const { code, line, tip } = await settledJobFollow(t, { home: true, followProject: true, runtime: 'codex', retained: { path, from, to } });
    return { code, tip, ...(code === 0 ? {} : { line }), said: line };
  };
  const start = () => {
    const listed = JSON.stringify({ terminals: [{ address: 't9', state: 'finished', cwd: '/enrolled' }] });
    const hc = { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, 'ls:--label:fabraik.role=job:--label:fabraik.space=spenrolled:--all:--json': listed };
    // The listing is the first to see the home, and is read before the fake hc takes its replies: card 9's finished Codex
    // job, launched on the home's own workflow version.
    const listing = (name, home, enrolled) => {
      const pin = pinGit(home, 'rev-parse', 'refs/heads/main');
      hc['get:t9:--json'] = JSON.stringify({ ...liveRecord({ state: 'finished', status: null }), address: 't9', cwd: '/enrolled', foreground: null,
        argv: ['/usr/bin/env', 'PRE_APPROVED_RUN_CARD=9', 'FABRAIK_COORDINATED_JOB=1', pinMark(home, pin), 'codex', '--no-daemon'],
        labels: { 'fabraik.role': 'job', 'fabraik.space': 'spenrolled', 'fabraik.card': '9', 'fabraik.runtime': 'codex', 'fabraik.workflow': pin } });
      return { spaces: [withCoordinator(space('sphome', name, [], null, home)),
        space('spenrolled', 'enrolled', [['tbjob5', 'job 5'], ['tbjob9', 'job 9']], null, projectFolder(home, 'enrolled', enrolled))] };
    };
    const { root, calls, run } = wireFixture(t, { listing, projects: ['enrolled'], enrolled: true, useRealGit: true, hc,
      tracker: { nodes: [], comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage([enrolledIssue(5)]) } } });
    writeCoordinatedList(root, ['enrolled'], true);
    const clone = projectFolder(root, 'enrolled', true);
    mkdirSync(join(clone, '.codex'));
    const commit = (text) => {
      writeFileSync(join(clone, '.codex', 'hooks.json'), text);
      pinGit(clone, 'add', '.codex/hooks.json');
      pinGit(clone, 'commit', '-m', 'Codex hooks');
      return pinGit(clone, 'rev-parse', 'refs/heads/main');
    };
    const localOid = commit(from);
    pinGit(clone, 'update-ref', 'refs/remotes/origin/main', commit(to));
    pinGit(clone, 'reset', '--hard', localOid);
    const ran = run(['start', '--project', 'enrolled', '5', '--login', 'owner'], { HC_TERMINAL_ID: 't0', GIT_ALLOW_PROTOCOL: 'file' });
    const said = `${ran.stdout}${ran.stderr}`;
    return { code: ran.status, launches: calls().filter(({ tool, args }) => tool === 'hc' && args[0] === 'run').length,
      paused: said.includes(FRESH_STARTS_PAUSE), said };
  };
  const observed = { codexFollow: await follow('.codex/hooks.json'), claudeFollow: await follow('.claude/settings.json'), codexStart: start() };
  const reports = Object.entries(observed).map(([row, { said }]) => `${row}: ${said}`).join('\n');
  assert.deepStrictEqual(Object.fromEntries(Object.entries(observed).map(([row, { said: _said, ...seen }]) => [row, seen])), {
    codexFollow: { code: 7, tip: 'local', line: 'Root update held: retained job record t5 must drain before the workflow pin contract changes.' },
    claudeFollow: { code: 0, tip: 'fetched' },
    codexStart: { code: 1, launches: 0, paused: true },
  }, reports);
});

// existing behaviour: in a standalone root, a retained Codex job pinned to local main pauses a fresh start while fetched main
// changes a Codex shared contract, and not for a change of Claude's hooks alone. Oracle: card #607's criterion 3, "pauses
// affected fresh starts during a pending drain". Recurring cost: two starts in process over a real repository, no network.
test("ANTI-REGRESSION: 607 a retained Codex job's pending contract drain pauses fresh starts, and a Claude-only change does not", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const start = async (changed) => {
    const root = workflowRepository(t);
    pinGit(root, 'remote', 'add', 'origin', DELIVERY_ORIGIN);
    const commit = (path, text) => {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
      pinGit(root, 'add', path);
      pinGit(root, 'commit', '-m', path);
      return pinGit(root, 'rev-parse', 'refs/heads/main');
    };
    const local = commit('.codex/hooks.json', '{"hooks":{}}\n');
    pinGit(root, 'update-ref', 'refs/remotes/origin/main', commit(changed, '{"hooks":{"Stop":[]}}\n'));
    pinGit(root, 'reset', '--hard', local);
    repairWorkflowSnapshot({ cwd: root, commit: local });
    const job = pinnedFixture(root);
    addRetained(job, 't11', ['/usr/bin/env', 'PRE_APPROVED_RUN_CARD=5', 'FABRAIK_COORDINATED_JOB=1', pinMark(root, local), 'codex', '--no-daemon'],
      { ...workflowLabels(local), 'fabraik.runtime': 'codex' });
    launchesReplacement(job, 't20', workflowLabels(local));
    const git = (args) => execFileSync('git', args, { cwd: root, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
    const rawGh = (args) => (args[0] === 'repo' && args[1] === 'view'
      ? JSON.stringify({ id: DELIVERY_ID, nameWithOwner: DELIVERY_REPO, defaultBranchRef: { name: 'main' } }) : job.tracker.options.rawGh(args));
    // A delivery state in a scratch folder, so the Claude change's lane read touches nothing of the host's.
    const world = deliveryWorld(t);
    const deliveryState = { platform: /** @type {const} */ ('linux'), accountHome: join(world.scratch, 'account'), lockRoot: world.lockRoot,
      watchStateDir: world.watchStateDir };
    const code = await job.start(6, { git, rawGh, deliveryState });
    return { code, launches: job.runs().length, paused: job.lines.some((line) => line.includes(FRESH_STARTS_PAUSE)), said: job.lines.join(' | ') };
  };
  const observed = { codexHooks: await start('.codex/hooks.json'), claudeHooks: await start('.claude/settings.json') };
  const reports = Object.entries(observed).map(([row, { said }]) => `${row}: ${said}`).join('\n');
  assert.deepStrictEqual(Object.fromEntries(Object.entries(observed).map(([row, { said: _said, ...seen }]) => [row, seen])), {
    codexHooks: { code: 1, launches: 0, paused: true },
    claudeHooks: { code: 0, launches: 1, paused: false },
  }, reports);
});

// new behaviour: a settled job of an enrolled project no longer holds the home's root on a non-contract change
test('coordinator home: follow-main advances past a settled enrolled-project job on a non-contract change', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { code, line, tip } = await settledJobFollow(t, { home: true });
  assert.deepStrictEqual({ code, tip }, { code: 0, tip: 'fetched' }, line);
  // A live enrolled-project job whose workflow mark names no commit leaves the home root unreadable, which no hold hides.
  const damaged = await settledJobFollow(t, { home: true, mark: 'no-commit' });
  assert.deepStrictEqual({ code: damaged.code, line: damaged.line, tip: damaged.tip }, { code: 1, tip: 'local',
    line: 'Root update unavailable: its record t5 carries a workflow root mark that names no commit.' }, damaged.line);
});

// new behaviour: a Codex job the Home launched for a project holds neither root once its binding, tab, repository, witness and
// processes prove it settled in its card's worktree, and each unproven one holds the Home's root. Oracle: card #607's
// settlement predicate. Both controls come first, so a hold has only its own row's fact as cause. A changed product gate in the
// project, where the job was not launched and so runs no Stop hook, holds nothing. Recurring cost: eight settled follow-main
// fixtures in process, no network.
test('ANTI-REGRESSION: 607 coordinator home: the Home and project roots advance past a settled Home-launched Codex job and hold on an unproven one', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  /** @typedef {NonNullable<Parameters<typeof settledJobFollow>[1]>} FollowOptions */
  /** @param {FollowOptions['codex']} [codex] @param {boolean} [followProject] @param {FollowOptions['gate']} [gate] */
  const follow = async (codex = {}, followProject = false, gate = undefined) => {
    const { code, line, tip } = await settledJobFollow(t, { home: true, launchAt: 'home', followProject, gate, codex });
    return { code, tip, ...(code === 0 ? {} : { line }), said: line };
  };
  const observed = {
    homeRoot: await follow(),
    projectRoot: await follow({}, true),
    projectGateChanged: await follow({}, true, 'content'),
    listedInAnotherTab: await follow({ listedTab: 'tbjob6' }),
    repositoryLabelConflicts: await follow({ repositoryLabel: 'R_other' }),
    bindingForAnotherProject: await follow({ binding: 'other-project' }),
    witnessMissing: await follow({ witness: 'missing' }),
    shellAtHomeRoot: await follow({ processes: () => [{ pid: 4120, exe: '/usr/bin/bash', argv: ['/usr/bin/bash'] }] }),
  };
  const projectHeld = (reason) => ({ code: 7, tip: 'local', line: `Root update held: a live job of project enrolled is running in terminal t5: ${reason}.` });
  const notBound = projectHeld('its live process is not bound to its recorded workflow version');
  assert.deepStrictEqual(Object.fromEntries(Object.entries(observed).map(([row, { said: _said, ...seen }]) => [row, seen])), {
    homeRoot: { code: 0, tip: 'fetched' },
    projectRoot: { code: 0, tip: 'fetched' },
    projectGateChanged: { code: 0, tip: 'fetched' },
    listedInAnotherTab: notBound,
    repositoryLabelConflicts: notBound,
    bindingForAnotherProject: notBound,
    witnessMissing: projectHeld('its checkout witness is missing or does not match; run its HEAD check again'),
    // The process observer names the terminal, not the project.
    shellAtHomeRoot: { code: 7, tip: 'local', line: 'Root update held: the live job in terminal t5 is running: not yet settled in its worktree.' },
  }, Object.entries(observed).map(([row, { said }]) => `${row}: ${said}`).join('\n'));
});

// new behaviour: a Home-launched Codex job is placed in its bound tab again after the process observation, so one moved to
// another tab meanwhile leaves the update unavailable. Oracle: card #607's plan, repair row S4. The control comes first, so
// the refusal has only the move as cause. Recurring cost: two settled follow-main fixtures in process, no network.
test('ANTI-REGRESSION: 607 coordinator home: a Codex job moved to another tab during the observation leaves main untouched', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  /** @param {NonNullable<Parameters<typeof settledJobFollow>[1]>['codex']} codex */
  const follow = async (codex) => {
    const { code, line, tip } = await settledJobFollow(t, { home: true, launchAt: 'home', codex });
    return { code, tip, ...(code === 0 ? {} : { line }) };
  };
  assert.deepStrictEqual({
    control: await follow({}),
    movedToAnotherTab: await follow({ change: { at: 'observation', apply: ({ tabs }) => {
      tabs.push({ id: 'tbjob6', name: 'job 6', terminals: tabs[0].terminals.splice(0) });
    } } }),
  }, {
    control: { code: 0, tip: 'fetched' },
    movedToAnotherTab: { code: 1, tip: 'local',
      line: 'Root update unavailable: terminal worktree activity could not be verified (stage: Codex job recheck).' },
  });
});

// new behaviour: a root file the update changes, opened while a Home-launched Codex job's tab is looked up after the process
// observation, holds the root. Oracle: card #607's criterion 2, "without exempting real root-checkout work". The control
// comes first and opens a root file the update leaves alone at the same moment, so the hold has only the changed file as
// cause. Recurring cost: two settled follow-main fixtures in process, no network.
test("ANTI-REGRESSION: 607 coordinator home: a changed root file opened while a Codex job's tab is looked up holds main", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  /** @param {string} path relative to the project's root, whose update changes only notes.txt */
  const follow = async (path) => {
    let applied = 0;
    const { code, line, tip } = await settledJobFollow(t, { home: true, launchAt: 'home', followProject: true,
      codex: { change: { at: 'placement', apply: ({ root, rows }) => {
        applied += 1;
        // 4101 is the job's tool shell in the worktree.
        rows.find(({ pid }) => pid === 4101)?.openFiles?.push(join(root, path));
      } } } });
    return { code, tip, applied, ...(code === 0 ? {} : { line }), said: line };
  };
  const observed = {
    control: await follow('scripts/lib/workflow-pin.mjs'),
    openedDuringLookup: await follow('notes.txt'),
  };
  assert.deepStrictEqual(Object.fromEntries(Object.entries(observed).map(([row, { said: _said, ...seen }]) => [row, seen])), {
    control: { code: 0, tip: 'fetched', applied: 1 },
    openedDuringLookup: { code: 7, tip: 'local', applied: 1,
      line: 'Root update held: the live job in terminal t5 is running: not yet settled in its worktree.' },
  }, Object.entries(observed).map(([row, { said }]) => `${row}: ${said}`).join('\n'));
});

// new behaviour: a helper of a Home-launched Codex job with a file open in the project whose root is being updated holds that
// root, though the job was launched at the Home. Oracle: card #607's criterion 2, "without exempting real root-checkout
// work". The control comes first, so the hold has only the open file as cause. Recurring cost: two settled follow-main
// fixtures in process, no network.
test("ANTI-REGRESSION: 607 coordinator home: a Codex helper with a file open in the project root holds that project's root update", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  /** @param {NonNullable<Parameters<typeof settledJobFollow>[1]>['codex']} codex */
  const follow = async (codex) => {
    const { code, line, tip } = await settledJobFollow(t, { home: true, launchAt: 'home', followProject: true, codex });
    return { code, tip, ...(code === 0 ? {} : { line }), said: line };
  };
  const observed = {
    control: await follow({}),
    openProjectFile: await follow({ processes: ({ root }) => [{ pid: NODE_REPL_PID, openFiles: ['/dev/null', join(root, 'notes.txt')] }] }),
  };
  assert.deepStrictEqual(Object.fromEntries(Object.entries(observed).map(([row, { said: _said, ...seen }]) => [row, seen])), {
    control: { code: 0, tip: 'fetched' },
    openProjectFile: { code: 7, tip: 'local', line: 'Root update held: the live job in terminal t5 is running: not yet settled in its worktree.' },
  }, Object.entries(observed).map(([row, { said }]) => `${row}: ${said}`).join('\n'));
});

// new behaviour: a finished Codex job kept on a workflow version holds its root's update while a shared contract of a Codex job
// changes from that version, and a change only a Claude job shares, or one no job shares, leaves it be. Oracle: the exit code,
// the report line and the tip. Recurring cost: three settled follow-main fixtures in process, no network.
test('ANTI-REGRESSION: 25 a retained Codex job holds follow-main on a changed Codex contract and not on a Claude-only one', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const follow = async (path, from, to) => {
    const { code, line, tip } = await settledJobFollow(t, { runtime: 'codex', retained: { path, from, to } });
    return { code, tip, ...(code === 0 ? {} : { line }), said: `${path}: ${line}` };
  };
  const rows = {
    codexContract: await follow('scripts/lib/process-inspection.mjs', '// inspection\n', '// inspection changed\n'),
    claudeHooks: await follow('.claude/settings.json', '{"hooks":{}}\n', '{"hooks":{"Stop":[]}}\n'),
    // existing behaviour: the shared guard is no contract of either runtime.
    sharedGuard: await follow('scripts/lib/unsafe-git.mjs', '// guard\n', '// guard changed\n'),
  };
  assert.deepStrictEqual(Object.fromEntries(Object.entries(rows).map(([row, { said: _said, ...seen }]) => [row, seen])), {
    codexContract: { code: 7, tip: 'local', line: 'Root update held: retained job record t5 must drain before the workflow pin contract changes.' },
    claudeHooks: { code: 0, tip: 'fetched' },
    sharedGuard: { code: 0, tip: 'fetched' },
  }, Object.values(rows).map(({ said }) => said).join('\n'));
});

// new behaviour: a live enrolled job's Claude stays at the Home root, so once its Home-owned store and capabilities pass, the
// Linux process observer holds the Home's root update on that terminal, as it holds any live job not yet settled in its worktree.
test("ANTI-REGRESSION: the Home's root update holds a live enrolled job at the Home root on its process, after its Home store and capabilities pass", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { code, line, tip } = await settledJobFollow(t, { home: true, launchAt: 'home' });
  assert.deepStrictEqual({ code, tip, line }, { code: 7, tip: 'local',
    line: 'Root update held: the live job in terminal t5 is running: not yet settled in its worktree.' });
});

// new behaviour: a per-process observation failure names its terminal, PID, stage and errno, and never a path.
const unverified = (errno) => `Root update unavailable: terminal worktree activity could not be verified (stage: working directories; terminal: t5; pid: 4102; errno: ${errno}).`;

/** @type {[string, SettledChild][]} */
const unavailableHome = [
  ["ANTI-REGRESSION: coordinator home: a /proc folder that is not Chromium's sandbox form stays unavailable with its terminal, PID, stage and errno",
    { cwd: '/proc/x1/fdinfo' }],
  ["ANTI-REGRESSION: coordinator home: a /proc fdinfo path with a suffix is not Chromium's sandbox form and stays unavailable with its terminal, PID, stage and errno",
    { cwd: '/proc/4194305/fdinfo/x' }],
  ["ANTI-REGRESSION: coordinator home: a /proc fdinfo path under another folder is not Chromium's sandbox form and stays unavailable with its terminal, PID, stage and errno",
    { cwd: '/tmp/job-mount/proc/4194305/fdinfo' }],
  ["ANTI-REGRESSION: coordinator home: a non-dumpable child whose parent works outside the job's worktree leaves the home unavailable",
    { cwdError: 'EACCES', toolOutside: true }],
  ["ANTI-REGRESSION: coordinator home: a Chromium sandbox folder whose parent works outside the job's worktree leaves the home unavailable",
    { cwd: '/proc/4194305/fdinfo', toolOutside: true }],
  ["ANTI-REGRESSION: coordinator home: an enrolled-project job's child whose working folder fails with another error code stays unavailable with its terminal, PID, stage and errno",
    { cwdError: 'EPERM' }],
  ["ANTI-REGRESSION: coordinator home: a Chromium renderer under a sandboxed zygote whose parent works outside the job's worktree leaves the home unavailable",
    { cwd: '/proc/4194305/fdinfo', grandchild: { cwd: '/proc/4194305/fdinfo' }, toolOutside: true }],
];

for (const [name, child] of unavailableHome) {
  test(name, async (t) => {
    if (OFF_LINUX) return t.skip(OFF_LINUX);
    const { code, line, tip } = await settledJobFollow(t, { home: true, child });
    assert.deepStrictEqual({ code, tip, line }, { code: 1, tip: 'local', line: unverified(child.cwdError ?? 'ENOENT') });
    assert.ok(!line.includes('/proc/'), line);
  });
}

// new behaviour: a sandboxed member's walk must reach the job's terminal, so one whose parent is outside the observed tree refuses.
test("ANTI-REGRESSION: coordinator home: a sandboxed member whose parent is outside the terminal's observed tree leaves the home unavailable", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { code, line, tip } = await settledJobFollow(t, { home: true, child: { grandchild: { cwdError: 'EACCES', ppid: '1' } } });
  assert.deepStrictEqual({ code, tip, line }, { code: 1, tip: 'local',
    line: 'Root update unavailable: terminal worktree activity could not be verified (stage: working directories; terminal: t5; pid: 4104; errno: EACCES).' });
});

// new behaviour: a sandboxed child of a settling enrolled-project job, whose parents up to the terminal work in that job's
// worktree, no longer holds the home's root while the home has no job worktree of its own.
/** @type {[string, SettledChild][]} */
const sandboxedHome = [
  ['coordinator home: follow-main advances past an enrolled-project job whose verified chain holds a Chromium sandbox child',
    { cwd: '/proc/4194305/fdinfo' }],
  ['coordinator home: follow-main advances past an enrolled-project job whose verified chain holds a non-dumpable child',
    { cwdError: 'EACCES' }],
  ['coordinator home: follow-main advances past an enrolled-project job whose verified chain holds a Chromium renderer under its sandboxed zygote',
    { cwd: '/proc/4194305/fdinfo', grandchild: { cwd: '/proc/4194305/fdinfo' } }],
];

for (const [name, child] of sandboxedHome) {
  test(name, async (t) => {
    if (OFF_LINUX) return t.skip(OFF_LINUX);
    const { code, line, tip } = await settledJobFollow(t, { home: true, child });
    assert.deepStrictEqual({ code, tip }, { code: 0, tip: 'fetched' }, line);
  });
}

// new behaviour: outside the scoped home case a sandboxed child with a verified chain holds main with its PID, stage and errno.
const unverifiedFolder = 'Root update held: the live job in terminal t5 is running: process 4102 has a working folder that could not be verified (stage: working directories; errno: EACCES).';

test("ANTI-REGRESSION: a non-dumpable child of the root's own settled job holds main with its PID, stage and errno", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { code, line, tip } = await settledJobFollow(t, { child: { cwdError: 'EACCES' } });
  assert.deepStrictEqual({ code, tip, line }, { code: 7, tip: 'local', line: unverifiedFolder });
});

test("ANTI-REGRESSION: coordinator home: a home with a registered job worktree holds on an enrolled-project job's non-dumpable child", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { code, line, tip } = await settledJobFollow(t, { home: true, homeWorktree: true, child: { cwdError: 'EACCES' } });
  assert.deepStrictEqual({ code, tip, line }, { code: 7, tip: 'local', line: unverifiedFolder });
});

// new behaviour: a sandbox form that appears between the two samples names its terminal, PID, stage and errno.
test('ANTI-REGRESSION: a sandboxed child whose working folder becomes unreadable between samples names its terminal, PID, stage and errno', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { code, line, tip } = await settledJobFollow(t, { home: true, child: { cwdErrorAfter: 'EACCES' } });
  assert.deepStrictEqual({ code, tip, line }, { code: 1, tip: 'local',
    line: 'Root update unavailable: terminal worktree activity could not be verified (stage: sample comparison; terminal: t5; pid: 4102; errno: EACCES).' });
});

// new behaviour: the job's terminal never takes the sandbox form, so its folder failing between samples is refused as an
// unreadable working directory.
test('ANTI-REGRESSION: a job terminal whose working folder becomes unreadable between samples is refused at working directories, never as a sandbox form', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { code, line, tip } = await settledJobFollow(t, { home: true, terminalCwdErrorAfter: 'EACCES' });
  assert.deepStrictEqual({ code, tip, line }, { code: 1, tip: 'local',
    line: 'Root update unavailable: terminal worktree activity could not be verified (stage: working directories; terminal: t5; pid: 4100; errno: EACCES).' });
});

// new behaviour: a sandbox form that vanishes or changes between the two samples names the second sample's errno, or the
// first sample's when the second has none.
/** @type {[string, SettledChild, string][]} */
const sampleTransitions = [
  ['ANTI-REGRESSION: a sandboxed child whose working folder becomes readable between samples names its terminal, PID, stage and errno',
    { cwdErrorFirst: 'EACCES' }, 'EACCES'],
  ["ANTI-REGRESSION: a sandboxed child whose sandbox form changes between samples names the second sample's errno",
    { cwdErrorFirst: 'EACCES', cwd: '/proc/4194305/fdinfo' }, 'ENOENT'],
];

for (const [name, child, errno] of sampleTransitions) {
  test(name, async (t) => {
    if (OFF_LINUX) return t.skip(OFF_LINUX);
    const { code, line, tip } = await settledJobFollow(t, { home: true, child });
    assert.deepStrictEqual({ code, tip, line }, { code: 1, tip: 'local',
      line: `Root update unavailable: terminal worktree activity could not be verified (stage: sample comparison; terminal: t5; pid: 4102; errno: ${errno}).` });
  });
}

// new behaviour: an incoming change to a coordinated project's home list entry waits for that project's jobs, and one to the home coordinator contract for every project's jobs
test('ANTI-REGRESSION: coordinator home: follow-main holds on an enrollment or home coordinator-contract change', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Job t5 of project other is live in its own space; its folder is only compared between its listing and its record.
  const listing = (name, home) => ({ spaces: [withCoordinator(space('sphome', name, [], null, home)),
    space('spenrolled', 'enrolled', [], null, join(dirname(home), 'enrolled')),
    space('spother', 'other', [['tbjob5', 'job 5']], null, join(dirname(home), 'other'))] });
  const listed = JSON.stringify({ terminals: [{ address: 't5', state: 'live', cwd: '/other' }] });
  const record = JSON.stringify({ ...liveRecord({ state: 'live' }), address: 't5', cwd: '/other',
    labels: { 'fabraik.role': 'job', 'fabraik.space': 'spother' } });
  const hc = { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, 'ls:--label:fabraik.role=job:--label:fabraik.space=spother:--all:--json': listed,
    'ls:--json': listed, 'get:t5:--json': record };
  // Each row's local project list, absent where null, and the commit that makes fetched main.
  /** @type {Record<string, { local: string[] | null, fetched: (root: string) => void }>} */
  const rows = {
    firstEnrollment: { local: null, fetched: (root) => {
      writeCoordinatedList(root, ['enrolled', 'other']);
      pinGit(root, 'add', '.agents/home-projects.json');
      pinGit(root, 'commit', '-m', 'Enroll the projects');
    } },
    listEdit: { local: ['enrolled', 'other'], fetched: (root) => editCoordinatedList(root, (projects) => { projects[1].board.project = 9; }) },
    coordinatorContract: { local: ['enrolled', 'other'], fetched: commitHomeCleanup },
    // One commit changing both, the held job's own entry included: the project-list reason is the one printed.
    bothChange: { local: ['enrolled', 'other'], fetched: (root) => {
      mkdirSync(join(root, 'scripts', 'lib'), { recursive: true });
      writeFileSync(join(root, 'scripts', 'lib', 'herdr-cleanup.mjs'), '// cleanup\n');
      pinGit(root, 'add', 'scripts/lib/herdr-cleanup.mjs');
      editCoordinatedList(root, (projects) => { projects[1].board.project = 9; });
    } },
  };
  const observed = {};
  const reports = [];
  for (const [row, { local, fetched }] of Object.entries(rows)) {
    const { root, main, run } = wireFixture(t, { listing, projects: ['enrolled', 'other'], hc });
    let localOid = main;
    let fetchedOid;
    if (local) {
      writeCoordinatedList(root, local);
      ({ localOid, fetchedOid } = homeRootBehind(root, () => fetched(root)));
    } else {
      fetched(root);
      fetchedOid = pinGit(root, 'rev-parse', 'refs/heads/main');
      pinGit(root, 'update-ref', 'refs/remotes/origin/main', fetchedOid);
      pinGit(root, 'reset', '--hard', localOid);
    }
    const followed = run(['follow-main', localOid, fetchedOid], { HC_TERMINAL_ID: 't0' });
    const said = `${followed.stdout}${followed.stderr}`;
    const tip = pinGit(root, 'rev-parse', 'refs/heads/main');
    observed[row] = { code: followed.status, report: rootReport(said), tip: tip === localOid ? 'local' : tip === fetchedOid ? 'fetched' : 'unexpected' };
    reports.push(`${row}: ${said}`);
  }
  assert.deepStrictEqual(observed, {
    firstEnrollment: { code: 7, report: HOME_LIST_HOLD('other'), tip: 'local' },
    listEdit: { code: 7, report: HOME_LIST_HOLD('other'), tip: 'local' },
    coordinatorContract: { code: 7, report: HOME_CONTRACT_HOLD('other'), tip: 'local' },
    bothChange: { code: 7, report: HOME_LIST_HOLD('other'), tip: 'local' },
  }, reports.join('\n'));
});

// existing behaviour: a changed resumed-label list is a coordinator-contract change, so it holds the home while a retained job of an enrolled project exists
test('ANTI-REGRESSION: coordinator home: a resumed-label change holds follow-main for a retained enrolled-project job', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Job t5 of project other is finished in its own space, so only the labelled inventory lists it.
  const listing = (name, home) => ({ spaces: [withCoordinator(space('sphome', name, [], null, home)),
    space('spenrolled', 'enrolled', [], null, join(dirname(home), 'enrolled')),
    space('spother', 'other', [['tbjob5', 'job 5']], null, join(dirname(home), 'other'))] });
  const listed = JSON.stringify({ terminals: [{ address: 't5', state: 'finished', cwd: '/other' }] });
  const record = JSON.stringify({ ...liveRecord({ state: 'finished' }), address: 't5', cwd: '/other',
    labels: { 'fabraik.role': 'job', 'fabraik.space': 'spother' } });
  const hc = { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, 'ls:--label:fabraik.role=job:--label:fabraik.space=spother:--all:--json': listed,
    'ls:--json': JSON.stringify({ terminals: [] }), 'get:t5:--json': record };
  const { root, run } = wireFixture(t, { listing, projects: ['enrolled', 'other'], hc });
  const cleanup = readFileSync(new URL('./herdr-cleanup.mjs', import.meta.url), 'utf8');
  const labels = "'fabraik.effort'];";
  assert.equal(cleanup.split(labels).length - 1, 1, 'the resumed-label list ends in one place');
  const cleanupPath = join(root, 'scripts', 'lib', 'herdr-cleanup.mjs');
  writeCoordinatedList(root, ['enrolled', 'other']);
  mkdirSync(dirname(cleanupPath), { recursive: true });
  writeFileSync(cleanupPath, cleanup);
  pinGit(root, 'add', 'scripts/lib/herdr-cleanup.mjs');
  const { localOid, fetchedOid } = homeRootBehind(root, () => {
    writeFileSync(cleanupPath, cleanup.replace(labels, "'fabraik.effort', 'fabraik.extra'];"));
    pinGit(root, 'add', 'scripts/lib/herdr-cleanup.mjs');
    pinGit(root, 'commit', '-m', 'Add a resumed label');
  });
  const followed = run(['follow-main', localOid, fetchedOid], { HC_TERMINAL_ID: 't0' });
  const said = `${followed.stdout}${followed.stderr}`;
  const tip = pinGit(root, 'rev-parse', 'refs/heads/main');
  assert.deepStrictEqual({ code: followed.status, report: rootReport(said), tip: tip === localOid ? 'local' : tip === fetchedOid ? 'fetched' : 'unexpected' },
    { code: 7, report: HOME_CONTRACT_HOLD('other'), tip: 'local' }, said);
});

// new behaviour: a change to the home's project list holds only for the projects whose coordinated entry it adds, removes or changes in an identity field
test('ANTI-REGRESSION: coordinator home: follow-main holds a project-list change only for the projects whose entry changes', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Job t5 of project other is finished in its own space, so only the labelled inventory lists it: a retained job.
  const listing = (name, home, enrolled) => ({ spaces: [withCoordinator(space('sphome', name, [], null, home)),
    space('spenrolled', 'enrolled', [], null, projectFolder(home, 'enrolled', enrolled)),
    space('spother', 'other', [['tbjob5', 'job 5']], null, projectFolder(home, 'other', enrolled))] });
  const listed = JSON.stringify({ terminals: [{ address: 't5', state: 'finished', cwd: '/other' }] });
  const record = JSON.stringify({ ...liveRecord({ state: 'finished' }), address: 't5', cwd: '/other',
    labels: { 'fabraik.role': 'job', 'fabraik.space': 'spother' } });
  const hc = { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, 'ls:--label:fabraik.role=job:--label:fabraik.space=spother:--all:--json': listed,
    'ls:--json': JSON.stringify({ terminals: [] }), 'get:t5:--json': record };
  /** @type {Record<string, { enrolled?: boolean, local?: (projects: { path: string }[]) => void, fetched: (root: string) => void, expected: { code: number, report?: string, tip: string } }>} */
  const rows = {
    // The held job's own entry changes: the positive control.
    ownEdit: { fetched: (root) => editCoordinatedList(root, (projects) => { projects[1].board.project = 9; }),
      expected: { code: 7, report: HOME_LIST_HOLD('other'), tip: 'local' } },
    // Metadata only, in both entries.
    cardKindsRemoved: { fetched: (root) => editCoordinatedList(root, (projects) => { for (const project of projects) delete project.cardKinds; }),
      expected: { code: 0, tip: 'fetched' } },
    // Only the idle project's entry changes.
    siblingEdit: { fetched: (root) => editCoordinatedList(root, (projects) => { projects[0].board.project = 9; }),
      expected: { code: 0, tip: 'fetched' } },
    // The held job's project keeps its name and moves to the folder where its retained job lives.
    pathMove: { local: (projects) => { projects[1].path = join(dirname(projects[1].path), 'other-old'); },
      fetched: (root) => editCoordinatedList(root, (projects) => { projects[1].path = join(dirname(root), 'other'); }),
      expected: { code: 7, report: HOME_LIST_HOLD('other'), tip: 'local' } },
    // new behaviour: the same folder respelled from <home>/projects/<name> to projects/<name> is no move.
    pathRespelled: { enrolled: true, fetched: (root) => editCoordinatedList(root, (projects) => { projects[1].path = 'projects/other'; }),
      expected: { code: 0, tip: 'fetched' } },
    // A contract change holds for every project, whichever entry the list edit touches.
    contractWithSiblingEdit: { fetched: (root) => {
      mkdirSync(join(root, 'scripts', 'lib'), { recursive: true });
      writeFileSync(join(root, 'scripts', 'lib', 'herdr-cleanup.mjs'), '// cleanup\n');
      pinGit(root, 'add', 'scripts/lib/herdr-cleanup.mjs');
      editCoordinatedList(root, (projects) => { projects[0].board.project = 9; });
    }, expected: { code: 7, report: HOME_CONTRACT_HOLD('other'), tip: 'local' } },
  };
  const observed = {};
  const expected = {};
  const reports = [];
  for (const [row, { enrolled, local, fetched, expected: want }] of Object.entries(rows)) {
    const { root, run } = wireFixture(t, { listing, projects: ['enrolled', 'other'], enrolled, hc });
    writeCoordinatedList(root, ['enrolled', 'other'], enrolled);
    if (enrolled) {
      // The clones are inside the home here, so the home must ignore them to read as clean.
      writeFileSync(join(root, '.gitignore'), 'projects/\n');
      pinGit(root, 'add', '.gitignore');
    }
    if (local) {
      const listPath = join(root, '.agents', 'home-projects.json');
      const list = JSON.parse(readFileSync(listPath, 'utf8'));
      local(list.projects);
      writeFileSync(listPath, JSON.stringify(list));
    }
    const { localOid, fetchedOid } = homeRootBehind(root, () => fetched(root));
    const followed = run(['follow-main', localOid, fetchedOid], { HC_TERMINAL_ID: 't0' });
    const said = `${followed.stdout}${followed.stderr}`;
    const tip = pinGit(root, 'rev-parse', 'refs/heads/main');
    observed[row] = { code: followed.status, ...(want.report && { report: rootReport(said) }),
      tip: tip === localOid ? 'local' : tip === fetchedOid ? 'fetched' : 'unexpected' };
    expected[row] = want;
    reports.push(`${row}: ${said}`);
  }
  const mismatched = Object.keys(expected).filter((row) => !isDeepStrictEqual(observed[row], expected[row]))
    .map((row) => `${row} ${JSON.stringify(observed[row])}`);
  assert.deepStrictEqual(observed, expected, `mismatched rows: ${mismatched.join('; ')}\n${reports.join('\n')}`);
});

// new behaviour: the comparison pairs coordinated entries by name and reads only their identity fields
test('coordinator home: changedCoordinatedProjects pairs coordinated entries by name and compares only their identity', () => {
  const a = { name: 'a', path: '/p/a', repository: 'o/a', board: { tracker: 'github', owner: 'o', project: 1 }, coordinated: true, cardKinds: { labels: { epic: 'epic' } } };
  const b = { ...a, name: 'b', path: '/p/b', repository: 'o/b', board: { ...a.board, project: 2 } };
  const { cardKinds, ...bBare } = b;
  const b2 = { ...b, board: { ...b.board, project: 3 } };
  const b3 = { ...b, board: { ...b.board, owner: 'p' } };
  const b4 = { ...b, repositoryId: 'R_b' };
  const b5 = { ...b, path: '/p/moved' };
  const b6 = { ...b, repository: 'o/renamed' };
  const c = { ...b, name: 'c' };
  const cases = {
    unchanged: [[a, b], [a, b], []],
    'cardKinds removed': [[a, b], [a, bBare], []],
    'extra fields': [[a, b], [a, { ...b, note: 'kept', board: { ...b.board, view: 'table' } }], []],
    'board project changed': [[a, b], [a, b2], [b, b2]],
    'board owner changed': [[a, b], [a, b3], [b, b3]],
    'repository changed': [[a, b], [a, b6], [b, b6]],
    'repositoryId recorded': [[a, b], [a, b4], [b, b4]],
    'same-name path move': [[a, b], [a, b5], [b, b5]],
    added: [[a], [a, b], [b]],
    'removed or marked uncoordinated': [[a, b], [a], [b]],
    renamed: [[a, b], [a, c], [b, c]],
  };
  for (const [name, [from, to, expected]] of Object.entries(cases)) {
    assert.deepStrictEqual(changedCoordinatedProjects(from, to), expected, name);
  }
});

// new behaviour: a fetched project list the home cannot trust stops its root update before any write
test('ANTI-REGRESSION: coordinator home: a malformed or symlinked fetched project list leaves the home root untouched', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Local main holds a valid list coordinating `enrolled`; each row's fetched main replaces it. No job runs.
  const listPath = (root) => join(root, '.agents', 'home-projects.json');
  /** @type {Record<string, (root: string) => void>} */
  const rows = {
    malformed: (root) => {
      writeFileSync(listPath(root), '{');
      pinGit(root, 'commit', '-am', 'Break the home project list');
    },
    // The link's stored target text is itself a valid list, so only its kind can refuse it.
    symlinked: (root) => {
      const target = readFileSync(listPath(root), 'utf8');
      rmSync(listPath(root));
      symlinkSync(target, listPath(root));
      pinGit(root, 'add', '-A', '.agents');
      pinGit(root, 'commit', '-m', 'Link the home project list');
    },
    // A second coordinated clone whose folder name gives the same project key as `enrolled`.
    collidingCoordinatedKey: (root) => editCoordinatedList(root, (projects) => {
      mkdirSync(join(dirname(root), 'elsewhere', 'enrolled'), { recursive: true });
      projects.push({ name: 'enrolled-elsewhere', path: join(dirname(root), 'elsewhere', 'enrolled'),
        repository: `${ENROLLED_OWNER}/enrolled-elsewhere`, board: { tracker: 'github', owner: ENROLLED_OWNER, project: 9 }, coordinated: true });
    }),
  };
  const observed = {};
  const reports = [];
  for (const [row, fetched] of Object.entries(rows)) {
    const { root, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS } });
    writeCoordinatedList(root, ['enrolled']);
    const { localOid, fetchedOid } = homeRootBehind(root, () => fetched(root));
    const followed = run(['follow-main', localOid, fetchedOid], { HC_TERMINAL_ID: 't0' });
    const said = `${followed.stdout}${followed.stderr}`;
    const tip = pinGit(root, 'rev-parse', 'refs/heads/main');
    observed[row] = { code: followed.status, unavailable: said.startsWith('Root update unavailable:'),
      tip: tip === localOid ? 'local' : tip === fetchedOid ? 'fetched' : 'unexpected' };
    reports.push(`${row}: ${said}`);
  }
  const untouched = { code: 1, unavailable: true, tip: 'local' };
  assert.deepStrictEqual(observed, { malformed: untouched, symlinked: untouched, collidingCoordinatedKey: untouched }, reports.join('\n'));
});

// new behaviour: a home whose fetched tree lists no project file has no projects, and only a coordinated entry enrolls one
test('coordinator home: follow-main reads an absent list as no projects and an uncoordinated entry as no enrollment', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const listing = (name, home) => ({ spaces: [withCoordinator(space('sphome', name, [], null, home)),
    space('spenrolled', 'enrolled', [], null, join(dirname(home), 'enrolled')),
    space('spother', 'other', [['tbjob5', 'job 5']], null, join(dirname(home), 'other'))] });
  const listed = JSON.stringify({ terminals: [{ address: 't5', state: 'live', cwd: '/other' }] });
  const record = JSON.stringify({ ...liveRecord({ state: 'live' }), address: 't5', cwd: '/other',
    labels: { 'fabraik.role': 'job', 'fabraik.space': 'spother' } });
  const hc = { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, 'ls:--label:fabraik.role=job:--label:fabraik.space=spother:--all:--json': listed,
    'ls:--json': listed, 'get:t5:--json': record };
  const rows = {
    // Local main has an `.agents` folder without the list; fetched main adds it.
    absentList: (root) => {
      mkdirSync(join(root, '.agents'), { recursive: true });
      writeFileSync(join(root, '.agents', 'notes.txt'), 'notes\n');
      pinGit(root, 'add', '.agents/notes.txt');
      pinGit(root, 'commit', '-m', 'Add an agents folder');
      const localOid = pinGit(root, 'rev-parse', 'refs/heads/main');
      writeCoordinatedList(root, ['enrolled']);
      pinGit(root, 'add', '.agents/home-projects.json');
      pinGit(root, 'commit', '-m', 'Add the home project list');
      return { localOid, fetchedOid: pinGit(root, 'rev-parse', 'refs/heads/main') };
    },
    // `other` has a live job but is not coordinated, so a change to its entry waits for no one.
    uncoordinatedEntry: (root) => {
      writeCoordinatedList(root, ['enrolled', 'other']);
      const path = join(root, '.agents', 'home-projects.json');
      const list = JSON.parse(readFileSync(path, 'utf8'));
      delete list.projects[1].coordinated;
      writeFileSync(path, JSON.stringify(list));
      return homeRootBehind(root, () => editCoordinatedList(root, (projects) => { projects[1].board.project = 9; }));
    },
  };
  const observed = {};
  const reports = [];
  for (const [row, arrange] of Object.entries(rows)) {
    const { root, run } = wireFixture(t, { listing, projects: ['enrolled', 'other'], hc });
    const { localOid, fetchedOid } = arrange(root);
    pinGit(root, 'update-ref', 'refs/remotes/origin/main', fetchedOid);
    pinGit(root, 'reset', '--hard', localOid);
    const followed = run(['follow-main', localOid, fetchedOid], { HC_TERMINAL_ID: 't0' });
    const said = `${followed.stdout}${followed.stderr}`;
    const tip = pinGit(root, 'rev-parse', 'refs/heads/main');
    observed[row] = { code: followed.status, tip: tip === localOid ? 'local' : tip === fetchedOid ? 'fetched' : 'unexpected' };
    reports.push(`${row}: ${said}`);
  }
  const advanced = { code: 0, tip: 'fetched' };
  assert.deepStrictEqual(observed, { absentList: advanced, uncoordinatedEntry: advanced }, reports.join('\n'));
});

// new behaviour
test('coordinator home: --project with a flag-like name is a usage error before any read', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, calls, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'],
    hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, run: JSON.stringify({ address: 't10' }) } });
  writeHomeList(root);
  // The second form would parse as a start of card 5 were its flag-like name taken as the project.
  for (const args of [['start', '--project', '--login', 'x', '5'], ['start', '--project', '-enrolled', '5', '--login', 'owner']]) {
    const refused = run(args, { HC_TERMINAL_ID: 't0' });
    const said = `${args.join(' ')}: ${refused.stdout}${refused.stderr}`;
    assert.equal(refused.status, 2, said);
    assert.ok(refused.stderr.includes('start [--project <name>] <card> --login <GitHub login>'), said);
    assert.deepEqual(calls().filter(({ tool }) => ['gh', 'hc', 'herdr-app'].includes(tool)), [], said);
  }
});

// new behaviour: the Coordinator is verified in the integration checkout, so the project it acts for comes from that checkout's
// list too; a linked worktree of the home holding its own list must not widen what the home coordinates.
test("coordinator home: start --project resolves the project from the integration checkout's list, not a linked worktree's", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, calls, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled', 'idle'], linked: ['home-worktree'],
    hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, run: JSON.stringify({ address: 't10' }) } });
  writeHomeList(root);
  // The worktree's own list marks `idle` coordinated; the integration checkout's does not.
  const worktree = join(dirname(root), 'home-worktree');
  const idle = { name: 'idle', path: join(dirname(root), 'idle'), repository: `${ENROLLED_OWNER}/idle`,
    board: { tracker: 'github', owner: ENROLLED_OWNER, project: 8 }, coordinated: true };
  mkdirSync(join(worktree, '.agents'), { recursive: true });
  writeFileSync(join(worktree, '.agents', 'home-projects.json'), JSON.stringify({ projects: [idle] }));
  const refused = run(['start', '--project', 'idle', '5', '--login', 'owner'], { HC_TERMINAL_ID: 't0' }, worktree);
  const said = refused.stdout + refused.stderr;
  assert.notEqual(refused.status, 0, said);
  assert.ok(said.includes(`${join(root, '.agents', 'home-projects.json')}: project "idle" is not marked "coordinated": true`), said);
  assert.deepEqual(calls().filter(({ tool }) => tool === 'hc' || tool === 'herdr-app'), []);
});

// new behaviour: a forwarder and a root update read no board, so they make no GitHub read at all.
test('coordinator home: forward --project and follow-main --project make no GitHub read', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // The home's Coordinator is t1, since a forwarder's parent must be an address Herdr gives, which t0 is not.
  const listing = (name, home) => ({ spaces: [withCoordinator(space('sphome', name, [], null, home), ['t1']),
    space('spenrolled', 'enrolled', [['tbjob5', 'job 5']], null, join(dirname(home), 'enrolled'))] });
  const hc = { 'get:t1:--json': JSON.stringify({ ...liveRecord({ foregroundPid: 100 }), address: 't1' }), ls: NO_TERMINALS };
  const { root, calls, run } = wireFixture(t, { projects: ['enrolled'], hc, listing: (name, home) => {
    const watcher = forwardWatcherRecord('t10', 't1', home, 'spenrolled',
      ['forward-watch', '--project', 'enrolled', '--coordinator', 't1', '--space', 'spenrolled']);
    Object.assign(hc, { 'get:watch-eacd2eb81a3869882b1681e593:--json': JSON.stringify(watcher),
      'get:t10:--json': JSON.stringify(watcher), 'read:t10:--lines:5': 'forward-ready\n' });
    return listing(name, home);
  } });
  writeHomeList(root);
  const forwarded = run(['forward', '--project', 'enrolled'], { HC_TERMINAL_ID: 't1' });
  assert.equal(forwarded.status, 0, forwarded.stdout + forwarded.stderr);
  assert.match(forwarded.stdout, /t10 is already running/);
  assert.deepEqual(calls().filter(({ tool }) => tool === 'gh'), [], 'forward');
  assert.deepEqual(calls().filter(({ tool, args }) => tool === 'git' && args[0] === 'fetch'), [], 'forward');

  const clone = join(dirname(root), 'enrolled');
  const localOid = pinGit(clone, 'rev-parse', 'refs/heads/main');
  pinGit(clone, 'commit', '--allow-empty', '-m', 'Fetched main');
  const fetchedOid = pinGit(clone, 'rev-parse', 'refs/heads/main');
  pinGit(clone, 'update-ref', 'refs/remotes/origin/main', fetchedOid);
  pinGit(clone, 'reset', '--hard', localOid);
  const followed = run(['follow-main', '--project', 'enrolled', localOid, fetchedOid], { HC_TERMINAL_ID: 't1' });
  assert.equal(followed.status, 0, followed.stdout + followed.stderr);
  assert.deepEqual(calls().filter(({ tool }) => tool === 'gh'), [], 'follow-main');
});

// new behaviour
test('coordinator home: a GitHub quota refusal while resolving the project ends cards, unfinished and start with the reset and exit 6', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const line = `GitHub refused a coordinator tracker read for quota; repeat it after ${new Date(RESET_SECONDS * 1000).toISOString()}.`;
  for (const args of [['cards', '--project', 'enrolled', '--login', 'owner'], ['unfinished', '--project', 'enrolled', '--login', 'owner'],
    ['start', '--project', 'enrolled', '5', '--login', 'owner']]) {
    const { root, calls, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], enrolled: true, ownerQuota: true,
      hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, run: JSON.stringify({ address: 't10' }) },
      tracker: { nodes: [], comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage([enrolledIssue(5)]) } } });
    writeHomeList(root, true);
    const held = run(args, { HC_TERMINAL_ID: 't0' });
    const said = `${args[0]}: ${held.stdout}${held.stderr}`;
    assert.equal(held.status, 6, said);
    assert.equal(held.stdout.trim(), line, said);
    assert.deepEqual(calls().filter(({ tool, args: called }) => tool === 'hc' && called[0] === 'run'), [], said);
  }
});

// new behaviour: the home's Coordinator runs under the home's own settings, and the home's installed runtimes judge only the job.
test('coordinator home: a home Coordinator runtime the project does not install still starts a job of a runtime it does', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const enrolled = enrolledRepository(t, 'enrolled', BOUND_CAPABILITIES, join('home', 'projects', 'enrolled'));
  const home = committedRoot(dirname(dirname(enrolled)), pinGit, { '.agents/factory-settings.json': settingsText({ runtimes: ['claude'] }),
    [WORKFLOW_CAPABILITIES]: BOUND_CAPABILITIES });
  writeFileSync(join(home, '.agents', 'home-projects.json'), JSON.stringify({ projects: [{ name: 'enrolled', path: enrolled,
    repository: `${ENROLLED_OWNER}/enrolled`, repositoryId: 'R_enrolled', board: { tracker: 'github', owner: ENROLLED_OWNER, project: 7 }, coordinated: true }] }));
  for (const { label, record, runtimeOverride } of [
    { label: 'an Antigravity Coordinator', record: agyRecord('idle'), runtimeOverride: undefined },
    { label: 'a Codex Coordinator asked for a Claude Code job', record: { ...codex, status: { app: 'codex', state: 'working' } }, runtimeOverride: /** @type {const} */ ('claude') },
  ]) {
    const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled) });
    job.details.t0 = { ...record, address: 't0', cwd: home };
    const status = await job.start(5, { coordinatorRoot: home, runtimeOverride, repository: `${ENROLLED_OWNER}/enrolled`,
      git: gitFor(settingsText({ runtimes: ['claude'] }), [], { root: enrolled, branches: [], origin: `https://github.com/${ENROLLED_OWNER}/enrolled.git` }) });
    assert.equal(status, 0, `${label}: ${job.lines.join('\n')}`);
    const runs = job.runs();
    assert.equal(runs.length, 1, label);
    assert.equal(nativeArgv(runs[0]).slice(1).find((word) => !/^\w+=/.test(word)), 'claude', `${label}: ${runs[0].join(' ')}`);
  }
});

// new behaviour: an enrolled job runs under the Home's policy, so its runtimes and Coordinator model come from the Home's fetched
// main, and it launches only for an entry the Home's list binds to the repository ID GitHub gives the clone's origin.
test("ANTI-REGRESSION: coordinator home: an enrolled start takes runtimes and coordinator settings from the Home's fetched main and refuses a legacy entry or an origin whose ID is not the entry's", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const repository = `${ENROLLED_OWNER}/enrolled`;
  // The clone at <home>/projects/enrolled, whose origin GitHub names R_enrolled, under a Home naming only Claude Code with Sonnet at
  // medium on its fetched main, listing the clone with `recorded`; the clone's own fetched main names only Codex, with Opus at high.
  const homeStart = (recorded) => {
    const enrolled = enrolledRepository(t, 'enrolled', BOUND_CAPABILITIES, join('home', 'projects', 'enrolled'));
    const home = committedRoot(dirname(dirname(enrolled)), pinGit,
      { '.agents/factory-settings.json': settingsText({ runtimes: ['claude'], coordinator: { model: 'sonnet', effort: 'medium' } }),
        [WORKFLOW_CAPABILITIES]: BOUND_CAPABILITIES });
    writeFileSync(join(home, '.agents', 'home-projects.json'), JSON.stringify({ projects: [{ name: 'enrolled', path: enrolled, repository,
      board: { tracker: 'github', owner: ENROLLED_OWNER, project: 7 }, coordinated: true, ...recorded }] }));
    const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled) });
    const git = gitFor(settingsText({ runtimes: ['codex'], coordinator: { model: 'opus', effort: 'high' } }), [],
      { root: enrolled, branches: [], origin: `https://github.com/${repository}.git` });
    return { job, start: () => job.start(5, { coordinatorRoot: home, repository, git }) };
  };

  const bound = homeStart({ repositoryId: 'R_enrolled' });
  assert.equal(await bound.start(), 0, bound.job.lines.join('\n'));
  const [run, ...more] = bound.job.runs();
  assert.deepEqual(more, [], bound.job.lines.join('\n'));
  assert.equal(nativeArgv(run).slice(1).find((word) => !/^\w+=/.test(word)), 'claude', run.join(' '));
  assert.ok(run.includes('ANTHROPIC_MODEL=sonnet') && run.includes('CLAUDE_CODE_EFFORT_LEVEL=medium'), run.join(' '));
  const labels = runLabels(run);
  assert.ok(labels.includes('fabraik.model=sonnet') && labels.includes('fabraik.effort=medium'), labels.join(' '));
  assert.ok(labels.includes('fabraik.repository=R_enrolled'), labels.join(' '));

  // The right slug and checkout, with an ID GitHub does not give the origin: refused after the one origin lookup.
  const mismatched = homeStart({ repositoryId: 'R_other' });
  assert.equal(await mismatched.start(), 1, mismatched.job.lines.join('\n'));
  assert.equal(repoLookups(mismatched.job), 1, `repo view calls; ${mismatched.job.lines.join('\n')}`);
  assert.ok(mismatched.job.lines.at(-1)?.startsWith('Card 5 not started: '), mismatched.job.lines.join('\n'));
  assert.deepEqual(changingCalls(mismatched.job), [], 'no label, send or run');

  const legacy = homeStart({});
  assert.equal(await legacy.start(), 1, legacy.job.lines.join('\n'));
  assert.ok(legacy.job.lines.at(-1)?.startsWith('Card 5 not started: '), legacy.job.lines.join('\n'));
  assert.deepEqual([...legacy.job.app, ...legacy.job.calls], [], 'no Herdr call');
});

// The one listing a root update may read its workers' jobs through.
const WORKER_LISTING = 'ls --label fabraik.role=job --all --json';

// A hold line with the cause of an unknown worker, whose words the plan leaves free, shown as <cause>.
const withoutCause = (line) => line.replace(/(?<= is unknown: )[^\n]+(?=\.$)/, '<cause>');

// Puts another file of the same name and mode where the lock `path` is, keeping the original aside so that its open handle
// survives, and returns what restores the original.
const putOtherLock = (path) => {
  renameSync(path, `${path}.aside`);
  writeFileSync(path, '', { mode: 0o600 });
  return () => renameSync(`${path}.aside`, path);
};

// The start of a refusal whose other words are free.
const ROOT_REFUSED = 'Root update unavailable: ';
const UNKNOWN_WORKER_HOLD = 'Root update held: worker worker is unknown: <cause>.';
const workerJobHold = (name) => `Root update held: a job of project ${name} is live or retained in terminal worker/t21 on worker worker.`;
const disconnectWorker = (job) => { job.machines = [{ name: 'worker', state: 'needs_login' }]; };

/** @typedef {ReturnType<typeof jobFixture>} Job */
/** @typedef {{ change: { from: string, to: string }, held?: string, exit?: number, arrange?: (job: Job) => void, afterInventory?: (job: Job) => void, whileListing?: (job: Job) => Promise<void>, platform?: NodeJS.Platform, workers?: string[], fleet?: () => import('./settings-state.mjs').Fleet }} FollowRow */

// A Home and a clone and space of each project in `names`, whose `follow` runs one row's follow-main in process over real Git.
// `entries` are the projects' coordinated list entries, and `lane` is the Home's delivery lane folder.
/** @param {import('node:test').TestContext} t @param {string[]} names */
function homeWithWorker(t, names) {
  const home = workflowRepository(t);
  const world = deliveryWorld(t);
  const entries = names.map((name, index) => {
    // A list refuses two clones whose folder names give one project key, as two workflowRepository folders do.
    const path = join(world.scratch, name);
    mkdirSync(path);
    commitWorkflow(path);
    return { name, path, repository: `${ENROLLED_OWNER}/${name}`, repositoryId: `R_${name}`,
      board: { tracker: 'github', owner: ENROLLED_OWNER, project: 7 + index }, coordinated: true };
  });
  pinGit(home, 'remote', 'add', 'origin', DELIVERY_ORIGIN);
  const gitAt = (cwd) => (args) => execFileSync('git', args, { cwd, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
  // The Home's main after `path` is committed as `text` on the commit `from`.
  const commitOn = (from, path, text) => {
    pinGit(home, 'reset', '--hard', from);
    mkdirSync(dirname(join(home, path)), { recursive: true });
    writeFileSync(join(home, path), text);
    pinGit(home, 'add', path);
    pinGit(home, 'commit', '-m', `Change ${path}`);
    return pinGit(home, 'rev-parse', 'refs/heads/main');
  };
  const lane = join(world.lockRoot, DELIVERY_LOCK_LEAF);
  mkdirSync(lane, { mode: 0o700 });
  const PROJECT_INVENTORY = `ls --label fabraik.role=job --label fabraik.space=sp${names[0]} --all --json`;
  // `listed` says whether the Home's own list at `from` names the projects.
  /** @param {FollowRow} row @param {boolean} listed */
  const follow = async ({ change: { from, to }, arrange, afterInventory, whileListing, platform = 'linux', workers = ['worker'],
    fleet = () => ({ workers: new Map(workers.map((name) => [name, 5])), homes: new Map(), placement: new Map() }) }, listed) => {
    pinGit(home, 'reset', '--hard', from);
    pinGit(home, 'update-ref', 'refs/remotes/origin/main', to);
    const job = jobFixture({ root: home, pages: [], spaces: [space('sphome', 'home', [], null, home),
      ...entries.map(({ name, path }) => space(`sp${name}`, name, [], null, path))] });
    job.machines = [{ name: 'worker', state: 'connected' }];
    arrange?.(job);
    let inventories = 0;
    const hc = async (args) => {
      const reply = await job.hc(args);
      // Under a contract change each of the two root checks lists a project's jobs twice, for its activity and for the drain, so
      // the fourth listing is the last before the worker read.
      if (args.join(' ') === PROJECT_INVENTORY && (inventories += 1) === 4) afterInventory?.(job);
      return reply;
    };
    const workerHc = async (args) => {
      if (args[0] === 'ls') await whileListing?.(job);
      return job.hc(args);
    };
    // Held in a variable first, since the worker options are new options of followMain.
    const options = { root: home, herdrApp: job.herdrApp, hc, parent: 't0', capLock: (work) => work(), git: gitAt(home),
      gh: () => JSON.stringify({ id: DELIVERY_ID, nameWithOwner: DELIVERY_REPO, defaultBranchRef: { name: 'main' } }),
      deliveryState: { accountHome: join(world.scratch, 'account'), lockRoot: world.lockRoot, watchStateDir: world.watchStateDir },
      print: (line) => job.lines.push(line), platform, localOid: from, fetchedOid: to,
      enrolledProjects: () => (listed ? entries.map(({ name, path }) => ({ name, root: path, git: gitAt(path) })) : []),
      fleet, workerReads: { hc: () => workerHc, clock: () => 0 }, project: undefined };
    const code = await followMain(options);
    const said = job.lines.join('\n');
    const tip = pinGit(home, 'rev-parse', 'refs/heads/main');
    return { said, outcome: { code, tip: tip === to ? 'fetched' : tip === from ? 'local' : tip,
      held: code === 7 ? withoutCause(said) : code === 1 && said.startsWith(ROOT_REFUSED) ? ROOT_REFUSED : code === 0 ? undefined : said,
      workerListings: job.calls.filter((args) => args.join(' ') === WORKER_LISTING).length } };
  };
  return { entries, commitOn, initial: pinGit(home, 'rev-parse', 'refs/heads/main'), lane, follow };
}

// new behaviour: card #609, criterion 3. Oracle: the plan's rules for a Home's own update that changes a contract or the
// project list, an exit 7 where any configured worker is unknown or holds a record of a project either committed list
// coordinates, read once after every local inventory and under the delivery locks where there are any, and its two hold lines;
// and the delivery lane's contract that its locks hold a root update, so a lock file replaced during the worker read refuses
// it. Recurring cost: two repositories and thirteen follow-main runs in process over real Git, no network.
test('ANTI-REGRESSION: 609 coordinator home: follow-main holds a contract or list change on any worker job record and on an unknown worker', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { entries, commitOn, initial: unlisted, lane, follow } = homeWithWorker(t, ['enrolled']);
  const LIST = '.agents/home-projects.json';
  const empty = commitOn(unlisted, LIST, JSON.stringify({ projects: [] }));
  const listed = commitOn(unlisted, LIST, JSON.stringify({ projects: entries }));
  const homeContract = { from: listed, to: commitOn(listed, HOME_COORDINATOR_CONTRACT, '// cleanup v2\n') };
  const sharedContract = { from: listed, to: commitOn(listed, 'scripts/lib/workflow-pin.mjs', '// pin v2\n') };
  const emptyLists = { from: empty, to: commitOn(empty, HOME_COORDINATOR_CONTRACT, '// cleanup v2\n') };

  const RECORD = workerJobHold('enrolled');
  const restores = [];
  const replaceLock = (name) => async () => {
    restores.push(putOtherLock(join(lane, name)));
  };
  /** @type {Record<string, FollowRow>} */
  const rows = {
    'a live record': { change: homeContract, held: RECORD, arrange: (job) => addWorkerJob(job, 'worker/t21', 'R_enrolled', 'live') },
    'a retained record': { change: homeContract, held: RECORD, arrange: (job) => addWorkerJob(job, 'worker/t21', 'R_enrolled') },
    'a record that appears after the last local inventory': { change: homeContract, held: RECORD, afterInventory: (job) => addWorkerJob(job, 'worker/t21', 'R_enrolled') },
    'a record only the fetched list names': { change: { from: unlisted, to: listed }, held: RECORD, arrange: (job) => addWorkerJob(job, 'worker/t21', 'R_enrolled') },
    'an unknown worker with both lists empty': { change: emptyLists, held: UNKNOWN_WORKER_HOLD, arrange: disconnectWorker },
    // Taking the lane's delivery lock tells whether the update holds it.
    'a contract change whose worker disconnects once the delivery lock is held': { change: sharedContract, held: UNKNOWN_WORKER_HOLD, whileListing: async (job) => {
      const lock = await lockLeadFile(join(lane, 'delivery.lock'), { waitMs: 0 });
      lock?.release();
      if (!lock) disconnectWorker(job);
    } },
    'a contract change whose delivery lock file is replaced during the worker read': { change: sharedContract, held: ROOT_REFUSED, exit: 1,
      whileListing: replaceLock('delivery.lock') },
    'a contract change whose receipt lock file is replaced during the worker read': { change: sharedContract, held: ROOT_REFUSED, exit: 1,
      whileListing: replaceLock('receipt-write.lock') },
    'a contract change with both lock files in place': { change: sharedContract },
    'a contract change on a platform with no locked lane': { change: sharedContract, held: UNKNOWN_WORKER_HOLD, arrange: disconnectWorker, platform: 'freebsd' },
    'records of no listed repository': { change: homeContract, arrange: (job) => {
      addWorkerJob(job, 'worker/t21', 'R_unlisted');
      addWorkerJob(job, 'worker/t22');
    } },
    'an unlisted disconnected machine whose row has no folder': { change: homeContract, arrange: (job) => {
      job.machines = [...job.machines, { name: 'other', state: 'needs_login' }];
      addWorkerJob(job, 'other/t31', 'R_enrolled', 'live');
      delete job.terminals.at(-1)?.cwd;
    } },
    'no workers configured': { change: homeContract, workers: [], arrange: (job) => addWorkerJob(job, 'worker/t21', 'R_enrolled') },
  };
  const outcomes = {};
  const expected = {};
  const reports = [];
  for (const [name, row] of Object.entries(rows)) {
    const { change, held, exit = held ? 7 : 0, workers = ['worker'] } = row;
    const { said, outcome } = await follow(row, change.from === listed);
    for (const restore of restores.splice(0)) restore();
    reports.push(`${name}: ${said}`);
    outcomes[name] = outcome;
    expected[name] = { code: exit, tip: held ? 'local' : 'fetched', held, workerListings: workers.length };
  }
  assert.deepEqual(outcomes, expected, reports.join('\n'));
});

// new behaviour: card #817. Oracle: the card's criterion that a worker holds the Home's own update only for a real contract or
// project-list drain, written by hand for each row; an update that owes no drain reads no worker. Recurring cost: three
// repositories and seven follow-main runs in process over real Git, no network.
test('ANTI-REGRESSION: 817 coordinator home: follow-main passes a worker job and an unknown worker when no contract or project list changes, and a list change passes a job of an unaffected project', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { entries, commitOn, initial, follow } = homeWithWorker(t, ['enrolled', 'other']);
  const [enrolled, other] = entries;
  const commitList = (from, projects) => commitOn(from, '.agents/home-projects.json', JSON.stringify({ projects }));
  const listed = commitList(initial, entries);
  const ordinary = { from: listed, to: commitOn(listed, 'notes.txt', 'M2\n') };
  const metadata = { from: listed, to: commitList(listed, [{ ...enrolled, cardKinds: { labels: HOME_KIND_LABELS } }, other]) };
  // The repository ID stays, so a worker's job of the changed project still matches it.
  const identity = { from: listed, to: commitList(listed, [{ ...enrolled, board: { ...enrolled.board, project: 9 } }, other]) };
  const jobOf = ({ repositoryId }) => (job) => addWorkerJob(job, 'worker/t21', repositoryId, 'live');
  const advances = (workerListings) => ({ code: 0, tip: 'fetched', held: undefined, workerListings });
  const holds = (held) => ({ code: 7, tip: 'local', held, workerListings: 1 });
  const rows = {
    'an ordinary change with a job of a listed project': { change: ordinary, arrange: jobOf(enrolled), expected: advances(0) },
    'an ordinary change with an unknown worker': { change: ordinary, arrange: disconnectWorker, expected: advances(0) },
    'an ordinary change with a lead file that cannot be read': { change: ordinary, fleet: () => { throw new Error('the lead file cannot be read'); }, expected: advances(0) },
    'a list change of metadata only with an unknown worker': { change: metadata, arrange: disconnectWorker, expected: advances(0) },
    "a list change of one project's identity with a job of the other": { change: identity, arrange: jobOf(other), expected: advances(1) },
    "a list change of one project's identity with a job of that project": { change: identity, arrange: jobOf(enrolled), expected: holds(workerJobHold('enrolled')) },
    "a list change of one project's identity with an unknown worker": { change: identity, arrange: disconnectWorker, expected: holds(UNKNOWN_WORKER_HOLD) },
  };
  const outcomes = {};
  const reports = [];
  for (const [name, row] of Object.entries(rows)) {
    const { said, outcome } = await follow(row, true);
    reports.push(`${name}: ${said}`);
    outcomes[name] = outcome;
  }
  assert.deepEqual(outcomes, Object.fromEntries(Object.entries(rows).map(([name, { expected }]) => [name, expected])), reports.join('\n'));
});

// new behaviour: card #609, criterion 3. Oracle: the plan's lead file shape, its exit 7 for a record or an unknown placed worker,
// and its two hold lines. Wire proof. Recurring cost: three launches of the real command on one fixture, no network.
test("609 coordinator home: the follow-main command reads workers from the machine's lead file", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const workerListing = WORKER_LISTING.split(' ').join(':');
  // Only the Home has a space here. `held` has a retained job of the project, `idle` none, and `absent` is not connected.
  const { root, calls, run } = wireFixture(t, { projects: ['enrolled'],
    listing: (name, home) => ({ spaces: [withCoordinator(space('sphome', name, [], null, home))] }),
    hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS,
      [workerListing]: JSON.stringify({ hidden_finished: 0,
        machines: [{ name: 'held', state: 'connected' }, { name: 'idle', state: 'connected' }, { name: 'absent', state: 'needs_login' }],
        terminals: [{ address: 'held/t21', state: 'finished', cwd: '/enrolled' }] }),
      'get:held/t21:--json': JSON.stringify({ ...liveRecord({ state: 'finished', status: null }), address: 'held/t21', cwd: '/enrolled', foreground: null,
        labels: { 'fabraik.role': 'job', 'fabraik.space': 'spworker', 'fabraik.card': '21', 'fabraik.repository': 'R_enrolled' } }) } });
  writeCoordinatedList(root, ['enrolled']);
  const listPath = join(root, '.agents', 'home-projects.json');
  const { projects: [entry] } = JSON.parse(readFileSync(listPath, 'utf8'));
  writeFileSync(listPath, JSON.stringify({ projects: [{ ...entry, repositoryId: 'R_enrolled' }] }));
  const homeRefs = homeRootBehind(root, () => commitHomeCleanup(root));
  const clone = projectFolder(root, 'enrolled');
  const cloneLocal = pinGit(clone, 'rev-parse', 'refs/heads/main');
  pinGit(clone, 'commit', '--allow-empty', '-m', 'Fetched main');
  const cloneRefs = { localOid: cloneLocal, fetchedOid: pinGit(clone, 'rev-parse', 'refs/heads/main') };
  pinGit(clone, 'update-ref', 'refs/remotes/origin/main', cloneRefs.fetchedOid);
  pinGit(clone, 'reset', '--hard', cloneLocal);
  const leadFile = join(dirname(root), '.config', 'fabraik', 'lead.json');
  mkdirSync(dirname(leadFile), { recursive: true });
  /** @type {Record<string, { lead: object, project?: string, held?: string }>} */
  const rows = {
    'a Home update with a retained record': { lead: { workers: { held: {} } },
      held: 'Root update held: a job of project enrolled is live or retained in terminal held/t21 on worker held.' },
    'a Home update with an empty worker': { lead: { workers: { idle: {} } } },
    'a project placed on an unknown worker, with no space here': { lead: { workers: { absent: {} }, placement: { enrolled: 'absent' } }, project: 'enrolled',
      held: 'Root update held: worker absent is unknown: <cause>.' },
  };
  const outcomes = {};
  const expected = {};
  const reports = [];
  for (const [row, { lead, project, held }] of Object.entries(rows)) {
    const [folder, { localOid, fetchedOid }] = project ? /** @type {const} */ ([clone, cloneRefs]) : /** @type {const} */ ([root, homeRefs]);
    pinGit(folder, 'reset', '--hard', localOid);
    writeFileSync(leadFile, JSON.stringify(lead));
    const before = calls().length;
    const ran = run(['follow-main', ...(project ? ['--project', project] : []), localOid, fetchedOid], { HC_TERMINAL_ID: 't0' });
    const said = `${ran.stdout}${ran.stderr}`.trim();
    reports.push(`${row}: ${said}`);
    outcomes[row] = { code: ran.status, tip: pinGit(folder, 'rev-parse', 'refs/heads/main') === fetchedOid ? 'fetched' : 'local',
      held: ran.status === 7 ? withoutCause(said) : undefined,
      workerListings: calls().slice(before).filter(({ tool, args }) => tool === 'hc' && args.join(' ') === WORKER_LISTING).length };
    expected[row] = { code: held ? 7 : 0, tip: held ? 'local' : 'fetched', held, workerListings: 1 };
  }
  assert.deepEqual(outcomes, expected, reports.join('\n'));
});

// new behaviour: card #609, criterion 3. Oracle: the plan's order for every write path, in which the native check runs again after
// the worker read, and card #607's rule that real work in the root holds it. The control comes first and opens a root file the
// update leaves alone at the same moment. Recurring cost: three settled follow-main fixtures in process, no network.
test('ANTI-REGRESSION: 609 coordinator home: a root file opened or a job tab moved during the worker read holds main', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  /** @typedef {import('./coordinator-fixtures.mjs').CodexJobState} CodexJobState */
  /** @param {(job: CodexJobState) => void} change */
  const follow = async (change) => {
    let reads = 0;
    const { code, line, tip } = await settledJobFollow(t, { home: true, launchAt: 'home', followProject: true, codex: {}, workers: {
      fleet: () => ({ workers: new Map([['worker', 5]]), homes: new Map(), placement: new Map() }),
      project: { name: 'enrolled', repositoryId: 'R_settled' },
      duringRead: (job) => {
        reads += 1;
        change(job);
      },
    } });
    // The stage names where the check stopped, which the plan leaves free.
    return { code, tip, reads, ...(code === 0 ? {} : { line: line.replace(/ \(stage: [^)]*\)/, '') }), said: line };
  };
  // 4101 is the job's tool shell in the worktree; the update changes only notes.txt.
  const opens = (path) => ({ root, rows }) => { rows.find(({ pid }) => pid === 4101)?.openFiles?.push(join(root, path)); };
  const observed = {
    control: await follow(opens('scripts/lib/workflow-pin.mjs')),
    changedFileOpened: await follow(opens('notes.txt')),
    movedToAnotherTab: await follow(({ tabs }) => { tabs.push({ id: 'tbjob6', name: 'job 6', terminals: tabs[0].terminals.splice(0) }); }),
  };
  assert.deepEqual(Object.fromEntries(Object.entries(observed).map(([row, { said: _said, ...seen }]) => [row, seen])), {
    control: { code: 0, tip: 'fetched', reads: 1 },
    changedFileOpened: { code: 7, tip: 'local', reads: 1,
      line: 'Root update held: the live job in terminal t5 is running: not yet settled in its worktree.' },
    movedToAnotherTab: { code: 1, tip: 'local', reads: 1,
      line: 'Root update unavailable: terminal worktree activity could not be verified.' },
  }, Object.entries(observed).map(([row, { said }]) => `${row}: ${said}`).join('\n'));
});

// new behaviour: card #609, criterion 3. Oracle: the delivery lane's contract that its locks hold a root update until the
// write, so a lock file replaced during the native recheck that follows the worker read refuses it. The control replaces
// neither at the same moment. Recurring cost: three settled follow-main fixtures in process, no network.
test('ANTI-REGRESSION: 609 coordinator home: a delivery lock replaced during the last look at a settled job holds main', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const REFUSED = 'Root update unavailable: ';
  /** @param {string} [lock] the lane's lock file to replace */
  const follow = async (lock) => {
    const world = deliveryWorld(t);
    /** @type {string[]} */
    const steps = [];
    let restore;
    const { code, line, tip } = await settledJobFollow(t, { codex: {},
      // A contract only Claude Code reads, so the update takes the locked lane and may still advance past the Codex job.
      contract: { path: '.claude/settings.json', from: '{}\n', to: '{"hooks":{}}\n', world },
      workers: { fleet: () => ({ workers: new Map([['worker', 5]]), homes: new Map(), placement: new Map() }), duringRead: ({ rows }) => {
        steps.push('worker listing');
        // 4101 is the job's tool shell. Arming its open files here means their next read is the native recheck's.
        const shell = /** @type {typeof rows[number]} */ (rows.find(({ pid }) => pid === 4101));
        const files = shell.openFiles;
        let looked = false;
        Object.defineProperty(shell, 'openFiles', { get() {
          if (!looked) {
            looked = true;
            steps.push('recheck');
            if (lock) restore = putOtherLock(join(world.lockRoot, DELIVERY_LOCK_LEAF, lock));
          }
          return files;
        } });
      } } });
    restore?.();
    return { code, tip, steps, ...(code === 0 ? {} : { line: line.startsWith(REFUSED) ? REFUSED : line }), said: line };
  };
  const observed = {
    control: await follow(),
    deliveryLockReplaced: await follow('delivery.lock'),
    receiptLockReplaced: await follow('receipt-write.lock'),
  };
  const steps = ['worker listing', 'recheck'];
  assert.deepEqual(Object.fromEntries(Object.entries(observed).map(([row, { said: _said, ...seen }]) => [row, seen])), {
    control: { code: 0, tip: 'fetched', steps },
    deliveryLockReplaced: { code: 1, tip: 'local', steps, line: REFUSED },
    receiptLockReplaced: { code: 1, tip: 'local', steps, line: REFUSED },
  }, Object.entries(observed).map(([row, { said }]) => `${row}: ${said}`).join('\n'));
});
