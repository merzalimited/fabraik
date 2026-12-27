// candidate.test.mjs — the wire proofs of the composer, scripts/gates/candidate.mjs, which lays the installed layout
// from src/ into a disposable tree and runs a named check there.
// Run: node --test scripts/gates/candidate.test.mjs
//
// The oracles are the manifest's fingerprints and modes and the path lists written by hand below. Nothing here imports
// the composer or a module it uses, so a wrong mapping there cannot agree with itself here.
//
// Price tag: one shared local clone of this repository and small fixture repositories, with up to seven candidate
// runs for file selection and seven for the other checks that install with npm. No dependencies or network.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const CHECKOUT = fileURLToPath(new URL('../..', import.meta.url));
const COMPOSER = 'scripts/gates/candidate.mjs';
// What the composer loads: the layout rule, and the shared modules that rule's file imports.
const COMPOSER_MODULES = [
  'scripts/lib/factory-commit.mjs',
  'scripts/lib/test-workers.mjs',
  ...['check-agents.mjs', 'factory-sync.mjs', 'posix-shell.mjs', 'runtimes.mjs', 'seat-settings.mjs'].map((name) => `src/scripts/lib/${name}`),
];
const MANIFEST = '.agents/factory-manifest.json';
const WINDOWS = process.platform === 'win32';
const REGION_START = '<!-- factory-shared:start -->\n';
const REGION_END = '<!-- factory-shared:end -->\n';
// The installed paths this repository tracks, each equal to its source, AGENTS.md by its region alone.
const RETAINED = [
  'AGENTS.md',
  'CLAUDE.md',
  '.claude/settings.json',
  '.codex/hooks.json',
  '.agents/plugins/fabraik-guard/hooks.json',
  '.agents/plugins/fabraik-guard/plugin.json',
  '.githooks/pre-push',
  '.githooks/pre-commit',
  '.githooks/pre-merge-commit',
  '.githooks/.gitattributes',
];

const hash = (data) => createHash('sha256').update(data).digest('hex');
const region = (body) => `${REGION_START}${body}${REGION_END}`;
const sourceOf = (path) => `src/${path.startsWith('.claude/skills/') ? path.replace('.claude/', '.agents/') : path}`;
const said = ({ status, stdout, stderr }) => `exit ${status}\n${stdout}\n${stderr}`;

function put(root, path, data) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), data);
}

// A scratch folder holding the repository under test and a temporary root of its own. The environment drops Git's and
// npm's inherited variables, which would point a fixture at the repository or the settings the suite runs under, and
// the Actions marker, so a run in continuous integration starts from the same state as one on a contributor's machine.
function scratch(t) {
  const base = mkdtempSync(join(realpathSync(tmpdir()), 'fabraik-candidate-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const repo = join(base, 'repo');
  const temporary = join(base, 'private-temporary-root');
  mkdirSync(temporary);
  /** @type {Record<string, string | undefined>} */
  const env = {
    ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(?:GIT_.*|npm_config_.*|GITHUB_ACTIONS|TMPDIR|TMP|TEMP)$/i.test(name))),
    GIT_CONFIG_GLOBAL: join(base, 'absent-git-config'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
    TMPDIR: temporary,
    TMP: temporary,
    TEMP: temporary,
    // npm's own compile cache would otherwise stay behind in the temporary root.
    NODE_DISABLE_COMPILE_CACHE: '1',
    npm_config_cache: join(base, 'npm-cache'),
    npm_config_userconfig: join(base, 'absent-npmrc'),
    npm_config_audit: 'false',
    npm_config_update_notifier: 'false',
  };
  /** @param {string[]} args */
  const git = (...args) => {
    const result = spawnSync('git', args, { cwd: existsSync(repo) ? repo : base, encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 });
    assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
    return result.stdout;
  };
  const commit = () => {
    git('add', '--all');
    git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '-m', 'Fixture');
  };
  // Commits the working copy of the composer, the one being edited, into the repository under test.
  const addComposer = (modules = COMPOSER_MODULES) => {
    for (const path of [COMPOSER, ...modules]) {
      assert.ok(existsSync(join(CHECKOUT, path)), `${path} does not exist`);
      mkdirSync(dirname(join(repo, path)), { recursive: true });
      copyFileSync(join(CHECKOUT, path), join(repo, path));
    }
    if (git('status', '--porcelain') !== '') commit();
  };
  /** @param {string[]} args @param {Record<string, string | undefined>} [overrides] */
  const candidate = (args, overrides = {}) =>
    spawnSync(process.execPath, [join(repo, COMPOSER), ...args], { cwd: repo, encoding: 'utf8', env: { ...env, ...overrides } });
  const index = () => git('ls-files', '--stage', '-z').split('\0').filter(Boolean);
  return { base, repo, temporary, env, git, commit, addComposer, candidate, index };
}

