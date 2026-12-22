// lane-fabraik.test.mjs — Fabraik's own lane tests, kept out of the shared manifest: the pages the retired hand lists
// named are instructions under the lane engine's instruction graph, in Fabraik's tree and in a fresh install; Fabraik's
// gate is the starter gate; Fabraik's lane policy, read from the working tree, caps each review asset at 1 MiB; and
// Fabraik's direct route, under its own lane policy, admits only a settings save or a setting-only seat change, judged
// by the lane engine on main.
//
// The two lists below are the oracle, copied verbatim from the helpers the lane engine replaced:
// `scripts/lib/docs-route.mjs` (INSTRUCTION_DOCUMENTS) and the base's `scripts/lib/init-docs-route.mjs`
// (INSTRUCTION_DOCUMENTS). They are literals here, never imported, so the engine is measured against what the hand
// lists refused, not against itself. The Fabraik case reads the committed tree at HEAD through one `git cat-file
// --batch`, about half a second.
//
// The gate tests are `existing behaviour`, moved from the retired gate helper's tests with their titles kept. Each
// pushes from a scratch clone to a scratch bare remote through the shim: the REAL .githooks/pre-push and
// scripts/gates/pre-push-main, the REAL lane launcher and every module under scripts/lib, and Fabraik's REAL lane
// policy, all committed to the scratch remote's main, so the hook runs the engine and policy main holds. Git's global
// and system config and every inherited GIT_* variable are shut out; the hook finds a fixture ESLint executable and fake
// npm, and runs no script suite. A stderr match keeps its text but for the `lane:` prefix and the engine's reason: a
// path no recognizer claims reads `no recognizer claims it`, a guard path `a guard-floor path`, a page the manifest
// lists is an instruction, and a kind the policy does not take directly `<kind> is not on this repository's direct
// route`.
//
// The seat and manifest fixtures are hand-written, never read from the real seat files or the real manifest: they are
// the oracle, and the real files sit outside the Windows hook lane's reach pattern. The seat wire test makes one real
// push, then commits index entries of a chosen mode and runs the gate on the two commits, because a file's mode and type
// reach the gate only through the commits it reads.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { regionText } from './factory-sync.mjs';
import { starterIndex } from './init-documents.mjs';
import { starterDirectDocsGate } from './init-project-files.mjs';
import { classify } from './lane/classify.mjs';
import { instructionSet } from './lane/instructions.mjs';
import { parsePolicy } from './lane/policy.mjs';
import { fixtureShell } from './posix-shell.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const SHELL = fixtureShell();
const NO_SHELL = 'a POSIX shell is required: install Git for Windows';

// docs-route.mjs, INSTRUCTION_DOCUMENTS, the Fabraik hand list.
const FABRAIK_LIST = [
  'docs/CODING-STANDARDS.md',
  'docs/TESTING-STRATEGY.md',
  'docs/DESIGN-SYSTEM.md',
  'docs/DESIGN-SYSTEM-SITE.md',
  'docs/DESIGN-SYSTEM-HERDR.md',
  'docs/DESIGN-SYSTEM-VIEWS.md',
  'docs/ISSUE-TRACKER.md',
  'docs/LOCAL-CI.md',
  'docs/DOCS-CREDENTIAL.md',
];

// init-docs-route.mjs at 7b20b07c, INSTRUCTION_DOCUMENTS, the adopter hand list.
const INIT_LIST = [
  'docs/CODING-STANDARDS.md',
  'docs/TESTING-STRATEGY.md',
  'docs/DESIGN-SYSTEM.md',
  'docs/ISSUE-TRACKER.md',
  'docs/LOCAL-CI.md',
  'docs/packs/cli-infra.md',
  'docs/packs/ui-web.md',
  'docs/packs/api-data.md',
  'docs/packs/typescript.md',
  'docs/packs/python.md',
];
const PACK_NAMES = ['cli-infra', 'ui-web', 'api-data', 'typescript', 'python'];

const fold = (path) => path.normalize('NFC').toLowerCase();

function policyOf(prose, instructionRoots) {
  return parsePolicy(
    `${JSON.stringify({ schema: 1, direct: [], settingsSave: 'render', assets: ['docs/'], reviewAssets: [], prose, releaseNotes: [], instructionRoots, citations: [] }, null, 2)}\n`,
  );
}

function git(args, input) {
  const result = spawnSync('git', args, { cwd: ROOT, input, maxBuffer: 512 * 1024 * 1024 });
  assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout;
}

// The text of each named path at HEAD, from one `git cat-file --batch`; a path that is no blob is absent.
function textsAtHead(paths) {
  const out = git(['cat-file', '--batch'], paths.map((path) => `HEAD:${path}\n`).join(''));
  const texts = new Map();
  let offset = 0;
  for (const path of paths) {
    const end = out.indexOf('\n', offset);
    const [, type, size] = out.subarray(offset, end).toString().split(' ');
    if (type !== 'blob') {
      offset = end + 1;
      continue;
    }
    texts.set(path, out.subarray(end + 1, end + 1 + Number(size)).toString());
    offset = end + 1 + Number(size) + 1;
  }
  return texts;
}

