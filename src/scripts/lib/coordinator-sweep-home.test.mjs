// coordinator-sweep-home.test.mjs: the coordinator sweep of finished jobs launched from the Home, through the project sweep and its witness.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { SCRIPTS, OFF_LINUX, settingsText, space, ENROLLED_OWNER, wakeBytes, wakeSweepFixture, wakeAbsent, wakeClose,
  wakeGitEffect, wakeOutcome, wakeChangeNative, wakeProofBytes } from './coordinator-fixtures.mjs';

// new behaviour: card #250's guard, witness and cleanup criterion for a Home-root launch. The Home's project sweep takes
// the witness path under the Home's fetched main, finds the job terminal the Home launched through its repository label,
// and keeps the job without its own product's witness of that generation. Oracle: the plan's S5 inputs and exact hold line.
// Recurring cost: seven disposable Home fixtures with real Git and native command doubles, eight sweeps, no network.
test("ANTI-REGRESSION: Home cleanup removes a finished enrolled job only through the project sweep on its own product's witness, and keeps it otherwise", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 5;
  const name = 'selected';
  const UNENABLED = "an enrolled project's job is removed only on its Herdr witness, which the Home's fetched main does not enable";
  const sweep = (f) => wakeOutcome(f.effect(['sweep', '--project', name]));
  // A Home whose finished, merged card 5 job of `selected` is otherwise removable, its live terminal launched at the Home.
  const fixture = ({ herdr = true, finished = false } = {}) => {
    const f = wakeSweepFixture(t, { local: [card], enrolled: name, homeLaunch: true, finished });
    if (!herdr) {
      writeFileSync(join(f.launchRoot, '.agents', 'factory-settings.json'), settingsText({ herdr: false }));
      f.git(f.launchRoot, 'commit', '-qam', 'Herdr off');
      f.git(f.launchRoot, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    }
    const address = f.addressOf(card);
    assert.equal(f.records[address].cwd, f.launchRoot);
    assert.equal(f.records[address].labels['fabraik.repository'], `R_${name}`);
    return { f, address, pane: f.paneOf(card), proof: f.coordinates.bytes(card) };
  };
  const kept = (f, observed) => {
    assert.equal(observed.result.status, 4, observed.said);
    assert.deepEqual(observed.trace.filter(wakeGitEffect), [], observed.said);
    assert.deepEqual(f.targets(card), f.before.get(card), observed.said);
    assert.deepEqual(observed.writes, [], observed.said);
  };
  // new behaviour: the one line that holds the job's terminal, whole.
  const heldLine = (observed, line) => assert.deepEqual(observed.said.split('\n').filter((entry) => entry.startsWith('sweep record ')), [line]);
  const retired = (f, observed, { address, pane, proof }) => {
    assert.equal(observed.result.status, 0, observed.said);
    assert.deepEqual(f.targets(card), wakeAbsent, observed.said);
    assert.deepEqual(observed.writes, [['hc', 'kill', address], wakeClose(pane), ['hc', 'rm', address]], observed.said);
    assert.equal(observed.after.records[address], undefined);
    assert.deepEqual(wakeProofBytes(proof), { checkpoint: null, witness: null });
  };
  const inputs = {
    'its witness: a first sweep stopped after its checkpoint keeps the job, and a second sweep retires it': () => {
      const job = fixture();
      const { f, address, proof } = job;
      wakeChangeNative(f, (world) => { world.behavior.reopenOnGet = 'before-stop'; });
      const first = sweep(f);
      kept(f, first);
      assert.ok(wakeBytes(proof.checkpoint), `the first sweep saved no checkpoint\n${first.said}`);
      assert.equal(wakeBytes(proof.witness), f.original.get(card));
      assert.deepEqual(first.after.records[address], f.records[address], 'the original terminal is still listed');
      wakeChangeNative(f, (world) => { world.behavior = {}; });
      f.providerReply(f.issueRead(card), JSON.stringify({ state: 'CLOSED', stateReason: 'COMPLETED' }));
      retired(f, sweep(f), job);
    },
    'no witness': () => {
      const { f, proof } = fixture();
      unlinkSync(proof.witness);
      const observed = sweep(f);
      kept(f, observed);
      heldLine(observed, 'sweep record t5: held: the associated native generation has no original checkout witness; '
        + "clears when the HEAD check in that job's checkout records its witness");
    },
    'no witness on a finished job': () => {
      const { f, proof } = fixture({ finished: true });
      unlinkSync(proof.witness);
      const observed = sweep(f);
      kept(f, observed);
      heldLine(observed, 'sweep record t5: held: the associated native generation has no original checkout witness; '
        + "clears when the sweep can verify that job's original checkout witness");
    },
    "no witness, the Home's Herdr off": () => {
      const { f, proof } = fixture({ herdr: false });
      unlinkSync(proof.witness);
      const observed = sweep(f);
      kept(f, observed);
      assert.ok(observed.said.includes(UNENABLED), observed.said);
    },
    'a witness of another generation': () => {
      const { f, proof } = fixture();
      const other = JSON.parse(f.original.get(card));
      writeFileSync(proof.witness, `${JSON.stringify({ ...other, terminalCreatedMs: other.terminalCreatedMs + 1 })}\n`, { mode: 0o600 });
      const observed = sweep(f);
      kept(f, observed);
      heldLine(observed, 'sweep record t5: held: the associated native generation has no valid original checkout witness; '
        + "clears when that job's original checkout witness is readable and matches it");
    },
    'the same product terminal at the Home with no placement and no checkpoint': () => {
      const { f, address } = fixture();
      wakeChangeNative(f, (world) => {
        for (const { tabs } of world.listings.spaces) {
          for (const tab of tabs) tab.terminals = tab.terminals?.filter(({ terminal }) => terminal !== address);
        }
      });
      kept(f, sweep(f));
    },
    "another project's terminal at the Home with the same card number": () => {
      const job = fixture();
      const { f } = job;
      const foreign = 't77';
      wakeChangeNative(f, (world) => {
        const own = world.records[job.address];
        world.records[foreign] = { ...own, address: foreign, name: `other-job-${card}`, state: 'finished', created_ms: own.created_ms + 7,
          labels: { ...own.labels, 'fabraik.space': 'sp-other', 'herdr.space': 'sp-other', 'herdr.tab': 'tb-other-5', 'fabraik.repository': 'R_other' } };
        world.listings.spaces.push({ ...space('sp-other', 'other', [], null, join(f.launchRoot, 'projects', 'other')),
          tabs: [{ id: 'tb-other-5', name: `job ${card}`, terminals: [{ terminal: foreign, pane: 'p-t77' }] }] });
      });
      const start = f.readNative();
      const observed = sweep(f);
      retired(f, observed, job);
      assert.deepEqual(observed.after.records[foreign], start.records[foreign]);
    },
  };
  const failed = [];
  for (const [input, check] of Object.entries(inputs)) {
    try {
      check();
    } catch (error) {
      failed.push(`${input}: ${/** @type {Error} */ (error).message}`);
    }
  }
  assert.deepEqual(failed, []);
});