// A small repository of a manifest, the source of each entry and the given other files. An entry with `region` holds
// its text between the marker lines; `source: false` leaves an entry's source out.
/**
 * @param {import('node:test').TestContext} t
 * @param {{ path: string, text: string, region?: boolean, source?: boolean }[]} entries
 * @param {Record<string, string>} [files]
 */
function smallRepository(t, entries, files = {}) {
  const world = scratch(t);
  world.git('init', '--quiet', world.repo);
  for (const entry of entries) {
    if (entry.source !== false) put(world.repo, sourceOf(entry.path), entry.region ? region(entry.text) : entry.text);
  }
  const recorded = entries.map((entry) => ({ path: entry.path, ...(entry.region ? { region: 'factory-shared' } : {}), sha256: hash(entry.text) }));
  put(world.repo, MANIFEST, `${JSON.stringify({ canonical: 'example/factory', entries: recorded }, null, 2)}\n`);
  for (const [path, text] of Object.entries(files)) put(world.repo, path, text);
  world.commit();
  world.addComposer();
  return world;
}

// A package with the given scripts and no dependency, as npm's install command needs it.
function packageFiles(scripts) {
  const pkg = { name: 'fixture', version: '1.0.0' };
  return {
    'package.json': JSON.stringify({ ...pkg, private: true, scripts }),
    'package-lock.json': JSON.stringify({ ...pkg, lockfileVersion: 3, requires: true, packages: { '': pkg } }),
  };
}

// A small repository whose one check, `run probe`, is the given module. `reported` runs the check, which writes JSON to
// the file its argument names, outside every tree, and returns what it wrote.
/** @param {import('node:test').TestContext} t @param {string} probe @param {Record<string, string>} [files] */
function probedRepository(t, probe, files = {}) {
  const world = smallRepository(t, [{ path: 'docs/shared.md', text: 'shared\n' }], {
    '.gitignore': 'node_modules\n',
    'probe.mjs': probe,
    ...packageFiles({ 'tree:probe': 'node probe.mjs' }),
    ...files,
  });
  const reportFile = join(world.base, 'report.json');
  /** @param {Record<string, string | undefined>} [overrides] */
  const reported = (overrides) => {
    const run = world.candidate(['run', 'probe', reportFile], overrides);
    assert.equal(run.status, 0, said(run));
    return JSON.parse(readFileSync(reportFile, 'utf8'));
  };
  return { ...world, reported };
}

// Everything under a folder but Git's own directories: each path with its mode and its bytes or link target. A link is
// read, never followed.
function treeOf(root) {
  const tree = {};
  const visit = (folder, prefix) => {
    for (const name of readdirSync(folder).sort()) {
      if (name === '.git') continue;
      const path = join(folder, name);
      const stat = lstatSync(path);
      const held = stat.isSymbolicLink() ? `link ${readlinkSync(path)}` : stat.isDirectory() ? 'folder' : hash(readFileSync(path));
      tree[`${prefix}${name}`] = `${(stat.mode & 0o777).toString(8)} ${held}`;
      if (stat.isDirectory()) visit(path, `${prefix}${name}/`);
    }
  };
  visit(root, '');
  return tree;
}

// Composes in place and asserts a refusal that names `named` and left the whole scratch folder and the index alone.
function assertRefused({ base, candidate, index }, named, overrides, message) {
  const before = { tree: treeOf(base), index: index() };
  const refused = candidate(['here'], overrides);
  assert.equal(refused.status, 2, `${message}: ${said(refused)}`);
  assert.ok(refused.stderr.includes(named), `${message}: the refusal names ${named}: ${said(refused)}`);
  assert.deepEqual({ tree: treeOf(base), index: index() }, before, `${message}: nothing is written`);
}

const IN_ACTIONS = { GITHUB_ACTIONS: 'true' };
// A suite run inside this one would otherwise find Node's test context and decline to run its files.
const OUTSIDE_TEST_RUN = { NODE_TEST_CONTEXT: undefined };

