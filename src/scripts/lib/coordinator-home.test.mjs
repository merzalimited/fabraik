// coordinator-home.test.mjs: a home coordinator starting and resuming a job of an enrolled project, with the project's own settings and runtimes.
// Fixtures shared with the other coordinator test files are in coordinator-fixtures.mjs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { BOARD_OWNER_TYPE } from './board-config.mjs';
import { boardRequestKind, issueItemReply, leanBoardPage, leanNode, membership } from './board-fixtures.mjs';
import { followMain } from './coordinator.mjs';
import { observeCodexBinding } from './herdr-binding.mjs';
import { gitEnvironment } from './factory-sync.mjs';
import { workerMarks } from './gh-exec.mjs';
import { localHomeProject } from './home-project.mjs';
import { blockReason } from './unsafe-git.mjs';
import { STORE } from './workflow-pin.mjs';
import { OFF_LINUX, settingsText, gitFor, ROOT, space, withCoordinator, SESSION, RUN_AT, WAKE_RECEIPT, KEPT_SESSION, KEPT_RUN, keptLabels, pinGit, pinMark, liveRecord,
  deliveryWorld, ENROLLED_OWNER, codexProcessProof, flagsOf, issue, CODEX_CAPABILITIES, CODEX_JOB_PROMPT, CODEX_PINNED_GUIDANCE, jobFixture, READY_BOARD, worktreeOf, addKept,
  launchesReplacement, resumeOptions, advanceMain, retainedArgv, workflowLabels, addRetained, trackerWrites, assertStartReadsOnly, codexExecutable,
  CODEX_PREFLIGHT_FIXTURE, codexJobRunArgs, nativeArgv, codex, commitCodexContracts, pinnedProject, codexJobFixture, codexClaimFixture, forwardWatcherRecord, enrolledRepository,
  enrolledHome, homeJobFixture, mergedPulls, runFlag, runLabels, changingCalls, repoLookups, oweContractDrain, homeRootBehind, addWorkerJob, enrolledIssue, enrolledBoardPage, TYPE_EPIC_LABELS, FRESH_STARTS_PAUSE, RESET_SECONDS, automaticRound, trackerFor } from './coordinator-fixtures.mjs';

// A runner for the clone `root` that reads its refs and trees from the real repository and answers every other call, the origin
// `origin` included, as the fake git of `job` does.
const realRefsGit = (root, fake) => (args) => (args[0] === 'rev-parse' && (args.includes('--verify') || args.includes('--absolute-git-dir')) || ['ls-tree', 'cat-file'].includes(args[0])
  ? execFileSync('git', args, { cwd: root, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' }) : fake(args));

// new behaviour
test('coordinator home: an enrolled start looks up its origin once and refuses an origin changed during the follow-main drain', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const repository = `${ENROLLED_OWNER}/enrolled`;
  const fixture = (origin) => {
    const enrolled = enrolledRepository(t, 'enrolled');
    const home = enrolledHome([enrolled]);
    oweContractDrain(enrolled);
    const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled) });
    const fake = gitFor(settingsText({ coordinator: { model: 'sonnet', effort: 'high' } }), [], { root: enrolled, origin: origin ?? `https://github.com/${ENROLLED_OWNER}/enrolled.git` });
    return { enrolled, home, job, git: realRefsGit(enrolled, fake) };
  };
  // The root owes a drain that no job holds, and the origin names another repository: the start is refused with no lookup of it.
  const foreign = fixture(`https://github.com/${ENROLLED_OWNER}/renamed.git`);
  assert.equal(await foreign.job.start(5, { coordinatorRoot: foreign.home, repository, git: foreign.git }), 1, foreign.job.lines.join('\n'));
  assert.equal(repoLookups(foreign.job), 0, `repo view calls; ${foreign.job.lines.join('\n')}`);
  assert.equal(foreign.job.lines.at(-1), `Card 5 not started: the origin of ${foreign.enrolled} is ${ENROLLED_OWNER}/renamed, not the enrolled ${repository}.`);
  assert.deepEqual(changingCalls(foreign.job), [], 'no label, send or run');
  // With the enrolled origin and a retained job pinned to the home's local main, which the home's fetched main changes a
  // shared contract of, the drain still pauses the start.
  const held = fixture(undefined);
  const homeLocal = pinGit(held.home, 'rev-parse', 'refs/heads/main');
  mkdirSync(join(held.home, '.claude'), { recursive: true });
  writeFileSync(join(held.home, '.claude', 'settings.json'), '{}\n');
  pinGit(held.home, 'add', '.claude/settings.json');
  pinGit(held.home, 'commit', '-m', 'Change a shared contract');
  pinGit(held.home, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  pinGit(held.home, 'reset', '--hard', homeLocal);
  addRetained(held.job, 't11', retainedArgv([pinMark(held.home, homeLocal)]), { ...workflowLabels(homeLocal), 'fabraik.space': 'spenrolled', 'herdr.space': 'spenrolled', 'herdr.tab': 'tbprojjob5' });
  assert.equal(await held.job.start(6, { coordinatorRoot: held.home, repository, git: held.git }), 1, held.job.lines.join('\n'));
  assert.ok(held.job.lines.at(-1)?.includes(FRESH_STARTS_PAUSE), held.job.lines.join('\n'));
  // A delivery state in a scratch folder, so the drain's lane read touches nothing of the host's.
  const scratchDelivery = () => {
    const world = deliveryWorld(t);
    return { platform: 'linux', accountHome: join(world.scratch, 'account'), lockRoot: world.lockRoot, watchStateDir: world.watchStateDir };
  };
  // With the enrolled origin and no job holding the drain, the drain reaches the clear delivery lane: the origin is looked up
  // once, the job launches bound to that lookup's repository id, and the open-draft read names the enrolled repository.
  const clear = fixture(undefined);
  assert.equal(await clear.job.start(5, { coordinatorRoot: clear.home, repository, git: clear.git, deliveryState: scratchDelivery() }), 0, clear.job.lines.join('\n'));
  assert.equal(repoLookups(clear.job), 1, `repo view calls; ${clear.job.lines.join('\n')}`);
  const { id } = JSON.parse(clear.job.tracker.options.rawGh(['repo', 'view', '--json', 'id,nameWithOwner,defaultBranchRef', '--', `https://github.com/${repository}.git`]));
  const [run, ...more] = clear.job.runs();
  assert.deepEqual(more, [], clear.job.lines.join('\n'));
  const launched = run.slice(run.indexOf('--json') + 2);
  assert.deepEqual(launched.filter((word) => word.startsWith('PRE_APPROVED_RUN_REPO=')), [`PRE_APPROVED_RUN_REPO=${id}`], launched.join(' '));
  assert.deepEqual(runLabels(run).filter((label) => label.startsWith('fabraik.repository=')), [`fabraik.repository=${id}`], run.join(' '));
  const draftReads = clear.job.tracker.log.calls.filter(([tool, verb]) => tool === 'pr' && verb === 'list');
  assert.notEqual(draftReads.length, 0, 'the open draft pull requests are read');
  for (const read of draftReads) assert.equal(read[read.indexOf('--repo') + 1], `github.com/${repository}`, read.join(' '));
  // The effective origin switches to another repository at the drain's first Herdr call and stays switched: the start is
  // refused after the drain, with no lookup of the new origin and nothing labelled, sent or run.
  const changed = fixture(undefined);
  let switched = false;
  const git = (args) => (switched && args[0] === 'remote' && args[1] === 'get-url' ? `https://github.com/${ENROLLED_OWNER}/foreign.git\n` : changed.git(args));
  const herdrApp = (args) => {
    if (repoLookups(changed.job) > 0) switched = true;
    return changed.job.herdrApp(args);
  };
  assert.equal(await changed.job.start(5, { coordinatorRoot: changed.home, repository, git, herdrApp, deliveryState: scratchDelivery() }), 1, changed.job.lines.join('\n'));
  assert.equal(repoLookups(changed.job), 1, `repo view calls; ${changed.job.lines.join('\n')}`);
  assert.ok(!changed.job.tracker.log.calls.some(([tool, verb, ...rest]) => tool === 'repo' && verb === 'view' && rest.some((arg) => arg.includes('foreign'))), 'no lookup of the changed origin');
  assert.equal(changed.job.lines.at(-1), `Card 5 not started: the origin of ${changed.enrolled} changed while the workflow drain was read; nothing was started.`);
  assert.deepEqual(changingCalls(changed.job), [], 'no label, send or run');
  // GitHub names the enrolled repository but with an id longer than delivery accepts: the start is refused as delivery
  // would refuse it, before any drain or launch.
  const malformed = fixture(undefined);
  const longId = (args) => {
    const reply = malformed.job.tracker.options.rawGh(args);
    return args[0] === 'repo' && args[1] === 'view' ? JSON.stringify({ ...JSON.parse(reply), id: 'R'.repeat(257) }) : reply;
  };
  assert.equal(await malformed.job.start(5, { coordinatorRoot: malformed.home, repository, git: malformed.git, rawGh: longId, deliveryState: scratchDelivery() }), 1, malformed.job.lines.join('\n'));
  assert.deepEqual(changingCalls(malformed.job), [], 'no label, send or run');
  assert.deepEqual(malformed.job.runs(), [], malformed.job.lines.join('\n'));
  assert.equal(malformed.job.lines.at(-1), `Card 5 not started: GitHub did not return a usable repository identity for the origin of ${malformed.enrolled}.`);
  // A delivery readiness record in the lane of the verified repository id holds the start: the drain reads the project's own lane.
  const own = fixture(undefined);
  const ownState = scratchDelivery();
  const ownLane = join(ownState.lockRoot, createHash('sha256').update(id).digest('hex'));
  mkdirSync(ownLane, { mode: 0o700 });
  writeFileSync(join(ownLane, 'ready.json'), JSON.stringify({}), { mode: 0o600 });
  assert.equal(await own.job.start(5, { coordinatorRoot: own.home, repository, git: own.git, deliveryState: ownState }), 1, own.job.lines.join('\n'));
  assert.deepEqual(changingCalls(own.job), [], 'no label, send or run');
  assert.ok(own.job.lines.at(-1)?.includes('a delivery readiness record must drain before a shared contract changes.'), own.job.lines.join('\n'));
  // The effective origin cannot be read after the drain: the start is refused as unreadable, not as changed.
  const unreadable = fixture(undefined);
  let failing = false;
  const unreadableGit = (args) => {
    if (failing && args[0] === 'remote' && args[1] === 'get-url') throw new Error('fatal: not a git repository');
    return unreadable.git(args);
  };
  const failingHerdr = (args) => {
    if (repoLookups(unreadable.job) > 0) failing = true;
    return unreadable.job.herdrApp(args);
  };
  assert.equal(await unreadable.job.start(5, { coordinatorRoot: unreadable.home, repository, git: unreadableGit, herdrApp: failingHerdr, deliveryState: scratchDelivery() }), 1, unreadable.job.lines.join('\n'));
  assert.equal(repoLookups(unreadable.job), 1, `repo view calls; ${unreadable.job.lines.join('\n')}`);
  assert.deepEqual(changingCalls(unreadable.job), [], 'no label, send or run');
  assert.equal(unreadable.job.lines.at(-1), `Card 5 not started: the origin of ${unreadable.enrolled} could not be read after the workflow drain; nothing was started.`);
});

// new behaviour
test("coordinator home: two enrolled projects each start card 5 under the home's coordinator", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const enrolled = enrolledRepository(t, 'enrolled');
  // The second clone moves beside the first, into the one home's projects folder; its fetches still reach its own source.
  const second = join(dirname(enrolled), 'second');
  renameSync(enrolledRepository(t, 'second'), second);
  const home = enrolledHome([enrolled, second]);
  const first = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled) });
  // The second start also lists the first project's live job 5, in the first project's own space.
  const next = homeJobFixture({ root: second, home, project: space('spsecond', 'second', [['tbprojjob5', 'job 5']], null, second),
    others: [space('spenrolled', 'enrolled', [['tbfirstjob5', 'job 5']], null, enrolled)] });
  next.addJob('t20', 5, 'claude', 'working', { 'fabraik.space': 'spenrolled', 'herdr.space': 'spenrolled', 'herdr.tab': 'tbfirstjob5' });
  Object.assign(next.terminals[0], { name: 'enrolled-job-5', cwd: enrolled });
  next.details.t20.name = 'enrolled-job-5';
  next.launch = { code: 0, stdout: JSON.stringify({ address: 't21' }), stderr: '' };
  const bound = [];
  for (const { job, root, projectSpace, name } of [{ job: first, root: enrolled, projectSpace: 'spenrolled', name: 'enrolled-job-5' },
    { job: next, root: second, projectSpace: 'spsecond', name: 'second-job-5' }]) {
    assert.equal(await job.start(5, { coordinatorRoot: home, repository: `${ENROLLED_OWNER}/${basename(root)}` }), 0, `${name}: ${job.lines.join('\n')}`);
    const runs = job.runs();
    assert.equal(runs.length, 1, name);
    const [run] = runs;
    assert.equal(runFlag(run, '--parent'), 't0', name);
    assert.equal(runFlag(run, '--name'), name);
    assert.equal(runFlag(run, '--cwd'), home, name);
    const labels = runLabels(run);
    for (const label of [`herdr.space=${projectSpace}`, 'herdr.tab=tbprojjob5', `fabraik.space=${projectSpace}`, 'fabraik.card=5']) {
      assert.ok(labels.includes(label), `${name}: ${label} in ${labels.join(' ')}`);
    }
    assert.ok(!job.app.some((args) => args[1] === 'tab.new'), `${name}: the project's open tab job 5 is reused`);
    // The job is bound to its own project's repository id, in its launch environment and on its record.
    const id = `R_${basename(root)}`;
    const launched = run.slice(run.indexOf('--json') + 2);
    assert.deepEqual(launched.filter((word) => word.startsWith('PRE_APPROVED_RUN_REPO=')), [`PRE_APPROVED_RUN_REPO=${id}`], `${name}: ${launched.join(' ')}`);
    assert.deepEqual(labels.filter((label) => label.startsWith('fabraik.repository=')), [`fabraik.repository=${id}`], `${name}: ${labels.join(' ')}`);
    bound.push(id);
  }
  assert.notEqual(bound[0], bound[1], 'each project binds its own repository id');
});

// new behaviour
test('coordinator home: an enrolled start refuses an origin that is not the enrolled github.com repository and a workflow version without project-bound publication', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const repository = `${ENROLLED_OWNER}/enrolled`;
  // The clone's raw config names the enrolled repository throughout; the effective origin is what the fake git prints.
  for (const { label, marker, origin, nameWithOwner, lookups, refusal } of [
    { label: 'an effective origin on another host', origin: `https://gitlab.com/${repository}.git`, lookups: 0,
      refusal: () => 'Card 5 not started: Delivery stopped: the origin is not an explicit github.com repository.' },
    { label: 'an effective github.com origin carrying credentials', origin: `https://user:token@github.com/${repository}.git`, lookups: 0,
      refusal: () => 'Card 5 not started: admission origin must not contain credentials' },
    { label: 'a GitHub repository of another name', nameWithOwner: `${ENROLLED_OWNER}/other`, lookups: 1,
      refusal: (root) => `Card 5 not started: the origin of ${root} is ${repository} on GitHub as ${ENROLLED_OWNER}/other, not the enrolled ${repository}.` },
    { label: 'an origin naming another repository that GitHub redirects to the enrolled one', origin: `https://github.com/${ENROLLED_OWNER}/renamed.git`, lookups: 0,
      refusal: (root) => `Card 5 not started: the origin of ${root} is ${ENROLLED_OWNER}/renamed, not the enrolled ${repository}.` },
    { label: 'a workflow version without the marker', marker: null,
      refusal: (root, home) => `Card 5 not started: its workflow version ${pinGit(home, 'rev-parse', 'refs/heads/main')} predates project-bound publication.` },
  ]) {
    const enrolled = enrolledRepository(t, 'enrolled');
    const home = enrolledHome([enrolled], undefined, marker);
    const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled),
      origin, nameWithOwner });
    const status = await job.start(5, { coordinatorRoot: home, repository });
    if (lookups !== undefined) assert.equal(repoLookups(job), lookups, `${label}: repo view calls; ${job.lines.join('\n')}`);
    assert.equal(status, 1, `${label}: ${job.lines.join('\n')}`);
    assert.equal(job.lines.at(-1), refusal(enrolled, home), label);
    assert.deepEqual(changingCalls(job), [], `${label}: no label, send or run`);
  }
  // The enrolled effective origin is looked up exactly once and starts the card.
  const enrolled = enrolledRepository(t, 'enrolled');
  const home = enrolledHome([enrolled]);
  const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled) });
  assert.equal(await job.start(5, { coordinatorRoot: home, repository }), 0, job.lines.join('\n'));
  assert.equal(repoLookups(job), 1, 'the enrolled origin makes one repo view call');
});

// new behaviour
test('coordinator home: an enrolled recorded session resumes only under its recorded repository binding', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const enrolled = enrolledRepository(t, 'enrolled');
  const home = enrolledHome([enrolled]);
  const repository = `${ENROLLED_OWNER}/enrolled`;
  const main = pinGit(home, 'rev-parse', 'refs/heads/main');
  const refusal = (bound) => `Card 5's session ${KEPT_SESSION} could not be resumed: its record is bound to ${bound}, not ${repository} (R_enrolled); `
    + 'nothing was started. hc rm t11 lets start begin card 5 afresh.';
  const unconfirmed = (carried) => `Card 5's session ${KEPT_SESSION} could not be resumed: its replacement t20 carries fabraik.repository ${carried}, not R_enrolled; the replacement was removed, and the old record t11 is kept, so start 5 tries again.`;
  for (const { label, binding, second, replacementBinding = 'R_enrolled', replaced, refused } of [
    { label: 'another repository id', binding: 'R_old', refused: refusal('R_old') },
    { label: 'no repository label', binding: undefined, refused: refusal('no repository') },
    { label: 'records carrying different repository ids', binding: 'R_enrolled', second: 'R_old',
      refused: `Card 5's session ${KEPT_SESSION} could not be resumed: its records carry different fabraik.repository labels; nothing was started. hc rm t11 and hc rm t12 lets start begin card 5 as a new session.` },
    { label: 'a replacement whose read-back omits the repository label', binding: 'R_enrolled', replacementBinding: null, replaced: true, refused: unconfirmed('undefined') },
    { label: 'a replacement whose read-back carries another repository id', binding: 'R_enrolled', replacementBinding: 'R_old', replaced: true, refused: unconfirmed('R_old') },
    { label: 'the enrolled repository id', binding: 'R_enrolled', refused: undefined },
  ]) {
    // Card 5's finished job of the enrolled project, kept in its tab job 5 with its session, run start and binding.
    const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled), branches: [5] });
    const scope = { 'fabraik.space': 'spenrolled', 'herdr.space': 'spenrolled', 'herdr.tab': 'tbprojjob5' };
    addKept(job, 't11', 5, 'finished', { ...keptLabels(5), ...scope, ...(binding === undefined ? {} : { 'fabraik.repository': binding }) });
    if (second) addKept(job, 't12', 5, 'finished', { ...keptLabels(5), ...scope, 'fabraik.repository': second });
    Object.assign(job.terminals[0], { cwd: enrolled, name: 'enrolled-job-5' });
    for (const address of second ? ['t11', 't12'] : ['t11']) Object.assign(job.details[address], { cwd: enrolled, name: 'enrolled-job-5' });
    launchesReplacement(job, 't20', { ...workflowLabels(main), ...scope, ...(replacementBinding === null ? {} : { 'fabraik.repository': replacementBinding }) });
    const status = await job.start(5, { coordinatorRoot: home, repository, ...resumeOptions('file') });
    const said = `${label}: ${job.lines.join('\n')}`;
    if (refused) {
      assert.equal(status, 1, said);
      assert.equal(job.lines.at(-1), refused, said);
      const changes = job.calls.filter(([verb]) => ['run', 'kill', 'rm'].includes(verb));
      if (replaced) {
        assert.deepEqual(changes.map(([verb, address]) => (verb === 'run' ? verb : `${verb} ${address}`)), ['run', 'kill t20', 'rm t20'], `${label}: only the replacement is removed`);
        assert.ok(job.details.t11, `${label}: the old record stays`);
      } else {
        assert.deepEqual(changes, [], `${label}: nothing is started or removed`);
      }
    } else {
      assert.equal(status, 0, said);
      const [run, ...more] = job.runs();
      assert.deepEqual(more, [], said);
      assert.ok(run.includes('--resume') && run.includes(KEPT_SESSION), `${label}: ${run.join(' ')}`);
      assert.deepEqual(run.slice(run.indexOf('--json') + 2).filter((word) => word.startsWith('PRE_APPROVED_RUN_REPO=')), ['PRE_APPROVED_RUN_REPO=R_enrolled'], `${label}: ${run.join(' ')}`);
      assert.ok(runLabels(run).includes('fabraik.repository=R_enrolled'), `${label}: ${run.join(' ')}`);
    }
  }
  // A live stopped job is continued only under the verified repository id.
  for (const { label, binding } of [
    { label: 'a stopped job bound to another repository id', binding: 'R_old' },
    { label: 'a stopped job with no repository label', binding: undefined },
    { label: 'a stopped job bound to the enrolled repository id', binding: 'R_enrolled' },
  ]) {
    const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled),
      pages: [leanBoardPage([issue(5, { status: 'In progress' })])], branches: [5] });
    job.addJob('t15', 5, 'claude', 'done', { 'fabraik.stopped': 'overload', 'fabraik.space': 'spenrolled', ...(binding === undefined ? {} : { 'fabraik.repository': binding }) });
    Object.assign(job.terminals[0], { cwd: enrolled, name: 'enrolled-job-5' });
    Object.assign(job.details.t15, { cwd: enrolled, name: 'enrolled-job-5' });
    const status = await job.start(5, { coordinatorRoot: home, repository });
    const said = `${label}: ${job.lines.join('\n')}`;
    const carried = job.calls.filter(([verb]) => ['label', 'send'].includes(verb));
    if (binding === 'R_enrolled') {
      assert.equal(status, 0, said);
      assert.deepEqual(carried, [['label', 't15', 'fabraik.stopped=', 'fabraik.continued=1795089600000'], ['send', 't15', 'Carry on with card #5.']], said);
    } else {
      assert.deepEqual(carried, [], `${label}: no label cleared and no carry-on sent`);
      assert.equal(status, 1, said);
      assert.equal(job.details.t15.labels['fabraik.stopped'], 'overload', `${label}: the stop marker stays`);
    }
  }
});

// existing behaviour: resuming an unfinished job reads no card kinds, so a coordinated entry recording none still resumes.
test('coordinator home: an unfinished enrolled job resumes though its coordinated entry records no card kinds', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const enrolled = enrolledRepository(t, 'enrolled');
  const home = enrolledHome([enrolled]);
  const repository = `${ENROLLED_OWNER}/enrolled`;
  const main = pinGit(home, 'rev-parse', 'refs/heads/main');
  const scope = { 'fabraik.space': 'spenrolled', 'herdr.space': 'spenrolled', 'herdr.tab': 'tbprojjob5' };
  // Card 5's finished job of the enrolled project, kept in its tab job 5 with its session, run start and binding.
  const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled), branches: [5] });
  addKept(job, 't11', 5, 'finished', { ...keptLabels(5), ...scope, 'fabraik.repository': 'R_enrolled' });
  Object.assign(job.terminals[0], { cwd: enrolled, name: 'enrolled-job-5' });
  Object.assign(job.details.t11, { cwd: enrolled, name: 'enrolled-job-5' });
  launchesReplacement(job, 't20', { ...workflowLabels(main), ...scope, 'fabraik.repository': 'R_enrolled' });
  const status = await job.start(5, { coordinatorRoot: home, repository, ...resumeOptions('file'),
    cardKinds: localHomeProject({ home, name: 'enrolled' }).cardKinds });
  const said = job.lines.join('\n');
  assert.equal(status, 0, said);
  const [run, ...more] = job.runs();
  assert.deepEqual(more, [], said);
  assert.ok(run.includes('--resume') && run.includes(KEPT_SESSION), run.join(' '));
  assert.deepEqual(run.slice(run.indexOf('--json') + 2).filter((word) => word.startsWith('PRE_APPROVED_RUN_REPO=')), ['PRE_APPROVED_RUN_REPO=R_enrolled'], run.join(' '));
  assert.ok(runLabels(run).includes('fabraik.repository=R_enrolled'), run.join(' '));
});

// new behaviour
test("coordinator home: start refuses while the project's own space still runs a Coordinator", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const enrolled = enrolledRepository(t, 'enrolled');
  const home = enrolledHome([enrolled]);
  const project = withCoordinator(space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled), ['t7']);
  project.tabs = project.tabs.map((tab) => (tab.name === 'Coordinator' ? { ...tab, id: 'tbownc' } : tab));
  const job = homeJobFixture({ root: enrolled, home, project });
  job.details.t7 = { ...liveRecord({ pid: 107, foregroundPid: 108 }), address: 't7', cwd: enrolled };
  assert.equal(await job.start(5, { coordinatorRoot: home }), 1, job.lines.join('\n'));
  assert.equal(job.lines.at(-1),
    `Card 5 not started: ${enrolled} is coordinated from the home, but its own space spenrolled still runs a Coordinator; close it first.`);
  assert.deepEqual(changingCalls(job), []);
});

// new behaviour
test("coordinator home: an enrolled project's notes forwarder runs the home's copy under its own name", async () => {
  const home = '/srv/projects/home';
  /** @type {Record<string, string>} */
  const roots = { spenrolled: '/srv/projects/enrolled', spsecond: '/srv/projects/second' };
  // A forward for the project of space `id` from the home's Coordinator t1, whose spaces hold an earlier coordinator's live job
  // in each project space `jobs` names, and the finished forwarders of t1 `forwarders` names.
  /** @param {string} id @param {{ jobs?: string[], forwarders?: { address: string, space: string, tab: string }[] }} options */
  const forwardFor = (id, { jobs = [], forwarders = [] }) => {
    const fixture = jobFixture({ root: roots[id], coordinatorFolder: home, pages: READY_BOARD(), spaces: [space('sphome', 'home', [['tbhome1', '1']], null, home),
      space('spenrolled', 'enrolled', [['tbenrolled1', '1']], null, roots.spenrolled),
      space('spsecond', 'second', forwarders.length ? [['tbsecond1', '1'], ['tbsecondnotes', 'job notes']] : [['tbsecond1', '1']], null, roots.spsecond)] });
    const { t0: coordinatorRecord } = fixture.details;
    delete fixture.details.t0;
    fixture.details.t1 = { ...coordinatorRecord, address: 't1', cwd: home };
    fixture.coordinatorAddresses = ['t1'];
    jobs.forEach((jobSpace, index) => {
      const address = `t${5 + index}`;
      fixture.addJob(address, 42 + index, 'claude', 'working', { 'fabraik.space': jobSpace });
      Object.assign(fixture.terminals[fixture.terminals.length - 1], { parent: 't3', cwd: roots[jobSpace] });
      Object.assign(fixture.details[address], { parent: 't3', status_ms: 100 });
    });
    for (const { address, space: forwarderSpace, tab } of forwarders) {
      const name = `t1-notes-${forwarderSpace.slice(2)}`;
      fixture.terminals.push({ address, name, parent: 't1', state: 'finished', exit_code: 0, reason: 'exited' });
      fixture.details[address] = { address, name, state: 'finished', parent: 't1', pid: 300, argv: [process.execPath], foreground: { name: 'node', pid: 300 },
        created_ms: 1795090122648, status: null, exit_code: 0, reason: 'exited',
        labels: { 'fabraik.role': 'forwarder', 'fabraik.space': forwarderSpace, 'herdr.tab': tab } };
    }
    fixture.details.t10 = forwardWatcherRecord('t10', 't1', home, id, ['forward-watch', '--coordinator', 't1', '--space', id]);
    fixture.replies['read t10'] = { code: 0, stdout: 'forward-ready\n', stderr: '' };
    return fixture;
  };

  // One parent starts a forwarder for each project, with distinct names and the home's checkout.
  for (const [id, key, name] of [['spenrolled', 'enrolled', 'watch-eacd2eb81a3869882b1681e593'],
    ['spsecond', 'second', 'watch-9c73a985385691f7dc7b641ad6']]) {
    const fixture = forwardFor(id, { jobs: ['spenrolled', 'spsecond'] });
    assert.equal(await fixture.forward({ parent: 't1', coordinatorRoot: home, project: key }), 0, `${key}: ${fixture.lines.join('\n')}`);
    const created = fixture.app.filter(([, command]) => command === 'tab.new');
    assert.deepEqual(created.map((args) => flagsOf(args).space), [id], `${key}: the job notes tab opens in the project's space`);
    assert.deepEqual(fixture.runs(), [['run', '--bg', '--parent', 't1', '--name', name, '--cwd', home,
      '--label', `herdr.space=${id}`, '--label', 'herdr.tab=tb-job-notes', '--label', 'fabraik.role=forwarder', '--label', `fabraik.space=${id}`,
      '--json', '--', process.execPath, join(home, 'scripts', 'coordinator.mjs'), 'forward-watch', '--project', key, '--coordinator', 't1', '--space', id]], key);
  }

  // The finished record is removed in its own scope and the new watcher reuses its tab.
  const finished = forwardFor('spsecond', { forwarders: [{ address: 't8', space: 'spsecond', tab: 'tbsecondnotes' },
    { address: 't7', space: 'spenrolled', tab: 'tbenrollednotes' }] });
  assert.equal(await finished.forward({ parent: 't1', coordinatorRoot: home, project: 'second' }), 0, finished.lines.join('\n'));
  assert.deepEqual(finished.calls.filter(([verb]) => verb === 'rm'), [['rm', 't8']]);
  assert.deepEqual(finished.app.filter(([, command]) => command === 'tab.close' || command === 'tab.new'), []);
  assert.equal(finished.runs().length, 1);
  assert.ok(finished.runs()[0].includes('herdr.tab=tbsecondnotes'));
  assert.ok(finished.details.t7, 'the enrolled project retains its unrelated finished watcher');
});

