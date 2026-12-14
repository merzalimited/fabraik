// A synthetic immutable release at the gh boundary; no test contacts GitHub.
// Recurring cost: about sixty small Git fixtures, sixteen with a linked worktree, and five CLI subprocesses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gitEnvironment, recordIndexModes, REGION_START, REGION_END } from './factory-sync.mjs';
import { installFakeGh } from './fake-gh.mjs';
import { attestationReply, releaseFetchPreload, releaseReplies } from '../integration/init-fixture.mjs';

// Loaded inside each test, by URL so the type check holds while the module is absent and each test fails on its own.
const loadEject = () => import(new URL('./fabraik-eject.mjs', import.meta.url).href);

const hash = (data) => createHash('sha256').update(data).digest('hex');
const CANONICAL = 'zaingulel/fabraik';
const TAG = '0.1.0-fixture.1';
const REGION = 'Shared rules.\n';
const MANIFEST_PATH = '.agents/factory-manifest.json';
const SETTINGS_PATH = '.agents/factory-settings.json';
const HOOK_PATH = '.githooks/fixture';
const DEMO_PATH = '.agents/skills/demo/SKILL.md';
const STOCK_MODULE = 'scripts/lib/stock.mjs';
const SEAT_PATH = '.codex/agents/builder.toml';
const GREPTILE_PATH = '.agents/skills/greptile/SKILL.md';
const SHARED_SEAT = 'model = "gpt-6.1-sol"\nmodel_reasoning_effort = "medium"\ndeveloper_instructions = """Build the approved plan."""\n';
const RENDERED_SEAT = 'model = "gpt-6-luna"\nmodel_reasoning_effort = "medium"\ndeveloper_instructions = """Build the approved plan."""\n';
const APP = 'console.log("product");\n';

// The release's file entries; AGENTS.md carries only its shared region.
const RELEASED = {
  'CLAUDE.md': '@AGENTS.md\n',
  [HOOK_PATH]: 'console.log("hook");\n',
  [STOCK_MODULE]: 'export const stock = 1;\n',
  [DEMO_PATH]: '# Demo skill\n',
  '.agents/templates/[x].md': '# Stock template\n',
  [SEAT_PATH]: SHARED_SEAT,
  [GREPTILE_PATH]: '# Greptile skill\n',
};
const ENTRIES = [
  { path: 'AGENTS.md', region: 'factory-shared', sha256: hash(REGION) },
  ...Object.entries(RELEASED).map(([path, data]) => ({ path, sha256: hash(data), ...(path === HOOK_PATH ? { executable: true } : {}) })),
];
const PAYLOAD = JSON.stringify({ format: 1, tag: TAG, renderer: 1, decisions: ['Keep customer files.'], requiredSettings: [], manifest: { canonical: CANONICAL, entries: ENTRIES },
  files: [{ path: 'AGENTS.md', base64: Buffer.from(REGION).toString('base64') }, ...Object.entries(RELEASED).map(([path, data]) => ({ path, base64: Buffer.from(data).toString('base64') }))] });
const REPLIES = releaseReplies([{ canonical: CANONICAL, tag: TAG, bytes: PAYLOAD, commit: 'c'.repeat(40) }]);
const RECEIPT = { tag: TAG, id: 10, assetId: 100, digest: `sha256:${hash(PAYLOAD)}` };
const RECORD = { canonical: CANONICAL, entries: ENTRIES, release: RECEIPT, seatDefaults: { codex: { builder: { model: 'gpt-6.1-sol' } } } };

// The adopter tree: every released path but the Greptile one, which "greptile": false leaves out, the seat rendered with
// its settings override, and the adopter's own files.
const TREE = {
  'AGENTS.md': `# Customer\n${REGION_START}\n${REGION}${REGION_END}\nCustomer rules.\n`,
  ...Object.fromEntries(Object.entries(RELEASED).filter(([path]) => path !== GREPTILE_PATH)),
  [SEAT_PATH]: RENDERED_SEAT,
  [SETTINGS_PATH]: '{"version":1,"greptile":false,"seats":{"codex":{"builder":{"model":"gpt-6-luna"}}}}\n',
  '.agents/REPOSITORY.md': '# Profile\n',
  '.agents/skills/custom/SKILL.md': '# Custom skill\n',
  '.agents/templates/x.md': '# Custom template\n',
  'app.js': APP,
  'scripts/own/stock.mjs': 'export const stock = 2;\n',
  'scripts/own-user.mjs': "import { stock } from './own/stock.mjs';\nconsole.log(stock);\n",
  'package.json': '{"name":"eject-fixture","private":true,"scripts":{"test":"node --test"}}\n',
};

// Hand-written verdicts for the fixture as built. A path not named here may only be kept as custom or go unreported.
const VERIFIED = {
  'CLAUDE.md': 'remove',
  [HOOK_PATH]: 'remove',
  [STOCK_MODULE]: 'remove',
  [DEMO_PATH]: 'remove',
  '.agents/templates/[x].md': 'remove',
  [SEAT_PATH]: 'remove',
  [MANIFEST_PATH]: 'remove record',
  'AGENTS.md': 'keep manual',
  [GREPTILE_PATH]: 'left out',
  [SETTINGS_PATH]: 'keep customer-owned',
  '.agents/REPOSITORY.md': 'keep customer-owned',
  'package.json': 'keep customer-owned',
  '.agents/skills/custom/SKILL.md': 'keep custom',
  '.agents/templates/x.md': 'keep custom',
  'scripts/own/stock.mjs': 'keep custom',
  'scripts/own-user.mjs': 'keep custom',
};
// Longest first, so a "remove record" line is never read as "remove".
const VERDICTS = ['keep customer-owned', 'refuse ambiguous', 'refuse dependent', 'refuse modified', 'remove record', 'keep manual', 'keep custom', 'left out', 'remove'];

/** Each "<verdict> <path>" line, as a map from path to verdict. @param {string[]} lines */
function verdicts(lines) {
  const found = new Map();
  for (const line of lines) {
    const verdict = VERDICTS.find((word) => line.startsWith(`${word} `));
    if (verdict === undefined) continue;
    const path = line.slice(verdict.length + 1);
    assert.ok(!found.has(path), `two verdicts for ${path}:\n${lines.join('\n')}`);
    found.set(path, verdict);
  }
  return found;
}
/** @param {string[]} lines @param {Record<string, string>} expected */
function assertVerdicts(lines, expected) {
  const found = verdicts(lines);
  assert.deepEqual(Object.fromEntries(Object.keys(expected).map((path) => [path, found.get(path)])), expected, lines.join('\n'));
  assert.deepEqual([...found].filter(([path, verdict]) => !Object.hasOwn(expected, path) && verdict !== 'keep custom'), [], lines.join('\n'));
}
/** A refusal before any per-path verdict. @param {{ status: number, lines: string[] }} result @param {number} code */
function assertRefusedWhole({ status, lines }, code) {
  assert.equal(status, code, lines.join('\n'));
  assert.ok(lines.length > 0, 'a refusal names its cause');
  assert.deepEqual([...verdicts(lines)], [], lines.join('\n'));
}