// new behaviour
test('candidate: the composed tree holds exactly the installed layout, bytes and modes', (t) => {
  const { repo, git, commit, addComposer, candidate, index } = scratch(t);
  git('clone', '--quiet', '--shared', '--no-tags', '--template=', CHECKOUT, repo);
  const { entries } = JSON.parse(readFileSync(join(repo, MANIFEST), 'utf8'));
  for (const { path } of entries) if (!RETAINED.includes(path)) rmSync(join(repo, path), { force: true });
  const own = '# Example\n\nThis repository\'s own text.\n';
  const shared = readFileSync(join(repo, 'src/AGENTS.md'), 'utf8').split(REGION_START)[1].split(REGION_END)[0];
  put(repo, 'AGENTS.md', `${own}\n${region(shared)}`);
  commit();
  addComposer([]);
  const trackedPaths = () => git('ls-files', '-z').split('\0').filter(Boolean);
  const before = trackedPaths();
  const installed = entries.map(({ path }) => path);
  assert.deepEqual(installed.filter((path) => before.includes(path)).sort(), [...RETAINED].sort(), 'only the retained files stand at an installed path');
  put(repo, 'stray.txt', 'never staged\n');

  const composed = candidate(['here'], IN_ACTIONS);
  assert.equal(composed.status, 0, said(composed));

  assert.deepEqual(trackedPaths().sort(), [...new Set([...before, ...installed])].sort());
  assert.equal(git('diff', '--name-only'), '', 'the index holds the bytes and modes on disk');
  const modes = new Map(index().map((line) => [line.slice(line.indexOf('\t') + 1), line.slice(0, 6)]));
  const wrong = entries.filter((entry) => {
    const data = readFileSync(join(repo, entry.path));
    const recorded = entry.region ? data.toString('utf8').split(REGION_START)[1]?.split(REGION_END)[0] ?? '' : data;
    return hash(recorded) !== entry.sha256 || modes.get(entry.path) !== (entry.executable ? '100755' : '100644');
  });
  assert.deepEqual(wrong.map(({ path }) => path), [], 'every entry holds its recorded bytes and mode');
  const [head, rest, ...moreStarts] = readFileSync(join(repo, 'AGENTS.md'), 'utf8').split(REGION_START);
  const [, tail, ...moreEnds] = rest.split(REGION_END);
  assert.deepEqual([...moreStarts, ...moreEnds], [], 'AGENTS.md holds one shared region');
  assert.equal(`${head}${tail}`.trim(), own.trim(), 'AGENTS.md keeps its own text and gains only the region');
});

