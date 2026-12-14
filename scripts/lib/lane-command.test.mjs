// lane-command.test.mjs — the lane command: `gate` judges a push to main, every introduced commit against every parent
// and the whole push, with the engine and policy main holds; `verdict` prints the lane, the route, the direct answer
// and the binding as JSON. Every repository here is a temporary one under a hand-written adopter policy, which takes
// settings saves, inert assets and prose directly.
//
// `gate` runs in process with an injected `io.git`, a wrapper over real Git bound to the fixture repository that
// returns spawnSync's result with Buffer output, so a test can fail or truncate any one call. `verdict`, the archive
// and the inherited-variable cases run the real launcher, scripts/lane.mjs, as a child process; the engine-from-main
// case pushes through the real .githooks/pre-push to a scratch bare remote whose main holds a gate over the launcher.
// The command is imported inside each test, so the file lists every test while it is absent.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const LAUNCHER = fileURLToPath(new URL('../lane.mjs', import.meta.url));
const ZERO = '0'.repeat(40);

const POLICY = `${JSON.stringify({
  schema: 1,
  direct: ['settings-save', 'inert-asset', 'prose'],
  settingsSave: 'render',
  assets: ['docs/'],
  reviewAssets: [
    { path: '.agents/herdr-logo.png', maxBytes: 1048576 },
    { path: '.agents/herdr-logo.svg', maxBytes: 1048576 },
  ],
  prose: ['docs/', 'README.md', 'GLOSSARY.md'],
  releaseNotes: [],
  instructionRoots: ['docs/LOCAL-CI.md'],
  citations: [],
}, null, 2)}\n`;

const ADMITTED = { status: 0, stdout: '', stderr: '' };
const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(GIT_.*|NODE_TEST_CONTEXT)$/i.test(key)));

function temporaryDirectory(t) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'lane-command-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

/** A repository whose base commit holds a README, code and the adopter policy. */
function repository(t) {
  const root = temporaryDirectory(t);
  const git = (args, input) => spawnSync('git', args, { cwd: root, env: cleanEnv(), input, maxBuffer: 64 * 1024 * 1024 });
  const command = (...args) => {
    const result = git(args);
    assert.equal(result.status, 0, `${args.join(' ')}: ${result.stderr}`);
    return result.stdout.toString().trim();
  };
  const write = (path, content) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  };
  // A null content deletes the path.
  const commit = (files = {}) => {
    for (const [path, content] of Object.entries(files)) {
      if (content === null) rmSync(join(root, path), { force: true });
      else write(path, content);
    }
    command('add', '--all');
    command('-c', 'commit.gpgSign=false', 'commit', '--allow-empty', '-qm', 'fixture');
    return command('rev-parse', 'HEAD');
  };
  command('init', '-q', '--initial-branch=main');
  command('config', 'user.name', 'Lane command fixture');
  command('config', 'user.email', 'lane@example.invalid');
  const base = commit({ 'README.md': 'baseline\n', 'src/app.js': 'original code\n', '.agents/lane-policy.json': POLICY });
  return { root, git, command, write, commit, base };
}

/** runGate on the two IDs over `git`, with what it wrote to stdout and stderr. */
async function gate(remote, local, git) {
  const { runGate } = await import('./lane/command.mjs');
  let stdout = '';
  let stderr = '';
  const status = await runGate([remote, local], process.env, {
    git,
    stdout: (text) => { stdout += text; },
    stderr: (text) => { stderr += text; },
  });
  return { status, stdout, stderr };
}

function refused(result, reason) {
  assert.equal(result.status, 1, JSON.stringify(result));
  assert.match(result.stderr, reason);
  assert.match(result.stderr, /use the pull request route\./);
  assert.equal(result.stdout, '');
}

/** The launcher run from `cwd`. */
const launch = (cwd, args, env = cleanEnv()) => spawnSync(process.execPath, [LAUNCHER, ...args], { cwd, encoding: 'utf8', env });

/** The Git subcommand of an argument list, past its global options. */
function subcommand(args) {
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === '-c' || args[index] === '-C') index += 1;
    else if (!args[index].startsWith('-')) return args[index];
  }
  return undefined;
}