// new behaviour
test("ANTI-REGRESSION lane: every page the retired hand lists named is an instruction in Fabraik's tree and in a fresh install", () => {
  const names = git(['ls-tree', '-r', '-z', '--name-only', 'HEAD']).toString().split('\0').filter(Boolean);
  const readable = names.filter((path) => /\.(?:md|txt|ya?ml|toml)$/.test(path));
  const manifestPath = '.agents/factory-manifest.json';
  const texts = textsAtHead([...readable, manifestPath]);
  const manifestPaths = JSON.parse(texts.get(manifestPath) ?? '').entries.map(({ path }) => path);
  const fabraik = instructionSet({
    paths: names,
    readText: (path) => texts.get(path) ?? null,
    manifestPaths,
    policy: policyOf(['docs/', 'README.md', 'GLOSSARY.md'], []),
  });
  for (const path of FABRAIK_LIST) {
    assert.ok(fabraik.has(fold(path)), `Fabraik's tree reaches ${path}, which the retired hand list refused`);
  }

  const answers = { userInterface: true, packs: PACK_NAMES };
  const files = new Map([
    ['AGENTS.md', regionText(readFileSync(new URL('../../src/AGENTS.md', import.meta.url), 'utf8'), 'AGENTS.md')],
    ['docs/README.md', starterIndex(answers)],
    ...['GLOSSARY.md', 'docs/packs/notes/extra.md', 'docs/packs/README.md', ...INIT_LIST].map((path) => /** @type {[string, string]} */ ([path, ''])),
  ]);
  const fresh = instructionSet({
    paths: [...files.keys()],
    readText: (path) => files.get(path) ?? null,
    manifestPaths: ['AGENTS.md'],
    policy: policyOf(['docs/', 'README.md', 'GLOSSARY.md'], ['docs/LOCAL-CI.md']),
  });
  for (const path of ['GLOSSARY.md', ...INIT_LIST, ...PACK_NAMES.map((name) => `docs/packs/${name}.md`)]) {
    assert.ok(fresh.has(fold(path)), `a fresh install reaches ${path}, which the retired hand list refused`);
  }
  for (const path of ['docs/packs/notes/extra.md', 'docs/packs/README.md']) {
    assert.equal(fresh.has(fold(path)), false, `a fresh install reaches ${path} through no instruction, as the hand list admitted it`);
  }
});

// new behaviour
test("lane: Fabraik's gate is the starter gate run on the engine at its source", () => {
  const starter = starterDirectDocsGate();
  const expected = starter.replace('exec node scripts/lane.mjs', 'exec node src/scripts/lane.mjs');
  assert.notEqual(expected, starter, 'the starter gate runs the engine at scripts/lane.mjs');
  assert.equal(readFileSync(join(ROOT, 'scripts/gates/pre-push-main'), 'utf8'), expected);
});

// new behaviour: the policy is absent at the job base; the oracle is the 1 MiB cap the plan fixes, 1048576 bytes.
test("ANTI-REGRESSION lane: Fabraik's lane policy caps each review asset at 1 MiB, and one byte over at a review-asset path is code", () => {
  const MIB = 1048576;
  const policy = parsePolicy(readFileSync(join(ROOT, '.agents/lane-policy.json'), 'utf8'));
  assert.ok(policy.reviewAssets.length > 0, 'the policy names review assets');
  const oversized = Buffer.alloc(MIB + 1);
  const context = {
    readBlob: () => oversized,
    instructionChain: () => null,
    manifestAt: () => ({ entries: [] }),
    foldCollision: () => false,
    settingsAt: () => undefined,
    entryAt: () => undefined,
  };
  for (const { path, maxBytes } of policy.reviewAssets) {
    assert.equal(maxBytes, MIB, path);
    const diff = { base: '1'.repeat(40), head: '3'.repeat(40), entries: [{ status: 'A', oldMode: '000000', newMode: '100644', oldId: '0'.repeat(40), newId: '4'.repeat(40), path }] };
    const result = classify({ diffs: [diff, diff], policy, context });
    assert.deepEqual({ lane: result.lane, route: result.route, direct: result.direct }, { lane: 'code', route: 'code', direct: false }, path);
    assert.ok(result.reasons.some((reason) => reason.path === path && reason.reason === `larger than its review cap of ${MIB} bytes`), JSON.stringify(result.reasons));
  }
});

// ---- Fabraik's direct route, through the hook and the gate on a scratch remote's main ----

const MANIFEST_PATH = '.agents/factory-manifest.json';
const SETTINGS_PATH = '.agents/factory-settings.json';
const SOURCE_ROOT = 'src/';
const CLAUDE_SEAT = '.claude/agents/explorer.md';
const CODEX_SEAT = '.codex/agents/explorer.toml';
const NOT_DIRECT = "prose is not on this repository's direct route";

// The seat repeats a setting line outside its settings block, where it is instruction text.
const CLAUDE = [
  '---',
  'name: explorer',
  'description: Locates code and judges nothing.',
  'model: sonnet',
  'effort: low',
  'maxTurns: 20',
  'permissionMode: plan',
  'tools: Read, Glob, Grep',
  'color: blue',
  '---',
  'Locate the code; judge nothing.',
  'model: sonnet',
  '',
];

