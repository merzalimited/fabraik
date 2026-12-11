import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

async function policy() {
  const module = await import('./init-docs-route.mjs').catch(() => null);
  assert.ok(module, 'the default documentation policy must be available');
  return module;
}

test('default docs route admits only the documented paths', async () => {
  const { docsRouteRefusals } = await policy();
  const allowed = ['README.md', 'GLOSSARY.md', 'docs/guide.md', 'docs/nested/note.txt', 'docs/photo.png', 'docs/photo.jpg', 'docs/photo.jpeg', 'docs/clip.gif', 'docs/chart.svg', 'docs/photo.webp', 'docs/clip.mp4', 'docs/clip.mov', 'docs/clip.webm', 'docs/manual.pdf'];
  assert.deepEqual(docsRouteRefusals(allowed, []), []);
  const denied = [
    'AGENTS.md', 'CLAUDE.md', '.agents/REPOSITORY.md', '.agents/factory-manifest.json',
    '.claude/hooks/pre-push', '.claude/settings.json', '.codex/rules/default.rules',
    '.codex/agents/builder.toml', '.claude/agents/builder.md', 'src/.claude/agents/builder.md',
    'scripts/gates/pre-push-main', 'scripts/lib/docs-route.mjs', 'tests/example.test.mjs',
    'src/app.js', 'package.json', 'docs/code.js', 'docs/file',
    'docs/CODING-STANDARDS.md', 'docs/TESTING-STRATEGY.md', 'docs/DESIGN-SYSTEM.md',
    'docs/ISSUE-TRACKER.md', 'docs/DOC-SWEEP.md', 'docs/SWEEP-TRIAGE.md', 'docs/LOCAL-CI.md',
    'docs/nested/AGENTS.md', 'docs/nested/claude.MD', 'docs/coding-standards.MD',
    'docs/shared.md', 'docs/SHARED.md', 'docs/team-rules.md', 'docs/TEAM-RULES.md',
    '../docs/guide.md', '/docs/guide.md', 'docs//guide.md', './docs/guide.md',
    'docs/../guide.md', 'docs/./guide.md', 'docs\\guide.md', 'docs/.git/guide.md',
    'docs/bad\nname.md', 'docs/bad\tname.md', 'docs/bad\0name.md', 'docs/bad\u007fname.md',
  ];
  const refusals = docsRouteRefusals(denied, ['docs/shared.md'], ['docs/team-rules.md']);
  assert.deepEqual(refusals.map(({ path }) => path), denied);
  assert.ok(refusals.every(({ reason }) => typeof reason === 'string' && reason.length > 0));
  assert.deepEqual(docsRouteRefusals(['docs/shared.md', 'docs/team-rules.md'], []), []);
});

const REMOTE = '1'.repeat(40);
const LOCAL = '2'.repeat(40);
const TREE = '3'.repeat(40);

function successfulGit(args) {
  assert.equal(args[0], '--no-replace-objects', 'replacement objects cannot hide history');
  let stdout = '';
  if (args.includes('rev-list')) stdout = `${LOCAL} ${REMOTE}\n`;
  if (args.includes('diff-tree')) stdout = 'docs/guide.md\0';
  if (args.includes('rev-parse')) stdout = `${TREE}\n`;
  return { status: 0, stdout, stderr: '' };
}

