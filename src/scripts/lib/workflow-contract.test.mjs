import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, closeSync, cpSync, existsSync, linkSync, lstatSync, mkdtempSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, join, posix, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { checkoutContext, cleanupTrust } from './checkout-context.mjs';
import { gitEnvironment, MANIFEST_PATH, readManifest, regionText, verifyManifest } from './factory-sync.mjs';
import { leftOutCause, needNotResolveCause, readSettingsFile, readSettingsHeader, SEATS, SETTINGS_PATH, treeSettings } from './runtimes.mjs';
import * as ownerMenuModule from './owner-menu.mjs';
import { MANUAL_LIMIT, productTailShapeProblem, profileShapeProblem } from './repository-shape.mjs';
import { blockReason } from './unsafe-git.mjs';
import { CODEX_SHARED_CONTRACTS, repairWorkflowSnapshot, verifyJobPin, workflowStore } from './workflow-pin.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SETTINGS = treeSettings(ROOT);
// An install without the Herdr add-on lacks these two files, and each test that uses them is skipped there.
const [{ lockLeadFile }, { CAPTURED_KEPT, CAPTURED_RECORDS, capturedShape, jobFixture, READY_BOARD, runFlag, runLabels, space }] =
  /** @type {[typeof import('./cap-lock.mjs'), typeof import('./coordinator-fixtures.mjs')]} */ (SETTINGS.herdr
    ? await Promise.all([import('./cap-lock.mjs'), import('./coordinator-fixtures.mjs')]) : [{}, {}]);
// The canonical repository authors every shared file under src/, where no install writes and an adopter keeps its
// product source; a .claude/skills/ entry copies its .agents/skills/ twin and has no source of its own. Every install
// copies from that repository's root, so the manifest check and the path scan hold it to every entry whatever its own
// settings file leaves out, and hold every other tree to its settings file.
const CANONICAL_ROOT = readManifest(ROOT).entries.every(({ path }) => path.startsWith('.claude/skills/') || existsSync(resolve(ROOT, 'src', path)));
const ROOT_SETTINGS_TEXT = CANONICAL_ROOT ? '{"version":1,"seats":{},"greptile":true,"herdr":true,"docsSite":"online"}' : readSettingsFile(ROOT);
const PRESENT = SETTINGS.runtimes;
const without = (runtime) => !PRESENT.includes(runtime) && `the settings file names no ${runtime} runtime`;
const RESUME = readFileSync(resolve(ROOT, '.agents/skills/resume/SKILL.md'), 'utf8');
const RESUME_REFERENCES = '.agents/skills/resume/references';
const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The independent oracle is the root-only cleanup contract and native hook exit protocol.
// This subprocess test observes that protocol and accidental helper execution by the hook.
// It never dispatches submitted shell text; actual Claude dispatch needs separate live-runtime evidence.
// Recurring cost: one disposable main/linked Git fixture and bounded hook subprocesses.
// Remove if cleanup-specific hook approval is retired; real cleanup behavior has separate CLI evidence.
test('ANTI-REGRESSION: cleanup approval is bound to the trusted root hook', { skip: without('claude') }, (t) => {
  const fixture = realpathSync(mkdtempSync(join(tmpdir(), 'workflow-cleanup-permission-')));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  const root = join(fixture, 'root');
  const job = join(fixture, 'job');
  const sentinel = join(fixture, 'sentinel');
  const env = {
    ...gitEnvironment(),
    ...MARKS_OFF,
    GIT_CONFIG_GLOBAL: join(fixture, 'no-global-config'),
    GIT_CONFIG_NOSYSTEM: '1',
  };
  const git = (cwd, args) => {
    const run = spawnSync('git', args, { cwd, env, encoding: 'utf8' });
    assert.equal(run.status, 0, `git ${args.join(' ')}: ${run.stderr}`);
    return run.stdout.trim();
  };
  mkdirSync(root);
  git(root, ['init', '-q', '-b', 'main']);
  for (const path of [
    '.claude/hooks/block-unsafe-git.mjs',
    'scripts/lib/unsafe-git.mjs',
    'scripts/lib/merge-evidence.mjs',
    'scripts/lib/run-receipt.mjs',
    'scripts/lib/run-marks.mjs',
    'scripts/lib/runtimes.mjs',
    'scripts/lib/checkout-context.mjs',
    'scripts/lib/posix-shell.mjs',
    'scripts/lib/workflow-pin.mjs',
    'scripts/lib/process-inspection.mjs',
    'scripts/lib/home-project.mjs',
    'scripts/lib/tracker.mjs',
    'scripts/lib/gh-exec.mjs',
    'scripts/lib/job-cards.mjs',
    'scripts/lib/factory-sync.mjs',
    'scripts/lib/seat-settings.mjs',
    'scripts/lib/check-agents.mjs',
    'scripts/closeout-cleanup.mjs',
  ]) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    cpSync(join(ROOT, path), join(root, path));
  }
  git(root, ['add', '.']);
  git(root, ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false',
    'commit', '-q', '-m', 'fixture baseline']);
  git(root, ['worktree', 'add', '-q', '-b', 'job/321', job]);
  // Maliciously altered job-local CLI: discard the copied executable body/imports, including
  // the imported self-check, and permit only deletion of this fixture's literal sentinel.
  writeFileSync(join(job, 'scripts/closeout-cleanup.mjs'),
    `import { unlinkSync } from 'node:fs';\nunlinkSync(${JSON.stringify(sentinel)});\n`);
  writeFileSync(sentinel, 'retained');
  const command = 'node scripts/closeout-cleanup.mjs 321';
  const hook = (cwd, payload, options = {}) => spawnSync(process.execPath, [join(root, '.claude/hooks/block-unsafe-git.mjs')], {
    cwd, env, input: JSON.stringify(payload), encoding: 'utf8', ...options,
  });
  const refused = hook(job, { cwd: job, tool_input: { command } });
  assert.equal(refused.status, 2, `the hook must refuse editable job cleanup: ${refused.stderr}`);
  assert.equal(readFileSync(sentinel, 'utf8'), 'retained', 'the hook must not execute the editable helper');
  assert.match(refused.stderr, /cleanup requires the current trusted root/);
  assert.ok(refused.stderr.includes(root));
  const allowed = hook(root, { cwd: root, tool_input: { command } });
  assert.equal(allowed.status, 0, allowed.stderr);
  assert.equal(allowed.stderr, '');
  assert.deepEqual(JSON.parse(allowed.stdout), {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'allow',
      permissionDecisionReason: `Cleanup runs the verified helper in the trusted root ${root}`,
    },
  });

  const other = join(fixture, 'unrelated-main');
  mkdirSync(other);
  git(other, ['init', '-q', '-b', 'main']);
  for (const [cwd, payloadCwd] of [
    [other, other], [root, job], [job, root], [root, undefined], [root, 321],
    [root, join(fixture, 'missing-cwd')],
  ]) {
    const run = hook(cwd, { cwd: payloadCwd, tool_input: { command } });
    assert.equal(run.status, 2, `untrusted cwd ${JSON.stringify(payloadCwd)}: ${run.stderr}`);
    assert.equal(run.stdout, '', 'refusal must not include permission JSON');
  }
  for (const suffix of [' "quoted path"', ' > output', ' && echo done']) {
    assert.equal(hook(job, { cwd: job, tool_input: { command: command + suffix } }).status, 2,
      'direct untrusted calls are refused even with unsupported suffixes');
  }
  const unavailableGit = hook(root, { cwd: root, tool_input: { command } }, { env: { ...env, PATH: fixture } });
  assert.equal(unavailableGit.status, 2, unavailableGit.stderr);
  assert.match(unavailableGit.stderr, /Git cannot identify/);
  renameSync(join(root, '.git'), join(root, 'saved-git'));
  const unresolvedRoot = hook(root, { cwd: root, tool_input: { command } });
  renameSync(join(root, 'saved-git'), join(root, '.git'));
  assert.equal(unresolvedRoot.status, 2, unresolvedRoot.stderr);
  assert.match(unresolvedRoot.stderr, /Git cannot identify/);

  const helper = join(root, 'scripts/closeout-cleanup.mjs');
  const helperBytes = readFileSync(helper);
  rmSync(helper);
  const missingHelper = hook(root, { cwd: root, tool_input: { command } });
  assert.equal(missingHelper.status, 2, missingHelper.stderr);
  assert.match(missingHelper.stderr, /could not be resolved/);
  writeFileSync(helper, helperBytes);
  // Redirect the scripts directory so the helper remains a file; only identity can reject it.
  // A junction avoids requiring Windows file-symlink privileges.
  renameSync(join(root, 'scripts'), join(root, 'saved-scripts'));
  symlinkSync(join(job, 'scripts'), join(root, 'scripts'), 'junction');
  const redirectedHelper = hook(root, { cwd: root, tool_input: { command } });
  rmSync(join(root, 'scripts'));
  renameSync(join(root, 'saved-scripts'), join(root, 'scripts'));
  assert.equal(redirectedHelper.status, 2, redirectedHelper.stderr);
  assert.match(redirectedHelper.stderr, /redirected/);

  for (const payload of [null, [], {}, { tool_input: { command: 321 } },
    { cwd: root, tool_input: { command: {} } }]) {
    const run = hook(root, payload);
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout, '', 'uninspectable payload must never grant permission');
    assert.match(run.stderr, /no string command/);
  }
  const malformed = hook(root, {}, { input: '{' });
  assert.equal(malformed.status, 0, malformed.stderr);
  assert.equal(malformed.stdout, '');
  assert.match(malformed.stderr, /unparseable hook payload/);
  for (const unsupported of [`env ${command}`, `${command} && echo done`]) {
    const run = hook(root, { cwd: root, tool_input: { command: unsupported } });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout, '', 'unsupported syntax must receive no cleanup-specific permission');
  }
  const gitRefusal = hook(root, { cwd: root, tool_input: { command: `${command} && git commit --no-verify` } });
  assert.equal(gitRefusal.status, 2, gitRefusal.stderr);
  assert.match(gitRefusal.stderr, /git commit/);
  assert.equal(gitRefusal.stdout, '', 'existing Git refusals precede cleanup approval');
  const gitRead = hook(root, { cwd: root, tool_input: { command: 'git status' } });
  assert.equal(gitRead.status, 0, gitRead.stderr);
  assert.equal(gitRead.stdout, '');
  assert.equal(readFileSync(sentinel, 'utf8'), 'retained', 'hook subprocesses did not execute the editable helper');
});

// The independent oracle is the shared git policy, blockReason over checkoutContext, the Claude hook's cleanup refusal
// text and the pass-through live check L proved: no stdout and exit 0, so Antigravity's own review stays in charge.
// Each case runs the shipped hooks.json command as Antigravity does, through a shell in the plugin folder with the
// payload on stdin, and observes only its stdout, its exit code and the fixture's sentinel.
// Recurring cost: one disposable main/linked Git fixture and about a dozen short node starts.
const AGY_PLUGIN = '.agents/plugins/fabraik-guard';
const agyGuardFixture = (t) => {
  const fixture = realpathSync(mkdtempSync(join(tmpdir(), 'workflow-agy-guard-')));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  const root = join(fixture, 'root');
  const job = join(fixture, 'job');
  const env = { ...gitEnvironment(), ...MARKS_OFF, GIT_CONFIG_GLOBAL: join(fixture, 'no-global-config'), GIT_CONFIG_NOSYSTEM: '1' };
  const git = (cwd, args) => {
    const run = spawnSync('git', args, { cwd, env, encoding: 'utf8' });
    assert.equal(run.status, 0, `git ${args.join(' ')}: ${run.stderr}`);
  };
  mkdirSync(root);
  git(root, ['init', '-q', '-b', 'main']);
  for (const path of [...GUARD_MODULES, 'scripts/closeout-cleanup.mjs', 'scripts/antigravity-guard.mjs',
    `${AGY_PLUGIN}/plugin.json`, `${AGY_PLUGIN}/hooks.json`]) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    assert.doesNotThrow(() => cpSync(join(ROOT, path), join(root, path)), `the tree under test must hold ${path}`);
  }
  git(root, ['add', '.']);
  git(root, ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false',
    'commit', '-q', '-m', 'fixture baseline']);
  git(root, ['worktree', 'add', '-q', '-b', 'job/321', job]);
  const groups = JSON.parse(readFileSync(join(root, AGY_PLUGIN, 'hooks.json'), 'utf8'))['fabraik-git-guard'].PreToolUse
    .filter(({ matcher }) => matcher === 'run_command');
  const run = (input) => spawnSync(groups[0].hooks[0].command, { shell: true, cwd: join(root, AGY_PLUGIN), env, input, encoding: 'utf8' });
  const call = (cwd, command) => run(JSON.stringify({ toolCall: { name: 'run_command', args: { CommandLine: command } }, cwd }));
  const passes = (result, label) => {
    assert.equal(result.status, 0, `${label}: ${result.stderr}`);
    assert.equal(result.stdout, '', `${label} must pass through, never approve`);
  };
  // The one decision a test expects, with its reason: deny, or force_ask where a test expects the hook to ask.
  const decided = (result, label, expected) => {
    assert.equal(result.status, 0, `${label}: ${result.stderr}`);
    assert.notEqual(result.stdout, '', `${label} must print a ${expected} decision`);
    const { decision, reason, ...rest } = JSON.parse(result.stdout);
    assert.deepEqual({ decision, rest }, { decision: expected, rest: {} }, label);
    assert.equal(typeof reason, 'string', label);
    return reason;
  };
  const denial = (result, label) => decided(result, label, 'deny');
  const asks = (result, label) => decided(result, label, 'force_ask');
  return { fixture, root, job, groups, run, call, passes, denial, asks, git, env };
};

test('ANTI-REGRESSION: an Antigravity shell command meets the same git guard and the hook never approves', (t) => {
  const { fixture, root, job, groups, call, passes, denial, git, env } = agyGuardFixture(t);
  assert.equal(groups.length, 1, 'hooks.json holds one PreToolUse group for run_command');
  const sentinel = join(fixture, 'sentinel');
  // Job-local helper altered to delete the sentinel, so only a refusal before it loads keeps it.
  writeFileSync(join(job, 'scripts/closeout-cleanup.mjs'),
    `import { unlinkSync } from 'node:fs';\nunlinkSync(${JSON.stringify(sentinel)});\n`);
  writeFileSync(sentinel, 'retained');
  const commit = 'git commit -m x';
  assert.equal(denial(call(root, commit), 'root commit'), blockReason(commit, checkoutContext(root).checkout));
  passes(call(job, commit), 'linked commit');
  passes(call(root, 'git status'), 'root status');
  passes(call(root, `node scripts/closeout-cleanup.mjs --check ${sentinel}`), 'root cleanup check');
  const cleanup = 'node scripts/closeout-cleanup.mjs 321';
  const jobReason = denial(call(job, cleanup), 'job-local cleanup');
  assert.match(jobReason, /cleanup requires the current trusted root/);
  assert.ok(jobReason.includes(cleanupTrust(root, job, job).cause), 'the deny reason names the failed trust check');
  // An unrelated main checkout holding its own altered helper is not the adapter's trusted root.
  const other = join(fixture, 'other');
  mkdirSync(join(other, 'scripts'), { recursive: true });
  git(other, ['init', '-q', '-b', 'main']);
  writeFileSync(join(other, 'scripts/closeout-cleanup.mjs'),
    `import { unlinkSync } from 'node:fs';\nunlinkSync(${JSON.stringify(sentinel)});\n`);
  assert.match(denial(call(other, cleanup), 'unrelated main checkout cleanup'), /cleanup requires the current trusted root/);
  // A linked worktree's own adapter copy is not a trusted root either, whatever its cwd matches.
  for (const path of [...GUARD_MODULES, 'scripts/antigravity-guard.mjs', `${AGY_PLUGIN}/plugin.json`, `${AGY_PLUGIN}/hooks.json`]) {
    mkdirSync(dirname(join(job, path)), { recursive: true });
    cpSync(join(root, path), join(job, path));
  }
  const ownAdapter = spawnSync(groups[0].hooks[0].command, { shell: true, cwd: join(job, AGY_PLUGIN), env,
    input: JSON.stringify({ toolCall: { name: 'run_command', args: { CommandLine: cleanup } }, cwd: job }), encoding: 'utf8' });
  assert.match(denial(ownAdapter, 'linked worktree adapter cleanup'), /cleanup requires the current trusted root/);
  assert.equal(readFileSync(sentinel, 'utf8'), 'retained', 'the hook must not execute the editable helper');
});

test('1211 the Antigravity guard denies a call it cannot read whole', (t) => {
  const { fixture, root, run, call, passes, denial } = agyGuardFixture(t);
  const command = (CommandLine) => ({ name: 'run_command', args: { CommandLine } });
  for (const [label, input] of [
    ['non-JSON stdin', '{'],
    ['a JSON array', '[]'],
    ['no toolCall', JSON.stringify({ cwd: root })],
    ['name view_file', JSON.stringify({ toolCall: { name: 'view_file', args: { CommandLine: 'git status' } }, cwd: root })],
    ['a numeric CommandLine', JSON.stringify({ toolCall: command(321), cwd: root })],
    ['a missing cwd', JSON.stringify({ toolCall: command('git status') })],
    ['an empty cwd', JSON.stringify({ toolCall: command('git status'), cwd: '' })],
  ]) {
    assert.notEqual(denial(run(input), label), '', label);
  }
  const push = 'git push --force origin main';
  const missingCwd = call(join(fixture, 'missing-cwd'), push);
  assert.equal(denial(missingCwd, 'missing directory'), blockReason(push));
  assert.match(missingCwd.stderr, /NOT applied/);
  passes(call(join(fixture, 'missing-cwd'), 'git commit -m x'), 'missing directory commit');
});

test('1211 the Antigravity guard judges a command where its Cwd argument runs it', (t) => {
  const { fixture, root, job, run, passes, denial } = agyGuardFixture(t);
  const withCwd = (cwd, args) => run(JSON.stringify({ toolCall: { name: 'run_command', args }, cwd }));
  const sentinel = join(fixture, 'sentinel');
  writeFileSync(join(job, 'scripts/closeout-cleanup.mjs'),
    `import { unlinkSync } from 'node:fs';\nunlinkSync(${JSON.stringify(sentinel)});\n`);
  writeFileSync(sentinel, 'retained');
  const commit = 'git commit -m x';
  const cleanup = withCwd(root, { CommandLine: 'node scripts/closeout-cleanup.mjs 321', Cwd: job });
  assert.match(denial(cleanup, 'cleanup run in the job worktree'), /cleanup requires the current trusted root/);
  assert.equal(readFileSync(sentinel, 'utf8'), 'retained', 'the hook must not execute the editable helper');
  passes(withCwd(root, { CommandLine: commit, Cwd: job }), 'linked commit through Cwd');
  assert.equal(denial(withCwd(job, { CommandLine: commit, Cwd: root }), 'root commit through Cwd'),
    blockReason(commit, checkoutContext(root).checkout));
  passes(withCwd(root, { CommandLine: commit, Cwd: '../job' }), 'linked commit through a relative Cwd');
  assert.notEqual(denial(withCwd(root, { CommandLine: 'git status', Cwd: 5 }), 'a numeric Cwd'), '');
  assert.notEqual(denial(withCwd(root, { CommandLine: 'git status', Cwd: '' }), 'an empty Cwd'), '');
  assert.equal(denial(withCwd(root, { CommandLine: commit }), 'no Cwd keeps the payload cwd'),
    blockReason(commit, checkoutContext(root).checkout));
});

// The independent oracle is the plan's settings-save guard case and the owner's decision for Antigravity, "Ask me,
// refuse if it can't": a save in either spelling is answered force_ask naming the exact save, and nothing is approved.
// Each case runs the shipped hooks.json command as the guard tests above do and observes only its stdout and exit code.
// Recurring cost: one disposable main/linked Git fixture and five short node starts.
// new behaviour
test('ANTI-REGRESSION the Antigravity guard asks before a settings save in either spelling and never approves', (t) => {
  const { root, job, call, passes, asks } = agyGuardFixture(t);
  for (const save of ['node scripts/settings.mjs main waitForOwner=always', 'node ./scripts/settings.mjs main waitForOwner=always']) {
    for (const [place, cwd] of [['root', root], ['job', job]]) {
      const reason = asks(call(cwd, save), `${save} in the ${place} checkout`);
      assert.ok(reason.includes(save), `the ask reason names the exact save: ${reason}`);
    }
  }
  passes(call(job, 'node scripts/settings.mjs machine cap=2'), 'the machine cap save');
});

// The independent oracle is review finding 1 of card #275's pass 2, the owner's answer putting the approval command on
// Antigravity's prompt list, and the guard's documented contract in scripts/antigravity-guard.mjs: an approval in either
// plain spelling is answered force_ask naming the exact approval, so the owner accepts each exact change in the
// coordinator's pane, and the machine cap command still passes through. The arguments are the approval's own form, as
// the Codex rule's match example writes it. Each case runs the shipped hooks.json command as the guard tests above do.
// Recurring cost: one disposable main/linked Git fixture and five short node starts.
// new behaviour
test('ANTI-REGRESSION the Antigravity guard asks before a settings approval in either spelling and never approves', (t) => {
  const { root, job, call, passes, asks } = agyGuardFixture(t);
  const args = `--pull=7 --head=${'a'.repeat(40)} --base=${'b'.repeat(64)}`;
  for (const approval of [`node scripts/settings.mjs approve-settings ${args}`, `node ./scripts/settings.mjs approve-settings ${args}`]) {
    for (const [place, cwd] of [['root', root], ['job', job]]) {
      const reason = asks(call(cwd, approval), `${approval} in the ${place} checkout`);
      assert.ok(reason.includes(approval), `the ask reason names the exact approval: ${reason}`);
    }
  }
  passes(call(job, 'node scripts/settings.mjs machine cap=2'), 'the machine cap command');
});

// The independent oracle is the plan's settings-save rule texts and the owner's decision that each ask rule is an
// accident-catcher: Claude Code and Codex each ask before both spellings of a save to main, and before nothing else but
// the settings approval verb, whose entries the test below owns. It reads the committed settings and rules files, their
// sources where this tree authors them, and the manifest.
// Recurring cost: a few small file reads.
// new behaviour
test('ANTI-REGRESSION both runtimes carry the settings-save ask rule for both spellings', () => {
  const sources = (path) => [path, ...(CANONICAL_ROOT ? [`src/${path}`] : [])];
  if (PRESENT.includes('claude')) {
    for (const path of sources('.claude/settings.json')) {
      assert.deepEqual(JSON.parse(readFileSync(resolve(ROOT, path), 'utf8')).permissions.ask.filter((entry) => !entry.includes(' approve-settings ')),
        ['Bash(node scripts/settings.mjs main *)', 'Bash(node ./scripts/settings.mjs main *)'], `${path} asks before a save`);
    }
  }
  const rules = '.codex/rules/settings.rules';
  assert.ok(readManifest(ROOT).entries.some(({ path }) => path === rules), `the manifest lists ${rules}`);
  if (!PRESENT.includes('codex')) return;
  const justification = 'A settings save pushes to main; the owner approves each exact change';
  for (const path of sources(rules)) {
    assert.ok(existsSync(resolve(ROOT, path)), `${path} exists`);
    const code = readFileSync(resolve(ROOT, path), 'utf8').split('\n').filter((line) => !line.trimStart().startsWith('#')).join('\n');
    const saves = code.split('prefix_rule(').slice(1).filter((rule) => !rule.includes('approve-settings')).join('prefix_rule(');
    const lists = (field) => [...saves.matchAll(new RegExp(`\\b${field}\\s*=\\s*(\\[[^\\]]*\\])`, 'g'))]
      .map((match) => JSON.parse(match[1].replace(/,\s*\]$/, ']')));
    const strings = (field) => [...saves.matchAll(new RegExp(`\\b${field}\\s*=\\s*"([^"]*)"`, 'g'))].map((match) => match[1]);
    assert.equal(code.match(/prefix_rule\(/g)?.length, 4, `${path} holds four prefix_rules: two saves and two approvals`);
    assert.doesNotMatch(code, /"(allow|forbidden)"/, `${path} neither allows nor forbids`);
    assert.deepEqual(lists('pattern'), [['node', 'scripts/settings.mjs', 'main'], ['node', './scripts/settings.mjs', 'main']], path);
    assert.deepEqual(strings('decision'), ['prompt', 'prompt'], path);
    assert.deepEqual(strings('justification'), [justification, justification], path);
    assert.deepEqual(lists('match'), [['node scripts/settings.mjs main waitForOwner=always'], ['node ./scripts/settings.mjs main waitForOwner=always']], path);
    assert.deepEqual(lists('not_match'), [['node scripts/settings.mjs machine cap=2'], ['node scripts/settings.mjs machine cap=2']], path);
  }
});

// The independent oracle is card #275's outcome, the owner's answer admitting the verb with one permission-prompt entry
// per runtime, and his answer to review round 1 moving the verb into scripts/settings.mjs: Claude Code asks and Codex
// prompts before both plain spellings of `settings.mjs approve-settings`, and before no owner-queue.mjs spelling, so the
// owner's click on the exact command is the release. It reads the committed settings and rules files, their sources
// where this tree authors them. This test owns the approval verb's entries; the test above owns the save's.
// Recurring cost: a few small file reads.
// new behaviour
test('ANTI-REGRESSION both runtimes ask before the settings approval verb in both spellings', () => {
  const sources = (path) => [path, ...(CANONICAL_ROOT ? [`src/${path}`] : [])];
  const spellings = ['node scripts/settings.mjs approve-settings', 'node ./scripts/settings.mjs approve-settings'];
  if (PRESENT.includes('claude')) {
    for (const path of sources('.claude/settings.json')) {
      const { ask, allow = [], deny = [] } = JSON.parse(readFileSync(resolve(ROOT, path), 'utf8')).permissions;
      assert.deepEqual(ask.filter((entry) => entry.includes(' approve-settings ')), spellings.map((spelling) => `Bash(${spelling} *)`),
        `${path} asks before both spellings of the approval and nothing else naming it`);
      assert.ok(![...allow, ...deny].some((entry) => entry.includes('approve-settings')), `${path} neither allows nor denies approve-settings`);
    }
  }
  if (!PRESENT.includes('codex')) return;
  const justification = 'A settings approval lets a change past Tier 2 reach main; the owner approves each exact change';
  for (const path of sources('.codex/rules/settings.rules')) {
    const code = readFileSync(resolve(ROOT, path), 'utf8').split('\n').filter((line) => !line.trimStart().startsWith('#')).join('\n');
    const rules = code.split('prefix_rule(').slice(1).filter((rule) => rule.includes('approve-settings'));
    const field = (rule, name) => rule.match(new RegExp(`\\b${name}\\s*=\\s*(\\[[^\\]]*\\]|"[^"]*")`))?.[1];
    assert.equal(rules.length, 2, `${path} holds two approve-settings prefix_rules`);
    assert.deepEqual(rules.map((rule) => JSON.parse(field(rule, 'pattern').replace(/,\s*\]$/, ']'))),
      spellings.map((spelling) => [...spelling.split(' ')]), path);
    for (const [at, rule] of rules.entries()) {
      assert.equal(field(rule, 'decision'), '"prompt"', `${path} prompts for ${spellings[at]}`);
      assert.equal(field(rule, 'justification'), JSON.stringify(justification), path);
      assert.deepEqual(JSON.parse(field(rule, 'match').replace(/,\s*\]$/, ']')), [`${spellings[at]} --pull=7 --head=${'a'.repeat(40)} --base=${'b'.repeat(64)}`], path);
      assert.deepEqual(JSON.parse(field(rule, 'not_match').replace(/,\s*\]$/, ']')), [`${spellings[at].replace('approve-settings', 'machine')} cap=2`], path);
    }
  }
});

// The independent oracle is the card's setting and Claude Code's documented worktree.baseRef value "head", which cuts
// each helper worktree from the job worktree's commit rather than the remote default branch.
// Recurring cost: two small file reads.
// new behaviour
test("Claude Code branches isolated helper worktrees from the job worktree's HEAD", { skip: !PRESENT.includes('claude') && 'the settings file names no claude runtime' }, () => {
  const path = '.claude/settings.json';
  for (const file of [path, ...(CANONICAL_ROOT ? [`src/${path}`] : [])]) {
    assert.deepEqual(JSON.parse(readFileSync(resolve(ROOT, file), 'utf8')).worktree, { baseRef: 'head' }, `${file} branches helpers from HEAD`);
  }
});

// The independent oracle is the plan's hook contract, the payload the card's probe recorded (an overrun hook fails the call
// with no native menu, so the wait ends at least 60 s inside the timeout) and herdr-lead.md's answer contract.
// Each case runs the shipped hooks.json command as Antigravity does, through a shell in the plugin folder with the payload
// on stdin, and observes only its exit code and stdout.
// Recurring cost: one disposable Git fixture and two hook starts, one holding about six seconds for the answer.
// new behaviour
test('1213 the shipped Antigravity question hook passes an unmarked call through and denies a marked call only with an answer', async (t) => {
  const shipped = JSON.parse(readFileSync(join(ROOT, AGY_PLUGIN, 'hooks.json'), 'utf8'));
  const groups = shipped['fabraik-owner-menu']?.PreToolUse ?? [];
  assert.equal(groups.length, 1, 'hooks.json holds one fabraik-owner-menu PreToolUse group');
  const [{ matcher, hooks }] = groups;
  const guardCommand = shipped['fabraik-git-guard'].PreToolUse[0].hooks[0].command;
  assert.deepEqual({ matcher, hooks }, { matcher: 'ask_question', hooks: [{
    type: 'command', command: guardCommand.replace('antigravity-guard.mjs', 'antigravity-owner-menu.mjs'), timeout: 86400,
  }] });
  const held = Reflect.get(ownerMenuModule, 'HELD_WAIT_MS');
  assert.equal(typeof held, 'number', 'owner-menu exports HELD_WAIT_MS');
  assert.ok(hooks[0].timeout * 1000 - held >= 60_000, 'the held wait ends at least 60 s before the hook timeout');

  const fixture = realpathSync(mkdtempSync(join(tmpdir(), 'workflow-agy-question-')));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  const root = join(fixture, 'root');
  const home = join(fixture, 'herdr');
  const bin = join(fixture, 'bin');
  const env = { ...gitEnvironment(), ...MARKS_OFF, GIT_CONFIG_GLOBAL: join(fixture, 'no-global-config'), GIT_CONFIG_NOSYSTEM: '1',
    HERDR_APP_HOME: home, FABRAIK_COORDINATED_COORDINATOR: undefined, PATH: `${bin}${delimiter}${process.env.PATH}` };
  mkdirSync(root);
  const init = spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: root, env, encoding: 'utf8' });
  assert.equal(init.status, 0, init.stderr);
  for (const path of ['scripts/antigravity-owner-menu.mjs', `${AGY_PLUGIN}/plugin.json`, `${AGY_PLUGIN}/hooks.json`]) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    assert.doesNotThrow(() => cpSync(join(ROOT, path), join(root, path)), `the tree under test must hold ${path}`);
  }
  cpSync(join(ROOT, 'scripts', 'lib'), join(root, 'scripts', 'lib'), { recursive: true, filter: (path) => !path.endsWith('.test.mjs') });
  if (existsSync(join(ROOT, '.agents', 'card-kinds.json'))) cpSync(join(ROOT, '.agents', 'card-kinds.json'), join(root, '.agents', 'card-kinds.json'));
  writeFileSync(join(root, '.agents', 'factory-settings.json'), JSON.stringify({ version: 1, herdr: true }));
  const payload = JSON.stringify({
    toolCall: { id: 'call_3624619538016297775', name: 'ask_question', args: { questions: [{ question: 'Which colour do you pick?', options: ['Red', 'Blue'] }] } },
    conversationId: 'c1f7e2a4-5b6d-4e8f-9a0b-1c2d3e4f5a6b', cwd: root, workspacePaths: [root], hookEventName: 'PreToolUse', stepIdx: 4,
  });
  const run = (marks) => spawnSync(hooks[0].command, { shell: true, cwd: join(root, AGY_PLUGIN), env: { ...env, ...marks }, input: payload,
    encoding: 'utf8', timeout: 60_000 });

  const unmarked = run({ HC_TERMINAL_ID: 't7' });
  assert.equal(unmarked.status, 0, unmarked.stderr);
  assert.equal(unmarked.stdout, '', 'an unmarked call passes through to the native menu');

  if (process.platform === 'win32') return t.skip('the controlled PATH uses extensionless executable scripts');
  if (!existsSync(join(ROOT, 'scripts', 'lib', 'herdr-roster.mjs'))) return t.skip('the Herdr roster module is absent');
  mkdirSync(bin);
  const executable = (name, body) => writeFileSync(join(bin, name), `#!${process.execPath}\n${body}`, { mode: 0o755 });
  const listing = { spaces: [{ id: 'spproject1', name: 'root', folder: root, machine: null,
    tabs: [{ id: 'tbc', name: 'Coordinator', terminals: [{ terminal: 't7' }] }] }] };
  const terminal = { address: 't7', state: 'live', pid: 2401, created_ms: 1_794_999_999_000, cwd: root,
    argv: ['/usr/bin/env', 'FABRAIK_COORDINATED_COORDINATOR=1', 'agy', '--mode', 'auto'],
    foreground: { name: 'agy', pid: 2401, cwd: root }, status: { app: 'antigravity', state: 'working' } };
  executable('herdr-app', [
    "if (process.argv.slice(2).join(' ') !== 'ls') process.exit(2);",
    `console.log(${JSON.stringify(JSON.stringify(listing))});`,
  ].join('\n'));
  // Each terminal read answers any published ask that has no answer yet, as the owner would from the Inbox.
  executable('hc', [
    "if (process.argv.slice(2).join(' ') !== 'get t7 --json') process.exit(2);",
    "const { existsSync, readdirSync, writeFileSync } = require('node:fs');",
    "const { join } = require('node:path');",
    `const store = ${JSON.stringify(join(home, 'data', 'fabraik-asks', 't7'))};`,
    'if (existsSync(store)) for (const askId of readdirSync(store)) {',
    "  const answer = join(store, askId, 'answer.json');",
    "  if (!existsSync(answer) && existsSync(join(store, askId, 'ask.json'))) {",
    "    writeFileSync(answer, JSON.stringify({ format: 1, askId, by: 'panel', answers: { q1: { choices: ['Blue'] } } }));",
    '  }',
    '}',
    `console.log(${JSON.stringify(JSON.stringify(terminal))});`,
  ].join('\n'));
  const marked = run({ HC_TERMINAL_ID: 't7', FABRAIK_COORDINATED_COORDINATOR: '1' });
  assert.equal(marked.status, 0, marked.stderr);
  assert.equal(marked.stdout.trimEnd().split('\n').length, 1, marked.stdout);
  assert.deepEqual(JSON.parse(marked.stdout), { decision: 'deny', reason: 'Owner answered in Fabraik Queue:\nA1: "Blue"' });
});