// new behaviour
test('candidate: refuses a manifest path that is absolute, escapes the tree or crosses a symlink, before any write', (t) => {
  const first = { path: 'docs/first.md', text: 'first\n' };
  const hostile = 'hostile\n';
  // Each hostile source exists where the plain `src/` join finds it, so a missing source cannot be the refusal.
  const climbing = { 'escaped.txt': hostile };
  for (const path of ['../escaped.txt', 'docs/../../escaped.txt']) {
    const world = smallRepository(t, [first, { path, text: hostile, source: false }], climbing);
    assertRefused(world, path, IN_ACTIONS, `escaping path ${path}`);
  }

  const outsideOf = ({ base }) => join(base, 'outside');
  const absolute = smallRepository(t, [first]);
  const target = join(outsideOf(absolute), 'absolute.txt').replaceAll('\\', '/');
  mkdirSync(outsideOf(absolute));
  // Windows can hold no folder named for a drive under src/, so there the hostile source stays absent.
  if (!WINDOWS) put(absolute.repo, `src${target}`, hostile);
  const manifest = JSON.parse(readFileSync(join(absolute.repo, MANIFEST), 'utf8'));
  manifest.entries.push({ path: target, sha256: hash(hostile) });
  put(absolute.repo, MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
  absolute.commit();
  assertRefused(absolute, target, IN_ACTIONS, 'absolute path');

  // A junction needs no privilege on Windows, and the type is ignored elsewhere. A dangling link reads as a free path
  // to a check that follows it, and a write through it creates the target.
  for (const [path, link, pointsAt] of [['linked/escaped.txt', 'linked', '.'], ['dangling', 'dangling', 'created']]) {
    const world = smallRepository(t, [first, { path, text: hostile }]);
    mkdirSync(outsideOf(world));
    symlinkSync(join(outsideOf(world), pointsAt), join(world.repo, link), 'junction');
    assertRefused(world, path, IN_ACTIONS, `symlink at ${link}`);
    assert.deepEqual(readdirSync(outsideOf(world)), [], `symlink at ${link}: nothing appears in its target`);
  }
});

// new behaviour
test('candidate: refuses a held installed file that differs from its source, the retained root files included', (t) => {
  const shared = (path) => `# shared ${path}\n`;
  const owned = (path) => `# owned ${path}\n`;
  // The first stands beside the hook files, so a rule that admits their whole folder replaces it.
  const contested = ['.githooks/README.md', 'docs/guide.md'];
  const entries = [...RETAINED, 'docs/same.md', ...contested].map((path) => ({ path, text: shared(path), region: path === 'AGENTS.md' }));
  const around = (body) => `# Example\n\n${region(body)}\n## Own section\n`;
  const files = { ...Object.fromEntries(RETAINED.map((path) => [path, shared(path)])), 'AGENTS.md': around(shared('AGENTS.md')), 'docs/same.md': shared('docs/same.md') };
  const world = smallRepository(t, entries, files);
  // Each case holds exactly one corruption while the composer runs, then puts the file back.
  const refusedWith = (path, corrupted, restored) => {
    put(world.repo, path, corrupted);
    world.commit();
    assertRefused(world, path, IN_ACTIONS, `differing file ${path}`);
    if (restored === undefined) rmSync(join(world.repo, path));
    else put(world.repo, path, restored);
    world.commit();
  };
  for (const path of contested) refusedWith(path, owned(path));
  refusedWith('.githooks/pre-push', owned('.githooks/pre-push'), files['.githooks/pre-push']);
  refusedWith('AGENTS.md', around('stale\n'), files['AGENTS.md']);

  const composed = world.candidate(['here'], IN_ACTIONS);
  assert.equal(composed.status, 0, said(composed));
  for (const { path, text } of entries) {
    assert.equal(readFileSync(join(world.repo, path), 'utf8'), path === 'AGENTS.md' ? around(text) : text, path);
  }
  assert.equal(world.git('diff', '--name-only'), '', 'the composed files are staged');
});

// new behaviour
test('candidate: `here` refuses outside GitHub Actions', (t) => {
  const world = smallRepository(t, [{ path: 'docs/first.md', text: 'first\n' }]);
  for (const value of [undefined, '', '1']) {
    assertRefused(world, 'GITHUB_ACTIONS', { GITHUB_ACTIONS: value }, `GITHUB_ACTIONS ${JSON.stringify(value) ?? 'absent'}`);
  }
});

// new behaviour
test('candidate: a failing command fails the run and leaves the worktree unchanged', (t) => {
  const skill = { path: '.claude/skills/example/SKILL.md', text: 'skill\n' };
  const world = smallRepository(t, [{ path: 'docs/shared.md', text: 'committed\n' }, skill], {
    '.gitignore': 'node_modules\nignored.txt\n',
    'removed.txt': 'deleted on disk\n',
    ...packageFiles({ prepare: 'node -p 0 > prepared.txt', 'tree:fails': 'node probe.mjs 7', 'tree:passes': 'node probe.mjs 0' }),
  });
  const { base, repo, temporary, git, commit, candidate, index } = world;
  // The check records what it found in a file outside every tree, then exits as its argument says.
  const reportFile = join(base, 'report.json');
  const looked = ['docs/shared.md', '.claude/skills/example/SKILL.md', 'untracked.txt', 'removed.txt', 'ignored.txt', 'node_modules/contributor.txt', 'prepared.txt'];
  put(repo, 'probe.mjs', `import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const held = Object.fromEntries(${JSON.stringify(looked)}.map((path) => [path, existsSync(path) ? readFileSync(path, 'utf8') : null]));
writeFileSync(${JSON.stringify(reportFile)}, JSON.stringify({ cwd: process.cwd(), held }));
process.exitCode = Number(process.argv[2]);
`);
  commit();
  // The index, the disk and the commit each hold a different source, so only a copy of the disk reads 'on disk'.
  put(repo, 'src/docs/shared.md', 'staged\n');
  git('add', 'src/docs/shared.md');
  put(repo, 'src/docs/shared.md', 'on disk\n');
  put(repo, 'untracked.txt', 'untracked\n');
  put(repo, 'ignored.txt', 'ignored\n');
  put(repo, 'node_modules/contributor.txt', 'the contributor\'s own install\n');
  rmSync(join(repo, 'removed.txt'));
  const before = { tree: treeOf(repo), index: index() };

  for (const [name, status] of /** @type {[string, number][]} */ ([['fails', 7], ['passes', 0]])) {
    const run = candidate(['run', name]);
    assert.equal(run.status, status, `${name}: ${said(run)}`);
    assert.ok(existsSync(reportFile), `${name}: the check ran: ${said(run)}`);
    const { cwd, held } = JSON.parse(readFileSync(reportFile, 'utf8'));
    rmSync(reportFile);
    assert.ok(cwd.split(/[\\/]/).includes('private-temporary-root'), `${name}: the check ran in a temporary tree, not ${cwd}`);
    assert.deepEqual(held, {
      'docs/shared.md': 'on disk\n',
      '.claude/skills/example/SKILL.md': 'skill\n',
      'untracked.txt': 'untracked\n',
      'removed.txt': null,
      'ignored.txt': null,
      'node_modules/contributor.txt': null,
      'prepared.txt': null,
    }, `${name}: the check saw the composed worktree`);
    assert.deepEqual(readdirSync(temporary), [], `${name}: the temporary folder is gone`);
    assert.deepEqual({ tree: treeOf(repo), index: index() }, before, `${name}: the worktree and index are unchanged`);
  }
});

// new behaviour
test('candidate: a worktree symlink is copied as a link, to a file, to a folder or to nothing', (t) => {
  const links = { 'to-file': 'file.txt', 'to-folder': 'folder', 'to-nothing': 'absent' };
  const world = probedRepository(t, `import { lstatSync, readlinkSync, writeFileSync } from 'node:fs';
const found = ${JSON.stringify(Object.keys(links))}.map((path) => [path, lstatSync(path).isSymbolicLink() ? readlinkSync(path) : 'not a link']);
writeFileSync(process.argv[2], JSON.stringify(Object.fromEntries(found)));
`, { 'file.txt': 'file\n', 'folder/inside.txt': 'inside\n' });
  try {
    for (const [path, target] of Object.entries(links)) symlinkSync(target, join(world.repo, path), path === 'to-folder' ? 'dir' : 'file');
  } catch (error) {
    if (!WINDOWS || /** @type {NodeJS.ErrnoException} */ (error).code !== 'EPERM') throw error;
    t.skip('this Windows account may not create symlinks (EPERM)');
    return;
  }
  world.commit();
  // The link type shows only on Windows, so a preload records the third argument of each symlinkSync call the composer makes.
  const calls = join(world.base, 'symlink-calls.jsonl');
  const preload = join(world.base, 'record-symlinks.mjs');
  writeFileSync(preload, `import fs, { appendFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { basename } from 'node:path';
const symlinkSync = fs.symlinkSync;
fs.symlinkSync = (target, path, type) => {
  appendFileSync(${JSON.stringify(calls)}, JSON.stringify([basename(String(path)), type]) + '\\n');
  return symlinkSync(target, path, type);
};
syncBuiltinESMExports();
`);

  assert.deepEqual(world.reported({ NODE_OPTIONS: `--import=${pathToFileURL(preload).href}` }), links);
  const types = Object.fromEntries(readFileSync(calls, 'utf8').trim().split('\n').map((line) => JSON.parse(line)).filter(([name]) => name in links));
  assert.deepEqual(types, { 'to-file': 'file', 'to-folder': 'dir', 'to-nothing': 'file' });
});

// Whether the process is listed, as one that has ended still is until the system reaps it.
function isListed(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'ESRCH') throw error;
    return false;
  }
}