function temporaryDirectory(t) {
  const root = mkdtempSync(join(tmpdir(), 'init-docs-route-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function refused(result, reason) {
  assert.equal(result.status, 1, JSON.stringify(result));
  assert.match(result.diagnostics.join('\n'), reason);
  assert.match(result.diagnostics.join('\n'), /pull request route/);
}

test('default docs route refuses corrupt manifests and failed Git reads', async (t) => {
  const { runDirectDocsGate } = await policy();
  assert.equal(typeof runDirectDocsGate, 'function', 'the gate must validate evidence');
  /** @type {(git?: (args: string[]) => object, remote?: string, local?: string, manifestPaths?: unknown) => unknown} */
  const run = (git = successfulGit, remote = REMOTE, local = LOCAL, manifestPaths = []) =>
    runDirectDocsGate(remote, local, [], { git, manifestPaths });
  assert.deepEqual(run(), { status: 0, diagnostics: [] });
  for (const command of ['merge-base', 'rev-list', 'diff-tree', 'rev-parse', 'diff']) {
    refused(run((args) => args.includes(command)
      ? { status: 2, stdout: successfulGit(args).stdout, stderr: 'injected Git failure' }
      : successfulGit(args)), /injected Git failure/);
  }
  for (const failure of [{ status: null, error: new Error('output exceeded maxBuffer'), stdout: 'docs/guide.md\0' }, { status: null, signal: 'SIGTERM', stdout: '' }]) {
    refused(run(() => failure), /Git|git/);
  }
  for (const [command, stdout] of [
    ['rev-list', `${LOCAL} ${REMOTE}`],
    ['rev-list', `${LOCAL}\n`],
    ['rev-list', `${LOCAL} ${REMOTE}\ntruncated`],
    ['diff-tree', 'docs/guide.md'],
    ['diff-tree', '\0'],
    ['rev-parse', TREE],
    ['rev-parse', 'not-a-tree\n'],
  ]) {
    refused(run((args) => args.includes(command) ? { status: 0, stdout, stderr: '' } : successfulGit(args)), /malformed|truncated/);
  }
  for (const [remote, local] of [['', LOCAL], ['a'.repeat(39), LOCAL], [REMOTE, 'z'.repeat(40)], ['a'.repeat(64), LOCAL], [REMOTE, `${LOCAL}\n`]]) {
    refused(run(() => assert.fail('malformed IDs must refuse before Git'), remote, local), /object IDs/);
  }
  for (const manifestPaths of [null, {}, [null], ['../docs/shared.md']]) {
    refused(run(successfulGit, REMOTE, LOCAL, manifestPaths), /manifest/);
  }
  const repo = repository(t);
  const head = repo.commit({ 'docs/guide.md': 'guide\n' });
  const manifestPath = join(repo.root, '.agents/factory-manifest.json');
  mkdirSync(dirname(manifestPath));
  const command = fileURLToPath(new URL('./init-docs-route.mjs', import.meta.url));
  for (const content of [null, '{', '{}', JSON.stringify({ canonical: 'owner/repo', entries: [{ path: 'docs/shared.md' }] }), JSON.stringify({ canonical: 'owner/repo', entries: [{ path: '../docs/shared.md', sha256: 'a'.repeat(64) }] })]) {
    if (content !== null) writeFileSync(manifestPath, content);
    const result = spawnSync(process.execPath, [command, repo.base, head], {
      cwd: repo.root,
      encoding: 'utf8',
      env: Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key))),
    });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /factory-manifest\.json|manifest/);
    assert.match(result.stderr, /pull request route/);
  }
});

function repository(t) {
  const root = temporaryDirectory(t);
  const git = (args) => spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    env: Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key))),
  });
  const command = (...args) => {
    const result = git(args);
    assert.equal(result.status, 0, `${args.join(' ')}: ${result.stderr}`);
    return result.stdout.trim();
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
  command('config', 'user.name', 'Documentation gate fixture');
  command('config', 'user.email', 'docs@example.invalid');
  const base = commit({ 'README.md': 'baseline\n', 'src/app.js': 'original code\n' });
  return { root, git, command, write, commit, base };
}