// existing behaviour: card #434. An enrolled project's `prepare` script may run `git config core.hooksPath`, which in a
// linked worktree writes the clone's shared Git configuration and then fails the Home job preflight and the project sweep.
// With npm install scripts off, a real `npm ci` in the job's worktree leaves that setting unset, so both then pass; the same
// `npm ci` without it, in a throwaway repository, sets it. Oracle: npm's documented `ignore-scripts` behaviour, Git's shared
// linked-worktree configuration and card #434 criteria 1 and 2. Recurring cost: two offline dependency-free npm runs on one
// disposable Home fixture with real Git and native command doubles, one preflight, one sweep, no network.
test('ANTI-REGRESSION: npm ci with install scripts off in an enrolled Home job worktree leaves the clone\'s hooks path unset, and the home job preflight and sweep --project then pass', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 5;
  const name = 'selected';
  const f = wakeSweepFixture(t, { local: [card], enrolled: name, homeLaunch: true, finished: true });
  const scratch = dirname(f.launchRoot);
  const project = JSON.stringify({ name: 'p', version: '1.0.0', scripts: { prepare: 'git config core.hooksPath .githooks || true' } });
  const lockfile = JSON.stringify({ name: 'p', version: '1.0.0', lockfileVersion: 3, requires: true, packages: { '': { name: 'p', version: '1.0.0' } } });
  const childTmp = join(scratch, 'child-tmp');
  mkdirSync(childTmp);
  const nodeFolder = dirname(realpathSync.native(process.execPath));
  const npmCli = join(nodeFolder, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js');
  assert.ok(existsSync(npmCli), 'the fixture requires npm from the running Node distribution');
  const gitFolder = dirname(spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim());
  // Each child's environment is built here, so the runner's own npm_config_ignore_scripts never reaches it.
  const baseEnv = { PATH: [nodeFolder, gitFolder, '/usr/bin', '/bin'].join(':'), HOME: join(scratch, 'home'), TMPDIR: childTmp,
    GIT_CONFIG_GLOBAL: join(scratch, 'no-global-config'), GIT_CONFIG_NOSYSTEM: '1', npm_config_offline: 'true',
    npm_config_userconfig: join(scratch, 'npm-user-config'), npm_config_globalconfig: join(scratch, 'npm-global-config') };
  const npmCi = (folder, env) => {
    writeFileSync(join(folder, 'package.json'), project);
    writeFileSync(join(folder, 'npm-shrinkwrap.json'), lockfile);
    const done = spawnSync(process.execPath, [npmCli, 'ci'], { cwd: folder, env, encoding: 'utf8' });
    assert.equal(done.status, 0, done.stdout + done.stderr);
  };
  const hooksPath = (folder) => f.git(folder, 'config', '--get', 'core.hooksPath');

  // Control: without the setting, the same install in a linked worktree sets the shared hooks path of its own repository.
  const control = join(scratch, 'control');
  const controlJob = join(scratch, 'control-job');
  mkdirSync(control);
  f.git(control, 'init', '-q', '-b', 'main');
  f.git(control, 'commit', '--allow-empty', '-qm', 'control');
  f.git(control, 'worktree', 'add', '-q', '--detach', controlJob);
  npmCi(controlJob, baseEnv);
  assert.equal(hooksPath(control), '.githooks');

  // The job's package files stay out of the clone's status as ignored files.
  writeFileSync(join(f.root, '.git', 'info', 'exclude'), '/package.json\n/npm-shrinkwrap.json\n/node_modules/\n');
  npmCi(f.checkout(card), { ...baseEnv, npm_config_ignore_scripts: 'true' });
  assert.throws(() => hooksPath(f.root), { status: 1 });

  const preflight = spawnSync(process.execPath, [join(SCRIPTS, 'resume-start.mjs'), '--home-job', name, String(card), 'claude', '--preflight-only'],
    { cwd: f.launchRoot, env: baseEnv, encoding: 'utf8' });
  assert.equal(preflight.status, 0, preflight.stdout + preflight.stderr);
  const swept = wakeOutcome(f.effect(['sweep', '--project', name]));
  assert.equal(swept.result.status, 0, swept.said);
  assert.deepEqual(f.targets(card), wakeAbsent, swept.said);
});

