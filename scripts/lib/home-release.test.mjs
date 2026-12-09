// home-release.test.mjs — a Home's lock and cache: runCheck on a Home re-verifies its lock against the attested release and its
// cache against that release. A Home is written here by hand from a synthetic release of three files, one executable:
// lock bytes, and a cache folder whose files and modes the test sets itself. The release is served in process by an
// `exec` double (the attestation calls) and a mocked `fetch` (the public release route). No expected value is computed
// by the production code under test.
// One in-process runHomeInit test publishes a competing lock mid-run, two unit tests call localReadEnv and unbornHead
// directly, and one runs Git's own existence check on scratch repositories of both ref formats.
// Run: node --test scripts/lib/home-release.test.mjs
//
// Price tag: a handful of scratch git repositories and small cache folders; no test reaches GitHub.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runCheck } from './fabraik-check.mjs';
import { MANIFEST_PATH, gitEnvironment } from './factory-sync.mjs';
import { runHomeInit } from './home-init.mjs';
import { localReadEnv, unbornHead } from './home-release.mjs';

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
function serve(t, { metadata = METADATA, asset = payload } = {}) {
  t.mock.method(globalThis, 'fetch', async (input) => {
    const url = String(input);
    if (url === `${RELEASES}/tags/${TAG}`) return new Response(metadata);
    if (url === `${RELEASES}/assets/${ASSET_ID}`) return new Response(asset);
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
    t.diagnostic('Skipped the linked cache parent because Windows denied link creation');
    return;
  }
  const result = await fx.check(exec);
  assert.equal(result.status, 1, reply(result));
  assert.ok(result.lines.includes(`cache: ${JSON.stringify(parent)} is a symlink, not a folder; replace it with a real folder, removing nothing through it, then run fabraik init --home ${TAG}`), reply(result));
  assert.ok(!result.text.includes('remove the folder'), reply(result));
  assert.deepEqual(readdirSync(outside), []);
});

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
    t.diagnostic('Skipped the linked cache folder because Windows denied link creation');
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
