// home-release.test.mjs — a Home's lock and cache: runCheck on a Home re-verifies its lock against the attested release and its
// cache against that release. A Home is written here by hand from a synthetic release of three files, one executable:
// lock bytes, and a cache folder whose files and modes the test sets itself. The release is served in process by an
// `exec` double (the attestation calls) and a mocked `fetch` (the public release route). No expected value is computed
// by the production code under test.
// One in-process runHomeInit test publishes a competing lock mid-run, and three unit tests call localReadEnv,
// requireNoFetch and unbornHead directly.
// Run: node --test scripts/lib/home-release.test.mjs
//
// Price tag: a handful of scratch git repositories and small cache folders; no test reaches GitHub.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runCheck } from './fabraik-check.mjs';
import { MANIFEST_PATH, gitEnvironment } from './factory-sync.mjs';
import { runHomeInit } from './home-init.mjs';
import { localReadEnv, requireNoFetch, unbornHead } from './home-release.mjs';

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
const FOLDERS = ['.githooks', 'docs', 'scripts/lib', 'scripts'];

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const entries = FILES.map(({ path, bytes, executable }) => ({ path, ...(executable ? { executable: true } : {}), sha256: hash(bytes) }));
const payload = JSON.stringify({
  format: 1, tag: TAG, renderer: 1, decisions: ['Keep customer files.'], requiredSettings: [],
  manifest: { canonical: CANONICAL, entries },
  files: FILES.map(({ path, bytes }) => ({ path, base64: Buffer.from(bytes).toString('base64') })),
});
const DIGEST = `sha256:${hash(payload)}`;
const RELEASES = `https://api.github.com/repos/${CANONICAL}/releases`;
const METADATA = JSON.stringify({
  id: ID, url: `${RELEASES}/${ID}`, tag_name: TAG, draft: false, prerelease: false, immutable: true, published_at: '2026-01-01T00:00:00Z',
  assets: [{ id: ASSET_ID, url: `${RELEASES}/assets/${ASSET_ID}`, name: 'fabraik-release.json', state: 'uploaded', size: Buffer.byteLength(payload), digest: DIGEST }],
});
const OTHER_DIGEST = `sha256:${'1'.repeat(64)}`;
const FOLDER_NAME = DIGEST.replace(':', '-');

// The lock bytes a Home locked to the release holds, written out by hand; `fields` replace or add raw JSON values.
function lockText(fields = {}) {
  const record = { version: '1', canonical: `"${CANONICAL}"`, tag: `"${TAG}"`, commit: `"${COMMIT}"`, id: String(ID), assetId: String(ASSET_ID), digest: `"${DIGEST}"`, ...fields };
  return `{\n${Object.entries(record).map(([key, value]) => `  "${key}": ${value}`).join(',\n')}\n}\n`;
}

