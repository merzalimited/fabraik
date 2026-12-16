import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { prepareCommitManifest, recordCommitFingerprints } from './factory-commit.mjs';
import { verifyManifest } from './factory-sync.mjs';

const LIB = dirname(fileURLToPath(import.meta.url));
const MANIFEST = '.agents/factory-manifest.json';
const hash = (data) => createHash('sha256').update(data).digest('hex');
const region = (body, outer = 'Owner text') => `${outer}\n<!-- factory-shared:start -->\n${body}<!-- factory-shared:end -->\n`;
const initial = [
  { path: 'shared.txt', sha256: hash('initial\n') },
  { path: 'AGENTS.md', region: 'factory-shared', sha256: hash('rules\n') },
  { path: '.agents/skills/example/SKILL.md', sha256: hash('skill\n') },
  { path: '.claude/skills/example/SKILL.md', sha256: hash('skill\n') },
];

function git(repo, args, options = {}) {
  const result = spawnSync('git', args, { cwd: repo, encoding: 'utf8', ...options });
  assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout;
}

function put(repo, path, data) {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), data);
}

function fixture(fn, origin = 'example/factory') {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'factory-commit-'));
  const repo = join(root, 'repo');
  mkdirSync(repo);
  try {
    git(repo, ['init', '-q']);
    git(repo, ['config', 'user.name', 'Test']);
    git(repo, ['config', 'user.email', 'test@example.invalid']);
    git(repo, ['remote', 'add', 'origin', `https://github.com/${origin}.git`]);
    put(repo, '.githooks/pre-commit', readFileSync(join(LIB, '../../.githooks/pre-commit')));
    chmodSync(join(repo, '.githooks/pre-commit'), 0o755);
    for (const name of ['runtimes.mjs', 'check-agents.mjs']) put(repo, `scripts/lib/${name}`, readFileSync(join(LIB, name)));
    // The recorder loads these from src/. They stay untracked because it refuses a tracked source no manifest entry names.
    const loaded = ['factory-sync.mjs', 'posix-shell.mjs', 'runtimes.mjs', 'seat-settings.mjs', 'check-agents.mjs'].map((name) => `src/scripts/lib/${name}`);
    for (const path of loaded) put(repo, path, readFileSync(join(LIB, '../..', path)));
    put(repo, '.git/info/exclude', loaded.map((path) => `/${path}\n`).join(''));
    put(repo, 'scripts/lib/factory-commit.mjs', readFileSync(join(LIB, 'factory-commit.mjs')));
    put(repo, 'scripts/gates/pre-commit', readFileSync(join(LIB, '../gates/pre-commit')));
    chmodSync(join(repo, 'scripts/gates/pre-commit'), 0o755);
    put(repo, 'src/shared.txt', 'initial\n');
    put(repo, 'shared.txt', 'initial\n');
    put(repo, 'src/AGENTS.md', region('rules\n', 'Source'));
    put(repo, 'AGENTS.md', region('rules\n'));
    for (const path of ['src/.agents/skills/example/SKILL.md', '.agents/skills/example/SKILL.md', '.claude/skills/example/SKILL.md']) put(repo, path, 'skill\n');
    put(repo, MANIFEST, `${JSON.stringify({ canonical: 'example/factory', entries: initial }, null, 2)}\n`);
    put(repo, 'control.txt', 'control\n');
    put(repo, 'unstaged.txt', 'untouched\n');
    git(repo, ['add', '-A']);
    git(repo, ['commit', '-q', '-m', 'baseline']);
    git(repo, ['config', 'core.hooksPath', '.githooks']);
    return fn(repo, root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function stagePair(repo, text = 'staged\n') {
  put(repo, 'src/shared.txt', text);
  put(repo, 'shared.txt', text);
  git(repo, ['add', 'src/shared.txt', 'shared.txt']);
}

const committedManifest = (repo) => JSON.parse(git(repo, ['show', `HEAD:${MANIFEST}`]));

test('factory commit: records only staged canonical bytes and modes', () => {
  fixture((repo) => {
    stagePair(repo);
    for (const path of ['src/AGENTS.md', 'AGENTS.md']) put(repo, path, region('new rules\n', path));
    for (const path of ['src/.agents/skills/example/SKILL.md', '.agents/skills/example/SKILL.md', '.claude/skills/example/SKILL.md']) put(repo, path, 'new skill\n');
    put(repo, 'control.txt', 'staged control\n');
    git(repo, ['add', 'src/AGENTS.md', 'AGENTS.md', 'src/.agents/skills', '.agents/skills', '.claude/skills', 'control.txt']);
    git(repo, ['config', 'core.fileMode', 'false']);
    git(repo, ['update-index', '--chmod=+x', 'src/shared.txt', 'shared.txt']);
    const before = git(repo, ['ls-files', '--stage', '-z']);
    put(repo, 'src/shared.txt', 'unstaged source\n');
    put(repo, 'shared.txt', 'unstaged installed\n');
    put(repo, 'control.txt', 'unstaged control\n');
    put(repo, 'unstaged.txt', 'local control\n');
    git(repo, ['commit', '-q', '-m', 'record staged shared edit']);
    const manifest = committedManifest(repo);
    assert.equal(manifest.entries[0].sha256, hash('staged\n'), 'real commit must record staged bytes, never the stale baseline fingerprint');
    assert.equal(manifest.entries[0].executable, true);
    assert.equal(manifest.entries[1].sha256, hash('new rules\n'));
    for (const entry of manifest.entries.slice(2)) assert.equal(entry.sha256, hash('new skill\n'));
    assert.equal(git(repo, ['show', 'HEAD:shared.txt']), 'staged\n');
    assert.match(git(repo, ['ls-tree', 'HEAD', 'shared.txt']), /^100755 /);
    assert.equal(git(repo, ['show', 'HEAD:control.txt']), 'staged control\n');
    assert.equal(readFileSync(join(repo, 'shared.txt'), 'utf8'), 'unstaged installed\n');
    assert.equal(readFileSync(join(repo, 'src/shared.txt'), 'utf8'), 'unstaged source\n');
    assert.equal(readFileSync(join(repo, 'control.txt'), 'utf8'), 'unstaged control\n');
    assert.equal(readFileSync(join(repo, 'unstaged.txt'), 'utf8'), 'local control\n');
    const withoutManifest = (listing) => listing.split('\0').filter((line) => line && !line.endsWith(`\t${MANIFEST}`));
    assert.deepEqual(withoutManifest(git(repo, ['ls-files', '--stage', '-z'])), withoutManifest(before));
    const text = readFileSync(join(repo, MANIFEST), 'utf8');
    git(repo, ['commit', '--allow-empty', '-q', '-m', 'repeat']);
    assert.equal(readFileSync(join(repo, MANIFEST), 'utf8'), text);
    assert.equal(git(repo, ['show', `HEAD:${MANIFEST}`]), text);
  });
});

// new behaviour
test('factory commit: records a shared file larger than 1 MiB', () => {
  fixture((repo) => {
    const large = 'x'.repeat(1024 * 1024 + 1);
    stagePair(repo, large);
    const result = spawnSync('git', ['commit', '-q', '-m', 'record large shared file'], { cwd: repo, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(committedManifest(repo).entries[0].sha256, hash(large));
  });
});

// new behaviour
test('factory commit: records every fingerprint from src/ when no installed copy is tracked', () => {
  fixture((repo) => {
    const copies = ['shared.txt', 'AGENTS.md', '.agents/skills/example/SKILL.md', '.claude/skills/example/SKILL.md'];
    git(repo, ['rm', '-q', '--', ...copies]);
    put(repo, 'src/.agents/skills/example/SKILL.md', 'edited skill\n');
    git(repo, ['add', 'src/.agents/skills/example/SKILL.md']);
    git(repo, ['update-index', '--chmod=+x', 'src/shared.txt']);
    const result = spawnSync('git', ['commit', '-q', '-m', 'sources only'], { cwd: repo, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(committedManifest(repo).entries, [
      { path: 'shared.txt', sha256: hash('initial\n'), executable: true },
      { path: 'AGENTS.md', region: 'factory-shared', sha256: hash('rules\n') },
      { path: '.agents/skills/example/SKILL.md', sha256: hash('edited skill\n') },
      { path: '.claude/skills/example/SKILL.md', sha256: hash('edited skill\n') },
    ]);
    assert.equal(git(repo, ['ls-files', '--', ...copies]), '');
    assert.deepEqual(copies.filter((path) => existsSync(join(repo, path))), []);
  });
});

test('factory commit: honors commit -a and path-only indexes', () => {
  fixture((repo) => {
    put(repo, 'src/shared.txt', 'all tracked\n');
    put(repo, 'shared.txt', 'all tracked\n');
    const all = spawnSync('git', ['commit', '-a', '-q', '-m', 'all'], { cwd: repo, encoding: 'utf8' });
    assert.equal(all.status, 0, all.stderr);
    assert.doesNotMatch(all.stderr, /alternate index|other index untouched/i);
    assert.equal(committedManifest(repo).entries[0].sha256, hash('all tracked\n'));
    assert.equal(git(repo, ['diff', '--cached', '--name-only']), '');
    const previousManifest = git(repo, ['show', `HEAD:${MANIFEST}`]);
    put(repo, 'control.txt', 'retained staged control\n');
    git(repo, ['add', 'control.txt']);
    put(repo, 'control.txt', 'retained unstaged control\n');
    put(repo, 'src/shared.txt', 'path only\n');
    put(repo, 'shared.txt', 'path only\n');
    const result = spawnSync('git', ['commit', '-q', '-m', 'paths', '--', 'src/shared.txt', 'shared.txt'], { cwd: repo, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(committedManifest(repo).entries[0].sha256, hash('path only\n'));
    assert.equal(git(repo, ['show', `:${MANIFEST}`]), previousManifest, 'Git retains its other index with the old manifest');
    assert.equal(git(repo, ['show', ':control.txt']), 'retained staged control\n');
    assert.equal(git(repo, ['show', 'HEAD:control.txt']), 'control\n');
    assert.equal(git(repo, ['show', ':shared.txt']), 'path only\n');
    assert.equal(readFileSync(join(repo, 'control.txt'), 'utf8'), 'retained unstaged control\n');
    assert.match(result.stderr, /alternate.index.*other index untouched.*inspect retained manifest staging/i);
    const next = spawnSync('git', ['commit', '-q', '-m', 'retained'], { cwd: repo, encoding: 'utf8' });
    assert.equal(next.status, 1, 'a stale retained manifest must not accidentally overwrite the committed fingerprint');
    assert.match(next.stderr, /unstaged manifest edits/);
    git(repo, ['add', MANIFEST]);
    git(repo, ['commit', '-q', '-m', 'retained staged manifest']);
    assert.equal(committedManifest(repo).entries[0].sha256, hash('path only\n'));
  });
});

test('factory commit: confines an explicit alternate index', () => {
  for (const selected of ['alternate', 'normal lock']) {
    fixture((repo, root) => {
      put(repo, 'control.txt', 'normal index only\n');
      git(repo, ['add', 'control.txt']);
      const normalIndex = readFileSync(join(repo, '.git/index'));
      const normalInventory = git(repo, ['ls-files', '--stage', '-z']);
      const alternate = selected === 'normal lock' ? join(repo, '.git/index.lock') : join(root, 'selected-index');
      const env = { ...process.env, GIT_INDEX_FILE: alternate };
      git(repo, ['read-tree', 'HEAD'], { env });
      put(repo, 'src/shared.txt', 'alternate staged\n');
      put(repo, 'shared.txt', 'alternate staged\n');
      git(repo, ['add', 'src/shared.txt', 'shared.txt'], { env });
      put(repo, 'shared.txt', 'alternate unstaged\n');
      const result = spawnSync('git', ['commit', '-q', '-m', 'selected index'], { cwd: repo, encoding: 'utf8', env });
      assert.equal(result.status, 0, result.stderr);
      if (selected === 'normal lock') {
        assert.match(result.stderr, /commit index recorded; if GIT_INDEX_FILE was explicitly selected, inspect retained manifest staging after success/);
        assert.doesNotMatch(result.stderr, /alternate index|other index untouched/i);
      } else {
        assert.match(result.stderr, /alternate index.*other index untouched/);
      }
      assert.equal(committedManifest(repo).entries[0].sha256, hash('alternate staged\n'));
      assert.deepEqual(readFileSync(join(repo, '.git/index')), normalIndex, 'normal index bytes must be identical');
      assert.equal(git(repo, ['ls-files', '--stage', '-z']), normalInventory);
      assert.equal(git(repo, ['show', ':control.txt']), 'normal index only\n');
      assert.equal(git(repo, ['show', 'HEAD:control.txt']), 'control\n');
      assert.equal(JSON.parse(git(repo, ['show', `:${MANIFEST}`], { env })).entries[0].sha256, hash('alternate staged\n'));
      assert.equal(readFileSync(join(repo, 'shared.txt'), 'utf8'), 'alternate unstaged\n');
    });
  }
});

function snapshot(repo) {
  return {
    head: git(repo, ['rev-parse', 'HEAD']),
    inventory: git(repo, ['ls-files', '--stage', '-z']),
    files: git(repo, ['ls-files', '-z']).split('\0').filter(Boolean).map((path) => [path, readFileSync(join(repo, path))]),
  };
}

test('factory commit: refuses mismatched copies without writes', () => {
  fixture((repo) => {
    put(repo, 'shared.txt', 'installed corruption\n');
    git(repo, ['add', 'shared.txt']);
    const before = snapshot(repo);
    const result = spawnSync('git', ['commit', '-q', '-m', 'corrupt copy'], { cwd: repo, encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /shared\.txt: source\/copy.*mismatch/);
    assert.match(result.stderr, /commit aborted.*Fix the cause/);
    assert.deepEqual(snapshot(repo), before);
    const usage = spawnSync(process.execPath, ['scripts/lib/factory-commit.mjs', 'unexpected'], { cwd: repo, encoding: 'utf8' });
    assert.equal(usage.status, 2);
    assert.match(usage.stderr, /usage:/);
    assert.deepEqual(snapshot(repo), before);
  });
});

test('factory commit: refuses intent-to-add shared paths without writes', () => {
  for (const existing of [false, true]) {
    fixture((repo) => {
      const paths = existing ? ['src/shared.txt', 'shared.txt'] : ['src/new.txt', 'new.txt'];
      if (existing) {
        git(repo, ['rm', '--cached', ...paths]);
      } else {
        const manifest = JSON.parse(readFileSync(join(repo, MANIFEST), 'utf8'));
        manifest.entries.push({ path: 'new.txt', sha256: hash('') });
        put(repo, MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
        git(repo, ['add', MANIFEST]);
        for (const path of paths) put(repo, path, '');
      }
      git(repo, ['add', '-N', ...paths]);
      const inventory = git(repo, ['ls-files', '--stage', '-v', '-z', '--', ...paths]);
      assert.equal(inventory.split('\0').filter(Boolean).length, 2);
      for (const record of inventory.split('\0').filter(Boolean)) assert.match(record, /^H 100644 [0-9a-f]+ 0\t/);
      const before = snapshot(repo);
      const status = git(repo, ['status', '--porcelain=v1', '-z']);
      const effects = [];
      const run = (command, args, options) => {
        if (args.includes('hash-object') || args.includes('update-index')) effects.push(args);
        return spawnSync(command, args, options);
      };
      assert.throws(() => recordCommitFingerprints({ root: repo, run }), /(?:src\/)?(?:shared|new)\.txt: missing required indexed file/);
      assert.deepEqual(effects, [], 'intent-only membership must refuse before blob/index writes');
      assert.deepEqual(snapshot(repo), before);
      const result = spawnSync('git', ['commit', '-q', '-m', 'intent-only shared files'], { cwd: repo, encoding: 'utf8' });
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, /(?:src\/)?(?:shared|new)\.txt: missing required indexed file/);
      assert.match(result.stderr, /commit aborted.*Fix the cause and retry/);
      assert.deepEqual(snapshot(repo), before);
      assert.equal(git(repo, ['status', '--porcelain=v1', '-z']), status);
      assert.equal(git(repo, ['ls-files', '--stage', '-v', '-z', '--', ...paths]), inventory);
    });
  }
  fixture((repo) => {
    const manifest = JSON.parse(readFileSync(join(repo, MANIFEST), 'utf8'));
    manifest.entries.push({ path: 'empty.txt', sha256: '0'.repeat(64) });
    put(repo, MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
    for (const path of ['src/empty.txt', 'empty.txt']) put(repo, path, '');
    git(repo, ['add', MANIFEST, 'src/empty.txt', 'empty.txt']);
    git(repo, ['commit', '-q', '-m', 'staged empty shared files']);
    assert.equal(committedManifest(repo).entries.find(({ path }) => path === 'empty.txt').sha256, hash(''));
    for (const path of ['src/empty.txt', 'empty.txt']) {
      assert.match(git(repo, ['ls-tree', 'HEAD', '--', path]), /^100644 blob /);
      assert.equal(git(repo, ['show', `HEAD:${path}`]), '');
    }
  });
});

test('factory commit: never refreshes adopter fingerprints', () => {
  fixture((repo) => {
    stagePair(repo, 'adopter drift\n');
    const forged = JSON.parse(readFileSync(join(repo, MANIFEST), 'utf8'));
    forged.canonical = 'example/adopter';
    put(repo, MANIFEST, `${JSON.stringify(forged, null, 2)}\n`);
    git(repo, ['add', MANIFEST]);
    const text = readFileSync(join(repo, MANIFEST), 'utf8');
    const result = spawnSync('git', ['commit', '-q', '-m', 'adopter'], { cwd: repo, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /noncanonical.*no fingerprints refreshed/);
    assert.equal(git(repo, ['show', `HEAD:${MANIFEST}`]), text);
    assert.equal(readFileSync(join(repo, MANIFEST), 'utf8'), text);
    assert.equal(committedManifest(repo).entries[0].sha256, hash('initial\n'));
    assert.ok(verifyManifest(repo).some(({ path }) => path === 'shared.txt'), 'existing adopter integrity check must still refuse drift');
    git(repo, ['remote', 'remove', 'origin']);
    const missingOrigin = spawnSync(process.execPath, ['scripts/lib/factory-commit.mjs'], { cwd: repo, encoding: 'utf8' });
    assert.equal(missingOrigin.status, 0, missingOrigin.stderr);
    assert.match(missingOrigin.stderr, /noncanonical.*no fingerprints refreshed/);
  }, 'example/adopter');
});

function policyFixture() {
  const blobs = new Map();
  const entries = new Map();
  const putEntry = (path, text, options = {}) => {
    const data = Buffer.from(text);
    const oid = hash(data);
    blobs.set(oid, data);
    entries.set(path, { mode: '100644', oid, stage: 0, flags: 'H', ...options });
  };
  putEntry('shared.txt', 'initial\n');
  putEntry('src/shared.txt', 'initial\n');
  putEntry('AGENTS.md', region('rules\n'));
  putEntry('src/AGENTS.md', region('rules\n', 'Source'));
  putEntry('.agents/skills/example/SKILL.md', 'skill\n');
  putEntry('.claude/skills/example/SKILL.md', 'skill\n');
  putEntry('src/.agents/skills/example/SKILL.md', 'skill\n');
  const text = `${JSON.stringify({ canonical: 'example/factory', entries: initial }, null, 2)}\n`;
  putEntry(MANIFEST, text);
  return { headText: text, stagedText: text, headEntries: new Map(entries), stagedEntries: entries, readBlob: (oid) => blobs.get(oid), putEntry };
}

function editManifest(policy, edit, which = 'stagedText') {
  const raw = JSON.parse(policy[which]);
  edit(raw);
  policy[which] = `${JSON.stringify(raw, null, 2)}\n`;
}

test('factory commit: validates manifests and preserves unchanged integrity', () => {
  /** @type {[string, (p: ReturnType<typeof policyFixture>) => void, RegExp][]} */
  const cases = [
    ['unchanged corruption', (p) => editManifest(p, (m) => { m.entries[0].sha256 = '0'.repeat(64); }, 'headText'), /unchanged.*shared\.txt|shared\.txt.*unchanged/],
    ['staged JSON', (p) => { p.stagedText = '{'; }, /staged manifest.*JSON/],
    ['HEAD JSON', (p) => { p.headText = '{'; }, /HEAD manifest.*JSON/],
    ['unsafe path', (p) => editManifest(p, (m) => { m.entries[0].path = '../escape'; }), /invalid manifest path/],
    ['duplicate path', (p) => editManifest(p, (m) => { m.entries.push(m.entries[0]); }), /more than once/],
    ['overlapping path', (p) => editManifest(p, (m) => { m.entries.push({ path: 'shared.txt/child', sha256: hash('child') }); }), /lies under/],
    ['bad region', (p) => p.putEntry('AGENTS.md', 'no markers'), /malformed region markers/],
    ['region mismatch', (p) => p.putEntry('AGENTS.md', region('other rules\n')), /AGENTS\.md: source\/copy region mismatch/],
    ['missing source', (p) => p.stagedEntries.delete('src/shared.txt'), /src\/shared\.txt.*missing/],
    ['symlink', (p) => p.putEntry('shared.txt', 'initial\n', { mode: '120000' }), /shared\.txt.*regular/],
    ['gitlink source', (p) => p.putEntry('src/shared.txt', 'initial\n', { mode: '160000' }), /src\/shared\.txt.*regular/],
    ['conflict', (p) => p.putEntry('shared.txt', 'initial\n', { stage: 2 }), /shared\.txt.*stage.zero/],
    ['assume unchanged', (p) => p.putEntry('src/shared.txt', 'initial\n', { flags: 'h' }), /src\/shared\.txt.*hidden/],
    ['skip worktree', (p) => p.putEntry('shared.txt', 'initial\n', { flags: 'S' }), /shared\.txt.*hidden/],
    ['manifest flag', (p) => p.putEntry(MANIFEST, p.stagedText, { flags: 'h' }), /factory-manifest.*hidden/],
    ['changed canonical', (p) => editManifest(p, (m) => { m.canonical = 'example/other'; }), /canonical.*unchanged/],
    ['extra source inventory', (p) => p.putEntry('src/unlisted.txt', 'unlisted\n'), /source inventory/],
    ['nonempty seat defaults', (p) => {
      p.putEntry('.codex/agents/reviewer.toml', 'seat\n');
      p.putEntry('src/.codex/agents/reviewer.toml', 'seat\n');
      editManifest(p, (m) => { m.entries.push({ path: '.codex/agents/reviewer.toml', sha256: hash('seat\n') }); m.seatDefaults = { codex: { reviewer: { model: 'gpt-6-luna' } } }; });
    }, /canonical.*seat defaults.*empty/],
  ];
  for (const [name, change, expected] of cases) {
    const policy = policyFixture();
    change(policy);
    assert.throws(() => prepareCommitManifest(policy), expected, name);
  }
  const named = policyFixture();
  named.putEntry('src/scripts/lib/board-config.mjs', 'board config\n');
  assert.doesNotThrow(() => prepareCommitManifest(named), 'the one named unlisted source, src/scripts/lib/board-config.mjs, is admitted');
});

test('factory commit: refuses a fingerprint already wrong at HEAD when its installed copy is added or removed', () => {
  const wrongDigest = (p) => ['headText', 'stagedText'].forEach((which) => editManifest(p, (m) => { m.entries[0].sha256 = '0'.repeat(64); }, which));
  const wrongExecutable = (p) => ['headText', 'stagedText'].forEach((which) => editManifest(p, (m) => { m.entries[0].executable = true; }, which));
  const removeCopy = (p) => p.stagedEntries.delete('shared.txt');
  const addCopy = (p) => p.headEntries.delete('shared.txt');
  /** @type {[string, (p: ReturnType<typeof policyFixture>) => void, (p: ReturnType<typeof policyFixture>) => void][]} */
  const cases = [
    ['copy removed, wrong sha256', wrongDigest, removeCopy],
    ['copy added, wrong sha256', wrongDigest, addCopy],
    ['copy removed, wrong executable bit', wrongExecutable, removeCopy],
    ['copy added, wrong executable bit', wrongExecutable, addCopy],
  ];
  for (const [name, wrong, change] of cases) {
    const policy = policyFixture();
    wrong(policy);
    change(policy);
    assert.throws(() => prepareCommitManifest(policy), /shared\.txt: unchanged content does not match its HEAD fingerprint/, name);
  }
  const correct = policyFixture();
  removeCopy(correct);
  assert.doesNotThrow(() => prepareCommitManifest(correct), 'removing the copy with a correct HEAD fingerprint is allowed');
});

test('factory commit: handles manifest membership and no-op metadata', () => {
  const added = policyFixture();
  added.putEntry('new.txt', 'new member\n', { mode: '100755' });
  added.putEntry('src/new.txt', 'new member\n', { mode: '100755' });
  editManifest(added, (m) => { m.entries.unshift({ path: 'new.txt', sha256: '0'.repeat(64) }); m.custom = { retained: true }; });
  const recorded = JSON.parse(prepareCommitManifest(added));
  assert.deepEqual(recorded.entries[0], { path: 'new.txt', sha256: hash('new member\n'), executable: true });
  assert.deepEqual(recorded.custom, { retained: true });
  assert.deepEqual(recorded.entries.slice(1), initial);

  const removed = policyFixture();
  editManifest(removed, (m) => { m.entries.shift(); });
  assert.throws(() => prepareCommitManifest(removed), /source inventory|removed manifest membership/);
  removed.stagedEntries.delete('src/shared.txt');
  assert.throws(() => prepareCommitManifest(removed), /removed manifest membership/);
  removed.stagedEntries.delete('shared.txt');
  assert.equal(prepareCommitManifest(removed), removed.stagedText);

  const twinRemoved = policyFixture();
  editManifest(twinRemoved, (m) => { m.entries = m.entries.filter(({ path }) => path !== '.claude/skills/example/SKILL.md'); });
  twinRemoved.stagedEntries.delete('.claude/skills/example/SKILL.md');
  assert.equal(prepareCommitManifest(twinRemoved), twinRemoved.stagedText, 'the retained skill twin still owns its source');

  const kind = policyFixture();
  editManifest(kind, (m) => { delete m.entries[1].region; });
  kind.putEntry('AGENTS.md', 'whole file\n');
  kind.putEntry('src/AGENTS.md', 'whole file\n');
  assert.deepEqual(JSON.parse(prepareCommitManifest(kind)).entries[1], { path: 'AGENTS.md', sha256: hash('whole file\n') });

  const noop = policyFixture();
  const manifest = JSON.parse(noop.stagedText);
  noop.stagedText = ` { "note": "keep order", "seatDefaults": {}, "entries": ${JSON.stringify(manifest.entries.slice().reverse())}, "canonical": "example/factory" } `;
  assert.equal(prepareCommitManifest(noop), noop.stagedText, 'a no-op preserves exact metadata, ordering, whitespace and absent newline');
  editManifest(noop, (m) => { m.entries.find(({ path }) => path === 'shared.txt').sha256 = '0'.repeat(64); });
  assert.equal(JSON.parse(prepareCommitManifest(noop)).entries.find(({ path }) => path === 'shared.txt').sha256, hash('initial\n'), 'stale retained-index hashes recompute against valid HEAD integrity');
});

test('factory commit: reports write failures without losing user edits', () => {
  fixture((repo, root) => {
    stagePair(repo, 'pending refresh\n');
    put(repo, 'control.txt', 'staged user edit\n');
    git(repo, ['add', 'control.txt']);
    put(repo, 'control.txt', 'unstaged user edit\n');
    const original = readFileSync(join(repo, MANIFEST), 'utf8');
    const effects = [];
    const observe = (command, args, options) => {
      if (args.includes('hash-object') || args.includes('update-index')) effects.push(args);
      return spawnSync(command, args, options);
    };
    const identity = (path) => {
      const stat = lstatSync(path);
      return { ino: stat.ino, dev: stat.dev, nlink: stat.nlink, symlink: stat.isSymbolicLink() };
    };
    for (const variant of ['symlink', 'hardlink']) {
      const outside = join(root, `outside-${variant}`);
      const destination = join(repo, MANIFEST);
      if (variant === 'symlink') {
        renameSync(join(repo, '.agents'), outside);
        symlinkSync(outside, join(repo, '.agents'), 'dir');
      } else {
        mkdirSync(outside);
        put(outside, 'factory-manifest.json', original);
        unlinkSync(destination);
        linkSync(join(outside, 'factory-manifest.json'), destination);
      }
      const outsideManifest = join(outside, 'factory-manifest.json');
      assert.equal(readFileSync(outsideManifest, 'utf8'), git(repo, ['show', `:${MANIFEST}`]));
      const before = snapshot(repo);
      const links = [identity(join(repo, '.agents')), identity(destination), identity(outsideManifest)];
      assert.throws(() => recordCommitFingerprints({ root: repo, run: observe }), /destination.*(?:symlink|single.link|hardlink)/, variant);
      assert.deepEqual(effects, [], `${variant}: destination validation must precede blob/index writes`);
      assert.deepEqual(snapshot(repo), before);
      assert.deepEqual([identity(join(repo, '.agents')), identity(destination), identity(outsideManifest)], links);
      assert.equal(readFileSync(outsideManifest, 'utf8'), original);
      if (variant === 'symlink') {
        unlinkSync(join(repo, '.agents'));
        renameSync(outside, join(repo, '.agents'));
      } else {
        unlinkSync(destination);
        put(repo, MANIFEST, original);
      }
    }

    put(repo, MANIFEST, `${original} `);
    let before = snapshot(repo);
    assert.throws(() => recordCommitFingerprints({ root: repo, run: observe }), /unstaged manifest edits.*preserve.*stage or restore/);
    assert.deepEqual(effects, []);
    assert.deepEqual(snapshot(repo), before);
    put(repo, MANIFEST, original);

    before = snapshot(repo);
    assert.throws(() => recordCommitFingerprints({
      root: repo,
      run: (command, args, options) => args.includes('diff')
        ? { status: 1, stderr: 'injected diff refusal' }
        : observe(command, args, options),
    }), /git diff failed: injected diff refusal/);
    assert.deepEqual(effects, [], 'membership read failure must precede blob/index writes');
    assert.deepEqual(snapshot(repo), before);

    for (const failed of ['hash-object', 'update-index']) {
      before = snapshot(repo);
      const run = (command, args, options) => args.includes(failed)
        ? { status: 1, stderr: `injected ${failed} refusal` }
        : observe(command, args, options);
      const expected = failed === 'hash-object' ? /hash-object.*injected.*no index or worktree writes attempted/ : /update-index.*injected.*blob written.*worktree not written.*inspect/;
      assert.throws(() => recordCommitFingerprints({ root: repo, run }), expected);
      assert.deepEqual(snapshot(repo), before);
    }
    before = snapshot(repo);
    assert.throws(() => recordCommitFingerprints({
      root: repo,
      run: observe,
      writeManifest: () => { throw new Error('injected filesystem refusal'); },
    }), /index updated.*worktree manifest write failed.*injected filesystem refusal.*inspect.*stage or restore/);
    assert.equal(readFileSync(join(repo, MANIFEST), 'utf8'), original);
    assert.equal(JSON.parse(git(repo, ['show', `:${MANIFEST}`])).entries[0].sha256, hash('pending refresh\n'));
    assert.equal(git(repo, ['rev-parse', 'HEAD']), before.head);
    assert.deepEqual(snapshot(repo).files, before.files);
    const withoutManifest = (listing) => listing.split('\0').filter((line) => line && !line.endsWith(`\t${MANIFEST}`));
    assert.deepEqual(withoutManifest(git(repo, ['ls-files', '--stage', '-z'])), withoutManifest(before.inventory));
  });
});