// existing behaviour
test('default docs route refuses corrupt manifests and failed Git reads', async (t) => {
  const repo = repository(t);
  const head = repo.commit({ 'docs/guide.md': 'guide\n' });
  /** @type {string[][]} */
  const calls = [];
  assert.deepEqual(await gate(repo.base, head, (args, input) => {
    calls.push(args);
    return repo.git(args, input);
  }), ADMITTED);
  for (const args of calls) assert.equal(args[0], '--no-replace-objects', `replacement objects cannot hide history: git ${args.join(' ')}`);
  const commands = new Set(calls.map(subcommand));
  for (const name of ['rev-list', 'diff-tree']) assert.ok(commands.has(name), `the gate runs git ${name}`);
  for (const name of commands) {
    refused(await gate(repo.base, head, (args, input) => {
      const result = repo.git(args, input);
      return subcommand(args) === name ? { ...result, status: 2, stderr: Buffer.from('injected Git failure') } : result;
    }), /injected Git failure/);
  }
  for (const failure of [
    { status: null, error: new Error('output exceeded maxBuffer'), stdout: Buffer.from('docs/guide.md\0'), stderr: Buffer.alloc(0) },
    { status: null, signal: 'SIGTERM', stdout: Buffer.alloc(0), stderr: Buffer.alloc(0) },
  ]) {
    refused(await gate(repo.base, head, () => failure), /Git|git/);
  }
  for (const name of ['rev-list', 'diff-tree', 'rev-parse'].filter((name) => commands.has(name))) {
    refused(await gate(repo.base, head, (args, input) => {
      const result = repo.git(args, input);
      return subcommand(args) === name && result.stdout.length > 0 ? { ...result, stdout: result.stdout.subarray(0, -1) } : result;
    }), /malformed|truncated/);
  }
  for (const [remote, local] of [['', head], ['a'.repeat(39), head], [repo.base, 'z'.repeat(40)], ['a'.repeat(64), head], [repo.base, `${head}\n`]]) {
    refused(await gate(remote, local, () => assert.fail('malformed IDs must refuse before Git')), /object IDs/);
  }
  for (const content of ['{', '{}', JSON.stringify({ canonical: 'owner/repo', entries: [{ path: 'docs/shared.md' }] }), JSON.stringify({ canonical: 'owner/repo', entries: [{ path: '../docs/shared.md', sha256: 'a'.repeat(64) }] })]) {
    repo.command('reset', '-q', '--hard', head);
    const corrupt = repo.commit({ '.agents/factory-manifest.json': content, 'docs/guide.md': 'guide edited\n' });
    refused(await gate(head, corrupt, repo.git), /factory-manifest\.json/);
  }
});

// existing behaviour
test('default docs route refuses hidden code in pushed history', async (t) => {
  const restored = repository(t);
  restored.commit({ 'src/app.js': 'hidden code\n' });
  const restoredHead = restored.commit({ 'src/app.js': 'original code\n', 'docs/guide.md': 'guide\n' });
  refused(await gate(restored.base, restoredHead, restored.git), /src\/app\.js/);

  const renamed = repository(t);
  mkdirSync(join(renamed.root, 'docs'));
  renamed.command('mv', 'src/app.js', 'docs/renamed.md');
  const renamedHead = renamed.commit();
  refused(await gate(renamed.base, renamedHead, renamed.git), /src\/app\.js/);

  const rollback = repository(t);
  rollback.command('checkout', '-qb', 'side');
  rollback.commit({ 'docs/side.md': 'side documentation\n' });
  rollback.command('checkout', 'main');
  const remote = rollback.commit({ 'src/app.js': 'current remote code\n' });
  rollback.command('checkout', 'side');
  rollback.command('-c', 'commit.gpgSign=false', 'merge', '--no-ff', '-s', 'ours', 'main', '-m', 'rollback remote code');
  const rollbackHead = rollback.command('rev-parse', 'HEAD');
  refused(await gate(remote, rollbackHead, rollback.git), /src\/app\.js/);

  const documentation = repository(t);
  documentation.command('checkout', '-qb', 'side');
  documentation.commit({ 'docs/side.md': 'side documentation\n' });
  documentation.command('checkout', 'main');
  documentation.commit({ 'docs/main.md': 'main documentation\n' });
  documentation.command('-c', 'commit.gpgSign=false', 'merge', '--no-ff', 'side', '-m', 'documentation merge');
  documentation.commit();
  const head = documentation.command('rev-parse', 'HEAD');
  assert.deepEqual(await gate(documentation.base, head, documentation.git), ADMITTED);
  const cli = launch(documentation.root, ['gate', documentation.base, head]);
  assert.equal(cli.status, 0, cli.stderr);
  assert.equal(cli.stderr, '');
});