// The same walk as fabraik-installation.test.mjs's, which that test file does not export; .git included.
function snapshot(root) {
  const files = {};
  const walk = (path) => {
    for (const name of readdirSync(join(root, path)).sort()) {
      const relative = path ? `${path}/${name}` : name;
      const full = join(root, relative); const stat = lstatSync(full);
      if (stat.isDirectory()) walk(relative);
      else files[relative] = `${stat.mode}:${stat.isSymbolicLink() ? readlinkSync(full) : hash(readFileSync(full))}`;
    }
  };
  walk(''); return files;
}

const releaseExec = ({ gh, attested }) => (args) => {
  if (args[0] === 'release') return attestationReply(args, attested);
  if (args[0] === 'api' && Object.hasOwn(gh, args[1])) return gh[args[1]];
  throw new Error(`unexpected gh call: ${JSON.stringify(args)}`);
};

/**
 * A committed adopter repository on `trunk` with no remote, in the folder `folder`. `files` adds or replaces paths, null
 * removing one, and `record` rewrites the committed manifest.
 * @param {import('node:test').TestContext} t
 * @param {{ files?: Record<string, string | null>, record?: (record: Record<string, unknown>) => Record<string, unknown>, folder?: string }} [options]
 */
function ejectFixture(t, { files = {}, record = (value) => value, folder = 'target' } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'fabraik-eject-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const target = join(root, folder);
  const isolation = { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, 'absent-global-config') };
  const gitEnv = { ...gitEnvironment(), ...isolation, GIT_OPTIONAL_LOCKS: '0', GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid' };
  /** @param {string[]} args @param {string} [input] */
  const git = (args, input) => {
    const run = spawnSync('git', ['-C', target, ...args], { encoding: 'utf8', env: gitEnv, input });
    assert.equal(run.status, 0, run.stderr); return run.stdout;
  };
  const init = spawnSync('git', ['init', '--quiet', '--initial-branch=trunk', target], { encoding: 'utf8', env: gitEnv });
  assert.equal(init.status, 0, init.stderr);
  // Full-tree snapshots require no asynchronous Git housekeeping.
  git(['config', 'maintenance.auto', 'false']);
  git(['config', 'commit.gpgSign', 'false']);
  const put = (path, data) => { mkdirSync(dirname(join(target, path)), { recursive: true }); writeFileSync(join(target, path), data); };
  const commit = (message) => { git(['add', '--all']); git(['commit', '--quiet', '-m', message]); };
  const tree = { ...TREE, [MANIFEST_PATH]: JSON.stringify(record(structuredClone(RECORD))), ...files };
  for (const [path, data] of Object.entries(tree)) if (data !== null) put(path, data);
  chmodSync(join(target, HOOK_PATH), 0o755);
  recordIndexModes(target, ENTRIES.filter((entry) => typeof tree[entry.path] === 'string'));
  commit('Install the fixture release');
  assert.equal(git(['status', '--porcelain']), '');
  return {
    root, target, git, put, gitEnv,
    env: { ...process.env, ...isolation },
    state: () => ({ files: snapshot(target), head: git(['rev-parse', 'HEAD']), index: git(['ls-files', '--stage', '-z']) }),
    /** @param {(options: Record<string, unknown>) => Promise<number>} runEject @param {Record<string, unknown>} [overrides] */
    async run(runEject, overrides = {}) {
      const lines = [];
      const status = await runEject({ target, dryRun: true, exec: releaseExec(REPLIES), log: (line) => lines.push(line), env: this.env, platform: process.platform, ...overrides });
      return { status, lines };
    },
  };
}

// The hand list of the fixture's deletion set, in Git's path order, and of what eject keeps.
const REMOVED = Object.keys(VERIFIED).filter((path) => VERIFIED[path].startsWith('remove')).sort();
const KEPT_PATHS = Object.keys(VERIFIED).filter((path) => VERIFIED[path].startsWith('keep'));

/** Gives an ejectFixture a committer identity and `trunk` as origin's identified default branch. @param {ReturnType<typeof ejectFixture>} fixture */
function identifyDefault(fixture) {
  fixture.git(['config', 'user.name', 'Fixture']);
  fixture.git(['config', 'user.email', 'fixture@example.invalid']);
  fixture.git(['update-ref', 'refs/remotes/origin/trunk', 'HEAD']);
  fixture.git(['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/trunk']);
}

/**
 * An ejectFixture made ready for apply by identifyDefault, its target a linked worktree at `worktree` on a new `branch`,
 * on `trunk` itself (the main checkout moving to `work` to free it), or detached when `branch` is null. `start` is the
 * commit the worktree begins at.
 * @param {import('node:test').TestContext} t
 * @param {{ branch?: string | null, files?: Record<string, string | null> }} [options]
 */
function applyFixture(t, { branch = 'eject', files } = {}) {
  const main = ejectFixture(t, { files });
  identifyDefault(main);
  const target = join(main.root, 'worktree');
  if (branch === 'trunk') main.git(['switch', '--quiet', '-c', 'work']);
  main.git(['worktree', 'add', '--quiet', ...(branch === null ? ['--detach', target] : branch === 'trunk' ? [target, 'trunk'] : ['-b', branch, target])]);
  /** @param {string[]} args */
  const git = (args) => {
    const run = spawnSync('git', ['-C', target, ...args], { encoding: 'utf8', env: main.gitEnv });
    assert.equal(run.status, 0, run.stderr); return run.stdout;
  };
  return {
    main, target, git,
    start: git(['rev-parse', 'HEAD']).trim(),
    /** @param {string} path @param {string} data */
    put: (path, data) => { mkdirSync(dirname(join(target, path)), { recursive: true }); writeFileSync(join(target, path), data); },
    // Both checkouts' files, the shared .git folder included, and the worktree's HEAD, index and every ref.
    state: () => ({ files: { main: snapshot(main.target), worktree: snapshot(target) }, head: git(['rev-parse', '--symbolic-full-name', 'HEAD']) + git(['rev-parse', 'HEAD']), index: git(['ls-files', '--stage', '-z']), refs: git(['for-each-ref']) }),
    /** @param {(options: Record<string, unknown>) => Promise<number>} runEject @param {Record<string, unknown>} [overrides] */
    run: (runEject, overrides = {}) => main.run(runEject, { target, dryRun: false, ...overrides }),
  };
}

