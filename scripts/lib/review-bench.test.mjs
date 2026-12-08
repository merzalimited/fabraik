// review-bench.test.mjs: the review-pair benchmark's manifest schema and case sealing, over real temporary git
// repositories read back with git. The source fixture has a base commit, a head commit and a post-head fix commit; a
// second, configuration repository holds the configuration commit with distinct bytes for the configuration paths.
//
// Recurring cost: one small source repository per case built in the test, and a sealed repository per sealing, each
// a handful of git subprocesses; no network. Temporary folders sit under the job's worklog folder and each test
// removes its own.
// Removal condition: retire with scripts/lib/review-bench.mjs.

import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { parseManifest, sealCase } from './review-bench.mjs';
import * as benchModule from './review-bench.mjs';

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

test('new behaviour: sealing reads the configuration from the configuration source and never from the case source', () => {
  withScratch((scratch, track) => {
    const fixture = buildFixture(scratch);
    write(fixture.repo, 'AGENTS.md', 'DECOY agents\n');
    write(fixture.repo, 'docs/CODING-STANDARDS.md', 'DECOY standards\n');
    commitAll(fixture.repo, 'decoy configuration');
    const sealed = sealCase(sealOptions(scratch, fixture));
    track(sealed);

    for (const commit of gitOk(sealed, 'rev-list', '--all').split('\n')) {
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

// S2: check, run, collection, leak scan and parallel safety. The module functions are reached through the namespace so a
// missing export fails its own test. Signatures these tests fix:
//   bench.checkCorpus({ corpus }) -> { refusals: [{ caseId, configurationId, message }] }   (seals each case dry)
//   bench.runCase({ corpus, configuration, case, pass, spawn }) -> Promise<{ resultFolder, exitStatus, flag }>
//     spawn(command, args, { cwd, env }) -> Promise<{ status }>; flag is null, `contaminated: <kind>` or
//     `leak-check unavailable: <cause>`; the attempt folder is copied to <resultFolder>/attempt/.
//   bench.scanTranscripts({ files, leakMarkers, corpus, source }) -> same flag values.
// Configuration commits resolve in the manifest's `configurationSource` repository and case trees in the case's `source`.

// The S2 functions are not exported yet, so the namespace is typed loosely: each test fails by its own TypeError.
const bench = /** @type {Record<string, any>} */ (benchModule); // any because the S2 exports do not exist yet

const HERDR_VARIABLES = { HC_TERMINAL_ID: 'terminal-1', CODEX_THREAD_ID: 'thread-1', HERDR_PANE_ID: 'pane-1', HERDR_SOCKET_PATH: '/x/herdr.sock' };

const CLI_RUNNER = `import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const args = process.argv.slice(2);
const card = readFileSync(args[args.indexOf('--card') + 1], 'utf8');
const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).trim();
const dir = '.claude/worklog/' + branch + '-cross-review/bench/codex';
mkdirSync(dir, { recursive: true });
writeFileSync(dir + '/events.jsonl', JSON.stringify({ card }) + '\\n');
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
// `{ id, kind, head, card, leakMarkers }` overrides, `head: 'touching'` choosing a head whose diff touches a
// configuration path. Returns the corpus folder and what the tests compare against.
function makeWorld(scratch, cases, runner = '// fake runner\n') {
  mkdirSync(join(scratch, 'world-src'));
  const fixture = buildFixture(join(scratch, 'world-src'));
  write(fixture.configurationRepo, 'scripts/review-pair.mjs', runner);
  const commit = commitAll(fixture.configurationRepo, 'runner');
  gitOk(fixture.repo, 'checkout', '-q', '-b', 'side', fixture.base);
  write(fixture.repo, 'AGENTS.md', 'case-era agents changed\n');
  const touchingHead = commitAll(fixture.repo, 'touches configuration');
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
/** @param {{ onCall?: (call: object) => void, write?: (call: { cwd: string, card: string }) => void, hold?: { arrive(): Promise<void> } | null }} [options] */
function fakeSpawn({ onCall = () => {}, write = defaultOutputs, hold = null } = {}) {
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
    return { status: 0 };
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

const runOptions = (world, caseId, spawn, pass = '1') => ({ corpus: world.corpus, configuration: 'post', case: caseId, pass, spawn });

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
    assert.match(refusals.find((refusal) => refusal.caseId === 'touchy').message, /configuration path/i);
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
    const fake = fakeSpawn();
    const outcome = await bench.runCase(runOptions(world, 'case-b', fake.spawn));

    assert.equal(fake.calls.length, 1);
    const [call] = fake.calls;
    assert.equal(call.command, process.execPath);
    assert.equal(basename(call.args[0]), 'review-pair.mjs');
    assert.equal(call.runnerBytes, '// the configuration runner bytes\n');
    assert.equal(flagValue(call.args, '--settled'), 'none');
    assert.equal(flagValue(call.args, '--pending'), 'none');
    assert.equal(flagValue(call.args, '--attempt'), 'bench');
    assert.equal(flagValue(call.args, '--issue'), '2');
    assert.equal(call.card, 'Card for case-b.\n');
    assert.notEqual(call.plan.trim(), '');
    // The cwd was the sealed repository, a case's own two-commit repository, outside the corpus.
    assert.equal(call.cwd.startsWith(scratch), true);
    assert.equal(call.cwd.startsWith(world.corpus), false);
    assert.equal(outcome.exitStatus, 0);
    assert.equal(outcome.flag, null);
    assert.equal(outcome.resultFolder, world.resultFolder('case-b'));
    // The child environment carries none of the Herdr-launch variables, whatever the parent holds.
    assert.equal(typeof call.env.PATH, 'string');
    for (const name of Object.keys(call.env)) {
      assert.equal(name === 'HC_TERMINAL_ID' || name === 'CODEX_THREAD_ID' || name.startsWith('HERDR_'), false, `${name} must be removed`);
    }
    // Outputs land in the reserved result folder, and the temporary folders are gone.
    assert.match(readFileSync(join(world.resultFolder('case-b'), 'attempt', 'codex', 'events.jsonl'), 'utf8'), /Card for case-b/);
    assert.equal(existsSync(call.cwd), false);
    assert.equal(existsSync(dirname(call.args[0])), false);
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
    assert.match(outcome.flag, /^leak-check unavailable: .*sess-missing/);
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
    assert.match(scan([clean, join(scratch, 'absent.txt')]), /^leak-check unavailable: .*absent\.txt/);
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
      const names = filesUnder(world.resultFolder(id));
      assert.deepEqual(names, [join('attempt', 'codex', 'events.jsonl')]);
      const text = readFileSync(join(world.resultFolder(id), names[0]), 'utf8');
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
    assert.deepEqual(filesUnder(world.resultFolder('case-a')), [join('attempt', 'codex', 'events.jsonl')]);
  });
});

function runCli(world, invoker, caseId) {
  return spawnSync(process.execPath, [join(root, 'scripts', 'review-bench.mjs'), 'run', '--corpus', world.corpus, '--configuration', 'post', '--case', caseId, '--pass', '1'], {
    cwd: invoker, env: { ...process.env }, encoding: 'utf8',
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
