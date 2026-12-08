// review-bench.test.mjs: the review-pair benchmark's manifest schema and case sealing, over real temporary git
// repositories read back with git. The source fixture has a base commit, a head commit, a post-head fix commit and a
// configuration commit holding distinct bytes for the configuration paths.
//
// Recurring cost: one small source repository per case built in the test, and a sealed repository per sealing, each
// a handful of git subprocesses; no network. Temporary folders sit under the job's worklog folder and each test
// removes its own.
// Removal condition: retire with scripts/lib/review-bench.mjs.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { parseManifest, sealCase } from './review-bench.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const scratchRoot = join(root, '.claude', 'worklog');
const MARKER = 'LEAK-MARKER-7f3a';
const CONFIG_PATHS = ['AGENTS.md', 'docs/CODING-STANDARDS.md'];
const GIT_ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
  GIT_AUTHOR_NAME: 'Fixture',
  GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_NAME: 'Fixture',
  GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
};

function git(cwd, ...args) {
  const result = spawnSync('git', args, { cwd, env: GIT_ENV, encoding: 'utf8' });
  return { status: result.status, out: result.stdout.trim() };
}

function gitOk(cwd, ...args) {
  const result = git(cwd, ...args);
  assert.equal(result.status, 0, `git ${args.join(' ')} failed`);
  return result.out;
}

