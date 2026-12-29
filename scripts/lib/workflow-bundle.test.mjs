// One Home and one canonical repository. Redirect the inspected fetch locally and serve GitHub in process.
import assert from 'node:assert/strict';
import childProcess, { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs, {
  chmodSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync,
  renameSync, rmdirSync, rmSync, symlinkSync, unlinkSync, utimesSync, writeFileSync,
} from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import os, { devNull, tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { externalLockProbe } from '../../src/scripts/lib/coordinator-fixtures.mjs';
import { ASSET_ID, CANONICAL, COMMIT, HOME_POLICY_TEXT, ID, LOCK, TAG, hash, makeWritable, release, serve } from './home-release-fixtures.mjs';

const REMOTE = 'https://github.com/merzalimited/fabraik.git';
const REFSPEC = 'refs/heads/main:refs/remotes/origin/main';
const MANIFEST = '.agents/factory-manifest.json';
const SETTINGS = '.agents/factory-settings.json';
const BOARD = 'scripts/lib/board-config.mjs';
const SEAT = '.claude/agents/builder.md';
const ENTRY = 'scripts/coordinator.mjs';
const HOOKS = '.codex/hooks.json';
const REGION = 'Reviewed workflow.\n';
const SKILL = 'Reviewed skill.\n';
const USAGE = "export const usage = 'usage: node scripts/coordinator.mjs open --login NAME';\n";
const COMMAND = "import { usage } from './lib/usage.mjs';\nconsole.error(usage);\nprocess.exitCode = 2;\n";
const seat = (model) => `---\nname: builder\ndescription: Build the slice\nmodel: ${model}\n---\n`;
const manual = (shared) => `# Home\n<!-- factory-shared:start -->\n${shared}<!-- factory-shared:end -->\nHome rules.\n`;
const json = (record) => `${JSON.stringify(record, null, 2)}\n`;
const settings = (model) => json({ version: 1, herdr: true, seats: { claude: { builder: { model } } } });
const selected = {
  '.agents/REPOSITORY.md': '# Home contract\n',
  [SETTINGS]: settings('sonnet'),
  '.agents/home-projects.json': '{"projects":[]}\n',
  '.agents/lane-policy.json': HOME_POLICY_TEXT,
  'AGENTS.md': manual(''),
  'GLOSSARY.md': '# Glossary\n',
  'docs/CODING-STANDARDS.md': '# Coding\n',
  'docs/DESIGN-SYSTEM.md': '# Design\n',
  'docs/HOME-COORDINATOR.md': '# Coordinator\n',
  'docs/ISSUE-TRACKER.md': '# Tracker\n',
  'docs/README.md': '# Index\n',
  'docs/TESTING-STRATEGY.md': '# Testing\n',
  [BOARD]: 'export const board = 7;\n',
  'scripts/lib/doc-lint.mjs': 'export const docs = true;\n',
};

function put(folder, files) {
  for (const [path, bytes] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), bytes);
  }
}

function repository(root, name, files) {
  const folder = join(root, name);
  mkdirSync(folder);
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
  Object.assign(env, { GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1' });
  const git = (args, input = '') => execFileSync('git', args, { cwd: folder, input, encoding: 'utf8', env }).trim();
  git(['init', '-q', '--template=', '-b', 'main']);
  const commit = () => git(['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'fixture']);
  put(folder, files);
  git(['add', '-A']);
  return { folder, git, commit };
}

function fixture(t) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'fabraik-bundle-'));
  t.after(() => {
    makeWritable(root);
    rmSync(root, { recursive: true, force: true });
  });
  const first = release({
    tag: TAG, id: ID, assetId: ASSET_ID, commit: COMMIT, publishedAt: '2026-01-01T00:00:00Z',
    files: [
      { path: '.agents/skills/example/SKILL.md', bytes: SKILL },
      { path: SEAT, bytes: seat('opus') },
      { path: '.claude/skills/example/SKILL.md', bytes: SKILL },
      { path: HOOKS, bytes: '{"hooks":{}}\n' },
      { path: 'AGENTS.md', bytes: REGION, region: 'factory-shared' },
      { path: ENTRY, bytes: COMMAND, executable: true },
      { path: 'scripts/lib/usage.mjs', bytes: USAGE },
    ],
  });
  const { manifest } = JSON.parse(first.payload);
  const source = repository(root, 'canonical', {
    [MANIFEST]: json(manifest),
    'src/.agents/skills/example/SKILL.md': SKILL,
    [`src/${SEAT}`]: seat('opus'),
    [`src/${HOOKS}`]: '{"hooks":{}}\n',
    'src/AGENTS.md': `# Canonical\n<!-- factory-shared:start -->\n${REGION}<!-- factory-shared:end -->\nCanonical tail.\n`,
    [`src/${ENTRY}`]: COMMAND,
    'src/scripts/lib/usage.mjs': USAGE,
  });
  source.git(['update-index', '--chmod=+x', `src/${ENTRY}`]);
  source.commit();
  const commit = source.git(['rev-parse', 'HEAD']);
  const home = repository(root, 'home', {
    ...selected, 'AGENTS.md': manual('Old shared rules.\n'),
    [LOCK]: json({ version: 2, mode: 'git', canonical: CANONICAL }),
    [HOOKS]: '{"hooks":{"local":[]}}\n', '.codex/config.toml': 'local = true\n',
    'wiki/note.md': 'Unrelated.\n', 'sources/raw.md': 'Raw.\n',
  });
  home.commit();
  const reviewed = () => home.git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);
  reviewed();
  const board = home.git(['rev-parse', `HEAD:${BOARD}`]);
  home.git(['replace', board, home.git(['rev-parse', 'HEAD:wiki/note.md'])]);
  assert.equal(home.git(['cat-file', 'blob', board]), 'Unrelated.');
  const global = join(root, '.gitconfig');
  home.git(['config', '--file', global, 'url.file:///foreign/.insteadOf', REMOTE]);
  assert.equal(home.git(['-c', `include.path=${global}`, 'ls-remote', '--get-url', REMOTE]), 'file:///foreign/');
  const env = {
    ...process.env, HOME: root, USERPROFILE: root, XDG_STATE_HOME: join(root, 'state'),
    GIT_DIR: join(source.folder, '.git'), GIT_CONFIG_GLOBAL: global,
    GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.followRedirects', GIT_CONFIG_VALUE_0: 'true',
  };
  return { root, env, home, reviewed, source, commit, first, manifest };
}