// new behaviour
test('coordinator home: a Codex job for an enrolled project is refused before any label, send or run', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const enrolled = enrolledRepository(t, 'enrolled');
  const home = enrolledHome([enrolled]);
  const refusal = 'Card 5 not started: a Codex job in a project the home coordinates cannot bind to its coordinator; start it as a Claude Code job.';
  const project = () => space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled);
  const settings = settingsText({ runtimes: ['claude', 'codex'] });
  /** @param {ReturnType<typeof homeJobFixture>} job @param {number[]} branches @param {Record<string, unknown>} options */
  const startFrom = async (job, branches, options) => {
    const hooks = [];
    const status = await job.start(5, { coordinatorRoot: home, git: gitFor(settings, [], { root: enrolled, branches }),
      checkCodexHooks: async () => {
        hooks.push('checked');
        return { status: 'ready', ...CODEX_PREFLIGHT_FIXTURE, executable: codexExecutable, verifyExecutable: () => {} };
      },
      readCodexBinding: () => null, platform: 'darwin', ...options });
    return { status, hooks };
  };

  // A fresh start that asks for Codex.
  const fresh = homeJobFixture({ root: enrolled, home, project: project() });
  const freshly = await startFrom(fresh, [], { runtimeOverride: 'codex' });
  assert.equal(freshly.status, 1, fresh.lines.join('\n'));
  assert.equal(fresh.lines.at(-1), refusal);
  assert.deepEqual(changingCalls(fresh), [], 'a fresh Codex choice');
  assert.deepEqual(freshly.hooks, [], 'a fresh Codex choice checks no Codex hooks');

  // A retained stopped Codex job of card 5, which the stopped branch would label and tell to carry on.
  const stopped = homeJobFixture({ root: enrolled, home, project: project(), pages: [leanBoardPage([issue(5, { status: 'In progress' })])], branches: [5] });
  stopped.addJob('t15', 5, 'codex', 'done', { 'fabraik.stopped': 'overload', 'fabraik.space': 'spenrolled', 'fabraik.runtime': 'codex' });
  Object.assign(stopped.terminals[0], { agent: 'codex', cwd: enrolled, name: 'enrolled-job-5' });
  const record = stopped.details.t15;
  Object.assign(record, { name: 'enrolled-job-5', cwd: enrolled, argv: nativeArgv(codexJobRunArgs('t0', RUN_AT, undefined)),
    foreground: { name: 'codex', pid: record.pid, argv: [codexExecutable, '--no-daemon'], cwd: enrolled }, status: { app: 'codex', state: 'done' } });
  const retained = await startFrom(stopped, [5], {});
  assert.equal(retained.status, 1, stopped.lines.join('\n'));
  assert.equal(stopped.lines.at(-1), refusal);
  assert.deepEqual(changingCalls(stopped), [], 'a retained stopped Codex job');
  assert.deepEqual(retained.hooks, [], 'a retained stopped Codex job checks no Codex hooks');
  assert.equal(record.labels['fabraik.stopped'], 'overload', 'the stop marker stays');
});

// new behaviour: on Linux an enrolled project's Codex job runs from the Home, whose trusted hooks it loads: it is launched at
// the Home root, bound to the project's repository and pinned to the Home's reviewed commit in the Home's store.
test('coordinator home: a Linux Codex job for an enrolled project launches at the Home root bound to its repository and Home pin', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const repository = `${ENROLLED_OWNER}/enrolled`;
  const enrolled = enrolledRepository(t, 'enrolled');
  const home = enrolledHome([enrolled], settingsText({ runtimes: ['claude', 'codex'], coordinator: { model: 'sonnet', effort: 'high' } }));
  const homeMain = pinGit(home, 'rev-parse', 'refs/heads/main');
  assert.notEqual(homeMain, pinGit(enrolled, 'rev-parse', 'refs/heads/main'), 'the Home and the clone pin different commits');
  const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled) });
  const hookRoots = [];
  const status = await job.start(5, { coordinatorRoot: home, repository, runtimeOverride: 'codex', platform: 'linux',
    git: gitFor(settingsText({ runtimes: ['claude', 'codex'] }), [], { root: enrolled, branches: [], origin: `https://github.com/${repository}.git` }),
    checkCodexHooks: async ({ root }) => {
      hookRoots.push(root);
      return { status: 'ready', ...CODEX_PREFLIGHT_FIXTURE, executable: codexExecutable, verifyExecutable: () => {} };
    },
    readCodexBinding: () => null });
  assert.equal(status, 0, job.lines.join('\n'));
  assert.deepEqual(hookRoots, [home], 'the Home root\'s hooks are the ones checked');
  const [run, ...more] = job.runs();
  assert.deepEqual(more, [], job.lines.join('\n'));
  assert.equal(runFlag(run, '--cwd'), home, run.join(' '));
  const homeCommonDir = pinGit(home, 'rev-parse', '--path-format=absolute', '--git-common-dir');
  const launched = run.slice(run.indexOf('--json') + 2);
  assert.deepEqual(launched.slice(0, launched.indexOf(codexExecutable)), ['/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${RUN_AT}`,
    'PRE_APPROVED_RUN_CARD=5', 'PRE_APPROVED_RUN_REPO=R_enrolled', 'FABRAIK_COORDINATED_JOB=1', `FABRAIK_WORKFLOW_ROOT=${join(homeCommonDir, STORE, homeMain)}`, `CODEX_HOME=${CODEX_PREFLIGHT_FIXTURE.codexHome}`], run.join(' '));
  const labels = runLabels(run);
  for (const label of ['herdr.space=spenrolled', 'herdr.tab=tbprojjob5', 'fabraik.runtime=codex', 'fabraik.repository=R_enrolled', `fabraik.workflow=${homeMain}`]) {
    assert.ok(labels.includes(label), `${label} in ${labels.join(' ')}`);
  }
  assert.ok(run.at(-1).includes('Run the resume skill for card #5 of the Home project enrolled as a Herdr job, from the Home root.'), run.at(-1));
});

// Card 5's retained Codex job of an enrolled project `enrolled`, launched at the Home root by the Home Coordinator t1 into the
// project's tab job 5 and pinned to the Home's main, which holds every shared contract of a Codex job: its record
// t11, finished with the retained argv `argv`, its full enrolled launch unless given, or with `live` a live Codex stopped for overload on that launch; and its version 2 binding to the thread
// 9cfca99b-cf2b-447c-a7c8-bfca98b32db7 at the Home root, kept by address in `receipts`. As the real reader, a binding is found
// only at the root it was written for. The roster lists t11 in the project's tab `tab`, job 5 tbprojjob5 unless given,
// whatever its labels say, or in no tab when `tab` is null. `jobTab` is the id of the roster's tab named job 5, tbprojjob5 unless
// given, or null for none; t11 is listed in the job 5 tab when `tab` is it, and otherwise in a tab named scratch. Every tab lists
// its terminals, none beyond t11, and `unreadableTab` adds a tab tbunread that lists none, as a Herdr that cannot read it
// would. A launch makes the replacement t20, live Codex in the launch folder with that launch's labels and argv, bound at the
// Home root to the same thread in the tab its herdr.tab label names. `branches` and `pages` are the clone's job branches and the
// board; `store` is the Home's workflow store and `project` the roster's space. `marker` is the Home's capability marker.
/** @param {import('node:test').TestContext} t @param {{ argv?: string[], live?: boolean, tab?: string | null, jobTab?: string | null, unreadableTab?: boolean, branches?: number[], pages?: unknown, marker?: string }} [options] */
function enrolledCodexJob(t, { argv, live = false, tab = 'tbprojjob5', jobTab = 'tbprojjob5', unreadableTab = false, branches = [5], pages, marker } = {}) {
  const repository = `${ENROLLED_OWNER}/enrolled`;
  const enrolled = enrolledRepository(t, 'enrolled');
  const home = enrolledHome([enrolled], settingsText({ runtimes: ['claude', 'codex'], coordinator: { model: 'sonnet', effort: 'high' } }), marker);
  const homeMain = commitCodexContracts(home);
  const homeCommonDir = pinGit(home, 'rev-parse', '--path-format=absolute', '--git-common-dir');
  const marks = ['/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${KEPT_RUN}`, 'PRE_APPROVED_RUN_CARD=5', 'PRE_APPROVED_RUN_REPO=R_enrolled',
    'FABRAIK_COORDINATED_JOB=1', `FABRAIK_WORKFLOW_ROOT=${join(homeCommonDir, STORE, homeMain)}`, `CODEX_HOME=${CODEX_PREFLIGHT_FIXTURE.codexHome}`];
  const tabs = /** @type {[string, string][]} */ ([...(jobTab === null ? [] : [[jobTab, 'job 5']]), ...(tab === null || tab === jobTab ? [] : [[tab, 'scratch']])]);
  const project = space('spenrolled', 'enrolled', tabs, null, enrolled);
  project.tabs = project.tabs.map((entry) => ({ ...entry, terminals: entry.id === tab ? [{ terminal: 't11', pane: 'p-t11' }] : [] }));
  if (unreadableTab) project.tabs.push({ id: 'tbunread', name: 'scratch' });
  const job = homeJobFixture({ root: enrolled, home, project, branches, ...(pages === undefined ? {} : { pages }) });
  // A real bind record names its Coordinator by a local terminal address, which t0 is not, so the Home Coordinator here is t1.
  job.coordinatorAddresses = ['t1'];
  job.details.t1 = { ...job.details.t0, address: 't1' };
  delete job.details.t0;
  const binding = (address, terminalCreatedMs, tabId = 'tbprojjob5') => ({ version: 2, root: home, projectRoot: enrolled, repositoryId: 'R_enrolled', card: 5,
    runStart: KEPT_RUN, terminalAddress: address, terminalCreatedMs, parentAddress: 't1', threadId: '9cfca99b-cf2b-447c-a7c8-bfca98b32db7',
    spaceId: 'spenrolled', tabId, workflow: homeMain });
  const kept = { address: 't11', agent: 'codex', cwd: home, name: 'enrolled-job-5', parent: 't1', state: live ? 'live' : 'finished' };
  const launch = argv ?? [...marks, codexExecutable, '--no-daemon', '--enable', 'default_mode_request_user_input', '--', CODEX_JOB_PROMPT(5)];
  job.terminals.push(kept);
  job.details.t11 = { ...kept, keep: true, created_ms: 1795090122659, pid: codex.pid, argv: launch,
    ...(live ? { foreground: { name: 'codex', pid: codex.pid, argv: launch, cwd: home }, status: { app: 'codex', state: 'done' } } : { status: null }),
    labels: { 'herdr.space': 'spenrolled', 'herdr.tab': 'tbprojjob5', 'fabraik.role': 'job', 'fabraik.space': 'spenrolled', 'fabraik.card': '5',
      'fabraik.runtime': 'codex', 'fabraik.runstart': KEPT_RUN, 'fabraik.repository': 'R_enrolled', 'fabraik.workflow': homeMain,
      ...(live ? { 'fabraik.stopped': 'overload' } : {}) } };
  const receipts = new Map([['t11', binding('t11', 1795090122659)]]);
  job.launch = { code: 0, stdout: JSON.stringify({ address: 't20' }), stderr: '' };
  const hc = async (args) => {
    const reply = await job.hc(args);
    if (args[0] === 'run' && reply.code === 0) {
      const created = 1795090122700;
      const launched = { address: 't20', agent: 'codex', cwd: runFlag(args, '--cwd'), name: runFlag(args, '--name'), parent: runFlag(args, '--parent'), state: 'live' };
      job.terminals.push(launched);
      job.details.t20 = { ...launched, keep: true, created_ms: created, pid: codex.pid, argv: nativeArgv(args),
        labels: Object.fromEntries(runLabels(args).map((label) => [label.slice(0, label.indexOf('=')), label.slice(label.indexOf('=') + 1)])),
        foreground: { name: 'codex', pid: codex.pid, argv: nativeArgv(args), cwd: launched.cwd }, status: { app: 'codex', state: 'working' } };
      receipts.set('t20', binding('t20', created, job.details.t20.labels['herdr.tab']));
    }
    return reply;
  };
  const hookRoots = [];
  const bindingRoots = [];
  /** @param {Record<string, unknown>} [options] */
  const start = (options = {}) => job.start(5, { coordinatorRoot: home, repository, platform: 'linux', parent: 't1', hc,
    git: gitFor(settingsText({ runtimes: ['claude', 'codex'] }), [], { root: enrolled, branches, origin: `https://github.com/${repository}.git` }),
    checkCodexHooks: async ({ root }) => {
      hookRoots.push(root);
      return { status: 'ready', ...CODEX_PREFLIGHT_FIXTURE, executable: codexExecutable, verifyExecutable: () => {} };
    },
    readCodexBinding: ({ root, address }) => {
      bindingRoots.push(root);
      return root === home ? receipts.get(address) ?? null : null;
    },
    proveCodexProcess: codexProcessProof().prove,
    ...options });
  return { home, enrolled, homeMain, marks, store: join(homeCommonDir, STORE), job, project, receipts, start, hookRoots, bindingRoots };
}

// new behaviour: the launch carries the preflight's Codex home before the executable, a recorded launch under another account is
// refused, and a launch recorded before the word existed is still recognized.
test("307 launches a Codex job under the preflight's Codex home and still recognizes an older launch", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const home = `CODEX_HOME=${CODEX_PREFLIGHT_FIXTURE.codexHome}`;

  const fresh = codexJobFixture(false, undefined, pinnedProject(t));
  fresh.launch('t14g', 't90', RUN_AT);
  assert.equal(await fresh.start(), 0, fresh.job.lines.join('\n'));
  const launched = nativeArgv(fresh.job.runs()[0]);
  assert.equal(launched[launched.indexOf(codexExecutable) - 1], home, launched.join(' '));

  const live = { live: true, pages: [leanBoardPage([issue(5, { status: 'In progress' })])] };
  const another = enrolledCodexJob(t, live);
  const recorded = another.job.details.t11.argv.map((word) => (word.startsWith('CODEX_HOME=') ? 'CODEX_HOME=/accounts/a' : word));
  another.job.details.t11.argv = recorded;
  another.job.details.t11.foreground.argv = recorded;
  const refused = await another.start({ checkCodexHooks: async () => ({ status: 'ready', ...CODEX_PREFLIGHT_FIXTURE, codexHome: '/accounts/b',
    executable: codexExecutable, verifyExecutable: () => {} }) });
  assert.equal(refused, 1, another.job.lines.join('\n'));
  assert.match(another.job.lines.join('\n'), /ran under Codex home \/accounts\/a, not the selected \/accounts\/b/);
  assert.deepEqual(another.job.calls.filter(([verb]) => !['ls', 'get'].includes(verb)), [], 'nothing is labelled, sent, killed, removed or run');

  const older = enrolledCodexJob(t);
  older.job.details.t11.argv = older.job.details.t11.argv.filter((word) => !word.startsWith('CODEX_HOME='));
  const resumed = await older.start();
  assert.equal(resumed, 0, older.job.lines.join('\n'));
  assert.equal(older.job.runs().length, 1, 'the older launch is recognized and resumed');
  assert.ok(nativeArgv(older.job.runs()[0]).includes(home), 'the replacement launch carries the preflight\'s Codex home');
});

// new behaviour: a stopped Home Codex job is continued only on its proven native Codex process, looked up under the
// selected Codex home when its launch predates the CODEX_HOME word, and a requested runtime still meets its recorded one.
// Oracle: the injected process proof, which passes or throws, and the recorded Codex launch.
test('307 continues a stopped Home Codex job only on its proven process', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const thread = '9cfca99b-cf2b-447c-a7c8-bfca98b32db7';
  const selected = { address: 't11', thread, codexHome: CODEX_PREFLIGHT_FIXTURE.codexHome };
  const sent = (job) => job.calls.filter(([verb]) => verb === 'send');
  for (const { label, older = false, runtime = 'codex', passes = Infinity, check } of [
    { label: 'a proven process', check: ({ code, job, said, proof }) => {
      assert.equal(code, 0, said);
      assert.ok(job.lines.includes("Card 5's stopped job t11 was told to carry on."), said);
      assert.equal(job.details.t11.labels['fabraik.stopped'], '', said);
      assert.ok(proof.calls.length > 0, said);
      for (const call of proof.calls) assert.deepEqual(call, selected, JSON.stringify(proof.calls));
    } },
    { label: 'a launch recorded before the CODEX_HOME word', older: true, check: ({ code, said, proof }) => {
      assert.equal(code, 0, said);
      assert.ok(proof.calls.length > 0, said);
      for (const call of proof.calls) assert.deepEqual(call, selected, JSON.stringify(proof.calls));
    } },
    { label: 'an unproven process', passes: 0, check: ({ code, job, said }) => {
      assert.equal(code, 1, said);
      assert.ok(said.includes('was not continued') && said.includes('lacks its proven native Codex process'), said);
      assert.equal(job.details.t11.labels['fabraik.stopped'], 'overload', said);
      assert.deepEqual(sent(job), [], said);
    } },
    { label: 'a requested Claude Code runtime', runtime: 'claude', check: ({ code, job, said }) => {
      assert.equal(code, 1, said);
      assert.match(said, /recorded (?:job )?runtime (?:is )?codex\b/i);
      assert.deepEqual(sent(job), [], said);
    } },
  ]) await t.test(label, async (row) => {
    const { job, start } = enrolledCodexJob(row, { live: true, pages: [leanBoardPage([issue(5, { status: 'In progress' })])] });
    if (older) job.details.t11.argv = job.details.t11.argv.filter((word) => !word.startsWith('CODEX_HOME='));
    const proof = codexProcessProof(passes);
    const code = await start({ runtimeOverride: runtime, proveCodexProcess: proof.prove });
    check({ code, job, said: `${label}: ${job.lines.join('\n')}`, proof });
  });
});

// A stopped Codex job t10 on the plain root, bound and launched as codexJobFixture records it, which Herdr shows live with its
// stop label and no foreground.
const plainStoppedCodexJob = () => {
  const stopped = codexJobFixture(true);
  const record = stopped.job.details.t10;
  Object.assign(record, { state: 'live', status: { app: 'codex', state: 'done' } });
  delete record.foreground;
  record.labels['fabraik.stopped'] = 'overload';
  Object.assign(stopped.job.terminals.find(({ address }) => address === 't10') ?? {}, { state: 'live' });
  return stopped;
};

// new behaviour
test('307 refuses to continue a stopped Codex job whose proven process changes before its stop label is cleared', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const changed = 'the Codex job process, launch file or thread writer lock changed';
  for (const { label, address, setup } of [
    { label: 'a Home', address: 't11', setup: (row) => {
      const { job, start } = enrolledCodexJob(row, { live: true, pages: [leanBoardPage([issue(5, { status: 'In progress' })])] });
      // The process changes at the Home placement read, the last Herdr read before the stop label is cleared: the re-verifier
      // passes before that read and throws after it.
      const placed = [];
      const atPlacement = () => {
        const before = job.app.length;
        return () => {
          const read = job.app.slice(before).some(([verb]) => verb === 'ls');
          placed.push(read);
          if (read) throw new Error(changed);
        };
      };
      return { job, start: () => start({ runtimeOverride: 'codex', proveCodexProcess: atPlacement }),
        ranAfter: () => assert.deepEqual(placed, [true], 'the re-verifier ran after the Home placement read') };
    } },
  ]) await t.test(label, async (row) => {
    const { job, start, ranAfter } = setup(row);
    const code = await start();
    const said = `${label}: ${job.lines.join('\n')}`;
    assert.equal(code, 1, said);
    ranAfter();
    assert.ok(said.includes(`Card 5's stopped job ${address} was not continued: `) && said.includes(changed), said);
    assert.equal(job.details[address].labels['fabraik.stopped'], 'overload', said);
    assert.deepEqual(job.calls.filter(([verb]) => verb === 'send' || verb === 'label'), [], said);
  });
});

// new behaviour: a stopped Codex job that Herdr shows with no foreground, whether a Home's, a plain root's or a holder its
// card's job records do not show, is refused in place before any hook check, proof, label or send, naming how to stop it.
// The refusal promises no resume: a live check showed that hc kill closes a Home job's tab, so start cannot resume it. Oracle: the refusal line and the untouched terminal.
test('307 refuses to continue in place a stopped Codex job that Herdr shows with no foreground', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  /** @param {{ card?: string, finishedClaude?: boolean }} [options] */
  const holder = ({ card, finishedClaude = false } = {}) => () => {
    const job = jobFixture({ spaces: [space('spproject1', 'fabraik', [['tb1', '1']], null, ROOT)],
      pages: [leanBoardPage([issue(11, { status: 'In progress' })])], branches: [11], worktrees: [11] });
    if (finishedClaude) {
      job.addJob('t10', 11, 'claude', 'done');
      Object.assign(job.terminals[0], { state: 'finished' });
      Object.assign(job.details.t10, { state: 'finished' });
      delete job.details.t10.foreground;
    }
    job.addJob('t11', 11, 'codex', 'done');
    Object.assign(job.terminals.at(-1) ?? {}, { agent: 'codex', cwd: worktreeOf(11) });
    const record = job.details.t11;
    Object.assign(record, { cwd: worktreeOf(11), argv: ['/usr/bin/env', 'bash'], parent: 't0', created_ms: 1795090122659,
      status: { app: 'codex', state: 'done' },
      labels: { 'fabraik.role': 'job', 'fabraik.runtime': 'codex', 'fabraik.stopped': 'overload', ...(card ? { 'fabraik.card': card } : {}) } });
    delete record.foreground;
    const binding = { version: 1, root: ROOT, repositoryId: 'R_1', card: 11, runStart: RUN_AT, terminalAddress: 't11',
      terminalCreatedMs: record.created_ms, parentAddress: 't0', threadId: KEPT_SESSION };
    return { job, card: 11, address: 't11', start: (options) => job.start(11, { readCodexBinding: () => binding, ...options }) };
  };
  for (const { label, setup } of [
    { label: 'a Home job', setup: (row) => {
      const { job, start } = enrolledCodexJob(row, { live: true, pages: [leanBoardPage([issue(5, { status: 'In progress' })])] });
      delete job.details.t11.foreground;
      return { job, card: 5, address: 't11', start: (options) => start({ runtimeOverride: 'codex', ...options }) };
    } },
    { label: 'a plain root job', setup: () => ({ ...plainStoppedCodexJob(), card: 5, address: 't10' }) },
    { label: 'a holder with no card label', setup: holder() },
    { label: 'a holder with a non-canonical card label', setup: holder({ card: '05' }) },
    { label: 'a holder beside a finished Claude record', setup: holder({ finishedClaude: true }) },
  ]) await t.test(label, async (row) => {
    const { job, card, address, start } = setup(row);
    const hooks = [];
    const proof = codexProcessProof();
    const code = await start({
      checkCodexHooks: async ({ root }) => {
        hooks.push(root);
        return { status: 'ready', ...CODEX_PREFLIGHT_FIXTURE, executable: codexExecutable, verifyExecutable: () => {} };
      },
      proveCodexProcess: proof.prove,
    });
    const said = `${label}: ${job.lines.join('\n')}`;
    assert.equal(code, 1, said);
    const line = `Card ${card}'s stopped Codex job ${address} was not continued in place: Herdr does not show its process; nothing was sent. hc kill ${address} stops it.`;
    assert.ok(job.lines.includes(line), said);
    assert.ok(!job.lines.some((text) => text.includes('resume')), said);
    assert.equal(job.details[address].labels['fabraik.stopped'], 'overload', said);
    assert.deepEqual(job.calls.filter(([verb]) => ['label', 'send', 'kill', 'rm', 'run'].includes(verb)), [], said);
    assert.deepEqual(hooks, [], 'the hooks preflight is not called');
    assert.deepEqual(proof.calls, [], 'the process proof is not called');
  });
});

// new behaviour: a process proof that returns no re-verifier proves nothing, for a stopped job's continuation and for a
// replacement's recovery. Oracle: the `lacks its proven native Codex process` cause.
test('307 refuses a Codex process proof that returns no re-verifier', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const cause = 'the proof returned no re-verifier';
  const prove = () => undefined;

  await t.test('a stopped job continuation', async (row) => {
    const { job, start } = enrolledCodexJob(row, { live: true, pages: [leanBoardPage([issue(5, { status: 'In progress' })])] });
    const code = await start({ runtimeOverride: 'codex', proveCodexProcess: prove });
    const said = job.lines.join('\n');
    assert.equal(code, 1, said);
    assert.ok(said.includes("Card 5's stopped job t11 was not continued: ") && said.includes(cause), said);
    assert.equal(job.details.t11.labels['fabraik.stopped'], 'overload', said);
    assert.deepEqual(job.calls.filter(([verb]) => verb === 'send' || verb === 'label'), [], said);
  });

  await t.test('a replacement recovery', async (row) => {
    const recorded = { model: 'gpt-6.1-terra', effort: 'high' };
    const resumed = codexJobFixture(true, undefined, pinnedProject(row));
    Object.assign(resumed.job.details.t10.labels, { 'fabraik.model': recorded.model, 'fabraik.effort': recorded.effort });
    resumed.job.details.t10.argv = nativeArgv(codexJobRunArgs('t90', KEPT_RUN, undefined, 'codex', recorded));
    resumed.launch('t14h', 't90', KEPT_RUN, undefined, { 'fabraik.model': recorded.model, 'fabraik.effort': recorded.effort });
    const code = await resumed.start({ proveCodexProcess: prove });
    const said = resumed.job.lines.join('\n');
    assert.equal(code, 1, said);
    assert.ok(!resumed.job.calls.some(([kind, address]) => kind === 'rm' && address === 't10'), 'the predecessor is kept');
    assert.ok(said.includes(cause), said);
  });
});

// new behaviour: a retained enrolled Codex job resumes from the Home, whose trusted hooks it loads, on its bound thread and Home
// pin, whether Herdr kept its launch or restored its terminal as a shell.
test('coordinator home: an enrolled Codex job resumes its exact thread on its Home pin after a finished run and a restored shell', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  for (const { label, argv } of [
    { label: 'a finished run', argv: undefined },
    { label: 'a restored shell', argv: ['/bin/bash'] },
  ]) {
    const { home, homeMain, marks, job, start, hookRoots, bindingRoots } = enrolledCodexJob(t, { argv });
    const status = await start();
    const said = `${label}: ${job.lines.join('\n')}`;
    assert.equal(status, 0, said);
    assert.ok(hookRoots.length > 0 && hookRoots.every((root) => root === home), `${label}: hooks checked at ${hookRoots.join(', ')}`);
    assert.ok(bindingRoots.length > 0 && bindingRoots.every((root) => root === home), `${label}: bindings read at ${bindingRoots.join(', ')}`);
    const [run, ...more] = job.runs();
    assert.deepEqual(more, [], said);
    assert.equal(runFlag(run, '--cwd'), home, `${label}: ${run.join(' ')}`);
    const launched = run.slice(run.indexOf('--json') + 2);
    assert.deepEqual(launched.slice(0, launched.indexOf(codexExecutable)), marks, `${label}: ${run.join(' ')}`);
    const resumeAt = launched.indexOf('resume');
    assert.deepEqual(launched.slice(resumeAt, resumeAt + 2), ['resume', '9cfca99b-cf2b-447c-a7c8-bfca98b32db7'], `${label}: ${run.join(' ')}`);
    const labels = runLabels(run);
    for (const expected of ['herdr.space=spenrolled', 'herdr.tab=tbprojjob5', 'fabraik.runtime=codex', `fabraik.runstart=${KEPT_RUN}`,
      'fabraik.repository=R_enrolled', `fabraik.workflow=${homeMain}`]) {
      assert.ok(labels.includes(expected), `${label}: ${expected} in ${labels.join(' ')}`);
    }
    assert.ok(run.at(-1).includes('Your session was resumed after a restart. If you were waiting on the owner, first re-run node scripts/board.mjs '
      + `--project enrolled --waits 5 --worktree ${join(home, 'worktrees', 'enrolled', 'job-5')} --herdr; if it still names show-me-first, `
      + 'ask again through your question menu with the answer I removed the marker. '
      + 'If it names settings or check, follow the merge route in .agents/skills/resume/references/herdr-job.md, whose verdict for your delivery phase decides whether to ask that question again. '
      + 'Otherwise carry on with card #5.'), `${label}: ${run.at(-1)}`);
    assert.ok(job.lines.includes("Card 5's Codex job resumed its bound thread 9cfca99b-cf2b-447c-a7c8-bfca98b32db7 at t20."), said);
    assert.ok(job.calls.some(([kind, address]) => kind === 'rm' && address === 't11'), `${label}: the predecessor is removed`);
  }
});

// new behaviour: a Home's Codex job keeps the Home commit it started on once the Home's reviewed main moves on, whether a
// replacement resumes it or it continues in place, where that commit declares its Codex hook dispatch; only then is it told to
// run the pinned delivery scripts. Oracle: the first commit in the run's label and launch mark, and the cleared and sent
// terminal. Recurring cost: two enrolled Homes in process, no network.
test('ANTI-REGRESSION: 25 a Home Codex job resumes and continues on its recorded version after the Home advances', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const advance = ({ home }) => {
    pinGit(home, 'commit', '--allow-empty', '-m', 'second');
    pinGit(home, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  };
  const resumed = enrolledCodexJob(t, { marker: CODEX_CAPABILITIES });
  advance(resumed);
  const resumedCode = await resumed.start();
  const runs = resumed.job.runs();
  const continued = enrolledCodexJob(t, { marker: CODEX_CAPABILITIES, live: true, pages: [leanBoardPage([issue(5, { status: 'In progress' })])] });
  advance(continued);
  const continuedCode = await continued.start({ runtimeOverride: 'codex' });
  assert.deepStrictEqual({
    resumed: { code: resumedCode, labels: runs.flatMap((run) => runLabels(run).filter((label) => label.startsWith('fabraik.workflow='))),
      marks: runs.flatMap((run) => run.filter((word) => word.startsWith('FABRAIK_WORKFLOW_ROOT='))),
      guided: runs.map((run) => run.at(-1).endsWith(` ${CODEX_PINNED_GUIDANCE}`)),
      removed: resumed.job.calls.filter(([verb]) => verb === 'rm') },
    continued: { code: continuedCode, acts: changingCalls(continued.job) },
  }, {
    resumed: { code: 0, labels: [`fabraik.workflow=${resumed.homeMain}`], marks: [`FABRAIK_WORKFLOW_ROOT=${join(resumed.store, resumed.homeMain)}`],
      guided: [true], removed: [['rm', 't11']] },
    continued: { code: 0, acts: [['label', 't11', 'fabraik.stopped=', 'fabraik.continued=1795089600000'], ['send', 't11', 'Carry on with card #5.']] },
  }, `resumed: ${resumed.job.lines.join('\n')}\ncontinued: ${continued.job.lines.join('\n')}`);
});