const text = (lines) => lines.join('\n');

/** `lines` with the first `line` replaced by `replacement`; none removes it. */
function edited(lines, line, replacement = []) {
  const at = lines.indexOf(line);
  assert.notEqual(at, -1, `the fixture has no line ${JSON.stringify(line)}`);
  return lines.toSpliced(at, 1, ...replacement);
}

const CLAUDE_RETUNED = edited(CLAUDE, 'maxTurns: 20', ['maxTurns: 40']);

/** @type {(hashes?: Record<string, string>) => string} */
const manifestText = (hashes = {}) => `${JSON.stringify({
  canonical: 'owner/canonical',
  adopters: ['owner/adopter'],
  entries: [
    { path: CLAUDE_SEAT, sha256: hashes[CLAUDE_SEAT] ?? 'a'.repeat(64) },
    { path: CODEX_SEAT, sha256: hashes[CODEX_SEAT] ?? 'b'.repeat(64) },
    { path: 'docs/shared-guide.md', sha256: hashes['docs/shared-guide.md'] ?? 'c'.repeat(64) },
  ],
}, null, 2)}\n`;

const CLAUDE_REHASHED = manifestText({ [CLAUDE_SEAT]: 'd'.repeat(64) });

// The manifest's own hash definition, over ASCII fixtures.
const sha256 = (content) => createHash('sha256').update(content).digest('hex');

/** Index entries for the Claude seat and its source set to `lines`, with the manifest recording their hash. */
function recordedSeat(lines) {
  return [
    { path: CLAUDE_SEAT, mode: '100644', content: text(lines) },
    { path: `${SOURCE_ROOT}${CLAUDE_SEAT}`, mode: '100644', content: text(lines) },
    { path: MANIFEST_PATH, mode: '100644', content: manifestText({ [CLAUDE_SEAT]: sha256(text(lines)) }) },
  ];
}

// Hand-written settings texts. The base waits at on-screen with plan approval off, so always or plan approval on is a
// Tier 2 tightening and when-needed a Tier 3 loosening.
const settingsText = (settings = {}) => `${JSON.stringify({ version: 1, seats: {}, waitForOwner: 'on-screen', planApproval: false, ...settings }, null, 2)}\n`;
const settingsEntry = (content) => ({ path: SETTINGS_PATH, mode: '100644', content });
// The seed holds no settings file, so waitForOwner already reads as always and turning plan approval on is a Tier 2
// tightening; `settings` adds further keys.
const settingsSave = (settings = {}) => settingsEntry(settingsText({ waitForOwner: 'always', planApproval: true, ...settings }));

function executable(path, source) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, source);
  chmodSync(path, 0o755);
}

/** Copies the lane launcher and every module under src/scripts/lib, with Fabraik's lane policy, into `repo` under src/scripts; no test file. */
function copyEngine(repo) {
  writeFileSync(join(repo, 'src/scripts/lane.mjs'), readFileSync(join(ROOT, 'src/scripts/lane.mjs')));
  for (const name of readdirSync(join(ROOT, 'src/scripts/lib'))) {
    if (name.endsWith('.mjs') && !name.endsWith('.test.mjs')) writeFileSync(join(repo, 'src/scripts/lib', name), readFileSync(join(ROOT, 'src/scripts/lib', name)));
  }
  cpSync(join(ROOT, 'src/scripts/lib/lane'), join(repo, 'src/scripts/lib/lane'), { recursive: true });
  writeFileSync(join(repo, '.agents/lane-policy.json'), readFileSync(join(ROOT, '.agents/lane-policy.json')));
}

