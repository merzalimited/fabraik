// One Home and one canonical repository. Redirect the inspected fetch locally and serve GitHub in process.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { test } from 'node:test';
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
  const build = (state = env.XDG_STATE_HOME) => materializeWorkflowBundle({
    home: home.folder, env: { ...env, XDG_STATE_HOME: state }, exec, spawnSync: run,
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