// new behaviour. The time limit only ends a run that would otherwise wait for ever.
test('candidate: an interrupt ends the check and removes the temporary folder', {
  skip: WINDOWS && 'a signal there ends the process without running its handler',
  timeout: 120_000,
}, async (t) => {
  /** @type {import('node:child_process').ChildProcessWithoutNullStreams | undefined} */
  let composer;
  let check = 0;
  // Registered before the scratch folder's own cleanup, so nothing still writes there when it is removed.
  t.after(() => {
    composer?.kill('SIGKILL');
    if (check && isListed(check)) process.kill(check, 'SIGKILL');
  });
  // The check waits until it is ended, or until the scratch folder is gone where this test never learned its process id.
  const { base, repo, temporary, env, index } = probedRepository(t, `import { existsSync } from 'node:fs';
setInterval(() => { if (!existsSync(process.argv[2])) process.exit(); }, 100);
console.log('started ' + process.pid);
`);
  const before = { tree: treeOf(repo), index: index() };

  const running = composer = spawn(process.execPath, [join(repo, COMPOSER), 'run', 'probe', base], { cwd: repo, env });
  let output = '';
  check = await new Promise((settle, reject) => {
    for (const stream of [running.stdout, running.stderr]) {
      stream.setEncoding('utf8').on('data', (chunk) => {
        output += chunk;
        const started = /^started (\d+)\n/m.exec(output);
        if (started) settle(Number(started[1]));
      });
    }
    running.once('error', reject);
    running.once('close', (code, signal) => reject(new Error(`the composer ended before its check started: ${code ?? signal}\n${output}`)));
  });
  assert.equal(readdirSync(temporary).length, 1, 'the check runs in a temporary folder');

  const ended = once(running, 'exit');
  running.kill('SIGINT');
  assert.deepEqual(await ended, [130, null], output);
  for (let waited = 0; waited < 10_000 && isListed(check); waited += 50) await sleep(50);
  assert.equal(isListed(check), false, 'the check has ended');
  assert.deepEqual(readdirSync(temporary), [], 'the temporary folder is gone');
  assert.deepEqual({ tree: treeOf(repo), index: index() }, before, 'the worktree and index are unchanged');
});

