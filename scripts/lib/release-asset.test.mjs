import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gitEnvironment } from './factory-sync.mjs';
import { MAX_BYTES, listReleases, loadRelease, parseReleaseAsset, validAssetSize } from './fabraik-release.mjs';
import { buildReleaseAsset, groupedBySize } from './release-asset.mjs';

const COMMAND = fileURLToPath(new URL('../release-asset.mjs', import.meta.url));
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const environment = () => ({
  ...gitEnvironment(),
  GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z',
  GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
});

/** @param {string} root @param {string[]} args @param {string | Buffer} [input] */
function git(root, args, input) {
  const run = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', env: environment(), input });
  assert.equal(run.status, 0, `git ${args.join(' ')}: ${run.stderr}`);
  return run.stdout.trim();
}

/** A commit of exactly these entries, written straight to the object store with no checkout; a Buffer path carries bytes the command line cannot. @param {string} root @param {{ path: string | Buffer, mode: string, bytes: string | Buffer }[]} entries */
function commitEntries(root, entries) {
  git(root, ['read-tree', '--empty']);
  for (const { path, mode, bytes } of entries) {
    const object = git(root, ['hash-object', '-w', '--stdin'], bytes);
    if (typeof path === 'string') git(root, ['update-index', '--add', '--cacheinfo', `${mode},${object},${path}`]);
    else git(root, ['update-index', '-z', '--index-info'], Buffer.concat([Buffer.from(`${mode} ${object}\t`), path, Buffer.from([0])]));
  }
  return git(root, ['commit-tree', git(root, ['write-tree']), '-m', 'fixture']);
}

/** The canonical repository commits each shared file's source beside its installed copy. @param {{ path: string, mode: string, bytes: string | Buffer }[]} entries */
function withSources(entries) {
  const sources = entries
    .filter(({ path }) => path !== '.agents/factory-manifest.json' && !path.startsWith('docs/releases/'))
    .map((entry) => ({ ...entry, path: `src/${entry.path}` }));
  return [...entries, ...sources];
}

/** @param {string} cwd @param {string[]} args */
function releaseAsset(cwd, args) {
  return spawnSync(process.execPath, [COMMAND, ...args], { cwd, encoding: 'utf8', env: gitEnvironment() });
}

const REGION = 'Shared rules.\n';
const HOOK = 'console.log("fixture");\n';
const MANIFEST = { canonical: 'zaingulel/fabraik', entries: [
  { path: 'AGENTS.md', region: 'factory-shared', sha256: hash(REGION) },
  { path: '.githooks/fixture', executable: true, sha256: hash(HOOK) },
] };
const SHARED = `<!-- factory-shared:start -->\n${REGION}<!-- factory-shared:end -->\n`;
const ADOPT = 'Pack: fixture. Applies where tests run.';
const BODY = '\n# Fabraik v1.0.0\n\n## Changes\n\n- Fixture change.\n';
const NOTES = `---\n{\n  "fabraikRelease": {\n    "requiredSettings": [],\n    "decisions": [\n      "Keep customer files."\n    ],\n    "adoptable": [\n      "Pack: fixture. Applies where tests run."\n    ]\n  }\n}\n---\n${BODY}`;
/** Notes whose front matter, the lines between the two --- lines, is text. @param {string} text */
const fronted = (text) => `---\n${text}\n---\n${BODY}`;

let synthetic = '';
let minimal = '';

/** The synthetic release commit with these notes, committed as this mode. @param {string | Buffer} notes */
function withNotes(notes, notesMode = '100644', manifest = MANIFEST) {
  // As the repository commits it: AGENTS.md holds local text, its source only the shared region.
  return commitEntries(synthetic, withSources([
    { path: '.agents/factory-manifest.json', mode: '100644', bytes: `${JSON.stringify(manifest, null, 2)}\n` },
    { path: 'AGENTS.md', mode: '100644', bytes: `# Project\n\nLocal text.\n${SHARED}Local tail.\n` },
    { path: '.githooks/fixture', mode: '100755', bytes: HOOK },
    { path: 'docs/releases/v1.0.0.md', mode: notesMode, bytes: notes },
  ]).map((entry) => (entry.path === 'src/AGENTS.md' ? { ...entry, bytes: SHARED } : entry)));
}

before(() => {
  synthetic = mkdtempSync(join(tmpdir(), 'release-asset-'));
  git(synthetic, ['init', '--quiet']);
  minimal = withNotes(NOTES);
});

after(() => {
  if (synthetic) rmSync(synthetic, { recursive: true, force: true });
});

/** @param {typeof MANIFEST} manifest */
function expectedMinimalAsset(manifest) {
  return `${JSON.stringify({
    format: 2,
    tag: 'v1.0.0',
    renderer: 1,
    decisions: ['Keep customer files.'],
    requiredSettings: [],
    adoptable: [ADOPT],
    manifest,
    files: [
      { path: 'AGENTS.md', base64: Buffer.from(REGION).toString('base64') },
      { path: '.githooks/fixture', base64: Buffer.from(HOOK).toString('base64') },
    ],
  }, null, 2)}\n`;
}

test('release asset: the command builds a minimal release from a commit', () => {
  const out = join(synthetic, 'fabraik-release.json');
  const run = releaseAsset(synthetic, ['v1.0.0', '--revision', minimal, '--out', out]);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /; 1 decisions; 1 adoptable; required settings none$/m, run.stdout);
  assert.equal(readFileSync(out, 'utf8'), expectedMinimalAsset(MANIFEST));

  const refused = join(synthetic, 'refused.json');
  const unknown = releaseAsset(synthetic, ['v1.0.0', '--revision', minimal, '--out', refused, '--force']);
  assert.equal(unknown.status, 2, unknown.stderr);
  assert.equal(existsSync(refused), false);
});

test('release asset: the command refuses a usage error with 2 and a refused build with 1, writing nothing', async (t) => {
  const usage = /^usage: node scripts\/release-asset\.mjs /;
  await t.test('--out given twice', () => {
    const first = join(synthetic, 'first.json');
    const second = join(synthetic, 'second.json');
    const run = releaseAsset(synthetic, ['v1.0.0', '--revision', minimal, '--out', first, '--out', second]);
    assert.equal(run.status, 2, run.stderr);
    assert.match(run.stderr, usage);
    assert.equal(existsSync(first) || existsSync(second), false);
  });
  await t.test('--out missing', () => {
    const run = releaseAsset(synthetic, ['v1.0.0', '--revision', minimal]);
    assert.equal(run.status, 2, run.stderr);
    assert.match(run.stderr, usage);
  });
  await t.test('revision that is not a commit', () => {
    const out = join(synthetic, 'absent-commit.json');
    const run = releaseAsset(synthetic, ['v1.0.0', '--revision', '0'.repeat(40), '--out', out]);
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stderr, /^release asset: refused: revision 0{40} is not a commit in this repository; nothing was written$/m);
    assert.equal(existsSync(out), false);
  });
  await t.test('flag-shaped --out value', () => {
    const run = releaseAsset(synthetic, ['v1.0.0', '--revision', minimal, '--out', '--force']);
    assert.equal(run.status, 2, run.stderr);
    assert.match(run.stderr, usage);
    assert.equal(existsSync(join(synthetic, '--force')), false);
  });
  await t.test('inherited-property token', () => {
    const out = join(synthetic, 'inherited.json');
    const run = releaseAsset(synthetic, ['v1.0.0', '--revision', minimal, '--out', out, 'toString', 'x']);
    assert.equal(run.status, 2, run.stderr);
    assert.match(run.stderr, usage);
    assert.equal(existsSync(out), false);
  });
});

test('release asset: the command reports a write failure as one, not as a refused build', () => {
  const out = join(synthetic, 'missing', 'fabraik-release.json');
  const run = releaseAsset(synthetic, ['v1.0.0', '--revision', minimal, '--out', out]);
  assert.equal(run.status, 1, run.stderr);
  assert.match(run.stderr, /^release asset: could not write .*fabraik-release\.json: /m);
  assert.doesNotMatch(run.stderr, /nothing was written/);
});

test('release asset: a pinned public commit builds a public asset and an unsupported identity writes nothing', () => {
  const publicManifest = { ...MANIFEST, canonical: 'merzalimited/fabraik' };
  const revision = withNotes(NOTES, '100644', publicManifest);
  // Leave the index on a different manifest from the pinned commit.
  const unsupported = withNotes(NOTES, '100644', { ...MANIFEST, canonical: 'example/other' });
  const out = join(synthetic, 'public-release.json');
  const run = releaseAsset(synthetic, ['v1.0.0', '--revision', revision, '--out', out]);
  assert.equal(run.status, 0, run.stderr);
  const expected = Buffer.from(expectedMinimalAsset(publicManifest));
  assert.deepEqual(readFileSync(out), expected);
  assert.ok(run.stdout.includes('commit ' + revision + ' size ' + expected.length + ' sha256:' + hash(expected) + ';'), run.stdout);

  const refused = join(synthetic, 'unsupported-release.json');
  const refusal = releaseAsset(synthetic, ['v1.0.0', '--revision', unsupported, '--out', refused]);
  assert.equal(refusal.status, 1, refusal.stderr);
  assert.match(refusal.stderr, /^release asset: refused: .*?(canonical|repository|identity).*; nothing was written$/mi);
  assert.equal(existsSync(refused), false);
});

