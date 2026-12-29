// home-release.test.mjs — a Home's lock and cache: runCheck on a Home re-verifies its lock against the attested release and its
// cache against that release, and runUpdate on a Home activates another release with a one-file lock commit. A Home is
// written here by hand from synthetic releases of three or four files, one executable: lock bytes, and a cache folder
// whose files and modes the test sets itself. The releases and their one catalog page are served in process by an
// `exec` double (the attestation calls) and a mocked `fetch` (the public release route). No expected value is computed
// by the production code under test.
// One in-process runHomeInit test publishes a competing lock mid-run, the update tests move the Home's branch or lock
// from inside the `exec` and `log` doubles, two unit tests call localReadEnv and unbornHead directly, and one runs Git's
// own existence check on scratch repositories of both ref formats. The hold tests enrol one real project clone in the
// Home's committed list and answer its Herdr space, job terminals and origin identity through injected `herdrApp`, `hc`
// and `gh` doubles, with real delivery-lane records and locks under a scratch delivery state.
// Run: node --test scripts/lib/home-release.test.mjs
//
// Price tag: a few dozen scratch git repositories and small cache folders; no test reaches GitHub.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { appendFileSync, chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, join, normalize } from 'node:path';
import { pathToFileURL } from 'node:url';
import { shortAlias, shortNameOf } from '../../src/scripts/lib/board-toolkit-copy.mjs';
import { lockLeadFile } from '../../src/scripts/lib/cap-lock.mjs';
import { DELIVERY_ID, DELIVERY_LOCK_LEAF, DELIVERY_ORIGIN, DELIVERY_REPO, deliveryWorld } from '../../src/scripts/lib/coordinator-fixtures.mjs';
import { runCheck } from './fabraik-check.mjs';
import * as docsModule from './fabraik-docs.mjs';
import { runUpdate } from './fabraik-update.mjs';
import { MANIFEST_PATH, gitEnvironment, honoursFileModes } from '../../src/scripts/lib/factory-sync.mjs';
import { runHomeInit } from './home-init.mjs';
import { localReadEnv, parseLock, renderLock, unbornHead } from './home-release.mjs';

// The namespace import, never a named one, so this file loads and its tests register before runDocsPreview exists; `docs`
// is the module typed as the preview's callers use it.
const docs = /** @type {{ runDocsPreview: (options: Record<string, unknown>) => Promise<number> }} */ (/** @type {unknown} */ (docsModule));

const TAG = 'v1.4.0';
const CANONICAL = 'merzalimited/fabraik';
const COMMIT = '0123456789abcdef0123456789abcdef01234567';
const ID = 41;
const ASSET_ID = 410;
const LOCK = '.agents/fabraik-lock.json';
const FILES = [
  { path: '.githooks/home-fixture', bytes: '#!/bin/sh\nexit 0\n', executable: true },
  { path: 'docs/home-fixture.md', bytes: '# Home fixture\n' },
  { path: 'scripts/lib/home-fixture.mjs', bytes: 'export const fixture = 1;\n' },
];

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const RELEASES = `https://api.github.com/repos/${CANONICAL}/releases`;

// A synthetic release from hand-written files: its payload, metadata, digest, cache folder name and the folders its
// files sit in.
function release({ tag, id, assetId, commit, publishedAt, files, decisions = ['Keep customer files.'], adoptable = /** @type {string[] | undefined} */ (undefined) }) {
  const entries = files.map(({ path, bytes, executable }) => ({ path, ...(executable ? { executable: true } : {}), sha256: hash(bytes) }));
  const payload = JSON.stringify({
    format: adoptable === undefined ? 1 : 2, tag, renderer: 1, decisions, requiredSettings: [], ...(adoptable === undefined ? {} : { adoptable }),
    manifest: { canonical: CANONICAL, entries },
    files: files.map(({ path, bytes }) => ({ path, base64: Buffer.from(bytes).toString('base64') })),
  });
  const digest = `sha256:${hash(payload)}`;
  const metadata = JSON.stringify({
    id, url: `${RELEASES}/${id}`, tag_name: tag, draft: false, prerelease: false, immutable: true, published_at: publishedAt,
    assets: [{ id: assetId, url: `${RELEASES}/assets/${assetId}`, name: 'fabraik-release.json', state: 'uploaded', size: Buffer.byteLength(payload), digest }],
  });
  const folders = [...new Set(files.flatMap(({ path }) => path.split('/').slice(0, -1).map((_, at, parts) => parts.slice(0, at + 1).join('/'))))];
  return { tag, id, assetId, commit, files, payload, digest, metadata, folders, folderName: digest.replace(':', '-') };
}

// T1 is the release every `home check` and `home init` test serves. T2 and T3 are the update targets: T3 is the newest
// by publish time and carries a lower version number than T2, and only T2 ships the builder seat.
const T1 = release({ tag: TAG, id: ID, assetId: ASSET_ID, commit: COMMIT, publishedAt: '2026-01-01T00:00:00Z', files: FILES });
const T2 = release({
  tag: 'v1.6.0', id: 43, assetId: 430, commit: '2'.repeat(40), publishedAt: '2026-02-01T00:00:00Z',
  files: [FILES[0], { path: 'docs/home-fixture.md', bytes: '# Home fixture, release two\n' }, FILES[2], { path: '.claude/agents/builder.md', bytes: '---\nname: builder\nmodel: opus\n---\n' }],
  adoptable: ['Standards rule: release two.'],
});
const T3 = release({
  tag: 'v1.5.0', id: 42, assetId: 420, commit: '3'.repeat(40), publishedAt: '2026-03-01T00:00:00Z',
  files: [FILES[0], { path: 'docs/home-fixture.md', bytes: '# Home fixture, release three\n' }, FILES[2]],
  decisions: ['Choose release three.'], adoptable: ['Retired check: "three"\nlines.'],
});
// The hold's releases ship both contract files an activation is judged by: DELIVERY_LANE_CONTRACT (workflow-pin.mjs) and
// HOME_COORDINATOR_CONTRACT (coordinator.mjs). Against HOLD_BASE, each of the next two changes one contract alone and the
// last changes neither.
const LANE_CONTRACT = 'scripts/lib/delivery-lane-contract.test.mjs';
const HOME_CONTRACT = 'scripts/lib/herdr-cleanup.mjs';
const holdRelease = (tag, id, publishedAt, { lane = '// lane v1\n', coordinator = '// coordinator v1\n', docs = '# Home fixture, contracts\n' } = {}) => release({
  tag, id, assetId: id * 10, commit: `${'c'.repeat(38)}${id}`, publishedAt,
  files: [FILES[0], { path: 'docs/home-fixture.md', bytes: docs }, FILES[2], { path: LANE_CONTRACT, bytes: lane }, { path: HOME_CONTRACT, bytes: coordinator }],
});
const HOLD_BASE = holdRelease('v2.0.0', 50, '2026-04-01T00:00:00Z');
const LANE_ONLY = holdRelease('v2.1.0', 51, '2026-04-02T00:00:00Z', { lane: '// lane v2\n' });
const COORDINATOR_ONLY = holdRelease('v2.2.0', 52, '2026-04-03T00:00:00Z', { coordinator: '// coordinator v2\n' });
const NEITHER = holdRelease('v2.3.0', 53, '2026-04-04T00:00:00Z', { docs: '# Home fixture, contracts, edited\n' });
const { payload, digest: DIGEST, metadata: METADATA, folderName: FOLDER_NAME, folders: FOLDERS } = T1;
const OTHER_DIGEST = `sha256:${'1'.repeat(64)}`;

// The builder package of a standalone docs release, by hand: its package manifest declares `version` and a docs:open
// script, and every other file is one line naming itself. V3 and V2 share T1's tag, ids and commit, so `serve` serves
// them in T1's place and each Home locked to one holds that release's cache.
const DOCS_PACKAGE_PATHS = ['.gitignore', 'build-facts.mjs', 'build.mjs', 'docusaurus.config.mjs', 'open.mjs', 'package-lock.json', 'page-checks.mjs', 'preview.mjs', 'releases.mjs', 'rule-source.mjs', 'search.mjs', 'serve.mjs', 'sidebar-places.mjs', 'sidebars.mjs', 'site-profile.mjs', 'src/components/ReleaseNotice.js', 'src/css/custom.css', 'src/theme/DocItem/Content/index.js', 'src/theme/Footer/index.js', 'src/theme/MDXComponents.js', 'src/theme/Mermaid/index.js', 'src/theme/SearchBar/index.js'];
const DOCS_NOTICE_PATHS = ['LICENSE', 'COPYRIGHT', 'prism-react-renderer-2.4.1.LICENSE', '.gitattributes'];
const docsRelease = (version) => release({
  tag: TAG, id: ID, assetId: ASSET_ID, commit: COMMIT, publishedAt: '2026-01-01T00:00:00Z',
  files: [
    ...FILES,
    ...DOCS_PACKAGE_PATHS.map((path) => ({ path: `docs-site/${path}`, bytes: `// ${path}\n` })),
    { path: 'docs-site/package.json', bytes: `{"name":"fixture-builder","fabraikProductDocs":${version},"scripts":{"docs:open":"node open.mjs"}}\n` },
    ...DOCS_NOTICE_PATHS.map((name) => ({ path: `.agents/licenses/fabraik/${name}`, bytes: `notice ${name}\n` })),
  ],
});
const V3 = docsRelease(3);
const V2 = docsRelease(2);

// The lock bytes a Home locked to the release holds, written out by hand; `fields` replace or add raw JSON values.
function lockText(fields = {}) {
  const record = { version: '1', canonical: `"${CANONICAL}"`, tag: `"${TAG}"`, commit: `"${COMMIT}"`, id: String(ID), assetId: String(ASSET_ID), digest: `"${DIGEST}"`, ...fields };
  return `{\n${Object.entries(record).map(([key, value]) => `  "${key}": ${value}`).join(',\n')}\n}\n`;
}

// The lock bytes a Home locked to `locked` holds.
const lockFor = (locked) => lockText({ tag: `"${locked.tag}"`, commit: `"${locked.commit}"`, id: String(locked.id), assetId: String(locked.assetId), digest: `"${locked.digest}"` });

// The releases served the way GitHub serves them: attestation through `exec`, metadata, assets and the one catalog
// page through fetch. `metadata` and `asset` replace T1's; `catalog` lists the releases the catalog page holds, and
// `onCatalog` runs when that page is requested, before the reply.
function serve(t, { metadata = METADATA, asset = payload, catalog = [T1, T2, T3], onCatalog = async () => {} } = {}) {
  const others = [T2, T3, HOLD_BASE, LANE_ONLY, COORDINATOR_ONLY, NEITHER];
  t.mock.method(globalThis, 'fetch', async (input) => {
    const url = String(input);
    if (url === `${RELEASES}/tags/${TAG}`) return new Response(metadata);
    if (url === `${RELEASES}/assets/${ASSET_ID}`) return new Response(asset);
    for (const other of others) {
      if (url === `${RELEASES}/tags/${other.tag}`) return new Response(other.metadata);
      if (url === `${RELEASES}/assets/${other.assetId}`) return new Response(other.payload);
    }
    if (url === `${RELEASES}?per_page=100&page=1`) {
      await onCatalog();
      return new Response(`[${catalog.map((listed) => listed.metadata).join(',')}]`);
    }
    throw new Error(`unexpected fetch ${url}`);
  });
  return (args) => {
    if (args[0] === 'release' && args[1] === 'verify') {
      const verified = [T1, ...others].find((candidate) => candidate.tag === args[2]);
      if (verified === undefined) throw new Error(`unexpected release ${args[2]}`);
      return JSON.stringify({ attestation: {}, verificationResult: { statement: { subject: [{ uri: `pkg:github/${CANONICAL}@${verified.tag}`, digest: { sha1: verified.commit } }] } } });
    }
    if (args[0] === 'release' && args[1] === 'verify-asset') return '';
    throw new Error(`unexpected gh invocation: ${args.join(' ')}`);
  };
}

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

// The read-only cache folder of `cached` under the cache root `root`, written from its hand-written files; `change`
// edits the files before they are made read-only.
/** @param {string} root @param {ReturnType<typeof release>} cached @param {(folder: string) => void} [change] */
function writeCache(root, cached, change = () => {}) {
  const folder = join(root, cached.folderName);
  for (const { path, bytes } of cached.files) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), bytes);
  }
  change(folder);
  for (const { path, executable } of cached.files) chmodSync(join(folder, path), executable ? 0o555 : 0o444);
  if (process.platform !== 'win32') {
    for (const path of cached.folders) chmodSync(join(folder, path), 0o555);
    chmodSync(folder, 0o555);
  }
  return folder;
}

// A Home: a git work tree holding `lock` (unless null) with `committed` (by default the same bytes, unless null) committed
// at HEAD, and the cache the files of `locked` (by default T1) make, read-only, unless `cache` is false. The cache sits
// where the platform keeps it, under the scratch folder.
// `refFormat`, where given, pins the ref store's format.
/** @param {import('node:test').TestContext} t @param {{ locked?: ReturnType<typeof release>, lock?: string | null, committed?: string | null, cache?: boolean, refFormat?: string }} [options] */
function home(t, { locked = T1, lock = lockFor(locked), committed = lock, cache = true, refFormat } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'fabraik-home-check-'));
  t.after(() => {
    makeWritable(base);
    rmSync(base, { recursive: true, force: true });
  });
  const target = join(base, 'target');
  const user = join(base, 'home');
  mkdirSync(user);
  const init = spawnSync('git', ['init', '--quiet', ...(refFormat === undefined ? [] : [`--ref-format=${refFormat}`]), target], { encoding: 'utf8', env: gitEnvironment() });
  assert.equal(init.status, 0, init.stderr);
  if (committed !== null) {
    mkdirSync(join(target, '.agents'));
    writeFileSync(join(target, LOCK), committed);
    const hooks = `core.hooksPath=${join(base, 'no-hooks')}`;
    for (const args of [['add', LOCK], ['-c', 'user.name=Home', '-c', 'user.email=home@example.invalid', '-c', 'commit.gpgSign=false', '-c', hooks, 'commit', '--quiet', '-m', 'lock']]) {
      const step = spawnSync('git', ['-C', target, ...args], { encoding: 'utf8', env: gitEnvironment() });
      assert.equal(step.status, 0, step.stderr);
    }
  }
  if (lock !== null) {
    mkdirSync(join(target, '.agents'), { recursive: true });
    writeFileSync(join(target, LOCK), lock);
  }
  const posix = process.platform !== 'win32';
  const cacheBase = process.platform === 'darwin' ? join(user, 'Library', 'Caches') : join(base, 'cache');
  const folder = join(cacheBase, 'fabraik', 'releases', locked.folderName);
  if (cache) writeCache(dirname(folder), locked);
  const env = { XDG_CACHE_HOME: join(base, 'cache'), LOCALAPPDATA: join(base, 'cache') };
  const check = async (exec) => {
    const lines = [];
    const status = await runCheck({ target, exec, log: (line) => lines.push(line), env, platform: process.platform, home: user });
    return { status, lines, text: lines.join('\n') };
  };
  // Run `change` with the cache writable, then restore the read-only state of every folder.
  const edit = (change) => {
    makeWritable(folder);
    change();
    if (posix) {
      for (const path of locked.folders) chmodSync(join(folder, path), 0o555);
      chmodSync(folder, 0o555);
    }
  };
  return { base, target, user, env, folder, check, edit };
}