// new behaviour
test('candidate: a check cannot reach the contributor\'s installed packages', (t) => {
  const world = probedRepository(t, `import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const said = (tool) => spawnSync(tool, { shell: true, encoding: 'utf8' }).stdout.trim();
writeFileSync(process.argv[2], JSON.stringify({ installed: said('installed-tool'), ordinary: said('ordinary-tool') }));
`);
  const folders = { 'installed-tool': join(world.repo, 'node_modules', '.bin'), 'ordinary-tool': join(world.base, 'ordinary') };
  for (const [tool, folder] of Object.entries(folders)) {
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, WINDOWS ? `${tool}.cmd` : tool), WINDOWS ? '@echo ran\r\n' : '#!/bin/sh\necho ran\n', { mode: 0o755 });
  }
  // Windows may spell the variable Path, and a second spelling would leave which one counts to the system.
  const name = Object.keys(world.env).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH';
  const path = [...Object.values(folders), world.env[name]].join(delimiter);

  assert.deepEqual(world.reported({ [name]: path }), { installed: '', ordinary: 'ran' });
});

// A check file of the worker-count fixture. It marks itself live, waits until `target` files are live or every one of
// the `total` files has been live and finished, keeps sampling the live count for a further half second so a runner
// that starts more files than the target is seen, records the most it saw live, then marks itself done. The ceiling
// fails a run that no worker count could satisfy, so a wrong count never waits for ever.
const barrierCheck = (marks, target, total) => `import { mkdirSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const [live, done, seen] = ['live', 'done', 'seen'].map((name) => join(${JSON.stringify(marks)}, name));
for (const folder of [live, done, seen]) mkdirSync(folder, { recursive: true });
const me = String(process.pid);
writeFileSync(join(live, me), '');
let most = 0;
const started = Date.now();
for (;;) {
  const [alive, finished] = [readdirSync(live).length, readdirSync(done).length];
  most = Math.max(most, alive);
  if (alive >= ${target} || alive + finished === ${total}) break;
  if (Date.now() - started > 20_000) throw new Error('the barrier was never met: ' + alive + ' live, ' + finished + ' done');
  await new Promise((settle) => setTimeout(settle, 10));
}
const held = Date.now();
while (Date.now() - held < 500) {
  most = Math.max(most, readdirSync(live).length);
  await new Promise((settle) => setTimeout(settle, 10));
}
writeFileSync(join(seen, me), String(most));
renameSync(join(live, me), join(done, me));
`;