const PROOF_TAG = 'v2.4.0';
const PUBLIC = 'merzalimited/fabraik';
const LEGACY = 'zaingulel/fabraik';
const PUBLIC_RELEASES = 'https://api.github.com/repos/merzalimited/fabraik/releases';
const PUBLIC_TAG_URL = PUBLIC_RELEASES + '/tags/v2.4.0';
const PUBLIC_ASSET_URL = PUBLIC_RELEASES + '/assets/308';
const JSON_MEDIA = 'application/vnd.github+json';
const ASSET_MEDIA = 'application/octet-stream';
const TEST_SPACE = new Uint8Array(1024 * 1024).fill(32);

function proofFixture(canonical, contents, decision, id, assetId, releaseUrl, assetUrl) {
  const publishedAt = '2026-04-05T06:07:08Z';
  const data = Buffer.from(contents);
  const manifest = { canonical, entries: [{ path: 'fixture.txt', sha256: hash(data) }] };
  const bytes = new TextEncoder().encode(JSON.stringify({
    format: 1, tag: PROOF_TAG, renderer: 1, decisions: [decision], requiredSettings: [],
    manifest, files: [{ path: 'fixture.txt', base64: data.toString('base64') }],
  }));
  const digest = 'sha256:' + hash(bytes);
  const asset = { id: assetId, url: assetUrl, name: 'fabraik-release.json', state: 'uploaded', size: bytes.length, digest };
  return {
    bytes, asset,
    row: { id, url: releaseUrl, tag_name: PROOF_TAG, draft: false, prerelease: false, immutable: true, published_at: publishedAt, assets: [asset] },
    expected: {
      metadata: { tag: PROOF_TAG, id, assetId, digest }, publishedAt, commit: 'a'.repeat(40),
      manifest: { ...manifest, seatDefaults: new Map() },
      files: new Map([['fixture.txt', data]]), decisions: [decision], requiredSettings: [], adoptable: null,
    },
  };
}

/** @typedef {Response | ((signal: AbortSignal | null | undefined) => Promise<Response>)} PublicReply */
/** @typedef {{ url: string, reply: PublicReply, accept?: string, redirect?: RequestRedirect }} PublicRequest */

/** @param {string} url @param {PublicReply} reply @param {string} [accept] @param {RequestRedirect} [redirect] @returns {PublicRequest} */
function publicRequest(url, reply, accept = JSON_MEDIA, redirect = 'error') {
  return { url, reply, accept, redirect };
}

/** @param {import('node:test').TestContext} t @param {PublicRequest[]} responses @param {() => Promise<unknown>} observe */
async function observePublicRequests(t, responses, observe, expectedCount = responses.length) {
  /** @type {Request[]} */
  const requests = [];
  const fetch = t.mock.method(globalThis, 'fetch', async (input, init) => {
    const request = new Request(input, init);
    const next = responses[requests.push(request) - 1];
    assert.ok(next, 'unexpected public release request');
    assert.equal(request.url, next.url);
    const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
    return typeof next.reply === 'function' ? next.reply(signal) : next.reply;
  });

  try {
    const result = await observe();
    assert.equal(fetch.mock.callCount(), expectedCount, 'public release request count');
    assert.deepEqual(requests.map(({ url }) => url), responses.slice(0, expectedCount).map(({ url }) => url));
    for (const [index, request] of requests.entries()) {
      const { accept, redirect } = responses[index];
      assert.equal(request.method, 'GET');
      assert.equal(request.credentials, 'omit');
      assert.equal(request.headers.has('authorization'), false);
      assert.equal(request.headers.has('cookie'), false);
      if (redirect) assert.equal(request.redirect, redirect);
      else assert.notEqual(request.redirect, 'follow');
      if (accept) {
        assert.equal(request.headers.get('accept'), accept);
        assert.equal(request.headers.get('x-github-api-version'), '2026-03-10');
      }
    }
    return result;
  } finally {
    fetch.mock.restore();
  }
}

function redirectTo(location) {
  return new Response(null, { status: 302, headers: { location } });
}

/** @param {Uint8Array} prefix @param {Uint8Array} extra @param {number} repeats */
function observedBody(prefix, extra, repeats, headers = {}) {
  const observed = { cancelled: false, sentinelRead: false, ended: false };
  let read = 0;
  // Disallow prefetch so a sentinel pull means the reader asked for more bytes.
  const body = new ReadableStream({
    pull(controller) {
      const index = read++;
      if (index === 0) controller.enqueue(prefix);
      else if (index <= repeats) controller.enqueue(extra);
      else if (index === repeats + 1) {
        observed.sentinelRead = true;
        controller.enqueue(Uint8Array.of(32));
      } else {
        observed.ended = true;
        controller.close();
      }
    },
    cancel() { observed.cancelled = true; },
  }, { highWaterMark: 0 });
  return { reply: new Response(body, { headers }), observed };
}

/** @typedef {(signal: AbortSignal | null | undefined) => Promise<Response>} DeadlineReply */

/** @param {import('node:test').TestContext} t @param {(beforeExpiry: (reply: Response) => DeadlineReply, final: DeadlineReply) => Promise<unknown>} observe */
async function observeDeadline(t, observe) {
  const deadline = new AbortController();
  const expired = new DOMException('The fixture operation deadline expired', 'TimeoutError');
  const timeout = t.mock.method(AbortSignal, 'timeout', () => deadline.signal);
  /** @type {(AbortSignal | null | undefined)[]} */
  const signals = [];
  let aborted = false;
  try {
    await observe((reply) => async (signal) => {
      signals.push(signal);
      return reply;
    }, (signal) => {
      signals.push(signal);
      if (signal !== deadline.signal) return Promise.reject(new Error('final request did not receive the operation deadline'));
      return new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          aborted = true;
          reject(signal.reason);
        }, { once: true });
        queueMicrotask(() => deadline.abort(expired));
      });
    });
    assert.deepEqual(timeout.mock.calls.map(({ arguments: args }) => args), [[60_000]]);
    for (const signal of signals) assert.equal(signal, deadline.signal);
    assert.equal(aborted, true);
  } finally {
    timeout.mock.restore();
  }
}