// existing behaviour
test('default docs route requires a clean fast-forward of the checked-out tree', async (t) => {
  const repo = repository(t);
  const head = repo.commit({ 'docs/guide.md': 'guide\n' });
  const run = (remote = repo.base, local = head) => gate(remote, local, repo.git);
  const inheritedGitDir = process.env.GIT_DIR;
  process.env.GIT_DIR = join(repo.root, 'not-a-repository');
  try {
    assert.deepEqual(await run(), ADMITTED, 'the isolated fixture ignores a contaminating inherited Git directory');
  } finally {
    if (inheritedGitDir === undefined) delete process.env.GIT_DIR;
    else process.env.GIT_DIR = inheritedGitDir;
  }
  refused(await run(ZERO, head), /creating main/);
  refused(await run(repo.base, ZERO), /deleting main/);
  refused(await run(head, head), /no new commits/);
  const equivalent = repo.command('-c', 'commit.gpgSign=false', 'commit-tree', `${head}^{tree}`, '-p', head, '-m', 'equivalent tree');
  assert.notEqual(equivalent, head);
  assert.deepEqual(await run(repo.base, equivalent), ADMITTED, 'the checked-out tree may have an equivalent commit ID');
  repo.write('docs/guide.md', 'unstaged change\n');
  refused(await run(), /uncommitted changes/);
  repo.command('add', 'docs/guide.md');
  refused(await run(), /uncommitted changes/);
  repo.write('docs/guide.md', 'guide\n');
  refused(await run(), /uncommitted changes/);
  repo.command('reset', '--hard', repo.base);
  refused(await run(), /not the checked-out content/);
  const divergent = repo.commit({ 'docs/divergent.md': 'divergent documentation\n' });
  refused(await run(head, divergent), /fast-forward/);
  const empty = repo.commit();
  refused(await run(divergent, empty), /no documentation change/);
});

// new behaviour
test("ANTI-REGRESSION lane gate: every introduced commit against every parent and the whole push must be direct and nonempty, refusing a merge that drops main's change and a pair of commits that cancel out", async (t) => {
  const control = repository(t);
  assert.deepEqual(await gate(control.base, control.commit({ 'docs/guide.md': 'guide\n' }), control.git), ADMITTED, 'a prose push');

  const code = repository(t);
  refused(await gate(code.base, code.commit({ 'src/app.js': 'new code\n', 'docs/guide.md': 'guide\n' }), code.git), /lane: refused src\/app\.js: /);

  const hidden = repository(t);
  hidden.commit({ 'src/app.js': 'hidden code\n' });
  const restored = hidden.commit({ 'src/app.js': 'original code\n', 'docs/guide.md': 'guide\n' });
  refused(await gate(hidden.base, restored, hidden.git), /lane: refused src\/app\.js: /);

  // Each commit is prose, but the two cancel out, so the whole push changes nothing on main.
  const cancelled = repository(t);
  cancelled.commit({ 'README.md': 'edited\n' });
  const back = cancelled.commit({ 'README.md': 'baseline\n' });
  const empty = await gate(cancelled.base, back, cancelled.git);
  refused(empty, /no documentation change to admit/);
  assert.ok(empty.stderr.includes('lane: the whole push makes no change on main, so there is no documentation change to admit; use the pull request route.\n'), empty.stderr);

  // Main gains code by the pull request route; the merge keeps the documentation branch's tree and drops it.
  const dropped = repository(t);
  dropped.command('checkout', '-qb', 'side');
  dropped.commit({ 'docs/side.md': 'side documentation\n' });
  dropped.command('checkout', '-q', 'main');
  const mainCode = dropped.commit({ 'src/app.js': 'main code\n' });
  dropped.command('checkout', '-q', 'side');
  dropped.command('-c', 'commit.gpgSign=false', 'merge', '--no-ff', '-s', 'ours', 'main', '-m', 'drop main code');
  refused(await gate(mainCode, dropped.command('rev-parse', 'HEAD'), dropped.git), /lane: refused src\/app\.js: /);

  // A stale documentation branch merged into main after main gained code: against its first parent the merge and the
  // whole push are prose alone, and only the merge against its second parent shows the code.
  const stale = repository(t);
  stale.command('checkout', '-qb', 'side');
  stale.commit({ 'docs/side.md': 'side documentation\n' });
  stale.command('checkout', '-q', 'main');
  const staleMain = stale.commit({ 'src/app.js': 'main code\n' });
  stale.command('-c', 'commit.gpgSign=false', 'merge', '--no-ff', 'side', '-m', 'stale documentation merge');
  const merged = stale.command('rev-parse', 'HEAD');
  assert.equal(stale.command('diff', '--name-only', staleMain, merged), 'docs/side.md');
  refused(await gate(staleMain, merged, stale.git), /lane: refused src\/app\.js: /);
});