// new behaviour: an enrolled Codex job resumes or continues only on its own Home pin, tab, project and repository. Any other
// refuses, naming its cause and the `hc rm` recovery, before it opens a tab, labels, sends, kills or runs, writes the tracker,
// or writes the Home's workflow store.
test('coordinator home: an enrolled Codex resume or continue refuses a moved Home, a foreign pin mark, a restored label naming another valid Home commit, a moved tab, another project or repository before any tab, label, send, kill, tracker or store change', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // A second reviewed commit of the Home, checked out as its main.
  const advance = (home) => {
    pinGit(home, 'commit', '--allow-empty', '-m', 'second');
    pinGit(home, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    return pinGit(home, 'rev-parse', 'HEAD');
  };
  const retarget = (argv, name, value) => argv.map((word) => (word.startsWith(`${name}=`) ? `${name}=${value}` : word));
  const liveOptions = { live: true, pages: [leanBoardPage([issue(5, { status: 'In progress' })])] };
  const foreignMark = ({ home, homeMain, job }) => {
    const mark = join(home, 'elsewhere', STORE, homeMain);
    job.details.t11.argv = retarget(job.details.t11.argv, 'FABRAIK_WORKFLOW_ROOT', mark);
    return { causes: [mark] };
  };
  // A parentless commit that does not contain the pin, made the Home's reviewed origin/main.
  const offReviewedMain = ({ home, homeMain }) => {
    pinGit(home, 'update-ref', 'refs/remotes/origin/main',
      pinGit(home, 'commit-tree', '-m', 'unrelated', pinGit(home, 'hash-object', '-t', 'tree', '/dev/null')));
    return { causes: [homeMain, 'is not on the reviewed origin/main'] };
  };
  /** @type {{ label: string, options?: Parameters<typeof enrolledCodexJob>[1], change?: (fixture: ReturnType<typeof enrolledCodexJob>) => { causes: string[], absent?: string } | undefined, causes?: string[] }[]} */
  const rows = [
    { label: 'a moved Home', change: ({ home, homeMain }) => {
      advance(home);
      return { causes: [home, homeMain] };
    } },
    { label: 'a foreign pin mark', change: foreignMark },
    { label: 'a restored label naming another valid Home commit', options: { argv: ['/bin/bash'] }, change: ({ home, homeMain, job, store }) => {
      const second = advance(home);
      job.details.t11.labels['fabraik.workflow'] = second;
      return { causes: [second, homeMain], absent: join(store, second) };
    } },
    { label: 'a stopped live job whose tab moved', options: { live: true, tab: 'tbmoved', pages: [leanBoardPage([issue(5, { status: 'In progress' })])] },
      causes: ['tbprojjob5'] },
    { label: 'a finished job whose tab moved', options: { tab: 'tbmoved' }, causes: ['tbprojjob5'] },
    { label: 'a finished job labelled for another tab whose tab Herdr removed', options: { jobTab: null, tab: null },
      change: ({ job }) => {
        job.details.t11.labels['herdr.tab'] = 'tbelse';
      }, causes: ['tbprojjob5'] },
    { label: 'a finished job whose tab Herdr removed beside an unreadable tab', options: { jobTab: null, tab: null, unreadableTab: true },
      causes: ['spenrolled'] },
    { label: 'a finished job another tab lists whose tab Herdr removed', options: { jobTab: null, tab: 'tbmoved' }, causes: ['tbprojjob5'] },
    { label: 'a finished job whose bound tab is listed without it', options: { tab: null }, causes: ['tbprojjob5'] },
    { label: 'a stopped live job whose tab Herdr removed', options: { ...liveOptions, jobTab: null, tab: null }, causes: ['tbprojjob5'] },
    { label: 'a stopped live job whose launch carries a foreign pin mark', options: liveOptions, change: foreignMark },
    { label: 'a finished job whose pin is not on the reviewed origin/main', change: offReviewedMain },
    { label: 'a stopped live job whose pin is not on the reviewed origin/main', options: liveOptions, change: offReviewedMain },
    { label: 'another project', change: ({ enrolled, receipts }) => {
      pinGit(dirname(enrolled), 'clone', '--quiet', enrolled, 'other');
      const other = join(dirname(enrolled), 'other');
      const bound = receipts.get('t11');
      assert.ok(bound);
      bound.projectRoot = other;
      return { causes: [other, enrolled] };
    } },
    { label: 'another repository', change: ({ job, receipts }) => {
      const bound = receipts.get('t11');
      assert.ok(bound);
      bound.repositoryId = 'R_other';
      job.details.t11.labels['fabraik.repository'] = 'R_other';
      job.details.t11.argv = retarget(job.details.t11.argv, 'PRE_APPROVED_RUN_REPO', 'R_other');
      return { causes: ['R_other', 'R_enrolled'] };
    } },
    { label: 'a restored shell whose native repository label alone names another repository', options: { argv: ['/bin/bash'] }, change: ({ job }) => {
      job.details.t11.labels['fabraik.repository'] = 'R_other';
      return { causes: ['R_other', 'R_enrolled'] };
    } },
  ];
  for (const { label, options, change, causes: fixed = [] } of rows) await t.test(label, async (row) => {
    const fixture = enrolledCodexJob(row, options);
    const { job, start, store } = fixture;
    const { causes = fixed, absent } = change?.(fixture) ?? {};
    const listing = () => (existsSync(store) ? readdirSync(store).sort() : []);
    const before = listing();
    if (absent) assert.ok(!existsSync(absent), `${label}: ${absent} starts absent`);
    const status = await start();
    const said = `${label}: ${job.lines.join('\n')}`;
    assert.equal(status, 1, said);
    const refusal = job.lines.at(-1) ?? '';
    for (const expected of [...causes, 'hc rm t11 lets start begin card 5 afresh.']) assert.ok(refusal.includes(expected), `${label}: ${expected} in ${refusal}`);
    assert.deepEqual(job.calls.filter(([verb]) => !['ls', 'get'].includes(verb)), [], `${label}: no tab, label, send, kill, rm or run`);
    assert.deepEqual(job.app.filter(([verb]) => verb !== 'ls'), [], `${label}: no Herdr change`);
    // The origin lookup is a read, which trackerWrites would count as a write.
    assert.deepEqual(trackerWrites(job).filter(([tool, verb]) => !(['issue', 'repo'].includes(tool) && verb === 'view')), [], `${label}: no tracker write`);
    assert.deepEqual(listing(), before, `${label}: the workflow store is unchanged`);
    if (absent) assert.ok(!existsSync(absent), `${label}: ${absent} stays absent`);
    if (options?.live) assert.equal(job.details.t11.labels['fabraik.stopped'], 'overload', `${label}: the stop marker stays`);
  });
});

// new behaviour: a finished Home Codex job whose tab Herdr removed with it, labelled for that tab and with every tab of its space
// listing its terminals, resumes its exact thread in a job tab the start opens. Oracle: card #89's criteria and the live run, where
// Herdr listed no tab and no terminal for the finished job; the replacement's run labels and argv, and the tab Herdr is asked to open.
test('89 resumes a finished Home Codex job whose tab Herdr removed, in the job tab the start opens', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { job, start } = enrolledCodexJob(t, { jobTab: null, tab: null });
  const status = await start();
  const said = job.lines.join('\n');
  assert.equal(status, 0, said);
  const opened = job.app.filter((args) => args[1] === 'tab.new');
  assert.equal(opened.length, 1, said);
  assert.ok(opened[0].join(' ').includes('--mod help'), opened[0].join(' '));
  const [run, ...more] = job.runs();
  assert.deepEqual(more, [], said);
  assert.ok(runLabels(run).includes('herdr.tab=tb-job-5'), runLabels(run).join(' '));
  const launched = run.slice(run.indexOf('--json') + 2);
  const resumeAt = launched.indexOf('resume');
  assert.deepEqual(launched.slice(resumeAt, resumeAt + 2), ['resume', '9cfca99b-cf2b-447c-a7c8-bfca98b32db7'], run.join(' '));
  assert.ok(job.lines.includes("Card 5's Codex job resumed its bound thread 9cfca99b-cf2b-447c-a7c8-bfca98b32db7 at t20."), said);
  assert.ok(job.calls.some(([kind, address]) => kind === 'rm' && address === 't11'), `the predecessor is removed\n${said}`);
});

// existing behaviour: start waits for a resumed Codex replacement's binding, so one its model records 6 seconds in, as live run 3's did, is confirmed and the predecessor removed. Oracle: the owner-approved 2-minute wait on card 89 and live run 3's timing; the production observer with a fake clock.
test('ANTI-REGRESSION: 89 a Home Codex resume confirms a replacement whose binding bind-job records 6 seconds in', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { home, job, receipts, start } = enrolledCodexJob(t, { jobTab: null, tab: null });
  const state = realpathSync(mkdtempSync(join(tmpdir(), 'coordinator-resume-')));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  const delivery = join(state, 'fabraik-lead', 'codex-delivery');
  mkdirSync(delivery, { recursive: true, mode: 0o700 });
  chmodSync(join(state, 'fabraik-lead'), 0o700);
  chmodSync(delivery, 0o700);
  const env = { XDG_STATE_HOME: state };
  const record = (address) => writeFileSync(join(delivery, `bind-${createHash('sha256').update(`${home}\0${address}`).digest('hex')}.json`),
    JSON.stringify(receipts.get(address)), { mode: 0o600 });
  record('t11');
  let at = 0;
  /** @type {number | null} */
  let waitedFrom = null;
  const status = await start({ readCodexBinding: (options) => {
    if (options.address === 't20' && options.wait && waitedFrom === null) waitedFrom = at;
    return observeCodexBinding({ ...options, env, now: () => at, delay: async (ms) => {
      at += ms;
      if (waitedFrom !== null && at - waitedFrom >= 6_000 && !existsSync(join(delivery, `bind-${createHash('sha256').update(`${home}\0t20`).digest('hex')}.json`))) record('t20');
    } });
  } });
  const said = job.lines.join('\n');
  assert.equal(status, 0, said);
  const [run, ...more] = job.runs();
  assert.deepEqual(more, [], said);
  const launched = run.slice(run.indexOf('--json') + 2);
  const resumeAt = launched.indexOf('resume');
  assert.deepEqual(launched.slice(resumeAt, resumeAt + 2), ['resume', '9cfca99b-cf2b-447c-a7c8-bfca98b32db7'], run.join(' '));
  assert.ok(job.lines.includes("Card 5's Codex job resumed its bound thread 9cfca99b-cf2b-447c-a7c8-bfca98b32db7 at t20."), said);
  assert.ok(job.calls.some(([kind, address]) => kind === 'rm' && address === 't11'), `the predecessor is removed\n${said}`);
  assert.ok(waitedFrom !== null && at - waitedFrom >= 6_000, `the confirmation waited, to ${at - (waitedFrom ?? 0)} ms`);
});

// new behaviour: the start chooses the resumed job's tab from the placement read, so a bound job tab the first roster read listed and Herdr then removed is not reused; a fresh job tab opens. Oracle: card #89's live run, where Herdr removed the finished job's tab, and the placement read, which lists no tbprojjob5.
test('ANTI-REGRESSION: 89 a Home Codex resume whose bound tab Herdr removes between roster reads opens its job tab from the placement read', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { job, project, start } = enrolledCodexJob(t, { tab: null });
  const status = await start({ checkCodexHooks: async () => {
    project.tabs.splice(0, project.tabs.length, ...project.tabs.filter(({ id }) => id !== 'tbprojjob5'));
    return { status: 'ready', ...CODEX_PREFLIGHT_FIXTURE, executable: codexExecutable, verifyExecutable: () => {} };
  } });
  const said = job.lines.join('\n');
  assert.equal(status, 0, said);
  const opened = job.app.filter((args) => args[1] === 'tab.new');
  assert.equal(opened.length, 1, said);
  assert.ok(opened[0].join(' ').includes('--mod help'), opened[0].join(' '));
  const [run, ...more] = job.runs();
  assert.deepEqual(more, [], said);
  assert.ok(runLabels(run).includes('herdr.tab=tb-job-5'), runLabels(run).join(' '));
  const launched = run.slice(run.indexOf('--json') + 2);
  const resumeAt = launched.indexOf('resume');
  assert.deepEqual(launched.slice(resumeAt, resumeAt + 2), ['resume', '9cfca99b-cf2b-447c-a7c8-bfca98b32db7'], run.join(' '));
  assert.ok(job.lines.includes("Card 5's Codex job resumed its bound thread 9cfca99b-cf2b-447c-a7c8-bfca98b32db7 at t20."), said);
  assert.ok(job.calls.some(([kind, address]) => kind === 'rm' && address === 't11'), `the predecessor is removed\n${said}`);
});

// existing behaviour: a finished Home Codex job the placement read lists once in its bound tab is placed by that read alone, as at the job base; the herdr.tab label is read only where the bound tab is gone. Oracle: the job base, which resumed this record, and the fifty-fourth guard loosening, which keeps the exact placement rule where the bound tab is listed.
test('ANTI-REGRESSION: 89 a finished Home Codex job still listed once in its bound tab resumes there whatever its tab label names', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { job, start } = enrolledCodexJob(t);
  job.details.t11.labels['herdr.tab'] = 'tbelse';
  const status = await start();
  const said = job.lines.join('\n');
  assert.equal(status, 0, said);
  const [run, ...more] = job.runs();
  assert.deepEqual(more, [], said);
  assert.ok(runLabels(run).includes('herdr.tab=tbprojjob5'), runLabels(run).join(' '));
  assert.ok(!job.app.some((args) => args[1] === 'tab.new'), said);
  const launched = run.slice(run.indexOf('--json') + 2);
  const resumeAt = launched.indexOf('resume');
  assert.deepEqual(launched.slice(resumeAt, resumeAt + 2), ['resume', '9cfca99b-cf2b-447c-a7c8-bfca98b32db7'], run.join(' '));
  assert.ok(job.lines.includes("Card 5's Codex job resumed its bound thread 9cfca99b-cf2b-447c-a7c8-bfca98b32db7 at t20."), said);
  assert.ok(job.calls.some(([kind, address]) => kind === 'rm' && address === 't11'), `the predecessor is removed\n${said}`);
});

// new behaviour: the replacement of a Home Codex job whose start opened its tab is confirmed only on that tab, so a replacement
// bound to any other tab is refused and the predecessor is kept. Oracle: the tab the start opened, tb-job-5, and the binding
// recorded for t20 naming tbelse.
test('ANTI-REGRESSION: 89 a Home Codex replacement in a tab its start opened is confirmed only on that tab', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { home, job, receipts, start } = enrolledCodexJob(t, { jobTab: null, tab: null });
  const status = await start({ readCodexBinding: ({ root, address }) => {
    const bound = root === home ? receipts.get(address) ?? null : null;
    return address === 't20' && bound ? { ...bound, tabId: 'tbelse' } : bound;
  } });
  const said = job.lines.join('\n');
  assert.equal(status, 1, said);
  assert.equal(job.runs().length, 1, said);
  assert.ok(job.lines.some((line) => line.includes('the Codex binding at t20 does not preserve the original repository, run, thread, project, space, tab and workflow version')
    && line.includes('the previous record t11 was kept')), said);
  assert.ok(!job.calls.some(([kind, address]) => kind === 'rm' && address === 't11'), 'the predecessor is kept');

  // A second Coordinator tab terminal with no foreground, listed only once the replacement's binding is first asked for.
  const late = enrolledCodexJob(t, { jobTab: null, tab: null });
  const lateStatus = await late.start({ readCodexBinding: ({ root, address }) => {
    if (address === 't20' && !late.job.details.t2) {
      late.job.coordinatorAddresses = ['t1', 't2'];
      const { foreground: _foreground, ...record } = late.job.details.t1;
      late.job.details.t2 = { ...record, address: 't2' };
    }
    return root === late.home ? late.receipts.get(address) ?? null : null;
  } });
  const lateSaid = late.job.lines.join('\n');
  assert.equal(lateStatus, 1, lateSaid);
  assert.equal(late.job.runs().length, 1, lateSaid);
  assert.match(lateSaid, /^Card 5's Codex replacement t20 could not be confirmed: .*\bt2\b.*; the previous record t11 was kept\.$/m);
  assert.ok(!late.job.calls.some(([kind, address]) => kind === 'rm' && address === 't11'), 'the predecessor is kept');
});

// existing behaviour: a home's enrolled Codex resume or continue is held unless the Home's hooks report ready with a verifiable Codex
// executable. Oracle: the Home's hooks status, here untrusted; the hold names the launch hold and nothing is changed.
test("89 an enrolled Codex resume or continue is held when the Home's Codex hooks are not ready, before any change", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const liveOptions = { live: true, pages: [leanBoardPage([issue(5, { status: 'In progress' })])] };
  for (const { label, options } of [
    { label: 'a finished job', options: undefined },
    { label: 'a stopped live job', options: liveOptions },
  ]) await t.test(label, async (row) => {
    const { job, start, store } = enrolledCodexJob(row, options);
    const listing = () => (existsSync(store) ? readdirSync(store).sort() : []);
    const before = listing();
    const status = await start({ checkCodexHooks: async () => ({ status: 'untrusted', ...CODEX_PREFLIGHT_FIXTURE, executable: codexExecutable, verifyExecutable: () => {} }) });
    const said = `${label}: ${job.lines.join('\n')}`;
    assert.equal(status, 1, said);
    assert.ok(job.lines.some((line) => line.includes('Codex child launch is held pending job binding and guard activation')), said);
    assert.deepEqual(job.calls.filter(([verb]) => !['ls', 'get'].includes(verb)), [], `${label}: no tab, label, send, kill, rm or run`);
    assert.deepEqual(job.app.filter(([verb]) => verb !== 'ls'), [], `${label}: no Herdr change`);
    assert.deepEqual(trackerWrites(job).filter(([tool, verb]) => !(['issue', 'repo'].includes(tool) && verb === 'view')), [], `${label}: no tracker write`);
    assert.deepEqual(listing(), before, `${label}: the workflow store is unchanged`);
    if (options?.live) assert.equal(job.details.t11.labels['fabraik.stopped'], 'overload', `${label}: the stop marker stays`);
  });
});

// new behaviour: a Home start reads its enrolled project's board and repository, never the Home's own, so the recovery of an
// enrolled Codex job rereads the same sources its first read judged. Oracle: the enrolled project's board and repository the
// Home list names. Here only the enrolled board holds card 5, and only the Home's own repository holds a draft from job/5.
test("89 recovers an enrolled Codex resume against its own project's board and repository", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const repository = `${ENROLLED_OWNER}/enrolled`;
  const board = { owner: ENROLLED_OWNER, ownerType: BOARD_OWNER_TYPE, project: 7, repository: 'enrolled' };
  const enrolledPage = leanBoardPage([leanNode({ id: 'PVTI_5', title: 'Card 5', status: 'In progress',
    content: { __typename: 'Issue', number: 5, repository: { nameWithOwner: repository } } })]);
  Object.assign(enrolledPage.data[BOARD_OWNER_TYPE], { login: ENROLLED_OWNER });
  enrolledPage.data[BOARD_OWNER_TYPE].projectV2.number = 7;
  const { home, job, start } = enrolledCodexJob(t, { pages: [leanBoardPage([issue(6)])] });
  /** @type {string[][]} */
  const pullLists = [];
  const rawGh = (args) => {
    if (args[0] === 'pr' && args[1] === 'list') {
      pullLists.push(args);
      const named = args.includes('--repo') ? args[args.indexOf('--repo') + 1] : undefined;
      return JSON.stringify(named === `github.com/${repository}` ? [] : [{ number: 77, headRefName: 'job/5' }]);
    }
    const query = args.find((arg) => arg.startsWith('query=')) ?? '';
    if (boardRequestKind(args) === 'board' && query.includes(`login:"${ENROLLED_OWNER}"`) && query.includes('projectV2(number:7)')) {
      return JSON.stringify(enrolledPage);
    }
    return job.tracker.options.rawGh(args);
  };
  const status = await start({ rawGh, readBoard: () => board });
  const said = job.lines.join('\n');
  assert.equal(status, 0, said);
  assert.equal(runFlag(job.runs()[0] ?? [], '--cwd'), home, said);
  assert.ok(job.lines.includes("Card 5's Codex job resumed its bound thread 9cfca99b-cf2b-447c-a7c8-bfca98b32db7 at t20."), said);
  assert.ok(job.calls.some(([kind, address]) => kind === 'rm' && address === 't11'), `the predecessor is removed\n${said}`);
  assert.ok(pullLists.length > 0, said);
  assert.deepEqual(pullLists.filter((args) => !args.includes('--repo') || args[args.indexOf('--repo') + 1] !== `github.com/${repository}`), [],
    'every pull request list names the enrolled repository');
});

// new behaviour: a pre-branch enrolled Codex start rechecks its job sources in its own project's repository, never the Home's.
// Oracle: the enrolled repository the Home list names. Card 5 is Ready and unassigned with no job branch, and only the
// Home's own repository holds a draft from job/5.
test("89 checks an enrolled Codex pre-branch start against its own project's repository", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const repository = `${ENROLLED_OWNER}/enrolled`;
  const { job, start } = enrolledCodexJob(t, { branches: [], pages: [leanBoardPage([issue(5)])] });
  /** @type {string[][]} */
  const pullLists = [];
  const rawGh = (args) => {
    if (args[0] === 'pr' && args[1] === 'list') {
      pullLists.push(args);
      const named = args.includes('--repo') ? args[args.indexOf('--repo') + 1] : undefined;
      return JSON.stringify(named === `github.com/${repository}` ? [] : [{ number: 77, headRefName: 'job/5' }]);
    }
    if (args[0] === 'issue' && args[1] === 'view' && args.includes('state,assignees,comments')) {
      return JSON.stringify({ state: 'OPEN', assignees: [], comments: [] });
    }
    return job.tracker.options.rawGh(args);
  };
  const status = await start({ rawGh });
  const said = job.lines.join('\n');
  assert.equal(status, 0, said);
  assert.ok(job.lines.includes("Card 5's Codex job resumed its bound thread 9cfca99b-cf2b-447c-a7c8-bfca98b32db7 at t20."), said);
  assert.ok(pullLists.length > 0, said);
  assert.deepEqual(pullLists.filter((args) => !args.includes('--repo') || args[args.indexOf('--repo') + 1] !== `github.com/${repository}`), [],
    'every pull request list names the enrolled repository');
});

// Starts a stopped enrolled Codex job with no job branch on card 5, in progress, assigned to owner and claimed by the job's
// thread from the Home with the claim command `args`. 929's tracker answers through its own fixture's closures; this one
// answers the same claim card reads and repair writes. `jobTab` is as enrolledCodexJob's, and `onHooks` is called with the roster's
// space once, as the Home's hooks are checked, so a test can change the roster between the start's reads.
/** @param {import('node:test').TestContext} t @param {{ args: string, labels?: string[], cardKinds?: Function, jobTab?: string | null, onHooks?: (project: ReturnType<typeof enrolledCodexJob>['project']) => void }} options */
async function enrolledStaleClaimStart(t, { args, labels, cardKinds, jobTab, onHooks }) {
  const { earlierClaim, claim, claimReceipt } = codexClaimFixture();
  let status = 'In progress';
  let assignees = ['owner'];
  const pages = () => [leanBoardPage([leanNode({ id: 'PVTI_5', title: 'Card 5', status,
    content: { __typename: 'Issue', number: 5, ...(labels ? { labels } : {}), assignees } })])];
  const { home, job, project, store, start } = enrolledCodexJob(t, { branches: [], pages, ...(jobTab === undefined ? {} : { jobTab }) });
  let hooked = false;
  const checkCodexHooks = async () => {
    if (!hooked) onHooks?.(project);
    hooked = true;
    return { status: 'ready', ...CODEX_PREFLIGHT_FIXTURE, executable: codexExecutable, verifyExecutable: () => {} };
  };
  const items = [claimReceipt(claim, [earlierClaim], { cwd: home,
    command: `/usr/bin/bash -lc 'node scripts/board-claim.mjs ${args}'` })];
  const rawGh = (ghArgs) => {
    const repoFlag = ghArgs.indexOf('--repo');
    const invocation = repoFlag === -1 ? ghArgs : ghArgs.filter((_, i) => i !== repoFlag && i !== repoFlag + 1);
    const query = ghArgs.find((arg) => arg.startsWith('query=')) ?? '';
    if (ghArgs[0] === 'issue' && ghArgs[1] === 'view') {
      job.tracker.log.calls.push(ghArgs);
      const fields = invocation[invocation.indexOf('--json') + 1].split(',');
      const reply = { state: 'OPEN', assignees: assignees.map((login) => ({ login })), comments: [earlierClaim, claim] };
      return JSON.stringify(Object.fromEntries(fields.map((field) => [field, reply[field]])));
    }
    if (query.includes('field(name:"Status")')) {
      return JSON.stringify({ data: { [BOARD_OWNER_TYPE]: { projectV2: { id: 'PVT_fixture', field: {
        id: 'PVTSSF_status', options: [{ id: 'opt-ready', name: 'Ready' }, { id: 'opt-progress', name: 'In progress' }],
      } } } } });
    }
    if (query.includes('projectItems(first:20)') && query.includes('issue(number:5)')) {
      return JSON.stringify(issueItemReply([{ ...membership('PVTI_5'), value: { name: status } }]));
    }
    if (ghArgs[0] === 'issue' && ghArgs[1] === 'edit' || ghArgs[0] === 'project' && ghArgs[1] === 'item-edit') {
      job.tracker.log.calls.push(invocation);
      if (ghArgs[0] === 'issue') assignees = [];
      else status = 'Ready';
      return '{}';
    }
    return job.tracker.options.rawGh(ghArgs);
  };
  const code = await start({ rawGh, cardKinds, ...(onHooks ? { checkCodexHooks } : {}),
    readCodexClaimHistory: ({ root, threadId }) => (root === home && threadId === '9cfca99b-cf2b-447c-a7c8-bfca98b32db7' ? structuredClone(items) : []) });
  // The origin lookup is a read, which trackerWrites would count as a write.
  const writes = trackerWrites(job).filter(([tool, verb]) => !(['issue', 'repo'].includes(tool) && verb === 'view'));
  return { job, store, outcome: { repaired: job.lines.includes("Card 5's stale Codex claim was repaired and verified Ready and unassigned."), writes, code,
    tracker: { status, assignees } } };
}

const STALE_CLAIM_REPAIRED = { repaired: true, code: 0, tracker: { status: 'Ready', assignees: [] }, writes: [
  ['issue', 'edit', '5', '--remove-assignee', 'owner'],
  ['project', 'item-edit', '--id', 'PVTI_5', '--project-id', 'PVT_fixture', '--field-id', 'PVTSSF_status', '--single-select-option-id', 'opt-ready'],
] };

const STALE_CLAIM_REFUSED = { repaired: false, writes: [], code: 1, tracker: { status: 'In progress', assignees: ['owner'] } };

// new behaviour: a Home Codex job claims its card from the Home with the claim command naming its project, so its stale claim
// is repaired on that form only where the form carries `--project` and the name is its own project's, bare or double-quoted.
test('89 repairs an enrolled Codex stale claim only for a Home claim command naming its own project', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const outcomes = {};
  for (const { form, args } of [
    { form: '--project enrolled', args: '5 --project enrolled --intake intake.txt --runtime Codex' },
    { form: '--project "enrolled"', args: '5 --project "enrolled" --intake intake.txt --runtime Codex' },
    { form: '--project other', args: '5 --project other --intake intake.txt --runtime Codex' },
    { form: 'no --project', args: '5 --intake intake.txt --runtime Codex' },
  ]) {
    outcomes[form] = (await enrolledStaleClaimStart(t, { args })).outcome;
  }
  assert.deepEqual(outcomes, { '--project enrolled': STALE_CLAIM_REPAIRED, '--project "enrolled"': STALE_CLAIM_REPAIRED,
    '--project other': STALE_CLAIM_REFUSED, 'no --project': STALE_CLAIM_REFUSED });
});

// new behaviour: a Home Codex resume whose placement read shows its bound tab renamed, or another tab named job 5, refuses before
// its stale claim is repaired, its store written or any tab opened or terminal launched. Oracle: the tab ids the roster lists;
// the refusal names the bound tab tbprojjob5 and, for another job tab, tbother.
test('ANTI-REGRESSION: 89 a Home Codex resume that finds its bound tab renamed or another job tab refuses before any claim, store or Herdr change', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const args = '5 --project enrolled --intake intake.txt --runtime Codex';
  for (const { row, options, causes } of [
    { row: 'renamed bound tab', options: { jobTab: null }, causes: ['tbprojjob5'] },
    { row: 'another job tab appearing after the first roster read', options: { onHooks: (project) => project.tabs.push({ id: 'tbother', name: 'job 5', terminals: [] }) },
      causes: ['tbprojjob5', 'tbother'] },
  ]) await t.test(row, async (subtest) => {
    const { job, store, outcome } = await enrolledStaleClaimStart(subtest, { args, ...options });
    const said = `${row}: ${job.lines.join('\n')}`;
    assert.deepEqual(outcome, STALE_CLAIM_REFUSED, said);
    for (const cause of causes) assert.ok((job.lines.at(-1) ?? '').includes(cause), `${row}: ${cause} in ${said}`);
    assert.deepEqual(job.calls.filter(([kind]) => kind === 'run'), [], `${row}: nothing is launched`);
    assert.deepEqual(job.app.filter((call) => call[1] === 'tab.new'), [], `${row}: no tab is opened`);
    assert.deepEqual(existsSync(store) ? readdirSync(store) : [], [], `${row}: the workflow store is unchanged`);
  });
});

// new behaviour: a stopped enrolled Codex job's pre-branch claim repair judges epics by its project's recorded card kinds, as a
// fresh start does, and refuses before any write when they cannot be read.
test('89 an enrolled Codex pre-branch claim repair judges the card by its project\'s recorded card kinds and refuses before any write when they cannot be read', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const outcomes = {};
  for (const { row, cardKinds, labels } of [
    { row: 'Home epic label, project kinds TYPE_EPIC_LABELS', cardKinds: () => ({ kinds: { labels: TYPE_EPIC_LABELS } }), labels: ['epic'] },
    { row: 'project epic label', cardKinds: () => ({ kinds: { labels: TYPE_EPIC_LABELS } }), labels: ['type: epic'] },
    { row: 'unreadable card kinds', cardKinds: () => ({ unread: 'the coordinated entry records no cardKinds' }), labels: [] },
  ]) {
    const { job, outcome } = await enrolledStaleClaimStart(t, { args: '5 --project enrolled --intake intake.txt --runtime Codex', labels, cardKinds });
    outcomes[row] = outcome;
    if (row === 'unreadable card kinds') {
      assert.equal(job.lines.at(-1), 'Card 5 not started: the coordinated entry records no cardKinds', job.lines.join('\n'));
      assert.deepEqual(job.calls.filter(([kind]) => ['run', 'kill'].includes(kind)), [], 'nothing is launched or killed');
    }
  }
  assert.deepEqual(outcomes, { 'Home epic label, project kinds TYPE_EPIC_LABELS': STALE_CLAIM_REPAIRED, 'project epic label': STALE_CLAIM_REFUSED,
    'unreadable card kinds': STALE_CLAIM_REFUSED });
});