function withScratchRemote(fn) {
  // realpathSync(tmpdir()): on macOS os.tmpdir() is a symlink, and the CLI's run-directly check
  // compares its own resolved URL with the path it was invoked by.
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'lane-fabraik-'));
  try {
    const bin = join(root, 'bin');
    executable(join(bin, 'npm'), '#!/bin/sh\nexit 0\n');
    executable(join(root, 'node_modules', '.bin', 'eslint'), '#!/bin/sh\nexit 0\n');
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(GIT_.*|NODE_TEST_CONTEXT|PATH)$/i.test(key)));
    Object.assign(env, {
      PATH: `${bin}${delimiter}${process.env.PATH}`,
      HOME: root,
      GIT_CONFIG_GLOBAL: join(root, 'gitconfig'),
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@test.dev',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@test.dev',
    });
    const remote = join(root, 'remote.git');
    const repo = join(root, 'repo');
    const run = (cwd, args, input) => spawnSync('git', args, { cwd, encoding: 'utf8', env, input });
    const ok = (cwd, args, input) => {
      const result = run(cwd, args, input);
      assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
      return result.stdout.trim();
    };

    ok(root, ['init', '-q', '--bare', '-b', 'main', remote]);
    ok(root, ['init', '-q', '-b', 'main', repo]);
    executable(join(repo, '.githooks/pre-push'), readFileSync(join(ROOT, '.githooks/pre-push'), 'utf8'));
    executable(join(repo, 'scripts/gates/pre-push-main'), readFileSync(join(ROOT, 'scripts/gates/pre-push-main'), 'utf8'));
    mkdirSync(join(repo, 'src/scripts/lib'), { recursive: true });
    mkdirSync(join(repo, '.agents'));
    copyEngine(repo);
    // A fixture manifest: the real one sits outside the Windows hook lane's reach pattern.
    writeFileSync(join(repo, MANIFEST_PATH), manifestText());
    for (const seat of [CLAUDE_SEAT, `${SOURCE_ROOT}${CLAUDE_SEAT}`]) {
      mkdirSync(join(repo, dirname(seat)), { recursive: true });
      writeFileSync(join(repo, seat), text(CLAUDE));
    }
    ok(repo, ['add', '-A']);
    ok(repo, ['commit', '-q', '-m', 'seed']);
    ok(repo, ['remote', 'add', 'origin', remote]);
    // Seeded before the hook is armed: creating main is never the gate's route.
    ok(repo, ['push', '-q', 'origin', 'HEAD:main']);
    ok(repo, ['config', 'core.hooksPath', '.githooks']);

    const commit = (paths) => {
      for (const path of paths) {
        mkdirSync(dirname(join(repo, path)), { recursive: true });
        writeFileSync(join(repo, path), `${path}\n`);
      }
      ok(repo, ['add', '-A']);
      ok(repo, ['commit', '-q', '-m', paths.join(' ')]);
      return ok(repo, ['rev-parse', 'HEAD']);
    };
    // Entries go straight into the index, so a mode the platform cannot create on disk still commits; a null content
    // deletes the path.
    const commitEntries = (entries) => {
      for (const { path, mode, content } of entries) {
        if (content === null) {
          ok(repo, ['update-index', '--force-remove', path]);
          continue;
        }
        const oid = ok(repo, ['hash-object', '-w', '--stdin'], content);
        ok(repo, ['update-index', '--add', '--cacheinfo', `${mode},${oid},${path}`]);
      }
      ok(repo, ['commit', '-q', '-m', entries.map(({ path }) => path).join(' ')]);
      return ok(repo, ['rev-parse', 'HEAD']);
    };
    fn({
      commit,
      commitEntries,
      // Stops before committing, so the next commit() records the merge.
      merge: (...args) => ok(repo, ['merge', '-q', '--no-ff', '--no-commit', ...args]),
      gate: (before, after) => {
        assert.ok(SHELL, NO_SHELL);
        return spawnSync(SHELL, ['scripts/gates/pre-push-main', before, after], { cwd: repo, encoding: 'utf8', env });
      },
      push: (...flags) => run(repo, ['push', ...flags, 'origin', 'HEAD:main']),
      remoteMain: () => ok(remote, ['rev-parse', 'main']),
      repo,
      reset: (ref) => ok(repo, ['reset', '-q', '--hard', ref]),
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

// existing behaviour
test('a docs-only push to main is refused with main unchanged', () => {
  withScratchRemote(({ commit, push, remoteMain }) => {
    const before = remoteMain();
    commit(['docs/samples/x.mp4', 'docs/note.md']);
    const result = push();
    assert.notEqual(result.status, 0, result.stderr);
    assert.ok(result.stderr.includes(NOT_DIRECT), result.stderr);
    assert.equal(remoteMain(), before);
  });
});

// existing behaviour
test('a push whose documentation commits cancel out is refused, and so is one that adds a settings save after them although the whole push is that save alone', () => {
  withScratchRemote(({ commit, commitEntries, gate, push, remoteMain, reset }) => {
    commit(['docs/note.md']);
    // Main already holds the document, and how it got there is not under test.
    assert.equal(push('--no-verify').status, 0);
    const before = remoteMain();
    const note = (content) => commitEntries([{ path: 'docs/note.md', mode: '100644', content }]);
    note('edited\n');
    // The second commit restores the bytes commit() wrote, so the two ends of the push do not differ.
    const restored = note('docs/note.md\n');
    // The entries reached the index only, and the gate admits a push only from its checked-out tree.
    reset(restored);
    const cancelled = gate(before, restored);
    assert.notEqual(cancelled.status, 0, 'commits that cancel out are never a settings save');
    assert.equal(cancelled.stdout, '');

    // The whole push is now a settings save, while its documentation commits are not.
    const head = commitEntries([settingsSave()]);
    reset(head);
    const result = push();
    assert.notEqual(result.status, 0, result.stderr);
    assert.ok(result.stderr.includes(NOT_DIRECT), result.stderr);
    assert.equal(remoteMain(), before);
  });
});

// existing behaviour
test('a mixed docs and code push to main is refused', () => {
  withScratchRemote(({ commit, push, remoteMain }) => {
    const before = remoteMain();
    commit(['docs/note.md', 'src/x.js', 'docs/shared-guide.md']);
    const result = push();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /src\/x\.js/);
    // The manifest lists the page, so it is an instruction root.
    assert.match(result.stderr, /docs\/shared-guide\.md: instruction: docs\/shared-guide\.md/);
    // The document passes its own rules: its one reason is that Fabraik takes no prose directly.
    assert.doesNotMatch(result.stderr, new RegExp(`docs/note\\.md: (?!${NOT_DIRECT})`));
    assert.match(result.stderr, /pull request route/);
    assert.equal(remoteMain(), before);
  });
});

// existing behaviour
test('a push whose commits change code and then restore it is refused', () => {
  withScratchRemote(({ commit, push, remoteMain, repo }) => {
    const before = remoteMain();
    commit(['src/x.js']);
    rmSync(join(repo, 'src/x.js'));
    // The second commit stages the removal too, so the two ends of the push differ only in docs/note.md.
    commit(['docs/note.md']);
    const result = push();
    assert.notEqual(result.status, 0, result.stderr);
    assert.equal(result.stderr.split('refused src/x.js:').length - 1, 1, result.stderr);
    assert.match(result.stderr, /pull request route/);
    assert.equal(remoteMain(), before);
  });
});

// existing behaviour
test('a push of a merge is refused with main unchanged whether it drops or keeps main\'s code update', () => {
  withScratchRemote(({ commit, commitEntries, merge, push, remoteMain, reset }) => {
    const seed = remoteMain();
    const update = commit(['src/app.js']);
    // Main gains code by the pull request route, which the hook does not judge.
    assert.equal(push('--no-verify').status, 0);
    reset(seed);
    const side = commitEntries([settingsSave()]);
    reset(side);
    merge('-s', 'ours', update);
    // The merge records a second Tier 2 change, so it too is a settings save against its first parent.
    const further = settingsSave({ supplementalReviewer: { runtime: 'antigravity' } });
    // The entries reached the index only, and the gate admits a push only from its checked-out tree.
    reset(commitEntries([further]));
    // Both commits qualify against their first parent, yet the merge keeps the side's tree and drops main's code.
    const dropped = push();
    assert.notEqual(dropped.status, 0, dropped.stderr);
    assert.ok(dropped.stderr.includes('refused src/app.js: no recognizer claims it.'), dropped.stderr);
    // The settings file passes its own rules; beside the dropped code no recognizer claims the diff that holds both.
    assert.doesNotMatch(dropped.stderr, /refused \.agents\/factory-settings\.json: (?!no recognizer claims it)/);
    assert.equal(remoteMain(), update);
    reset(update);
    merge(side);
    reset(commitEntries([further]));
    // Every introduced commit is judged against every parent: against the side, the kept merge carries main's code.
    const kept = push();
    assert.notEqual(kept.status, 0, kept.stderr);
    assert.ok(kept.stderr.includes('refused src/app.js: no recognizer claims it.'), kept.stderr);
    assert.equal(remoteMain(), update);
  });
});

// existing behaviour
test('a push whose commits change a seat file\'s instructions and then restore them is refused', () => {
  withScratchRemote(({ commitEntries, push, remoteMain, reset }) => {
    const before = remoteMain();
    const pushed = (seat, manifest) => commitEntries([
      { path: CLAUDE_SEAT, mode: '100644', content: seat },
      { path: `${SOURCE_ROOT}${CLAUDE_SEAT}`, mode: '100644', content: seat },
      { path: MANIFEST_PATH, mode: '100644', content: manifest },
    ]);
    pushed(text(edited(CLAUDE, 'Locate the code; judge nothing.', ['Judge the code.'])), manifestText({ [CLAUDE_SEAT]: 'e'.repeat(64) }));
    // The second commit restores the instruction line, so the two ends of the push differ only in the
    // seat's model line and the manifest hash that follows it.
    const head = pushed(text(edited(CLAUDE, 'model: sonnet', ['model: opus'])), CLAUDE_REHASHED);
    // The entries reached the index only, and the gate admits a push only from its checked-out tree.
    reset(head);
    const result = push();
    assert.notEqual(result.status, 0, result.stderr);
    assert.ok(result.stderr.includes(`refused ${CLAUDE_SEAT}: a seat file changed beyond its setting lines.`), result.stderr);
    assert.match(result.stderr, /pull request route/);
    assert.equal(remoteMain(), before);
  });
});

// existing behaviour
test('a push whose commits rewrite the gate and the classifier to admit everything and mark it setting-only is refused by the gate on main', () => {
  withScratchRemote(({ commitEntries, push, remoteMain, reset }) => {
    const before = remoteMain();
    const rewritten = commitEntries([
      { path: 'scripts/gates/pre-push-main', mode: '100755', content: '#!/bin/sh\necho setting-only\nexit 0\n' },
      { path: 'src/scripts/lib/lane/classify.mjs', mode: '100644', content: "console.log('setting-only');\n" },
      { path: MANIFEST_PATH, mode: '100644', content: '{"entries":[]}\n' },
      { path: 'src/x.js', mode: '100644', content: 'src/x.js\n' },
    ]);
    // The entries reached the index only; the pushed checkout must carry the admitting gate too.
    reset(rewritten);
    const result = push();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /refused scripts\/gates\/pre-push-main: a guard-floor path/);
    assert.ok(!(result.stdout + result.stderr).includes('so lint is skipped'), result.stdout + result.stderr);
    assert.equal(remoteMain(), before);
  });
});