test('ANTI-REGRESSION: release proofs are bound to the requested repository', async (t) => {
  const publicProof = proofFixture(PUBLIC, 'public proof bytes\n', 'Read the public decisions.', 207, 308,
    'https://api.github.com/repos/merzalimited/fabraik/releases/207',
    'https://api.github.com/repos/merzalimited/fabraik/releases/assets/308');
  const legacyProof = proofFixture(LEGACY, 'legacy proof bytes\n', 'Read the legacy decisions.', 19, 47,
    'https://api.github.com/repos/zaingulel/fabraik/releases/19',
    'https://api.github.com/repos/zaingulel/fabraik/releases/assets/47');
  const tag = (reply) => publicRequest(PUBLIC_TAG_URL, reply);
  const asset = (reply) => publicRequest(PUBLIC_ASSET_URL, reply, ASSET_MEDIA, 'manual');
  const cdn = 'https://release-assets.githubusercontent.com/file?signature=fixture-signature';
  const publicExec = t.mock.fn(verifyOnly(PROOF_TAG, PUBLIC, { attestedDigest: hash(publicProof.bytes) }));
  const load = (canonical = PUBLIC) => {
    const input = { tag: PROOF_TAG, exec: publicExec, canonical };
    return loadRelease(input);
  };

  assert.deepEqual(await observePublicRequests(t, [
    tag(Response.json(publicProof.row)), asset(new Response(publicProof.bytes)),
  ], load), publicProof.expected);
  for (const location of [cdn, 'https://objects.githubusercontent.com/file?signature=fixture-signature']) {
    assert.deepEqual(await observePublicRequests(t, [
      tag(Response.json(publicProof.row)), asset(redirectTo(location)), { url: location, reply: new Response(publicProof.bytes) },
    ], load), publicProof.expected);
  }

  /** @type {string[][]} */
  const legacyRequests = [];
  const legacyVerify = verifyOnly(PROOF_TAG, LEGACY, { attestedDigest: hash(legacyProof.bytes) });
  const legacyInput = {
    tag: PROOF_TAG, canonical: LEGACY, exec: async (args) => {
      legacyRequests.push(args[0] === 'release' && args[1] === 'verify-asset' ? args.map((arg, index) => index === 3 ? '<asset>' : arg) : args);
      if (args[0] === 'release') return legacyVerify(args);
      if (args[1] === 'repos/zaingulel/fabraik/releases/tags/v2.4.0') return JSON.stringify(legacyProof.row);
      if (args[1] === 'repos/zaingulel/fabraik/releases/assets/47') return Buffer.from(legacyProof.bytes);
      throw new Error('unexpected legacy release request');
    },
  };
  const legacy = await observePublicRequests(t, [], () => loadRelease(legacyInput));
  const legacyOptions = ['--hostname', 'github.com', '--method', 'GET', '-H', 'X-GitHub-Api-Version: 2026-03-10'];
  assert.deepEqual(legacyRequests, [
    ['release', 'verify', PROOF_TAG, '--repo', 'github.com/' + LEGACY, '--format', 'json'],
    ['api', 'repos/zaingulel/fabraik/releases/tags/v2.4.0', ...legacyOptions],
    ['api', 'repos/zaingulel/fabraik/releases/assets/47', ...legacyOptions, '-H', 'Accept: application/octet-stream'],
    ['release', 'verify-asset', PROOF_TAG, '<asset>', '--repo', 'github.com/' + LEGACY],
  ]);
  assert.deepEqual(legacy, legacyProof.expected);

  const refused = (steps) => observePublicRequests(t, steps, () => assert.rejects(load()));
  await observePublicRequests(t, [], () => assert.rejects(load('example/other')));
  for (const row of [
    { ...publicProof.row, url: 'https://api.github.com/repos/zaingulel/fabraik/releases/207' },
    { ...publicProof.row, url: 'https://api.github.com/repos/merzalimited/fabraik/releases/208' },
    { ...publicProof.row, assets: [{ ...publicProof.asset, url: 'https://api.github.com/repos/zaingulel/fabraik/releases/assets/308' }] },
    { ...publicProof.row, assets: [{ ...publicProof.asset, url: 'https://api.github.com/repos/merzalimited/fabraik/releases/assets/309' }] },
  ]) {
    await refused([tag(Response.json(row))]);
  }
  const wrongPayload = {
    ...publicProof.asset, size: legacyProof.bytes.length, digest: legacyProof.expected.metadata.digest,
  };
  await refused([
    tag(Response.json({ ...publicProof.row, assets: [wrongPayload] })), asset(new Response(legacyProof.bytes)),
  ]);
  await refused([tag(redirectTo('https://api.github.com/repos/zaingulel/fabraik/releases/tags/v2.4.0'))]);
  for (const location of [
    'https://foreign.example/file?signature=fixture-signature',
    'http://release-assets.githubusercontent.com/file?signature=fixture-signature',
    'https://release-assets.githubusercontent.com:444/file?signature=fixture-signature',
    'https://user@release-assets.githubusercontent.com/file?signature=fixture-signature',
  ]) {
    await observePublicRequests(t, [tag(Response.json(publicProof.row)), asset(redirectTo(location))], () =>
      assert.rejects(load(), (error) => {
        assert.ok(error instanceof Error);
        assert.doesNotMatch(error.message, /fixture-signature/);
        return true;
      }));
  }
  await refused([tag(Response.json(publicProof.row)), asset(redirectTo(cdn)), { url: cdn, reply: redirectTo(cdn) }]);

  const oversize = observedBody(publicProof.bytes, Uint8Array.of(32), 1);
  await refused([tag(Response.json(publicProof.row)), asset(oversize.reply)]);
  assert.deepEqual(oversize.observed, { cancelled: true, sentinelRead: false, ended: false });

  const tagBytes = new TextEncoder().encode(JSON.stringify(publicProof.row));
  const largeTag = observedBody(tagBytes, TEST_SPACE, 64, { 'content-type': 'application/json' });
  // Supply a usable asset reply for an implementation that reads the entire oversized tag.
  await observePublicRequests(t, [tag(largeTag.reply), asset(new Response(publicProof.bytes))], () =>
    assert.rejects(load(), { message: /size|limit|exceed/i }), 1);
  assert.deepEqual(largeTag.observed, { cancelled: true, sentinelRead: false, ended: false });

  await observeDeadline(t, (beforeExpiry, final) => refused([
    tag(beforeExpiry(Response.json(publicProof.row))), asset(beforeExpiry(redirectTo(cdn))), { url: cdn, reply: final },
  ]));
  // Public reads stay anonymous: gh is asked only the two attestation forms, never an api read.
  const forms = [`release verify ${PROOF_TAG} --repo github.com/${PUBLIC} --format json`, `release verify-asset ${PROOF_TAG} <asset> --repo github.com/${PUBLIC}`];
  assert.ok(publicExec.mock.calls.every(({ arguments: [args] }) => forms.includes(args.map((arg, index) => args[1] === 'verify-asset' && index === 3 ? '<asset>' : arg).join(' '))));
});

/**
 * Answers only the two gh forms the attestation reads use, for one tag and repository.
 * @param {string} tag @param {string} canonical
 * @param {{ failVerify?: string, attestedDigest?: string }} [verdicts]
 */
function verifyOnly(tag, canonical, { failVerify, attestedDigest } = {}) {
  const repo = ['--repo', 'github.com/' + canonical];
  const is = (args, form) => args.length === form.length && form.every((part, index) => part === null || part === args[index]);
  return async (args) => {
    if (is(args, ['release', 'verify', tag, ...repo, '--format', 'json'])) {
      if (failVerify) throw new Error(failVerify);
      return JSON.stringify({ attestation: {}, verificationResult: { statement: { subject: [{ uri: `pkg:github/${canonical}@${tag}`, digest: { sha1: 'a'.repeat(40) } }] } } });
    }
    if (is(args, ['release', 'verify-asset', tag, null, ...repo]) && isAbsolute(args[3]) && /[\\/]fabraik-release\.json$/.test(args[3])) {
      if (hash(readFileSync(args[3])) !== attestedDigest) throw new Error('asset digest differs from the attested digest');
      return '';
    }
    throw new Error('unexpected release attestation call: ' + args.join(' '));
  };
}

test('refuses a release whose attestation fails', async (t) => {
  const publicProof = proofFixture(PUBLIC, 'public proof bytes\n', 'Read the public decisions.', 207, 308,
    'https://api.github.com/repos/merzalimited/fabraik/releases/207',
    'https://api.github.com/repos/merzalimited/fabraik/releases/assets/308');
  const legacyProof = proofFixture(LEGACY, 'legacy proof bytes\n', 'Read the legacy decisions.', 19, 47,
    'https://api.github.com/repos/zaingulel/fabraik/releases/19',
    'https://api.github.com/repos/zaingulel/fabraik/releases/assets/47');
  const failVerify = 'no attestation for the fixture';
  const failure = /release v2\.4\.0 attestation could not be verified \(no attestation for the fixture\)/;

  await observePublicRequests(t, [
    publicRequest(PUBLIC_TAG_URL, Response.json(publicProof.row)),
    publicRequest(PUBLIC_ASSET_URL, new Response(publicProof.bytes), ASSET_MEDIA, 'manual'),
  ], () => assert.rejects(
    loadRelease({ tag: PROOF_TAG, canonical: PUBLIC, exec: verifyOnly(PROOF_TAG, PUBLIC, { failVerify }) }), { message: failure }), 0);

  const verify = verifyOnly(PROOF_TAG, LEGACY, { failVerify });
  const exec = async (args) => {
    if (args[0] === 'release') return verify(args);
    if (args[1] === 'repos/zaingulel/fabraik/releases/tags/v2.4.0') return JSON.stringify(legacyProof.row);
    if (args[1] === 'repos/zaingulel/fabraik/releases/assets/47') return Buffer.from(legacyProof.bytes);
    throw new Error('unexpected legacy release request');
  };
  await assert.rejects(loadRelease({ tag: PROOF_TAG, canonical: LEGACY, exec }), { message: failure });
});

test('refuses an asset that verify-asset rejects', async (t) => {
  const url = (kind) => `https://api.github.com/repos/merzalimited/fabraik/releases/${kind}`;
  const attested = proofFixture(PUBLIC, 'public proof bytes\n', 'Read the public decisions.', 207, 308, url('207'), url('assets/308'));
  const changed = proofFixture(PUBLIC, 'changed candidate bytes\n', 'Read the public decisions.', 207, 308, url('207'), url('assets/308'));
  assert.notEqual(changed.asset.digest, attested.asset.digest);
  const exec = verifyOnly(PROOF_TAG, PUBLIC, { attestedDigest: hash(attested.bytes) });
  const refusal = /release asset fabraik-release\.json of v2\.4\.0 attestation could not be verified \(asset digest differs from the attested digest\)/;

  await observePublicRequests(t, [
    publicRequest(PUBLIC_TAG_URL, Response.json(changed.row)),
    publicRequest(PUBLIC_ASSET_URL, new Response(changed.bytes), ASSET_MEDIA, 'manual'),
  ], () => assert.rejects(loadRelease({ tag: PROOF_TAG, canonical: PUBLIC, exec }), { message: refusal }));
});