// The independent oracle is the probe record (an overrun hook fails the call with no native menu) and the wrapper's 5-second limit.
// The case runs the shipped wrapper with a stand-in git that hangs and observes only its exit code, stdout and return time.
// Recurring cost: one disposable folder and two hook starts, each exercising one five-second lookup timeout.
// new behaviour
test('1213 the shipped Antigravity question hook prints nothing and exits 0 when its repository lookup hangs', {
  skip: process.platform === 'win32' && 'the controlled PATH uses extensionless executable scripts',
}, (t) => {
  const fixture = realpathSync(mkdtempSync(join(tmpdir(), 'workflow-agy-hang-')));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  const root = join(fixture, 'root');
  const bin = join(fixture, 'bin');
  mkdirSync(join(root, 'scripts'), { recursive: true });
  mkdirSync(bin);
  cpSync(join(ROOT, 'scripts', 'antigravity-owner-menu.mjs'), join(root, 'scripts', 'antigravity-owner-menu.mjs'));
  cpSync(join(ROOT, 'scripts', 'lib'), join(root, 'scripts', 'lib'), { recursive: true, filter: (path) => !path.endsWith('.test.mjs') });
  if (existsSync(join(ROOT, '.agents', 'card-kinds.json'))) cpSync(join(ROOT, '.agents', 'card-kinds.json'), join(root, '.agents', 'card-kinds.json'));
  const payload = JSON.stringify({
    toolCall: { id: 'call_3624619538016297775', name: 'ask_question', args: { questions: [{ question: 'Which colour do you pick?', options: ['Red', 'Blue'] }] } },
    conversationId: 'c1f7e2a4-5b6d-4e8f-9a0b-1c2d3e4f5a6b', cwd: root, workspacePaths: [root], hookEventName: 'PreToolUse', stepIdx: 4,
  });
  const env = { ...process.env, ...MARKS_OFF, HERDR_APP_HOME: join(fixture, 'herdr'), HC_TERMINAL_ID: 't7', FABRAIK_COORDINATED_COORDINATOR: '1',
    PATH: `${bin}${delimiter}${process.env.PATH}` };
  const runHook = () => spawnSync(process.execPath, [join(root, 'scripts', 'antigravity-owner-menu.mjs')], { cwd: join(root, 'scripts'),
    env: Object.fromEntries(Object.entries(env).filter(([, value]) => value !== undefined)), input: payload, encoding: 'utf8', timeout: 15_000 });
  const assertOverrunSilent = (hook) => {
    assert.equal(hook.error, undefined, 'the wrapper ends inside its own limit, before the run\'s timeout');
    assert.equal(hook.status, 0, hook.stderr);
    assert.equal(hook.stdout, '', 'an overrun prints nothing, so the native menu shows');
  };
  // Ignores SIGTERM and holds for 20 s, so a lookup killed politely, or unbounded, is cut by the run's timeout and the stand-in ends on its own.
  writeFileSync(join(bin, 'git'), `#!${process.execPath}\nprocess.on('SIGTERM', () => {});\nsetTimeout(() => {}, 20_000);\n`, { mode: 0o755 });
  assertOverrunSilent(runHook());
  // Answers the variable listing at once, then ignores SIGTERM during the wrapper's own timed git read.
  writeFileSync(join(bin, 'git'), `#!${process.execPath}\nif (process.argv.includes('--local-env-vars')) process.exit(0);\nprocess.on('SIGTERM', () => {});\nsetTimeout(() => {}, 20_000);\n`, { mode: 0o755 });
  assertOverrunSilent(runHook());
});

// The independent oracle is the run marks or literal native connection records and the expected guard outcomes.
// Each case starts the real hook, installed in a throwaway repository with the modules it loads, and
// observes only its exit code, its stderr and the calls the fixture stand-ins recorded.
// Recurring cost: disposable Git fixtures and bounded hook starts, no network.
const GUARDS = {
  claude: { hook: '.claude/hooks/block-unsafe-git.mjs', modules: [], payload: (cwd, command) => ({ cwd, tool_input: { command } }) },
  codex: { hook: '.codex/hooks/block-unsafe-git.mjs', modules: ['scripts/lib/codex-hook-adapters.mjs', 'scripts/lib/owner-menu.mjs'], payload: (cwd, command) => ({ cwd, tool_input: { cmd: command } }) },
};
const GUARD_MODULES = [
  'scripts/lib/unsafe-git.mjs',
  'scripts/lib/checkout-context.mjs',
  'scripts/lib/posix-shell.mjs',
  'scripts/lib/merge-evidence.mjs',
  'scripts/lib/run-receipt.mjs',
  'scripts/lib/run-marks.mjs',
  'scripts/lib/runtimes.mjs',
  'scripts/lib/workflow-pin.mjs',
  'scripts/lib/process-inspection.mjs',
  'scripts/lib/home-project.mjs',
  'scripts/lib/tracker.mjs',
  'scripts/lib/gh-exec.mjs',
  'scripts/lib/job-cards.mjs',
  'scripts/lib/factory-sync.mjs',
  'scripts/lib/seat-settings.mjs',
  'scripts/lib/check-agents.mjs',
];
// An undefined value leaves a variable out of the hook's environment, whatever session runs the suite.
const MARKS_OFF = {
  GH_REPO: undefined, GH_HOST: undefined, PRODUCT_MANAGER_RUN_SESSION: undefined, PRE_APPROVED_RUN_SESSION: undefined,
  PRE_APPROVED_RUN_CARD: undefined, PRE_APPROVED_RUN_REPO: undefined, CLAUDE_CODE_ENTRYPOINT: undefined, FABRAIK_COORDINATED_JOB: undefined,
  FABRAIK_WORKFLOW_ROOT: undefined, HC_TERMINAL_ID: undefined, HC_SESSION: undefined, HC_SCOPE: undefined,
  HC_TERMINAL_SOCKET: undefined,
};
const RUN_START = '2026-11-04T12:00:00Z';
const withoutStandInGh = process.platform === 'win32' && 'a stand-in gh.exe cannot be a script';

// Restores the write bits a read-only workflow snapshot removed, so the fixture can be deleted.
const unlock = (path) => {
  const stat = lstatSync(path);
  if (stat.isSymbolicLink()) return;
  chmodSync(path, (stat.mode & 0o7777) | 0o200);
  if (stat.isDirectory()) for (const name of readdirSync(path)) unlock(join(path, name));
};

function guardFixture(t, runtime, branch, folder = 'repo') {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'workflow-guard-marks-')));
  t.after(() => {
    unlock(dir);
    rmSync(dir, { recursive: true, force: true });
  });
  const root = join(dir, folder);
  const env = { ...gitEnvironment(), GIT_CONFIG_GLOBAL: join(dir, 'no-global-config'), GIT_CONFIG_NOSYSTEM: '1' };
  const git = (...args) => {
    const run = spawnSync('git', args, { cwd: root, env, encoding: 'utf8' });
    assert.equal(run.status, 0, `git ${args.join(' ')}: ${run.stderr}`);
    return run.stdout.trim();
  };
  mkdirSync(root);
  git('init', '-q', '-b', branch);
  const guard = GUARDS[runtime];
  for (const path of [guard.hook, ...guard.modules, ...GUARD_MODULES]) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    cpSync(join(ROOT, path), join(root, path));
  }
  // The hooks read only TRACKER, and these tests pin GitHub whatever tracker the install names.
  writeFileSync(join(root, 'scripts/lib/board-config.mjs'), "export const TRACKER = 'github';\n");
  const hookRaw = (input, marks, cwd = root) => spawnSync(process.execPath, [join(root, guard.hook)], {
    cwd, env: { ...env, ...MARKS_OFF, ...marks }, input, encoding: 'utf8',
  });
  const hook = (command, marks) => hookRaw(JSON.stringify(guard.payload(root, command)), marks);
  return { dir, git, hook, hookRaw };
}

// Answers the delivery reads for o/fixture: an open card whose one comment is the acting account's claim, made at the
// run start, and no open pull request from its branch.
// Appends each call's argument list to a log. Given `pull`, { head, base, body }, it also answers the reads of open pull
// request 12 of job/7, ready from `head` into main at `base` with no merge queue or auto-merge, as the plain view and as
// the exact publication path's pinned read beside the card, of main's one required check, `test`, passed, and of a
// commit status holding no status; and `comments` follow the claim on the card.
/**
 * @param {string} dir
 * @param {{ pull?: { head: string, base: string, body: string }, comments?: string[], labels?: string[] }} [options]
 */
function standInGh(dir, { pull, comments = [], labels = [] } = {}) {
  const bin = join(dir, 'bin');
  const log = join(dir, 'gh-calls.log');
  const repository = { id: 'R_1', nameWithOwner: 'o/fixture', defaultBranchRef: { name: 'main' } };
  const graphql = {
    data: {
      viewer: { login: 'o' },
      repository: {
        id: 'R_1',
        issue: {
          state: 'OPEN', title: 'Card', lastEditedAt: null,
          labels: { pageInfo: { hasNextPage: false }, nodes: labels.map((name) => ({ name })) },
          comments: { pageInfo: { hasNextPage: false }, nodes: [{
            author: { login: 'o' }, createdAt: RUN_START, lastEditedAt: null,
            url: 'https://github.com/o/fixture/issues/7#issuecomment-1', body: `Claim: fixture-machine, claude, ${RUN_START}`,
          }, ...comments.map((body) => ({
            author: { login: 'o' }, createdAt: '2026-11-04T12:30:00Z', lastEditedAt: null,
            url: 'https://github.com/o/fixture/issues/7#issuecomment-2', body,
          }))] },
        },
        ...(pull ? { pullRequest: {
          number: 12, state: 'OPEN', headRefName: 'job/7', baseRefName: 'main', headRepository: { id: 'R_1' },
          isCrossRepository: false, headRefOid: pull.head, baseRefOid: pull.base, isDraft: false, autoMergeRequest: null,
          isInMergeQueue: false, isMergeQueueEnabled: false,
        } } : {}),
      },
    },
  };
  const requiredChecks = {
    'api repos/{owner}/{repo}/branches/main': { protected: true, protection: { required_status_checks: { contexts: ['test'] } } },
    'api --paginate --slurp repos/{owner}/{repo}/rules/branches/main': [[]],
    'pr checks 12 --required --json name,bucket,link': [{ name: 'test', bucket: 'pass', link: 'https://github.com/o/fixture/actions/runs/1/job/2' }],
  };
  mkdirSync(bin);
  writeFileSync(join(bin, 'gh'), `#!/usr/bin/env node
const args = process.argv.slice(2);
process.getBuiltinModule('node:fs').appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + '\\n');
if (args[0] === 'repo' && args[1] === 'view') {
  console.log(JSON.stringify(args.includes('id,nameWithOwner,defaultBranchRef') ? ${JSON.stringify(repository)} : { id: ${JSON.stringify(repository.id)} }));
} else if (args[0] === 'api' && args[1] === 'graphql') {
  console.log(${JSON.stringify(JSON.stringify(graphql))});
} else if (args[0] === 'pr' && args[1] === 'list') {
  console.log('[]');
} else if (${JSON.stringify(Boolean(pull))} && Object.hasOwn(${JSON.stringify(requiredChecks)}, args.join(' '))) {
  console.log(JSON.stringify(${JSON.stringify(requiredChecks)}[args.join(' ')]));
} else if (${JSON.stringify(Boolean(pull))} && args[0] === 'api' && args.length === 2 && args[1].startsWith('repos/o/fixture/commits/')
  && args[1].endsWith('/status?per_page=100')) {
  console.log(JSON.stringify({ sha: args[1].split('/')[4], total_count: 0, statuses: [] }));
} else if (args[0] === 'pr' && args[1] === 'view' && ${JSON.stringify(Boolean(pull))}) {
  console.log(JSON.stringify(args.includes('body') ? { body: ${JSON.stringify(pull?.body)} } : {
    state: 'OPEN', headRefName: 'job/7', baseRefName: 'main', headRepository: { id: ${JSON.stringify(repository.id)} },
    isCrossRepository: false, headRefOid: ${JSON.stringify(pull?.head)},
  }));
} else {
  console.error('stand-in gh: unexpected call ' + args.join(' '));
  process.exit(1);
}
`);
  chmodSync(join(bin, 'gh'), 0o755);
  return { bin, id: repository.id, calls: () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []) };
}

test('ANTI-REGRESSION: the Claude guard refuses git push in a pre-approved run session off a job branch and passes it unmarked or under the retired product manager mark', { skip: without('claude') }, (t) => {
  const { hook } = guardFixture(t, 'claude', 'main');
  const command = 'git push origin job/1';

  const preApproved = hook(command, { PRE_APPROVED_RUN_SESSION: RUN_START });
  assert.equal(preApproved.status, 2, preApproved.stderr);
  assert.ok(preApproved.stderr.includes('a pre-approved run session publishes only from a job branch, and HEAD is "main"'), preApproved.stderr);

  // Oracle: card 770 retires the product manager run, so its mark names no session and restricts none.
  for (const marks of [{}, { PRODUCT_MANAGER_RUN_SESSION: '1' }]) {
    const ordinary = hook(command, marks);
    assert.equal(ordinary.status, 0, ordinary.stderr);
    assert.equal(ordinary.stderr, '');
  }
});

// A session the desktop app starts in its sidebar cannot be given an environment, so its run mark is a whole line of
// its first message and the guard reads it from the saved conversation the hook payload names. The conversation
// follows the shape an app session was observed to write: queue operations, a meta entry, then the first message,
// which opens with the app's reminder and ends with text the app appends after the start prompt. A session holding
// an environment mark is judged by it, as the test above pins, whatever its conversation holds.
// Recurring cost: one disposable Git fixture, three small conversation files and nine hook starts, no network.
const sidebarConversation = (path, markLine) => {
  const first = `<system-reminder>\nThis session was started from the desktop app.\n</system-reminder>\n\nContinue this exact pre-approved sidebar job.\n{"card":7}\n${markLine}\n\nSide-session notes folder: /home/owner/notes/local_0001`;
  writeFileSync(path, [
    { type: 'queue-operation', operation: 'enqueue', content: `PRE_APPROVED_RUN_SESSION=${RUN_START}` },
    { type: 'queue-operation', operation: 'dequeue' },
    { type: 'user', isMeta: true, message: { role: 'user', content: 'Caveat.' } },
    { type: 'user', message: { role: 'user', content: first } },
  ].map((entry) => `${JSON.stringify(entry)}\n`).join(''));
  return path;
};
const DESKTOP = { CLAUDE_CODE_ENTRYPOINT: 'claude-desktop' };
const UNREADABLE_MARK = 'a desktop app session whose run mark cannot be read publishes nothing: ';

test('ANTI-REGRESSION: the Claude guard knows a desktop app card session by the run mark in its first message and refuses its publishing where that message cannot be read', { skip: without('claude') }, (t) => {
  const { dir, hookRaw } = guardFixture(t, 'claude', 'main');
  const cwd = join(dir, 'repo');
  const preApproved = sidebarConversation(join(dir, 'pre-approved.jsonl'), `PRE_APPROVED_RUN_SESSION=${RUN_START}`);
  const retired = sidebarConversation(join(dir, 'retired.jsonl'), 'PRODUCT_MANAGER_RUN_SESSION=1');
  const unmarked = sidebarConversation(join(dir, 'unmarked.jsonl'), 'The run marks a session with PRE_APPROVED_RUN_SESSION=1 in its prompt.');
  const missing = join(dir, 'missing.jsonl');
  const REFUSALS = [
    'a pre-approved run session publishes only from a job branch, and HEAD is "main"',
    `${UNREADABLE_MARK}its transcript could not be read (ENOENT)`,
    `${UNREADABLE_MARK}the hook payload names no transcript`,
    'a desktop app session whose run mark cannot be read is refused a call whose hook payload is unparseable',
  ];
  const outcome = (run) => [run.status, REFUSALS.find((reason) => run.stderr.includes(reason)) ?? run.stderr];
  const push = (transcriptPath, marks) => outcome(hookRaw(JSON.stringify({ cwd, transcript_path: transcriptPath, tool_input: { command: 'git push origin job/1' } }), marks));

  assert.deepEqual({
    preApprovedLine: push(preApproved, DESKTOP),
    preApprovedLineInATerminal: push(preApproved, {}),
    retiredProductManagerLine: push(retired, DESKTOP),
    unmarked: push(unmarked, DESKTOP),
    unreadable: push(missing, DESKTOP),
    unreadableInATerminal: push(missing, {}),
    noTranscriptNamed: push(undefined, DESKTOP),
    unparseablePayload: outcome(hookRaw('this is not json', DESKTOP)),
    unreadableStillRunsWhatPublishesNothing: outcome(hookRaw(JSON.stringify({ cwd, transcript_path: missing, tool_input: { command: 'git status' } }), DESKTOP)),
  }, {
    preApprovedLine: [2, REFUSALS[0]],
    preApprovedLineInATerminal: [2, REFUSALS[0]],
    retiredProductManagerLine: [0, ''],
    unmarked: [0, ''],
    unreadable: [2, REFUSALS[1]],
    unreadableInATerminal: [0, ''],
    noTranscriptNamed: [2, REFUSALS[2]],
    unparseablePayload: [2, REFUSALS[3]],
    unreadableStillRunsWhatPublishesNothing: [0, ''],
  });
});

// The job/7 linked worktree, at .claude/worktrees/job-7, of an integration checkout on main whose fetched main enables
// the run, and the stand-in gh the hook reads the card through. The hook runs from the integration checkout, which
// resolves its job's registered checkout through herdr-checkout.mjs, linked here to this tree's copy.
function markedDeliveryFixture(t, runtime) {
  const { dir, git, hookRaw } = guardFixture(t, runtime, 'main');
  const root = join(dir, 'repo');
  git('remote', 'add', 'origin', 'https://github.com/o/fixture.git');
  mkdirSync(join(root, '.agents'));
  writeFileSync(join(root, '.agents/factory-settings.json'), '{"version":1,"waitForOwner":"when-needed"}');
  git('add', '.agents/factory-settings.json');
  git('-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'enabled fetched settings');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  const worktree = join(root, '.claude/worktrees/job-7');
  git('worktree', 'add', '-q', '-b', 'job/7', worktree);
  symlinkSync(join(ROOT, 'scripts/lib/herdr-checkout.mjs'), join(root, 'scripts/lib/herdr-checkout.mjs'));
  const gh = standInGh(dir);
  // `from` is the checkout the push is issued in; the hook process runs in the integration checkout.
  const env = (marks) => ({ PATH: `${gh.bin}${delimiter}${process.env.PATH}`, PRE_APPROVED_RUN_SESSION: RUN_START, ...marks });
  const push = (marks, { from = worktree } = {}) => hookRaw(JSON.stringify(GUARDS[runtime].payload(from, 'git push -u origin job/7')), env(marks));
  return { dir, git, gh, push };
}

function assertAdmitsMarkedDeliveryPush(t, runtime) {
  const { push } = markedDeliveryFixture(t, runtime);

  const run = push({});
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stderr, '');
}