// existing behaviour
test('a push whose commit adds a gitlink the working tree marks ignored is refused by its path', () => {
  withScratchRemote(({ commitEntries, push, remoteMain, repo }) => {
    const before = remoteMain();
    commitEntries([
      { path: 'src/sub', mode: '160000', content: 'a gitlink entry\n' },
      { path: 'docs/note.md', mode: '100644', content: 'docs/note.md\n' },
    ]);
    // Untracked, so only the pushing working tree carries it: git reads it for submodule-ignore settings.
    writeFileSync(join(repo, '.gitmodules'), '[submodule "sub"]\n\tpath = src/sub\n\turl = ./sub\n\tignore = all\n');
    const result = push();
    assert.notEqual(result.status, 0, result.stderr);
    assert.match(result.stderr, /refused src\/sub/);
    assert.equal(remoteMain(), before);
  });
});

// existing behaviour
test('a non-fast-forward push to main is refused by the gate', () => {
  withScratchRemote(({ commit, commitEntries, push, remoteMain, reset }) => {
    const seed = remoteMain();
    const admitted = commitEntries([settingsSave()]);
    // The entries reached the index only, and the gate admits a push only from its checked-out tree.
    reset(admitted);
    assert.equal(push().status, 0);
    reset(seed);
    commit(['docs/second.md']);
    // --force gets past git's own non-fast-forward check, so the gate is what refuses.
    const result = push('--force');
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /fast-forward/);
    assert.match(result.stderr, /pull request route/);
    assert.equal(remoteMain(), admitted);
  });
});