function transport(source, env) {
  const observed = { fetches: 0, bare: 0, checks: 0, reads: 0 };
  const run = (file, args, options) => {
    if (file === process.execPath) return spawnSync(file, args, options);
    assert.match(basename(file), /^git(?:\.exe)?$/i);
    const child = options.env;
    assert.equal(child.GIT_DIR, undefined);
    assert.notEqual(child.GIT_CONFIG_GLOBAL, env.GIT_CONFIG_GLOBAL);
    assert.ok(child.GIT_CONFIG_GLOBAL || child.HOME !== env.HOME);
    assert.equal(child.GIT_CONFIG_NOSYSTEM, '1');
    assert.ok(child.GIT_CONFIG_KEY_0 !== env.GIT_CONFIG_KEY_0 || child.GIT_CONFIG_VALUE_0 !== env.GIT_CONFIG_VALUE_0);
    if (args.includes('init')) {
      assert.ok(args.includes('--bare'));
      assert.ok(args.includes('--template=') || child.GIT_TEMPLATE_DIR === '');
      observed.bare++;
    }
    if (args.includes('fsck')) {
      assert.ok(args.includes('--strict') && args.includes('--full'));
      observed.checks++;
    }
    if (args.some((arg) => ['ls-tree', 'cat-file', 'fsck', 'status'].includes(arg))) {
      assert.ok(args.includes('--no-replace-objects') || child.GIT_NO_REPLACE_OBJECTS === '1');
      assert.ok(args.includes('--no-lazy-fetch') || child.GIT_NO_LAZY_FETCH === '1');
      if (args.includes('cat-file')) observed.reads++;
    }
    if (args.includes('fetch')) {
      const at = args.indexOf(REMOTE);
      assert.ok(at > args.indexOf('fetch'), args.join(' '));
      assert.deepEqual(args.slice(at + 1).map((arg) => arg.replace(/^\+/, '')), [REFSPEC]);
      assert.ok(args.includes('--no-tags'));
      assert.ok(args.includes('--no-recurse-submodules') || args.includes('--recurse-submodules=no'));
      assert.ok(args.some((arg) => /^http\.followRedirects=false$/i.test(arg)));
      assert.ok(args.some((arg) => /^(fetch|transfer)\.fsckObjects=true$/i.test(arg)));
      assert.equal(child.GIT_TERMINAL_PROMPT, '0');
      observed.fetches++;
      // Only after verifying the complete request allow a local file transport.
      return spawnSync(file, args.map((arg) => arg === REMOTE ? source.folder : arg), {
        ...options, env: { ...child, GIT_ALLOW_PROTOCOL: 'file' },
      });
    }
    assert.ok(!args.some((arg) => arg.includes('://')));
    return spawnSync(file, args, options);
  };
  return { run, observed };
}

function expected(fx, model) {
  const config = { ...selected, [SETTINGS]: settings(model) };
  const inputs = Object.keys(config).sort().map((path) => ({
    path, mode: '100644', oid: fx.home.git(['hash-object', '--stdin'], config[path]),
  }));
  const payload = {
    ...config, 'AGENTS.md': manual(REGION),
    [MANIFEST]: json({
      canonical: CANONICAL, seatDefaults: { claude: { builder: { model: 'opus' } } },
      entries: fx.manifest.entries.filter(({ path }) => path !== HOOKS),
    }),
    '.agents/skills/example/SKILL.md': SKILL,
    '.claude/skills/example/SKILL.md': SKILL,
    [SEAT]: seat(model), [ENTRY]: COMMAND, 'scripts/lib/usage.mjs': USAGE,
  };
  const files = Object.keys(payload).sort().map((path) => ({
    path, mode: path === ENTRY ? 0o555 : 0o444, sha256: hash(payload[path]),
  }));
  return { payload, inputs, files, configHash: hash(JSON.stringify(inputs)) };
}

function checkBundle(result, commit, oracle) {
  const { folder } = result;
  const { configHash, inputs, files, payload } = oracle;
  assert.deepEqual(result, { folder, built: true, commit, configHash });
  assert.equal(basename(folder), `${commit.slice(0, 12)}-${configHash}`);
  const inventory = readdirSync(folder, { recursive: true, withFileTypes: true });
  const paths = inventory.filter((item) => !item.isDirectory()).map((item) =>
    join(item.parentPath, item.name).slice(folder.length + 1).replaceAll('\\', '/'));
  assert.deepEqual(paths.sort(), [...Object.keys(payload), 'bundle.json'].sort());
  for (const { path, mode } of files) {
    const file = join(folder, path);
    assert.ok(lstatSync(file).isFile(), path);
    if (process.platform !== 'win32') assert.equal(lstatSync(file).mode & 0o777, mode, path);
    assert.deepEqual(readFileSync(file), Buffer.from(payload[path]), path);
  }
  const bytes = readFileSync(join(folder, 'bundle.json'));
  assert.deepEqual(JSON.parse(bytes.toString()), { commit, configHash, inputs, files });
  return bytes;
}

// new behaviour
test('768 ANTI-REGRESSION: only reviewed objects and selected Home inputs determine a bundle', async (t) => {
  const fx = fixture(t);
  const { root, home, env, source, commit, first, reviewed } = fx;
  const { run, observed } = transport(source, env);
  const exec = t.mock.fn(serve(t, { first }));
  const original = expected(fx, 'sonnet');
  const { materializeWorkflowBundle } = await import(new URL('./workflow-bundle.mjs', import.meta.url).href);
  const searchPath = process.env.PATH;
  assert.ok(searchPath);
  const copied = { ...env, Path: searchPath, TeMp: root };
  const build = (state = env.XDG_STATE_HOME) => materializeWorkflowBundle({
    home: home.folder, env: { ...copied, XDG_STATE_HOME: state }, exec,
    spawnSync: (file, args, options) => {
      if (file !== process.execPath) {
        assert.equal(options.env.Path, searchPath, 'Git lost the copied Path');
        assert.equal(options.env.TeMp, root, 'Git lost the copied TeMp');
      }
      return run(file, args, options);
    },
  });
  const initial = await build();
  const bytes = checkBundle(initial, commit, original);
  assert.equal(dirname(dirname(initial.folder)), join(env.XDG_STATE_HOME, 'fabraik-lead', 'bundles'));
  assert.equal(observed.fetches, 1);
  assert.equal(observed.bare, 1);
  assert.equal(observed.checks, 1);
  assert.ok(observed.reads > 0);
  const rebuilt = await build(join(root, 'rebuild'));
  assert.deepEqual(checkBundle(rebuilt, commit, original), bytes);
  assert.notEqual(rebuilt.folder, initial.folder);

  put(home.folder, { 'wiki/note.md': 'Wiki edit.\n', 'sources/raw.md': 'Source edit.\n' });
  await assert.rejects(build(), /dirty|clean|uncommitted/i);
  home.git(['add', '-A']);
  home.commit();
  await assert.rejects(build(), /origin\/main|unmerged|unpublished/i);
  reviewed();
  home.git(['switch', '-qc', 'topic']);
  await assert.rejects(build(), /main/i);
  home.git(['switch', '-q', 'main']);
  assert.deepEqual(await build(), { ...initial, built: false });
  assert.deepEqual(readFileSync(join(initial.folder, 'bundle.json')), bytes);

  put(home.folder, { [SETTINGS]: settings('haiku') });
  home.git(['add', SETTINGS]);
  home.commit();
  reviewed();
  const changed = await build();
  const updated = expected(fx, 'haiku');
  checkBundle(changed, commit, updated);
  assert.notEqual(changed.folder, initial.folder);
  assert.equal(home.git(['status', '--porcelain']), '');

  // Keep the same manifest and change only one entry of each successive main tree.
  const skill = 'src/.agents/skills/example/SKILL.md';
  const oid = source.git(['rev-parse', `HEAD:${skill}`]);
  const corrupt = source.git(['hash-object', '-w', '--stdin'], 'Unreviewed.\n');
  for (const [path, mode, blob, cause] of /** @type {[string, string, string, RegExp][]} */ ([
    [skill, '100644', corrupt, /fingerprint|hash|sha256|digest/i],
    [`src/${HOOKS}`, '100644', corrupt, /fingerprint|hash|sha256|digest/i],
    [skill, '120000', oid, /link|regular|mode|120000/i],
    [skill, '100755', oid, /executable|mode|100755/i],
  ])) {
    source.git(['read-tree', commit]);
    source.git(['update-index', '--cacheinfo', `${mode},${blob},${path}`]);
    source.commit();
    await assert.rejects(build(), cause, path);
  }
  assert.equal(exec.mock.callCount(), 0);
  const transports = observed.fetches;
  const lock = { version: 2, canonical: CANONICAL, tag: TAG, commit: first.commit, id: ID, assetId: ASSET_ID, digest: first.digest };
  put(home.folder, { [LOCK]: json(lock) });
  home.git(['add', LOCK]);
  home.commit();
  reviewed();
  checkBundle(await build(), first.commit, updated);
  assert.deepEqual(exec.mock.calls.map(({ arguments: [args] }) => args.slice(0, 3)), [
    ['release', 'verify', TAG], ['release', 'verify-asset', TAG],
  ]);
  // Only the attested commit changes. The exact key named by the lock is already warm.
  first.commit = commit;
  await assert.rejects(build(), /lock.*commit|commit.*(differ|mismatch)/i);
  assert.equal(observed.fetches, transports);
  assert.equal(observed.bare, transports);
  assert.equal(observed.checks, transports);
});