// new behaviour: the project's own-space Coordinator check runs under the shared lock, so a product Coordinator opened while
// the start waits for the lock still refuses it.
test('coordinator home: a product Coordinator opened before the shared lock refuses the start naming its space, with no launch', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const repository = `${ENROLLED_OWNER}/enrolled`;
  const enrolled = enrolledRepository(t, 'enrolled');
  const home = enrolledHome([enrolled]);
  const project = space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled);
  const job = homeJobFixture({ root: enrolled, home, project });
  const status = await job.start(5, { coordinatorRoot: home, repository, capLock: (work) => {
    // The product's own Coordinator opens between the start's first read and its taking the lock.
    project.tabs = withCoordinator(project, ['t7']).tabs.map((tab) => (tab.name === 'Coordinator' ? { ...tab, id: 'tbownc' } : tab));
    job.details.t7 = { ...liveRecord({ pid: 107, foregroundPid: 108 }), address: 't7', cwd: enrolled };
    return work();
  } });
  assert.equal(status, 1, job.lines.join('\n'));
  assert.equal(job.lines.at(-1),
    `Card 5 not started: ${enrolled} is coordinated from the home, but its own space spenrolled still runs a Coordinator; close it first.`);
  assert.deepEqual(job.runs(), [], 'nothing is launched');
  // The origin lookup is a read, which the shared start check would count as a tracker write.
  const tracker = { log: { calls: job.tracker.log.calls.filter(([tool, verb]) => !(tool === 'repo' && verb === 'view')) } };
  assertStartReadsOnly({ ...job, tracker }, 'a product Coordinator opened before the lock changes nothing');
});

// new behaviour
test("coordinator home: follow-main for an enrolled project advances that project's main under the home's coordinator", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const enrolled = enrolledRepository(t, 'enrolled');
  const home = enrolledHome([enrolled]);
  const localOid = pinGit(enrolled, 'rev-parse', 'refs/heads/main');
  const fetchedOid = advanceMain(enrolled, 'M2');
  pinGit(enrolled, 'reset', '--hard', localOid);
  const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [], null, enrolled), pages: [] });
  const lines = [];
  const git = (args) => execFileSync('git', args, { cwd: enrolled, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
  // Held in a variable first, since the home's root is a new option of followMain.
  const options = { root: enrolled, coordinatorRoot: home, herdrApp: job.herdrApp, hc: job.hc, parent: 't0',
    capLock: (work) => work(), git, print: (line) => lines.push(line), platform: /** @type {const} */ ('linux'), localOid, fetchedOid };
  const result = await followMain(options);
  assert.equal(result, 0, lines.join('\n'));
  assert.equal(pinGit(enrolled, 'rev-parse', 'refs/heads/main'), fetchedOid);
});

// A worker's Home and its clone of the enrolled project, and what its tools print to the commands a placed start runs there.
const WORKER_HOME = '/home/worker/home';
const WORKER_CLONE = `${WORKER_HOME}/projects/enrolled`;
const WORKER_LOGIN_READ = '/usr/bin/env PATH=/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin GH_PAGER=cat gh api user --jq .login --hostname github.com';
const WORKER_ANSWERS = { 'claude --version': { stdout: '2.1.357 (Claude Code)\n' }, [WORKER_LOGIN_READ]: { stdout: 'owner\n' } };

/** @typedef {{ enrolled: string, home: string, commit: string, stateFolder: string }} PlacedWorld */
/** @typedef {ReturnType<typeof homeJobFixture>} HomeJob */
/** @typedef {{ tool: string, args: string[], ms?: number }} PlacedEvent */
/** @typedef {(args: string[]) => Promise<{ code: number, stdout: string, stderr: string }>} Hc */

// A Home with the settings text `settings`, enrolledHome's own unless given, whose reviewed list holds the clone it places on a worker;
// `commit` is its main.
/** @param {import('node:test').TestContext} t @param {string} [settings] @returns {PlacedWorld} */
function placedWorld(t, settings) {
  const enrolled = enrolledRepository(t, 'enrolled');
  const home = enrolledHome([enrolled], settings);
  pinGit(home, 'add', '.agents/home-projects.json');
  pinGit(home, 'commit', '-m', 'Home project list');
  pinGit(home, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return { enrolled, home, commit: pinGit(home, 'rev-parse', 'HEAD'), stateFolder: join(home, '.git', 'launch-state') };
}

const launchJournal = ({ stateFolder }, card = 5, repositoryId = 'R_enrolled') => join(stateFolder, `launch-${createHash('sha256').update(repositoryId).digest('hex')}-${card}.json`);

function writeJournal(world, text) {
  writeFileSync(launchJournal(world), text, { mode: 0o600 });
  return text;
}

const readJournal = (world, card = 5) => (existsSync(launchJournal(world, card)) ? readFileSync(launchJournal(world, card), 'utf8') : undefined);

// The fixture of a placed start with Ready cards 5 and 6, its worker connected and its state folder empty.
/** @param {PlacedWorld} world @param {Partial<Parameters<typeof homeJobFixture>[0]>} [options] */
function placedJob({ enrolled, home, stateFolder }, options = {}) {
  rmSync(stateFolder, { recursive: true, force: true });
  mkdirSync(stateFolder, { recursive: true, mode: 0o700 });
  const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled),
    pages: [enrolledBoardPage([enrolledIssue(5), enrolledIssue(6)])], ...options });
  job.machines = [{ name: 'worker', state: 'connected' }];
  return job;
}

// The lead file as startJob reads it, the project on `worker` unless given.
const placedLead = ({ cap = /** @type {number | 'off'} */ (5), workerHome = /** @type {string | undefined} */ (WORKER_HOME), placement = 'worker', spareHome = '/home/spare/home' } = {}) => ({ cap: 5,
  workers: new Map([['worker', cap], ['spare', 5]]), homes: new Map(workerHome === undefined ? [] : [['worker', workerHome], ['spare', spareHome]]), placement: new Map([['enrolled', placement]]) });

// The line a sound preparation prints; `reply` replaces fields.
const preparedLine = (card, commit, reply = {}) => JSON.stringify({ machine: 'worker', project: 'enrolled', runtime: 'claude', card, ready: true, commit, homeMain: commit, cloneMain: 'c'.repeat(40), ...reply });

// The line a start prints once card 5 is launched on the worker.
const LAUNCHED = "Card 5's job session enrolled-job-5 is running in tab job 5 on worker worker at worker/t91, requesting model sonnet at effort high.";

// Herdr's refusal of a launch as a real `hc run` gave one: exit 1, nothing on standard output and this on standard error.
const launchRefused = (kind) => ({ code: 1, stdout: '', stderr: `${JSON.stringify({ error: { hint: 'pick another name, or kill the one holding it', kind, message: 'a live terminal is already named "enrolled-job-5"' } })}\n` });

// What `hc exec --json` prints for a command that ended with `code` and printed `stdout` and `stderr`.
const execReply = ({ code = 0, stdout = '', stderr = '', timedOut = false } = {}) => JSON.stringify({ code, ms: 120, signal: null, stderr: Buffer.from(stderr).toString('base64'),
  stdout: Buffer.from(stdout).toString('base64'), timed_out: timedOut, truncated: false });

// Whether an event is the read of the job list that the worker itself gives, of every job or of one card's.
const OWN_LIST_READ = /^exec --on worker --json --timeout 2 -- hc ls --all --json --label fabraik\.role=job(?: --label fabraik\.repository=R_enrolled --label fabraik\.card=[0-9]+)?$/;
/** @param {PlacedEvent} event */
const readsOwnList = ({ tool, args }) => tool === 'hc' && OWN_LIST_READ.test(args.join(' '));
// Its reply, listing the rows `terminals`, where the worker's own addresses are bare and a peer's names the peer, and hiding `hidden` finished ones; `fields` replaces what execReply is given.
/** @param {object[]} terminals @param {{ hidden?: number } & Parameters<typeof execReply>[0]} [options] */
const ownListReply = (terminals, { hidden = 0, ...fields } = {}) => ({ code: 0, stderr: '', stdout: execReply({ stdout: JSON.stringify({ hidden_finished: hidden, machines: [], terminals }), ...fields }) });

// Makes deleting a file in `folder` fail until the test `t` ends. Root can delete it all the same.
const ROOT_DELETES = process.getuid?.() === 0 && 'root deletes files in a folder without write permission';
function refuseDeletion(t, folder) {
  chmodSync(folder, 0o500);
  t.after(() => { chmodSync(folder, 0o700); });
}
const journalLeft = (world) => `The journal ${launchJournal(world)} could not be deleted and still holds card 5.`;

// One start of card `card`, and what it did in order, `events`: each call by its tool with the limit it was given, the cap lock taken and freed,
// each lead file read, folder flush and pause. `lead` gives the lead file, told whether the lock is held. `answers` replaces what a worker command
// answers, `prepared` the lines preparation prints, `gh` a tracker reply and `makeHc` the bounded `hc`, given the clock its pauses advance.
// The worker's own job list holds the fixture's records of that worker; `ownList` replaces that reply, told whether `hc run` was called and
// the words of the command that reads the list. `begin` makes the start from its options, job.start unless given; a round given there keeps its own `hc`.
// `unbounded` holds the calls made through startJob's own runners, and `atRun` the journal file as `hc run` was called.
/** @typedef {{ card?: number, lead?: (locked: boolean) => ReturnType<typeof placedLead>, atLock?: () => void, answers?: Record<string, { code?: number, stdout?: string, stderr?: string }>, prepared?: string[], gh?: (args: string[]) => string | undefined, makeHc?: (ms: number, clock: { now: number }, events: PlacedEvent[]) => Hc, ownList?: (reply: ReturnType<typeof ownListReply>, launched: boolean, words: string[]) => ReturnType<typeof ownListReply>, begin?: (options: object) => Promise<number>, options?: object }} PlacedOptions */
/** @param {PlacedWorld} world @param {HomeJob} job @param {PlacedOptions} [options] */
async function startPlaced(world, job, { card = 5, lead = () => placedLead(), atLock, answers = {}, prepared = [preparedLine(card, world.commit)], gh = () => undefined, makeHc = () => job.hc, ownList = (reply) => reply, begin, options = {} } = {}) {
  /** @type {PlacedEvent[]} */
  const events = [];
  /** @type {string[][]} */
  const unbounded = [];
  const clock = { now: 10_000 };
  const printed = job.lines.length;
  let locked = false;
  /** @type {{ mode: string, text: string } | undefined} */
  let atRun;
  const own = (run) => (args) => {
    unbounded.push(args);
    return run(args);
  };
  const code = await (begin ?? ((given) => job.start(card, given)))({ coordinatorRoot: world.home, repository: `${ENROLLED_OWNER}/enrolled`, stateFolder: world.stateFolder,
    ...(!begin && { hc: own(job.hc) }), herdrApp: own(job.herdrApp), readBoard: () => ({ owner: ENROLLED_OWNER, ownerType: 'user', project: 7, repository: 'enrolled' }),
    fleet: () => {
      events.push({ tool: 'fleet', args: [] });
      return lead(locked);
    },
    workerReads: { clock: () => clock.now, hc: (ms) => {
      const command = makeHc(ms, clock, events);
      return async (args) => {
        const path = launchJournal(world, card);
        if (args[0] === 'run' && existsSync(path)) atRun = { mode: (statSync(path).mode & 0o7777).toString(8), text: readFileSync(path, 'utf8') };
        const event = { tool: 'hc', args, ms };
        events.push(event);
        if (!readsOwnList(event)) return command(args);
        const { terminals } = JSON.parse((await job.hc(args.slice(args.indexOf('hc') + 1))).stdout);
        const own = terminals.filter(({ address }) => address.startsWith('worker/')).map((row) => ({ ...row, address: row.address.slice('worker/'.length) }));
        return ownList(ownListReply(own), job.runs().length > 0, args);
      };
    } },
    worker: {
      herdrApp: (ms) => async (args) => {
        events.push({ tool: 'herdr-app', args, ms });
        return job.herdrApp(args);
      },
      exec: (args) => {
        events.push({ tool: 'exec', args });
        const words = args.slice(args.indexOf('--') + 1).join(' ');
        return { status: 0, stderr: '', stdout: execReply({ ...WORKER_ANSWERS, ...answers }[words] ?? { code: 127 }) };
      },
      prepare: (print, given) => {
        events.push({ tool: 'prepare', args: [String(given)] });
        prepared.forEach((line) => print(line));
        return prepared.every((line) => JSON.parse(line).ready) ? 0 : 1;
      },
      pause: async (ms) => {
        events.push({ tool: 'pause', args: [], ms });
        clock.now += ms;
      },
      gh: (args) => {
        events.push({ tool: 'gh', args });
        return gh(args) ?? job.tracker.options.rawGh(args);
      },
    },
    flushFolder: (folder) => { events.push({ tool: 'flush', args: [folder] }); },
    capLock: async (work) => {
      events.push({ tool: 'lock', args: [] });
      locked = true;
      atLock?.();
      try {
        return await work();
      } finally {
        locked = false;
        events.push({ tool: 'unlock', args: [] });
      }
    },
    ...options });
  return { code, lines: job.lines.slice(printed), events, unbounded, atRun };
}

/** @param {PlacedEvent[]} events */
const lockedEvents = (events) => {
  const [from, to] = ['lock', 'unlock'].map((mark) => events.findIndex(({ tool }) => tool === mark));
  return from < 0 ? [] : events.slice(from + 1, to);
};
// Whether an event lists card 5's own job records.
/** @param {PlacedEvent} event */
const listsCard = ({ tool, args }) => tool === 'hc' && args[0] === 'ls' && args.includes('fabraik.repository=R_enrolled');
// The Herdr calls of `events` that carry no whole, positive time limit within their bound: 2 seconds for each list of the card, 30 seconds
// for the tab and the launch, and 5 seconds for any other.
/** @param {PlacedEvent[]} events */
const overLimit = (events) => events.filter((event) => {
  if (!['hc', 'herdr-app'].includes(event.tool)) return false;
  const most = listsCard(event) || readsOwnList(event) ? 2_000 : ['space.new', 'run'].some((word) => event.args.includes(word)) ? 30_000 : 5_000;
  return !(Number.isInteger(event.ms) && Number(event.ms) > 0 && Number(event.ms) <= most);
});
/** @param {PlacedEvent[]} events @param {string} tool */
const countOf = (events, tool) => events.filter((event) => event.tool === tool).length;

// The tracker writes of a placed start, whose drain check may also read the repository's identity and whose failed
// read is followed by the quota probe, exactly `gh api rate_limit`.
/** @param {HomeJob} job */
const placedWrites = (job) => trackerWrites(job).filter(([tool, verb, ...rest]) => !(tool === 'repo' && verb === 'view')
  && !(tool === 'api' && verb === 'rate_limit' && rest.length === 0));

// What a placed start changed: each Herdr command but a read, and each tracker write.
/** @param {PlacedEvent[]} events @param {HomeJob} job */
const placedChanges = (events, job) => [...events.filter(({ tool, args }) => tool === 'herdr-app' && args[0] !== 'ls').map(({ args }) => args[1]),
  ...events.filter((event) => event.tool === 'hc' && !['ls', 'get'].includes(event.args[0]) && !readsOwnList(event)).map(({ args }) => `hc ${args[0]}`), ...placedWrites(job).map(() => 'tracker write')];

// The launch of card `card` in the bare space `space` and tab `tab`, from a worker Home at `homeCommit`: its words but the labels, the labels, and
// the program it runs.
function placedLaunch({ commit }, { card = 5, homeCommit = commit, model = 'sonnet', effort = 'high', space: inSpace = 'spnew', tab = 'tbnew' } = {}) {
  return { words: ['run', '--on', 'worker', '--bg', '--outlive-parent', '--name', `enrolled-job-${card}`, '--cwd', WORKER_HOME, '--json'],
    labels: { 'herdr.space': inSpace, 'herdr.tab': tab, 'fabraik.role': 'job', 'fabraik.space': 'spenrolled', 'fabraik.card': String(card), 'fabraik.session': SESSION,
      'fabraik.workflow': commit, 'fabraik.model': model, 'fabraik.effort': effort, 'fabraik.repository': 'R_enrolled', 'fabraik.runstart': RUN_AT },
    argv: ['/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${RUN_AT}`, `PRE_APPROVED_RUN_CARD=${card}`, 'PRE_APPROVED_RUN_REPO=R_enrolled', 'FABRAIK_COORDINATED_JOB=1',
      `FABRAIK_WORKFLOW_ROOT=${WORKER_HOME}/.git/fabraik-workflow/${commit}`, 'GH_HOST=github.com', 'FABRAIK_ADMITTED_LOGIN=owner', `FABRAIK_ADMITTED_HOME_COMMIT=${homeCommit}`,
      `ANTHROPIC_MODEL=${model}`, `CLAUDE_CODE_EFFORT_LEVEL=${effort}`, 'claude', '--permission-mode', 'auto', '--session-id', SESSION, '--',
      `Run the resume skill for card #${card} of the Home project enrolled as a Herdr job, from the Home root.`] };
}

const labelWords = (labels) => Object.entries(labels).map(([name, value]) => `${name}=${value}`).sort();

// A recorded `hc run` in placedLaunch's three parts, its labels as sorted words so that one given twice shows.
function launchedAs(run) {
  if (run === undefined) return undefined;
  const words = run.slice(0, run.indexOf('--'));
  return { words: words.filter((word, index) => word !== '--label' && words[index - 1] !== '--label'), labels: runLabels(words).sort(), argv: run.slice(words.length + 1) };
}

// A tab of a running Coordinator terminal at `address`, whose record `job` then holds.
const coordinatorTab = (address) => ({ id: `${address.slice(0, address.indexOf('/') + 1)}tbcoordinator`, name: 'Coordinator', terminals: [{ terminal: address }] });
const runsCoordinator = (job, address) => { job.details[address] = { ...liveRecord(), address }; };
const workerJobTab = (id) => ({ id: `worker/${id}`, name: 'job 5', terminals: [] });
const workerSpace = (id, folder, tabs = []) => ({ ...space(`worker/${id}`, 'enrolled', [], 'worker', folder), tabs });

// The one listing a start may read its workers' jobs through.
const WORKER_LISTING = 'ls --label fabraik.role=job --all --json';

const CONNECTED = [{ name: 'worker', state: 'connected' }, { name: 'spare', state: 'connected' }];

// new behaviour: card #609. Oracle: its criteria on placement, per-machine caps and unknown workers, and the plan's row-validity
// table, 2-second limit and refusal lines. The plan fixes the words of one cause, a read that ran out of time; every other
// cause is shown as <cause>. A reply counts only when it is received before 2,000 ms have passed, each exact read is given the
// whole milliseconds left when it starts, and by the coding standard's bounded output the list of cards a full worker prints
// is at most 100 characters. A row the worker and cap reads let through is refused by a Coordinator in the worker's project space, which is read
// only after them. In process: one Home and clone, and one refused start for each row.
test('ANTI-REGRESSION: 609 coordinator home: a project placed on a worker never starts locally, and each refusal names the worker', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const world = placedWorld(t);
  const PASSED = 'Card 5 not started: project enrolled already has a Coordinator on worker worker; close it first.';
  const FULL = 'Card 5 not started: 1 of 1 running places on worker worker are taken (cards 21).';
  const UNKNOWN = 'Card 5 not started: worker worker is unknown: <cause>; starts for projects placed on it wait.';
  const TIMED_OUT = 'Card 5 not started: worker worker is unknown: it did not answer in time; starts for projects placed on it wait.';
  const remoteJob = (job) => job.addJob('worker/t21', 21, 'claude', 'working', { 'fabraik.space': 'spworker', 'fabraik.repository': 'R_enrolled' });
  /** @typedef {{ said: string, cap?: number | 'off', arrange?: (job: ReturnType<typeof homeJobFixture>) => void, listing?: { code: number, stdout: string, stderr: string }, listingMs?: number, createMs?: number, readMs?: number, stalls?: boolean, limits?: number[] }} PlacedRow */
  /** @type {Record<string, PlacedRow>} */
  const rows = {
    'below the cap, with this machine and another worker occupied': { said: PASSED, cap: 1, arrange: (job) => {
      job.addJob('t11', 11, 'claude', 'working');
      job.addJob('spare/t31', 31, 'claude', 'working', { 'fabraik.space': 'spspare' });
    } },
    'at the cap, by a job with no repository label': { said: FULL, cap: 1, arrange: (job) => {
      remoteJob(job);
      delete job.details['worker/t21'].labels['fabraik.repository'];
    } },
    'the cap off': { said: PASSED, cap: 'off', arrange: remoteJob },
    'a worker that needs a login': { said: UNKNOWN, arrange: (job) => { job.machines = [{ name: 'worker', state: 'needs_login' }, CONNECTED[1]]; } },
    'no machine row': { said: UNKNOWN, arrange: (job) => { job.machines = [CONNECTED[1]]; } },
    'two machine rows': { said: UNKNOWN, arrange: (job) => { job.machines = [CONNECTED[0], ...CONNECTED]; } },
    'a hidden finished record': { said: UNKNOWN, listing: { code: 0, stdout: JSON.stringify({ hidden_finished: 1, machines: CONNECTED, terminals: [] }), stderr: '' } },
    'a failed listing': { said: UNKNOWN, listing: { code: 1, stdout: '', stderr: 'login failed for sk-SECRET' } },
    'one address listed twice': { said: UNKNOWN, arrange: (job) => {
      remoteJob(job);
      job.terminals.push({ ...job.terminals[0] });
    } },
    'listed finished and read back live': { said: UNKNOWN, arrange: (job) => {
      remoteJob(job);
      job.terminals[0].state = 'finished';
    } },
    'a blank repository label': { said: UNKNOWN, arrange: (job) => {
      remoteJob(job);
      job.details['worker/t21'].labels['fabraik.repository'] = ' ';
    } },
    'a record of another address': { said: UNKNOWN, arrange: (job) => {
      remoteJob(job);
      job.details['worker/t21'].address = 'worker/t22';
    } },
    'a live Claude record with no foreground': { said: UNKNOWN, arrange: (job) => {
      remoteJob(job);
      delete job.details['worker/t21'].foreground;
    } },
    'a read that stalls after a listing of 1.5 seconds': { said: TIMED_OUT, arrange: remoteJob, listingMs: 1_500, stalls: true, limits: [2_000, 500] },
    'a listing that uses all 2 seconds': { said: UNKNOWN, arrange: remoteJob, listingMs: 2_000, limits: [2_000] },
    'an empty listing that arrives at 1,999 ms': { said: PASSED, listingMs: 1_999, limits: [2_000] },
    'an empty listing that arrives at 2,001 ms': { said: TIMED_OUT, listingMs: 2_001, limits: [2_000] },
    'a record that arrives at 2,001 ms': { said: TIMED_OUT, arrange: remoteJob, listingMs: 100, readMs: 1_901, limits: [2_000, 1_900] },
    'an empty listing that arrives at exactly 2,000 ms': { said: TIMED_OUT, listingMs: 2_000, limits: [2_000] },
    'a record that arrives at exactly 2,000 ms': { said: TIMED_OUT, arrange: remoteJob, listingMs: 100, readMs: 1_900, limits: [2_000, 1_900] },
    'a listed job with half a millisecond left': { said: TIMED_OUT, arrange: remoteJob, listingMs: 1_999.5, limits: [2_000] },
    'two records whose reads take 200 ms each to create': { said: PASSED, arrange: (job) => {
      remoteJob(job);
      job.addJob('worker/t22', 22, 'claude', 'working', { 'fabraik.space': 'spworker', 'fabraik.repository': 'R_enrolled' });
    }, listingMs: 1_500, createMs: 200, limits: [2_000, 500, 300] },
    'at the cap, by a job whose card label is very long': { said: `Card 5 not started: 1 of 1 running places on worker worker are taken (cards ${'9'.repeat(99)}…).`,
      cap: 1, arrange: (job) => {
        remoteJob(job);
        job.details['worker/t21'].labels['fabraik.card'] = '9'.repeat(10_000);
      } },
  };
  const outcomes = {};
  const expected = {};
  for (const [row, { said, cap = 5, arrange, listing, listingMs = 0, createMs = 0, readMs = 0, stalls = false, limits }] of Object.entries(rows)) {
    const passes = said === PASSED;
    const job = placedJob(world, passes ? { others: [workerSpace('spclone', WORKER_CLONE, [coordinatorTab('worker/t7')])] } : {});
    if (passes) runsCoordinator(job, 'worker/t7');
    job.machines = CONNECTED;
    arrange?.(job);
    const given = [];
    // The bounded runner: a read that stalls ends at its limit on the fake clock, as herdrCommand ends one.
    const { code, events } = await startPlaced(world, job, { lead: () => placedLead({ cap }), makeHc: (ms, clock) => {
      given.push(ms);
      // The first command is the listing's; creating each exact read's command takes `createMs`.
      if (given.length > 1) clock.now += createMs;
      return async (args) => {
        const reply = await job.hc(args);
        if (args[0] === 'ls') {
          if (args.join(' ') === WORKER_LISTING) clock.now += listingMs;
          return listing ?? reply;
        }
        if (!stalls) {
          clock.now += readMs;
          return reply;
        }
        clock.now += ms;
        throw new Error(`hc ${args.join(' ')} timed out after ${ms} ms`);
      };
    } });
    const inLock = lockedEvents(events);
    // A row that passes goes on to list the card's own records.
    const next = events.filter(({ tool }) => tool === 'hc').findIndex(({ args }, at) => at > 0 && args[0] === 'ls');
    const lines = job.lines.join('\n');
    outcomes[row] = {
      code,
      said: said === UNKNOWN ? lines.replace(/(?<=^Card 5 not started: worker worker is unknown: )[^;\n]+(?=;)/, '<cause>') : lines,
      secret: lines.includes('sk-SECRET'),
      launches: job.runs().length,
      workerListings: job.calls.filter((args) => args.join(' ') === WORKER_LISTING).length,
      // What the start changed, and each hc call it made outside the lock.
      beyond: [...placedChanges(events, job), ...events.filter((event) => event.tool === 'hc' && !inLock.includes(event)).map(({ args }) => `hc ${args[0]} outside the lock`)],
      ...(limits && { limits: passes && next > 0 ? given.slice(0, next) : given }),
    };
    expected[row] = { code: 1, said, secret: false, launches: 0, workerListings: 1, beyond: [], ...(limits && { limits }) };
  }
  assert.deepEqual(outcomes, expected);
});

// new behaviour: card #609. Oracle: its criterion that healthy machines keep working while another is unknown, and the plan's rule
// that one read inside the lock gives both the placement and the cap. In process: one Home and clone, and one start for each row.
test('609 coordinator home: a local project starts while a worker is unknown, and placement and cap come from one locked read', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const world = placedWorld(t);
  const { enrolled, home } = world;
  const lead = (cap, worker) => ({ ...placedLead(), cap, placement: new Map(worker ? [['enrolled', worker]] : []) });
  const MOVED = 'Card 5 not started: the placement of project enrolled changed while the start waited; start the card again.';
  // What the lead file holds before the lock, at the first read inside it, and at any read after that.
  const rows = {
    'a local project beside an unknown worker': { reads: [lead(5), lead(5), lead(5)] },
    'moved from this machine to a worker': { reads: [lead(5), lead(5, 'worker'), lead(5, 'worker')], refusal: MOVED },
    'moved from one worker to another': { reads: [lead(5, 'worker'), lead(5, 'spare'), lead(5, 'spare')], refusal: MOVED },
    'a cap lowered for the locked read alone': { reads: [lead(5), lead(1), lead(5)], occupied: true,
      refusal: 'Card 5 not started: 1 of 1 running places are taken (cards 11); a job waiting on the owner takes none.' },
  };
  const outcomes = {};
  const expected = {};
  for (const [row, { reads: [before, locked, later], occupied, refusal }] of Object.entries(rows)) {
    const placed = before.placement.size > 0;
    const job = placed ? placedJob(world) : homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled) });
    job.machines = [{ name: 'worker', state: 'needs_login' }, { name: 'spare', state: 'needs_login' }];
    if (occupied) job.addJob('t11', 11, 'claude', 'working', { 'fabraik.repository': 'R_enrolled' });
    let current = before;
    let inLock = false;
    let capReads = 0;
    const options = {
      fleet: () => {
        const held = current;
        if (inLock) current = later;
        return held;
      },
      workerReads: { hc: () => job.hc, clock: () => 0 },
      cap: () => {
        capReads += 1;
        return 5;
      },
      capLock: (work) => {
        current = locked;
        inLock = true;
        return work();
      } };
    const { code } = placed ? await startPlaced(world, job, { options })
      : { code: await job.start(5, { coordinatorRoot: home, repository: `${ENROLLED_OWNER}/enrolled`, ...options }) };
    outcomes[row] = { code, launches: job.runs().length, refusal: code === 0 ? undefined : job.lines.join('\n'),
      workerListings: job.calls.filter((args) => args.join(' ') === WORKER_LISTING).length, capReads };
    expected[row] = { code: refusal ? 1 : 0, launches: refusal ? 0 : 1, refusal, workerListings: 0, capReads: 0 };
  }
  assert.deepEqual(outcomes, expected);
});