// Whether this Git has `git refs migrate`; -h prints the usage with no pager or manual, and an older Git has no such command.
// The probe runs in a fresh repository, so the answer does not depend on the folder the tests were started from.
const CAN_MIGRATE = (() => {
  const folder = mkdtempSync(join(tmpdir(), 'fabraik-migrate-probe-'));
  try {
    const init = spawnSync('git', ['init', '--quiet'], { cwd: folder, encoding: 'utf8', env: gitEnvironment() });
    assert.equal(init.status, 0, init.stderr);
    return /^usage: git refs migrate/.test(spawnSync('git', ['refs', 'migrate', '-h'], { cwd: folder, encoding: 'utf8', env: gitEnvironment() }).stdout);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
})();

// Every entry under `root` with its type, mode and file bytes, to compare a folder before and after a refused command.
function snapshot(root) {
  const out = {};
  const walk = (path, key) => {
    const stat = lstatSync(path);
    out[key] = `${stat.mode.toString(8)} ${stat.isDirectory() ? 'dir' : stat.isSymbolicLink() ? 'link' : readFileSync(path, 'utf8')}`;
    if (stat.isDirectory()) for (const name of readdirSync(path).sort()) walk(join(path, name), `${key}/${name}`);
  };
  walk(root, '.');
  return out;
}

const reply = (result) => `exit ${result.status}\n${result.text}`;
const lineWith = (result, prefix) => result.lines.find((line) => line.startsWith(prefix));
const linesWith = (result, prefix) => result.lines.filter((line) => line.startsWith(prefix));

// The PATH that puts a stand-in for a Git older than 2.45 before `path`: it rejects --no-lazy-fetch as such a Git does,
// drops GIT_NO_LAZY_FETCH, which such a Git ignores, and runs the real Git found on `path`. POSIX only.
// init-cli.test.mjs keeps its own copy, because the two test files share no helper module.
function olderGitPath(base, path) {
  const folder = join(base, 'older-git');
  mkdirSync(folder);
  writeFileSync(join(folder, 'git'), [
    '#!/bin/sh',
    'for arg in "$@"; do',
    '  if [ "$arg" = --no-lazy-fetch ]; then echo "unknown option: --no-lazy-fetch" >&2; exit 129; fi',
    'done',
    'unset GIT_NO_LAZY_FETCH',
    `PATH='${path.replaceAll("'", "'\\''")}'`,
    'export PATH',
    'exec git "$@"',
    '',
  ].join('\n'), { mode: 0o755 });
  return `${folder}${delimiter}${path}`;
}

// The PATH that puts a stand-in before `path` whose probe with --no-lazy-fetch ends by SIGKILL, as a Git killed from
// outside does, and which runs the real Git found on `path` otherwise. POSIX only.
function signalGitPath(base, path) {
  const folder = join(base, 'signal-git');
  mkdirSync(folder);
  writeFileSync(join(folder, 'git'), [
    '#!/bin/sh',
    'for arg in "$@"; do',
    '  if [ "$arg" = --no-lazy-fetch ]; then kill -KILL $$; fi',
    'done',
    `PATH='${path.replaceAll("'", "'\\''")}'`,
    'export PATH',
    'exec git "$@"',
    '',
  ].join('\n'), { mode: 0o755 });
  return `${folder}${delimiter}${path}`;
}

test('home check: a healthy Home reports the lock and the cache and exits 0', async (t) => {
  const exec = serve(t);
  const fx = home(t);
  const result = await fx.check(exec);
  assert.equal(result.status, 0, reply(result));
  assert.ok(result.lines.includes(`lock: healthy; ${TAG} ${DIGEST}, attested commit ${COMMIT}`), reply(result));
  const cache = lineWith(result, 'cache: ');
  assert.match(cache, /^cache: healthy; /, reply(result));
  assert.ok(cache.includes(FOLDER_NAME), cache);
  assert.ok(cache.endsWith(' verified, 3 files read-only'), cache);
});

test('home check: a corrupt or edited lock is refused with its cause and exits 1', async (t) => {
  const exec = serve(t);
  const link = (st) => {
    const fx = home(st, { lock: null });
    const outside = join(fx.base, 'outside-lock.json');
    writeFileSync(outside, lockText());
    mkdirSync(join(fx.target, '.agents'));
    try {
      symlinkSync(outside, join(fx.target, LOCK), 'file');
    } catch (error) {
      if (process.platform !== 'win32' || /** @type {NodeJS.ErrnoException} */ (error).code !== 'EPERM') throw error;
      st.skip('Windows denied symbolic link creation');
      return undefined;
    }
    return fx;
  };
  // The healthy lock text committed under `mode`: Git keeps a link's target in a blob, so its bytes parse as the lock.
  const committedAs = (mode) => (st) => {
    const fx = home(st, { committed: null });
    const git = (...args) => {
      const step = spawnSync('git', ['-C', fx.target, ...args], { encoding: 'utf8', env: gitEnvironment() });
      assert.equal(step.status, 0, step.stderr);
      return step.stdout.trim();
    };
    const object = git('hash-object', '-w', LOCK);
    git('update-index', '--add', '--cacheinfo', `${mode},${object},${LOCK}`);
    git('-c', 'user.name=Home', '-c', 'user.email=home@example.invalid', '-c', 'commit.gpgSign=false', '-c', `core.hooksPath=${join(fx.base, 'no-hooks')}`, 'commit', '--quiet', '-m', 'lock committed under another mode');
    assert.match(git('ls-tree', 'HEAD', '--', LOCK), new RegExp(`^${mode} `));
    return fx;
  };
  const restore = /^lock: refused \(lock .*\); restore \.agents\/fabraik-lock\.json from Git history$/;
  const cases = [
    { what: 'not JSON', make: (st) => home(st, { lock: 'this is not json\n' }), says: /\(lock is not UTF-8 JSON\)/ },
    { what: 'an unknown key', make: (st) => home(st, { lock: lockText({ x: '1' }) }), says: /unknown key "x"/ },
    { what: '4097 bytes', make: (st) => home(st, { lock: `${lockText()}${' '.repeat(4097 - Buffer.byteLength(lockText()))}` }), says: /4096/ },
    { what: 'a lock that is a link', make: link, says: /link|regular file/i },
    { what: 'a valid digest edited to another', make: (st) => home(st, { lock: lockText({ digest: `"${OTHER_DIGEST}"` }) }), says: new RegExp(`lock digest differs from the canonical release \\(${OTHER_DIGEST}, release ${DIGEST}\\)`) },
    {
      what: 'a valid lock edited away from the one committed at HEAD', says: /\(lock differs from the lock committed at HEAD\)/,
      make: (st) => home(st, { committed: lockText({ tag: '"v1.3.0"', id: '40', assetId: '400', digest: `"${OTHER_DIGEST}"` }) }),
    },
    {
      what: 'a lock committed at HEAD that differs only in its commit', says: /\(lock differs from the lock committed at HEAD\)/,
      make: (st) => home(st, { committed: lockText({ commit: `"${'f'.repeat(40)}"` }) }),
    },
    {
      what: 'a lock committed at HEAD as a symlink', make: committedAs('120000'), shape: /^lock: refused /,
      says: /\(the lock committed at HEAD is not a regular file\); commit \.agents\/fabraik-lock\.json as a regular file$/,
    },
    {
      what: 'a lock committed at HEAD as a gitlink', make: committedAs('160000'), shape: /^lock: refused /,
      says: /\(the lock committed at HEAD is not a regular file\); commit \.agents\/fabraik-lock\.json as a regular file$/,
    },
  ];
  for (const { what, make, says, shape = restore } of cases) {
    await t.test(what, async (st) => {
      const fx = make(st);
      if (fx === undefined) return;
      const result = await fx.check(exec);
      assert.equal(result.status, 1, reply(result));
      const refusal = lineWith(result, 'lock: ');
      assert.match(refusal, shape, reply(result));
      assert.match(refusal, says, reply(result));
      assert.ok(result.lines.includes('cache: not judged, because the lock was refused'), reply(result));
      assert.ok(!result.lines.some((line) => /healthy/.test(line)), reply(result));
    });
  }
});

test('home check: a corrupt or edited cache file is refused with its cause and exits 1', async (t) => {
  const exec = serve(t);
  const docs = 'docs/home-fixture.md';
  const cases = [
    {
      what: 'bytes edited', says: /^cache: "docs\/home-fixture\.md" bytes differ from the release; /,
      change: (fx) => fx.edit(() => { chmodSync(join(fx.folder, docs), 0o644); writeFileSync(join(fx.folder, docs), '# Home fixture, edited\n'); chmodSync(join(fx.folder, docs), 0o444); }),
    },
    { what: 'a file missing', says: /^cache: "docs\/home-fixture\.md" missing; /, change: (fx) => fx.edit(() => rmSync(join(fx.folder, docs))) },
    {
      what: 'an extra file', says: /^cache: "extra\.txt" not in the release; /,
      change: (fx) => fx.edit(() => { writeFileSync(join(fx.folder, 'extra.txt'), 'not in the release\n'); chmodSync(join(fx.folder, 'extra.txt'), 0o444); }),
    },
    { what: 'the write bit restored', says: /^cache: "docs\/home-fixture\.md" writable; /, change: (fx) => chmodSync(join(fx.folder, docs), 0o666) },
  ];
  if (process.platform !== 'win32') {
    cases.push({ what: 'the executable bit flipped', says: /^cache: "\.githooks\/home-fixture" executable bit differs; /, change: (fx) => chmodSync(join(fx.folder, '.githooks/home-fixture'), 0o444) });
    cases.push({
      what: 'an extra entry whose name holds a line break', says: /^cache: "extra\\nname\.txt" not in the release; /, never: /^name\.txt/,
      change: (fx) => fx.edit(() => { writeFileSync(join(fx.folder, 'extra\nname.txt'), 'not in the release\n'); chmodSync(join(fx.folder, 'extra\nname.txt'), 0o444); }),
    });
  }
  if (process.platform !== 'win32' && process.getuid?.() !== 0) {
    cases.push({ what: 'a file that cannot be read', says: /^cache: "docs\/home-fixture\.md" cannot be read \(EACCES\); /, change: (fx) => chmodSync(join(fx.folder, docs), 0o000) });
    cases.push({ what: 'a folder that cannot be searched', says: /^cache: "scripts\/lib" cannot be read \(EACCES\); /, never: / missing; /, change: (fx) => chmodSync(join(fx.folder, 'scripts'), 0o444) });
  }
  for (const { what, says, never, change } of cases) {
    await t.test(what, async (st) => {
      const fx = home(st);
      change(fx);
      const result = await fx.check(exec);
      assert.equal(result.status, 1, reply(result));
      assert.ok(result.lines.includes(`lock: healthy; ${TAG} ${DIGEST}, attested commit ${COMMIT}`), reply(result));
      assert.match(lineWith(result, 'cache: '), says, reply(result));
      assert.ok(!result.lines.some((line) => line.startsWith('cache: healthy')), reply(result));
      if (never !== undefined) assert.ok(!result.lines.some((line) => never.test(line)), reply(result));
    });
  }
});

test('home check: a missing cache is reported with the command that rebuilds it and exits 1', async (t) => {
  const exec = serve(t);
  const fx = home(t, { cache: false });
  const result = await fx.check(exec);
  assert.equal(result.status, 1, reply(result));
  assert.ok(result.lines.includes(`lock: healthy; ${TAG} ${DIGEST}, attested commit ${COMMIT}`), reply(result));
  const cache = lineWith(result, 'cache: ');
  assert.match(cache, /^cache: absent at /, reply(result));
  assert.ok(cache.includes(FOLDER_NAME), cache);
  assert.ok(cache.endsWith(`; run fabraik init --home ${TAG} to rebuild it`), cache);
});

test('home check: an unverifiable release is reported unavailable, never healthy, and exits 4', async (t) => {
  serve(t);
  const fx = home(t);
  const result = await fx.check(() => { throw new Error('gh is not signed in'); });
  assert.equal(result.status, 4, reply(result));
  assert.match(lineWith(result, 'lock: '), /^lock: unavailable \(.+\); sign in to gh and restore read access, then check again$/, reply(result));
  assert.ok(!result.lines.some((line) => /healthy/.test(line)), reply(result));
});

test('home check: a target holding both a lock and an installed manifest is refused', async (t) => {
  const exec = serve(t);
  const fx = home(t);
  writeFileSync(join(fx.target, MANIFEST_PATH), '{}\n');
  const result = await fx.check(exec);
  assert.equal(result.status, 1, reply(result));
  assert.ok(result.text.includes('target holds both a Home lock and an installed manifest'), reply(result));
  assert.ok(!result.lines.some((line) => /healthy/.test(line)), reply(result));
});

test('home init: a lock another run publishes during release verification is judged before any commit', async (t) => {
  const fx = home(t, { lock: null, cache: false });
  setIdentity(fx);
  const competing = lockText({ digest: `"${OTHER_DIGEST}"` });
  const served = serve(t);
  let raced = false;
  // The competitor publishes its lock while this run proves the release, after the preflight found none.
  const exec = (args) => {
    if (!raced && args[0] === 'release' && args[1] === 'verify-asset') {
      raced = true;
      mkdirSync(join(fx.target, '.agents'), { recursive: true });
      writeFileSync(join(fx.target, LOCK), competing);
    }
    return served(args);
  };
  const lines = [];
  const status = await runHomeInit({ target: fx.target, tag: TAG, canonical: CANONICAL, exec, log: (line) => lines.push(line), env: { ...process.env, ...fx.env }, platform: process.platform, home: fx.user });
  const result = { status, text: lines.join('\n') };

  assert.equal(status, 4, reply(result));
  assert.ok(lines.some((line) => /^init --home: incomplete: .* written but the Home is not set up \(lock digest differs from the canonical release \(sha256:1{64}, release sha256:[0-9a-f]{64}\)\); run fabraik init --home v1\.4\.0 again$/.test(line)), reply(result));
  const head = spawnSync('git', ['-C', fx.target, 'rev-parse', '--verify', '--quiet', 'HEAD'], { encoding: 'utf8', env: gitEnvironment() });
  assert.equal(head.stdout, '', 'nothing is committed');
  assert.equal(readFileSync(join(fx.target, LOCK), 'utf8'), competing);
});

// new behaviour: the oracle is the plan's Home default policy and refusal sentence, written out by hand.
test('init --home writes the Home lane policy with a default product policy when absent and refuses an invalid one, even when the Home is already set up', async (t) => {
  const POLICY = '.agents/lane-policy.json';
  const logos = [{ path: '.agents/herdr-logo.png', maxBytes: 1048576 }, { path: '.agents/herdr-logo.svg', maxBytes: 1048576 }];
  const expected = {
    schema: 1, direct: [], settingsSave: 'render', assets: [], reviewAssets: [], prose: [], releaseNotes: [], instructionRoots: [], citations: [],
    products: { default: { assets: ['docs/'], reviewAssets: logos, prose: ['docs/', 'README.md', 'GLOSSARY.md'], releaseNotes: [], instructionRoots: ['docs/LOCAL-CI.md'], citations: [] } },
  };
  const cause = /\.agents\/lane-policy\.json: .+; put it right or move it aside, and run again\./;
  const refused = new RegExp(`^init --home: refused \\(${cause.source}\\); nothing was written to the Home\\.$`);
  const exec = serve(t);
  const initHome = async (fx, run = exec) => {
    const lines = [];
    const status = await runHomeInit({ target: fx.target, tag: TAG, canonical: CANONICAL, exec: run, log: (line) => lines.push(line), env: { ...process.env, ...fx.env }, platform: process.platform, home: fx.user });
    return { status, lines, text: lines.join('\n') };
  };
  const tracked = (fx) => spawnSync('git', ['-C', fx.target, 'ls-tree', '-r', '--name-only', 'HEAD'], { encoding: 'utf8', env: gitEnvironment() }).stdout.split('\n');

  // Absent: written as two-space JSON, committed with the lock and the other policy files, and a second run finds the Home set up.
  const fresh = home(t, { lock: null, cache: false });
  setIdentity(fresh);
  const first = await initHome(fresh);
  assert.equal(first.status, 0, reply(first));
  const written = readFileSync(join(fresh.target, POLICY), 'utf8');
  assert.deepEqual(JSON.parse(written), expected);
  assert.equal(written, `${JSON.stringify(JSON.parse(written), null, 2)}\n`);
  assert.ok(tracked(fresh).includes(POLICY), 'the policy is committed');
  const second = await initHome(fresh);
  assert.equal(second.status, 3, reply(second));

  // An invalid policy in a Home that is already set up is refused where the run would otherwise report it set up.
  writeFileSync(join(fresh.target, POLICY), 'not json');
  const head = spawnSync('git', ['-C', fresh.target, 'rev-parse', 'HEAD'], { encoding: 'utf8', env: gitEnvironment() }).stdout;
  const stale = await initHome(fresh);
  assert.equal(stale.status, 1, reply(stale));
  assert.ok(stale.lines.some((line) => refused.test(line)), reply(stale));
  assert.equal(readFileSync(join(fresh.target, POLICY), 'utf8'), 'not json');
  assert.equal(spawnSync('git', ['-C', fresh.target, 'rev-parse', 'HEAD'], { encoding: 'utf8', env: gitEnvironment() }).stdout, head);

  // An invalid policy in a Home not yet set up is refused before anything is written.
  const unset = home(t, { lock: null, cache: false });
  setIdentity(unset);
  mkdirSync(join(unset.target, '.agents'));
  writeFileSync(join(unset.target, POLICY), 'not json');
  const before = snapshot(unset.target);
  const refusedRun = await initHome(unset);
  assert.equal(refusedRun.status, 1, reply(refusedRun));
  assert.ok(refusedRun.lines.some((line) => refused.test(line)), reply(refusedRun));
  assert.deepEqual(snapshot(unset.target), before);

  // A policy the engine would refuse for its bytes or its mode is refused as an invalid one is, before anything is written.
  const validText = `${JSON.stringify(expected, null, 2)}\n`;
  const notUtf8 = Buffer.from(validText.replace('"README.md"', '"READXME.md"'));
  notUtf8[notUtf8.indexOf('READXME') + 4] = 0xff;
  for (const [what, bytes, executable] of /** @type {[string, Buffer | string, boolean][]} */ ([
    ['a policy holding a 0xff byte', notUtf8, false],
    ['an executable policy', validText, true],
  ])) {
    const fx = home(t, { lock: null, cache: false });
    setIdentity(fx);
    mkdirSync(join(fx.target, '.agents'));
    writeFileSync(join(fx.target, POLICY), bytes);
    // Where the file system keeps no executable bit, the gate's check reads the mode from the index.
    if (executable && honoursFileModes(fx.target)) chmodSync(join(fx.target, POLICY), 0o755);
    else if (executable) assert.equal(spawnSync('git', ['-C', fx.target, 'add', '--chmod=+x', POLICY], { env: gitEnvironment() }).status, 0);
    const untouched = snapshot(fx.target);
    const run = await initHome(fx);
    assert.equal(run.status, 1, `${what}: ${reply(run)}`);
    assert.ok(run.lines.some((line) => refused.test(line)), `${what}: ${reply(run)}`);
    assert.deepEqual(snapshot(fx.target), untouched, what);
  }

  // A valid policy the Home already holds is kept as it stands.
  const own = home(t, { lock: null, cache: false });
  setIdentity(own);
  mkdirSync(join(own.target, '.agents'));
  const ownText = '{"schema":1,"direct":[],"settingsSave":"render","assets":[],"reviewAssets":[],"prose":[],"releaseNotes":[],"instructionRoots":[],"citations":[]}\n';
  writeFileSync(join(own.target, POLICY), ownText);
  const kept = await initHome(own);
  assert.equal(kept.status, 0, reply(kept));
  assert.equal(readFileSync(join(own.target, POLICY), 'utf8'), ownText);

  // An invalid policy another run publishes while this one verifies the release is judged before the commit.
  const racing = home(t, { lock: null, cache: false });
  setIdentity(racing);
  let raced = false;
  const race = (args) => {
    if (!raced && args[0] === 'release' && args[1] === 'verify-asset') {
      raced = true;
      mkdirSync(join(racing.target, '.agents'), { recursive: true });
      writeFileSync(join(racing.target, POLICY), 'not json');
    }
    return exec(args);
  };
  const lost = await initHome(racing, race);
  assert.equal(lost.status, 4, reply(lost));
  assert.ok(lost.lines.some((line) => new RegExp(`^init --home: incomplete: .* written but the Home is not set up \\(${cause.source}\\); run fabraik init --home v1\\.4\\.0 again$`).test(line)), reply(lost));
  assert.equal(spawnSync('git', ['-C', racing.target, 'rev-parse', '--verify', '--quiet', 'HEAD'], { encoding: 'utf8', env: gitEnvironment() }).stdout, '', 'nothing is committed');
});

// The oracle for the two tests below is Git's own rule for the mode it records: a tracked file's index mode, and an
// untracked file's owner execute bit alone.
const HOME_POLICY_TEXT = '{"schema":1,"direct":[],"settingsSave":"render","assets":[],"reviewAssets":[],"prose":[],"releaseNotes":[],"instructionRoots":[],"citations":[]}\n';
/** @param {import('node:test').TestContext} t @param {ReturnType<typeof home>} fx */
async function homeInit(t, fx, exec = serve(t)) {
  const lines = [];
  const status = await runHomeInit({ target: fx.target, tag: TAG, canonical: CANONICAL, exec, log: (line) => lines.push(line), env: { ...process.env, ...fx.env }, platform: process.platform, home: fx.user });
  return { status, lines, text: lines.join('\n') };
}

// new behaviour
test('init --home refuses a tracked lane policy committed executable whose working bit is cleared', async (t) => {
  const POLICY = '.agents/lane-policy.json';
  const fx = home(t, { lock: null, cache: false });
  setIdentity(fx);
  mkdirSync(join(fx.target, '.agents'));
  writeFileSync(join(fx.target, POLICY), HOME_POLICY_TEXT);
  const git = homeGit(fx);
  git('add', '--chmod=+x', POLICY);
  git('-c', 'commit.gpgSign=false', 'commit', '-q', '-m', 'policy');
  chmodSync(join(fx.target, POLICY), 0o644);
  assert.match(git('ls-files', '--stage', '--', POLICY), /^100755 /, 'Git records the policy as executable');
  const run = await homeInit(t, fx);
  assert.equal(run.status, 1, reply(run));
  assert.ok(run.lines.some((line) => /^init --home: refused \(\.agents\/lane-policy\.json: .*executable.*; put it right or move it aside, and run again\.\); nothing was written to the Home\.$/.test(line)), reply(run));
});

// new behaviour
test('init --home accepts an untracked lane policy whose only execute bit is the group one', async (t) => {
  const POLICY = '.agents/lane-policy.json';
  const fx = home(t, { lock: null, cache: false });
  setIdentity(fx);
  mkdirSync(join(fx.target, '.agents'));
  writeFileSync(join(fx.target, POLICY), HOME_POLICY_TEXT);
  chmodSync(join(fx.target, POLICY), 0o654);
  const run = await homeInit(t, fx);
  assert.equal(run.status, 0, reply(run));
  assert.equal(readFileSync(join(fx.target, POLICY), 'utf8'), HOME_POLICY_TEXT);
});

test('home check: a lock HEAD does not track is refused with the command that commits it and exits 1', async (t) => {
  const exec = serve(t);
  const fx = home(t, { committed: null });
  const result = await fx.check(exec);
  assert.equal(result.status, 1, reply(result));
  assert.ok(result.lines.includes(`lock: refused (lock is not committed at HEAD); run fabraik init --home ${TAG} to commit it`), reply(result));
  assert.ok(result.lines.includes('cache: not judged, because the lock was refused'), reply(result));
  assert.ok(!result.lines.some((line) => /healthy/.test(line)), reply(result));
});

test('home check: a lock checked out with CRLF line endings is the committed lock and passes', async (t) => {
  const exec = serve(t);
  const fx = home(t, { lock: lockText().replace(/\n/g, '\r\n'), committed: lockText() });
  const result = await fx.check(exec);
  assert.equal(result.status, 0, reply(result));
});

test('home check: a committed lock Git cannot read is reported unavailable, never healthy, and exits 4', async (t) => {
  const exec = serve(t);
  const fx = home(t);
  const printed = spawnSync('git', ['-C', fx.target, 'rev-parse', `HEAD:${LOCK}`], { encoding: 'utf8', env: gitEnvironment() });
  assert.equal(printed.status, 0, printed.stderr);
  const object = printed.stdout.trim();
  rmSync(join(fx.target, '.git', 'objects', object.slice(0, 2), object.slice(2)));
  const result = await fx.check(exec);
  assert.equal(result.status, 4, reply(result));
  assert.match(lineWith(result, 'lock: '), /^lock: unavailable \(.*Git could not read the lock committed at HEAD.*\); make the Home repository readable to Git, then check again$/, reply(result));
  assert.ok(!result.lines.some((line) => /healthy/.test(line)), reply(result));

  // Git itself cannot resolve the path: a missing tree makes a path lookup exit 1, as an absent path does, so the lookup
  // alone would read this Home as one whose lock is untracked.
  const broken = home(t);
  const tree = spawnSync('git', ['-C', broken.target, 'rev-parse', 'HEAD:.agents'], { encoding: 'utf8', env: gitEnvironment() });
  assert.equal(tree.status, 0, tree.stderr);
  const folder = tree.stdout.trim();
  rmSync(join(broken.target, '.git', 'objects', folder.slice(0, 2), folder.slice(2)));
  const probe = spawnSync('git', ['-C', broken.target, 'rev-parse', '--verify', '--quiet', `HEAD:${LOCK}`], { encoding: 'utf8', env: gitEnvironment() });
  assert.equal(probe.status, 1, `rev-parse exited ${probe.status}`);
  const unresolved = await broken.check(exec);
  assert.equal(unresolved.status, 4, reply(unresolved));
  assert.match(lineWith(unresolved, 'lock: '), /^lock: unavailable \(.*Git could not read the lock committed at HEAD.*\); make the Home repository readable to Git, then check again$/, reply(unresolved));
  assert.ok(!unresolved.lines.some((line) => /healthy/.test(line)), reply(unresolved));

  // HEAD itself fails to resolve with an exit that is neither "found" nor "absent" (a corrupt ref store; an unborn branch
  // exits 1 and reads as untracked), so a failed lookup must not read as untracked either.
  const unreadable = home(t, { refFormat: 'files' });
  const branch = join(unreadable.target, '.git', readFileSync(join(unreadable.target, '.git', 'HEAD'), 'utf8').trim().slice('ref: '.length));
  rmSync(branch);
  writeFileSync(join(unreadable.target, '.git', 'packed-refs'), 'not a packed ref\n');
  const head = spawnSync('git', ['-C', unreadable.target, 'rev-parse', '--verify', '--quiet', 'HEAD'], { encoding: 'utf8', env: gitEnvironment() });
  assert.ok(head.status !== 0 && head.status !== 1, `rev-parse exited ${head.status}`);
  const failed = await unreadable.check(exec);
  assert.equal(failed.status, 4, reply(failed));
  assert.match(lineWith(failed, 'lock: '), /^lock: unavailable \(.*Git could not read the lock committed at HEAD.*\); make the Home repository readable to Git, then check again$/, reply(failed));
  assert.ok(!failed.lines.some((line) => /healthy|refused/.test(line)), reply(failed));

  // A malformed loose ref for the current branch makes HEAD exit 1 as an unborn branch does, though the branch exists.
  const malformed = home(t, { refFormat: 'files' });
  const ref = readFileSync(join(malformed.target, '.git', 'HEAD'), 'utf8').trim().slice('ref: '.length);
  writeFileSync(join(malformed.target, '.git', ref), 'not an object name\n');
  const resolved = spawnSync('git', ['-C', malformed.target, 'rev-parse', '--verify', '--quiet', 'HEAD'], { encoding: 'utf8', env: gitEnvironment() });
  assert.equal(resolved.status, 1, `rev-parse exited ${resolved.status}`);
  const corrupt = await malformed.check(exec);
  assert.equal(corrupt.status, 4, reply(corrupt));
  assert.match(lineWith(corrupt, 'lock: '), /^lock: unavailable \(.*HEAD does not resolve to a commit.*\); make the Home repository readable to Git, then check again$/, reply(corrupt));
  assert.ok(!corrupt.lines.some((line) => /healthy|refused/.test(line)), reply(corrupt));
});

test('home check: a lock committed as an executable file is the committed lock and passes', async (t) => {
  const exec = serve(t);
  const fx = home(t);
  const git = (...args) => {
    const step = spawnSync('git', ['-C', fx.target, ...args], { encoding: 'utf8', env: gitEnvironment() });
    assert.equal(step.status, 0, step.stderr);
    return step.stdout.trim();
  };
  git('update-index', '--chmod=+x', LOCK);
  git('-c', 'user.name=Home', '-c', 'user.email=home@example.invalid', '-c', 'commit.gpgSign=false', '-c', `core.hooksPath=${join(fx.base, 'no-hooks')}`, 'commit', '--quiet', '-m', 'lock made executable');
  assert.match(git('ls-tree', 'HEAD', '--', LOCK), /^100755 blob /);
  const result = await fx.check(exec);
  assert.equal(result.status, 0, reply(result));
  assert.ok(result.lines.includes(`lock: healthy; ${TAG} ${DIGEST}, attested commit ${COMMIT}`), reply(result));
});

test('home check: a replacement view does not change the committed lock', async (t) => {
  const exec = serve(t);
  const fx = home(t);
  const git = (...args) => {
    const step = spawnSync('git', ['-C', fx.target, ...args], { encoding: 'utf8', env: { ...gitEnvironment(), GIT_INDEX_FILE: join(fx.base, 'hidden-index'), GIT_AUTHOR_NAME: 'Home', GIT_AUTHOR_EMAIL: 'home@example.invalid', GIT_COMMITTER_NAME: 'Home', GIT_COMMITTER_EMAIL: 'home@example.invalid' } });
    assert.equal(step.status, 0, step.stderr);
    return step.stdout.trim();
  };
  // HEAD's commit is replaced by one whose tree lacks the lock, built in an index of its own.
  git('read-tree', 'HEAD');
  git('update-index', '--force-remove', LOCK);
  const head = git('rev-parse', 'HEAD');
  git('replace', head, git('commit-tree', git('write-tree'), '-m', 'the lock hidden'));
  assert.equal(git('ls-tree', '-r', '--name-only', 'HEAD'), '', 'the replacement view still shows the lock');
  const result = await fx.check(exec);
  assert.equal(result.status, 0, reply(result));
  assert.ok(result.lines.includes(`lock: healthy; ${TAG} ${DIGEST}, attested commit ${COMMIT}`), reply(result));
});

test('home check: a healthy Home passes whatever pathspec preference the caller set', async (t) => {
  const exec = serve(t);
  for (const name of ['GIT_GLOB_PATHSPECS', 'GIT_ICASE_PATHSPECS']) {
    await t.test(name, async (st) => {
      const fx = home(st);
      const was = process.env[name];
      process.env[name] = '1';
      let result;
      try {
        result = await fx.check(exec);
      } finally {
        if (was === undefined) delete process.env[name];
        else process.env[name] = was;
      }
      assert.equal(result.status, 0, reply(result));
      assert.ok(result.lines.includes(`lock: healthy; ${TAG} ${DIGEST}, attested commit ${COMMIT}`), reply(result));
    });
  }
});

test('home check: a lock HEAD names but the clone does not hold is reported unavailable, and nothing is fetched', async (t) => {
  const exec = serve(t);
  await t.test('a Git that can refuse a fetch', async (st) => {
    const { fx, clone, store, before } = partialClone(st);
    const result = await checkClone(fx, clone, exec);
    assert.equal(result.status, 4, reply(result));
    assert.match(lineWith(result, 'lock: '), /^lock: unavailable \(.*Git could not read the lock committed at HEAD.*\); make the Home repository readable to Git, then check again$/, reply(result));
    assert.ok(!result.lines.some((line) => /healthy/.test(line)), reply(result));
    assert.deepEqual(store(), before, 'check fetched an object');
  });

  await t.test('an older Git in a partial clone is reported unavailable, and nothing is fetched', async (st) => {
    if (process.platform === 'win32') {
      st.diagnostic('Not run: a shell script cannot stand in for git on Windows');
      return;
    }
    const { fx, clone, store, before } = partialClone(st);
    const path = String(process.env.PATH);
    process.env.PATH = olderGitPath(fx.base, path);
    let result;
    try {
      const probe = spawnSync('git', ['--no-lazy-fetch', 'version'], { encoding: 'utf8' });
      assert.notEqual(probe.status, 0, 'the stand-in accepts --no-lazy-fetch as a current Git does');
      result = await checkClone(fx, clone, exec);
    } finally {
      process.env.PATH = path;
    }
    assert.equal(result.status, 4, reply(result));
    assert.match(lineWith(result, 'lock: '), /^lock: unavailable \(.*Git 2\.45 or later is needed to read a Home without fetching.*\); make the Home repository readable to Git, then check again$/, reply(result));
    assert.ok(!result.lines.some((line) => /healthy/.test(line)), reply(result));
    assert.deepEqual(store(), before, 'check fetched an object');
  });
});

/** @param {{ env: Record<string, string>, user: string }} fx @param {string} clone @param {(args: string[]) => string} exec */
async function checkClone(fx, clone, exec) {
  const lines = [];
  const status = await runCheck({ target: clone, exec, log: (line) => lines.push(line), env: fx.env, platform: process.platform, home: fx.user });
  return { status, lines, text: lines.join('\n') };
}

// A blob-filtered clone of a Home whose HEAD names a lock blob the clone does not hold, with a listing of its object
// store and that listing taken now.
/** @param {import('node:test').TestContext} t */
function partialClone(t) {
  const fx = home(t);
  const git = (cwd, ...args) => {
    const step = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env: gitEnvironment() });
    assert.equal(step.status, 0, step.stderr);
    return step.stdout.trim();
  };
  const remote = join(fx.base, 'remote.git');
  git(fx.base, 'clone', '--quiet', '--bare', fx.target, remote);
  git(remote, 'config', 'uploadpack.allowFilter', 'true');
  const clone = join(fx.base, 'clone');
  git(fx.base, 'clone', '--quiet', '--filter=blob:none', pathToFileURL(remote).href, clone);
  // The second commit's lock is the same record in other bytes, so only its blob, which the clone lacks, is new.
  writeFileSync(join(fx.target, LOCK), `${lockText()}\n`);
  git(fx.target, 'add', LOCK);
  git(fx.target, '-c', 'user.name=Home', '-c', 'user.email=home@example.invalid', '-c', 'commit.gpgSign=false', '-c', `core.hooksPath=${join(fx.base, 'no-hooks')}`, 'commit', '--quiet', '-m', 'lock in other bytes');
  git(fx.target, 'push', '--quiet', remote, 'HEAD');
  git(clone, 'fetch', '--quiet', 'origin');
  git(clone, 'reset', '--quiet', '--soft', 'FETCH_HEAD');
  const named = git(clone, 'rev-parse', `HEAD:${LOCK}`);
  const local = spawnSync('git', ['-C', clone, 'cat-file', '-e', named], { encoding: 'utf8', env: { ...gitEnvironment(), GIT_NO_LAZY_FETCH: '1' } });
  assert.notEqual(local.status, 0, 'the clone already holds the lock HEAD names');
  const objects = join(clone, '.git', 'objects');
  const store = () => readdirSync(objects, { recursive: true }).map(String).filter((entry) => /^(pack[\\/].+|[0-9a-f]{2}[\\/][0-9a-f]+)$/.test(entry)).sort();
  return { fx, clone, store, before: store() };
}