// The release served the way GitHub serves it: attestation through `exec`, metadata and asset through fetch.
function serve(t) {
  t.mock.method(globalThis, 'fetch', async (input) => {
    const url = String(input);
    if (url === `${RELEASES}/tags/${TAG}`) return new Response(METADATA);
    if (url === `${RELEASES}/assets/${ASSET_ID}`) return new Response(payload);
    throw new Error(`unexpected fetch ${url}`);
  });
  return (args) => {
    if (args[0] === 'release' && args[1] === 'verify') {
      return JSON.stringify({ attestation: {}, verificationResult: { statement: { subject: [{ uri: `pkg:github/${CANONICAL}@${TAG}`, digest: { sha1: COMMIT } }] } } });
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

// A Home: a git work tree holding `lock` (unless null) with `committed` (by default the same bytes, unless null) committed
// at HEAD, and the cache the release's files make, read-only, unless `cache` is false. The cache sits where the platform
// keeps it, under the scratch folder.
// `refFormat`, where given, pins the ref store's format.
/** @param {import('node:test').TestContext} t @param {{ lock?: string | null, committed?: string | null, cache?: boolean, refFormat?: string }} [options] */
function home(t, { lock = lockText(), committed = lock, cache = true, refFormat } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'fabraik-home-check-'));
  t.after(() => {
    makeWritable(join(base, 'cache'));
    makeWritable(join(base, 'home'));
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
  const folder = join(cacheBase, 'fabraik', 'releases', FOLDER_NAME);
  if (cache) {
    for (const { path, bytes, executable } of FILES) {
      mkdirSync(dirname(join(folder, path)), { recursive: true });
      writeFileSync(join(folder, path), bytes);
      chmodSync(join(folder, path), executable ? 0o555 : 0o444);
    }
    if (posix) {
      for (const path of FOLDERS) chmodSync(join(folder, path), 0o555);
      chmodSync(folder, 0o555);
    }
  }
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
      for (const path of FOLDERS) chmodSync(join(folder, path), 0o555);
      chmodSync(folder, 0o555);
    }
  };
  return { base, target, user, env, folder, check, edit };
}

const reply = (result) => `exit ${result.status}\n${result.text}`;
const lineWith = (result, prefix) => result.lines.find((line) => line.startsWith(prefix));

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
      st.diagnostic('Skipped the linked lock because Windows denied symbolic link creation');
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
  for (const [key, value] of [['user.name', 'Home Owner'], ['user.email', 'owner@example.invalid']]) {
    const set = spawnSync('git', ['-C', fx.target, 'config', key, value], { encoding: 'utf8', env: gitEnvironment() });
    assert.equal(set.status, 0, set.stderr);
  }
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
    assert.match(lineWith(result, 'lock: '), /^lock: unavailable \(.*Git 2\.45 or later is needed to read a partial clone without fetching.*\); make the Home repository readable to Git, then check again$/, reply(result));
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
    t.diagnostic('Skipped the linked cache parent because Windows denied link creation');
    return;
  }
  const result = await fx.check(exec);
  assert.equal(result.status, 1, reply(result));
  assert.ok(result.lines.includes(`cache: ${JSON.stringify(parent)} is a symlink, not a folder; replace it with a real folder, removing nothing through it, then run fabraik init --home ${TAG}`), reply(result));
  assert.ok(!result.text.includes('remove the folder'), reply(result));
  assert.deepEqual(readdirSync(outside), []);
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

test('home check: an older Git is refused only where the Home can fetch', async (t) => {
  const exec = serve(t);
  const healthy = `lock: healthy; ${TAG} ${DIGEST}, attested commit ${COMMIT}`;
  const remote = ['remote.origin.url', 'https://example.invalid/home.git'];
  const cases = [
    { what: 'an ordinary Home passes', settings: [] },
    { what: 'a remote marked promisor=false passes', settings: [remote, ['remote.origin.promisor', 'false']] },
    { what: 'a remote with only a partial clone filter is refused', settings: [remote, ['remote.origin.partialclonefilter', 'blob:none']], refused: true },
    { what: 'a remote whose only fetching setting is extensions.partialclone is refused', settings: [remote, ['core.repositoryformatversion', '1'], ['extensions.partialclone', 'origin']], refused: true },
    { what: 'a remote whose only fetching setting is promisor=true is refused', settings: [remote, ['remote.origin.promisor', 'true']], refused: true },
    { what: 'a remote with an empty name marked promisor=true is refused', settings: [['remote..promisor', 'true']], refused: true },
    { what: 'a remote with an empty name and a partial clone filter is refused', settings: [['remote..partialclonefilter', 'blob:none']], refused: true },
    { what: 'a filter under a remote name beginning with a slash passes', settings: [['remote./x.partialclonefilter', 'blob:none']] },
    { what: 'a junk promisor value under a remote name beginning with a slash passes', settings: [['remote./x.promisor', 'garbage']] },
    { what: 'a remote named with true and a line separator, marked promisor=false, passes', settings: [['remote.origin true\u2028suffix.promisor', 'false']] },
  ];
  const fetchingKey = /^(extensions\.partialclone|remote\.[^]*\.(promisor|partialclonefilter))$/;
  for (const { what, settings, refused } of cases) {
    await t.test(what, async (st) => {
      if (process.platform === 'win32') {
        st.diagnostic('Not run: a shell script cannot stand in for git on Windows');
        return;
      }
      const fx = home(st);
      for (const [key, value] of settings) {
        const set = spawnSync('git', ['-C', fx.target, 'config', key, value], { encoding: 'utf8', env: gitEnvironment() });
        assert.equal(set.status, 0, set.stderr);
      }
      const fetching = spawnSync('git', ['-C', fx.target, 'config', '--get-regexp', '^(extensions\\.partialclone|remote\\..*\\.(promisor|partialclonefilter))$'], { encoding: 'utf8', env: gitEnvironment() });
      assert.equal(fetching.stdout, settings.filter(([key]) => fetchingKey.test(key)).map(([key, value]) => `${key} ${value}\n`).join(''));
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
      if (refused) {
        assert.equal(result.status, 4, reply(result));
        assert.match(lineWith(result, 'lock: '), /^lock: unavailable \(.*Git 2\.45 or later is needed to read a partial clone without fetching.*\); make the Home repository readable to Git, then check again$/, reply(result));
        assert.ok(!result.lines.some((line) => /healthy/.test(line)), reply(result));
      } else {
        assert.equal(result.status, 0, reply(result));
        assert.ok(result.lines.includes(healthy), reply(result));
      }
    });
  }
});