function write(folder, relative, content) {
  const full = join(folder, relative);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

function commitAll(repo, message) {
  gitOk(repo, 'add', '-A', '-f');
  gitOk(repo, 'commit', '-q', '-m', message);
  return gitOk(repo, 'rev-parse', 'HEAD');
}

// Builds the source repository and returns its folder and the commits. `headFiles` is applied for the head commit;
// `extraHead` runs after the head's files are staged and lets a scenario stage a contaminating change.
/** @param {string} scratch @param {(repo: string) => void} [extraHead] */
function buildFixture(scratch, extraHead = () => {}) {
  const repo = join(scratch, 'source');
  mkdirSync(repo);
  gitOk(repo, 'init', '-q', '-b', 'main');
  write(repo, 'AGENTS.md', 'case-era agents\n');
  write(repo, 'docs/CODING-STANDARDS.md', 'case-era standards\n');
  write(repo, 'src/app.txt', 'base content\n');
  write(repo, 'bin/tool.sh', '#!/bin/sh\n');
  gitOk(repo, 'add', '-A');
  gitOk(repo, 'update-index', '--chmod=+x', 'bin/tool.sh');
  write(repo, '.claude/settings.json', '{"hooks":"base"}\n');
  write(repo, '.claude/settings.local.json', '{}\n');
  write(repo, '.codex/config.toml', 'model = "x"\n');
  write(repo, '.mcp.json', '{}\n');
  const base = commitAll(repo, 'base');
  write(repo, 'src/app.txt', 'head content\n');
  write(repo, 'src/new.txt', 'added in head\n');
  gitOk(repo, 'add', '-A', '-f');
  extraHead(repo);
  gitOk(repo, 'commit', '-q', '-m', 'head');
  const head = gitOk(repo, 'rev-parse', 'HEAD');
  write(repo, 'src/fix.txt', 'post-head fix\n');
  const fix = commitAll(repo, 'post-head fix');
  write(repo, 'AGENTS.md', 'CONFIGURATION agents\n');
  write(repo, 'docs/CODING-STANDARDS.md', 'CONFIGURATION standards\n');
  const configuration = commitAll(repo, 'configuration');
  const card = join(scratch, 'card.md');
  writeFileSync(card, 'Card body without any marker.\n');
  return { repo, base, head, fix, configuration, card };
}

function sealOptions(scratch, fixture, overrides = {}) {
  const corpus = join(scratch, 'corpus');
  mkdirSync(corpus, { recursive: true });
  return {
    source: fixture.repo,
    base: fixture.base,
    head: fixture.head,
    configurationCommit: fixture.configuration,
    configurationPaths: CONFIG_PATHS,
    card: fixture.card,
    leakMarkers: [MARKER],
    corpus,
    position: 3,
    ...overrides,
  };
}

function refusalMessage(action) {
  try {
    action();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return assert.fail('expected a refusal');
}

function withScratch(body) {
  mkdirSync(scratchRoot, { recursive: true });
  const scratch = mkdtempSync(join(scratchRoot, 'review-bench-test-'));
  let sealed;
  try {
    body(scratch, (path) => { sealed = path; });
  } finally {
    rmSync(scratch, { recursive: true, force: true });
    if (sealed) rmSync(sealed, { recursive: true, force: true });
  }
}

test('new behaviour: a sealed case holds exactly the frozen base and head, the configuration overlaid, and nothing later', () => {
  withScratch((scratch, track) => {
    const fixture = buildFixture(scratch);
    const sealed = sealCase(sealOptions(scratch, fixture));
    track(sealed);

    const commits = gitOk(sealed, 'rev-list', '--all').split('\n');
    assert.equal(commits.length, 2);
    assert.equal(git(sealed, 'cat-file', '-e', fixture.fix).status === 0, false);
    assert.equal(git(sealed, 'cat-file', '-e', fixture.head).status === 0, false);
    assert.equal(gitOk(sealed, 'remote'), '');

    const sealedBase = gitOk(sealed, 'rev-parse', 'refs/remotes/origin/main');
    const sealedHead = gitOk(sealed, 'rev-parse', 'HEAD');
    assert.equal(commits.includes(sealedBase), true);
    assert.equal(commits.includes(sealedHead), true);
    assert.notEqual(sealedBase, sealedHead);
    assert.equal(gitOk(sealed, 'rev-parse', `${sealedHead}^`), sealedBase);
    assert.equal(gitOk(sealed, 'rev-parse', '--abbrev-ref', 'HEAD'), 'job/3');

    // The configuration bytes replace the case's own at each configuration path, in both trees.
    for (const commit of [sealedBase, sealedHead]) {
      assert.equal(gitOk(sealed, 'show', `${commit}:AGENTS.md`), 'CONFIGURATION agents');
      assert.equal(gitOk(sealed, 'show', `${commit}:docs/CODING-STANDARDS.md`), 'CONFIGURATION standards');
    }
    // Elsewhere the head holds the case's own content, and the base its own.
    assert.equal(gitOk(sealed, 'show', `${sealedHead}:src/app.txt`), 'head content');
    assert.equal(gitOk(sealed, 'show', `${sealedHead}:src/new.txt`), 'added in head');
    assert.equal(gitOk(sealed, 'show', `${sealedBase}:src/app.txt`), 'base content');
    assert.equal(git(sealed, 'cat-file', '-e', `${sealedBase}:src/new.txt`).status === 0, false);
    assert.equal(git(sealed, 'cat-file', '-e', `${sealedHead}:src/fix.txt`).status === 0, false);
    // Modes are kept.
    assert.match(gitOk(sealed, 'ls-tree', sealedHead, 'bin/tool.sh'), /^100755 blob /);

    // Hooks and tool settings are not part of what is measured.
    for (const commit of [sealedBase, sealedHead]) {
      const listing = gitOk(sealed, 'ls-tree', '-r', '--name-only', commit).split('\n');
      for (const removed of ['.claude/settings.json', '.claude/settings.local.json', '.codex/config.toml', '.mcp.json']) {
        assert.equal(listing.includes(removed), false, `${removed} must be absent from ${commit}`);
      }
    }
    assert.equal(existsSync(join(sealed, '.claude', 'settings.json')), false);
  });
});

test('new behaviour: sealing refuses a card that holds a leak marker, naming the marker', () => {
  withScratch((scratch) => {
    const fixture = buildFixture(scratch);
    writeFileSync(fixture.card, `Card body with ${MARKER} inside.\n`);
    const message = refusalMessage(() => sealCase(sealOptions(scratch, fixture)));
    assert.match(message, /leak marker/i);
    assert.match(message, new RegExp(MARKER));
  });
});

test('new behaviour: sealing refuses a case whose base-to-head diff touches a configuration path', () => {
  withScratch((scratch) => {
    const fixture = buildFixture(scratch, (repo) => {
      write(repo, 'AGENTS.md', 'head-era agents\n');
      gitOk(repo, 'add', 'AGENTS.md');
    });
    const message = refusalMessage(() => sealCase(sealOptions(scratch, fixture)));
    assert.match(message, /configuration path/i);
    assert.match(message, /AGENTS\.md/);
  });
});

test('new behaviour: sealing refuses a gitlink in the case tree', () => {
  withScratch((scratch) => {
    const fixture = buildFixture(scratch, (repo) => {
      gitOk(repo, 'update-index', '--add', '--cacheinfo', '160000,1111111111111111111111111111111111111111,vendor/sub');
    });
    const message = refusalMessage(() => sealCase(sealOptions(scratch, fixture)));
    assert.match(message, /gitlink/i);
    assert.match(message, /vendor\/sub/);
  });
});

function manifest(overrides = {}) {
  const commit = 'a'.repeat(40);
  return {
    schema: 1,
    configurationPaths: ['AGENTS.md', 'docs/CODING-STANDARDS.md'],
    configurations: [{ id: 'post', commit }],
    cases: [
      {
        id: 'case-1',
        kind: 'defect',
        split: 'tuning',
        source: 'source-repo',
        base: 'b'.repeat(40),
        head: 'c'.repeat(40),
        card: 'cards/case-1.md',
        leakMarkers: ['marker-one'],
        defects: [{ id: 'd1', file: 'src/app.txt', summary: 'a defect' }],
      },
    ],
    target: {
      tuningPairRecall: 0.8,
      holdoutPairRecall: 0.5,
      maxFalsePositivesPerPair: 2,
      maxFalsePositivesPerControl: 1,
    },
    ...overrides,
  };
}

test('new behaviour: a well-formed manifest parses to its configurations and cases', () => {
  const parsed = parseManifest(JSON.stringify(manifest()));
  assert.equal(parsed.schema, 1);
  assert.equal(parsed.cases[0].id, 'case-1');
  assert.equal(parsed.configurations[0].id, 'post');
});

test('new behaviour: parseManifest refuses a parent-relative configuration path, naming the field', () => {
  const text = JSON.stringify(manifest({ configurationPaths: ['AGENTS.md', '../x'] }));
  const message = refusalMessage(() => parseManifest(text));
  assert.match(message, /configurationPaths/);
  assert.match(message, /\.\.\/x/);
});

test('new behaviour: parseManifest refuses an unknown key, naming it', () => {
  const text = JSON.stringify(manifest({ surprise: true }));
  const message = refusalMessage(() => parseManifest(text));
  assert.match(message, /surprise/);
  assert.match(message, /unknown/i);
});

test('new behaviour: parseManifest refuses a duplicate case id, naming the field and the id', () => {
  const one = manifest().cases[0];
  const text = JSON.stringify(manifest({ cases: [one, { ...one }] }));
  const message = refusalMessage(() => parseManifest(text));
  assert.match(message, /cases/);
  assert.match(message, /duplicate/i);
  assert.match(message, /case-1/);
});