test('home check: a lock whose tree the clone does not hold is reported unavailable, and nothing is fetched', async (t) => {
  const exec = serve(t);
  const fx = home(t);
  const git = (cwd, ...args) => {
    const step = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env: gitEnvironment() });
    assert.equal(step.status, 0, step.stderr);
    return step.stdout.trim();
  };
  const remote = join(fx.base, 'remote.git');
  git(fx.base, 'clone', '--quiet', '--bare', fx.target, remote);
  git(remote, 'config', 'uploadpack.allowFilter', 'true');
  const clone = join(fx.base, 'clone');
  git(fx.base, 'clone', '--quiet', '--no-checkout', '--filter=tree:0', pathToFileURL(remote).href, clone);
  mkdirSync(join(clone, '.agents'));
  writeFileSync(join(clone, LOCK), lockText());
  const local = spawnSync('git', ['-C', clone, 'cat-file', '-e', 'HEAD^{tree}'], { encoding: 'utf8', env: { ...gitEnvironment(), GIT_NO_LAZY_FETCH: '1' } });
  assert.notEqual(local.status, 0, 'the clone already holds the tree HEAD names');
  const objects = join(clone, '.git', 'objects');
  const store = () => readdirSync(objects, { recursive: true }).map(String).filter((entry) => /^(pack[\\/].+|[0-9a-f]{2}[\\/][0-9a-f]+)$/.test(entry)).sort();
  const before = store();

  const lines = [];
  const status = await runCheck({ target: clone, exec, log: (line) => lines.push(line), env: fx.env, platform: process.platform, home: fx.user });
  const result = { status, lines, text: lines.join('\n') };
  assert.equal(result.status, 4, reply(result));
  assert.match(lineWith(result, 'lock: '), /^lock: unavailable \(.*Git could not read the lock committed at HEAD.*\); make the Home repository readable to Git, then check again$/, reply(result));
  assert.ok(!result.lines.some((line) => /healthy/.test(line)), reply(result));
  assert.deepEqual(store(), before, 'check fetched an object');
});

test('home check: a regular file at .agents is checked as an installed workflow and reported unavailable, exit 4', async (t) => {
  const exec = serve(t);
  const fx = home(t, { lock: null, cache: false });
  writeFileSync(join(fx.target, '.agents'), 'x\n');
  const result = await fx.check(exec);
  assert.equal(result.status, 4, reply(result));
  assert.ok(result.lines.some((line) => line.startsWith('drift: release-relative state unavailable (')), reply(result));
  assert.ok(!result.lines.some((line) => line.startsWith('lock:')), reply(result));
});

test('home check: a linked cache parent is refused with the link to replace and exits 1', async (t) => {
  const exec = serve(t);
  const fx = home(t, { cache: false });
  const cacheBase = dirname(dirname(dirname(fx.folder)));
  mkdirSync(cacheBase, { recursive: true });
  const outside = join(fx.base, 'outside-cache');
  mkdirSync(outside);
  const parent = join(cacheBase, 'fabraik');
  try {
    symlinkSync(outside, parent, process.platform === 'win32' ? 'junction' : 'dir');
  } catch (error) {
    if (process.platform !== 'win32' || /** @type {NodeJS.ErrnoException} */ (error).code !== 'EPERM') throw error;
    t.skip('Windows denied link creation');
    return;
  }
  const result = await fx.check(exec);
  assert.equal(result.status, 1, reply(result));
  assert.ok(result.lines.includes(`cache: ${JSON.stringify(parent)} is a symlink, not a folder; replace it with a real folder, removing nothing through it, then run fabraik init --home ${TAG}`), reply(result));
  assert.ok(!result.text.includes('remove the folder'), reply(result));
  assert.deepEqual(readdirSync(outside), []);
});

// Attaches index and fsmonitor probes to the Home and returns their marker path function.
function indexAndFsmonitorProbe(fx) {
  const git = homeGit(fx);
  const hooks = join(fx.base, 'hooks');
  mkdirSync(hooks);
  const marker = (name) => join(fx.base, `${name}-ran`);
  const script = (name) => `#!/bin/sh\n: > '${marker(name).replaceAll('\\', '/')}'\n`;
  writeFileSync(join(hooks, 'post-index-change'), script('post-index-change'), { mode: 0o755 });
  const monitor = join(fx.base, 'fsmonitor');
  writeFileSync(monitor, script('fsmonitor'), { mode: 0o755 });
  git('config', 'core.hooksPath', hooks);
  // A shell runs the hook command, so its path takes forward slashes to survive Windows.
  git('config', 'core.fsmonitor', monitor.replaceAll('\\', '/'));
  return marker;
}

// Attaches a clean filter that records its run to the lock, leaves the working lock's bytes, and returns the marker's path.
function cleanFilterProbe(fx) {
  const marker = join(fx.base, 'clean-filter-ran');
  const filter = join(fx.base, 'clean-filter.mjs');
  writeFileSync(filter, `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(marker)}, '');\nprocess.stdin.pipe(process.stdout);\n`);
  const quote = (path) => `"${path.replaceAll('\\', '/')}"`;
  homeGit(fx)('config', 'filter.probe.clean', `${quote(process.execPath)} ${quote(filter)}`);
  appendFileSync(join(fx.target, '.git', 'info', 'attributes'), `${LOCK} filter=probe\n`);
  // The working lock keeps its bytes but no longer matches the index's recorded stat data.
  const later = new Date(Date.now() + 60_000);
  utimesSync(join(fx.target, LOCK), later, later);
  return marker;
}

// A commit identity in the Home's own configuration, so init gets past its identity check on a runner with no global one.
function setIdentity(fx) {
  for (const [key, value] of [['user.name', 'Home Owner'], ['user.email', 'owner@example.invalid']]) {
    const set = spawnSync('git', ['-C', fx.target, 'config', key, value], { encoding: 'utf8', env: gitEnvironment() });
    assert.equal(set.status, 0, set.stderr);
  }
}

// The cache folder as a symbolic link to a valid cache copy kept beside the cache, whose snapshot is returned.
function linkCacheFolder(t, fx) {
  const outside = join(fx.base, 'cache', 'outside-copy');
  mkdirSync(dirname(outside), { recursive: true });
  chmodSync(fx.folder, 0o755);
  renameSync(fx.folder, outside);
  chmodSync(outside, 0o555);
  try {
    symlinkSync(outside, fx.folder, process.platform === 'win32' ? 'junction' : 'dir');
  } catch (error) {
    if (process.platform !== 'win32' || /** @type {NodeJS.ErrnoException} */ (error).code !== 'EPERM') throw error;
    t.skip('Windows denied link creation');
    return null;
  }
  return { outside, before: snapshot(outside) };
}

test('home check: a linked cache folder is refused with the link to remove and exits 1, and the copy it links to is unchanged', async (t) => {
  const exec = serve(t);
  const fx = home(t);
  const linked = linkCacheFolder(t, fx);
  if (linked === null) return;
  const result = await fx.check(exec);
  assert.equal(result.status, 1, reply(result));
  assert.deepEqual(result.lines.filter((line) => line.startsWith('cache:')), [`cache: ${fx.folder} is a link; remove the link itself, removing nothing through it, then run fabraik init --home ${TAG}`], reply(result));
  assert.deepEqual(snapshot(linked.outside), linked.before);
});

test('home init: a linked cache folder is refused with the link to remove, and the copy it links to is unchanged', async (t) => {
  const exec = serve(t);
  const fx = home(t, { lock: null, cache: true });
  setIdentity(fx);
  const linked = linkCacheFolder(t, fx);
  if (linked === null) return;
  const lines = [];
  const status = await runHomeInit({ target: fx.target, tag: TAG, canonical: CANONICAL, exec, log: (line) => lines.push(line), env: { ...process.env, ...fx.env }, platform: process.platform, home: fx.user });
  assert.equal(status, 1, lines.join('\n'));
  assert.ok(lines.some((line) => line.includes(`the cache folder ${fx.folder} is a link; remove the link itself, removing nothing through it, and run again`)), lines.join('\n'));
  assert.deepEqual(snapshot(linked.outside), linked.before);
  assert.ok(lstatSync(fx.folder).isSymbolicLink(), 'the link is left in place');
});