test('refuses release verification output it cannot trust', async (t) => {
  const commit = '1424f371a830b59c6b50b9af59453ecd64fbc0b3';
  // The live shape: one object whose first subject names the release and its commit, whose second names the asset.
  const verified = (uri, sha1) => ({
    attestation: { bundle: {} },
    verificationResult: { statement: { predicateType: 'https://in-toto.io/attestation/release/v0.2', subject: [
      { uri, digest: { sha1 } },
      { name: 'fabraik-release.json', digest: { sha256: '2'.repeat(64) } },
    ] } },
  });
  const own = `pkg:github/${PUBLIC}@${PROOF_TAG}`;
  const cases = {
    'a subject for another release': JSON.stringify(verified(`pkg:github/${PUBLIC}@v2.3.0`, commit)),
    'a digest that is not a commit': JSON.stringify(verified(own, commit.toUpperCase())),
    'more than one object': JSON.stringify(verified(own, commit)) + JSON.stringify(verified(own, commit)),
  };
  for (const [name, output] of Object.entries(cases)) {
    await t.test(name, async () => {
      const calls = [];
      const exec = async (args) => {
        calls.push(args.slice(0, 2).join(' '));
        if (args[1] === 'verify') return output;
        throw new Error('unexpected release call: ' + args.join(' '));
      };
      // No public request is expected, so a metadata or asset download fails the observer's count.
      await observePublicRequests(t, [], () => assert.rejects(
        loadRelease({ tag: PROOF_TAG, canonical: PUBLIC, exec }), { message: /release verification output unreadable/ }));
      assert.deepEqual(calls, ['release verify']);
    });
  }
});

test('a missing gh names the release verification step and ENOENT', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'release-asset-missing-gh-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bytes = Buffer.from(JSON.stringify({
    format: 1, tag: 'v2.4.0', renderer: 1, decisions: ['Read the decisions.'], requiredSettings: [],
    manifest: { canonical: 'merzalimited/fabraik', entries: [{ path: 'fixture.txt', sha256: hash('x\n') }] },
    files: [{ path: 'fixture.txt', base64: Buffer.from('x\n').toString('base64') }],
  }));
  const releases = 'https://api.github.com/repos/merzalimited/fabraik/releases';
  const row = {
    id: 7, url: `${releases}/7`, tag_name: 'v2.4.0', draft: false, prerelease: false, immutable: true, published_at: '2026-04-05T06:07:08Z',
    assets: [{ id: 8, url: `${releases}/assets/8`, name: 'fabraik-release.json', state: 'uploaded', size: bytes.length, digest: `sha256:${hash(bytes)}` }],
  };
  // The real ghExec reads BOARD_TOOLKIT_GH at call time, so a child process carries the override. Public reads stay
  // offline: fetch serves the fixture, so only the gh verification can refuse.
  const script = `import { loadRelease } from ${JSON.stringify(new URL('./fabraik-release.mjs', import.meta.url).href)};
import { ghExec } from ${JSON.stringify(new URL('./gh-exec.mjs', import.meta.url).href)};
const fixture = JSON.parse(process.env.RELEASE_FIXTURE);
globalThis.fetch = async (url) => String(url).endsWith('/tags/v2.4.0') ? Response.json(fixture.row) : new Response(Buffer.from(fixture.bytes, 'base64'));
try {
  await loadRelease({ tag: 'v2.4.0', canonical: 'merzalimited/fabraik', exec: ghExec });
  process.stdout.write('RESOLVED');
} catch (error) {
  process.stderr.write(error.message);
  process.exitCode = 1;
}`;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    encoding: 'utf8', timeout: 30_000,
    env: { ...process.env, BOARD_TOOLKIT_GH: JSON.stringify([join(root, 'absent-gh')]), RELEASE_FIXTURE: JSON.stringify({ row, bytes: bytes.toString('base64') }) },
  });

  assert.equal(run.status, 1, `loadRelease must refuse without a usable gh: ${run.stdout}${run.stderr}`);
  assert.match(run.stderr, /release v2\.4\.0 attestation could not be verified \(.*ENOENT.*install GitHub CLI and run gh auth login/s);
});

test('ANTI-REGRESSION: the public release catalog completes only on its fixed anonymous endpoint', async (t) => {
  const pageOne = (reply) => publicRequest(PUBLIC_RELEASES + '?per_page=100&page=1', reply);
  const pageTwo = (reply) => publicRequest(PUBLIC_RELEASES + '?per_page=100&page=2', reply);
  const first = { id: 24, url: 'https://api.github.com/repos/merzalimited/fabraik/releases/24', tag_name: 'v2.5.0',
    draft: false, prerelease: false, immutable: true, published_at: '2026-06-04T00:00:00Z' };
  const second = { id: 12, url: 'https://api.github.com/repos/merzalimited/fabraik/releases/12', tag_name: 'v2.4.0',
    draft: false, prerelease: true, immutable: true, published_at: '2026-05-04T00:00:00Z' };
  const headers = { link: '<https://foreign.example/catalog?page=2>; rel="next"', 'content-type': 'application/json' };
  const firstReply = () => Response.json([first], { headers });
  const publicExec = t.mock.fn(verifyOnly(PROOF_TAG, PUBLIC));
  const input = { exec: publicExec, canonical: PUBLIC };
  const list = () => listReleases(input);
  const refused = (steps) => observePublicRequests(t, steps, () => assert.rejects(list()));

  assert.deepEqual(await observePublicRequests(t, [pageOne(firstReply()), pageTwo(Response.json([second]))], list), [
    { tag: 'v2.4.0', id: 12, publishedAt: '2026-05-04T00:00:00Z' },
    { tag: 'v2.5.0', id: 24, publishedAt: '2026-06-04T00:00:00Z' },
  ]);

  await refused([pageOne(redirectTo('https://foreign.example/catalog'))]);
  for (const reply of [
    new Response(null, { status: 503 }),
    Response.json({ releases: [second] }),
    Response.json([{ ...second, url: 'https://api.github.com/repos/zaingulel/fabraik/releases/12' }]),
    Response.json([first]),
  ]) {
    await refused([pageOne(firstReply()), pageTwo(reply)]);
  }

  const largeFirst = observedBody(new TextEncoder().encode(JSON.stringify([first])), TEST_SPACE, 33, headers);
  const largeSecond = observedBody(new TextEncoder().encode(JSON.stringify([second])), TEST_SPACE, 33, { 'content-type': 'application/json' });
  await refused([pageOne(largeFirst.reply), pageTwo(largeSecond.reply)]);
  assert.deepEqual(largeFirst.observed, { cancelled: false, sentinelRead: true, ended: true });
  assert.deepEqual(largeSecond.observed, { cancelled: true, sentinelRead: false, ended: false });

  await observeDeadline(t, (beforeExpiry, final) => refused([pageOne(beforeExpiry(firstReply())), pageTwo(final)]));
  assert.equal(publicExec.mock.callCount(), 0);
});

test('release asset: loadRelease refuses asset metadata outside the size bound', async (t) => {
  for (const size of [0, MAX_BYTES + 1]) {
    await t.test(`size ${size}`, async () => {
      const metadata = {
        id: 1, url: 'https://api.github.com/repos/zaingulel/fabraik/releases/1', tag_name: 'v1.0.0', draft: false, prerelease: false, immutable: true, published_at: '2026-01-01T00:00:00Z',
        assets: [{ id: 2, url: 'https://api.github.com/repos/zaingulel/fabraik/releases/assets/2', name: 'fabraik-release.json', state: 'uploaded', size, digest: `sha256:${'0'.repeat(64)}` }],
      };
      const calls = [];
      /** @param {string[]} args */
      const verify = verifyOnly('v1.0.0', 'zaingulel/fabraik');
      const exec = async (args) => {
        calls.push(args[0] === 'release' ? args.slice(0, 2).join(' ') : args[1]);
        if (args[0] === 'release') return verify(args);
        if (args[1] === 'repos/zaingulel/fabraik/releases/tags/v1.0.0') return JSON.stringify(metadata);
        if (args[1] === 'repos/zaingulel/fabraik/releases/assets/2') return Buffer.from('{}');
        throw new Error(`unexpected gh invocation: ${args.join(' ')}`);
      };
      await assert.rejects(loadRelease({ tag: 'v1.0.0', exec }), { message: /bounded size/ });
      assert.deepEqual(calls, ['release verify', 'repos/zaingulel/fabraik/releases/tags/v1.0.0']);
    });
  }
});

// new behaviour: the release build reads its metadata from the notes' fabraikRelease front matter.
test("release asset: the asset carries the front matter's decisions, required settings and adoptable entries", () => {
  // greptile is a key the settings reader defaults, yet a release may still require it.
  const release = { requiredSettings: ['greptile', 'planApproval'], decisions: ['Keep customer files.', 'Read the changes.'] };
  /** @type {[string[], string[]][]} the adoptable entries written and those the asset must carry */
  const cases = [
    [['Pack: one. Applies where tests run.', 'Setting: two.'], ['Pack: one. Applies where tests run.', 'Setting: two.']],
    [[], []],
  ];
  for (const [adoptable, expected] of cases) {
    const notes = fronted(JSON.stringify({ fabraikRelease: { ...release, adoptable } }, null, 2));
    const built = buildReleaseAsset({ root: synthetic, tag: 'v1.0.0', revision: withNotes(notes) });
    for (const carried of [built, JSON.parse(built.bytes.toString('utf8'))]) {
      assert.deepEqual(carried.requiredSettings, ['greptile', 'planApproval']);
      assert.deepEqual(carried.decisions, ['Keep customer files.', 'Read the changes.']);
      assert.deepEqual(carried.adoptable, expected);
    }
  }
});