// existing behaviour
test('ANTI-REGRESSION lane gate: create, delete, non-fast-forward, a dirty tree and a pushed tree other than HEAD are refused', async (t) => {
  const repo = repository(t);
  const head = repo.commit({ 'docs/guide.md': 'guide\n' });
  const line = (reason) => `lane: ${reason}; use the pull request route.\n`;
  const exactly = async (remote, local, reason) => {
    const result = await gate(remote, local, repo.git);
    refused(result, /lane: /);
    assert.ok(result.stderr.includes(line(reason)), result.stderr);
  };
  assert.deepEqual(await gate(repo.base, head, repo.git), ADMITTED, 'the control');
  await exactly(ZERO, head, 'creating main is never a direct push');
  await exactly(repo.base, ZERO, 'deleting main is never a direct push');
  repo.write('docs/guide.md', 'unstaged change\n');
  await exactly(repo.base, head, 'the working tree has uncommitted changes, so the local checks ran on something else');
  repo.command('checkout', '--', 'docs/guide.md');
  repo.command('reset', '-q', '--hard', repo.base);
  await exactly(repo.base, head, 'the pushed commit is not the checked-out content, so the local checks ran on something else');
  const divergent = repo.commit({ 'docs/divergent.md': 'divergent documentation\n' });
  await exactly(head, divergent, 'the push is not a fast-forward of main');
});

const SETTINGS_PATH = '.agents/factory-settings.json';
const MANIFEST_PATH = '.agents/factory-manifest.json';
const SEAT = '.codex/agents/reviewer.toml';

const seatText = (effort) => [
  'name = "reviewer"',
  'description = "Reviews the change."',
  'model = "gpt-6-luna"',
  `model_reasoning_effort = "${effort}"`,
  'sandbox_mode = "read-only"',
  'developer_instructions = """',
  'Review the change.',
  '"""',
  '',
].join('\n');

const manifestText = () => `${JSON.stringify({
  canonical: 'owner/canonical',
  entries: [{ path: SEAT, sha256: createHash('sha256').update(seatText('high')).digest('hex') }],
}, null, 2)}\n`;

// The base waits at on-screen, so always is a Tier 2 tightening.
const settingsText = (settings = {}) => `${JSON.stringify({ version: 1, seats: {}, waitForOwner: 'on-screen', ...settings }, null, 2)}\n`;

// existing behaviour
test('lane gate: prints setting-only only when every judged diff is a settings save or setting-only seat change', async (t) => {
  const repo = repository(t);
  const main = repo.commit({ [MANIFEST_PATH]: manifestText(), [SEAT]: seatText('high'), [SETTINGS_PATH]: settingsText() });
  const tightened = { [SETTINGS_PATH]: settingsText({ waitForOwner: 'always' }) };

  const save = repo.commit(tightened);
  assert.deepEqual(await gate(main, save, repo.git), { status: 0, stdout: 'setting-only\n', stderr: '' }, 'a settings save');

  repo.command('reset', '-q', '--hard', main);
  const prose = repo.commit({ 'docs/guide.md': 'guide\n' });
  assert.deepEqual(await gate(main, prose, repo.git), ADMITTED, 'a prose push');

  repo.command('reset', '-q', '--hard', main);
  repo.commit(tightened);
  const both = repo.commit({ 'docs/guide.md': 'guide\n' });
  const mixed = await gate(main, both, repo.git);
  assert.deepEqual({ status: mixed.status, stdout: mixed.stdout }, { status: 1, stdout: '' }, 'a settings save, then prose');
});

function executable(path, source) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, source);
  chmodSync(path, 0o755);
}

/** Copies the launcher and every module under scripts/lib, no test file, from this checkout into `target`. */
function copyEngine(target) {
  mkdirSync(join(target, 'scripts'), { recursive: true });
  cpSync(LAUNCHER, join(target, 'scripts/lane.mjs'));
  cpSync(join(ROOT, 'scripts/lib'), join(target, 'scripts/lib'), { recursive: true, filter: (path) => !path.endsWith('.test.mjs') });
}