/**
 * Runs node scripts/fabraik.mjs with `args`, its gh a fake serving the fixture release and `extra` added to its
 * environment; `fetchCalls` records any public release fetch.
 * @param {import('node:test').TestContext} t @param {ReturnType<typeof ejectFixture>} fixture @param {string[]} args @param {Record<string, string>} [extra]
 */
function runCli(t, fixture, args, extra = {}) {
  const fake = installFakeGh('fabraik-eject-gh-', `const args = process.argv.slice(2);
const attest = (() => {
  const { readFileSync } = require('node:fs'); const { createHash } = require('node:crypto'); const { isAbsolute } = require('node:path');
  return ${attestationReply};
})();
const replies = JSON.parse(process.env.FAKE_REPLIES);
if (args[0] === 'release') {
  try { process.stdout.write(attest(args, JSON.parse(process.env.FAKE_ATTESTED))); } catch (error) { process.stderr.write(error.message); process.exitCode = 2; }
} else if (args[0] === 'api' && Object.hasOwn(replies, args[1])) process.stdout.write(replies[args[1]]);
else { process.stderr.write('unexpected gh invocation'); process.exitCode = 2; }`);
  t.after(() => fake.cleanup());
  const publicReplies = join(fixture.root, 'public-replies.json');
  const fetchCalls = join(fixture.root, 'fetch-calls.ndjson');
  writeFileSync(publicReplies, '{}');
  writeFileSync(fetchCalls, '');
  const env = fake.env({ ...fixture.env, FAKE_REPLIES: JSON.stringify(REPLIES.gh), FAKE_ATTESTED: JSON.stringify(REPLIES.attested), FAKE_PUBLIC_RELEASE: publicReplies, FAKE_RELEASE_CALLS: fetchCalls, ...extra });
  const cli = fileURLToPath(new URL('../fabraik.mjs', import.meta.url));
  return { run: spawnSync(process.execPath, [releaseFetchPreload, cli, ...args], { encoding: 'utf8', env }), fetchCalls };
}

test('eject dry run lists every verified stock file and the record, keeps the manual, customer-owned and custom files, and writes nothing', async (t) => {
  const installed = ejectFixture(t);
  // The disk keeps no executable bit where Git is told not to honour it; the index still records 100755.
  const modeless = ejectFixture(t);
  modeless.git(['config', 'core.fileMode', 'false']);
  chmodSync(join(modeless.target, HOOK_PATH), 0o644);
  assert.match(modeless.git(['ls-files', '--stage', '--', HOOK_PATH]), /^100755 /);
  assert.equal(modeless.git(['status', '--porcelain']), '');
  const { runEject } = await loadEject();
  for (const fixture of [installed, modeless]) {
    const before = fixture.state();
    const { status, lines } = await fixture.run(runEject);
    assert.equal(status, 0, lines.join('\n'));
    assertVerdicts(lines, VERIFIED);
    assert.deepEqual(fixture.state(), before);
  }

  // The manual committed as a link to a regular file, and a manual with a second start marker: neither shared region
  // can be read, which is never reported as present or absent.
  const linkedManual = ejectFixture(t, { files: { 'AGENTS.md': null, 'manual.md': TREE['AGENTS.md'] } });
  symlinkSync('manual.md', join(linkedManual.target, 'AGENTS.md'), 'file');
  linkedManual.git(['add', '--all']);
  linkedManual.git(['commit', '--quiet', '-m', 'Link the manual']);
  assert.match(linkedManual.git(['ls-files', '--stage', '--', 'AGENTS.md']), /^120000 /);
  const twoStarts = ejectFixture(t, { files: { 'AGENTS.md': `# Customer\n${REGION_START}\n${REGION_START}\n${REGION}${REGION_END}\n` } });
  for (const fixture of [linkedManual, twoStarts]) {
    const before = fixture.state();
    const { lines } = await fixture.run(runEject);
    assert.ok(lines.some((line) => line.startsWith('AGENTS.md shared region: unavailable: ')), lines.join('\n'));
    assert.deepEqual(fixture.state(), before);
  }
});