// new behaviour. The time limit only ends a run that would otherwise wait for ever.
test('candidate: a test suite runs the worker count FABRAIK_TEST_CONCURRENCY names, placed before its file pattern', { timeout: 120_000 }, (t) => {
  // Never 2, the fixture command's own count, and never Node's default of one fewer than the processors.
  const workers = availableParallelism() - 1 === 3 ? 4 : 3;
  const files = workers + 1;
  const world = smallRepository(t, [{ path: 'docs/shared.md', text: 'shared\n' }], {
    '.gitignore': 'node_modules\n',
    ...packageFiles({ 'tree:test:scripts': 'node --test --test-concurrency=2 "checks/*.test.mjs"' }),
  });
  const marks = join(world.base, 'marks');
  for (let n = 0; n < files; n += 1) put(world.repo, `checks/c${n}.test.mjs`, barrierCheck(marks, workers, files));
  world.commit();
  const mostAtOnce = () => readdirSync(join(marks, 'seen')).map((name) => Number(readFileSync(join(marks, 'seen', name), 'utf8')));
  // A preload records the arguments of the Node test runner, the one process whose own options include --test. It is CommonJS
  // and loaded by --require because the runner process does not run an --import preload.
  const runners = join(world.base, 'runners.jsonl');
  const preload = join(world.base, 'record-runner.cjs');
  writeFileSync(preload, `if (process.execArgv.includes('--test')) require('node:fs').appendFileSync(${JSON.stringify(runners)}, JSON.stringify([...process.execArgv, ...process.argv.slice(1)]) + '\\n');
`);
  const recorded = { NODE_OPTIONS: `--require=${preload}` };
  const runnerArguments = () => readFileSync(runners, 'utf8').trim().split('\n').map((line) => JSON.parse(line));

  const scripts = world.candidate(['run', 'test:scripts'], { ...OUTSIDE_TEST_RUN, ...recorded, FABRAIK_TEST_CONCURRENCY: String(workers) });
  assert.equal(scripts.status, 0, said(scripts));
  assert.deepEqual(runnerArguments(), [['--test', `--test-concurrency=${workers}`, 'checks/*.test.mjs']], said(scripts));
  assert.equal(mostAtOnce().length, files, `every check file ran: ${said(scripts)}`);
  assert.equal(Math.max(...mostAtOnce()), workers, `${workers} files ran at once: ${said(scripts)}`);
  assert.ok(scripts.stderr.includes(`candidate: tree:test:scripts runs up to ${workers} test files at once (FABRAIK_TEST_CONCURRENCY=${workers})`), said(scripts));

  put(world.repo, 'package.json', packageFiles({
    'tree:test:scripts': 'node --test --test-concurrency=2 "checks/*.test.mjs"',
    'tree:test:installed': 'node --test --test-concurrency=2 "checks/*.test.mjs"',
  })['package.json']);
  world.commit();
  rmSync(marks, { recursive: true });
  rmSync(runners);
  const installed = world.candidate(['run', 'test:installed'], { ...OUTSIDE_TEST_RUN, ...recorded, FABRAIK_TEST_CONCURRENCY: String(2 * workers) });
  assert.equal(installed.status, 0, said(installed));
  assert.deepEqual(runnerArguments(), [['--test', `--test-concurrency=${workers}`, 'checks/*.test.mjs']], said(installed));
  assert.equal(mostAtOnce().length, files, `every check file ran: ${said(installed)}`);
  assert.equal(Math.max(...mostAtOnce()), workers, `${workers} files ran at once: ${said(installed)}`);
  assert.ok(installed.stderr.includes(`candidate: tree:test:installed runs up to ${workers} test files at once (FABRAIK_TEST_CONCURRENCY=${2 * workers})`), said(installed));
});

// Mark module loads separately from test bodies so a name filter cannot hide an extra file.
function suiteRepository(t) {
  const probe = `import { writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { test } from 'node:test';
const mark = (suffix) => writeFileSync(join(process.env.CANDIDATE_MARKS, basename(import.meta.filename, '.test.mjs') + suffix), '');
mark('');
test('match', () => mark('-match'));
test('other', () => mark('-other'));
`;
  const world = smallRepository(t, [{ path: 'scripts/lib/composed.test.mjs', text: probe }], {
    ...packageFiles({
      'tree:test:scripts': 'node --test --test-concurrency=2 "scripts/lib/*.test.mjs"',
      'tree:test:installed': 'node --test --test-concurrency=2 "scripts/integration/*.test.mjs"',
    }),
    'scripts/lib/first.test.mjs': probe,
    'scripts/lib/second.test.mjs': probe,
    'scripts/integration/install.test.mjs': probe,
    'scripts/integration/update.test.mjs': probe,
  });
  const run = (suite, ...args) => {
    const marks = mkdtempSync(join(world.base, 'marks-'));
    const result = world.candidate(['run', suite, ...args], { ...OUTSIDE_TEST_RUN, CANDIDATE_MARKS: marks, FABRAIK_TEST_CONCURRENCY: '8' });
    return { ...result, marks: readdirSync(marks).sort() };
  };
  return { repo: world.repo, run };
}