// Card 21 of the project second holds the only place while card 5 of enrolled starts, its pull request merged at `head`, the
// commit of its branch and of its checkout, detached in the home's folder for second. `start` runs that start with GitHub
// giving any address but enrolled's as the repository `identity`, second's own unless given, and the pull request's
// repository as `repo`; `asked` then holds the arguments of every GitHub call, `identityOf` picks those reading second's
// identity and `aboutSecond` those and the ones for card 21's merged pull requests.
// An `identity` that is an error is what GitHub throws for that read. Its origin reads as GitHub's address, not a local folder,
// so the rewrite enrolledRepository adds is removed.
function secondProjectMerge(t) {
  const enrolled = enrolledRepository(t, 'enrolled');
  const second = join(dirname(enrolled), 'second');
  const cloned = enrolledRepository(t, 'second');
  renameSync(cloned, second);
  pinGit(second, 'config', '--unset', `url.${dirname(dirname(dirname(cloned)))}.insteadOf`);
  const home = enrolledHome([enrolled, second]);
  const head = pinGit(second, 'rev-parse', 'refs/heads/main');
  pinGit(second, 'branch', 'job/21', head);
  const checkout = join(home, 'worktrees', 'second', 'job-21');
  pinGit(second, 'worktree', 'add', '--detach', checkout, head);
  const pull = { number: 221, card: 21, head, mergedAt: '2026-11-19T11:00:00Z' };
  /** @type {string[][]} */
  const asked = [];
  const identityOf = (args) => args[0] === 'repo' && args[1] === 'view' && args.at(-1) !== `https://github.com/${ENROLLED_OWNER}/enrolled.git`;
  const aboutSecond = (args) => identityOf(args) || (args[0] === 'pr' && args.includes('job/21'));
  // `record` replaces the repository label and the folder of card 21's record.
  const start = async (/** @type {{ id: string, nameWithOwner: string } | Error} */ identity = { id: 'R_second', nameWithOwner: `${ENROLLED_OWNER}/second` },
    repo = `${ENROLLED_OWNER}/second`,
    /** @type {{ label: Record<string, string>, cwd: string }} */ record = { label: { 'fabraik.repository': 'R_second' }, cwd: home }) => {
    const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled),
      others: [space('spsecond', 'second', [['tbsecondjob21', 'job 21']], null, second)] });
    job.addJob('t20', 21, 'claude', 'working', { 'fabraik.space': 'spsecond', ...record.label });
    Object.assign(job.terminals[0], { name: 'second-job-21', cwd: second });
    Object.assign(job.details.t20, { name: 'second-job-21', cwd: record.cwd });
    const rawGh = (args) => {
      if (!identityOf(args)) return job.tracker.options.rawGh(args);
      if (identity instanceof Error) throw identity;
      return JSON.stringify({ ...identity, defaultBranchRef: { name: 'main' } });
    };
    const gh = mergedPulls(rawGh, [{ ...pull, repo }]);
    asked.length = 0;
    const code = await job.start(5, { coordinatorRoot: home, repository: `${ENROLLED_OWNER}/enrolled`, cap: () => 1, rawGh: (args) => {
      asked.push(args);
      return gh(args);
    } });
    return { code, launches: job.runs().length, lines: code === 0 ? job.lines.filter((line) => line.includes('keeps its place')) : job.lines };
  };
  return { second, head, checkout, asked, identityOf, aboutSecond, start };
}

// new behaviour: card #514, criterion 1. Oracle: the plan's clone rule, a record labelled fabraik.repository is read in the home
// list's clone of that ID, its rule that the clone's live origin must be that entry's repository by name and ID, and its Rule
// table. The row of another ID breaks GitHub's half of that identity, and the row of another repository the clone's half with
// GitHub confirming the entry, while the enrolled name still has the matching merge. Oracle of the letter case row: the plan's
// claim R3.3. Oracle of the row with no repository: the plan's claim R10.1, a record with no fabraik.repository is never read for
// a merge, though its folder is a clone holding the matching merge. Oracle of the SSH username row: the plan's claim R11.1,
// GitHub is asked only at the address built from the home list entry. Oracle of the unreadable identity: the plan's rule that the
// clone's live origin must be confirmed on GitHub. Oracle of the checkout and both gone rows: the plan's claim R10.1, a record with
// the repository's ID keeps its outcomes, so it frees with its checkout alone, or with neither branch nor checkout. Recurring cost:
// one start in process over second's real Git for each row.
test("ANTI-REGRESSION: 514 a home start reads a counted job's merge from that job's own repository", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { second, head, checkout, asked, identityOf, aboutSecond, start } = secondProjectMerge(t);
  const reasonless = (outcome) => ({ ...outcome,
    lines: outcome.lines.map((line) => line.replace(/^(Card 21 keeps its place: its merge could not be verified: ).+\.$/, '$1<reason>.')) });
  const outcomes = { 'on the merged commit': reasonless(await start()) };
  const url = pinGit(second, 'config', '--get', 'remote.origin.url');
  outcomes['its record names no repository'] = { ...reasonless(await start(undefined, undefined, { label: {}, cwd: second })), asked: asked.filter(aboutSecond) };
  const spelled = `${ENROLLED_OWNER}/Second`;
  pinGit(second, 'remote', 'set-url', 'origin', `https://github.com/${ENROLLED_OWNER}/SECOND.git`);
  outcomes["its origin, entry and GitHub's name differ only in letter case"] = reasonless(await start({ id: 'R_second', nameWithOwner: spelled }, spelled));
  pinGit(second, 'remote', 'set-url', 'origin', `ssh://synthetic-marker@github.com/${ENROLLED_OWNER}/second.git`);
  outcomes['its origin is an SSH address with a username'] = { ...reasonless(await start()),
    marked: asked.filter((args) => args.some((arg) => arg.includes('synthetic-marker'))),
    viewed: asked.filter(identityOf).map((args) => args.at(-1)) };
  pinGit(second, 'remote', 'set-url', 'origin', url);
  pinGit(checkout, 'checkout', '--quiet', '--detach', pinGit(second, 'commit-tree', `${head}^{tree}`, '-p', head, '-m', 'Unmerged work'));
  outcomes['on another commit'] = reasonless(await start());
  pinGit(checkout, 'checkout', '--quiet', '--detach', head);
  outcomes['its origin has another ID'] = reasonless(await start({ id: 'R_other', nameWithOwner: `${ENROLLED_OWNER}/second` }));
  pinGit(second, 'remote', 'set-url', 'origin', `https://github.com/${ENROLLED_OWNER}/other.git`);
  outcomes['its origin names another repository'] = reasonless(await start());
  pinGit(second, 'remote', 'set-url', 'origin', url);
  outcomes['an unreadable GitHub identity of its origin'] = reasonless(await start(new Error('HTTP 502: Bad Gateway')));
  pinGit(second, 'branch', '-D', 'job/21');
  outcomes['only its checkout left'] = reasonless(await start());
  pinGit(second, 'worktree', 'remove', checkout);
  outcomes['its branch and checkout both gone'] = reasonless(await start());
  const kept = { code: 1, launches: 0, lines: ['Card 5 not started: 1 of 1 running places are taken (cards 21); a job waiting on the owner takes none.',
    'Card 21 keeps its place: its merge could not be verified: <reason>.'] };
  assert.deepEqual(outcomes, {
    'on the merged commit': { code: 0, launches: 1, lines: [] },
    'its record names no repository': { code: 1, launches: 0, lines: ['Card 5 not started: 1 of 1 running places are taken (cards 21); a job waiting on the owner takes none.'],
      asked: [] },
    "its origin, entry and GitHub's name differ only in letter case": { code: 0, launches: 1, lines: [] },
    'its origin is an SSH address with a username': { code: 0, launches: 1, lines: [], marked: [],
      viewed: [`https://github.com/${ENROLLED_OWNER}/second.git`] },
    'on another commit': kept,
    'its origin has another ID': kept,
    'its origin names another repository': kept,
    'an unreadable GitHub identity of its origin': kept,
    'only its checkout left': { code: 0, launches: 1, lines: [] },
    'its branch and checkout both gone': { code: 0, launches: 1, lines: [] },
  });
});

// new behaviour: card #514, criterion 1. Oracle: the plan's Rule table, for the merge the test above frees, now among 50,000 job
// branches. Recurring cost: one packed-refs file of about 3 MB and one start in process over second's real Git.
test("514 a home start reads a counted job's clone whose job branches exceed Node's default output limit", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { second, head, start } = secondProjectMerge(t);
  const packed = join(second, '.git', 'packed-refs');
  const [header, ...remotes] = readFileSync(packed, 'utf8').split('\n');
  assert.match(header, /^# pack-refs with:.* sorted/);
  assert.ok(remotes.every((line) => line === '' || line.includes(' refs/remotes/')), 'the job branches sort before every packed ref');
  writeFileSync(packed, [header, ...Array.from({ length: 50_000 }, (_, index) => `${head} refs/heads/job/${1_000_000 + index}`),
    ...remotes].join('\n'));
  const listed = execFileSync('git', ['for-each-ref', '--format=%(refname)', 'refs/heads/job/'],
    { cwd: second, env: gitEnvironment(), stdio: 'pipe', maxBuffer: 8 * 1024 * 1024 });
  assert.ok(listed.length > 1024 * 1024, `the job branch listing is ${listed.length} bytes`);
  assert.deepEqual(await start(), { code: 0, launches: 1, lines: [] });
});

// new behaviour: card #609, criterion 3. Oracle: the plan's `follow-main --project` rule, an exit 7 where any known worker holds a
// record of that project or the worker it is placed on is unknown, and its two hold lines; the cause of an unknown worker is
// shown as <cause>. Recurring cost: one Home and clone, and five follow-main runs in process over real Git, no network.
test("609 coordinator home: a project's follow-main holds on its own worker jobs and its placed worker only", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const enrolled = enrolledRepository(t, 'enrolled');
  const home = enrolledHome([enrolled]);
  const localOid = pinGit(enrolled, 'rev-parse', 'refs/heads/main');
  const fetchedOid = advanceMain(enrolled, 'M2');
  const git = (args) => execFileSync('git', args, { cwd: enrolled, env: gitEnvironment(), encoding: 'utf8', stdio: 'pipe' });
  const OWN_JOB = 'Root update held: a job of project enrolled is live or retained in terminal worker/t21 on worker worker.';
  /** @type {Record<string, { placedOn: string, record?: string, disconnected?: true, held?: string }>} */
  const rows = {
    'its placed worker unknown': { placedOn: 'worker', disconnected: true, held: 'Root update held: worker worker is unknown: <cause>.' },
    'its own retained record on its placed worker': { placedOn: 'worker', record: 'R_enrolled', held: OWN_JOB },
    'its own retained record on a worker it is no longer placed on': { placedOn: 'spare', record: 'R_enrolled', held: OWN_JOB },
    "another project's record on its placed worker": { placedOn: 'worker', record: 'R_other' },
    'placed on this machine beside an unknown worker': { placedOn: 'local', disconnected: true },
  };
  const outcomes = {};
  const expected = {};
  const reports = [];
  for (const [row, { placedOn, record, disconnected, held }] of Object.entries(rows)) {
    pinGit(enrolled, 'reset', '--hard', localOid);
    const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [], null, enrolled), pages: [] });
    job.machines = disconnected ? [{ name: 'worker', state: 'needs_login' }, CONNECTED[1]] : CONNECTED;
    if (record) addWorkerJob(job, 'worker/t21', record);
    // Held in a variable first, since the worker options are new options of followMain.
    const options = { root: enrolled, coordinatorRoot: home, herdrApp: job.herdrApp, hc: job.hc, parent: 't0', capLock: (work) => work(), git,
      print: (line) => job.lines.push(line), platform: /** @type {const} */ ('linux'), localOid, fetchedOid,
      fleet: () => ({ workers: new Map([['worker', 5], ['spare', 5]]), homes: new Map(), placement: new Map([['enrolled', placedOn]]) }),
      workerReads: { hc: () => job.hc, clock: () => 0 }, project: { name: 'enrolled', repositoryId: 'R_enrolled' } };
    const code = await followMain(options);
    const said = job.lines.join('\n');
    reports.push(`${row}: ${said}`);
    outcomes[row] = { code, tip: pinGit(enrolled, 'rev-parse', 'refs/heads/main') === fetchedOid ? 'fetched' : 'local',
      held: code === 7 ? said.replace(/(?<= is unknown: )[^\n]+(?=\.$)/, '<cause>') : undefined,
      workerListings: job.calls.filter((args) => args.join(' ') === WORKER_LISTING).length };
    expected[row] = { code: held ? 7 : 0, tip: held ? 'local' : 'fetched', held, workerListings: 1 };
  }
  assert.deepEqual(outcomes, expected, reports.join('\n'));
});

// new behaviour: card #609, criteria 3 and 4. Oracle: the plan's rule for a local start while a drain is owed, that a known
// worker's record depending on the changing root pauses it, an unknown worker does not, and a start owing no drain reads no
// worker. Recurring cost: one Home and clone, and ten starts in process over real Git, no network.
test('609 coordinator home: a worker job record pauses fresh starts during a contract or list drain, and an unknown worker does not', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const enrolled = enrolledRepository(t, 'enrolled');
  const home = enrolledHome([enrolled]);
  const homeOrigin = `https://github.com/${ENROLLED_OWNER}/home.git`;
  pinGit(home, 'remote', 'add', 'origin', homeOrigin);
  const listPath = join(home, '.agents', 'home-projects.json');
  // The Home's list of `enrolled` and `sibling`, a second project with no Herdr space, each on board 7 unless `boards` names another.
  const entry = JSON.parse(readFileSync(listPath, 'utf8')).projects[0];
  const listWith = (boards) => JSON.stringify({ projects: [entry, { ...entry, name: 'sibling', path: join(dirname(enrolled), 'sibling'),
    repository: `${ENROLLED_OWNER}/sibling`, repositoryId: 'R_sibling' }].map((each) => ({ ...each, board: { ...each.board, project: boards[each.name] ?? 7 } })) });
  writeFileSync(listPath, listWith({}));
  const homeCommit = (path, text) => () => {
    mkdirSync(dirname(join(home, path)), { recursive: true });
    writeFileSync(join(home, path), text);
    pinGit(home, 'add', path);
    pinGit(home, 'commit', '-m', `Change ${path}`);
  };
  const { localOid: homeLocal, fetchedOid: sharedContract } = homeRootBehind(home, homeCommit('.claude/settings.json', '{}\n'));
  // Each later change is made on the Home's local main, which homeRootBehind leaves the checkout at.
  const fetchedAfter = (commit) => {
    commit();
    const oid = pinGit(home, 'rev-parse', 'refs/heads/main');
    pinGit(home, 'reset', '--hard', homeLocal);
    return oid;
  };
  const homeContract = fetchedAfter(homeCommit('scripts/lib/herdr-cleanup.mjs', '// cleanup\n'));
  const ownList = fetchedAfter(homeCommit('.agents/home-projects.json', listWith({ enrolled: 9 })));
  const siblingList = fetchedAfter(homeCommit('.agents/home-projects.json', listWith({ sibling: 9 })));
  const ordinary = fetchedAfter(homeCommit('notes.txt', 'M2\n'));
  const projectLocal = oweContractDrain(enrolled);
  const projectContract = pinGit(enrolled, 'rev-parse', 'refs/remotes/origin/main');

  const world = deliveryWorld(t);
  const deliveryState = { platform: 'linux', accountHome: join(world.scratch, 'account'), lockRoot: world.lockRoot, watchStateDir: world.watchStateDir };
  const settings = settingsText({ coordinator: { model: 'sonnet', effort: 'high' } });
  /** @typedef {{ home: string, project?: string, ownCard?: true, stalls?: string, record?: string, pauses: boolean, readsWorkers?: false, startedBeforeStall?: true }} DrainRow */
  /** @type {Record<string, DrainRow>} */
  const rows = {
    'a Home shared-contract change': { home: sharedContract, pauses: true },
    'a Home-contract change': { home: homeContract, pauses: true },
    "a Home shared-contract change, for the Home's own card": { home: sharedContract, ownCard: true, pauses: true },
    "a Home-contract change, for the Home's own card": { home: homeContract, ownCard: true, pauses: true },
    "the project's own shared-contract change": { home: homeLocal, project: projectContract, pauses: true },
    "a list change to the record's project": { home: ownList, pauses: true },
    'a Home-contract change with the first worker stalled and the record on the second': { home: homeContract, stalls: 'worker/t22', record: 'spare/t21',
      pauses: true, startedBeforeStall: true },
    'a Home-contract change whose only worker times out': { home: homeContract, stalls: 'worker/t21', pauses: false },
    'a list change to a sibling project': { home: siblingList, pauses: false },
    'an ordinary change': { home: ordinary, pauses: false, readsWorkers: false },
  };
  const outcomes = {};
  const expected = {};
  const reports = [];
  for (const [row, { home: homeFetched, project = projectLocal, ownCard, stalls, record = 'worker/t21', pauses, readsWorkers = true, startedBeforeStall }] of Object.entries(rows)) {
    pinGit(home, 'update-ref', 'refs/remotes/origin/main', homeFetched);
    pinGit(enrolled, 'update-ref', 'refs/remotes/origin/main', project);
    const job = ownCard
      ? jobFixture({ root: home, pages: READY_BOARD(), spaces: [space('spproject1', 'home', [['tbjob5', 'job 5']], null, home)] })
      : homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled) });
    const names = [...new Set([stalls, record].filter((address) => address !== undefined).map((address) => address.split('/')[0]))];
    job.machines = names.map((name) => ({ name, state: 'connected' }));
    addWorkerJob(job, record, 'R_enrolled');
    if (stalls && stalls !== record) addWorkerJob(job, stalls);
    let clock = 10_000;
    const started = [];
    let startedAtStall;
    // The bounded runner: the stalled read ends at its limit on the fake clock, on a later turn of the event loop, so every read
    // made beside it has started by then.
    const bounded = (ms) => async (args) => {
      if (args[0] === 'get') started.push(args[1]);
      if (args[0] !== 'get' || args[1] !== stalls) return job.hc(args);
      await new Promise((resolve) => { setImmediate(resolve); });
      startedAtStall = [...started];
      clock += ms;
      throw new Error(`hc ${args.join(' ')} timed out after ${ms} ms`);
    };
    const rawGh = (args) => (args[0] === 'repo' && args.at(-1) === homeOrigin
      ? JSON.stringify({ id: 'R_home', nameWithOwner: `${ENROLLED_OWNER}/home`, defaultBranchRef: { name: 'main' } }) : job.tracker.options.rawGh(args));
    const [root, origin] = ownCard ? [home, homeOrigin] : [enrolled, `https://github.com/${ENROLLED_OWNER}/enrolled.git`];
    const code = await job.start(5, { ...(!ownCard && { coordinatorRoot: home, repository: `${ENROLLED_OWNER}/enrolled` }),
      git: realRefsGit(root, gitFor(settings, [], { root, origin })), rawGh, deliveryState,
      fleet: () => ({ cap: 5, workers: new Map(names.map((name) => [name, 5])), placement: new Map() }),
      workerReads: { hc: bounded, clock: () => clock } });
    const said = job.lines.join('\n');
    reports.push(`${row}: ${said}`);
    outcomes[row] = { code, paused: said.includes(FRESH_STARTS_PAUSE), launches: job.runs().length,
      workerListings: job.calls.filter((args) => args.join(' ') === WORKER_LISTING).length,
      ...(startedBeforeStall && { startedBeforeStall: startedAtStall?.includes(record) ?? false }) };
    expected[row] = { code: pauses ? 1 : 0, paused: pauses, launches: pauses ? 0 : 1, workerListings: readsWorkers ? 1 : 0,
      ...(startedBeforeStall && { startedBeforeStall }) };
  }
  assert.deepEqual(outcomes, expected, reports.join('\n'));
});

// new behaviour: card #577. Oracle: its criterion that a local start of a Home project refuses a card held by a visible worker
// job record or an unresolved launch journal and leaves a setup without workers as it was, the plan's journal file name, mode,
// fields and refusal lines, and journal files written here by hand. In process: one Home and clone, and one start for each row.
test('ANTI-REGRESSION: 577 coordinator home: a local start refuses a card a launch journal or a worker record holds', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const enrolled = enrolledRepository(t, 'enrolled');
  const home = enrolledHome([enrolled]);
  const main = pinGit(home, 'rev-parse', 'refs/heads/main');
  const stateFolder = join(home, '.git', 'launch-state');
  const journalPath = (repositoryId = 'R_enrolled', card = 5) => join(stateFolder, `launch-${createHash('sha256').update(repositoryId).digest('hex')}-${card}.json`);
  const journal = JSON.stringify({ version: 1, project: 'enrolled', worker: 'worker', workerHome: '/home/worker/home', name: 'enrolled-job-5',
    labels: { 'fabraik.role': 'job', 'fabraik.repository': 'R_enrolled', 'fabraik.card': '5' }, argv: ['/usr/bin/env', 'claude'], startedAt: RUN_AT });
  const writeJournal = ({ path = journalPath(), text = journal, mode = 0o600 } = {}) => {
    mkdirSync(stateFolder, { recursive: true, mode: 0o700 });
    writeFileSync(path, text);
    chmodSync(path, mode);
  };
  const scope = { 'fabraik.space': 'spenrolled', 'herdr.space': 'spenrolled', 'herdr.tab': 'tbprojjob5' };
  const ownRecord = (job, address) => {
    Object.assign(job.terminals.at(-1), { cwd: enrolled, name: 'enrolled-job-5' });
    Object.assign(job.details[address], { cwd: enrolled, name: 'enrolled-job-5' });
  };
  // Card 5's finished job kept at `address` with its session, which a start resumes where nothing holds the card.
  const kept = (job, address) => {
    addKept(job, address, 5, 'finished', { ...keptLabels(5), ...scope, 'fabraik.repository': 'R_enrolled' });
    ownRecord(job, address);
    launchesReplacement(job, 't20', { ...workflowLabels(main), ...scope, 'fabraik.repository': 'R_enrolled' });
  };
  // Card 5's job on the worker, its record under the label of the space `space`.
  const workerRecord = (job, space, state) => {
    job.addJob('worker/t9', 5, 'claude', 'working', { 'fabraik.space': space, 'fabraik.repository': 'R_enrolled' });
    if (state === 'live') return;
    job.terminals.at(-1).state = state;
    Object.assign(job.details['worker/t9'], { state, foreground: null, status: null });
  };
  // A start of card 5 with the project on this machine and the lead file naming `workers`, and what it did. `onList` answers
  // the list that carries the repository label in place of the fake's reply.
  /** @typedef {{ workers?: string[], options?: object, branches?: number[], pages?: unknown, arrange?: (job: ReturnType<typeof homeJobFixture>) => void, atLock?: () => void, onList?: (reply: { code: number, stdout: string, stderr: string }) => unknown }} Setup */
  /** @param {Setup} setup */
  const start = async ({ workers = ['worker'], options = {}, branches, pages, arrange, atLock, onList }) => {
    rmSync(stateFolder, { recursive: true, force: true });
    const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled), branches, pages });
    job.machines = workers.map((name) => ({ name, state: 'connected' }));
    arrange?.(job);
    let locks = 0;
    const lists = [];
    const limits = [];
    const bounded = (ms) => async (args) => {
      const reply = await job.hc(args);
      if (!args.some((word) => word.startsWith('fabraik.repository='))) return reply;
      limits.push(ms);
      return onList ? onList(reply) : reply;
    };
    const code = await job.start(5, { coordinatorRoot: home, repository: `${ENROLLED_OWNER}/enrolled`,
      fleet: () => ({ cap: 5, workers: new Map(workers.map((name) => [name, 5])), homes: new Map(), placement: new Map() }),
      workerReads: { hc: bounded, clock: () => 0 },
      capLock: (work) => {
        locks += 1;
        atLock?.();
        return work();
      },
      ...options });
    for (const args of job.calls) if (args[0] === 'ls' && args.some((word) => word.startsWith('fabraik.repository='))) lists.push(args.join(' '));
    return { job, code, lines: job.lines, locks, lists, limits };
  };
  const changes = (job) => [...job.calls.filter(([verb]) => ['run', 'send', 'label', 'kill'].includes(verb)).map((args) => args.slice(0, 2).join(' ')),
    ...job.app.filter(([, command]) => command === 'tab.new').map(() => 'tab.new')];

  const REMOVED = 'Card 5 not started: the earlier launch was settled while the start waited; start the card again.';
  const INCOMPLETE = 'Card 5 not started: the job list for the card is incomplete; start the card again.';
  const unreadable = () => `Card 5 not started: an earlier launch is unresolved: its journal cannot be read. Nothing was started. The journal is ${journalPath()}.`;
  const unresolved = (found) => `Card 5 not started: an earlier launch on worker worker is unresolved: ${found}. Nothing was started. The journal is ${journalPath()}.`;
  const GONE = () => unresolved('the project is no longer placed there');

  /** @type {Record<string, Setup & { write?: { text?: string, mode?: number }, link?: boolean, said?: () => string }>} */
  const held = {
    'held by a journal, with no worker in the lead file': { workers: [] },
    "held by a journal, the project on this machine and the worker's live record under this space's label": {
      arrange: (job) => workerRecord(job, 'spenrolled', 'live') },
    'held by a journal that is not JSON': { write: { text: '{' }, said: unreadable },
    'held by a journal of mode 0644': { write: { mode: 0o644 }, said: unreadable },
    'held by a journal that is a symbolic link': { link: true, said: unreadable },
    'held by a journal of another version': { write: { text: journal.replace('"version":1', '"version":2') }, said: unreadable },
    'held by a journal, with a stopped local job to continue': { pages: [leanBoardPage([issue(5, { status: 'In progress' })])], branches: [5],
      arrange: (job) => {
        job.addJob('t15', 5, 'claude', 'done', { 'fabraik.stopped': 'overload', 'fabraik.space': 'spenrolled', 'fabraik.repository': 'R_enrolled' });
        ownRecord(job, 't15');
      } },
    'held by a journal, with a local job to resume': { branches: [5], options: resumeOptions('file'), arrange: (job) => kept(job, 't11') },
    'held by a journal, on an automatic start': { options: { automatic: { recheck: async () => {}, reserve: async () => {}, confirm: async () => {} } } },
  };
  for (const [row, { write, link, said = GONE, ...setup }] of Object.entries(held)) {
    await t.test(row, async () => {
      let bytes;
      const { job, code, lines, locks } = await start({ ...setup, arrange: (made) => {
        setup.arrange?.(made);
        if (link) {
          const target = join(stateFolder, 'linked.json');
          writeJournal({ path: target });
          symlinkSync(target, journalPath());
        } else writeJournal(write);
        bytes = readFileSync(journalPath(), 'utf8');
      } });
      assert.deepEqual({ code, lines, locks, hc: job.calls, herdrApp: job.app, tracker: job.tracker.log.calls, journal: existsSync(journalPath()) && readFileSync(journalPath(), 'utf8') },
        { code: 1, lines: [said()], locks: 1, hc: [], herdrApp: [], tracker: [], journal: bytes });
    });
  }

  await t.test('two reads disagree: the journal is removed as the lock is taken', async () => {
    const { job, code, lines } = await start({ arrange: () => writeJournal(), atLock: () => rmSync(journalPath()) });
    assert.deepEqual({ code, lines, hc: job.calls, herdrApp: job.app, tracker: job.tracker.log.calls },
      { code: 1, lines: [REMOVED], hc: [], herdrApp: [], tracker: [] });
  });
  await t.test('two reads disagree: the journal is written after the early check, by the board read', async () => {
    const { job, code, lines } = await start({ options: { readBoard: () => { writeJournal(); } } });
    assert.deepEqual({ code, lines, changes: changes(job), journal: existsSync(journalPath()) && readFileSync(journalPath(), 'utf8') },
      { code: 1, lines: [unresolved('another start wrote it while this one waited')], changes: [], journal });
  });

  const alreadyHas = (found) => `Card 5 not started: it already has ${found}; nothing was started.`;
  /** @type {Record<string, Setup & { said: string }>} */
  const refused = {
    "refused by a record: a live worker job under another space's label": {
      arrange: (job) => workerRecord(job, 'spworker', 'live'), said: alreadyHas('worker/t9, which is live') },
    "refused by a record: a finished worker job under another space's label": {
      arrange: (job) => workerRecord(job, 'spworker', 'finished'), said: alreadyHas('worker/t9, which has finished') },
    'refused by a record: the new list hides a finished record': { said: INCOMPLETE,
      onList: (reply) => ({ ...reply, stdout: JSON.stringify({ ...JSON.parse(reply.stdout), hidden_finished: 1 }) }) },
    'refused by a record: the new list gives a record a state other than live or finished': { said: INCOMPLETE,
      arrange: (job) => workerRecord(job, 'spworker', 'lost') },
    'refused by a record: the new list times out': { said: INCOMPLETE,
      onList: () => { throw new Error('hc ls timed out after 2000 ms'); } },
    "refused by a record: a finished worker job under this space's label, with no worker in the lead file": { workers: [], branches: [5],
      options: resumeOptions('file'), arrange: (job) => kept(job, 'worker/t9'), said: alreadyHas('worker/t9, which has finished') },
  };
  for (const [row, { said, ...setup }] of Object.entries(refused)) {
    await t.test(row, async () => {
      const { job, code, lines } = await start(setup);
      assert.deepEqual({ code, lines, changes: changes(job) }, { code: 1, lines: [said], changes: [] });
    });
  }

  /** @type {Record<string, Setup>} */
  const starts = {
    "starts beside another card's journal": { arrange: () => writeJournal({ path: journalPath('R_enrolled', 6) }) },
    "starts beside another repository's journal": { arrange: () => writeJournal({ path: journalPath('R_sibling') }) },
    'starts beside a worker that needs a login, its list complete': { arrange: (job) => { job.machines = [{ name: 'worker', state: 'needs_login' }]; } },
  };
  for (const [row, setup] of Object.entries(starts)) {
    await t.test(row, async () => {
      const { job, code, lines } = await start(setup);
      assert.deepEqual({ code, launches: job.runs().length }, { code: 0, launches: 1 }, lines.join('\n'));
    });
  }

  await t.test('the new list: with a worker in the lead file, one list of the card within 2 seconds', async () => {
    const { code, lines, lists, limits } = await start({});
    assert.deepEqual({ code, lists, limits },
      { code: 0, lists: ['ls --label fabraik.role=job --label fabraik.repository=R_enrolled --label fabraik.card=5 --all --json'], limits: [2_000] }, lines.join('\n'));
  });
  await t.test('the new list: with no worker in the lead file, none', async () => {
    const { code, lines, lists } = await start({ workers: [] });
    assert.deepEqual({ code, lists }, { code: 0, lists: [] }, lines.join('\n'));
  });
});