test('requireNoFetch under an older Git throws where the configuration cannot be read', (t) => {
  if (process.platform === 'win32') {
    t.diagnostic('Not run: a shell script cannot stand in for git on Windows');
    return;
  }
  const base = mkdtempSync(join(tmpdir(), 'fabraik-no-fetch-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const path = String(process.env.PATH);
  const older = { PATH: olderGitPath(base, path) };
  assert.notEqual(spawnSync('git', ['--no-lazy-fetch', 'version'], { env: older }).status, 0, 'the stand-in accepts --no-lazy-fetch as a current Git does');
  const missing = join(base, 'missing');
  assert.notEqual(spawnSync('git', ['-C', missing, 'config', '--get-regexp', '^extensions'], { env: older }).status, 0, 'git can read the missing folder');
  const unreadable = /the Git configuration could not be read to rule out a partial clone/;
  assert.throws(() => requireNoFetch(missing, older), unreadable);
  const none = { PATH: join(base, 'no-git') };
  assert.notEqual(spawnSync('git', ['--no-lazy-fetch', 'version'], { env: none }).error, undefined, 'a Git is found on the empty PATH');
  assert.throws(() => requireNoFetch(base, none), unreadable);
});

test('home check: a reftable Home whose current branch names a tree is reported unavailable as HEAD not resolving to a commit, exit 4', async (t) => {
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

test('unbornHead with a symbolic HEAD and an empty listing is unborn only where the check its ref format names finds no branch', () => {
  const folder = mkdtempSync(join(tmpdir(), 'fabraik-unborn-head-'));
  const answers = (format, path = '.git/refs/heads/main\n', symbolic = Buffer.from('refs/heads/main\n'), exists = 2, packed = join(folder, 'no-packed-refs'), listing = '') => (args) => {
    const done = (stdout, status = 0) => ({ status, stdout: Buffer.from(stdout), stderr: Buffer.alloc(0) });
    if (args[0] === 'symbolic-ref') return { status: 0, stdout: symbolic, stderr: Buffer.alloc(0) };
    if (args[0] === 'for-each-ref') return done(listing);
    if (args[0] === 'rev-parse' && args[1] === '--show-ref-format') return format;
    if (args[0] === 'show-ref' && args[1] === '--exists' && args[2] === 'refs/heads/main') return done('', exists);
    if (args[0] === 'rev-parse' && args[1] === '--git-path' && args[2] === 'packed-refs') return packed === 'fail' ? done('', 1) : done(`${packed}\n`);
    if (args[0] === 'rev-parse' && args[1] === '--git-path') return done(path);
    throw new Error(`unexpected git call: ${args.join(' ')}`);
  };
  const files = { status: 0, stdout: Buffer.from('files\n'), stderr: Buffer.alloc(0) };
  const echo = { status: 0, stdout: Buffer.from('--show-ref-format\n'), stderr: Buffer.alloc(0) };
  try {
    const root = join(folder, 'absent');
    assert.equal(unbornHead(root, answers(files)), true, 'the injected files answer is unborn');
    assert.equal(unbornHead(root, answers(echo)), true, 'the older Git echo with no branch file is unborn');
    const file = join(folder, 'main');
    writeFileSync(file, 'x\n');
    assert.equal(unbornHead(root, answers(files, `${file}\n`)), false, 'the branch file exists');
    assert.equal(unbornHead(root, answers(echo, `${file}\n`)), false, 'the older Git echo with a branch file');
    const reftable = { status: 0, stdout: Buffer.from('reftable\n'), stderr: Buffer.alloc(0) };
    assert.equal(unbornHead(root, answers(reftable, undefined, undefined, 2)), true, 'reftable with the branch absent from the ref store');
    assert.equal(unbornHead(root, answers(reftable, undefined, undefined, 0)), false, 'reftable with the branch present but unlisted');
    assert.equal(unbornHead(root, answers(reftable, undefined, undefined, 1)), false, 'reftable with a failed existence check');
    assert.equal(unbornHead(root, answers({ status: 0, stdout: Buffer.from('unknown\n'), stderr: Buffer.alloc(0) })), false, 'an unknown word');
    assert.equal(unbornHead(root, answers({ status: 1, stdout: Buffer.alloc(0), stderr: Buffer.alloc(0) })), false, 'a failed read with no output');
    assert.equal(unbornHead(root, answers(files, '.git/refs/heads/main\n', Buffer.concat([Buffer.from('refs/heads/'), Buffer.from([0xff, 0x0a])]))), false, 'a branch name that is not UTF-8');
    const commit = 'a'.repeat(40);
    const packed = join(folder, 'packed-refs');
    writeFileSync(packed, `# pack-refs with: peeled fully-peeled sorted\n${commit} refs/heads/other\n^${commit}\n`);
    assert.equal(unbornHead(root, answers(files, undefined, undefined, 2, packed)), true, 'a packed-refs file naming only another branch');
    writeFileSync(packed, `${commit} refs/heads/main\n`);
    assert.equal(unbornHead(root, answers(files, undefined, undefined, 2, packed)), false, 'a packed branch the listing omits');
    writeFileSync(packed, `${commit}\trefs/heads/main\n`);
    assert.equal(unbornHead(root, answers(files, undefined, undefined, 2, packed)), false, 'a packed record separated by a tab');
    writeFileSync(packed, Buffer.concat([Buffer.from(`${commit} refs/heads/main`), Buffer.from([0xff, 0x0a])]));
    assert.equal(unbornHead(root, answers(files, undefined, Buffer.from('refs/heads/main\uFFFD\n'), 2, packed)), true, 'a packed name whose invalid byte decodes like the branch');
    const commentPacked = join(folder, 'comment-packed-refs');
    writeFileSync(commentPacked, '# refs/heads/main\n');
    assert.equal(unbornHead(root, answers(files, undefined, undefined, 2, commentPacked)), true, 'a comment line naming the branch');
    const folderPath = join(folder, 'packed-folder');
    mkdirSync(folderPath);
    assert.equal(unbornHead(root, answers(files, undefined, undefined, 2, folderPath)), false, 'a packed-refs path Git cannot read as a file');
    assert.equal(unbornHead(root, answers(files, undefined, undefined, 2, 'fail')), false, 'a failed packed-refs path read');
    assert.equal(unbornHead(root, answers(files, undefined, undefined, 2, undefined, 'refs/heads/main/x\n')), false, 'a listing naming a ref below the branch');
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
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