// new behaviour: card #89's cleanup of an enrolled Codex job launched at its Home. The Home's project sweep reads the job's
// version 2 binding where the job was launched, at the Home, and retires the finished job on its witness of the product
// clone. Oracle: the plan's C3b row and the retirement effects of a finished job in the Codex wake test above.
// Recurring cost: one disposable Home fixture with real Git and native command doubles, one sweep, no network.
test('ANTI-REGRESSION: Home cleanup retires a finished enrolled Codex job on its Home-launched witness', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 5;
  const f = wakeSweepFixture(t, { local: [card], enrolled: 'selected', homeLaunch: true, codexJob: true, finished: true });
  const address = f.addressOf(card);
  const pane = f.paneOf(card);
  const proof = f.coordinates.bytes(card);
  const record = f.records[address];
  assert.deepEqual([record.state, record.cwd, record.labels['fabraik.runtime']], ['finished', f.launchRoot, 'codex']);
  assert.equal(f.checkout(card), join(f.launchRoot, 'worktrees', 'selected', 'job-5'));
  const witness = JSON.parse(/** @type {string} */ (f.original.get(card)));
  assert.deepEqual([witness.root, witness.launchFolder, witness.runtime], [join(f.launchRoot, 'projects', 'selected'), f.launchRoot, 'codex']);
  const start = f.readNative();

  const observed = wakeOutcome(f.effect(['sweep', '--project', 'selected']));
  assert.equal(observed.result.status, 0, observed.said);
  assert.deepEqual(observed.writes, [wakeClose(pane), ['hc', 'rm', address]], observed.said);
  assert.deepEqual(f.targets(card), wakeAbsent, observed.said);
  assert.deepEqual(wakeProofBytes(proof), { checkpoint: null, witness: null });
  const { [address]: _retired, ...kept } = observed.after.records;
  const { [address]: _listed, ...others } = start.records;
  assert.deepEqual(kept, others, 'the sweep retires that generation only');
});