// new behaviour: card #577. Oracle: its criteria 1 and 3, the live probe's space, tab and launch commands, the marks a worker's claim
// requires, the local launch's labels and words, and the flags the card omits. In process: one Home and clone; the second start
// reuses the worker space the first one opened.
test('ANTI-REGRESSION: 577 coordinator home: a placed start launches one natively parented Claude job on the worker', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const world = placedWorld(t);
  // What one start did, each of its launches in placedLaunch's parts.
  const outcome = (job, { code, lines, events, unbounded }, card) => {
    const inLock = lockedEvents(events);
    return { code, lines, created: events.filter(({ tool, args }) => tool === 'herdr-app' && args[0] !== 'ls').map(({ args }) => args),
      launches: events.filter(({ tool, args }) => tool === 'hc' && args[0] === 'run').map(({ args }) => launchedAs(args)),
      workerCommands: events.filter(({ tool }) => tool === 'exec').map(({ args }) => args.join(' ')),
      prepares: countOf(events, 'prepare'), heldLock: countOf(inLock, 'prepare') + countOf(inLock, 'exec'),
      unbounded, trackerWrites: placedWrites(job), journal: readJournal(world, card) };
  };
  const expected = ({ card = 5, address = 'worker/t91', created = /** @type {string[][]} */ ([]), ...choice }) => {
    const { words, labels, argv } = placedLaunch(world, { card, ...choice });
    return { code: 0, lines: [`Card ${card}'s job session enrolled-job-${card} is running in tab job ${card} on worker worker at ${address}, requesting model ${labels['fabraik.model']} at effort ${labels['fabraik.effort']}.`],
      created, launches: [{ words, labels: labelWords(labels), argv }],
      workerCommands: [`exec --on worker --json --timeout 30 -- claude --version`, `exec --on worker --json --timeout 30 -- ${WORKER_LOGIN_READ}`],
      prepares: 1, heldLock: 0, unbounded: [], trackerWrites: [], journal: undefined };
  };
  const newSpace = [['do', 'space.new', '--name', 'enrolled', '--folder', WORKER_CLONE, '--tab', 'job 5', '--machine', 'worker', '--focus', 'false']];
  // A space of this machine may have the text of the worker's folder.
  const job = placedJob(world, { others: [space('spsame', 'enrolled', [], null, WORKER_CLONE)] });

  await t.test("card 5 with a chosen model, beside a local space with the worker folder's text: the first worker space", async () => {
    const started = await startPlaced(world, job, { options: { jobChoice: { model: 'opus', effort: 'medium', runtime: 'claude' } } });
    assert.deepEqual(outcome(job, started, 5), expected({ model: 'opus', effort: 'medium', created: newSpace }));
  });
  await t.test('card 6 with no choice: a new tab of that space', async () => {
    const started = await startPlaced(world, job, { card: 6 });
    assert.deepEqual(outcome(job, started, 6), expected({ card: 6, address: 'worker/t92', space: 'spnew', tab: 'tb-job-6',
      created: [['do', 'tab.new', '--space', 'worker/spnew', '--name', 'job 6', '--folder', WORKER_CLONE, '--focus', 'false', '--mod', 'help']] }));
  });
  await t.test('card 5 with an empty tab job 5 in the worker space: that tab', async () => {
    const waiting = placedJob(world, { others: [workerSpace('spclone', WORKER_CLONE, [workerJobTab('tbjob5')])] });
    assert.deepEqual(outcome(waiting, await startPlaced(world, waiting), 5), expected({ space: 'spclone', tab: 'tbjob5' }));
  });
  await t.test('card 5 under a Codex Coordinator: Claude Code still', async () => {
    const under = placedJob(world);
    under.details.t0 = { ...liveRecord({ foreground: 'codex', argv: ['/usr/bin/env', 'codex'] }), address: 't0', cwd: world.home };
    assert.deepEqual(outcome(under, await startPlaced(world, under), 5), expected({ created: newSpace }));
  });
});

// new behaviour: card #817. Oracle: the plan's launch words, and the older commit recorded here before the start as the worker Home's HEAD.
test('ANTI-REGRESSION: 817 placed start: the launch carries the worker HEAD preparation confirmed beside its own workflow commit', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const world = placedWorld(t);
  const homeCommit = pinGit(world.home, 'rev-parse', 'HEAD^');
  const { code, lines, events } = await startPlaced(world, placedJob(world), { prepared: [preparedLine(5, world.commit, { homeMain: homeCommit })] });
  const { words, labels, argv } = placedLaunch(world, { homeCommit });
  assert.deepEqual({ code, lines, launches: events.filter(({ tool, args }) => tool === 'hc' && args[0] === 'run').map(({ args }) => launchedAs(args)) },
    { code: 0, lines: [LAUNCHED], launches: [{ words, labels: labelWords(labels), argv }] });
});

// New behaviour: #763, L25, L37 and L69. Both checks see the environment the worker was actually given.
test('ANTI-REGRESSION: 763 a placed job claims and publishes only its own reviewed branch', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const world = placedWorld(t);
  const { code, lines, events } = await startPlaced(world, placedJob(world));
  assert.equal(code, 0, lines.join('\n'));
  const launch = launchedAs(events.find(({ tool, args }) => tool === 'hc' && args[0] === 'run')?.args);
  assert.ok(launch);
  const claude = launch.argv.indexOf('claude');
  assert.equal(launch.argv[0], '/usr/bin/env');
  assert.ok(claude > 1);
  /** @type {NodeJS.ProcessEnv} */
  const launched = Object.fromEntries(launch.argv.slice(1, claude).map((word) => {
    const at = word.indexOf('=');
    assert.ok(at > 0);
    return [word.slice(0, at), word.slice(at + 1)];
  }));
  assert.deepEqual(workerMarks(launched), { login: 'owner', commit: world.commit });
  assert.deepEqual([launched.PRE_APPROVED_RUN_SESSION, launched.PRE_APPROVED_RUN_CARD, launched.PRE_APPROVED_RUN_REPO, launched.FABRAIK_COORDINATED_JOB],
    [RUN_AT, '5', 'R_enrolled', '1']);

  const worktree = join(world.home, 'worktrees', 'enrolled', 'job-5');
  pinGit(world.enrolled, 'worktree', 'add', '-b', 'job/5', worktree);
  const head = pinGit(worktree, 'rev-parse', 'HEAD');
  const base = 'a11ce5ed'.repeat(5);
  const repository = `${ENROLLED_OWNER}/enrolled`;
  const origin = `https://github.com/${repository}.git`;
  const entry = { path: worktree, head, branch: 'refs/heads/job/5', repository };
  const review = join(world.home, '.claude', 'worklog', 'enrolled', `job_5-review-${head}`);
  const receipt = WAKE_RECEIPT.replace(/head=\S+/, `head=${head}`);
  const clear = [
    '## Not done', '', 'Nothing', '', '## Merge Danger', '', 'Undo: easy, a later commit reverts it.', 'Reach: narrow, one file.', '',
    '## Evidence', '', 'no visual change', '', 'Passed: focused tests.', receipt, 'Failed: none', 'Untested: none', `Reviewed commit: ${head}`, '',
    '## Review', '', 'Review: tier=code rounds=1 raised=0 fixed=0 dismissed=0 deferred=0', '',
  ].join('\n');
  mkdirSync(review, { recursive: true });
  writeFileSync(join(review, 'body.md'), clear);

  // The clone redirects origin to disk. Stand in for external reads here since importing unsafe-git.test runs its suite.
  /** @type {string[]} */
  const unexpected = [];
  const unread = (call) => {
    unexpected.push(call);
    throw new Error(`unexpected read: ${call}`);
  };
  const git = (args, cwd) => {
    const call = args.join(' ');
    if (cwd !== worktree) return unread(`git in ${cwd}: ${call}`);
    if (call === 'remote get-url origin' || call === 'remote get-url --push --all origin') return `${origin}\n`;
    if (call === 'symbolic-ref --quiet --short HEAD') return 'job/5\n';
    if (call === 'rev-parse --show-toplevel') return `${worktree}\n`;
    if (call === 'rev-parse HEAD') return `${head}\n`;
    if (call === '--no-replace-objects rev-parse --verify --quiet refs/remotes/origin/main^{commit}') return `${base}\n`;
    if (args[0] === '--no-replace-objects' && args[1] === 'ls-tree') return `100644 ${'e'.repeat(40)} .agents/factory-settings.json\n`;
    if (call === 'config --get-all remote.origin.push') throw Object.assign(new Error('unset'), { status: 1 });
    return unread(`git ${call}`);
  };
  const id = 'R_enrolled';
  const pullRequest = { number: 12, state: 'OPEN', headRefName: 'job/5', baseRefName: 'main', headRepository: { id }, isCrossRepository: false,
    headRefOid: head, baseRefOid: base, isDraft: false, autoMergeRequest: null, isInMergeQueue: false, isMergeQueueEnabled: false };
  const empty = { pageInfo: { hasNextPage: false }, nodes: [] };
  const issue = { state: 'OPEN', title: 'Enrolled job', lastEditedAt: null, labels: empty, comments: empty };
  const plainReady = 'gh pr ready 12';
  const judge = (command, env = launched, body = clear) => {
    const exec = (args) => {
      const call = args.join(' ');
      if (call === `repo view --json id,nameWithOwner,defaultBranchRef -- ${origin}`) return JSON.stringify({ id, nameWithOwner: repository, defaultBranchRef: { name: 'main' } });
      if (call === 'repo view --json id') return JSON.stringify({ id });
      if (call === 'pr view 12 --json body') return JSON.stringify({ body });
      if (call === `api repos/${repository}/commits/${head}/status?per_page=100`) return JSON.stringify({ sha: head, total_count: 0, statuses: [] });
      if (call.startsWith('api graphql -f ') && args.slice(4, 9).join(' ') === `-f owner=${ENROLLED_OWNER} -f name=enrolled -F`) {
        if (args[9] === 'number=12' && args[3].includes('pullRequest(')) return JSON.stringify({ data: { repository: { id, pullRequest } } });
        if (args[9] === 'number=5' && args[3].includes('issue(')) return JSON.stringify({ data: { viewer: { login: 'owner' }, repository: { id, issue } } });
      }
      return unread(`gh ${call}`);
    };
    const { PRE_APPROVED_RUN_SESSION: start, PRE_APPROVED_RUN_CARD: boundCard, PRE_APPROVED_RUN_REPO: repositoryId } = env;
    const bound = repositoryId === undefined ? undefined : { repositoryId, worktree: () => worktree };
    const preApproved = start === undefined ? null : { start, boundCard, coordinated: env.FABRAIK_COORDINATED_JOB === '1', bound, env, git, exec };
    const checkout = { cwd: command.startsWith('git push') || command === plainReady ? worktree : world.home, isRootCheckout: (dir) => dir === world.home };
    return blockReason(command, checkout, { preApproved, env, homeJobs: () => [entry], publication: { git, exec } });
  };

  const push = 'git push -u origin job/5';
  const draft = `gh pr create --repo github.com/${repository} --head job/5 --base main --draft --title Change --body-file body.md`;
  const ready = `gh pr ready --repo github.com/${repository} 12`;
  const merge = `gh pr merge --squash --delete-branch --match-head-commit ${head} --repo github.com/${repository} 12`;
  const allowed = { push: judge(push), draft: judge(draft), ready: judge(ready), merge: judge(merge) };
  const refused = {
    host: judge(push, { ...launched, GH_HOST: 'github.example.com' }),
    directMain: judge('git push origin HEAD:main'),
    plainReady: judge(plainReady),
    uncoordinated: judge(push, { ...launched, FABRAIK_COORDINATED_JOB: undefined }),
    missingCard: judge(push, { ...launched, PRE_APPROVED_RUN_CARD: undefined }),
    missingRepo: judge(push, { ...launched, PRE_APPROVED_RUN_REPO: undefined }),
    missingSession: judge(ready, { ...launched, PRE_APPROVED_RUN_SESSION: undefined }),
    repo: judge(push, { ...launched, GH_REPO: 'other/project' }),
    inlineHost: judge(`GH_HOST=github.com ${ready}`),
    inlineRepo: judge(`GH_REPO=other/project ${draft}`),
    origin: judge(ready.replace(repository, 'other/project')),
    binding: judge(push, { ...launched, PRE_APPROVED_RUN_REPO: 'R_other' }),
    branch: judge('git push origin job/6'),
    pin: judge(merge.replace(head, base)),
    review: judge(merge, launched, clear.replace(`Reviewed commit: ${head}`, `Reviewed commit: ${base}`)),
    missingLogin: judge(push, { ...launched, FABRAIK_ADMITTED_LOGIN: undefined }),
    missingCommit: judge(push, { ...launched, FABRAIK_ADMITTED_HOME_COMMIT: undefined }),
    unmarked: judge(push, { ...launched, FABRAIK_ADMITTED_LOGIN: undefined, FABRAIK_ADMITTED_HOME_COMMIT: undefined }),
  };
  assert.deepEqual(unexpected, []);
  for (const reason of [
    refused.host, refused.missingLogin, refused.missingCommit, refused.unmarked,
    refused.directMain, refused.plainReady, refused.uncoordinated, refused.missingCard, refused.missingRepo,
  ]) assert.match(reason, /publishes nothing with GH_HOST set/);
  assert.match(refused.missingSession, /act only on this repository/);
  assert.match(refused.repo, /publishes nothing with GH_REPO set/);
  assert.match(refused.inlineHost, /command naming GH_HOST/);
  assert.match(refused.inlineRepo, /command naming GH_REPO/);
  assert.deepEqual(allowed, { push: '', draft: '', ready: '', merge: '' });
  assert.match(refused.origin, /exactly one home job worktree with that origin/);
  assert.match(refused.binding, /only in its bound origin repository/);
  assert.match(refused.branch, /pushes only its own branch job\/5 to origin/);
  assert.match(refused.pin, /exactly one home job worktree with that origin/);
  assert.match(refused.review, /the review covered .*Check the published body of pull request #12/);
});