// new behaviour: below the front matter the notes are ordinary Markdown, which the build does not read.
test('release asset: the notes body may hold numbered lists, fenced code blocks, links and HTML comments, and is not read', () => {
  const body = [
    '',
    '1. Run the update.',
    '2. Read [the update guide](../INSTALL-UPDATE.md).',
    '',
    '```sh',
    'npm test',
    '```',
    '',
    '<!-- note -->',
    '',
    'Required settings: `greptile`',
    '',
    '## You must decide',
    '',
    '- Body decision.',
    '',
    '## You can adopt',
    '',
    'none',
    '',
  ].join('\n');
  const built = buildReleaseAsset({ root: synthetic, tag: 'v1.0.0', revision: withNotes(`${NOTES}${body}`) });
  assert.equal(built.bytes.toString('utf8'), expectedMinimalAsset(MANIFEST));
  assert.deepEqual(built.decisions, ['Keep customer files.']);
  assert.deepEqual(built.requiredSettings, []);
  assert.deepEqual(built.adoptable, [ADOPT]);
});

test('ANTI-REGRESSION: release file: reads format 1 as before and format 2 only with a list of nonblank strings', () => {
  const read = (edit) => {
    const payload = JSON.parse(expectedMinimalAsset(MANIFEST));
    edit(payload);
    return parseReleaseAsset(Buffer.from(JSON.stringify(payload)), 'v1.0.0');
  };
  assert.deepEqual(read(() => {}).adoptable, [ADOPT]);
  assert.deepEqual(read((payload) => { payload.adoptable = []; }).adoptable, []);
  const one = read((payload) => { payload.format = 1; delete payload.adoptable; });
  assert.equal(one.adoptable, null);
  assert.deepEqual(one.decisions, ['Keep customer files.']);
  const unsupported = { message: 'unsupported release format or renderer; use a newer Fabraik distribution' };
  assert.throws(() => read((payload) => { payload.format = 1; }), unsupported);
  assert.throws(() => read((payload) => { delete payload.adoptable; }), unsupported);
  assert.throws(() => read((payload) => { payload.format = 3; }), unsupported);
  assert.throws(() => read((payload) => { payload.format = 3; delete payload.adoptable; }), unsupported);
  const invalid = { message: 'invalid adoptable list; use a newer Fabraik distribution' };
  for (const list of [null, 'x', [''], ['  '], [1]]) {
    assert.throws(() => read((payload) => { payload.adoptable = list; }), invalid, JSON.stringify(list));
  }
});

test('release asset: refuses malformed release notes', async (t) => {
  const refused = /^malformed release notes docs\/releases\/v1\.0\.0\.md: /;
  await t.test('notes absent', () => {
    const revision = commitEntries(synthetic, withSources([
      { path: '.agents/factory-manifest.json', mode: '100644', bytes: `${JSON.stringify(MANIFEST, null, 2)}\n` },
      { path: 'AGENTS.md', mode: '100644', bytes: SHARED },
      { path: '.githooks/fixture', mode: '100755', bytes: HOOK },
    ]));
    assert.throws(() => buildReleaseAsset({ root: synthetic, tag: 'v1.0.0', revision }), { message: /^malformed release notes docs\/releases\/v1\.0\.0\.md: .*is absent at / });
  });
  await t.test('byte 0xE9 inside a bullet, which is not UTF-8', () => {
    const [head, tail] = NOTES.split('customer');
    const revision = withNotes(Buffer.concat([Buffer.from(head), Buffer.from([0xe9]), Buffer.from(tail)]));
    assert.throws(() => buildReleaseAsset({ root: synthetic, tag: 'v1.0.0', revision }), { message: refused });
  });
});

// new behaviour: each refusal names the first rule the notes break, in the builder rule's order.
test('release asset: refuses notes whose front matter is missing, malformed or not canonical', async (t) => {
  const release = { requiredSettings: [], decisions: ['Keep customer files.'], adoptable: [ADOPT] };
  const canonical = JSON.stringify({ fabraikRelease: release }, null, 2);
  /** @param {Record<string, unknown>} fields */
  const holding = (fields) => fronted(JSON.stringify({ fabraikRelease: fields }, null, 2));
  const trailingComma = canonical.replace('    ]\n  }\n}', '    ],\n  }\n}');
  let parseMessage = '';
  try {
    JSON.parse(trailingComma);
  } catch (error) {
    parseMessage = /** @type {Error} */ (error).message;
  }
  assert.notEqual(parseMessage, '', 'the trailing-comma front matter must not parse');
  /** @type {[string, string, string[]][]} the case, its cause and its notes */
  const cases = [
    ['older prose format', 'the notes are in the older prose format', [
      '# Fabraik v1.0.0\n\nTag: `v1.0.0`\n\nRequired settings: `none`\n\n## You must decide\n\n- Keep customer files.\n\n## You can adopt\n\n- Pack: fixture. Applies where tests run.\n\n## Changes\n\n- Fixture change.\n',
    ]],
    ['no front matter', 'the notes open with no front matter', [
      BODY.slice(1),
      `\n${NOTES}\n## You must decide\n\n- Old decision.\n`,
    ]],
    ['no closing line', 'the front matter has no closing --- line', [`---\n${canonical}\n${BODY}`]],
    ['not JSON', `the front matter is not JSON (${parseMessage})`, [fronted(trailingComma)]],
    ['not canonical', 'the front matter is not canonical JSON (two-space indentation, no repeated key)', [
      fronted(canonical.replace('    "adoptable"', '    "decisions": [\n      "Read the changes."\n    ],\n    "adoptable"')),
      fronted(canonical.replaceAll('  ', '\t')),
    ]],
    ['no fabraikRelease object', 'the front matter holds no fabraikRelease object', [fronted(JSON.stringify([{ fabraikRelease: release }], null, 2))]],
    ['other keys', 'fabraikRelease must hold exactly decisions, requiredSettings and adoptable', [
      holding({ requiredSettings: [], decisions: ['Keep customer files.'] }),
      holding({ ...release, notes: [] }),
    ]],
    ['invalid decisions', 'decisions must be a list of at least one nonblank string', [
      holding({ ...release, decisions: [] }),
      holding({ ...release, decisions: ['  '] }),
      holding({ ...release, decisions: [1] }),
    ]],
    ['invalid required settings', 'requiredSettings must list distinct names from runtimes, greptile, planApproval', [
      holding({ ...release, requiredSettings: ['colour'] }),
      holding({ ...release, requiredSettings: ['docSweep'] }),
      holding({ ...release, requiredSettings: ['greptile', 'greptile'] }),
      holding({ ...release, requiredSettings: 'greptile' }),
    ]],
    ['invalid adoptable entries', 'adoptable must be a list of nonblank strings, empty where the release adds none', [
      holding({ ...release, adoptable: ['  '] }),
      holding({ ...release, adoptable: 'none' }),
    ]],
  ];
  for (const [name, cause, inputs] of cases) {
    await t.test(name, () => {
      for (const notes of inputs) {
        const revision = withNotes(notes);
        assert.throws(() => buildReleaseAsset({ root: synthetic, tag: 'v1.0.0', revision }), { message: `malformed release notes docs/releases/v1.0.0.md: ${cause}` }, notes);
      }
    });
  }
});

// new behaviour: notes whose first line attempts front matter are refused as front matter, never as the older prose format.
test('release asset: an attempted front-matter opening is refused as front matter, never as the older prose format', async (t) => {
  const withHeading = `${NOTES}\n## You must decide\n\n- Old decision.\n`;
  /** @type {[string, string][]} the case and its notes */
  const cases = [
    ['both --- lines carry a trailing space', withHeading.replaceAll('---\n', '--- \n')],
    ['the first line carries a leading space', ` ${withHeading}`],
    ['CRLF line endings throughout', withHeading.replaceAll('\n', '\r\n')],
  ];
  for (const [name, notes] of cases) {
    await t.test(name, () => {
      const revision = withNotes(notes);
      assert.throws(() => buildReleaseAsset({ root: synthetic, tag: 'v1.0.0', revision }), { message: 'malformed release notes docs/releases/v1.0.0.md: the notes open with no front matter' }, notes);
    });
  }
});

// new behaviour: an opener carrying a language label is an attempted front-matter opening, refused as front matter, never as the older prose format.
test('release asset: a front-matter opener carrying a language label is refused as front matter, never as the older prose format', async (t) => {
  const withHeading = `${NOTES}\n## You must decide\n\n- Old decision.\n`;
  /** @type {[string, string][]} the case and its notes */
  const cases = [
    ['--- yaml', withHeading.replace('---\n', '--- yaml\n')],
    ['--- toml', withHeading.replace('---\n', '--- toml\n')],
    ['---json', withHeading.replace('---\n', '---json\n')],
  ];
  for (const [name, notes] of cases) {
    await t.test(name, () => {
      const revision = withNotes(notes);
      assert.throws(() => buildReleaseAsset({ root: synthetic, tag: 'v1.0.0', revision }), { message: 'malformed release notes docs/releases/v1.0.0.md: the notes open with no front matter' }, notes);
    });
  }
});

