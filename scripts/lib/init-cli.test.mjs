// init-cli.test.mjs — the wire proofs of the install command, scripts/fabraik.mjs.
// Run: node --test scripts/lib/init-cli.test.mjs   (or `npm run test:scripts`)
//
// runInit, the validator and the board check are each proven in process elsewhere; nothing there proves the command
// is WIRED to them. It could ask a question beside an answers file, replace an answers file it cannot read with
// answers of its own, or drop the exit code, and every other test would stay green. Only the real process can show
// that, so these start it, with standard input closed, against this repository as the copy installed from, a scratch
// repository as the target and a stand-in `gh` reached through `BOARD_TOOLKIT_GH`. The oracles are the installed
// manifest check (verifyManifest of factory-sync.mjs), the size on disk of the manual the install left, and the tree
// of the target before and after a run. The environment's home folder is a seeded fake one holding a sentinel line in
// its instruction files: an install must leave that folder as it was and copy the sentinel into no file of the target.
//
// Price tag: real CLI starts against scratch repositories, including fresh installs of every shared file.
// Repeated runs reuse their target to observe preservation. No test reaches GitHub.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { ROUTING_FIELD, ROUTING_OPTIONS, STATUS_OPTIONS } from './board-config.mjs';
import { validReleaseTag } from './fabraik-release.mjs';
import { sourcePath } from './factory-commit.mjs';
import { gitEnvironment, parseManifest, regionText, verifyManifest } from './factory-sync.mjs';
import { releaseFetchPreload } from '../integration/init-fixture.mjs';
import { parseAnswers } from './init-answers.mjs';
import { runInit } from './init.mjs';
import { installFakeGh } from './fake-gh.mjs';

const CANONICAL = 'zaingulel/fabraik';
const PUBLIC = 'merzalimited/fabraik';
const MANIFEST = '.agents/factory-manifest.json';
const SOURCE_TAG = 'v0.0.0-fixture.1';
const SOURCE = fileURLToPath(new URL('../..', import.meta.url));
const BOARD = { owner: 'octocat', ownerType: 'user', repository: 'widgets', project: 7 };
const ANSWERS = { version: 1, runtimes: ['claude', 'codex'], crossFamilyReview: true, gemini: false, board: BOARD, greptile: false, herdr: false, docsSite: 'off', userInterface: false, webInterface: false, codingStandards: 'starter', testingStrategy: 'starter' };
const MEASUREMENT = /^AGENTS\.md is (\d+) bytes of the 32768 the installed test and Codex allow \(the shared section is \d+\)\. Keep your own part a short index that points to other documents\.$/m;
const USAGE = /^usage: /m;
const NO_TERMINAL = 'No terminal is attached to confirm these settings, and --yes was not given, so nothing was written to the repository and no board was created. Read the settings above, then run again with --yes to accept them.';
// What the first question at the terminal begins with.
const QUESTION = /Which do you have/;
// A line seeded into the instruction files of the fake home; it must reach no file of an install.
const SENTINEL = 'SENTINEL-PERSONAL-INSTRUCTION-7f3a91c2 never belongs in a repository';
// The files each runtime owns in an install, which exist exactly where that runtime is named.
const RUNTIME_FILES = { claude: ['CLAUDE.md', '.claude/agents/reviewer.md'], codex: ['.codex/agents/reviewer.toml'] };

// Only the read of the board is answered, with the project the answers name, and the reads of the release a tagged
// source is proven through, from the replies file FAKE_RELEASE names, keyed by the whole call line and served only
// for that exact line, so an extra or repeated argument is refused. The asset file a verify-asset call names is
// checked at run time (an absolute path ending /fabraik-release.json whose bytes hash to the digest its reply holds),
// and logged as <asset>. Anything else fails the stand-in loud, and every call is logged, so a test can say how often
// GitHub was asked.
const fakeGh = installFakeGh('fabraik-init-cli-', `#!/usr/bin/env node
const { appendFileSync, existsSync, readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { isAbsolute } = require('node:path');
const args = process.argv.slice(2);
const asset = args[0] === 'release' && args[1] === 'verify-asset' && isAbsolute(args[3] ?? '') && /[\\\\/]fabraik-release\\.json$/.test(args[3]) ? args[3] : null;
const line = (asset === null ? args : args.map((arg, at) => at === 3 ? '<asset>' : arg)).join(' ');
appendFileSync(process.env.FAKE_RELEASE_CALLS, JSON.stringify({ gh: line }) + '\\n');
const replies = process.env.FAKE_RELEASE && existsSync(process.env.FAKE_RELEASE) ? JSON.parse(readFileSync(process.env.FAKE_RELEASE, 'utf8')) : {};
if (args[0] === 'api' && args[1] === 'graphql') {
  process.stdout.write(process.env.FAKE_BOARD);
} else if (asset !== null && Object.hasOwn(replies, line)) {
  if (createHash('sha256').update(readFileSync(asset)).digest('hex') !== replies[line]) {
    process.stderr.write('asset digest differs from the attested digest');
    process.exitCode = 2;
  }
} else if (Object.hasOwn(replies, line)) {
  process.stdout.write(replies[line]);
} else {
  process.stderr.write('unexpected gh invocation: ' + args.join(' '));
  process.exitCode = 2;
}
`);
after(() => fakeGh.cleanup());

const boardField = (id, name, options) => ({ id, name, dataType: 'SINGLE_SELECT', options: options.map((option, at) => ({ id: `${id}_${at}`, name: option })) });
const BOARD_FIELDS = [boardField('PVTSSF_status', 'Status', STATUS_OPTIONS), boardField('PVTSSF_routing', ROUTING_FIELD, ROUTING_OPTIONS)];
const FAKE_BOARD = JSON.stringify({
  data: { user: { login: BOARD.owner, projectV2: { id: 'PVT_board', number: BOARD.project, closed: false, fields: { totalCount: BOARD_FIELDS.length, nodes: BOARD_FIELDS } } } },
});

// The exact gh call lines the release contract makes (scripts/lib/fabraik-release.mjs), restated here as the oracle.
const releaseCallLine = (endpoint, ...headers) => ['api', `repos/${CANONICAL}/releases${endpoint.startsWith('?') ? '' : '/'}${endpoint}`, '--hostname', 'github.com', '--method', 'GET', '-H', 'X-GitHub-Api-Version: 2026-03-10', ...headers.flatMap((header) => ['-H', header])].join(' ');
const tagCall = (tag) => releaseCallLine(`tags/${tag}`);
const assetCall = (id) => releaseCallLine(`assets/${id}`, 'Accept: application/octet-stream');
const PUBLIC_API = 'https://api.github.com/repos/merzalimited/fabraik/releases';
const catalogPage = (page) => `${PUBLIC_API}?per_page=100&page=${page}`;

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
// The public and legacy transports have distinct immutable release and asset identifiers.
function releaseFixture(manifest, files, tag, id, assetId, publishedAt = '2026-01-01T00:00:00Z') {
  const { canonical } = manifest;
  const api = `https://api.github.com/repos/${canonical}/releases`;
  const bytes = JSON.stringify({ format: 1, tag, renderer: 1, decisions: ['Keep customer files.'], requiredSettings: [], manifest, files });
  const receipt = { tag, id, assetId, digest: `sha256:${hash(bytes)}` };
  const metadata = {
    id, url: `${api}/${id}`, tag_name: tag, draft: false, prerelease: tag.includes('-'), immutable: true, published_at: publishedAt,
    assets: [{ id: assetId, url: `${api}/assets/${assetId}`, name: 'fabraik-release.json', state: 'uploaded', size: Buffer.byteLength(bytes), digest: receipt.digest }],
  };
  return { tag, manifest, files, bytes, metadata, receipt };
}

// The two attestation calls of a release, as gh lines: the verify reply, and the verify-asset digest the asset file must hash to.
const verifyLine = ({ manifest: { canonical }, tag }) => ['release', 'verify', tag, '--repo', `github.com/${canonical}`, '--format', 'json'].join(' ');
const verifyAssetLine = ({ manifest: { canonical }, tag }) => ['release', 'verify-asset', tag, '<asset>', '--repo', `github.com/${canonical}`].join(' ');
function attestReplies(release, commit = release.commit ?? 'a'.repeat(40)) {
  const subject = [{ uri: `pkg:github/${release.manifest.canonical}@${release.tag}`, digest: { sha1: commit } }];
  return { [verifyLine(release)]: JSON.stringify({ attestation: {}, verificationResult: { statement: { subject } } }), [verifyAssetLine(release)]: hash(release.bytes) };
}
function legacyReplies(release) {
  return { [tagCall(release.tag)]: JSON.stringify(release.metadata), [assetCall(release.receipt.assetId)]: release.bytes };
}
const publicTag = (tag) => `${PUBLIC_API}/tags/${tag}`;
const publicAsset = (id) => `${PUBLIC_API}/assets/${id}`;
function publicReplies(release) {
  return { [publicTag(release.tag)]: { body: JSON.stringify(release.metadata) }, [publicAsset(release.receipt.assetId)]: { body: release.bytes } };
}
const gh = (call) => ({ gh: call });
const publicGet = (url, asset = false) => ({
  fetch: { url, method: 'GET', credentials: 'omit', redirect: asset ? 'manual' : 'error',
    headers: { accept: asset ? 'application/octet-stream' : 'application/vnd.github+json', 'x-github-api-version': '2026-03-10' } },
});
// A release's reads in order: verify, metadata, asset and, once the digest holds, verify-asset. A refusal stops before the last.
const legacyRefusal = (release) => [gh(verifyLine(release)), gh(tagCall(release.tag)), gh(assetCall(release.receipt.assetId))];
const legacyProof = (release) => [...legacyRefusal(release), gh(verifyAssetLine(release))];
const publicRefusal = (release) => [gh(verifyLine(release)), publicGet(publicTag(release.tag)), publicGet(publicAsset(release.receipt.assetId), true)];
const publicProof = (release) => [...publicRefusal(release), gh(verifyAssetLine(release))];