// new behaviour: card #577. Oracle: its criteria 1 and 2, the plan's order, refusal lines and time limits, Herdr's error kinds, and the
// refusal captured from a real `hc run`. A cause the plan gives no words for is shown as <cause>. In process: one start for each row,
// over one Home and clone but for the rows that change the Home.
// existing behaviour: card #839, criterion 2, for the rows whose own list holds a peer's record.
test('ANTI-REGRESSION: 577 coordinator home: a placed start proves the worker first and journals before it launches', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const shared = placedWorld(t);
  const refusal = (cause, card = 5) => `Card ${card} not started: ${cause}`;
  const NOT_READY = refusal('worker worker is not ready for project enrolled: <cause>.');
  const ANY_CAUSE = refusal('<cause>.');
  const NOT_STARTABLE = 'Card 5 is not a startable Ready card.';
  const UNREADABLE_REPLY = refusal('worker worker could not prepare the job: unreadable-reply.');
  const NOT_FRESH = refusal('it already has a branch, a worktree or a draft pull request, and a job on a worker is only started fresh.');
  const CLAUDE_ONLY = refusal('a job on a worker runs Claude Code only.');

  /** @typedef {PlacedOptions & { said: string, world?: () => PlacedWorld, fixture?: Partial<Parameters<typeof homeJobFixture>[0]>, arrange?: (job: HomeJob, world: PlacedWorld) => void }} RefusedRow */
  // The lines of a start with the cause of `said` left out where the plan fixes no words for it.
  const comparable = (lines, said) => {
    if (said === ANY_CAUSE) return lines.map((line) => line.replace(/^(Card 5 not started: ).+$/, '$1<cause>.'));
    if (said === NOT_READY) return lines.map((line) => line.replace(/(?<=is not ready for project enrolled: ).+(?=\.$)/, '<cause>'));
    return lines.map((line) => line.replace(/(?<=^Card 5 not started: worker worker is unknown: )[^;]+(?=;)|(?<=change drains in the home [^;]+; ).+$/, '<cause>'));
  };
  // `secret` is whether any line holds the text a row puts in a tool's own error.
  /** @param {RefusedRow} row */
  const refuse = async ({ said, world: make, fixture, arrange, ...options }) => {
    const world = make?.() ?? shared;
    const job = placedJob(world, fixture);
    arrange?.(job, world);
    const { code, lines, events } = await startPlaced(world, job, options);
    return { code, lines: comparable(lines, said), secret: lines.some((line) => line.includes('sk-SECRET')), locks: countOf(events, 'lock'), prepares: countOf(events, 'prepare'), changes: placedChanges(events, job), journal: readJournal(world, options.card) };
  };

  // A Home whose fetched main changes a workflow contract its own main lacks, with a retained job that depends on it.
  const drainingWorld = () => {
    const world = placedWorld(t);
    mkdirSync(join(world.home, '.claude'), { recursive: true });
    writeFileSync(join(world.home, '.claude', 'settings.json'), '{}\n');
    pinGit(world.home, 'add', '.claude/settings.json');
    pinGit(world.home, 'commit', '-m', 'Change a shared contract');
    pinGit(world.home, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    pinGit(world.home, 'reset', '--hard', world.commit);
    return world;
  };
  const drainWorld = drainingWorld();
  const codexWorld = placedWorld(t, settingsText({ runtimes: ['codex'] }));
  const boardWorld = placedWorld(t);
  const listPath = join(boardWorld.home, '.agents', 'home-projects.json');
  const list = JSON.parse(readFileSync(listPath, 'utf8'));
  list.projects[0].board.project = 8;
  writeFileSync(listPath, JSON.stringify(list));

  /** @type {Record<string, RefusedRow & { prepares?: number }>} */
  const outside = {
    'a Windows Coordinator': { said: refusal('a job on a worker cannot be started from Windows.'), options: { platform: 'win32' } },
    'Codex by its flag': { said: CLAUDE_ONLY, options: { runtimeOverride: 'codex' } },
    'Codex by its model': { said: CLAUDE_ONLY, options: { jobChoice: { model: 'gpt-5.5-codex', effort: 'high', runtime: 'codex' } } },
    'no login': { said: refusal('a job on a worker needs --login.'), options: { login: undefined } },
    'Claude not installed on fetched main': { world: () => codexWorld, said: 'Card 5 not started: the job runtime claude is not installed on fetched main' },
    'no Home path for the worker': { said: refusal('worker worker has no home in lead.json; set workers.worker.home.'), lead: () => ({ ...placedLead(), homes: new Map() }) },
    'a working list entry whose board differs from the committed one': { world: () => boardWorld,
      said: refusal("the home's project list holds an unreviewed change to project enrolled; commit it through review or undo it, then start the card again.") },
    'an open draft': { said: NOT_FRESH, gh: (args) => (args[0] === 'pr' && args.includes('--draft') ? JSON.stringify([{ number: 55, headRefName: 'job/5' }]) : undefined) },
    'a card in Backlog': { said: NOT_STARTABLE, fixture: { pages: [enrolledBoardPage([enrolledIssue(5, 'Backlog'), enrolledIssue(6)])] } },
    'a Ready card with a Needs owner: comment': { said: refusal('it carries a Needs owner: comment.'), fixture: { details: { 5: ['\n  Needs owner: which port?'] } } },
    'a Ready card whose comments cannot be read': { said: refusal('its owner comments could not be read.'), fixture: { details: { 5: { newest: ['Noted.'], older: 1 } } } },
    'an owed drain': { card: 6, world: () => drainWorld, said: `Card 6 not started: fresh starts pause while a workflow contract change drains in the home ${drainWorld.home}; <cause>`,
      arrange: (job, { home, commit }) => addRetained(job, 't11', retainedArgv([pinMark(home, commit)]), { ...workflowLabels(commit), 'fabraik.space': 'spenrolled', 'herdr.space': 'spenrolled', 'herdr.tab': 'tbprojjob5' }) },
    'preparation refused': { prepares: 1, said: refusal('worker worker could not prepare the job: home-changed.'),
      prepared: [JSON.stringify({ machine: 'worker', project: 'enrolled', runtime: 'claude', card: 5, ready: false, code: 'home-changed' })] },
    'two preparation lines': { prepares: 1, said: UNREADABLE_REPLY, prepared: [preparedLine(5, shared.commit), preparedLine(5, shared.commit)] },
    'a preparation reply for another card': { prepares: 1, said: UNREADABLE_REPLY, prepared: [preparedLine(6, shared.commit)] },
    'a preparation reply with another commit': { prepares: 1, said: UNREADABLE_REPLY, prepared: [preparedLine(5, 'd'.repeat(40))] },
    'no claude on the worker': { prepares: 1, said: NOT_READY, answers: { 'claude --version': { code: 127, stderr: 'claude: not found, token sk-SECRET' } } },
    'another login on the worker': { prepares: 1, said: NOT_READY, answers: { [WORKER_LOGIN_READ]: { stdout: 'someone-else\n' } } },
  };
  for (const [row, { prepares = 0, ...setup }] of Object.entries(outside)) {
    await t.test(`outside the lock: ${row}`, async () => {
      assert.deepEqual(await refuse(setup), { code: 1, lines: [setup.said], secret: false, locks: 0, prepares, changes: [], journal: undefined });
    });
  }

  // What a worker's record says of its workflow, by the cause it gives; `planted` is text no line may quote.
  const planted = 'sk-SECRET\nsecond line';
  /** @type {Record<string, { argv: string[], label: string }>} */
  const badWorkflows = {
    'a workflow root mark that names no commit': { argv: retainedArgv([`FABRAIK_WORKFLOW_ROOT=/store/${planted}`]), label: drainWorld.commit },
    'a workflow root mark that its fabraik.workflow label does not match': { argv: retainedArgv([pinMark(drainWorld.home, drainWorld.commit)]), label: planted },
    'a fabraik.workflow label but no workflow root mark': { argv: retainedArgv([]), label: planted },
    'a fabraik.workflow label that is no commit': { argv: ['claude'], label: planted },
  };
  for (const [cause, { argv, label }] of Object.entries(badWorkflows)) {
    await t.test(`outside the lock: a worker record that carries ${cause}`, async () => {
      const job = placedJob(drainWorld);
      addRetained(job, 'worker/t11', argv, { ...workflowLabels(label), 'fabraik.space': 'sphome' });
      const { code, lines, events } = await startPlaced(drainWorld, job, { card: 6 });
      assert.deepEqual({ code, printed: lines.length, cause: lines.some((line) => line.includes(`its record worker/t11 carries ${cause}`)),
        quoted: ['sk-SECRET', 'second line', '\n'].filter((text) => lines.join('').includes(text)),
        prepares: countOf(events, 'prepare'), changes: placedChanges(events, job), journal: readJournal(drainWorld, 6) },
      { code: 1, printed: 1, cause: true, quoted: [], prepares: 0, changes: [], journal: undefined }, lines.join(' | '));
    });
  }

  const githubGives = (fields) => JSON.stringify({ id: 'R_enrolled', nameWithOwner: `${ENROLLED_OWNER}/enrolled`, defaultBranchRef: { name: 'main' }, ...fields });
  const ANOTHER = refusal(`GitHub gives ${ENROLLED_OWNER}/enrolled another name or ID than the home's project list holds.`);
  /** @type {Record<string, { said: string, answer: () => string }>} */
  const identities = {
    'another ID': { said: ANOTHER, answer: () => githubGives({ id: 'R_other' }) },
    'another name': { said: ANOTHER, answer: () => githubGives({ nameWithOwner: `${ENROLLED_OWNER}/renamed` }) },
    'no answer': { said: ANY_CAUSE, answer: () => { throw new Error('gh: token sk-SECRET was refused'); } },
  };
  for (const [row, { said, answer }] of Object.entries(identities)) {
    await t.test(`outside the lock: GitHub gives ${row} for the enrolled repository`, async () => {
      const job = placedJob(shared);
      let boards = 0;
      const { code, lines, events } = await startPlaced(shared, job, { gh: (args) => (args[0] === 'repo' ? answer() : undefined), options: { readBoard: () => {
        boards += 1;
        return { owner: ENROLLED_OWNER, ownerType: 'user', project: 7, repository: 'enrolled' };
      } } });
      // A failed read may be followed by the quota probe.
      const reads = events.filter(({ tool, args }) => tool === 'gh' && args[1] !== 'rate_limit').map(({ args }) => args.join(' '));
      assert.deepEqual({ code, lines: comparable(lines, said), secret: lines.join('').includes('sk-SECRET'), reads, boards, locks: countOf(events, 'lock'), prepares: countOf(events, 'prepare'),
        changes: placedChanges(events, job), journal: readJournal(shared) },
      { code: 1, lines: [said], secret: false, reads: [`repo view --json id,nameWithOwner,defaultBranchRef -- https://github.com/${ENROLLED_OWNER}/enrolled.git`], boards: 0, locks: 0, prepares: 0,
        changes: [], journal: undefined });
    });
  }

  await t.test("outside the lock: GitHub refuses the card's comment read for quota", async () => {
    let spent = false;
    const gh = (args) => {
      if (args.some((arg) => arg.startsWith('query=') && arg.includes('fragment CardDetails'))) {
        spent = true;
        throw new Error('API rate limit exceeded for user ID 12345');
      }
      return spent && args[1] === 'rate_limit' ? JSON.stringify({ resources: { graphql: { limit: 5000, remaining: 0, reset: RESET_SECONDS } } }) : undefined;
    };
    const said = `GitHub refused a coordinator tracker read for quota; repeat it after ${new Date(RESET_SECONDS * 1000).toISOString()}.`;
    assert.deepEqual(await refuse({ said, gh }), { code: 6, lines: [said], secret: false, locks: 0, prepares: 0, changes: [], journal: undefined });
  });

  const movedWorld = placedWorld(t);
  const MOVED = refusal('the placement of project enrolled changed while the start waited; start the card again.');
  const SECRET_REPLY = { code: 1, stdout: '', stderr: 'login failed for sk-SECRET' };
  const REMOTE_COORDINATOR = refusal('project enrolled already has a Coordinator on worker worker; close it first.');
  const otherJournal = JSON.stringify({ version: 1, project: 'enrolled', worker: 'worker', workerHome: WORKER_HOME, name: 'enrolled-job-5', labels: {}, argv: [], startedAt: RUN_AT });
  const cardRecord = (job, address, labels = {}) => job.addJob(address, 5, 'claude', 'working', { 'fabraik.space': 'spother', 'fabraik.repository': 'R_enrolled', ...labels });
  const INCOMPLETE = refusal('the job list for the card is incomplete; start the card again.');
  const OWN_RECORD = { address: 't9', agent: 'claude', cwd: WORKER_HOME, name: 'enrolled-job-5', parent: 't0', state: 'live', turn: 0 };
  const PEER_RECORD = { ...OWN_RECORD, address: 'host/t15', name: 'host-job-15' };
  /** @type {Record<string, RefusedRow & { journal?: string }>} */
  const under = {
    'the placement changed': { said: MOVED, lead: (locked) => placedLead(locked ? { placement: 'spare' } : {}) },
    "the worker's Home path changed": { said: MOVED, lead: (locked) => placedLead(locked ? { workerHome: '/home/other/home' } : {}) },
    'a journal written while the start waited': { journal: otherJournal, atLock: () => { writeJournal(shared, otherJournal); },
      said: refusal(`an earlier launch on worker worker is unresolved: another start wrote it while this one waited. Nothing was started. The journal is ${launchJournal(shared)}.`) },
    "the Home's version changed": { world: () => movedWorld, said: refusal('the home moved to another version while the start waited; start the card again.'), prepared: [preparedLine(5, movedWorld.commit)],
      atLock: () => {
        pinGit(movedWorld.home, 'commit', '--allow-empty', '-m', 'Moved');
        pinGit(movedWorld.home, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
      } },
    'the worker unknown': { said: refusal('worker worker is unknown: <cause>; starts for projects placed on it wait.'), arrange: (job) => { job.machines = [{ name: 'worker', state: 'needs_login' }]; } },
    'its cap full': { said: refusal('1 of 1 running places on worker worker are taken (cards 21).'), lead: () => placedLead({ cap: 1 }), arrange: (job) => addWorkerJob(job, 'worker/t21', 'R_other', 'live') },
    'a record on another machine': { said: refusal('it already has spare/t31, which is live; nothing was started.'), arrange: (job) => cardRecord(job, 'spare/t31') },
    'a finished record': { said: refusal('it already has worker/t9, which has finished; nothing was started.'), arrange: (job) => {
      cardRecord(job, 'worker/t9');
      job.terminals[0].state = 'finished';
      Object.assign(job.details['worker/t9'], { state: 'finished', foreground: null, status: null });
    } },
    // On another machine, because a state that is neither makes the start's own worker unknown first.
    'a record listed in a state other than live or finished': { said: INCOMPLETE, arrange: (job) => {
      cardRecord(job, 'spare/t31');
      job.terminals[0].state = 'lost';
    } },
    "the worker's own list holds a record the combined list omits": { said: INCOMPLETE, ownList: () => ownListReply([OWN_RECORD]) },
    "the worker's own list hides a finished record": { said: INCOMPLETE, ownList: () => ownListReply([], { hidden: 1 }) },
    "the worker's own list holds, beside a peer's record, a record the combined list omits": { said: INCOMPLETE, ownList: () => ownListReply([PEER_RECORD, OWN_RECORD]) },
    "the worker's own list hides a finished record beside a peer's record": { said: INCOMPLETE, ownList: () => ownListReply([PEER_RECORD], { hidden: 1 }) },
    "the worker's own list holds, beside a peer's record, one whose address has an empty machine part": { said: INCOMPLETE,
      ownList: () => ownListReply([PEER_RECORD, { ...OWN_RECORD, address: '/t9' }]) },
    "the worker's own list holds, beside a peer's record, one whose address names the worker itself": { said: INCOMPLETE,
      ownList: () => ownListReply([PEER_RECORD, { ...OWN_RECORD, address: 'worker/t9' }]) },
    "the worker's own list holds, beside a peer's record, one with a blank address": { said: INCOMPLETE,
      ownList: () => ownListReply([PEER_RECORD, { ...OWN_RECORD, address: '' }]) },
    "the worker's own list holds, beside a peer's record, one whose address is not text": { said: INCOMPLETE,
      ownList: () => ownListReply([PEER_RECORD, { ...OWN_RECORD, address: ['/'] }]) },
    "the worker's own list ends with another exit code": { said: INCOMPLETE, ownList: () => ownListReply([], { code: 1, stderr: 'token sk-SECRET' }) },
    "the run that reads the worker's own list fails although it printed an empty list": { said: INCOMPLETE, ownList: () => ({ ...ownListReply([]), code: 1, stderr: 'token sk-SECRET' }) },
    "the worker's own list times out there": { said: INCOMPLETE, ownList: () => ownListReply([], { timedOut: true }) },
    "the worker's own list is no listing": { said: INCOMPLETE, ownList: () => ownListReply([], { stdout: 'token sk-SECRET' }) },
    "the read of the worker's own list throws": { said: INCOMPLETE, ownList: () => { throw new Error('hc exec failed: token sk-SECRET'); } },
    'an incomplete list of the card': { said: INCOMPLETE, arrange: (job) => {
      const { hc } = job;
      job.hc = async (args) => {
        const reply = await hc(args);
        return args[0] === 'ls' && args.includes('fabraik.repository=R_enrolled') ? { ...reply, stdout: JSON.stringify({ ...JSON.parse(reply.stdout), hidden_finished: 1 }) } : reply;
      };
    } },
    "a second running Coordinator in the Home's space": { said: ANY_CAUSE, arrange: (job) => {
      job.coordinatorAddresses = ['t0', 't8'];
      job.details.t8 = { ...liveRecord(), address: 't8', cwd: shared.home };
    } },
    "a second Coordinator terminal in the Home's space that cannot be read": { said: ANY_CAUSE, arrange: (job) => {
      job.coordinatorAddresses = ['t0', 't8'];
      job.replies.t8 = SECRET_REPLY;
    } },
    'a Coordinator in the local project space': { said: refusal(`${shared.enrolled} is coordinated from the home, but its own space spenrolled still runs a Coordinator; close it first.`),
      fixture: { project: { ...space('spenrolled', 'enrolled', [], null, shared.enrolled), tabs: [coordinatorTab('t7')] } }, arrange: (job) => runsCoordinator(job, 't7') },
    "a live local job with a standalone job's labels": { said: refusal('it already has t15, which is live; nothing was started.'),
      arrange: (job) => job.addJob('t15', 5, 'claude', 'working', { 'fabraik.space': 'spenrolled' }) },
    "a Coordinator in the worker's Home space": { said: REMOTE_COORDINATOR, fixture: { others: [workerSpace('sphome', WORKER_HOME, [coordinatorTab('worker/t7')])] },
      arrange: (job) => runsCoordinator(job, 'worker/t7') },
    "a Coordinator in the worker's project space": { said: REMOTE_COORDINATOR, fixture: { others: [workerSpace('spclone', WORKER_CLONE, [coordinatorTab('worker/t7')])] },
      arrange: (job) => runsCoordinator(job, 'worker/t7') },
    'a Coordinator tab whose terminal cannot be read': { said: ANY_CAUSE, fixture: { others: [workerSpace('spclone', WORKER_CLONE, [coordinatorTab('worker/t7')])] },
      arrange: (job) => { job.replies['worker/t7'] = SECRET_REPLY; } },
    "two spaces with the worker's project folder": { said: ANY_CAUSE, fixture: { others: [workerSpace('spclone', WORKER_CLONE), workerSpace('spagain', WORKER_CLONE)] } },
    "two tabs job 5 in the worker's project space": { said: ANY_CAUSE, fixture: { others: [workerSpace('spclone', WORKER_CLONE, [workerJobTab('tbone'), workerJobTab('tbtwo')])] } },
  };
  for (const [row, { journal, ...setup }] of Object.entries(under)) {
    await t.test(`under the lock: ${row}`, async () => {
      assert.deepEqual(await refuse(setup), { code: 1, lines: [setup.said], secret: false, locks: 1, prepares: 1, changes: [], journal });
    });
  }

  await t.test('under the lock: a tab opened in another space of the worker is refused', async () => {
    const job = placedJob(shared, { others: [workerSpace('spclone', WORKER_CLONE)] });
    const { herdrApp } = job;
    job.herdrApp = async (args) => {
      const reply = await herdrApp(args);
      return args[1] === 'tab.new' ? { ...reply, stdout: JSON.stringify({ ...JSON.parse(reply.stdout), space: 'worker/spother' }) } : reply;
    };
    const { code, lines, events } = await startPlaced(shared, job);
    assert.deepEqual({ code, lines: comparable(lines, NOT_READY), opened: events.filter(({ tool, args }) => tool === 'herdr-app' && args[1] === 'tab.new').length, launches: job.runs().length, journal: readJournal(shared) },
      { code: 1, lines: [NOT_READY], opened: 1, launches: 0, journal: undefined });
  });

  await t.test('the journal: whole, private and holding the launch when the job is launched', async () => {
    const { lines, atRun } = await startPlaced(shared, placedJob(shared));
    const { labels, argv } = placedLaunch(shared);
    const { startedAt, ...journal } = JSON.parse(atRun?.text ?? '{}');
    assert.deepEqual({ lines, mode: atRun?.mode, journal, startedAt: new Date(startedAt).getTime() }, { lines: [LAUNCHED], mode: '600',
      journal: { version: 1, project: 'enrolled', worker: 'worker', workerHome: WORKER_HOME, name: 'enrolled-job-5', labels, argv }, startedAt: Date.parse(RUN_AT) });
  });
  const NOT_WRITTEN = refusal('the launch journal could not be written; nothing was started.');
  const launchesOf = (events) => events.filter(({ tool, args }) => tool === 'hc' && args[0] === 'run').length;
  await t.test('the journal: a state folder that is a symbolic link is refused', async () => {
    const job = placedJob(shared);
    const link = { ...shared, stateFolder: join(shared.home, '.git', 'linked-state') };
    symlinkSync(shared.stateFolder, link.stateFolder);
    const { code, lines, events } = await startPlaced(link, job);
    assert.deepEqual({ code, lines, launches: launchesOf(events), written: readdirSync(shared.stateFolder) }, { code: 1, lines: [NOT_WRITTEN], launches: 0, written: [] });
  });
  await t.test('the journal: each folder above the state folder is flushed before the launch', async (sub) => {
    const account = join(shared.home, '.git', 'account');
    const nested = { ...shared, stateFolder: join(account, 'state', 'fabraik-lead') };
    const job = placedJob(nested);
    const { HOME } = process.env;
    process.env.HOME = account;
    sub.after(() => { process.env.HOME = HOME; });
    const { lines, events } = await startPlaced(nested, job);
    const launch = events.findIndex(({ tool, args }) => tool === 'hc' && args[0] === 'run');
    assert.deepEqual({ lines, flushed: events.slice(0, launch).filter(({ tool }) => tool === 'flush').map(({ args }) => args[0]), flushes: countOf(events, 'flush') },
      { lines: [LAUNCHED], flushed: [join(account, 'state'), account], flushes: 2 });
  });
  await t.test('the journal: a failed folder flush launches nothing', async () => {
    const { code, lines, events } = await startPlaced(shared, placedJob(shared), { options: { flushFolder: () => { throw new Error('EIO'); } } });
    assert.deepEqual({ code, lines, launches: launchesOf(events), written: readdirSync(shared.stateFolder) }, { code: 1, lines: [NOT_WRITTEN], launches: 0, written: [] });
  });

  // One start whose `hc run` gives `reply`, and whether its journal still holds what it held as the launch was made.
  /** @param {(job: HomeJob) => HomeJob['remoteRun']} outcome */
  const launchedWith = async (outcome) => {
    const job = placedJob(shared);
    job.remoteRun = outcome(job);
    const { code, lines, atRun } = await startPlaced(shared, job);
    const kept = readJournal(shared);
    return { code, lines, launches: job.runs().length, kept: kept !== undefined && kept === atRun?.text, left: kept !== undefined };
  };
  const unknownOutcome = (found) => `Card 5's start on worker worker has an unknown outcome: ${found}. A job may be running. The journal ${launchJournal(shared)} holds the card.`;
  for (const kind of ['invalid_params', 'invalid_template', 'config', 'name_taken', 'not_found', 'machine_unknown', 'unknown_method', 'needs_update']) {
    await t.test(`the outcome: ${kind} with no record clears the journal`, async () => {
      assert.deepEqual(await launchedWith(() => ({ starts: false, reply: () => launchRefused(kind) })),
        { code: 1, lines: [refusal(`Herdr refused the launch on worker worker (${kind}); nothing was started.`)], launches: 1, kept: false, left: false });
    });
  }
  await t.test('the outcome: an incomplete first list after a refusal does not end the wait', async () => {
    const job = placedJob(shared);
    job.remoteRun = { starts: false, reply: () => launchRefused('name_taken') };
    let listed = 0;
    const { code, lines } = await startPlaced(shared, job, { makeHc: () => async (args) => {
      const reply = await job.hc(args);
      if (!job.runs().length || args[0] !== 'ls' || !args.includes('fabraik.repository=R_enrolled')) return reply;
      listed += 1;
      return listed === 1 ? { ...reply, stdout: JSON.stringify({ ...JSON.parse(reply.stdout), hidden_finished: 1 }) } : reply;
    } });
    assert.deepEqual({ code, lines, listed, launches: job.runs().length, left: readJournal(shared) !== undefined },
      { code: 1, lines: [refusal('Herdr refused the launch on worker worker (name_taken); nothing was started.')], listed: 2, launches: 1, left: false });
  });
  // One start whose launch Herdr refuses and that leaves no record in the combined list, the worker's own list answered by `ownList`.
  const refusedWith = async (ownList) => {
    const job = placedJob(shared);
    job.remoteRun = { starts: false, reply: () => launchRefused('name_taken') };
    const { code, lines, events } = await startPlaced(shared, job, { ownList });
    return { code, lines, launches: job.runs().length, left: readJournal(shared) !== undefined, ownReads: events.filter(readsOwnList).length,
      waited: events.filter(({ tool }) => tool === 'pause').reduce((total, { ms }) => total + Number(ms), 0) };
  };
  const unread = () => ownListReply([], { code: 1 });
  for (const [row, later] of Object.entries({ 'holds a record': () => ownListReply([OWN_RECORD]), 'cannot be read': unread })) {
    await t.test(`the outcome: a refusal while the worker's own list ${row} keeps the journal at the deadline`, async () => {
      const { ownReads, ...seen } = await refusedWith((reply, launched) => (launched ? later() : reply));
      assert.deepEqual({ ...seen, readAgain: ownReads > 1 },
        { code: 1, lines: [unknownOutcome('an incomplete job list')], launches: 1, left: true, waited: 15_000, readAgain: true });
    });
  }
  await t.test("the outcome: a refusal clears the journal once the worker's own list is read as empty", async () => {
    let after = 0;
    assert.deepEqual(await refusedWith((reply, launched) => (launched && (after += 1) === 1 ? unread() : reply)),
      { code: 1, lines: [refusal('Herdr refused the launch on worker worker (name_taken); nothing was started.')], launches: 1, left: false, ownReads: 3, waited: 500 });
  });
  for (const [row, { starts, reply, code, said }] of Object.entries({
    'a proven launch': { starts: true, reply: (given) => given, code: 0, said: LAUNCHED },
    'a refused launch': { starts: false, reply: () => launchRefused('name_taken'), code: 1, said: refusal('Herdr refused the launch on worker worker (name_taken); nothing was started.') },
  })) {
    await t.test(`the outcome: ${row} whose journal cannot be deleted`, { skip: ROOT_DELETES }, async (sub) => {
      const observed = await launchedWith(() => ({ starts, reply: (given) => {
        refuseDeletion(sub, shared.stateFolder);
        return reply(given);
      } }));
      assert.deepEqual(observed, { code, lines: [said, journalLeft(shared)], launches: 1, kept: true, left: true });
    });
  }
  /** @type {Record<string, { found?: string, outcome: (job: HomeJob) => HomeJob['remoteRun'] }>} */
  const kept = {
    'name_taken with a record of the card': { found: 'worker/t9, which does not match this launch', outcome: (job) => ({ starts: false, reply: () => {
      cardRecord(job, 'worker/t9');
      return launchRefused('name_taken');
    } }) },
    'a refusal on standard output': { outcome: () => ({ starts: false, reply: () => ({ code: 1, stdout: launchRefused('name_taken').stderr, stderr: '' }) }) },
    spawn_failed: { outcome: () => ({ starts: false, reply: () => launchRefused('spawn_failed') }) },
    unavailable: { outcome: () => ({ starts: false, reply: () => launchRefused('unavailable') }) },
    "a throw that quotes the worker's secret": { outcome: () => ({ starts: false, reply: () => { throw new Error('hc run failed: token sk-SECRET'); } }) },
    'standard error that is not JSON': { outcome: () => ({ starts: false, reply: () => ({ code: 1, stdout: '', stderr: 'name_taken' }) }) },
    'exit 0 with no record': { outcome: () => ({ starts: false, reply: (reply) => reply }) },
  };
  for (const [row, { found = 'no job record', outcome }] of Object.entries(kept)) {
    await t.test(`the outcome: ${row} keeps the journal`, async () => {
      assert.deepEqual(await launchedWith(outcome), { code: 1, lines: [unknownOutcome(found)], launches: 1, kept: true, left: true });
    });
  }
  await t.test('the outcome: a job that started before the call threw is proven and clears the journal', async () => {
    assert.deepEqual(await launchedWith(() => ({ starts: true, reply: () => { throw new Error('hc run timed out after 30000 ms'); } })),
      { code: 0, lines: [LAUNCHED], launches: 1, kept: false, left: false });
  });

  await t.test('the limits: every Herdr call is bounded, and each list of the card by 2 seconds', async () => {
    const { lines, events } = await startPlaced(shared, placedJob(shared));
    const calls = lockedEvents(events);
    assert.deepEqual({ lines, lists: calls.filter(listsCard).length, over: overLimit(calls) }, { lines: [LAUNCHED], lists: 2, over: [] });
  });

  await t.test("the worker's own list: read once, after the combined list and before the tab and the launch", async () => {
    // GitHub's name for the repository may differ from the list's in case.
    const { code, events } = await startPlaced(shared, placedJob(shared), { gh: (args) => (args[0] === 'repo' ? githubGives({ nameWithOwner: `${ENROLLED_OWNER}/ENROLLED` }) : undefined) });
    const steps = lockedEvents(events).flatMap((event) => (listsCard(event) ? ['combined list'] : readsOwnList(event) ? ['own list'] : event.args.filter((word) => ['space.new', 'run'].includes(word))));
    assert.deepEqual({ code, steps, ownReads: events.filter(readsOwnList).length, within: events.filter(readsOwnList).every(({ ms }) => Number(ms) > 0 && Number(ms) <= 2_000) },
      { code: 0, steps: ['combined list', 'own list', 'space.new', 'run', 'combined list'], ownReads: 1, within: true });
  });

  // One start whose confirming lists of the card are empty and take 1,900 ms each, or end at a shorter limit, the last answered by `last`;
  // and the calls it made from the launch on. `lastTakes` and `getTakes` give the time the last list and each read of the job take.
  const slowConfirmation = async (starts, last, { lastTakes = (ms) => ms, getTakes = (_ms) => 0 } = {}) => {
    const job = placedJob(shared);
    job.remoteRun = { starts, reply: (reply) => reply };
    const { code, lines, events } = await startPlaced(shared, job, { makeHc: (ms, clock) => async (args) => {
      const reply = await job.hc(args);
      if (job.runs().length && args[0] === 'get') clock.now += getTakes(ms);
      if (!job.runs().length || !args.includes('fabraik.repository=R_enrolled') || args[0] !== 'ls') return reply;
      if (ms >= 1_900) {
        clock.now += 1_900;
        return { ...reply, stdout: JSON.stringify({ ...JSON.parse(reply.stdout), terminals: [] }) };
      }
      clock.now += lastTakes(ms);
      return last(reply, args, ms);
    } });
    const launch = events.findIndex(({ tool, args }) => tool === 'hc' && args[0] === 'run');
    return { code, lines: lines.map((line) => line.replace(/(?<=has an unknown outcome: )[^.]+(?=\.)/, '<found>')), journal: readJournal(shared) !== undefined,
      after: launch < 0 ? [] : events.slice(launch + 1).filter(({ tool }) => tool !== 'unlock').map((event) => (listsCard(event) ? `list ${event.ms}` : `${event.tool} ${event.args[0] ?? ''}${event.ms}`)) };
  };
  const deadline = { code: 1, lines: [unknownOutcome('<found>')], journal: true,
    after: [...Array.from({ length: 6 }, () => ['list 2000', 'pause 500']).flat(), 'list 600'] };
  await t.test('the deadline: slow empty lists end 15 seconds after the launch', async () => {
    assert.deepEqual(await slowConfirmation(false, (_reply, args, ms) => { throw new Error(`hc ${args.join(' ')} timed out after ${ms} ms`); }), deadline);
  });
  await t.test('the deadline: a matching record that arrives at exactly 15 seconds does not count', async () => {
    assert.deepEqual(await slowConfirmation(true, (reply) => reply), deadline);
  });
  await t.test('the deadline: a proof received at exactly 15 seconds does not count', async () => {
    assert.deepEqual(await slowConfirmation(true, (reply) => reply, { lastTakes: () => 0, getTakes: (ms) => ms }), { ...deadline, after: [...deadline.after, 'hc get600'] });
  });
  await t.test("the deadline: after a refused launch, a read of the worker's own list gets no more than the time left", async () => {
    const job = placedJob(shared);
    job.remoteRun = { starts: false, reply: () => launchRefused('name_taken') };
    let now = { now: 0 };
    /** @type {number | undefined} */
    let launchedAt;
    /** @type {PlacedEvent[]} */
    let made = [];
    /** @type {{ ms: number, left: number }[]} */
    const reads = [];
    const { code, lines } = await startPlaced(shared, job, { makeHc: (ms, clock, events) => {
      now = clock;
      made = events;
      return async (args) => {
        if (args[0] === 'run') launchedAt = clock.now;
        const reply = await job.hc(args);
        // Each list of the card after the launch is complete and empty, and slow.
        if (launchedAt !== undefined && args[0] === 'ls' && args.includes('fabraik.repository=R_enrolled')) clock.now += Math.min(ms, 1_900);
        return reply;
      };
    }, ownList: (reply) => {
      if (launchedAt === undefined) return reply;
      reads.push({ ms: Number(made.filter(readsOwnList).at(-1)?.ms), left: launchedAt + 15_000 - now.now });
      return unread();
    } });
    assert.deepEqual({ code, lines, left: readJournal(shared) !== undefined, over: reads.filter((read) => !(read.ms > 0 && read.ms <= read.left)), short: reads.some(({ ms }) => ms < 2_000) },
      { code: 1, lines: [unknownOutcome('an incomplete job list')], left: true, over: [], short: true });
  });
});

// new behaviour: card #577. Oracle: its criterion 4, the plan's words for what each hold found, and records in the shape captured from a
// real worker job. In process: one Home and clone, a journal written here by hand for each row, and one start.
test('ANTI-REGRESSION: 577 coordinator home: a standing journal adopts one proven worker job or holds the card', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const world = placedWorld(t);
  const { words, labels, argv } = placedLaunch(world);
  const journal = JSON.stringify({ version: 1, project: 'enrolled', worker: 'worker', workerHome: WORKER_HOME, name: 'enrolled-job-5', labels, argv, startedAt: RUN_AT });
  const run = (program = argv, given = labels) => [...words.slice(0, -1), ...labelWords(given).flatMap((label) => ['--label', label]), '--json', '--', ...program];
  // A fixture whose worker holds the job the journal launched, at worker/t91.
  const standing = async ({ program = argv, given = labels } = {}) => {
    const job = placedJob(world, { pages: [enrolledBoardPage([enrolledIssue(5, 'In progress')])] });
    await job.hc(run(program, given));
    job.calls.length = 0;
    return job;
  };
  const record = (job) => job.details['worker/t91'];
  const unresolved = (found) => `Card 5 not started: an earlier launch on worker worker is unresolved: ${found}. Nothing was started. The journal is ${launchJournal(world)}.`;
  const ADOPTED = 'Card 5 is already running at worker/t91 from an earlier launch; its journal is cleared and nothing was started.';
  // What a start that must change nothing but its journal did; `reads` is whether it asked Herdr anything.
  const outcome = (job, { code, lines, events }) => ({ code, lines, prepares: countOf(events, 'prepare'), changes: placedChanges(events, job), tracker: job.tracker.log.calls, journal: readJournal(world),
    reads: countOf(events, 'hc') + countOf(events, 'herdr-app') > 0 });
  const untouched = { prepares: 0, changes: [], tracker: [] };

  /** @type {Record<string, (job: HomeJob) => void>} */
  const adopts = {
    'a claimed card on a full worker': () => {},
    'the same, its parent an earlier Coordinator': (job) => {
      record(job).parent = 't77';
      job.terminals[0].parent = 't77';
    },
  };
  for (const [row, arrange] of Object.entries(adopts)) {
    await t.test(`adopts: ${row}`, async () => {
      const job = await standing();
      arrange(job);
      writeJournal(world, journal);
      assert.deepEqual(outcome(job, await startPlaced(world, job, { lead: () => placedLead({ cap: 1 }) })), { ...untouched, code: 0, lines: [ADOPTED], journal: undefined, reads: true });
    });
  }

  const INCOMPLETE = 'an incomplete job list';
  const FINISHED = 'worker/t91, which has finished';
  const UNMATCHED = 'worker/t91, which does not match this launch';
  const GONE = 'the project is no longer placed there';
  const finish = (job) => Object.assign(record(job), { state: 'finished', foreground: null, status: null, exit_code: 0, reason: 'exited' });
  // `reads` is false where the start must hold before any Herdr call.
  /** @typedef {PlacedOptions & { found: string, job?: Parameters<typeof standing>[0], arrange?: (job: HomeJob) => void, text?: string, said?: string, reads?: boolean, hidden?: number, stalls?: boolean }} HeldRow */
  /** @type {Record<string, HeldRow>} */
  const holds = {
    'no record': { found: 'no job record', arrange: (job) => { job.terminals = []; } },
    'two records': { found: '2 job records', arrange: (job) => {
      job.terminals.push({ ...job.terminals[0], address: 'worker/t92' });
      job.details['worker/t92'] = { ...record(job), address: 'worker/t92' };
    } },
    'one address listed twice': { found: INCOMPLETE, arrange: (job) => { job.terminals.push({ ...job.terminals[0] }); } },
    'a hidden finished record': { found: INCOMPLETE, hidden: 1 },
    'the worker disconnected': { found: INCOMPLETE, arrange: (job) => { job.machines = [{ name: 'worker', state: 'needs_login' }]; } },
    'no machine row': { found: INCOMPLETE, arrange: (job) => { job.machines = []; } },
    'a finished record': { found: FINISHED, arrange: (job) => {
      finish(job);
      job.terminals[0].state = 'finished';
    } },
    'a list state other than live or finished': { found: INCOMPLETE, arrange: (job) => { job.terminals[0].state = 'lost'; } },
    'an empty list state': { found: INCOMPLETE, arrange: (job) => { job.terminals[0].state = ''; } },
    'a stopped label': { found: 'worker/t91, which is stopped', arrange: (job) => {
      record(job).labels['fabraik.stopped'] = 'question';
      record(job).status = { app: 'claude-code', state: 'done' };
    } },
    'a kept shell': { found: 'worker/t91, which shows no running Claude job', arrange: (job) => {
      Object.assign(record(job), { argv: ['/usr/bin/bash'], foreground: { name: 'bash', pid: record(job).pid }, status: null });
    } },
    'another session in its words': { found: UNMATCHED, job: { program: argv.map((word) => (word === SESSION ? KEPT_SESSION : word)) } },
    'another run start in its labels': { found: UNMATCHED, job: { given: { ...labels, 'fabraik.runstart': KEPT_RUN } } },
    'live in the list and finished by its record': { found: FINISHED, arrange: finish },
    'live in the list and neither live nor finished by its record': { found: UNMATCHED, arrange: (job) => { record(job).state = 'lost'; } },
    'a record read that times out': { found: 'no answer in time', stalls: true },
    'an unreadable journal': { found: '', text: '{', reads: false,
      said: `Card 5 not started: an earlier launch is unresolved: its journal cannot be read. Nothing was started. The journal is ${launchJournal(world)}.` },
    'the project placed on another worker': { found: GONE, reads: false, lead: () => placedLead({ placement: 'spare' }) },
    "the worker's Home path removed": { found: GONE, reads: false, lead: () => ({ ...placedLead(), homes: new Map() }) },
    'an automatic start': { found: 'an automatic round does not settle it', reads: false,
      options: { automatic: { recheck: async () => {}, reserve: async () => {}, confirm: async () => {} } } },
    'a lead file that cannot be read': { found: 'the lead file cannot be read', reads: false, lead: () => { throw new Error('lead.json is not valid JSON'); } },
  };
  for (const [row, { found, job: made, arrange, text = journal, said = unresolved(found), reads = true, hidden = 0, stalls = false, ...options }] of Object.entries(holds)) {
    await t.test(`holds: ${row}`, async () => {
      const job = await standing(made);
      arrange?.(job);
      writeJournal(world, text);
      const started = await startPlaced(world, job, { ...options, makeHc: (ms) => async (args) => {
        const reply = await job.hc(args);
        if (stalls && args[0] === 'get') throw new Error(`hc ${args.join(' ')} timed out after ${ms} ms`);
        return args[0] === 'ls' && hidden ? { ...reply, stdout: JSON.stringify({ ...JSON.parse(reply.stdout), hidden_finished: hidden }) } : reply;
      } });
      assert.deepEqual(outcome(job, started), { ...untouched, code: 1, lines: [said], journal: text, reads });
    });
  }

  await t.test('adopts: a job whose journal cannot be deleted', { skip: ROOT_DELETES }, async (sub) => {
    const job = await standing();
    writeJournal(world, journal);
    refuseDeletion(sub, world.stateFolder);
    assert.deepEqual(outcome(job, await startPlaced(world, job)), { ...untouched, code: 0, journal, reads: true,
      lines: ['Card 5 is already running at worker/t91 from an earlier launch; nothing was started.', journalLeft(world)] });
  });

  await t.test('holds: the launch lock is not free', async () => {
    const job = await standing();
    writeJournal(world, journal);
    const started = await startPlaced(world, job, { options: { capLock: async () => { throw new Error('another process held the cap lock for 5 seconds'); } } });
    assert.deepEqual({ ...outcome(job, started), events: started.events }, { ...untouched, code: 1, journal, reads: false, events: [],
      lines: [`Card 5 not started: an earlier launch is unresolved, and the launch lock is not free, so another start may hold it: another process held the cap lock for 5 seconds. Nothing was started. The journal is ${launchJournal(world)}.`] });
  });

  await t.test('a lost launch reply, a disconnected worker and a changed placement: one launch, then adopted', async () => {
    const job = placedJob(world);
    let away = [];
    const disconnect = () => {
      job.machines = [{ name: 'worker', state: 'needs_login' }];
      [away, job.terminals] = [job.terminals, []];
    };
    job.remoteRun = { starts: true, reply: () => {
      disconnect();
      throw new Error('hc run timed out after 30000 ms');
    } };
    const steps = [];
    const step = async (lead = placedLead()) => {
      const { code, lines } = await startPlaced(world, job, { lead: () => lead });
      steps.push({ code, lines, journal: readJournal(world) !== undefined });
    };
    await step();
    await step();
    job.machines = [{ name: 'worker', state: 'connected' }];
    job.terminals = away;
    await step(placedLead({ placement: 'local' }));
    await step();
    assert.deepEqual({ steps, launches: job.runs().length, others: job.calls.filter(([verb]) => !['ls', 'get', 'run'].includes(verb)), tracker: placedWrites(job),
      created: job.app.filter(([verb]) => verb === 'do').map(([, command]) => command) }, {
      steps: [{ code: 1, journal: true, lines: [`Card 5's start on worker worker has an unknown outcome: ${INCOMPLETE}. A job may be running. The journal ${launchJournal(world)} holds the card.`] },
        { code: 1, journal: true, lines: [unresolved(INCOMPLETE)] }, { code: 1, journal: true, lines: [unresolved(GONE)] }, { code: 0, journal: false, lines: [ADOPTED] }],
      launches: 1, others: [], tracker: [], created: ['space.new'] });
  });
});

// One automatic round of the project `job` starts, through `round` (see automaticRound) and startPlaced's worker: what startPlaced gives, each
// job it launched on a worker in placedLaunch's parts, and what the reconciliation record then holds, each report as its card and reason.
/** @param {PlacedWorld} world @param {HomeJob} job @param {ReturnType<typeof automaticRound>} round @param {PlacedOptions} [options] */
async function placedRound(world, job, round, options = {}) {
  const started = await startPlaced(world, job, { ...options, begin: round.run });
  const { reports, reservations, pending, next } = round.file.read();
  return { ...started, launches: started.events.filter(({ tool, args }) => tool === 'hc' && args[0] === 'run').map(({ args }) => launchedAs(args)),
    reports: reports.map(({ ref, reason }) => [ref, reason]), reservations, pending, next };
}
// The cards of the launches `launches`, each as its label.
const launchedCards = (launches) => launches.flatMap((launch) => (launch?.labels ?? []).filter((label) => label.startsWith('fabraik.card=')));
// `reports` with each reason that holds `cause` cut to it, so that a failure shows any other reason whole.
const citing = (reports, cause) => reports.map(([ref, reason]) => [ref, reason.includes(cause) ? cause : reason]);
const boardOf = (...cards) => [enrolledBoardPage(cards.map((card) => (typeof card === 'number' ? enrolledIssue(card) : card)))];
const DISCONNECTED = 'worker worker is unknown: Herdr does not show it connected';

// Writes the whole journal of a launch of card `card` of the repository `repositoryId` on `worker` under that card's own file name, or `text`
// there. Its Home is `workerHome`, the one placedLead enrols for that worker unless given. `labels` replaces labels of the journal alone.
/** @param {PlacedWorld} world @param {{ repositoryId?: string, card?: number, worker?: string, workerHome?: string, labels?: object, text?: string }} [launch] */
function standLaunch(world, { repositoryId = 'R_other', card = 21, worker = 'worker', workerHome = placedLead().homes.get(worker), labels = {}, text } = {}) {
  const launch = placedLaunch(world, { card });
  const whole = JSON.stringify({ version: 1, project: 'other', worker, workerHome, name: `other-job-${card}`,
    labels: { ...launch.labels, 'fabraik.repository': repositoryId, ...labels }, argv: launch.argv, startedAt: RUN_AT });
  writeFileSync(launchJournal(world, card, repositoryId), text ?? whole, { mode: 0o600 });
}

