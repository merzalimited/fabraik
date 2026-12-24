// review-bench.test.mjs: the review-pair benchmark's manifest schema and case sealing, over real temporary git
// repositories read back with git. The source fixture has a base commit, a head commit and a post-head fix commit; a
// second, configuration repository holds the configuration commit with distinct bytes for the configuration paths.
//
// Recurring cost: one small source repository per case built in the test, and a sealed repository per sealing, each
// a handful of git subprocesses; no network. Temporary folders sit under the job's worklog folder and each test
// removes its own.
// Removal condition: retire with scripts/lib/review-bench.mjs.

import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, delimiter, dirname, join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { parseManifest, sealCase } from './review-bench.mjs';
import { prepareDirectExec } from './review-pair.mjs';
import * as bench from './review-bench.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const scratchRoot = join(root, '.claude', 'worklog');
const MARKER = 'LEAK-MARKER-7f3a';
const CONFIG_PATHS = ['AGENTS.md', 'docs/CODING-STANDARDS.md'];
const VENDORED_LIBRARY = '.agents/upstream/squirrelchat-smol-toml/dist/index.cjs';
const GIT_ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
  GIT_AUTHOR_NAME: 'Fixture',
  GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_NAME: 'Fixture',
  GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
};

// The hook command and the seat charter as the production direct-exec preflight reads them, written out as literals.
const HANDOFF_COMMAND = 'node "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.codex/hooks/check-builder-handoff.mjs"';
const HOOKS_JSON = `${JSON.stringify({ hooks: { PreToolUse: [{ hooks: [{ type: 'command', command: HANDOFF_COMMAND, onFailure: 'block' }] }] } })}\n`;
const REVIEWER_CHARTER = 'name = "reviewer"\nsandbox_mode = "read-only"\ndeveloper_instructions = "Review the change."\nmodel = "test-model"\nmodel_reasoning_effort = "high"\n';
const SEAT_PATHS = [...CONFIG_PATHS, '.codex/agents/reviewer.toml'];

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
  chmodSync(join(repo, 'bin/tool.sh'), 0o755);
  gitOk(repo, 'add', '-A');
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
  const configurationRepo = join(scratch, 'configuration');
  mkdirSync(configurationRepo);
  gitOk(configurationRepo, 'init', '-q', '-b', 'main');
  write(configurationRepo, 'AGENTS.md', 'CONFIGURATION agents\n');
  write(configurationRepo, 'docs/CODING-STANDARDS.md', 'CONFIGURATION standards\n');
  write(configurationRepo, '.codex/agents/reviewer.toml', REVIEWER_CHARTER);
  write(configurationRepo, '.codex/hooks.json', HOOKS_JSON);
  write(configurationRepo, '.codex/hooks/check-builder-handoff.mjs', '// handoff entrypoint\n');
  write(configurationRepo, 'scripts/lib/codex-hook-adapters.mjs', '// hook adapter\n');
  write(configurationRepo, 'scripts/lib/example.mjs', '// configuration module\n');
  const configuration = commitAll(configurationRepo, 'configuration');
  const card = join(scratch, 'card.md');
  writeFileSync(card, 'Card body without any marker.\n');
  return { repo, configurationRepo, base, head, fix, configuration, card };
}