// new behaviour: card #250's review repair R13. A project sweep removes an enrolled job only on proof of its own terminal
// generation, so readable native lists that hold no record of the job, with no witness and no checkpoint, keep it.
// Oracle: .agents/skills/resume/references/home-job.md (removal only through the scoped project sweep on the job's own
// witness). Recurring cost: one disposable Home fixture with real Git and native command doubles, one sweep, no network.
test('ANTI-REGRESSION: a project sweep keeps a merged enrolled job whose native lists hold no record of it and which has no witness or checkpoint', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 5;
  const f = wakeSweepFixture(t, { local: [card], enrolled: 'selected', homeLaunch: true });
  const address = f.addressOf(card);
  const proof = f.coordinates.bytes(card);
  unlinkSync(proof.witness);
  // The job's kept terminal and its pane were removed, so neither native list names the job.
  wakeChangeNative(f, (world) => {
    delete world.records[address];
    for (const space of world.listings.spaces) {
      space.tabs = space.tabs.filter(({ terminals }) => !terminals.some(({ terminal }) => terminal === address));
    }
  });
  assert.deepEqual(wakeProofBytes(proof), { checkpoint: null, witness: null });
  const observed = wakeOutcome(f.effect(['sweep', '--project', 'selected']));
  assert.equal(observed.result.status, 4, observed.said);
  assert.deepEqual(observed.trace.filter(wakeGitEffect), [], observed.said);
  assert.deepEqual(f.targets(card), f.before.get(card), observed.said);
  assert.deepEqual(observed.writes, [], observed.said);
});

// new behaviour: card #250's review repair R14. Only the Coordinator's scoped project sweep removes an enrolled project's
// job, so the unscoped closeout sweep run at the Home keeps a finished job of an entry that records a repositoryId, even
// with its valid witness, and names that hold; a legacy entry with no repositoryId keeps ordinary cleanup.
// Oracle: .agents/skills/resume/references/home-job.md and the cleanup hold sentence HOME_SWEEP_ONLY in
// closeout-cleanup.mjs. Recurring cost: two disposable Home fixtures with real Git and native command doubles, two sweeps,
// no network.
test('ANTI-REGRESSION: the unscoped closeout sweep at the Home keeps an enrolled project\'s finished job and names the project sweep', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 5;
  const HOME_SWEEP_ONLY = "an enrolled project's job is removed only by the Home's project sweep";
  const fixture = () => {
    const f = wakeSweepFixture(t, { local: [card], enrolled: 'selected', homeLaunch: true, finished: true });
    assert.equal(wakeBytes(f.coordinates.bytes(card).witness), f.original.get(card));
    // The unscoped sweep starts at the Home's own checkout, which reads its origin before it reaches the listed projects.
    f.git(f.launchRoot, 'remote', 'add', 'origin', `https://github.com/${ENROLLED_OWNER}/home.git`);
    return f;
  };
  const closeoutSweep = (f) => wakeOutcome(f.effect(['--sweep'], join(SCRIPTS, 'closeout-cleanup.mjs')));

  const legacy = fixture();
  const list = join(legacy.launchRoot, '.agents', 'home-projects.json');
  const { projects } = JSON.parse(readFileSync(list, 'utf8'));
  writeFileSync(list, JSON.stringify({ projects: projects.map(({ repositoryId: _recorded, ...entry }) => entry) }));
  legacy.git(legacy.launchRoot, 'commit', '-qam', 'list the project as a legacy entry');
  legacy.git(legacy.launchRoot, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const ordinary = closeoutSweep(legacy);
  // A legacy entry's clone keeps no settings of its own, so ordinary cleanup removes the merged job without Herdr.
  assert.equal(ordinary.result.status, 0, ordinary.said);
  assert.equal(ordinary.said.includes(HOME_SWEEP_ONLY), false, ordinary.said);
  assert.deepEqual(legacy.targets(card), wakeAbsent, ordinary.said);
  assert.deepEqual(ordinary.writes, [], ordinary.said);

  const enrolled = fixture();
  const kept = closeoutSweep(enrolled);
  assert.equal(kept.result.status, 4, kept.said);
  assert.ok(kept.said.includes(HOME_SWEEP_ONLY), kept.said);
  assert.deepEqual(kept.trace.filter(wakeGitEffect), [], kept.said);
  assert.deepEqual(enrolled.targets(card), enrolled.before.get(card), kept.said);
  assert.deepEqual(kept.writes, [], kept.said);
  assert.equal(wakeBytes(enrolled.coordinates.bytes(card).witness), enrolled.original.get(card));
});

