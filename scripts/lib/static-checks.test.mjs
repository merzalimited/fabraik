import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFile, mkdtemp, mkdir, readdir, readFile, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

// sha256 of the ASCII bytes "good" and "tampered", computed independently of the module under test.
const GOOD = '770e607624d689265ca6c44884d0807d9b054d23c473c106c72be9de08b7376c';
const TAMPERED = 'd121be3103007b41edf96f8262925f8c7d61894afe9a041843b631f69445bc57';

/** A fresh `root` (cache) and `runDir` pair, both empty, under a `base` the caller removes. */
async function scratch() {
  const base = await mkdtemp(join(tmpdir(), 'static-checks-test-'));
  const root = join(base, 'cache');
  const runDir = join(base, 'run');
  await mkdir(root);
  await mkdir(runDir);
  return { base, root, runDir };
}

const asset = (sha256) => ({
  tool: 'shellcheck',
  version: '0.11.0',
  url: 'https://github.com/koalaman/shellcheck/releases/download/v0.11.0/shellcheck-v0.11.0.zip',
  sha256,
});

test('a download whose digest does not match the pin installs nothing', async () => {
  const { verifiedArchive } = await import('./static-checks.mjs');
  const { base, root, runDir } = await scratch();
  try {
    await assert.rejects(
      verifiedArchive(asset(GOOD), { root, runDir, fetch: async () => Buffer.from('tampered') }),
      {
        message: `static-checks: shellcheck 0.11.0 digest ${TAMPERED} does not match pinned ${GOOD}; nothing was installed`,
      },
    );
    assert.deepEqual(await readdir(root), []);
    assert.deepEqual(await readdir(runDir), []);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test('a tampered cached archive is replaced and only the verified bytes are returned', async () => {
  const { verifiedArchive } = await import('./static-checks.mjs');
  const { base, root, runDir } = await scratch();
  try {
    await writeFile(join(root, GOOD), 'bad');
    let fetches = 0;
    const fetch = async () => {
      fetches += 1;
      return Buffer.from('good');
    };
    const returned = await verifiedArchive(asset(GOOD), { root, runDir, fetch });
    assert.equal(fetches, 1);
    assert.equal(await readFile(returned, 'utf8'), 'good');
    assert.ok(!returned.startsWith(root), `${returned} must be outside the cache ${root}`);
    assert.ok(returned.startsWith(runDir), `${returned} must be inside ${runDir}`);
    assert.equal(await readFile(join(root, GOOD), 'utf8'), 'good');
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test('a pin whose URL is not https is refused, never could not run', async () => {
  const { verifiedArchive } = await import('./static-checks.mjs');
  const { base, root, runDir } = await scratch();
  try {
    let fetches = 0;
    const fetch = async () => {
      fetches += 1;
      return Buffer.from('good');
    };
    const pin = { ...asset(GOOD), url: 'http://github.com/koalaman/shellcheck/releases/download/v0.11.0/shellcheck-v0.11.0.zip' };
    const refused = (/** @type {Error} */ err) => {
      assert.doesNotMatch(err.message, /^static-checks: could not run:/);
      assert.match(err.message, /is not https/);
      return true;
    };
    await assert.rejects(verifiedArchive(pin, { root, runDir, fetch }), refused);
    // A warm cache holding the pinned bytes does not let the refused URL through.
    await writeFile(join(root, GOOD), 'good');
    await assert.rejects(verifiedArchive(pin, { root, runDir, fetch }), refused);
    assert.equal(fetches, 0);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

/** Runs `action` and returns its result with every line it wrote to stderr; a rejection carries them as `stderrLines`. */
async function withStderr(action) {
  const write = process.stderr.write;
  let written = '';
  process.stderr.write = (chunk) => {
    written += String(chunk);
    return true;
  };
  const lines = () => written.split('\n').filter(Boolean);
  try {
    return { result: await action(), lines: lines() };
  } catch (err) {
    throw Object.assign(/** @type {Error} */ (err), { stderrLines: lines() });
  } finally {
    process.stderr.write = write;
  }
}

/** Runs the checks over a fixture holding one tracked shell script, with an empty download cache. */
async function runOnShellFixture(options) {
  const { runStaticChecks } = await import('./static-checks.mjs');
  const { base, repo } = await wireFixture({ 'ok.sh': '#!/bin/sh\necho ok\n' });
  try {
    const cache = join(base, 'empty-cache');
    await mkdir(cache);
    const env = { ...process.env, XDG_CACHE_HOME: cache, LOCALAPPDATA: cache };
    return await withStderr(() => runStaticChecks({ cwd: repo, env, home: cache, ...options }));
  } finally {
    await rm(base, { recursive: true, force: true });
  }
}

const couldNotRun = (lines) => lines.filter((line) => line.startsWith('static-checks: could not run: '));

test('an unsupported platform could not run, exits 75 and names the supported platforms', async () => {
  const { result, lines } = await runOnShellFixture({ platform: 'linux', arch: 'arm64' });
  assert.equal(result, 75, lines.join('\n'));
  const [line, ...more] = couldNotRun(lines);
  assert.deepEqual(more, [], lines.join('\n'));
  assert.match(line ?? '', /linux-arm64 .*supported: linux-x64, darwin-arm64, win32-x64/);
});

test('a pinned tool download that fails could not run, exits 75 and names the tool', async () => {
  const fetch = async () => {
    throw new Error('network unreachable');
  };
  const { result, lines } = await runOnShellFixture({ fetch });
  assert.equal(result, 75, lines.join('\n'));
  const [line, ...more] = couldNotRun(lines);
  assert.deepEqual(more, [], lines.join('\n'));
  assert.match(line ?? '', /shellcheck .*: network unreachable$/);
});

test('the static-checks command exits 75 and names the cause when a download fails', async () => {
  const { base, repo } = await wireFixture({ 'ok.sh': '#!/bin/sh\necho ok\n' });
  try {
    const cache = join(base, 'empty-cache');
    await mkdir(cache);
    // Loaded before the command, so every download it attempts fails here, without the network.
    const preload = join(base, 'failing-fetch.mjs');
    await writeFile(preload, "globalThis.fetch = async () => { throw new Error('sentinel download failure'); };\n");
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    Object.assign(env, { XDG_CACHE_HOME: cache, LOCALAPPDATA: cache, HOME: cache });
    const command = join(repo, 'scripts', 'static-checks.mjs');
    const result = spawnSync(process.execPath, ['--import', pathToFileURL(preload).href, command], { cwd: repo, env, encoding: 'utf8' });
    const output = `${result.stdout}${result.stderr}`;
    assert.equal(result.status, 75, output);
    const [line, ...more] = couldNotRun(result.stderr.split(/\r?\n/));
    assert.deepEqual(more, [], output);
    assert.match(line ?? '', /shellcheck .*: sentinel download failure$/);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test('a download whose digest does not match the pin is refused, never could not run', async () => {
  let lines = [];
  const fetch = async () => Buffer.from('tampered');
  await assert.rejects(
    runOnShellFixture({ fetch }).catch((err) => {
      lines = err.stderrLines;
      throw err;
    }),
    /does not match pinned/,
  );
  assert.deepEqual(couldNotRun(lines), [], lines.join('\n'));
});

test('a finding before a failed download exits 1, never 75', async () => {
  const { PINS, cacheRoot, runStaticChecks, verifiedArchive } = await import('./static-checks.mjs');
  const { base, repo } = await wireFixture({ 'bad.sh': '#!/bin/sh\nrm -rf $1\n', '.github/workflows/ok.yml': CLEAN_WORKFLOW });
  const write = process.stdout.write;
  let stdout = '';
  try {
    const cache = join(base, 'empty-cache');
    await mkdir(cache);
    const env = { ...process.env, XDG_CACHE_HOME: cache, LOCALAPPDATA: cache };
    // The real ShellCheck, through the module's own verified acquisition against the user's cache.
    const pin = PINS.shellcheck[`${process.platform}-${process.arch}`];
    assert.ok(pin, `no ShellCheck pin for ${process.platform}-${process.arch}`);
    const pinnedRun = join(base, 'pinned-run');
    await mkdir(pinnedRun);
    const shellcheck = await readFile(await verifiedArchive(pin, { root: cacheRoot(process.env, process.platform, homedir()), runDir: pinnedRun }));
    const fetch = async (url) => {
      if (url === pin.url) return shellcheck;
      throw new Error('network unreachable');
    };
    process.stdout.write = (chunk) => {
      stdout += String(chunk);
      return true;
    };
    const { result, lines } = await withStderr(() => runStaticChecks({ cwd: repo, env, home: cache, fetch }));
    process.stdout.write = write;
    assert.equal(result, 1, `${stdout}${lines.join('\n')}`);
    assert.match(stdout, /bad\.sh:\d+:\d+: .*\[SC2086\]/);
    const [line, ...more] = couldNotRun(lines);
    assert.deepEqual(more, [], lines.join('\n'));
    assert.match(line ?? '', /actionlint/);
  } finally {
    process.stdout.write = write;
    await rm(base, { recursive: true, force: true });
  }
});

test('the PowerShell check fails when PSScriptAnalyzer cannot load', { skip: process.platform !== 'win32' && 'PSScriptAnalyzer runs only on Windows' }, async () => {
  const { runPowerShellCheck } = await import('./static-checks.mjs');
  const { base } = await scratch();
  try {
    const modulePath = join(base, 'empty-module');
    await mkdir(modulePath);
    const script = join(base, 'ok.ps1');
    await writeFile(script, 'Get-ChildItem .\n');
    const result = await runPowerShellCheck([script], { modulePath, cwd: base });
    assert.notEqual(result.status, 0);
    assert.match(`${result.stdout}${result.stderr}`, /static-checks: PSScriptAnalyzer could not run: /);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

/**
 * A temporary repository wired like the real one: the real `tree:lint` script as `lint`, the two static-check scripts untracked, and
 * eslint and tsc stubs that always pass, so only the static checks decide. `files` are committed; a value starting with
 * `link:` is committed as a symlink (index mode 120000, no symlink privilege needed) to the path after it; on Windows its
 * working-tree copy is the plain file git writes there with core.symlinks off.
 */
async function wireFixture(files) {
  const base = await mkdtemp(join(tmpdir(), 'static-checks-wire-'));
  const repo = join(base, 'repo');
  const here = (path) => new URL(`../../${path}`, import.meta.url);
  const { scripts } = JSON.parse(await readFile(here('package.json'), 'utf8'));
  await mkdir(join(repo, 'scripts', 'lib'), { recursive: true });
  await writeFile(join(repo, 'package.json'), JSON.stringify({ name: 'wire-fixture', private: true, scripts: { lint: scripts['tree:lint'] } }));
  const bin = join(repo, 'node_modules', '.bin');
  await mkdir(bin, { recursive: true });
  for (const name of ['eslint', 'tsc']) {
    await writeFile(join(bin, name), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    await writeFile(join(bin, `${name}.cmd`), '@exit /b 0\n');
  }
  const run = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' });
  run('init', '-q');
  const links = [];
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(repo, path)), { recursive: true });
    if (!content.startsWith('link:')) {
      await writeFile(join(repo, path), content);
      continue;
    }
    const target = content.slice(5);
    if (process.platform === 'win32') await writeFile(join(repo, path), target);
    else await symlink(target, join(repo, path));
    links.push([path, target]);
  }
  run('add', '--', 'package.json', ...Object.keys(files).filter((path) => !links.some(([link]) => link === path)));
  for (const [path, target] of links) {
    const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: repo, input: target, encoding: 'utf8' }).trim();
    run('update-index', '--add', '--cacheinfo', `120000,${blob},${path}`);
  }
  run('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'fixture');
  for (const path of ['scripts/static-checks.mjs', 'scripts/lib/static-checks.mjs']) {
    await copyFile(here(path), join(repo, path));
  }
  return { base, repo };
}

function npmRunLint(repo, timeout = 300_000, extraEnv = {}) {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  Object.assign(env, extraEnv);
  return spawnSync('npm', ['run', 'lint'], { cwd: repo, env, encoding: 'utf8', shell: process.platform === 'win32', timeout });
}

const CLEAN_WORKFLOW = 'on: push\njobs:\n  ok:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n';

test('npm run lint fails on a shell script ShellCheck flags', async () => {
  const { base, repo } = await wireFixture({
    '-bad.sh': '#!/bin/sh\nrm -rf $1\n',
    '.github/workflows/ok.yml': CLEAN_WORKFLOW,
  });
  try {
    const result = npmRunLint(repo);
    const output = `${result.stdout}${result.stderr}`;
    assert.notEqual(result.status, 0, output);
    assert.match(output, /SC2086/);
    assert.match(output, /-bad\.sh/);
    assert.doesNotMatch(output, /ok\.yml/);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test('npm run lint fails on a workflow file actionlint flags', async () => {
  const outside = await mkdtemp(join(tmpdir(), 'static-checks-outside-'));
  try {
    const flagged = join(outside, 'flagged.sh');
    await writeFile(flagged, '#!/bin/sh\nrm -rf $1\n');
    const { base, repo } = await wireFixture({
      '.github/workflows/bad.yml': 'on: push\njobs:\n  a:\n    needs: missing\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo hi\n',
      'ok.sh': '#!/bin/sh\necho ok\n',
      'outside.sh': `link:${flagged}`,
    });
    try {
      const result = npmRunLint(repo);
      const output = `${result.stdout}${result.stderr}`;
      assert.notEqual(result.status, 0, output);
      assert.match(output, /bad\.yml/);
      assert.match(output, /missing/);
      assert.doesNotMatch(output, /ok\.sh/);
      assert.doesNotMatch(output, /outside\.sh/);
    } finally {
      await rm(base, { recursive: true, force: true });
    }
  } finally {
    await rm(outside, { recursive: true, force: true });
  }
});

test('outside Windows npm run lint fails on shell in a workflow run block ShellCheck flags', { skip: process.platform === 'win32' && "actionlint's ShellCheck integration is turned off on Windows" }, async () => {
  const { base, repo } = await wireFixture({
    '.github/workflows/shell.yml': 'on: push\njobs:\n  shell:\n    runs-on: ubuntu-latest\n    steps:\n      - run: rm -rf $1\n',
  });
  try {
    const result = npmRunLint(repo);
    const output = `${result.stdout}${result.stderr}`;
    assert.notEqual(result.status, 0, output);
    assert.match(output, /SC2086/);
    assert.match(output, /shell\.yml/);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test('outside Windows npm run lint ignores SHELLCHECK_OPTS for shell in a workflow run block', { skip: process.platform === 'win32' && "actionlint's ShellCheck integration is turned off on Windows" }, async () => {
  const { base, repo } = await wireFixture({
    '.github/workflows/shell.yml': 'on: push\njobs:\n  shell:\n    runs-on: ubuntu-latest\n    steps:\n      - run: rm -rf $1\n',
  });
  try {
    const result = npmRunLint(repo, 300_000, { SHELLCHECK_OPTS: '--exclude=SC2086' });
    const output = `${result.stdout}${result.stderr}`;
    assert.notEqual(result.status, 0, output);
    assert.match(output, /SC2086/);
    assert.match(output, /shell\.yml/);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test('npm run lint fails on a PowerShell script PSScriptAnalyzer flags', { skip: process.platform !== 'win32' && 'PSScriptAnalyzer runs only on Windows' }, async () => {
  const { base, repo } = await wireFixture({ 'bad.ps1': 'gci .\n', 'ok.ps1': 'Get-ChildItem .\n' });
  try {
    const result = npmRunLint(repo);
    const output = `${result.stdout}${result.stderr}`;
    assert.notEqual(result.status, 0, output);
    assert.match(output, /PSAvoidUsingCmdletAliases/);
    assert.match(output, /bad\.ps1/);
    assert.doesNotMatch(output, /ok\.ps1/);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test('outside Windows npm run lint says the PowerShell check did not run and where it runs', { skip: process.platform === 'win32' && 'Windows runs PSScriptAnalyzer' }, async () => {
  const { base, repo } = await wireFixture({ 'bad.ps1': 'gci .\n' });
  try {
    const result = npmRunLint(repo);
    assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
    const notice = `static-checks: PowerShell scripts not checked on ${process.platform}: PSScriptAnalyzer runs only on Windows, in the Run the static checks step of the required check's Windows installed lane or npm run lint on a Windows machine.`;
    assert.ok(result.stderr.split('\n').includes(notice), result.stderr);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test('on Windows npm run lint finishes on a large workflow run block and says where its shell is checked', { skip: process.platform !== 'win32' && "actionlint's ShellCheck integration is turned off only on Windows" }, async () => {
  const lines = Array.from({ length: 500 }, (_, n) => `          echo line ${n + 1}`).join('\n');
  const { base, repo } = await wireFixture({
    '.github/workflows/big.yml': `on: push\njobs:\n  big:\n    runs-on: ubuntu-latest\n    steps:\n      - run: |\n${lines}\n`,
  });
  try {
    const result = npmRunLint(repo, 120_000);
    assert.equal(result.error, undefined, String(result.error));
    assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
    const notice = "static-checks: shell in workflow run blocks not checked on win32: actionlint's ShellCheck integration hangs on Windows on a run block larger than a pipe buffer; Linux and macOS check it.";
    assert.ok(result.stderr.split('\n').includes(notice), result.stderr);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test('npm run lint ignores ShellCheck settings from the environment and from rc files', async () => {
  const { base, repo } = await wireFixture({ '-bad.sh': '#!/bin/sh\nrm -rf $1\n' });
  try {
    await writeFile(join(base, '.shellcheckrc'), 'disable=SC2086\n');
    const result = npmRunLint(repo, 300_000, { SHELLCHECK_OPTS: '--exclude=SC2086' });
    const output = `${result.stdout}${result.stderr}`;
    assert.notEqual(result.status, 0, output);
    assert.match(output, /SC2086/);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test('on Windows npm run lint ignores SHELLCHECK_OPTS in any letter case', { skip: process.platform !== 'win32' && 'Linux and macOS environment names are case-sensitive, so ShellCheck never reads a differently cased name there' }, async () => {
  const { base, repo } = await wireFixture({ '-bad.sh': '#!/bin/sh\nrm -rf $1\n' });
  try {
    const result = npmRunLint(repo, 300_000, { Shellcheck_Opts: '--exclude=SC2086' });
    const output = `${result.stdout}${result.stderr}`;
    assert.notEqual(result.status, 0, output);
    assert.match(output, /SC2086/);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test('npm run lint checks an extensionless script by its shell interpreter only', async () => {
  const { base, repo } = await wireFixture({
    hook: '#!/bin/dash\nrm -rf $1\n',
    tool: '#!/usr/bin/env bash-wrapper\nrm -rf $1\n',
  });
  try {
    const result = npmRunLint(repo);
    const output = `${result.stdout}${result.stderr}`;
    assert.notEqual(result.status, 0, output);
    assert.match(output, /SC2086/);
    assert.match(output, /\.\/hook:\d+:\d+: .*\[SC2086\]/);
    assert.doesNotMatch(output, /\.\/tool:/);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test('npm run lint skips a tracked file deleted from the working tree', async () => {
  const { base, repo } = await wireFixture({ 'gone.sh': '#!/bin/sh\necho gone\n', 'ok.sh': '#!/bin/sh\necho ok\n' });
  try {
    await unlink(join(repo, 'gone.sh'));
    const result = npmRunLint(repo);
    const output = `${result.stdout}${result.stderr}`;
    assert.equal(result.status, 0, output);
    assert.doesNotMatch(output, /gone\.sh/);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test('npm run lint checks a PowerShell file whose name holds wildcard characters', { skip: process.platform !== 'win32' && 'PSScriptAnalyzer runs only on Windows' }, async () => {
  const { base, repo } = await wireFixture({ '[bad].ps1': 'gci .\n', 'd.ps1': 'Get-ChildItem .\n' });
  try {
    const result = npmRunLint(repo);
    const output = `${result.stdout}${result.stderr}`;
    assert.notEqual(result.status, 0, output);
    assert.match(output, /PSAvoidUsingCmdletAliases/);
    assert.match(output, /\[bad\]\.ps1/);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test('npm run lint checks a PowerShell script with an uppercase extension', { skip: process.platform !== 'win32' && 'PSScriptAnalyzer runs only on Windows' }, async () => {
  const { base, repo } = await wireFixture({ 'BAD.PS1': 'gci .\n' });
  try {
    const result = npmRunLint(repo);
    const output = `${result.stdout}${result.stderr}`;
    assert.notEqual(result.status, 0, output);
    assert.match(output, /PSAvoidUsingCmdletAliases/);
    assert.match(output, /BAD\.PS1/);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