// existing behaviour
test('a settings save with a setting-only seat update reaches main, and seat pushes are judged by the pushed commits and their file modes', () => {
  withScratchRemote(({ commitEntries, gate, push, remoteMain, reset }) => {
    const seed = remoteMain();
    const source = `${SOURCE_ROOT}${CLAUDE_SEAT}`;
    const seat = (mode, content = text(CLAUDE_RETUNED)) => ({ path: CLAUDE_SEAT, mode, content });
    const sourceOf = (mode, content = text(CLAUDE_RETUNED)) => ({ path: source, mode, content });
    const pair = (mode, content) => [seat(mode, content), sourceOf(mode, content)];
    const manifest = (mode) => ({ path: MANIFEST_PATH, mode, content: CLAUDE_REHASHED });
    const refusedPair = (result, reason, label) => {
      assert.notEqual(result.status, 0, label);
      for (const path of [CLAUDE_SEAT, source]) {
        assert.ok(result.stderr.includes(`refused ${path}: ${reason}.`), `${label}: ${path} in ${result.stderr}`);
      }
      assert.match(result.stderr, /pull request route/, label);
    };
    const beyondSettings = 'a seat file changed beyond its setting lines';

    // A settings save admits a seat update only where the manifest records the seat's new hash.
    const retuned = commitEntries([...recordedSeat(CLAUDE_RETUNED), settingsSave()]);
    // The entries reached the index only, and the gate admits a push only from its checked-out tree.
    reset(retuned);
    const admitted = push();
    assert.equal(admitted.status, 0, admitted.stderr);
    assert.equal(remoteMain(), retuned);

    reset(seed);
    refusedPair(gate(seed, commitEntries(pair('100644', text(edited(CLAUDE_RETUNED, 'Locate the code; judge nothing.', ['Judge the code.']))))), beyondSettings, 'an instruction line changed in both');

    reset(seed);
    refusedPair(gate(seed, commitEntries(pair('100755'))), beyondSettings, 'an executable seat and source');

    reset(seed);
    refusedPair(gate(seed, commitEntries(pair('120000'))), beyondSettings, 'symlinks whose target text is the retuned seat');

    reset(seed);
    const executableBase = commitEntries(pair('100755', text(CLAUDE)));
    refusedPair(gate(executableBase, commitEntries(pair('100644'))), beyondSettings, 'a seat and source that were executable at the base commit');

    reset(seed);
    refusedPair(gate(seed, commitEntries([seat('100644'), sourceOf('120000')])), 'a seat file whose source and installed copy differ', 'a source that is a symlink whose target text is the retuned seat');

    reset(seed);
    const executableManifest = gate(seed, commitEntries([...pair('100644'), manifest('100755')]));
    assert.notEqual(executableManifest.status, 0);
    assert.match(executableManifest.stderr, /refused \.agents\/factory-manifest\.json: a manifest change beyond the hashes of setting-only seat files/);
    // The seat passes the seat rules; beside the refused manifest no recognizer claims it.
    assert.doesNotMatch(executableManifest.stderr, /explorer\.md: (?!no recognizer claims it)/);
  });
});