test('eject dry run refuses a stock file modified on disk, staged only, only in HEAD behind a clean filter, or with a changed executable bit, naming the path', async (t) => {
  const disk = ejectFixture(t);
  disk.put(DEMO_PATH, '# Demo skill, edited on disk\n');

  const staged = ejectFixture(t);
  const edited = staged.git(['hash-object', '-w', '--stdin'], 'edited\n').trim();
  staged.git(['update-index', '--cacheinfo', `100644,${edited},CLAUDE.md`]);
  assert.equal(staged.git(['rev-parse', ':CLAUDE.md']).trim(), edited);
  assert.equal(staged.git(['cat-file', 'blob', 'HEAD:CLAUDE.md']), RELEASED['CLAUDE.md']);
  assert.equal(readFileSync(join(staged.target, 'CLAUDE.md'), 'utf8'), RELEASED['CLAUDE.md']);

  // A clean filter commits "edited" while the disk holds the expected rendering, and Git reports no change; staging the
  // expected blob then leaves HEAD the only view that differs.
  const filtered = ejectFixture(t);
  const attributes = join(filtered.target, filtered.git(['rev-parse', '--git-path', 'info/attributes']).trim());
  mkdirSync(dirname(attributes), { recursive: true });
  writeFileSync(attributes, `${SEAT_PATH} filter=fx\n`);
  filtered.git(['config', 'filter.fx.clean', 'cat >/dev/null; echo edited']);
  filtered.git(['add', '--renormalize', '--', SEAT_PATH]);
  filtered.git(['commit', '--quiet', '-m', 'Commit the seat behind a clean filter']);
  assert.equal(filtered.git(['cat-file', 'blob', `HEAD:${SEAT_PATH}`]), 'edited\n');
  assert.equal(filtered.git(['cat-file', 'blob', `:${SEAT_PATH}`]), 'edited\n');
  assert.equal(readFileSync(join(filtered.target, SEAT_PATH), 'utf8'), RENDERED_SEAT);
  assert.equal(filtered.git(['status', '--porcelain']), '');
  const expectedSeat = filtered.git(['hash-object', '-w', '--stdin'], RENDERED_SEAT).trim();
  filtered.git(['update-index', '--cacheinfo', `100644,${expectedSeat},${SEAT_PATH}`]);
  assert.equal(filtered.git(['cat-file', 'blob', `:${SEAT_PATH}`]), RENDERED_SEAT);

  const mode = ejectFixture(t);
  mode.git(['update-index', '--chmod=-x', '--', HOOK_PATH]);
  // Windows does not expose the disk executable bit, so only the index changes there; elsewhere the index gets its
  // expected mode back, so only the disk bit differs.
  if (process.platform !== 'win32') chmodSync(join(mode.target, HOOK_PATH), 0o644);
  assert.match(mode.git(['ls-files', '--stage', '--', HOOK_PATH]), /^100644 /);
  if (process.platform !== 'win32') {
    mode.git(['update-index', '--chmod=+x', '--', HOOK_PATH]);
    assert.match(mode.git(['ls-files', '--stage', '--', HOOK_PATH]), /^100755 /);
  }

  /** @type {[ReturnType<typeof ejectFixture>, string][]} */
  const cases = [[disk, DEMO_PATH], [staged, 'CLAUDE.md'], [filtered, SEAT_PATH], [mode, HOOK_PATH]];
  // The record, whose release entry names no mode, with the executable bit set on disk alone.
  if (process.platform === 'win32') t.diagnostic('record executable-bit case not run: Windows does not expose the disk executable bit');
  else {
    const recordBit = ejectFixture(t);
    chmodSync(join(recordBit.target, MANIFEST_PATH), 0o755);
    assert.match(recordBit.git(['ls-files', '--stage', '--', MANIFEST_PATH]), /^100644 /);
    cases.push([recordBit, MANIFEST_PATH]);
  }

  const { runEject } = await loadEject();
  for (const [fixture, path] of cases) {
    const before = fixture.state();
    const { status, lines } = await fixture.run(runEject);
    assert.equal(status, 1, lines.join('\n'));
    assertVerdicts(lines, { ...VERIFIED, [path]: 'refuse modified' });
    assert.deepEqual(fixture.state(), before);
  }
});