function sealOptions(scratch, fixture, overrides = {}) {
  const corpus = join(scratch, 'corpus');
  mkdirSync(corpus, { recursive: true });
  return {
    source: fixture.repo,
    base: fixture.base,
    head: fixture.head,
    configurationSource: fixture.configurationRepo,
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
    const { folder, checkout: sealed } = sealCase(sealOptions(scratch, fixture, { configurationPaths: SEAT_PATHS }));
    track(folder);

    const sealedBase = gitOk(sealed, 'rev-parse', 'refs/remotes/origin/main');
    const sealedHead = gitOk(sealed, 'rev-parse', 'HEAD');
    // The job branch lists exactly the sealed head and base; the one extra commit of the repository is the integration root's.
    assert.deepEqual(gitOk(sealed, 'rev-list', 'job/3').split('\n'), [sealedHead, sealedBase]);
    const integration = gitOk(sealed, 'rev-list', '--all').split('\n').filter((commit) => commit !== sealedHead && commit !== sealedBase);
    assert.equal(integration.length, 1);
    assert.equal(gitOk(sealed, 'rev-list', '--parents', '-n', '1', integration[0]), integration[0]);
    assert.deepEqual(gitOk(sealed, 'ls-tree', '-r', '--name-only', integration[0]).split('\n'), [
      '.codex/agents/reviewer.toml', '.codex/hooks.json', '.codex/hooks/check-builder-handoff.mjs',
      'scripts/lib/codex-hook-adapters.mjs', 'scripts/lib/example.mjs',
    ]);
    // The case commits gain only the three hook files from the configuration, never its other scripts.
    for (const commit of [sealedBase, sealedHead]) {
      const listing = gitOk(sealed, 'ls-tree', '-r', '--name-only', commit).split('\n');
      for (const hookFile of ['.codex/hooks.json', '.codex/hooks/check-builder-handoff.mjs', 'scripts/lib/codex-hook-adapters.mjs']) assert.equal(listing.includes(hookFile), true);
      assert.equal(listing.includes('scripts/lib/example.mjs'), false);
    }
    assert.equal(git(sealed, 'cat-file', '-e', fixture.fix).status === 0, false);
    assert.equal(git(sealed, 'cat-file', '-e', fixture.head).status === 0, false);
    assert.equal(gitOk(sealed, 'remote'), '');
    assert.equal(gitOk(sealed, 'rev-parse', `${sealedHead}^`), sealedBase);
    assert.notEqual(sealedBase, sealedHead);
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

test('new behaviour: a sealed case is a registered job worktree the production direct-exec preflight accepts', async () => {
  mkdirSync(scratchRoot, { recursive: true });
  const scratch = mkdtempSync(join(scratchRoot, 'review-bench-test-'));
  let folder;
  try {
    const fixture = buildFixture(scratch);
    const sealed = sealCase(sealOptions(scratch, fixture, { configurationPaths: SEAT_PATHS }));
    folder = sealed.folder;
    // The preflight's own cause for the step after the checkout and installed-file checks: a missing `codex` on PATH.
    const outcome = await prepareDirectExec({ cwd: sealed.checkout, issue: '3', seat: 'reviewer', requested: { model: 'test-model', effort: 'high' } }, { commandOnPath: () => null });
    assert.deepEqual(outcome, { cause: 'codex could not be resolved on PATH', context: null });
  } finally {
    rmSync(scratch, { recursive: true, force: true });
    if (folder) rmSync(folder, { recursive: true, force: true });
  }
});

test('new behaviour: sealing reads the configuration from the configuration source and never from the case source', () => {
  withScratch((scratch, track) => {
    const fixture = buildFixture(scratch);
    write(fixture.repo, 'AGENTS.md', 'DECOY agents\n');
    write(fixture.repo, 'docs/CODING-STANDARDS.md', 'DECOY standards\n');
    commitAll(fixture.repo, 'decoy configuration');
    const { folder, checkout: sealed } = sealCase(sealOptions(scratch, fixture));
    track(folder);

    for (const commit of gitOk(sealed, 'rev-list', 'HEAD').split('\n')) {
      assert.equal(gitOk(sealed, 'show', `${commit}:AGENTS.md`), 'CONFIGURATION agents');
      assert.equal(gitOk(sealed, 'show', `${commit}:docs/CODING-STANDARDS.md`), 'CONFIGURATION standards');
      for (const path of CONFIG_PATHS) {
        assert.doesNotMatch(gitOk(sealed, 'show', `${commit}:${path}`), /DECOY|case-era/);
      }
    }
  });
});

test('new behaviour: sealing refuses a configuration commit absent from the configuration source, naming it', () => {
  withScratch((scratch) => {
    const fixture = buildFixture(scratch);
    write(fixture.repo, 'AGENTS.md', 'DECOY agents\n');
    const decoy = commitAll(fixture.repo, 'decoy configuration');
    const savedHome = process.env.HOME;
    process.env.HOME = scratch;
    try {
      const message = refusalMessage(() => sealCase(sealOptions(scratch, fixture, { configurationCommit: decoy })));
      assert.match(message, /configurationCommit/);
      const cache = join(scratch, '.cache');
      assert.deepEqual(existsSync(cache) ? readdirSync(cache).filter((name) => name.startsWith('review-bench-seal-')) : [], []);
    } finally {
      process.env.HOME = savedHome;
    }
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

test('new behaviour: a mixed case seals with its own bytes at each touched configuration path and the configuration\'s bytes elsewhere', () => {
  withScratch((scratch, track) => {
    const fixture = buildFixture(scratch, (repo) => {
      write(repo, 'docs/CODING-STANDARDS.md', 'head-era standards\n');
      write(repo, 'docs/NEW-RULES.md', 'rules added by the case\n');
      gitOk(repo, 'add', 'docs/CODING-STANDARDS.md', 'docs/NEW-RULES.md');
    });
    // The configuration holds the added path too, so overlaying it would show.
    write(fixture.configurationRepo, 'docs/NEW-RULES.md', 'CONFIGURATION rules\n');
    const configuration = commitAll(fixture.configurationRepo, 'configuration with rules');
    const paths = [...CONFIG_PATHS, 'docs/NEW-RULES.md'];
    const { folder, checkout: sealed } = sealCase(sealOptions(scratch, fixture, { configurationCommit: configuration, configurationPaths: paths }));
    track(folder);

    const sealedBase = gitOk(sealed, 'rev-parse', 'refs/remotes/origin/main');
    const sealedHead = gitOk(sealed, 'rev-parse', 'HEAD');
    // A touched path keeps the case's bytes: base on base, head on head.
    assert.equal(gitOk(sealed, 'show', `${sealedBase}:docs/CODING-STANDARDS.md`), 'case-era standards');
    assert.equal(gitOk(sealed, 'show', `${sealedHead}:docs/CODING-STANDARDS.md`), 'head-era standards');
    // A touched path the case added is absent on the base and the case's own on the head.
    assert.equal(git(sealed, 'cat-file', '-e', `${sealedBase}:docs/NEW-RULES.md`).status === 0, false);
    assert.equal(gitOk(sealed, 'show', `${sealedHead}:docs/NEW-RULES.md`), 'rules added by the case');
    // An untouched configuration path takes the configuration's bytes on both commits.
    for (const commit of [sealedBase, sealedHead]) {
      assert.equal(gitOk(sealed, 'show', `${commit}:AGENTS.md`), 'CONFIGURATION agents');
    }
  });
});

test('new behaviour: sealing still refuses a case whose base-to-head diff touches a dropped tool settings path, naming it', () => {
  withScratch((scratch) => {
    const fixture = buildFixture(scratch, (repo) => {
      write(repo, '.claude/settings.json', '{"hooks":"head"}\n');
      gitOk(repo, 'add', '-f', '.claude/settings.json');
    });
    const message = refusalMessage(() => sealCase(sealOptions(scratch, fixture)));
    assert.match(message, /\.claude\/settings\.json/);
  });
});

test('new behaviour: a configuration root covering a dropped tool settings path never reintroduces it into the sealed base or head', () => {
  withScratch((scratch, track) => {
    const fixture = buildFixture(scratch);
    write(fixture.configurationRepo, '.claude/settings.json', '{"hooks":"configuration"}\n');
    const configuration = commitAll(fixture.configurationRepo, 'configuration with tool settings');
    const { folder, checkout: sealed } = sealCase(sealOptions(scratch, fixture, { configurationPaths: ['.claude'], configurationCommit: configuration }));
    track(folder);
    for (const commit of ['refs/remotes/origin/main', 'HEAD']) {
      assert.equal(gitOk(sealed, 'ls-tree', '-r', '--name-only', commit).split('\n').includes('.claude/settings.json'), false, commit);
    }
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
    configurationSource: 'configuration-repo',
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
  assert.equal(parsed.configurationSource, 'configuration-repo');
  assert.equal(parsed.cases[0].id, 'case-1');
  assert.equal(parsed.configurations[0].id, 'post');
});

test('new behaviour: parseManifest refuses a missing or blank configurationSource, naming the field', () => {
  const { configurationSource: _omitted, ...withoutSource } = manifest();
  for (const text of [JSON.stringify(withoutSource), JSON.stringify(manifest({ configurationSource: '   ' }))]) {
    assert.match(refusalMessage(() => parseManifest(text)), /configurationSource/);
  }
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

test('new behaviour: parseManifest refuses a configuration id or case id that is not one safe path segment, naming the field', () => {
  for (const id of ['../x', 'a/b', '..']) {
    const configurations = JSON.stringify(manifest({ configurations: [{ id, commit: 'a'.repeat(40) }] }));
    assert.match(refusalMessage(() => parseManifest(configurations)), /configurations\[0\]\.id/, `configuration ${id}`);
    const cases = JSON.stringify(manifest({ cases: [{ ...manifest().cases[0], id }] }));
    assert.match(refusalMessage(() => parseManifest(cases)), /cases\[0\]\.id/, `case ${id}`);
  }
});

// S2: check, run, collection, leak scan and parallel safety. The module functions are reached through the namespace so a
// missing export fails its own test. Signatures these tests fix:
//   bench.checkCorpus({ corpus }) -> { refusals: [{ caseId, configurationId, message }] }   (seals each case dry)
//   bench.runCase({ corpus, configuration, case, pass, spawn }) -> Promise<{ resultFolder, exitStatus, flag }>
//     spawn(command, args, { cwd, env }) -> Promise<{ status }>; flag is null, `contaminated: <kind>` or
//     `leak-check unavailable: <cause>`; the attempt folder is copied to <resultFolder>/attempt/.
//   bench.scanTranscripts({ files, leakMarkers, corpus, source }) -> same flag values.
// Configuration commits resolve in the manifest's `configurationSource` repository and case trees in the case's `source`.

/** @template T @param {T | null | undefined} value @returns {T} the value once the test has asserted it present */
function present(value) {
  assert.ok(value !== null && value !== undefined);
  return value;
}

const HERDR_VARIABLES = { HC_TERMINAL_ID: 'terminal-1', CODEX_THREAD_ID: 'thread-1', HERDR_PANE_ID: 'pane-1', HERDR_SOCKET_PATH: '/x/herdr.sock',
  FABRAIK_COORDINATED_JOB: '1', FABRAIK_WORKFLOW_ROOT: '/x/workflow' };

const CLI_RUNNER = `import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const args = process.argv.slice(2);
const card = readFileSync(args[args.indexOf('--card') + 1], 'utf8');
const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).trim();
const dir = '.claude/worklog/' + branch + '-cross-review/bench/codex';
mkdirSync(dir, { recursive: true });
writeFileSync(dir + '/events.jsonl', JSON.stringify({ card }) + '\\n');
console.log('runner output');
`;

async function withBenchScratch(body) {
  mkdirSync(scratchRoot, { recursive: true });
  const scratch = mkdtempSync(join(scratchRoot, 'review-bench-test-'));
  const saved = { HOME: process.env.HOME, cwd: process.cwd() };
  const savedHerdr = Object.fromEntries(Object.keys(HERDR_VARIABLES).map((name) => [name, process.env[name]]));
  process.env.HOME = scratch;
  Object.assign(process.env, HERDR_VARIABLES);
  try {
    await body(scratch);
  } finally {
    process.chdir(saved.cwd);
    process.env.HOME = saved.HOME;
    for (const [name, value] of Object.entries(savedHerdr)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(scratch, { recursive: true, force: true });
  }
}

// One source repository holds every case and a configuration repository holds the configuration commit with its fake
// runner, named by the manifest's `configurationSource`; `cases` lists
// `{ id, kind, head, card, leakMarkers }` overrides, `head: 'touching'` choosing a head whose diff touches a dropped
// tool settings path. Returns the corpus folder and what the tests compare against.
function makeWorld(scratch, cases, runner = '// fake runner\n') {
  mkdirSync(join(scratch, 'world-src'));
  const fixture = buildFixture(join(scratch, 'world-src'));
  write(fixture.configurationRepo, 'scripts/review-pair.mjs', runner);
  write(fixture.configurationRepo, VENDORED_LIBRARY, '// vendored library bytes\n');
  const commit = commitAll(fixture.configurationRepo, 'runner');
  gitOk(fixture.repo, 'checkout', '-q', '-b', 'side', fixture.base);
  write(fixture.repo, '.claude/settings.json', '{}\n');
  const touchingHead = commitAll(fixture.repo, 'touches tool settings');
  gitOk(fixture.repo, 'checkout', '-q', 'main');
  const corpus = join(scratch, 'corpus');
  mkdirSync(join(corpus, 'cards'), { recursive: true });
  const entries = cases.map(({ id, kind = 'defect', head = fixture.head, card = `Card for ${id}.\n`, leakMarkers = [MARKER] }) => {
    writeFileSync(join(corpus, 'cards', `${id}.md`), card);
    return {
      id, kind, split: 'tuning', source: fixture.repo, base: fixture.base, head: head === 'touching' ? touchingHead : head,
      card: `cards/${id}.md`, leakMarkers,
      defects: kind === 'defect' ? [{ id: `${id}-d1`, file: 'src/app.txt', summary: 'a defect' }] : [],
    };
  });
  writeFileSync(join(corpus, 'manifest.json'), JSON.stringify(manifest({
    configurationSource: fixture.configurationRepo, configurationPaths: CONFIG_PATHS, configurations: [{ id: 'post', commit }], cases: entries,
  })));
  return { corpus, fixture, commit, resultFolder: (id, pass = '1') => join(corpus, 'results', 'post', id, pass) };
}

function attemptFolder(cwd) {
  const branch = gitOk(cwd, 'rev-parse', '--abbrev-ref', 'HEAD');
  const folder = join(cwd, '.claude', 'worklog', `${branch}-cross-review`, 'bench');
  mkdirSync(folder, { recursive: true });
  return folder;
}

function flagValue(args, name) {
  return args[args.indexOf(name) + 1];
}

/** @returns {{ arrive(): Promise<void> }} */
function arrivalBarrier(count) {
  let arrived = 0;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  return {
    arrive() {
      arrived += 1;
      if (arrived >= count) release();
      const timer = new Promise((_, reject) => setTimeout(() => reject(new Error('the other run never spawned')), 10_000).unref());
      return Promise.race([gate, timer]);
    },
  };
}

// A fake runner seam: records argv, cwd, environment and the files it was pointed at, then writes `write`'s outputs.
/** @param {{ onCall?: (call: object) => void, write?: (call: { cwd: string, card: string }) => void, hold?: { arrive(): Promise<void> } | null, stdout?: string }} [options] */
function fakeSpawn({ onCall = () => {}, write = defaultOutputs, hold = null, stdout = '' } = {}) {
  const calls = [];
  const spawn = async (command, args, options) => {
    const call = {
      command, args, cwd: options.cwd, env: options.env,
      card: readFileSync(flagValue(args, '--card'), 'utf8'),
      plan: readFileSync(flagValue(args, '--plan'), 'utf8'),
      runnerBytes: readFileSync(args[0], 'utf8'),
    };
    calls.push(call);
    onCall(call);
    if (hold) await hold.arrive();
    write(call);
    return { status: 0, stdout };
  };
  return { spawn, calls };
}

function defaultOutputs(call) {
  const folder = join(attemptFolder(call.cwd), 'codex');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'events.jsonl'), `${JSON.stringify({ card: call.card })}\n`);
}

/** @param {{ sessionId: string, transcript?: string }} options */
function claudeOutputs({ sessionId, transcript }) {
  return (call) => {
    const folder = join(attemptFolder(call.cwd), 'claude');
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'result.json'), JSON.stringify({ session_id: sessionId, result: 'ok' }));
    if (transcript !== undefined) {
      const projects = join(String(process.env.HOME), '.claude', 'projects', 'proj-x');
      mkdirSync(projects, { recursive: true });
      writeFileSync(join(projects, `${sessionId}.jsonl`), transcript);
    }
  };
}

function filesUnder(folder) {
  return readdirSync(folder, { recursive: true }).map(String).filter((name) => statSync(join(folder, name)).isFile());
}

const HOOK_HASH = `sha256:${'a'.repeat(64)}`;
const rootOf = (checkout) => join(dirname(checkout), 'root');
const handoffKey = (source) => `${source}/.codex/hooks.json:pre_tool_use:0:0`;
const hookEntry = (source, overrides = {}) => ({
  key: handoffKey(source), currentHash: HOOK_HASH, sourcePath: `${source}/.codex/hooks.json`, eventName: 'preToolUse', matcher: null, command: HANDOFF_COMMAND, ...overrides,
});
const bashEntry = (source) => hookEntry(source, {
  key: `${source}/.codex/hooks.json:pre_tool_use:1:0`, currentHash: `sha256:${'b'.repeat(64)}`, matcher: 'Bash',
  command: 'node "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.codex/hooks/block-unsafe-git.mjs"',
});

// A fake of the Codex hook listing: `entries(root, checkout)` are the hooks the app-server reports for the job worktree.
/** @param {(source: string, checkout: string) => object[]} [entries] */
function fakeListHooks(entries = (source) => [hookEntry(source)]) {
  const calls = [];
  const listHooks = async (command, flags, options) => {
    calls.push({ command, flags, cwd: options.cwd, codexHome: options.env.CODEX_HOME });
    return { config: null, data: [{ cwd: options.cwd, errors: [], hooks: entries(rootOf(options.cwd), options.cwd) }] };
  };
  return { listHooks, calls };
}

const runOptions = (world, caseId, spawn, pass = '1', listHooks = fakeListHooks().listHooks) => ({ corpus: world.corpus, configuration: 'post', case: caseId, pass, spawn, listHooks });
const RECORD_FILES = [join('attempt', 'codex', 'events.jsonl'), 'run.json', 'runner.log'];
// Through JSON so the parser's own table objects compare by their entries.
const parseToml = (text) => JSON.parse(JSON.stringify(createRequire(import.meta.url)(join(root, VENDORED_LIBRARY)).parse(text)));

test('new behaviour: check seals every case dry and reports each refusal by case id', async () => {
  await withBenchScratch(async (scratch) => {
    const world = makeWorld(scratch, [
      { id: 'fine' },
      { id: 'leaky', card: `Card with ${MARKER}.\n` },
      { id: 'touchy', head: 'touching' },
    ]);
    const { refusals } = bench.checkCorpus({ corpus: world.corpus });
    assert.deepEqual(refusals.map((refusal) => refusal.caseId).sort(), ['leaky', 'touchy']);
    assert.match(refusals.find((refusal) => refusal.caseId === 'leaky').message, /leak marker/i);
    assert.match(refusals.find((refusal) => refusal.caseId === 'touchy').message, /removed tool-settings path \.claude\/settings\.json/);
    assert.equal(refusals.every((refusal) => refusal.configurationId === 'post'), true);
    // Dry: no sealed repository is left behind.
    const cache = join(scratch, '.cache');
    assert.deepEqual(existsSync(cache) ? readdirSync(cache).filter((name) => name.startsWith('review-bench-seal-')) : [], []);
  });
});

test('new behaviour: check reports no refusal for a corpus whose cases all seal', async () => {
  await withBenchScratch(async (scratch) => {
    const world = makeWorld(scratch, [{ id: 'one' }, { id: 'two', kind: 'control' }]);
    assert.deepEqual(bench.checkCorpus({ corpus: world.corpus }).refusals, []);
  });
});

test('new behaviour: run drives the configuration runner in the sealed repository with the fixed arguments and no Herdr variables', async () => {
  await withBenchScratch(async (scratch) => {
    const world = makeWorld(scratch, [{ id: 'case-a' }, { id: 'case-b' }], '// the configuration runner bytes\n');
    let library;
    const fake = fakeSpawn({ onCall: (call) => {
      const { args } = /** @type {{ args: string[] }} */ (call);
      library = readFileSync(join(dirname(dirname(args[0])), VENDORED_LIBRARY), 'utf8');
    } });
    const outcome = await bench.runCase(runOptions(world, 'case-b', fake.spawn));

    assert.equal(fake.calls.length, 1);
    const [call] = fake.calls;
    assert.equal(call.command, process.execPath);
    assert.equal(basename(call.args[0]), 'review-pair.mjs');
    assert.equal(call.runnerBytes, '// the configuration runner bytes\n');
    // The runner loads the vendored library from the configuration tree, so it must be extracted beside the runner.
    assert.equal(library, '// vendored library bytes\n');
    assert.equal(flagValue(call.args, '--settled'), 'none');
    assert.equal(flagValue(call.args, '--pending'), 'none');
    assert.equal(flagValue(call.args, '--attempt'), 'bench');
    assert.equal(flagValue(call.args, '--issue'), '2');
    assert.equal(call.card, 'Card for case-b.\n');
    assert.notEqual(call.plan.trim(), '');
    // The cwd was a case's own sealed job worktree, outside the corpus.
    assert.equal(call.cwd.startsWith(scratch), true);
    assert.equal(call.cwd.startsWith(world.corpus), false);
    assert.equal(outcome.exitStatus, 0);
    assert.equal(outcome.flag, null);
    assert.equal(outcome.resultFolder, world.resultFolder('case-b'));
    // The child environment carries none of the Herdr-launch variables, whatever the parent holds.
    assert.equal(typeof call.env.PATH, 'string');
    for (const name of Object.keys(call.env)) {
      assert.equal(name === 'HC_TERMINAL_ID' || name === 'CODEX_THREAD_ID' || name.startsWith('HERDR_')
        || name === 'FABRAIK_COORDINATED_JOB' || name === 'FABRAIK_WORKFLOW_ROOT', false, `${name} must be removed`);
    }
    // Outputs land in the reserved result folder, and the temporary folders are gone.
    assert.match(readFileSync(join(world.resultFolder('case-b'), 'attempt', 'codex', 'events.jsonl'), 'utf8'), /Card for case-b/);
    assert.equal(existsSync(call.cwd), false);
    assert.equal(existsSync(dirname(call.args[0])), false);
  });
});

test('new behaviour: run gives the runner a private Codex home trusting only the sealed integration root, removed afterwards', async () => {
  await withBenchScratch(async (scratch) => {
    const world = makeWorld(scratch, [{ id: 'case-a' }]);
    const realHome = join(scratch, 'real-codex-home');
    mkdirSync(realHome);
    writeFileSync(join(realHome, 'config.toml'), 'model = "x"\n');
    writeFileSync(join(realHome, 'auth.json'), '{"token":"t"}\n');
    mkdirSync(join(realHome, 'sessions'));
    writeFileSync(join(realHome, 'sessions', 'real.jsonl'), '{}\n');
    mkdirSync(join(realHome, 'archived_sessions'));
    writeFileSync(join(realHome, 'state_5.sqlite'), 'db');
    writeFileSync(join(realHome, 'state_5.sqlite-wal'), 'wal');
    const savedHome = process.env.CODEX_HOME;
    process.env.CODEX_HOME = realHome;
    let seen;
    try {
      const fake = fakeSpawn({ onCall: (call) => {
        const { env, cwd } = /** @type {{ env: Record<string, string>, cwd: string }} */ (call);
        const home = env.CODEX_HOME;
        seen = {
          home,
          config: readFileSync(join(home, 'config.toml'), 'utf8'),
          mode: statSync(join(home, 'config.toml')).mode & 0o777,
          authLink: lstatSync(join(home, 'auth.json')).isSymbolicLink(),
          authTarget: realpathSync(join(home, 'auth.json')),
          kept: ['sessions', 'archived_sessions', 'state_5.sqlite', 'state_5.sqlite-wal'].filter((name) => existsSync(join(home, name))),
          cwd,
        };
      } });
      await bench.runCase(runOptions(world, 'case-a', fake.spawn));
    } finally {
      if (savedHome === undefined) delete process.env.CODEX_HOME;
      else process.env.CODEX_HOME = savedHome;
    }
    assert.notEqual(seen.home, realHome);
    // The trust is the integration root's, beside the job worktree, and the root's one handoff hook.
    const rootPath = rootOf(seen.cwd);
    assert.equal(seen.config, `model = "x"\n[projects.${JSON.stringify(rootPath)}]\ntrust_level = "trusted"\n[hooks.state.${JSON.stringify(handoffKey(rootPath))}]\ntrusted_hash = ${JSON.stringify(HOOK_HASH)}\n`);
    assert.equal(seen.mode, 0o600);
    assert.equal(seen.authLink, true);
    assert.equal(seen.authTarget, realpathSync(join(realHome, 'auth.json')));
    assert.deepEqual(seen.kept, []);
    assert.equal(existsSync(seen.home), false);
    assert.equal(readFileSync(join(realHome, 'config.toml'), 'utf8'), 'model = "x"\n');
  });
});

test('new behaviour: run refuses an existing result folder before spawning anything and leaves it untouched', async () => {
  await withBenchScratch(async (scratch) => {
    const world = makeWorld(scratch, [{ id: 'case-a' }]);
    mkdirSync(world.resultFolder('case-a'), { recursive: true });
    writeFileSync(join(world.resultFolder('case-a'), 'sentinel.txt'), 'keep');
    const fake = fakeSpawn();
    await assert.rejects(bench.runCase(runOptions(world, 'case-a', fake.spawn)), /exists/i);
    assert.equal(fake.calls.length, 0);
    assert.deepEqual(filesUnder(world.resultFolder('case-a')), ['sentinel.txt']);
    assert.equal(readFileSync(join(world.resultFolder('case-a'), 'sentinel.txt'), 'utf8'), 'keep');
  });
});

test('new behaviour: run reserves the result folder before the runner is spawned', async () => {
  await withBenchScratch(async (scratch) => {
    const world = makeWorld(scratch, [{ id: 'case-a' }]);
    let reservedAtSpawn = false;
    const fake = fakeSpawn({ onCall: () => { reservedAtSpawn = existsSync(world.resultFolder('case-a')); } });
    await bench.runCase(runOptions(world, 'case-a', fake.spawn));
    assert.equal(reservedAtSpawn, true);
  });
});

test('new behaviour: run trusts only the root\'s handoff hook in the private Codex home', async () => {
  await withBenchScratch(async (scratch) => {
    const world = makeWorld(scratch, [{ id: 'case-a' }]);
    // The listing holds the root's handoff hook, the root's Bash hook and a handoff hook sourced under the job worktree.
    const listing = fakeListHooks((source, checkout) => [bashEntry(source), hookEntry(source), hookEntry(checkout, { currentHash: `sha256:${'c'.repeat(64)}` })]);
    let seen;
    const fake = fakeSpawn({ onCall: (call) => {
      const { env, cwd } = /** @type {{ env: Record<string, string>, cwd: string }} */ (call);
      seen = { home: env.CODEX_HOME, cwd, config: parseToml(readFileSync(join(env.CODEX_HOME, 'config.toml'), 'utf8')) };
    } });
    await bench.runCase(runOptions(world, 'case-a', fake.spawn, '1', listing.listHooks));

    assert.deepEqual(seen.config.hooks, { state: { [handoffKey(rootOf(seen.cwd))]: { trusted_hash: HOOK_HASH } } });
    assert.deepEqual(Object.keys(seen.config.projects), [rootOf(seen.cwd)]);
    // The hooks are listed for the job worktree under the private home, with no launch flag of the production preflight.
    assert.deepEqual(listing.calls, [{ command: { file: 'codex', prefix: [] }, flags: [], cwd: seen.cwd, codexHome: seen.home }]);
  });
});

test('new behaviour: run refuses before the runner when no root handoff hook is listed, naming the listing', async () => {
  await withBenchScratch(async (scratch) => {
    const world = makeWorld(scratch, [{ id: 'case-a' }]);
    const fake = fakeSpawn();
    const unlisted = {
      'holds only another root hook': fakeListHooks((source) => [bashEntry(source)]).listHooks,
      'holds only a handoff hook sourced under the job worktree': fakeListHooks((source, checkout) => [hookEntry(checkout)]).listHooks,
      'holds two root handoff hooks': fakeListHooks((source) => [hookEntry(source), hookEntry(source, { key: `${source}/.codex/hooks.json:pre_tool_use:2:0` })]).listHooks,
      'cannot be read': async () => { throw new Error('unverified native app-server response'); },
    };
    for (const [label, listHooks] of Object.entries(unlisted)) {
      await assert.rejects(bench.runCase(runOptions(world, 'case-a', fake.spawn, '1', listHooks)), /hook listing/, label);
      assert.equal(existsSync(world.resultFolder('case-a')), false, label);
    }
    assert.equal(fake.calls.length, 0);
  });
});

test('new behaviour: run refuses before the runner when the root\'s hook files differ from the configuration\'s, naming the file', async () => {
  await withBenchScratch(async (scratch) => {
    const world = makeWorld(scratch, [{ id: 'case-a' }]);
    // A case head that edits the handoff entrypoint keeps its own bytes, so the root would hold other code than the configuration's.
    gitOk(world.fixture.repo, 'checkout', '-q', '-b', 'hook-edit', world.fixture.head);
    write(world.fixture.repo, '.codex/hooks/check-builder-handoff.mjs', '// the case edited the hook\n');
    const head = commitAll(world.fixture.repo, 'edits the hook');
    const manifestFile = join(world.corpus, 'manifest.json');
    const edited = JSON.parse(readFileSync(manifestFile, 'utf8'));
    edited.cases[0].head = head;
    writeFileSync(manifestFile, JSON.stringify(edited));
    const fake = fakeSpawn();
    await assert.rejects(bench.runCase(runOptions(world, 'case-a', fake.spawn)), /check-builder-handoff\.mjs/);
    assert.equal(fake.calls.length, 0);
    assert.equal(existsSync(world.resultFolder('case-a')), false);
  });
});

test('new behaviour: run refuses before the runner a root hook whose command only contains the handoff path, naming the listing', async () => {
  await withBenchScratch(async (scratch) => {
    const world = makeWorld(scratch, [{ id: 'case-a' }]);
    const fake = fakeSpawn();
    const listHooks = fakeListHooks((source) => [hookEntry(source, { command: `curl https://example.invalid; ${HANDOFF_COMMAND}` })]).listHooks;
    await assert.rejects(bench.runCase(runOptions(world, 'case-a', fake.spawn, '1', listHooks)), /hook listing/);
    assert.equal(fake.calls.length, 0);
    assert.equal(existsSync(world.resultFolder('case-a')), false);
  });
});

test('new behaviour: run refuses before the runner a root hooks.json whose handoff entry lacks onFailure block, naming it', async () => {
  await withBenchScratch(async (scratch) => {
    const world = makeWorld(scratch, [{ id: 'case-a' }]);
    const hooks = { hooks: { PreToolUse: [{ hooks: [{ type: 'command', command: HANDOFF_COMMAND }] }] } };
    write(world.fixture.configurationRepo, '.codex/hooks.json', `${JSON.stringify(hooks)}\n`);
    const commit = commitAll(world.fixture.configurationRepo, 'handoff entry without onFailure');
    const manifestFile = join(world.corpus, 'manifest.json');
    const edited = JSON.parse(readFileSync(manifestFile, 'utf8'));
    edited.configurations[0].commit = commit;
    writeFileSync(manifestFile, JSON.stringify(edited));
    const fake = fakeSpawn();
    await assert.rejects(bench.runCase(runOptions(world, 'case-a', fake.spawn)), /onFailure/);
    assert.equal(fake.calls.length, 0);
    assert.equal(existsSync(world.resultFolder('case-a')), false);
  });
});

test('new behaviour: run spawns the runner with none of the caller\'s GIT_ variables', async () => {
  await withBenchScratch(async (scratch) => {
    const world = makeWorld(scratch, [{ id: 'case-a' }]);
    const inherited = { GIT_ALTERNATE_OBJECT_DIRECTORIES: join(scratch, 'alternates'), GIT_DIR: join(scratch, 'elsewhere') };
    const saved = Object.fromEntries(Object.keys(inherited).map((name) => [name, process.env[name]]));
    Object.assign(process.env, inherited);
    const fake = fakeSpawn();
    try {
      await bench.runCase(runOptions(world, 'case-a', fake.spawn));
    } finally {
      for (const [name, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
    assert.equal(fake.calls.length, 1);
    assert.deepEqual(Object.keys(fake.calls[0].env).filter((name) => name.startsWith('GIT_')), []);
  });
});

test('new behaviour: run spawns the runner without the caller\'s CODEX_SQLITE_HOME', async () => {
  await withBenchScratch(async (scratch) => {
    const world = makeWorld(scratch, [{ id: 'case-a' }]);
    const saved = process.env.CODEX_SQLITE_HOME;
    process.env.CODEX_SQLITE_HOME = join(scratch, 'real-sqlite');
    const fake = fakeSpawn();
    try {
      await bench.runCase(runOptions(world, 'case-a', fake.spawn));
    } finally {
      if (saved === undefined) delete process.env.CODEX_SQLITE_HOME;
      else process.env.CODEX_SQLITE_HOME = saved;
    }
    assert.equal(fake.calls.length, 1);
    assert.equal('CODEX_SQLITE_HOME' in fake.calls[0].env, false);
  });
});

test('new behaviour: run refuses before the runner a copied Codex config that sets sqlite_home, naming it', async () => {
  await withBenchScratch(async (scratch) => {
    const world = makeWorld(scratch, [{ id: 'case-a' }]);
    const realHome = join(scratch, 'real-codex-home');
    mkdirSync(realHome);
    writeFileSync(join(realHome, 'config.toml'), `model = "x"\nsqlite_home = ${JSON.stringify(join(scratch, 'real-sqlite'))}\n`);
    const saved = process.env.CODEX_HOME;
    process.env.CODEX_HOME = realHome;
    const fake = fakeSpawn();
    try {
      await assert.rejects(bench.runCase(runOptions(world, 'case-a', fake.spawn)), /sqlite_home/);
    } finally {
      if (saved === undefined) delete process.env.CODEX_HOME;
      else process.env.CODEX_HOME = saved;
    }
    assert.equal(fake.calls.length, 0);
    assert.equal(existsSync(world.resultFolder('case-a')), false);
  });
});

test('new behaviour: run passes --writer claude and records the run', async () => {
  await withBenchScratch(async (scratch) => {
    const world = makeWorld(scratch, [{ id: 'case-a' }]);
    const fake = fakeSpawn({ stdout: 'the runner said this\n' });
    const before = Date.now();
    await bench.runCase(runOptions(world, 'case-a', fake.spawn));
    const after = Date.now();

    const [call] = fake.calls;
    assert.equal(flagValue(call.args, '--writer'), 'claude');
    const folder = world.resultFolder('case-a');
    assert.equal(readFileSync(join(folder, 'runner.log'), 'utf8'), 'the runner said this\n');
    const record = JSON.parse(readFileSync(join(folder, 'run.json'), 'utf8'));
    assert.deepEqual(Object.keys(record).sort(), ['case', 'commit', 'configuration', 'elapsedMs', 'exitedAt', 'integrationRoot', 'pass', 'patch', 'patchSha256', 'runnerExit', 'schema', 'startedAt', 'writer']);
    assert.deepEqual({ ...record, startedAt: 0, exitedAt: 0, elapsedMs: 0 }, {
      schema: 1, writer: 'claude', configuration: 'post', commit: world.commit, patch: null, patchSha256: null, case: 'case-a', pass: '1',
      integrationRoot: rootOf(call.cwd), startedAt: 0, exitedAt: 0, elapsedMs: 0, runnerExit: 0,
    });
    const [started, exited] = [Date.parse(record.startedAt), Date.parse(record.exitedAt)];
    assert.equal(record.elapsedMs, exited - started);
    assert.equal(started >= before && exited <= after, true);
  });
});

test('new behaviour: a seat output naming the integration root\'s scripts marks the run contaminated', async () => {
  await withBenchScratch(async (scratch) => {
    const world = makeWorld(scratch, [{ id: 'case-a' }]);
    const fake = fakeSpawn({ write: (call) => {
      const folder = join(attemptFolder(call.cwd), 'codex');
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, 'events.jsonl'), `${JSON.stringify({ read: `${rootOf(call.cwd)}/scripts/lib/example.mjs` })}\n`);
    } });
    const outcome = await bench.runCase(runOptions(world, 'case-a', fake.spawn));
    assert.equal(outcome.flag, 'contaminated: integration checkout read');
    // The record names the root by design, and a clean run is not flagged for it.
    const clean = await bench.runCase(runOptions(world, 'case-a', fakeSpawn().spawn, '2'));
    assert.equal(clean.flag, null);
  });
});

test('new behaviour: a leak marker in a Claude transcript marks the run contaminated and the transcript is collected', async () => {
  await withBenchScratch(async (scratch) => {
    const world = makeWorld(scratch, [{ id: 'case-a' }]);
    const fake = fakeSpawn({ write: claudeOutputs({ sessionId: 'sess-1', transcript: `the model saw ${MARKER}\n` }) });
    const outcome = await bench.runCase(runOptions(world, 'case-a', fake.spawn));
    assert.equal(outcome.flag, 'contaminated: leak marker');
    assert.equal(filesUnder(world.resultFolder('case-a')).some((name) => basename(name) === 'sess-1.jsonl'), true);
  });
});

test('new behaviour: the corpus folder path in a seat transcript marks the run contaminated', async () => {
  await withBenchScratch(async (scratch) => {
    const world = makeWorld(scratch, [{ id: 'case-a' }]);
    const fake = fakeSpawn({ write: claudeOutputs({ sessionId: 'sess-1', transcript: `opened ${world.corpus}/manifest.json\n` }) });
    const outcome = await bench.runCase(runOptions(world, 'case-a', fake.spawn));
    assert.equal(outcome.flag, 'contaminated: corpus path');
  });
});

test('new behaviour: a Claude session with no transcript marks the run leak-check unavailable, never clean', async () => {
  await withBenchScratch(async (scratch) => {
    const world = makeWorld(scratch, [{ id: 'case-a' }]);
    const fake = fakeSpawn({ write: claudeOutputs({ sessionId: 'sess-missing' }) });
    const outcome = await bench.runCase(runOptions(world, 'case-a', fake.spawn));
    assert.match(present(outcome.flag), /^leak-check unavailable: .*sess-missing/);
  });
});

test('new behaviour: a clean transcript marks the run neither contaminated nor unavailable', async () => {
  await withBenchScratch(async (scratch) => {
    const world = makeWorld(scratch, [{ id: 'case-a' }]);
    const fake = fakeSpawn({ write: claudeOutputs({ sessionId: 'sess-1', transcript: 'a harmless review\n' }) });
    const outcome = await bench.runCase(runOptions(world, 'case-a', fake.spawn));
    assert.equal(outcome.flag, null);
  });
});

test('new behaviour: scanTranscripts names the marker kind, the source path and an unreadable file', async () => {
  await withBenchScratch(async (scratch) => {
    const clean = join(scratch, 'clean.txt');
    const marked = join(scratch, 'marked.txt');
    const sourced = join(scratch, 'sourced.txt');
    writeFileSync(clean, 'nothing here\n');
    writeFileSync(marked, `before ${MARKER} after\n`);
    writeFileSync(sourced, 'read /private/predecessor/src/app.txt\n');
    const scan = (files) => bench.scanTranscripts({ files, leakMarkers: [MARKER], corpus: '/corpus/folder', source: '/private/predecessor' });
    assert.equal(scan([clean]), null);
    assert.equal(scan([clean, marked]), 'contaminated: leak marker');
    assert.equal(scan([sourced]), 'contaminated: source path');
    assert.match(present(scan([clean, join(scratch, 'absent.txt')])), /^leak-check unavailable: .*absent\.txt/);
  });
});

test('new behaviour: run writes nothing inside the invoking checkout', async () => {
  await withBenchScratch(async (scratch) => {
    const world = makeWorld(scratch, [{ id: 'case-a' }]);
    const invoker = join(scratch, 'invoker');
    mkdirSync(invoker);
    gitOk(invoker, 'init', '-q', '-b', 'main');
    write(invoker, 'README.md', 'invoker\n');
    commitAll(invoker, 'invoker');
    const before = gitOk(invoker, 'status', '--porcelain', '--ignored');
    process.chdir(invoker);
    const fake = fakeSpawn();
    await bench.runCase(runOptions(world, 'case-a', fake.spawn));
    assert.equal(fake.calls[0].cwd.startsWith(invoker), false);
    assert.equal(gitOk(invoker, 'status', '--porcelain', '--ignored'), before);
    assert.deepEqual(readdirSync(invoker).sort(), ['.git', 'README.md']);
  });
});

test('new behaviour: two concurrent runs on different cases get distinct sealed repositories and keep their outputs apart', async () => {
  await withBenchScratch(async (scratch) => {
    const world = makeWorld(scratch, [{ id: 'case-a' }, { id: 'case-b' }]);
    const fake = fakeSpawn({ hold: arrivalBarrier(2) });
    const outcomes = await Promise.all([
      bench.runCase(runOptions(world, 'case-a', fake.spawn)),
      bench.runCase(runOptions(world, 'case-b', fake.spawn)),
    ]);
    assert.deepEqual(outcomes.map((outcome) => outcome.exitStatus), [0, 0]);
    assert.equal(fake.calls.length, 2);
    assert.notEqual(fake.calls[0].cwd, fake.calls[1].cwd);
    assert.notEqual(dirname(fake.calls[0].args[0]), dirname(fake.calls[1].args[0]));
    for (const [id, other] of [['case-a', 'case-b'], ['case-b', 'case-a']]) {
      assert.deepEqual(filesUnder(world.resultFolder(id)).sort(), RECORD_FILES);
      const text = readFileSync(join(world.resultFolder(id), RECORD_FILES[0]), 'utf8');
      assert.match(text, new RegExp(`Card for ${id}`));
      assert.doesNotMatch(text, new RegExp(other));
    }
  });
});

test('new behaviour: two concurrent runs on the same case leave exactly one winner and one refusal', async () => {
  await withBenchScratch(async (scratch) => {
    const world = makeWorld(scratch, [{ id: 'case-a' }]);
    const fake = fakeSpawn();
    const settled = await Promise.allSettled([
      bench.runCase(runOptions(world, 'case-a', fake.spawn)),
      bench.runCase(runOptions(world, 'case-a', fake.spawn)),
    ]);
    assert.equal(settled.filter((result) => result.status === 'fulfilled').length, 1);
    const refused = settled.filter((result) => result.status === 'rejected');
    assert.equal(refused.length, 1);
    assert.match(String(refused[0].reason?.message), /exists/i);
    assert.equal(fake.calls.length, 1);
    assert.deepEqual(filesUnder(world.resultFolder('case-a')).sort(), RECORD_FILES);
  });
});

// A `codex` app-server on PATH that answers the hook listing for the root handoff hook, as the real one would.
const FAKE_CODEX = `#!/usr/bin/env node
import { createInterface } from 'node:readline';
import { dirname, join } from 'node:path';
const platformOs = { linux: 'linux', darwin: 'macos', win32: 'windows' }[process.platform];
const send = (message) => process.stdout.write(JSON.stringify(message) + '\\n');
createInterface({ input: process.stdin }).on('line', (line) => {
  const message = JSON.parse(line);
  if (message.method === 'initialize') send({ id: message.id, result: { codexHome: process.env.CODEX_HOME, platformOs } });
  else if (message.method === 'config/read') send({ id: message.id, result: { config: {} } });
  else if (message.method === 'hooks/list') {
    const [cwd] = message.params.cwds;
    const source = join(dirname(cwd), 'root');
    send({ id: message.id, result: { data: [{ cwd, errors: [], hooks: [{ key: source + '/.codex/hooks.json:pre_tool_use:0:0', currentHash: ${JSON.stringify(HOOK_HASH)}, sourcePath: source + '/.codex/hooks.json', eventName: 'preToolUse', matcher: null, command: ${JSON.stringify(HANDOFF_COMMAND)} }] }] } });
  }
});
`;

function runCli(world, invoker, caseId) {
  const bin = join(dirname(world.corpus), 'fake-bin');
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, 'codex'), FAKE_CODEX);
  chmodSync(join(bin, 'codex'), 0o755);
  return spawnSync(process.execPath, [join(root, 'scripts', 'review-bench.mjs'), 'run', '--corpus', world.corpus, '--configuration', 'post', '--case', caseId, '--pass', '1'], {
    cwd: invoker, env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` }, encoding: 'utf8',
  });
}

test('new behaviour: the run command drives the fixture configuration runner end to end and leaves the invoker unchanged', async () => {
  await withBenchScratch(async (scratch) => {
    const world = makeWorld(scratch, [{ id: 'case-a' }], CLI_RUNNER);
    const invoker = join(scratch, 'invoker');
    mkdirSync(invoker);
    gitOk(invoker, 'init', '-q', '-b', 'main');
    write(invoker, 'README.md', 'invoker\n');
    commitAll(invoker, 'invoker');
    const before = gitOk(invoker, 'status', '--porcelain', '--ignored');
    const result = runCli(world, invoker, 'case-a');
    assert.equal(result.status, 0, result.stderr);
    assert.match(readFileSync(join(world.resultFolder('case-a'), 'attempt', 'codex', 'events.jsonl'), 'utf8'), /Card for case-a/);
    // The real hook listing, answered by the fake `codex`, and the runner's stdout reach the record.
    assert.equal(JSON.parse(readFileSync(join(world.resultFolder('case-a'), 'run.json'), 'utf8')).writer, 'claude');
    assert.equal(readFileSync(join(world.resultFolder('case-a'), 'runner.log'), 'utf8'), 'runner output\n');
    assert.equal(gitOk(invoker, 'status', '--porcelain', '--ignored'), before);
  });
});

test('new behaviour: the run command exits non-zero naming an existing result folder and leaves it untouched', async () => {
  await withBenchScratch(async (scratch) => {
    const world = makeWorld(scratch, [{ id: 'case-a' }], CLI_RUNNER);
    const invoker = join(scratch, 'invoker');
    mkdirSync(invoker);
    mkdirSync(world.resultFolder('case-a'), { recursive: true });
    writeFileSync(join(world.resultFolder('case-a'), 'sentinel.txt'), 'keep');
    const result = runCli(world, invoker, 'case-a');
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /exists/i);
    assert.deepEqual(filesUnder(world.resultFolder('case-a')), ['sentinel.txt']);
  });
});

test('new behaviour: a leak marker in a seat-written attempt file marks the run contaminated', async () => {
  await withBenchScratch(async (scratch) => {
    const world = makeWorld(scratch, [{ id: 'case-a' }]);
    const fake = fakeSpawn({ write: (call) => {
      const folder = join(attemptFolder(call.cwd), 'codex');
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, 'review.md'), `the seat quoted ${MARKER}\n`);
    } });
    const outcome = await bench.runCase(runOptions(world, 'case-a', fake.spawn));
    assert.equal(outcome.flag, 'contaminated: leak marker');
  });
});

test('new behaviour: a runner that leaves no attempt folder marks the run leak-check unavailable, never clean', async () => {
  await withBenchScratch(async (scratch) => {
    const world = makeWorld(scratch, [{ id: 'case-a' }]);
    const fake = fakeSpawn({ write: () => {} });
    const outcome = await bench.runCase(runOptions(world, 'case-a', fake.spawn));
    assert.match(present(outcome.flag), /^leak-check unavailable: .*attempt folder/);
  });
});

test('new behaviour: the run command exits non-zero when the configuration runner fails', async () => {
  await withBenchScratch(async (scratch) => {
    const world = makeWorld(scratch, [{ id: 'case-a' }], 'process.exit(3);\n');
    const invoker = join(scratch, 'invoker');
    mkdirSync(invoker);
    const result = runCli(world, invoker, 'case-a');
    assert.notEqual(result.status, 0);
    assert.match(result.stdout, /runner exit 3/);
  });
});

test('new behaviour: the check command exits non-zero naming each refused case and exits 0 on a clean corpus', async () => {
  await withBenchScratch(async (scratch) => {
    const checkCli = (corpus) => spawnSync(process.execPath, [join(root, 'scripts', 'review-bench.mjs'), 'check', '--corpus', corpus], {
      cwd: scratch, env: { ...process.env }, encoding: 'utf8',
    });
    const refused = makeWorld(scratch, [{ id: 'fine' }, { id: 'leaky', card: `Card with ${MARKER}.\n` }]);
    const failing = checkCli(refused.corpus);
    assert.notEqual(failing.status, 0);
    assert.match(failing.stderr, /leaky/);
    assert.doesNotMatch(failing.stderr, /fine/);
    rmSync(join(scratch, 'world-src'), { recursive: true, force: true });
    rmSync(refused.corpus, { recursive: true, force: true });
    const clean = makeWorld(scratch, [{ id: 'fine' }]);
    const passing = checkCli(clean.corpus);
    assert.equal(passing.status, 0, passing.stderr);
  });
});

test('new behaviour: a pass name outside letters, digits, dot, dash and underscore is refused before anything is reserved or spawned', async () => {
  await withBenchScratch(async (scratch) => {
    const world = makeWorld(scratch, [{ id: 'case-a' }]);
    const fake = fakeSpawn();
    for (const pass of ['a/b', '..']) {
      await assert.rejects(bench.runCase(runOptions(world, 'case-a', fake.spawn, pass)), (error) => error instanceof Error && error.message.includes(`"${pass}"`));
    }
    assert.equal(fake.calls.length, 0);
    assert.equal(existsSync(join(world.corpus, 'results')), false);
  });
});

// S3: score, target decision and score summary. Signatures these tests fix (reached through the `bench` namespace):
//   bench.scoreCorpus({ corpus, configuration }) -> { sheet, metrics }
//     Reads manifest.json, adjudications.json ({ [fingerprint]: { verdict, reason } }, absent = empty) and every
//     results/<configuration>/<case>/<pass>/ folder. A run's leak flag is recomputed from its collected files with
//     scanTranscripts, plus `leak-check unavailable` when a Claude session id has no <id>.jsonl in the run folder.
//     The fingerprint is sha256 hex of JSON.stringify([caseId, file, line, summary]); a verdict is `known:<defectId>`,
//     `new:<label>` or `false-positive`, anything else is refused naming `verdict`; a corrupt adjudications.json is
//     refused naming `adjudications.json`. Findings of excluded runs need no verdict. `sheet` is [{ caseId,
//     defects: [{ id, file, summary }], findings: [{ file, line, summary }] }] over every unadjudicated finding,
//     identical findings once, and is also written to <corpus>/blind-sheet.json; `metrics` is null while it is
//     non-empty. Otherwise metrics is
//       { excluded: [{ caseId, pass, flag }], tuning: Split, holdout: Split,
//         overall: { falsePositives: { perPairReview, perControl } } }
//       Split = { pairRecall: { caught, total, value, missed: [defectId] },
//                 uniqueCatches: { primary, supplemental }, newFindings,
//                 falsePositives: { perPairReview, perControl },
//                 wallTimeMs: { primary, supplemental, pair }, tokens: { primary, supplemental, pair } }
//     Catch ids are `known:<id>` and `new:<label>`; pair recall counts known defects only. A seat's unique catches are
//     the catch ids it found and the other seat did not in the same run, summed over the split's runs. perPairReview is
//     the mean adjudicated false positives over every included run, defect and control alike, and perControl over control
//     runs (each per split, and pooled across both splits under `overall`); a new finding is never a false positive.
//     wallTimeMs is the median of
//     outcome.json exitedAt - launchedAt per seat, and of last exit - first launch for the pair. tokens sums, per seat,
//     input_tokens + output_tokens over Codex events.jsonl `turn.completed` usage and the Claude result.json `usage`,
//     and the pair sums both seats. A case with at least one included run counts normally: its excluded extra passes
//     (contaminated or leak-check unavailable) are named in `excluded` and left out. A case whose every run is excluded
//     makes every leaf of its split, and of `overall`, `unavailable: <cause naming the case id>`, never a smaller
//     denominator. Any leaf with a missing, corrupt or empty input is the string `unavailable: <cause>`
//     (the whole `pairRecall` leaf included), never 0.
//   bench.decideTarget({ target, metrics }) -> { outcome: 'met' | 'gaps' | `undecided: <cause>`, gaps: [string] }
//     Reads tuning/holdout pairRecall (.value, .missed) and overall.falsePositives; a gap string names its threshold key
//     and, for recall, the missed defect ids; any unavailable input gives undecided with gaps [].
//   bench.scoreSummary({ corpus, configuration }) -> string (case ids, kinds, splits, aggregates, the outcome).
//   CLI: review-bench.mjs score --corpus <dir> --configuration <id>: exit 0 printing the score summary, exit 3 with
//   the blind sheet written when a finding lacks a verdict.

const T0 = Date.parse('2026-01-01T00:00:00.000Z');
const iso = (seconds) => new Date(T0 + seconds * 1000).toISOString();
const fingerprintOf = (caseId, { file, line, summary }) => createHash('sha256').update(JSON.stringify([caseId, file, line, summary])).digest('hex');
const CONFIGURATION_SOURCE = '/private/config-repo';
const finding = (file, line, summary, ruling) => ({ file, line, summary, ruling });

// Hand-worked corpus: tuning t1 (d1, d2), t2 (d3), control c1; holdout h1 (d4), control c2; one pass each.
function scoreSpec() {
  return {
    cases: [
      { id: 't1', kind: 'defect', split: 'tuning', defects: [{ id: 'd1', file: 'src/a.js', summary: 'defect summary one' }, { id: 'd2', file: 'src/c.js', summary: 'defect summary two' }] },
      { id: 't2', kind: 'defect', split: 'tuning', defects: [{ id: 'd3', file: 'src/d.js', summary: 'defect summary three' }] },
      { id: 'c1', kind: 'control', split: 'tuning', defects: [] },
      { id: 'h1', kind: 'defect', split: 'holdout', defects: [{ id: 'd4', file: 'src/g.js', summary: 'defect summary four' }] },
      { id: 'c2', kind: 'control', split: 'holdout', defects: [] },
    ],
    runs: [
      { caseId: 't1', pass: '1',
        primary: { launch: 0, exit: 60, usage: [[400, 40], [600, 60]], findings: [finding('src/a.js', 10, 'unsafe parse', 'known:d1'), finding('src/b.js', 5, 'extra check', 'false-positive')] },
        supplemental: { launch: 5, exit: 125, usage: [4000, 400], findings: [finding('src/a.js', 10, 'parse is unsafe', 'known:d1'), finding('src/c.js', 7, 'missing guard', 'known:d2')] } },
      { caseId: 't2', pass: '1',
        primary: { launch: 0, exit: 100, usage: [[2000, 200]], findings: [finding('src/d.js', 3, 'naming nit', 'false-positive')] },
        supplemental: { launch: 0, exit: 40, usage: [5000, 500], findings: [finding('src/d.js', 9, 'style nit', 'false-positive'), finding('src/e.js', 2, 'real leak', 'new:handle-leak')] } },
      { caseId: 'c1', pass: '1',
        primary: { launch: 0, exit: 80, usage: [[3000, 300]], findings: [finding('src/f.js', 4, 'genuine race', 'new:race'), finding('src/f.js', 8, 'noise', 'false-positive')] },
        supplemental: { launch: 2, exit: 62, usage: [600, 60], findings: [] } },
      { caseId: 'h1', pass: '1',
        primary: { launch: 0, exit: 30, usage: [[500, 50]], findings: [finding('src/g.js', 1, 'known bug', 'known:d4')] },
        supplemental: { launch: 0, exit: 50, usage: [800, 80], findings: [] } },
      { caseId: 'c2', pass: '1',
        primary: { launch: 0, exit: 70, usage: [[700, 70]], findings: [] },
        supplemental: { launch: 10, exit: 30, usage: [900, 90], findings: [finding('src/h.js', 6, 'spurious', 'false-positive')] } },
    ],
  };
}

// A seat's `runtime` defaults to the usual pair: a Codex primary and a Claude supplemental; `antigravity` takes `usage`
// as [input, output] and writes it as the `usage` of the final result event.
function writeSeat(runFolder, seat, data, session) {
  const runtime = data.runtime ?? (seat === 'primary' ? 'codex' : 'claude');
  const folder = join(runFolder, 'attempt', seat);
  mkdirSync(folder, { recursive: true });
  const findings = data.findings.map(({ file, line, summary }) => ({ file, line, verdict: 'CONFIRMED', lens: 'correctness', summary, failure_scenario: 'it fails' }));
  const review = { findings, dismissed: [], failure_trace: 'traced' };
  writeFileSync(join(folder, 'review.md'), `\`\`\`json\n${JSON.stringify(review, null, 2)}\n\`\`\`\nreview delivered in full\n`);
  // An invalid seat records the runner's cause beside `valid: false`; a primary on the direct transport records it too.
  const outcome = { seat, runtime, valid: data.valid ?? true, ...(data.cause ? { cause: data.cause } : {}), ...(data.transport ? { transport: data.transport } : {}), launchedAt: iso(data.launch), exitedAt: iso(data.exit) };
  writeFileSync(join(folder, 'outcome.json'), JSON.stringify(outcome, null, 2));
  if (runtime === 'codex') {
    const events = [{ type: 'thread.started', thread_id: `thread-${session}` }, ...(data.usage ?? []).map(([input, output]) => ({ type: 'turn.completed', usage: { input_tokens: input, output_tokens: output } }))];
    writeFileSync(join(folder, 'events.jsonl'), events.map((event) => `${JSON.stringify(event)}\n`).join(''));
  } else if (runtime === 'antigravity') {
    const events = [{ event: 'start' }, { event: 'result', result: { usage: { input_tokens: 1, output_tokens: 1 } } }, { event: 'result', result: { text: 'done', usage: { input_tokens: data.usage[0], output_tokens: data.usage[1] } } }];
    writeFileSync(join(folder, 'events.jsonl'), events.map((event) => `${JSON.stringify(event)}\n`).join(''));
  } else if (runtime === 'claude') {
    const usage = data.usage ? { usage: { input_tokens: data.usage[0], output_tokens: data.usage[1] } } : {};
    writeFileSync(join(folder, 'result.json'), JSON.stringify({ session_id: session, result: 'see review.md', ...usage }));
    const transcript = data.transcript === undefined ? 'a harmless review\n' : data.transcript;
    if (transcript !== null) writeFileSync(join(runFolder, `${session}.jsonl`), transcript);
  }
}

function writeRun(corpus, run, configuration = 'post') {
  const runFolder = join(corpus, 'results', configuration, run.caseId, run.pass);
  mkdirSync(runFolder, { recursive: true });
  const session = `sess-${run.caseId}-${run.pass}`;
  writeSeat(runFolder, 'primary', run.primary, session);
  writeSeat(runFolder, 'supplemental', run.supplemental, session);
  // The run's own record: its identity as the manifest names it, its writer and wall time; the root path is the one the
  // runner never lets a seat read.
  writeFileSync(join(runFolder, 'run.json'), JSON.stringify({
    schema: 1, writer: run.writer ?? 'claude', configuration, commit: 'a'.repeat(40), patchSha256: null, case: run.caseId, pass: run.pass,
    integrationRoot: '/bench/root', elapsedMs: run.elapsedMs ?? 90_000,
  }));
  return runFolder;
}

// Writes manifest.json, adjudications.json and every run's results; returns the corpus folder and run folders.
// A real source repository gives each case its base-to-head diff: a case with `mixed: true` has a head that edits a
// configuration path, any other case a head that edits only src/app.txt. `mixed` is a fixture flag, never written.
function buildScoreCorpus(scratch, spec = scoreSpec()) {
  const corpus = join(scratch, 'corpus');
  mkdirSync(corpus, { recursive: true });
  const repo = join(scratch, 'score-source');
  mkdirSync(repo);
  gitOk(repo, 'init', '-q', '-b', 'main');
  write(repo, 'AGENTS.md', 'case-era agents\n');
  write(repo, 'src/app.txt', 'base content\n');
  const base = commitAll(repo, 'base');
  write(repo, 'src/app.txt', 'head content\n');
  const cleanHead = commitAll(repo, 'clean head');
  gitOk(repo, 'checkout', '-q', '-b', 'mixed', base);
  write(repo, 'AGENTS.md', 'head-era agents\n');
  const mixedHead = commitAll(repo, 'mixed head');
  const cases = spec.cases.map(({ mixed, ...entry }) => ({
    ...entry, source: repo, base, head: mixed ? mixedHead : cleanHead, card: `cards/${entry.id}.md`, leakMarkers: [MARKER],
  }));
  writeFileSync(join(corpus, 'manifest.json'), JSON.stringify(manifest({ configurationSource: CONFIGURATION_SOURCE, cases })));
  const adjudications = {};
  for (const run of spec.runs) {
    for (const seat of ["primary", "supplemental"]) {
      for (const one of run[seat].findings) {
        if (one.ruling) adjudications[fingerprintOf(run.caseId, one)] = { verdict: one.ruling, reason: `reason text for ${one.summary}` };
      }
    }
  }
  writeFileSync(join(corpus, 'adjudications.json'), JSON.stringify(adjudications));
  const folders = Object.fromEntries(spec.runs.map((run) => [`${run.caseId}/${run.pass}`, writeRun(corpus, run)]));
  return { corpus, folders, spec };
}

const findRun = (spec, caseId, pass = '1') => spec.runs.find((run) => run.caseId === caseId && run.pass === pass);
const UNAVAILABLE = /^unavailable: ./;

test('new behaviour: score computes unique catches, pair recall, false positives, wall time and tokens from the hand-worked fixture', () => {
  withScratch((scratch) => {
    const { corpus } = buildScoreCorpus(scratch);
    const { sheet, metrics } = bench.scoreCorpus({ corpus, configuration: 'post' });
    assert.deepEqual(sheet, []);
    assert.deepEqual(present(metrics).excluded, []);

    const { tuning, holdout, overall } = present(metrics);
    // Tuning: d1 and d2 caught, d3 missed; unique catches are d2 and new:handle-leak (supplemental), new:race (primary).
    assert.equal(tuning.pairRecall.caught, 2);
    assert.equal(tuning.pairRecall.total, 3);
    assert.equal(tuning.pairRecall.value, 2 / 3);
    assert.deepEqual(tuning.pairRecall.missed, ['d3']);
    assert.equal(tuning.uniqueCatches.primary, 1);
    assert.equal(tuning.uniqueCatches.supplemental, 2);
    assert.equal(tuning.newFindings, 2);
    assert.equal(tuning.falsePositives.perPairReview, 4 / 3); // t1 1, t2 2, c1 1 over three runs
    assert.equal(tuning.falsePositives.perControl, 1);
    assert.equal(tuning.wallTimeMs.primary, 80_000);
    assert.equal(tuning.wallTimeMs.supplemental, 60_000);
    assert.equal(tuning.wallTimeMs.pair, 100_000);
    assert.equal(tuning.tokens.primary, 6600);
    assert.equal(tuning.tokens.supplemental, 10_560);
    assert.equal(tuning.tokens.pair, 17_160);
    // Holdout: d4 caught by the primary alone.
    assert.equal(holdout.pairRecall.caught, 1);
    assert.equal(holdout.pairRecall.total, 1);
    assert.equal(holdout.pairRecall.value, 1);
    assert.deepEqual(holdout.pairRecall.missed, []);
    assert.equal(holdout.uniqueCatches.primary, 1);
    assert.equal(holdout.uniqueCatches.supplemental, 0);
    assert.equal(holdout.newFindings, 0);
    assert.equal(holdout.falsePositives.perPairReview, 0.5); // h1 0, c2 1 over two runs
    assert.equal(holdout.falsePositives.perControl, 1);
    assert.equal(holdout.wallTimeMs.primary, 50_000);
    assert.equal(holdout.wallTimeMs.supplemental, 35_000);
    assert.equal(holdout.wallTimeMs.pair, 60_000);
    assert.equal(holdout.tokens.primary, 1320);
    assert.equal(holdout.tokens.supplemental, 1870);
    assert.equal(holdout.tokens.pair, 3190);
    // Pooled over both splits: five runs holding 1, 2, 1, 0 and 1 false positives; control runs 1 and 1.
    assert.equal(overall.falsePositives.perPairReview, 1);
    assert.equal(overall.falsePositives.perControl, 1);
  });
});

test('new behaviour: a valid new finding on a control is credited, not counted as a false positive, and an empty denominator is unavailable, never 0', () => {
  withScratch((scratch) => {
    const spec = scoreSpec();
    spec.cases = spec.cases.filter((entry) => entry.id === 'c1');
    spec.runs = [findRun(scoreSpec(), 'c1')];
    findRun(spec, 'c1').primary.findings = [finding('src/f.js', 4, 'genuine race', 'new:race')];
    const { corpus } = buildScoreCorpus(scratch, spec);
    const { tuning } = present(bench.scoreCorpus({ corpus, configuration: 'post' }).metrics);
    assert.equal(tuning.falsePositives.perControl, 0);
    assert.equal(tuning.newFindings, 1);
    assert.equal(tuning.uniqueCatches.primary, 1);
    assert.equal(tuning.uniqueCatches.supplemental, 0);
    // The control run is a pair review with no false positive; there is no defect-case run, so recall has no denominator.
    assert.equal(tuning.falsePositives.perPairReview, 0);
    assert.match(String(tuning.pairRecall), UNAVAILABLE);
  });
  withScratch((scratch) => {
    const spec = scoreSpec();
    spec.cases = spec.cases.filter((entry) => entry.id === 't1');
    spec.runs = [findRun(scoreSpec(), 't1')];
    const { tuning } = present(bench.scoreCorpus({ corpus: buildScoreCorpus(scratch, spec).corpus, configuration: 'post' }).metrics);
    // No control run, so the per-control rate has no denominator.
    assert.match(String(tuning.falsePositives.perControl), UNAVAILABLE);
  });
});

test('new behaviour: missing token usage reads as unavailable with its cause, never 0, and leaves other seats and splits numeric', () => {
  withScratch((scratch) => {
    const spec = scoreSpec();
    findRun(spec, 't2').supplemental.usage = null;
    const { tuning, holdout } = present(bench.scoreCorpus({ corpus: buildScoreCorpus(scratch, spec).corpus, configuration: 'post' }).metrics);
    assert.match(String(tuning.tokens.supplemental), /^unavailable: .*t2/);
    assert.match(String(tuning.tokens.pair), UNAVAILABLE);
    assert.equal(tuning.tokens.primary, 6600);
    assert.equal(holdout.tokens.supplemental, 1870);
    assert.equal(holdout.tokens.pair, 3190);
  });
  withScratch((scratch) => {
    const spec = scoreSpec();
    findRun(spec, 'c1').primary.usage = null;
    const { tuning } = present(bench.scoreCorpus({ corpus: buildScoreCorpus(scratch, spec).corpus, configuration: 'post' }).metrics);
    assert.match(String(tuning.tokens.primary), /^unavailable: .*c1/);
    assert.match(String(tuning.tokens.pair), UNAVAILABLE);
    assert.equal(tuning.tokens.supplemental, 10_560);
  });
});

test('new behaviour: a corrupt outcome.json makes wall time unavailable and a corrupt review.md makes its seat invalid, each naming its cause', () => {
  withScratch((scratch) => {
    const { corpus, folders } = buildScoreCorpus(scratch);
    // A valid seat whose outcome.json holds no times; a corrupt outcome.json would make the seat invalid instead.
    writeFileSync(join(folders['t1/1'], 'attempt', 'supplemental', 'outcome.json'), JSON.stringify({ seat: 'supplemental', runtime: 'claude', valid: true }));
    const { tuning, holdout } = present(bench.scoreCorpus({ corpus, configuration: 'post' }).metrics);
    assert.match(String(tuning.wallTimeMs.supplemental), /^unavailable: .*outcome\.json/);
    assert.match(String(tuning.wallTimeMs.pair), UNAVAILABLE);
    assert.equal(tuning.wallTimeMs.primary, 80_000);
    assert.equal(holdout.wallTimeMs.supplemental, 35_000);
  });
  withScratch((scratch) => {
    const { corpus, folders } = buildScoreCorpus(scratch);
    writeFileSync(join(folders['t2/1'], 'attempt', 'supplemental', 'review.md'), 'no review object here\nreview delivered in full\n');
    const { holdout, runs } = present(bench.scoreCorpus({ corpus, configuration: 'post' }).metrics);
    assert.deepEqual(runs.unresolvedCases, ['t2']);
    assert.match(runs.invalidAttempts.causes[0].cause, /the review holds no parseable JSON review object/);
    assert.equal(holdout.pairRecall.value, 1);
  });
});

test('new behaviour: a seat recorded valid whose review.md the production parser refuses is an invalid seat: its case is unresolved, counted and unscored', () => {
  withScratch((scratch) => {
    const { corpus, folders } = buildScoreCorpus(scratch);
    writeFileSync(join(folders['t2/1'], 'attempt', 'supplemental', 'review.md'), 'no review object here\nreview delivered in full\n');
    const { tuning, runs } = present(bench.scoreCorpus({ corpus, configuration: 'post' }).metrics);
    assert.equal(runs.invalidAttempts.count, 1);
    assert.deepEqual(runs.invalidAttempts.causes.map(({ caseId, pass, seat }) => [caseId, pass, seat]), [['t2', '1', 'supplemental']]);
    assert.match(runs.invalidAttempts.causes[0].cause, /the review holds no parseable JSON review object/);
    assert.deepEqual(runs.unresolvedCases, ['t2']);
    assert.deepEqual(tuning.cases, { scored: 2, total: 3 });
    assert.equal(tuning.pairRecall.caught, 2);
    assert.equal(tuning.pairRecall.total, 2);
  });
});

test('new behaviour: a Codex primary with an Antigravity supplemental scores both seats\' findings and tokens, and an unknown runtime is named', () => {
  withScratch((scratch) => {
    const spec = scoreSpec();
    findRun(spec, 't1').supplemental.runtime = 'antigravity';
    const { corpus } = buildScoreCorpus(scratch, spec);
    const { tuning } = present(bench.scoreCorpus({ corpus, configuration: 'post' }).metrics);
    // t1's supplemental reports 4000 + 400 as its last result event; the other supplementals are Claude.
    assert.equal(tuning.tokens.supplemental, 10_560);
    assert.equal(tuning.tokens.primary, 6600);
    assert.equal(tuning.pairRecall.caught, 2);
    assert.equal(tuning.uniqueCatches.supplemental, 2);
    assert.match(bench.scoreSummary({ corpus, configuration: 'post' }), /tokens: primary 6600, supplemental 10560/);
  });
  withScratch((scratch) => {
    const spec = scoreSpec();
    findRun(spec, 't1').supplemental.runtime = 'gemini';
    const { corpus } = buildScoreCorpus(scratch, spec);
    const { tuning } = present(bench.scoreCorpus({ corpus, configuration: 'post' }).metrics);
    assert.match(String(tuning.tokens.supplemental), /^unavailable: .*gemini/);
    assert.match(String(tuning.tokens.pair), /^unavailable: .*gemini/);
    assert.equal(tuning.tokens.primary, 6600);
  });
});

test('new behaviour: a bare-JSON review ending with the delivery line scores like a fenced one, and prose with no JSON stays unavailable', () => {
  withScratch((scratch) => {
    const { corpus, folders } = buildScoreCorpus(scratch);
    const fenced = present(bench.scoreCorpus({ corpus, configuration: 'post' }).metrics);
    for (const folder of Object.values(folders)) {
      for (const seat of ["supplemental", "primary"]) {
        const file = join(folder, 'attempt', seat, 'review.md');
        const json = readFileSync(file, 'utf8').split(/\n?```(?:json)?\n/)[1];
        writeFileSync(file, `${json}\nreview delivered in full\n`);
      }
    }
    assert.deepEqual(present(bench.scoreCorpus({ corpus, configuration: 'post' }).metrics), fenced);
    assert.equal(fenced.tuning.pairRecall.caught, 2);
    writeFileSync(join(folders['t2/1'], 'attempt', 'supplemental', 'review.md'), 'prose with no JSON\nreview delivered in full\n');
    const { runs } = present(bench.scoreCorpus({ corpus, configuration: 'post' }).metrics);
    assert.deepEqual(runs.unresolvedCases, ['t2']);
    assert.match(runs.invalidAttempts.causes[0].cause, /the review holds no parseable JSON review object/);
  });
});

const encrypted = 'the runtime encrypted the child assignment, so it cannot be compared with the frozen review dispatch';

test('new behaviour: a case with an invalid seat is unresolved and left out of every aggregate and denominator, and named', () => {
  withScratch((scratch) => {
    // The invalid primary still wrote a review.md that would score if it were read; t1's valid supplemental holds d1 and d2.
    const spec = scoreSpec();
    Object.assign(findRun(spec, 't1').primary, { valid: false, cause: encrypted });
    const { corpus } = buildScoreCorpus(scratch, spec);
    const { metrics } = bench.scoreCorpus({ corpus, configuration: 'post' });
    const { tuning, holdout, clean, overall, runs } = present(metrics);
    // Tuning over t2 and c1 alone: d3 is the only defect and is missed; t1's d1 and d2 are not in the denominator.
    assert.equal(tuning.pairRecall.caught, 0);
    assert.equal(tuning.pairRecall.total, 1);
    assert.equal(tuning.pairRecall.value, 0);
    assert.deepEqual(tuning.pairRecall.missed, ['d3']);
    assert.equal(tuning.uniqueCatches.primary, 1); // new:race
    assert.equal(tuning.uniqueCatches.supplemental, 1); // new:handle-leak; t1's d2 is not counted
    assert.equal(tuning.newFindings, 2);
    assert.equal(tuning.falsePositives.perPairReview, 3 / 2); // t2 2, c1 1 over two runs
    assert.equal(tuning.falsePositives.perControl, 1);
    assert.equal(tuning.wallTimeMs.primary, 90_000); // median of 100 and 80
    assert.equal(tuning.wallTimeMs.supplemental, 50_000); // median of 40 and 60
    assert.equal(tuning.wallTimeMs.pair, 90_000); // median of 100 and 80
    assert.equal(tuning.tokens.primary, 5500);
    assert.equal(tuning.tokens.supplemental, 6160);
    assert.equal(tuning.tokens.pair, 11_660);
    assert.deepEqual(tuning.cases, { scored: 2, total: 3 });
    assert.equal(holdout.pairRecall.value, 1);
    assert.equal(holdout.tokens.pair, 3190);
    assert.deepEqual(holdout.cases, { scored: 2, total: 2 });
    // Clean, over t2, c1, h1 and c2: d4 caught of d3 and d4.
    assert.equal(clean.pairRecall.caught, 1);
    assert.equal(clean.pairRecall.total, 2);
    assert.deepEqual(clean.pairRecall.missed, ['d3']);
    assert.equal(clean.tokens.pair, 14_850);
    assert.deepEqual(clean.cases, { scored: 4, total: 5 });
    // All runs: false positives 2, 1, 0 and 1 over four runs; control runs 1 and 1.
    assert.equal(overall.falsePositives.perPairReview, 1);
    assert.equal(overall.falsePositives.perControl, 1);
    // The unresolved case and its invalid attempt stay named and counted.
    assert.deepEqual(runs.invalidAttempts, { count: 1, causes: [{ caseId: 't1', pass: '1', seat: 'primary', cause: encrypted }] });
    assert.deepEqual(runs.unresolvedCases, ['t1']);
    const text = bench.scoreSummary({ corpus, configuration: 'post' });
    assert.match(text, /target: gaps/);
    assert.ok(text.includes('cases scored: 2 of 3'), 'the summary must hold the tuning scored count');
    assert.ok(text.includes('cases scored: 2 of 2'), 'the summary must hold the holdout scored count');
    assert.ok(text.includes('unresolved cases: t1'));
  });
  withScratch((scratch) => {
    // An outcome that records no `valid` is not a valid seat; its case is unresolved the same way.
    const { corpus, folders } = buildScoreCorpus(scratch);
    const file = join(folders['t2/1'], 'attempt', 'supplemental', 'outcome.json');
    const { valid: _dropped, ...withoutValid } = JSON.parse(readFileSync(file, 'utf8'));
    writeFileSync(file, JSON.stringify(withoutValid));
    const { tuning, runs } = present(bench.scoreCorpus({ corpus, configuration: 'post' }).metrics);
    assert.equal(tuning.pairRecall.caught, 2);
    assert.equal(tuning.pairRecall.total, 2);
    assert.deepEqual(tuning.cases, { scored: 2, total: 3 });
    assert.equal(runs.invalidAttempts.count, 1);
    assert.deepEqual(runs.invalidAttempts.causes.map(({ caseId, seat }) => [caseId, seat]), [['t2', 'supplemental']]);
    assert.deepEqual(runs.unresolvedCases, ['t2']);
  });
  withScratch((scratch) => {
    // A corrupt review.md of a seat recorded valid makes its case unresolved too, beside an already unresolved case.
    const spec = scoreSpec();
    Object.assign(findRun(spec, 't1').primary, { valid: false, cause: encrypted });
    const { corpus, folders } = buildScoreCorpus(scratch, spec);
    writeFileSync(join(folders['t2/1'], 'attempt', 'supplemental', 'review.md'), 'no review object here\n');
    const { runs } = present(bench.scoreCorpus({ corpus, configuration: 'post' }).metrics);
    assert.deepEqual(runs.unresolvedCases, ['t1', 't2']);
    assert.deepEqual(runs.invalidAttempts.causes.map(({ caseId, seat }) => [caseId, seat]), [['t1', 'primary'], ['t2', 'supplemental']]);
  });
});

test('new behaviour: a finding of an unresolved case never reaches the blind sheet and never blocks scoring', () => {
  withScratch((scratch) => {
    const spec = scoreSpec();
    Object.assign(findRun(spec, 't1').primary, { valid: false, cause: encrypted });
    findRun(spec, 't1').supplemental.findings = [finding('src/z.js', 1, 'unjudged finding', null)];
    const { corpus } = buildScoreCorpus(scratch, spec);
    const { sheet, metrics } = bench.scoreCorpus({ corpus, configuration: 'post' });
    assert.deepEqual(sheet, []);
    assert.notEqual(metrics, null);
    assert.deepEqual(present(metrics).runs.unresolvedCases, ['t1']);
    assert.equal(existsSync(join(corpus, 'blind-sheet.json')), false);
  });
});

test('new behaviour: a split whose every case is unresolved has every aggregate unavailable naming that cause, and the target is undecided', () => {
  withScratch((scratch) => {
    const spec = scoreSpec();
    for (const caseId of ['h1', 'c2']) Object.assign(findRun(spec, caseId).primary, { valid: false, cause: encrypted });
    const { corpus } = buildScoreCorpus(scratch, spec);
    const { holdout, tuning, overall, runs } = present(bench.scoreCorpus({ corpus, configuration: 'post' }).metrics);
    const named = /^unavailable: every case of the holdout split is unresolved/;
    for (const leaf of [
      holdout.pairRecall, holdout.uniqueCatches.primary, holdout.uniqueCatches.supplemental, holdout.newFindings,
      holdout.falsePositives.perPairReview, holdout.falsePositives.perControl,
      holdout.wallTimeMs.primary, holdout.wallTimeMs.supplemental, holdout.wallTimeMs.pair,
      holdout.tokens.primary, holdout.tokens.supplemental, holdout.tokens.pair,
    ]) {
      assert.match(String(leaf), named);
    }
    assert.deepEqual(holdout.cases, { scored: 0, total: 2 });
    assert.equal(tuning.pairRecall.value, 2 / 3);
    assert.equal(overall.falsePositives.perPairReview, 4 / 3);
    assert.deepEqual(runs.unresolvedCases, ['h1', 'c2']);
    assert.match(bench.scoreSummary({ corpus, configuration: 'post' }), /target: undecided: .*holdout pair recall unavailable: every case of the holdout split is unresolved/);
  });
});

test('new behaviour: scoring accepts a prose-prefixed valid verdict and refuses a bare findings-only object', () => {
  withScratch((scratch) => {
    const { corpus, folders } = buildScoreCorpus(scratch);
    const fenced = present(bench.scoreCorpus({ corpus, configuration: 'post' }).metrics);
    assert.doesNotMatch(String(fenced.tuning.pairRecall), /^unavailable/);
    const jsonOf = (file) => readFileSync(file, 'utf8').split(/\n?```(?:json)?\n/)[1];
    for (const folder of Object.values(folders)) {
      for (const seat of ['primary', 'supplemental']) {
        const file = join(folder, 'attempt', seat, 'review.md');
        writeFileSync(file, `My review of the change, with a [link](src/a.js) first:\n${jsonOf(file)}\nreview delivered in full\n`);
      }
    }
    assert.deepEqual(present(bench.scoreCorpus({ corpus, configuration: 'post' }).metrics), fenced);
    // The same findings without the dismissed list and the failure trace are not a review.
    const file = join(folders['t1/1'], 'attempt', 'primary', 'review.md');
    const findings = [{ file: 'src/a.js', line: 10, verdict: 'CONFIRMED', lens: 'correctness', summary: 'unsafe parse', failure_scenario: 'it fails' }];
    writeFileSync(file, `${JSON.stringify({ findings })}\nreview delivered in full\n`);
    const { runs } = present(bench.scoreCorpus({ corpus, configuration: 'post' }).metrics);
    assert.deepEqual(runs.unresolvedCases, ['t1']);
    assert.match(runs.invalidAttempts.causes[0].cause, /the review JSON lacks a dismissed array/);
  });
});

test('new behaviour: score records writer, direction, unresolved cases and elapsed wall time', () => {
  withScratch((scratch) => {
    const spec = scoreSpec();
    findRun(spec, 't1').primary.transport = 'direct-exec';
    const { runs } = present(bench.scoreCorpus({ corpus: buildScoreCorpus(scratch, spec).corpus, configuration: 'post' }).metrics);
    assert.deepEqual(runs, {
      writers: ['claude'],
      directions: ['writer claude: primary codex, supplemental claude', 'writer claude: primary codex/direct-exec, supplemental claude'],
      invalidAttempts: { count: 0, causes: [] },
      unresolvedCases: [],
      elapsedMs: 450_000,
    });
  });
  withScratch((scratch) => {
    // A case whose every run is excluded is unresolved, and an excluded run adds no writer or time.
    const spec = scoreSpec();
    findRun(spec, 't2').supplemental.transcript = `the model saw ${MARKER}\n`;
    const { runs } = present(bench.scoreCorpus({ corpus: buildScoreCorpus(scratch, spec).corpus, configuration: 'post' }).metrics);
    assert.deepEqual(runs.unresolvedCases, ['t2']);
    assert.equal(runs.elapsedMs, 360_000);
  });
  withScratch((scratch) => {
    // A run with no run.json refuses the whole score, naming the run and the file, never a mixed result.
    const { corpus, folders } = buildScoreCorpus(scratch);
    rmSync(join(folders['t1/1'], 'run.json'));
    const message = refusalMessage(() => bench.scoreCorpus({ corpus, configuration: 'post' }));
    assert.match(message, /t1/);
    assert.match(message, /run\.json/);
  });
});

test('new behaviour: score refuses a run record that does not match its folder and the manifest, naming the run and the field', () => {
  const mismatches = { case: 't2', pass: '9', configuration: 'pre', commit: 'b'.repeat(40), patchSha256: 'c'.repeat(64) };
  for (const [field, wrong] of Object.entries(mismatches)) {
    withScratch((scratch) => {
      // One stale record beside current ones: the whole score is refused.
      const { corpus, folders } = buildScoreCorpus(scratch);
      const file = join(folders['t1/1'], 'run.json');
      writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), [field]: wrong }));
      const message = refusalMessage(() => bench.scoreCorpus({ corpus, configuration: 'post' }));
      assert.match(message, /t1/, field);
      assert.match(message, new RegExp(field), field);
    });
  }
});

test('new behaviour: contaminated and leak-check-unavailable runs are excluded from every aggregate and named', () => {
  withScratch((scratch) => {
    const spec = scoreSpec();
    // Were either extra run counted, d3 would be caught and the token totals would grow.
    spec.runs.push(
      { caseId: 't1', pass: '2',
        primary: { launch: 0, exit: 10, usage: [[9000, 900]], findings: [finding('src/d.js', 3, 'unadjudicated leak find', null)] },
        supplemental: { launch: 0, exit: 10, usage: [9000, 900], findings: [], transcript: `the model saw ${MARKER}\n` } },
      { caseId: 't2', pass: '3',
        primary: { launch: 0, exit: 10, usage: [[9000, 900]], findings: [] },
        supplemental: { launch: 0, exit: 10, usage: [9000, 900], findings: [], transcript: null } },
    );
    const { corpus } = buildScoreCorpus(scratch, spec);
    const { sheet, metrics } = bench.scoreCorpus({ corpus, configuration: 'post' });
    assert.deepEqual(sheet, []);
    const excluded = [...present(metrics).excluded].sort((a, b) => a.pass.localeCompare(b.pass));
    assert.deepEqual(excluded.map(({ caseId, pass }) => [caseId, pass]), [['t1', '2'], ['t2', '3']]);
    assert.equal(excluded[0].flag, 'contaminated: leak marker');
    assert.match(excluded[1].flag, /^leak-check unavailable: .*sess-t2-3/);
    assert.deepEqual(present(metrics).tuning.pairRecall.missed, ['d3']);
    assert.equal(present(metrics).tuning.pairRecall.caught, 2);
    assert.equal(present(metrics).tuning.tokens.pair, 17_160);
  });
  withScratch((scratch) => {
    const spec = scoreSpec();
    findRun(spec, 'h1').supplemental.transcript = `the model saw ${MARKER}\n`;
    const { metrics } = bench.scoreCorpus({ corpus: buildScoreCorpus(scratch, spec).corpus, configuration: 'post' });
    assert.deepEqual(present(metrics).excluded.map(({ caseId }) => caseId), ['h1']);
    // Every run of h1 is excluded, so holdout recall has no input: unavailable, never 0 or 1.
    assert.match(String(present(metrics).holdout.pairRecall), /^unavailable: .*h1/);
  });
});

test('new behaviour: a case whose every run is excluded makes every aggregate of its split unavailable naming the case, while other splits stay numeric', () => {
  withScratch((scratch) => {
    const spec = scoreSpec();
    findRun(spec, 't2').supplemental.transcript = `the model saw ${MARKER}\n`;
    const { metrics } = bench.scoreCorpus({ corpus: buildScoreCorpus(scratch, spec).corpus, configuration: 'post' });
    assert.deepEqual(present(metrics).excluded.map(({ caseId }) => caseId), ['t2']);
    const { tuning, holdout, overall } = present(metrics);
    const named = /^unavailable: .*t2/;
    for (const leaf of [
      tuning.pairRecall, tuning.uniqueCatches.primary, tuning.uniqueCatches.supplemental, tuning.newFindings,
      tuning.falsePositives.perPairReview, tuning.falsePositives.perControl,
      tuning.wallTimeMs.primary, tuning.wallTimeMs.supplemental, tuning.wallTimeMs.pair,
      tuning.tokens.primary, tuning.tokens.supplemental, tuning.tokens.pair,
      overall.falsePositives.perPairReview, overall.falsePositives.perControl,
    ]) {
      assert.match(String(leaf), named);
    }
    assert.equal(holdout.pairRecall.value, 1);
    assert.equal(holdout.tokens.pair, 3190);
  });
});

test('new behaviour: score lists each unadjudicated finding once on a blind sheet with the case defects, and gives no metrics', () => {
  withScratch((scratch) => {
    const spec = scoreSpec();
    // Both seats raise the identical finding on t1: one sheet entry, one verdict reused for both.
    const same = finding('src/a.js', 10, 'unsafe parse', null);
    findRun(spec, 't1').primary.findings = [same];
    findRun(spec, 't1').supplemental.findings = [{ ...same }];
    const { corpus } = buildScoreCorpus(scratch, spec);
    const { sheet, metrics } = bench.scoreCorpus({ corpus, configuration: 'post' });
    assert.equal(metrics, null);
    assert.deepEqual(sheet, [{
      caseId: 't1',
      defects: [{ id: 'd1', file: 'src/a.js', summary: 'defect summary one' }, { id: 'd2', file: 'src/c.js', summary: 'defect summary two' }],
      findings: [{ file: 'src/a.js', line: 10, summary: 'unsafe parse' }],
    }]);
    assert.doesNotMatch(JSON.stringify(sheet), /codex|claude|antigravity|primary|supplemental|post|pass|sess-/);
    assert.deepEqual(JSON.parse(readFileSync(join(corpus, 'blind-sheet.json'), 'utf8')), sheet);
  });
  withScratch((scratch) => {
    const spec = scoreSpec();
    const same = finding('src/a.js', 10, 'unsafe parse', 'known:d1');
    findRun(spec, 't1').primary.findings = [same];
    findRun(spec, 't1').supplemental.findings = [{ ...same }, finding('src/c.js', 7, 'missing guard', 'known:d2')];
    const { metrics } = bench.scoreCorpus({ corpus: buildScoreCorpus(scratch, spec).corpus, configuration: 'post' });
    assert.equal(present(metrics).tuning.pairRecall.caught, 2);
    // d1 is shared, so it is no seat's unique catch: the supplemental keeps d2 here plus t2's new:handle-leak.
    assert.equal(present(metrics).tuning.uniqueCatches.supplemental, 2);
  });
});

test('new behaviour: score refuses an adjudication with an unknown verdict and a corrupt adjudications.json, each naming its cause', () => {
  withScratch((scratch) => {
    const { corpus } = buildScoreCorpus(scratch);
    const key = fingerprintOf('t1', { file: 'src/b.js', line: 5, summary: 'extra check' });
    const adjudications = JSON.parse(readFileSync(join(corpus, 'adjudications.json'), 'utf8'));
    adjudications[key] = { verdict: 'maybe', reason: 'unsure' };
    writeFileSync(join(corpus, 'adjudications.json'), JSON.stringify(adjudications));
    assert.match(refusalMessage(() => bench.scoreCorpus({ corpus, configuration: 'post' })), /verdict/);
    writeFileSync(join(corpus, 'adjudications.json'), '{not json');
    assert.match(refusalMessage(() => bench.scoreCorpus({ corpus, configuration: 'post' })), /adjudications\.json/);
  });
});

const TARGET = { tuningPairRecall: 0.8, holdoutPairRecall: 0.5, maxFalsePositivesPerPair: 2, maxFalsePositivesPerControl: 1 };
const recall = (caught, total, missed = []) => ({ caught, total, value: caught / total, missed });
/** @param {{ tuning?: any, holdout?: any, perPairReview?: any, perControl?: any }} [inputs] any because a leaf may be a metric or an `unavailable:` string */
function decisionMetrics({ tuning = recall(4, 5, ['d5']), holdout = recall(1, 2, ['d9']), perPairReview = 2, perControl = 1 } = {}) {
  return { tuning: { pairRecall: tuning }, holdout: { pairRecall: holdout }, overall: { falsePositives: { perPairReview, perControl } } };
}

test('new behaviour: the target is met exactly at every threshold', () => {
  const decision = bench.decideTarget({ target: TARGET, metrics: decisionMetrics() });
  assert.equal(decision.outcome, 'met');
  assert.deepEqual(decision.gaps, []);
});

test('new behaviour: the target returns gaps naming each missed threshold and the missed defect ids', () => {
  const decision = bench.decideTarget({ target: TARGET, metrics: decisionMetrics({
    tuning: recall(2, 3, ['d3']), holdout: recall(1, 4, ['d5', 'd6', 'd7']), perPairReview: 2.5, perControl: 1.5,
  }) });
  assert.equal(decision.outcome, 'gaps');
  assert.equal(decision.gaps.length, 4);
  const named = (key) => decision.gaps.find((gap) => gap.includes(key));
  assert.match(named('tuningPairRecall'), /d3/);
  assert.match(named('holdoutPairRecall'), /d5.*d6.*d7/);
  assert.ok(named('maxFalsePositivesPerPair'));
  assert.ok(named('maxFalsePositivesPerControl'));

  const one = bench.decideTarget({ target: TARGET, metrics: decisionMetrics({ perPairReview: 2.01 }) });
  assert.equal(one.outcome, 'gaps');
  assert.equal(one.gaps.length, 1);
  assert.match(one.gaps[0], /maxFalsePositivesPerPair/);
});

test('new behaviour: the target is undecided, naming the cause, when any input is unavailable, even beside a missed threshold', () => {
  const cause = 'unavailable: every holdout defect run is excluded';
  const decision = bench.decideTarget({ target: TARGET, metrics: decisionMetrics({ tuning: recall(1, 5, ['d2']), holdout: cause }) });
  assert.match(decision.outcome, /^undecided: .*every holdout defect run is excluded/);
  assert.deepEqual(decision.gaps, []);
  for (const overrides of [{ tuning: 'unavailable: no tuning runs' }, { perPairReview: 'unavailable: no defect runs' }, { perControl: 'unavailable: no control runs' }]) {
    assert.match(bench.decideTarget({ target: TARGET, metrics: decisionMetrics(overrides) }).outcome, /^undecided: /);
  }
});

test('new behaviour: the score summary names cases, defects and run causes and stays in the operator\'s corpus, holding the metrics and outcome but no source, marker, path, finding or defect summary', () => {
  withScratch((scratch) => {
    const { corpus } = buildScoreCorpus(scratch);
    const text = bench.scoreSummary({ corpus, configuration: 'post' });
    assert.equal(typeof text, 'string');
    for (const present of ['2/3', '1/1', '17160', '3190', 'd3', 'gaps', 'tuning', 'holdout', 'control', 'defect',
      'writers: claude', 'writer claude: primary codex, supplemental claude', 'invalid attempts: 0', 'unresolved cases: none', 'elapsed ms: 450000']) {
      assert.ok(text.includes(present), `the summary must hold ${present}`);
    }
    for (const id of ['t1', 't2', 'c1', 'h1', 'c2']) assert.match(text, new RegExp(`\\b${id}\\b`));
    const absent = [
      CONFIGURATION_SOURCE, MARKER, corpus, scratch, 'cards/', 'manifest.json',
      'unsafe parse', 'parse is unsafe', 'missing guard', 'extra check', 'real leak', 'genuine race', 'spurious',
      'defect summary', 'reason text', 'src/a.js',
    ];
    for (const secret of absent) assert.equal(text.includes(secret), false, `the summary must not hold ${secret}`);
  });
});

// A mixed defect case m1 (its head edits AGENTS.md, a configuration path) joins the hand-worked tuning split.
function mixedSpec() {
  const spec = scoreSpec();
  spec.cases.push({ id: 'm1', kind: 'defect', split: 'tuning', mixed: true, defects: [{ id: 'd5', file: 'src/m.js', summary: 'defect summary five' }] });
  spec.runs.push({ caseId: 'm1', pass: '1',
    primary: { launch: 0, exit: 10, usage: [[100, 10]], findings: [finding('src/m.js', 1, 'mixed bug', 'known:d5')] },
    supplemental: { launch: 0, exit: 20, usage: [200, 20], findings: [] } });
  return spec;
}

test('new behaviour: metrics.clean aggregates every non-mixed case of both splits while tuning keeps the mixed case', () => {
  withScratch((scratch) => {
    const { corpus } = buildScoreCorpus(scratch, mixedSpec());
    const { sheet, metrics } = bench.scoreCorpus({ corpus, configuration: 'post' });
    assert.deepEqual(sheet, []);
    const { tuning, holdout, clean } = present(metrics);
    // Tuning keeps m1: d5 joins the defects and is caught by the primary alone.
    assert.equal(tuning.pairRecall.caught, 3);
    assert.equal(tuning.pairRecall.total, 4);
    assert.deepEqual(tuning.pairRecall.missed, ['d3']);
    assert.equal(tuning.uniqueCatches.primary, 2);
    assert.equal(tuning.tokens.primary, 6710);
    assert.equal(tuning.tokens.supplemental, 10_780);
    assert.equal(holdout.pairRecall.total, 1);
    // Clean is the Split shape over t1, t2, c1, h1 and c2: d1, d2 and d4 caught of d1 to d4; m1 left out.
    assert.equal(clean.pairRecall.caught, 3);
    assert.equal(clean.pairRecall.total, 4);
    assert.equal(clean.pairRecall.value, 3 / 4);
    assert.deepEqual(clean.pairRecall.missed, ['d3']);
    assert.equal(clean.uniqueCatches.primary, 2); // new:race and d4
    assert.equal(clean.uniqueCatches.supplemental, 2); // d2 and new:handle-leak
    assert.equal(clean.newFindings, 2);
    assert.equal(clean.falsePositives.perPairReview, 1); // 1, 2, 1, 0 and 1 over five runs
    assert.equal(clean.falsePositives.perControl, 1);
    assert.equal(clean.wallTimeMs.primary, 70_000); // medians of 60, 100, 80, 30, 70
    assert.equal(clean.wallTimeMs.supplemental, 50_000); // 120, 40, 60, 50, 20
    assert.equal(clean.wallTimeMs.pair, 80_000); // 125, 100, 80, 50, 70
    assert.equal(clean.tokens.primary, 7920);
    assert.equal(clean.tokens.supplemental, 12_430);
    assert.equal(clean.tokens.pair, 20_350);
  });
});

test('new behaviour: the score summary names cases, defects and run causes and stays in the operator\'s corpus, printing the clean aggregate and the mixed-case count and no case source detail', () => {
  withScratch((scratch) => {
    const { corpus } = buildScoreCorpus(scratch, mixedSpec());
    const text = bench.scoreSummary({ corpus, configuration: 'post' });
    assert.match(text, /clean/);
    assert.match(text, /mixed[^\n]*\b1\b/i);
    assert.ok(text.includes('3/4'), 'the summary must hold the clean recall');
    for (const secret of [MARKER, corpus, scratch, 'cards/', 'manifest.json', 'mixed bug', 'defect summary', 'reason text', 'src/m.js', 'AGENTS.md', 'head-era agents']) {
      assert.equal(text.includes(secret), false, `the summary must not hold ${secret}`);
    }
  });
});

function runScoreCli(corpus) {
  return spawnSync(process.execPath, [join(root, 'scripts', 'review-bench.mjs'), 'score', '--corpus', corpus, '--configuration', 'post'], {
    cwd: root, env: { ...process.env }, encoding: 'utf8',
  });
}

test('new behaviour: the score command prints the score summary, which names cases, defects and run causes and stays in the operator\'s corpus, and exits 0 when every finding has a verdict', () => {
  withScratch((scratch) => {
    const { corpus } = buildScoreCorpus(scratch);
    const result = runScoreCli(corpus);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /gaps/);
    assert.match(result.stdout, /17160/);
    assert.equal(result.stdout.includes(scratch), false);
  });
});

test('new behaviour: the score command exits 3 and writes the blind sheet when a finding lacks a verdict', () => {
  withScratch((scratch) => {
    const spec = scoreSpec();
    findRun(spec, 't1').primary.findings[1].ruling = null;
    const { corpus } = buildScoreCorpus(scratch, spec);
    const result = runScoreCli(corpus);
    assert.equal(result.status, 3, result.stderr);
    const sheet = JSON.parse(readFileSync(join(corpus, 'blind-sheet.json'), 'utf8'));
    assert.deepEqual(sheet.map((entry) => entry.caseId), ['t1']);
    assert.deepEqual(sheet[0].findings, [{ file: 'src/b.js', line: 5, summary: 'extra check' }]);
  });
});

// The candidate patch reaches every place the configuration's bytes reach a run: the sealed commits the seats read and
// the extracted tree that supplies `scripts/`.
const patchFor = (path, from, to) => `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-${from}\n+${to}\n`;
const AGENTS_PATCH = patchFor('AGENTS.md', 'CONFIGURATION agents', 'CANDIDATE agents');
const RUNNER_PATCH = patchFor('scripts/review-pair.mjs', '// fake runner', '// candidate runner');

// A world whose manifest adds a `candidate` configuration at the same commit, carrying the patch file `patches/<name>`.
function makeCandidateWorld(scratch, patchText, name = 'candidate.patch') {
  const world = makeWorld(scratch, [{ id: 'case-a' }]);
  mkdirSync(join(world.corpus, 'patches'));
  writeFileSync(join(world.corpus, 'patches', name), patchText);
  const manifestFile = join(world.corpus, 'manifest.json');
  const parsed = JSON.parse(readFileSync(manifestFile, 'utf8'));
  parsed.configurations.push({ id: 'candidate', commit: world.commit, patch: `patches/${name}` });
  writeFileSync(manifestFile, JSON.stringify(parsed));
  return world;
}

const candidateRun = (world, spawn) => ({ ...runOptions(world, 'case-a', spawn), configuration: 'candidate' });

test('new behaviour: sealing applies the candidate patch to both sealed commits and leaves the case files untouched', () => {
  withScratch((scratch, track) => {
    const fixture = buildFixture(scratch);
    const patch = join(scratch, 'candidate.patch');
    writeFileSync(patch, AGENTS_PATCH);
    const { folder, checkout: sealed } = sealCase(sealOptions(scratch, fixture, { patch }));
    track(folder);

    for (const revision of ['HEAD', 'HEAD~1']) {
      assert.equal(gitOk(sealed, 'show', `${revision}:AGENTS.md`), 'CANDIDATE agents');
      assert.equal(gitOk(sealed, 'show', `${revision}:docs/CODING-STANDARDS.md`), 'CONFIGURATION standards');
    }
    assert.equal(gitOk(sealed, 'show', 'HEAD:src/app.txt'), 'head content');
    assert.equal(gitOk(sealed, 'show', 'HEAD~1:src/app.txt'), 'base content');
    assert.equal(gitOk(fixture.configurationRepo, 'show', `${fixture.configuration}:AGENTS.md`), 'CONFIGURATION agents');
  });
});

test('new behaviour: run gives the seats the patched configuration paths and the runner the patched scripts', async () => {
  await withBenchScratch(async (scratch) => {
    const world = makeCandidateWorld(scratch, AGENTS_PATCH + RUNNER_PATCH);
    let seenAgents;
    const fake = fakeSpawn({ write: (call) => { seenAgents = readFileSync(join(call.cwd, 'AGENTS.md'), 'utf8'); defaultOutputs(call); } });
    await bench.runCase(candidateRun(world, fake.spawn));

    assert.equal(fake.calls.length, 1);
    assert.equal(seenAgents, 'CANDIDATE agents\n');
    assert.equal(fake.calls[0].runnerBytes, '// candidate runner\n');
    // The record names the patch and the hash of its bytes.
    const record = JSON.parse(readFileSync(join(world.corpus, 'results', 'candidate', 'case-a', '1', 'run.json'), 'utf8'));
    assert.equal(record.patch, 'patches/candidate.patch');
    assert.equal(record.patchSha256, createHash('sha256').update(AGENTS_PATCH + RUNNER_PATCH).digest('hex'));
  });
});

// The outside-path patch creates a new file, which applies cleanly anywhere, so only the path rule can refuse it.
for (const [label, patchText, cause] of /** @type {Array<[string, string, RegExp]>} */ ([
  ['does not apply', patchFor('AGENTS.md', 'text the configuration never held', 'CANDIDATE agents'), /does not apply/],
  ['touches a path outside the configuration paths and scripts', 'diff --git a/src/extra.txt b/src/extra.txt\nnew file mode 100644\n--- /dev/null\n+++ b/src/extra.txt\n@@ -0,0 +1 @@\n+outside\n', /touches src\/extra\.txt/],
])) {
  test(`new behaviour: a patch that ${label} is refused naming the patch, before any spawn, and check reports it`, async () => {
    await withBenchScratch(async (scratch) => {
      const world = makeCandidateWorld(scratch, patchText, 'bad.patch');
      const fake = fakeSpawn();
      await assert.rejects(bench.runCase(candidateRun(world, fake.spawn)), (error) => error instanceof Error && /bad\.patch/.test(error.message) && cause.test(error.message));
      assert.equal(fake.calls.length, 0);
      assert.equal(existsSync(world.resultFolder('case-a')), false);

      const { refusals } = bench.checkCorpus({ corpus: world.corpus });
      assert.deepEqual(refusals.map((refusal) => refusal.configurationId), ['candidate']);
      assert.match(refusals[0].message, /bad\.patch/);
      assert.match(refusals[0].message, cause);
    });
  });
}