test('home check: a cache entry whose name is not UTF-8 is refused by name and exits 1', async (t) => {
  if (process.platform === 'win32') {
    t.skip('Windows names are UTF-16 and cannot hold the byte 0xFF, so there is no such name to refuse');
    return;
  }
  // A release listing a file whose name holds U+FFFD; the cache holds it and an entry whose name has a 0xFF byte there.
  const files = [FILES[0], { path: 'docs/home-fixture\uFFFD.md', bytes: '# Replacement\n' }, FILES[2]];
  const own = JSON.stringify({
    format: 1, tag: TAG, renderer: 1, decisions: ['Keep customer files.'], requiredSettings: [],
    manifest: { canonical: CANONICAL, entries: files.map(({ path, bytes, executable }) => ({ path, ...(executable ? { executable: true } : {}), sha256: hash(bytes) })) },
    files: files.map(({ path, bytes }) => ({ path, base64: Buffer.from(bytes).toString('base64') })),
  });
  const digest = `sha256:${hash(own)}`;
  const metadata = JSON.stringify({ ...JSON.parse(METADATA), assets: [{ ...JSON.parse(METADATA).assets[0], size: Buffer.byteLength(own), digest }] });
  const exec = serve(t, { metadata, asset: own });
  const fx = home(t, { lock: lockText({ digest: `"${digest}"` }), cache: false });
  const folder = join(dirname(fx.folder), digest.replace(':', '-'));
  for (const { path, bytes, executable } of files) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), bytes);
    chmodSync(join(folder, path), executable ? 0o555 : 0o444);
  }
  try {
    writeFileSync(Buffer.concat([Buffer.from(`${join(folder, 'docs')}/home-fixture`), Buffer.from([0xff]), Buffer.from('.md')]), 'x\n');
  } catch (error) {
    // macOS refuses a name that is not UTF-8 with EILSEQ; any other write error is a fault in the fixture.
    if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'EILSEQ') throw error;
    t.skip('This filesystem refuses a name that is not UTF-8 (EILSEQ), so there is no such entry to refuse');
    return;
  }
  for (const path of FOLDERS) chmodSync(join(folder, path), 0o555);
  chmodSync(folder, 0o555);
  const result = await fx.check(exec);
  assert.equal(result.status, 1, reply(result));
  assert.ok(result.lines.some((line) => line.startsWith('cache: ') && line.includes('name is not UTF-8') && line.includes('home-fixture\uFFFD.md')), reply(result));
  assert.ok(!result.lines.some((line) => line.startsWith('cache: ') && /healthy/.test(line)), reply(result));
});

test('home check: an unborn Home whose refs are kept in the reftable format reads its lock as uncommitted and exits 1', async (t) => {
  const exec = serve(t);
  const fx = home(t, { committed: null, refFormat: 'reftable' });
  const format = spawnSync('git', ['-C', fx.target, 'rev-parse', '--show-ref-format'], { encoding: 'utf8', env: gitEnvironment() });
  assert.equal(format.stdout, 'reftable\n', format.stderr);
  const head = spawnSync('git', ['-C', fx.target, 'rev-parse', '--verify', '--quiet', 'HEAD'], { encoding: 'utf8', env: gitEnvironment() });
  assert.equal(head.status, 1, `rev-parse exited ${head.status}`);
  const result = await fx.check(exec);
  assert.equal(result.status, 1, reply(result));
  assert.ok(result.lines.includes(`lock: refused (lock is not committed at HEAD); run fabraik init --home ${TAG} to commit it`), reply(result));
  assert.ok(result.lines.includes('cache: not judged, because the lock was refused'), reply(result));
});

test('home check: an unborn branch whose name ends in a non-breaking space, beside a real main, reads its lock as uncommitted and exits 1', async (t) => {
  const exec = serve(t);
  const fx = home(t);
  const git = (...args) => {
    const step = spawnSync('git', ['-C', fx.target, ...args], { encoding: 'utf8', env: gitEnvironment() });
    assert.equal(step.status, 0, step.stderr);
    return step.stdout;
  };
  // The commit holding the lock is on a real `main`; HEAD moves to a branch whose name differs only by a trailing U+00A0.
  git('branch', '-m', 'main');
  git('symbolic-ref', 'HEAD', 'refs/heads/main\u00a0');
  assert.equal(git('symbolic-ref', 'HEAD'), 'refs/heads/main\u00a0\n');
  assert.equal(git('for-each-ref', '--format=%(refname)', 'refs/heads/main'), 'refs/heads/main\n');
  const head = spawnSync('git', ['-C', fx.target, 'rev-parse', '--verify', '--quiet', 'HEAD'], { encoding: 'utf8', env: gitEnvironment() });
  assert.equal(head.status, 1, `rev-parse exited ${head.status}`);
  const result = await fx.check(exec);
  assert.equal(result.status, 1, reply(result));
  assert.ok(result.lines.includes(`lock: refused (lock is not committed at HEAD); run fabraik init --home ${TAG} to commit it`), reply(result));
  assert.ok(result.lines.includes('cache: not judged, because the lock was refused'), reply(result));
  assert.ok(!result.lines.some((line) => /healthy/.test(line)), reply(result));
});

test('home check: a branch ref naming a tree is reported unavailable as HEAD not resolving to a commit, exit 4', async (t) => {
  const exec = serve(t);
  const fx = home(t, { refFormat: 'files' });
  const git = (...args) => {
    const step = spawnSync('git', ['-C', fx.target, ...args], { encoding: 'utf8', env: gitEnvironment() });
    assert.equal(step.status, 0, step.stderr);
    return step.stdout.trim();
  };
  const tree = git('rev-parse', 'HEAD^{tree}');
  writeFileSync(join(fx.target, '.git', git('symbolic-ref', 'HEAD')), `${tree}\n`);
  assert.equal(git('rev-parse', 'HEAD'), tree);
  assert.equal(git('cat-file', '-t', 'HEAD'), 'tree');
  assert.equal(git('show', `HEAD:${LOCK}`), lockText().trim(), 'the tree HEAD names does not hold the working lock');
  const result = await fx.check(exec);
  assert.equal(result.status, 4, reply(result));
  assert.match(lineWith(result, 'lock: '), /^lock: unavailable \(.*HEAD does not resolve to a commit.*\); make the Home repository readable to Git, then check again$/, reply(result));
  assert.ok(!result.lines.some((line) => /healthy|refused/.test(line)), reply(result));
});

test('home check: an older Git is refused for any Home, exit 4', async (t) => {
  if (process.platform === 'win32') {
    t.diagnostic('Not run: a shell script cannot stand in for git on Windows');
    return;
  }
  const exec = serve(t);
  const fx = home(t);
  const path = String(process.env.PATH);
  process.env.PATH = olderGitPath(fx.base, path);
  let result;
  try {
    const probe = spawnSync('git', ['--no-lazy-fetch', 'version'], { encoding: 'utf8' });
    assert.notEqual(probe.status, 0, 'the stand-in accepts --no-lazy-fetch as a current Git does');
    result = await fx.check(exec);
  } finally {
    process.env.PATH = path;
  }
  assert.equal(result.status, 4, reply(result));
  assert.match(lineWith(result, 'lock: '), /^lock: unavailable \(.*Git 2\.45 or later is needed to read a Home without fetching.*\); make the Home repository readable to Git, then check again$/, reply(result));
  assert.ok(!result.lines.some((line) => /healthy/.test(line)), reply(result));
});

test('home check: a Git probe ended by a signal is reported as Git not running, exit 4', async (t) => {
  if (process.platform === 'win32') {
    t.diagnostic('Not run: a shell script cannot stand in for git on Windows');
    return;
  }
  const exec = serve(t);
  const fx = home(t);
  const path = String(process.env.PATH);
  process.env.PATH = signalGitPath(fx.base, path);
  let result;
  try {
    const probe = spawnSync('git', ['--no-lazy-fetch', 'version'], { encoding: 'utf8' });
    assert.equal(probe.signal, 'SIGKILL', 'the stand-in does not end the probe by a signal');
    result = await fx.check(exec);
  } finally {
    process.env.PATH = path;
  }
  assert.equal(result.status, 4, reply(result));
  assert.match(lineWith(result, 'lock: '), /^lock: unavailable \(.*Git could not be run \(SIGKILL\).*\); make the Home repository readable to Git, then check again$/, reply(result));
  assert.ok(!result.lines.some((line) => /healthy/.test(line)), reply(result));
});

test('home check: a reftable Home whose current branch names a tree is reported unavailable as HEAD not resolving to a commit, exit 4', { skip: !CAN_MIGRATE && 'this Git has no git refs migrate to build the fixture' }, async (t) => {
  const exec = serve(t);
  const fx = home(t, { refFormat: 'files' });
  const git = (...args) => {
    const step = spawnSync('git', ['-C', fx.target, ...args], { encoding: 'utf8', env: gitEnvironment() });
    assert.equal(step.status, 0, step.stderr);
    return step.stdout.trim();
  };
  const tree = git('rev-parse', 'HEAD^{tree}');
  writeFileSync(join(fx.target, '.git', git('symbolic-ref', 'HEAD')), `${tree}\n`);
  git('refs', 'migrate', '--ref-format=reftable');
  assert.equal(git('rev-parse', '--show-ref-format'), 'reftable');
  assert.equal(git('for-each-ref', '--format=%(refname)', git('symbolic-ref', 'HEAD')), git('symbolic-ref', 'HEAD'));
  assert.equal(git('cat-file', '-t', 'HEAD'), 'tree');
  const result = await fx.check(exec);
  assert.equal(result.status, 4, reply(result));
  assert.match(lineWith(result, 'lock: '), /^lock: unavailable \(.*HEAD does not resolve to a commit.*\); make the Home repository readable to Git, then check again$/, reply(result));
  assert.ok(!result.lines.some((line) => /healthy|refused/.test(line)), reply(result));
});

test('home check: a Home whose current branch is only in packed-refs and names a missing commit is reported unavailable as HEAD not resolving to a commit, exit 4', async (t) => {
  const exec = serve(t);
  const fx = home(t, { refFormat: 'files' });
  const git = (...args) => {
    const step = spawnSync('git', ['-C', fx.target, ...args], { encoding: 'utf8', env: gitEnvironment() });
    assert.equal(step.status, 0, step.stderr);
    return step.stdout.trim();
  };
  const branch = git('symbolic-ref', 'HEAD');
  const commit = git('rev-parse', 'HEAD');
  git('pack-refs', '--all');
  assert.equal(existsSync(join(fx.target, '.git', branch)), false, 'the loose branch file is gone');
  assert.match(readFileSync(join(fx.target, '.git', 'packed-refs'), 'utf8'), new RegExp(`^${commit} ${branch}$`, 'm'));
  rmSync(join(fx.target, '.git', 'objects', commit.slice(0, 2), commit.slice(2)));
  const probe = spawnSync('git', ['-C', fx.target, 'cat-file', '-e', 'HEAD^{commit}'], { env: gitEnvironment() });
  assert.notEqual(probe.status, 0, 'the HEAD commit is missing');
  const result = await fx.check(exec);
  assert.equal(result.status, 4, reply(result));
  assert.match(lineWith(result, 'lock: '), /^lock: unavailable \(.*HEAD does not resolve to a commit.*\); make the Home repository readable to Git, then check again$/, reply(result));
  assert.ok(!result.lines.some((line) => /healthy|refused/.test(line)), reply(result));
});