// new behaviour: card #784, criteria 1 and 2, and criterion 3's time limit on each job listing. Oracle: placedLaunch, the launch card #577 fixed
// for a manual start, the criteria's one first job for each project and each machine's own cap, and overLimit's bounds. In process.
// Recurring cost: one Home and clone, and four rounds over real Git, no network.
test("ANTI-REGRESSION: 784 an automatic round starts a placed project's first Ready card on its worker", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const world = placedWorld(t);
  const { words, labels, argv } = placedLaunch(world);
  const launch = { words, labels: labelWords(labels), argv };
  const prepared = (events) => events.filter(({ tool }) => tool === 'prepare').map(({ args }) => args);

  await t.test('one Ready card: prepared and launched once, with nothing left behind', async () => {
    const job = placedJob(world, { pages: boardOf(5) });
    const { code, launches, events, reservations, lines } = await placedRound(world, job, automaticRound(t, job, world.home));
    assert.deepEqual({ code, launches, prepared: prepared(events), reservations, journal: readJournal(world) },
      { code: 0, launches: [launch], prepared: [['5']], reservations: [], journal: undefined }, lines.join('\n'));
    // A listing made through the runner without a limit is recorded only in `job.calls`.
    const listings = job.calls.filter((args) => args.join(' ') === WORKER_LISTING).length;
    const limited = events.filter(({ tool, args }) => tool === 'hc' && args.join(' ') === WORKER_LISTING);
    assert.ok(listings > 0, 'the round lists the jobs');
    assert.deepEqual({ limited: limited.length, over: overLimit(limited) }, { limited: listings, over: [] });
  });
  await t.test('two Ready cards: the first launches, and the second waits for judgment in this round and the next', async () => {
    const job = placedJob(world);
    const round = automaticRound(t, job, world.home);
    const first = await placedRound(world, job, round);
    const judged = (batch) => ({ candidates: batch?.candidates.map(({ number }) => number), jobs: batch?.jobs.map(({ card, address }) => ({ card, address })) });
    const waits = { candidates: [6], jobs: [{ card: 5, address: 'worker/t91' }] };
    assert.deepEqual({ code: first.code, launches: first.launches, ...judged(first.pending) }, { code: 4, launches: [launch], ...waits }, first.lines.join('\n'));
    // The first batch is still pending, so what the second round queues goes in `next`.
    const second = await placedRound(world, job, round);
    assert.deepEqual({ code: second.code, launches: second.launches, ...judged(second.next) }, { code: 4, launches: [], ...waits }, second.lines.join('\n'));
  });
  await t.test('this machine full and the worker free: the card launches', async () => {
    const job = placedJob(world, { pages: boardOf(5) });
    job.addJob('t11', 11, 'claude', 'working', { 'fabraik.space': 'spother', 'fabraik.repository': 'R_other' });
    const { code, launches, lines } = await placedRound(world, job, automaticRound(t, job, world.home), { lead: () => ({ ...placedLead(), cap: 1 }) });
    assert.deepEqual({ code, launches }, { code: 0, launches: [launch] }, lines.join('\n'));
  });
});

// new behaviour
test('776 a configured Codex default refuses a start placed on a worker before any preparation, and a named Claude Code start goes ahead', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const settings = (coordinator) => settingsText({ runtimes: ['claude', 'codex'], defaultJobRuntime: 'codex', coordinator });
  const world = placedWorld(t, settings({ model: 'sonnet', effort: 'high' }));
  const refusal = 'Card 5 not started: defaultJobRuntime is codex, and a job on a worker runs Claude Code only; start it with --runtime claude.';

  const refused = placedJob(world);
  const { code, lines, events } = await startPlaced(world, refused);
  assert.deepEqual({ code, lines, prepares: countOf(events, 'prepare'), locks: countOf(events, 'lock'), changes: placedChanges(events, refused), journal: readJournal(world) },
    { code: 1, lines: [refusal], prepares: 0, locks: 0, changes: [], journal: undefined });

  const automatic = placedJob(world, { pages: boardOf(5) });
  const round = automaticRound(t, automatic, world.home);
  const held = await placedRound(world, automatic, round);
  assert.deepEqual({ code: held.code, launches: held.launches, reports: held.reports, prepares: countOf(held.events, 'prepare'), active: round.file.read().monitor.active },
    { code: 4, launches: [], reports: [['#5', refusal]], prepares: 0, active: true }, held.lines.join('\n'));

  const codexWorld = placedWorld(t, settings({ runtime: 'codex', model: 'gpt-6.2-sol', effort: 'high' }));
  for (const [row, home, model, effort] of /** @type {[string, PlacedWorld, string, string][]} */ ([
    ['a saved Claude model', world, 'sonnet', 'high'],
    ['a saved Codex model', codexWorld, 'opus', 'medium'],
  ])) {
    const job = placedJob(home);
    const started = await startPlaced(home, job, { options: { runtimeOverride: 'claude' } });
    const { words, labels, argv } = placedLaunch(home, { model, effort });
    assert.deepEqual({ code: started.code, launches: job.runs().map(launchedAs) }, { code: 0, launches: [{ words, labels: labelWords(labels), argv }] },
      `${row}: ${started.lines.join('\n')}`);
  }
});

// new behaviour: card #784, criteria 1, 3 and 4. Oracle: the criteria's one first job where the worker has a spare place, a cap never exceeded,
// owner holds, the placement in force at the launch, herdr-home.md's lines for an unknown and a full worker and its rule for the journals that
// take a place, the plan's words for an unreadable job list, and the manual-start test's time limits. The control shows the fixture launches;
// each other row changes its facts as the worker's tab opens, after every earlier check, at the first board read after that, or as the
// recheck's last read answers, but the sibling, which is listed from the lock until the tab opens, and the job that names no repository, which
// is there from the start. The last row reads every other row's Herdr calls from the tab's opening to the launch or refusal: none goes through
// the round's own runners, which take no time limit, each is within its bound, and none comes between the recheck's last read and the
// launch. In process. Recurring cost: one Home and clone, and seventeen rounds over real Git, no network.
test('ANTI-REGRESSION: 784 an automatic worker start rechecks its round under the cap lock', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const world = placedWorld(t);
  const repository = { id: 'R_enrolled', nameWithOwner: `${ENROLLED_OWNER}/enrolled` };
  const waiting = enrolledIssue(6, 'Backlog');
  const CHANGED = 'Card 5 not started: sibling inventory, owner hold or board order changed';
  const SIBLING = 'Card 5 not started: <cause>';
  const REFUSED = { code: 4, cards: [], opened: true, journal: undefined, leaked: false };
  /** @typedef {{ job: HomeJob, file: ReturnType<typeof automaticRound>['file'], track: (options: Parameters<typeof trackerFor>[0]) => void, relead: (change: Parameters<typeof placedLead>[0]) => void }} Seam */
  const MOVED = 'Card 5 not started: the placement of project enrolled changed while the start waited; start the card again.';
  const CHANGED_LEAD = "Card 5 not started: the running limit of worker worker or a worker's Home changed while the start waited; start the card again.";
  const LAUNCHED = { ...REFUSED, code: 0, cards: ['fabraik.card=5'], reports: [] };
  const otherJob = (job) => addWorkerJob(job, 'worker/t21', 'R_other', 'live');
  // Gives `answer`, handed the true read, in place of the first read of the home's Coordinator record from now on, the recheck's last read.
  const atLastRead = (job, answer) => {
    const { hc } = job;
    const [coordinator] = job.coordinatorAddresses;
    let read = false;
    job.hc = async (args) => {
      if (read || args[0] !== 'get' || args[1] !== coordinator) return hc(args);
      read = true;
      return answer(() => hc(args));
    };
  };
  // Makes `change` as that read answers, successfully.
  const afterLastRead = (job, change) => atLastRead(job, async (read) => {
    const reply = await read();
    change();
    return reply;
  });
  /** @type {Record<string, { cap?: number | 'off', arrange?: (job: HomeJob) => void, atLock?: (job: HomeJob) => void, atOpen?: (seam: Seam) => void, atBoard?: (seam: Seam) => void, anyCause?: true, said?: string, expected: object }>} */
  const rows = {
    'control: nothing changes': { expected: LAUNCHED },
    'another card moves to In progress': { atOpen: ({ track }) => track({ pages: boardOf(5, enrolledIssue(6, 'In progress')) }), expected: { ...REFUSED, reports: [['#5', CHANGED]] } },
    'the card takes a Needs owner: comment': { atOpen: ({ track }) => track({ pages: boardOf(5, waiting), details: { 5: ['Needs owner: which one?'] } }), expected: { ...REFUSED, reports: [['#5', CHANGED]] } },
    'another card becomes the first': { atOpen: ({ track }) => track({ pages: boardOf(7, 5, waiting) }), expected: { ...REFUSED, reports: [['#5', CHANGED]] } },
    "only the worker's Home path changes": { atOpen: ({ relead }) => relead({ workerHome: '/home/other/home' }),
      expected: { ...REFUSED, reports: [['#5', MOVED]] } },
    'the project moves to this machine as the recheck reads the board': { atBoard: ({ relead }) => relead({ placement: 'local' }),
      expected: { ...REFUSED, reports: [['#5', MOVED]] } },
    'a sibling job is listed on the worker from the lock until the tab opens': { atLock: (job) => addWorkerJob(job, 'worker/t21', 'R_enrolled', 'live'),
      atOpen: ({ job }) => {
        job.terminals = job.terminals.filter(({ address }) => address !== 'worker/t21');
        delete job.details['worker/t21'];
      }, anyCause: true, expected: { ...REFUSED, opened: false, reports: [['#5', SIBLING]] } },
    'a live job on the worker names no repository, from the start': { arrange: (job) => addWorkerJob(job, 'worker/t21', undefined, 'live'),
      anyCause: true, expected: { ...REFUSED, opened: false, reports: [['#5', SIBLING]] } },
    'the worker disconnects': { atOpen: ({ job }) => { job.machines = [{ name: 'worker', state: 'needs_login' }]; }, expected: { ...REFUSED, reports: [['#5', `Card 5 not started: ${DISCONNECTED}`]] } },
    'the combined job list fails after the read of the worker': { atOpen: ({ job }) => {
      const { hc } = job;
      let listings = 0;
      // The read of the worker and the combined list are the same command. The first to fail would only make the worker unknown.
      job.hc = async (args) => (args.join(' ') === WORKER_LISTING && ++listings > 1 ? { code: 1, stdout: '', stderr: 'login failed for sk-SECRET' } : hc(args));
    }, expected: { ...REFUSED, reports: [['#5', "Card 5 not started: worker jobs unknown: this project's job records on its worker could not be read"]] } },
    // The record of the home's Coordinator, which the recheck reads last, is unreadable once, with a diagnostic beside it.
    "the home's Coordinator record is unreadable at the last check": { atOpen: ({ job }) => atLastRead(job, async () => ({ code: 0, stdout: '{', stderr: 'login failed for sk-SECRET' })),
      anyCause: true, expected: { ...REFUSED, reports: [['#5', 'Card 5 not started: <cause>']] } },
    "the worker's cap falls to the places taken": { cap: 2, arrange: otherJob, atOpen: ({ relead }) => relead({ cap: 1 }), expected: { ...REFUSED, reports: [['#5', CHANGED_LEAD]] } },
    "the worker's cap rises": { cap: 2, arrange: otherJob, atOpen: ({ relead }) => relead({ cap: 3 }), expected: { ...REFUSED, reports: [['#5', CHANGED_LEAD]] } },
    'the worker takes a cap that its places fill': { cap: 'off', arrange: otherJob, atOpen: ({ relead }) => relead({ cap: 1 }), expected: { ...REFUSED, reports: [['#5', CHANGED_LEAD]] } },
    "only another worker's Home changes as the recheck's last read answers": { atOpen: ({ job, relead }) => afterLastRead(job, () => relead({ spareHome: '/home/moved/home' })),
      expected: { ...REFUSED, reports: [['#5', CHANGED_LEAD]] } },
    "the cap falls as the recheck's last read answers": { cap: 2, arrange: otherJob, atOpen: ({ job, relead }) => afterLastRead(job, () => relead({ cap: 1 })),
      expected: { ...REFUSED, reports: [['#5', CHANGED_LEAD]] } },
    // An inactive registration takes no report either, so the round is unavailable and only its printed line says why.
    "the monitor registration becomes inactive as the recheck's last read answers": { said: 'Card 5 not started: reconciliation monitor is inactive', atOpen: ({ job, file }) => afterLastRead(job, () => {
      const record = file.read();
      file.write({ ...record, monitor: { ...record.monitor, active: false } });
    }), expected: { ...REFUSED, code: 1, reports: [] } },
  };
  /** @type {Record<string, string[]>} */
  const unlimited = {};
  /** @type {Record<string, PlacedEvent[]>} */
  const over = {};
  // The Herdr calls and waits of each launching row between the recheck's last read, the home's Coordinator record, and the launch.
  /** @type {Record<string, string[]>} */
  const late = {};
  for (const [row, { cap = 5, arrange, atLock, atOpen, atBoard, anyCause, said, expected }] of Object.entries(rows)) {
    await t.test(row, async () => {
      const job = placedJob(world, { pages: boardOf(5, waiting) });
      arrange?.(job);
      const round = automaticRound(t, job, world.home);
      let { options: tracker } = job.tracker;
      let lead = placedLead({ cap });
      let opened = false;
      let boardRead = false;
      unlimited[row] = [];
      /** @param {'hc' | 'herdrApp'} tool @returns {Hc} */
      const own = (tool) => (args) => {
        if (opened && !job.runs().length && !job.lines.some((line) => line.startsWith('Card 5 not started'))) unlimited[row].push(`${tool} ${args.join(' ')}`);
        return job[tool](args);
      };
      const seam = { job, file: round.file, track: (options) => { tracker = trackerFor({ repository, ...options }).options; }, relead: (change) => { lead = placedLead({ cap, ...change }); } };
      const rawGh = (args) => {
        if (opened && !boardRead && args.some((arg) => /\bprojectV2\(/.test(arg))) {
          boardRead = true;
          atBoard?.(seam);
        }
        return tracker.rawGh(args);
      };
      const { herdrApp } = job;
      job.herdrApp = async (args) => {
        const reply = await herdrApp(args);
        if (args[1] === 'space.new') {
          opened = true;
          atOpen?.(seam);
        }
        return reply;
      };
      const { code, launches, reports, lines, events } = await placedRound(world, job, round, { gh: rawGh, options: { rawGh, hc: own('hc'), herdrApp: own('herdrApp') },
        lead: () => lead, atLock: () => atLock?.(job) });
      // From the tab's opening to the launch, or to the lock's release where nothing was launched.
      const from = events.findIndex(({ args }) => args.includes('space.new'));
      const to = events.findIndex(({ tool, args }) => tool === 'hc' && args[0] === 'run');
      over[row] = from < 0 ? [] : overLimit(events.slice(from, to < 0 ? events.findIndex(({ tool }) => tool === 'unlock') : to + 1));
      const before = events.slice(0, Math.max(to, 0));
      // The first such read after the tab opens, so that a second read of the record is named too.
      const recheck = before.findIndex(({ tool, args }, index) => index > from && tool === 'hc' && args[0] === 'get' && args[1] === job.coordinatorAddresses[0]);
      // A launch with no such read is named, so that it cannot pass with nothing to show.
      late[row] = to < 0 ? [] : recheck < 0 ? ["no read of the home's Coordinator record"]
        : before.slice(recheck + 1).filter(({ tool }) => ['hc', 'herdr-app', 'exec', 'pause'].includes(tool)).map(({ tool, args }) => `${tool} ${args.join(' ')}`);
      // No document fixes the words that refuse a live sibling job, or one that may be a sibling.
      const shown = anyCause ? reports.map(([ref, reason]) => [ref, reason.replace(/(?<=^Card 5 not started: ).+$/, '<cause>')]) : reports;
      assert.deepEqual({ code, cards: launchedCards(launches), opened, journal: readJournal(world),
        leaked: `${lines.join('\n')}${readFileSync(round.file.path, 'utf8')}`.includes('sk-SECRET'), reports: shown },
        expected, lines.join('\n'));
      if (said) assert.ok(lines.includes(said), lines.join('\n'));
    });
  }
  await t.test('every Herdr call from the tab opening to the launch or refusal takes a time limit', () => {
    const none = Object.fromEntries(Object.keys(rows).map((row) => [row, []]));
    assert.deepEqual({ unlimited, over, late }, { unlimited: none, over: none, late: none });
  });
});

// new behaviour: card #784, criterion 4. Oracle: herdr-home.md's lines for a full worker and an incomplete list, each count taken from the row's own
// jobs and journals. A journal counts against another worker only where the lead file enrols that worker with the journal's own Home. Wire
// proof: the journals are files in a real state folder. Recurring cost: one Home and clone, ten starts and one round over real Git, no network.
test('ANTI-REGRESSION: 784 an unresolved launch takes a worker place for manual and automatic starts', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const world = placedWorld(t);
  const full = (places, cards) => `Card 5 not started: ${places} running places on worker worker are taken (cards ${cards}).`;
  const ONE = full('1 of 1', '21 (launch unresolved)');
  const sibling = (job) => addWorkerJob(job, 'worker/t21', 'R_sibling', 'live');
  const unlisted = { address: 't21', agent: 'claude', cwd: WORKER_HOME, name: 'other-job-21', parent: 't0', state: 'live', turn: 0 };
  /** @type {Record<string, { cap?: number, stand?: () => void, arrange?: (job: HomeJob) => void, said: string, automatic?: true } & Pick<PlacedOptions, 'atLock' | 'ownList'>>} */
  const rows = {
    "another repository's launch, a manual start": { stand: () => standLaunch(world), said: ONE },
    "another repository's launch, an automatic start": { stand: () => standLaunch(world), said: ONE, automatic: true },
    'that launch written as the lock is taken': { atLock: () => { standLaunch(world); }, said: ONE },
    'an unreadable journal': { stand: () => standLaunch(world, { text: '{' }), said: ONE },
    "a job of another repository that only the worker's own list holds": { said: 'Card 5 not started: the job list for the card is incomplete; start the card again.',
      ownList: (reply, _launched, words) => (words.some((word) => word.startsWith('fabraik.card=')) ? reply : ownListReply([unlisted])) },
    'a counted job and the journal of its own launch': { cap: 2, arrange: sibling, stand: () => standLaunch(world, { repositoryId: 'R_sibling' }), said: full('2 of 2', '21, 21 (launch unresolved)') },
    'control: a counted job and a launch on another worker': { cap: 2, arrange: sibling, stand: () => standLaunch(world, { worker: 'spare' }), said: LAUNCHED },
    "a launch on another worker under another repository's file name": { stand: () => standLaunch(world, { repositoryId: 'R_sibling', worker: 'spare', labels: { 'fabraik.repository': 'R_other' } }), said: ONE },
    'a launch on another worker whose card label is a list': { stand: () => standLaunch(world, { repositoryId: 'R_sibling', worker: 'spare', labels: { 'fabraik.card': ['21'] } }), said: ONE },
    'a launch on a worker that is not enrolled': { stand: () => standLaunch(world, { worker: 'gone', workerHome: '/home/gone/home' }), said: ONE },
    'a launch on another worker with another Home path than the enrolled one': { stand: () => standLaunch(world, { worker: 'spare', workerHome: '/home/moved/home' }), said: ONE },
  };
  for (const [row, { cap = 1, stand, arrange, said, automatic, atLock, ownList }] of Object.entries(rows)) {
    await t.test(row, async () => {
      const job = placedJob(world, { pages: boardOf(5) });
      arrange?.(job);
      stand?.();
      const options = { lead: () => placedLead({ cap }), atLock, ownList };
      const { code, lines } = automatic ? await placedRound(world, job, automaticRound(t, job, world.home), options) : await startPlaced(world, job, options);
      const launches = said === LAUNCHED ? 1 : 0;
      assert.deepEqual({ code, said: lines.includes(said), launches: job.runs().length, journal: readJournal(world) },
        { code: launches ? 0 : automatic ? 4 : 1, said: true, launches, journal: undefined }, lines.join('\n'));
    });
  }
});

// new behaviour: card #784, criterion 1. Oracle: the criterion's one first job, which an earlier launch with an unknown outcome may already be, and
// the reconciliation's own gap line for such a launch. Wire proof: the journals are files in a real state folder. Recurring cost: one Home
// and clone, and six rounds over real Git, no network.
test("ANTI-REGRESSION: 784 an uncertain worker launch holds the project's other cards", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const world = placedWorld(t);
  const UNCERTAIN = '#5: launch outcome uncertain';
  const stand = (text) => standLaunch(world, { repositoryId: 'R_enrolled', card: 5, text });

  await t.test('the launch reply is lost and no job shows: held, its journal kept', async () => {
    const job = placedJob(world, { pages: boardOf(5) });
    job.remoteRun = { starts: false, reply: () => { throw new Error('hc run timed out after 30000 ms'); } };
    const { code, launches, lines } = await placedRound(world, job, automaticRound(t, job, world.home));
    assert.deepEqual({ code, cards: launchedCards(launches), kept: readJournal(world) !== undefined }, { code: 4, cards: ['fabraik.card=5'], kept: true }, lines.join('\n'));
  });
  for (const [row, text] of Object.entries({ 'its journal': undefined, 'an unreadable journal': '{' })) {
    await t.test(`${row} holds the card that is then first on the board`, async () => {
      const job = placedJob(world, { pages: boardOf(6, 5) });
      stand(text);
      const { code, launches, reports, lines } = await placedRound(world, job, automaticRound(t, job, world.home), { card: 6 });
      assert.deepEqual({ code, cards: launchedCards(launches), held: citing(reports, UNCERTAIN).filter(([ref]) => ref === '#6'), kept: readJournal(world) !== undefined },
        { code: 4, cards: [], held: [['#6', UNCERTAIN]], kept: true }, lines.join('\n'));
    });
  }
  /** @type {Record<string, { state: () => string, starts?: true }>} */
  const offBoard = {
    'closed: the next card starts': { state: () => 'CLOSED', starts: true },
    'still open: the next card waits': { state: () => 'OPEN' },
    'unreadable: the next card waits': { state: () => { throw new Error('HTTP 502: Bad Gateway'); } },
  };
  for (const [row, { state, starts = false }] of Object.entries(offBoard)) {
    await t.test(`its card is off the board and ${row}`, async () => {
      const job = placedJob(world, { pages: boardOf(6) });
      stand();
      const rawGh = (args) => (args.join(' ') === `issue view 5 --repo ${ENROLLED_OWNER}/enrolled --json state` ? JSON.stringify({ state: state() }) : job.tracker.options.rawGh(args));
      const { code, launches, lines } = await placedRound(world, job, automaticRound(t, job, world.home), { card: 6, options: { rawGh } });
      assert.deepEqual({ complete: code === 0, cards: launchedCards(launches), kept: readJournal(world) !== undefined },
        { complete: starts, cards: starts ? ['fabraik.card=6'] : [], kept: true }, lines.join('\n'));
    });
  }
});

// new behaviour: card #784, criterion 3. Oracle: the criterion's hold of the placed project alone with its cause on record, herdr-home.md's refusal
// lines, the hold line of card #609, and the exit 6 and reset line of a GitHub quota stop. Wire proof: the rows that read the saved
// reconciliation record, and the three over a real checkout and followMain. The others run in process and read the printed report lines.
// Recurring cost: one Home and clone, and nine rounds over real Git, no network.
test('ANTI-REGRESSION: 784 an unready worker holds only the projects placed on it and records why', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const world = placedWorld(t);
  const { enrolled } = world;
  const held = (cause) => [['#5', cause], ['#6', cause]];
  const offline = (job) => { job.machines = [{ name: 'worker', state: 'needs_login' }]; };

  await t.test('the worker is offline: each Ready card records why', async () => {
    const job = placedJob(world);
    offline(job);
    const { code, launches, reports, lines } = await placedRound(world, job, automaticRound(t, job, world.home));
    assert.deepEqual({ code, launches, reports: citing(reports, DISCONNECTED) }, { code: 4, launches: [], reports: held(DISCONNECTED) }, lines.join('\n'));
  });

  /** @type {Record<string, { said: string, arrange?: (job: HomeJob) => void } & PlacedOptions>} */
  const refusals = {
    'the preparation is refused': { prepared: [preparedLine(5, world.commit, { ready: false, code: 'home-changed' })], said: 'worker worker could not prepare the job: home-changed.' },
    'the worker is signed in to another GitHub account': { answers: { [WORKER_LOGIN_READ]: { stdout: 'someone-else\n' } },
      said: 'worker worker is not ready for project enrolled: it is signed in to another GitHub account than --login names.' },
    'the worker is full': { lead: () => placedLead({ cap: 1 }), arrange: (job) => addWorkerJob(job, 'worker/t21', 'R_other', 'live'),
      said: '1 of 1 running places on worker worker are taken (cards 21).' },
  };
  for (const [row, { said, arrange, ...options }] of Object.entries(refusals)) {
    await t.test(`${row}: the card's report line says so`, async () => {
      const job = placedJob(world);
      arrange?.(job);
      const { code, launches, lines } = await placedRound(world, job, automaticRound(t, job, world.home), options);
      assert.deepEqual({ code, launches, reported: lines.includes(`${ENROLLED_OWNER}/enrolled #5: Card 5 not started: ${said}`) }, { code: 4, launches: [], reported: true }, lines.join('\n'));
    });
  }

  await t.test("a project on this machine starts while another project's job on a worker cannot be read", async () => {
    const job = placedJob(world, { pages: boardOf(5) });
    job.machines = CONNECTED;
    addWorkerJob(job, 'spare/t31', 'R_other', 'live');
    job.replies['spare/t31'] = { code: 1, stdout: '', stderr: 'no answer from spare' };
    const round = automaticRound(t, job, world.home);
    const { code, lines } = await placedRound(world, job, round, { lead: () => placedLead({ placement: 'local' }) });
    assert.deepEqual({ code, launched: round.launched() }, { code: 0, launched: ['fabraik.card=5'] }, lines.join('\n'));
  });

  await t.test("this project's own job listing fails: a fixed cause, never the listing's error text", async () => {
    const cause = "worker jobs unknown: this project's job records on its worker could not be read";
    const job = placedJob(world);
    addWorkerJob(job, 'worker/t21', 'R_other', 'live');
    const { hc } = job;
    job.hc = async (args) => (args[0] === 'ls' && args.includes('fabraik.repository=R_enrolled') && !args.some((word) => word.startsWith('fabraik.card='))
      ? { code: 1, stdout: '', stderr: 'login failed for sk-SECRET' } : hc(args));
    const round = automaticRound(t, job, world.home);
    const { code, launches, reports, lines } = await placedRound(world, job, round);
    assert.deepEqual({ code, launches, reports: citing(reports, cause), leaked: `${lines.join('\n')}${readFileSync(round.file.path, 'utf8')}`.includes('sk-SECRET') },
      { code: 4, launches: [], reports: held(cause), leaked: false }, lines.join('\n'));
  });

  // The clone's fetched main is ahead of its checkout from here on.
  const localOid = pinGit(enrolled, 'rev-parse', 'refs/heads/main');
  advanceMain(enrolled, 'M2');
  pinGit(enrolled, 'reset', '--hard', localOid);
  /** @type {Record<string, { arrange: (job: HomeJob) => void, spent?: true, status?: number, said: string, reports: string[][] }>} */
  const stale = {
    'the worker is offline while main is behind: main stays, and each Ready card records why': { arrange: offline, said: `Root update held: ${DISCONNECTED}.`, reports: held(DISCONNECTED) },
    "control: the project's own retained worker job holds a main that is behind, with no report": { arrange: (job) => addWorkerJob(job, 'worker/t21', 'R_enrolled'),
      said: 'Root update held: a job of project enrolled is live or retained in terminal worker/t21 on worker worker.', reports: [] },
    "the worker is offline while main is behind, and GitHub's quota runs out on the board read after the hold: the round stops with the reset": { arrange: offline,
      spent: true, status: 6, said: `GitHub refused a coordinator tracker read for quota; repeat it after ${new Date(RESET_SECONDS * 1000).toISOString()}.`, reports: [] },
  };
  for (const [row, { arrange, spent = false, status = 4, said, reports: expected }] of Object.entries(stale)) {
    await t.test(row, async () => {
      const job = placedJob(world);
      arrange(job);
      let refusing = false;
      const rawGh = (args) => {
        if (!refusing) return job.tracker.options.rawGh(args);
        if (args[1] === 'rate_limit') return JSON.stringify({ resources: { graphql: { limit: 5000, remaining: 0, reset: RESET_SECONDS } } });
        throw new Error('API rate limit exceeded for user ID 12345');
      };
      // The quota runs out only once followMain has made its own reads.
      const follow = async (options) => {
        const result = await followMain(options);
        refusing = spent;
        return result;
      };
      const { code, launches, reports, lines } = await placedRound(world, job, automaticRound(t, job, world.home), { options: { followMain: follow, rawGh } });
      assert.deepEqual({ code, launches, said: lines.includes(said), main: pinGit(enrolled, 'rev-parse', 'refs/heads/main'), reports: citing(reports, DISCONNECTED) },
        { code: status, launches: [], said: true, main: localOid, reports: expected }, lines.join('\n'));
    });
  }
});

// new behaviour: card #839, criteria 1 and 3. Oracle: the criteria's start of a card no machine holds a job of, whatever the worker's list says of
// its peers' terminals, and the launched and refused lines of cards #577 and #784. Wire proof: the journal is a file in a real state folder.
// Recurring cost: one Home and clone, two starts and one round over real Git, no network.
test("ANTI-REGRESSION: 839 coordinator home: a worker's own list ignores the terminals of its peer machines", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const world = placedWorld(t);
  // Adds this machine's live job of another repository to `job`, and gives the worker's own list with it under the peer name `host`, beside a
  // second peer's record that is neither live nor finished.
  /** @param {HomeJob} job */
  const peered = (job) => {
    job.addJob('t11', 11, 'claude', 'working', { 'fabraik.space': 'spother', 'fabraik.repository': 'R_other' });
    const local = job.terminals.at(-1);
    const peers = [{ ...local, address: 'host/t11' }, { ...local, address: 'spare/t33', state: 'lost' }];
    return (reply) => ownListReply([...JSON.parse(Buffer.from(JSON.parse(reply.stdout).stdout, 'base64').toString()).terminals, ...peers]);
  };

  await t.test('a manual start launches the card', async () => {
    const job = placedJob(world);
    const { code, lines } = await startPlaced(world, job, { ownList: peered(job) });
    assert.deepEqual({ code, lines, launches: job.runs().length }, { code: 0, lines: [LAUNCHED], launches: 1 });
  });

  await t.test('an automatic round launches the Ready card', async () => {
    const job = placedJob(world, { pages: boardOf(5) });
    const ownList = peered(job);
    const { code, lines } = await placedRound(world, job, automaticRound(t, job, world.home), { ownList });
    assert.deepEqual({ code, launches: job.runs().length, journal: readJournal(world) }, { code: 0, launches: 1, journal: undefined }, lines.join('\n'));
  });

  await t.test('a refused launch that left no job on the worker clears its journal', async () => {
    const job = placedJob(world);
    job.remoteRun = { starts: false, reply: () => launchRefused('name_taken') };
    const withPeers = peered(job);
    const { code, lines } = await startPlaced(world, job, { ownList: (reply, launched) => (launched ? withPeers(reply) : reply) });
    assert.deepEqual({ code, lines, launches: job.runs().length, left: readJournal(world) !== undefined },
      { code: 1, lines: ['Card 5 not started: Herdr refused the launch on worker worker (name_taken); nothing was started.'], launches: 1, left: false });
  });
});