function commitCommand({ source, manifest }, command) {
  manifest.entries.find(({ path }) => path === ENTRY).sha256 = hash(command);
  put(source.folder, { [MANIFEST]: json(manifest), [`src/${ENTRY}`]: command });
  source.git(['add', MANIFEST, `src/${ENTRY}`]);
  source.git(['update-index', '--chmod=+x', `src/${ENTRY}`]);
  source.commit();
  return source.git(['rev-parse', 'HEAD']);
}

function checkSealed(folder) {
  const posix = process.platform !== 'win32';
  for (const path of ['', ...readdirSync(folder, { recursive: true, encoding: 'utf8' })]) {
    const stat = lstatSync(join(folder, path));
    if (stat.isDirectory()) {
      if (posix) assert.equal(stat.mode & 0o777, 0o555, path);
    } else {
      assert.ok(stat.isFile(), path);
      assert.equal(stat.mode & 0o222, 0, path);
      if (posix) assert.equal(stat.mode & 0o777, path === join(ENTRY) ? 0o555 : 0o444, path);
    }
  }
}

function replaceBoard(folder, bytes) {
  const file = join(folder, BOARD);
  chmodSync(file, 0o644);
  writeFileSync(file, bytes);
  chmodSync(file, 0o444);
}

// new behaviour
test('768 ANTI-REGRESSION: broken entrypoints preserve the verified bundle', async (t) => {
  const fx = fixture(t);
  const { home, source, env, commit } = fx;
  const { run } = transport(source, env);
  const { materializeWorkflowBundle } = await import(new URL('./workflow-bundle.mjs', import.meta.url).href);
  const oracle = expected(fx, 'sonnet');
  const key = (oid) => `${oid.slice(0, 12)}-${oracle.configHash}`;
  let candidate = commit;
  let tamper = false;
  const smoke = t.mock.fn((file, args, options) => {
    const { cwd, timeout } = options;
    assert.equal(args.length, 1);
    assert.equal(join(cwd, ENTRY), resolve(cwd, args[0]));
    assert.ok(Number.isSafeInteger(timeout) && timeout > 0);
    assert.ok(options.env);
    for (const name of Object.keys(options.env)) assert.doesNotMatch(name, /^(NODE_OPTIONS|GH_TOKEN|GITHUB_TOKEN|AWS_SECRET_ACCESS_KEY)$/i);
    const parent = dirname(cwd);
    assert.equal(dirname(parent), join(env.XDG_STATE_HOME, 'fabraik-lead', 'bundles'));
    assert.equal(lstatSync(join(parent, key(candidate)), { throwIfNoEntry: false }), undefined);
    const record = join(parent, 'verified.json');
    if (lstatSync(record, { throwIfNoEntry: false })) {
      assert.notEqual(JSON.parse(readFileSync(record, 'utf8')).current, key(candidate));
    }
    checkSealed(cwd);
    const result = run(file, args, options);
    if (tamper) replaceBoard(cwd, 'changed after smoke\n');
    return { ...result, stage: cwd };
  });
  const build = () => materializeWorkflowBundle({
    home: home.folder,
    env: { ...env, NODE_OPTIONS: '--no-warnings', GH_TOKEN: 'fixture', GITHUB_TOKEN: 'fixture', AWS_SECRET_ACCESS_KEY: 'fixture' },
    spawnSync: (file, args, options) => file === process.execPath ? smoke(file, args, options) : run(file, args, options),
  });

  const initial = await build();
  const original = checkBundle(initial, commit, oracle);
  const store = dirname(initial.folder);
  const ledger = join(store, 'verified.json');
  const first = { key: key(commit), sha256: hash(original) };
  const checkSmoke = (number, valid, expectedCount = number) => {
    assert.equal(smoke.mock.callCount(), expectedCount);
    const result = smoke.mock.calls[number - 1].result;
    assert.ok(result);
    assert.equal(dirname(result.stage), store);
    assert.equal(result.status, valid ? 2 : 1);
    if (valid) assert.equal(result.stderr.toString(), 'usage: node scripts/coordinator.mjs open --login NAME\n');
    else assert.match(result.stderr.toString(), /SyntaxError/);
  };
  const unpublished = () => assert.equal(lstatSync(join(store, key(candidate)), { throwIfNoEntry: false }), undefined);
  const failure = (error) => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /smoke|entrypoint|coordinator\.mjs/i);
    assert.ok(error.message.includes(first.key), error.message);
    return true;
  };

  // The invalid commands have matching fingerprints. Only loading the entrypoint exposes the defects.
  candidate = commitCommand(fx, 'export const = ;\n');
  await assert.rejects(build(), failure, 'syntax-invalid coordinator must not be published');
  unpublished();
  checkSmoke(1, true, 2);
  checkSmoke(2, false);
  const before = readFileSync(ledger);
  assert.deepEqual(JSON.parse(before.toString()), { current: first.key, publications: [first] });
  if (process.platform !== 'win32') assert.equal(lstatSync(ledger).mode & 0o077, 0);
  assert.deepEqual(checkBundle(initial, commit, oracle), original);

  candidate = commitCommand(fx, COMMAND.replace('{ usage }', '{ missing as usage }'));
  await assert.rejects(build(), failure, 'missing named export must not be published');
  unpublished();
  checkSmoke(3, false);
  assert.deepEqual(readFileSync(ledger), before);
  assert.deepEqual(checkBundle(initial, commit, oracle), original);

  candidate = commitCommand(fx, COMMAND);
  tamper = true;
  await assert.rejects(build(), /bundle|inventory|differ|hash|board-config/i);
  unpublished();
  checkSmoke(4, true);
  assert.deepEqual(readFileSync(ledger), before);
  tamper = false;
  const next = await build();
  checkSmoke(5, true);
  const bytes = checkBundle(next, candidate, oracle);
  const second = { key: key(candidate), sha256: hash(bytes) };
  const published = readFileSync(ledger);
  assert.deepEqual(JSON.parse(published.toString()), { current: second.key, publications: [first, second] });
  checkSealed(next.folder);
  assert.deepEqual(await build(), { ...next, built: false });

  const damaged = async () => {
    await assert.rejects(build(), /bundle|inventory|differ|link|mode|writable|unexpected|hash/i);
    assert.deepEqual(readFileSync(ledger), published);
  };
  const board = join(next.folder, BOARD);
  const parent = dirname(board);
  const extra = join(parent, 'extra');
  chmodSync(parent, 0o755);
  mkdirSync(extra);
  chmodSync(parent, 0o555);
  await damaged();
  chmodSync(parent, 0o755);
  rmdirSync(extra);
  chmodSync(parent, 0o555);

  const alias = join(fx.root, 'board.mjs');
  linkSync(board, alias);
  await damaged();
  if (process.platform === 'win32') chmodSync(alias, 0o644);
  unlinkSync(alias);
  chmodSync(board, 0o644);
  await damaged();
  chmodSync(board, 0o444);
  if (process.platform !== 'win32') {
    chmodSync(parent, 0o755);
    await damaged();
    renameSync(board, alias);
    symlinkSync(alias, board);
    chmodSync(parent, 0o555);
    await damaged();
    chmodSync(parent, 0o755);
    unlinkSync(board);
    renameSync(alias, board);
    chmodSync(parent, 0o555);
  }

  replaceBoard(next.folder, 'changed cache bytes\n');
  await damaged();
  smoke.mock.resetCalls();
  candidate = commitCommand(fx, 'export const = ;\n');
  await assert.rejects(build(), (error) => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /smoke|entrypoint|coordinator\.mjs/i);
    assert.ok(!error.message.includes(second.key), error.message);
    return true;
  });
  unpublished();
  checkSmoke(1, false);
  assert.deepEqual(readFileSync(ledger), published);

  candidate = commitCommand(fx, COMMAND);
  const recovered = await build();
  checkSmoke(2, true);
  const third = { key: key(candidate), sha256: hash(checkBundle(recovered, candidate, oracle)) };
  checkSealed(recovered.folder);
  assert.deepEqual(JSON.parse(readFileSync(ledger, 'utf8')), { current: third.key, publications: [first, second, third] });
  assert.equal(readFileSync(board, 'utf8'), 'changed cache bytes\n');
});