// new behaviour: an older prose note may hold a --- line in its body and is still recognised by its opening.
test('release asset: notes in the older prose format are recognised when their body holds a --- line', () => {
  const older = '# Fabraik v1.0.0\n\nTag: `v1.0.0`\n\nRequired settings: `none`\n\n---\n\n## You must decide\n\n- Keep customer files.\n\n## You can adopt\n\n- Pack: fixture. Applies where tests run.\n\n## Changes\n\n- Fixture change.\n';
  const revision = withNotes(older);
  assert.throws(() => buildReleaseAsset({ root: synthetic, tag: 'v1.0.0', revision }), { message: 'malformed release notes docs/releases/v1.0.0.md: the notes are in the older prose format' });
});

// new behaviour: an older prose note opening with a rule of four or more hyphens is no front matter to the docs site, so it is still recognised.
test('release asset: notes in the older prose format are recognised when they open with a rule of four or more hyphens', async (t) => {
  const older = '# Fabraik v1.0.0\n\nTag: `v1.0.0`\n\nRequired settings: `none`\n\n---\n\n## You must decide\n\n- Keep customer files.\n\n## You can adopt\n\n- Pack: fixture. Applies where tests run.\n\n## Changes\n\n- Fixture change.\n';
  for (const opener of ['----', '-----', '  ----']) {
    await t.test(`opener ${JSON.stringify(opener)}`, () => {
      const revision = withNotes(`${opener}\n\n${older}`);
      assert.throws(() => buildReleaseAsset({ root: synthetic, tag: 'v1.0.0', revision }), { message: 'malformed release notes docs/releases/v1.0.0.md: the notes are in the older prose format' });
    });
  }
});

// new behaviour: the front matter holds only fabraikRelease.
test('release asset: refuses front matter holding a key besides fabraikRelease', async (t) => {
  const fabraikRelease = { requiredSettings: [], decisions: ['Keep customer files.'], adoptable: [ADOPT] };
  /** @type {[string, Record<string, unknown>][]} the case and its front matter */
  const cases = [
    ['a title key',{ fabraikRelease, title: 'Fabraik' }],
    ['a nested extra key', { fabraikRelease, extra: { nested: {} } }],
  ];
  for (const [name, value] of cases) {
    await t.test(name, () => {
      const revision = withNotes(fronted(JSON.stringify(value, null, 2)));
      assert.throws(() => buildReleaseAsset({ root: synthetic, tag: 'v1.0.0', revision }), { message: 'malformed release notes docs/releases/v1.0.0.md: the front matter holds a key besides fabraikRelease' });
    });
  }
});

test('release asset: a replacement object cannot substitute the notes', () => {
  // Distinct notes text, so the replacement touches no blob another test reads.
  const original = NOTES.replace('Keep customer files.', 'Keep the original text.');
  const revision = withNotes(original);
  const altered = git(synthetic, ['hash-object', '-w', '--stdin'], original.replace('the original text', 'the altered text'));
  git(synthetic, ['replace', git(synthetic, ['rev-parse', `${revision}:docs/releases/v1.0.0.md`]), altered]);
  assert.deepEqual(buildReleaseAsset({ root: synthetic, tag: 'v1.0.0', revision }).decisions, ['Keep the original text.']);
});

test("release asset: refuses a tree entry that is not the manifest's regular file", async (t) => {
  /** The minimal release with the executable entry committed as this mode. @param {string} mode */
  const withHookMode = (mode) => commitEntries(synthetic, withSources([
    { path: '.agents/factory-manifest.json', mode: '100644', bytes: `${JSON.stringify(MANIFEST, null, 2)}\n` },
    { path: 'AGENTS.md', mode: '100644', bytes: SHARED },
    { path: '.githooks/fixture', mode, bytes: HOOK },
    { path: 'docs/releases/v1.0.0.md', mode: '100644', bytes: NOTES },
  ]));
  await t.test('wrong mode with matching bytes', () => {
    assert.throws(() => buildReleaseAsset({ root: synthetic, tag: 'v1.0.0', revision: withHookMode('100644') }), { message: /has mode 100644, but the manifest says 100755/ });
  });
  await t.test('symlink whose target text matches the fingerprint', () => {
    assert.throws(() => buildReleaseAsset({ root: synthetic, tag: 'v1.0.0', revision: withHookMode('120000') }), { message: /is not a regular file/ });
  });
  await t.test('notes committed as a symlink', () => {
    assert.throws(() => buildReleaseAsset({ root: synthetic, tag: 'v1.0.0', revision: withNotes(NOTES, '120000') }), { message: /is not a regular file/ });
  });
});

test("release asset: refuses a manifest fingerprint that differs from the revision's bytes", () => {
  const revision = commitEntries(synthetic, withSources([
    { path: '.agents/factory-manifest.json', mode: '100644', bytes: `${JSON.stringify(MANIFEST, null, 2)}\n` },
    { path: 'AGENTS.md', mode: '100644', bytes: SHARED },
    { path: '.githooks/fixture', mode: '100755', bytes: `${HOOK}// changed\n` },
    { path: 'docs/releases/v1.0.0.md', mode: '100644', bytes: NOTES },
  ]));
  assert.throws(() => buildReleaseAsset({ root: synthetic, tag: 'v1.0.0', revision }), { message: /^release hash differs for/ });
});

test('release asset: the asset size bound is checked by length', () => {
  assert.equal(validAssetSize(MAX_BYTES), true);
  assert.equal(validAssetSize(MAX_BYTES + 1), false);
  assert.equal(validAssetSize(0), false);
  assert.throws(() => parseReleaseAsset(Buffer.alloc(0), 'v1.0.0'), { message: /^release asset size is outside/ });
});

test('release asset: manifest files keep their literal bytes, each under its own path, in manifest order', () => {
  // The blob text inside z.bin imitates a cat-file header, so a reader that splits on it would misattribute bytes.
  const zBytes = Buffer.concat([Buffer.from(Array.from({ length: 256 }, (_, byte) => byte)), Buffer.from(`\n${'0'.repeat(40)} blob 3\nabc\n`)]);
  const manifest = { canonical: 'zaingulel/fabraik', entries: [
    { path: 'AGENTS.md', region: 'factory-shared', sha256: hash(REGION) },
    { path: 'assets/z.bin', sha256: hash(zBytes) },
    { path: '.githooks/fixture', executable: true, sha256: hash(HOOK) },
    { path: 'assets/a.bin', sha256: hash(HOOK) },
  ] };
  const revision = commitEntries(synthetic, withSources([
    { path: '.agents/factory-manifest.json', mode: '100644', bytes: `${JSON.stringify(manifest, null, 2)}\n` },
    { path: 'AGENTS.md', mode: '100644', bytes: SHARED },
    { path: 'assets/z.bin', mode: '100644', bytes: zBytes },
    { path: '.githooks/fixture', mode: '100755', bytes: HOOK },
    { path: 'assets/a.bin', mode: '100644', bytes: HOOK },
    { path: 'docs/releases/v1.0.0.md', mode: '100644', bytes: NOTES },
  ]));
  const expected = Buffer.from(`${JSON.stringify({
    format: 2,
    tag: 'v1.0.0',
    renderer: 1,
    decisions: ['Keep customer files.'],
    requiredSettings: [],
    adoptable: [ADOPT],
    manifest,
    files: [
      { path: 'AGENTS.md', base64: Buffer.from(REGION).toString('base64') },
      { path: 'assets/z.bin', base64: zBytes.toString('base64') },
      { path: '.githooks/fixture', base64: Buffer.from(HOOK).toString('base64') },
      { path: 'assets/a.bin', base64: Buffer.from(HOOK).toString('base64') },
    ],
  }, null, 2)}\n`);
  const built = buildReleaseAsset({ root: synthetic, tag: 'v1.0.0', revision });
  assert.deepEqual(built.bytes, expected);
  assert.equal(built.digest, 'sha256:' + hash(expected));
});

test('ANTI-REGRESSION: release asset: an object of exactly 64 MiB builds and one byte more is refused', () => {
  const LIMIT = 64 * 1024 * 1024;
  /** The minimal release whose root AGENTS.md is this many bytes, the region and its fingerprint staying MANIFEST's; src/AGENTS.md is its twin, or marker-only when the root copy alone is over the limit. @param {number} size */
  const withAgentsOfSize = (size) => {
    const padded = Buffer.concat([Buffer.from(SHARED), Buffer.alloc(size - SHARED.length, '#')]);
    const entries = withSources([
      { path: '.agents/factory-manifest.json', mode: '100644', bytes: `${JSON.stringify(MANIFEST, null, 2)}\n` },
      { path: 'AGENTS.md', mode: '100644', bytes: padded },
      { path: '.githooks/fixture', mode: '100755', bytes: HOOK },
      { path: 'docs/releases/v1.0.0.md', mode: '100644', bytes: NOTES },
    ]);
    return commitEntries(synthetic, size <= LIMIT ? entries : entries.map((entry) => (entry.path === 'src/AGENTS.md' ? { ...entry, bytes: SHARED } : entry)));
  };
  assert.deepEqual(buildReleaseAsset({ root: synthetic, tag: 'v1.0.0', revision: withAgentsOfSize(LIMIT) }).bytes, Buffer.from(expectedMinimalAsset(MANIFEST)));
  const oversize = withAgentsOfSize(LIMIT + 1);
  assert.throws(() => buildReleaseAsset({ root: synthetic, tag: 'v1.0.0', revision: oversize }), { message: new RegExp(`^AGENTS\\.md at ${oversize} is over the 64 MiB object limit`) });
});