// new behaviour
test("ANTI-REGRESSION lane gate: the engine and policy come from main's archive, so a push rewriting them is judged by main's", (t) => {
  const root = temporaryDirectory(t);
  const bin = join(root, 'bin');
  executable(join(bin, 'npm'), '#!/bin/sh\nexit 0\n');
  executable(join(root, 'node_modules', '.bin', 'eslint'), '#!/bin/sh\nexit 0\n');
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(GIT_.*|NODE_TEST_CONTEXT|PATH)$/i.test(key)));
  Object.assign(env, {
    PATH: `${bin}${delimiter}${process.env.PATH}`,
    HOME: root,
    GIT_CONFIG_GLOBAL: join(root, 'gitconfig'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@test.dev',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@test.dev',
  });
  const remote = join(root, 'remote.git');
  const repo = join(root, 'repo');
  const run = (cwd, args) => spawnSync('git', args, { cwd, encoding: 'utf8', env });
  const ok = (cwd, args) => {
    const result = run(cwd, args);
    assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
    return result.stdout.trim();
  };
  ok(root, ['init', '-q', '--bare', '-b', 'main', remote]);
  ok(root, ['init', '-q', '-b', 'main', repo]);
  executable(join(repo, '.githooks/pre-push'), readFileSync(join(ROOT, '.githooks/pre-push')));
  executable(join(repo, 'scripts/gates/pre-push-main'), '#!/bin/sh\nexec node scripts/lane.mjs gate "$1" "$2"\n');
  copyEngine(repo);
  mkdirSync(join(repo, '.agents'));
  writeFileSync(join(repo, '.agents/lane-policy.json'), POLICY);
  writeFileSync(join(repo, 'README.md'), 'baseline\n');
  ok(repo, ['add', '-A']);
  ok(repo, ['commit', '-q', '-m', 'seed']);
  ok(repo, ['remote', 'add', 'origin', remote]);
  // Seeded before the hook is armed: creating main is never the gate's route.
  ok(repo, ['push', '-q', 'origin', 'HEAD:main']);
  ok(repo, ['config', 'core.hooksPath', '.githooks']);
  const remoteMain = () => ok(remote, ['rev-parse', 'main']);
  const commit = (files) => {
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(repo, path)), { recursive: true });
      writeFileSync(join(repo, path), content);
    }
    ok(repo, ['add', '-A']);
    ok(repo, ['commit', '-q', '-m', Object.keys(files).join(' ')]);
    return ok(repo, ['rev-parse', 'HEAD']);
  };
  const push = () => run(repo, ['push', 'origin', 'HEAD:main']);

  const prose = commit({ 'README.md': 'edited\n' });
  const admitted = push();
  assert.equal(admitted.status, 0, `the control, a prose push: ${admitted.stderr}`);
  assert.equal(remoteMain(), prose);

  // Every rewritten file admits everything, and the policy takes every kind directly.
  commit({
    'scripts/gates/pre-push-main': '#!/bin/sh\nexit 0\n',
    'scripts/lane.mjs': 'process.exitCode = 0;\n',
    'scripts/lib/lane/classify.mjs': "export const classify = () => ({ lane: 'document', route: 'inert', direct: true, kinds: ['prose'], reasons: [] });\n",
    '.agents/lane-policy.json': POLICY.replace('"direct": [', '"direct": [\n    "seat-setting",').replace('"prose": [', '"prose": [\n    "src/",'),
    'src/app.js': 'code\n',
    'src/notes.md': 'prose only under the pushed policy\n',
  });
  const result = push();
  assert.notEqual(result.status, 0, result.stderr);
  assert.match(result.stderr, /lane: refused scripts\/lane\.mjs: a guard-floor path/);
  assert.match(result.stderr, /lane: refused \.agents\/lane-policy\.json: a guard-floor path/);
  assert.match(result.stderr, /lane: refused src\/app\.js: /);
  assert.match(result.stderr, /lane: refused src\/notes\.md: /, "the pushed policy's own prose location does not admit it; main's policy judges");
  assert.equal(remoteMain(), prose);
});