test('eject dry run refuses a missing stock file, a left-out path occupied in any view, an untracked stock file, an untracked record, a link and a case-fold twin as ambiguous', async (t) => {
  /** @type {[ReturnType<typeof ejectFixture>, string][]} */
  const cases = [];
  const missing = ejectFixture(t, { files: { [STOCK_MODULE]: null } });
  cases.push([missing, STOCK_MODULE]);

  const leftOutOnDisk = ejectFixture(t);
  leftOutOnDisk.put(GREPTILE_PATH, RELEASED[GREPTILE_PATH]);
  const leftOutInIndex = ejectFixture(t);
  const blob = leftOutInIndex.git(['hash-object', '-w', '--stdin'], RELEASED[GREPTILE_PATH]).trim();
  leftOutInIndex.git(['update-index', '--add', '--cacheinfo', `100644,${blob},${GREPTILE_PATH}`]);
  const leftOutInHead = ejectFixture(t, { files: { [GREPTILE_PATH]: RELEASED[GREPTILE_PATH] } });
  leftOutInHead.git(['rm', '--quiet', '--', GREPTILE_PATH]);
  assert.equal(existsSync(join(leftOutInHead.target, GREPTILE_PATH)), false);
  cases.push([leftOutOnDisk, GREPTILE_PATH], [leftOutInIndex, GREPTILE_PATH], [leftOutInHead, GREPTILE_PATH]);

  const untrackedStock = ejectFixture(t);
  untrackedStock.git(['rm', '--quiet', '--cached', '--', DEMO_PATH]);
  untrackedStock.git(['commit', '--quiet', '-m', 'Untrack the demo skill']);
  const untrackedRecord = ejectFixture(t);
  untrackedRecord.git(['rm', '--quiet', '--cached', '--', MANIFEST_PATH]);
  untrackedRecord.git(['commit', '--quiet', '-m', 'Untrack the record']);
  cases.push([untrackedStock, DEMO_PATH], [untrackedRecord, MANIFEST_PATH]);

  // A stock file replaced by a link to identical bytes, and a stock folder replaced by a link to an identical folder.
  const linked = ejectFixture(t);
  rmSync(join(linked.target, STOCK_MODULE));
  linked.put('scripts/lib/stock-real.mjs', RELEASED[STOCK_MODULE]);
  symlinkSync('stock-real.mjs', join(linked.target, STOCK_MODULE), 'file');
  const linkedParent = ejectFixture(t);
  mkdirSync(join(linkedParent.target, 'elsewhere'));
  renameSync(join(linkedParent.target, '.agents/skills/demo'), join(linkedParent.target, 'elsewhere/demo'));
  symlinkSync(join(linkedParent.target, 'elsewhere/demo'), join(linkedParent.target, '.agents/skills/demo'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal(readFileSync(join(linkedParent.target, DEMO_PATH), 'utf8'), RELEASED[DEMO_PATH]);
  cases.push([linked, STOCK_MODULE], [linkedParent, DEMO_PATH]);

  const twin = ejectFixture(t);
  // A disk that folds case cannot hold a twin; the fixture's app.js answers to APP.JS there.
  if (existsSync(join(twin.target, 'APP.JS'))) t.diagnostic('case-fold twin case not run: this disk folds case');
  else {
    twin.put('.agents/skills/demo/skill.md', '# Twin\n');
    cases.push([twin, DEMO_PATH]);
  }

  const { runEject } = await loadEject();
  for (const [fixture, path] of cases) {
    const before = fixture.state();
    const { status, lines } = await fixture.run(runEject);
    assert.equal(status, 1, lines.join('\n'));
    assertVerdicts(lines, { ...VERIFIED, [path]: 'refuse ambiguous' });
    assert.deepEqual(fixture.state(), before);
  }

  // HEAD and the index hold a second spelling of the stock path that the disk folds into the same file.
  await t.test('a case-fold alias tracked beside a stock file', { skip: !existsSync(join(twin.target, 'APP.JS')) && 'case-fold alias needs a case-folding disk; on a case-keeping disk both spellings are separate files and the existing disk check refuses them' }, async () => {
    const alias = ejectFixture(t);
    const blob = alias.git(['hash-object', '-w', '--stdin'], RELEASED[DEMO_PATH]).trim();
    alias.git(['update-index', '--add', '--cacheinfo', `100644,${blob},.agents/skills/demo/skill.md`]);
    alias.git(['commit', '--quiet', '-m', 'Track a case-fold alias of the demo skill']);
    assert.equal(alias.git(['ls-tree', '-r', '--name-only', 'HEAD', '--', '.agents/skills/demo/']), `${DEMO_PATH}\n.agents/skills/demo/skill.md\n`);
    const before = alias.state();
    const { status, lines } = await alias.run(runEject);
    assert.equal(status, 1, lines.join('\n'));
    assertVerdicts(lines, { ...VERIFIED, [DEMO_PATH]: 'refuse ambiguous' });
    assert.deepEqual(alias.state(), before);
  });
});

test('ANTI-REGRESSION: eject refuses a manifest whose entry set differs from the attested release or that carries an extra field, so a product file is never classified stock', async (t) => {
  const extraEntry = ejectFixture(t, { record: (value) => ({ ...value, entries: [...ENTRIES, { path: 'app.js', sha256: hash(APP) }] }) });
  const extraField = ejectFixture(t, { record: (value) => ({ ...value, note: 'adopter field' }) });
  const { runEject } = await loadEject();
  for (const fixture of [extraEntry, extraField]) {
    const before = fixture.state();
    const result = await fixture.run(runEject);
    assertRefusedWhole(result, 1);
    assert.doesNotMatch(result.lines.join('\n'), /^remove app\.js$/m);
    assert.deepEqual(fixture.state(), before);
  }

  // A malformed entry's diagnostic names the file and the rule, never the entry's values; every line logged here is a
  // line the command prints to stdout or stderr.
  const malformed = ejectFixture(t, { record: (value) => ({ ...value, entries: [...ENTRIES, { path: 'app.js', sha256: 'SECRET-MARKER-277' }] }) });
  const before = malformed.state();
  const result = await malformed.run(runEject);
  assertRefusedWhole(result, 1);
  assert.deepEqual(result.lines.filter((line) => line.includes('SECRET-MARKER-277')), []);
  assert.deepEqual(malformed.state(), before);
});

test('eject refuses a receipt that differs from the release, an unverifiable release (exit 4), a dirty non-stock tracked file, a skip-worktree mark, a pending merge with an unchanged tree, a Home, the canonical repository and, on win32, a PATH with no absolute git.exe (exit 4)', async (t) => {
  /** @type {[ReturnType<typeof ejectFixture>, number, Record<string, unknown>][]} */
  const cases = [];
  cases.push([ejectFixture(t, { record: (value) => ({ ...value, release: { ...RECEIPT, id: 11 } }) }), 1, {}]);

  const pristine = ejectFixture(t);
  cases.push([pristine, 4, { exec: () => { throw new Error('gh: HTTP 401: Bad credentials'); } }]);

  const dirty = ejectFixture(t);
  dirty.put('app.js', 'console.log("edited product");\n');
  cases.push([dirty, 1, {}]);

  const marked = ejectFixture(t);
  marked.git(['update-index', '--skip-worktree', '--', 'app.js']);
  assert.match(marked.git(['ls-files', '-v', '--', 'app.js']), /^S app\.js/);
  cases.push([marked, 1, {}]);

  const merging = ejectFixture(t);
  const side = merging.git(['commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'Side commit with the same tree']).trim();
  merging.git(['merge', '--quiet', '--no-ff', '--no-commit', side]);
  assert.equal(existsSync(join(merging.target, merging.git(['rev-parse', '--git-path', 'MERGE_HEAD']).trim())), true);
  assert.equal(merging.git(['status', '--porcelain']), '');
  cases.push([merging, 1, {}]);

  cases.push([ejectFixture(t, { files: { '.agents/fabraik-lock.json': '{}\n' } }), 1, {}]);

  for (const origin of ['https://github.com/merzalimited/fabraik.git', 'git@github.com:zaingulel/fabraik.git']) {
    const canonical = ejectFixture(t);
    canonical.git(['remote', 'add', 'origin', origin]);
    cases.push([canonical, 1, {}]);
  }

  const { runEject } = await loadEject();
  for (const [fixture, code, overrides] of cases) {
    const before = fixture.state();
    assertRefusedWhole(await fixture.run(runEject, overrides), code);
    assert.deepEqual(fixture.state(), before);
  }
  const before = pristine.state();
  const relativeOnly = Object.fromEntries(Object.entries(pristine.env).filter(([key]) => key.toUpperCase() !== 'PATH'));
  const windows = await pristine.run(runEject, { platform: 'win32', env: { ...relativeOnly, PATH: 'tools;relative\\bin' } });
  assertRefusedWhole(windows, 4);
  assert.match(windows.lines.join('\n'), /local Git is unavailable/);
  assert.deepEqual(pristine.state(), before);

  // HEAD's commit replaced by one with the same tree, so every view eject reads still matches the release.
  const replaced = ejectFixture(t);
  replaced.git(['replace', 'HEAD', replaced.git(['commit-tree', 'HEAD^{tree}', '-m', 'Replacement with the same tree']).trim()]);
  assert.match(replaced.git(['for-each-ref', 'refs/replace/']), /\trefs\/replace\//);
  const replacedBefore = replaced.state();
  const replacement = await replaced.run(runEject);
  assertRefusedWhole(replacement, 1);
  assert.match(replacement.lines.join('\n'), /replacement refs present/);
  assert.deepEqual(replaced.state(), replacedBefore);

  await t.test('every spawn on win32 uses the resolved absolute git.exe', { skip: process.platform !== 'win32' && 'gitExecutable resolves only Windows paths; this case runs on the Windows lane' }, async () => {
    const folder = mkdtempSync(join(tmpdir(), 'fabraik-eject-git-'));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    writeFileSync(join(folder, 'git.exe'), '');
    /** @type {string[]} */
    const spawned = [];
    const spawn = (/** @type {string} */ executable) => {
      spawned.push(executable);
      return { error: Object.assign(new Error('spawn refused by the test double'), { code: 'ENOENT' }), status: null, stdout: Buffer.alloc(0), stderr: Buffer.alloc(0) };
    };
    const absolute = await pristine.run(runEject, { platform: 'win32', env: { ...relativeOnly, PATH: folder }, spawn });
    assert.equal(absolute.status, 4, absolute.lines.join('\n'));
    assert.ok(spawned.length > 0, 'eject never called the spawn it was given');
    assert.deepEqual(spawned.filter((executable) => executable !== join(folder, 'git.exe')), []);
  });

  // A local baseline refusal is the record's or the command's, never the release's, so it refuses rather than reports
  // the release unavailable.
  /** @type {[ReturnType<typeof ejectFixture>, Record<string, unknown>][]} */
  const local = [
    [ejectFixture(t, { record: (value) => ({ ...value, release: { ...RECEIPT, id: 0 } }) }), {}],
    [ejectFixture(t), { from: '0.1.0-fixture.2' }],
    [ejectFixture(t, { record: ({ release: _release, ...value }) => value }), {}],
  ];
  for (const [fixture, overrides] of local) {
    const localBefore = fixture.state();
    assertRefusedWhole(await fixture.run(runEject, overrides), 1);
    assert.deepEqual(fixture.state(), localBefore);
  }
});

test('eject keeps a seat rendered with its settings override as stock and refuses one edited beyond the render', async (t) => {
  const rendered = ejectFixture(t);
  const beyond = ejectFixture(t, { files: { [SEAT_PATH]: RENDERED_SEAT.replace('"medium"', '"high"') } });
  const { runEject } = await loadEject();
  for (const [fixture, status, verdict] of /** @type {[ReturnType<typeof ejectFixture>, number, string][]} */ ([[rendered, 0, 'remove'], [beyond, 1, 'refuse modified']])) {
    const before = fixture.state();
    const result = await fixture.run(runEject);
    assert.equal(result.status, status, result.lines.join('\n'));
    assertVerdicts(result.lines, { ...VERIFIED, [SEAT_PATH]: verdict });
    assert.deepEqual(fixture.state(), before);
  }
});

test('eject dry run refuses a retained file importing a removed module, a workflow or package script naming a removed path, and a prepare line arming an emptied hooks folder, and keeps a product copy imported from its own path', async (t) => {
  const workflow = 'name: check\non: push\njobs:\n  check:\n    runs-on: ubuntu-latest\n    steps:\n      - run: node scripts/lib/stock.mjs\n';
  const cases = /** @type {[ReturnType<typeof ejectFixture>, string][]} */ ([
    [ejectFixture(t, { files: { 'scripts/product.mjs': "import './lib/stock.mjs';\n" } }), 'scripts/product.mjs'],
    [ejectFixture(t, { files: { '.github/workflows/check.yml': workflow } }), '.github/workflows/check.yml'],
    [ejectFixture(t, { files: { 'package.json': '{"name":"eject-fixture","private":true,"scripts":{"hook":"node .githooks/fixture"}}\n' } }), 'package.json'],
    [ejectFixture(t, { files: { 'package.json': '{"name":"eject-fixture","private":true,"scripts":{"prepare":"git config core.hooksPath .githooks || true"}}\n' } }), 'package.json'],
  ]);
  const { runEject } = await loadEject();
  for (const [fixture, path] of cases) {
    const before = fixture.state();
    const { status, lines } = await fixture.run(runEject);
    assert.equal(status, 1, lines.join('\n'));
    // scripts/own-user.mjs imports its own scripts/own/stock.mjs, which shares only a name with the removed module.
    assertVerdicts(lines, { ...VERIFIED, [path]: 'refuse dependent' });
    assert.deepEqual(fixture.state(), before);
  }

  // A workflow naming a longer path that only begins with a removed one depends on nothing eject removes.
  const longer = ejectFixture(t, { files: { '.github/workflows/check.yml': workflow.replace('stock.mjs\n', 'stock.mjs.backup\n') } });
  const longerBefore = longer.state();
  const kept = await longer.run(runEject);
  assert.equal(kept.status, 0, kept.lines.join('\n'));
  assertVerdicts(kept.lines, VERIFIED);
  assert.deepEqual(longer.state(), longerBefore);

  // A specifier's query resolves to the module without it, as Node resolves the URL; a hooks folder spelled through
  // its own parent is the same folder.
  assert.equal(new URL('./lib/stock.mjs?reload', 'file:///repository/scripts/product.mjs').pathname, `/repository/${STOCK_MODULE}`);
  assert.equal(posix.normalize('./.githooks/../.githooks'), '.githooks');
  const spelled = /** @type {[ReturnType<typeof ejectFixture>, string][]} */ ([
    [ejectFixture(t, { files: { 'scripts/product.mjs': "import './lib/stock.mjs?reload';\n" } }), 'scripts/product.mjs'],
    [ejectFixture(t, { files: { 'package.json': '{"name":"eject-fixture","private":true,"scripts":{"prepare":"git config core.hooksPath ./.githooks/../.githooks"}}\n' } }), 'package.json'],
  ]);
  for (const [fixture, path] of spelled) {
    const before = fixture.state();
    const { status, lines } = await fixture.run(runEject);
    assert.equal(status, 1, lines.join('\n'));
    assertVerdicts(lines, { ...VERIFIED, [path]: 'refuse dependent' });
    assert.deepEqual(fixture.state(), before);
  }
});

test('node scripts/fabraik.mjs eject --dry-run reports the verdicts and leaves HEAD, index and files unchanged', (t) => {
  const fixture = ejectFixture(t);
  const before = fixture.state();
  const { run, fetchCalls } = runCli(t, fixture, ['eject', '--dry-run', '--target', fixture.target]);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.equal(run.stderr, '');
  assertVerdicts(run.stdout.split('\n'), VERIFIED);
  assert.equal(readFileSync(fetchCalls, 'utf8'), '');
  assert.deepEqual(fixture.state(), before);

  // A temporary folder that cannot be made leaves eject unavailable; Node reads TMPDIR, or TEMP and TMP on win32.
  const missing = join(fixture.root, 'missing-temporary-folder');
  const noTemporary = runCli(t, fixture, ['eject', '--dry-run', '--target', fixture.target], { TMPDIR: missing, TEMP: missing, TMP: missing }).run;
  assert.equal(noTemporary.status, 4, noTemporary.stdout + noTemporary.stderr);
  assert.ok(`${noTemporary.stdout}${noTemporary.stderr}`.split('\n').some((line) => line.startsWith('eject unavailable: temporary folder: ENOENT')), noTemporary.stdout + noTemporary.stderr);
  assert.deepEqual(fixture.state(), before);
});

/** The deletion set of the commit at HEAD, as Git's name-status lines. @param {ReturnType<typeof applyFixture>} fixture */
const ejected = (fixture) => fixture.git(['diff', '--no-renames', '--name-status', 'HEAD~1', 'HEAD']).split('\n').filter(Boolean);

test('eject commits exactly the verified stock removals and the record on the pinned parent and keeps the manual, customer-owned, custom and untracked files', async (t) => {
  const fixture = applyFixture(t);
  // Untracked, inside a folder whose stock file goes.
  const untracked = '.agents/skills/demo/notes.md';
  fixture.put(untracked, '# Notes\n');
  const before = fixture.state().files.worktree;
  const { runEject } = await loadEject();
  const { status, lines } = await fixture.run(runEject);
  assert.equal(status, 0, lines.join('\n'));
  assert.equal(fixture.git(['symbolic-ref', 'HEAD']).trim(), 'refs/heads/eject');
  assert.deepEqual(fixture.git(['rev-list', '--parents', '--max-count=1', 'HEAD']).trim().split(' ').slice(1), [fixture.start]);
  assert.deepEqual(ejected(fixture), REMOVED.map((path) => `D\t${path}`));
  assert.equal(fixture.git(['status', '--porcelain', '--untracked-files=no']), '');
  const after = fixture.state().files.worktree;
  for (const path of REMOVED) assert.equal(after[path], undefined, path);
  for (const path of [...KEPT_PATHS, untracked]) assert.equal(after[path], before[path], path);
});

test('reverting the eject commit restores the prior tracked tree, bytes and Git modes', async (t) => {
  const fixture = applyFixture(t);
  const { runEject } = await loadEject();
  const { status, lines } = await fixture.run(runEject);
  assert.equal(status, 0, lines.join('\n'));
  fixture.git(['revert', '--no-edit', 'HEAD']);
  assert.equal(fixture.git(['rev-parse', 'HEAD^{tree}']), fixture.git(['rev-parse', `${fixture.start}^{tree}`]));
  // The index and the disk, executable bit included, match the restored tree.
  assert.equal(fixture.git(['status', '--porcelain']), '');
});

test('eject runs no hook or file monitor the checkout configures', async (t) => {
  const fixture = applyFixture(t);
  const markers = join(fixture.main.root, 'markers');
  mkdirSync(markers);
  /** @param {string} name */
  const script = (name) => `#!/bin/sh\n: > '${join(markers, name)}'\n`;
  for (const hook of ['post-index-change', 'pre-commit', 'reference-transaction']) {
    fixture.put(`.githooks/${hook}`, script(hook));
    chmodSync(join(fixture.target, `.githooks/${hook}`), 0o755);
  }
  const monitor = join(fixture.main.root, 'fsmonitor');
  writeFileSync(monitor, script('fsmonitor'));
  chmodSync(monitor, 0o755);
  fixture.git(['config', 'core.hooksPath', '.githooks']);
  fixture.git(['config', 'core.fsmonitor', monitor]);
  // Hooks the configuration defines by event, which Git runs beside the hooks folder's; they mark a folder of their own.
  const configured = join(fixture.main.root, 'configured');
  mkdirSync(configured);
  for (const [name, event] of [['cfgidx', 'post-index-change'], ['cfgref', 'reference-transaction']]) {
    fixture.git(['config', `hook.${name}.event`, event]);
    fixture.git(['config', `hook.${name}.command`, `: > '${join(configured, name)}'`]);
  }
  assert.deepEqual(readdirSync(markers), []);
  assert.deepEqual(readdirSync(configured), []);
  const { runEject } = await loadEject();
  const { status, lines } = await fixture.run(runEject);
  assert.equal(status, 0, lines.join('\n'));
  assert.deepEqual(readdirSync(markers), []);
  const configuredByEject = readdirSync(configured).sort();
  // Plain Git in the same checkout runs each of them, so the markers are live.
  fixture.put('notes.md', 'control\n');
  fixture.git(['add', 'notes.md']);
  fixture.git(['commit', '--quiet', '-m', 'Control']);
  assert.deepEqual(readdirSync(markers).sort(), ['fsmonitor', 'post-index-change', 'pre-commit', 'reference-transaction']);
  const live = readdirSync(configured).sort();
  await t.test('configuration-defined hooks', { skip: live.length !== 2 && `this Git does not run configuration-defined hooks: plain Git fired ${live.join(', ') || 'neither'} of cfgidx and cfgref` }, () => {
    assert.deepEqual(configuredByEject, []);
  });
});

test('eject apply refuses the main checkout, a default branch, an unidentified default branch and a detached HEAD, while its dry run still runs there', async (t) => {
  const mainCheckout = applyFixture(t);
  mainCheckout.main.git(['switch', '--quiet', '-c', 'work']);
  const defaultBranch = applyFixture(t, { branch: 'trunk' });
  const unidentified = applyFixture(t, { branch: 'trunk' });
  unidentified.git(['symbolic-ref', '--delete', 'refs/remotes/origin/HEAD']);
  const detached = applyFixture(t, { branch: null });
  const { runEject } = await loadEject();
  for (const [fixture, target] of /** @type {[ReturnType<typeof applyFixture>, string][]} */ ([[mainCheckout, mainCheckout.main.target], [defaultBranch, defaultBranch.target], [unidentified, unidentified.target], [detached, detached.target]])) {
    const before = fixture.state();
    const apply = await fixture.run(runEject, { target });
    assert.equal(apply.status, 1, apply.lines.join('\n'));
    assert.deepEqual(fixture.state(), before);
    const dry = await fixture.run(runEject, { target, dryRun: true });
    assert.equal(dry.status, 0, dry.lines.join('\n'));
    assertVerdicts(dry.lines, VERIFIED);
    if (fixture === unidentified) assert.match(dry.lines.join('\n'), /default branch unknown; run git remote set-head origin --auto/);
    assert.deepEqual(fixture.state(), before);
  }

  // A HEAD naming a tag or a remote-tracking ref, a branch literally named main while origin names trunk, and an
  // integration checkout on a non-default branch whose folder name holds a newline; each ref HEAD names must not move.
  const onTag = applyFixture(t);
  onTag.git(['tag', 'eject-start']);
  onTag.git(['symbolic-ref', 'HEAD', 'refs/tags/eject-start']);
  const onRemote = applyFixture(t);
  onRemote.git(['symbolic-ref', 'HEAD', 'refs/remotes/origin/trunk']);
  const onMain = applyFixture(t, { branch: 'main' });
  /** @type {[{ state: () => unknown, run: typeof onTag.run, git: (args: string[]) => string }, string | undefined][]} */
  const refused = [[onTag, 'refs/tags/eject-start'], [onRemote, 'refs/remotes/origin/trunk'], [onMain, undefined]];
  if (process.platform === 'win32') t.diagnostic('newline folder case not run: Windows file names cannot hold a newline');
  else {
    const newline = ejectFixture(t, { folder: 'integration\ncheckout' });
    identifyDefault(newline);
    newline.git(['switch', '--quiet', '-c', 'work']);
    refused.push([newline, undefined]);
  }
  for (const [fixture, pinned] of refused) {
    const start = fixture.git(['rev-parse', 'HEAD']).trim();
    const before = fixture.state();
    const apply = await fixture.run(runEject, { dryRun: false });
    assert.equal(apply.status, 1, apply.lines.join('\n'));
    if (pinned !== undefined) assert.equal(fixture.git(['rev-parse', pinned]).trim(), start);
    assert.deepEqual(fixture.state(), before);
  }
});

test('eject refuses with nothing changed when the tree, index or branch changes before its boundary', async (t) => {
  const crlf = applyFixture(t);
  mkdirSync(join(crlf.main.target, '.git/info'), { recursive: true });
  writeFileSync(join(crlf.main.target, '.git/info/attributes'), '* text=auto\n');
  const switched = applyFixture(t);
  const staged = applyFixture(t);
  const edited = 'console.log("staged product");\n';
  /** @type {[ReturnType<typeof applyFixture>, () => void, () => void][]} */
  const cases = [
    [crlf, () => {
      crlf.put(DEMO_PATH, RELEASED[DEMO_PATH].replace('\n', '\r\n'));
      // Staging records the new size, and Git normalizes the line endings to the same blob, so it sees no change.
      crlf.git(['add', '--', DEMO_PATH]);
      assert.equal(crlf.git(['status', '--porcelain']), '');
    }, () => assert.equal(readFileSync(join(crlf.target, DEMO_PATH), 'utf8'), '# Demo skill\r\n')],
    [switched, () => switched.git(['switch', '--quiet', '-c', 'other']), () => assert.equal(switched.git(['symbolic-ref', 'HEAD']).trim(), 'refs/heads/other')],
    [staged, () => { staged.put('app.js', edited); staged.git(['add', 'app.js']); }, () => assert.equal(staged.git(['cat-file', 'blob', ':app.js']), edited)],
  ];
  const { runEject } = await loadEject();
  for (const [fixture, change, survives] of cases) {
    const before = fixture.state();
    /** @type {ReturnType<typeof fixture.state> | undefined} */
    let changed;
    const { status, lines } = await fixture.run(runEject, { faults: { beforeBoundary: () => { change(); changed = fixture.state(); } } });
    assert.equal(status, 1, lines.join('\n'));
    assert.notEqual(changed, undefined, 'eject made its boundary recheck without running the injected change');
    assert.notDeepEqual(changed, before);
    assert.deepEqual(fixture.state(), changed);
    survives();
  }
});

test('eject stops with exit 4 and leaves the branch where it found it when the commit cannot land', async (t) => {
  const fixture = applyFixture(t);
  // Untracked, inside a folder whose stock file goes.
  const untracked = '.agents/skills/demo/notes.md';
  fixture.put(untracked, '# Notes\n');
  const moved = fixture.main.git(['commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'Moved elsewhere']).trim();
  const { runEject } = await loadEject();
  const { status, lines } = await fixture.run(runEject, { faults: { afterRemove: () => fixture.git(['update-ref', 'refs/heads/eject', moved]) } });
  assert.equal(status, 4, lines.join('\n'));
  assert.equal(fixture.git(['rev-parse', 'refs/heads/eject']).trim(), moved);
  // Git's own first error line for the same refused update, read from this Git, whose wording varies by version.
  const refusal = spawnSync('git', ['-C', fixture.target, 'update-ref', '-m', 'eject', 'refs/heads/eject', moved, fixture.start], { encoding: 'utf8', env: fixture.main.gitEnv });
  assert.notEqual(refusal.status, 0, refusal.stderr);
  const gitError = refusal.stderr.split('\n')[0];
  const restore = `git restore --source=${fixture.start} --staged --worktree :/`;
  assert.ok(lines.includes(`eject stopped after git rm: ${gitError}. Eject did not move refs/heads/eject; it still holds ${moved}. Untracked and ignored files were not touched. To restore the removed files, run ${restore} in this worktree.`), lines.join('\n'));
  assert.equal(readFileSync(join(fixture.target, untracked), 'utf8'), '# Notes\n');
  // The printed restore command puts back every removal and leaves the untracked file alone.
  fixture.git(restore.split(' ').slice(1));
  fixture.git(['diff', '--exit-code', fixture.start]);
  assert.equal(fixture.git(['status', '--porcelain']), `?? ${untracked}\n`);

  // git rm succeeds but a removed file is back on disk before the commit.
  const leftBehind = applyFixture(t);
  const left = await leftBehind.run(runEject, { faults: { afterRemove: () => leftBehind.put(DEMO_PATH, RELEASED[DEMO_PATH]) } });
  assert.equal(left.status, 4, left.lines.join('\n'));
  assert.equal(leftBehind.git(['rev-parse', 'refs/heads/eject']).trim(), leftBehind.start);
  assert.ok(left.lines.some((line) => line.startsWith(`eject stopped after git rm: git rm left ${DEMO_PATH} on disk. `)), left.lines.join('\n'));
});

test('node scripts/fabraik.mjs eject ejects with a fake gh, and refuses --dry-run with --answers and init with --dry-run as usage', (t) => {
  const fixture = applyFixture(t);
  const { run } = runCli(t, fixture.main, ['eject', '--target', fixture.target]);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.equal(run.stderr, '');
  assert.equal(fixture.git(['rev-parse', 'HEAD~1']).trim(), fixture.start);
  assert.deepEqual(ejected(fixture), REMOVED.map((path) => `D\t${path}`));
  const answers = join(fixture.main.root, 'answers.json');
  writeFileSync(answers, '{}\n');
  for (const args of [['eject', '--dry-run', '--answers', answers, '--target', fixture.target], ['init', '--dry-run', '--target', fixture.target]]) {
    const before = fixture.state();
    const usage = runCli(t, fixture.main, args).run;
    assert.equal(usage.status, 2, usage.stdout + usage.stderr);
    assert.equal(usage.stdout, '');
    assert.match(usage.stderr, /^usage: node scripts\/fabraik\.mjs /);
    assert.deepEqual(fixture.state(), before);
  }
});