test('release asset: a manifest entry whose blob is missing from the object store is refused by path', () => {
  // new behaviour: the batched preflight refuses a missing object by the path it reads it under, the source src/assets/missing.bin.
  const missing = 'a blob no other fixture commit writes\n';
  const manifest = { canonical: 'zaingulel/fabraik', entries: [
    { path: 'AGENTS.md', region: 'factory-shared', sha256: hash(REGION) },
    { path: 'assets/missing.bin', sha256: hash(missing) },
  ] };
  const revision = commitEntries(synthetic, withSources([
    { path: '.agents/factory-manifest.json', mode: '100644', bytes: `${JSON.stringify(manifest, null, 2)}\n` },
    { path: 'AGENTS.md', mode: '100644', bytes: SHARED },
    { path: 'assets/missing.bin', mode: '100644', bytes: missing },
    { path: 'docs/releases/v1.0.0.md', mode: '100644', bytes: NOTES },
  ]));
  // The same blob is both the copy and its source, so removing its one object leaves whichever path reads it unreadable.
  const object = git(synthetic, ['rev-parse', `${revision}:assets/missing.bin`]);
  rmSync(join(synthetic, '.git', 'objects', object.slice(0, 2), object.slice(2)));
  assert.throws(() => buildReleaseAsset({ root: synthetic, tag: 'v1.0.0', revision }), { message: new RegExp(`assets/missing\\.bin at ${revision} is not a readable blob`) });
});

test("release asset: entries are grouped in manifest order so each group's blobs total at most 64 MiB", () => {
  // new behaviour: the split bounds what one batched read holds.
  const MiB = 1024 * 1024;
  const [a, b, c] = ['a', 'b', 'c'].map((object) => ({ path: `${object}.bin`, object }));
  const sizes = new Map([['a', 40 * MiB], ['b', 24 * MiB], ['c', 64 * MiB]]);
  assert.deepStrictEqual(groupedBySize([a, b, c], sizes), [[a, b], [c]]);
});