// new behaviour
test('ANTI-REGRESSION lane: replacement objects, an ignored submodule setting and inherited Git variables other than GIT_DIR and GIT_WORK_TREE never reach the judged diff', (t) => {
  // A replacement makes the pushed code commit read as a documentation commit.
  const replaced = repository(t);
  replaced.command('checkout', '-q', '--detach');
  const documentation = replaced.commit({ 'docs/guide.md': 'guide\n' });
  replaced.command('checkout', '-q', 'main');
  const code = replaced.commit({ 'src/app.js': 'new code\n' });
  replaced.command('replace', code, documentation);
  const replacedResult = launch(replaced.root, ['gate', replaced.base, code]);
  assert.equal(replacedResult.status, 1, replacedResult.stderr);
  assert.match(replacedResult.stderr, /lane: refused src\/app\.js: /);

  // The working tree marks the gitlink ignored, untracked, so only the pushing checkout carries the setting.
  const submodule = repository(t);
  // Staged without `add --all`, which would drop the gitlink; the empty folder is how an uninitialized one checks out.
  mkdirSync(join(submodule.root, 'src/sub'));
  submodule.write('docs/guide.md', 'guide\n');
  submodule.command('update-index', '--add', '--cacheinfo', `160000,${submodule.base},src/sub`);
  submodule.command('add', 'docs/guide.md');
  submodule.command('-c', 'commit.gpgSign=false', 'commit', '-qm', 'gitlink');
  const gitlink = submodule.command('rev-parse', 'HEAD');
  submodule.write('.gitmodules', '[submodule "sub"]\n\tpath = src/sub\n\turl = ./sub\n\tignore = all\n');
  const submoduleResult = launch(submodule.root, ['gate', submodule.base, gitlink]);
  assert.equal(submoduleResult.status, 1, submoduleResult.stderr);
  assert.match(submoduleResult.stderr, /lane: refused src\/sub: /);

  // An inherited index and object directory would make the admitted push read as dirty or unreadable; GIT_DIR and
  // GIT_WORK_TREE, as the hook sets them, name the repository from a working directory outside it.
  const inherited = repository(t);
  const head = inherited.commit({ 'docs/guide.md': 'guide\n' });
  const elsewhere = temporaryDirectory(t);
  mkdirSync(join(elsewhere, 'objects'));
  const inheritedResult = launch(elsewhere, ['gate', inherited.base, head], {
    ...cleanEnv(),
    GIT_DIR: join(inherited.root, '.git'),
    GIT_WORK_TREE: inherited.root,
    GIT_INDEX_FILE: join(elsewhere, 'index'),
    GIT_OBJECT_DIRECTORY: join(elsewhere, 'objects'),
  });
  assert.equal(inheritedResult.status, 0, inheritedResult.stderr);
  assert.equal(inheritedResult.stdout, '');
});

// new behaviour
test('lane: verdict prints its lane, route, direct answer, reasons and binding as JSON, refuses a ref name, and exits 1 on a failed Git read', (t) => {
  const repo = repository(t);
  const notes = repo.commit({ 'docs/team-notes.md': 'notes\n' });
  const head = repo.commit({ 'docs/team-notes.md': 'edited notes\n' });
  // Main gains an instruction linking the notes, which no judged commit holds.
  repo.command('checkout', '-q', notes);
  const main = repo.commit({ 'docs/LOCAL-CI.md': 'Read the [team notes](team-notes.md).\n' });
  repo.command('checkout', '-q', head);
  const policy = createHash('sha256').update(POLICY).digest('hex');
  const verdict = (...args) => launch(repo.root, ['verdict', '--json', ...args]);
  const json = (result) => {
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };

  const plain = json(verdict('--main', notes, '--head', head));
  assert.deepEqual(Object.keys(plain).sort(), ['binding', 'direct', 'kinds', 'lane', 'reasons', 'route']);
  assert.deepEqual(plain, { lane: 'document', route: 'inert', direct: true, kinds: ['prose'], reasons: [], binding: { main: notes, head, policy } });

  const pinned = json(verdict('--main', notes, '--head', head, '--policy-main', notes));
  assert.deepEqual(pinned.binding, { main: notes, head, policy, policyMain: notes });

  const linked = json(verdict('--main', main, '--head', head));
  assert.equal(linked.direct, false);
  assert.ok(linked.reasons.some(({ path, reason }) => path === 'docs/team-notes.md' && reason === 'instruction: docs/LOCAL-CI.md -> docs/team-notes.md'), JSON.stringify(linked.reasons));
  assert.deepEqual(linked.binding, { main, head, policy });

  const reference = verdict('--main', 'main', '--head', head);
  assert.equal(reference.status, 2, reference.stderr);
  assert.equal(reference.stdout, '');

  const unknown = verdict('--main', notes, '--head', 'f'.repeat(40));
  assert.equal(unknown.status, 1, unknown.stderr);
  assert.notEqual(unknown.stderr, '');
  assert.equal(unknown.stdout, '');
});