// Build synthetic payloads from the tagged fixture's manifest and the sources it tracks under src/. The identity of an ordinary
// checkout comes from that same tagged manifest, including after the public distribution acquires its first tag.
function sourceRelease(source, env) {
  /** @param {string[]} args */
  const git = (...args) => {
    const result = spawnSync('git', ['-C', source, ...args], { encoding: 'utf8', env });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  const tags = git('tag', '--no-column', '--points-at', 'HEAD').split('\n').filter(validReleaseTag);
  if (tags.length !== 1) return undefined;
  const [tag] = tags;
  const { canonical, entries } = parseManifest(git('show', `${tag}:${MANIFEST}`), 'tagged manifest');
  const files = entries.map(({ path, region }) => {
    const data = readFileSync(join(source, sourcePath(path)));
    return { path, base64: (region === undefined ? data : Buffer.from(regionText(data.toString('utf8'), path))).toString('base64') };
  });
  const [id, assetId] = canonical === PUBLIC ? [31, 310] : [10, 100];
  return { ...releaseFixture({ canonical, entries }, files, tag, id, assetId), commit: git('rev-parse', `${tag}^{commit}`).trim() };
}

// An empty repository to install into, and a way to start the command against it with standard input closed. The
// environment keeps the Git configuration of the machine and of its user out, drops the variables git sets for a hook,
// which would point every git call of the command at the repository the suite runs in, points the home folder at
// a seeded one and the cache folder of every platform beneath the scratch folder, so no run reaches a machine cache.
/** @typedef {{ body?: string, status?: number, headers?: Record<string, string> }} PublicReply */
/** @param {{ source?: string, path?: string } & ({ legacy?: undefined, public?: undefined } | { legacy: Record<string, string>, public: Record<string, PublicReply> })} [options] */
function scratch(t, options = {}) {
  const { source = SOURCE } = options;
  const base = mkdtempSync(join(tmpdir(), 'fabraik-init-cli-'));
  const target = join(base, 'target');
  const home = join(base, 'home');
  t.after(() => {
    // A Home's release cache is read-only, so it is made writable before it can be removed.
    for (const cache of [join(base, 'cache'), join(home, 'Library', 'Caches')]) makeWritable(cache);
    rmSync(base, { recursive: true, force: true });
  });
  const releaseFile = join(base, 'release-replies.json');
  const publicFile = join(base, 'public-replies.json');
  for (const folder of ['.claude', '.codex']) mkdirSync(join(home, folder), { recursive: true });
  writeFileSync(join(home, '.claude/CLAUDE.md'), `${SENTINEL}\n`);
  writeFileSync(join(home, '.codex/AGENTS.md'), `${SENTINEL}\n`);
  const globalConfig = join(base, 'gitconfig');
  writeFileSync(globalConfig, '');
  const kept = gitEnvironment();
  const env = fakeGh.env(
    { GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_GLOBAL: globalConfig, GIT_CONFIG_NOSYSTEM: '1', XDG_CONFIG_HOME: join(base, 'config'), XDG_CACHE_HOME: join(base, 'cache'), LOCALAPPDATA: join(base, 'cache'), HOME: home, USERPROFILE: home, FAKE_BOARD, FAKE_RELEASE: releaseFile, FAKE_PUBLIC_RELEASE: publicFile, GIT_OPTIONAL_LOCKS: '0' },
    Object.keys(process.env).filter((name) => !(name in kept)),
  );
  if (options.path !== undefined) env[Object.keys(env).find((name) => name.toUpperCase() === 'PATH') ?? 'PATH'] = options.path;
  const init = spawnSync('git', ['init', '--quiet', target], { encoding: 'utf8', env });
  assert.equal(init.status, 0, init.stderr);
  const release = options.legacy === undefined ? sourceRelease(source, env) : undefined;
  writeFileSync(releaseFile, JSON.stringify(options.legacy ?? (release === undefined ? {} : { ...(release.manifest.canonical === CANONICAL ? legacyReplies(release) : {}), ...attestReplies(release) })));
  writeFileSync(publicFile, JSON.stringify(options.public ?? (release?.manifest.canonical === PUBLIC ? publicReplies(release) : {})));

  let runCount = 0;
  // `overrides` change the command's environment; a name given as undefined is left out of it. `cwd` is the folder the
  // command starts in, the scratch run's own where undefined.
  /** @param {string | undefined} cwd @param {Record<string, string | undefined>} overrides @param {string[]} args */
  const runIn = (cwd, overrides, ...args) => {
    const callsFile = join(base, `calls-${runCount++}.jsonl`);
    writeFileSync(callsFile, '');
    const childEnv = Object.fromEntries(Object.entries({ ...env, ...overrides, FAKE_RELEASE_CALLS: callsFile }).filter(([, value]) => value !== undefined));
    const result = spawnSync(process.execPath, [releaseFetchPreload, join(source, 'scripts/fabraik.mjs'), ...args], { cwd, encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'], env: childEnv });
    const transcript = readFileSync(callsFile, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
    return { ...result, transcript };
  };
  const runWith = (overrides, ...args) => runIn(undefined, overrides, ...args);
  const run = (...args) => runWith({}, ...args);
  const answersFile = (name, answers) => {
    const path = join(base, name);
    writeFileSync(path, JSON.stringify(answers));
    return path;
  };
  const git = (...args) => {
    const result = spawnSync('git', ['-C', target, ...args], { encoding: 'utf8', env });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  git('config', 'maintenance.auto', 'false');
  const commit = () => {
    git('add', '--all');
    git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'core.hooksPath=.git/disabled-hooks', 'commit', '--quiet', '-m', 'Fixture');
  };
  const index = () => git('ls-files', '--stage', '-z');
  const receipt = () => JSON.parse(readFileSync(join(target, MANIFEST), 'utf8')).release;
  return { base, target, home, env, run, runWith, runIn, answersFile, release, git, commit, index, receipt };
}

// Give every folder and file beneath `root` its write bit back, following no link.
function makeWritable(root) {
  const stat = lstatSync(root, { throwIfNoEntry: false });
  if (stat === undefined || stat.isSymbolicLink()) return;
  if (!stat.isDirectory()) {
    chmodSync(root, 0o644);
    return;
  }
  chmodSync(root, 0o755);
  for (const name of readdirSync(root)) makeWritable(join(root, name));
}

// Every folder, file and link beneath `root`, the `.git` folder included: each file as its mode and the fingerprint of
// its bytes, and each link as where it points.
function treeDigest(root) {
  const digest = {};
  const walk = (folder, prefix) => {
    for (const name of readdirSync(folder).sort()) {
      const full = join(folder, name);
      const stat = lstatSync(full);
      if (stat.isDirectory()) {
        digest[`${prefix}${name}/`] = 'a folder';
        walk(full, `${prefix}${name}/`);
      } else if (stat.isSymbolicLink()) {
        digest[`${prefix}${name}`] = `a link to ${readlinkSync(full)}`;
      } else {
        digest[`${prefix}${name}`] = `${stat.mode.toString(8)} ${createHash('sha256').update(readFileSync(full)).digest('hex')}`;
      }
    }
  };
  walk(root, '');
  return digest;
}

// What an install for `runtimes` must leave in `target`: every shared file verified against the manifest, the settings
// naming those runtimes and holding crossFamilyReview only for both, the runtimes' own files present exactly where
// that runtime is named, and the sentinel in no file outside `.git/`.
function assertInstalledFor(target, runtimes) {
  assert.deepEqual(verifyManifest(target), []);
  const settings = JSON.parse(readFileSync(join(target, '.agents/factory-settings.json'), 'utf8'));
  assert.deepEqual(settings.runtimes, runtimes);
  assert.equal(settings.crossFamilyReview, runtimes.length === 2 ? true : undefined);
  for (const [runtime, files] of Object.entries(RUNTIME_FILES)) {
    for (const file of files) assert.equal(existsSync(join(target, file)), runtimes.includes(runtime), file);
  }
  const files = Object.keys(treeDigest(target)).filter((path) => !path.startsWith('.git/') && !path.endsWith('/'));
  assert.ok(files.length > 0);
  for (const file of files) assert.ok(!readFileSync(join(target, file)).includes(SENTINEL), `${file} holds the sentinel`);
}

// Commit the selected identity and root-only command overlay before tagging the synthetic source.
const taggedBases = [];
/** @type {Map<string, string>} */
const tagged = new Map();
function taggedClone(canonical = CANONICAL, { fresh = false } = {}) {
  const cached = fresh ? undefined : tagged.get(canonical);
  if (cached !== undefined) return cached;
  const taggedBase = mkdtempSync(join(tmpdir(), 'fabraik-init-cli-tagged-'));
  taggedBases.push(taggedBase);
  const globalConfig = join(taggedBase, '.gitconfig-empty');
  writeFileSync(globalConfig, '');
  const env = { ...gitEnvironment(), GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_GLOBAL: globalConfig, GIT_CONFIG_NOSYSTEM: '1' };
  const git = (cwd, ...args) => {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8', env });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const dir = join(taggedBase, 'copy');
  git(SOURCE, '-c', 'core.autocrlf=false', 'clone', '--quiet', '--shared', '--no-tags', '--template=', SOURCE, dir);
  assert.equal(git(dir, 'rev-parse', 'HEAD'), git(SOURCE, 'rev-parse', 'HEAD'));
  const manifest = JSON.parse(readFileSync(join(dir, MANIFEST), 'utf8'));
  writeFileSync(join(dir, MANIFEST), `${JSON.stringify({ ...manifest, canonical }, null, 2)}\n`);
  const overlay = ['scripts/fabraik.mjs', 'scripts/lib/init.mjs', 'scripts/lib/fabraik-check.mjs', 'scripts/lib/fabraik-update.mjs', 'scripts/lib/fabraik-release.mjs', 'scripts/lib/activation.mjs'];
  for (const path of overlay) writeFileSync(join(dir, path), readFileSync(join(SOURCE, path)));
  git(dir, 'add', '--', MANIFEST, ...overlay);
  git(dir, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '--allow-empty', '-m', 'Tag synthetic distribution');
  git(dir, 'tag', SOURCE_TAG);
  if (!fresh) tagged.set(canonical, dir);
  return dir;
}

// A fresh tagged clone that tracks its shared files only under src/: no manifest path stands at its root but AGENTS.md,
// which holds only repository text and no shared region, so the region can come from src/ alone. The sources are the
// commit's, as its manifest records them; the files outside the manifest are the working tree's, so the command under
// test is the one being edited. `edited` names one source that gets a line its manifest does not record.
/** @param {string} [edited] */
function sourceOnlyClone(edited) {
  const source = taggedClone(CANONICAL, { fresh: true });
  const env = { ...gitEnvironment(), GIT_CONFIG_GLOBAL: join(dirname(source), '.gitconfig-empty'), GIT_CONFIG_NOSYSTEM: '1' };
  /** @param {string} cwd @param {string[]} args */
  const git = (cwd, ...args) => {
    const result = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  const shared = parseManifest(readFileSync(join(source, MANIFEST), 'utf8'), 'tagged manifest').entries.map(({ path }) => path);
  const recorded = new Set([...shared, ...shared.map(sourcePath)]);
  for (const path of git(SOURCE, 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', 'scripts', 'src').split('\0')) {
    if (path === '' || recorded.has(path) || !existsSync(join(SOURCE, path))) continue;
    mkdirSync(dirname(join(source, path)), { recursive: true });
    writeFileSync(join(source, path), readFileSync(join(SOURCE, path)));
  }
  for (const path of shared) if (path !== 'AGENTS.md') rmSync(join(source, path), { force: true });
  writeFileSync(join(source, 'AGENTS.md'), '# Workflow\n\nThis repository\'s own text.\n');
  if (edited !== undefined) writeFileSync(join(source, edited), `${readFileSync(join(source, edited), 'utf8')}\nA line the manifest does not record.\n`);
  git(source, 'add', '--all');
  git(source, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '-m', 'Track only sources');
  git(source, 'tag', '--force', SOURCE_TAG);
  const tracked = new Set(git(source, 'ls-files', '-z').split('\0'));
  assert.deepEqual(shared.filter((path) => tracked.has(path)), ['AGENTS.md']);
  assert.deepEqual(shared.filter((path) => !tracked.has(sourcePath(path))), []);
  const release = sourceRelease(source, env);
  assert.ok(release, 'the source-only clone carries one release tag');
  return { source, release };
}
after(() => {
  for (const base of taggedBases) rmSync(base, { recursive: true, force: true });
});

function assertFreshCalls(run, release) {
  const proof = release === undefined ? [] : release.manifest.canonical === PUBLIC ? publicProof(release) : legacyProof(release);
  assert.deepEqual(run.transcript.slice(0, -1), proof);
  assert.match(run.transcript.at(-1)?.gh ?? '', /^api graphql /);
}

const report = (run) => `exit ${run.status}\n${run.stdout}${run.stderr}`;

test('fabraik init installs from an answers file without a prompt, exits 0, passes the installed manifest check, and on a second run without --yes refuses with every file as it was', (t) => {
  const { target, home, run, answersFile, release } = scratch(t);
  const answers = answersFile('answers.json', ANSWERS);
  const homeBefore = treeDigest(home);

  const first = run('init', '--target', target, '--answers', answers, '--yes');
  assert.equal(first.status, 0, report(first));
  assert.doesNotMatch(first.stdout, QUESTION);
  assert.match(first.stdout, /^Confirmed by --yes\.$/m);
  assert.match(first.stdout, /^installed: \d+ files written$/m);
  assertInstalledFor(target, ['claude', 'codex']);
  assert.equal(existsSync(join(target, 'docs/packs')), false);
  assert.deepEqual(treeDigest(home), homeBefore);
  // The measurement is of the manual the install leaves, so the file now on disk is what it must give.
  const manualBytes = String(statSync(join(target, 'AGENTS.md')).size);
  assert.equal(first.stdout.match(MEASUREMENT)?.[1], manualBytes, report(first));
  // The board the answers name is read once and none is made.
  assertFreshCalls(first, release);

  const installed = treeDigest(target);
  const second = run('init', '--target', target, '--answers', answers);
  assert.equal(second.status, 1, report(second));
  assert.doesNotMatch(second.stdout, QUESTION);
  assert.ok(second.stdout.split('\n').includes(NO_TERMINAL), report(second));
  // Only the release is proven: no board is read or made, and nothing is written.
  assert.deepEqual(second.transcript, release === undefined ? [] : release.manifest.canonical === PUBLIC ? publicProof(release) : legacyProof(release));
  assert.equal(second.transcript.some(({ gh }) => /^api graphql /.test(gh ?? '')), false);
  assert.equal(second.stdout.match(MEASUREMENT)?.[1], manualBytes, report(second));
  assert.deepEqual(treeDigest(target), installed);
});

// new behaviour: the oracle is the plan's python index row and the bytes of the real template in this repository.
test('fabraik init from an answers file that selects a pack writes exactly that pack page, byte-equal to its template, and indexes it', (t) => {
  const { target, run, answersFile } = scratch(t);
  const installed = run('init', '--target', target, '--answers', answersFile('packs.json', { ...ANSWERS, packs: ['python'] }), '--yes');
  assert.equal(installed.status, 0, report(installed));
  assert.deepEqual(readdirSync(join(target, 'docs/packs')), ['python.md']);
  assert.ok(readFileSync(join(target, 'docs/packs/python.md')).equals(readFileSync(join(SOURCE, 'scripts/lib/init-packs/python.md'))));
  assert.ok(readFileSync(join(target, 'docs/README.md'), 'utf8').split('\n').includes('| [packs/python.md](packs/python.md) | instruction | Read before writing or changing Python. |'), report(installed));
});

const BARE = { version: 1, board: BOARD, userInterface: false, webInterface: false, codingStandards: 'starter', testingStrategy: 'starter' };

// A scratch whose PATH holds stand-ins for `stubs` and git, plus on Windows the system folders git needs, so what this
// machine has installed is never what the command detects.
function pathScratch(t, stubs) {
  const detected = ['claude', 'codex', 'agy', 'antigravity', 'herdr', 'herdr-app'].flatMap((name) => [name, `${name}.exe`, `${name}.cmd`]);
  const windows = process.platform === 'win32';
  const gitPath = spawnSync(windows ? 'where' : 'which', ['git'], { encoding: 'utf8' }).stdout.split(/\r?\n/)[0];
  const system = process.env.SystemRoot ?? 'C:\\Windows';
  // Where git's own folder may hold a detected name (/usr/bin does), only a link to git is on the PATH.
  const others = windows ? [dirname(gitPath), join(system, 'System32'), join(system, 'System32', 'WindowsPowerShell', 'v1.0')] : [];
  for (const folder of others) {
    for (const name of detected) assert.equal(existsSync(join(folder, name)), false, `${folder} holds ${name}`);
  }
  const stubFolder = mkdtempSync(join(tmpdir(), 'fabraik-init-cli-path-'));
  t.after(() => rmSync(stubFolder, { recursive: true, force: true }));
  for (const name of stubs) writeFileSync(join(stubFolder, windows ? `${name}.exe` : name), '', { mode: 0o755 });
  if (!windows) symlinkSync(realpathSync(gitPath), join(stubFolder, 'git'));
  return scratch(t, { path: [stubFolder, ...others].join(delimiter) });
}

test("fabraik init from an answers file with --yes installs the recommended settings for the runtimes this machine's PATH shows", (t) => {
  const install = (stubs, answers) => {
    const sample = pathScratch(t, stubs);
    const installed = sample.run('init', '--target', sample.target, '--answers', sample.answersFile('answers.json', answers), '--yes');
    assert.equal(installed.status, 0, report(installed));
    return { target: sample.target, settings: JSON.parse(readFileSync(join(sample.target, '.agents/factory-settings.json'), 'utf8')) };
  };
  const recommended = { version: 1, runtimes: ['codex'], seats: {}, greptile: false, herdr: true, docsSite: 'local', planApproval: false, waitForOwner: 'on-screen', coordinator: { runtime: 'codex' } };

  const codexOnly = install(['codex'], BARE);
  assert.deepEqual(codexOnly.settings, recommended);
  assertInstalledFor(codexOnly.target, ['codex']);

  const both = install(['claude', 'codex', 'herdr'], { ...BARE, greptile: true });
  assert.deepEqual(both.settings, { ...recommended, runtimes: ['claude', 'codex'], crossFamilyReview: true, greptile: true, coordinator: { runtime: 'claude' } });
  assertInstalledFor(both.target, ['claude', 'codex']);
  for (const path of ['.greptile/config.json', '.agents/skills/greptile/SKILL.md', '.claude/skills/greptile/SKILL.md', '.agents/skills/herdr-setup/SKILL.md', '.claude/skills/herdr-setup/SKILL.md']) {
    assert.equal(existsSync(join(both.target, path)), true, path);
  }
});

// new behaviour: the oracle is the brief's effective runtimes, the held file's where the answers leave runtimes out, and
// the existing single-runtime refusal, unchanged, where no settings file is held.
test("fabraik init from an answers file that leaves runtimes out judges cross-family review and the coordinator by a held settings file's runtimes, not this machine's PATH, and still refuses cross-family review for one runtime where none is held", (t) => {
  for (const { what, stubs, held, answers } of [
    { what: 'cross-family review, with only codex on PATH', stubs: ['codex'], held: { crossFamilyReview: true }, answers: { ...BARE, crossFamilyReview: true } },
    { what: 'a codex coordinator, with only claude on PATH', stubs: ['claude'], held: { herdr: true, coordinator: { runtime: 'codex' } }, answers: { ...BARE, coordinator: 'codex' } },
    { what: 'an antigravity coordinator, with no agy on PATH', stubs: ['claude'], held: { herdr: true, coordinator: { runtime: 'antigravity' } }, answers: { ...BARE, coordinator: 'antigravity' } },
  ]) {
    const sample = pathScratch(t, stubs);
    const settings = `${JSON.stringify({ version: 1, runtimes: ['claude', 'codex'], seats: {}, greptile: false, herdr: false, docSweep: false, ...held })}\n`;
    mkdirSync(join(sample.target, '.agents'), { recursive: true });
    writeFileSync(join(sample.target, '.agents/factory-settings.json'), settings);
    const installed = sample.run('init', '--target', sample.target, '--answers', sample.answersFile('answers.json', answers), '--yes');
    assert.equal(installed.status, 0, `${what}: ${report(installed)}`);
    assert.equal(readFileSync(join(sample.target, '.agents/factory-settings.json'), 'utf8'), settings, what);
  }

  const fresh = pathScratch(t, ['codex']);
  const before = treeDigest(fresh.target);
  const answersPath = fresh.answersFile('answers.json', { ...BARE, crossFamilyReview: true });
  const refused = fresh.run('init', '--target', fresh.target, '--answers', answersPath, '--yes');
  assert.equal(refused.status, 2, report(refused));
  assert.ok(refused.stdout.includes(`${answersPath}: crossFamilyReview: is refused where runtimes names one runtime; found true`), report(refused));
  assert.deepEqual(treeDigest(fresh.target), before);
});

test('fabraik init with only claude and then only codex, from a seeded home, exits 0, passes the installed manifest check, writes that runtime files only and no crossFamilyReview, leaves the home files unchanged and copies none of their text', (t) => {
  const { crossFamilyReview, ...bothAnswers } = ANSWERS;
  assert.equal(crossFamilyReview, true);
  for (const runtime of ['claude', 'codex']) {
    const { target, home, run, answersFile, release } = scratch(t);
    const homeBefore = treeDigest(home);

    const installed = run('init', '--target', target, '--answers', answersFile('answers.json', { ...bothAnswers, runtimes: [runtime] }), '--yes');
    assert.equal(installed.status, 0, `${runtime}: ${report(installed)}`);
    assertInstalledFor(target, [runtime]);
    assertFreshCalls(installed, release);
    assert.deepEqual(treeDigest(home), homeBefore, runtime);
  }
});

test('fabraik init exits 2 and writes nothing for an unknown argument, an answers file with an unknown key, an answers file that cannot be read, and no answers file with no terminal, and fabraik check exits 2 for --yes', (t) => {
  const { base, target, run, answersFile } = scratch(t);
  const before = treeDigest(target);
  const answers = answersFile('answers.json', ANSWERS);
  const unknownKey = answersFile('unknown-key.json', { ...ANSWERS, docsweep: false });
  const absent = join(base, 'absent.json');

  // Each case with what its output must hold, which shows the refusal came from where the case aims.
  const cases = [
    { what: 'an unknown argument', args: ['init', '--target', target, '--answers', answers, '--force'], stream: 'stderr', says: USAGE },
    { what: 'an answers file with an unknown key', args: ['init', '--target', target, '--answers', unknownKey], stream: 'stdout', says: /docsweep/ },
    { what: 'no answers file with no terminal', args: ['init', '--target', target], stream: 'stderr', says: USAGE },
    { what: 'check with --yes', args: ['check', '--target', target, '--yes'], stream: 'stderr', says: USAGE },
    { what: 'an answers file that does not exist', args: ['init', '--target', target, '--answers', absent], stream: 'stdout', says: /^The answers file .*absent\.json could not be read \(ENOENT\)\. Nothing was written\.$/m },
  ];
  for (const { what, args, stream, says } of cases) {
    const refused = run(...args);
    assert.equal(refused.status, 2, `${what}: ${report(refused)}`);
    assert.match(refused[stream], says, what);
    assert.doesNotMatch(refused.stdout, QUESTION, what);
    assert.deepEqual(refused.transcript, [], what);
    assert.deepEqual(treeDigest(target), before, what);
  }
});


// existing behaviour
test('fabraik update without a tag outside a Home exits 2 and writes nothing', (t) => {
  const fx = scratch(t);
  const installed = fx.run('init', '--target', fx.target, '--answers', fx.answersFile('answers.json', ANSWERS), '--yes');
  assert.equal(installed.status, 0, report(installed));
  assert.equal(existsSync(join(fx.target, '.agents/fabraik-lock.json')), false);
  const before = treeDigest(fx.target);

  const refused = fx.run('update', '--target', fx.target);
  assert.equal(refused.status, 2, report(refused));
  assert.match(refused.stderr, /^usage: .*update <tag> /m);
  assert.equal(refused.stdout, '');
  assert.deepEqual(refused.transcript, []);
  assert.deepEqual(treeDigest(fx.target), before);
});

test('init reports the direct docs boundary without claiming GitHub readiness', (t) => {
  const fx = scratch(t);
  const disclosure = 'The direct documentation route uses a local hook and requires GitHub to allow your identity to bypass the required checks on main. This command does not check or change that setting. Skipping the hook bypasses its path restriction. Push authorisation is still required.';
  const run = (name, changes) => fx.run('init', '--target', fx.target, '--answers', fx.answersFile(name, { ...ANSWERS, ...changes }), '--yes');
  const installed = run('default.json', {});
  assert.equal(installed.status, 0, report(installed));
  assert.ok(installed.stdout.includes(disclosure), report(installed));
  assert.match(installed.stdout, /Local documentation gate: installed/);
  assert.match(installed.stdout, /GitHub bypass readiness: unverified/);
  assertFreshCalls(installed, fx.release);
  const settings = JSON.parse(readFileSync(join(fx.target, '.agents/factory-settings.json'), 'utf8'));
  assert.ok(!('directDocs' in settings));
  const malformedBefore = treeDigest(fx.target);
  const malformed = run('malformed.json', { directDocs: 'yes' });
  assert.equal(malformed.status, 2, report(malformed));
  assert.match(malformed.stdout, /directDocs: must be true or false/);
  assert.deepEqual(malformed.transcript, []);
  assert.deepEqual(treeDigest(fx.target), malformedBefore);
  const declined = run('decline.json', { directDocs: false });
  assert.equal(declined.status, 3, report(declined));
  assert.ok(declined.stdout.includes(disclosure));
  assert.match(declined.stdout, /Declining does not disable an existing gate/);
  assert.deepEqual(treeDigest(fx.target), malformedBefore);
  writeFileSync(join(fx.target, 'scripts/gates/pre-push-main'), '#!/bin/sh\nexit 99\n');
  const customBefore = treeDigest(fx.target);
  const custom = run('custom.json', { directDocs: true });
  assert.equal(custom.status, 3, report(custom));
  assert.match(custom.stdout, /Local documentation gate: existing gate preserved; behavior is unverified/);
  assert.match(custom.stdout, /GitHub bypass readiness: unverified/);
  assert.deepEqual(treeDigest(fx.target), customBefore);
});

test('fabraik init from a copy at a release tag proves that release through the stand-in, exits 0, passes the installed manifest check and records that release', (t) => {
  const { target, run, answersFile, release } = scratch(t, { source: taggedClone() });
  const first = run('init', '--target', target, '--answers', answersFile('answers.json', ANSWERS), '--yes');
  assert.equal(first.status, 0, report(first));
  assert.match(first.stdout, /^installed: \d+ files written$/m);
  assertInstalledFor(target, ['claude', 'codex']);
  const { release: recorded } = JSON.parse(readFileSync(join(target, '.agents/factory-manifest.json'), 'utf8'));
  assert.ok(release, 'the tagged clone carries one release tag');
  const published = release.metadata.assets[0].digest;
  assert.match(recorded.digest, /^sha256:[0-9a-f]{64}$/);
  assert.deepEqual(recorded, { tag: 'v0.0.0-fixture.1', id: 10, assetId: 100, digest: published });
  assertFreshCalls(first, release);
});

test('fabraik init from a copy at a release tag whose published asset digest differs exits 1, names the tag, asks no board and writes nothing', (t) => {
  const source = taggedClone();
  const release = sourceRelease(source, gitEnvironment());
  assert.ok(release, 'the tagged clone carries one release tag');
  const replies = { ...legacyReplies(release), ...attestReplies(release) };
  const key = tagCall(release.tag);
  const metadata = JSON.parse(replies[key]);
  metadata.assets[0].digest = `sha256:${'0'.repeat(64)}`;
  const { target, run, answersFile } = scratch(t, { source, legacy: { ...replies, [key]: JSON.stringify(metadata) }, public: {} });
  const before = treeDigest(target);
  const refused = run('init', '--target', target, '--answers', answersFile('answers.json', ANSWERS), '--yes');
  assert.equal(refused.status, 1, report(refused));
  assert.match(refused.stdout, /release tag v0\.0\.0-fixture\.1, and it cannot be proven to be that release \(release asset size or SHA-256 digest differs from canonical metadata\)/, report(refused));
  assert.deepEqual(treeDigest(target), before);
  assert.deepEqual(refused.transcript, legacyRefusal(release));
});

test('init: installs from a tagged distribution that tracks only sources', (t) => {
  const { source, release } = sourceOnlyClone();
  const { target, run, answersFile, receipt } = scratch(t, { source, legacy: { ...legacyReplies(release), ...attestReplies(release) }, public: {} });
  const installed = run('init', '--target', target, '--answers', answersFile('answers.json', ANSWERS), '--yes');
  assert.equal(installed.status, 0, report(installed));
  assertInstalledFor(target, ['claude', 'codex']);
  const recorded = (path) => release.manifest.entries.find((entry) => entry.path === path)?.sha256;
  assert.equal(hash(regionText(readFileSync(join(target, 'AGENTS.md'), 'utf8'), 'AGENTS.md')), recorded('AGENTS.md'));
  const skill = '.claude/skills/resume/SKILL.md';
  assert.equal(hash(readFileSync(join(target, skill))), recorded(skill));
  assert.deepEqual(receipt(), { tag: 'v0.0.0-fixture.1', id: 10, assetId: 100, digest: release.receipt.digest });
  assertFreshCalls(installed, release);
});

test('init: refuses a distribution whose source differs from its manifest', (t) => {
  const edited = 'src/.claude/agents/reviewer.md';
  const { source, release } = sourceOnlyClone(edited);
  const { target, run, answersFile } = scratch(t, { source, legacy: { ...legacyReplies(release), ...attestReplies(release) }, public: {} });
  const before = treeDigest(target);
  const refused = run('init', '--target', target, '--answers', answersFile('answers.json', ANSWERS), '--yes');
  assert.equal(refused.status, 1, report(refused));
  assert.deepEqual(treeDigest(target), before);
  assert.deepEqual(refused.transcript, []);
  // The one edited source is the whole list, so a refusal that finds every shared file missing does not pass.
  const named = refused.stdout.match(/differs from its own manifest, .* so nothing was installed from it: (.+)\. Take a fresh copy/)?.[1];
  assert.equal(named, `${edited} (changed)`, report(refused));
});

test('a tagged rerun on an installed target is refused when its release attestation fails', (t) => {
  const { base, target, run, answersFile } = scratch(t, { source: taggedClone() });
  const answers = answersFile('answers.json', ANSWERS);
  const first = run('init', '--target', target, '--answers', answers, '--yes');
  assert.equal(first.status, 0, report(first));
  const repliesFile = join(base, 'release-replies.json');
  const replies = JSON.parse(readFileSync(repliesFile, 'utf8'));
  const failing = Object.fromEntries(Object.entries(replies).filter(([line]) => !line.startsWith('release verify ')));
  assert.notDeepEqual(failing, replies, 'the stand-in held a release verify reply to drop');
  writeFileSync(repliesFile, JSON.stringify(failing));
  const before = treeDigest(target);
  const rerun = run('init', '--target', target, '--answers', answers, '--yes');
  assert.equal(rerun.status, 1, report(rerun));
  assert.match(rerun.stdout, /cannot be proven to be that release/, report(rerun));
  assert.deepEqual(treeDigest(target), before);
});

// An in-process install from a fresh tagged clone, GitHub answered from the release's replies. `onBoard` runs while the
// board is read, after the source was proven; `onLog` runs on every line logged, the first of which follows the
// preflight; `commit` is the commit the stand-in attests.
const DOC_LINT = 'scripts/lib/doc-lint.mjs';
function inProcessInstall(t) {
  const source = taggedClone(CANONICAL, { fresh: true });
  const fx = scratch(t, { source });
  const { release } = fx;
  assert.ok(release, 'the tagged clone carries one release tag');
  const git = (args, options = {}, env = fx.env) => {
    const result = spawnSync('git', ['-C', source, ...args], { env, ...options });
    assert.equal(result.status, 0, String(result.stderr));
    return String(result.stdout).trim();
  };
  const trueBlob = spawnSync('git', ['-C', source, 'cat-file', 'blob', `${release.tag}:${DOC_LINT}`], { env: { ...fx.env, GIT_NO_REPLACE_OBJECTS: '1' } }).stdout;
  const changed = Buffer.concat([trueBlob, Buffer.from('\n// changed after the tag\n')]);
  const run = async ({ answers = ANSWERS, commit = release.commit, onBoard = () => {}, onLog = () => {} } = {}) => {
    const replies = { ...legacyReplies(release), ...attestReplies(release, commit) };
    const exec = (args) => {
      if (args[0] === 'api' && args[1] === 'graphql') {
        onBoard();
        return FAKE_BOARD;
      }
      const verifiesAsset = args[0] === 'release' && args[1] === 'verify-asset';
      const line = (verifiesAsset ? args.map((arg, at) => at === 3 ? '<asset>' : arg) : args).join(' ');
      if (!Object.hasOwn(replies, line)) throw new Error(`unexpected gh invocation: ${args.join(' ')}`);
      if (verifiesAsset && hash(readFileSync(args[3])) !== replies[line]) throw new Error('asset digest differs from the attested digest');
      return verifiesAsset ? '' : replies[line];
    };
    const lines = [];
    const code = await runInit({ yes: true, source, target: fx.target, readAnswers: async () => parseAnswers(JSON.stringify(answers), 'answers.json'), exec, log: (text) => { lines.push(text); onLog(); }, env: fx.env });
    return { code, output: `exit ${code}\n${lines.join('\n')}` };
  };
  return { fx, source, git, trueBlob, changed, run };
}

test("a tagged install activates only the attested commit's bytes", async (t) => {
  await t.test('a later clean commit', async (st) => {
    const { fx, source, git, trueBlob, changed, run } = inProcessInstall(st);
    const { code, output } = await run({
      onBoard: () => {
        writeFileSync(join(source, DOC_LINT), changed);
        git(['add', '--', DOC_LINT]);
        git(['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '-m', 'A later commit']);
      },
    });
    assert.equal(code, 0, output);
    assert.ok(readFileSync(join(fx.target, DOC_LINT)).equals(trueBlob), `the target holds the bytes of a commit later than the attested one\n${output}`);
  });

  await t.test('a replacement object', async (st) => {
    const { fx, git, trueBlob, changed, run } = inProcessInstall(st);
    const replacement = git(['hash-object', '-w', '--stdin'], { input: changed });
    const original = git(['hash-object', '--stdin'], { input: trueBlob });
    git(['replace', original, replacement]);
    const { code, output } = await run();
    assert.equal(code, 0, output);
    assert.ok(readFileSync(join(fx.target, DOC_LINT)).equals(trueBlob), `the target holds the bytes of a replacement object\n${output}`);
  });

  await t.test('a tag on another commit', async (st) => {
    const { fx, run } = inProcessInstall(st);
    const before = treeDigest(fx.target);
    const { code, output } = await run({ commit: 'b'.repeat(40) });
    assert.equal(code, 1, output);
    assert.deepEqual(treeDigest(fx.target), before);
  });
});

test('ANTI-REGRESSION: a tagged install writes a selected pack page from the attested commit, not the copy\'s working tree', async (t) => {
  const PACK = 'scripts/lib/init-packs/python.md';
  const { fx, source, run } = inProcessInstall(t);
  const attested = readFileSync(join(source, PACK));
  const overwrite = Buffer.from('# Not the attested pack\n');
  const { code, output } = await run({
    answers: { ...ANSWERS, packs: ['python'] },
    onBoard: () => writeFileSync(join(source, PACK), overwrite),
  });
  assert.equal(code, 0, output);
  const page = readFileSync(join(fx.target, 'docs/packs/python.md'));
  assert.ok(page.equals(attested), `the pack page differs from the attested commit's bytes\n${output}`);
  assert.ok(!page.equals(overwrite), 'the pack page holds the working-tree overwrite');
});

test('a tagged copy whose tagged commit lacks a file the install reads exits 1, names the refusal and writes nothing', async (t) => {
  const { fx, source, git, trueBlob, run } = inProcessInstall(t);
  const author = ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid'];
  git(['rm', '--quiet', '--cached', '--', DOC_LINT]);
  git([...author, 'commit', '--quiet', '-m', 'Drop a file from the tagged commit']);
  git(['tag', '-f', /** @type {{ tag: string }} */ (fx.release).tag]);
  assert.ok(readFileSync(join(source, DOC_LINT)).equals(trueBlob), 'the work tree still holds the file');
  const before = treeDigest(fx.target);
  const { code, output } = await run().catch((error) => assert.fail(`the run must refuse with exit 1, not throw: ${error.message}`));
  assert.equal(code, 1, output);
  assert.match(output, new RegExp(`${DOC_LINT.replace(/\./g, '\\.')} is not in release commit [0-9a-f]{40}, so nothing was installed`), output);
  assert.deepEqual(treeDigest(fx.target), before);
});

test('a tagged install records the proven release when the preflight found no manifest, whatever the target holds afterwards', async (t) => {
  const { fx, run } = inProcessInstall(t);
  const manifestFile = join(fx.target, MANIFEST);
  let planted = false;
  const { code, output } = await run({
    onLog: () => {
      if (!planted) {
        mkdirSync(dirname(manifestFile), { recursive: true });
        writeFileSync(manifestFile, '{}\n');
      }
      planted = true;
    },
    onBoard: () => rmSync(manifestFile),
  });
  assert.ok(planted, 'a manifest stood in the target after the preflight');
  assert.equal(code, 0, output);
  assert.deepEqual(JSON.parse(readFileSync(manifestFile, 'utf8')).release, fx.release?.receipt, output);
});

test('a tagged copy whose tagged commit cannot be read for a file the install writes after the preflight exits 1, names the refusal and writes nothing', async (t) => {
  const { fx, source, run } = inProcessInstall(t);
  const before = treeDigest(fx.target);
  let moved = false;
  // A selected pack's page is the file read from the tagged commit after the preflight.
  const { code, output } = await run({
    answers: { ...ANSWERS, packs: ['typescript'] },
    onLog: () => {
      if (!moved) renameSync(join(source, '.git'), join(source, '.git-moved'));
      moved = true;
    },
  });
  assert.ok(moved, 'the repository of the copy was taken away after the preflight');
  assert.equal(code, 1, output);
  assert.match(output, /is not in release commit [0-9a-f]{40}, so nothing was installed/, output);
  assert.deepEqual(treeDigest(fx.target), before);
});

const BAD_DIGEST = `sha256:${'0'.repeat(64)}`;
const DIGEST_REFUSAL = /release asset size or SHA-256 digest differs from canonical metadata/;
const image = (fx) => ({ tree: treeDigest(fx.target), index: fx.index() });

test('ANTI-REGRESSION: a public install and check use only public release proofs', (t) => {
  const source = taggedClone(PUBLIC);
  const release = sourceRelease(source, gitEnvironment());
  assert.ok(release);
  assert.equal(release.manifest.canonical, PUBLIC);
  const decoy = releaseFixture({ ...release.manifest, canonical: CANONICAL }, release.files, SOURCE_TAG, 10, 100);
  const legacy = {
    ...legacyReplies(decoy),
    ...attestReplies(release),
    [releaseCallLine('?per_page=100', '--paginate', '--slurp')]: JSON.stringify([[decoy.metadata]]),
  };
  const earlier = { id: 30, url: `${PUBLIC_API}/30`, tag_name: 'v0.0.0-fixture.0', draft: false, prerelease: true, immutable: true, published_at: '2025-12-31T00:00:00Z' };
  const replies = {
    ...publicReplies(release),
    [catalogPage(1)]: { body: JSON.stringify([earlier]), headers: { Link: `<${catalogPage(2)}>; rel="next"` } },
    [catalogPage(2)]: { body: JSON.stringify([release.metadata]) },
  };
  const fx = scratch(t, { source, legacy, public: replies });
  const init = (sample) => sample.run('init', '--target', sample.target, '--answers', sample.answersFile('answers.json', ANSWERS), '--yes');
  const installed = init(fx);
  assert.equal(installed.status, 0, report(installed));
  assertFreshCalls(installed, release);
  assertInstalledFor(fx.target, ['claude', 'codex']);
  const installedManifest = JSON.parse(readFileSync(join(fx.target, MANIFEST), 'utf8'));
  assert.equal(installedManifest.canonical, PUBLIC);
  assert.deepEqual(installedManifest.release, release.receipt);

  for (const path of ['AGENTS.md', '.agents/REPOSITORY.md', 'GLOSSARY.md', 'docs/ISSUE-TRACKER.md', 'docs/CODING-STANDARDS.md', 'docs/TESTING-STRATEGY.md', 'docs/DESIGN-SYSTEM.md', 'docs/ARCHITECTURE.md', 'docs/TOURS.md', 'docs/DIAGRAMS.md', 'docs/THREAT-MODEL.md']) {
    const file = join(fx.target, path);
    if (path === 'docs/THREAT-MODEL.md' && !existsSync(file)) continue; // optional page
    writeFileSync(file, readFileSync(file, 'utf8').replace('<!-- fabraik-starter:blank -->', 'Completed consumer instructions.'));
  }
  fx.commit();
  const beforeCheck = image(fx);
  const check = (sample) => sample.run('check', '--target', fx.target);
  const checkCalls = [...publicProof(release), publicGet(catalogPage(1)), publicGet(catalogPage(2))];
  const healthy = check(fx);
  assert.equal(healthy.status, 0, report(healthy));
  assert.match(healthy.stdout, /^blanks: healthy/m);
  assert.match(healthy.stdout, /^drift: healthy/m);
  assert.match(healthy.stdout, /lag: 0 published releases after v0\.0\.0-fixture\.1;/);
  assert.deepEqual(healthy.transcript, checkCalls);
  assert.deepEqual(image(fx), beforeCheck);

  const incomplete = scratch(t, { source, legacy, public: { ...replies, [catalogPage(2)]: { status: 503, body: 'Unavailable' } } });
  const unavailable = check(incomplete);
  assert.equal(unavailable.status, 4, report(unavailable));
  assert.match(unavailable.stdout, /^lag: unavailable .*HTTP 503/m);
  assert.doesNotMatch(unavailable.stdout, /^lag: \d+ published releases/m);
  assert.deepEqual(unavailable.transcript, checkCalls);
  assert.deepEqual(image(fx), beforeCheck);

  const corruptMetadata = { ...release.metadata, assets: [{ ...release.metadata.assets[0], digest: BAD_DIGEST }] };
  const corrupt = scratch(t, { source, legacy, public: { ...replies, [publicTag(SOURCE_TAG)]: { body: JSON.stringify(corruptMetadata) } } });
  const beforeInit = image(corrupt);
  const refused = init(corrupt);
  assert.equal(refused.status, 1, report(refused));
  assert.match(refused.stdout, DIGEST_REFUSAL);
  assert.deepEqual(refused.transcript, publicRefusal(release), 'only the release proof may run before digest refusal');
  assert.deepEqual(image(corrupt), beforeInit);
});

test('ANTI-REGRESSION: a canonical migration proves both releases before writing', (t) => {
  const legacySource = taggedClone();
  const publicSource = taggedClone(PUBLIC);
  const previous = sourceRelease(legacySource, gitEnvironment());
  assert.ok(previous);
  const baseline = scratch(t, { source: legacySource });
  const installed = baseline.run('init', '--target', baseline.target, '--answers', baseline.answersFile('answers.json', ANSWERS), '--yes');
  assert.equal(installed.status, 0, report(installed));
  assertFreshCalls(installed, previous);
  assert.deepEqual(baseline.receipt(), previous.receipt);
  baseline.commit();

  const nextTag = 'v0.0.0-fixture.2';
  const file = 'shared/migration-proof.txt';
  const nextRelease = (canonical, data, id, assetId) => releaseFixture(
    { canonical, entries: [...previous.manifest.entries, { path: file, sha256: hash(data) }] },
    [...previous.files, { path: file, base64: Buffer.from(data).toString('base64') }],
    nextTag, id, assetId, '2026-01-02T00:00:00Z',
  );
  const publicBytes = 'Public canonical candidate bytes.\n';
  const next = nextRelease(PUBLIC, publicBytes, 32, 320);
  const decoy = nextRelease(CANONICAL, 'Same-tag legacy decoy bytes.\n', 20, 200);
  const legacy = { ...legacyReplies(previous), ...legacyReplies(decoy), ...attestReplies(previous), ...attestReplies(next) };
  const replies = publicReplies(next);
  const update = (sample) => sample.run('update', nextTag, '--target', baseline.target);
  const migration = scratch(t, { source: publicSource, legacy, public: replies });

  const corruptedOld = { ...previous.metadata, assets: [{ ...previous.metadata.assets[0], digest: BAD_DIGEST }] };
  const corruptedNew = { ...next.metadata, assets: [{ ...next.metadata.assets[0], digest: BAD_DIGEST }] };
  const refusals = [
    { label: 'legacy baseline', legacy: { ...legacy, [tagCall(previous.tag)]: JSON.stringify(corruptedOld) }, public: replies, calls: legacyRefusal(previous) },
    { label: 'public candidate', legacy, public: { ...replies, [publicTag(nextTag)]: { body: JSON.stringify(corruptedNew) } }, calls: [...legacyProof(previous), ...publicRefusal(next)] },
  ];
  const migrated = update(migration);
  assert.equal(migrated.status, 0, report(migrated));
  assert.deepEqual(baseline.receipt(), next.receipt, 'migration must record the public receipt');
  assert.equal(JSON.parse(readFileSync(join(baseline.target, MANIFEST), 'utf8')).canonical, PUBLIC);
  assert.equal(readFileSync(join(baseline.target, file), 'utf8'), publicBytes);
  assert.deepEqual(migrated.transcript, [...legacyProof(previous), ...publicProof(next)]);
  baseline.commit();
  const migratedImage = image(baseline);
  const repeat = update(migration);
  assert.equal(repeat.status, 3, report(repeat));
  assert.deepEqual(repeat.transcript, [...publicProof(next), ...publicProof(next)]);
  assert.deepEqual(baseline.receipt(), next.receipt);
  assert.deepEqual(image(baseline), migratedImage);

  const reverse = scratch(t, { source: legacySource, legacy, public: replies }).run('update', previous.tag, '--target', baseline.target);
  assert.equal(reverse.status, 1, report(reverse));
  assert.match(reverse.stdout, /migrat.*(legacy|zaingulel\/fabraik)|public.*(legacy|zaingulel\/fabraik)/i);
  assert.deepEqual(reverse.transcript, []);
  assert.deepEqual(image(baseline), migratedImage);

  // Reuse one committed legacy target for the refusal attempts, including under a routing mutation.
  const held = scratch(t, { source: legacySource });
  const heldInit = held.run('init', '--target', held.target, '--answers', held.answersFile('answers.json', ANSWERS), '--yes');
  assert.equal(heldInit.status, 0, report(heldInit));
  assertFreshCalls(heldInit, previous);
  held.commit();
  const before = image(held);
  assert.deepEqual(held.receipt(), previous.receipt);
  for (const refusal of refusals) {
    const sample = scratch(t, { source: publicSource, legacy: refusal.legacy, public: refusal.public });
    const result = sample.run('update', nextTag, '--target', held.target);
    assert.equal(result.status, 1, `${refusal.label}: ${report(result)}`);
    assert.match(result.stdout, DIGEST_REFUSAL, refusal.label);
    assert.deepEqual(result.transcript, refusal.calls, refusal.label);
    assert.deepEqual(held.receipt(), previous.receipt, refusal.label);
    assert.deepEqual(image(held), before, refusal.label);
  }
});

// A Home: a hand-built public release of three files, one executable, and the paths and bytes `init --home` must
// leave. The lock and the policy files are written out by hand from the plan's record, never rendered by the command.
const HOME_TAG = 'v1.4.0';
const HOME_COMMIT = '0123456789abcdef0123456789abcdef01234567';
const LOCK = '.agents/fabraik-lock.json';
const PROJECT_LIST = '.agents/home-projects.json';
const SETTINGS = '.agents/factory-settings.json';
const LANE_POLICY = '.agents/lane-policy.json';
const HOME_PATHS = [LOCK, SETTINGS, PROJECT_LIST, LANE_POLICY].sort();
const PROJECT_LIST_BYTES = '{"projects":[]}\n';
const SETTINGS_BYTES = '{\n  "version": 1,\n  "seats": {}\n}\n';
const HOME_FILES = [
  { path: '.githooks/home-fixture', bytes: '#!/bin/sh\nexit 0\n', executable: true },
  { path: 'docs/home-fixture.md', bytes: '# Home fixture\n' },
  { path: 'scripts/lib/home-fixture.mjs', bytes: 'export const fixture = 1;\n' },
];
const HOME_CACHE_ENTRIES = ['.githooks/', '.githooks/home-fixture', 'docs/', 'docs/home-fixture.md', 'scripts/', 'scripts/lib/', 'scripts/lib/home-fixture.mjs'];

/** @param {string} [tag] @param {number} [id] @param {number} [assetId] @param {string} [publishedAt] @param {typeof HOME_FILES} [homeFiles] */
function homeRelease(tag = HOME_TAG, id = 41, assetId = 410, publishedAt, homeFiles = HOME_FILES) {
  const entries = homeFiles.map(({ path, bytes, executable }) => ({ path, ...(executable ? { executable: true } : {}), sha256: hash(bytes) }));
  const files = homeFiles.map(({ path, bytes }) => ({ path, base64: Buffer.from(bytes).toString('base64') }));
  return { ...releaseFixture({ canonical: PUBLIC, entries }, files, tag, id, assetId, publishedAt), commit: HOME_COMMIT };
}

// The lock a Home locked to `release` holds, byte for byte; `fields` replace or add values, each written as raw JSON.
function lockBytes(release, fields = {}) {
  const record = { version: '1', canonical: `"${PUBLIC}"`, tag: `"${release.tag}"`, commit: `"${release.commit}"`, id: String(release.receipt.id), assetId: String(release.receipt.assetId), digest: `"${release.receipt.digest}"`, ...fields };
  return `{\n${Object.entries(record).map(([key, value]) => `  "${key}": ${value}`).join(',\n')}\n}\n`;
}

// A scratch target whose GitHub serves `release` on the public route, with a Git identity unless told otherwise, and its
// repository made again with `refFormat` where one is given.
/** @param {import('node:test').TestContext} t @param {ReturnType<typeof homeRelease>} release @param {{ identity?: boolean, legacy?: Record<string, string>, refFormat?: 'files' | 'reftable' }} [options] */
function homeScratch(t, release, { identity = true, legacy = attestReplies(release), refFormat } = {}) {
  const fx = scratch(t, { legacy, public: publicReplies(release) });
  if (refFormat !== undefined) {
    rmSync(join(fx.target, '.git'), { recursive: true });
    fx.git('init', '--quiet', `--ref-format=${refFormat}`);
    fx.git('config', 'maintenance.auto', 'false');
  }
  if (identity) {
    fx.git('config', 'user.name', 'Home Owner');
    fx.git('config', 'user.email', 'owner@example.invalid');
  }
  return fx;
}

// Where the platform keeps the cache, as the scratch environment places it: under XDG_CACHE_HOME or LOCALAPPDATA, or
// under the home folder on macOS.
const cacheBase = (fx) => process.platform === 'darwin' ? join(fx.home, 'Library', 'Caches') : join(fx.base, 'cache');
const cacheRoot = (fx) => join(cacheBase(fx), 'fabraik', 'releases');
const cacheFolder = (fx, release) => join(cacheRoot(fx), release.receipt.digest.replace(':', '-'));
const headOf = (target, env) => spawnSync('git', ['-C', target, 'rev-parse', '--verify', '--quiet', 'HEAD'], { encoding: 'utf8', env }).stdout;
const trackedPaths = (fx) => fx.git('ls-tree', '-r', '--name-only', 'HEAD').split('\n').filter(Boolean);
// The target with its git folder, its HEAD, and the whole cache base.
const homeImage = (fx) => ({ tree: treeDigest(fx.target), head: headOf(fx.target, fx.env), cache: existsSync(cacheBase(fx)) ? treeDigest(cacheBase(fx)) : 'absent' });

// The cache folder of `release` holds exactly its files with their bytes, none writable; on POSIX every folder, the top
// included, and the executable file are 0o555.
function assertCache(fx, release) {
  const folder = cacheFolder(fx, release);
  assert.deepEqual(Object.keys(treeDigest(folder)).sort(), HOME_CACHE_ENTRIES);
  for (const { path, bytes, executable } of HOME_FILES) {
    const file = join(folder, path);
    assert.ok(readFileSync(file).equals(Buffer.from(bytes)), `${path} bytes`);
    const mode = lstatSync(file).mode & 0o777;
    assert.equal(mode & 0o222, 0, `${path} is writable (${mode.toString(8)})`);
    if (process.platform !== 'win32' && executable) assert.equal(mode, 0o555, path);
  }
  if (process.platform !== 'win32') {
    for (const entry of ['', ...HOME_CACHE_ENTRIES.filter((path) => path.endsWith('/'))]) {
      assert.equal((lstatSync(join(folder, entry)).mode & 0o777).toString(8), '555', `folder ${entry || 'top'}`);
    }
  }
}

test('fabraik init --home TAG commits only the lock and the three policy files and builds a read-only cache under the asset digest', (t) => {
  const release = homeRelease();
  const fx = homeScratch(t, release);
  writeFileSync(join(fx.target, 'unrelated.txt'), 'staged before the run\n');
  fx.git('add', '--', 'unrelated.txt');

  const result = fx.run('init', '--home', release.tag, '--target', fx.target);
  assert.equal(result.status, 0, report(result));
  assert.deepEqual(trackedPaths(fx), HOME_PATHS);
  assert.equal(fx.git('rev-list', '--count', 'HEAD').trim(), '1');
  assert.equal(fx.git('diff', '--cached', '--name-only').trim(), 'unrelated.txt', 'the staged file stays staged and out of the commit');
  assert.equal(readFileSync(join(fx.target, LOCK), 'utf8'), lockBytes(release));
  for (const { path } of HOME_FILES) assert.equal(existsSync(join(fx.target, path)), false, `${path} was written into the Home`);
  assert.deepEqual(readdirSync(cacheRoot(fx)), [release.receipt.digest.replace(':', '-')]);
  assertCache(fx, release);
});

// new behaviour
test('ANTI-REGRESSION: home update with no tag on a public Home reads the public catalog and activates the newest release by publish time', (t) => {
  // The newest by publish time carries a lower version number than the release published before it.
  const releases = [homeRelease(), homeRelease('v1.6.0', 43, 430, '2026-02-01T00:00:00Z'), homeRelease('v1.5.0', 42, 420, '2026-03-01T00:00:00Z')];
  const [locked, higher, newest] = releases;
  const fx = scratch(t, {
    legacy: Object.assign({}, ...releases.map((release) => attestReplies(release))),
    public: { ...Object.assign({}, ...releases.map(publicReplies)), [catalogPage(1)]: { body: JSON.stringify(releases.map((release) => release.metadata)) } },
  });
  fx.git('config', 'user.name', 'Home Owner');
  fx.git('config', 'user.email', 'owner@example.invalid');
  const init = fx.run('init', '--home', locked.tag, '--target', fx.target);
  assert.equal(init.status, 0, report(init));
  const c0 = fx.git('rev-parse', 'HEAD').trim();

  const result = fx.run('update', '--target', fx.target);
  assert.equal(result.status, 0, report(result));
  assert.match(result.stdout, new RegExp(`^update: no tag given; newest release by publish time is ${newest.tag.replaceAll('.', '\\.')}$`, 'm'));
  assert.equal(fx.git('rev-parse', 'HEAD^').trim(), c0, 'the update is not one commit on the branch');
  assert.equal(fx.git('diff', '--name-only', 'HEAD^', 'HEAD').trim(), LOCK);
  assert.equal(readFileSync(join(fx.target, LOCK), 'utf8'), lockBytes(newest));
  const { transcript } = result;
  assert.ok(transcript.some((call) => isDeepStrictEqual(call, publicGet(catalogPage(1)))), 'the public catalog was not read');
  const proof = publicProof(newest);
  const provenAt = transcript.findIndex((_, start) => proof.every((call, step) => isDeepStrictEqual(transcript[start + step], call)));
  assert.ok(provenAt >= 0, `the chosen release was not proven on the public route: ${JSON.stringify(transcript, null, 1)}`);
  const higherAt = transcript.findIndex((call) => 'fetch' in call && call.fetch.url === publicTag(higher.tag));
  assert.ok(higherAt === -1 || higherAt >= provenAt + proof.length, 'the release with the higher version number was read before the chosen one was proven');
  for (const call of result.transcript) {
    if ('gh' in call) assert.ok(call.gh.includes(`github.com/${PUBLIC}`), `a gh call left the public repository: ${call.gh}`);
    else assert.ok(call.fetch.url.startsWith(PUBLIC_API), `a fetch left the public repository: ${call.fetch.url}`);
  }
});

test('fabraik init --home TAG reruns: nothing to do exits 3, a missing cache is rebuilt, and files left by an interrupted run are adopted and committed', async (t) => {
  const release = homeRelease();
  await t.test('all in place, then the cache folder removed', (st) => {
    const fx = homeScratch(st, release);
    const first = fx.run('init', '--home', release.tag, '--target', fx.target);
    assert.equal(first.status, 0, report(first));
    const before = homeImage(fx);
    const again = fx.run('init', '--home', release.tag, '--target', fx.target);
    assert.equal(again.status, 3, report(again));
    assert.deepEqual(homeImage(fx), before);

    makeWritable(cacheFolder(fx, release));
    rmSync(cacheFolder(fx, release), { recursive: true });
    const rebuilt = fx.run('init', '--home', release.tag, '--target', fx.target);
    assert.equal(rebuilt.status, 0, report(rebuilt));
    assertCache(fx, release);
  });

  await t.test('all in place, rerun under each pathspec preference', (st) => {
    const fx = homeScratch(st, release);
    const first = fx.run('init', '--home', release.tag, '--target', fx.target);
    assert.equal(first.status, 0, report(first));
    const before = homeImage(fx);
    for (const name of ['GIT_GLOB_PATHSPECS', 'GIT_ICASE_PATHSPECS']) {
      const again = fx.runWith({ [name]: '1' }, 'init', '--home', release.tag, '--target', fx.target);
      assert.equal(again.status, 3, `${name}: ${report(again)}`);
      assert.match(again.stdout, /^already set up: nothing written; /m, `${name}: ${report(again)}`);
      assert.deepEqual(homeImage(fx), before, name);
    }
  });

  await t.test('the three files left untracked by an interrupted run', (st) => {
    const fx = homeScratch(st, release);
    const left = { [LOCK]: lockBytes(release), [PROJECT_LIST]: PROJECT_LIST_BYTES, [SETTINGS]: SETTINGS_BYTES };
    mkdirSync(join(fx.target, '.agents'));
    for (const [path, bytes] of Object.entries(left)) writeFileSync(join(fx.target, path), bytes);
    const adopted = fx.run('init', '--home', release.tag, '--target', fx.target);
    assert.equal(adopted.status, 0, report(adopted));
    assert.deepEqual(trackedPaths(fx), HOME_PATHS);
    for (const [path, bytes] of Object.entries(left)) assert.equal(readFileSync(join(fx.target, path), 'utf8'), bytes, path);
  });

  await t.test('a committed Home with no Git identity rebuilds its missing cache', (st) => {
    const fx = homeScratch(st, release);
    const first = fx.run('init', '--home', release.tag, '--target', fx.target);
    assert.equal(first.status, 0, report(first));
    const head = headOf(fx.target, fx.env);
    fx.git('config', '--unset', 'user.name');
    fx.git('config', '--unset', 'user.email');
    fx.git('config', 'user.useConfigOnly', 'true');
    makeWritable(cacheFolder(fx, release));
    rmSync(cacheFolder(fx, release), { recursive: true });
    const rebuilt = fx.runWith({ GIT_AUTHOR_NAME: undefined, GIT_AUTHOR_EMAIL: undefined, GIT_COMMITTER_NAME: undefined, GIT_COMMITTER_EMAIL: undefined, EMAIL: undefined }, 'init', '--home', release.tag, '--target', fx.target);
    assert.equal(rebuilt.status, 0, report(rebuilt));
    assertCache(fx, release);
    assert.equal(headOf(fx.target, fx.env), head);
    assert.equal(fx.git('rev-list', '--count', 'HEAD').trim(), '1');
  });
});

test('fabraik init --home TAG refuses and writes nothing', async (t) => {
  const release = homeRelease();
  const writeHomeFile = (fx, path, bytes) => {
    mkdirSync(dirname(join(fx.target, path)), { recursive: true });
    writeFileSync(join(fx.target, path), bytes);
  };
  const linkOutside = (fx, name, link) => {
    const outside = join(fx.base, name);
    mkdirSync(outside);
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(outside, link, process.platform === 'win32' ? 'junction' : 'dir');
    return { check: () => assert.deepEqual(readdirSync(outside), [], `${name} stays empty`) };
  };
  // Each case prepares a fresh Home and may name what the refusal must say; `prepare` may return another target, extra
  // environment, and a check of its own.
  const cases = [
    { what: 'manifest present', prepare: (fx) => writeHomeFile(fx, MANIFEST, '{}\n') },
    { what: 'lock for another tag', prepare: (fx) => writeHomeFile(fx, LOCK, lockBytes(homeRelease('v1.3.0', 40, 400))) },
    { what: 'lock with an unknown key', prepare: (fx) => writeHomeFile(fx, LOCK, lockBytes(release, { x: '1' })) },
    { what: 'lock with id 0', says: /lock id/, prepare: (fx) => writeHomeFile(fx, LOCK, lockBytes(release, { id: '0' })) },
    { what: 'lock for the same tag with another valid digest', says: /lock digest differs from the canonical release/, prepare: (fx) => writeHomeFile(fx, LOCK, lockBytes(release, { digest: `"sha256:${'1'.repeat(64)}"` })) },
    {
      what: 'a tracked lock deleted from the work tree', says: /\.agents\/fabraik-lock\.json is tracked at HEAD but missing; restore it from Git history/,
      prepare: (fx) => {
        const set = fx.run('init', '--home', release.tag, '--target', fx.target);
        assert.equal(set.status, 0, report(set));
        rmSync(join(fx.target, LOCK));
      },
    },
    {
      what: 'a tracked lock deleted under a replacement view that hides it', says: /\.agents\/fabraik-lock\.json is tracked at HEAD but missing; restore it from Git history/,
      prepare: (fx) => {
        const set = fx.run('init', '--home', release.tag, '--target', fx.target);
        assert.equal(set.status, 0, report(set));
        // HEAD's commit is replaced by one whose tree lacks the lock, built in an index of its own.
        const hidden = (...args) => {
          const step = spawnSync('git', ['-C', fx.target, ...args], { encoding: 'utf8', env: { ...fx.env, GIT_INDEX_FILE: join(fx.base, 'hidden-index') } });
          assert.equal(step.status, 0, step.stderr);
          return step.stdout.trim();
        };
        hidden('read-tree', 'HEAD');
        hidden('update-index', '--force-remove', LOCK);
        const head = fx.git('rev-parse', 'HEAD').trim();
        fx.git('replace', head, fx.git('commit-tree', hidden('write-tree'), '-m', 'the lock hidden').trim());
        assert.ok(!trackedPaths(fx).includes(LOCK), 'the replacement view still shows the lock');
        rmSync(join(fx.target, LOCK));
      },
    },
    {
      what: 'a lock committed at HEAD as a symlink', says: /the lock committed at HEAD is not a regular file; commit \.agents\/fabraik-lock\.json as a regular file/,
      prepare: (fx) => {
        // Git keeps a link's target in a blob, so the healthy lock text committed as a link parses as the lock.
        writeHomeFile(fx, LOCK, lockBytes(release));
        fx.git('update-index', '--add', '--cacheinfo', `120000,${fx.git('hash-object', '-w', LOCK).trim()},${LOCK}`);
        fx.git('-c', 'core.hooksPath=.git/disabled-hooks', 'commit', '--quiet', '-m', 'lock as a link');
        assert.match(fx.git('ls-tree', 'HEAD', '--', LOCK), /^120000 blob /);
      },
    },
    {
      what: 'a lock committed at HEAD as a folder', says: /the lock committed at HEAD is not a regular file; commit \.agents\/fabraik-lock\.json as a regular file/,
      prepare: (fx) => {
        writeHomeFile(fx, `${LOCK}/entry`, 'a file in a folder at the lock path\n');
        fx.commit();
        rmSync(join(fx.target, LOCK), { recursive: true });
        writeHomeFile(fx, LOCK, lockBytes(release));
        assert.match(fx.git('ls-tree', 'HEAD', '--', LOCK), /^040000 tree /);
      },
    },
    {
      what: 'a working lock that differs from the lock committed at HEAD', says: /lock differs from the lock committed at HEAD; restore \.agents\/fabraik-lock\.json from Git history/,
      prepare: (fx) => {
        writeHomeFile(fx, LOCK, lockBytes(homeRelease('v1.3.0', 40, 400)));
        writeHomeFile(fx, PROJECT_LIST, PROJECT_LIST_BYTES);
        writeHomeFile(fx, SETTINGS, SETTINGS_BYTES);
        fx.commit();
        writeHomeFile(fx, LOCK, lockBytes(release));
      },
    },
    {
      what: 'a lock committed at HEAD that is not valid JSON', says: /lock differs from the lock committed at HEAD; restore \.agents\/fabraik-lock\.json from Git history/,
      prepare: (fx) => {
        writeHomeFile(fx, LOCK, 'this is not json\n');
        writeHomeFile(fx, PROJECT_LIST, PROJECT_LIST_BYTES);
        writeHomeFile(fx, SETTINGS, SETTINGS_BYTES);
        fx.commit();
        writeHomeFile(fx, LOCK, lockBytes(release));
      },
    },
    {
      what: 'a corrupt current-branch ref with no working lock', says: /HEAD does not resolve to a commit/,
      prepare: (fx) => {
        // The Home is made again with loose refs, so that its current branch's ref is a file to corrupt.
        rmSync(join(fx.target, '.git'), { recursive: true });
        fx.git('init', '--quiet', '--ref-format=files');
        fx.git('config', 'maintenance.auto', 'false');
        fx.git('config', 'user.name', 'Home Owner');
        fx.git('config', 'user.email', 'owner@example.invalid');
        writeHomeFile(fx, 'README.md', 'a Home with history\n');
        fx.commit();
        // A malformed loose ref for the current branch makes HEAD exit 1 as an unborn branch does, though the branch exists.
        const ref = readFileSync(join(fx.target, '.git', 'HEAD'), 'utf8').trim().slice('ref: '.length);
        writeFileSync(join(fx.target, '.git', ref), 'not an object name\n');
        const resolved = spawnSync('git', ['-C', fx.target, 'rev-parse', '--verify', '--quiet', 'HEAD'], { encoding: 'utf8', env: fx.env });
        assert.equal(resolved.status, 1, `rev-parse exited ${resolved.status}`);
        assert.equal(existsSync(join(fx.target, LOCK)), false, 'a working lock exists');
      },
    },
    { what: 'invalid project list', prepare: (fx) => writeHomeFile(fx, PROJECT_LIST, 'not a project list\n') },
    { what: 'invalid settings', prepare: (fx) => writeHomeFile(fx, SETTINGS, '{"version":2}\n') },
    { what: 'failed attestation', legacy: { [verifyAssetLine(release)]: hash(release.bytes) } },
    {
      what: 'no Git identity', identity: false,
      prepare: (fx) => {
        fx.git('config', 'user.useConfigOnly', 'true');
        return { env: { GIT_AUTHOR_NAME: undefined, GIT_AUTHOR_EMAIL: undefined, GIT_COMMITTER_NAME: undefined, GIT_COMMITTER_EMAIL: undefined, EMAIL: undefined } };
      },
    },
    {
      // The target is a plain folder: only the inherited variables would make it the work tree of the scratch repository.
      what: 'an inherited GIT_DIR pointing to another repository',
      prepare: (fx) => {
        const plain = join(fx.base, 'plain');
        mkdirSync(plain);
        return { target: plain, env: { GIT_DIR: join(fx.target, '.git'), GIT_WORK_TREE: plain }, check: () => assert.deepEqual(readdirSync(plain), [], 'the plain folder stays empty') };
      },
    },
    { what: '.agents linked to an outside folder', prepare: (fx) => linkOutside(fx, 'outside-agents', join(fx.target, '.agents')) },
    { what: 'fabraik/releases linked to an outside folder', prepare: (fx) => linkOutside(fx, 'outside-releases', cacheRoot(fx)) },
    {
      what: 'an existing corrupt cache folder',
      prepare: (fx) => {
        for (const { path, bytes } of HOME_FILES) {
          const file = join(cacheFolder(fx, release), path);
          mkdirSync(dirname(file), { recursive: true });
          writeFileSync(file, path.endsWith('.md') ? `${bytes}edited\n` : bytes);
        }
      },
    },
  ];
  for (const { what, says, identity = true, legacy, prepare = () => undefined } of cases) {
    await t.test(what, (st) => {
      const fx = homeScratch(st, release, { identity, ...(legacy === undefined ? {} : { legacy }) });
      const { target = fx.target, env = {}, check = () => {} } = prepare(fx) ?? {};
      const before = homeImage(fx);
      const refused = fx.runWith(env, 'init', '--home', release.tag, '--target', target);
      assert.equal(refused.status, 1, report(refused));
      if (says) assert.match(refused.stdout, says, report(refused));
      assert.deepEqual(homeImage(fx), before);
      check();
    });
  }
});

test('fabraik init --home TAG commits on the real HEAD under a replacement view', (t) => {
  const release = homeRelease();
  const fx = homeScratch(t, release);
  writeFileSync(join(fx.target, 'unrelated.txt'), 'committed before the run\n');
  fx.commit();
  const real = fx.git('rev-parse', 'HEAD').trim();
  // A replacement of HEAD's commit by one with an empty tree hides the unrelated file from every read that honours it.
  const emptyTree = spawnSync('git', ['-C', fx.target, 'mktree'], { encoding: 'utf8', env: fx.env, input: '' });
  assert.equal(emptyTree.status, 0, emptyTree.stderr);
  fx.git('replace', real, fx.git('commit-tree', emptyTree.stdout.trim(), '-m', 'the file hidden').trim());
  assert.equal(fx.git('ls-tree', '-r', '--name-only', 'HEAD').trim(), '', 'the replacement view still shows the file');

  const result = fx.run('init', '--home', release.tag, '--target', fx.target);
  assert.equal(result.status, 0, report(result));
  const atReal = (...args) => {
    const step = spawnSync('git', ['-C', fx.target, ...args], { encoding: 'utf8', env: { ...fx.env, GIT_NO_REPLACE_OBJECTS: '1' } });
    assert.equal(step.status, 0, step.stderr);
    return step.stdout;
  };
  assert.equal(atReal('rev-parse', 'HEAD^').trim(), real, 'the new commit is not on the real HEAD');
  assert.deepEqual(atReal('ls-tree', '-r', '--name-only', 'HEAD').split('\n').filter(Boolean), ['unrelated.txt', ...HOME_PATHS].sort());
  assert.equal(atReal('show', 'HEAD:unrelated.txt'), 'committed before the run\n');
});

test('fabraik init --home TAG sets up a fresh Home whose refs are kept in the reftable format', (t) => {
  const release = homeRelease();
  const fx = homeScratch(t, release, { refFormat: 'reftable' });
  assert.equal(fx.git('rev-parse', '--show-ref-format'), 'reftable\n');
  assert.equal(headOf(fx.target, fx.env), '', 'the Home already has a commit');

  const result = fx.run('init', '--home', release.tag, '--target', fx.target);
  assert.equal(result.status, 0, report(result));
  assert.deepEqual(trackedPaths(fx), HOME_PATHS);
  assert.equal(fx.git('rev-list', '--count', 'HEAD').trim(), '1');
  assert.equal(readFileSync(join(fx.target, LOCK), 'utf8'), lockBytes(release));
  assertCache(fx, release);
});

test('fabraik init --home TAG sets up a fresh reftable Home though the handed environment carries GIT_DIR naming another repository', (t) => {
  const release = homeRelease();
  const fx = homeScratch(t, release, { refFormat: 'reftable' });
  assert.equal(fx.git('rev-parse', '--show-ref-format'), 'reftable\n');
  const other = join(fx.base, 'other');
  mkdirSync(other);
  const inOther = (...args) => spawnSync('git', ['-C', other, ...args], { encoding: 'utf8', env: fx.env });
  assert.equal(inOther('init', '--quiet').status, 0);
  assert.equal(inOther('-c', 'user.name=Other', '-c', 'user.email=other@example.invalid', 'commit', '--quiet', '--allow-empty', '-m', 'other').status, 0);
  const otherHead = headOf(other, fx.env);
  assert.notEqual(otherHead, '', 'the other repository has no commit');
  assert.equal(headOf(fx.target, fx.env), '', 'the Home already has a commit');

  const result = fx.runWith({ GIT_DIR: join(other, '.git') }, 'init', '--home', release.tag, '--target', fx.target);
  assert.equal(result.status, 0, report(result));
  assert.equal(fx.git('rev-list', '--count', 'HEAD').trim(), '1');
  assert.deepEqual(trackedPaths(fx), HOME_PATHS);
  assert.equal(headOf(other, fx.env), otherHead, 'the other repository moved');
});

test('fabraik init --home TAG sets up a fresh Home on an unborn branch whose name ends in a non-breaking space', (t) => {
  const release = homeRelease();
  const fx = homeScratch(t, release);
  writeFileSync(join(fx.target, 'README.md'), 'a commit on main\n');
  fx.commit();
  // A real `main` holds a commit; HEAD moves to an unborn branch whose name differs only by a trailing U+00A0.
  fx.git('branch', '-m', 'main');
  const main = fx.git('rev-parse', 'refs/heads/main');
  fx.git('symbolic-ref', 'HEAD', 'refs/heads/main\u00a0');
  assert.equal(fx.git('symbolic-ref', 'HEAD'), 'refs/heads/main\u00a0\n');
  assert.equal(fx.git('for-each-ref', '--format=%(refname)', 'refs/heads/main'), 'refs/heads/main\n');
  const head = spawnSync('git', ['-C', fx.target, 'rev-parse', '--verify', '--quiet', 'HEAD'], { encoding: 'utf8', env: fx.env });
  assert.equal(head.status, 1, `rev-parse exited ${head.status}`);

  const result = fx.run('init', '--home', release.tag, '--target', fx.target);
  assert.equal(result.status, 0, report(result));
  assert.equal(fx.git('symbolic-ref', 'HEAD'), 'refs/heads/main\u00a0\n');
  assert.equal(fx.git('rev-list', '--count', 'refs/heads/main\u00a0').trim(), '1');
  assert.deepEqual(fx.git('ls-tree', '-r', '--name-only', 'refs/heads/main\u00a0').split('\n').filter(Boolean), HOME_PATHS);
  assert.equal(fx.git('rev-parse', 'refs/heads/main'), main, 'main moved');
  assertCache(fx, release);
});

// `text` as the inside of a shell single-quoted string.
const shellEscaped = (text) => text.replaceAll("'", "'\\''");

// The PATH that puts a stand-in for a Git older than 2.45 before `path`: it rejects --no-lazy-fetch as such a Git does,
// drops GIT_NO_LAZY_FETCH, which such a Git ignores, and runs the real Git found on `path`. POSIX only.
// home-release.test.mjs keeps its own copy, because the two test files share no helper module.
function olderGitPath(base, path) {
  const folder = join(base, 'older-git');
  mkdirSync(folder);
  writeFileSync(join(folder, 'git'), [
    '#!/bin/sh',
    'for arg in "$@"; do',
    '  if [ "$arg" = --no-lazy-fetch ]; then echo "unknown option: --no-lazy-fetch" >&2; exit 129; fi',
    'done',
    'unset GIT_NO_LAZY_FETCH',
    `PATH='${shellEscaped(path)}'`,
    'export PATH',
    'exec git "$@"',
    '',
  ].join('\n'), { mode: 0o755 });
  return `${folder}${delimiter}${path}`;
}

// The PATH that puts a stand-in before `path` which runs `action`, a line of shell, whenever `argument` is one of the
// arguments of the call, and runs the real Git found on `path` otherwise. POSIX only.
function standInGitPath(base, name, path, argument, action) {
  const folder = join(base, name);
  mkdirSync(folder);
  writeFileSync(join(folder, 'git'), [
    '#!/bin/sh',
    'for arg in "$@"; do',
    `  if [ "$arg" = '${argument}' ]; then ${action}; fi`,
    'done',
    `PATH='${shellEscaped(path)}'`,
    'export PATH',
    'exec git "$@"',
    '',
  ].join('\n'), { mode: 0o755 });
  return `${folder}${delimiter}${path}`;
}

test('fabraik init --home TAG fetches nothing into a clone missing objects', async (t) => {
  const release = homeRelease();
  await t.test('a Git that can refuse a fetch', (st) => {
    const { fx, clone, before } = treelessClone(st, release);
    const result = fx.run('init', '--home', release.tag, '--target', clone);
    assert.equal(result.status, 1, report(result));
    assert.match(result.stdout, /^init --home: refused \(.*not a tree object.*\); nothing was written to the Home\.$/m, report(result));
    assert.deepEqual(treeDigest(clone), before, 'init wrote to the clone or fetched an object');
    assert.equal(existsSync(cacheBase(fx)), false, 'init built a cache');
  });

  await t.test('an older Git in a tree-less clone refuses with the Git it needs, and nothing is fetched', (st) => {
    if (process.platform === 'win32') {
      st.diagnostic('Not run: a shell script cannot stand in for git on Windows');
      return;
    }
    const { fx, clone, before } = treelessClone(st, release);
    const PATH = olderGitPath(fx.base, String(fx.env.PATH));
    const probe = spawnSync('git', ['--no-lazy-fetch', 'version'], { encoding: 'utf8', env: { ...fx.env, PATH } });
    assert.notEqual(probe.status, 0, 'the stand-in accepts --no-lazy-fetch as a current Git does');
    const result = fx.runWith({ PATH }, 'init', '--home', release.tag, '--target', clone);
    assert.equal(result.status, 1, report(result));
    assert.match(result.stdout, /^init --home: refused \(.*Git 2\.45 or later is needed to read a Home without fetching.*\); nothing was written to the Home\.$/m, report(result));
    assert.deepEqual(treeDigest(clone), before, 'init wrote to the clone or fetched an object');
    assert.equal(existsSync(cacheBase(fx)), false, 'init built a cache');
  });
});

test('fabraik init --home TAG under an older Git is refused for any Home and writes nothing', async (t) => {
  const release = homeRelease();
  const cases = [
    { what: 'an ordinary fresh Home without a lock', prepare: () => {} },
    {
      what: 'an ordinary Home with a committed lock',
      prepare: (fx) => {
        mkdirSync(join(fx.target, '.agents'), { recursive: true });
        writeFileSync(join(fx.target, LOCK), lockBytes(release));
        writeFileSync(join(fx.target, PROJECT_LIST), PROJECT_LIST_BYTES);
        writeFileSync(join(fx.target, SETTINGS), SETTINGS_BYTES);
        fx.commit();
      },
    },
  ];
  for (const { what, prepare } of cases) {
    await t.test(what, (st) => {
      if (process.platform === 'win32') {
        st.diagnostic('Not run: a shell script cannot stand in for git on Windows');
        return;
      }
      const fx = homeScratch(st, release);
      prepare(fx);
      const PATH = olderGitPath(fx.base, String(fx.env.PATH));
      const probe = spawnSync('git', ['--no-lazy-fetch', 'version'], { encoding: 'utf8', env: { ...fx.env, PATH } });
      assert.notEqual(probe.status, 0, 'the stand-in accepts --no-lazy-fetch as a current Git does');
      const before = homeImage(fx);
      const result = fx.runWith({ PATH }, 'init', '--home', release.tag, '--target', fx.target);
      assert.equal(result.status, 1, report(result));
      assert.match(result.stdout, /^init --home: refused \(.*Git 2\.45 or later is needed to read a Home without fetching.*\); nothing was written to the Home\.$/m, report(result));
      assert.deepEqual(homeImage(fx), before);
    });
  }
});

// A tree-filtered clone of a committed Home that holds none of the trees its HEAD names, with its content taken now.
/** @param {import('node:test').TestContext} t @param {ReturnType<typeof homeRelease>} release */
function treelessClone(t, release) {
  const fx = homeScratch(t, release);
  writeFileSync(join(fx.target, 'README.md'), 'a Home\n');
  fx.commit();
  const git = (cwd, ...args) => {
    const step = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env: fx.env });
    assert.equal(step.status, 0, step.stderr);
    return step.stdout.trim();
  };
  const remote = join(fx.base, 'remote.git');
  git(fx.base, 'clone', '--quiet', '--bare', fx.target, remote);
  git(remote, 'config', 'uploadpack.allowFilter', 'true');
  const clone = join(fx.base, 'clone');
  git(fx.base, 'clone', '--quiet', '--no-checkout', '--filter=tree:0', pathToFileURL(remote).href, clone);
  git(clone, 'config', 'user.name', 'Home Owner');
  git(clone, 'config', 'user.email', 'owner@example.invalid');
  const local = spawnSync('git', ['-C', clone, 'cat-file', '-e', 'HEAD^{tree}'], { encoding: 'utf8', env: { ...fx.env, GIT_NO_LAZY_FETCH: '1' } });
  assert.notEqual(local.status, 0, 'the clone already holds the tree HEAD names');
  return { fx, clone, before: treeDigest(clone) };
}

test('fabraik init --home TAG refuses when the cache cannot be published and leaves no staging folder', (t) => {
  const release = homeRelease();
  const fx = homeScratch(t, release);
  const held = cacheFolder(fx, release);
  const holder = 'a regular file holds the final name\n';
  mkdirSync(cacheRoot(fx), { recursive: true });
  writeFileSync(held, holder);
  const before = { tree: treeDigest(fx.target), head: headOf(fx.target, fx.env) };

  const refused = fx.run('init', '--home', release.tag, '--target', fx.target);
  assert.equal(refused.status, 1, report(refused));
  assert.deepEqual(readdirSync(cacheRoot(fx)).filter((name) => name.startsWith('.staging-')), []);
  assert.ok(lstatSync(held).isFile());
  assert.equal(readFileSync(held, 'utf8'), holder);
  assert.deepEqual({ tree: treeDigest(fx.target), head: headOf(fx.target, fx.env) }, before);
});

test('fabraik init --home TAG reports a staging folder it cannot create as a refusal, never a crash', (t) => {
  if (process.platform === 'win32' || process.getuid?.() === 0) {
    t.diagnostic('Not run: a read-only git folder refuses a new staging folder only on POSIX, and never for root');
    return;
  }
  const release = homeRelease();
  const fx = homeScratch(t, release);
  const gitFolder = join(fx.target, '.git');
  chmodSync(gitFolder, 0o555);
  // Restored here, not in t.after: after hooks run in the order they were added, so the scratch folder's removal would
  // run first and fail on the read-only git folder.
  try {
    const before = { tree: treeDigest(fx.target), head: headOf(fx.target, fx.env) };
    const refused = fx.run('init', '--home', release.tag, '--target', fx.target);
    assert.equal(refused.status, 1, report(refused));
    assert.match(refused.stdout, /^init --home: refused \(.*EACCES.*\); nothing was written to the Home\.$/m, report(refused));
    assert.doesNotMatch(refused.stderr, /^\s+at /m, report(refused));
    assert.deepEqual({ tree: treeDigest(fx.target), head: headOf(fx.target, fx.env) }, before);
  } finally {
    chmodSync(gitFolder, 0o755);
  }
});

test('fabraik init --home exits 2 with an answers file, --yes, a --from tag or a malformed tag', (t) => {
  const release = homeRelease();
  const fx = homeScratch(t, release);
  const before = homeImage(fx);
  const cases = [
    { what: 'an answers file', args: ['--home', release.tag, '--answers', fx.answersFile('answers.json', ANSWERS)] },
    { what: '--yes', args: ['--home', release.tag, '--yes'] },
    { what: 'a --from tag', args: ['--home', release.tag, '--from', 'v1.3.0'] },
    { what: 'a malformed tag', args: ['--home', 'not-a-tag'] },
  ];
  for (const { what, args } of cases) {
    const refused = fx.run('init', ...args, '--target', fx.target);
    assert.equal(refused.status, 2, `${what}: ${report(refused)}`);
    assert.deepEqual(refused.transcript, [], what);
    assert.deepEqual(homeImage(fx), before, what);
    assert.match(refused.stderr, /\| init --home <tag> \[--target <dir>\] \|/, `${what}: ${report(refused)}`);
  }
});

test('fabraik check on a Home reports the lock and cache healthy and refuses a corrupt lock with its cause', (t) => {
  const release = homeRelease();
  const fx = homeScratch(t, release);
  const set = fx.run('init', '--home', release.tag, '--target', fx.target);
  assert.equal(set.status, 0, report(set));

  const healthy = fx.run('check', '--target', fx.target);
  assert.equal(healthy.status, 0, report(healthy));
  assert.ok(healthy.stdout.split('\n').includes(`lock: healthy; ${release.tag} ${release.receipt.digest}, attested commit ${release.commit}`), report(healthy));
  assert.match(healthy.stdout, new RegExp(`^cache: healthy; .*${release.receipt.digest.replace(':', '-')} verified, 3 files read-only$`, 'm'), report(healthy));

  writeFileSync(join(fx.target, LOCK), lockBytes(release, { x: '1' }));
  const refused = fx.run('check', '--target', fx.target);
  assert.equal(refused.status, 1, report(refused));
  assert.match(refused.stdout, /^lock: refused \(lock has an unknown key "x"\); restore \.agents\/fabraik-lock\.json from Git history$/m, report(refused));
  assert.ok(refused.stdout.split('\n').includes('cache: not judged, because the lock was refused'), report(refused));
});

test('fabraik init refuses a target holding a Home lock before any board call and writes nothing', async (t) => {
  const LOCK_LINE = /^\.agents\/fabraik-lock\.json: this repository is a Fabraik Home; ordinary init would add a workflow tree beside its lock$/m;
  const PARENT_LINE = /^\.agents\/factory-manifest\.json: a parent folder of this path is a link or a file, so nothing is read or written there\. Put a real folder there and run again\.$/m;
  // Each case prepares a fresh scratch target, then init must refuse it, change nothing and make no board call.
  const refuses = async (what, says, prepare) => {
    await t.test(what, (st) => {
      const { base, target, run, answersFile } = scratch(st);
      if (prepare({ base, target }) === 'unsupported') return st.diagnostic('this Windows account may not create file symlinks (EPERM)');
      const before = treeDigest(target);
      const refused = run('init', '--target', target, '--answers', answersFile('answers.json', ANSWERS), '--yes');
      assert.equal(refused.status, 1, report(refused));
      assert.match(refused.stdout, says, report(refused));
      assert.doesNotMatch(refused.stderr, /^\s+at /m, report(refused));
      assert.deepEqual(treeDigest(target), before);
      assert.deepEqual(refused.transcript, []);
    });
  };
  await refuses('a regular file', LOCK_LINE, ({ target }) => {
    mkdirSync(join(target, '.agents'), { recursive: true });
    writeFileSync(join(target, LOCK), lockBytes(homeRelease()));
  });
  await refuses('a folder', LOCK_LINE, ({ target }) => mkdirSync(join(target, LOCK), { recursive: true }));
  await refuses('a file link', LOCK_LINE, ({ base, target }) => {
    mkdirSync(join(target, '.agents'), { recursive: true });
    writeFileSync(join(base, 'outside-lock.json'), lockBytes(homeRelease()));
    try {
      symlinkSync(join(base, 'outside-lock.json'), join(target, LOCK), 'file');
    } catch (error) {
      if (process.platform !== 'win32' || /** @type {NodeJS.ErrnoException} */ (error).code !== 'EPERM') throw error;
      return 'unsupported';
    }
  });
  await refuses('a regular file at .agents', PARENT_LINE, ({ target }) => writeFileSync(join(target, '.agents'), 'not a folder\n'));
  await refuses('.agents linked to an outside folder', PARENT_LINE, ({ base, target }) => {
    mkdirSync(join(base, 'outside-agents'));
    symlinkSync(join(base, 'outside-agents'), join(target, '.agents'), process.platform === 'win32' ? 'junction' : 'dir');
  });
});

// An empty folder as PATH leaves no Git to run; the command itself starts by process.execPath. POSIX only: Windows reads
// its search path from Path and from the system folders.
function emptyGitPath(st, fx) {
  if (process.platform === 'win32') {
    st.diagnostic('Not run: Windows finds programs beyond PATH');
    return undefined;
  }
  const PATH = join(fx.base, 'no-git');
  mkdirSync(PATH);
  return PATH;
}

test('fabraik init --home TAG and check report a Git that cannot be run', async (t) => {
  const release = homeRelease();
  await t.test('init refuses with the cause and writes nothing', (st) => {
    const fx = homeScratch(st, release);
    const PATH = emptyGitPath(st, fx);
    if (PATH === undefined) return;
    const before = homeImage(fx);
    const result = fx.runWith({ PATH }, 'init', '--home', release.tag, '--target', fx.target);
    assert.equal(result.status, 1, report(result));
    assert.match(result.stdout, /^init --home: refused \(Git could not be run \(ENOENT\)\); nothing was written to the Home\.$/m, report(result));
    assert.deepEqual(homeImage(fx), before);
  });

  await t.test('check logs it as unavailable and exits 4', (st) => {
    const fx = homeScratch(st, release);
    const PATH = emptyGitPath(st, fx);
    if (PATH === undefined) return;
    const result = fx.runWith({ PATH }, 'check', '--target', fx.target);
    assert.equal(result.status, 4, report(result));
    assert.ok(result.stdout.split('\n').includes('check unavailable: Git could not be run (ENOENT); install Git, then check again'), report(result));
  });
});

// What init prints, and exits 4 on, where the commit or the checkout does not hold the verified lock.
const LOCK_MISMATCH_LINE = 'init --home: incomplete: the lock committed at HEAD or the one in the checkout is not the lock this run verified; find what changed it before you rely on this Home';

test('fabraik check logs a variable listing ended by a signal as Git not running and exits 4', (t) => {
  if (process.platform === 'win32') return t.skip('a shell script cannot stand in for git on Windows');
  const fx = homeScratch(t, homeRelease());
  const PATH = standInGitPath(fx.base, 'listing-kill-git', String(fx.env.PATH), '--local-env-vars', 'kill -KILL $$');
  const version = spawnSync('git', ['--version'], { encoding: 'utf8', env: { ...fx.env, PATH } });
  assert.equal(version.status, 0, 'the stand-in does not answer --version');
  const listing = spawnSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8', env: { ...fx.env, PATH } });
  assert.equal(listing.signal, 'SIGKILL', 'the stand-in does not end the listing by a signal');
  const result = fx.runWith({ PATH }, 'check', '--target', fx.target);
  assert.equal(result.status, 4, report(result));
  assert.ok(result.stdout.split('\n').includes('check unavailable: Git could not be run (SIGKILL); install Git, then check again'), report(result));
});

test('fabraik init --home TAG reports a Git filter that changed the committed lock as incomplete', (t) => {
  const release = homeRelease();
  const fx = homeScratch(t, release);
  writeFileSync(join(fx.target, '.gitattributes'), `${LOCK} filter=wipe\n`);
  fx.git('config', 'filter.wipe.clean', 'cat >/dev/null; printf "{}"');

  const result = fx.run('init', '--home', release.tag, '--target', fx.target);
  assert.equal(result.status, 4, report(result));
  assert.ok(result.stdout.split('\n').includes(LOCK_MISMATCH_LINE), report(result));
});

test('fabraik check runs no program from the target through a relative PATH entry, and judges the Home normally', (t) => {
  if (process.platform === 'win32') return t.skip('a shell script cannot stand in for git on Windows');
  const release = homeRelease();
  const fx = homeScratch(t, release);
  const set = fx.run('init', '--home', release.tag, '--target', fx.target);
  assert.equal(set.status, 0, report(set));
  const marker = join(fx.base, 'target-git-ran');
  mkdirSync(join(fx.target, 'bin'));
  writeFileSync(join(fx.target, 'bin', 'git'), `#!/bin/sh\necho ran >'${shellEscaped(marker)}'\nexit 1\n`, { mode: 0o755 });

  const result = fx.runWith({ PATH: `bin${delimiter}${fx.env.PATH}` }, 'check', '--target', fx.target);
  assert.equal(existsSync(marker), false, `check ran the Git program in the target\n${report(result)}`);
  assert.equal(result.status, 0, report(result));
  assert.ok(result.stdout.split('\n').includes(`lock: healthy; ${release.tag} ${release.receipt.digest}, attested commit ${release.commit}`), report(result));
});

test('fabraik check on a target that is a regular file names it as no worktree root, never as a program that cannot be run', (t) => {
  const fx = homeScratch(t, homeRelease());
  const file = join(fx.base, 'a-file');
  writeFileSync(file, 'not a folder\n');

  const result = fx.run('check', '--target', file);
  assert.equal(result.status, 4, report(result));
  assert.match(result.stdout, /^check unavailable: .*target is not a git-worktree root.*; name the top folder of an accessible git worktree with --target DIR$/m, report(result));
  assert.doesNotMatch(result.stdout, /Git could not be run/, report(result));
});

test('fabraik check with GIT_TRACE set reports no incomplete listing and judges the Home normally', (t) => {
  const release = homeRelease();
  const fx = homeScratch(t, release);
  const set = fx.run('init', '--home', release.tag, '--target', fx.target);
  assert.equal(set.status, 0, report(set));

  const result = fx.runWith({ GIT_TRACE: '1' }, 'check', '--target', fx.target);
  assert.doesNotMatch(result.stdout, /incomplete list/, report(result));
  assert.equal(result.status, 0, report(result));
  assert.ok(result.stdout.split('\n').includes(`lock: healthy; ${release.tag} ${release.receipt.digest}, attested commit ${release.commit}`), report(result));
});

test('fabraik check reports the diagnostic of a variable listing that ends with exit 128', (t) => {
  if (process.platform === 'win32') return t.skip('a shell script cannot stand in for git on Windows');
  const fx = homeScratch(t, homeRelease());
  const PATH = standInGitPath(fx.base, 'listing-diagnostic-git', String(fx.env.PATH), '--local-env-vars', 'echo "fatal: stand-in diagnostic" >&2; exit 128');
  const listing = spawnSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8', env: { ...fx.env, PATH } });
  assert.equal(listing.status, 128, 'the stand-in does not end the listing with exit 128');

  const result = fx.runWith({ PATH }, 'check', '--target', fx.target);
  assert.equal(result.status, 4, report(result));
  assert.match(result.stdout, /^check unavailable: .*fatal: stand-in diagnostic/m, report(result));
});

// The stand-in `commit` tests below place the verified lock's twin, another digest, in the checkout.
const tamperedLock = (fx, release) => {
  const path = join(fx.base, 'tampered-lock.json');
  const bytes = lockBytes(release, { digest: `"sha256:${'2'.repeat(64)}"` });
  writeFileSync(path, bytes);
  return { path, bytes };
};

test('fabraik init --home TAG reports a commit that holds another lock in both HEAD and the checkout as incomplete', (t) => {
  if (process.platform === 'win32') return t.skip('a shell script cannot stand in for git on Windows');
  const release = homeRelease();
  const fx = homeScratch(t, release);
  const tampered = tamperedLock(fx, release);
  const PATH = standInGitPath(fx.base, 'both-copies-git', String(fx.env.PATH), 'commit', `cp '${shellEscaped(tampered.path)}' '${shellEscaped(join(fx.target, LOCK))}' && git -C '${shellEscaped(fx.target)}' add -- ${LOCK}`);

  const result = fx.runWith({ PATH }, 'init', '--home', release.tag, '--target', fx.target);
  assert.equal(fx.git('show', `HEAD:${LOCK}`), tampered.bytes, 'the stand-in did not change the committed lock');
  assert.equal(readFileSync(join(fx.target, LOCK), 'utf8'), tampered.bytes, 'the stand-in did not change the checked-out lock');
  assert.equal(result.status, 4, report(result));
  assert.ok(result.stdout.split('\n').includes(LOCK_MISMATCH_LINE), report(result));
});

test('fabraik init --home TAG reports a checked-out lock another than the verified one, under a commit that holds the verified one, as incomplete', (t) => {
  if (process.platform === 'win32') return t.skip('a shell script cannot stand in for git on Windows');
  const release = homeRelease();
  const fx = homeScratch(t, release);
  const tampered = tamperedLock(fx, release);
  const real = shellEscaped(String(fx.env.PATH));
  const PATH = standInGitPath(fx.base, 'checkout-only-git', String(fx.env.PATH), 'commit', `(PATH='${real}'; export PATH; git "$@") || exit $?; cp '${shellEscaped(tampered.path)}' '${shellEscaped(join(fx.target, LOCK))}'; exit 0`);

  const result = fx.runWith({ PATH }, 'init', '--home', release.tag, '--target', fx.target);
  assert.equal(fx.git('show', `HEAD:${LOCK}`), lockBytes(release), 'the commit does not hold the verified lock');
  assert.equal(readFileSync(join(fx.target, LOCK), 'utf8'), tampered.bytes, 'the stand-in did not change the checked-out lock');
  assert.equal(result.status, 4, report(result));
  assert.ok(result.stdout.split('\n').includes(LOCK_MISMATCH_LINE), report(result));
});

test('fabraik init --home TAG reports a committed lock Git cannot read as incomplete, never as a filter', (t) => {
  if (process.platform === 'win32') return t.skip('a shell script cannot stand in for git on Windows');
  const release = homeRelease();
  const fx = homeScratch(t, release);
  const PATH = standInGitPath(fx.base, 'unreadable-git', String(fx.env.PATH), 'cat-file', 'echo "fatal: unreadable object" >&2; exit 128');

  const result = fx.runWith({ PATH }, 'init', '--home', release.tag, '--target', fx.target);
  assert.equal(fx.git('rev-list', '--count', 'HEAD').trim(), '1', 'init did not reach its commit');
  assert.equal(result.status, 4, report(result));
  assert.match(result.stdout, /^init --home: incomplete: the lock committed at HEAD could not be read \(.*unreadable object.*\); run fabraik check to judge it$/m, report(result));
  assert.doesNotMatch(result.stdout, /Git filter/, report(result));
});

test('fabraik init --home TAG refuses a HEAD that names an absent tag as not a branch, and writes nothing', (t) => {
  const release = homeRelease();
  const fx = homeScratch(t, release);
  writeFileSync(join(fx.target, '.git', 'HEAD'), 'ref: refs/tags/absent\n');
  assert.equal(fx.git('symbolic-ref', 'HEAD'), 'refs/tags/absent\n');
  const before = homeImage(fx);

  const result = fx.run('init', '--home', release.tag, '--target', fx.target);
  assert.equal(result.status, 1, report(result));
  assert.match(result.stdout, /^init --home: refused \(HEAD names refs\/tags\/absent, not a branch; check out a branch\); nothing was written to the Home\.$/m, report(result));
  assert.deepEqual(homeImage(fx), before);
});

test('fabraik init --home TAG refuses a HEAD that names an absent tag as not a branch though a valid lock is uncommitted, and writes nothing', (t) => {
  const release = homeRelease();
  const fx = homeScratch(t, release);
  mkdirSync(join(fx.target, '.agents'), { recursive: true });
  writeFileSync(join(fx.target, LOCK), lockBytes(release));
  writeFileSync(join(fx.target, '.git', 'HEAD'), 'ref: refs/tags/absent\n');
  assert.equal(fx.git('symbolic-ref', 'HEAD'), 'refs/tags/absent\n');
  const before = homeImage(fx);

  const result = fx.run('init', '--home', release.tag, '--target', fx.target);
  assert.equal(result.status, 1, report(result));
  assert.match(result.stdout, /^init --home: refused \(HEAD names refs\/tags\/absent, not a branch; check out a branch\); nothing was written to the Home\.$/m, report(result));
  assert.deepEqual(homeImage(fx), before);
});

test('fabraik init --home TAG rebuilds the cache of a Home on a HEAD that names a tag, writing no Home file and moving no ref', (t) => {
  const release = homeRelease();
  const fx = homeScratch(t, release);
  const set = fx.run('init', '--home', release.tag, '--target', fx.target);
  assert.equal(set.status, 0, report(set));
  fx.git('tag', 'v1');
  writeFileSync(join(fx.target, '.git', 'HEAD'), 'ref: refs/tags/v1\n');
  assert.equal(fx.git('symbolic-ref', 'HEAD'), 'refs/tags/v1\n');
  makeWritable(cacheBase(fx));
  rmSync(cacheBase(fx), { recursive: true });
  const state = () => ({ tree: treeDigest(fx.target), head: headOf(fx.target, fx.env), tag: fx.git('rev-parse', 'refs/tags/v1') });
  const before = state();

  const result = fx.run('init', '--home', release.tag, '--target', fx.target);
  assert.equal(result.status, 0, report(result));
  assert.deepEqual(state(), before);
  assertCache(fx, release);
});

test('fabraik init --home TAG refuses a HEAD that names a tag, not a branch, and writes nothing', (t) => {
  const release = homeRelease();
  const fx = homeScratch(t, release);
  writeFileSync(join(fx.target, 'README.md'), 'a Home\n');
  fx.commit();
  fx.git('tag', 'v1');
  writeFileSync(join(fx.target, '.git', 'HEAD'), 'ref: refs/tags/v1\n');
  assert.equal(fx.git('symbolic-ref', 'HEAD'), 'refs/tags/v1\n');
  const tag = fx.git('rev-parse', 'refs/tags/v1');
  const before = homeImage(fx);

  const result = fx.run('init', '--home', release.tag, '--target', fx.target);
  assert.equal(result.status, 1, report(result));
  assert.match(result.stdout, /^init --home: refused \(HEAD names refs\/tags\/v1, not a branch; check out a branch\); nothing was written to the Home\.$/m, report(result));
  assert.equal(fx.git('rev-parse', 'refs/tags/v1'), tag, 'the tag moved');
  assert.deepEqual(homeImage(fx), before);
});

// The standalone builder package of a version 3 docs release, by hand: its package manifest declares fabraikProductDocs 3
// and a docs:open script, `open.mjs` holds OPEN, and every other file is one line naming itself.
const DOCS_OPEN = '// the fixture builder open.mjs\n';
const DOCS_PACKAGE_PATHS = ['.gitignore', 'build-facts.mjs', 'build.mjs', 'docusaurus.config.mjs', 'open.mjs', 'package-lock.json', 'page-checks.mjs', 'preview.mjs', 'releases.mjs', 'rule-source.mjs', 'search.mjs', 'serve.mjs', 'sidebar-places.mjs', 'sidebars.mjs', 'site-profile.mjs', 'src/components/ReleaseNotice.js', 'src/css/custom.css', 'src/theme/DocItem/Content/index.js', 'src/theme/Footer/index.js', 'src/theme/MDXComponents.js', 'src/theme/Mermaid/index.js', 'src/theme/SearchBar/index.js'];
const DOCS_NOTICE_PATHS = ['LICENSE', 'COPYRIGHT', 'prism-react-renderer-2.4.1.LICENSE', '.gitattributes'];
const DOCS_V3_FILES = [
  ...HOME_FILES,
  ...DOCS_PACKAGE_PATHS.map((path) => ({ path: `docs-site/${path}`, bytes: path === 'open.mjs' ? DOCS_OPEN : `// ${path}\n` })),
  { path: 'docs-site/package.json', bytes: '{"name":"fixture-builder","fabraikProductDocs":3,"scripts":{"docs:open":"node open.mjs"}}\n' },
  ...DOCS_NOTICE_PATHS.map((name) => ({ path: `.agents/licenses/fabraik/${name}`, bytes: `notice ${name}\n` })),
];

// new behaviour
test("fabraik docs preview runs Home's verified builder against a relative target and removes its own workspace", { skip: process.platform === 'win32' && 'the stand-in npm is a POSIX script' }, (t) => {
  const release = homeRelease(HOME_TAG, 41, 410, undefined, DOCS_V3_FILES);
  const fx = homeScratch(t, release);
  const setUp = fx.run('init', '--home', release.tag, '--target', fx.target);
  assert.equal(setUp.status, 0, report(setUp));
  const product = join(fx.target, 'projects', 'widgets');
  mkdirSync(product, { recursive: true });
  const init = spawnSync('git', ['init', '--quiet', product], { encoding: 'utf8', env: fx.env });
  assert.equal(init.status, 0, init.stderr);
  // The stand-in npm records where it ran, with what, and for which product, then exits 9 unless it runs in a folder
  // holding the version 3 package manifest with a docs:open script and the release's own open.mjs.
  const fakeNpm = join(fx.base, 'fake-npm');
  const record = join(fx.base, 'npm-record.json');
  mkdirSync(fakeNpm);
  writeFileSync(join(fakeNpm, 'npm'), [
    `#!${process.execPath}`,
    "const { readFileSync, writeFileSync } = require('node:fs');",
    `writeFileSync(${JSON.stringify(record)}, JSON.stringify({ cwd: process.cwd(), args: process.argv.slice(2), root: process.env.FABRAIK_DOCS_PRODUCT_ROOT }));`,
    'try {',
    "  const manifest = JSON.parse(readFileSync('package.json', 'utf8'));",
    `  if (manifest.scripts?.['docs:open'] === undefined || manifest.fabraikProductDocs !== 3 || readFileSync('open.mjs', 'utf8') !== ${JSON.stringify(DOCS_OPEN)}) process.exit(9);`,
    '} catch { process.exit(9); }',
    '',
  ].join('\n'), { mode: 0o755 });
  const path = Object.keys(fx.env).find((name) => name.toUpperCase() === 'PATH') ?? 'PATH';

  const result = fx.runIn(product, { [path]: `${fakeNpm}${delimiter}${fx.env[path]}` }, 'docs', 'preview', '--target', '.');
  assert.equal(result.status, 0, report(result));
  const ran = JSON.parse(readFileSync(record, 'utf8'));
  assert.deepEqual(ran.args, ['run', 'docs:open']);
  assert.equal(ran.root, realpathSync(product));
  const previews = join(realpathSync(cacheBase(fx)), 'fabraik', 'docs-preview');
  assert.equal(dirname(dirname(ran.cwd)), previews, 'the builder ran in a workspace under the docs-preview folder');
  assert.equal(existsSync(dirname(ran.cwd)), false, 'its workspace is gone afterwards');
  assert.deepEqual(readdirSync(previews), [], 'the docs-preview folder holds nothing afterwards');

  const extra = fx.runIn(product, {}, 'docs', 'preview', 'extra');
  assert.equal(extra.status, 2, report(extra));
  assert.match(extra.stderr, USAGE, report(extra));
});