// existing behaviour
test('the gate on main prints setting-only only when every pushed commit and the whole push are settings saves, refusing one beside a document or a merge whose whole push drops one', () => {
  withScratchRemote(({ commit, commitEntries, gate, merge, remoteMain, reset }) => {
    const seed = remoteMain();
    const saved = commitEntries([settingsSave(), ...recordedSeat(CLAUDE_RETUNED)]);
    // The entries reached the index only, and the gate admits a push only from its checked-out tree.
    reset(saved);
    const marked = gate(seed, saved);
    assert.equal(marked.status, 0, marked.stderr);
    assert.equal(marked.stdout, 'setting-only\n', 'a settings save with a recorded seat update');

    reset(seed);
    const mixed = commitEntries([settingsSave(), ...recordedSeat(CLAUDE_RETUNED), { path: 'docs/note.md', mode: '100644', content: 'docs/note.md\n' }]);
    reset(mixed);
    const beside = gate(seed, mixed);
    assert.notEqual(beside.status, 0, 'a settings save beside a document');
    assert.equal(beside.stdout, '');

    reset(seed);
    const update = commit(['docs/a.md']);
    reset(seed);
    reset(commitEntries([settingsSave(), ...recordedSeat(CLAUDE_RETUNED)]));
    merge('-s', 'ours', update);
    // The merge keeps its first parent's tree, so each commit is a settings save while the whole push also deletes
    // main's docs/a.md.
    const merged = commitEntries([settingsSave({ supplementalReviewer: { runtime: 'antigravity' } }), ...recordedSeat(edited(CLAUDE, 'maxTurns: 20', ['maxTurns: 60']))]);
    reset(merged);
    const dropped = gate(update, merged);
    assert.notEqual(dropped.status, 0, 'a merge whose commits are settings saves and whose whole push drops a document');
    assert.match(dropped.stderr, /refused docs\/a\.md/);
    assert.equal(dropped.stdout, '');
  });
});

// existing behaviour
test('a settings save with a recorded seat update reaches main without lint', () => {
  withScratchRemote(({ commitEntries, push, remoteMain, reset }) => {
    const head = commitEntries([settingsSave(), ...recordedSeat(CLAUDE_RETUNED)]);
    // The entries reached the index only, and the gate admits a push only from its checked-out tree.
    reset(head);
    const result = push();
    assert.equal(result.status, 0, result.stderr);
    assert.equal(remoteMain(), head);
    const output = result.stdout + result.stderr;
    assert.ok(output.includes('so lint is skipped'), output);
    assert.ok(!output.includes('pre-push: npm run lint'), output);
  });
});

// existing behaviour
test('ANTI-REGRESSION Fabraik gate admits a settings-file-only tightening and a tightening with a valid seat companion', () => {
  withScratchRemote(({ commitEntries, gate, push, remoteMain, reset }) => {
    const base = commitEntries([settingsEntry(settingsText())]);
    reset(base);
    // Main already holds the settings file, and how it got there is not under test.
    assert.equal(push('--no-verify').status, 0);

    const alone = commitEntries([settingsEntry(settingsText({ waitForOwner: 'always' }))]);
    // The entries reached the index only, and the gate admits a push only from its checked-out tree.
    reset(alone);
    const pushed = push();
    assert.equal(pushed.status, 0, `a settings-file-only tightening: ${pushed.stderr}`);
    assert.equal(remoteMain(), alone);
    const output = pushed.stdout + pushed.stderr;
    assert.ok(output.includes('so lint is skipped'), output);
    assert.ok(!output.includes('pre-push: npm run lint'), output);

    reset(base);
    const companion = commitEntries([settingsEntry(settingsText({ planApproval: true })), ...recordedSeat(CLAUDE_RETUNED)]);
    reset(companion);
    const admitted = gate(base, companion);
    assert.equal(admitted.status, 0, `a tightening with a recorded setting-only seat update: ${admitted.stderr}`);
    assert.equal(admitted.stdout, 'setting-only\n');
  });
});

// existing behaviour
test('ANTI-REGRESSION Fabraik gate refuses an ordinary documentation push and a media push', () => {
  withScratchRemote(({ commit, gate, push, remoteMain, reset }) => {
    const seed = remoteMain();
    const settingsOnly = (result, reason, label) => {
      assert.notEqual(result.status, 0, label);
      assert.ok(result.stderr.includes(reason), `${label}: ${result.stderr}`);
      assert.match(result.stderr, /pull request route/, label);
    };
    commit(['docs/note.md']);
    settingsOnly(push(), `refused docs/note.md: ${NOT_DIRECT}.`, 'a documentation push');
    assert.equal(remoteMain(), seed);

    reset(seed);
    settingsOnly(gate(seed, commit(['docs/samples/x.mp4'])), 'refused docs/samples/x.mp4: no recognizer claims it.', 'a media push');
  });
});

// existing behaviour
test("ANTI-REGRESSION Fabraik gate admits a save that retunes only Fabraik's own seats", () => {
  withScratchRemote(({ commit, commitEntries, gate, push, remoteMain, reset }) => {
    const seed = remoteMain();
    const seat = commitEntries(recordedSeat(CLAUDE_RETUNED));
    // The entries reached the index only, and the gate admits a push only from its checked-out tree.
    reset(seat);
    const admitted = gate(seed, seat);
    assert.equal(admitted.status, 0, `a seat-only retune: ${admitted.stderr}`);
    assert.equal(admitted.stdout, 'setting-only\n');
    const pushed = push();
    assert.equal(pushed.status, 0, pushed.stderr);
    assert.equal(remoteMain(), seat);

    reset(seed);
    const retuned = commitEntries(recordedSeat(CLAUDE_RETUNED));
    reset(retuned);
    const mixed = commit(['docs/note.md']);
    const refused = gate(seed, mixed);
    assert.notEqual(refused.status, 0, 'the same seat retune with a documentation file in the push');
    assert.equal(refused.stdout, '');
  });
});