// new behaviour
test('lane: the engine loads from an archive of scripts/lane.mjs and scripts/lib with no node_modules', (t) => {
  const repo = repository(t);
  const head = repo.commit({ 'docs/guide.md': 'guide\n' });
  const archive = temporaryDirectory(t);
  copyEngine(archive);
  const result = spawnSync(process.execPath, [join(archive, 'scripts/lane.mjs'), 'verdict', '--json', '--main', repo.base, '--head', head, '--repo', repo.root], { cwd: archive, encoding: 'utf8', env: cleanEnv() });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).direct, true);
});

// new behaviour
test('ANTI-REGRESSION lane: an instruction file the lane cannot read, too large or a symlink sends every prose change to code', async (t) => {
  const small = repository(t);
  const smallMain = small.commit({ 'docs/LOCAL-CI.md': 'Run the checks.\n' });
  assert.deepEqual(await gate(smallMain, small.commit({ 'docs/guide.md': 'guide\n' }), small.git), ADMITTED, 'the control, an instruction within the read cap');

  const large = repository(t);
  const largeMain = large.commit({ 'docs/LOCAL-CI.md': `${'a'.repeat(1024 * 1024)}\n` });
  const result = await gate(largeMain, large.commit({ 'docs/guide.md': 'guide\n' }), large.git);
  refused(result, /lane: refused docs\/guide\.md: an instruction file the lane cannot read, too large or a symlink\./);
});

// new behaviour
test('ANTI-REGRESSION lane gate: a failed or malformed Git read at any step refuses the push', async (t) => {
  const repo = repository(t);
  const head = repo.commit({ 'docs/guide.md': 'guide\n' });
  /** @type {number[]} */
  const lengths = [];
  assert.deepEqual(await gate(repo.base, head, (args, input) => {
    const result = repo.git(args, input);
    lengths.push(result.stdout.length);
    return result;
  }), ADMITTED, 'the control');
  // The fault hits exactly one call, counted from the first.
  const faulty = (at, fault) => {
    let call = 0;
    return (args, input) => {
      const result = repo.git(args, input);
      return call++ === at ? fault(result) : result;
    };
  };
  const failed = (result) => ({ ...result, status: 128, stderr: Buffer.from('fatal: injected') });
  const truncated = (result) => ({ ...result, stdout: result.stdout.subarray(0, -1) });
  for (const [at, length] of lengths.entries()) {
    for (const [label, fault] of [['failed', failed], ...(length > 0 ? [['truncated', truncated]] : [])]) {
      const where = `call ${at} ${label}`;
      const result = await gate(repo.base, head, faulty(at, fault));
      assert.equal(result.status, 1, `${where}: ${result.stderr}`);
      assert.match(result.stderr, /^lane: .*use the pull request route\.$/m, where);
      assert.equal(result.stdout, '', where);
    }
  }
});

// new behaviour
test('ANTI-REGRESSION lane: an instruction that reaches a symlink escalates every prose change', (t) => {
  const repo = repository(t);
  // The symlink is staged by its blob, so the fixture needs no file system that honours symlinks.
  repo.write('AGENTS.md', 'Read [the handbook](.agents/handbook.md).\n');
  repo.write('docs/handbook.md', 'handbook\n');
  const link = repo.git(['hash-object', '-w', '--stdin'], '../docs/handbook.md').stdout.toString().trim();
  repo.command('update-index', '--add', '--cacheinfo', `120000,${link},.agents/handbook.md`);
  repo.command('add', 'AGENTS.md', 'docs/handbook.md');
  repo.command('-c', 'commit.gpgSign=false', 'commit', '-qm', 'handbook');
  const main = repo.command('rev-parse', 'HEAD');
  repo.write('docs/handbook.md', 'handbook, edited\n');
  repo.command('add', 'docs/handbook.md');
  repo.command('-c', 'commit.gpgSign=false', 'commit', '-qm', 'edit');
  const head = repo.command('rev-parse', 'HEAD');

  const result = launch(repo.root, ['verdict', '--json', '--main', main, '--head', head]);
  assert.equal(result.status, 0, result.stderr);
  const verdict = JSON.parse(result.stdout);
  assert.notEqual(verdict.lane, 'document', result.stdout);
  assert.equal(verdict.direct, false, result.stdout);
  assert.ok(verdict.reasons.some(({ path }) => path === 'docs/handbook.md'), result.stdout);

  // An extensionless alias is never read either, so it escalates as a Markdown-named link does.
  const alias = repository(t);
  alias.write('AGENTS.md', 'Read [the handbook](.agents/handbook).\n');
  alias.write('docs/handbook.md', 'handbook\n');
  const aliasLink = alias.git(['hash-object', '-w', '--stdin'], '../docs/handbook.md').stdout.toString().trim();
  alias.command('update-index', '--add', '--cacheinfo', `120000,${aliasLink},.agents/handbook`);
  alias.command('add', 'AGENTS.md', 'docs/handbook.md');
  alias.command('-c', 'commit.gpgSign=false', 'commit', '-qm', 'handbook');
  const aliasMain = alias.command('rev-parse', 'HEAD');
  alias.write('docs/handbook.md', 'handbook, edited\n');
  alias.command('add', 'docs/handbook.md');
  alias.command('-c', 'commit.gpgSign=false', 'commit', '-qm', 'edit');
  const aliasHead = alias.command('rev-parse', 'HEAD');

  const aliased = launch(alias.root, ['verdict', '--json', '--main', aliasMain, '--head', aliasHead]);
  assert.equal(aliased.status, 0, aliased.stderr);
  const aliasVerdict = JSON.parse(aliased.stdout);
  assert.equal(aliasVerdict.direct, false, aliased.stdout);
  assert.ok(
    aliasVerdict.reasons.some(({ path, reason }) => path === 'docs/handbook.md' && reason === 'an instruction file the lane cannot read, too large or a symlink'),
    aliased.stdout,
  );
});