// new behaviour
test('768 ANTI-REGRESSION: interrupted publication requires fresh verification and smoke', async (t) => {
  const fx = fixture(t);
  const { home, env, source, commit, reviewed } = fx;
  const { run } = transport(source, env);
  const { materializeWorkflowBundle } = await import(new URL('./workflow-bundle.mjs', import.meta.url).href);
  let tamper = false;
  const smoke = t.mock.fn((file, args, options) => {
    assert.equal(resolve(options.cwd, args[0]), join(options.cwd, ENTRY));
    const result = run(file, args, options);
    assert.equal(result.status, 2);
    assert.equal(result.stderr.toString(), 'usage: node scripts/coordinator.mjs open --login NAME\n');
    if (tamper) replaceBoard(options.cwd, 'changed after smoke\n');
    return result;
  });
  const smoked = () => smoke.mock.calls.map(({ arguments: args }) => args[2].cwd);
  const build = () => materializeWorkflowBundle({
    home: home.folder, env,
    spawnSync: (file, args, options) => file === process.execPath ? smoke(file, args, options) : run(file, args, options),
  });
  const initial = await build();
  const first = { key: basename(initial.folder), sha256: hash(checkBundle(initial, commit, expected(fx, 'sonnet'))) };
  const ledger = join(dirname(initial.folder), 'verified.json');
  unlinkSync(ledger);
  smoke.mock.resetCalls();
  assert.equal((await build()).folder, initial.folder);
  assert.deepEqual(smoked(), [initial.folder]);
  const before = readFileSync(ledger);
  assert.deepEqual(JSON.parse(before.toString()), { current: first.key, publications: [first] });

  put(home.folder, { [SETTINGS]: settings('haiku') });
  home.git(['add', SETTINGS]);
  home.commit();
  reviewed();
  const next = await build();
  const second = { key: basename(next.folder), sha256: hash(checkBundle(next, commit, expected(fx, 'haiku'))) };
  writeFileSync(ledger, before);
  smoke.mock.resetCalls();
  tamper = true;
  await assert.rejects(build(), /bundle|inventory|differ|hash|board-config/i);
  assert.deepEqual(smoked(), [next.folder]);
  assert.deepEqual(readFileSync(ledger), before);
  tamper = false;
  await assert.rejects(build(), /bundle|inventory|differ|hash|board-config/i);
  assert.equal(smoke.mock.callCount(), 1, 'damaged orphan must not run');
  assert.equal(readFileSync(join(next.folder, BOARD), 'utf8'), 'changed after smoke\n');
  assert.deepEqual(readFileSync(ledger), before);

  replaceBoard(next.folder, selected[BOARD]);
  assert.equal((await build()).folder, next.folder);
  assert.deepEqual(smoked(), [next.folder, next.folder]);
  checkSealed(next.folder);
  assert.deepEqual(JSON.parse(readFileSync(ledger, 'utf8')), { current: second.key, publications: [first, second] });
});

// new behaviour
test('769 ANTI-REGRESSION: rebuild an absent recorded bundle', async (t) => {
  const fx = fixture(t);
  const { home, env, source, commit } = fx;
  const { run } = transport(source, env);
  const { materializeWorkflowBundle } = await import(new URL('./workflow-bundle.mjs', import.meta.url).href);
  const oracle = expected(fx, 'sonnet');
  const initial = await materializeWorkflowBundle({ home: home.folder, env, spawnSync: run });
  const bytes = checkBundle(initial, commit, oracle);
  const store = dirname(initial.folder);
  assert.equal(dirname(store), join(env.XDG_STATE_HOME, 'fabraik-lead', 'bundles'));
  const ledger = join(store, 'verified.json');
  const key = basename(initial.folder);
  const recorded = { current: key, publications: [{ key, sha256: hash(bytes) }] };
  assert.deepEqual(JSON.parse(readFileSync(ledger, 'utf8')), recorded);
  makeWritable(initial.folder);
  rmSync(initial.folder, { recursive: true });

  const smoke = t.mock.fn((file, args, options) => {
    assert.equal(resolve(options.cwd, args[0]), join(options.cwd, ENTRY));
    assert.equal(lstatSync(initial.folder, { throwIfNoEntry: false }), undefined);
    checkSealed(options.cwd);
    const result = run(file, args, options);
    assert.equal(result.status, 2);
    assert.equal(result.stderr.toString(), 'usage: node scripts/coordinator.mjs open --login NAME\n');
    return result;
  });
  const restored = await materializeWorkflowBundle({
    home: home.folder, env,
    spawnSync: (file, args, options) => file === process.execPath ? smoke(file, args, options) : run(file, args, options),
  });
  assert.equal(smoke.mock.callCount(), 1);
  assert.equal(restored.folder, initial.folder);
  assert.deepEqual(checkBundle(restored, commit, oracle), bytes);
  checkSealed(restored.folder);
  assert.deepEqual(JSON.parse(readFileSync(ledger, 'utf8')), recorded);
});