test('release asset: a build whose entries span two size groups reads each group in its own batched call', () => {
  // new behaviour: each size group is read by its own batched call.
  const padded = (/** @type {string} */ head, /** @type {number} */ size) => Buffer.concat([Buffer.from(head), Buffer.alloc(size - head.length, '#')]);
  const agents = padded(SHARED, 40 * 1024 * 1024);
  const second = padded('second\n', 40 * 1024 * 1024);
  const manifest = { canonical: 'zaingulel/fabraik', entries: [
    { path: 'AGENTS.md', region: 'factory-shared', sha256: hash(REGION) },
    { path: 'assets/second.bin', sha256: hash(second) },
  ] };
  const revision = commitEntries(synthetic, withSources([
    { path: '.agents/factory-manifest.json', mode: '100644', bytes: `${JSON.stringify(manifest, null, 2)}\n` },
    { path: 'AGENTS.md', mode: '100644', bytes: agents },
    { path: 'assets/second.bin', mode: '100644', bytes: second },
    { path: 'docs/releases/v1.0.0.md', mode: '100644', bytes: NOTES },
  ]));
  const scratch = mkdtempSync(join(tmpdir(), 'release-asset-trace-'));
  try {
    const trace = join(scratch, 'trace2.json');
    const run = spawnSync(process.execPath, [COMMAND, 'v1.0.0', '--revision', revision, '--out', join(scratch, 'fabraik-release.json')], { cwd: synthetic, encoding: 'utf8', env: { ...gitEnvironment(), GIT_TRACE2_EVENT: trace } });
    assert.equal(run.status, 0, run.stderr);
    const starts = readFileSync(trace, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)).filter((record) => record.event === 'start');
    const checks = starts.filter(({ argv }) => argv.filter((arg) => arg !== '--no-replace-objects').join(' ').endsWith('cat-file --batch-check'));
    // One batch-check per groupsOf call (manifest, entries, notes: 3) and per readBlobs call (manifest 1, entries 2 groups, notes 1).
    assert.equal(checks.length, 3 + 1 + 2 + 1);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

/**
 * A hook release whose copy, source, AGENTS.md copy and AGENTS.md source are given; null leaves the AGENTS.md source out of the commit.
 * @param {{ copy?: { mode: string, bytes: string }, source?: { mode: string, bytes: string }, agents?: string, agentsSource?: string | null }} [parts]
 */
function hookRelease({ copy = { mode: '100755', bytes: HOOK }, source = { mode: '100755', bytes: HOOK }, agents = `# Project\n\nLocal text.\n${SHARED}Local tail.\n`, agentsSource = SHARED } = {}) {
  /** @type {{ path: string, mode: string, bytes: string | Buffer }[]} */
  const entries = [
    { path: '.agents/factory-manifest.json', mode: '100644', bytes: `${JSON.stringify(MANIFEST, null, 2)}\n` },
    { path: 'docs/releases/v1.0.0.md', mode: '100644', bytes: NOTES },
  ];
  entries.push({ path: 'AGENTS.md', mode: '100644', bytes: agents });
  if (agentsSource !== null) entries.push({ path: 'src/AGENTS.md', mode: '100644', bytes: agentsSource });
  entries.push({ path: '.githooks/fixture', ...copy }, { path: 'src/.githooks/fixture', ...source });
  return commitEntries(synthetic, entries);
}

/** @param {string} revision */
const build = (revision) => () => buildReleaseAsset({ root: synthetic, tag: 'v1.0.0', revision });

test('release asset: refuses a commit whose shared file has no source under src/', () => {
  const revision = hookRelease({ agentsSource: null });
  assert.throws(build(revision), { message: new RegExp(`^src/AGENTS\\.md is absent at ${revision}`) });
});

test('release asset: refuses a source found only by a lossy decoding of its path name', () => {
  // new behaviour: a source is looked up by its exact path bytes.
  const fixture = 'fixture\n';
  const manifest = { canonical: 'zaingulel/fabraik', entries: [
    { path: 'AGENTS.md', region: 'factory-shared', sha256: hash(REGION) },
    { path: 'assets/\uFFFD.bin', sha256: hash(fixture) },
  ] };
  const revision = commitEntries(synthetic, [
    { path: '.agents/factory-manifest.json', mode: '100644', bytes: `${JSON.stringify(manifest, null, 2)}\n` },
    { path: 'docs/releases/v1.0.0.md', mode: '100644', bytes: NOTES },
    { path: 'AGENTS.md', mode: '100644', bytes: `# Project\n\nLocal text.\n${SHARED}Local tail.\n` },
    { path: 'src/AGENTS.md', mode: '100644', bytes: SHARED },
    { path: 'assets/\uFFFD.bin', mode: '100644', bytes: fixture },
    { path: Buffer.concat([Buffer.from('src/assets/'), Buffer.from([0x80]), Buffer.from('.bin')]), mode: '100644', bytes: fixture },
  ]);
  assert.throws(build(revision), { message: new RegExp(`^src/assets/\uFFFD\\.bin is absent at ${revision}`) });
});

test('release asset: builds a release whose source and copy share a valid non-ASCII path name', () => {
  // existing behaviour: a valid UTF-8 path name, U+FFFD included, is found under its exact bytes.
  const fixture = 'fixture\n';
  const manifest = { canonical: 'zaingulel/fabraik', entries: [
    { path: 'AGENTS.md', region: 'factory-shared', sha256: hash(REGION) },
    { path: 'assets/\uFFFD.bin', sha256: hash(fixture) },
  ] };
  const revision = commitEntries(synthetic, [
    { path: '.agents/factory-manifest.json', mode: '100644', bytes: `${JSON.stringify(manifest, null, 2)}\n` },
    { path: 'docs/releases/v1.0.0.md', mode: '100644', bytes: NOTES },
    { path: 'AGENTS.md', mode: '100644', bytes: `# Project\n\nLocal text.\n${SHARED}Local tail.\n` },
    { path: 'src/AGENTS.md', mode: '100644', bytes: SHARED },
    { path: 'assets/\uFFFD.bin', mode: '100644', bytes: fixture },
    { path: 'src/assets/\uFFFD.bin', mode: '100644', bytes: fixture },
  ]);
  const built = buildReleaseAsset({ root: synthetic, tag: 'v1.0.0', revision });
  assert.deepEqual(JSON.parse(built.bytes.toString('utf8')).files, [
    { path: 'AGENTS.md', base64: Buffer.from(REGION).toString('base64') },
    { path: 'assets/\uFFFD.bin', base64: Buffer.from(fixture).toString('base64') },
  ]);
});

test('release asset: refuses a source found only by dropping a byte order mark from its path name', () => {
  // existing behaviour: a leading byte order mark stays part of the path name.
  const revision = commitEntries(synthetic, [
    { path: '.agents/factory-manifest.json', mode: '100644', bytes: `${JSON.stringify(MANIFEST, null, 2)}\n` },
    { path: 'docs/releases/v1.0.0.md', mode: '100644', bytes: NOTES },
    { path: 'AGENTS.md', mode: '100644', bytes: `# Project\n\nLocal text.\n${SHARED}Local tail.\n` },
    { path: '\uFEFFsrc/AGENTS.md', mode: '100644', bytes: SHARED },
    { path: '.githooks/fixture', mode: '100755', bytes: HOOK },
    { path: 'src/.githooks/fixture', mode: '100755', bytes: HOOK },
  ]);
  assert.throws(build(revision), { message: new RegExp(`^src/AGENTS\\.md is absent at ${revision}`) });
});

test('release asset: a .claude/skills copy is read from its .agents/skills source, not a src/.claude/skills twin', () => {
  const skill = 'Fixture skill.\n';
  const manifest = { canonical: 'zaingulel/fabraik', entries: [
    { path: 'AGENTS.md', region: 'factory-shared', sha256: hash(REGION) },
    { path: '.claude/skills/fixture/SKILL.md', sha256: hash(skill) },
  ] };
  const entries = (/** @type {string} */ sourcePath) => [
    { path: '.agents/factory-manifest.json', mode: '100644', bytes: `${JSON.stringify(manifest, null, 2)}\n` },
    { path: 'AGENTS.md', mode: '100644', bytes: `# Project\n\nLocal text.\n${SHARED}Local tail.\n` },
    { path: 'src/AGENTS.md', mode: '100644', bytes: SHARED },
    { path: '.claude/skills/fixture/SKILL.md', mode: '100644', bytes: skill },
    { path: sourcePath, mode: '100644', bytes: skill },
    { path: 'docs/releases/v1.0.0.md', mode: '100644', bytes: NOTES },
  ];
  const built = buildReleaseAsset({ root: synthetic, tag: 'v1.0.0', revision: commitEntries(synthetic, entries('src/.agents/skills/fixture/SKILL.md')) });
  assert.deepEqual(JSON.parse(built.bytes.toString('utf8')).files, [
    { path: 'AGENTS.md', base64: Buffer.from(REGION).toString('base64') },
    { path: '.claude/skills/fixture/SKILL.md', base64: Buffer.from(skill).toString('base64') },
  ]);
  const decoy = commitEntries(synthetic, entries('src/.claude/skills/fixture/SKILL.md'));
  assert.throws(build(decoy), { message: new RegExp(`^src/\\.agents/skills/fixture/SKILL\\.md is absent at ${decoy}`) });
});

test('release asset: refuses a source whose bytes differ from its manifest-valid installed copy', () => {
  const revision = hookRelease({ source: { mode: '100755', bytes: `${HOOK}// source only\n` } });
  assert.throws(build(revision), { message: new RegExp(`^\\.githooks/fixture at ${revision} differs from its source src/\\.githooks/fixture$`) });
});

test('release asset: refuses a source whose mode differs from its manifest-valid installed copy', () => {
  const revision = hookRelease({ source: { mode: '100644', bytes: HOOK } });
  assert.throws(build(revision), { message: new RegExp(`^src/\\.githooks/fixture at ${revision} has mode 100644, but the manifest says 100755$`) });
});

test('release asset: refuses a source shared region that differs from its manifest-valid AGENTS.md', () => {
  const revision = hookRelease({ agentsSource: `<!-- factory-shared:start -->\nOther rules.\n<!-- factory-shared:end -->\n` });
  assert.throws(build(revision), { message: new RegExp(`^AGENTS\\.md at ${revision} holds a shared region that differs from its source src/AGENTS\\.md$`) });
});

// new behaviour
test('release asset: builds from a commit that tracks only sources', () => {
  const skill = 'Fixture skill.\n';
  const manifest = { canonical: 'zaingulel/fabraik', entries: [
    { path: '.githooks/fixture', executable: true, sha256: hash(HOOK) },
    { path: 'AGENTS.md', region: 'factory-shared', sha256: hash(REGION) },
    { path: '.claude/skills/fixture/SKILL.md', sha256: hash(skill) },
  ] };
  const revision = commitEntries(synthetic, [
    { path: '.agents/factory-manifest.json', mode: '100644', bytes: `${JSON.stringify(manifest, null, 2)}\n` },
    { path: 'docs/releases/v1.0.0.md', mode: '100644', bytes: NOTES },
    { path: 'src/.githooks/fixture', mode: '100755', bytes: HOOK },
    { path: 'src/AGENTS.md', mode: '100644', bytes: `Source text.\n${SHARED}` },
    { path: 'src/.agents/skills/fixture/SKILL.md', mode: '100644', bytes: skill },
  ]);
  const out = join(synthetic, 'sources-only.json');
  const run = releaseAsset(synthetic, ['v1.0.0', '--revision', revision, '--out', out]);
  assert.equal(run.status, 0, run.stderr);
  const asset = JSON.parse(readFileSync(out, 'utf8'));
  assert.deepEqual(asset.manifest, manifest);
  assert.deepEqual(asset.files, [
    { path: '.githooks/fixture', base64: Buffer.from(HOOK).toString('base64') },
    { path: 'AGENTS.md', base64: Buffer.from(REGION).toString('base64') },
    { path: '.claude/skills/fixture/SKILL.md', base64: Buffer.from(skill).toString('base64') },
  ]);
});

test('release asset: refuses an installed copy whose bytes differ from its manifest-valid source', () => {
  const revision = hookRelease({ copy: { mode: '100755', bytes: `${HOOK}// copy only\n` } });
  assert.throws(build(revision), { message: /\.githooks\/fixture/ });
});

test('release asset: refuses an AGENTS.md whose shared region differs from its manifest-valid source', () => {
  const revision = hookRelease({ agents: `# Project\n<!-- factory-shared:start -->\nOther rules.\n<!-- factory-shared:end -->\n` });
  assert.throws(build(revision), { message: /AGENTS\.md/ });
});

test("release asset: refuses a source shared region whose bytes differ from AGENTS.md's although both decode to the same text", () => {
  // new behaviour: the region is certified byte for byte, never through a lossy text decoding.
  const start = '<!-- factory-shared:start -->\n';
  const end = '<!-- factory-shared:end -->\n';
  const replacement = Buffer.from([0xef, 0xbf, 0xbd, 0x0a]);
  const manifest = { canonical: 'zaingulel/fabraik', entries: [{ path: 'AGENTS.md', region: 'factory-shared', sha256: hash(replacement) }] };
  const revision = commitEntries(synthetic, [
    { path: '.agents/factory-manifest.json', mode: '100644', bytes: `${JSON.stringify(manifest, null, 2)}\n` },
    { path: 'docs/releases/v1.0.0.md', mode: '100644', bytes: NOTES },
    { path: 'AGENTS.md', mode: '100644', bytes: Buffer.concat([Buffer.from(`# Project\n${start}`), replacement, Buffer.from(end)]) },
    { path: 'src/AGENTS.md', mode: '100644', bytes: Buffer.concat([Buffer.from(start), Buffer.from([0x80, 0x0a]), Buffer.from(end)]) },
  ]);
  assert.throws(build(revision), { message: new RegExp(`^AGENTS\\.md at ${revision} holds a shared region that differs from its source src/AGENTS\\.md`) });
});

test('release asset: packages a matching non-ASCII shared region byte for byte', () => {
  // existing behaviour: a valid non-ASCII region is packaged as its exact bytes.
  const start = '<!-- factory-shared:start -->\n';
  const end = '<!-- factory-shared:end -->\n';
  const region = 'Caf\u00E9 rules \u2713.\n';
  const manifest = { canonical: 'zaingulel/fabraik', entries: [{ path: 'AGENTS.md', region: 'factory-shared', sha256: hash(region) }] };
  const revision = commitEntries(synthetic, [
    { path: '.agents/factory-manifest.json', mode: '100644', bytes: `${JSON.stringify(manifest, null, 2)}\n` },
    { path: 'docs/releases/v1.0.0.md', mode: '100644', bytes: NOTES },
    { path: 'AGENTS.md', mode: '100644', bytes: `# Project\n${start}${region}${end}Local tail.\n` },
    { path: 'src/AGENTS.md', mode: '100644', bytes: `${start}${region}${end}` },
  ]);
  const built = buildReleaseAsset({ root: synthetic, tag: 'v1.0.0', revision });
  assert.deepEqual(JSON.parse(built.bytes.toString('utf8')).files, [{ path: 'AGENTS.md', base64: Buffer.from(region).toString('base64') }]);
});

test('release asset: refuses an installed copy whose mode differs from its manifest-valid source', () => {
  const revision = hookRelease({ copy: { mode: '100644', bytes: HOOK } });
  assert.throws(build(revision), { message: new RegExp(`^\\.githooks/fixture at ${revision} has mode 100644`) });
});