// new behaviour
test('candidate: explicit files replace the suite glob and flags alone keep every file', (t) => {
  const { run } = suiteRepository(t);
  const scripts = run('test:scripts', 'scripts/lib/first.test.mjs', 'scripts/lib/composed.test.mjs');
  assert.equal(scripts.status, 0, said(scripts));
  assert.deepEqual(scripts.marks, ['composed', 'composed-match', 'composed-other', 'first', 'first-match', 'first-other'],
    `selected first and composed, observed ${scripts.marks.join(', ')}`);
  assert.ok(scripts.stderr.includes('runs up to 8 test files at once (FABRAIK_TEST_CONCURRENCY=8)'), said(scripts));

  const filter = ['--test-name-pattern', '^match$'];
  const installed = run('test:installed', ...filter, 'scripts/integration/install.test.mjs');
  assert.equal(installed.status, 0, said(installed));
  assert.deepEqual(installed.marks, ['install', 'install-match']);
  assert.ok(installed.stderr.includes('runs up to 4 test files at once (FABRAIK_TEST_CONCURRENCY=8)'), said(installed));

  const all = run('test:scripts', ...filter);
  assert.equal(all.status, 0, said(all));
  assert.deepEqual(all.marks, ['composed', 'composed-match', 'first', 'first-match', 'second', 'second-match']);
});

// new behaviour
test('candidate: explicit files cannot leave the selected composed suite', (t) => {
  const { repo, run } = suiteRepository(t);
  const refuse = (path) => {
    const result = run('test:scripts', 'scripts/lib/first.test.mjs', path);
    assert.equal(result.status, 2, `expected refusal of ${path}, observed ${result.marks.join(', ')}: ${said(result)}`);
    assert.ok(result.stderr.includes(path), said(result));
    assert.deepEqual(result.marks, [], `no file may run before refusing ${path}`);
  };
  refuse('scripts/integration/install.test.mjs');
  refuse('scripts/lib/../integration/install.test.mjs');
  // The original checkout holds a runnable test outside the temporary composed copy.
  const outside = join(repo, 'scripts/lib/second.test.mjs');
  refuse(outside);
  const link = 'scripts/lib/escape.test.mjs';
  try {
    symlinkSync(outside, join(repo, link), 'file');
  } catch (error) {
    if (!WINDOWS || /** @type {NodeJS.ErrnoException} */ (error).code !== 'EPERM') throw error;
    t.diagnostic('escaping link untested because this Windows account may not create symlinks (EPERM)');
    return;
  }
  refuse(link);
});

// new behaviour
test('candidate: an invalid FABRAIK_TEST_CONCURRENCY or an unplaceable test command stops before any copy', (t) => {
  const command = 'node --test --test-concurrency=2 "checks/*.test.mjs"';
  const world = smallRepository(t, [{ path: 'docs/shared.md', text: 'shared\n' }], {
    '.gitignore': 'node_modules\n',
    ...packageFiles({ 'tree:test:scripts': command }),
  });
  const ranMarker = join(world.base, 'ran');
  put(world.repo, 'checks/ran.test.mjs', `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(ranMarker)}, '');\n`);
  world.commit();
  // A temporary root that is a file, so a runner that made its temporary folder before validating would exit 1, not 2.
  const unusable = join(world.base, 'not-a-folder');
  writeFileSync(unusable, '');
  const refuse = (concurrency) => world.candidate(['run', 'test:scripts'], { ...OUTSIDE_TEST_RUN, FABRAIK_TEST_CONCURRENCY: concurrency, TMPDIR: unusable, TMP: unusable, TEMP: unusable });

  const invalid = refuse('abc');
  assert.equal(invalid.status, 2, said(invalid));
  assert.ok(invalid.stderr.includes('FABRAIK_TEST_CONCURRENCY must be a whole number from 2 to 32, not "abc"'), said(invalid));
  assert.deepEqual(readdirSync(world.temporary), [], 'nothing was copied');
  assert.equal(existsSync(ranMarker), false, 'the check never ran');

  for (const [label, scripts] of [['a command without the flag', 'node --test "checks/*.test.mjs"'], ['a command held in an array', [command]]]) {
    put(world.repo, 'package.json', packageFiles({ 'tree:test:scripts': scripts })['package.json']);
    world.commit();
    const unplaceable = refuse('3');
    assert.equal(unplaceable.status, 2, `${label}: ${said(unplaceable)}`);
    assert.ok(unplaceable.stderr.includes('tree:test:scripts'), `${label}: ${said(unplaceable)}`);
    assert.deepEqual(readdirSync(world.temporary), [], `${label}: nothing was copied`);
    assert.equal(existsSync(ranMarker), false, `${label}: the check never ran`);
  }
});