test("Git's existence check finds no branch only where the current branch is new, in both ref formats", (t) => {
  const base = mkdtempSync(join(tmpdir(), 'fabraik-exists-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const run = (dir, ...args) => spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: gitEnvironment() });
  const git = (dir, ...args) => {
    const step = run(dir, ...args);
    assert.equal(step.status, 0, step.stderr);
    return step.stdout.trim();
  };
  const version = /^git version (\d+)\.(\d+)/.exec(git(base, 'version'));
  assert.ok(version !== null && (Number(version[1]) > 2 || (Number(version[1]) === 2 && Number(version[2]) >= 45)), `this Git is older than 2.45: ${version?.[0]}`);
  const repository = (name, format) => {
    const dir = join(base, name);
    git(base, 'init', '--quiet', `--ref-format=${format}`, dir);
    assert.equal(git(dir, 'rev-parse', '--show-ref-format'), format);
    return dir;
  };
  const committed = (name, format) => {
    const dir = repository(name, format);
    git(dir, '-c', 'user.name=Home', '-c', 'user.email=home@example.invalid', '-c', 'commit.gpgSign=false', '-c', `core.hooksPath=${join(base, 'no-hooks')}`, 'commit', '--quiet', '--allow-empty', '-m', 'one');
    return dir;
  };
  const dropCommit = (dir) => {
    const commit = git(dir, 'rev-parse', 'HEAD');
    rmSync(join(dir, '.git', 'objects', commit.slice(0, 2), commit.slice(2)));
    assert.notEqual(run(dir, 'cat-file', '-e', commit).status, 0, `${dir}: the commit is still present`);
  };
  // The branch `.git/HEAD` names, read from the file so a branch Git cannot read still has a name.
  const branchOf = (dir) => readFileSync(join(dir, '.git', 'HEAD'), 'utf8').trim().slice('ref: '.length);
  // `symbolic-ref -q HEAD`'s status, and `show-ref --exists`'s status for the branch it names.
  const statuses = (dir) => {
    const symbolic = run(dir, 'symbolic-ref', '-q', 'HEAD');
    return [symbolic.status, symbolic.status === 0 ? run(dir, 'show-ref', '--exists', symbolic.stdout.trim()).status : null];
  };

  assert.deepEqual(statuses(repository('fresh-files', 'files')), [0, 2], 'a fresh files repository');
  assert.deepEqual(statuses(repository('fresh-reftable', 'reftable')), [0, 2], 'a fresh reftable repository');

  const looseMissing = committed('loose-missing', 'files');
  dropCommit(looseMissing);
  assert.ok(existsSync(join(looseMissing, '.git', branchOf(looseMissing))), 'no loose branch file');
  assert.deepEqual(statuses(looseMissing), [0, 0], 'a files loose branch naming a missing commit');

  // A junk or empty loose branch file fails `symbolic-ref` itself, and the existence check does not read it as absent.
  for (const [name, bytes] of [['loose-junk', 'junk\n'], ['loose-empty', '']]) {
    const dir = committed(name, 'files');
    const file = join(dir, '.git', branchOf(dir));
    assert.ok(existsSync(file), `${name}: no loose branch file`);
    writeFileSync(file, bytes);
    const [symbolic] = statuses(dir);
    assert.notEqual(symbolic, 0, `${name}: symbolic-ref reads the branch`);
    assert.notEqual(run(dir, 'show-ref', '--exists', branchOf(dir)).status, 2, `${name}: the existence check finds no branch`);
  }

  const packedMissing = committed('packed-missing', 'files');
  const packedBranch = branchOf(packedMissing);
  const packedCommit = git(packedMissing, 'rev-parse', 'HEAD');
  git(packedMissing, 'pack-refs', '--all');
  assert.equal(existsSync(join(packedMissing, '.git', packedBranch)), false, 'the loose branch file is still there');
  assert.match(readFileSync(join(packedMissing, '.git', 'packed-refs'), 'utf8'), new RegExp(`^${packedCommit} ${packedBranch}$`, 'm'));
  dropCommit(packedMissing);
  assert.deepEqual(statuses(packedMissing), [0, 0], 'a files branch only in packed-refs naming a missing commit');

  const reftableMissing = committed('reftable-missing', 'reftable');
  dropCommit(reftableMissing);
  assert.deepEqual(statuses(reftableMissing), [0, 0], 'a reftable branch naming a missing commit');

  // Built as a loose file, then migrated, because Git refuses to write a branch naming a tree.
  if (CAN_MIGRATE) {
    const reftableTree = committed('reftable-tree', 'files');
    writeFileSync(join(reftableTree, '.git', branchOf(reftableTree)), `${git(reftableTree, 'rev-parse', 'HEAD^{tree}')}\n`);
    git(reftableTree, 'refs', 'migrate', '--ref-format=reftable');
    assert.equal(git(reftableTree, 'rev-parse', '--show-ref-format'), 'reftable');
    assert.equal(git(reftableTree, 'cat-file', '-t', 'HEAD'), 'tree');
    assert.deepEqual(statuses(reftableTree), [0, 0], 'a reftable branch naming a tree');
  } else {
    t.diagnostic('Skipped the reftable tree fixture because this Git has no git refs migrate');
  }
});

test("unbornHead decides by Git's existence check once HEAD names an unlisted branch", () => {
  const ref = 'refs/heads/main';
  const done = (stdout, status = 0) => ({ status, stdout: Buffer.from(stdout), stderr: Buffer.alloc(0) });
  // Answers only the calls `replies` names, keyed by their arguments joined by spaces; any other call throws.
  const runner = (replies) => (args) => {
    const key = args.join(' ');
    if (!Object.hasOwn(replies, key)) throw new Error(`unexpected git call: ${key}`);
    return replies[key];
  };
  const unlisted = { 'symbolic-ref -q HEAD': done(`${ref}\n`), [`for-each-ref --format=%(refname) ${ref}`]: done('') };
  const checked = (status) => runner({ ...unlisted, [`show-ref --exists ${ref}`]: done('', status) });
  assert.equal(unbornHead(checked(2)), true, 'exit 2: the branch is absent');
  assert.equal(unbornHead(checked(0)), false, 'exit 0: the branch exists');
  assert.equal(unbornHead(checked(1)), false, 'exit 1: the check failed');
  assert.equal(unbornHead(runner({ 'symbolic-ref -q HEAD': { ...done(''), stdout: Buffer.concat([Buffer.from('refs/heads/'), Buffer.from([0xff, 0x0a])]) } })), false, 'a HEAD name that is not UTF-8');
  assert.equal(unbornHead(runner({ ...unlisted, [`for-each-ref --format=%(refname) ${ref}`]: done(`${ref}/x\n`) })), false, 'a listing naming a ref below the branch');
  assert.equal(unbornHead(runner({ 'symbolic-ref -q HEAD': done('', 1) })), false, 'a failed symbolic-ref');
  assert.equal(unbornHead(runner({ 'symbolic-ref -q HEAD': done('refs/tags/v1\n') })), false, 'a symbolic ref outside refs/heads/');
  assert.equal(unbornHead(runner({ ...unlisted, [`for-each-ref --format=%(refname) ${ref}`]: done('', 128) })), false, 'a listing that exits 128 with no output');
});

test('localReadEnv removes every spelling of the six Git read variables and sets the three it needs', () => {
  const env = {
    PATH: '/usr/bin', Other: 'kept',
    git_no_replace_objects: '0', Git_No_Replace_Objects: '0',
    git_no_lazy_fetch: '0', Git_No_Lazy_Fetch: '0',
    git_literal_pathspecs: '0', Git_Literal_Pathspecs: '0',
    git_glob_pathspecs: '1', Git_Glob_Pathspecs: '1',
    git_noglob_pathspecs: '1', Git_NoGlob_Pathspecs: '1',
    git_icase_pathspecs: '1', Git_Icase_Pathspecs: '1',
  };
  assert.deepEqual(localReadEnv(env), { PATH: '/usr/bin', Other: 'kept', GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1', GIT_LITERAL_PATHSPECS: '1' });
});

// ── home update ──────────────────────────────────────────────────────────────
// Every update below runs as from a distribution naming the legacy repository, so only the lock's canonical repository
// can lead it to the releases the doubles serve.
const LEGACY = 'zaingulel/fabraik';
// The safe-repair message every lock mismatch prints, word for word; a command may be set off in backticks.
const SAFE_REPAIR = /wait for any running `?fabraik update`? to finish; review the lock with `?git diff --cached`? and `?git diff`?, saving any edit you mean to keep; then run `?git restore --staged --worktree -- \.agents\/fabraik-lock\.json`?/;
const LEFTOVER = '.agents/.fabraik-lock.json.update-';
const noHooks = (fx) => `core.hooksPath=${join(fx.base, 'no-hooks')}`;

// A Git runner in the Home that fails the test on any nonzero exit and returns the trimmed output.
function homeGit(fx) {
  return (...args) => {
    const step = spawnSync('git', ['-C', fx.target, ...args], { encoding: 'utf8', env: gitEnvironment() });
    assert.equal(step.status, 0, `git ${args.join(' ')}: ${step.stderr}`);
    return step.stdout.trim();
  };
}

// A Home with a commit identity, ready to update.
/** @param {import('node:test').TestContext} t @param {Parameters<typeof home>[1]} [options] */
function updatable(t, options) {
  const fx = home(t, options);
  setIdentity(fx);
  return fx;
}

// runUpdate on the Home, in process, for `tag` (none where undefined); `log` sees each line as it is logged, and
// `runners` adds the Herdr, gh and delivery-state runners the hold reads.
async function homeUpdate(fx, tag, exec, log = (_line) => {}, runners = {}) {
  const lines = [];
  const options = {
    target: fx.target, canonical: LEGACY, tag, exec, log: (line) => { lines.push(line); log(line); },
    env: { ...process.env, ...fx.env }, platform: process.platform, home: fx.user, ...runners,
  };
  const status = await runUpdate(options);
  return { status, lines, text: lines.join('\n') };
}

// HEAD, the lock's staged entry and the working lock's bytes: what a refused update leaves as it found them.
function lockState(fx) {
  const git = homeGit(fx);
  return { head: git('rev-parse', 'HEAD'), staged: git('ls-files', '--stage', '--', LOCK), working: readFileSync(join(fx.target, LOCK), 'utf8') };
}

// Commits `bytes` as the lock on the Home's branch by plumbing from an index of its own, leaving the Home's index and
// working lock as they are, as a competing activation does before it updates the checkout; returns the commit.
let asides = 0;
function commitLockAside(fx, bytes) {
  asides += 1;
  const file = join(fx.base, `aside-lock-${asides}.json`);
  writeFileSync(file, bytes);
  const env = {
    ...gitEnvironment(), GIT_INDEX_FILE: join(fx.base, `aside-index-${asides}`),
    GIT_AUTHOR_NAME: 'Competitor', GIT_AUTHOR_EMAIL: 'competitor@example.invalid', GIT_COMMITTER_NAME: 'Competitor', GIT_COMMITTER_EMAIL: 'competitor@example.invalid',
  };
  const git = (...args) => {
    const step = spawnSync('git', ['-C', fx.target, ...args], { encoding: 'utf8', env });
    assert.equal(step.status, 0, `git ${args.join(' ')}: ${step.stderr}`);
    return step.stdout.trim();
  };
  const parent = git('rev-parse', 'HEAD');
  git('read-tree', parent);
  git('update-index', '--cacheinfo', `100644,${git('hash-object', '-w', '--no-filters', file)},${LOCK}`);
  const commit = git('commit-tree', git('write-tree'), '-p', parent, '-m', 'competing lock');
  git('update-ref', `refs/heads/${git('symbolic-ref', '--short', 'HEAD')}`, commit, parent);
  return commit;
}

// Raw Git output as a latin1 string, so every byte survives; `input` is fed to Git as bytes.
function homeGitBytes(fx, args, input) {
  const step = spawnSync('git', ['-C', fx.target, ...args], { env: gitEnvironment(), input, maxBuffer: 1 << 28 });
  assert.equal(step.status, 0, `git ${args.join(' ')}: ${step.stderr}`);
  return step.stdout.toString('latin1');
}

// Gives the Home's HEAD commit extra blob entries named by the Buffers `root` and `agents`, in the root tree and the
// `.agents` tree, built with `mktree -z` from bytes and written to no disk; returns the new HEAD's `ls-tree -r -z` listing.
function addEntries(fx, root, agents) {
  const git = (args, input) => homeGitBytes(fx, args, input);
  const blob = git(['hash-object', '-w', '--stdin'], Buffer.from('extra\n')).trim();
  const entry = (name) => `100644 blob ${blob}\t${Buffer.from(name).toString('latin1')}\0`;
  const tree = (listing, names) => git(['mktree', '-z'], Buffer.from(listing + names.map(entry).join(''), 'latin1')).trim();
  const agentsTree = tree(git(['ls-tree', '-z', 'HEAD:.agents']), agents);
  const rootListing = git(['ls-tree', '-z', 'HEAD']).split('\0').filter((line) => line !== '' && !line.endsWith('\t.agents'));
  const rootTree = tree(`${rootListing.map((line) => `${line}\0`).join('')}040000 tree ${agentsTree}\t.agents\0`, root);
  const parent = git(['rev-parse', 'HEAD']).trim();
  const commit = git(['commit-tree', rootTree, '-p', parent, '-m', 'extra entries']).trim();
  git(['update-ref', `refs/heads/${git(['symbolic-ref', '--short', 'HEAD']).trim()}`, commit, parent]);
  git(['read-tree', 'HEAD']);
  return git(['ls-tree', '-r', '-z', 'HEAD']);
}

// new behaviour
test('768 ANTI-REGRESSION: release locks retain attestation and git locks never select a release', async (t) => {
  const exec = t.mock.fn(serve(t));
  const fetch = t.mock.method(globalThis, 'fetch');
  const fx = updatable(t, { lock: lockText({ version: '2' }) });
  const checked = await fx.check(exec);
  assert.equal(checked.status, 0, reply(checked));
  assert.ok(checked.text.includes(`attested commit ${COMMIT}`), reply(checked));
  assert.deepEqual(exec.mock.calls.map(({ arguments: [args] }) => args.slice(0, 3)), [
    ['release', 'verify', TAG], ['release', 'verify-asset', TAG],
  ]);
  assert.ok(fetch.mock.callCount() > 0);

  const explicit = home(t, { lock: lockText({ version: '2', mode: '"release"' }) });
  const accepted = await explicit.check(exec);
  assert.equal(accepted.status, 0, reply(accepted));
  const unavailable = await explicit.check((args) => {
    if (args[1] === 'verify-asset') throw new Error('asset attestation denied');
    return exec(args);
  });
  assert.equal(unavailable.status, 4, reply(unavailable));
  assert.match(unavailable.text, /asset attestation denied/);
  const wrong = home(t, { lock: lockText({ version: '2', commit: `"${'f'.repeat(40)}"` }) });
  const mismatch = await wrong.check(exec);
  assert.equal(mismatch.status, 1, reply(mismatch));
  assert.match(mismatch.text, /lock commit differs from the canonical release/);

  const updated = await homeUpdate(fx, T2.tag, exec);
  assert.equal(updated.status, 0, reply(updated));
  const committed = JSON.parse(homeGit(fx)('show', `HEAD:${LOCK}`));
  assert.deepEqual({ mode: 'release', ...committed }, { ...JSON.parse(lockFor(T2)), version: 2, mode: 'release' });

  const git = { version: 2, mode: 'git', canonical: CANONICAL };
  const parsed = parseLock(Buffer.from(JSON.stringify(git)));
  assert.deepEqual(parsed, git);
  assert.deepEqual(JSON.parse(renderLock(parsed)), git);
  const receipt = JSON.parse(lockText());
  for (const invalid of [
    { ...git, canonical: LEGACY }, { ...git, canonical: 'example/fabraik' }, { version: 2, mode: 'git' },
    { ...git, version: 1 }, { ...git, ref: 'main' }, { ...git, tag: TAG }, { ...git, commit: COMMIT },
    { ...receipt, ...git }, { version: 2, canonical: CANONICAL }, { ...receipt, version: 2, digest: 'invalid' },
    { ...receipt, version: 2, mode: 'unknown' }, { ...receipt, mode: 'release' },
  ]) {
    assert.throws(() => parseLock(Buffer.from(JSON.stringify(invalid))), /lock/i, JSON.stringify(invalid));
  }

  const tracked = updatable(t, { lock: JSON.stringify(git), cache: false });
  const before = lockState(tracked);
  exec.mock.resetCalls();
  fetch.mock.resetCalls();
  const lines = [];
  const preview = await docs.runDocsPreview({
    target: productIn(tracked), exec, log: (line) => lines.push(line), env: tracked.env, platform: process.platform, home: tracked.user, run: fixtureRun(),
  });
  for (const result of [
    await tracked.check(exec), await homeUpdate(tracked, undefined, exec), await homeInit(t, tracked, exec),
    { status: preview, text: lines.join('\n') },
  ]) {
    assert.equal(result.status, 1, reply(result));
    assert.match(result.text, /\bgit[- ](?:mode|lock)\b|\bmode[ =:"]+git\b/i, reply(result));
  }
  assert.equal(exec.mock.callCount(), 0, 'no GitHub CLI calls for a Git lock');
  assert.equal(fetch.mock.callCount(), 0, 'no catalog, metadata or asset requests for a Git lock');
  assert.deepEqual(lockState(tracked), before);
});

// The entries of an `ls-tree -r -z` listing other than the lock's.
const exceptLock = (listing) => listing.split('\0').filter((line) => !line.endsWith(`\t${LOCK}`));

// new behaviour
test('ANTI-REGRESSION: home update activates a verified release with a one-file lock commit', async (t) => {
  await t.test('a named tag: only the lock is committed, and the staged path, both product clones and the old cache stay as they were', async (st) => {
    const exec = serve(st);
    const fx = updatable(st);
    const git = homeGit(fx);
    const products = ['product-one', 'product-two'].map((name) => {
      const path = join(fx.base, name);
      for (const args of [
        ['init', '--quiet', path],
        ['-C', path, 'remote', 'add', 'origin', `https://github.com/example/${name}.git`],
        ['-C', path, '-c', 'user.name=Product', '-c', 'user.email=product@example.invalid', '-c', 'commit.gpgSign=false', '-c', noHooks(fx), 'commit', '--quiet', '--allow-empty', '-m', 'product'],
      ]) {
        const step = spawnSync('git', args, { encoding: 'utf8', env: gitEnvironment() });
        assert.equal(step.status, 0, step.stderr);
      }
      return { name, path };
    });
    const list = { projects: products.map(({ name, path }) => ({ name, path, repository: `example/${name}`, board: { tracker: 'github', owner: 'example', project: 1 }, coordinated: true })) };
    writeFileSync(join(fx.target, '.agents', 'home-projects.json'), `${JSON.stringify(list, null, 2)}\n`);
    git('add', '--', '.agents/home-projects.json');
    git('-c', 'commit.gpgSign=false', '-c', noHooks(fx), 'commit', '--quiet', '-m', 'enrol two products');
    writeFileSync(join(fx.target, 'unrelated.txt'), 'staged before the update\n');
    git('add', '--', 'unrelated.txt');
    const productImage = () => products.map(({ path }) => [['rev-parse', 'HEAD'], ['status', '--porcelain=v1', '--untracked-files=all']]
      .map((args) => spawnSync('git', ['-C', path, ...args], { encoding: 'utf8', env: gitEnvironment() }).stdout));
    const productsBefore = productImage();
    const oldCache = snapshot(fx.folder);
    const c0 = git('rev-parse', 'HEAD');
    const branch = git('symbolic-ref', '--short', 'HEAD');

    const result = await homeUpdate(fx, T2.tag, exec);
    assert.equal(result.status, 0, reply(result));
    assert.ok(result.lines.includes(`update: ${branch} now locks ${T2.tag}; updating the checkout`), reply(result));
    assert.equal(git('rev-parse', 'HEAD^'), c0, 'the update is not one commit on the branch');
    assert.equal(git('diff', '--name-only', 'HEAD^', 'HEAD'), LOCK);
    assert.equal(git('show', `HEAD:${LOCK}`), lockFor(T2).trim());
    assert.equal(readFileSync(join(fx.target, LOCK), 'utf8'), lockFor(T2));
    assert.equal(git('ls-files', '--stage', '--', LOCK).split(/\s/)[1], git('rev-parse', `HEAD:${LOCK}`), 'the staged lock is not the committed one');
    assert.equal(git('diff', '--cached', '--name-only'), 'unrelated.txt', 'the staged path left the index or entered the commit');
    assert.equal(git('diff', '--name-only'), '', 'the checkout differs from the index');
    assert.deepEqual(productImage(), productsBefore, 'a product clone changed');
    assert.deepEqual(snapshot(fx.folder), oldCache, 'the T1 cache folder changed');
    assert.ok(existsSync(join(dirname(fx.folder), T2.folderName)), 'the T2 cache folder is absent');
  });

  await t.test('no tag: the newest release by publish time, though another carries a higher version number', async (st) => {
    const exec = serve(st);
    const fx = updatable(st);
    const git = homeGit(fx);
    const c0 = git('rev-parse', 'HEAD');
    const result = await homeUpdate(fx, undefined, exec);
    assert.equal(result.status, 0, reply(result));
    assert.ok(result.lines.includes(`update: no tag given; newest release by publish time is ${T3.tag}`), reply(result));
    assert.equal(git('rev-parse', 'HEAD^'), c0, 'the update is not one commit on the branch');
    assert.equal(git('diff', '--name-only', 'HEAD^', 'HEAD'), LOCK);
    assert.equal(readFileSync(join(fx.target, LOCK), 'utf8'), lockFor(T3));
  });

  await t.test('the checked-out branch whose name ends in a nonbreaking space is the one that moves', async (st) => {
    const exec = serve(st);
    const fx = updatable(st);
    const git = homeGit(fx);
    // A real `main` and the checked-out branch, whose name differs only by a trailing U+00A0, both start at C0.
    git('branch', '-m', 'main');
    const c0 = git('rev-parse', 'HEAD');
    git('update-ref', 'refs/heads/main ', c0);
    git('symbolic-ref', 'HEAD', 'refs/heads/main ');
    const result = await homeUpdate(fx, T2.tag, exec);
    assert.equal(result.status, 0, reply(result));
    const moved = git('rev-parse', 'refs/heads/main ');
    assert.equal(git('rev-parse', `${moved}^`), c0, 'the checked-out branch is not one commit past C0');
    assert.equal(git('show', `${moved}:${LOCK}`), lockFor(T2).trim());
    assert.equal(git('rev-parse', 'refs/heads/main'), c0, 'the other branch moved');
  });

  await t.test('a lock committed executable leaves a clean checkout', { skip: process.platform === 'win32' && 'Git on Windows does not observe a file mode in the checkout' }, async (st) => {
    const exec = serve(st);
    const fx = updatable(st);
    const git = homeGit(fx);
    chmodSync(join(fx.target, LOCK), 0o755);
    git('update-index', '--chmod=+x', LOCK);
    git('-c', 'commit.gpgSign=false', '-c', noHooks(fx), 'commit', '--quiet', '-m', 'lock committed executable');
    assert.match(git('ls-tree', 'HEAD', '--', LOCK), /^100755 /);
    const result = await homeUpdate(fx, T2.tag, exec);
    assert.equal(result.status, 0, reply(result));
    assert.equal(git('status', '--porcelain'), '', 'the checkout differs from the update commit');
  });

  await t.test('an unrelated entry whose name is not UTF-8 is committed unchanged', async (st) => {
    const exec = serve(st);
    const fx = updatable(st);
    const odd = (where) => Buffer.concat([Buffer.from(`odd-${where}-`), Buffer.from([0xff])]);
    const c0 = addEntries(fx, [odd('root')], [odd('agents')]);
    const result = await homeUpdate(fx, T2.tag, exec);
    assert.equal(result.status, 0, reply(result));
    const after = homeGitBytes(fx, ['ls-tree', '-r', '-z', 'HEAD']);
    assert.deepEqual(exceptLock(after), exceptLock(c0), 'an unrelated entry changed');
    assert.notDeepEqual(after, c0, 'the lock did not change');
  });

  await t.test('a tree listing larger than one mebibyte activates', async (st) => {
    const exec = serve(st);
    const fx = updatable(st);
    const names = Array.from({ length: 4500 }, (_, index) => `n${index}`.padEnd(200, 'x'));
    const c0 = addEntries(fx, [], names);
    assert.ok(homeGitBytes(fx, ['ls-tree', '-z', 'HEAD:.agents']).length > 1024 * 1024, 'the listing is not above one mebibyte');
    const result = await homeUpdate(fx, T2.tag, exec);
    assert.equal(result.status, 0, reply(result));
    const after = homeGitBytes(fx, ['ls-tree', '-r', '-z', 'HEAD']);
    assert.deepEqual(exceptLock(after), exceptLock(c0), 'an unrelated entry changed');
    assert.notDeepEqual(after, c0, 'the lock did not change');
  });

  // new behaviour
  await t.test('a working lock checked out with CR LF line endings activates', async (st) => {
    const exec = serve(st);
    const fx = updatable(st);
    const git = homeGit(fx);
    git('config', 'core.autocrlf', 'true');
    writeFileSync(join(fx.target, LOCK), lockFor(T1).replaceAll('\n', '\r\n'));
    const result = await homeUpdate(fx, T2.tag, exec);
    assert.equal(result.status, 0, reply(result));
    assert.equal(git('show', `HEAD:${LOCK}`), lockFor(T2).trim());
  });

  // new behaviour
  await t.test('a lock with a clean filter activates without running it', async (st) => {
    const exec = serve(st);
    const fx = updatable(st);
    const marker = cleanFilterProbe(fx);
    const result = await homeUpdate(fx, T2.tag, exec);
    assert.equal(result.status, 0, reply(result));
    assert.equal(homeGit(fx)('show', `HEAD:${LOCK}`), lockFor(T2).trim());
    assert.equal(existsSync(marker), false, 'the clean filter ran');
  });

  // new behaviour
  await t.test('an unchanged lock activates where Git does not refresh the index for a comparison', async (st) => {
    const exec = serve(st);
    const fx = updatable(st);
    const git = homeGit(fx);
    git('config', 'diff.autoRefreshIndex', 'false');
    const later = new Date(Date.now() + 60_000);
    utimesSync(join(fx.target, LOCK), later, later);
    const result = await homeUpdate(fx, T2.tag, exec);
    assert.equal(result.status, 0, reply(result));
    assert.equal(git('show', `HEAD:${LOCK}`), lockFor(T2).trim());
  });

  await t.test("the written lock takes the account's file-creation mask", { skip: process.platform === 'win32' && 'Windows has no POSIX file-creation mask' }, async (st) => {
    const exec = serve(st);
    const fx = updatable(st);
    const previous = process.umask(0o077);
    try {
      const result = await homeUpdate(fx, T2.tag, exec);
      assert.equal(result.status, 0, reply(result));
    } finally {
      process.umask(previous);
    }
    assert.equal(statSync(join(fx.target, LOCK)).mode & 0o777, 0o600);
  });
});

// new behaviour
test('ANTI-REGRESSION: home update refuses an unverifiable target, lock unchanged', async (t) => {
  await t.test('the target asset attestation fails', async (st) => {
    const served = serve(st);
    const fx = updatable(st);
    const before = lockState(fx);
    const exec = (args) => {
      if (args[0] === 'release' && args[1] === 'verify-asset' && args[2] === T2.tag) throw new Error('asset attestation refused');
      return served(args);
    };
    const result = await homeUpdate(fx, T2.tag, exec);
    assert.equal(result.status, 1, reply(result));
    assert.ok(result.text.includes(`release asset fabraik-release.json of ${T2.tag} attestation could not be verified`), reply(result));
    assert.deepEqual(lockState(fx), before);
  });

  await t.test('the catalog lists no release', async (st) => {
    const exec = serve(st, { catalog: [] });
    const fx = updatable(st);
    const before = lockState(fx);
    const result = await homeUpdate(fx, undefined, exec);
    assert.equal(result.status, 1, reply(result));
    assert.ok(!result.lines.some((line) => line.includes('newest release by publish time')), reply(result));
    assert.doesNotMatch(result.text, /undefined|Cannot read|invalid numbered release tag/, reply(result));
    assert.deepEqual(lockState(fx), before);
  });

  await t.test('the target lacks a seat the Home settings override', async (st) => {
    const exec = serve(st);
    const fx = updatable(st, { locked: T2 });
    writeFileSync(join(fx.target, '.agents', 'factory-settings.json'), '{\n  "version": 1,\n  "seats": { "claude": { "builder": { "model": "opus" } } }\n}\n');
    const before = lockState(fx);
    const result = await homeUpdate(fx, T3.tag, exec);
    assert.equal(result.status, 1, reply(result));
    assert.ok(result.text.includes('names the seat .claude/agents/builder.md, which is not a file entry of the manifest'), reply(result));
    assert.deepEqual(lockState(fx), before);
  });
});

// new behaviour
test('ANTI-REGRESSION: home update refuses a damaged cache, lock unchanged', async (t) => {
  const docs = 'docs/home-fixture.md';
  await t.test('a taken target folder that does not verify', async (st) => {
    const exec = serve(st);
    const fx = updatable(st);
    writeCache(dirname(fx.folder), T2, (folder) => writeFileSync(join(folder, docs), '# Home fixture, tampered\n'));
    const before = lockState(fx);
    const result = await homeUpdate(fx, T2.tag, exec);
    assert.equal(result.status, 1, reply(result));
    assert.ok(result.lines.some((line) => line.includes(T2.folderName) && line.includes('is already taken and does not verify')), reply(result));
    assert.deepEqual(lockState(fx), before);
  });

  await t.test('an active folder that does not verify', async (st) => {
    const exec = serve(st);
    const fx = updatable(st);
    fx.edit(() => { chmodSync(join(fx.folder, docs), 0o644); writeFileSync(join(fx.folder, docs), '# Home fixture, edited\n'); chmodSync(join(fx.folder, docs), 0o444); });
    const before = lockState(fx);
    const result = await homeUpdate(fx, T2.tag, exec);
    assert.equal(result.status, 1, reply(result));
    assert.ok(result.lines.some((line) => line.includes(docs) && line.includes(`remove the folder after making it writable, then run fabraik init --home ${TAG}`)), reply(result));
    assert.deepEqual(lockState(fx), before);
  });

  await t.test('a linked cache parent refuses even at the active tag', async (st) => {
    const exec = serve(st);
    const fx = updatable(st);
    // The cache root's `releases` folder moved aside whole, so the link reaches byte-identical, verifying contents.
    const releases = dirname(fx.folder);
    const outside = join(dirname(releases), '..', 'outside-releases');
    renameSync(releases, outside);
    try {
      symlinkSync(outside, releases, process.platform === 'win32' ? 'junction' : 'dir');
    } catch (error) {
      if (process.platform !== 'win32' || /** @type {NodeJS.ErrnoException} */ (error).code !== 'EPERM') throw error;
      st.skip('Windows denied link creation');
      return;
    }
    const before = lockState(fx);
    const result = await homeUpdate(fx, TAG, exec);
    assert.equal(result.status, 1, reply(result));
    assert.ok(result.lines.some((line) => line.includes(`${JSON.stringify(releases)} is `) && line.includes('not a folder; replace it with a real folder, removing nothing through it')), reply(result));
    assert.deepEqual(lockState(fx), before);
  });

  await t.test('a linked active cache folder is told to remove the link only', async (st) => {
    const exec = serve(st);
    const fx = updatable(st);
    const linked = linkCacheFolder(st, fx);
    if (linked === null) return;
    const before = lockState(fx);
    const result = await homeUpdate(fx, T2.tag, exec);
    assert.equal(result.status, 1, reply(result));
    assert.match(result.text, /remove the link itself, removing nothing through it/, reply(result));
    assert.doesNotMatch(result.text, /making it writable/, reply(result));
    assert.deepEqual(lockState(fx), before);
  });
});

// new behaviour
test('ANTI-REGRESSION: home update loses a competing activation', async (t) => {
  const served = serve(t);
  const fx = updatable(t);
  const before = lockState(fx);
  let competitor;
  // The competitor activates T3 while this run proves T2.
  const exec = (args) => {
    if (competitor === undefined && args[0] === 'release' && args[1] === 'verify-asset' && args[2] === T2.tag) competitor = commitLockAside(fx, lockFor(T3));
    return served(args);
  };
  const result = await homeUpdate(fx, T2.tag, exec);
  assert.ok(competitor !== undefined, `the competitor never ran: ${reply(result)}`);
  assert.equal(result.status, 1, reply(result));
  assert.deepEqual(lockState(fx), { ...before, head: competitor }, 'the competing commit does not stand');
  assert.equal(homeGit(fx)('show', `HEAD:${LOCK}`), lockFor(T3).trim());
});

// new behaviour
test('ANTI-REGRESSION: home update gives a working repair for an encoded lock', async (t) => {
  const exec = serve(t);
  const fx = updatable(t);
  const git = homeGit(fx);
  git('config', 'core.autocrlf', 'false');
  const filterMarker = cleanFilterProbe(fx);
  appendFileSync(join(fx.target, '.git', 'info', 'attributes'), `${LOCK} working-tree-encoding=UTF-16LE\n`);
  const encoded = Buffer.from(lockFor(T1), 'utf16le');
  writeFileSync(join(fx.target, LOCK), encoded);
  const before = lockState(fx);
  const index = readFileSync(join(fx.target, '.git', 'index'));
  const marker = indexAndFsmonitorProbe(fx);

  const result = await homeUpdate(fx, T2.tag, exec);
  assert.equal(result.status, 1, reply(result));
  for (const file of [filterMarker, marker('post-index-change'), marker('fsmonitor')]) {
    assert.equal(existsSync(file), false, `${file} ran during refusal`);
  }
  assert.deepEqual(readFileSync(join(fx.target, LOCK)), encoded, 'the encoded lock changed');
  assert.deepEqual(readFileSync(join(fx.target, '.git', 'index')), index, 'the index changed');
  assert.deepEqual(lockState(fx), before, 'the ref, staged entry or working lock changed');

  const fallback = await homeUpdate(fx, T2.tag, exec, undefined, { env: { ...process.env, ...fx.env, GIT_ATTR_SOURCE: 'missing-tree' } });
  assert.equal(fallback.status, 1, reply(fallback));
  assert.deepEqual(fallback.lines, ['update: refused (the lock committed at HEAD, its staged entry and the lock in the checkout disagree); wait for any running `fabraik update` to finish; review the lock with `git diff --cached` and `git diff`, saving any edit you mean to keep; then run `git restore --staged --worktree -- .agents/fabraik-lock.json`. A leftover .agents/.fabraik-lock.json.update-* file is safe to delete once no update runs.']);

  assert.ok(result.text.includes('working-tree-encoding'), reply(result));
  const instructions = ['git rev-parse --git-path info/attributes', '.agents/fabraik-lock.json !working-tree-encoding', 'git restore --staged --worktree -- .agents/fabraik-lock.json'];
  let previous = -1;
  for (const instruction of instructions) {
    const at = result.text.indexOf(instruction, previous + 1);
    assert.ok(at > previous, reply(result));
    previous = at;
  }
  const attributes = git('rev-parse', '--git-path', 'info/attributes');
  appendFileSync(join(fx.target, attributes), `${LOCK} !working-tree-encoding\n`);
  git('restore', '--staged', '--worktree', '--', LOCK);
  const updated = await homeUpdate(fx, T2.tag, exec);
  assert.equal(updated.status, 0, reply(updated));
  assert.equal(git('show', `HEAD:${LOCK}`), lockFor(T2).trim());
  assert.equal(readFileSync(join(fx.target, LOCK), 'utf8'), lockFor(T2));
});

// new behaviour
test('ANTI-REGRESSION: home update refuses every mismatch with the safe-repair message', async (t) => {
  const exec = serve(t);
  const safeRepair = (result) => {
    assert.match(result.text, SAFE_REPAIR, reply(result));
    assert.ok(result.text.includes(LEFTOVER), reply(result));
    assert.ok(!result.text.includes('working-tree-encoding'), reply(result));
  };
  const headOnT2 = (fx) => commitLockAside(fx, lockFor(T2));
  let index;
  let marker;
  const states = [
    { what: 'HEAD on T2 with the index and the working lock on T1', tag: T2.tag, make: headOnT2 },
    { what: 'a T3 update from HEAD on T2 with the index and the working lock on T1 leaves the ref unchanged', tag: T3.tag, make: headOnT2 },
    {
      what: 'HEAD and the index on T2 with the working lock on T1', tag: T3.tag,
      make: (fx) => {
        const git = homeGit(fx);
        writeFileSync(join(fx.target, LOCK), lockFor(T2));
        git('add', '--', LOCK);
        git('-c', 'commit.gpgSign=false', '-c', noHooks(fx), 'commit', '--quiet', '-m', 'lock on T2');
        writeFileSync(join(fx.target, LOCK), lockFor(T1));
      },
    },
    {
      what: 'a staged lock edit under a clean working lock', tag: T2.tag,
      make: (fx) => {
        writeFileSync(join(fx.target, LOCK), lockFor(T3));
        homeGit(fx)('add', '--', LOCK);
        writeFileSync(join(fx.target, LOCK), lockFor(T1));
      },
    },
    { what: 'a staged mode-only change', tag: T2.tag, make: (fx) => homeGit(fx)('update-index', '--chmod=+x', LOCK) },
    // The same record indented by four spaces instead of two, the index still on C0.
    { what: 'a reformatted working lock with an equal record is kept', tag: T2.tag, make: (fx) => writeFileSync(join(fx.target, LOCK), lockFor(T1).replaceAll('\n  "', '\n    "')) },
    {
      what: 'an assume-unchanged reformatted working lock is kept', tag: T2.tag,
      make: (fx) => {
        writeFileSync(join(fx.target, LOCK), lockFor(T1).replaceAll('\n  "', '\n    "'));
        homeGit(fx)('update-index', '--assume-unchanged', LOCK);
      },
    },
    {
      what: 'an unstaged executable-bit change is kept', tag: T2.tag, skip: process.platform === 'win32' && 'Git on Windows does not observe a file mode in the checkout',
      make: (fx) => {
        homeGit(fx)('config', 'core.fileMode', 'true');
        chmodSync(join(fx.target, LOCK), 0o755);
      },
      kept: (fx) => assert.equal(statSync(join(fx.target, LOCK)).mode & 0o100, 0o100, 'the working lock lost its executable bit'),
    },
    {
      what: 'an assume-unchanged executable-bit change is kept', tag: T2.tag, skip: process.platform === 'win32' && 'Git on Windows does not observe a file mode in the checkout',
      make: (fx) => {
        const git = homeGit(fx);
        git('config', 'core.fileMode', 'true');
        git('update-index', '--assume-unchanged', LOCK);
        chmodSync(join(fx.target, LOCK), 0o755);
      },
      kept: (fx) => assert.equal(statSync(join(fx.target, LOCK)).mode & 0o100, 0o100, 'the working lock lost its executable bit'),
    },
    // existing behaviour
    {
      what: 'an edited lock with a clean filter is refused without running it or writing the index', tag: T2.tag,
      make: (fx) => {
        marker = cleanFilterProbe(fx);
        writeFileSync(join(fx.target, LOCK), lockFor(T1).replaceAll('\n  "', '\n    "'));
        index = readFileSync(join(fx.target, '.git', 'index'));
      },
      kept: (fx) => {
        assert.equal(existsSync(marker), false, 'the clean filter ran');
        assert.deepEqual(readFileSync(join(fx.target, '.git', 'index')), index, 'the index changed');
      },
    },
  ];
  for (const { what, tag, make, skip, kept } of states) {
    await t.test(what, { skip }, async (st) => {
      const fx = updatable(st);
      make(fx);
      const before = lockState(fx);
      const result = await homeUpdate(fx, tag, exec);
      assert.equal(result.status, 1, reply(result));
      safeRepair(result);
      assert.deepEqual(lockState(fx), before, 'the ref, the staged entry or the working lock changed');
      kept?.(fx);
    });
  }

  await t.test('a working lock edited during verification is caught before activation', async (st) => {
    const fx = updatable(st);
    const before = lockState(fx);
    let edited = false;
    const editing = (args) => {
      if (!edited && args[0] === 'release' && args[1] === 'verify-asset' && args[2] === T2.tag) {
        edited = true;
        writeFileSync(join(fx.target, LOCK), lockFor(T3));
      }
      return exec(args);
    };
    const result = await homeUpdate(fx, T2.tag, editing);
    assert.ok(edited, `the edit never ran: ${reply(result)}`);
    assert.equal(result.status, 1, reply(result));
    safeRepair(result);
    assert.deepEqual(lockState(fx), { ...before, working: lockFor(T3) }, 'the ref or the staged entry changed, or the edit was lost');
  });

  await t.test('HEAD moved while the checkout is updated leaves the index and the working lock untouched, exit 4', async (st) => {
    const fx = updatable(st);
    const before = lockState(fx);
    const branch = homeGit(fx)('symbolic-ref', '--short', 'HEAD');
    let mover;
    const moving = (line) => {
      if (mover === undefined && line === `update: ${branch} now locks ${T2.tag}; updating the checkout`) mover = commitLockAside(fx, lockFor(T3));
    };
    const result = await homeUpdate(fx, T2.tag, exec, moving);
    assert.ok(mover !== undefined, `HEAD was never moved: ${reply(result)}`);
    assert.equal(result.status, 4, reply(result));
    safeRepair(result);
    assert.deepEqual(lockState(fx), { ...before, head: mover }, 'the staged entry or the working lock changed');
  });

  // The edit lands after the activation commit and before the checkout sync, so HEAD is the update's own commit.
  const editedDuring = [
    {
      what: 'a working lock overwritten while the checkout is updated is left as written, exit 4',
      edit: (fx) => writeFileSync(join(fx.target, LOCK), lockFor(T3)),
    },
    {
      what: 'a staged lock entry replaced while the checkout is updated is left as staged, exit 4',
      edit: (fx) => {
        const git = homeGit(fx);
        const file = join(fx.base, 'staged-lock.json');
        writeFileSync(file, lockFor(T3));
        const blob = git('hash-object', '-w', file);
        git('update-index', '--cacheinfo', `100644,${blob},${LOCK}`);
      },
    },
  ];
  for (const { what, edit } of editedDuring) {
    await t.test(what, async (st) => {
      const fx = updatable(st);
      const before = lockState(fx);
      const branch = homeGit(fx)('symbolic-ref', '--short', 'HEAD');
      let edited;
      const editing = (line) => {
        if (edited === undefined && line === `update: ${branch} now locks ${T2.tag}; updating the checkout`) {
          edit(fx);
          edited = lockState(fx);
        }
      };
      const result = await homeUpdate(fx, T2.tag, exec, editing);
      assert.ok(edited !== undefined, `the edit never ran: ${reply(result)}`);
      assert.notEqual(edited.head, before.head, 'HEAD is not the update commit');
      assert.equal(result.status, 4, reply(result));
      safeRepair(result);
      assert.deepEqual(lockState(fx), edited, 'the edit was lost or the checkout was written');
    });
  }

  // new behaviour
  await t.test('a lock re-staged after the checkout is updated exits 4', { skip: process.platform === 'win32' && 'the stand-in for git is a shell script' }, async (st) => {
    const fx = updatable(st);
    const git = homeGit(fx);
    const c0 = git('rev-parse', 'HEAD');
    const c0Blob = git('rev-parse', `HEAD:${LOCK}`);
    const real = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
    const t2Bytes = join(fx.base, 't2-lock.json');
    writeFileSync(t2Bytes, lockFor(T2));
    const bin = join(fx.base, 'bin');
    mkdirSync(bin);
    // Once the working lock holds T2's bytes, the next stage listing is preceded by C0's blob being staged again.
    writeFileSync(join(bin, 'git'), `#!/bin/sh
case " $* " in
  *" ls-files --stage "*)
    if cmp -s '${join(fx.target, LOCK)}' '${t2Bytes}'; then
      '${real}' -C '${fx.target}' update-index --cacheinfo '100644,${c0Blob},${LOCK}'
    fi;;
esac
exec '${real}' "$@"
`, { mode: 0o755 });
    const standIn = { ...fx, env: { ...fx.env, PATH: `${bin}${delimiter}${process.env.PATH}` } };
    const result = await homeUpdate(standIn, T2.tag, exec);
    assert.equal(result.status, 4, reply(result));
    assert.match(result.text, /is not the lock this run verified/, reply(result));
    assert.notEqual(git('rev-parse', 'HEAD'), c0, 'HEAD did not move to the update commit');
    assert.equal(git('show', `HEAD:${LOCK}`), lockFor(T2).trim());
  });
});

// new behaviour
test('ANTI-REGRESSION: home update runs no index or ref hook', async (t) => {
  const exec = serve(t);
  const fx = updatable(t);
  const git = homeGit(fx);
  const hooks = join(fx.base, 'hooks');
  mkdirSync(hooks);
  const names = ['post-index-change', 'reference-transaction'];
  const marker = (name) => join(fx.base, `${name}-ran`);
  for (const name of names) writeFileSync(join(hooks, name), `#!/bin/sh\n: > '${marker(name).replaceAll('\\', '/')}'\n`, { mode: 0o755 });
  git('config', 'core.hooksPath', hooks);

  const result = await homeUpdate(fx, T2.tag, exec);
  const ran = names.filter((name) => existsSync(marker(name)));
  assert.equal(result.status, 0, reply(result));
  assert.deepEqual(ran, [], 'a hook ran during the update');
  // Git's own index and ref writes in this Home run both hooks, so their silence above is the update's.
  git('update-ref', 'refs/heads/hook-control', 'HEAD');
  git('update-index', '--add', '--cacheinfo', `100644,${git('rev-parse', `HEAD:${LOCK}`)},hook-control.json`);
  assert.deepEqual(names.filter((name) => existsSync(marker(name))), names, 'the hooks do not run in this Home');
});

// new behaviour
test('ANTI-REGRESSION: home update comparing a stat-dirty working lock runs no fsmonitor or index hook', async (t) => {
  const exec = serve(t);
  const fx = updatable(t);
  const git = homeGit(fx);
  const marker = indexAndFsmonitorProbe(fx);
  // The working lock keeps its bytes but no longer matches the index's recorded stat data.
  const later = new Date(Date.now() + 60_000);
  utimesSync(join(fx.target, LOCK), later, later);
  const names = ['post-index-change', 'fsmonitor'];

  const result = await homeUpdate(fx, T2.tag, exec);
  const ran = names.filter((name) => existsSync(marker(name)));
  assert.equal(result.status, 0, reply(result));
  assert.deepEqual(ran, [], 'a hook ran while the working lock was compared');
  // Git's own index write and status in this Home run both, so their silence above is the update's.
  git('update-index', '--add', '--cacheinfo', `100644,${git('rev-parse', `HEAD:${LOCK}`)},hook-control.json`);
  git('status', '--porcelain');
  assert.deepEqual(names.filter((name) => existsSync(marker(name))), names, 'the hooks do not run in this Home');
});

// new behaviour
test('ANTI-REGRESSION: home update treats a denied rename as taken only where the target folder exists', async (t) => {
  // Linux never denies a rename over an existing folder, so the denial is forced on the staged rename on every platform.
  const denyStagedRename = (st) => {
    const original = fs.renameSync;
    fs.renameSync = (from, to) => {
      if (basename(String(from)).startsWith('.staging-')) throw Object.assign(new Error(`EACCES: permission denied, rename '${from}' -> '${to}'`), { code: 'EACCES' });
      return original(from, to);
    };
    syncBuiltinESMExports();
    st.after(() => { fs.renameSync = original; syncBuiltinESMExports(); });
  };

  await t.test('a denied rename over an existing folder reuses and verifies it', async (st) => {
    const exec = serve(st);
    const fx = updatable(st);
    writeCache(dirname(fx.folder), T2);
    denyStagedRename(st);
    const result = await homeUpdate(fx, T2.tag, exec);
    assert.equal(result.status, 0, reply(result));
    assert.equal(readFileSync(join(fx.target, LOCK), 'utf8'), lockFor(T2));
  });

  await t.test('a denied rename with no folder there refuses with the denial, lock unchanged', async (st) => {
    const exec = serve(st);
    const fx = updatable(st);
    const before = lockState(fx);
    denyStagedRename(st);
    const result = await homeUpdate(fx, T2.tag, exec);
    assert.equal(result.status, 1, reply(result));
    assert.ok(result.lines.some((line) => line.includes('EACCES')), reply(result));
    assert.ok(!result.text.includes('already taken'), reply(result));
    assert.deepEqual(lockState(fx), before);
  });
});

// new behaviour
test('ANTI-REGRESSION: home update reports a cache folder that vanishes during the update as changed, lock unchanged', async (t) => {
  const failStagedRename = (st, code) => {
    const original = fs.renameSync;
    fs.renameSync = (from, to) => {
      if (basename(String(from)).startsWith('.staging-')) throw Object.assign(new Error(`${code}: rename '${from}' -> '${to}'`), { code });
      return original(from, to);
    };
    syncBuiltinESMExports();
    st.after(() => { fs.renameSync = original; syncBuiltinESMExports(); });
  };
  const expectChanged = (result, fx, before) => {
    assert.equal(result.status, 1, reply(result));
    assert.ok(result.lines.some((line) => line.includes('changed during the update; run again') && line.includes(T2.folderName)), reply(result));
    assert.ok(!result.text.includes('already taken'), reply(result));
    assert.deepEqual(lockState(fx), before);
  };

  await t.test('a taken rename whose folder is gone', async (st) => {
    const exec = serve(st);
    const fx = updatable(st);
    const before = lockState(fx);
    failStagedRename(st, 'EEXIST');
    expectChanged(await homeUpdate(fx, T2.tag, exec), fx, before);
  });

  await t.test('a denied rename whose folder vanishes after the existence check', async (st) => {
    const exec = serve(st);
    const fx = updatable(st);
    const before = lockState(fx);
    const target = join(dirname(fx.folder), T2.folderName);
    failStagedRename(st, 'EACCES');
    // The first look at the target folder, the existence check, finds a folder; every later look finds it gone.
    const original = fs.lstatSync;
    let looked = false;
    fs.lstatSync = /** @type {typeof fs.lstatSync} */ (/** @type {unknown} */ ((path, ...rest) => {
      if (!looked && String(path) === target) {
        looked = true;
        return original(dirname(target));
      }
      return original(path, ...rest);
    }));
    syncBuiltinESMExports();
    st.after(() => { fs.lstatSync = original; syncBuiltinESMExports(); });
    expectChanged(await homeUpdate(fx, T2.tag, exec), fx, before);
  });
});

// new behaviour
test("ANTI-REGRESSION: home update rolls back through update <older tag>, reusing and verifying T1's folder", async (t) => {
  const exec = serve(t);
  const fx = updatable(t);
  const git = homeGit(fx);
  const oldCache = snapshot(fx.folder);
  const forward = await homeUpdate(fx, T2.tag, exec);
  assert.equal(forward.status, 0, reply(forward));
  const activated = git('rev-parse', 'HEAD');

  const back = await homeUpdate(fx, TAG, exec);
  assert.equal(back.status, 0, reply(back));
  assert.deepEqual(linesWith(back, 'adopt:'), [
    'adopt: unavailable ("release v1.4.0 was published before the installed release v1.6.0"); read the notes of each release in between',
    'adopt: v1.4.0: none (release predates the list)',
  ], reply(back));
  assert.equal(git('rev-parse', 'HEAD^'), activated, 'the rollback is not one commit on the branch');
  assert.equal(git('diff', '--name-only', 'HEAD^', 'HEAD'), LOCK);
  assert.equal(git('show', `HEAD:${LOCK}`), lockFor(T1).trim());
  assert.equal(readFileSync(join(fx.target, LOCK), 'utf8'), lockFor(T1));
  assert.deepEqual(snapshot(fx.folder), oldCache, 'the T1 cache folder was rebuilt or changed');
  assert.ok(existsSync(join(dirname(fx.folder), T2.folderName)), 'the T2 cache folder was removed');
  const check = await fx.check(exec);
  assert.equal(check.status, 0, reply(check));
  assert.ok(check.lines.some((line) => line.startsWith('cache: healthy; ') && line.includes(FOLDER_NAME)), reply(check));
});

// ── home update hold ─────────────────────────────────────────────────────────
const HOME_LIST = '.agents/home-projects.json';
// Why a case reading a locked delivery lane skips: only Linux and Windows keep one.
const UNLOCKED_LANE = process.platform === 'linux' || process.platform === 'win32' ? undefined : `only Linux and Windows keep a locked delivery lane, not ${process.platform}`;

// A Home locked to `locked` whose list committed at HEAD enrols one coordinated project, a real clone whose origin is
// the delivery lane's repository. Herdr lists that project's space with `job` in it: 'live', 'finished' (listed only with
// --all) or none. `list` replaces the committed list's bytes. The delivery lane root sits inside the account home, as
// Windows requires of a lane folder. Returns the Home, the delivery world, the project clone, that lane root and the
// runners the update takes.
/** @param {import('node:test').TestContext} t @param {{ locked: ReturnType<typeof release>, job?: 'live' | 'finished', list?: string }} options */
function coordinatedHome(t, { locked, job, list }) {
  const fx = updatable(t, { locked });
  const git = homeGit(fx);
  const project = join(fx.base, 'one');
  for (const args of [['init', '--quiet', project], ['-C', project, 'remote', 'add', 'origin', DELIVERY_ORIGIN]]) {
    const step = spawnSync('git', args, { encoding: 'utf8', env: gitEnvironment() });
    assert.equal(step.status, 0, step.stderr);
  }
  const entry = { name: 'one', path: project, repository: DELIVERY_REPO, board: { tracker: 'github', owner: 'example', project: 1 }, coordinated: true };
  writeFileSync(join(fx.target, HOME_LIST), list ?? `${JSON.stringify({ projects: [entry] }, null, 2)}\n`);
  git('add', '--', HOME_LIST);
  git('-c', 'commit.gpgSign=false', '-c', noHooks(fx), 'commit', '--quiet', '-m', 'enrol one project');
  const world = deliveryWorld(t);
  /** @param {string[]} args */
  const herdrApp = async (args) => (args.length === 1 && args[0] === 'ls'
    ? { code: 0, stdout: JSON.stringify({ spaces: [{ id: 'spone', name: 'one', folder: project, machine: null, active: false, tabs: [] }] }), stderr: '' }
    : { code: 1, stdout: '', stderr: `unexpected herdr-app ${args.join(' ')}` });
  /** @param {string[]} args */
  const hc = async (args) => {
    if (args[0] !== 'ls' || !args.includes('fabraik.space=spone')) return { code: 1, stdout: '', stderr: `unexpected hc ${args.join(' ')}` };
    const listed = job === 'live' || (job === 'finished' && args.includes('--all'));
    return { code: 0, stdout: JSON.stringify({ hidden_finished: 0, terminals: listed ? [{ address: 't5', state: job, cwd: project }] : [] }), stderr: '' };
  };
  /** @param {string[]} args */
  const gh = (args) => {
    assert.deepEqual(args, ['repo', 'view', '--json', 'id,nameWithOwner,defaultBranchRef', '--', DELIVERY_ORIGIN]);
    return JSON.stringify({ id: DELIVERY_ID, nameWithOwner: DELIVERY_REPO, defaultBranchRef: { name: 'main' } });
  };
  const accountHome = join(world.scratch, 'account');
  const lockRoot = join(accountHome, 'lanes');
  mkdirSync(lockRoot, { mode: 0o700 });
  const deliveryState = { platform: process.platform, accountHome, lockRoot, watchStateDir: world.watchStateDir };
  return { fx, world, project, lockRoot, runners: { herdrApp, hc, gh, deliveryState } };
}

// new behaviour
test('ANTI-REGRESSION: home update holds an incompatible activation while a job or delivery remains', async (t) => {
  const exec = serve(t);
  // Runs `update <target>` on the coordinated Home and checks it ended with `status` and left the lock as it was; a hold
  // (exit 7) has staged the target's cache folder.
  /** @param {ReturnType<typeof coordinatedHome>} home @param {ReturnType<typeof release>} target @param {number} status */
  const refused = async ({ fx, runners }, target, status) => {
    const before = lockState(fx);
    const result = await homeUpdate(fx, target.tag, exec, undefined, runners);
    assert.equal(result.status, status, reply(result));
    assert.deepEqual(lockState(fx), before, 'the ref, the staged entry or the working lock changed');
    if (status === 7) assert.ok(existsSync(join(dirname(fx.folder), target.folderName)), `the held target's cache was not staged: ${reply(result)}`);
    return result;
  };

  await t.test('the delivery-lane contract changed alone holds while a live job remains', async (st) => {
    const home = coordinatedHome(st, { locked: HOLD_BASE, job: 'live' });
    const held = await refused(home, LANE_ONLY, 7);
    assert.deepEqual(linesWith(held, 'decision: '), ['decision: "Keep customer files."'], reply(held));
    assert.deepEqual(linesWith(held, 'adopt:'), [], reply(held));
    // The held update leaves its release active, so the same Home shows the already-at-target case.
    const current = await refused(home, HOLD_BASE, 3);
    assert.deepEqual(linesWith(current, 'decision:'), [], reply(current));
    assert.deepEqual(linesWith(current, 'adopt:'), [], reply(current));
  });

  await t.test('the home coordinator contract changed alone holds while a live job remains', async (st) => {
    await refused(coordinatedHome(st, { locked: HOLD_BASE, job: 'live' }), COORDINATOR_ONLY, 7);
  });

  await t.test('an incompatible rollback to an older release holds while a retained job remains', async (st) => {
    await refused(coordinatedHome(st, { locked: LANE_ONLY, job: 'finished' }), HOLD_BASE, 7);
  });

  await t.test('an enrolment committed at HEAD but deleted in the checkout still holds', async (st) => {
    const home = coordinatedHome(st, { locked: HOLD_BASE, job: 'live' });
    rmSync(join(home.fx.target, HOME_LIST));
    await refused(home, COORDINATOR_ONLY, 7);
  });

  // A private delivery record at `path`, in folders only the account can enter, as the delivery lane keeps them; the hold
  // reads its presence only.
  const placeRecord = (path) => {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    writeFileSync(path, '{}', { mode: 0o600 });
  };

  await t.test('a delivery readiness record with no job holds', async (st) => {
    const home = coordinatedHome(st, { locked: HOLD_BASE });
    placeRecord(join(home.lockRoot, DELIVERY_LOCK_LEAF, 'ready.json'));
    await refused(home, LANE_ONLY, 7);
  });

  await t.test('a merge-watch record with no job holds', async (st) => {
    const home = coordinatedHome(st, { locked: HOLD_BASE });
    placeRecord(home.world.watchFile);
    await refused(home, COORDINATOR_ONLY, 7);
  });

  await t.test('a retained receipt holds a delivery-lane change', async (st) => {
    const home = coordinatedHome(st, { locked: HOLD_BASE });
    placeRecord(home.world.durable);
    await refused(home, LANE_ONLY, 7);
  });

  await t.test('a retained receipt does not hold a coordinator-only change', async (st) => {
    const { fx, world, runners } = coordinatedHome(st, { locked: HOLD_BASE });
    placeRecord(world.durable);
    const result = await homeUpdate(fx, COORDINATOR_ONLY.tag, exec, undefined, runners);
    assert.equal(result.status, 0, reply(result));
    assert.equal(homeGit(fx)('show', `HEAD:${LOCK}`), lockFor(COORDINATOR_ONLY).trim());
  });

  await t.test('an empty coordinated list activates without reading Herdr', async (st) => {
    const { fx, runners } = coordinatedHome(st, { locked: HOLD_BASE, list: `${JSON.stringify({ projects: [] }, null, 2)}\n` });
    const unread = (args) => {
      throw new Error(`Herdr was read: ${args.join(' ')}`);
    };
    runners.herdrApp = unread;
    runners.hc = unread;
    const result = await homeUpdate(fx, LANE_ONLY.tag, exec, undefined, runners);
    assert.equal(result.status, 0, reply(result));
    assert.equal(homeGit(fx)('show', `HEAD:${LOCK}`), lockFor(LANE_ONLY).trim());
  });

  await t.test('an enrolled clone whose origin names another repository exits 4', async (st) => {
    const home = coordinatedHome(st, { locked: HOLD_BASE });
    const other = 'https://github.com/example/other.git';
    const step = spawnSync('git', ['-C', home.project, 'remote', 'set-url', 'origin', other], { encoding: 'utf8', env: gitEnvironment() });
    assert.equal(step.status, 0, step.stderr);
    home.runners.gh = (args) => {
      assert.deepEqual(args, ['repo', 'view', '--json', 'id,nameWithOwner,defaultBranchRef', '--', other]);
      return JSON.stringify({ id: 'R_example_other', nameWithOwner: 'example/other', defaultBranchRef: { name: 'main' } });
    };
    const result = await refused(home, LANE_ONLY, 4);
    assert.ok(result.text.includes(DELIVERY_REPO), reply(result));
  });

  await t.test('a held delivery lock exits 4', { skip: UNLOCKED_LANE }, async (st) => {
    const home = coordinatedHome(st, { locked: HOLD_BASE });
    const lane = join(home.lockRoot, DELIVERY_LOCK_LEAF);
    mkdirSync(lane, { mode: 0o700 });
    const lock = await lockLeadFile(join(lane, 'delivery.lock'), { waitMs: 0 });
    assert.ok(lock, 'the test holds the lane delivery lock');
    try {
      const result = await refused(home, LANE_ONLY, 4);
      assert.match(result.text, /finish the current delivery/i, reply(result));
    } finally {
      lock.release();
    }
  });

  await t.test('a held receipt write lock exits 4', { skip: UNLOCKED_LANE }, async (st) => {
    const home = coordinatedHome(st, { locked: HOLD_BASE });
    const lane = join(home.lockRoot, DELIVERY_LOCK_LEAF);
    mkdirSync(lane, { mode: 0o700 });
    const lock = await lockLeadFile(join(lane, 'receipt-write.lock'), { waitMs: 0 });
    assert.ok(lock, 'the test holds the lane receipt write lock');
    try {
      const result = await refused(home, LANE_ONLY, 4);
      assert.match(result.text, /receipt lock is held/i, reply(result));
    } finally {
      lock.release();
    }
  });

  await t.test('a change to neither contract activates while a live job remains', async (st) => {
    const { fx, runners } = coordinatedHome(st, { locked: HOLD_BASE, job: 'live' });
    const result = await homeUpdate(fx, NEITHER.tag, exec, undefined, runners);
    assert.equal(result.status, 0, reply(result));
    assert.equal(homeGit(fx)('show', `HEAD:${LOCK}`), lockFor(NEITHER).trim());
    assert.equal(readFileSync(join(fx.target, LOCK), 'utf8'), lockFor(NEITHER));
  });

  await t.test('an unreadable Herdr listing exits 4', async (st) => {
    const home = coordinatedHome(st, { locked: HOLD_BASE, job: 'live' });
    home.runners.herdrApp = async () => ({ code: 1, stdout: '', stderr: 'herdr-app is not running' });
    await refused(home, LANE_ONLY, 4);
  });

  await t.test('a corrupt committed project list exits 4', async (st) => {
    await refused(coordinatedHome(st, { locked: HOLD_BASE, job: 'live', list: '{ "projects": [\n' }), LANE_ONLY, 4);
  });
});

// new behaviour
test("ANTI-REGRESSION: home update prints the target's decisions before activation and each crossed release's adopt lines after it", async (t) => {
  const exec = serve(t);
  const fx = updatable(t);
  const git = homeGit(fx);
  const c0 = git('rev-parse', 'HEAD');
  const headAtDecision = [];
  const result = await homeUpdate(fx, T3.tag, exec, (line) => {
    if (line.startsWith('decision: ')) headAtDecision.push(git('rev-parse', 'HEAD'));
  });
  assert.equal(result.status, 0, reply(result));
  assert.deepEqual(linesWith(result, 'decision: '), ['decision: "Choose release three."'], reply(result));
  assert.deepEqual(headAtDecision, [c0], 'the decision printed after the activation commit');
  const adopted = ['adopt: v1.6.0: "Standards rule: release two."', 'adopt: v1.5.0: "Retired check: \\"three\\"\\nlines."'];
  assert.deepEqual(result.lines.slice(-2), adopted, reply(result));
  assert.deepEqual(linesWith(result, 'adopt: '), adopted, reply(result));
});

// new behaviour
test('ANTI-REGRESSION: home update reads the adopt list only after the delivery lanes unlock, and a failed read keeps exit 0', { skip: UNLOCKED_LANE }, async (t) => {
  let lane;
  // Whether the test itself could take the lane's delivery lock, once for each time the catalog was read.
  const unlocked = [];
  const exec = serve(t, {
    onCatalog: async () => {
      const lock = await lockLeadFile(join(lane, 'delivery.lock'), { waitMs: 0 });
      unlocked.push(lock !== undefined);
      lock?.release();
      throw new Error('the catalog is down');
    },
  });
  const { fx, lockRoot, runners } = coordinatedHome(t, { locked: HOLD_BASE });
  lane = join(lockRoot, DELIVERY_LOCK_LEAF);
  const result = await homeUpdate(fx, LANE_ONLY.tag, exec, undefined, runners);
  assert.deepEqual(unlocked, [true], `the adopt list was not read once with the delivery lock free: ${reply(result)}`);
  assert.equal(result.status, 0, reply(result));
  assert.equal(homeGit(fx)('show', `HEAD:${LOCK}`), lockFor(LANE_ONLY).trim());
  assert.deepEqual(linesWith(result, 'adopt:'), [
    'adopt: unavailable ("the release catalog of merzalimited/fabraik could not be read"); read the notes of each release in between',
    'adopt: v2.1.0: none (release predates the list)',
  ], reply(result));
});

// docs preview: the product is a Git repository inside the Home, and the preview folder sits beside the release cache.
const previewParentOf = (fx) => join(dirname(dirname(fx.folder)), 'docs-preview');
function productIn(fx) {
  const product = join(fx.target, 'projects', 'widgets');
  mkdirSync(product, { recursive: true });
  const init = spawnSync('git', ['init', '--quiet', product], { encoding: 'utf8', env: gitEnvironment() });
  assert.equal(init.status, 0, init.stderr);
  return product;
}

// The environment and home folder that put the cache base under `root`, and that base.
function cachePlace(root) {
  const user = join(root, 'user');
  const base = process.platform === 'darwin' ? join(user, 'Library', 'Caches') : join(root, 'cache');
  return { user, base, env: { XDG_CACHE_HOME: base, LOCALAPPDATA: base } };
}

// A healthy cache of `cached` under a cache base inside `product`, a Home's project: the folder it sits in is long
// enough to have a Windows short name.
function cacheInsideProduct(product, cached) {
  const place = cachePlace(join(product, 'inside-the-product'));
  writeCache(join(place.base, 'fabraik', 'releases'), cached);
  return place;
}

const served = (t, cached = V3) => serve(t, { metadata: cached.metadata, asset: cached.payload });
const fixtureRun = (calls = []) => async (...args) => {
  calls.push(args);
  return { status: 0, signal: null };
};

test('ANTI-REGRESSION: docs preview refuses with its named cause before creating a workspace', async (t) => {
  assert.equal(typeof docs.runDocsPreview, 'function', 'fabraik-docs.mjs exports runDocsPreview');
  const linkOrSkip = (st, outside, link) => {
    try {
      symlinkSync(outside, link, process.platform === 'win32' ? 'junction' : 'dir');
    } catch (error) {
      if (process.platform !== 'win32' || /** @type {NodeJS.ErrnoException} */ (error).code !== 'EPERM') throw error;
      st.skip('Windows denied link creation');
      return false;
    }
    return true;
  };
  // Each case makes its fixture and returns the preview's inputs, the folder a workspace would sit in, and what it
  // must refuse with.
  const cases = [
    {
      what: 'no Home above the product',
      cause: /Home/,
      make(st) {
        const root = mkdtempSync(join(tmpdir(), 'fabraik-no-home-'));
        st.after(() => rmSync(root, { recursive: true, force: true }));
        const target = join(root, 'product');
        const init = spawnSync('git', ['init', '--quiet', target], { encoding: 'utf8', env: gitEnvironment() });
        assert.equal(init.status, 0, init.stderr);
        const place = cachePlace(root);
        return { exec: served(st), target, ...place, parent: join(place.base, 'fabraik', 'docs-preview') };
      },
    },
    {
      what: 'a target that is not a worktree root',
      cause: /worktree root/,
      make(st) {
        const fx = home(st, { locked: V3 });
        const target = join(productIn(fx), 'docs');
        mkdirSync(target);
        return { exec: served(st), target, env: fx.env, user: fx.user, parent: previewParentOf(fx) };
      },
    },
    {
      what: 'a working lock that differs from the lock committed at HEAD',
      cause: /lock differs from the lock committed at HEAD/,
      make(st) {
        const fx = home(st, { locked: V3, committed: lockFor(T2) });
        return { exec: served(st), target: productIn(fx), env: fx.env, user: fx.user, parent: previewParentOf(fx) };
      },
    },
    {
      what: 'a cached file that was edited',
      cause: /docs\/home-fixture\.md/,
      // The advice fabraik check itself gives for a cache that does not verify.
      advice: `remove the folder after making it writable, then run fabraik init --home ${V3.tag}`,
      make(st) {
        const fx = home(st, { locked: V3 });
        fx.edit(() => writeFileSync(join(fx.folder, 'docs/home-fixture.md'), '# edited\n'));
        return { exec: served(st), target: productIn(fx), env: fx.env, user: fx.user, parent: previewParentOf(fx) };
      },
    },
    {
      what: 'a version 2 release',
      cause: /fabraikProductDocs[^]*update/i,
      make(st) {
        const fx = home(st, { locked: V2 });
        return { exec: served(st, V2), target: productIn(fx), env: fx.env, user: fx.user, parent: previewParentOf(fx) };
      },
    },
    {
      what: 'a releases folder that is a link to a relocated copy',
      cause: /is a symlink, not a folder/,
      make(st) {
        const fx = home(st, { locked: V3 });
        const releases = dirname(fx.folder);
        const outside = join(fx.base, 'outside-releases');
        renameSync(releases, outside);
        if (!linkOrSkip(st, outside, releases)) return undefined;
        return { exec: served(st), target: productIn(fx), env: fx.env, user: fx.user, parent: previewParentOf(fx) };
      },
    },
    {
      what: 'a docs-preview folder that is a link',
      cause: /docs-preview[^]*is a symlink, not a folder/,
      make(st) {
        const fx = home(st, { locked: V3 });
        const outside = join(fx.base, 'outside-previews');
        mkdirSync(outside);
        if (!linkOrSkip(st, outside, previewParentOf(fx))) return undefined;
        return { exec: served(st), target: productIn(fx), env: fx.env, user: fx.user, parent: outside };
      },
    },
    {
      what: 'a cache base inside the product, with no docs-preview folder yet',
      cause: /inside the product/i,
      absent: true,
      make(st) {
        const fx = home(st, { locked: V3, cache: false });
        const target = productIn(fx);
        const place = cacheInsideProduct(target, V3);
        return { exec: served(st), target, ...place, parent: join(place.base, 'fabraik', 'docs-preview') };
      },
    },
    {
      what: 'an absent cache',
      cause: new RegExp(`absent[^]*run fabraik init --home ${V3.tag.replaceAll('.', '\\.')} to rebuild it`),
      // The advice fabraik check itself gives for an absent cache, which has nothing to remove.
      advice: `run fabraik init --home ${V3.tag} to rebuild it`,
      notAdvice: 'remove the folder after making it writable',
      make(st) {
        const fx = home(st, { locked: V3, cache: false });
        return { exec: served(st), target: productIn(fx), env: fx.env, user: fx.user, parent: previewParentOf(fx) };
      },
    },
    // new behaviour
    {
      what: 'a target that does not exist',
      cause: /target "[^"]*absent" cannot be read/,
      make(st) {
        const fx = home(st, { locked: V3 });
        return { exec: served(st), target: join(fx.base, 'absent'), env: fx.env, user: fx.user, parent: previewParentOf(fx) };
      },
    },
    // new behaviour
    {
      what: 'a working lock that is not a valid lock',
      cause: /the Home lock cannot be read[^]*lock is not UTF-8 JSON/,
      make(st) {
        const fx = home(st, { locked: V3, lock: 'not a lock\n' });
        return { exec: served(st), target: productIn(fx), env: fx.env, user: fx.user, parent: previewParentOf(fx) };
      },
    },
    // new behaviour
    {
      what: 'a committed lock whose blob Git cannot read',
      cause: /the Home lock committed at HEAD could not be read[^]*make the Home repository readable to Git/,
      exit: 4,
      make(st) {
        const fx = home(st, { locked: V3 });
        const oid = homeGit(fx)('rev-parse', `HEAD:${LOCK}`);
        const object = join(fx.target, '.git', 'objects', oid.slice(0, 2), oid.slice(2));
        chmodSync(object, 0o644);
        rmSync(object);
        return { exec: served(st), target: productIn(fx), env: fx.env, user: fx.user, parent: previewParentOf(fx) };
      },
    },
    // new behaviour
    {
      what: 'a lock that was never committed',
      cause: new RegExp(`lock is not committed at HEAD; run fabraik init --home ${V3.tag.replaceAll('.', '\\.')} to commit it`),
      make(st) {
        const fx = home(st, { locked: V3, committed: null });
        return { exec: served(st), target: productIn(fx), env: fx.env, user: fx.user, parent: previewParentOf(fx) };
      },
    },
    // new behaviour
    {
      what: 'a lock committed as a symbolic link',
      cause: /the lock committed at HEAD is not a regular file/,
      make(st) {
        // The link is recorded in the index alone, so no platform has to allow creating one.
        const fx = home(st, { locked: V3, committed: null });
        const git = homeGit(fx);
        const linkTarget = join(fx.base, 'link-target');
        writeFileSync(linkTarget, 'elsewhere');
        const oid = git('hash-object', '-w', linkTarget);
        git('update-index', '--add', '--cacheinfo', `120000,${oid},${LOCK}`);
        git('-c', 'user.name=Home', '-c', 'user.email=home@example.invalid', '-c', 'commit.gpgSign=false', '-c', noHooks(fx), 'commit', '--quiet', '-m', 'lock link');
        return { exec: served(st), target: productIn(fx), env: fx.env, user: fx.user, parent: previewParentOf(fx) };
      },
    },
    // new behaviour
    {
      what: 'no usable cache location',
      cause: /; put the cache location right and run again/,
      make(st) {
        const fx = home(st, { locked: V3 });
        const user = process.platform === 'darwin' ? 'relative-home' : fx.user;
        return { exec: served(st), target: productIn(fx), env: { XDG_CACHE_HOME: 'relative-cache', LOCALAPPDATA: '' }, user, parent: previewParentOf(fx) };
      },
    },
    // new behaviour
    {
      what: 'a release gh cannot verify',
      cause: /the Home's release could not be verified[^]*sign in to gh and restore read access/,
      make(st) {
        const fx = home(st, { locked: V3 });
        served(st);
        const exec = () => {
          throw new Error('gh: authentication required');
        };
        return { exec, target: productIn(fx), env: fx.env, user: fx.user, parent: previewParentOf(fx) };
      },
    },
    // new behaviour
    {
      what: 'a lock whose digest does not match the verified release',
      cause: /lock digest differs from the canonical release[^]*; restore \.agents\/fabraik-lock\.json from Git history/,
      make(st) {
        const fx = home(st, { locked: V3, lock: lockText({ digest: `"${OTHER_DIGEST}"` }) });
        return { exec: served(st), target: productIn(fx), env: fx.env, user: fx.user, parent: previewParentOf(fx) };
      },
    },
    // new behaviour
    {
      what: 'a release whose builder declares no numeric fabraikProductDocs',
      cause: /must declare numeric fabraikProductDocs[^]*; update the Home with fabraik update/,
      make(st) {
        const undeclared = docsRelease('"3"');
        const fx = home(st, { locked: undeclared });
        return { exec: served(st, undeclared), target: productIn(fx), env: fx.env, user: fx.user, parent: previewParentOf(fx) };
      },
    },
    // new behaviour
    {
      what: 'an existing docs-preview folder whose real path cannot be read',
      cause: /docs-preview" cannot be read \(EACCES\); restore read access to it/,
      make(st) {
        const fx = home(st, { locked: V3 });
        const parent = previewParentOf(fx);
        mkdirSync(parent);
        // Every path but the docs-preview folder passes through, on both the plain and the native realpath.
        const denied = (real) => (path, ...rest) => {
          if (String(path) === parent) throw Object.assign(new Error(`EACCES: permission denied, realpath '${parent}'`), { code: 'EACCES' });
          return real(path, ...rest);
        };
        const original = fs.realpathSync;
        fs.realpathSync = /** @type {typeof fs.realpathSync} */ (Object.assign(denied(original), { native: denied(original.native) }));
        syncBuiltinESMExports();
        st.after(() => { fs.realpathSync = original; syncBuiltinESMExports(); });
        return { exec: served(st), target: productIn(fx), env: fx.env, user: fx.user, parent };
      },
    },
  ];
  for (const { what, cause, advice, notAdvice, make, absent = false, exit = 1 } of cases) {
    await t.test(what, async (st) => {
      const made = make(st);
      if (made === undefined) return;
      const { exec, target, env, user, parent } = made;
      const calls = [];
      const lines = [];
      const status = await docs.runDocsPreview({ target, exec, env, platform: process.platform, home: user, log: (line) => lines.push(line), run: fixtureRun(calls) });
      const text = `exit ${status}\n${lines.join('\n')}`;
      assert.equal(status, exit, text);
      assert.match(lines.join('\n'), cause, text);
      if (advice !== undefined) assert.ok(text.includes(advice), text);
      if (notAdvice !== undefined) assert.ok(!text.includes(notAdvice), text);
      assert.deepEqual(calls, [], 'the builder was never started');
      assert.deepEqual(existsSync(parent) ? readdirSync(parent) : [], [], 'no workspace exists');
      if (absent) assert.equal(existsSync(parent), false, 'the docs-preview folder was not created');
    });
  }
});

// new behaviour
test('docs preview exits 4 and creates nothing when Git cannot be run', (t) => {
  const fx = home(t, { locked: V3 });
  const target = productIn(fx);
  const noGit = join(fx.base, 'no-git');
  mkdirSync(noGit);
  // The process's Git variables are read once per process, so a child with no Git on its PATH runs the preview.
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toUpperCase() !== 'PATH')), ...fx.env, PATH: noGit };
  if (spawnSync('git', ['--version'], { env }).status === 0) {
    t.skip('this platform finds Git without PATH');
    return;
  }
  const script = `
    const { runDocsPreview } = await import(${JSON.stringify(new URL('./fabraik-docs.mjs', import.meta.url).href)});
    const calls = [];
    const lines = [];
    const status = await runDocsPreview({ target: ${JSON.stringify(target)}, exec: (args) => { calls.push(args); return ''; }, env: ${JSON.stringify(fx.env)}, platform: process.platform, home: ${JSON.stringify(fx.user)}, log: (line) => lines.push(line), run: async (...args) => { calls.push(args); return { status: 0, signal: null }; } });
    console.log(JSON.stringify({ status, lines, calls }));
  `;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', env });
  assert.equal(child.status, 0, child.stderr);
  const { status, lines, calls } = JSON.parse(child.stdout);
  const text = `exit ${status}\n${lines.join('\n')}`;
  assert.equal(status, 4, text);
  assert.match(text, /Git could not be run[^]*install Git, then run again/, text);
  assert.deepEqual(calls, [], 'neither gh nor the builder was called');
  assert.equal(existsSync(previewParentOf(fx)), false, 'the docs-preview folder was not created');
});

test('docs preview gives each invocation its own workspace and removes only its own', async (t) => {
  assert.equal(typeof docs.runDocsPreview, 'function', 'fabraik-docs.mjs exports runDocsPreview');
  const exec = served(t);
  const fx = home(t, { locked: V3 });
  const target = productIn(fx);
  const parent = previewParentOf(fx);
  mkdirSync(join(parent, 'planted'), { recursive: true });
  writeFileSync(join(parent, 'planted', 'keep.txt'), 'a sibling folder of the workspaces\n');
  const preview = (run) => docs.runDocsPreview({ target, exec, env: fx.env, platform: process.platform, home: fx.user, log: () => {}, run });

  // Observations are recorded in the runs and asserted after them, because a throw inside a run reads as a failed build.
  const seen = [];
  let second;
  const outer = async (command, args, { cwd, env }) => {
    const entry = { command, args, cwd, root: env.FABRAIK_DOCS_PRODUCT_ROOT, firstIntactDuringSecond: /** @type {boolean | undefined} */ (undefined), secondAbsentAfter: /** @type {boolean | undefined} */ (undefined) };
    seen.push(entry);
    second = await preview(async (innerCommand, innerArgs, inner) => {
      seen.push({ command: innerCommand, args: innerArgs, cwd: inner.cwd, root: inner.env.FABRAIK_DOCS_PRODUCT_ROOT });
      entry.firstIntactDuringSecond = existsSync(join(cwd, 'open.mjs')) && existsSync(join(cwd, 'package.json'));
      return { status: 0, signal: null };
    });
    entry.secondAbsentAfter = !existsSync(dirname(seen[1].cwd));
    return { status: 0, signal: null };
  };
  assert.equal(await preview(outer), 0);
  assert.equal(second, 0);
  assert.equal(seen.length, 2);
  const [first, next] = seen;
  assert.notEqual(first.cwd, next.cwd, 'each invocation has its own workspace');
  // The build is handed the product's long physical path, which Git prints: macOS reaches its temporary folder through a
  // link, and Windows names it by an 8.3 short name.
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: target, encoding: 'utf8', env: gitEnvironment() });
  assert.equal(top.status, 0, top.stderr);
  const physical = normalize(top.stdout.trim());
  for (const { command, args, cwd, root } of seen) {
    assert.equal(command, 'npm');
    assert.deepEqual(args, ['run', 'docs:open']);
    assert.equal(dirname(dirname(cwd)), parent, 'the workspace sits in the docs-preview folder');
    assert.equal(root, physical);
  }
  assert.equal(first.firstIntactDuringSecond, true, 'the first workspace was intact while the second ran');
  assert.equal(first.secondAbsentAfter, true, 'the second workspace was removed as its own run ended');
  assert.equal(existsSync(dirname(first.cwd)), false, 'the first workspace was removed after its own run');
  assert.equal(readFileSync(join(parent, 'planted', 'keep.txt'), 'utf8'), 'a sibling folder of the workspaces\n');
  assert.deepEqual(readdirSync(parent), ['planted']);

  let failedCwd;
  const failed = await preview(async (command, args, { cwd }) => {
    failedCwd = cwd;
    return { status: 1, signal: null };
  });
  assert.equal(failed, 1, 'a build that ends with status 1 exits 1');
  assert.equal(existsSync(dirname(failedCwd)), false, 'its workspace is removed');
  assert.deepEqual(readdirSync(parent), ['planted']);
});