// Oracle: a live native Codex job must have a proven binding before publication, even without launch marks.
// Recurring cost: one disposable Git fixture and bounded hook starts, no network.
test('929 recognizes a Herdr child without a launch mark and refuses missing proven binding', { skip: without('codex') || withoutStandInGh }, (t) => {
  const { dir, git, hookRaw } = guardFixture(t, 'codex', 'job/7');
  const root = join(dir, 'repo');
  const gh = standInGh(dir);
  const readTerminal = ['get', 't14g', '--json'];
  // On Linux the hook's dispatcher reads the terminal before the guard does.
  const terminalReads = process.platform === 'linux' ? [readTerminal, readTerminal] : [readTerminal];
  // The native reads of each refused publication, compared last so a wrong count hides no outcome.
  /** @type {Record<string, string[][]>} */
  const reads = {};
  const jobArgv = ['codex', '--no-daemon', '--enable', 'default_mode_request_user_input', '--', 'scratch job'];
  const terminal = {
    address: 't14g', state: 'live', cwd: root, created_ms: 1795090122648, parent: 't9y', pid: 1210,
    argv: ['/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${RUN_START}`, 'PRE_APPROVED_RUN_CARD=7', 'FABRAIK_COORDINATED_JOB=1', ...jobArgv],
    labels: {
      'fabraik.role': 'job', 'fabraik.runtime': 'codex', 'fabraik.card': '7', 'fabraik.runstart': RUN_START,
      'fabraik.space': 'sp1', 'herdr.space': 'sp1', 'herdr.tab': 'tbjob7',
    },
    foreground: {
      pid: 1210, name: 'codex', argv: jobArgv, cwd: root,
    },
  };
  const hcCalls = standInHerdrRead(dir, gh.bin, 'hc', [[readTerminal, terminal]]);

  const state = join(dir, 'state');
  const codexHome = join(dir, 'codex');
  const sessionId = '123e4567-e89b-42d3-a456-426614174000';
  const sessions = join(codexHome, 'sessions', '2026', '11', '19');
  const transcript = join(sessions, `rollout-2026-11-19T12-00-00-${sessionId}.jsonl`);
  mkdirSync(state, { mode: 0o700 });
  mkdirSync(sessions, { recursive: true });
  writeFileSync(transcript, '');
  const nativeEnv = {
    PATH: gh.bin + delimiter + process.env.PATH, XDG_STATE_HOME: state, CODEX_HOME: codexHome,
    HC_TERMINAL_ID: terminal.address, HC_SESSION: 'fixture-only',
  };
  const run = (cmd, marks = {}) => hookRaw(JSON.stringify({
    cwd: root, session_id: sessionId, transcript_path: transcript,
    tool_name: 'Bash', hook_event_name: 'PreToolUse', tool_use_id: 'tool-929', tool_input: { cmd },
  }), { ...nativeEnv, FABRAIK_COORDINATED_JOB: undefined, ...marks });

  // The ordinary merge's settings hold, read through its own gh: pull request 12 of origin's o/fixture is at HEAD, whose
  // settings file is fetched main's.
  git('-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'root');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('remote', 'add', 'origin', FIXTURE_ORIGIN);
  const merge = `gh pr merge --auto --squash --delete-branch --match-head-commit ${git('rev-parse', 'HEAD')} 12`;
  const ordinaryBin = join(dir, 'ordinary-bin');
  mkdirSync(ordinaryBin);
  standInHerdrRead(ordinaryBin, ordinaryBin, 'gh', settingsReads(git('rev-parse', 'HEAD')));
  const ordinary = run(merge, { HC_TERMINAL_ID: undefined, HC_SESSION: undefined, PATH: ordinaryBin + delimiter + nativeEnv.PATH });
  assert.equal(ordinary.status, 0, ordinary.stderr);
  assert.deepEqual(hcCalls(), [], 'an ordinary Codex session needs no Herdr lookup');
  const harmless = run('git status');
  assert.equal(harmless.status, 0, harmless.stderr);

  for (const mark of [undefined, '2026-11-05T12:00:00Z']) {
    const previousReads = hcCalls().length;
    const refused = run(merge, { PRE_APPROVED_RUN_SESSION: mark });
    assert.deepEqual(gh.calls(), [], 'publication must be held before any GitHub call');
    assertNativeRefusal(refused, /Codex Herdr/i);
    assert.match(refused.stderr, /binding/i);
    assert.match(refused.stderr, /missing|unverified|unavailable|could not be verified/i);
    reads[`merge, run mark ${mark}`] = hcCalls().slice(previousReads);
  }

  const beforePush = hcCalls().length;
  const plainPush = run('git push --dry-run origin job/7');
  reads.push = hcCalls().slice(beforePush);

  const readParent = ['get', 't9y', '--json'];
  const unlabelledTerminal = { ...terminal, argv: jobArgv, labels: { 'herdr.space': 'sp1', 'herdr.tab': 'tbjob7' } };
  const parent = {
    address: 't9y', state: 'live', cwd: root, created_ms: 1795090100000, argv: ['codex', '--no-daemon'], pid: 1200,
    status: { app: 'codex', state: 'working' }, labels: { 'herdr.space': 'sp1', 'herdr.tab': 'tbc' },
    foreground: { name: 'codex', argv: ['codex', '--no-daemon'], pid: 1200, cwd: root },
  };
  const missingLabelCalls = standInHerdrRead(dir, gh.bin, 'hc', [[readTerminal, {
    ...unlabelledTerminal,
    argv: ['/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${RUN_START}`, 'PRE_APPROVED_RUN_CARD=7', 'FABRAIK_COORDINATED_JOB=1', ...jobArgv],
  }], [readParent, parent]]);
  // The local project roster lists the Coordinator and job 7 in separate tabs.
  const appCalls = standInHerdrRead(dir, gh.bin, 'herdr-app', [[['ls'], { spaces: [{
    id: 'sp1', name: 'repo', folder: root, machine: null, active: true, tabs: [
      { id: 'tbc', name: 'Coordinator', terminals: [{ terminal: 't9y' }] },
      { id: 'tbjob7', name: 'job 7', terminals: [{ terminal: 't14g' }] },
    ],
  }] }]]);
  const beforeMerge = missingLabelCalls().length;
  const missingLabels = run(merge);
  const nativeReads = missingLabelCalls().slice(beforeMerge);
  assert.deepEqual(nativeReads[0], readTerminal);
  const rosterReads = appCalls();
  assert.deepEqual(gh.calls(), [], 'both publication attempts must be held before any GitHub call');
  assert.deepEqual(readdirSync(state), [], 'classification cannot create private binding state');
  assert.deepEqual({ plainPush: plainPush.status, missingLabels: missingLabels.status }, { plainPush: 2, missingLabels: 2 });
  for (const refused of [plainPush, missingLabels]) assert.match(refused.stderr, /Codex Herdr job binding is unavailable/i);
  assert.deepEqual(rosterReads, [['ls']], 'a terminal with lost labels must be checked against its project roster');

  if (process.platform === 'linux' && (SETTINGS.herdr || CANONICAL_ROOT)) {
    const lead = join(state, 'fabraik-lead');
    const delivery = join(lead, 'codex-delivery');
    mkdirSync(lead, { mode: 0o700 });
    mkdirSync(delivery, { mode: 0o700 });
    const key = createHash('sha256').update(root + '\0t14g').digest('hex');
    symlinkSync(join(ROOT, 'scripts/lib/herdr-binding.mjs'), join(root, 'scripts/lib/herdr-binding.mjs'));
    writeFileSync(join(delivery, 'bind-' + key + '.json'), JSON.stringify({
      version: 1, root, repositoryId: 'R_1', card: 7, runStart: RUN_START,
      terminalAddress: 't14g', terminalCreatedMs: terminal.created_ms, parentAddress: 't9y', threadId: sessionId,
    }), { mode: 0o600 });

    const previousReads = missingLabelCalls().length;
    const knownBindingCalls = standInHerdrRead(dir, gh.bin, 'hc', [[readTerminal, unlabelledTerminal], [readParent, parent]]);
    const knownBinding = run(merge);
    assert.equal(knownBinding.status, 2);
    assert.match(knownBinding.stderr, /Codex Herdr job binding is unavailable/i);
    reads['merge, private binding'] = knownBindingCalls().slice(previousReads);
    assert.deepEqual(appCalls().slice(rosterReads.length), [['ls']], 'a private binding must also match the local project roster');
    assert.deepEqual(gh.calls(), [], 'publication must be held before any GitHub call');
  }
  assert.deepEqual(reads, Object.fromEntries(Object.keys(reads).map((name) => [name, terminalReads])), 'the hook must read the actual native terminal');
});

// Oracle: card 967's rule that only the owner removes the show-me-first marker. A Codex Herdr job whose delivery binding
// cannot be read, here a Bash call from the integration root that holds no binding for its terminal, is still a Herdr
// job, so the real hook refuses its removal of the marker before any GitHub call and still admits removing another label.
// Recurring cost: one disposable Git fixture and bounded hook starts, no network.
test('967 a Codex Herdr job whose binding cannot be read never clears the show-me-first marker', { skip: without('codex') || withoutStandInGh }, (t) => {
  const { dir, hookRaw } = guardFixture(t, 'codex', 'main');
  const root = join(dir, 'repo');
  const gh = standInGh(dir);
  const readTerminal = ['get', 't14g', '--json'];
  const jobArgv = ['codex', '--no-daemon', '--enable', 'default_mode_request_user_input', '--', 'scratch job'];
  const hcCalls = standInHerdrRead(dir, gh.bin, 'hc', [[readTerminal, {
    address: 't14g', state: 'live', cwd: root, created_ms: 1795090122648, parent: 't9y', pid: 1210,
    argv: ['/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${RUN_START}`, 'PRE_APPROVED_RUN_CARD=7', 'FABRAIK_COORDINATED_JOB=1', ...jobArgv],
    labels: {
      'fabraik.role': 'job', 'fabraik.runtime': 'codex', 'fabraik.card': '7', 'fabraik.runstart': RUN_START,
      'fabraik.space': 'sp1', 'herdr.space': 'sp1', 'herdr.tab': 'tbjob7',
    },
    foreground: { pid: 1210, name: 'codex', argv: jobArgv, cwd: root },
  }]]);
  const state = join(dir, 'state');
  mkdirSync(state, { mode: 0o700 });
  const run = (cmd) => hookRaw(JSON.stringify({
    cwd: root, tool_name: 'Bash', hook_event_name: 'PreToolUse', tool_use_id: 'tool-967', tool_input: { cmd },
  }), {
    PATH: gh.bin + delimiter + process.env.PATH, XDG_STATE_HOME: state, CODEX_HOME: join(dir, 'codex'),
    HC_TERMINAL_ID: 't14g', HC_SESSION: 'fixture-only', FABRAIK_COORDINATED_JOB: undefined,
  });

  const refused = run('gh issue edit 7 --remove-label show-me-first');
  assertNativeRefusal(refused, /a Herdr job never clears the show-me-first marker: the owner removes it/);
  const other = run('gh issue edit 7 --remove-label bug');
  assert.equal(other.status, 0, other.stderr);
  assert.deepEqual(gh.calls(), [], 'the guard reads nothing from GitHub to judge a label edit');
  assert.ok(hcCalls().some((args) => args.join(' ') === readTerminal.join(' ')), 'the hook must read the actual native terminal');
});

// new behaviour. Oracle: card #213's acceptance criterion 2, that a job's own attempt to give the owner's approval of
// its deferred findings is refused. A Codex Herdr job whose delivery binding cannot be read, the fixture of the 967
// marker test above, is still a Herdr job, so the real hook refuses its write of the `fabraik/owner-deferral` commit
// status and its `approve-deferral` command before any GitHub call, and still admits a status of another context.
// Recurring cost: one disposable Git fixture and bounded hook starts, no network.
test('213 a Codex Herdr job whose binding cannot be read never writes its own deferral approval', { skip: without('codex') || withoutStandInGh }, (t) => {
  const { dir, hookRaw } = guardFixture(t, 'codex', 'main');
  const root = join(dir, 'repo');
  const gh = standInGh(dir);
  const readTerminal = ['get', 't14g', '--json'];
  const jobArgv = ['codex', '--no-daemon', '--enable', 'default_mode_request_user_input', '--', 'scratch job'];
  const hcCalls = standInHerdrRead(dir, gh.bin, 'hc', [[readTerminal, {
    address: 't14g', state: 'live', cwd: root, created_ms: 1795090122648, parent: 't9y', pid: 1210,
    argv: ['/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${RUN_START}`, 'PRE_APPROVED_RUN_CARD=7', 'FABRAIK_COORDINATED_JOB=1', ...jobArgv],
    labels: {
      'fabraik.role': 'job', 'fabraik.runtime': 'codex', 'fabraik.card': '7', 'fabraik.runstart': RUN_START,
      'fabraik.space': 'sp1', 'herdr.space': 'sp1', 'herdr.tab': 'tbjob7',
    },
    foreground: { pid: 1210, name: 'codex', argv: jobArgv, cwd: root },
  }]]);
  const state = join(dir, 'state');
  mkdirSync(state, { mode: 0o700 });
  const run = (cmd) => hookRaw(JSON.stringify({
    cwd: root, tool_name: 'Bash', hook_event_name: 'PreToolUse', tool_use_id: 'tool-213', tool_input: { cmd },
  }), {
    PATH: gh.bin + delimiter + process.env.PATH, XDG_STATE_HOME: state, CODEX_HOME: join(dir, 'codex'),
    HC_TERMINAL_ID: 't14g', HC_SESSION: 'fixture-only', FABRAIK_COORDINATED_JOB: undefined,
  });
  const head = '5ca1ab1e'.repeat(5);
  const statuses = `repos/acme/widgets/statuses/${head}`;

  const NEVER = /a Herdr job never approves its own deferred findings: the owner does/;
  assertNativeRefusal(run(`gh api ${statuses} -f state=success -f context=fabraik/owner-deferral`), NEVER);
  assertNativeRefusal(run(`node scripts/owner-queue.mjs approve-deferral --card=7 --head=${head} --review=${'a'.repeat(64)}`), NEVER);
  const other = run(`gh api ${statuses} -f state=success -f context=ci/tests`);
  assert.equal(other.status, 0, other.stderr);
  assert.deepEqual(gh.calls(), [], 'the guard reads nothing from GitHub to judge a status write');
  assert.ok(hcCalls().some((args) => args.join(' ') === readTerminal.join(' ')), 'the hook must read the actual native terminal');
});

// The origin the settings-hold fixtures give their repository, o/fixture as standInGh reports it.
const FIXTURE_ORIGIN = 'https://github.com/o/fixture.git';

// The gh replies of the settings hold's reads: pull request 12 of `repository`, at `head`, and `origin`'s repository.
function settingsReads(head, origin = FIXTURE_ORIGIN, repository = { id: 'R_1', nameWithOwner: 'o/fixture' }) {
  return [
    [['pr', 'view', '12', '--json', 'number,headRefOid,url'], { number: 12, headRefOid: head, url: `https://github.com/${repository.nameWithOwner}/pull/12` }],
    [['repo', 'view', '--json', 'id,nameWithOwner,defaultBranchRef', '--', origin], { ...repository, defaultBranchRef: { name: 'main' } }],
  ];
}

function standInHerdrRead(dir, bin, program, replies, send = false) {
  const log = join(dir, `${program}-calls.log`);
  const responses = Object.fromEntries(replies.map(([args, reply]) => [JSON.stringify(args), reply]));
  writeFileSync(join(bin, program), `#!/usr/bin/env node
const args = JSON.stringify(process.argv.slice(2));
const responses = ${JSON.stringify(responses)};
process.getBuiltinModule('node:fs').appendFileSync(${JSON.stringify(log)}, args + '\\n');
if (${Boolean(send)} && process.argv[2] === 'send') {
  if (process.env.FIXTURE_SEND_FAIL) {
    console.error('private delivery error');
    process.exit(1);
  }
  process.exit(0);
}
if (!Object.hasOwn(responses, args)) process.exit(1);
console.log(JSON.stringify(responses[args]));
`, { mode: 0o755 });
  return () => {
    const calls = existsSync(log) ? readFileSync(log, 'utf8').trimEnd().split('\n') : [];
    assert.deepEqual(calls.filter((args) => !Object.hasOwn(responses, args) && !(send && JSON.parse(args)[0] === 'send')), [],
      `${program} must only make known calls`);
    return calls.map((args) => JSON.parse(args));
  };
}

const witnessHash = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

function observedDirectory(path) {
  const physical = realpathSync.native(path);
  const entry = statSync(physical, { bigint: true });
  assert.ok(entry.isDirectory() && entry.ino > 0n);
  return { path: physical, dev: String(entry.dev), ino: String(entry.ino),
    birthtimeNs: entry.birthtimeNs > 0n ? String(entry.birthtimeNs) : null };
}

// `rootFolder` names the launch checkout. With `homeLaunch`, it is a Home whose one coordinated entry, `fixture`, records
// `boundRepository` and has its clone at projects/fixture: the job is launched at the Home root, pinned to the Home's
// commit, works in the clone's worktree at worktrees/fixture/job-7 and its tab is in the clone's space; a Codex job
// there holds a version 2 binding naming that clone, space, tab and pin. `pinned` pins a Codex job launched at a plain
// checkout the same way, its version 3 binding naming the pin. The hook's `judge` returns a refusal rather than
// failing on it, its `jobTab` is the tab the native roster lists the job in, its `jobRecord` is what the native read
// of the job's terminal answers, its `payload` fields replace the callback's own, and its `extraEnv` is added to the
// hook's environment; a hook whose `extraEnv` carries FABRAIK_SEAT_ROLE must never read the job's terminal.
// `automatedStartup` creates the job worktree with the real startup, run as a child of this process, which is the job
// record's process, under the job's marks; `deferStartup` leaves that run, and `checkoutRecord`, to the test, and
// `failing` makes its npm install, or under a Home its restore, fail.
/** @typedef {{ automatedStartup?: boolean, boundRepository?: string, homeLaunch?: boolean, pinned?: boolean, rootFolder?: string, deferStartup?: boolean, failing?: boolean }} WitnessOptions */
/** @param {import('node:test').TestContext} t @param {'claude' | 'codex'} runtime @param {WitnessOptions} options */
function witnessRepository(t, runtime, { automatedStartup, failing, boundRepository, homeLaunch, rootFolder = 'repo' }) {
  const { dir, git } = guardFixture(t, runtime, 'main', rootFolder);
  const root = realpathSync.native(join(dir, rootFolder));
  // Install the hook's optional dependency graph, including the witness module once it ships.
  cpSync(join(ROOT, 'scripts/lib'), join(root, 'scripts/lib'), { recursive: true,
    filter: (path) => !path.endsWith('.test.mjs') || path.endsWith('/delivery-lane-contract.test.mjs') });
  const settings = { version: 1, herdr: true, runtimes: [runtime] };
  mkdirSync(join(root, '.agents'));
  if (existsSync(join(ROOT, '.agents', 'card-kinds.json'))) cpSync(join(ROOT, '.agents', 'card-kinds.json'), join(root, '.agents', 'card-kinds.json'));
  writeFileSync(join(root, '.agents/factory-settings.json'), JSON.stringify(settings));
  const clone = join(root, 'projects/fixture');
  if (homeLaunch) {
    writeFileSync(join(root, '.agents/home-projects.json'), JSON.stringify({ projects: [{ name: 'fixture', path: clone,
      repository: 'o/fixture', repositoryId: boundRepository, board: { tracker: 'github', owner: 'o', project: 1 }, coordinated: true }] }));
  }
  if (runtime === 'claude') for (const path of ['.claude/settings.json', '.claude/hooks/filter-test-output.mjs']) cpSync(join(ROOT, path), join(root, path));
  // The rest of the files a Codex job shares with its launch checkout, whose guard and modules are installed above.
  else for (const path of CODEX_SHARED_CONTRACTS.filter((name) => name.startsWith('.codex/'))) cpSync(join(ROOT, path), join(root, path));
  if (automatedStartup) {
    cpSync(join(ROOT, 'scripts/resume-start.mjs'), join(root, 'scripts/resume-start.mjs'));
    const pkg = { name: 'fixture', version: '1.0.0' };
    // A dependency the shrinkwrap lacks makes the real `npm ci` refuse offline; a local folder needs no registry.
    const unlocked = failing && !homeLaunch;
    if (unlocked) {
      mkdirSync(join(root, 'local'));
      writeFileSync(join(root, 'local/package.json'), JSON.stringify({ name: 'local', version: '1.0.0' }));
    }
    writeFileSync(join(root, 'package.json'), JSON.stringify(unlocked ? { ...pkg, dependencies: { local: 'file:local' } } : pkg));
    writeFileSync(join(root, 'npm-shrinkwrap.json'), JSON.stringify({
      ...pkg, lockfileVersion: 3, packages: { '': pkg },
    }));
    mkdirSync(join(root, '.githooks'));
    writeFileSync(join(root, '.githooks/.gitkeep'), '');
    git('config', 'core.hooksPath', '.githooks');
  }
  git('remote', 'add', 'origin', homeLaunch ? 'https://github.com/O/Home.git' : 'https://github.com/O/Fixture.git');
  git('add', '.');
  git('-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'fixture workflow');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  if (homeLaunch) {
    mkdirSync(clone, { recursive: true });
    git('-C', clone, 'init', '-q', '-b', 'main');
    git('-C', clone, 'remote', 'add', 'origin', 'https://github.com/O/Fixture.git');
    if (automatedStartup) {
      writeFileSync(join(clone, '.gitattributes'), 'filtered.txt filter=fixture\n');
      writeFileSync(join(clone, 'filtered.txt'), 'product\n');
      git('-C', clone, 'add', '.');
    }
    git('-C', clone, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'product');
    git('-C', clone, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  }
  // The local repository a Home startup's fetch of the clone's main reaches instead of GitHub.
  const published = join(dir, 'product.git');
  if (homeLaunch && automatedStartup) {
    git('clone', '-q', '--bare', clone, published);
    assert.ok(failing, 'a Home fixture has no startup that succeeds');
    git('-C', clone, 'config', 'filter.fixture.smudge', 'false');
    git('-C', clone, 'config', 'filter.fixture.required', 'true');
  }
  return { dir, git, root, clone, published };
}

/** @param {import('node:test').TestContext} t @param {'claude' | 'codex'} runtime @param {WitnessOptions} [options]
 * @param {{ repository: ReturnType<typeof witnessRepository>, run: string[], address: string }} [launch] */
function witnessHookFixture(t, runtime, options = {}, launch) {
  const { automatedStartup, deferStartup, boundRepository, homeLaunch, pinned = homeLaunch } = options;
  const { dir, git, root, clone, published } = launch?.repository ?? witnessRepository(t, runtime, options);
  // The checkout whose Git registers the job worktree: the product clone under a Home launch.
  const integration = homeLaunch ? clone : root;

  const home = join(dir, 'home');
  const state = join(home, 'state');
  const codexHome = join(home, '.codex');
  const temp = join(home, 'tmp');
  for (const path of [home, state, codexHome, temp]) mkdirSync(path, { mode: 0o700 });
  const gh = standInGh(dir);
  const { bin } = gh;
  const env = {
    ...MARKS_OFF, HOME: home, CODEX_HOME: codexHome, CLAUDE_CONFIG_DIR: join(home, '.claude'),
    XDG_STATE_HOME: state, TMPDIR: temp, TMP: temp, TEMP: temp,
    PATH: [bin, dirname(process.execPath), '/usr/bin', '/bin'].join(delimiter),
    GIT_CONFIG_GLOBAL: join(home, '.gitconfig'), GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0',
  };
  const codex = runtime === 'codex';
  const worktree = homeLaunch ? join(root, 'worktrees/fixture/job-7')
    : !automatedStartup ? join(dir, 'linked-job') : codex ? join(dir, 'jobs', '7') : join(root, '.claude/worktrees/job-7');
  const commit = git('rev-parse', 'refs/remotes/origin/main');
  if (!automatedStartup) git('-C', integration, 'worktree', 'add', '-q', '-b', 'job/7', worktree);

  const argv = launch?.run.slice(launch.run.indexOf('--') + 1);
  const launchedLabels = launch && Object.fromEntries(runLabels(launch.run).map((pair) => pair.split('=')));
  const sessionId = launchedLabels?.['fabraik.session'] ?? '123e4567-e89b-42d3-a456-426614174000';
  const foreignId = '123e4567-e89b-42d3-a456-426614174001';
  // A job bound to `boundRepository` carries its id after its card, in its launch environment and its retained argv alike.
  const runMarks = argv ? Object.fromEntries(argv.slice(1, argv.indexOf('claude')).map((pair) => pair.split('=')))
    : { PRE_APPROVED_RUN_SESSION: RUN_START, PRE_APPROVED_RUN_CARD: '7',
    ...(boundRepository === undefined ? {} : { PRE_APPROVED_RUN_REPO: boundRepository }), FABRAIK_COORDINATED_JOB: '1' };
  const pin = join(workflowStore(root), commit);
  if ((!codex || pinned) && !launch) {
    const log = t.mock.method(console, 'log', () => {});
    try {
      repairWorkflowSnapshot({ cwd: root, commit });
    } finally {
      log.mock.restore();
    }
    Object.assign(runMarks, { FABRAIK_WORKFLOW_ROOT: pin });
  }
  const program = codex ? 'codex' : 'claude';
  // The launched Codex runs an absolute launch file, unchanged since Herdr created its terminal.
  const binary = join(bin, program);
  writeFileSync(binary, '', { mode: 0o755 });
  const foregroundArgv = argv ? argv.slice(argv.indexOf('claude')) : codex
    ? [binary, '--no-daemon', '--enable', 'default_mode_request_user_input', '--', 'fixture job']
    : ['claude', '--permission-mode', 'auto', '--session-id', sessionId, '--', 'fixture job'];
  // A job's process under an automated startup is this one, so the startup is its real child.
  const jobPid = automatedStartup ? process.pid : 2147483647;
  // The folder a Claude Code job's session works in once its checkout exists.
  const sessionCwd = codex || homeLaunch ? root : worktree;
  const launchArgv = (marks) => ['/usr/bin/env', ...Object.entries(marks).map(([key, value]) => `${key}=${value}`),
    ...(codex ? [] : ['ANTHROPIC_MODEL=sonnet', 'CLAUDE_CODE_EFFORT_LEVEL=high']), ...foregroundArgv];
  const labels = { 'fabraik.role': 'job', 'fabraik.card': '7', 'fabraik.runstart': RUN_START,
    'fabraik.space': 'sp1', 'herdr.space': 'sp1', 'herdr.tab': 'tbjob7' };
  Object.assign(labels, codex ? { 'fabraik.runtime': 'codex', ...(pinned && { 'fabraik.workflow': commit }) }
    : { 'fabraik.session': sessionId, 'fabraik.workflow': commit, 'fabraik.model': 'sonnet', 'fabraik.effort': 'high' },
    homeLaunch ? { 'fabraik.repository': boundRepository } : {});
  const terminal = {
    address: launch?.address ?? 't14g', state: 'live', keep: true, cwd: launch ? runFlag(launch.run, '--cwd') : root,
    created_ms: codex ? Math.floor(statSync(binary).ctimeMs) : 1795090122648, parent: launch ? runFlag(launch.run, '--parent') : 't9y', pid: jobPid,
    argv: argv ?? launchArgv(runMarks),
    labels: launchedLabels ?? labels, status: { app: codex ? 'codex' : 'claude-code', state: 'working' },
    foreground: { name: program, pid: jobPid, argv: foregroundArgv, cwd: sessionCwd },
  };
  // The job record a startup reads, before its worktree exists: a captured record's keys, so Codex has no `foreground`
  // and Claude's works in the launch folder, with this job's own values and labels.
  const source = CAPTURED_RECORDS.find((entry) => entry.runtime === runtime && entry.detail.status.state === (codex ? 'working' : 'done'));
  assert.ok(source, `a captured ${runtime} job record`);
  const captured = source.detail;
  const startupRecord = /** @type {Partial<typeof terminal> & { labels: typeof labels }} */ ({ ...capturedShape(captured, {
    ...captured, address: terminal.address, argv: terminal.argv, created_ms: terminal.created_ms, cwd: terminal.cwd, parent: terminal.parent,
    pid: jobPid, state: 'live', status: terminal.status, ...(!codex && { foreground: { ...terminal.foreground, cwd: root } }),
  }, CAPTURED_KEPT), labels: terminal.labels });
  const coordinatorArgv = codex
    ? ['codex', '--no-daemon', '--enable', 'default_mode_request_user_input', '--', 'fixture Coordinator']
    : ['claude', '--permission-mode', 'auto', '--', 'fixture Coordinator'];
  const coordinator = {
    address: terminal.parent, state: 'live', cwd: root, created_ms: 1795090100000, pid: 2147483646,
    argv: ['/usr/bin/env', 'FABRAIK_COORDINATED_COORDINATOR=1', ...coordinatorArgv],
    status: { app: terminal.status.app, state: 'working' }, labels: { 'herdr.space': homeLaunch ? 'sph' : 'sp1', 'herdr.tab': 'tbc' },
    foreground: { name: program, pid: 2147483646, cwd: root, argv: coordinatorArgv },
  };
  const coordinatorTab = { id: 'tbc', name: 'Coordinator', terminals: [{ terminal: coordinator.address }] };
  // Under a Home launch the Coordinator's tab is in the Home's space and the job's in the clone's.
  const roster = (jobTabId, listed = terminal.address, jobName = 'job 7') => {
    const jobTab = { id: jobTabId, name: jobName, terminals: [{ terminal: listed }] };
    return { spaces: homeLaunch ? [
      { id: 'sph', name: 'home', folder: root, machine: null, active: true, tabs: [coordinatorTab] },
      { id: 'sp1', name: 'fixture', folder: clone, machine: null, active: false, tabs: [jobTab] },
    ] : [{ id: 'sp1', name: 'repo', folder: root, machine: null, active: true, tabs: [coordinatorTab, jobTab] }] };
  };
  // Claude Code keeps a session's transcript under its launch folder's name.
  const sessions = codex ? join(codexHome, 'sessions/2026/11/19') : join(home, '.claude/projects', sessionCwd.replaceAll('/', '-'));
  const transcript = (id) => join(sessions, codex ? `rollout-2026-11-19T12-00-00-${id}.jsonl` : `${id}.jsonl`);
  mkdirSync(sessions, { recursive: true });
  for (const id of [sessionId, foreignId]) writeFileSync(transcript(id), '', { mode: 0o600 });
  const binding = join(state, 'fabraik-lead/codex-delivery', `bind-${witnessHash(`${root}\0${terminal.address}`)}.json`);
  if (codex) {
    mkdirSync(dirname(binding), { recursive: true, mode: 0o700 });
    const fields = { version: 1, root, repositoryId: 'R_1', card: 7, runStart: RUN_START, terminalAddress: terminal.address,
      terminalCreatedMs: terminal.created_ms, parentAddress: terminal.parent, threadId: sessionId };
    writeFileSync(binding, JSON.stringify(homeLaunch ? { ...fields, version: 2, repositoryId: boundRepository, projectRoot: clone,
      spaceId: 'sp1', tabId: 'tbjob7', workflow: commit } : pinned ? { ...fields, version: 3, workflow: commit } : fields), { mode: 0o600 });
  }

  // Codex holds an exclusive flock on its thread writer lock, a single-link file unchanged since its birth.
  const threadLock = join(codexHome, 'thread-writer-locks', `${sessionId}.lock`);
  mkdirSync(dirname(threadLock), { mode: 0o700 });
  closeSync(openSync(threadLock, 'wx', 0o600));

  // As in the adapter's fake Codex process, only the launched Codex process paths and /proc/locks are redirected. A hook
  // whose environment carries FIXTURE_REBOUND also finds the job's binding replaced by that text at its second read.
  const observed = join(dir, 'foreground');
  const processCwd = join(observed, 'cwd');
  const openTranscript = join(observed, 'fd', '9');
  mkdirSync(dirname(openTranscript), { recursive: true });
  // The served process's stat, and the writer locks it holds.
  const processFiles = (pid, held = [threadLock]) => {
    writeFileSync(join(observed, 'stat'), [`${pid} (${program})`, 'S', 1, pid, 2, 1, pid, ...Array(13).fill(0), 123].join(' '));
    writeFileSync(join(observed, 'locks'), held.map((path, i) => `${i + 1}: FLOCK  ADVISORY  WRITE ${pid} 00:20:${lstatSync(path).ino} 0 EOF\n`).join(''));
  };
  processFiles(jobPid);
  writeFileSync(join(observed, 'cmdline'), foregroundArgv.join('\0') + '\0');
  symlinkSync(binary, join(observed, 'exe'));
  const preload = join(dir, 'observe-process.mjs');
  const trace = join(dir, 'process-reads');
  // A Home startup's preload also points its one fetch of the clone's main at the local repository.
  const redirectFetch = homeLaunch && automatedStartup ? `import child from 'node:child_process';
const spawn = child.spawnSync;
child.spawnSync = (file, args, options) => spawn(file, args?.[0] === '-C' && args[1] === ${JSON.stringify(clone)} && args[2] === 'fetch'
  ? ['-c', ${JSON.stringify(`url.${published}.insteadOf=https://github.com/O/Fixture.git`)}, ...args] : args, options);
` : '';
  writeFileSync(preload, `import childModule from 'node:child_process';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
if (process.env.FIXTURE_BUSY_LOCK) {
  const exec = DatabaseSync.prototype.exec;
  DatabaseSync.prototype.exec = function (sql) {
    if (sql === 'BEGIN EXCLUSIVE' && this.location() === process.env.FIXTURE_BUSY_LOCK) {
      DatabaseSync.prototype.exec = exec;
      fs.writeFileSync(${JSON.stringify(join(dir, 'busy'))}, 'SQLITE_BUSY');
      throw Object.assign(new Error('database is locked'), { errcode: 5 });
    }
    return exec.call(this, sql);
  };
}
${redirectFetch}const proc = '/proc/' + (process.env.FIXTURE_JOB_PID ?? ${jobPid});
const observed = ${JSON.stringify(observed)};
const observedPath = (path) => {
  if (path === '/proc/locks') return observed + '/locks';
  if (typeof path !== 'string' || (path !== proc && !path.startsWith(proc + '/'))) return path;
  fs.appendFileSync(${JSON.stringify(trace)}, path.slice(proc.length) + '\\n');
  return observed + path.slice(proc.length);
};
for (const name of ['readFileSync', 'readdirSync', 'readlinkSync', 'lstatSync', 'statSync']) {
  const read = fs[name];
  fs[name] = (path, ...args) => read(observedPath(path), ...args);
}
const nativeRealpath = fs.realpathSync.native;
fs.realpathSync.native = (path, ...args) => nativeRealpath(observedPath(path), ...args);
// Two trace markers, neither a process path: \`list\` for a read of the Home's project list, \`job\` for a Git call on the
// job worktree.
const readList = fs.readFileSync;
fs.readFileSync = (path, ...args) => {
  if (path === ${JSON.stringify(join(root, '.agents', 'home-projects.json'))}) fs.appendFileSync(${JSON.stringify(trace)}, 'list\\n');
  return readList(path, ...args);
};
const execFile = childModule.execFileSync;
childModule.execFileSync = (file, args, options) => {
  if (Array.isArray(args) && args.includes('-C') && args.includes(${JSON.stringify(worktree)})) {
    fs.appendFileSync(${JSON.stringify(trace)}, 'job\\n');
  }
  return execFile(file, args, options);
};
const rebound = process.env.FIXTURE_REBOUND;
if (rebound !== undefined) {
  const read = fs.lstatSync;
  let bindingReads = 0;
  // Each read of the binding opens with one plain lstat of it; the record check's own lstats ask for bigints.
  fs.lstatSync = (path, ...args) => {
    if (path === ${JSON.stringify(binding)} && args.length === 0 && ++bindingReads === 2) fs.writeFileSync(path, rebound);
    return read(path, ...args);
  };
}
syncBuiltinESMExports();
`);

  // Claude Code runs the read from the Home root and names the worktree; Codex runs it with the worktree as its workdir.
  const command = homeLaunch && !codex ? `git -C ${worktree} rev-parse HEAD` : 'git rev-parse HEAD';
  // The process links a hook reads and the Herdr stand-ins it calls; the defaults are an ordinary call's.
  const arrange = ({ actualForeground = terminal.foreground.cwd, thread = sessionId, jobRecord = /** @type {object | null} */ (terminal),
    leadArgv = coordinator.argv, jobTab = 'tbjob7', listed = terminal.address, jobName = 'job 7', send = false } = {}) => {
    for (const [target, path] of [[actualForeground, processCwd], [transcript(thread), openTranscript]]) {
      rmSync(path, { force: true });
      symlinkSync(target, path);
    }
    const hc = standInHerdrRead(dir, bin, 'hc', [
      [['get', terminal.address, '--json'], jobRecord],
      [['get', coordinator.address, '--json'], { ...coordinator, argv: leadArgv }],
      [['get', 't8y', '--json'], { ...coordinator, address: 't8y', state: 'finished', foreground: null }],
    ], send);
    const appCalls = standInHerdrRead(dir, bin, 'herdr-app', [[['ls'], roster(jobTab, listed, jobName)]]);
    return { hc, appCalls };
  };
  const hook = ({
    judge = false, failureCause = '', jobTab = 'tbjob7', workdir = worktree, cwd = codex || homeLaunch ? root : workdir, actualForeground = terminal.foreground.cwd,
    thread = sessionId, parent = terminal.parent, createdMs = terminal.created_ms, leadArgv = coordinator.argv,
    toolInput = /** @type {{ command?: string, workdir?: string | null }} */ (codex ? { command, workdir } : { command }),
    jobRecord = /** @type {object | null} */ ({ ...terminal, parent, created_ms: createdMs }),
    payload: fields = /** @type {object} */ ({}), extraEnv = /** @type {Record<string, string>} */ ({}),
  } = {}) => {
    const { hc, appCalls } = arrange({ actualForeground, thread, jobRecord, leadArgv, jobTab });
    const before = hc().length;
    writeFileSync(trace, '');
    const payload = {
      hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_use_id: 'tool-witness', session_id: thread,
      cwd, transcript_path: transcript(thread), tool_input: toolInput, ...fields,
    };
    const run = spawnSync(process.execPath, ['--import', preload, join(codex ? root : pin, GUARDS[runtime].hook)], {
      cwd: codex || homeLaunch ? root : workdir, encoding: 'utf8', input: JSON.stringify(payload), timeout: 15_000,
      env: { ...env, HC_TERMINAL_ID: terminal.address, ...(codex ? {} : runMarks), ...extraEnv },
    });
    assert.equal(run.error, undefined);
    if (!judge) {
      assert.equal(run.status, 0, `${runtime} must permit the ordinary Bash read: ${run.stderr}`);
      if (failureCause) {
        assert.ok(run.stdout, `missing checkout failure context: ${run.stderr}`);
        assert.deepEqual(JSON.parse(run.stdout), { hookSpecificOutput: { hookEventName: 'PreToolUse',
          additionalContext: `Checkout witness unavailable: ${failureCause}. If this job resumed after a restart, relay this cause to the Coordinator once.`,
        } });
        assert.equal(run.stderr, `block-unsafe-git: checkout witness unavailable: ${failureCause}\n`);
      } else assert.equal(run.stdout, '', 'the hook adds no special permission for the safe read');
    }
    const nativeReads = hc().slice(before);
    const seat = extraEnv.FABRAIK_SEAT_ROLE !== undefined;
    if (codex) assert.equal(nativeReads.some((args) => args.join(' ') === `get ${terminal.address} --json`), !seat,
      seat ? 'the installed hook never read the job for a stamped seat' : 'the installed hook read the addressed native job');
    appCalls();
    if (!judge) assert.deepEqual(gh.calls(), [], 'a safe read uses no GitHub commands');
    return { status: run.status, stdout: run.stdout, stderr: run.stderr, processReads: readFileSync(trace, 'utf8').split('\n') };
  };
  // Each hook the installed settings register for `payload`'s event and tool, run as its runtime runs it: the registered
  // command through a shell, from the launch folder, in the job terminal's whole environment. Gives each hook file's
  // answer: admitted, refused for `reason`, or its raw outcome. NODE_OPTIONS carries the process redirection through the
  // shell.
  /** @param {{ hook_event_name: string, tool_name?: string, [field: string]: unknown }} payload @param {string} [reason] */
  const registered = (payload, reason) => {
    const { hooks } = JSON.parse(readFileSync(join(root, codex ? '.codex/hooks.json' : '.claude/settings.json'), 'utf8'));
    const groups = hooks[payload.hook_event_name].filter(({ matcher }) => matcher === undefined || new RegExp(`^(?:${matcher})$`).test(payload.tool_name ?? ''));
    const matched = groups.flatMap((group) => group.hooks)
      .map(({ command: line }) => ({ file: /\/hooks\/([\w.-]+)"/.exec(line)?.[1] ?? line, line }));
    const files = matched.map(({ file }) => file);
    assert.equal(new Set(files).size, files.length,
      `${payload.hook_event_name} must match each hook file once, so no later answer hides an earlier one: ${files.join(', ')}`);
    arrange();
    return Object.fromEntries(matched.map(({ file, line }) => {
      const run = spawnSync('sh', ['-c', line], {
        cwd: root, encoding: 'utf8', timeout: 15_000,
        input: JSON.stringify({ session_id: sessionId, cwd: root, transcript_path: transcript(sessionId), ...payload }),
        env: { ...env, ...runMarks, HC_TERMINAL_ID: terminal.address, ...(codex ? {} : { CLAUDE_PROJECT_DIR: root }), NODE_OPTIONS: `--import=${preload}` },
      });
      const output = `${run.stdout}${run.stderr}`;
      const answer = run.status === 0 && output === '' ? 'admitted'
        : run.status === 2 && reason !== undefined && run.stdout === '' && run.stderr.startsWith('Blocked: ') && run.stderr.includes(reason) ? 'refused'
          : `exit ${run.status ?? run.error?.message}: ${output}`;
      return [file, answer];
    }));
  };
  // The real startup run as the job's own command. `intercept` acts on the stand-ins it is about to call.
  const startup = ({ intercept = () => {}, thread = sessionId, jobRecord = startupRecord, marks = runMarks, jobTab = 'tbjob7',
    listed = terminal.address, jobName = 'job 7', servedPid = jobPid, send = false, extraEnv = {} } = {}) => {
    const { hc, appCalls } = arrange({ actualForeground: root, thread, jobRecord, jobTab, listed, jobName, send });
    const before = hc().length;
    intercept();
    const args = homeLaunch ? ['--home-job', 'fixture', '7', runtime] : ['--repo-job', '7', runtime, commit];
    const run = spawnSync(process.execPath, ['--import', preload, join(root, 'scripts/resume-start.mjs'), ...args], {
      cwd: root, encoding: 'utf8', timeout: 60_000,
      env: {
        ...env, npm_config_offline: 'true', npm_config_cache: join(home, 'npm-cache'),
        npm_config_userconfig: join(home, 'npmrc'), npm_config_globalconfig: join(home, 'npmrc-global'),
        ...marks, HC_TERMINAL_ID: terminal.address, ...(codex && { CODEX_THREAD_ID: thread }), FIXTURE_JOB_PID: String(servedPid), ...extraEnv,
      },
    });
    assert.equal(run.error, undefined);
    appCalls();
    return { ...run, sends: hc().slice(before).filter(([kind]) => kind === 'send') };
  };
  // The witness record of the job's checkout as it stands, from Git paths and directory identities the test reads itself.
  const checkoutRecord = () => {
    const [top, admin, common] = git('-C', worktree, 'rev-parse', '--path-format=absolute', '--show-toplevel', '--git-dir', '--git-common-dir').split('\n');
    assert.equal(top, worktree);
    assert.equal(common, join(integration, '.git'));
    assert.notEqual(admin, common);
    return {
      version: 1, root: integration, origin: 'o/fixture', card: 7, terminalAddress: terminal.address, terminalCreatedMs: terminal.created_ms,
      parentAddress: terminal.parent, launchFolder: root, runStart: runMarks.PRE_APPROVED_RUN_SESSION, runtime, sessionId,
      worktree: observedDirectory(worktree), gitAdmin: observedDirectory(admin),
    };
  };
  if (automatedStartup && !deferStartup) {
    const run = startup();
    assert.equal(run.status, 0, run.stderr);
    assert.ok(run.stdout.split('\n').includes('job startup ready: ' + worktree), run.stdout);
    const registration = ['worktree ' + worktree, 'HEAD ' + commit, 'branch refs/heads/job/7'].join('\0');
    assert.ok(git('worktree', 'list', '--porcelain', '-z').split('\0\0').includes(registration),
      'startup must register the original checkout on the job branch');
  }
  // The Claude hook runs from the pin; a Codex job starts the root's registered hooks, which dispatch to the pin.
  if (!codex && !deferStartup) assert.deepEqual(verifyJobPin({ env: { FABRAIK_WORKFLOW_ROOT: pin }, cwd: worktree, drift: true }), { root: pin, commit });
  // A deferred fixture has no worktree yet: its test calls `checkoutRecord` after its own startup.
  const record = /** @type {ReturnType<typeof checkoutRecord>} */ (deferStartup ? undefined : checkoutRecord());
  const generation = witnessHash(JSON.stringify([terminal.address, terminal.created_ms, terminal.parent, root]));
  const folder = join(state, 'fabraik-lead', 'cleanup', witnessHash(integration));
  const namedWitnesses = () => existsSync(folder) ? readdirSync(folder).filter((name) => name.startsWith('witness-')) : [];
  return { hook, registered, record, folder, witness: join(folder, `witness-${generation}.json`), namedWitnesses, foreignId, git, binding,
    ghCalls: gh.calls, env, codexHome, runMarks, worktree, sessionId, terminal,
    startup, checkoutRecord, startupRecord, launchArgv, processFiles, threadLock, bin, dir, integration };
}

function assertAuthenticatedWitnessCallback(processReads, message) {
  // The binding adapter rechecks the launched Codex process after validating Git registration and Bash workdir.
  assert.ok(processReads.filter((path) => path === '/stat').length >= 3, message);
}

function assertPrivateWitness(witness, bytes, message) {
  assert.ok(existsSync(witness), message);
  assert.equal(readFileSync(witness, 'utf8'), bytes);
  const entry = lstatSync(witness, { bigint: true });
  assert.ok(entry.isFile() && entry.nlink === 1n && (entry.mode & 0o7777n) === 0o600n);
  assert.equal(entry.uid, BigInt(/** @type {() => number} */ (process.getuid)()));
  return entry;
}

// new behaviour. Oracle: literal native generation, independent Git paths, bigint directory stats and exact private bytes.
// Recurring cost: a disposable Git repository and bounded hook starts per installed Linux runtime, with no network.
test('ANTI-REGRESSION: guarded Bash witnesses the exact Herdr checkout generation', {
  skip: process.platform !== 'linux' || !SETTINGS.herdr,
}, async (t) => {
  for (const runtime of /** @type {const} */ (['codex', 'claude'])) {
    if (without(runtime)) continue;
    await t.test(runtime, (child) => {
      const { hook, record, folder, witness, namedWitnesses, foreignId } = witnessHookFixture(child, runtime);
      const bytes = `${JSON.stringify(record)}\n`;
      const negative = runtime === 'codex'
        ? [{ workdir: record.root }, { thread: foreignId }, { parent: 't8y' }]
        : [{ actualForeground: record.root, failureCause: 'the Claude job process could not be verified' }];
      for (const callback of negative) {
        hook(callback);
        assert.deepEqual(namedWitnesses(), [], `${runtime} witnessed uncorroborated input: ${JSON.stringify(callback)}`);
      }
      const accepted = hook();
      if (runtime === 'codex') {
        assertAuthenticatedWitnessCallback(accepted.processReads,
          'the accepted read must also reach the authenticated adapter recheck');
      }
      const entry = assertPrivateWitness(witness, bytes,
        `${runtime} accepted git rev-parse HEAD but did not record the authenticated checkout witness`);
      hook();
      assert.deepEqual(lstatSync(witness, { bigint: true }).ino, entry.ino, 'an exact repeat keeps the record inode');
      assert.equal(readFileSync(witness, 'utf8'), bytes);

      const conflicting = { ...record, worktree: { ...record.worktree, ino: String(BigInt(record.worktree.ino) + 1n) } };
      const old = join(folder, 'original');
      for (const kind of ['malformed', 'symlink', 'hard link', 'conflicting']) {
        rmSync(witness);
        const linked = kind === 'symlink' || kind === 'hard link';
        const prior = kind === 'malformed' ? '{' : kind === 'conflicting' ? `${JSON.stringify(conflicting)}\n` : bytes;
        writeFileSync(linked ? old : witness, prior, { mode: 0o600 });
        if (kind === 'symlink') symlinkSync(old, witness);
        else if (kind === 'hard link') linkSync(old, witness);
        const before = lstatSync(witness, { bigint: true });
        const refused = hook({ judge: true });
        assert.equal(refused.status, runtime === 'codex' ? 2 : 0, `${runtime} ${kind} state must exit ${runtime === 'codex' ? 2 : 0}`);
        assert.match(refused.stderr, /witness/i, `${kind} state must yield no usable witness`);
        const after = lstatSync(witness, { bigint: true });
        assert.deepEqual([after.dev, after.ino, after.nlink, after.mode], [before.dev, before.ino, before.nlink, before.mode], kind);
        if (kind === 'symlink') assert.equal(readlinkSync(witness), old);
        assert.equal(readFileSync(witness, 'utf8'), prior, kind);
        assert.equal(namedWitnesses().length, 1, `${kind} state must not produce a replacement witness`);
        if (linked) rmSync(old);
      }
      if (runtime !== 'claude') return;
      // A Claude job the coordinator bound to its project's repository is witnessed the same way.
      const bound = witnessHookFixture(child, runtime, { boundRepository: 'R_fixture' });
      const { stderr } = bound.hook();
      assertPrivateWitness(bound.witness, `${JSON.stringify(bound.record)}\n`,
        `claude accepted git rev-parse HEAD in a job bound to its repository but did not record the authenticated checkout witness: ${stderr}`);
    });
  }
});

// new behaviour: card #250's guard, witness and cleanup criterion for a Home-root launch. A Home-root session's standalone
// `git -C <worktree> rev-parse HEAD` records the cleanup witness, its 13 keys kept, with root the product clone and
// launchFolder the Home. Oracle: the plan's witness layout, the literal native generation and independent Git paths.
// Recurring cost: one disposable Git fixture (a Home, its clone and a linked job worktree) and one installed hook start, no network.
test("ANTI-REGRESSION: a Home-root session's git -C read records a witness with the Home as launch folder and the product clone as root", {
  skip: process.platform !== 'linux' || !SETTINGS.herdr || without('claude'),
}, (t) => {
  const { hook, record, witness } = witnessHookFixture(t, 'claude', { homeLaunch: true, boundRepository: 'R_fixture' });
  assert.notEqual(record.launchFolder, record.root, 'the fixture launches the job at the Home, not at its clone');
  const { stderr } = hook();
  assertPrivateWitness(witness, `${JSON.stringify(record)}\n`,
    `claude accepted a Home-root git -C read of its job worktree but did not record the checkout witness: ${stderr}`);
});

// existing behaviour: a worktree at a Home job's position that the Home cannot prove, here an unrelated repository at the
// registered path, is read as an ordinary command: nothing is recorded, reported or read from the job's process. The
// Home's list is read before the first Git question about the job and again after the last. Oracle: the card #821 plan's
// witness recipe. Recurring cost: one disposable Home fixture and two installed hook starts, no network.
test("ANTI-REGRESSION: a Home-root session's read of a job worktree its Home cannot prove records and reports nothing", {
  skip: process.platform !== 'linux' || !SETTINGS.herdr || without('claude'),
}, (t) => {
  const { hook, worktree, git, namedWitnesses } = witnessHookFixture(t, 'claude', { homeLaunch: true, boundRepository: 'R_fixture' });
  git('-C', worktree, 'checkout', '-q', '--detach');
  const control = hook({ judge: true });
  assert.equal(control.status, 0, control.stderr);
  assert.match(control.stderr, /checkout witness unavailable/);
  assert.ok(control.processReads.some((path) => path.startsWith('/')), 'the control reads the job process');

  rmSync(worktree, { recursive: true, force: true });
  git('init', '-q', '-b', 'main', worktree);
  // Judged here in one comparison, so a report the hook prints hides no read of the job's process.
  const unproven = hook({ judge: true });
  assert.deepEqual({ status: unproven.status, stdout: unproven.stdout, stderr: unproven.stderr, witnesses: namedWitnesses(),
    processPaths: unproven.processReads.filter((path) => path.startsWith('/')) },
  { status: 0, stdout: '', stderr: '', witnesses: [], processPaths: [] });
  const firstJob = unproven.processReads.indexOf('job');
  assert.ok(firstJob > unproven.processReads.indexOf('list') && unproven.processReads.includes('list'),
    `the list is read before the job is questioned: ${unproven.processReads}`);
  assert.ok(unproven.processReads.lastIndexOf('list') > unproven.processReads.lastIndexOf('job'),
    `the list is read again after the job is questioned: ${unproven.processReads}`);
});

// new behaviour: the shell strips the quotes around the worktree a Home-root session names, so a double- or single-quoted
// read records the witness the unquoted read above records, and a Home whose path holds a space, which only a quoted
// read can name, does too. Oracle: the unquoted test above, whose record and private-witness assertions these reuse.
// Recurring cost: two disposable Git fixtures as above and three installed hook starts, no network.
test("ANTI-REGRESSION: a Home-root session's quoted job worktree read records the cleanup witness, a Home path with a space included", {
  skip: process.platform !== 'linux' || !SETTINGS.herdr || without('claude'),
}, (t) => {
  const plain = witnessHookFixture(t, 'claude', { homeLaunch: true, boundRepository: 'R_fixture' });
  const spaced = witnessHookFixture(t, 'claude', { homeLaunch: true, boundRepository: 'R_fixture', rootFolder: 'my home' });
  for (const [fixture, quote] of /** @type {const} */ ([[plain, '"'], [plain, "'"], [spaced, '"']])) {
    const { hook, record, witness } = fixture;
    const command = `git -C ${quote}${record.worktree.path}${quote} rev-parse HEAD`;
    const { stderr } = hook({ toolInput: { command } });
    assertPrivateWitness(witness, `${JSON.stringify(record)}\n`, `claude accepted ${command} but did not record the checkout witness: ${stderr}`);
    rmSync(witness);
  }
});

// new behaviour: card #250's witness under Herdr's own Coordinator launch, a shell that runs `"$@"; exec "$0" -i` around the
// launch. Oracle: the live `hc get` Coordinator argv and the herdr-app wrapper literal. The wrapper's launch tail is judged as
// an unwrapped parent is: a missing marker or a different script is refused, and only the exact wrapper records the witness.
// Recurring cost: one disposable Home fixture and eight installed hook starts, no network.
test("ANTI-REGRESSION: a Claude job under Herdr's shell-wrapped Coordinator records its witness, and a wrapped non-Coordinator parent does not", {
  skip: process.platform !== 'linux' || !SETTINGS.herdr || without('claude'),
}, (t) => {
  const { hook, record, witness, namedWitnesses } = witnessHookFixture(t, 'claude', { homeLaunch: true, boundRepository: 'R_fixture' });
  const B = '/usr/bin/bash';
  const W = '"$@"; exec "$0" -i';
  const tail = ['claude', '--permission-mode', 'auto', '--', 'fixture Coordinator'];
  const marker = 'FABRAIK_COORDINATED_COORDINATOR=1';
  for (const leadArgv of [
    [B, '-ic', W, B, '/usr/bin/env', ...tail],
    [B, '-ic', `${W}; true`, B, '/usr/bin/env', marker, ...tail],
    [B, '-ic', W, '/usr/bin/zsh', '/usr/bin/env', marker, ...tail],
    ['bash', '-ic', W, 'bash', '/usr/bin/env', marker, ...tail],
    ['/usr/bin/python3', '-ic', W, '/usr/bin/python3', '/usr/bin/env', marker, ...tail],
    [B, '-ilc', W, B, '/usr/bin/env', marker, ...tail],
    [B, '-ic', W, B, '/usr/bin/env', 'claude', marker, '--permission-mode', 'auto', '--', 'fixture Coordinator'],
  ]) {
    const { stderr } = hook({ leadArgv, failureCause: 'the native Claude job parent could not be verified' });
    assert.deepEqual(namedWitnesses(), [], `a wrapped parent was witnessed: ${JSON.stringify(leadArgv)}`);
    assert.match(stderr, /the native Claude job parent could not be verified/);
  }
  const { stderr } = hook({ leadArgv: [B, '-ic', W, B, '/usr/bin/env', 'ANTHROPIC_MODEL=claude-opus-5-5', 'CLAUDE_CODE_EFFORT_LEVEL=xhigh', marker, ...tail] });
  assertPrivateWitness(witness, `${JSON.stringify(record)}\n`,
    `claude under the wrapped Coordinator did not record the checkout witness: ${stderr}`);
});

// new behaviour. Oracle: the bound terminal generation, Git registration, and physical directory identities.
// Recurring cost: one offline worktree startup and bounded installed hook subprocesses.
test('ANTI-REGRESSION: automated Codex Herdr startup witnesses the registered checkout', {
  skip: process.platform !== 'linux' || !SETTINGS.herdr || without('codex'),
}, (t) => {
  const { hook, record, witness, namedWitnesses } = witnessHookFixture(t, 'codex', { automatedStartup: true });
  assertPrivateWitness(witness, JSON.stringify(record) + '\n', 'startup recorded no checkout witness for the worktree it registered');
  rmSync(witness);
  const cwd = record.worktree.path;
  const read = 'git rev-parse HEAD';
  const command = 'cd "' + cwd + '" && ' + read;
  // Codex's Bash callback places the execution directory at the top level.
  hook({ cwd: record.root, toolInput: { command: read } });
  assert.deepEqual(namedWitnesses(), [], 'the launch checkout must not acquire a job witness');

  const nested = hook({ cwd: join(cwd, 'scripts'), toolInput: { command: read } });
  assertAuthenticatedWitnessCallback(nested.processReads, 'the subdirectory callback must reach the authenticated adapter recheck');
  assert.deepEqual(namedWitnesses(), [], 'a job subdirectory must not acquire a witness');

  const malformed = hook({ cwd, toolInput: { command, workdir: null } });
  assertAuthenticatedWitnessCallback(malformed.processReads, 'the malformed workdir callback must reach the authenticated adapter recheck');
  assert.deepEqual(namedWitnesses(), [], 'a present malformed workdir must not fall back to the job root for witnessing');

  hook({ cwd, toolInput: { command }, createdMs: record.terminalCreatedMs + 1 });
  assert.deepEqual(namedWitnesses(), [], 'a different terminal generation must not acquire a witness');

  const accepted = hook({ cwd, toolInput: { command } });
  assertAuthenticatedWitnessCallback(accepted.processReads, 'the startup callback must reach the authenticated adapter recheck');
  assertPrivateWitness(witness, JSON.stringify(record) + '\n',
    'Codex accepted the startup HEAD check but did not record the authenticated checkout witness');
});

const WITNESS_NOT_RECORDED = 'resume-start: checkout witness not recorded: ';
const WITNESS_UNVERIFIED = `${WITNESS_NOT_RECORDED}the checkout or its record could not be verified or written; the worktree HEAD check can record it.`;
const WITNESS_LOCKED = `${WITNESS_NOT_RECORDED}another cleanup holds the lock; the worktree HEAD check can record it.`;
const WITNESS_CONFLICT = `${WITNESS_NOT_RECORDED}an existing witness is unreadable or conflicts; cleanup waits until the original witness is readable and matches.`;
const HOME_STARTUP = { homeLaunch: true, boundRepository: 'R_1', automatedStartup: true, deferStartup: true, failing: true };

const witnessLines = ({ stderr }) => stderr.split('\n').filter((line) => line.startsWith('resume-start: checkout witness'));

// A startup that created and verified its worktree, then failed where the fixture makes it: npm, or under a Home the restore.
function assertStartupFailedAfterWorktree(run, worktree, homeLaunch) {
  assert.equal(run.status, 1, run.stderr);
  assert.match(run.stderr, homeLaunch ? /^resume-start: stopped at worktree restore: child exited \d+$/m
    : /^resume-start: stopped at npm ci: child exited 1: npm error code EUSAGE$/m);
  if (homeLaunch) {
    assert.ok(existsSync(join(worktree, '.gitattributes')), 'the restore reached the checkout');
    assert.ok(!existsSync(join(worktree, 'filtered.txt')), 'the required filter stopped the restore');
  }
  assert.ok(run.stderr.split('\n').includes(`resume-start: retained worktree: ${worktree}`), run.stderr);
}

// Runs the JavaScript `act` before the stand-in hc answers each read of `address` whose number satisfies `when`, and
// returns the count of those reads.
function interceptJobReads(bin, address, when, act) {
  const standIn = join(bin, 'hc-stand-in');
  const reads = join(bin, 'job-reads');
  renameSync(join(bin, 'hc'), standIn);
  writeFileSync(reads, '');
  writeFileSync(join(bin, 'hc'), `#!/usr/bin/env node
const fs = process.getBuiltinModule('node:fs');
const args = process.argv.slice(2);
if (args[0] === 'get' && args[1] === ${JSON.stringify(address)}) {
  fs.appendFileSync(${JSON.stringify(reads)}, '.');
  const read = fs.statSync(${JSON.stringify(reads)}).size;
  if (${when}) { ${act} }
}
process.stdout.write(process.getBuiltinModule('node:child_process').execFileSync(${JSON.stringify(standIn)}, args));
`, { mode: 0o755 });
  return () => statSync(reads).size;
}

// Puts a git first on startup's PATH that passes each call on and, once the last read of startup's own verification of
// `worktree` has answered, runs the JavaScript `act`, the first time only. Returns the calls in order, each its arguments,
// with `{ replaced, nativeReads }` where `act` ran, `nativeReads` the size of the hc call log `hcLog` then.
function interceptVerification(bin, worktree, hcLog, act) {
  const log = join(bin, 'git-calls');
  writeFileSync(log, '');
  writeFileSync(join(bin, 'git'), `#!/usr/bin/env node
const fs = process.getBuiltinModule('node:fs');
const args = process.argv.slice(2);
const PATH = process.env.PATH.split(':').filter((folder) => folder !== ${JSON.stringify(bin)}).join(':');
const { status } = process.getBuiltinModule('node:child_process').spawnSync('git', args, { stdio: 'inherit', env: { ...process.env, PATH } });
const record = (entry) => fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(entry) + '\\n');
record(args);
if (args.join(' ') === ${JSON.stringify(`-C ${worktree} rev-parse --verify HEAD^{commit}`)} && !fs.readFileSync(${JSON.stringify(log)}, 'utf8').includes('"replaced"')) {
  ${act}
  record({ replaced: true, nativeReads: fs.statSync(${JSON.stringify(hcLog)}).size });
}
process.exitCode = status ?? 1;
`, { mode: 0o755 });
  return () => readFileSync(log, 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line));
}

// One real offline startup with the coordinator's launch and one hook. The first exclusive lock attempt is busy,
// so only a registration that waits for the lock can publish the private record before the HEAD check.
test('ANTI-REGRESSION: 674 Claude registration survives transient cleanup contention', {
  skip: process.platform !== 'linux' || !SETTINGS.herdr || without('claude'),
}, async (t) => {
  const options = { automatedStartup: true, deferStartup: true };
  const repository = witnessRepository(t, 'claude', options);
  const { root, dir } = repository;
  const job = jobFixture({ root, spaces: [space('sp1', basename(root), [], null, root)], pages: READY_BOARD() });
  job.coordinatorAddresses = ['t1'];
  job.details.t1 = { ...job.details.t0, address: 't1' };
  assert.equal(await job.start(7, { parent: 't1' }), 0, job.lines.join('\n'));
  assert.equal(job.runs().length, 1);
  const run = job.runs()[0];
  assert.equal(runFlag(run, '--cwd'), root);
  const launch = { repository, run, address: JSON.parse(job.launch.stdout).address };
  const { startup, checkoutRecord, folder, hook, terminal, witness, worktree } = witnessHookFixture(t, 'claude', options, launch);
  const jobTab = terminal.labels['herdr.tab'];
  const started = startup({ jobTab, extraEnv: { FIXTURE_BUSY_LOCK: join(folder, 'cleanup.lock') } });
  assert.equal(started.status, 0, started.stderr);
  assert.ok(started.stdout.split('\n').includes(`job startup ready: ${worktree}`), started.stdout);
  assert.ok(existsSync(join(dir, 'busy')), `startup never reached the contended lock: ${started.stderr}`);
  const bytes = `${JSON.stringify(checkoutRecord())}\n`;
  const entry = assertPrivateWitness(witness, bytes, `registration missed the witness after transient contention: ${started.stderr}`);
  assert.deepEqual(witnessLines(started), []);
  assert.equal(hook({ jobTab }).stderr, '');
  assert.equal(assertPrivateWitness(witness, bytes, 'the HEAD check keeps the witness').ino, entry.ino);
});

// The root job alone gets PreToolUse context, which is neither a permission decision nor an automatic notice.
test('ANTI-REGRESSION: 674 Claude checkout HEAD failures inform only the root job', {
  skip: process.platform !== 'linux' || !SETTINGS.herdr || without('claude'),
}, (t) => {
  const { hook, record, folder, witness, namedWitnesses } = witnessHookFixture(t, 'claude');
  const sentinel = `${JSON.stringify({ ...record, origin: 'private/conflict' })}\n`;
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  writeFileSync(witness, sentinel, { mode: 0o600 });
  const before = lstatSync(witness, { bigint: true });
  const root = hook({ workdir: record.root, actualForeground: record.root });
  const child = hook({ payload: { agent_id: 'child' } });
  hook({ failureCause: 'an existing witness is unreadable or conflicts' });
  assert.deepEqual([root.stderr, child.stderr], ['', '']);
  assert.deepEqual(namedWitnesses(), [basename(witness)]);
  assert.equal(assertPrivateWitness(witness, sentinel, 'the conflicting witness stays').ino, before.ino);

  // During a rebase Git still registers the managed worktree, but without its job branch.
  const home = witnessHookFixture(t, 'claude', { homeLaunch: true, boundRepository: 'R_fixture' });
  home.git('-C', home.worktree, 'switch', '-q', '--detach', 'HEAD');
  const sibling = join(dirname(home.worktree), 'job-8');
  home.git('-C', home.integration, 'worktree', 'add', '-q', '--detach', sibling, 'HEAD');
  assert.equal(home.hook({ toolInput: { command: `git -C ${sibling} rev-parse HEAD` } }).stderr, '');
  assert.equal(home.hook({ payload: { agent_id: 'child' } }).stderr, '');

  const standalone = witnessHookFixture(t, 'claude', { automatedStartup: true, deferStartup: true });
  standalone.git('worktree', 'add', '-q', '--detach', standalone.worktree, 'HEAD');
  for (const fixture of [home, standalone]) {
    fixture.hook({ failureCause: 'the registered job checkout could not be verified' });
    assert.deepEqual(fixture.namedWitnesses(), []);
  }
});

// new behaviour. Oracle: literal native values, the fixture's own Git paths and directory stats, and exact private bytes.
// Recurring cost: three disposable Git fixtures, each with one offline startup and one installed hook start.
test('ANTI-REGRESSION: 514 startup records the checkout witness at registration, before a failed restore or package installation, and the HEAD check accepts it unchanged', {
  skip: process.platform !== 'linux' || !SETTINGS.herdr,
}, async (t) => {
  const standalone = { automatedStartup: true, deferStartup: true, failing: true };
  for (const [name, runtime, options] of /** @type {const} */ ([['Claude standalone, whose npm fails', 'claude', standalone],
    ['Claude Home, whose restore fails', 'claude', HOME_STARTUP], ['Codex Home, whose restore fails', 'codex', HOME_STARTUP]])) {
    if (without(runtime)) continue;
    await t.test(name, (child) => {
      const { startup, startupRecord, checkoutRecord, hook, witness, worktree } = witnessHookFixture(child, runtime, options);
      if (runtime === 'codex') assert.ok(!('foreground' in startupRecord), 'a captured Codex record has no foreground');
      const run = startup();
      assertStartupFailedAfterWorktree(run, worktree, 'homeLaunch' in options);
      const bytes = `${JSON.stringify(checkoutRecord())}\n`;
      const entry = assertPrivateWitness(witness, bytes, `startup recorded no checkout witness before it failed: ${run.stderr}`);
      assert.deepEqual(witnessLines(run), []);
      hook();
      assert.equal(assertPrivateWitness(witness, bytes, 'the HEAD check keeps the witness').ino, entry.ino, 'the HEAD check accepts it unchanged');
    });
  }
});

// new behaviour. Oracle: the plan's fixed causes and next steps. Each row changes one thing from the fixtures of the test
// above, whose startups record a witness. Recurring cost: one disposable Home fixture per runtime, one plain fixture, and
// one offline startup per row.
test('ANTI-REGRESSION: 514 startup records no witness for an unproved job or a replaced checkout and prints only a fixed cause', {
  skip: process.platform !== 'linux' || !SETTINGS.herdr,
}, async (t) => {
  const OTHER_PID = 2147483645;
  const holdLock = async (folder) => {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const lock = await lockLeadFile(join(folder, 'cleanup.lock'));
    assert.ok(lock, 'the fixture holds the cleanup lock');
    return lock;
  };
  for (const runtime of /** @type {const} */ (['claude', 'codex'])) {
    if (without(runtime)) continue;
    await t.test(`${runtime} Home`, async (child) => {
      const fixture = witnessHookFixture(child, runtime, HOME_STARTUP);
      const { startupRecord, launchArgv, processFiles, runMarks, terminal, worktree, witness, folder, namedWitnesses, git, integration,
        binding, threadLock, foreignId, bin, dir } = fixture;
      const root = terminal.cwd;
      const codex = runtime === 'codex';
      const bound = codex ? readFileSync(binding, 'utf8') : undefined;
      const rebind = (fields) => JSON.stringify({ ...JSON.parse(/** @type {string} */ (bound)), ...fields });
      // `prepare` sets up the one fault and returns what startup is given instead of the fixture's own.
      const refused = (name, prepare, { line = WITNESS_UNVERIFIED, cause = '', kept = /** @type {string[]} */ ([]), failedSend = false } = {}) => child.test(name, async () => {
        let fault;
        try {
          fault = await prepare();
          const run = fixture.startup({ ...fault.startup, send: !codex, extraEnv: failedSend ? { FIXTURE_SEND_FAIL: '1' } : {} });
          assertStartupFailedAfterWorktree(run, worktree, true);
          // First, so a missing line is never read as a fault that did not happen.
          fault.check?.(run);
          assert.deepEqual(namedWitnesses(), kept);
          if (codex) {
            assert.deepEqual(witnessLines(run), [line]);
            return;
          }
          assert.ok(cause);
          const expected = [line === WITNESS_UNVERIFIED ? `${WITNESS_NOT_RECORDED}${cause}; the worktree HEAD check can record it.` : line];
          if (failedSend) expected.push('resume-start: checkout witness notice: delivery to the Coordinator could not be confirmed.');
          assert.equal(run.stdout, '');
          assert.deepEqual(run.stderr.trimEnd().split('\n').slice(0, -2), expected, `expected only the registration cause and any delivery failure: ${run.stderr}`);
          assert.deepEqual(run.sends, [['send', 't9y', `Fabraik job fixture #7: checkout witness not recorded: ${cause}.`]],
            'only the local Coordinator gets one fixed notice for the startup card');
        } finally {
          fault?.restore?.();
          if (existsSync(worktree)) git('-C', integration, 'worktree', 'remove', '--force', worktree);
          rmSync(`${worktree}.replaced`, { recursive: true, force: true });
          if (git('-C', integration, 'branch', '--list', 'job/7')) git('-C', integration, 'branch', '-qD', 'job/7');
          rmSync(folder, { recursive: true, force: true });
          if (bound !== undefined) writeFileSync(binding, bound);
          processFiles(terminal.pid);
        }
      });

      await refused('a record whose process is not an ancestor of startup', () => {
        processFiles(OTHER_PID);
        const jobRecord = { ...startupRecord, pid: OTHER_PID,
          ...(!codex && { foreground: { ...startupRecord.foreground, pid: OTHER_PID } }) };
        return { startup: { jobRecord, servedPid: OTHER_PID } };
      }, { cause: 'startup is not a descendant of the job process' });
      if (codex) {
        await refused('a foreground that names another process', () => ({ startup: { jobRecord: { ...startupRecord,
          foreground: { ...terminal.foreground, pid: OTHER_PID } } } }));
        await refused("every read answering with another terminal's address", () => {
          const address = 't15g';
          const other = join(dirname(binding), `bind-${witnessHash(`${root}\0${address}`)}.json`);
          writeFileSync(other, rebind({ terminalAddress: address }), { mode: 0o600 });
          return { startup: { jobRecord: { ...startupRecord, address }, listed: address }, restore: () => rmSync(other) };
        });
        await refused('every read answering with a finished record', () => ({ startup: { jobRecord: { ...startupRecord, state: 'finished' } } }));
      }
      await refused('another session', () => {
        if (!codex) return { startup: { jobRecord: { ...startupRecord, labels: { ...startupRecord.labels, 'fabraik.session': foreignId } } } };
        // The other thread holds its own writer lock, so only its binding differs.
        const lock = join(dirname(threadLock), `${foreignId}.lock`);
        closeSync(openSync(lock, 'wx', 0o600));
        processFiles(terminal.pid, [threadLock, lock]);
        return { startup: { thread: foreignId }, restore: () => rmSync(lock) };
      }, { cause: 'the Claude launch does not match its session and marks' });
      await refused('another card', () => {
        const marks = { ...runMarks, PRE_APPROVED_RUN_CARD: '8' };
        if (codex) writeFileSync(binding, rebind({ card: 8 }));
        const jobRecord = { ...startupRecord, argv: launchArgv(marks), labels: { ...startupRecord.labels, 'fabraik.card': '8' } };
        return { startup: { marks, jobRecord, jobName: 'job 8' } };
      }, { cause: 'the registered job checkout could not be verified' });
      if (codex) {
        await refused('a wrong Codex binding', () => {
          writeFileSync(binding, rebind({ repositoryId: 'R_2' }));
          return {};
        });
        await refused('a matching binding and ancestry with no writer lock held', () => {
          processFiles(terminal.pid, []);
          return {};
        });
      }
      await refused('a wrong placement', () => ({ startup: { jobTab: 'tbmoved' } }),
        { cause: 'the native Claude job and parent placement could not be verified' });
      const replaceCheckout = `const path = ${JSON.stringify(worktree)};
fs.renameSync(path, path + '.replaced');
fs.mkdirSync(path);
fs.copyFileSync(path + '.replaced/.git', path + '/.git');`;
      const assertReplacedAtSameCommit = () => {
        assert.ok(existsSync(`${worktree}.replaced`), 'the checkout was replaced');
        assert.equal(git('-C', worktree, 'rev-parse', 'HEAD'), git('-C', integration, 'rev-parse', 'refs/remotes/origin/main'));
      };
      await refused("a checkout replaced at the same path and commit as startup's last verification read answers", () => {
        const hcLog = join(dir, 'hc-calls.log');
        const earlierReads = statSync(hcLog).size;
        assert.ok(earlierReads > 0, 'the rows above logged their native reads here');
        let calls;
        return {
          startup: { intercept: () => { calls = interceptVerification(bin, worktree, hcLog, replaceCheckout); } },
          restore: () => rmSync(join(bin, 'git'), { force: true }),
          check: () => {
            assertReplacedAtSameCommit();
            const seen = calls();
            const at = seen.findIndex((entry) => !Array.isArray(entry));
            assert.deepEqual(seen.filter((entry) => !Array.isArray(entry)), [{ replaced: true, nativeReads: earlierReads }],
              'the checkout was replaced once, before any native read');
            const before = seen.slice(0, at).map((args) => args.join(' '));
            assert.ok(before.includes(`-C ${worktree} symbolic-ref --quiet HEAD`), "startup's own verification had read the branch");
            assert.equal(before.at(-1), `-C ${worktree} rev-parse --verify HEAD^{commit}`, 'the replacement follows its last read');
          },
        };
      }, { cause: 'the checkout or Git administration directory changed' });
      await refused('a checkout replaced at the same path and commit during the first native read', () => {
        let reads;
        return {
          startup: { intercept: () => { reads = interceptJobReads(bin, terminal.address, 'read === 1', replaceCheckout); } },
          check: () => {
            assert.ok(reads() > 0, 'the checkout was replaced during a job read');
            assertReplacedAtSameCommit();
          },
        };
      }, { cause: 'the checkout or Git administration directory changed' });
      await refused('a native record replaced after the first proof', () => {
        // A later generation of the terminal that would itself prove, a Codex one with its own binding.
        const created = terminal.created_ms + 1;
        const replaced = JSON.stringify({ ...startupRecord, created_ms: created });
        const rebound = codex ? `fs.writeFileSync(${JSON.stringify(binding)}, ${JSON.stringify(rebind({ terminalCreatedMs: created }))});\n` : '';
        const act = `${rebound}process.stdout.write(${JSON.stringify(replaced)});
process.exit(0);`;
        let reads;
        return {
          startup: { intercept: () => { reads = interceptJobReads(bin, terminal.address, 'read > 1', act); } },
          check: () => assert.ok(reads() > 1, 'the job was read again after the first proof'),
        };
      }, { cause: 'the job changed during registration' });
      if (codex) {
        // Each proof lists the spaces once, after its own process check: a proof that finds no writer lock never lists
        // them. So a lock dropped at the second listing is lost after the second proof's check.
        await refused('a writer lock lost after the second proof, before the witness is published', () => {
          const listings = join(dir, 'space-listings');
          const locks = join(dir, 'foreground', 'locks');
          return {
            startup: { intercept: () => {
              const standIn = join(bin, 'herdr-app-stand-in');
              renameSync(join(bin, 'herdr-app'), standIn);
              writeFileSync(listings, '');
              writeFileSync(join(bin, 'herdr-app'), `#!/usr/bin/env node
const fs = process.getBuiltinModule('node:fs');
fs.appendFileSync(${JSON.stringify(listings)}, '.');
if (fs.statSync(${JSON.stringify(listings)}).size === 2) fs.writeFileSync(${JSON.stringify(locks)}, '');
process.stdout.write(process.getBuiltinModule('node:child_process').execFileSync(${JSON.stringify(standIn)}, process.argv.slice(2)));
`, { mode: 0o755 });
            } },
            check: () => {
              assert.equal(statSync(listings).size, 2, 'both proofs passed their process check and listed the spaces');
              assert.equal(readFileSync(locks, 'utf8'), '', 'the writer lock was dropped');
            },
          };
        });
      } else {
        await refused('a held cleanup lock', async () => {
          const lock = await holdLock(folder);
          return { restore: () => lock.release() };
        }, { line: WITNESS_LOCKED, cause: 'another cleanup holds the lock', failedSend: true });
      }
      await refused('a malformed existing record', () => {
        const sentinel = 'marker-514';
        mkdirSync(folder, { recursive: true, mode: 0o700 });
        writeFileSync(witness, sentinel, { mode: 0o600 });
        return { check: (run) => {
          assert.equal(readFileSync(witness, 'utf8'), sentinel);
          assert.ok(!`${run.stdout}${run.stderr}`.includes(sentinel), run.stderr);
        } };
      }, { line: WITNESS_CONFLICT, cause: 'an existing witness is unreadable or conflicts', kept: [basename(witness)] });
    });
  }

  if (!without('codex')) await t.test('a standalone startup whose npm succeeds still succeeds with the lock held', async (child) => {
    const { startup, folder, worktree, namedWitnesses } = witnessHookFixture(child, 'codex', { automatedStartup: true, deferStartup: true });
    const lock = await holdLock(folder);
    let run;
    try {
      run = startup();
    } finally {
      lock.release();
    }
    assert.equal(run.status, 0, run.stderr);
    assert.ok(run.stdout.split('\n').includes(`job startup ready: ${worktree}`), run.stdout);
    assert.deepEqual(witnessLines(run), [WITNESS_LOCKED], run.stderr);
    assert.deepEqual(namedWitnesses(), []);
  });
});