// new behaviour: card #250's review repair R16. An enrolled project's clone may live anywhere the Home's list names, so the
// unscoped closeout sweep at the Home keeps a finished job of a coordinated entry that records a repositoryId whose clone
// is outside the Home's projects folder, even with its valid witness. Oracle: .agents/skills/resume/references/home-job.md
// (only the scoped project sweep removes an enrolled job). Recurring cost: one disposable Home fixture with real Git and
// native command doubles, one sweep, no network.
test('ANTI-REGRESSION: the unscoped closeout sweep at the Home keeps an enrolled project\'s finished job whose clone is outside the Home\'s projects folder', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 5;
  const f = wakeSweepFixture(t, { local: [card], enrolled: 'selected', homeLaunch: true, finished: true, cloneFolder: join('elsewhere', 'selected') });
  assert.equal(f.root, join(f.launchRoot, 'elsewhere', 'selected'));
  const [entry] = JSON.parse(readFileSync(join(f.launchRoot, '.agents', 'home-projects.json'), 'utf8')).projects;
  assert.deepEqual([entry.path, entry.repositoryId, entry.coordinated], [f.root, 'R_selected', true]);
  assert.equal(f.before.get(card).registered, true, 'the job worktree is registered at the moved clone');
  assert.equal(wakeBytes(f.coordinates.bytes(card).witness), f.original.get(card));
  // The unscoped sweep starts at the Home's own checkout, which reads its origin before it reaches the listed projects.
  f.git(f.launchRoot, 'remote', 'add', 'origin', `https://github.com/${ENROLLED_OWNER}/home.git`);
  const kept = wakeOutcome(f.effect(['--sweep'], join(SCRIPTS, 'closeout-cleanup.mjs')));
  assert.equal(kept.result.status, 4, kept.said);
  assert.deepEqual(kept.trace.filter(wakeGitEffect), [], kept.said);
  assert.deepEqual(f.targets(card), f.before.get(card), kept.said);
  assert.deepEqual(kept.writes, [], kept.said);
});

// new behaviour: card #250's refinement. An entry that records a repositoryId takes the Home launch path only when it passes
// the Home launch checks; one that fails them removes nothing and names the failed check, never falling back to the
// clone's own cleanup. Oracle: the coordinator's revised S5 contract. Recurring cost: one disposable Home fixture with
// real Git and native command doubles, one sweep, no network.
test('ANTI-REGRESSION: a project sweep keeps a finished job of an entry that records a repositoryId but fails the Home launch checks', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 5;
  const f = wakeSweepFixture(t, { local: [card], enrolled: 'selected', homeLaunch: true });
  // The Home now lists the clone at projects/selected under the name `renamed`, so it is not at projects/renamed.
  const list = join(f.launchRoot, '.agents', 'home-projects.json');
  const { projects } = JSON.parse(readFileSync(list, 'utf8'));
  writeFileSync(list, JSON.stringify({ projects: projects.map((entry) => ({ ...entry, name: 'renamed' })) }));
  f.git(f.launchRoot, 'commit', '-qam', 'rename the entry');
  f.git(f.launchRoot, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  assert.equal(JSON.parse(readFileSync(list, 'utf8')).projects[0].repositoryId, 'R_selected');
  const observed = wakeOutcome(f.effect(['sweep', '--project', 'renamed']));
  assert.equal(observed.result.status, 4, observed.said);
  assert.ok(observed.said.includes(`is not the home's ${join(f.launchRoot, 'projects', 'renamed')}`), observed.said);
  assert.deepEqual(observed.trace.filter(wakeGitEffect), [], observed.said);
  assert.deepEqual(f.targets(card), f.before.get(card), observed.said);
  assert.deepEqual(observed.writes, [], observed.said);
});