// new behaviour
test('ANTI-REGRESSION lane verdict: an inherited GIT_DIR never redirects the judged repository', (t) => {
  const repo = repository(t);
  const head = repo.commit({ 'docs/guide.md': 'guide\n' });
  const other = repository(t);
  const args = ['verdict', '--json', '--main', repo.base, '--head', head, '--repo', repo.root];

  const plain = launch(repo.root, args);
  assert.equal(plain.status, 0, plain.stderr);
  const redirected = launch(repo.root, args, { ...cleanEnv(), GIT_DIR: join(other.root, '.git') });
  assert.equal(redirected.status, 0, redirected.stderr);
  assert.deepEqual(JSON.parse(redirected.stdout), JSON.parse(plain.stdout));
});

// new behaviour
test('lane gate: a refused path holding a newline prints one escaped line', async (t) => {
  const repo = repository(t);
  const path = 'docs/a\nb.md';
  // Staged by its blob, so the fixture needs no file system that admits a newline in a name; Git for Windows refuses
  // such an index path while core.protectNTFS is on.
  const blob = repo.git(['hash-object', '-w', '--stdin'], 'note\n').stdout.toString().trim();
  repo.command('-c', 'core.protectNTFS=false', 'update-index', '--add', '--cacheinfo', `100644,${blob},${path}`);
  repo.command('-c', 'commit.gpgSign=false', 'commit', '-qm', 'newline');
  const head = repo.command('rev-parse', 'HEAD');

  const result = await gate(repo.base, head, repo.git);
  refused(result, /lane: refused/);
  assert.ok(result.stderr.includes(JSON.stringify(path).slice(1, -1)), result.stderr);
  for (const line of result.stderr.split('\n').filter(Boolean)) assert.match(line, /^lane: /, `a raw newline splits a refusal: ${JSON.stringify(result.stderr)}`);

  // An instruction the push introduces, whose name holds a newline, links a prose file the push changes: the chain
  // that refuses the prose file names it, and stays on one line.
  const chained = repository(t);
  const instruction = '.agents/a\nb.md';
  const linking = chained.git(['hash-object', '-w', '--stdin'], 'Read [the guide](docs/guide.md).\n').stdout.toString().trim();
  chained.command('-c', 'core.protectNTFS=false', 'update-index', '--add', '--cacheinfo', `100644,${linking},${instruction}`);
  chained.write('docs/guide.md', 'guide\n');
  chained.command('add', 'docs/guide.md');
  chained.command('-c', 'commit.gpgSign=false', 'commit', '-qm', 'linked');
  const chainedHead = chained.command('rev-parse', 'HEAD');

  const chainResult = await gate(chained.base, chainedHead, chained.git);
  refused(chainResult, /lane: refused docs\/guide\.md: instruction: /);
  assert.ok(chainResult.stderr.includes(JSON.stringify(instruction).slice(1, -1)), chainResult.stderr);
  for (const line of chainResult.stderr.split('\n').filter(Boolean)) {
    assert.match(line, /^lane: /, `a raw newline in an instruction chain splits a refusal: ${JSON.stringify(chainResult.stderr)}`);
  }
});