test('default docs route refuses hidden code in pushed history', async (t) => {
  const { runDirectDocsGate } = await policy();
  const restored = repository(t);
  restored.commit({ 'src/app.js': 'hidden code\n' });
  const restoredHead = restored.commit({ 'src/app.js': 'original code\n', 'docs/guide.md': 'guide\n' });
  refused(runDirectDocsGate(restored.base, restoredHead, [], { git: restored.git, manifestPaths: [] }), /src\/app\.js/);

  const renamed = repository(t);
  mkdirSync(join(renamed.root, 'docs'));
  renamed.command('mv', 'src/app.js', 'docs/renamed.md');
  const renamedHead = renamed.commit();
  refused(runDirectDocsGate(renamed.base, renamedHead, [], { git: renamed.git, manifestPaths: [] }), /src\/app\.js/);

  const rollback = repository(t);
  rollback.command('checkout', '-qb', 'side');
  rollback.commit({ 'docs/side.md': 'side documentation\n' });
  rollback.command('checkout', 'main');
  const remote = rollback.commit({ 'src/app.js': 'current remote code\n' });
  rollback.command('checkout', 'side');
  rollback.command('-c', 'commit.gpgSign=false', 'merge', '--no-ff', '-s', 'ours', 'main', '-m', 'rollback remote code');
  const rollbackHead = rollback.command('rev-parse', 'HEAD');
  refused(runDirectDocsGate(remote, rollbackHead, [], { git: rollback.git, manifestPaths: [] }), /src\/app\.js/);

  const documentation = repository(t);
  documentation.command('checkout', '-qb', 'side');
  documentation.commit({ 'docs/side.md': 'side documentation\n' });
  documentation.command('checkout', 'main');
  documentation.commit({ 'docs/main.md': 'main documentation\n' });
  documentation.command('-c', 'commit.gpgSign=false', 'merge', '--no-ff', 'side', '-m', 'documentation merge');
  documentation.commit();
  const head = documentation.command('rev-parse', 'HEAD');
  assert.deepEqual(runDirectDocsGate(documentation.base, head, [], { git: documentation.git, manifestPaths: [] }), { status: 0, diagnostics: [] });
  documentation.write('.agents/factory-manifest.json', JSON.stringify({ canonical: 'owner/repo', entries: [] }));
  const command = fileURLToPath(new URL('./init-docs-route.mjs', import.meta.url));
  const cli = spawnSync(process.execPath, [command, documentation.base, head], {
    cwd: documentation.root,
    encoding: 'utf8',
    env: Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key))),
  });
  assert.equal(cli.status, 0, cli.stderr);
  assert.equal(cli.stderr, '');
});

test('default docs route requires a clean fast-forward of the checked-out tree', async (t) => {
  const { runDirectDocsGate } = await policy();
  const repo = repository(t);
  const head = repo.commit({ 'docs/guide.md': 'guide\n' });
  const run = (remote = repo.base, local = head) => runDirectDocsGate(remote, local, [], { git: repo.git, manifestPaths: [] });
  const inheritedGitDir = process.env.GIT_DIR;
  process.env.GIT_DIR = join(repo.root, 'not-a-repository');
  try {
    assert.deepEqual(run(), { status: 0, diagnostics: [] }, 'the isolated fixture ignores a contaminating inherited Git directory');
  } finally {
    if (inheritedGitDir === undefined) delete process.env.GIT_DIR;
    else process.env.GIT_DIR = inheritedGitDir;
  }
  for (const [remote, local, reason] of [
    ['0'.repeat(40), LOCAL, /creating main/],
    [REMOTE, '0'.repeat(40), /deleting main/],
  ]) {
    refused(runDirectDocsGate(remote, local, [], { git: successfulGit, manifestPaths: [] }), reason);
  }
  refused(run(head, head), /no new commits/);
  const equivalent = repo.command('-c', 'commit.gpgSign=false', 'commit-tree', `${head}^{tree}`, '-p', head, '-m', 'equivalent tree');
  assert.notEqual(equivalent, head);
  assert.deepEqual(run(repo.base, equivalent), { status: 0, diagnostics: [] }, 'the checked-out tree may have an equivalent commit ID');
  repo.write('docs/guide.md', 'unstaged change\n');
  refused(run(), /uncommitted changes/);
  repo.command('add', 'docs/guide.md');
  refused(run(), /uncommitted changes/);
  repo.write('docs/guide.md', 'guide\n');
  refused(run(), /uncommitted changes/);
  repo.command('reset', '--hard', repo.base);
  refused(run(), /not the checked-out content/);
  const divergent = repo.commit({ 'docs/divergent.md': 'divergent documentation\n' });
  refused(run(head, divergent), /fast-forward/);
  const empty = repo.commit();
  refused(run(divergent, empty), /no documentation change/);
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

// The shipped seat carries effort high. The manifest is hand-written as a render writes it: two-space JSON with a final
// newline and, where a seat is overridden, seatDefaults recording the shipped value it replaced, directly before entries.
const manifestText = (seatDefaults) => `${JSON.stringify({
  canonical: 'owner/canonical',
  ...(seatDefaults && { seatDefaults }),
  entries: [{ path: SEAT, sha256: createHash('sha256').update(seatText('high')).digest('hex') }],
}, null, 2)}\n`;

// The base waits at on-screen, so always is a Tier 2 tightening.
const settingsText = (settings = {}) => `${JSON.stringify({ version: 1, seats: {}, waitForOwner: 'on-screen', ...settings }, null, 2)}\n`;

/** An adopter repository whose main holds the shipped seat, its manifest and the base settings file. */
function adopter(t) {
  const repo = repository(t);
  const main = repo.commit({ [MANIFEST_PATH]: manifestText(), [SEAT]: seatText('high'), [SETTINGS_PATH]: settingsText() });
  return { ...repo, main };
}

/** The adopter gate's CLI on the two commits, run from the fixture checkout. */
function directRoute(repo, before, after) {
  return spawnSync(process.execPath, [fileURLToPath(new URL('./init-docs-route.mjs', import.meta.url)), before, after], {
    cwd: repo.root,
    encoding: 'utf8',
    env: Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key))),
  });
}