// new behaviour: a witness a Codex job's HEAD check cannot record refuses that one command with a fixed cause, never
// the record's content, while other commands and the launch checkout's HEAD check stay admitted. Oracle: card #607's
// criterion 3 and card #85's words that witness capture is verified "rather than silently logged on failure".
// Recurring cost: one offline worktree startup and five installed hook starts, no network.
test("ANTI-REGRESSION: 607 a Codex job's HEAD check is refused with a fixed cause when its checkout witness cannot be recorded, and nothing else is", {
  skip: process.platform !== 'linux' || !SETTINGS.herdr || without('codex'),
}, (t) => {
  const { hook, record, witness } = witnessHookFixture(t, 'codex', { automatedStartup: true });
  const bytes = JSON.stringify(record) + '\n';
  const sentinel = 'marker-607';
  hook();
  assertPrivateWitness(witness, bytes, 'the HEAD check in the worktree records the witness');
  rmSync(witness);
  // Node's parse error quotes ten characters of this text, so a refusal that printed the error would show it whole.
  writeFileSync(witness, sentinel, { mode: 0o600 });
  const refused = hook({ judge: true });
  // Judged after the admitted calls below, so a failing refusal still shows that each of them passed.
  hook({ toolInput: { command: 'git status --short', workdir: record.worktree.path } });
  hook({ toolInput: { command: 'git rev-parse HEAD' } });
  rmSync(witness);
  hook();
  assertPrivateWitness(witness, bytes, 'the HEAD check records the witness once the bad record is removed');

  assert.equal(refused.status, 2, refused.stderr);
  assert.match(refused.stderr, /^Blocked: .*an existing witness is unreadable or conflicts/);
  assert.ok(!refused.stderr.includes(sentinel), refused.stderr);
  assert.match(refused.stderr, /only this command is refused, and the root update holds unless it can verify this job's witness\.\s*$/);
});

// new behaviour: the worktree's HEAD check is refused, not silently admitted, when the job's binding changes between its two
// checkout proofs, so no witness can be written; other commands and the launch checkout's HEAD check stay admitted under
// the same fault. Oracle: card #607's plan, repair row R1. Recurring cost: one offline worktree startup and four installed
// hook starts, no network.
test("ANTI-REGRESSION: 607 a Codex job's HEAD check is refused when its checkout proof fails before the witness is written", {
  skip: process.platform !== 'linux' || !SETTINGS.herdr || without('codex'),
}, (t) => {
  const { hook, record, witness, binding } = witnessHookFixture(t, 'codex', { automatedStartup: true });
  hook();
  assertPrivateWitness(witness, JSON.stringify(record) + '\n', 'the HEAD check in the worktree records the witness');
  rmSync(witness);
  const bound = readFileSync(binding, 'utf8');
  const rebound = JSON.stringify({ ...JSON.parse(bound), repositoryId: 'R_2' });
  // Each call starts from the job's own binding, which the hook's second read of it finds replaced.
  const faulted = (options) => {
    writeFileSync(binding, bound);
    return hook({ ...options, extraEnv: { FIXTURE_REBOUND: rebound } });
  };
  const refused = faulted({ judge: true });
  const after = { binding: readFileSync(binding, 'utf8'), witnessed: existsSync(witness) };
  // Judged after the admitted calls below, so a failing refusal still shows that each of them passed.
  faulted({ toolInput: { command: 'git status --short', workdir: record.worktree.path } });
  faulted({ toolInput: { command: 'git rev-parse HEAD' } });

  assert.deepEqual(after, { binding: rebound, witnessed: false }, 'the second proof met the replaced binding and no witness was written');
  assert.equal(refused.status, 2, `the HEAD check must be refused: ${refused.stderr}`);
  assert.match(refused.stderr, /^Blocked: .*the checkout or its record could not be verified or written/);
});

// new behaviour: card #89's guard and witness for an enrolled Codex job launched at its Home. Without the live binding
// and roster placement it meets card #460's restricted floor, where a read runs and its commit, push, claim and startup
// are refused; a terminal or launch that cannot be read under its job label or marks refuses the read too. Branch work
// and publishing also need the bound job worktree, wherever a `-C` aims them. Oracle: the plan's
// C3a rows, with literal Home layout paths and commands, card #250's witness layout (root the product clone, launchFolder
// the Home) and card #460's acceptance criteria 2 and 4. Recurring cost: one disposable Home fixture (a Home, its clone
// and two linked job worktrees), one plain fixture for the outside-a-Home row, and forty-one installed hook starts, no
// network.
test("ANTI-REGRESSION: an enrolled Codex job's guarded Bash admits only its Home job worktree and placement and witnesses product root with Home launch folder", {
  skip: process.platform !== 'linux' || !SETTINGS.herdr || without('codex'),
}, async (t) => {
  const { hook, record, witness, namedWitnesses, git, binding, ghCalls, terminal, runMarks } = witnessHookFixture(t, 'codex', { homeLaunch: true, boundRepository: 'R_1' });
  const home = record.launchFolder;
  const clone = join(home, 'projects/fixture');
  const job = join(home, 'worktrees/fixture/job-7');
  const second = join(home, 'worktrees/fixture/job-8');
  assert.deepEqual([record.root, record.worktree.path], [clone, job]);
  git('-C', clone, 'worktree', 'add', '-q', '-b', 'job/8', second);
  const worktrees = () => git('-C', clone, 'worktree', 'list', '--porcelain');
  const commit = 'git commit -qm wip';
  const push = 'git push -u origin job/7';
  const claim = 'node scripts/board-claim.mjs 7 --project fixture --intake intake.md --runtime Codex';
  const startup = 'node scripts/resume-start.mjs --home-job fixture 7 codex';
  const PIN_REFUSED = /^Blocked: this Codex job's workflow version could not be verified: .+\. Retry once Herdr answers, or resume the job through the coordinator\.$/m;
  // The hook's decision on `command` run with `workdir` as its Bash folder: admitted, refused, or its raw outcome.
  const decide = (command, workdir = job, options = {}) => {
    const { status, stderr } = hook({ judge: true, workdir, toolInput: { command, workdir }, ...options });
    if (status === 0) return 'admitted';
    return status === 2 && /^Blocked: /m.test(stderr) ? 'refused' : `exit ${status}: ${stderr}`;
  };

  await t.test('before any bind, the claim and worktree startup are refused with no tracker write or worktree created', () => {
    const bytes = readFileSync(binding);
    rmSync(binding);
    try {
      const [calls, listed] = [ghCalls().length, worktrees()];
      assert.deepEqual({ claim: decide(claim, home), startup: decide(startup, home) }, { claim: 'refused', startup: 'refused' });
      assert.deepEqual(ghCalls().slice(calls), []);
      assert.equal(worktrees(), listed);
    } finally {
      writeFileSync(binding, bytes, { mode: 0o600 });
    }
  });
  await t.test('in its Home job worktree, commit and push are admitted', () => {
    assert.deepEqual({ commit: decide(commit), push: decide(push) }, { commit: 'admitted', push: 'admitted' });
  });
  await t.test('from a second registered worktree, commit and push are refused', () => {
    assert.deepEqual({ commit: decide(commit, second), push: decide(push, second) }, { commit: 'refused', push: 'refused' });
  });
  await t.test('a commit from the job worktree directed by git -C at the second worktree is refused', () => {
    assert.equal(decide(`git -C ${second} commit -qm wip`), 'refused');
  });
  await t.test('in its Home job worktree, a claim or startup naming another card is refused and its own claim admitted', () => {
    const other = 'node scripts/board-claim.mjs 8 --project fixture --intake intake.md --runtime Codex';
    const [calls, listed] = [ghCalls().length, worktrees()];
    assert.deepEqual({
      ownClaim: decide(claim), otherCard: decide(other), otherCardAtHome: decide(other, home),
      startupOtherCard: decide('node scripts/resume-start.mjs --home-job fixture 8 codex', home),
    }, { ownClaim: 'admitted', otherCard: 'refused', otherCardAtHome: 'refused', startupOtherCard: 'refused' });
    assert.deepEqual(ghCalls().slice(calls), []);
    assert.equal(worktrees(), listed);
  });
  // existing behaviour, but for the read, which card #460's restricted floor now admits.
  await t.test('after the roster moves the job to another tab with its labels unchanged, a read is admitted and every commit, push, claim and startup is refused', () => {
    const moved = { jobTab: 'tbmoved' };
    assert.deepEqual({
      commit: decide(commit, job, moved), push: decide(push, job, moved), read: decide('git rev-parse HEAD', job, moved),
      claim: decide(claim, home, moved), startup: decide(startup, home, moved),
    }, { commit: 'refused', push: 'refused', read: 'admitted', claim: 'refused', startup: 'refused' });
    assert.deepEqual(namedWitnesses(), []);
  });
  // new behaviour: a job whose labels remain but whose native launch marks are missing names no verifiable workflow
  // version, so even its read is refused.
  await t.test('with its labels kept and its native launch marks missing, its read, commit, claim and startup are all refused', () => {
    const unmarked = { jobRecord: { ...terminal, argv: terminal.argv.filter((word) => !Object.keys(runMarks).some((key) => word.startsWith(`${key}=`))) } };
    assert.deepEqual({
      read: decide('git rev-parse HEAD', job, unmarked), commit: decide(commit, job, unmarked),
      claim: decide(claim, home, unmarked), startup: decide(startup, home, unmarked),
    }, { read: 'refused', commit: 'refused', claim: 'refused', startup: 'refused' });
  });
  // existing behaviour for the commit and claim; new behaviour for the read, which card #460's restricted floor admits,
  // and for the marker clearing, which keeps its owner-only refusal at the floor.
  await t.test('at a Home, an unreadable terminal identity meets the restricted floor: a read is admitted and its commit, claim and marker clearing are refused', () => {
    const unreadable = { jobRecord: null };
    const [calls, head] = [ghCalls().length, git('-C', job, 'rev-parse', 'HEAD')];
    assert.deepEqual({
      read: decide('git rev-parse HEAD', job, unreadable), commit: decide('git commit -m wip', job, unreadable),
      claim: decide(claim, home, unreadable), marker: decide('gh issue edit 7 --remove-label show-me-first', job, unreadable),
    }, { read: 'admitted', commit: 'refused', claim: 'refused', marker: 'refused' });
    assert.deepEqual(ghCalls().slice(calls), []);
    assert.equal(git('-C', job, 'rev-parse', 'HEAD'), head);
  });
  // new behaviour: the same unreadable terminal under the job's own marks, whose workflow version cannot be verified.
  await t.test("at a Home, an unreadable terminal identity under the job's launch marks refuses the read and the commit", () => {
    const outcome = (command) => {
      const { status, stderr } = hook({ judge: true, toolInput: { command, workdir: job }, jobRecord: null, extraEnv: runMarks });
      return PIN_REFUSED.test(stderr) ? `exit ${status}, version unverified` : `exit ${status}: ${stderr}`;
    };
    assert.deepEqual({ read: outcome('git rev-parse HEAD'), commit: outcome(commit) },
      { read: 'exit 2, version unverified', commit: 'exit 2, version unverified' });
  });
  await t.test('at a Home whose marker lookup fails, an unreadable terminal identity is still refused by the guard, not by a crash', () => {
    // The hook's operating root is the Home folder; a self-linking `.agents` makes resolving the marker path throw ELOOP.
    const [agents, aside] = [join(home, '.agents'), join(home, '.agents-aside')];
    const calls = ghCalls().length;
    renameSync(agents, aside);
    symlinkSync('.agents', agents);
    try {
      assert.equal(decide('git commit -m wip', job, { jobRecord: null }), 'refused');
    } finally {
      rmSync(agents);
      renameSync(aside, agents);
    }
    assert.deepEqual(ghCalls().slice(calls), []);
  });
  await t.test('outside a Home, an unreadable terminal identity still refuses only publication', (row) => {
    const plain = witnessHookFixture(row, 'codex');
    const { status, stderr } = plain.hook({ judge: true, workdir: plain.record.worktree.path,
      toolInput: { command: commit, workdir: plain.record.worktree.path }, jobRecord: null });
    assert.equal(status, 0, stderr);
  });
  await t.test('the job worktree read witnesses the product root with the Home launch folder', () => {
    assert.equal(decide('git rev-parse HEAD'), 'admitted');
    assertPrivateWitness(witness, `${JSON.stringify({ ...record, root: clone, launchFolder: home })}\n`,
      'Codex admitted git rev-parse HEAD in its Home job worktree but recorded no checkout witness');
  });
  await t.test('after a valid bind and before its worktree exists, the claim and worktree startup are admitted', () => {
    git('-C', clone, 'worktree', 'remove', job);
    assert.deepEqual({ claim: decide(claim, home), startup: decide(startup, home) }, { claim: 'admitted', startup: 'admitted' });
  });
  await t.test('after a valid bind and before its worktree exists, a claim or startup naming another card or project is refused', () => {
    const [calls, listed] = [ghCalls().length, worktrees()];
    assert.deepEqual({
      otherCard: decide('node scripts/board-claim.mjs 8 --project fixture --intake intake.md --runtime Codex', home),
      otherProject: decide('node scripts/board-claim.mjs 7 --project other --intake intake.md --runtime Codex', home),
      startupOtherProject: decide('node scripts/resume-start.mjs --home-job other 7 codex', home),
      startupOtherCard: decide('node scripts/resume-start.mjs --home-job fixture 8 codex', home),
    }, { otherCard: 'refused', otherProject: 'refused', startupOtherProject: 'refused', startupOtherCard: 'refused' });
    assert.deepEqual(ghCalls().slice(calls), []);
    assert.equal(worktrees(), listed);
  });
  await t.test('after a valid bind and before its worktree exists, a quoted bound project, a claim check and a startup preflight are admitted, and a claim check that also claims another card or a repository-job startup is refused', () => {
    const [calls, listed] = [ghCalls().length, worktrees()];
    assert.deepEqual({
      quotedClaim: decide('node scripts/board-claim.mjs 7 --project "fixture" --intake intake.md --runtime Codex', home),
      quotedStartup: decide('node scripts/resume-start.mjs --home-job "fixture" 7 codex', home),
      checkOtherCard: decide('node scripts/board-claim.mjs 8 --project fixture --intake intake.md --check', home),
      preflightOtherCard: decide('node scripts/resume-start.mjs --home-job fixture 8 codex --preflight-only', home),
      checkAndClaimOtherCard: decide('node scripts/board-claim.mjs 8 --project fixture --intake intake.md --check --runtime Codex', home),
      repoJobStartup: decide('node scripts/resume-start.mjs --repo-job 7 codex 0123456789abcdef0123456789abcdef01234567', home),
    }, {
      quotedClaim: 'admitted', quotedStartup: 'admitted', checkOtherCard: 'admitted', preflightOtherCard: 'admitted',
      checkAndClaimOtherCard: 'refused', repoJobStartup: 'refused',
    });
    assert.deepEqual(ghCalls().slice(calls), []);
    assert.equal(worktrees(), listed);
  });
});

// new behaviour, both rows. Oracle: card #25's rule that a pinned job's own version judges its calls, and card 929's that a
// job whose labels are lost publishes nothing. The root's rules are a stub that admits every command, so only the
// snapshot's guard can refuse. Recurring cost: one disposable plain fixture and one Home fixture, and one installed hook
// start each, no network.
test("ANTI-REGRESSION: 25 a pinned Codex job that lost its labels is refused its push from its own snapshot's guard", {
  skip: process.platform !== 'linux' || !SETTINGS.herdr || without('codex'),
}, (t) => {
  /** @type {Record<string, { status: number | null, refusal: string }>} */
  const outcomes = {};
  for (const [row, options] of /** @type {const} */ ([
    ['standalone', { pinned: true }], ['Home', { homeLaunch: true, boundRepository: 'R_1' }],
  ])) {
    const { hook, record, terminal } = witnessHookFixture(t, 'codex', options);
    writeFileSync(join(record.launchFolder, 'scripts/lib/unsafe-git.mjs'), `export const blockReason = () => '';
export const CODEX_HERDR_UNAVAILABLE = 'root stub';
export const READ_ONLY_SEAT = 'root stub';
`);
    const labels = Object.fromEntries(Object.entries(terminal.labels).filter(([name]) => !name.startsWith('fabraik.')));
    const { status, stderr } = hook({ judge: true, jobRecord: { ...terminal, labels },
      toolInput: { command: 'git push -u origin job/7', workdir: record.worktree.path } });
    outcomes[row] = { status, refusal: /^Blocked: a Codex Herdr job binding is unavailable/.exec(stderr)?.[0] ?? stderr };
  }
  const refused = { status: 2, refusal: 'Blocked: a Codex Herdr job binding is unavailable' };
  assert.deepEqual(outcomes, { standalone: refused, Home: refused });
});

// new behaviour, both rows. Oracle: card #25's rule that a pinned Codex job whose shared contracts differ from the root's
// publishes nothing and can still take its pull request back to draft. Recurring cost: one disposable plain fixture and
// one Home fixture, and two installed guard starts each, no network.
test('ANTI-REGRESSION: 25 the installed guard refuses gh pr ready for a drifted Codex job', {
  skip: process.platform !== 'linux' || !SETTINGS.herdr || without('codex'),
}, (t) => {
  const contract = 'scripts/lib/process-inspection.mjs';
  /** @type {Record<string, { ready: string, undo: string }>} */
  const outcomes = {};
  for (const [row, options] of /** @type {const} */ ([
    ['standalone', { pinned: true }], ['Home', { homeLaunch: true, boundRepository: 'R_1' }],
  ])) {
    const { hook, record } = witnessHookFixture(t, 'codex', options);
    const path = join(record.launchFolder, contract);
    writeFileSync(path, `${readFileSync(path, 'utf8')}// changed at the root\n`);
    const decide = (command) => {
      const { status, stderr } = hook({ judge: true, toolInput: { command, workdir: record.worktree.path } });
      return status === 2 && stderr.includes(contract) ? `exit 2 naming ${contract}` : `exit ${status}: ${stderr}`;
    };
    outcomes[row] = { ready: decide('gh pr ready 12'), undo: decide('gh pr ready 12 --undo') };
  }
  const expected = { ready: `exit 2 naming ${contract}`, undo: 'exit 0: ' };
  assert.deepEqual(outcomes, { standalone: expected, Home: expected });
});

// A builder child of a Home Codex job: its rollout, its spawn edge in the Codex home's index and its saved handoff, slice_two.
function homeBuilderChild({ codexHome, sessionId, worktree }) {
  const child = '123e4567-e89b-42d3-a456-426614174437';
  const rollout = join(codexHome, 'sessions/2026/11/19', `rollout-2026-11-19T12-00-00-${child}.jsonl`);
  writeFileSync(rollout, '', { mode: 0o600 });
  const index = new DatabaseSync(join(codexHome, 'state_5.sqlite'));
  try {
    index.exec(`CREATE TABLE threads (id TEXT PRIMARY KEY, rollout_path TEXT NOT NULL, agent_path TEXT);
      CREATE TABLE thread_spawn_edges (parent_thread_id TEXT NOT NULL, child_thread_id TEXT PRIMARY KEY);`);
    index.prepare('INSERT INTO thread_spawn_edges VALUES (?, ?)').run(sessionId, child);
  } finally {
    index.close();
  }

  const text = ['Slice: Home child fixture', 'Claim: a builder thread acts on this handoff', 'Construction mode: evidence-required',
    `Working directory: ${worktree}`, 'Focused verification command: node --test scripts/lib/example.test.mjs',
    'Stop condition: the focused test passes'].join('\n') + '\n';
  const handoffs = join(worktree, '.claude/worklog/handoffs');
  mkdirSync(handoffs, { recursive: true });
  writeFileSync(join(handoffs, 'slice_two.md'), text);
  return { child, rollout, text };
}

// new behaviour. Oracle: Codex 0.177.4 runs a fresh child's hooks in its parent's turn folder, the Home, with the root's
// session_id and the child's agent_id, after the spawn edge write it awaits; card #437. A child in a sibling workdir or
// without its spawn edge meets card #460's restricted floor: its read runs and its commit is refused. Recurring cost: one
// disposable Home fixture, three installed handoff hook starts and seven installed guard starts, no network.
test("437 ANTI-REGRESSION: in an installed Home Codex job a dispatched builder's child Bash runs in its job worktree, while its push and its commit in a sibling workdir or without its spawn edge are refused and it records no checkout witness", {
  skip: process.platform !== 'linux' || !SETTINGS.herdr || without('codex'),
}, (t) => {
  const { hook, record, namedWitnesses, git, env, codexHome, runMarks, worktree, sessionId } = witnessHookFixture(t, 'codex', { homeLaunch: true, boundRepository: 'R_1' });
  const home = record.launchFolder;
  for (const path of ['.codex/hooks/check-builder-handoff.mjs', '.agents/templates/builder-handoff.md']) {
    mkdirSync(dirname(join(home, path)), { recursive: true });
    cpSync(join(ROOT, path), join(home, path));
  }
  const { child, rollout, text } = homeBuilderChild({ codexHome, sessionId, worktree });

  // The root's first call writes the Herdr stand-ins the handoff hook reads; a status read records no witness.
  hook({ toolInput: { command: 'git status --short', workdir: worktree } });

  // The installed handoff hook, run as Codex runs a child's hooks: from the Home, in the job's environment.
  const handoffHook = (input) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [join(home, '.codex/hooks/check-builder-handoff.mjs')], {
      cwd: home, encoding: 'utf8', input: JSON.stringify(input), timeout: 15_000, env: { ...env, ...runMarks, HC_TERMINAL_ID: 't14g' },
    });
    return { status, stdout, stderr };
  };
  const handoffs = join(worktree, '.claude/worklog/handoffs');
  assert.deepEqual(handoffHook({ hook_event_name: 'PreToolUse', tool_name: 'spawn_agent', session_id: sessionId, cwd: home,
    tool_input: { agent_type: 'builder', task_name: 'slice_two', message: 'opaque' } }), { status: 0, stdout: '', stderr: '' });
  assert.deepEqual(handoffHook({ hook_event_name: 'SubagentStart', session_id: sessionId, agent_id: child, agent_type: 'builder', cwd: home }),
    { status: 0, stdout: `Your builder handoff, checked against .agents/templates/builder-handoff.md and bound to this builder thread:\n\n${text}`, stderr: '' });
  assert.equal(readFileSync(join(handoffs, sessionId, `${child}.md`), 'utf8'), text);

  const childFields = { agent_id: child, agent_type: 'builder', transcript_path: rollout };
  const read = { command: 'git rev-parse HEAD', workdir: worktree };
  assert.deepEqual(handoffHook({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_use_id: 'tool-child', session_id: sessionId,
    cwd: home, ...childFields, tool_input: read }), { status: 0, stdout: '', stderr: '' });
  hook({ toolInput: read, payload: childFields });
  assert.deepEqual(namedWitnesses(), [], 'a child thread records no checkout witness');

  // The guard's decision on the child's Bash call: refused, or its raw outcome.
  const decide = (toolInput) => {
    const { status, stderr } = hook({ judge: true, workdir: toolInput.workdir, toolInput, payload: childFields });
    return status === 2 && /^Blocked: /m.test(stderr) ? 'refused' : `exit ${status}: ${stderr}`;
  };
  const sibling = join(home, 'worktrees/fixture/job-8');
  git('-C', record.root, 'worktree', 'add', '-q', '-b', 'job/8', sibling);
  assert.equal(decide({ command: 'git push -u origin job/7', workdir: worktree }), 'refused', 'a child thread publishes nothing');
  // new behaviour: card #460's restricted floor runs the read and refuses the commit in a sibling workdir.
  assert.equal(decide({ command: 'git rev-parse HEAD', workdir: sibling }), 'exit 0: ', 'a read in a sibling workdir');
  assert.equal(decide({ command: 'git commit -qm wip', workdir: sibling }), 'refused', 'a commit in a sibling workdir');
  const edges = new DatabaseSync(join(codexHome, 'state_5.sqlite'));
  try {
    edges.exec('DELETE FROM thread_spawn_edges');
  } finally {
    edges.close();
  }
  // new behaviour: card #460's restricted floor runs the read and refuses the commit of a child without its spawn edge.
  assert.equal(decide(read), 'exit 0: ', 'a read from a child without its spawn edge');
  assert.equal(decide({ command: 'git commit -qm wip', workdir: worktree }), 'refused', 'a commit from a child without its spawn edge');
  assert.deepEqual(namedWitnesses(), []);
});