function launcher({ root, home, env }) {
  // The real launcher starts its own Git processes. Redirect only the canonical URL and allow only local transport.
  writeFileSync(join(root, 'git'), `#!/bin/sh
PATH="\${PATH#*:}"
export GIT_ALLOW_PROTOCOL=file
for arg do
  if [ "$arg" = fetch ]; then
    echo fetch >> "\${0%/*}/fetches"
    if [ -f "\${0%/*}/offline" ]; then echo 'fixture offline' >&2; exit 1; fi
  fi
done
exec git -c "url.\${0%/*}/canonical.insteadOf=${REMOTE}" "$@"
`, { mode: 0o755 });
  const machine = {
    PATH: `${root}:${process.env.PATH}`, HOME: root, XDG_CONFIG_HOME: join(root, 'config'), XDG_STATE_HOME: env.XDG_STATE_HOME,
  };
  const executable = fileURLToPath(new URL('../../fabraik-run.mjs', import.meta.url));
  const run = (...args) => {
    const result = spawnSync(process.execPath, [executable, ...args], {
      cwd: home.folder, env: machine, encoding: 'utf8', input: 'from stdin\n',
    });
    assert.ifError(result.error);
    return result;
  };
  run.hold = () => spawn(process.execPath, [executable, 'run', ENTRY, 'hold'], {
    cwd: home.folder, env: machine, timeout: 30000,
  });
  return run;
}

// new behaviour
test('769 ANTI-REGRESSION: dispatch only verified workflow commands', {
  skip: process.platform === 'win32' && 'the fixture uses a POSIX Git stand-in and signal termination',
}, (t) => {
  const fx = fixture(t);
  const { home, reviewed, env } = fx;
  const decoy = "console.log('Home decoy');\n";
  const unlisted = 'scripts/unlisted.mjs';
  put(home.folder, { [ENTRY]: decoy, [unlisted]: decoy });
  home.git(['add', ENTRY, unlisted]);
  home.commit();
  reviewed();
  const commit = commitCommand(fx, `import { readFileSync } from 'node:fs';
import { usage } from './lib/usage.mjs';
const args = process.argv.slice(2);
if (!args.length) {
  console.error(usage);
  process.exitCode = 2;
} else if (args[0] === 'terminate') {
  process.kill(process.pid, 'SIGTERM');
} else {
  console.log(JSON.stringify({ file: process.argv[1], cwd: process.cwd(), args, input: readFileSync(0, 'utf8') }));
  console.error('verified stderr');
  process.exitCode = 17;
}
`);
  const run = launcher(fx);
  const args = ['two words', '', '--flag', '$HOME', '*', 'a;b'];
  const child = run('run', ENTRY, ...args);
  assert.equal(child.status, 17, child.stderr);
  assert.equal(child.stderr, 'verified stderr\n');
  const key = `${commit.slice(0, 12)}-${expected(fx, 'sonnet').configHash}`;
  const file = join(env.XDG_STATE_HOME, 'fabraik-lead', 'bundles', hash(home.folder), key, ENTRY);
  assert.deepEqual(JSON.parse(child.stdout), { file, cwd: home.folder, args, input: 'from stdin\n' });

  const terminated = run('run', ENTRY, 'terminate');
  assert.equal(terminated.signal, 'SIGTERM', terminated.stderr);
  assert.equal(terminated.status, null);
  for (const path of [undefined, '--help', 'scripts/../scripts/coordinator.mjs', join(home.folder, ENTRY), unlisted, 'scripts/lib/usage.mjs', BOARD]) {
    const refused = path === undefined ? run('run') : run('run', path, 'refused');
    assert.ok(refused.status && refused.status !== 17, `${path}: ${refused.stderr}`);
    assert.equal(refused.stdout, '', path ?? 'missing command');
    assert.match(refused.stderr, /usage|command|script|manifest/i, path ?? 'missing command');
    assert.doesNotMatch(refused.stderr, /MODULE_NOT_FOUND|verified stderr|usage: node scripts\/coordinator\.mjs/, path ?? 'missing command');
  }
});

function rolloutCommand(version) {
  return `import { once } from 'node:events';
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { usage } from './lib/usage.mjs';
const version = '${version}';
const action = process.argv[2];
if (!action) {
  console.error(usage);
  process.exitCode = version === 'C' ? 1 : 2;
} else {
  appendFileSync(join(process.env.HOME, 'dispatches'), version);
  const report = () => {
    const { commit } = JSON.parse(readFileSync(new URL('../bundle.json', import.meta.url), 'utf8'));
    console.log(JSON.stringify({ version, commit, file: process.argv[1], action }));
  };
  report();
  if (action === 'hold') {
    await once(process.stdin.resume(), 'end');
    report();
  }
}
`;
}

function rollbackFixture(t) {
  const fx = fixture(t);
  const { root, home, env } = fx;
  const run = launcher(fx);
  const state = join(env.XDG_STATE_HOME, 'fabraik-lead');
  const store = join(state, 'bundles', hash(home.folder));
  const proof = join(state, 'workflow-git', hash(home.folder));
  const pin = join(root, 'config', 'fabraik', hash(home.folder), 'pin');
  const tip = join(proof, 'tip');
  const ledger = join(store, 'verified.json');
  const dispatches = () => readFileSync(join(root, 'dispatches'), 'utf8');
  const fetches = () => readFileSync(join(root, 'fetches'), 'utf8');
  const offline = () => {
    writeFileSync(join(root, 'offline'), '');
    const before = fetches();
    return () => assert.equal(fetches(), before, 'cached rollback attempted a fetch');
  };
  const hashes = new Map();
  const launch = (version, commit, model = 'sonnet', action = 'local') => {
    const child = run('run', ENTRY, action);
    assert.equal(child.status, 0, child.stderr);
    if (!hashes.has(model)) hashes.set(model, expected(fx, model).configHash);
    const path = join(store, `${commit.slice(0, 12)}-${hashes.get(model)}`);
    assert.deepEqual(JSON.parse(child.stdout), { version, commit, file: join(path, ENTRY), action });
    assert.equal(readFileSync(join(path, SEAT), 'utf8'), seat(model));
    return path;
  };
  const select = (target, commit) => {
    const child = run('pin', target);
    assert.equal(child.status, 0, child.stderr);
    assert.equal(readFileSync(pin, 'utf8').trim(), commit);
    assert.equal(lstatSync(pin).mode & 0o777, 0o600);
  };
  const refuse = (reason, ...args) => {
    const before = dispatches();
    const selection = readFileSync(ledger);
    const record = readFileSync(pin);
    const child = run(...args);
    assert.ok(child.status, child.stderr);
    assert.match(child.stderr, reason);
    assert.doesNotMatch(child.stderr, /usage: node fabraik-run|pin previous/i);
    assert.equal(child.stdout, '');
    assert.equal(dispatches(), before);
    assert.deepEqual(readFileSync(ledger), selection);
    assert.deepEqual(readFileSync(pin), record);
    return child.stderr;
  };

  const a = commitCommand(fx, rolloutCommand('A'));
  const first = launch('A', a);
  const b = commitCommand(fx, rolloutCommand('B'));
  const second = launch('B', b);
  assert.equal(dispatches(), 'AB');
  assert.equal(fetches(), 'fetch\nfetch\n');
  return { fx, run, launch, select, refuse, offline, a, b, first, second, pin, tip, ledger, proof, dispatches };
}