// existing behaviour
test('ANTI-REGRESSION Fabraik gate refuses a loosening, an add-on, an untiered key, a seats change or an invalid companion', () => {
  withScratchRemote(({ commitEntries, gate, reset }) => {
    const base = commitEntries([settingsEntry(settingsText())]);
    const tightened = settingsEntry(settingsText({ waitForOwner: 'always' }));
    const cases = /** @type {[string, { path: string, mode: string, content: string }[]][]} */ ([
      ['a loosening', [settingsEntry(settingsText({ waitForOwner: 'when-needed' }))]],
      ['an add-on', [settingsEntry(settingsText({ greptile: true }))]],
      ['an untiered key', [settingsEntry(settingsText({ jobHistory: true }))]],
      ['a seats change', [settingsEntry(settingsText({ seats: { claude: { explorer: { maxTurns: 40 } } } }))]],
      ['a tightening that makes the settings file executable', [{ ...tightened, mode: '100755' }]],
      // The document passes the documentation rules and is no seat change.
      ['a document beside a tightening', [tightened, { path: 'docs/note.md', mode: '100644', content: 'docs/note.md\n' }]],
      // The seat is recorded with its new hash, so only the seat's changed-lines rule refuses it.
      ['a seat changed beyond its setting lines beside a tightening', [tightened, ...recordedSeat(edited(CLAUDE_RETUNED, 'Locate the code; judge nothing.', ['Judge the code.']))]],
    ]);
    for (const [label, entries] of cases) {
      reset(base);
      const after = commitEntries(entries);
      reset(after);
      const result = gate(base, after);
      assert.notEqual(result.status, 0, label);
      assert.match(result.stderr, /pull request route/, label);
      assert.equal(result.stdout, '', label);
    }
  });
});

// The reader's own refusal of each text would quote the sentinel, and a JSON parser quotes the first ten characters of
// the text, so the check looks for the sentinel's first four. Each text but the first three reads, with its fault
// mended, as a Tier 2 change from the base and to the repaired file. Only a pushed file must be the save's own
// serialization and change a tiered key, so the last five are judged on the after side alone; null deletes the file,
// which reads as waitForOwner falling back to always.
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
  ['a deleted file', null, 'after'],
];

// existing behaviour
test('ANTI-REGRESSION both gates refuse a corrupt settings file without echoing it', () => {
  withScratchRemote(({ commitEntries, gate, reset }) => {
    const base = commitEntries([settingsEntry(settingsText())]);
    for (const [label, corrupt, only] of CORRUPT_SETTINGS) {
      reset(base);
      const after = commitEntries([settingsEntry(corrupt)]);
      reset(base);
      const before = commitEntries([settingsEntry(corrupt)]);
      const repaired = commitEntries([settingsEntry(settingsText({ waitForOwner: 'always' }))]);
      for (const [side, from, to] of [['after', base, after], ['before', before, repaired]].filter(([side]) => (only ?? side) === side)) {
        reset(to);
        const result = gate(from, to);
        const where = `${label} on the ${side} side`;
        assert.notEqual(result.status, 0, where);
        assert.ok(result.stderr.includes(SETTINGS_PATH), `${where}: ${result.stderr}`);
        assert.match(result.stderr, /pull request route/, where);
        assert.ok(!`${result.stdout}${result.stderr}`.includes(SENTINEL.slice(0, 4)), `${where}: ${result.stderr}`);
      }
    }
  });
});

// existing behaviour
test('the gate refuses a push whose content is not the clean checked-out tree', () => {
  withScratchRemote(({ commitEntries, gate, remoteMain, repo, reset }) => {
    const seed = remoteMain();
    const head = commitEntries([settingsSave()]);
    // The entries reached the index only, and the gate admits a push only from its checked-out tree.
    reset(head);
    const admitted = gate(seed, head);
    assert.equal(admitted.status, 0, `the control, the same change pushed as clean HEAD: ${admitted.stderr}`);

    writeFileSync(join(repo, SETTINGS_PATH), 'edited after the commit\n');
    const dirty = gate(seed, head);
    assert.notEqual(dirty.status, 0, 'a tracked file modified after the pushed commit');
    assert.match(dirty.stderr, /uncommitted changes/);
    assert.match(dirty.stderr, /pull request route/);

    reset(seed);
    const notCheckedOut = gate(seed, head);
    assert.notEqual(notCheckedOut.status, 0, 'a pushed commit that is not the checked-out one');
    assert.match(notCheckedOut.stderr, /not the checked-out content/);
    assert.match(notCheckedOut.stderr, /pull request route/);
  });
});