// existing behaviour. Oracle: card #495's criteria, card #444's outcome (a dispatched builder works in its job worktree and
// publishes nothing) and guarantee 1 (guard outcomes); hook file names are literals, so a dropped registration fails.
// Mutations: the handoff check lists only the payload folder's worktrees, a native job's child is not told apart, and the
// guard drops its run-unavailable verdict or its refusal. Recurring cost: one disposable Home fixture and twelve hook starts, no
// network. Remove with the Herdr job route.
test("495 ANTI-REGRESSION: the hooks a Home Codex job registers admit its read and its dispatched builder's read and commit in the job worktree, and refuse its commit in the Home checkout and the builder's push", {
  skip: process.platform !== 'linux' || !SETTINGS.herdr || without('codex'),
}, (t) => {
  const fixture = witnessHookFixture(t, 'codex', { homeLaunch: true, boundRepository: 'R_1' });
  const { registered, record, worktree } = fixture;
  const { child, rollout, text } = homeBuilderChild(fixture);
  const builder = { agent_id: child, agent_type: 'builder', transcript_path: rollout };
  const bash = (command, workdir, fields = {}, reason) => registered({ hook_event_name: 'PreToolUse', tool_name: 'Bash',
    tool_use_id: 'tool-495', tool_input: { command, workdir }, ...fields }, reason);
  const [guard, handoff] = ['block-unsafe-git.mjs', 'check-builder-handoff.mjs'];
  assert.deepEqual({
    read: bash('git rev-parse HEAD', worktree),
    homeCommit: bash('git commit -qm wip', record.launchFolder, {}, "a home's Codex job commits and does other branch work only in the job worktree it is bound to"),
    dispatch: registered({ hook_event_name: 'PreToolUse', tool_name: 'collaborationspawn_agent', tool_input: { agent_type: 'builder', task_name: 'slice_two', message: 'opaque' } }),
    start: registered({ hook_event_name: 'SubagentStart', agent_id: child, agent_type: 'builder' }),
    builderRead: bash('git rev-parse HEAD', worktree, builder),
    builderCommit: bash('git commit -qm wip', worktree, builder),
    builderPush: bash('git push -u origin job/7', worktree, builder, 'a child thread publishes nothing'),
  }, {
    read: { [guard]: 'admitted', [handoff]: 'admitted' },
    homeCommit: { [guard]: 'refused', [handoff]: 'admitted' },
    dispatch: { [handoff]: 'admitted' },
    start: { [handoff]: `exit 0: Your builder handoff, checked against .agents/templates/builder-handoff.md and bound to this builder thread:\n\n${text}` },
    builderRead: { [guard]: 'admitted', [handoff]: 'admitted' },
    builderCommit: { [guard]: 'admitted', [handoff]: 'admitted' },
    builderPush: { [guard]: 'refused', [handoff]: 'admitted' },
  });
});

// existing behaviour. Oracle: card #495's criteria and guarantee 1 (guard outcomes); hook file names are literals, so a
// dropped registration fails. The push row holds only through the inherited run marks: an unmarked session's ordinary push
// passes this guard. Mutations: the guard loses its refusal or its inherited run marks, and the output filter throws.
// Recurring cost: one disposable Home fixture and six hook starts, no network. Remove with the Herdr job route.
test('495 ANTI-REGRESSION: the hooks a Home Claude job registers for Bash admit its job worktree read, and refuse its commit in the Home checkout and its push to another branch', {
  skip: process.platform !== 'linux' || !SETTINGS.herdr || without('claude'),
}, (t) => {
  const { registered, record, worktree } = witnessHookFixture(t, 'claude', { homeLaunch: true, boundRepository: 'R_1' });
  const bash = (command, reason) => registered({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_use_id: 'tool-495', tool_input: { command } }, reason);
  const [guard, filter] = ['block-unsafe-git.mjs', 'filter-test-output.mjs'];
  assert.deepEqual({
    read: bash(`git -C ${worktree} rev-parse HEAD`),
    homeCommit: bash(`git -C ${record.launchFolder} commit -qm wip`, 'git commit in the integration checkout: the root stays on main'),
    otherPush: bash(`git -C ${worktree} push origin job/8`, 'pushes only its own branch job/7 to origin'),
  }, {
    read: { [guard]: 'admitted', [filter]: 'admitted' },
    homeCommit: { [guard]: 'refused', [filter]: 'admitted' },
    otherPush: { [guard]: 'refused', [filter]: 'admitted' },
  });
});

// new behaviour: a read-only seat launch stamped with FABRAIK_SEAT_ROLE meets the restricted floor without its inherited
// terminal or stale run marks being read: its read runs, its push, claim and commit are refused as a read-only seat, and
// its marker clearing keeps its owner-only refusal (AGENTS.md guarantee 1). Oracle: card #460's first acceptance
// criterion's seat-role stamp and its criteria 2 and 4. Recurring cost: one disposable Home fixture and five installed
// guard starts, no network.
test("460 ANTI-REGRESSION: in an installed Home Codex job, a stamped read-only seat carrying the job's inherited terminal ID and stale run marks runs a read, while its push, claim, commit and marker clearing are refused", {
  skip: process.platform !== 'linux' || !SETTINGS.herdr || without('codex'),
}, (t) => {
  const { hook, record, worktree, foreignId, ghCalls } = witnessHookFixture(t, 'codex', { homeLaunch: true, boundRepository: 'R_1' });
  const READ_ONLY_SEAT = 'a read-only seat launch, marked FABRAIK_SEAT_ROLE, publishes, claims, starts and branches nothing (AGENTS.md guarantee 1)';
  const stamped = { FABRAIK_SEAT_ROLE: 'architect', PRE_APPROVED_RUN_SESSION: RUN_START, PRE_APPROVED_RUN_CARD: '7' };
  // The hook's decision on the seat's `command` run with `workdir` as its Bash folder: admitted, refused naming the
  // seat, refused naming the marker's owner, or its raw outcome.
  const decide = (command, workdir = worktree) => classify(hook({ judge: true, workdir, thread: foreignId, toolInput: { command, workdir }, extraEnv: stamped }));
  const classify = ({ status, stderr }) => {
    if (status === 0) return 'admitted';
    if (status === 2 && stderr.startsWith(`Blocked: ${READ_ONLY_SEAT}`)) return 'refused as a read-only seat';
    return status === 2 && stderr.startsWith('Blocked: a Herdr job never clears the show-me-first marker: the owner removes it') ? 'refused for the owner' : `exit ${status}: ${stderr}`;
  };
  assert.deepEqual({
    read: decide('git rev-parse HEAD'), push: decide('git push -u origin job/7'),
    claim: decide('node scripts/board-claim.mjs 7 --project fixture --intake intake.md --runtime Codex', record.launchFolder),
    commit: decide('git commit -qm wip'), marker: decide('gh issue edit 7 --remove-label show-me-first'),
    missing: classify(hook({ judge: true, workdir: worktree, thread: foreignId, toolInput: { workdir: worktree }, extraEnv: stamped })),
  }, {
    read: 'admitted', push: 'refused as a read-only seat', claim: 'refused as a read-only seat', commit: 'refused as a read-only seat',
    marker: 'refused for the owner', missing: 'refused as a read-only seat',
  });
  assert.deepEqual(ghCalls(), []);
});

// Oracle: a native host bind requires the launched Codex process and its held thread writer lock.
// This fixture's plausible native inventory deliberately names a process that does not exist.
test('929 refuses unverifiable Codex Herdr bind callbacks', { skip: without('codex') || withoutStandInGh }, (t) => {
  const { dir, git, hookRaw } = guardFixture(t, 'codex', 'main');
  const root = join(dir, 'repo');
  git('remote', 'add', 'origin', 'https://github.com/o/fixture.git');
  const gh = standInGh(dir);
  const codexHome = join(dir, 'codex');
  const program = join(gh.bin, 'codex');
  writeFileSync(program, '');
  const jobArgv = ['/usr/bin/env', `PRE_APPROVED_RUN_SESSION=${RUN_START}`, 'PRE_APPROVED_RUN_CARD=7', 'FABRAIK_COORDINATED_JOB=1',
    `CODEX_HOME=${codexHome}`, program, '--no-daemon', '--enable', 'default_mode_request_user_input', '--', 'scratch job'];
  const parentArgv = ['codex', '--no-daemon'];
  const terminal = {
    address: 't14g', state: 'live', cwd: root, created_ms: Math.floor(statSync(program).ctimeMs), parent: 't9y',
    argv: jobArgv, pid: 2147483647, status: { app: 'codex', state: 'working' },
    labels: {
      'fabraik.role': 'job', 'fabraik.runtime': 'codex', 'fabraik.card': '7', 'fabraik.runstart': RUN_START,
      'fabraik.space': 'sp1', 'herdr.space': 'sp1', 'herdr.tab': 'tbjob7',
    },
    foreground: { name: 'codex', argv: jobArgv, pid: 2147483647, cwd: root },
  };
  const parent = {
    address: 't9y', state: 'live', cwd: root, created_ms: 1795090100000, argv: parentArgv, pid: 1200,
    status: { app: 'codex', state: 'working' }, labels: { 'herdr.space': 'sp1', 'herdr.tab': 'tbc' },
    foreground: { name: 'codex', argv: parentArgv, pid: 1200, cwd: root },
  };
  const hcCalls = standInHerdrRead(dir, gh.bin, 'hc', [
    [['get', 't14g', '--json'], terminal], [['get', 't9y', '--json'], parent],
  ]);
  const appCalls = standInHerdrRead(dir, gh.bin, 'herdr-app', [[['ls'], { spaces: [{
    id: 'sp1', name: 'repo', folder: root, machine: null, active: true, tabs: [
      { id: 'tbc', name: 'Coordinator', terminals: [{ terminal: 't9y' }] },
      { id: 'tbjob7', name: 'job 7', terminals: [{ terminal: 't14g' }] },
    ],
  }] }]]);

  const state = join(dir, 'state');
  const sessions = join(codexHome, 'sessions', '2026', '11', '19');
  const sessionId = '123e4567-e89b-42d3-a456-426614174000';
  const foreignId = '123e4567-e89b-42d3-a456-426614174001';
  const rollout = (id) => join(sessions, `rollout-2026-11-19T12-00-00-${id}.jsonl`);
  const otherCwd = join(root, 'elsewhere');
  mkdirSync(state, { mode: 0o700 });
  mkdirSync(sessions, { recursive: true });
  mkdirSync(otherCwd);
  writeFileSync(rollout(sessionId), '');
  writeFileSync(rollout(foreignId), '');

  const command = 'node scripts/coordinator.mjs bind-job';
  const payload = {
    hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_use_id: 'tool-929', session_id: sessionId,
    cwd: root, transcript_path: rollout(sessionId), tool_input: { command, workdir: root },
  };
  const run = (request) => {
    const result = hookRaw(JSON.stringify(request), {
      PATH: `${gh.bin}${delimiter}${process.env.PATH}`, XDG_STATE_HOME: state, CODEX_HOME: codexHome,
      HC_TERMINAL_ID: 't14g', HC_SESSION: 'fixture-only', CODEX_THREAD_ID: undefined, FABRAIK_COORDINATED_JOB: undefined,
    });
    assert.deepEqual(readdirSync(state), [], 'an unverified callback cannot create private binding state');
    assert.deepEqual(gh.calls(), [], 'the guard cannot use GitHub before verifying the launched Codex process and its thread writer lock');
    hcCalls();
    appCalls();
    return result;
  };
  const rejected = run(payload);
  assertNativeRefusal(rejected, process.platform === 'darwin'
    ? /native Codex terminal identity is required/i
    : /the live Codex job process and its root thread writer lock could not be verified/i);
  assert.ok(hcCalls().some((args) => args.join(' ') === 'get t14g --json'), 'the guard must inspect the addressed native terminal');

  for (const replacement of [
    { tool_name: 'Edit' }, { hook_event_name: 'PostToolUse' }, { tool_use_id: '' }, { session_id: foreignId },
    { agent_id: foreignId }, { agent_type: 'builder' }, { transcript_path: rollout(foreignId) },
    { tool_input: { command, workdir: otherCwd } },
  ]) assertNativeRefusal(run({ ...payload, ...replacement }), /binding|bind-job/i);

  const harmless = run({ ...payload, tool_input: { command: 'git status', workdir: root } });
  assert.equal(harmless.status, 0, harmless.stderr);
  for (const wrapped of [`env ${command}`, `${command} --extra`, `${command} && echo done`]) {
    const result = run({ ...payload, tool_input: { command: wrapped, workdir: root } });
    assert.ok(result.status === 0 || result.status === 2, result.stderr);
  }
});