// new behaviour
test('769 ANTI-REGRESSION: refuse unproven rollback commits', {
  skip: process.platform === 'win32' && 'the launcher fixture uses a POSIX Git stand-in',
}, (t) => {
  const { fx, launch, select, refuse, offline, a, b, first, pin, tip, proof } = rollbackFixture(t);
  const { source, home, reviewed } = fx;
  const noFetch = offline();
  select(a, a);
  assert.equal(readFileSync(tip, 'utf8').trim(), b);
  const selectedPin = readFileSync(pin);
  const rejectPin = (target, reason) => refuse(reason, 'pin', target);
  rejectPin(a.slice(0, 12), /full|40 (?:lowercase )?hex/i);
  rejectPin(b, /tip|proper ancestor|strict ancestor/i);
  const tree = source.git(['rev-parse', 'HEAD^{tree}']);
  rejectPin(tree, /commit (?:object|directly)|not a commit|type.*tree/i);
  // Keep a real root commit with B's tree in the object store so an existence check alone would accept it.
  const unrelated = source.git(['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit-tree', tree], 'unrelated\n');
  mkdirSync(join(proof, 'objects', 'pack'), { recursive: true });
  source.git(['pack-objects', join(proof, 'objects', 'pack', 'pack')], `${unrelated}\n`);
  rejectPin(unrelated, /ancestor|ancestry/i);
  writeFileSync(pin, 'invalid\n');
  refuse(/invalid.*pin|pin.*(?:invalid|malformed|full)/i, 'run', ENTRY, 'local');
  writeFileSync(pin, selectedPin);
  const checked = readFileSync(tip);
  writeFileSync(tip, `${a}\n`);
  refuse(/tip|proper ancestor|strict ancestor/i, 'run', ENTRY, 'local');
  writeFileSync(tip, checked);
  replaceBoard(first, 'damaged\n');
  refuse(/bundle.*(?:hash|differ|damaged)|board-config/i, 'run', ENTRY, 'local');
  rejectPin(a, /bundle.*(?:hash|differ|damaged)|board-config/i);
  replaceBoard(first, selected[BOARD]);
  launch('A', a);
  noFetch();

  renameSync(proof, join(fx.root, 'absent-proof'));
  rejectPin(a, /proof|ancestry|fetch.*offline/i);
  refuse(/proof|ancestry|fetch.*offline/i, 'run', ENTRY, 'local');
  const lock = { version: 2, canonical: CANONICAL, tag: TAG, commit: fx.first.commit, id: ID, assetId: ASSET_ID, digest: fx.first.digest };
  put(home.folder, { [LOCK]: json(lock) });
  home.git(['add', LOCK]);
  home.commit();
  reviewed();
  rejectPin(a, /release|Git (?:mode|lock)/i);
});

// new behaviour
test('769 ANTI-REGRESSION: offline rollback survives a broken candidate', {
  skip: process.platform === 'win32' && 'the launcher fixture uses a POSIX Git stand-in',
}, async (t) => {
  const { fx, run, launch, select, refuse, offline, a, b, first, second, pin, tip, ledger, dispatches } = rollbackFixture(t);
  const { root, home, reviewed, env } = fx;
  const held = run.hold();
  const closed = once(held, 'close');
  const lines = createInterface({ input: held.stdout })[Symbol.asyncIterator]();
  const report = async () => {
    const line = await lines.next();
    assert.ok(!line.done, 'held command stopped before reporting its bundle');
    return JSON.parse(line.value);
  };
  const original = { version: 'B', commit: b, file: join(second, ENTRY), action: 'hold' };
  try {
    assert.deepEqual(await report(), original);
    const before = readFileSync(ledger);
    const c = commitCommand(fx, rolloutCommand('C'));
    const broken = run('run', ENTRY, 'local');
    const noFetch = offline();
    select('previous', b);
    assert.ok(broken.status, broken.stderr);
    assert.match(broken.stderr, /smoke/i);
    assert.match(broken.stderr, /pin previous/i);
    assert.equal(broken.stdout, '');
    assert.equal(dispatches(), 'ABB');
    assert.deepEqual(readFileSync(ledger), before);
    assert.equal(readFileSync(tip, 'utf8').trim(), c);
    launch('B', b);
    select(a, a);
    launch('A', a);
    assert.equal(JSON.parse(readFileSync(ledger, 'utf8')).current, basename(first));
    const { collectWorkflowBundles } = await import(new URL('./workflow-bundle.mjs', import.meta.url).href);
    const collection = await collectWorkflowBundles({
      home: home.folder, env,
      readReferences: () => ({ live: [basename(second)], parked: [], resumable: [], unresolved: [], rollback: [basename(first)] }),
    });
    assert.deepEqual(collection.problems, []);
    assert.deepEqual(collection.retained.sort(), [basename(first), basename(second)].sort());
    makeWritable(first);
    rmSync(first, { recursive: true });
    launch('A', a, 'sonnet', 'prepare-remote');
    checkSealed(first);

    put(home.folder, { [SETTINGS]: settings('haiku') });
    home.git(['add', SETTINGS]);
    home.commit();
    reviewed();
    home.git(['switch', '-qc', 'local']);
    put(home.folder, { [SETTINGS]: settings('opus') });
    home.git(['add', SETTINGS]);
    home.commit();
    put(home.folder, { [SETTINGS]: 'dirty\n', 'note.txt': 'untracked\n' });
    const homeState = () => [
      home.git(['rev-parse', 'HEAD', 'refs/remotes/origin/main']), home.git(['status', '--porcelain']),
      readFileSync(join(home.folder, SETTINGS), 'utf8'), readFileSync(join(home.folder, 'note.txt'), 'utf8'),
    ];
    const local = homeState();
    launch('A', a, 'haiku');
    select(b, b);
    launch('B', b, 'haiku');
    select(a, a);
    const d = commitCommand(fx, rolloutCommand('D'));
    unlinkSync(join(root, 'offline'));
    launch('A', a, 'haiku', 'prepare-remote');
    writeFileSync(join(root, 'offline'), '');
    assert.deepEqual(homeState(), local);
    home.git(['update-ref', '-d', 'refs/remotes/origin/main']);
    const resumed = run('resume');
    assert.equal(resumed.status, 0, resumed.stderr);
    assert.equal(readFileSync(pin, 'utf8').trim(), '');
    noFetch();

    home.git(['restore', SETTINGS]);
    unlinkSync(join(home.folder, 'note.txt'));
    home.git(['switch', '-q', 'main']);
    reviewed();
    const unavailable = refuse(/fetch.*offline/i, 'run', ENTRY, 'local');
    assert.match(unavailable, /retry.*connect/i);
    unlinkSync(join(root, 'offline'));
    launch('D', d, 'haiku');
    held.stdin.end();
    assert.deepEqual(await report(), original);
    assert.deepEqual(await closed, [0, null]);
  } finally {
    if (!held.stdin.writableEnded) held.stdin.end();
    await closed;
  }
});