test('ANTI-REGRESSION adopter gate admits only a push equal to the full render, refusing an omitted seat', (t) => {
  const repo = adopter(t);
  const tightened = repo.commit({ [SETTINGS_PATH]: settingsText({ waitForOwner: 'always' }) });
  const alone = directRoute(repo, repo.main, tightened);
  assert.equal(alone.status, 0, `a tightening whose render changes no seat: ${alone.stderr}`);
  assert.equal(alone.stderr, '');

  // The Codex reviewer's effort retuned from high to medium: the full render is the seat at medium and the manifest
  // recording high as the value it replaced.
  const retuned = settingsText({ seats: { codex: { reviewer: { model_reasoning_effort: 'medium' } } } });
  const recorded = manifestText({ codex: { reviewer: { model_reasoning_effort: 'high' } } });
  repo.command('reset', '-q', '--hard', repo.main);
  const rendered = repo.commit({ [SETTINGS_PATH]: retuned, [SEAT]: seatText('medium'), [MANIFEST_PATH]: recorded });
  const full = directRoute(repo, repo.main, rendered);
  assert.equal(full.status, 0, `a seat retune pushed with its full render: ${full.stderr}`);
  assert.equal(full.stderr, '');

  repo.command('reset', '-q', '--hard', repo.main);
  const omitted = repo.commit({ [SETTINGS_PATH]: retuned, [MANIFEST_PATH]: recorded });
  const refusal = directRoute(repo, repo.main, omitted);
  assert.equal(refusal.status, 1, 'a seat retune whose push omits the rendered seat');
  assert.match(refusal.stderr, /pull request route/);

  // The mode is set on disk and in the index, so the commit records it on every platform and the checkout stays clean.
  repo.command('reset', '-q', '--hard', repo.main);
  repo.write(SETTINGS_PATH, settingsText({ waitForOwner: 'always' }));
  chmodSync(join(repo.root, SETTINGS_PATH), 0o755);
  repo.command('add', SETTINGS_PATH);
  repo.command('update-index', '--chmod=+x', SETTINGS_PATH);
  const executable = repo.commit();
  assert.equal(directRoute(repo, repo.main, executable).status, 1, 'a tightening that makes the settings file executable');

  // An override equal to the shipped value, rendered with the manifest recording that value, then removed: the
  // effective seat is unchanged, but the stored overrides change, which is a Tier 2 seats change.
  repo.command('reset', '-q', '--hard', repo.main);
  const pinned = repo.commit({
    [SETTINGS_PATH]: settingsText({ seats: { codex: { reviewer: { model_reasoning_effort: 'high' } } } }),
    [MANIFEST_PATH]: manifestText({ codex: { reviewer: { model_reasoning_effort: 'high' } } }),
  });
  const unpinned = repo.commit({ [SETTINGS_PATH]: settingsText(), [MANIFEST_PATH]: manifestText() });
  const removed = directRoute(repo, pinned, unpinned);
  assert.equal(removed.status, 0, `an override equal to the shipped value removed with its full render: ${removed.stderr}`);
  assert.equal(removed.stderr, '');
});