// Herdr's default core exports the terminal address without the isolated core's session variable.
test('929 preserves ordinary Codex on the default Herdr core', { skip: without('codex') || withoutStandInGh }, (t) => {
  const { dir, git, hook } = guardFixture(t, 'codex', 'job/7');
  const root = join(dir, 'repo');
  const gh = standInGh(dir);
  const readTerminal = ['get', 't10', '--json'];
  const hcCalls = standInHerdrRead(dir, gh.bin, 'hc', [[readTerminal, {
    address: 't10', state: 'live', cwd: root, labels: {},
    foreground: { name: 'codex', argv: ['codex', '--no-daemon'], cwd: root },
  }]]);
  // The ordinary merge's settings hold, read through its own gh ahead of the stand-in: pull request 12 of origin's
  // o/fixture is at HEAD, whose settings file is fetched main's.
  git('-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'root');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('remote', 'add', 'origin', FIXTURE_ORIGIN);
  const merge = `gh pr merge --auto --squash --delete-branch --match-head-commit ${git('rev-parse', 'HEAD')} 12`;
  const settingsBin = join(dir, 'settings-bin');
  mkdirSync(settingsBin);
  standInHerdrRead(settingsBin, settingsBin, 'gh', settingsReads(git('rev-parse', 'HEAD')));
  const env = { PATH: `${settingsBin}${delimiter}${gh.bin}${delimiter}${process.env.PATH}`, HC_SESSION: undefined, FABRAIK_COORDINATED_JOB: undefined };
  const outside = hook(merge, { ...env, HC_TERMINAL_ID: undefined });
  assert.equal(outside.status, 0, outside.stderr);
  assert.deepEqual(hcCalls(), [], 'an ordinary Codex session outside Herdr needs no native lookup');
  const ordinary = hook(merge, { ...env, HC_TERMINAL_ID: 't10' });
  assert.equal(ordinary.status, 0, ordinary.stderr);
  assert.deepEqual(gh.calls(), []);
  // On Linux the hook's dispatcher reads the terminal before the guard does.
  assert.deepEqual(hcCalls(), process.platform === 'linux' ? [readTerminal, readTerminal] : [readTerminal], 'the guard must classify the actual default-core terminal');
});

// Oracle: card 770 retires the product manager run, so its mark names no session and restricts none.
test('ANTI-REGRESSION: the Codex guard passes git push unmarked or under the retired product manager mark', { skip: without('codex') }, (t) => {
  const { dir, hookRaw } = guardFixture(t, 'codex', 'main');
  const input = JSON.stringify({ cwd: join(dir, 'repo'), tool_input: { command: 'git push origin job/1' } });

  for (const mark of [undefined, '1']) {
    const ordinary = hookRaw(input, { PRODUCT_MANAGER_RUN_SESSION: mark });
    assert.equal(ordinary.status, 0, ordinary.stderr);
    assert.equal(ordinary.stderr, '');
  }
});

test('ANTI-REGRESSION: the Codex guard refuses a call whose hook payload is unreadable under the pre-approved mark', { skip: without('codex') }, (t) => {
  const { hookRaw } = guardFixture(t, 'codex', 'main');

  const unreadable = hookRaw('this is not json', { PRE_APPROVED_RUN_SESSION: RUN_START });
  assert.equal(unreadable.status, 2, unreadable.stderr);
  assert.ok(unreadable.stderr.includes('a pre-approved run session'), unreadable.stderr);
});

test('ANTI-REGRESSION: both guards refuse an unparseable payload or one holding no string command under the pre-approved mark, and pass it unmarked (Claude)', { skip: without('claude') }, (t) => {
  const { dir, hookRaw } = guardFixture(t, 'claude', 'job/7');
  const noCommand = JSON.stringify({ cwd: join(dir, 'repo'), tool_input: {} });

  const unparseable = hookRaw('this is not json', { PRE_APPROVED_RUN_SESSION: RUN_START });
  assert.equal(unparseable.status, 2, unparseable.stderr);
  assert.ok(unparseable.stderr.includes('a pre-approved run session is refused a call whose hook payload is unparseable'), unparseable.stderr);
  const unparseableUnmarked = hookRaw('this is not json', {});
  assert.equal(unparseableUnmarked.status, 0, unparseableUnmarked.stderr);
  assert.match(unparseableUnmarked.stderr, /unparseable hook payload; rules NOT applied/);

  const refused = hookRaw(noCommand, { PRE_APPROVED_RUN_SESSION: RUN_START });
  assert.equal(refused.status, 2, refused.stderr);
  assert.ok(refused.stderr.includes('a pre-approved run session is refused a call whose hook payload holds no string command'), refused.stderr);
  const unmarked = hookRaw(noCommand, {});
  assert.equal(unmarked.status, 0, unmarked.stderr);
  assert.match(unmarked.stderr, /no string command in hook payload; rules NOT applied/);
});

test('ANTI-REGRESSION: both guards refuse an unparseable payload or one holding no string command under the pre-approved mark, and pass it unmarked (Codex)', { skip: without('codex') }, (t) => {
  const { dir, hookRaw } = guardFixture(t, 'codex', 'job/7');
  const noCommand = JSON.stringify({ cwd: join(dir, 'repo'), tool_input: {} });

  const refused = hookRaw(noCommand, { PRE_APPROVED_RUN_SESSION: RUN_START });
  assert.equal(refused.status, 2, refused.stderr);
  assert.ok(refused.stderr.includes('a pre-approved run session is refused a call whose hook payload holds no string command'), refused.stderr);
  const unmarked = hookRaw(noCommand, {});
  assert.equal(unmarked.status, 0, unmarked.stderr);
  assert.equal(unmarked.stderr, '');
});

// Builds a coordinated Claude job whose fetched main commits the given settings text, and returns its committed head
// and pinned workflow root.
function coordinatedJobFixture(t, settingsText) {
  const { dir, git, hook } = guardFixture(t, 'claude', 'job/7');
  git('remote', 'add', 'origin', 'https://github.com/o/fixture.git');
  mkdirSync(join(dir, 'repo/.agents'));
  const settings = join(dir, 'repo/.agents/factory-settings.json');
  writeFileSync(settings, settingsText);
  // The coordinated job's verified workflow version: the commit holds the shared contracts its drift check compares.
  cpSync(join(ROOT, '.claude/settings.json'), join(dir, 'repo/.claude/settings.json'));
  writeFileSync(join(dir, 'repo/scripts/lib/delivery-lane-contract.test.mjs'), '// The fixture delivery-lane contract.\n');
  const commit = (message) => git('-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', message);
  git('add', '.agents/factory-settings.json', '.claude/settings.json', 'scripts/lib/workflow-pin.mjs', 'scripts/lib/delivery-lane-contract.test.mjs');
  commit('fetched settings');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  const head = git('rev-parse', 'HEAD');
  const log = t.mock.method(console, 'log', () => {});
  repairWorkflowSnapshot({ cwd: join(dir, 'repo'), commit: head });
  log.mock.restore();
  const pinned = { FABRAIK_WORKFLOW_ROOT: join(workflowStore(join(dir, 'repo')), head) };
  return { dir, git, hook, settings, commit, head, pinned };
}

// One run-log receipt line, as `scripts/run-log.mjs` wrote it: the proof of tests a clear write-up carries.
const RECEIPT = '- 2026-12-03T10:12:17.181Z | lint | `["npm","run","lint"]` | exit 0 | completed=2026-12-03T10:12:29.362Z | elapsedMs=12180.421109 | rerunReason=`null` | temp=cleared-1 | tests=unread | scope=root | head=b52a05635c722577f3b88e4786182737b665827f tree=dirty diff=6e4fc0cda26a1197';
// A coordinated Claude job whose fetched main commits the given settings text, its card carrying show-me-first, and the
// pinned merge of its clear, reviewed head under the given marks.
function markedMerge(t, settingsText) {
  const { dir, hook, head, pinned } = coordinatedJobFixture(t, settingsText);
  const writeUp = [
    '## Not done', '', 'Nothing', '',
    '## Merge Danger', '', 'Undo: easy, a later commit reverts it.', 'Reach: narrow, one file.', '',
    '## Evidence', '', 'no visual change', '', 'Passed: focused tests and lint.', RECEIPT, 'Failed: none', 'Untested: none',
    `Reviewed commit: ${head}`, '',
    '## Review', '', 'Review: tier=sign-off rounds=1 raised=0 fixed=0 dismissed=0 deferred=0', '',
  ].join('\n');
  const folder = join(dir, 'repo/.claude/worklog', `job_7-review-${head}`);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'body.md'), writeUp);
  const gh = standInGh(dir, { pull: { head, base: head, body: writeUp }, labels: ['show-me-first'] });
  return (marks) => hook(`gh pr merge --squash --delete-branch --match-head-commit ${head} 12`, {
    PATH: `${gh.bin}${delimiter}${process.env.PATH}`, PRE_APPROVED_RUN_SESSION: RUN_START, ...pinned, ...marks,
  });
}
const SHOW_ME_FIRST_HOLD = 'a pre-approved run session merges nothing while a wait reason holds for HEAD: show-me-first';

// The expected outcomes come from card #967's rule that a Herdr job reads no note, receipt, menu answer or comment as
// approval: only its card's show-me-first marker holds it, and the guard learns the job is coordinated from
// FABRAIK_COORDINATED_JOB=1 in its environment. Card #1201 keeps that hold for every run session through the card's
// show-me-first marker, so the same merge without the mark is held too.
// Recurring cost: one disposable Git fixture and two hook starts, no network.
test('ANTI-REGRESSION: a run session, coordinated or not, merges nothing while its card carries show-me-first', { skip: without('claude') || withoutStandInGh }, (t) => {
  const merge = markedMerge(t, '{"version":1,"waitForOwner":"when-needed","herdr":true}');

  const coordinated = merge({ FABRAIK_COORDINATED_JOB: '1' });
  assert.equal(coordinated.status, 2, coordinated.stderr);
  assert.ok(coordinated.stderr.includes(SHOW_ME_FIRST_HOLD), coordinated.stderr);
  const uncoordinated = merge({ FABRAIK_COORDINATED_JOB: undefined });
  assert.equal(uncoordinated.status, 2, uncoordinated.stderr);
  assert.ok(uncoordinated.stderr.includes(SHOW_ME_FIRST_HOLD), uncoordinated.stderr);
});

// new behaviour: card #1201 cuts the fetched settings read, so a coordinated job is a Herdr job by its mark alone and its
// show-me-first card holds its merge whatever fetched main's settings say.
// Recurring cost: one disposable Git fixture and one hook start with a stand-in gh, no network.
test("1057 a coordinated job is held by show-me-first whatever fetched main's settings say", { skip: without('claude') || withoutStandInGh }, (t) => {
  const merge = markedMerge(t, '{"version":1,"waitForOwner":"always"}');

  const coordinated = merge({ FABRAIK_COORDINATED_JOB: '1' });
  assert.equal(coordinated.status, 2, coordinated.stderr);
  assert.ok(coordinated.stderr.includes(SHOW_ME_FIRST_HOLD), coordinated.stderr);
});

test('ANTI-REGRESSION: the real Claude hook admits a marked delivery push for its own card at when-needed',{ skip: without('claude') || withoutStandInGh }, (t) => {
  assertAdmitsMarkedDeliveryPush(t, 'claude');
});

test('ANTI-REGRESSION: the real Codex hook admits a marked delivery push for its own card at when-needed',{ skip: without('codex') || withoutStandInGh }, (t) => {
  assertAdmitsMarkedDeliveryPush(t, 'codex');
});

// new behaviour: card #88's criteria: a Home job bound by PRE_APPROVED_RUN_REPO to its enrolled repository's id publishes
// only where its origin carries that id, from its registered job checkout, and its own push is unchanged.
// Recurring cost: one disposable Git fixture (a main checkout, a linked worktree and a clone) and three hook starts with a stand-in gh, no network.
test('the real Claude hook refuses a marked delivery push outside its bound repository and registered checkout', { skip: without('claude') || withoutStandInGh || (!existsSync(join(ROOT, 'scripts', 'lib', 'herdr-checkout.mjs')) && 'the Herdr checkout module is absent') }, (t) => {
  const { dir, git, gh, push } = markedDeliveryFixture(t, 'claude');
  const BOUND = 'a pre-approved run session publishes only in its bound origin repository';
  const REGISTERED = 'a pre-approved run session publishes only from its registered job checkout';
  const bound = { PRE_APPROVED_RUN_CARD: '7', PRE_APPROVED_RUN_REPO: gh.id };
  // Each start's exit code, and which of the two refusals its stderr names, or the stderr whole where it names neither.
  const outcome = (run) => ({ status: run.status, stderr: [BOUND, REGISTERED].find((text) => run.stderr.includes(text)) ?? run.stderr });
  // A clone of the same origin on the same job branch, which is not the registered linked worktree.
  const clone = join(dir, 'clone');
  mkdirSync(clone);
  git('-C', clone, 'init', '-q', '-b', 'job/7');
  git('-C', clone, 'remote', 'add', 'origin', 'https://github.com/o/fixture.git');
  git('-C', clone, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'clone');

  assert.deepEqual({
    own: outcome(push(bound)),
    other: outcome(push({ ...bound, PRE_APPROVED_RUN_REPO: 'R_other' })),
    unregistered: outcome(push(bound, { from: clone })),
  }, {
    own: { status: 0, stderr: '' },
    other: { status: 2, stderr: BOUND },
    unregistered: { status: 2, stderr: REGISTERED },
  });
});