function resolverFixture(t) {
  const fx = fixture(t);
  const env = { ...fx.env, XDG_CONFIG_HOME: join(fx.root, 'config') };
  const { run } = transport(fx.source, env);
  const pin = join(env.XDG_CONFIG_HOME, 'fabraik', hash(fx.home.folder), 'pin');
  return { fx, pin, options: { home: fx.home.folder, env, spawnSync: run } };
}

// new behaviour
test('769 ANTI-REGRESSION: resume requires a pin for this Home', async (t) => {
  const { fx, pin, options } = resolverFixture(t);
  const { resolveWorkflowBundle } = await import(new URL('./workflow-bundle.mjs', import.meta.url).href);
  commitCommand(fx, rolloutCommand('B'));
  await resolveWorkflowBundle({ ...options, action: { pin: fx.commit } });
  const selected = readFileSync(pin, 'utf8');
  assert.equal(selected.trim(), fx.commit);
  const wrong = join(options.home, 'docs');
  const otherPin = join(options.env.XDG_CONFIG_HOME, 'fabraik', hash(wrong), 'pin');
  await assert.rejects(resolveWorkflowBundle({ ...options, home: wrong, action: 'resume' }), /pin|Home.*root/i);
  assert.equal(lstatSync(otherPin, { throwIfNoEntry: false }), undefined);
  assert.equal(readFileSync(pin, 'utf8'), selected);
  unlinkSync(pin);
  await assert.rejects(resolveWorkflowBundle({ ...options, action: 'resume' }), /pin/i);
  assert.equal(lstatSync(pin, { throwIfNoEntry: false }), undefined);
});

// new behaviour
test('769 ANTI-REGRESSION: changed selection discards the staged candidate', async (t) => {
  const { fx, pin, options } = resolverFixture(t);
  const { resolveWorkflowBundle } = await import(new URL('./workflow-bundle.mjs', import.meta.url).href);
  const initial = await resolveWorkflowBundle(options);
  assert.equal(initial.commit, fx.commit);
  const store = dirname(initial.folder);
  const ledger = join(store, 'verified.json');
  const before = readFileSync(ledger);
  const entries = readdirSync(store).sort();
  const next = commitCommand(fx, rolloutCommand('B'));
  await assert.rejects(resolveWorkflowBundle({
    ...options,
    spawnSync: (file, args, settings) => {
      if (file === process.execPath) {
        assert.equal(JSON.parse(readFileSync(join(settings.cwd, 'bundle.json'), 'utf8')).commit, next);
        writeFileSync(pin, `${fx.commit}\n`, { mode: 0o600 });
      }
      return options.spawnSync(file, args, settings);
    },
  }), /selection changed.*retry/i);
  assert.equal(readFileSync(pin, 'utf8').trim(), fx.commit);
  assert.deepEqual(readFileSync(ledger), before);
  assert.deepEqual(readdirSync(store).sort(), entries, 'stale selection left a candidate in the bundle store');
});

// new behaviour
test('769 ANTI-REGRESSION: verify private folders before preparation', {
  skip: process.platform !== 'linux' && 'the simulated platform observations use a Linux filesystem',
}, async (t) => {
  const { home, env } = fixture(t);
  const { materializeWorkflowBundle } = await import(new URL('./workflow-bundle.mjs', import.meta.url).href);
  const store = join(env.XDG_STATE_HOME, 'fabraik-lead', 'bundles', hash(home.folder));
  const descriptor = Object.getOwnPropertyDescriptor(process, 'platform');
  assert.ok(descriptor);
  const profile = t.mock.method(os, 'homedir', () => home.folder);
  const listing = t.mock.method(childProcess, 'execFileSync', (file, args) => {
    assert.equal(file, '/bin/ls');
    assert.equal(args[0], '-lde');
    return args[1] === store ? 'drwx------ +\n 0: group:everyone allow add_file,only_inherit\n' : 'drwx------\n';
  });
  // Include the Git version probe, which runs before the injected transport.
  const preparation = t.mock.method(childProcess, 'spawnSync', (file) => {
    throw new Error(`unexpected preparation with ${file}`);
  });
  try {
    syncBuiltinESMExports();
    const build = () => materializeWorkflowBundle({ home: home.folder, env });
    Object.defineProperty(process, 'platform', { ...descriptor, value: 'win32' });
    await assert.rejects(build(), /profile/i);
    Object.defineProperty(process, 'platform', { ...descriptor, value: 'darwin' });
    await assert.rejects(build(), /access control list|ACL/i);
    assert.deepEqual(preparation.mock.calls.map(({ arguments: [file] }) => file), [], 'Git or smoke ran before refusal');
  } finally {
    Object.defineProperty(process, 'platform', descriptor);
    preparation.mock.restore();
    listing.mock.restore();
    profile.mock.restore();
    syncBuiltinESMExports();
  }
});

// new behaviour
test('769 ANTI-REGRESSION: unpinned launches enforce Home and release admission', async (t) => {
  const { fx, options } = resolverFixture(t);
  const { home, first, reviewed, commit } = fx;
  const { resolveWorkflowBundle } = await import(new URL('./workflow-bundle.mjs', import.meta.url).href);
  const exec = t.mock.fn(serve(t, { first }));
  const launch = () => resolveWorkflowBundle({ ...options, exec });
  // The launcher has its own admission path, so the materializer's release checks cannot prove it.
  put(home.folder, { 'wiki/note.md': 'Wiki edit.\n' });
  await assert.rejects(launch(), /dirty|clean|uncommitted/i);
  home.git(['restore', 'wiki/note.md']);
  const lock = { version: 2, canonical: CANONICAL, tag: TAG, commit: COMMIT, id: ID, assetId: ASSET_ID, digest: first.digest };
  put(home.folder, { [LOCK]: json(lock) });
  home.git(['add', LOCK]);
  home.commit();
  reviewed();
  checkBundle(await launch(), COMMIT, expected(fx, 'sonnet'));
  assert.deepEqual(exec.mock.calls.map(({ arguments: [args] }) => args.slice(0, 3)), [
    ['release', 'verify', TAG], ['release', 'verify-asset', TAG],
  ]);
  first.commit = commit;
  await assert.rejects(launch(), /lock.*commit|commit.*(differ|mismatch)/i);
});