test('docs preview exits 0 when the author stops it with Ctrl-C, whatever status the stopped build returns', async (t) => {
  const fx = home(t, { locked: V3 });
  const lines = [];
  let workspace;
  // Windows and a POSIX shell report an npm that Ctrl-C stopped as status 1 with no signal.
  const status = await docs.runDocsPreview({ target: productIn(fx), exec: served(t), env: fx.env, platform: process.platform, home: fx.user, log: (line) => lines.push(line), run: async (command, args, { cwd }) => {
    workspace = dirname(cwd);
    process.emit('SIGINT');
    return { status: 1, signal: null };
  } });
  const text = `exit ${status}\n${lines.join('\n')}`;
  assert.equal(status, 0, text);
  assert.ok(!lines.some((line) => line.includes('the preview build failed')), text);
  assert.equal(existsSync(workspace), false, 'the workspace was removed');
});

// new behaviour
test('docs preview exits 0 when its build ends by Ctrl-C that only the build received', async (t) => {
  const fx = home(t, { locked: V3 });
  const lines = [];
  let workspace;
  // A task runner that interrupts npm directly ends it by SIGINT and leaves this process unsignalled.
  const status = await docs.runDocsPreview({ target: productIn(fx), exec: served(t), env: fx.env, platform: process.platform, home: fx.user, log: (line) => lines.push(line), run: async (command, args, { cwd }) => {
    workspace = dirname(cwd);
    return { status: null, signal: 'SIGINT' };
  } });
  const text = `exit ${status}\n${lines.join('\n')}`;
  assert.equal(status, 0, text);
  assert.ok(!lines.some((line) => line.includes('the preview build failed')), text);
  assert.equal(existsSync(workspace), false, 'the workspace was removed');
});