// new behaviour: card #250's guard criteria: a job the Home launches from its root, bound by PRE_APPROVED_RUN_REPO,
// publishes through the one coordinated entry recording that repositoryId with its clone at projects/<name>, so the
// documented `git -C <worktree> push` and the Home draft form pass, the draft too beside another enrolled project's
// worktree on the same card's branch, and a slug match without the ID, a legacy entry, or a draft naming another
// repository or another card's branch is refused.
// Recurring cost: one disposable Git fixture (a home, two clones each with a linked job worktree) and nine hook starts
// with a stand-in gh, no network.
test("ANTI-REGRESSION: the real Claude hook binds a Home job's push and draft to the enrolled clone whose repositoryId matches", { skip: without('claude') || withoutStandInGh || (!existsSync(join(ROOT, 'scripts', 'lib', 'herdr-checkout.mjs')) && 'the Herdr checkout module is absent') }, (t) => {
  const { dir, git, hookRaw } = guardFixture(t, 'claude', 'main');
  const home = join(dir, 'repo');
  const commit = (path, message) => git('-C', path, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', message);
  // The Home's fetched main names Claude Code; the product's keeps its own settings.
  mkdirSync(join(home, '.agents'));
  writeFileSync(join(home, '.agents/factory-settings.json'), '{"version":1,"runtimes":["claude"],"waitForOwner":"when-needed"}');
  git('add', '.agents/factory-settings.json');
  commit(home, 'home settings');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  symlinkSync(join(ROOT, 'scripts/lib/herdr-checkout.mjs'), join(home, 'scripts/lib/herdr-checkout.mjs'));
  const clone = join(home, 'projects/fixture');
  mkdirSync(join(clone, '.agents'), { recursive: true });
  git('-C', clone, 'init', '-q', '-b', 'main');
  git('-C', clone, 'remote', 'add', 'origin', 'https://github.com/o/fixture.git');
  writeFileSync(join(clone, '.agents/factory-settings.json'), '{"version":1,"waitForOwner":"when-needed"}');
  git('-C', clone, 'add', '.agents/factory-settings.json');
  commit(clone, 'product settings');
  git('-C', clone, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const worktree = join(home, 'worktrees/fixture/job-7');
  git('-C', clone, 'worktree', 'add', '-q', '-b', 'job/7', worktree);
  // A second enrolled project with its own ID and a registered worktree on the same card's branch.
  const widgets = join(home, 'projects/widgets');
  mkdirSync(widgets);
  git('-C', widgets, 'init', '-q', '-b', 'main');
  git('-C', widgets, 'remote', 'add', 'origin', 'https://github.com/o/widgets.git');
  git('-C', widgets, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'widgets');
  git('-C', widgets, 'worktree', 'add', '-q', '-b', 'job/7', join(home, 'worktrees/widgets/job-7'));
  const widgetsEntry = { name: 'widgets', path: widgets, repository: 'o/widgets', repositoryId: 'R_widgets',
    board: { tracker: 'github', owner: 'o', project: 2 }, coordinated: true };
  const gh = standInGh(dir);
  // The Home's coordinated entries: the fixture's, its clone and slug always the same, with `recorded` its repository ID
  // field, then `others`.
  const list = (recorded, others = []) => writeFileSync(join(home, '.agents/home-projects.json'), JSON.stringify({ projects: [{
    name: 'fixture', path: clone, repository: 'o/fixture', board: { tracker: 'github', owner: 'o', project: 1 }, coordinated: true, ...recorded,
  }, ...others] }));
  const REFUSED = 'Blocked: a pre-approved run session ';
  // Each start from the Home root, bound to card 7 and the origin's ID: its exit code, and its stderr, or only the
  // refusal's opening words where it is a run session refusal.
  const start = (command) => {
    const run = hookRaw(JSON.stringify(GUARDS.claude.payload(home, command)), {
      PATH: `${gh.bin}${delimiter}${process.env.PATH}`, PRE_APPROVED_RUN_SESSION: RUN_START, PRE_APPROVED_RUN_CARD: '7', PRE_APPROVED_RUN_REPO: gh.id,
    });
    return { status: run.status, stderr: run.status === 2 && run.stderr.startsWith(REFUSED) ? REFUSED : run.stderr };
  };
  const push = `git -C ${worktree} push -u origin job/7`;
  const draft = (repository, branch) => `gh pr create --repo github.com/${repository} --head ${branch} --base main --draft --title "Card 7" --body-file body.md`;
  const outcomes = (recorded) => {
    list(recorded);
    return { push: start(push), draft: start(draft('o/fixture', 'job/7')) };
  };
  const passed = { status: 0, stderr: '' };
  const refused = { status: 2, stderr: REFUSED };

  assert.deepEqual({
    bound: outcomes({ repositoryId: gh.id }),
    otherRepository: start(draft('o/other', 'job/7')),
    otherCard: start(draft('o/fixture', 'job/8')),
    otherId: outcomes({ repositoryId: 'R_other' }),
    legacy: outcomes({}),
    // The draft names the bound project, so the other project's job/7 worktree does not count against it.
    twoProjects: (list({ repositoryId: gh.id }, [widgetsEntry]), start(draft('o/fixture', 'job/7'))),
  }, {
    bound: { push: passed, draft: passed },
    otherRepository: refused,
    otherCard: refused,
    otherId: { push: refused, draft: refused },
    legacy: { push: refused, draft: refused },
    twoProjects: passed,
  });
});

// The independent oracle is card #1285's agreed design: from a home, a --repo merge pinned to a home job worktree's HEAD
// passes where that worktree is a linked worktree, on a job/<n> branch, of the clone at projects/<project> with a
// github.com origin, and nothing else under the layouts counts. The home is the fixture's repository; the valid job
// worktree sits in the runtime's own layout, worktrees/proj/job-7 for Claude and projects/proj/.claude/worktrees/job-7
// for Codex, and each hostile candidate under worktrees/hostile or projects/hostile/.claude/worktrees would admit a
// ready in acme-org/hostile but for one check.
// Recurring cost: disposable Git fixtures and three hook starts, no network.
function assertHomeMergeBinding(t, runtime) {
  const { dir, git, hookRaw } = guardFixture(t, runtime, 'main');
  const home = join(dir, 'repo');
  const commit = (path) => git('-C', path, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false',
    'commit', '-q', '--allow-empty', '-m', path);
  const clone = (path, origin) => {
    mkdirSync(path, { recursive: true });
    git('-C', path, 'init', '-q', '-b', 'main');
    git('-C', path, 'remote', 'add', 'origin', origin);
    commit(path);
    return path;
  };
  const linked = (repository, branch, path) => git('-C', repository, 'worktree', 'add', '-q', '-b', branch, path);
  const proj = clone(join(home, 'projects/proj'), 'https://github.com/acme-org/proj.git');
  const hostile = clone(join(home, 'projects/hostile'), 'https://github.com/acme-org/hostile.git');
  const gitlab = clone(join(home, 'projects/gitlab'), 'https://gitlab.com/acme-org/hostile.git');
  const outside = clone(join(dir, 'outside'), 'https://github.com/acme-org/hostile.git');
  const job7 = join(home, runtime === 'codex' ? 'projects/proj/.claude/worktrees/job-7' : 'worktrees/proj/job-7');
  linked(proj, 'job/7', job7);
  const candidates = join(home, 'worktrees/hostile');
  // A plain folder inside a linked worktree of hostile on job/9: git reads it as the enclosing worktree.
  linked(hostile, 'job/9', candidates);
  mkdirSync(join(candidates, 'plain'));
  clone(join(candidates, 'job-5'), 'https://github.com/acme-org/hostile.git');
  git('-C', join(candidates, 'job-5'), 'switch', '-q', '-c', 'job/5');
  linked(outside, 'job/6', join(candidates, 'job-6'));
  linked(hostile, 'feature', join(candidates, 'job-8'));
  const elsewhere = join(dir, 'elsewhere-11');
  linked(hostile, 'job/11', elsewhere);
  symlinkSync(elsewhere, join(candidates, 'job-10'), 'junction');
  linked(gitlab, 'job/12', join(home, 'worktrees/gitlab/job-12'));
  linked(hostile, 'feature-13', join(hostile, '.claude/worktrees/job-13'));

  const head = git('-C', job7, 'rev-parse', 'HEAD');
  // The merge's settings hold: pull request 12 is at job 7's HEAD, whose settings file is fetched main's.
  git('-C', proj, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  standInHerdrRead(dir, bin, 'gh', settingsReads(head, 'https://github.com/acme-org/proj.git', { id: 'R_proj', nameWithOwner: 'acme-org/proj' }));
  // Each start's exit code, and whether its stderr names `text`, or the stderr whole where it does not.
  const start = (command, text = '') => {
    const run = hookRaw(JSON.stringify(GUARDS[runtime].payload(proj, command)), { PATH: `${bin}${delimiter}${process.env.PATH}` });
    return { status: run.status, stderr: text !== '' && run.stderr.includes(text) ? text : run.stderr };
  };
  assert.deepEqual({
    pinned: start(`gh pr merge --squash --delete-branch --match-head-commit ${head} --repo github.com/acme-org/proj 12`).status,
    unpinned: start('gh pr merge --squash --delete-branch --repo github.com/acme-org/proj 12', 'match-head-commit'),
    hostile: start('gh pr ready --repo github.com/acme-org/hostile 12', 'home job worktree'),
  }, {
    pinned: 0,
    unpinned: { status: 2, stderr: 'match-head-commit' },
    hostile: { status: 2, stderr: 'home job worktree' },
  });
}

test('ANTI-REGRESSION: the real Claude hook admits a pinned home merge only for a linked job worktree of a home clone', { skip: without('claude') || withoutStandInGh }, (t) => {
  assertHomeMergeBinding(t, 'claude');
});

test('ANTI-REGRESSION: the real Codex hook admits a pinned home merge only for a linked job worktree of a home clone', { skip: without('codex') || withoutStandInGh }, (t) => {
  assertHomeMergeBinding(t, 'codex');
});

// The coordinator's continue session carries the card its phase names beside the run start, and publishes only that card.
function assertRefusesOtherCardOfContinueSession(t, runtime) {
  const { gh, push } = markedDeliveryFixture(t, runtime);

  const other = push({ PRE_APPROVED_RUN_CARD: '8' });
  assert.equal(other.status, 2, other.stderr);
  assert.ok(other.stderr.includes('publishes only its bound card'), other.stderr);
  assert.deepEqual(gh.calls(), [], 'the refusal comes before any gh call');

  const own = push({ PRE_APPROVED_RUN_CARD: '7' });
  assert.equal(own.status, 0, own.stderr);
}

// Recurring cost: one disposable Git fixture and two hook starts with a stand-in gh, no network.
test('ANTI-REGRESSION: the real Claude hook refuses a delivery push for a card other than the bound card of a continue session', { skip: without('claude') || withoutStandInGh }, (t) => {
  assertRefusesOtherCardOfContinueSession(t, 'claude');
});

// Recurring cost: one disposable Git fixture and two hook starts with a stand-in gh, no network.
test('ANTI-REGRESSION: the real Codex hook refuses a delivery push for a card other than the bound card of a continue session', { skip: without('codex') || withoutStandInGh }, (t) => {
  assertRefusesOtherCardOfContinueSession(t, 'codex');
});

// Recurring cost: one disposable Git fixture, two small conversation files and three hook starts, no network.
test('ANTI-REGRESSION: the Claude guard refuses a call holding no string command in a desktop app card session and where its run mark cannot be read, and passes it unmarked', { skip: without('claude') }, (t) => {
  const { dir, hookRaw } = guardFixture(t, 'claude', 'job/7');
  const noCommand = (transcriptPath) => hookRaw(JSON.stringify({ cwd: join(dir, 'repo'), transcript_path: transcriptPath, tool_input: {} }), DESKTOP);

  const cardSession = noCommand(sidebarConversation(join(dir, 'card-7.jsonl'), `PRE_APPROVED_RUN_SESSION=${RUN_START}`));
  assert.equal(cardSession.status, 2, cardSession.stderr);
  assert.ok(cardSession.stderr.includes('a pre-approved run session is refused a call whose hook payload holds no string command'), cardSession.stderr);

  const unreadable = noCommand(join(dir, 'missing.jsonl'));
  assert.equal(unreadable.status, 2, unreadable.stderr);
  assert.ok(unreadable.stderr.includes('a desktop app session whose run mark cannot be read is refused a call whose hook payload holds no string command'), unreadable.stderr);

  const unmarked = noCommand(sidebarConversation(join(dir, 'unmarked.jsonl'), 'No mark.'));
  assert.equal(unmarked.status, 0, unmarked.stderr);
  assert.match(unmarked.stderr, /no string command in hook payload; rules NOT applied/);
});

// The sidebar card session of card 7: no environment mark, the pre-approved mark a line of its first message.
// Oracle: the card's criterion and publishCheck's own refusals, which the environment-marked tests pin separately.
// Recurring cost: one disposable Git fixture, one stand-in gh folder and three hook starts, no network.
test('ANTI-REGRESSION: a sidebar card session publishes only its own card at when-needed', { skip: without('claude') || withoutStandInGh }, (t) => {
  const { dir, git, hookRaw } = guardFixture(t, 'claude', 'job/7');
  const cwd = join(dir, 'repo');
  git('remote', 'add', 'origin', 'https://github.com/o/fixture.git');
  mkdirSync(join(cwd, '.agents'));
  writeFileSync(join(cwd, '.agents/factory-settings.json'), '{"version":1,"waitForOwner":"when-needed"}');
  git('add', '.agents/factory-settings.json');
  git('-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'enabled fetched settings');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  const conversation = sidebarConversation(join(dir, 'card-7.jsonl'), `PRE_APPROVED_RUN_SESSION=${RUN_START}`);
  const run = (command, gh) => hookRaw(JSON.stringify({ cwd, transcript_path: conversation, tool_input: { command } }), { ...DESKTOP, PATH: `${gh.bin}${delimiter}${process.env.PATH}` });
  const gh = standInGh(dir);

  const ownCard = run('git push -u origin job/7', gh);
  assert.equal(ownCard.status, 0, ownCard.stderr);
  assert.equal(ownCard.stderr, '');

  for (const elsewhere of ['git push -u origin job/8', 'git push origin HEAD:main']) {
    const refused = run(elsewhere, gh);
    assert.equal(refused.status, 2, `${elsewhere}: ${refused.stderr}`);
    assert.ok(refused.stderr.includes('a pre-approved run session pushes only its own branch'), `${elsewhere}: ${refused.stderr}`);
  }
});

function nativeRunFixture(dir, git, hookRaw) {
  const worktree = join(dir, 'job-7');
  git('worktree', 'add', '-q', '-b', 'job/7', worktree);
  const privateGitDir = git('-C', worktree, 'rev-parse', '--path-format=absolute', '--git-dir');
  const designationDir = join(dir, 'repo', '.git', 'fabraik-app-run');
  mkdirSync(designationDir);
  const digest = createHash('sha256').update(realpathSync.native(worktree), 'utf8').digest('hex');
  const designationPath = join(designationDir, `${digest}.session`);
  const bindingPath = join(privateGitDir, 'fabraik-app-run.json');
  const sessionId = '123e4567-e89b-42d3-a456-426614174000';
  const record = { sessionId, kind: 'pre-approved', runStart: RUN_START, card: 7 };
  /** @param {{ designation?: string | null, binding?: string | null }} [pair] */
  const setPair = ({ designation = `${sessionId}\n`, binding = JSON.stringify(record) } = {}) => {
    /** @type {[string, string | null][]} */
    const records = [[designationPath, designation], [bindingPath, binding]];
    for (const [path, content] of records) {
      if (content === null) rmSync(path, { force: true });
      else writeFileSync(path, content);
    }
  };
  const payload = (cmd, workdir = worktree) => ({ session_id: sessionId, cwd: worktree, tool_input: { cmd, workdir } });
  const call = (input, marks) => hookRaw(input, marks, worktree);
  const run = (input, marks) => call(JSON.stringify(input), marks);
  return { worktree, designationPath, bindingPath, record, setPair, payload, call, run };
}

const NATIVE_UNAVAILABLE = /^Blocked: a native app run connection is unavailable/m;
const NATIVE_METADATA = /^Blocked: a native app run session must leave its binding metadata to the coordinator/m;

function assertNativeRefusal(run, reason) {
  assert.equal(run.status, 2, run.stderr || 'the hook did not refuse the command');
  assert.match(run.stderr, reason);
}

test('ANTI-REGRESSION: a native run keeps publication restrictions when its connection metadata is unavailable', { skip: without('codex') }, async (t) => {
  const { dir, git, hookRaw } = guardFixture(t, 'codex', 'main');
  git('-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'initial commit');
  const { designationPath, bindingPath, record, setPair, payload, call, run } = nativeRunFixture(dir, git, hookRaw);
  const push = payload('git push -u origin job/7');
  const status = payload('git status');
  const absent = { designation: null, binding: null };

  await t.test('matched pair permits status and refuses a push with no readable origin', () => {
    setPair();
    const read = run(status);
    assert.equal(read.status, 0, read.stderr);
    assertNativeRefusal(run(push), /a pre-approved run session publishes nothing: origin remote is unreadable/);
  });
  await t.test('both records absent preserves ordinary publishing', () => {
    setPair(absent);
    const ordinary = run(push);
    assert.equal(ordinary.status, 0, ordinary.stderr);
    assert.equal(ordinary.stderr, '');
  });

  const corrupt = 'NATIVE-CONNECTION-CORRUPT-SENTINEL';
  /** @type {[string, { designation?: string | null, binding?: string | null }, Record<string, unknown>?, RegExp?][]} */
  const refusals = [
    ['designation only', { binding: null }],
    ['binding only', { designation: null }],
    ['invalid binding JSON', { binding: corrupt }],
    ['wrong binding schema', { binding: JSON.stringify({ ...record, unexpected: true }) }],
    ['invalid binding timestamp', { binding: JSON.stringify({ ...record, runStart: '2026-13-04T12:00:00Z' }) }],
    ['wrong payload session ID', {}, { ...push, session_id: '123e4567-e89b-42d3-a456-426614174001' }],
    ['missing payload session ID', {}, { ...push, session_id: undefined }],
    ['missing command', {}, { ...push, tool_input: { workdir: push.tool_input.workdir } },
      /^Blocked: a native app run session is refused a call whose hook payload holds no string command/m],
    ['mismatched payload session cwd', {}, { ...push, cwd: join(dir, 'repo') }],
  ];
  for (const [name, pair, input = push, reason = NATIVE_UNAVAILABLE] of refusals) await t.test(name, () => {
    setPair(pair);
    const result = run(input);
    assert.ok(!result.stderr.includes(corrupt), 'the corrupt binding value reached stderr');
    assertNativeRefusal(result, reason);
  });
  await t.test('malformed payload', () => {
    setPair();
    assertNativeRefusal(call('this is not json'), NATIVE_UNAVAILABLE);
  });
  await t.test('matched pair with an inherited run mark', () => {
    setPair();
    assertNativeRefusal(run(push, { PRODUCT_MANAGER_RUN_SESSION: '1' }), NATIVE_UNAVAILABLE);
  });
  await t.test('binding only with Git unavailable', () => {
    setPair({ designation: null });
    const PATH = join(dir, 'empty-bin');
    mkdirSync(PATH);
    const marks = { PATH };
    const read = run(status, marks);
    assert.equal(read.status, 0, read.stderr);
    assertNativeRefusal(run(push, marks), NATIVE_UNAVAILABLE);
  });
  await t.test('direct removal of the named connection metadata', () => {
    setPair();
    const removal = payload(`rm "${designationPath}" "${bindingPath}"`);
    const matched = run(removal);
    setPair({ designation: null });
    const bindingOnly = run(removal);
    setPair(absent);
    const ordinary = run(removal);
    assert.equal(ordinary.status, 0, ordinary.stderr);
    assert.equal(ordinary.stderr, '');
    for (const result of [matched, bindingOnly]) assertNativeRefusal(result, NATIVE_METADATA);
  });
});

test('ANTI-REGRESSION: a native pre-approved job publishes only its bound worktree and card at when-needed', { skip: without('codex') || withoutStandInGh }, async (t) => {
  const { dir, git, hookRaw } = guardFixture(t, 'codex', 'main');
  git('remote', 'add', 'origin', 'https://github.com/o/fixture.git');
  const settings = join(dir, 'repo', '.agents', 'factory-settings.json');
  mkdirSync(dirname(settings));
  writeFileSync(settings, '{"version":1,"waitForOwner":"when-needed"}');
  git('add', '.agents/factory-settings.json');
  git('-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'enabled fetched settings');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  const { worktree, setPair, payload, run } = nativeRunFixture(dir, git, hookRaw);
  const push = 'git push -u origin job/7';
  const gh = standInGh(dir);
  const withGh = ({ bin }) => ({ PATH: `${bin}${delimiter}${process.env.PATH}` });

  await t.test('bound job admits its push', () => {
    setPair();
    const result = run(payload(push), withGh(gh));
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
  });
  await t.test('same branch in another linked worktree', (t) => {
    setPair();
    const other = join(dir, 'other-worktree');
    git('worktree', 'add', '-q', '--detach', other, 'job/7');
    // Share the branch only for the contrast so the old branch check accepts both worktrees.
    t.after(() => git('-C', other, 'switch', '-q', '--detach', 'HEAD'));
    git('-C', other, 'symbolic-ref', 'HEAD', 'refs/heads/job/7');
    const before = gh.calls().length;
    const result = run(payload(push, other), withGh(gh));
    assert.equal(gh.calls().length, before, 'worktree refusal precedes GitHub reads');
    assertNativeRefusal(result, /\bbound worktree\b/);
  });
  await t.test('same worktree on another card branch', (t) => {
    setPair();
    t.after(() => git('-C', worktree, 'switch', '-q', 'job/7'));
    git('-C', worktree, 'switch', '-q', '-c', 'job/8');
    const otherCardDir = join(dir, 'other-card');
    mkdirSync(otherCardDir);
    const otherCard = standInGh(otherCardDir);
    const result = run(payload('git push -u origin job/8'), withGh(otherCard));
    assert.deepEqual(otherCard.calls(), [], 'card refusal precedes GitHub reads');
    assertNativeRefusal(result, /\bbound card\b/);
  });
});

// Independent oracle for the resume parallel-slices reference's named-worktree route: Git runs its commands verbatim. Recurring cost: one
// disposable repository and about fifteen Git subprocesses. Remove if builders no longer run parallel slices.
test("the resume skill's parallel-slice commands run while the job branch is checked out", () => {
  const fixture = mkdtempSync(join(tmpdir(), 'workflow-parallel-slice-'));
  const repository = join(fixture, 'repository');
  const jobWorktree = join(fixture, 'job-1421');
  const sliceWorktree = join(jobWorktree, '.claude', 'worklog', 'slice-parallel');
  const commands = [...readFileSync(resolve(ROOT, RESUME_REFERENCES, 'parallel-slices.md'), 'utf8').matchAll(/`(git (?:worktree add|merge|worktree remove|branch -d) [^`]*slice[^`]*)`/g)].map(([, command]) =>
    command.replaceAll('<issue>', '1421').replaceAll('<name>', 'parallel'));
  for (const command of commands) assert.doesNotMatch(command, /<[^>]+>/, `unfilled placeholder in \`${command}\``);
  const argvs = commands.map((command) => command.split(/\s+/).slice(1));
  const [add, merge, remove, deleteBranch] = argvs;
  assert.deepEqual(
    argvs.map((argv) => argv.slice(0, argv[0] === 'merge' ? 1 : 2).join(' ')),
    ['worktree add', 'merge', 'worktree remove', 'branch -d'],
    'the parallel-slice route must cut, merge back, remove the worktree and delete the branch, in that order',
  );
  const env = {
    ...gitEnvironment(),
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    // Force the editor on and make it fail, so the skill's merge command must be non-interactive.
    GIT_MERGE_AUTOEDIT: 'yes',
    GIT_EDITOR: 'false',
    GIT_AUTHOR_NAME: 'Workflow Contract Test',
    GIT_AUTHOR_EMAIL: 'contract-test@workflow.invalid',
    GIT_COMMITTER_NAME: 'Workflow Contract Test',
    GIT_COMMITTER_EMAIL: 'contract-test@workflow.invalid',
  };
  const git = (cwd, args) => spawnSync('git', args, { cwd, env, encoding: 'utf8' });
  const ok = (run, what) => assert.equal(run.status, 0, `${what} failed: ${run.stderr}`);
  const commitFile = (cwd, name) => {
    writeFileSync(join(cwd, name), `${name}\n`);
    ok(git(cwd, ['add', name]), `git add ${name}`);
    ok(git(cwd, ['commit', '-q', '-m', name]), `git commit ${name}`);
    return git(cwd, ['rev-parse', 'HEAD']).stdout.trim();
  };

  try {
    ok(git(fixture, ['init', '-q', repository]), 'git init');
    ok(git(repository, ['commit', '-q', '--allow-empty', '-m', 'fixture baseline']), 'baseline commit');
    ok(git(repository, ['worktree', 'add', '-q', '-b', 'job/1421', jobWorktree]), 'job worktree');

    const jobTip = git(jobWorktree, ['rev-parse', 'job/1421']).stdout.trim();
    ok(git(jobWorktree, add), `git ${add.join(' ')}`);
    assert.equal(git(sliceWorktree, ['rev-parse', 'HEAD']).stdout.trim(), jobTip, 'the slice must start at the job tip');

    const sliceCommit = commitFile(sliceWorktree, 'a.txt');
    commitFile(jobWorktree, 'b.txt');

    ok(git(jobWorktree, merge), `git ${merge.join(' ')}`);
    ok(git(jobWorktree, ['merge-base', '--is-ancestor', sliceCommit, 'job/1421']), 'slice commit on job/1421');

    ok(git(jobWorktree, remove), `git ${remove.join(' ')}`);
    ok(git(jobWorktree, deleteBranch), `git ${deleteBranch.join(' ')}`);
    assert.notEqual(
      git(jobWorktree, ['rev-parse', '--verify', '--quiet', 'refs/heads/slice/1421-parallel']).status,
      0,
      'the slice branch must be deleted',
    );
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});

// Independent oracle for the instruction-order contract. Recurring cost: one disposable repository and eight Git
// subprocesses. Remove if closeout no longer relies on Git refusing deletion of a linked branch.
test('Git permits job branch deletion only after its linked worktree is removed', () => {
  const fixture = mkdtempSync(join(tmpdir(), 'workflow-closeout-'));
  const repository = join(fixture, 'repository');
  const worktree = join(fixture, 'job-1350');
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Workflow Contract Test',
    GIT_AUTHOR_EMAIL: 'contract-test@workflow.invalid',
    GIT_COMMITTER_NAME: 'Workflow Contract Test',
    GIT_COMMITTER_EMAIL: 'contract-test@workflow.invalid',
    // Hostile ambient signing config keeps the command-local `commit.gpgsign=false` override load-bearing.
    GIT_CONFIG_COUNT: '3',
    GIT_CONFIG_KEY_0: 'commit.gpgSign',
    GIT_CONFIG_VALUE_0: 'true',
    GIT_CONFIG_KEY_1: 'gpg.format',
    GIT_CONFIG_VALUE_1: 'openpgp',
    GIT_CONFIG_KEY_2: 'user.signingKey',
    GIT_CONFIG_VALUE_2: 'workflow-contract-test-missing-key',
  };
  const git = (args) => spawnSync('git', args, { cwd: repository, env, encoding: 'utf8' });

  try {
    assert.equal(spawnSync('git', ['init', '-q', repository]).status, 0);
    assert.equal(git(['-c', 'commit.gpgsign=false', 'commit', '--allow-empty', '-m', 'fixture baseline']).status, 0);
    assert.equal(git(['worktree', 'add', '-q', '-b', 'job/1350', worktree]).status, 0);

    const refused = git(['branch', '-d', 'job/1350']);
    assert.notEqual(refused.status, 0, 'Git must refuse to delete a branch checked out in a linked worktree');
    assert.match(`${refused.stdout}\n${refused.stderr}`, /checked out|worktree/i);

    const normalizedWorktree = process.platform === 'win32' ? realpathSync.native(worktree) : realpathSync(worktree);
    // Git for Windows prints worktree paths with forward slashes.
    const listedWorktree = process.platform === 'win32' ? normalizedWorktree.replaceAll('\\', '/') : normalizedWorktree;
    const worktreeEntry = new RegExp(`^worktree ${escapeRegExp(listedWorktree)}$`, 'm');
    const beforeRemoval = git(['worktree', 'list', '--porcelain']);
    assert.equal(beforeRemoval.status, 0);
    assert.match(beforeRemoval.stdout, worktreeEntry);

    assert.equal(git(['worktree', 'remove', worktree]).status, 0);
    const afterRemoval = git(['worktree', 'list', '--porcelain']);
    assert.equal(afterRemoval.status, 0);
    assert.doesNotMatch(afterRemoval.stdout, worktreeEntry);

    const deleted = git(['branch', '-d', 'job/1350']);
    assert.equal(deleted.status, 0, deleted.stderr);
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});

// Git runs the start and delivery references' own commands against hand-built histories. Review judges the rules' verdicts.
// Recurring cost: one disposable repository for the file and about 70 Git subprocesses.
// Remove with the rules' commands.
const MANIFEST_FILE = '.agents/factory-manifest.json';
const OVERLAP_ORIGIN = 'https://github.com/example-owner/example-repo.git';
const OVERLAP_WRONG_DIGEST = 'f'.repeat(64);

function namedSpan(text, source) {
  const spans = [...text.matchAll(/`([^`]+)`/g)].map(([, span]) => span);
  return (literal) => {
    const span = spans.find((candidate) => candidate === literal);
    assert.ok(span, `${source} must name \`${literal}\``);
    return span;
  };
}

function overlapCommands() {
  const workPick = RESUME.split(/^(?=## )/m).find((part) => part.startsWith('## 2. Work-pick'));
  assert.ok(workPick?.includes('](references/start-overlap.md)'), 'Work-pick must link directly to references/start-overlap.md');
  if (SETTINGS.herdr) {
    const lead = readFileSync(resolve(ROOT, RESUME_REFERENCES, 'herdr-lead.md'), 'utf8');
    assert.ok(lead.includes('](start-overlap.md)'), 'herdr-lead.md must link directly to start-overlap.md');
  }
  const named = namedSpan(readFileSync(resolve(ROOT, RESUME_REFERENCES, 'start-overlap.md'), 'utf8'), 'start-overlap.md');
  return {
    runningHead: named('git -C <running-worktree> rev-parse HEAD'),
    mergeBase: named('git merge-base origin/main <running-head>'),
    names: named('git --no-optional-locks diff --no-ext-diff --no-textconv --name-only --no-renames --ignore-submodules=none <base> <running-head>'),
    runningFlags: named('git -C <running-worktree> ls-files -v'),
    hidden: new RegExp(named('^[a-zS] ')),
    liveStatus: named('git -c core.fsmonitor=false -C <running-worktree> --no-optional-locks status --porcelain=v2 --untracked-files=all'),
  };
}

// new behaviour: card #650 requires the same direct reference and exact commands across projects.
test('650 ANTI-REGRESSION: Work-pick and the Coordinator link directly to the same start-overlap commands', () => {
  overlapCommands();
});

function runDeliveryCommands(fixture, running, rev, scenario) {
  const reference = readFileSync(resolve(ROOT, RESUME_REFERENCES, 'deliver.md'), 'utf8');
  const section = reference.match(/^### Generated manifest overlap\n([\s\S]*?)(?=^#{1,3} )/m)?.[1];
  assert.ok(section, 'deliver.md must hold a "Generated manifest overlap" subsection that names the commands');
  const named = namedSpan(section.replace(/\s+/g, ' '), 'Generated manifest overlap');
  const run = (command) => runOverlapCommand(fixture, named(command), { base: fixture.base, rev }, running, scenario);
  return {
    summary: run('git diff --summary <base> <rev> -- .agents/factory-manifest.json'),
    hunks: run('git diff -U2 --no-color --no-ext-diff --no-textconv <base> <rev> -- .agents/factory-manifest.json'),
    names: run('git diff --name-only --no-renames <base> <rev>'),
  };
}

// Splits a command into words and fills its placeholders.
function fillCommand(command, fill) {
  const argv = command.split(' ').map((word) =>
    Object.entries(fill).reduce((text, [name, value]) => text.replaceAll(`<${name}>`, value), word));
  for (const word of argv) assert.doesNotMatch(word, /<[^>]+>/, `unfilled placeholder in \`${command}\``);
  return argv;
}

let overlapFixtureCache;
// One repository for the file: source and installed pairs src/a.md to a.md and src/b.md to b.md, and a manifest the
// canonical recording command wrote. Each scenario adds its own worktree and branch.
function overlapFixture() {
  if (overlapFixtureCache) return overlapFixtureCache;
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'workflow-manifest-overlap-')));
  process.once('exit', () => rmSync(dir, { recursive: true, force: true }));
  const repo = join(dir, 'repo');
  const env = {
    ...gitEnvironment(),
    ...MARKS_OFF,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Workflow Contract Test',
    GIT_AUTHOR_EMAIL: 'contract-test@workflow.invalid',
    GIT_COMMITTER_NAME: 'Workflow Contract Test',
    GIT_COMMITTER_EMAIL: 'contract-test@workflow.invalid',
  };
  const execute = (argv, cwd) => spawnSync(argv[0], argv.slice(1), { cwd, env, encoding: 'utf8' });
  const run = (cwd, file, args) => {
    const result = execute([file, ...args], cwd);
    assert.equal(result.status, 0, `${file} ${args.join(' ')} failed: ${result.stderr}`);
    return result.stdout.trim();
  };
  const git = (cwd, ...args) => run(cwd, 'git', args);
  const write = (cwd, name, text) => {
    mkdirSync(dirname(join(cwd, name)), { recursive: true });
    writeFileSync(join(cwd, name), text);
  };
  const record = (cwd) => run(cwd, process.execPath, [join(ROOT, 'scripts', 'factory-sync.mjs'), '--write']);
  const commit = (cwd, message) => {
    git(cwd, 'add', '-A');
    git(cwd, '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', message);
    return git(cwd, 'rev-parse', 'HEAD');
  };
  const editManifest = (cwd, edit) => {
    const path = join(cwd, MANIFEST_FILE);
    const manifest = JSON.parse(readFileSync(path, 'utf8'));
    edit(manifest);
    writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`);
  };
  let worktrees = 0;
  const worktree = (branch, from) => {
    const path = join(dir, `worktree-${++worktrees}`);
    git(repo, 'worktree', 'add', '-q', '-b', branch, path, from);
    return path;
  };

  mkdirSync(repo);
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'remote', 'add', 'origin', OVERLAP_ORIGIN);
  for (const name of ['a', 'b']) {
    write(repo, `src/${name}.md`, `${name}\n`);
    write(repo, `${name}.md`, `${name}\n`);
  }
  write(repo, MANIFEST_FILE, JSON.stringify({
    canonical: 'example-owner/example-repo',
    entries: ['a.md', 'b.md'].map((path) => ({ path, sha256: '0'.repeat(64) })),
  }));
  record(repo);
  const base = commit(repo, 'baseline');
  git(repo, 'update-ref', 'refs/remotes/origin/main', base);
  overlapFixtureCache = { repo, base, execute, git, write, record, commit, editManifest, worktree };
  return overlapFixtureCache;
}

// Runs one filled command and asserts exit 0.
function runOverlapCommand(fixture, command, fill, cwd, scenario = 'fixture') {
  const argv = fillCommand(command, fill);
  const result = fixture.execute(argv, cwd);
  assert.equal(result.status, 0, `${scenario}: \`${argv.join(' ')}\` failed: ${result.stderr}`);
  return result.stdout.trim();
}

function runStartCommands(fixture, commands, running) {
  const worktree = { 'running-worktree': running };
  const head = runOverlapCommand(fixture, commands.runningHead, worktree, fixture.repo);
  const base = runOverlapCommand(fixture, commands.mergeBase, { 'running-head': head }, running);
  assert.equal(base, fixture.base, 'the running side must start at the fixture base');
  const names = runOverlapCommand(fixture, commands.names, { base, 'running-head': head }, running);
  const flags = runOverlapCommand(fixture, commands.runningFlags, worktree, fixture.repo)
    .split('\n').filter((line) => commands.hidden.test(line));
  const status = runOverlapCommand(fixture, commands.liveStatus, worktree, fixture.repo);
  return { names, flags, status };
}

// The added and removed lines of a diff, its two file header lines left out.
const changedLines = (diff) => diff.split('\n').filter((line) => /^(\+(?!\+\+ )|-(?!-- ))/.test(line));

const editSource = (fixture, worktree, name, text) => {
  fixture.write(worktree, `src/${name}.md`, text);
  fixture.write(worktree, `${name}.md`, text);
};

// existing behaviour
test('the start-overlap commands show a job started in the same round has changed nothing', () => {
  const commands = overlapCommands();
  const fixture = overlapFixture();
  const running = fixture.worktree('job/running-fresh', fixture.base);
  assert.deepEqual(runStartCommands(fixture, commands, running), { names: '', flags: [], status: '' });
});

// existing behaviour
test('the start-overlap commands name the authored source a running job shares', () => {
  const commands = overlapCommands();
  const fixture = overlapFixture();
  const running = fixture.worktree('job/running-shared', fixture.base);
  editSource(fixture, running, 'b', 'b, edited by the running job\n');
  fixture.record(running);
  const rev = fixture.commit(running, 'running job edits b');
  const { names, status } = runStartCommands(fixture, commands, running);
  const paths = [MANIFEST_FILE, 'b.md', 'src/b.md'];
  assert.deepEqual(names.split('\n'), paths);
  assert.equal(status, '');

  const { summary, hunks, names: deliveryNames } = runDeliveryCommands(fixture, running, rev, 'running job edits b');
  assert.deepEqual(deliveryNames.split('\n'), paths);
  assert.equal(summary, '');
  const changed = changedLines(hunks);
  assert.equal(changed.length, 2, hunks);
  for (const line of changed) assert.match(line, /^[-+]\s+"sha256": "/);
});

// existing behaviour
test('ANTI-REGRESSION: the start-overlap commands show structural manifest changes', () => {
  const fixture = overlapFixture();
  const hasChangedLines = (...lines) => ({ hunks }) => {
    for (const line of lines) assert.ok(changedLines(hunks).includes(line), hunks);
  };
  const variants = {
    'an added entry, an empty seatDefaults key and a pending value': [(worktree) => {
      editSource(fixture, worktree, 'c', 'c\n');
      fixture.editManifest(worktree, (manifest) => {
        manifest.entries.push({ path: 'c.md', sha256: createHash('sha256').update('c\n').digest('hex') });
        manifest.entries[0].sha256 = 'pending';
        manifest.seatDefaults = {};
      });
    }, hasChangedLines('+      "path": "c.md",', '+  "seatDefaults": {}', '+      "sha256": "pending"')],
    'manifest mode 100755': [(worktree) => {
      chmodSync(join(worktree, MANIFEST_FILE), 0o755);
      fixture.git(worktree, 'update-index', '--chmod=+x', MANIFEST_FILE);
    }, ({ summary }) => assert.equal(summary, `mode change 100644 => 100755 ${MANIFEST_FILE}`)],
    'an installed-only digest': [(worktree) => {
      fixture.write(worktree, 'a.md', 'a, edited without its source\n');
      fixture.record(worktree);
    }, ({ names }) => assert.deepEqual(names.split('\n'), [MANIFEST_FILE, 'a.md'])],
  };
  Object.entries(variants).forEach(([label, [change, sign]], index) => {
    const running = fixture.worktree(`job/running-structural-${index}`, fixture.base);
    change(running);
    const rev = fixture.commit(running, label);
    sign(runDeliveryCommands(fixture, running, rev, label));
  });
});

// new behaviour
test('ANTI-REGRESSION: the start-overlap commands show uncommitted, mode and hidden running changes', () => {
  const commands = overlapCommands();
  const fixture = overlapFixture();
  const running = fixture.worktree('job/running-dirty', fixture.base);
  fixture.editManifest(running, (manifest) => { manifest.entries[0].sha256 = OVERLAP_WRONG_DIGEST; });
  fixture.write(running, 'src/c.md', 'c\n');
  fixture.git(running, 'update-index', '--chmod=+x', 'a.md');
  chmodSync(join(running, 'b.md'), 0o755);
  for (const [flag, name] of [['--assume-unchanged', 'src/a.md'], ['--skip-worktree', 'src/b.md']]) {
    fixture.git(running, 'update-index', flag, name);
    fixture.write(running, name, 'hidden edit\n');
  }
  const { flags, status } = runStartCommands(fixture, commands, running);
  // Each tracked line is cut to its head, staged and disk modes and path. Git on Windows ignores disk modes: the disk-only
  // change to b.md is not listed there, and the disk mode of a.md follows its staged one.
  const modes = process.platform === 'win32'
    ? ['100644 100755 100755 a.md']
    : ['100644 100755 100644 a.md', '100644 100644 100755 b.md'];
  assert.deepEqual(
    status.split('\n').map((line) => line.replace(/^1 \S+ \S+ (\d+) (\d+) (\d+) \S+ \S+ /, '$1 $2 $3 ')),
    [`100644 100644 100644 ${MANIFEST_FILE}`, ...modes, '? src/c.md'],
  );
  assert.deepEqual(flags, ['h src/a.md', 'S src/b.md']);
});

// new behaviour: card #784. Oracle: start-overlap.md's own rule that no read on a worker runs a configured filter. A submodule's filter is one,
// and may arrive after the index read that looks for submodules. The control proves the fixture runs it. Recurring cost: one worktree of the
// fixture with its own submodule repository, and about ten Git subprocesses.
test('ANTI-REGRESSION: 784 the start-overlap status read on a worker never enters a submodule', () => {
  const commands = overlapCommands();
  const fixture = overlapFixture();
  const running = fixture.worktree('job/running-submodule', fixture.base);
  const submodule = join(running, 'sub');
  mkdirSync(submodule);
  fixture.git(submodule, 'init', '-q');
  fixture.write(submodule, '.gitattributes', 'f filter=mark\n');
  fixture.write(submodule, 'f', 'one\n');
  fixture.commit(submodule, 'submodule baseline');
  fixture.git(running, 'add', 'sub');
  // The filter runs in the submodule's own folder.
  fixture.git(submodule, 'config', 'filter.mark.clean', 'touch .git/filter-ran; cat');
  fixture.write(submodule, 'f', 'two\n');
  const marker = join(submodule, '.git', 'filter-ran');
  // A time the index does not hold, so that status must read the file through the filter.
  const touch = () => utimesSync(join(submodule, 'f'), new Date(0), new Date(0));
  const read = (command) => runOverlapCommand(fixture, command, { 'running-worktree': running }, fixture.repo);

  touch();
  read(commands.liveStatus);
  assert.ok(existsSync(marker), "control: the status read without the option must run the submodule's filter");

  const guide = readFileSync(resolve(ROOT, RESUME_REFERENCES, 'start-overlap.md'), 'utf8');
  const named = namedSpan(guide, 'start-overlap.md');
  const options = [...guide.matchAll(/`([^`]+)`/g)].map(([, span]) => span).filter((span) => /^--ignore-submodules=\w+$/.test(span));
  assert.equal(options.length, 1, "start-overlap.md must name, in a code span of its own, exactly one option a worker's status read also takes");
  const [option] = options;
  rmSync(marker);
  touch();
  const workerStatus = `${commands.liveStatus} ${option}`;
  read(workerStatus);
  assert.ok(!existsSync(marker), "the worker's status read ran the submodule's filter");

  const indexRead = commands.runningFlags.replace('ls-files -v', named('ls-files -v --stage'));
  assert.match(read(indexRead), /^H 160000 [0-9a-f]+ 0\tsub$/m);

  // A staged removal leaves no index entry, so only the status can show it. The submodule's folder and filter stay.
  fixture.commit(running, 'add the submodule');
  fixture.git(running, 'rm', '-q', '--cached', 'sub');
  rmSync(marker, { force: true });
  touch();
  assert.doesNotMatch(read(indexRead), /\tsub$/m);
  assert.match(read(workerStatus), /^1 D\. \S+ 160000 .* sub$/m, "the worker's status read must show the staged removal of a submodule");
  assert.ok(!existsSync(marker), "the worker's status read of a staged removal ran the submodule's filter");
});

// `git worktree remove` deletes ignored files without refusing, so each status read that precedes one must list them.
test('every worktree status read in closeout also lists ignored files', () => {
  const references = '.agents/skills/closeout/references';
  const files = ['.agents/skills/closeout/SKILL.md', ...readdirSync(resolve(ROOT, references)).sort().map((name) => `${references}/${name}`)];
  const statusReads = files.flatMap((file) => {
    const text = readFileSync(resolve(ROOT, file), 'utf8').replace(/\s+/g, ' ');
    return [...text.matchAll(/`([^`]*)`/g)].map((match) => match[1]).filter((span) => span.includes('status --porcelain'));
  });

  assert.ok(statusReads.length >= 1, 'closeout must read worktree status for a leftover worktree');
  assert.deepEqual(
    statusReads.filter((span) => !span.includes('--ignored=matching')),
    [],
    'a worktree status read in closeout omits ignored files, which `git worktree remove` deletes without refusing',
  );
});

test('every seat that plans, designs, builds or reviews code names the coding standards', () => {
  // The explorer locates code and judges nothing, so it alone need not read the standards.
  const LOCATE_ONLY_SEATS = ['explorer'];
  const STANDARDS_PATH = /docs\/CODING-STANDARDS\.md(?![\w./-])/;
  const missing = [];
  for (const { directory: dir, extension } of PRESENT.map((runtime) => SEATS[runtime])) {
    const seats = readdirSync(resolve(ROOT, dir))
      .filter((name) => name.endsWith(extension))
      .map((name) => name.slice(0, -extension.length));
    assert.ok(seats.length > 0, `${dir} must hold at least one seat charter`);
    for (const exempt of LOCATE_ONLY_SEATS) {
      assert.ok(seats.includes(exempt), `the exempt seat ${exempt} must exist in ${dir}`);
    }
    for (const seat of seats.filter((name) => !LOCATE_ONLY_SEATS.includes(name))) {
      const path = `${dir}/${seat}${extension}`;
      if (!STANDARDS_PATH.test(readFileSync(resolve(ROOT, path), 'utf8'))) missing.push(path);
    }
  }
  assert.deepEqual(missing, [], `these seat charters must name docs/CODING-STANDARDS.md: ${missing.join(', ')}`);
});

// Recurring cost: one read of each seat file per skill. Remove a skill's entry when no seat reads it.
const SKILL_READING_SEATS = {
  'frontend-design': ['architect', 'builder', 'builder-lite', 'builder-max', 'reviewer'],
  'accessibility-review': ['builder', 'builder-lite', 'builder-max'],
};

for (const [skill, readingSeats] of Object.entries(SKILL_READING_SEATS)) {
  test(`exactly the seats that read the ${skill} skill name it, and the resume skill's visual reference names it`, () => {
    const SKILL_PATH = `.agents/skills/${skill}/SKILL.md`;
    const SKILL_TOKEN = `\`${SKILL_PATH}\``;
    for (const { directory: dir, extension } of PRESENT.map((runtime) => SEATS[runtime])) {
      const naming = readdirSync(resolve(ROOT, dir))
        .filter((name) => name.endsWith(extension) && readFileSync(resolve(ROOT, dir, name), 'utf8').includes(SKILL_TOKEN))
        .map((name) => name.slice(0, -extension.length))
        .sort();
      assert.deepEqual(naming, readingSeats, `${dir}: the seats whose charter names ${SKILL_PATH}`);
    }
    const visual = readFileSync(resolve(ROOT, '.agents/skills/resume/references/visual.md'), 'utf8');
    assert.ok(visual.includes(SKILL_TOKEN), `the resume skill's visual reference must name ${SKILL_PATH}`);
  });
}

// A pre-approved phase session reads only the files its prompt's row names, so a row that names a missing file, a
// prompt with no row or a phase file in no row leaves that session without its rules. Pins the rows and the links that
// lead to them, never a rule's wording, which fresh review judges. Mutation: drop a file from a row.
// Recurring cost: one read of four references and one listing of their folder.
test('each fixed phase prompt routes to run reference files that exist', () => {
  const reference = (name) => readFileSync(resolve(ROOT, RESUME_REFERENCES, name), 'utf8');
  const links = (text) => [...text.matchAll(/\]\(([^)]+)\)/g)].map((match) => match[1]);
  const phase = reference('pre-approved-phase.md');
  const rows = phase.split('\n').filter((line) => line.startsWith('|')).slice(2).map((line) => {
    const [prompt, files] = line.split('|').slice(1, -1);
    return [prompt.trim(), links(files).sort()];
  });
  assert.equal(new Set(rows.map(([prompt]) => prompt)).size, rows.length, 'the table must hold one row for each prompt');
  const routes = Object.fromEntries(rows);
  const routed = new Set(Object.values(routes).flat());
  const phaseFiles = readdirSync(resolve(ROOT, RESUME_REFERENCES)).filter((name) => name.startsWith('pre-approved-') && !['pre-approved-run.md', 'pre-approved-phase.md'].includes(name));
  assert.deepEqual([...routed].sort(), phaseFiles.sort(), 'every phase file must be named in a row, and every named file must exist');
  assert.ok(RESUME.includes('(references/pre-approved-phase.md)'), 'the main file must link the phase reference');
  assert.ok(links(phase).includes('card-session.md'), 'the phase reference must link the card session steps');
  assert.ok(links(reference('runs.md')).includes('card-session.md'), 'the run reference must link the card session steps');
  assert.ok(links(reference('pre-approved-run.md')).includes('pre-approved-phase.md'), 'the pre-approved run reference must link the phase reference');
});

// True where the value stands alone, so an adopter's effort `low` is not found inside "below" or "follows", nor a
// model name inside a longer one, and a value that ends a sentence is found.
const copiesValue = (text, value) => new RegExp(`(?<![A-Za-z0-9_.-])${escapeRegExp(value)}(?![A-Za-z0-9_-]|\\.[A-Za-z0-9_-])`).test(text);

test('the copied-value check matches a whole value and never a fragment of a longer word', () => {
  assert.equal(copiesValue('The reviewer runs below the author and follows the card.', 'low'), false);
  assert.equal(copiesValue('Effort is low', 'low'), true);
  assert.equal(copiesValue('Effort is `low`', 'low'), true);
  assert.equal(copiesValue('model_reasoning_effort=low', 'low'), true);
  assert.equal(copiesValue('Use example-newer-model-mini here.', 'example-newer-model'), false);
  assert.equal(copiesValue('Use example-older-example-newer-model here.', 'example-newer-model'), false);
  assert.equal(copiesValue('Use example-newer-model here.', 'example-newer-model'), true);
  assert.equal(copiesValue('Effort is low.', 'low'), true);
  assert.equal(copiesValue('Use example-newer-model.', 'example-newer-model'), true);
  assert.equal(copiesValue('Use example-newer-model. Then stop.', 'example-newer-model'), true);
  assert.equal(copiesValue('Use example-newer-model.2 here.', 'example-newer-model'), false);
  assert.equal(copiesValue('Use example-newer-modelo here.', 'example-newer-model'), false);
});

test("the cross-review skill does not copy the reviewer seat's model or effort values", { skip: without('codex') }, () => {
  const skill = readFileSync(resolve(ROOT, '.agents/skills/cross-review/SKILL.md'), 'utf8');
  for (const name of ['reviewer', 'reviewer-supplemental']) {
    const path = `.codex/agents/${name}.toml`;
    const seat = readFileSync(resolve(ROOT, path), 'utf8');
    for (const key of ['model', 'model_reasoning_effort']) {
      const value = seat.match(new RegExp(`^${key} = "([^"]+)"$`, 'm'))?.[1];
      assert.ok(value, `${path} must set ${key}`);
      assert.ok(!copiesValue(skill, value), `cross-review must not copy ${name}'s ${key} value ${value}`);
    }
  }
});

test('AGENTS.md carries one shared workflow region followed by the product headings and the Surfaces table', () => {
  const manual = readFileSync(resolve(ROOT, 'AGENTS.md'), 'utf8');
  const start = '<!-- factory-shared:start -->';
  const end = '<!-- factory-shared:end -->';
  assert.equal(manual.split(start).length - 1, 1, 'AGENTS.md must carry exactly one shared-region start marker');
  assert.equal(manual.split(end).length - 1, 1, 'AGENTS.md must carry exactly one shared-region end marker');
  const startAt = manual.indexOf(start);
  const endAt = manual.indexOf(end);
  assert.ok(startAt < endAt, 'the shared-region start marker must precede its end marker');

  const product = manual.slice(endAt);
  const shapeFault = productTailShapeProblem(product);
  assert.equal(shapeFault, undefined, shapeFault ?? '');

  const surfaces = product.slice(product.search(/^## Surfaces$/m)).split('\n');
  const securityRow = surfaces.find((line) => line.startsWith('|') && line.split('|')[1].trim() === 'security review');
  assert.ok(securityRow, 'the Surfaces table must carry a security review row');
  const targets = [...securityRow.split('|')[2].matchAll(/\]\(([^)#\s]+)[^)]*\)/g)].map((match) => match[1]);
  assert.ok(targets.length > 0, 'the security review row must link the privacy documents');
  for (const target of targets) {
    assert.ok(existsSync(resolve(ROOT, target)), `the security review row links ${target}, which does not exist`);
  }

  assert.ok(Buffer.byteLength(manual) < MANUAL_LIMIT, `AGENTS.md must stay under the ${MANUAL_LIMIT} byte Codex read cap`);
});

test('the profile file carries its four headings and the Conventions table', () => {
  const profile = readFileSync(resolve(ROOT, '.agents/REPOSITORY.md'), 'utf8');
  const shapeFault = profileShapeProblem(profile);
  assert.equal(shapeFault, undefined, shapeFault ?? '');
});

const FIXED_PRODUCT_DOCUMENTS = [
  'GLOSSARY.md',
  'docs/README.md',
  'docs/CODING-STANDARDS.md',
  'docs/TESTING-STRATEGY.md',
  'docs/DESIGN-SYSTEM.md',
  'docs/ISSUE-TRACKER.md',
  '.agents/REPOSITORY.md',
];
const requiredDocuments = (settings) => FIXED_PRODUCT_DOCUMENTS.filter((path) => needNotResolveCause(settings, path) === null);

test('the fixed product documents exist', () => {
  const missing = requiredDocuments(SETTINGS).filter((path) => !existsSync(resolve(ROOT, path)));
  assert.deepEqual(missing, [], `the shared workflow points at these fixed product documents, which are missing: ${missing.join(', ')}`);
});

// Runs the real prepare script in a fresh repository holding a copy of package.json. The environment drops git's
// repository-scoped variables, so an inherited GIT_DIR cannot aim the script at this repository, keeps npm's log
// inside the temporary repository and skips npm's update check, so nothing outside that repository changes.
test('npm install activates the git hooks through the prepare script', (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'workflow-prepare-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = { ...gitEnvironment(), npm_config_logs_dir: join(root, '.npm-logs'), npm_config_update_notifier: 'false' };
  const run = (command, ...args) => spawnSync(command, args, { cwd: root, encoding: 'utf8', env });
  assert.equal(run('git', 'init', '-q').status, 0);
  cpSync(resolve(ROOT, 'package.json'), join(root, 'package.json'));
  // On Windows npm is npm.cmd, which only a shell can start; the arguments are constants.
  const prepare = spawnSync('npm', ['run', 'prepare'], { cwd: root, encoding: 'utf8', env, shell: process.platform === 'win32' });
  assert.equal(prepare.status, 0, prepare.stderr);
  assert.equal(
    run('git', 'config', '--get', 'core.hooksPath').stdout.trim(),
    '.githooks',
    'package.json scripts.prepare does not set core.hooksPath to .githooks, so `npm install` would not activate the git hooks',
  );
});

// A placement sentence did not hold the main resume and closeout skills'
// size as they grew, so a measured limit per main file replaces it, and one ceiling holds every reference of the two
// skills, which grew the same way. The sentence that AGENTS.md holds in full only the rules every session needs did not
// hold its shared region either. Recurring cost: one closeout read, one AGENTS.md read and one read of each of those
// references.
test('each main skill file, each of its references and the shared region of AGENTS.md stay within their byte limits', () => {
  const closeout = readFileSync(resolve(ROOT, '.agents/skills/closeout/SKILL.md'), 'utf8');
  const sharedRegion = regionText(readFileSync(resolve(ROOT, 'AGENTS.md'), 'utf8'), 'AGENTS.md');
  for (const references of [RESUME_REFERENCES, '.agents/skills/closeout/references']) {
    for (const name of readdirSync(resolve(ROOT, references))) {
      const bytes = Buffer.byteLength(readFileSync(resolve(ROOT, references, name), 'utf8'), 'utf8');
      assert.ok(bytes <= 30000, `${references}/${name} is ${bytes} bytes, over the 30,000-byte limit for a reference file. Split it by the case that reaches it: move the text only one case reads, word for word, into its own file in the same folder, read through a pointer sentence where that case is reached.`);
    }
  }
  for (const [path, text, limit, placement] of [
    ['The shared region of AGENTS.md', sharedRegion, 20000, 'Keep in it only the rules every session needs in full; a rule only some sessions need goes to the home the index under "Sources of truth" names, behind a row of that index.'],
    ['.agents/skills/resume/SKILL.md', RESUME, 40000, 'Keep intake through build in it; text for a later step, an exception, a held card, merging on evidence, batch review, a run or one runtime only belongs in a reference under .agents/skills/resume/references/, read through a pointer sentence where its step or case is reached.'],
    ['.agents/skills/closeout/SKILL.md', closeout, 24000, 'Keep the ordinary closeout of one merged pull request in it; text for a rare branch belongs in a reference under .agents/skills/closeout/references/, read through a pointer sentence that names its condition where that branch is reached.'],
  ]) {
    const bytes = Buffer.byteLength(text, 'utf8');
    assert.ok(bytes <= limit, `${path} is ${bytes} bytes, over the ${limit.toLocaleString('en-US')}-byte limit. ${placement}`);
  }
});

// Recurring cost: none beyond one existence check.
test('the resume tester reference exists', () => {
  assert.ok(existsSync(resolve(ROOT, RESUME_REFERENCES, 'tester.md')), 'references/tester.md does not exist');
});

// existing behaviour: the wake command contract pins the documented command strings.
// Recurring cost: one read of each coordinator reference.
test('herdr-lead and herdr-home name the sweep commands a coordinator runs on each wake', () => {
  const lead = readFileSync(resolve(ROOT, RESUME_REFERENCES, 'herdr-lead.md'), 'utf8');
  const home = readFileSync(resolve(ROOT, RESUME_REFERENCES, 'herdr-home.md'), 'utf8');
  assert.match(lead, /`node scripts\/coordinator\.mjs sweep`/);
  assert.match(home, /`sweep --project <name>`/);
});

// new behaviour: the oracle is card #621's criteria, the native question tools, option labels, redirect and links.
// Recurring cost: one read of each file in the resume references folder.
test('a coordinated job\'s owner stops name every native question tool, and a chat-only ask has one redirect', () => {
  const read = (name) => readFileSync(resolve(ROOT, RESUME_REFERENCES, name), 'utf8');
  const section = (text, heading) => text.split(/^(?=## )/m).find((part) => part.startsWith(`${heading}\n`));
  const tableRows = (text) => text.split('\n').map((line) => line.trim()).filter((line) => line.startsWith('|'));
  const cells = (row) => row.split('|').slice(1, -1).map((cell) => cell.trim());
  const oneLine = (text) => text.replace(/\s*\n\s*/g, ' ');

  const questions = section(read('herdr-job.md'), '## Owner questions');
  assert.ok(questions, 'herdr-job.md lost its "## Owner questions" section');
  for (const tool of ['AskUserQuestion', 'request_user_input', 'ask_question']) {
    assert.ok(questions.includes(`\`${tool}\``), `herdr-job.md "Owner questions" does not name \`${tool}\``);
  }

  const options = tableRows(questions).slice(2)
    .map((row) => [...(cells(row)[1] ?? '').matchAll(/`([^`]+)`/g)].map((match) => match[1]));
  assert.deepEqual(
    options,
    [['Done, continue', 'I cannot do this'], ['File the card', 'Close out without it']],
    'herdr-job.md "Owner questions" options table does not hold exactly the two option sets',
  );

  const stopped = read('herdr-stopped-job.md');
  const chatOnly = section(stopped, '## A chat-only ask');
  assert.ok(chatOnly, 'herdr-stopped-job.md has no "## A chat-only ask" heading');
  const questionRows = tableRows(stopped).filter((row) => cells(row)[1] === '`question`');
  assert.equal(questionRows.length, 1, 'herdr-stopped-job.md needs one table row of kind `question`');
  assert.ok(questionRows[0].includes('(#a-chat-only-ask)'), 'the `question` row does not link to #a-chat-only-ask');
  assert.ok(
    read('herdr-lead.md').includes('(herdr-stopped-job.md#a-chat-only-ask)'),
    'herdr-lead.md does not link to herdr-stopped-job.md#a-chat-only-ask',
  );

  const REDIRECT = 'hc send <address> "Ask the owner directly through your native question tool, then wait for his answer: <question>."';
  assert.ok(oneLine(chatOnly).includes(REDIRECT), '"A chat-only ask" does not hold the redirect command');
  const elsewhere = readdirSync(resolve(ROOT, RESUME_REFERENCES))
    .filter((name) => name !== 'herdr-stopped-job.md' && oneLine(read(name)).includes(REDIRECT));
  assert.deepEqual(elsewhere, [], 'the redirect command is also held outside herdr-stopped-job.md');
  assert.ok(
    oneLine(chatOnly).includes('the relay allows typing into the job'),
    '"A chat-only ask" does not hold the clause `the relay allows typing into the job`',
  );
});

// The resume skill names one command for its opening steps. The test pins the command and that its script is
// installed, not the paragraph's wording. Recurring cost: none beyond the existing RESUME read.
test('the resume skill names the one opening command and that script exists', () => {
  const OPENING = 'node scripts/resume-start.mjs <scratch> > <scratch>/resume-start.txt';
  assert.ok(RESUME.includes(OPENING), `the resume skill must name \`${OPENING}\` on one line`);
  assert.ok(existsSync(resolve(ROOT, 'scripts/resume-start.mjs')), 'scripts/resume-start.mjs is not installed');
});

test('the review line has two specified forms, and the template carries them', () => {
  // Hand-written from the owner-approved forms, never extracted from a repo file, so
  // a drift in the template's examples cannot silently redefine what the test accepts.
  const BASE_LINE =
    /^Review: tier=(document|code|sign-off) rounds=([1-9]\d*) raised=(0|[1-9]\d*) fixed=(0|[1-9]\d*) dismissed=(0|[1-9]\d*) deferred=(0|[1-9]\d*)\s*$/;
  const ADD_ON_LINE =
    /^Review: tier=(document|code|sign-off) rounds=([1-9]\d*) raised=(0|[1-9]\d*) fixed=(0|[1-9]\d*) dismissed=(0|[1-9]\d*) deferred=(0|[1-9]\d*) greptile_rounds=(0|[1-9]\d*) greptile_raised=(0|[1-9]\d*) greptile_true=(0|[1-9]\d*)\s*$/;
  /** @param {string | undefined} line @param {string} where */
  const assertValidLine = (line, where) => {
    const m = BASE_LINE.exec(line ?? '') ?? ADD_ON_LINE.exec(line ?? '');
    assert.ok(m, `${where}: example review line ${JSON.stringify(line)} no longer matches either approved form`);
    const [rounds, raised, fixed, dismissed, deferred, gRounds, gRaised, gTrue] = m.slice(2).map(Number);
    assert.equal(
      raised,
      fixed + dismissed + deferred,
      `${where}: example review line has raised not equal to fixed plus dismissed plus deferred`,
    );
    if (m.length === 7) return;
    assert.ok(gRounds <= rounds, `${where}: example review line has greptile_rounds greater than rounds`);
    assert.ok(gRaised <= raised, `${where}: example review line has greptile_raised greater than raised`);
    assert.ok(gTrue <= gRaised, `${where}: example review line has greptile_true greater than greptile_raised`);
    assert.ok(
      gTrue <= fixed + deferred,
      `${where}: example review line has greptile_true greater than fixed plus deferred`,
    );
    assert.ok(
      gRaised - gTrue <= dismissed,
      `${where}: example review line has more false Greptile findings than dismissed`,
    );
    assert.ok(
      gRounds > 0 || gRaised === 0,
      `${where}: example review line has Greptile findings but greptile_rounds=0`,
    );
  };

  const PREFIX = 'Review: tier=sign-off rounds=7 raised=16 fixed=13 dismissed=2 deferred=1';
  assertValidLine(PREFIX, 'base-form fixture');
  assertValidLine(`${PREFIX} greptile_rounds=0 greptile_raised=0 greptile_true=0`, 'no-Greptile add-on fixture');
  assert.throws(
    () => assertValidLine('Review: tier=sign-off rounds=7 raised=17 fixed=13 dismissed=2 deferred=1', 'fixture'),
    /raised not equal to fixed plus dismissed plus deferred/,
    'a base-form line whose raised does not add up was accepted',
  );
  for (const between of [`${PREFIX} greptile_rounds=2`, `${PREFIX} greptile_rounds=2 greptile_raised=1`]) {
    assert.ok(!BASE_LINE.test(between) && !ADD_ON_LINE.test(between), `${between} matches a specified form`);
    assert.throws(() => assertValidLine(between, 'fixture'), /matches either approved form/, `${between} was accepted`);
  }
  /** @type {[string, RegExp][]} */
  const brokenLines = [
    [`${PREFIX} greptile_rounds=8 greptile_raised=1 greptile_true=1`, /greptile_rounds greater than rounds/],
    [`${PREFIX} greptile_rounds=2 greptile_raised=17 greptile_true=1`, /greptile_raised greater than raised/],
    [`${PREFIX} greptile_rounds=2 greptile_raised=1 greptile_true=2`, /greptile_true greater than greptile_raised/],
    [`${PREFIX} greptile_rounds=0 greptile_raised=1 greptile_true=0`, /Greptile findings but greptile_rounds=0/],
    [
      'Review: tier=sign-off rounds=2 raised=1 fixed=0 dismissed=1 deferred=0 greptile_rounds=1 greptile_raised=1 greptile_true=1',
      /greptile_true greater than fixed plus deferred/,
    ],
    [
      'Review: tier=sign-off rounds=2 raised=1 fixed=1 dismissed=0 deferred=0 greptile_rounds=1 greptile_raised=1 greptile_true=0',
      /more false Greptile findings than dismissed/,
    ],
  ];
  for (const [broken, message] of brokenLines) {
    assert.throws(() => assertValidLine(broken, 'fixture'), message, `${broken} was accepted`);
  }

  const template = readFileSync(resolve(ROOT, '.github/pull_request_template.md'), 'utf8');
  const lines = template.split('\n');
  const heading = lines.indexOf('## Review');
  assert.ok(heading >= 0, '.github/pull_request_template.md lost its "## Review" section');
  const next = lines.findIndex((l, i) => i > heading && l.startsWith('<details>'));
  const section = lines.slice(heading, next === -1 ? undefined : next);
  const fences = section.flatMap((l, i) => (l.startsWith('```') ? [i] : []));
  assert.equal(
    fences.length,
    4,
    'the Review section of .github/pull_request_template.md must hold exactly two fenced examples, the base form then the add-on form',
  );
  const [base, addOn] = [section[fences[0] + 1], section[fences[2] + 1]];
  assertValidLine(base, '.github/pull_request_template.md base example');
  assert.ok(BASE_LINE.test(base), 'the first fenced example in .github/pull_request_template.md is not the base form');
  assertValidLine(addOn, '.github/pull_request_template.md add-on example');
  assert.ok(ADD_ON_LINE.test(addOn), 'the second fenced example in .github/pull_request_template.md is not the add-on form');

  assert.deepEqual(
    template
      .replace(/<!--[\s\S]*?-->/g, '')
      .split('\n')
      .filter((l) => BASE_LINE.test(l) || ADD_ON_LINE.test(l)),
    [],
    'the pull request template has a line outside an HTML comment that a parser would read as a real review line',
  );

});

// The carried-receipt slots the pull request template carries, which the template's skeleton test below pins.
// Hand-written from the approved record, never extracted from the template.
const CARRIED_SLOTS = ['Carried from:', 'Changed paths:', 'Carried receipts:'];

// The owner decides on what a collapsed section leaves in view, so each slot is pinned to its section and to its
// side of a collapse. Recurring cost: one read of a small file.
test('the pull request template carries each section and slot once, in order, with the receipts, review findings and decision card collapsed', () => {
  const RECEIPT_TABLE = '| Claim | Construction mode | Focused test | Discrimination proof | Result |';
  const BEFORE = '- **Before:**';
  const AFTER = '  **After:**';
  const REVIEW_SLOT = 'Review: tier= rounds= raised= fixed= dismissed= deferred=';
  const SLOTS = ['Closes #', 'Undo:', 'Reach:', BEFORE, AFTER, 'Passed:', 'Failed:', 'Untested:', RECEIPT_TABLE, ...CARRIED_SLOTS, REVIEW_SLOT, '<details>', '</details>'];
  const lines = readFileSync(resolve(ROOT, '.github/pull_request_template.md'), 'utf8')
    .replace(/<!--[\s\S]*?-->/g, '')
    .split('\n')
    .map((line) => line.trimEnd());
  assert.deepEqual(
    lines.filter((line) => line.startsWith('## ') || line.startsWith('<summary>') || SLOTS.includes(line)),
    [
      '## Summary', 'Closes #',
      '## Not done',
      '## Merge Danger', 'Undo:', 'Reach:',
      '## Evidence', BEFORE, AFTER, 'Passed:', 'Failed:', 'Untested:', '<details>', '<summary>Test receipts</summary>', RECEIPT_TABLE, ...CARRIED_SLOTS, '</details>',
      '<details>', '<summary>Decision card</summary>', '</details>',
      '## Review', REVIEW_SLOT, '<details>', '<summary>Review findings</summary>', '</details>',
    ],
    'the pull request template must carry exactly these sections, slots and collapsed sections, in this order',
  );
  // GitHub renders the Markdown inside a collapsed section only after a blank line follows its summary.
  for (const [at, line] of lines.entries()) {
    if (line.startsWith('<summary>')) assert.equal(lines[at + 1], '', `the template's ${line} line must be followed by a blank line`);
  }
  // The retro finds a job's card by this exact line, so a rename would silently empty its card check.
  assert.ok(
    readFileSync(resolve(ROOT, 'docs/WEEKLY-RETRO.md'), 'utf8').includes('<summary>Decision card</summary>'),
    'the weekly retro must find the card by the line the template carries',
  );
});

test('every manifest entry matches the file on disk', () => {
  const { canonical } = readManifest(ROOT);
  const mismatches = verifyManifest(ROOT, undefined, ROOT_SETTINGS_TEXT);
  assert.equal(
    mismatches.length,
    0,
    [
      'These shared workflow files differ from .agents/factory-manifest.json:',
      ...mismatches.map(({ path, expected, actual }) => `  ${path}: recorded ${expected}, found ${actual}`),
      `In an adopter repository, undo the local edit, make the change in the canonical repository (${canonical}), then apply the release that carries it with a release update.`,
      'In the canonical repository, follow .agents/skills/shared-files/SKILL.md#canonical-recording for source/copy staging, automatic commit recording where the local profile supplies it, and explicit recovery with the recording command named in the `generated artifacts` row of the Conventions table.',
      'For a seat setting, run `node scripts/factory-sync.mjs --render` and commit the seat files with the manifest.',
    ].join('\n'),
  );
});

// Each tracked path under the given directories with its git index mode.
function indexEntries(...directories) {
  const listed = spawnSync('git', ['ls-files', '-s', '--', ...directories], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(listed.status, 0, listed.stderr);
  return listed.stdout.split('\n').filter(Boolean).map((line) => {
    const [meta, path] = line.split('\t');
    return { mode: meta.split(' ')[0], path };
  });
}

// A symlink does not survive a Windows checkout without developer mode, so every installed skill is a real copy
// that must stay byte-identical to the file it copies.
test('skill copies are byte-identical to their sources and no skill is a symlink', () => {
  const entries = indexEntries('.agents/skills', '.claude/skills', '.agents/upstream');
  const problems = entries
    .filter(({ mode, path }) => mode === '120000' && /^\.(?:agents|claude)\/skills\//.test(path))
    .map(({ path }) => `${path} is a symlink`);
  const under = (prefix) =>
    new Set(entries.filter(({ mode, path }) => mode !== '120000' && path.startsWith(prefix)).map(({ path }) => path.slice(prefix.length)));
  const compare = (copies, copyRoot, sources, sourceRoot) => {
    for (const rest of copies) {
      if (!sources.has(rest)) problems.push(`${copyRoot}${rest} has no ${sourceRoot}${rest}`);
      else if (!readFileSync(resolve(ROOT, copyRoot + rest)).equals(readFileSync(resolve(ROOT, sourceRoot + rest)))) {
        problems.push(`${copyRoot}${rest} differs from ${sourceRoot}${rest}`);
      }
    }
  };
  const agents = under('.agents/skills/');
  const claude = under('.claude/skills/');
  if (PRESENT.includes('claude')) {
    compare(claude, '.claude/skills/', agents, '.agents/skills/');
    compare([...agents].filter((rest) => !claude.has(rest)), '.agents/skills/', claude, '.claude/skills/');
  }

  const skillNames = new Set(entries.filter(({ path }) => path.startsWith('.agents/skills/')).map(({ path }) => path.split('/')[2]));
  for (const { path } of entries) {
    const match = /^(\.agents\/upstream\/[^/]+\/)([^/]+)\/SKILL\.md$/.exec(path);
    if (!match || !skillNames.has(match[2])) continue;
    const [, sourceRoot, name] = match;
    const upstream = new Set([...under(sourceRoot)].filter((rest) => rest.startsWith(`${name}/`)));
    const installed = new Set([...agents].filter((rest) => rest.startsWith(`${name}/`)));
    compare(upstream, sourceRoot, installed, '.agents/skills/');
    compare([...installed].filter((rest) => !upstream.has(rest)), '.agents/skills/', upstream, sourceRoot);
  }
  assert.deepEqual(problems, [], 'every skill is a tracked real copy, byte-identical to its source');
});

// The shared-files skill records each vendored skill's upstream commit. Each hash is the upstream file's at that
// commit, so an edit in place goes red even after the manifest is re-recorded, as does a copy or licence the
// manifest stops listing. `files` sit in all three roots. The `repositoryLicence` is kept once beside a skill whose
// folder carries no licence of its own. A refresh replaces a
// skill's hashes with the new commit's. Recurring cost: one manifest read per skill. Remove a skill's entry when it
// is no longer vendored.
const UPSTREAM_PINS = {
  'frontend-design': {
    roots: [
      '.agents/skills/frontend-design/',
      '.agents/upstream/anthropics-claude-plugins-official/frontend-design/',
      '.claude/skills/frontend-design/',
    ],
    files: {
      'LICENSE.txt': '0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594',
      'SKILL.md': 'd91970639e9f5c37682ac7ab60094d35f1c7c1f38d731bd56396563aee10c1d3',
    },
    repositoryLicence: {},
  },
  'accessibility-review': {
    roots: [
      '.agents/skills/accessibility-review/',
      '.agents/upstream/anthropics-knowledge-work-plugins/accessibility-review/',
      '.claude/skills/accessibility-review/',
    ],
    files: { 'SKILL.md': 'ef42982af0d51238dda2ab16d08626712891bdd41864876c32d1e7b13fb3124f' },
    repositoryLicence: {
      '.agents/upstream/anthropics-knowledge-work-plugins/LICENSE':
        'cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30',
    },
  },
  pr: {
    roots: ['.agents/skills/pr/', '.agents/upstream/mattpocock-skills/pr/', '.claude/skills/pr/'],
    files: {
      'CREDITS.md': 'a7a087127665d7298a72280ef6e19c41ad8404523712a788c8dc3ab414bc2497',
      'SKILL.md': 'ab63f1cf78647389edcd386c9427c5dfca27ed2836930c24773ffee834c19bcd',
      'agents/openai.yaml': '2295b586624db4ef546f3fd4695492f039d941a46d8a1593a702ce3ca511b8ad',
    },
    repositoryLicence: {
      '.agents/upstream/mattpocock-skills/LICENSE':
        '0e7ac423bf2c6e223b7c5b156f8cf72da49d748e56a1641402c31f22ad07dbb5',
      '.agents/upstream/humanlayer-skills/LICENSE':
        '5f13c18ea00ea5c1384f41745feeca774079164f7f59a92e4ac0899ad217b26f',
    },
  },
};

for (const [skill, { roots, files, repositoryLicence }] of Object.entries(UPSTREAM_PINS)) {
  test(`the ${skill} skill ships unedited, with its licence, to both runtimes`, () => {
    const expected = [
      ...roots.flatMap((root) => Object.entries(files).map(([file, sha256]) => ({ path: root + file, sha256 }))),
      ...Object.entries(repositoryLicence).map(([path, sha256]) => ({ path, sha256 })),
    ];
    const byPath = (a, b) => (a.path < b.path ? -1 : 1);
    assert.deepEqual(
      readManifest(ROOT).entries
        .filter(({ path }) => path.includes(`/${skill}/`) || Object.hasOwn(repositoryLicence, path))
        .sort(byPath),
      expected.sort(byPath),
      'the manifest must list exactly the upstream skill in all three places and its licence, at the upstream hashes',
    );
  });
}

// gitattributes(5): an `eol=lf` rule overrides core.autocrlf, so a hook keeps its LF shebang line on Windows.
const HOOK_DIRECTORIES = ['.githooks', ...PRESENT.map((runtime) => `.${runtime}/hooks`)];
const LF_RULE = '* text eol=lf\n';

test('hook scripts carry the LF rule and the git hooks their run permission', () => {
  const manifest = new Map(readManifest(ROOT).entries.map((entry) => [entry.path, entry]));
  const problems = [];
  for (const directory of HOOK_DIRECTORIES) {
    const tracked = indexEntries(directory);
    const attributes = `${directory}/.gitattributes`;
    if (!tracked.some(({ path }) => path === attributes)) problems.push(`${attributes} is not tracked`);
    else if (readFileSync(resolve(ROOT, attributes), 'utf8') !== LF_RULE) problems.push(`${attributes} is not exactly ${JSON.stringify(LF_RULE)}`);
    if (!manifest.has(attributes)) problems.push(`${attributes} is not a manifest entry`);

    const eol = spawnSync('git', ['ls-files', '--eol', '--', directory], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(eol.status, 0, eol.stderr);
    for (const line of eol.stdout.split('\n').filter(Boolean)) {
      const [meta, path] = line.split('\t');
      if (manifest.has(path) && !meta.startsWith('i/lf ')) problems.push(`${path} is not LF in the index (${meta.trim()})`);
    }
  }
  for (const { mode, path } of indexEntries('.githooks')) {
    if (path === '.githooks/README.md' || path === '.githooks/.gitattributes') continue;
    if (mode !== '100755') problems.push(`${path} has index mode ${mode}, not 100755`);
    if (manifest.get(path)?.executable !== true) problems.push(`${path} manifest entry lacks executable: true`);
  }
  assert.deepEqual(problems, [], 'every hook directory checks out LF and every git hook runs');
});

// A vendored upstream skill or an installed copy of one.
const VENDORED_SKILLS = new Set(
  indexEntries('.agents/upstream').flatMap(({ path }) => /^\.agents\/upstream\/[^/]+\/([^/]+)\/SKILL\.md$/.exec(path)?.slice(1) ?? []),
);
const vendoredCopy = (path) =>
  path.startsWith('.agents/upstream/') || VENDORED_SKILLS.has(/^\.(?:agents|claude)\/skills\/([^/]+)\//.exec(path)?.[1] ?? '');
// The entries the path scan reads: those a tree with these settings installs. Vendored skills and their copies are
// replaced whole and never edited in place, so the scan skips them.
const scannedEntries = (settings, entries) => entries.filter(({ path }) => !vendoredCopy(path) && leftOutCause(settings, path) === null);

// Paths outside the manifest that shared code or prose names in every adopter, each with the reason it may.
const ADOPTER_PATHS = {
  [MANIFEST_PATH]: 'the manifest itself, which lists every shared file but not its own path',
  [SETTINGS_PATH]: 'the repository\'s own settings file, which no manifest lists and the shared settings readers name',
  '.agents/home-projects.json': 'the home marker a home keeps, which the shared Stop hooks and their tests name',
  'package.json': 'the npm scripts every adopter defines and the shared hooks and tests run',
  'src/': 'the product source root every adopter keeps',
  'scripts/lib/board-config.mjs': 'the product board configuration the shared board scripts load',
  '.agents/card-kinds.json': 'the card kinds a project declares, which Home and its board-config read',
  'scripts/doc-lint.mjs': 'the doc lint command every adopter runs',
  'scripts/lib/doc-lint.mjs': 'the doc lint core the shared citation and link scans run beside',
  'scripts/lib/doc-lint.test.mjs': 'the doc lint core\'s own test, which every adopter carries with the doc lint',
  'docs/ARCHITECTURE.md': 'a documentation format page every install writes as a starter',
  'docs/TOURS.md': 'a documentation format page every install writes as a starter',
  'docs/DIAGRAMS.md': 'a documentation format page every install writes as a starter',
  '.codex/rules/playwright.rules':
    'the Codex rule that prompts before a browser run, which a repository with a web interface that runs Codex supplies',
  '.codex/config.toml':
    'the owner-controlled Codex project configuration that init/update supplies only when Codex is selected',
  'scripts/gates/': 'optional product hook point, checked for presence',
  'scripts/gates/stop': 'optional product hook point, checked for presence',
  'scripts/gates/pre-commit': 'optional product hook point, checked for presence',
  'scripts/gates/pre-push-main': 'optional product hook point, checked for presence',
  '.agents/docs-site.json': 'the docs site profile a repository that turns the docs site on keeps',
  'README.md': 'a root document every repository has, named by the lane policy fixtures',
  '.agents/herdr-logo.svg': 'the Herdr add-on logo path, a review-only asset in the lane policy',
  'docs/LOCAL-CI.md': 'the local continuous integration manual the starter lane policy roots',
  'docs/releases/': 'the release-notes location the Fabraik lane policy fixture names',
  '.github/workflows/tests.yml': 'a guard-floor location the lane engine holds at sign-off',
  'src/scripts/lib/lane/classify.mjs': 'a guard-floor location the lane engine holds at sign-off',
  'src/.githooks/pre-push': 'a guard-floor location the lane engine holds at sign-off',
  'src/.claude/settings.json': 'a guard-floor location the lane engine holds at sign-off',
  '.agents/lane-policy.json': 'a guard-floor location the lane engine holds at sign-off',
  'docs/THREAT-MODEL.md': 'an optional threat model a repository may keep, a guard-floor location the lane engine holds at sign-off',
};
const PATH_TOKEN = /[A-Za-z0-9_.@/*<>{}|$-]+/g;
const PLACEHOLDER = /[*<>{}|$]/;
const FILE_EXTENSION = /\.(?:md|mjs|js|ts|json|jsonc|ya?ml|toml|sh|html|css|txt|csv)$/;
// A `join(` or `resolve(` call's run of string literals after its leading identifier arguments: one path in pieces.
const JOINED_LITERALS =
  /\b(?:join|resolve)\(\s*(?:[A-Za-z_$][\w$.]*\s*,\s*)*((?:'[^'\n]*'|"[^"\n]*")(?:\s*,\s*(?:'[^'\n]*'|"[^"\n]*"))*)/g;
const STRING_LITERAL = /'([^'\n]*)'|"([^"\n]*)"/g;
const RELATIVE_SEGMENT = /(?:^|\/)\.\.?(?:\/|$)/;

// Each path with every ancestor directory, a directory written with a trailing slash.
const withAncestors = (paths) =>
  new Set(paths.flatMap((path) => {
    const parts = path.split('/');
    return [path, ...parts.slice(1).map((_, index) => `${parts.slice(0, index + 1).join('/')}/`)];
  }));

// A shared file reaches every adopter byte for byte, except the seat setting values an adopter's seat settings file
// names, so a path it names must exist there too. A token that is no path of this repository is a fixture or a
// placeholder; one that is, and is neither shared nor a declared adopter path, exists only here.
test('no shared file names a path only this repository has', () => {
  const listed = spawnSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(listed.status, 0, listed.stderr);
  const tracked = withAncestors(listed.stdout.split('\n').filter(Boolean));
  const { entries } = readManifest(ROOT);
  const allowed = withAncestors([
    ...entries.map(({ path }) => path),
    ...FIXED_PRODUCT_DOCUMENTS,
    'AGENTS.md',
    ...Object.keys(ADOPTER_PATHS),
  ]);

  const hits = [];
  for (const entry of scannedEntries(readSettingsHeader(ROOT_SETTINGS_TEXT, SETTINGS_PATH), entries)) {
    const { path } = entry;
    let text = readFileSync(resolve(ROOT, path), 'utf8');
    if ('region' in entry) text = regionText(text, path);
    const joined = [...text.matchAll(JOINED_LITERALS)].map(([, run]) =>
      [...run.matchAll(STRING_LITERAL)].map(([, single, double]) => single ?? double).join('/'));
    const named = new Set();
    for (const raw of [...(text.match(PATH_TOKEN) ?? []), ...joined]) {
      if (PLACEHOLDER.test(raw)) continue;
      // Trailing dots are sentence punctuation, except in a token that ends at a parent-directory segment.
      const token = /(?:^|\/)\.\.$/.test(raw) ? raw : raw.replace(/\.+$/, '');
      if (!token.includes('/') && !FILE_EXTENSION.test(token)) continue;
      // A relative token is read both from the repository root and from the shared file's own directory; one that
      // escapes the root, or names the root itself, names nothing here.
      const fromFile = RELATIVE_SEGMENT.test(token) ? posix.normalize(posix.join(posix.dirname(path), token)) : null;
      for (const candidate of [posix.normalize(token), fromFile]) {
        if (candidate === null || candidate === '.' || candidate === '..' || candidate.startsWith('../')) continue;
        const found = tracked.has(candidate) ? candidate : tracked.has(`${candidate}/`) ? `${candidate}/` : null;
        if (found && !allowed.has(found)) named.add(found);
      }
    }
    for (const token of named) hits.push(`${path}: ${token}`);
  }
  assert.deepEqual(
    hits,
    [],
    'shared files name paths only this repository has; move each such check into a product-owned test the manifest does not list, or name the path neutrally (a placeholder, a glob, or a path no adopter has)',
  );
});

const HOME_MARKER = '.agents/home-projects.json';
const HOME_MARKER_CONTENT = '{"projects":[]}\n';

// Copies the tracked tree of `source` into a scratch checkout with a regular marker committed and returns its path. The
// marker path itself and any entry that is neither a regular file nor a symbolic link (a submodule directory) are not
// copied, so the marker write never goes through a tracked symbolic link. The copy is removed after test `t`.
const copyTrackedTreeWithMarker = (t, source) => {
  const copy = mkdtempSync(join(realpathSync(tmpdir()), 'home-marker-'));
  t.after(() => rmSync(copy, { recursive: true, force: true }));
  const git = (...args) => {
    const run = spawnSync('git', args, { cwd: copy, env: gitEnvironment(), encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
  };
  const listed = spawnSync('git', ['ls-files', '-z'], { cwd: source, env: gitEnvironment(), encoding: 'utf8' });
  assert.equal(listed.status, 0, listed.stderr);
  for (const path of listed.stdout.split('\0').filter(Boolean)) {
    if (path === HOME_MARKER || !existsSync(join(source, path))) continue;
    const kind = lstatSync(join(source, path));
    if (!kind.isFile() && !kind.isSymbolicLink()) continue;
    mkdirSync(dirname(join(copy, path)), { recursive: true });
    cpSync(join(source, path), join(copy, path), { verbatimSymlinks: true });
  }
  mkdirSync(dirname(join(copy, HOME_MARKER)), { recursive: true });
  writeFileSync(join(copy, HOME_MARKER), HOME_MARKER_CONTENT);
  git('init', '-q');
  git('add', '-A');
  git('-c', 'user.email=test@test.dev', '-c', 'user.name=Test', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'copy');
  git('ls-files', '--error-unmatch', '--', HOME_MARKER);
  return copy;
};

// A home keeps the tracked marker `.agents/home-projects.json`, which Fabraik does not. The shared Stop hooks and their
// tests name it, so two shared tests must still judge what they test when the marker is present: the path scan, and
// the hook tests, whose scratch repositories the hook must judge instead of the checkout holding the marker. This
// copies the tracked tree into a scratch checkout with the marker committed and runs each test there. Recurring
// cost on Linux: about 1 second (copying the tracked tree and two nested single-test runs).
test('a checkout holding the home marker passes the home-sensitive shared tests', (t) => {
  const copy = copyTrackedTreeWithMarker(t, ROOT);

  // An adopter may also track a top-level `bin` folder, so no shared file may name one. An entry already there is kept,
  // because it may be a symbolic link, and is staged by force, because an ignore rule may hide it.
  const folder = 'bin';
  if (!lstatSync(join(copy, folder), { throwIfNoEntry: false })) {
    mkdirSync(join(copy, folder));
    writeFileSync(join(copy, folder, 'tool'), '');
  }
  const added = spawnSync('git', ['add', '--force', '--', folder], { cwd: copy, env: gitEnvironment(), encoding: 'utf8' });
  assert.equal(added.status, 0, added.stderr);

  // A host that picks its own reporter would turn off the TAP reporter below; Windows reads any spelling of
  // NODE_OPTIONS, so every spelling goes, with the parent run's test context.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== 'NODE_TEST_CONTEXT' && key.toUpperCase() !== 'NODE_OPTIONS'));
  const runNested = (file, title) => {
    const pattern = `^${escapeRegExp(title)}$`;
    const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap', '--test-name-pattern', pattern, file], { cwd: copy, env, encoding: 'utf8' });
    const output = `${run.stdout}\n${run.stderr}`;
    assert.equal(run.status, 0, output);
    for (const line of ['# pass 1', '# fail 0', '# skipped 0']) assert.match(output, new RegExp(`^${line}$`, 'm'), `expected "${line}"\n${output}`);
    // A pattern that matches nothing still passes its file wrapper, so the selected test's own line must be there.
    assert.match(output, new RegExp(`^ok \\d+ - ${escapeRegExp(title)}$`, 'm'), `the selected test did not run\n${output}`);
  };
  t.test('the path scan passes', () => runNested('scripts/lib/workflow-contract.test.mjs', 'no shared file names a path only this repository has'));
  t.test('the hook tests judge their scratch repositories', () =>
    runNested('scripts/lib/verify-green.test.mjs', 'product gate: a passing Stop gate runs from the repository root and the hook continues'));
});

// Recurring cost on Linux: well under 1 second (one small scratch repository and its copy).
test('the home-marker copy skips a symlinked marker and a submodule directory, writing its own regular marker', { skip: process.platform === 'win32' && 'creating symbolic links needs a privilege Windows does not always grant' }, (t) => {
  const outside = mkdtempSync(join(realpathSync(tmpdir()), 'home-marker-outside-'));
  const source = mkdtempSync(join(realpathSync(tmpdir()), 'home-marker-source-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  t.after(() => rmSync(source, { recursive: true, force: true }));
  const sentinel = join(outside, 'sentinel.json');
  writeFileSync(sentinel, 'sentinel bytes\n');
  const git = (...args) => {
    const run = spawnSync('git', args, { cwd: source, env: gitEnvironment(), encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    return run.stdout.trim();
  };
  const commit = (message) => git('-c', 'user.email=test@test.dev', '-c', 'user.name=Test', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', message);
  git('init', '-q');
  writeFileSync(join(source, 'plain.txt'), 'plain\n');
  mkdirSync(join(source, dirname(HOME_MARKER)), { recursive: true });
  symlinkSync(sentinel, join(source, HOME_MARKER));
  git('add', '-A');
  commit('source');
  git('update-index', '--add', '--cacheinfo', `160000,${git('rev-parse', 'HEAD')},sub`);
  mkdirSync(join(source, 'sub'));
  commit('gitlink');
  assert.match(git('ls-files', '-s', '--', 'sub'), /^160000 /);

  const copy = copyTrackedTreeWithMarker(t, source);

  assert.equal(readFileSync(sentinel, 'utf8'), 'sentinel bytes\n');
  assert.ok(lstatSync(join(copy, HOME_MARKER)).isFile());
  assert.equal(readFileSync(join(copy, HOME_MARKER), 'utf8'), HOME_MARKER_CONTENT);
  assert.equal(readFileSync(join(copy, 'plain.txt'), 'utf8'), 'plain\n');
  assert.equal(existsSync(join(copy, 'sub')), false);
});

test('ANTI-REGRESSION: the path scan reads no file of the Greptile add-on in a tree that does not turn it on, and still reads every other entry', () => {
  const settings = readSettingsHeader('{"version":1,"seats":{},"greptile":false}', SETTINGS_PATH);
  assert.deepEqual(
    scannedEntries(settings, [{ path: '.greptile/config.json' }, { path: 'docs/README.md' }]).map(({ path }) => path),
    ['docs/README.md'],
  );
});