// new behaviour
test('768 ANTI-REGRESSION: collection keeps every reference and five verified publications', async (t) => {
  const { root, home, env, source, reviewed, commit } = fixture(t);
  const { run } = transport(source, env);
  const { materializeWorkflowBundle, collectWorkflowBundles } = await import(new URL('./workflow-bundle.mjs', import.meta.url).href);
  const publish = async (number) => {
    put(home.folder, { 'GLOSSARY.md': `# Glossary ${number}\n` });
    home.git(['add', 'GLOSSARY.md']);
    home.commit();
    reviewed();
    return materializeWorkflowBundle({ home: home.folder, env, spawnSync: run });
  };

  // All keys share a canonical commit. Reopen an older current key outside the newest five.
  /** @type {string[]} */
  const folders = [];
  for (let i = 0; i < 12; i++) folders.push((await publish(i)).folder);
  const keys = folders.map((folder) => basename(folder));
  const store = dirname(folders[0]);
  const ledger = join(store, 'verified.json');
  const records = folders.map((folder, i) => ({ key: keys[i], sha256: hash(readFileSync(join(folder, 'bundle.json'))) }));
  assert.equal((await publish(5)).built, false);
  const before = readFileSync(ledger);
  assert.deepEqual(JSON.parse(before.toString()), { current: keys[5], publications: records });
  utimesSync(folders[6], 2000000000, 2000000000);
  utimesSync(folders[7], 1000000000, 1000000000);
  assert.equal(typeof collectWorkflowBundles, 'function', 'missing collectWorkflowBundles export');

  const references = { live: [keys[0]], parked: [keys[1]], resumable: [keys[2]], unresolved: [keys[3]], rollback: [keys[4]] };
  const collect = (readReferences) => collectWorkflowBundles({ home: home.folder, env, readReferences });
  const { live, parked, resumable, unresolved } = references;
  const initial = readdirSync(store).sort();
  for (const invalid of [{ live, parked, resumable, unresolved }, { ...references, live: [commit] }]) {
    await assert.rejects(collect(() => invalid), /inventory|reference|rollback|key|commit/i);
    assert.deepEqual(readFileSync(ledger), before);
    assert.deepEqual(readdirSync(store).sort(), initial);
    checkSealed(folders[6]);
  }

  const lock = join(store, 'bundle.lock');
  const rename = renameSync;
  let stillRecorded = true;
  const move = t.mock.method(fs, 'renameSync', (from, to) => {
    if (!basename(String(to)).startsWith('.collect-')) return rename(from, to);
    assert.equal(from, folders[6]);
    stillRecorded = readFileSync(ledger, 'utf8').includes(keys[6]);
    throw new Error('interrupted move');
  });
  syncBuiltinESMExports();
  try {
    const report = await collect(() => references).then(
      ({ problems }) => problems.join('\n'), (error) => error.message);
    assert.match(report, /interrupted move/);
  } finally {
    move.mock.restore();
    syncBuiltinESMExports();
  }
  assert.equal(stillRecorded, false, 'victim still in ledger when moved');
  checkSealed(folders[6]);
  assert.equal(hash(readFileSync(join(folders[6], 'bundle.json'))), records[6].sha256);
  const tip = home.git(['rev-parse', 'HEAD']);
  assert.equal((await publish(6)).folder, folders[6]);
  const retry = JSON.parse(readFileSync(ledger, 'utf8'));
  assert.equal(retry.current, keys[6]);
  assert.deepEqual(retry.publications.filter(({ key }) => key === keys[6]), [records[6]]);
  home.git(['restore', '--source', tip, '--staged', '--worktree', 'GLOSSARY.md']);
  home.git(['update-ref', 'refs/heads/main', tip]);
  reviewed();
  writeFileSync(ledger, before);
  assert.deepEqual(readdirSync(store).sort(), initial);

  const result = await collect(() => {
    assert.equal(externalLockProbe(lock), 'busy');
    return references;
  });
  const kept = [0, 1, 2, 3, 4, 5, 7, 8, 9, 10, 11];
  assert.deepEqual(result.removed, [keys[6]]);
  assert.deepEqual(result.retained.toSorted(), kept.map((i) => keys[i]).sort());
  assert.deepEqual(result.problems, []);
  assert.deepEqual(readdirSync(store).sort(), initial.filter((name) => name !== keys[6]));
  assert.deepEqual(JSON.parse(readFileSync(ledger, 'utf8')), { current: keys[5], publications: kept.map((i) => records[i]) });
  for (const i of kept) {
    checkSealed(folders[i]);
    assert.equal(hash(readFileSync(join(folders[i], 'bundle.json'))), records[i].sha256);
  }

  // Drop one pin and interrupt the first destructive step. The original name must already be free.
  let interrupted = '';
  const removal = t.mock.method(fs, 'unlinkSync', (path) => {
    interrupted = String(path);
    assert.equal(externalLockProbe(lock), 'busy');
    assert.equal(lstatSync(folders[0], { throwIfNoEntry: false }), undefined);
    assert.ok(!readFileSync(ledger, 'utf8').includes(keys[0]));
    throw new Error('interrupted unlink');
  });
  syncBuiltinESMExports();
  try {
    const report = await collect(() => ({ ...references, live: [] })).then(
      ({ problems }) => problems.join('\n'), (error) => error.message);
    assert.match(report, /interrupted unlink/);
  } finally {
    removal.mock.restore();
    syncBuiltinESMExports();
  }
  assert.ok(interrupted);
  const stage = relative(store, interrupted).split(sep)[0];
  assert.ok(!keys.includes(stage) && stage !== '..');
  assert.ok(lstatSync(interrupted).isFile());
  const restored = await publish(0);
  assert.equal(restored.folder, folders[0]);
  assert.equal(restored.built, true);
  assert.equal(hash(readFileSync(join(restored.folder, 'bundle.json'))), records[0].sha256);

  // The newest damaged publication cannot displace a good one. Valid JSON alone cannot replace a ledger digest.
  replaceBoard(folders[11], 'damaged\n');
  const metadata = join(folders[1], 'bundle.json');
  const altered = readFileSync(metadata, 'utf8') + '\n';
  chmodSync(metadata, 0o644);
  writeFileSync(metadata, altered);
  chmodSync(metadata, 0o444);
  const foreign = join(root, 'foreign.mjs');
  const board = join(folders[2], BOARD);
  if (process.platform === 'win32') {
    linkSync(board, foreign);
  } else {
    chmodSync(dirname(board), 0o755);
    renameSync(board, foreign);
    symlinkSync(foreign, board);
    chmodSync(dirname(board), 0o555);
  }
  const writable = join(folders[3], BOARD);
  chmodSync(writable, 0o644);
  const unknown = `${commit.slice(0, 12)}-${'f'.repeat(64)}`;
  put(join(store, unknown), { note: 'unrecorded' });
  const final = await collect(() => ({ live: [], parked: [], resumable: [], unresolved: [], rollback: [] }));
  assert.deepEqual(final.removed.toSorted(), [keys[4], keys[5]].sort());
  for (const name of [keys[1], keys[2], keys[3], keys[11], unknown, stage]) {
    assert.ok(final.problems.some((message) => message.includes(name) && message.trim() !== name), name);
  }
  for (const i of [4, 5]) assert.equal(lstatSync(folders[i], { throwIfNoEntry: false }), undefined);
  for (const i of [0, 7, 8, 9, 10]) checkSealed(folders[i]);
  assert.equal(readFileSync(metadata, 'utf8'), altered);
  if (process.platform === 'win32') assert.equal(lstatSync(foreign).nlink, 2);
  else assert.ok(lstatSync(board).isSymbolicLink());
  assert.equal(lstatSync(foreign).mode & 0o222, 0);
  assert.equal(readFileSync(foreign, 'utf8'), selected[BOARD]);
  assert.ok(lstatSync(writable).mode & 0o200);
  assert.equal(readFileSync(join(folders[11], BOARD), 'utf8'), 'damaged\n');
  assert.equal(readFileSync(join(store, unknown, 'note'), 'utf8'), 'unrecorded');
  assert.ok(lstatSync(interrupted).isFile());
});