test('docs preview exits 4 and names its workspace when that workspace cannot be removed', {
  skip: process.platform === 'win32' && 'permission bits do not block removal on Windows',
}, async (t) => {
  // The Home's own cleanup makes its whole scratch folder, this workspace included, writable before removing it.
  const fx = home(t, { locked: V3 });
  const lines = [];
  let workspace;
  const status = await docs.runDocsPreview({ target: productIn(fx), exec: served(t), env: fx.env, platform: process.platform, home: fx.user, log: (line) => lines.push(line), run: async (command, args, { cwd }) => {
    workspace = dirname(cwd);
    const stuck = join(workspace, 'stuck');
    mkdirSync(stuck);
    writeFileSync(join(stuck, 'kept.txt'), 'a file in a read-only folder\n');
    chmodSync(stuck, 0o555);
    return { status: 0, signal: null };
  } });
  const text = `exit ${status}\n${lines.join('\n')}`;
  assert.equal(status, 4, text);
  assert.ok(lines.some((line) => line.includes(workspace)), text);
  assert.equal(existsSync(workspace), true, 'the workspace was kept');
});

// new behaviour: the containment check reads a Windows 8.3 short name on either side as the folder it names, so a
// preview folder inside the product is refused whichever side is spelt short.
const ONLY_WINDOWS = { skip: process.platform !== 'win32' && 'only Windows gives a folder an 8.3 short name' };
test('short name: docs preview refuses a preview folder inside the product whichever side names it by its Windows short name', ONLY_WINDOWS, async (t) => {
  const fx = home(t, { locked: V3, cache: false });
  const product = productIn(fx);
  const place = cacheInsideProduct(product, V3);
  const productAlias = shortAlias(t, product);
  if (productAlias === undefined) return;
  const exec = served(t);
  const sides = [
    { what: 'the cache base', target: product, base: shortNameOf(place.base) },
    { what: 'the target', target: productAlias, base: place.base },
  ];
  for (const { what, target, base } of sides) {
    const calls = [];
    const lines = [];
    const status = await docs.runDocsPreview({ target, exec, env: { XDG_CACHE_HOME: base, LOCALAPPDATA: base }, platform: process.platform, home: place.user, log: (line) => lines.push(line), run: fixtureRun(calls) });
    assert.equal(status, 1, `${what}: ${lines.join('\n')}`);
    assert.match(lines.join('\n'), /inside the product/i, what);
    assert.deepEqual(calls, [], what);
    assert.equal(existsSync(join(place.base, 'fabraik', 'docs-preview')), false, `${what}: the docs-preview folder was not created`);
  }
});