// The reader's own refusal of each text would quote the sentinel, and a JSON parser quotes the first ten characters of
// the text, so the check looks for the sentinel's first four. Each text but the first three reads, with its fault
// mended, as a Tier 2 change from the base and to the repaired file. Only a pushed file must be the save's own
// serialization and change a tiered key, so the last six are judged on the after side alone; a case with a fourth
// field must also be refused for that cause. null deletes the file, which reads as waitForOwner falling back to always.
const SENTINEL = 'zqxj-sentinel-value';
const SAVED = settingsText({ supplementalReviewer: { runtime: 'antigravity' } });
const CORRUPT_SETTINGS = [
  ['not JSON', `${SENTINEL} {`],
  ['a value the reader refuses', settingsText({ waitForOwner: SENTINEL })],
  ['a key the reader does not know', settingsText({ [SENTINEL]: true })],
  ['a byte-order mark', `\uFEFF${SAVED}`],
  ['seats null', settingsText({ supplementalReviewer: { runtime: 'antigravity' }, seats: null })],
  ['seats missing', `${JSON.stringify({ ...JSON.parse(SAVED), seats: undefined }, null, 2)}\n`],
  ['a duplicate member', SAVED.replace('"version"', `"waitForOwner": "${SENTINEL}",\n  "version"`), 'after'],
  ['a reformatted file', `${JSON.stringify(JSON.parse(SAVED), null, 4)}\n`, 'after'],
  ['a file without its final newline', SAVED.trimEnd(), 'after'],
  ['a canonical file with unchanged effective settings', `${JSON.stringify({ waitForOwner: 'on-screen', ...JSON.parse(settingsText()) }, null, 2)}\n`, 'after'],
  ['a canonical file whose seats gain only an empty runtime', settingsText({ seats: { codex: {} } }), 'after', 'changes no setting'],
  ['a deleted file', null, 'after', 'has no settings file'],
];

test('ANTI-REGRESSION both gates refuse a corrupt settings file without echoing it', (t) => {
  const repo = adopter(t);
  for (const [label, corrupt, only, cause] of CORRUPT_SETTINGS) {
    repo.command('reset', '-q', '--hard', repo.main);
    const after = repo.commit({ [SETTINGS_PATH]: corrupt });
    repo.command('reset', '-q', '--hard', repo.main);
    const before = repo.commit({ [SETTINGS_PATH]: corrupt });
    const repaired = repo.commit({ [SETTINGS_PATH]: settingsText({ waitForOwner: 'always' }) });
    for (const [side, from, to] of [['after', repo.main, after], ['before', before, repaired]].filter(([side]) => (only ?? side) === side)) {
      repo.command('reset', '-q', '--hard', to);
      const result = directRoute(repo, from, to);
      const where = `${label} on the ${side} side`;
      assert.equal(result.status, 1, where);
      assert.ok(result.stderr.includes(SETTINGS_PATH), `${where}: ${result.stderr}`);
      assert.match(result.stderr, /pull request route/, where);
      if (cause) assert.ok(result.stderr.includes(cause), `${where}: ${result.stderr}`);
      assert.ok(!`${result.stdout}${result.stderr}`.includes(SENTINEL.slice(0, 4)), `${where}: ${result.stderr}`);
    }
  }
});

test('ANTI-REGRESSION: the default docs route refuses each of the five pack pages as an instruction document and admits other documentation and media under docs/packs', async () => {
  const { docsRouteRefusals } = await policy();
  const { PACKS } = await import('./init-documents.mjs');
  for (const path of [...PACKS.map(({ name }) => `docs/packs/${name}.md`), 'docs/PACKS/Python.md']) {
    assert.deepStrictEqual(docsRouteRefusals([path], []), [{ path, reason: 'an instruction document' }], path);
  }
  assert.deepStrictEqual(docsRouteRefusals(['docs/packs/screenshots/cart.png', 'docs/packs/notes/extra.md', 'docs/packs/README.md', 'docs/guide.md', 'docs/packsnotes.md'], []), []);
});
