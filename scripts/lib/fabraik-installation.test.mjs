// Synthetic immutable releases at the gh boundary; no test contacts GitHub.
// Compaction tables add small Git fixtures and trusted parser loads; the CLI wire adds one refusal subprocess.
// Standalone extraction adds nine small Git fixtures, three CLI launches and synthetic release reads.
import { test } from 'node:test';
import childProcess, { spawnSync } from 'node:child_process';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import fs, { cpSync, readlinkSync, realpathSync, chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, lstatSync, linkSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gitEnvironment, readManifest, recordIndexModes, renderSettings, REGION_START, REGION_END } from './factory-sync.mjs';
import { isGreptilePath, isHerdrPath } from './runtimes.mjs';
import { FORMAT_PAGES, STARTER_MARKER } from './init-documents.mjs';
import { starterIgnore, starterLanePolicy } from './init-project-files.mjs';
import { validateAnswers } from './init-answers.mjs';
import { sourcePath } from './factory-commit.mjs';
import { CARRIED_PATHS } from './init.mjs';
import { ROUTING_FIELD, ROUTING_OPTIONS, STATUS_OPTIONS } from './board-config.mjs';
import { installFakeGh } from './fake-gh.mjs';
import { releaseFetchPreload, releaseReplies } from '../integration/init-fixture.mjs';
import { sheetLayout, writeSheetStock } from './fabraik-herdr-sheet-fixture.mjs';
import { shortAlias, shortNameOf } from './board-toolkit-copy.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';

const hash = (data) => createHash('sha256').update(data).digest('hex');
const CANONICAL = 'zaingulel/fabraik';
const TAG = '0.1.0-fixture.1';
const REGION = 'Shared rules.\n';
const HOOK = 'console.log("fixture");\n';

/**
 * Answers exactly the two attestation forms for a tag in `attested` (tag to the SHA-256 of its release bytes) and refuses every
 * other call. The commit it attests is `attested['@commits'][tag]`, the real commit of a tag a git copy carries, and a placeholder
 * where no copy is behind the release. It names only `readFileSync`, `createHash` and `isAbsolute`, so a child-process stand-in can embed its source.
 * @param {string[]} args @param {Record<string, any>} attested any because it also holds the reserved `@commits` map of tag to commit @param {string} canonical
 */
function attestationReply(args, attested, canonical) {
  const [command, form, tag] = args;
  const repo = ['--repo', 'github.com/' + canonical];
  const is = (expected) => args.length === expected.length && expected.every((part, index) => part === args[index]);
  if (command === 'release' && Object.hasOwn(attested, tag)) {
    if (form === 'verify' && is(['release', 'verify', tag, ...repo, '--format', 'json'])) {
      return JSON.stringify({ attestation: {}, verificationResult: { statement: { subject: [{ uri: 'pkg:github/' + canonical + '@' + tag, digest: { sha1: attested['@commits']?.[tag] ?? 'a'.repeat(40) } }] } } });
    }
    if (form === 'verify-asset' && is(['release', 'verify-asset', tag, args[3], ...repo]) && isAbsolute(args[3]) && /[\\/]fabraik-release\.json$/.test(args[3])) {
      if (createHash('sha256').update(readFileSync(args[3])).digest('hex') !== attested[tag]) throw new Error('asset digest differs from the attested digest');
      return '';
    }
  }
  throw new Error('unexpected release attestation call: ' + args.join(' '));
}
// The embedded form of attestationReply for a fake gh script.
const ATTESTATION_SOURCE = `(() => {
  const { readFileSync } = require('node:fs'); const { createHash } = require('node:crypto'); const { isAbsolute } = require('node:path');
  return ${attestationReply};
})()`;
// The attestation answer of a fake gh script: stdout for a verified call, a refusal with exit status 2 otherwise.
const wireAttestation = `const attest = ${ATTESTATION_SOURCE};
const attestRelease = (args) => {
  try { process.stdout.write(attest(args, JSON.parse(process.env.FAKE_ATTESTED), process.env.FAKE_CANONICAL || ${JSON.stringify(CANONICAL)})); } catch (error) { process.stderr.write(error.message); process.exitCode = 2; }
};`;
/** The recorded form of a call, its asset file replaced by <asset>. @param {string[]} args */
const normalizedCall = (args) => args[0] === 'release' && args[1] === 'verify-asset' ? args.map((arg, index) => index === 3 ? '<asset>' : arg) : args;
/** Each release tag a reply set serves, with the SHA-256 of the asset bytes it serves for it. @param {Record<string, string | Buffer>} replies */
function attestedDigests(replies) {
  const prefix = `repos/${CANONICAL}/releases/`;
  const digests = {};
  for (const [endpoint, reply] of Object.entries(replies)) {
    if (!endpoint.startsWith(prefix + 'tags/')) continue;
    try { digests[endpoint.slice(prefix.length + 5)] = hash(replies[`${prefix}assets/${JSON.parse(String(reply)).assets[0].id}`]); } catch { /* an unreadable release is refused by the read itself */ }
  }
  return digests;
}
const DEFAULT_CODEX_CONFIG_MODE = process.platform === 'win32' ? 0o100666 : 0o100644;

/**
 * @typedef {{ path: string, sha256: string, region?: string, executable?: boolean }} FixtureEntry
 * @typedef {{ format: number, tag: string, renderer: number, decisions: string[], requiredSettings: string[], adoptable?: string[], manifest: { canonical: string, entries: FixtureEntry[] }, files: { path: string, base64: string }[] }} FixturePayload
 * @typedef {{ id: number, url: string, tag_name: string, draft: boolean, prerelease: boolean, immutable: boolean, published_at: string | null, assets: { id: number, url: string, name: string, state: string, size: number, digest: string }[] }} FixtureMetadata
 * @typedef {{ payload: FixturePayload, bytes: string, metadata: FixtureMetadata }} Fixture
 * @typedef {{ version: number, seats: { codex?: { builder?: { model: string } } }, [key: string]: unknown }} FixtureSettings
 */
/** @param {(payload: FixturePayload) => void} [change] @returns {Fixture} */
function releaseFixture(change = () => {}) {
  /** @type {FixturePayload} */
  const payload = { format: 1, tag: TAG, renderer: 1, decisions: ['Keep customer files.'], requiredSettings: [], manifest: { canonical: CANONICAL, entries: [
    { path: 'AGENTS.md', region: 'factory-shared', sha256: hash(REGION) },
    { path: '.githooks/fixture', executable: true, sha256: hash(HOOK) },
  ] }, files: [{ path: 'AGENTS.md', base64: Buffer.from(REGION).toString('base64') }, { path: '.githooks/fixture', base64: Buffer.from(HOOK).toString('base64') }] };
  change(payload);
  const bytes = JSON.stringify(payload);
  const metadata = { id: 10, url: `https://api.github.com/repos/${CANONICAL}/releases/10`, tag_name: TAG, draft: false, prerelease: true, immutable: true, published_at: '2026-01-01T00:00:00Z',
    assets: [{ id: 100, url: `https://api.github.com/repos/${CANONICAL}/releases/assets/100`, name: 'fabraik-release.json', state: 'uploaded', size: Buffer.byteLength(bytes), digest: `sha256:${hash(bytes)}` }] };
  return { payload, bytes, metadata };
}
function transport(fixture, commit) {
  const calls = [];
  const exec = (args) => {
    calls.push(args);
    if (args[0] === 'release') return attestationReply(args, { [fixture.metadata.tag_name]: hash(fixture.bytes), '@commits': { [fixture.metadata.tag_name]: commit } }, CANONICAL);
    assert.equal(args[0], 'api');
    assert.ok(args.includes('github.com'));
    assert.ok(args.includes('GET'));
    assert.ok(args.includes('X-GitHub-Api-Version: 2026-03-10'));
    const endpoint = args[1];
    if (endpoint === `repos/${CANONICAL}/releases/tags/${TAG}`) return JSON.stringify(fixture.metadata);
    if (endpoint === `repos/${CANONICAL}/releases/assets/100`) return fixture.bytes;
    throw new Error(`unexpected gh invocation: ${args.join(' ')}`);
  };
  return { calls, exec };
}

test('ANTI-REGRESSION: a release that claims a pack page under docs/packs is refused as a customer-owned release path', async () => {
  const { loadRelease } = await import('./fabraik-release.mjs');
  for (const path of ['docs/packs/python.md', 'docs/packs/ui-web.md']) {
    const claimed = releaseFixture((payload) => {
      payload.manifest.entries[1].path = path;
      payload.files[1].path = path;
    });
    await assert.rejects(loadRelease({ tag: TAG, exec: transport(claimed).exec }), new RegExp(`customer-owned release path "${path.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}"`));
  }
});

test('release input is verified before release-derived target-entry access', async () => {
  const { loadRelease } = await import('./fabraik-release.mjs');
  const valid = releaseFixture();
  const { exec, calls } = transport(valid);
  const loaded = await loadRelease({ tag: TAG, exec });
  assert.equal(loaded.manifest.canonical, CANONICAL);
  assert.equal(loaded.metadata.digest, valid.metadata.assets[0].digest);
  assert.deepEqual([...loaded.files.keys()], ['AGENTS.md', '.githooks/fixture']);
  assert.equal(loaded.files.get('AGENTS.md').toString(), REGION);
  assert.equal(calls.length, 4);
  // Matching entry/file paths and the original valid hash isolate the customer-ownership refusal.
  const customerConfig = releaseFixture((payload) => {
    payload.manifest.entries[1].path = '.codex/config.toml';
    payload.files[1].path = '.codex/config.toml';
  });
  await assert.rejects(loadRelease({ tag: TAG, exec: transport(customerConfig).exec }), /customer-owned release path "\.codex\/config\.toml"/);
  const changes = [
    (p) => { p.manifest.canonical = 'hostile/repository'; },
    (p) => { p.manifest.entries[1].path = '../outside'; },
    (p) => { p.manifest.entries.push({ ...p.manifest.entries[0] }); },
    (p) => { p.manifest.entries[1].path = 'agents.md'; },
    (p) => { p.manifest.entries[1].path = 'AGENTS.md/child'; },
    (p) => { p.manifest.entries[1].path = '.agents/factory-settings.json'; },
    (p) => { p.manifest.entries[1].path = '.agents/factory-manifest.json'; },
    (p) => { p.manifest.entries[1].path = 'docs/CODING-STANDARDS.md'; },
    (p) => { p.manifest.entries[1].path = 'scripts/lib/doc-lint.mjs'; p.files[1].path = 'scripts/lib/doc-lint.mjs'; },
    ...['scripts/doc-lint.mjs', 'scripts/lib/doc-lint.test.mjs', 'scripts/lib/lint-config.mjs'].map((path) => (p) => { p.manifest.entries[1].path = path; p.files[1].path = path; }),
    (p) => { p.manifest.entries[1].path = 'CON'; },
    (p) => { p.manifest.entries[1].executable = false; },
    (p) => { delete p.manifest.entries[0].region; },
    (p) => { p.files[1].base64 += '\n'; },
    (p) => { p.files.pop(); },
    (p) => { p.files[1].base64 = Buffer.from('changed').toString('base64'); },
    (p) => { p.files[0].base64 = '/w=='; p.manifest.entries[0].sha256 = hash(Buffer.from([255])); },
    (p) => { p.renderer = 2; },
    (p) => { p.requiredSettings = ['unknown']; },
    (p) => { p.requiredSettings = ['docSweep']; },
    (p) => { p.decisions = ['']; },
  ];
  for (const change of changes) await assert.rejects(loadRelease({ tag: TAG, exec: transport(releaseFixture(change)).exec }));
  for (const change of [
    (f) => { f.bytes = f.bytes.replace('Keep customer files.', 'Fake customer files.'); },
    (f) => { f.bytes += ' '; },
    (f) => { f.bytes = '{'; f.metadata.assets[0].digest = `sha256:${hash(f.bytes)}`; f.metadata.assets[0].size = 1; },
    (f) => { f.metadata.immutable = false; },
    (f) => { f.metadata.draft = true; },
    (f) => { f.metadata.assets[0].digest = null; },
    (f) => { f.metadata.assets.push({ ...f.metadata.assets[0] }); },
    (f) => { f.metadata.assets[0].size += 1; },
  ]) {
    const fixture = releaseFixture(); change(fixture);
    await assert.rejects(loadRelease({ tag: TAG, exec: transport(fixture).exec }));
  }
  // The retired docSweep is outside REQUIRABLE_SETTINGS, so a release that requires it is refused whole.
  const retired = releaseFixture((p) => { p.requiredSettings = ['docSweep']; });
  await assert.rejects(loadRelease({ tag: TAG, exec: transport(retired).exec }), /invalid release tag, decisions or required settings; use a newer Fabraik distribution/);
  await assert.rejects(loadRelease({ tag: '../bad', exec: () => assert.fail('invalid tag reached gh') }));
  const { runCheck } = await import('./fabraik-check.mjs');
  const { runUpdate } = await import('./fabraik-update.mjs');
  const { runHerdr } = await import('./fabraik-herdr.mjs');
  const target = join(tmpdir(), 'fabraik-absent-malformed-release-target');
  assert.equal(lstatSync(target, { throwIfNoEntry: false }), undefined);
  const external = () => assert.fail('Malformed release tag reached external work');
  for (const call of [
    (log) => runCheck({ target, from: '../bad', exec: external, log }),
    (log) => runUpdate({ target, tag: '../bad', exec: external, log }),
    (log) => runUpdate({ target, tag: TAG, from: '../bad', exec: external, log }),
    (log) => runHerdr({ run: herdrAppFake().run, tag: '../bad', repositories: [], env: { HERDR_APP_HOME: target }, exec: external, log }),
  ]) {
    const lines = [];
    assert.equal(await call((line) => lines.push(line)), 2);
    assert.match(lines.join('\n'), /^usage:/);
  }
});

const STARTERS = ['AGENTS.md', '.agents/REPOSITORY.md', 'GLOSSARY.md', 'docs/ISSUE-TRACKER.md', 'docs/CODING-STANDARDS.md', 'docs/TESTING-STRATEGY.md', 'docs/DESIGN-SYSTEM.md'];
function installation(t) {
  const target = mkdtempSync(join(tmpdir(), 'fabraik-check-'));
  t.after(() => rmSync(target, { recursive: true, force: true }));
  const env = { ...gitEnvironment(), GIT_CONFIG_GLOBAL: join(target, 'absent-config'), GIT_CONFIG_NOSYSTEM: '1' };
  const git = spawnSync('git', ['init', '--quiet', target], { encoding: 'utf8', env });
  assert.equal(git.status, 0, git.stderr);
  // Full-tree snapshots require no asynchronous Git housekeeping.
  gitAt(target, 'config', '--local', 'maintenance.auto', 'false');
  const put = (path, data) => { mkdirSync(dirname(join(target, path)), { recursive: true }); writeFileSync(join(target, path), data); };
  const fixture = releaseFixture();
  const receipt = { tag: TAG, id: 10, assetId: 100, digest: fixture.metadata.assets[0].digest };
  put('AGENTS.md', `# Customer\n${REGION_START}\n${REGION}${REGION_END}\nCustomer rules.\n`);
  put('.githooks/fixture', HOOK); chmodSync(join(target, '.githooks/fixture'), 0o755);
  for (const path of STARTERS.slice(1)) put(path, '# Completed customer document\n');
  put('.agents/factory-manifest.json', JSON.stringify({ ...fixture.payload.manifest, release: receipt }));
  recordIndexModes(target, fixture.payload.manifest.entries);
  return { target, put, fixture, receipt };
}
function snapshot(root) {
  const files = {};
  const walk = (path) => {
    for (const name of readdirSync(join(root, path)).sort()) {
      const relative = path ? `${path}/${name}` : name;
      const full = join(root, relative); const stat = lstatSync(full);
      if (stat.isDirectory()) walk(relative);
      else files[relative] = `${stat.mode}:${stat.isSymbolicLink() ? readlinkSync(full) : hash(readFileSync(full))}`;
    }
  };
  walk(''); return files;
}
const catalog = (fixture) => [[fixture.metadata], [
  { ...fixture.metadata, id: 11, url: `https://api.github.com/repos/${CANONICAL}/releases/11`, tag_name: '0.1.0-fixture.2', published_at: '2026-01-02T00:00:00Z' },
  { ...fixture.metadata, id: 12, url: `https://api.github.com/repos/${CANONICAL}/releases/12`, tag_name: 'v0.2.0', published_at: '2026-01-02T00:00:00Z', prerelease: false },
  { ...fixture.metadata, id: 13, url: `https://api.github.com/repos/${CANONICAL}/releases/13`, tag_name: '0.3.0', published_at: '2026-01-03T00:00:00Z', immutable: false },
]];
/** @param {Fixture} fixture @param {unknown} [pages] */
function checkTransport(fixture, pages = catalog(fixture)) {
  const base = transport(fixture);
  return (args) => {
    if (args[1] === `repos/${CANONICAL}/releases?per_page=100`) {
      assert.ok(args.includes('--paginate')); assert.ok(args.includes('--slurp'));
      if (pages instanceof Error) throw pages;
      return JSON.stringify(pages);
    }
    return base.exec(args);
  };
}

test('check reports all four categories with actionable evidence', async (t) => {
  const { runCheck } = await import('./fabraik-check.mjs');
  const { target, put, fixture } = installation(t);
  const fetchCalls = refuseFetch(t);
  put('.agents/REPOSITORY.md', `# Profile\n${STARTER_MARKER}\n`);
  put('.githooks/fixture', 'edited shared file\n');
  put('AGENTS.md', `# Customer\n${REGION_START}\n${REGION}${REGION_END}\n` + 'x'.repeat(29500));
  const before = snapshot(target); const lines = [];
  assert.equal(await runCheck({ target, exec: checkTransport(fixture), log: (line) => lines.push(line) }), 1);
  const output = lines.join('\n');
  for (const category of ['blanks:', 'drift:', 'lag:', 'manual:']) assert.match(output, new RegExp(`^${category}`, 'm'));
  assert.match(output, /REPOSITORY.md.*starter.*complete/i);
  assert.match(output, /fixture.*differs.*restore/i);
  assert.match(output, /2 published releases.*0\.1\.0-fixture\.1.*v0\.2\.0/);
  assert.match(output, /publication count/);
  assert.match(output, /shared region 14 bytes/);
  assert.match(output, /near.*32768.*default combined allowance.*shorten/i);
  assert.deepEqual(snapshot(target), before);
  // Real CLI wiring consumes these same immutable fixtures through the existing process seam.
  const fake = installFakeGh('fabraik-check-wire-', `const args = process.argv.slice(2); const replies = JSON.parse(process.env.REPLIES);
${wireAttestation}
if (args[0] === 'release') attestRelease(args); else if (!Object.hasOwn(replies, args[1])) { process.stderr.write('unexpected call'); process.exitCode = 2; } else process.stdout.write(replies[args[1]]);`);
  t.after(() => fake.cleanup());
  const { canonical } = fixture.payload.manifest;
  const releases = `repos/${canonical}/releases`;
  const replies = { [`${releases}/tags/${TAG}`]: JSON.stringify(fixture.metadata), [`${releases}/assets/100`]: fixture.bytes, [`${releases}?per_page=100`]: JSON.stringify(catalog(fixture)) };
  const cli = fileURLToPath(new URL('../fabraik.mjs', import.meta.url));
  const publicReplies = fake.newCallsFile();
  const wireFetchCalls = fake.newCallsFile();
  writeFileSync(publicReplies, '{}');
  writeFileSync(wireFetchCalls, '');
  const env = fake.env({ ...gitEnvironment(), FAKE_PUBLIC_RELEASE: publicReplies, FAKE_RELEASE_CALLS: wireFetchCalls, REPLIES: JSON.stringify(replies), FAKE_ATTESTED: JSON.stringify(attestedDigests(replies)) });
  const run = (...args) => spawnSync(process.execPath, [releaseFetchPreload, cli, 'check', ...args], { encoding: 'utf8', env });
  const wire = run('--target', target);
  assert.equal(wire.status, 1, wire.stdout + wire.stderr); assert.match(wire.stdout, /^lag: 2 published releases/m);
  assert.equal(wire.stderr, '');
  const repeated = run('--target', target, '--target', target);
  assert.equal(repeated.status, 2); assert.match(repeated.stderr, /^usage:/m); assert.equal(repeated.stdout, '');
  const dashed = run('--target=--x');
  assert.equal(dashed.status, 2); assert.match(dashed.stderr, /^usage:/m); assert.equal(dashed.stdout, '');
  const invalid = run('--target', target, '--from', '../bad');
  assert.equal(invalid.status, 2); assert.match(invalid.stderr, /^usage:/m); assert.equal(invalid.stdout, '');
  assert.equal(readFileSync(wireFetchCalls, 'utf8'), '');
  assert.deepEqual(snapshot(target), before);
  // Fully observed healthy zero and the exact manual warning/error boundaries.
  put('.agents/REPOSITORY.md', '# Complete profile\n'); put('.githooks/fixture', HOOK);
  const manual = `# Customer\n${REGION_START}\n${REGION}${REGION_END}\n`;
  for (const [size, status, phrase] of /** @type {[number, number, RegExp][]} */ ([[29491, 0, /below warning/], [29492, 1, /near/], [32768, 1, /at or above/]])) {
    put('AGENTS.md', manual + 'x'.repeat(size - Buffer.byteLength(manual)));
    const observed = [];
    assert.equal(await runCheck({ target, exec: checkTransport(fixture, [[fixture.metadata]]), log: (line) => observed.push(line) }), status);
    assert.match(observed.join('\n'), phrase);
  }
  // Forged local metadata cannot redefine what release-relative drift means.
  put('.agents/factory-manifest.json', JSON.stringify({ canonical: 'hostile/repository', entries: [], release: { tag: TAG, id: 10, assetId: 100, digest: fixture.metadata.assets[0].digest } }));
  const forged = [];
  const forgedCalls = [];
  const legacyDecoy = checkTransport(fixture);
  assert.equal(await runCheck({ target, exec: (args) => { forgedCalls.push(args); return legacyDecoy(args); }, log: (line) => forged.push(line) }), 4);
  assert.match(forged.join('\n'), /^drift:.*unavailable.*unsupported canonical release repository.*restore/m);
  assert.match(forged.join('\n'), /^lag: unavailable.*unsupported canonical release repository.*restore/m);
  assert.deepEqual(forgedCalls, []);
  assert.deepEqual(fetchCalls, []);
  // An extra entry under the trusted canonical is drift too, so no adopter file can join the released set.
  put('.agents/factory-manifest.json', JSON.stringify({ canonical: CANONICAL, entries: [...fixture.payload.manifest.entries, { path: 'customer/extra.txt', sha256: hash('extra') }], release: { tag: TAG, id: 10, assetId: 100, digest: fixture.metadata.assets[0].digest } }));
  const extra = [];
  assert.equal(await runCheck({ target, exec: checkTransport(fixture), log: (line) => extra.push(line) }), 1);
  assert.match(extra.join('\n'), /drift:.*manifest.*differs.*trusted release/i);
  // Hand-written rendering oracle: only this model value may differ from the release.
  const seatPath = '.codex/agents/builder.toml';
  const sharedSeat = 'model = "gpt-6.1-sol"\nmodel_reasoning_effort = "medium"\ndeveloper_instructions = """Build the approved plan."""\n';
  const renderedSeat = 'model = "gpt-6-luna"\nmodel_reasoning_effort = "medium"\ndeveloper_instructions = """Build the approved plan."""\n';
  const seatRelease = releaseFixture((payload) => {
    payload.manifest.entries.push({ path: seatPath, sha256: hash(sharedSeat) });
    payload.files.push({ path: seatPath, base64: Buffer.from(sharedSeat).toString('base64') });
  });
  const seatReceipt = { tag: TAG, id: 10, assetId: 100, digest: seatRelease.metadata.assets[0].digest };
  const manifest = { ...seatRelease.payload.manifest, release: seatReceipt, seatDefaults: { codex: { builder: { model: 'gpt-6.1-sol' } } } };
  put('AGENTS.md', manual); put(seatPath, renderedSeat);
  put('.agents/factory-settings.json', JSON.stringify({ version: 1, seats: { codex: { builder: { model: 'gpt-6-luna' } } } }));
  put('.agents/factory-manifest.json', JSON.stringify(manifest));
  const rendered = [];
  assert.equal(await runCheck({ target, exec: checkTransport(seatRelease, [[seatRelease.metadata]]), log: (line) => rendered.push(line) }), 0);
  assert.match(rendered.join('\n'), /^drift: healthy/m);
  manifest.seatDefaults.codex.builder.model = 'gpt-6-sol';
  put('.agents/factory-manifest.json', JSON.stringify(manifest));
  const forgedWitness = [];
  assert.equal(await runCheck({ target, exec: checkTransport(seatRelease, [[seatRelease.metadata]]), log: (line) => forgedWitness.push(line) }), 1);
  assert.match(forgedWitness.join('\n'), /seatDefaults differs from trusted rendering witnesses/);
});

test('check judges a documentation format page wherever the page exists', async (t) => {
  const { runCheck } = await import('./fabraik-check.mjs');
  const { target, put, fixture } = installation(t);
  for (const path of ['docs/ARCHITECTURE.md', 'docs/TOURS.md']) put(path, '# Completed customer document\n');
  put('docs/DIAGRAMS.md', `# Diagrams\n${STARTER_MARKER}\n`);
  put('docs/THREAT-MODEL.md', `# Threat model\n${STARTER_MARKER}\n`);
  // The retired docSweep false no longer turns the format-page judgment off.
  put('.agents/factory-settings.json', '{"version":1,"docSweep":false,"seats":{}}');
  const run = async () => {
    const lines = [];
    const status = await runCheck({ target, exec: checkTransport(fixture, [[fixture.metadata]]), log: (line) => lines.push(line) });
    return { status, blanks: lines.filter((line) => line.startsWith('blanks:')).join('\n') };
  };
  const removePages = () => { for (const path of FORMAT_PAGES) rmSync(join(target, path), { force: true }); };
  // The two blank pages are reported and the completed pages are not.
  let seen = await run();
  assert.equal(seen.status, 1);
  assert.match(seen.blanks, /^blanks: "docs\/DIAGRAMS\.md" is still a blank starter; complete/);
  assert.match(seen.blanks, /^blanks: "docs\/THREAT-MODEL\.md" is still a blank starter; complete/m);
  assert.doesNotMatch(seen.blanks, /ARCHITECTURE|TOURS/);
  // A blank threat model alone still fails the check.
  put('docs/DIAGRAMS.md', '# Completed customer document\n');
  seen = await run();
  assert.equal(seen.status, 1);
  assert.match(seen.blanks, /^blanks: "docs\/THREAT-MODEL\.md" is still a blank starter; complete/);
  // An absent page is not a blank and does not make the check unavailable.
  removePages();
  seen = await run();
  assert.equal(seen.status, 0);
  assert.match(seen.blanks, /^blanks: healthy/);
  // A completed page is healthy.
  put('docs/DIAGRAMS.md', '# Completed customer document\n');
  put('docs/THREAT-MODEL.md', '# Completed customer document\n');
  seen = await run();
  assert.equal(seen.status, 0);
  assert.match(seen.blanks, /^blanks: healthy/);
  // A dangling link at a page's path is an entry, not an absent page: it is reported unavailable, never skipped as healthy.
  rmSync(join(target, 'docs/DIAGRAMS.md'));
  symlinkSync(join(target, 'docs/MISSING-TARGET.md'), join(target, 'docs/DIAGRAMS.md'));
  rmSync(join(target, 'docs/THREAT-MODEL.md'));
  symlinkSync(join(target, 'docs/MISSING-TARGET.md'), join(target, 'docs/THREAT-MODEL.md'));
  seen = await run();
  assert.equal(seen.status, 4);
  assert.match(seen.blanks, /^blanks: "docs\/DIAGRAMS\.md" missing or unreadable \(.*not a regular file.*\); restore or complete this customer-owned document/);
  assert.match(seen.blanks, /^blanks: "docs\/THREAT-MODEL\.md" missing or unreadable \(.*not a regular file.*\); restore or complete this customer-owned document/m);
  assert.doesNotMatch(seen.blanks, /healthy/);
  rmSync(join(target, 'docs/DIAGRAMS.md'));
  put('docs/DIAGRAMS.md', '# Completed customer document\n');
  rmSync(join(target, 'docs/THREAT-MODEL.md'));
  put('docs/THREAT-MODEL.md', '# Completed customer document\n');
  // A page that cannot be inspected is reported under its own path with the true cause, never blamed on the settings file.
  renameSync(join(target, 'docs'), join(target, 'docs-aside'));
  writeFileSync(join(target, 'docs'), 'not a directory\n');
  seen = await run();
  rmSync(join(target, 'docs'));
  renameSync(join(target, 'docs-aside'), join(target, 'docs'));
  assert.equal(seen.status, 4);
  assert.match(seen.blanks, /^blanks: "docs\/ARCHITECTURE\.md" missing or unreadable \(.*(ENOTDIR|not a directory).*\); restore or complete this customer-owned document/m);
  assert.match(seen.blanks, /^blanks: "docs\/TOURS\.md" missing or unreadable \(.*(ENOTDIR|not a directory).*\); restore or complete this customer-owned document/m);
  assert.match(seen.blanks, /^blanks: "docs\/DIAGRAMS\.md" missing or unreadable \(.*(ENOTDIR|not a directory).*\); restore or complete this customer-owned document/m);
  assert.match(seen.blanks, /^blanks: "docs\/THREAT-MODEL\.md" missing or unreadable \(.*(ENOTDIR|not a directory).*\); restore or complete this customer-owned document/m);
  assert.doesNotMatch(seen.blanks, /factory-settings|could not be judged/);
});

test('check never reports unavailable release lag as zero', async (t) => {
  const { runCheck } = await import('./fabraik-check.mjs');
  const { target, put, fixture, receipt } = installation(t);
  const before = snapshot(target);
  const badCatalogs = [new Error('GitHub unavailable\u0085'), {}, [], [null], [[{ ...fixture.metadata, published_at: null }]], [[{ ...fixture.metadata, id: 11, url: `https://api.github.com/repos/${CANONICAL}/releases/11`, tag_name: '0.2.0' }]], [[fixture.metadata, fixture.metadata]]];
  for (const pages of badCatalogs) {
    const lines = [];
    assert.equal(await runCheck({ target, exec: checkTransport(fixture, pages), log: (line) => lines.push(line) }), 4);
    const output = lines.join('\n');
    assert.match(output, /^lag: unavailable.*retry/m);
    assert.doesNotMatch(output, /^lag: 0/m);
    if (pages instanceof Error) {
      assert.ok(output.includes('\\u0085'), 'the C1 control must be printed as an escaped sequence');
      assert.ok(!output.includes('\u0085'), 'raw C1 controls must not reach the terminal');
    }
    for (const category of ['blanks:', 'drift:', 'lag:', 'manual:']) assert.match(output, new RegExp(`^${category}`, 'm'));
    assert.deepEqual(snapshot(target), before);
  }
  // Bootstrap is explicit, never guessed from a manifest hash or syncedFrom.
  put('.agents/factory-manifest.json', JSON.stringify({ ...fixture.payload.manifest, syncedFrom: 'a'.repeat(40) }));
  let lines = [];
  assert.equal(await runCheck({ target, exec: () => assert.fail('missing baseline reached GitHub'), log: (line) => lines.push(line) }), 4);
  assert.match(lines.join('\n'), /local manifest-relative observations only/);
  assert.match(lines.join('\n'), /lag: unavailable.*--from TAG/);
  lines = [];
  assert.equal(await runCheck({ target, from: TAG, exec: checkTransport(fixture, [[fixture.metadata]]), log: (line) => lines.push(line) }), 0);
  assert.match(lines.join('\n'), /^lag: 0 published releases/m);
  for (const record of [{ ...receipt, id: 0 }, { ...receipt, digest: 'bad' }, { ...receipt, assetId: 101 }]) {
    put('.agents/factory-manifest.json', JSON.stringify({ ...fixture.payload.manifest, release: record }));
    lines = [];
    assert.equal(await runCheck({ target, exec: checkTransport(fixture), log: (line) => lines.push(line) }), 4);
    assert.match(lines.join('\n'), /^lag: unavailable/m);
  }
  put('.agents/factory-manifest.json', JSON.stringify({ ...fixture.payload.manifest, release: receipt }));
  lines = [];
  assert.equal(await runCheck({ target, from: '0.2.0', exec: () => assert.fail('conflicting --from reached GitHub'), log: (line) => lines.push(line) }), 4);
  assert.match(lines.join('\n'), /disagrees/);
  // Corrupt JSON and symlinked receipts are refused without reading the link destination.
  put('.agents/factory-manifest.json', '{');
  lines = [];
  assert.equal(await runCheck({ target, exec: () => assert.fail('corrupt manifest reached GitHub'), log: (line) => lines.push(line) }), 4);
  assert.match(lines.join('\n'), /not valid JSON/);
  rmSync(join(target, '.agents/factory-manifest.json'));
  symlinkSync(join(target, '.agents/REPOSITORY.md'), join(target, '.agents/factory-manifest.json'));
  lines = [];
  assert.equal(await runCheck({ target, exec: () => assert.fail('symlinked receipt reached GitHub'), log: (line) => lines.push(line) }), 4);
  assert.match(lines.join('\n'), /not a regular file/);
  rmSync(join(target, '.agents/factory-manifest.json'));
  put('.agents/factory-manifest.json', JSON.stringify({ ...fixture.payload.manifest, release: receipt }));
  // Unreadable category inputs do not erase the other category reports.
  rmSync(join(target, 'GLOSSARY.md')); mkdirSync(join(target, 'GLOSSARY.md'));
  put('.agents/factory-settings.json', '{');
  lines = [];
  assert.equal(await runCheck({ target, exec: checkTransport(fixture), log: (line) => lines.push(line) }), 4);
  assert.match(lines.join('\n'), /blanks:.*GLOSSARY.*unreadable.*restore/);
  assert.match(lines.join('\n'), /drift: unavailable.*settings.*not valid JSON/);
  assert.match(lines.join('\n'), /^lag: 2/m);
  assert.match(lines.join('\n'), /^manual: root/m);
  rmSync(join(target, '.agents/factory-settings.json'));
  symlinkSync(join(target, '.agents/REPOSITORY.md'), join(target, '.agents/factory-settings.json'));
  lines = [];
  assert.equal(await runCheck({ target, exec: checkTransport(fixture), log: (line) => lines.push(line) }), 4);
  assert.match(lines.join('\n'), /drift: unavailable.*not a regular file/);
  rmSync(join(target, '.agents/factory-settings.json'));
  rmSync(join(target, '.githooks/fixture')); rmSync(join(target, '.githooks'), { recursive: true });
  symlinkSync(join(target, 'docs'), join(target, '.githooks'));
  lines = [];
  assert.equal(await runCheck({ target, exec: checkTransport(fixture), log: (line) => lines.push(line) }), 4);
  assert.match(lines.join('\n'), /drift: unavailable.*parent.*symlink/);
});


const NEXT_TAG = '0.1.0-fixture.2';
const SEAT_PATH = '.codex/agents/builder.toml';
const OLD_SEAT = 'model = "gpt-6.1-sol"\nmodel_reasoning_effort = "medium"\ndeveloper_instructions = """Build the approved plan."""\n';
const NEW_SEAT = 'model = "gpt-6-sol"\nmodel_reasoning_effort = "medium"\ndeveloper_instructions = """Build only the approved plan."""\n';
const OLD_RENDERED = 'model = "gpt-6-luna"\nmodel_reasoning_effort = "medium"\ndeveloper_instructions = """Build the approved plan."""\n';
const NEW_RENDERED = 'model = "gpt-6-luna"\nmodel_reasoning_effort = "medium"\ndeveloper_instructions = """Build only the approved plan."""\n';
const NEW_HOOK = 'console.log("next fixture");\n';
const SETTINGS_PATH = '.agents/factory-settings.json';
const MANIFEST_PATH = '.agents/factory-manifest.json';
/**
 * A given `adoptable` makes the release format 2; `canonical` names the repository of its manifest and metadata URLs.
 * @param {string} tag @param {Record<string, string | Buffer>} files @param {string[]} [requiredSettings]
 * @param {{ adoptable?: string[], id?: number, publishedAt?: string, canonical?: string }} [release] @returns {Fixture}
 */
function versionFixture(tag, files, requiredSettings = [], { adoptable, id, publishedAt, canonical = CANONICAL } = {}) {
  /** @type {FixturePayload} */
  const payload = { format: adoptable === undefined ? 1 : 2, tag, renderer: 1, decisions: ['Review shared hook changes.', 'Keep customer files.'], requiredSettings, ...(adoptable === undefined ? {} : { adoptable }),
    manifest: { canonical, entries: Object.entries(files).map(([path, data]) => ({ path, sha256: hash(data), ...(path === 'AGENTS.md' ? { region: 'factory-shared' } : path.startsWith('.githooks/') ? { executable: true } : {}) })) },
    files: Object.entries(files).map(([path, data]) => ({ path, base64: Buffer.from(data).toString('base64') })) };
  const bytes = JSON.stringify(payload); const newer = tag === NEXT_TAG;
  const releaseId = id ?? (newer ? 20 : 10);
  const assetId = releaseId * 10;
  const metadata = { id: releaseId, url: `https://api.github.com/repos/${canonical}/releases/${releaseId}`, tag_name: tag, immutable: true, draft: false, prerelease: true, published_at: publishedAt ?? (newer ? '2026-01-02T00:00:00Z' : '2026-01-01T00:00:00Z'),
    assets: [{ id: assetId, url: `https://api.github.com/repos/${canonical}/releases/assets/${assetId}`, name: 'fabraik-release.json', state: 'uploaded', size: Buffer.byteLength(bytes), digest: `sha256:${hash(bytes)}` }] };
  return { payload, bytes, metadata };
}
/** The tag and asset replies of each fixture in `fixtures`, and a one-page release catalog of the metadata in `catalog`. @param {{ payload: FixturePayload, bytes: string, metadata: FixtureMetadata }[]} fixtures @param {{ metadata: object }[]} [catalog] */
function catalogReplies(fixtures, catalog = fixtures) {
  return Object.fromEntries(fixtures.flatMap((fixture) => [[`repos/${CANONICAL}/releases/tags/${fixture.payload.tag}`, JSON.stringify(fixture.metadata)], [`repos/${CANONICAL}/releases/assets/${fixture.metadata.assets[0].id}`, fixture.bytes]]).concat([[`repos/${CANONICAL}/releases?per_page=100`, JSON.stringify([catalog.map(({ metadata }) => metadata)])]]));
}
function updateReplies(previous, next) {
  return catalogReplies([previous, next]);
}
function fixtureExec(replies) {
  return (args) => {
    if (args[0] === 'release') return attestationReply(args, attestedDigests(replies), CANONICAL);
    assert.equal(args[0], 'api'); assert.ok(args.includes('github.com')); assert.ok(args.includes('GET'));
    assert.ok(args.includes('X-GitHub-Api-Version: 2026-03-10'));
    assert.ok(Object.hasOwn(replies, args[1]), `unexpected gh call ${args[1]}`); return replies[args[1]];
  };
}
/** Records each call's path in `paths` for one invocation, delegating to `exec`. */
function recordingExec(exec, paths) {
  return (args) => { paths.push(args[1]); return exec(args); };
}
function gitAt(target, ...args) {
  const run = spawnSync('git', ['-C', target, ...args], { encoding: 'utf8', env: { ...gitEnvironment(), GIT_OPTIONAL_LOCKS: '0', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(target, 'absent-global-config') } });
  assert.equal(run.status, 0, run.stderr); return run.stdout;
}
function commitFixture(target) {
  gitAt(target, 'add', '--all'); gitAt(target, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'core.hooksPath=/dev/null', 'commit', '--quiet', '-m', 'fixture');
}
/** @param {import('node:test').TestContext} t @param {{ settings?: FixtureSettings | null, requiredSettings?: string[], extra?: Record<string, string | Buffer>, added?: Record<string, string | Buffer>, nextRelease?: { adoptable?: string[], id?: number, publishedAt?: string }, canonical?: string }} [options] */
function updateInstallation(t, { settings = { version: 1, seats: { codex: { builder: { model: 'gpt-6-luna' } } } }, requiredSettings = [], extra = {}, added = {}, nextRelease = {}, canonical = CANONICAL } = {}) {
  const base = installation(t);
  // `extra` reaches both releases and the installation; `added` only the next release.
  const oldFiles = { 'AGENTS.md': REGION, '.githooks/fixture': HOOK, [SEAT_PATH]: OLD_SEAT, 'shared/retired.txt': 'Retired shared bytes.\n', ...extra };
  const newFiles = { 'AGENTS.md': 'Next shared rules.\n', '.githooks/fixture': NEW_HOOK, [SEAT_PATH]: NEW_SEAT, 'shared/new.txt': 'New shared bytes.\n', ...extra, ...added };
  const previous = versionFixture(TAG, oldFiles, [], { canonical }); const next = versionFixture(NEXT_TAG, newFiles, requiredSettings, { ...nextRelease, canonical });
  const receipt = { tag: TAG, id: 10, assetId: 100, digest: previous.metadata.assets[0].digest };
  base.put('AGENTS.md', `# Adopter synthetic fixture\n${REGION_START}\n${REGION}${REGION_END}\nAdopter product tail.\n`);
  base.put('.agents/REPOSITORY.md', '# Adopter synthetic profile\nAdopter calculates fixture metrics.\n');
  base.put('scripts/lib/board-config.mjs', 'export const fixtureBoard = 42;\n');
  base.put('package.json', '{"name":"synthetic-adopter","private":true}\n');
  for (const [path, data] of Object.entries(oldFiles)) if (path !== 'AGENTS.md' && !(isGreptilePath(path) || isHerdrPath(path))) base.put(path, path === SEAT_PATH && settings?.seats?.codex?.builder ? OLD_RENDERED : data);
  if (settings) base.put(SETTINGS_PATH, JSON.stringify(settings));
  base.put(MANIFEST_PATH, JSON.stringify({ ...previous.payload.manifest, release: receipt, ...(settings?.seats?.codex?.builder ? { seatDefaults: { codex: { builder: { model: 'gpt-6.1-sol' } } } } : {}) }));
  commitFixture(base.target); base.put('customer.txt', 'Dirty customer sentinel.\n');
  return { ...base, previous, next, replies: updateReplies(previous, next) };
}
function customerSnapshot(target) {
  return Object.fromEntries(Object.entries(snapshot(target)).filter(([path]) => !path.startsWith('.git/') && ![MANIFEST_PATH, SEAT_PATH, '.githooks/fixture', 'AGENTS.md'].includes(path) && !path.startsWith('shared/')));
}

// new behaviour: a --target spelt by its Windows 8.3 short name is the same worktree root as its long spelling, the
// long-path run of the same fixture is the oracle, and a subfolder named by its short name is still refused.
const ONLY_WINDOWS = { skip: process.platform !== 'win32' && 'only Windows gives a folder an 8.3 short name' };
test('short name: check reads a --target named by its Windows short name as the worktree root', ONLY_WINDOWS, async (t) => {
  const { runCheck } = await import('./fabraik-check.mjs');
  const { target, fixture } = installation(t);
  const long = realpathSync.native(target);
  const alias = shortAlias(t, long);
  if (alias === undefined) return;
  const check = async (path) => {
    const lines = [];
    const status = await runCheck({ target: path, exec: checkTransport(fixture), log: (line) => lines.push(line) });
    return { status, lines };
  };
  const byLong = await check(long);
  assert.doesNotMatch(byLong.lines.join('\n'), /git-worktree root/);
  assert.deepEqual(await check(alias), byLong);
  const subfolder = await check(shortNameOf(join(long, '.agents')));
  assert.equal(subfolder.status, 4, subfolder.lines.join('\n'));
  assert.match(subfolder.lines.join('\n'), /target is not a git-worktree root/);
});

test('short name: update reads a --target named by its Windows short name as the worktree root', ONLY_WINDOWS, async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const { target, fixture } = installation(t);
  rmSync(join(target, MANIFEST_PATH));
  const long = realpathSync.native(target);
  const alias = shortAlias(t, long);
  if (alias === undefined) return;
  const update = async (path) => {
    const lines = [];
    const status = await runUpdate({ target: path, tag: TAG, exec: transport(fixture).exec, log: (line) => lines.push(line) });
    return { status, output: lines.join('\n') };
  };
  const byLong = await update(long);
  const byAlias = await update(alias);
  assert.equal(byAlias.status, byLong.status, byAlias.output);
  assert.match(byLong.output, /missing installed manifest/);
  assert.match(byAlias.output, /missing installed manifest/);
  assert.match((await update(shortNameOf(join(long, '.agents')))).output, /target must be a git-worktree root/);
});

// new behaviour: this fixture needs a real 8.3 home, independently of the review-pair command fixtures.
test('short name: the native review verifier accepts its Windows home alias and refuses a different root', ONLY_WINDOWS, (t) => {
  const scratch = mkdtempSync(join(tmpdir(), 'fabraik-native-review-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const home = join(realpathSync.native(scratch), 'native-review-fixture-home');
  const codexHome = join(home, '.codex');
  mkdirSync(codexHome, { recursive: true });
  const alias = shortAlias(t, home);
  if (alias === undefined) return;
  assert.notEqual(basename(alias).toLowerCase(), basename(home).toLowerCase());
  assert.equal(realpathSync.native(alias), home);

  const launchedAt = '2026-07-01T10:00:00.000Z';
  const exitedAt = '2026-07-01T10:00:01.000Z';
  const timestamp = '2026-07-01T10:00:00.500Z';
  const launcherId = '019f1d1f-06f4-7000-8000-000000000001';
  const childId = '019f1d1f-06f4-7000-8000-000000000002';
  const seat = 'reviewer';
  const agentPath = '/root/fixture';
  const requested = { model: 'fixture-model', effort: 'high' };
  const message = 'Synthetic review result.';
  const review = `${message}\n`;
  const input = { seat, threadIds: [launcherId], paths: [agentPath], requested, review, launchedAt, exitedAt };
  const record = (type, payload) => ({ timestamp, type, payload });
  const writeRollout = (root, id, rows) => {
    const dir = join(root, 'sessions', '2026', '07', '01');
    mkdirSync(dir, { recursive: true });
    const path = join(dir, `rollout-2026-07-01T10-00-00-${id}.jsonl`);
    writeFileSync(path, rows.map((row) => JSON.stringify(row)).join('\n') + '\n');
    return path;
  };
  const launcherPath = writeRollout(codexHome, launcherId, [
    record('session_meta', { id: launcherId, timestamp, source: 'exec' }),
    record('response_item', { type: 'function_call', name: 'spawn_agent', call_id: 'spawn',
      arguments: JSON.stringify({ task_name: 'fixture', agent_type: seat, fork_turns: 'none' }) }),
    record('response_item', { type: 'function_call_output', call_id: 'spawn', output: JSON.stringify({ task_name: agentPath }) }),
    record('event_msg', { type: 'sub_agent_activity', kind: 'started', event_id: 'spawn', agent_thread_id: childId, agent_path: agentPath }),
  ]);
  const childRows = [
    record('session_meta', { id: childId, timestamp, source: { subagent: { thread_spawn: {
      parent_thread_id: launcherId, agent_path: agentPath, agent_role: seat,
    } } } }),
    record('turn_context', { turn_id: 'turn', ...requested }),
    record('event_msg', { type: 'task_complete', turn_id: 'turn', last_agent_message: message }),
  ];
  const childPath = writeRollout(codexHome, childId, childRows);
  const foreignPath = writeRollout(join(dirname(home), 'foreign-home', '.codex'), childId, childRows);

  const index = new DatabaseSync(join(codexHome, 'state_5.sqlite'));
  try {
    index.exec(`CREATE TABLE threads (id TEXT PRIMARY KEY, rollout_path TEXT NOT NULL, agent_path TEXT);
      CREATE TABLE thread_spawn_edges (parent_thread_id TEXT NOT NULL, child_thread_id TEXT PRIMARY KEY);`);
    const addThread = index.prepare('INSERT INTO threads VALUES (?, ?, ?)');
    addThread.run(launcherId, launcherPath, null);
    addThread.run(childId, childPath, agentPath);
    index.prepare('INSERT INTO thread_spawn_edges VALUES (?, ?)').run(launcherId, childId);

    const env = { ...process.env };
    for (const key of Object.keys(env)) {
      if (/^(CODEX_HOME|CODEX_SQLITE_HOME|HOME|USERPROFILE)$/i.test(key)) delete env[key];
    }
    const verifier = new URL('./review-pair-native.mjs', import.meta.url).href;
    const observe = (homePath) => {
      const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
        import assert from 'node:assert/strict';
        import fs from 'node:fs';
        import { syncBuiltinESMExports } from 'node:module';
        import { homedir } from 'node:os';
        import { basename } from 'node:path';
        assert.equal(process.env.CODEX_HOME, undefined);
        assert.equal(homedir(), process.env.HOME);
        const rolloutPaths = [];
        for (const method of ['openSync', 'readFileSync']) {
          const access = fs[method];
          fs[method] = (file, ...args) => {
            if (typeof file === 'string' && basename(file).startsWith('rollout-')) rolloutPaths.push(file);
            return access(file, ...args);
          };
        }
        syncBuiltinESMExports();
        const { verifyNativeReview } = await import(process.argv[1]);
        const input = JSON.parse(process.argv[2]);
        const verdict = verifyNativeReview({ ...input, review: Buffer.from(input.review) });
        console.log(JSON.stringify({ verdict, rolloutPaths }));
      `, '--', verifier, JSON.stringify(input)], {
        encoding: 'utf8', env: { ...env, HOME: homePath, USERPROFILE: homePath, CODEX_SQLITE_HOME: codexHome },
      });
      assert.equal(result.status, 0, result.error?.message ?? result.stderr);
      const { verdict, rolloutPaths } = JSON.parse(result.stdout);
      return { verdict, rolloutPaths: [...new Set(rolloutPaths.map((path) => realpathSync.native(path)))] };
    };

    const byLong = observe(home);
    assert.deepEqual(byLong, { verdict: { cause: null, proof: {
      version: 1, launcherThreadId: launcherId, childThreadId: childId, agentPath, role: seat,
      ...requested, reviewSha256: hash(review),
    } }, rolloutPaths: [launcherPath, childPath] });
    assert.deepEqual(observe(alias), byLong);

    index.prepare('UPDATE threads SET rollout_path = ? WHERE id = ?').run(foreignPath, childId);
    const refused = observe(alias);
    assert.equal(refused.verdict.proof, null);
    assert.match(refused.verdict.cause, /indexed native session path is invalid/);
    assert.deepEqual(refused.rolloutPaths, [launcherPath]);
  } finally {
    index.close();
  }
});

// The parser closeout cleanup loads, by the paths this repository's manifest lists, so an install proves what every
// consumer receives.
const REPOSITORY = fileURLToPath(new URL('../..', import.meta.url));
const PARSER = '.agents/upstream/squirrelchat-smol-toml';
const PARSER_FILES = Object.fromEntries(readManifest(REPOSITORY).entries
  .filter(({ path }) => path.startsWith(`${PARSER}/`)).map(({ path }) => [path, readFileSync(join(REPOSITORY, path))]));
const ROOT_KEY = 'git-worktree-root';
const SETTING = `[desktop]\n${ROOT_KEY} = "/srv/worktrees"\n`;

test('ANTI-REGRESSION: a release update delivers a TOML parser that loads in an ES module repository', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const { target, put, replies } = updateInstallation(t, { added: PARSER_FILES });
  put('package.json', '{"name":"synthetic-adopter","private":true,"type":"module"}\n'); commitFixture(target);
  const lines = [];
  assert.equal(await runUpdate({ target, tag: NEXT_TAG, exec: fixtureExec(replies), log: (line) => lines.push(line) }), 0, lines.join('\n'));
  const { parse } = createRequire(import.meta.url)(join(target, PARSER, 'dist/index.cjs'));
  assert.equal(parse(SETTING).desktop[ROOT_KEY], '/srv/worktrees');
});

// Standalone package inventory from the tracked package, independent of the extractor's selection.
const DOCS_PACKAGE_PATHS = [
  '.gitignore',
  'build-facts.mjs',
  'build.mjs',
  'docusaurus.config.mjs',
  'open.mjs',
  'package-lock.json',
  'package.json',
  'page-checks.mjs',
  'preview.mjs',
  'releases.mjs',
  'rule-source.mjs',
  'search.mjs',
  'serve.mjs',
  'sidebar-places.mjs',
  'sidebars.mjs',
  'site-profile.mjs',
  'src/components/ReleaseNotice.js',
  'src/css/custom.css',
  'src/theme/DocItem/Content/index.js',
  'src/theme/Footer/index.js',
  'src/theme/MDXComponents.js',
  'src/theme/Mermaid/index.js',
  'src/theme/SearchBar/index.js',
];

const docsPackage = (tag) => Object.fromEntries(DOCS_PACKAGE_PATHS.map((path) => [
  path, path === 'package.json' ? '{"name":"fixture-builder","fabraikProductDocs":1}\n' : tag + ' bytes for ' + path + '\n',
]));

function docsRelease(tag, files, extra = {}) {
  return versionFixture(tag, {
    'AGENTS.md': REGION,
    '.githooks/fixture': HOOK,
    'docs/AI-WORKFLOW.md': 'Legacy workflow guide.\n',
    'docs/AI-WORKFLOW-board.md': 'Legacy board guide.\n',
    'docs-site/build-releases.mjs': 'Workflow release build.\n',
    'docs-site/release-catalog.mjs': 'Workflow release catalog.\n',
    'docs-site/reference-pages.mjs': 'Legacy reference generator.\n',
    'docs-site/reference/seat-models.mdx': 'Legacy reference page.\n',
    'docs-site/src/components/ReferenceTable.js': 'Legacy reference component.\n',
    ...Object.fromEntries(Object.entries(files).map(([path, bytes]) => ['docs-site/' + path, bytes])),
    ...extra,
  });
}

function docsProduct(t) {
  const target = realpathSync(mkdtempSync(join(tmpdir(), 'fabraik-product-')));
  t.after(() => rmSync(target, { recursive: true, force: true }));
  gitAt(target, 'init', '--quiet');
  gitAt(target, 'config', '--local', 'maintenance.auto', 'false');
  mkdirSync(join(target, 'docs'));
  writeFileSync(join(target, 'docs-site.json'), '{ "title": "Customer site" }\n');
  writeFileSync(join(target, 'docs/README.md'), '# Customer pages\n');
  writeFileSync(join(target, 'package.json'), '{"name":"fixture-product","private":true}\n');
  commitFixture(target);
  writeFileSync(join(target, 'customer.txt'), 'Untracked customer bytes.\n');
  return target;
}

function docsWire(t, target, tag, replies) {
  const distribution = legacyReleaseDistribution(t);
  const fake = installFakeGh('fabraik-docs-wire-', [
    'const args = process.argv.slice(2);',
    wireAttestation,
    'const endpoint = args[0] === "release" ? "release " + args[1] : args[1];',
    'require("node:fs").appendFileSync(process.env.DOCS_CALLS, endpoint + "\\n");',
    'const replies = JSON.parse(process.env.DOCS_REPLIES);',
    'if (args[0] === "release") attestRelease(args);',
    'else if (!Object.hasOwn(replies, endpoint)) { process.stderr.write("unexpected call"); process.exitCode = 2; }',
    'else process.stdout.write(replies[endpoint]);',
  ].join('\n'));
  t.after(() => fake.cleanup());
  const callsFile = fake.newCallsFile();
  const result = spawnSync(process.execPath, [join(distribution, 'scripts/fabraik.mjs'), 'docs', tag, '--target', target], {
    encoding: 'utf8', env: fake.env({ DOCS_REPLIES: JSON.stringify(replies), DOCS_CALLS: callsFile, FAKE_ATTESTED: JSON.stringify(attestedDigests(replies)) }),
  });
  assert.ifError(result.error);
  const calls = lstatSync(callsFile, { throwIfNoEntry: false }) ? readFileSync(callsFile, 'utf8').trimEnd().split('\n') : [];
  return { ...result, calls, output: result.stdout + result.stderr };
}

const docsTree = (target) => ({ entries: readdirSync(target).sort(), files: snapshot(target) });

function outsideDocsCandidate(tree, candidate) {
  return {
    entries: tree.entries.filter((entry) => entry !== candidate),
    files: Object.fromEntries(Object.entries(tree.files).filter(([path]) => path !== candidate && !path.startsWith(candidate + '/'))),
  };
}

function assertDocsPackage(target, candidate, expected, before) {
  const after = docsTree(target);
  assert.deepEqual(after.entries, [...before.entries, candidate].sort());
  assert.deepEqual(outsideDocsCandidate(after, candidate), before);
  assert.deepEqual(Object.keys(snapshot(join(target, candidate))).sort(), Object.keys(expected).sort());
  for (const [path, bytes] of Object.entries(expected)) {
    assert.deepEqual(readFileSync(join(target, candidate, path)), Buffer.from(bytes), path);
  }
}

test('docs extracts only the verified standalone builder into its named version folder', async (t) => {
  const target = docsProduct(t);
  const before = docsTree(target);
  const first = docsPackage(TAG);
  const second = docsPackage(NEXT_TAG);
  const replies = updateReplies(docsRelease(TAG, first), docsRelease(NEXT_TAG, second));

  const installed = docsWire(t, target, TAG, replies);
  assert.equal(installed.status, 0, installed.output);
  assert.match(installed.stdout, /\binstalled\b/i);
  assert.match(installed.stdout, /fabraik-docs-0\.1\.0-fixture\.1/);
  assert.deepEqual(installed.calls, ['release verify', 'repos/' + CANONICAL + '/releases/tags/' + TAG, 'repos/' + CANONICAL + '/releases/assets/100', 'release verify-asset']);
  const candidate = 'fabraik-docs-0.1.0-fixture.1';
  assertDocsPackage(target, candidate, first, before);

  const { runDocs } = await import(new URL('./fabraik-docs.mjs', import.meta.url).href);
  const exec = fixtureExec(replies);
  let releaseCalls = 0;
  for (const name of ['build', '.docusaurus', 'node_modules']) {
    mkdirSync(join(target, candidate, name));
    writeFileSync(join(target, candidate, name, 'generated.txt'), 'Local build or dependency bytes.\n');
  }
  const pinned = docsTree(target);
  const noop = [];
  assert.equal(await runDocs({ target, tag: TAG, exec: (args) => { releaseCalls += 1; return exec(args); }, log: (line) => noop.push(line) }), 3, noop.join('\n'));
  assert.match(noop.join('\n'), /verified no-op/i);
  assert.equal(releaseCalls, 4);
  assert.deepEqual(docsTree(target), pinned);

  const next = [];
  assert.equal(await runDocs({ target, tag: NEXT_TAG, exec, log: (line) => next.push(line) }), 0, next.join('\n'));
  assertDocsPackage(target, 'fabraik-docs-0.1.0-fixture.2', second, pinned);
});

test('ANTI-REGRESSION: docs version 2 requires and verifies the exact notice inventory', async (t) => {
  const target = docsProduct(t);
  const before = docsTree(target);
  const legacy = docsPackage(TAG);
  const modern = { ...docsPackage(NEXT_TAG), 'package.json': '{"name":"fixture-builder","fabraikProductDocs":2}\n' };
  const notices = {
    LICENSE: 'Fixture builder licence.\n',
    COPYRIGHT: 'Fixture builder copyright.\n',
    'prism-react-renderer-2.4.1.LICENSE': 'Fixture upstream licence.\r\nFixture attribution.\r\n',
    '.gitattributes': '/prism-react-renderer-2.4.1.LICENSE -text\n',
  };
  const noticeDirectory = '.agents/licenses/fabraik/';
  const noticeEntries = Object.entries(notices).map(([path, bytes]) => [noticeDirectory + path, bytes]);
  const releaseNotices = Object.fromEntries(noticeEntries);
  const expected = { ...modern, ...notices };
  const first = docsRelease(TAG, legacy);
  const second = docsRelease(NEXT_TAG, modern, releaseNotices);
  const replies = updateReplies(first, second);
  const candidate = 'fabraik-docs-' + NEXT_TAG;
  const destination = join(target, candidate);

  const wire = docsWire(t, target, NEXT_TAG, replies);
  assert.equal(wire.status, 0, wire.output);
  assert.match(wire.output, /\binstalled\b/i);
  assertDocsPackage(target, candidate, expected, before);

  const { runDocs } = await import('./fabraik-docs.mjs');
  const exec = fixtureExec(replies);
  const invoke = async (tag, request = exec) => {
    const lines = [];
    const status = await runDocs({ target, tag, exec: request, log: (line) => lines.push(line) });
    return { status, output: lines.join('\n') };
  };
  const refused = async (diagnostic, path, release = second) => {
    const held = docsTree(target);
    const result = await invoke(NEXT_TAG, fixtureExec(updateReplies(first, release)));
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, diagnostic);
    assert.ok(result.output.includes(path), result.output);
    assert.match(result.output, /nothing was written/i);
    assert.deepEqual(docsTree(target), held);
  };

  const installed = docsTree(target);
  let releaseCalls = 0;
  const noop = await invoke(NEXT_TAG, (args) => { releaseCalls += 1; return exec(args); });
  assert.equal(noop.status, 3, noop.output);
  assert.match(noop.output, /verified no-op/i);
  assert.equal(releaseCalls, 4);
  assert.deepEqual(docsTree(target), installed);

  for (const [path, bytes] of Object.entries(notices)) {
    const full = join(destination, path);
    rmSync(full);
    await refused(/missing standalone builder file/i, path);
    writeFileSync(full, 'Altered destination bytes.\n');
    await refused(/differs from the verified release/i, path);
    writeFileSync(full, bytes);
  }
  const occupied = join(destination, 'LICENSE');
  rmSync(occupied);
  mkdirSync(occupied);
  writeFileSync(join(occupied, 'customer.txt'), 'Customer bytes in the occupied notice path.\n');
  await refused(/occupied by/i, 'LICENSE');
  rmSync(destination, { recursive: true });

  for (const [path] of noticeEntries) {
    const incomplete = Object.fromEntries(noticeEntries.filter(([entry]) => entry !== path));
    await refused(/missing standalone builder file/i, path, docsRelease(NEXT_TAG, modern, incomplete));

    const altered = docsRelease(NEXT_TAG, modern, releaseNotices);
    const file = altered.payload.files.find((entry) => entry.path === path);
    assert.ok(file, path);
    file.base64 = Buffer.from('Altered release bytes.\n').toString('base64');
    altered.bytes = JSON.stringify(altered.payload);
    altered.metadata.assets[0].size = Buffer.byteLength(altered.bytes);
    altered.metadata.assets[0].digest = 'sha256:' + hash(altered.bytes);
    await refused(/release hash differs/i, path, altered);
  }
  for (const marker of ['{"fabraikProductDocs":"2"}\n', '{"fabraikProductDocs":4}\n']) {
    await refused(/fabraikProductDocs/i, 'docs-site/package.json', docsRelease(NEXT_TAG, { ...modern, 'package.json': marker }, releaseNotices));
  }
  await refused(/invalid UTF-8 JSON/i, 'docs-site/package.json', docsRelease(NEXT_TAG, { ...modern, 'package.json': '{' }, releaseNotices));
  const invalidPath = noticeDirectory + '../LICENSE';
  await refused(/invalid manifest path/i, invalidPath, docsRelease(NEXT_TAG, modern, { ...releaseNotices, [invalidPath]: notices.LICENSE }));

  for (const { tag, files } of [{ tag: TAG, files: legacy }, { tag: NEXT_TAG, files: expected }]) {
    const directory = join(target, 'fabraik-docs-' + tag);
    const writes = [];
    const nativeWrite = fs.writeFileSync;
    const writing = t.mock.method(fs, 'writeFileSync', (...args) => {
      const result = Reflect.apply(nativeWrite, fs, args);
      if (typeof args[0] === 'string' && args[0].startsWith(directory + sep)) writes.push(args[0]);
      return result;
    });
    syncBuiltinESMExports();
    let result;
    try {
      result = await invoke(tag);
    } finally {
      writing.mock.restore();
      syncBuiltinESMExports();
    }
    assert.equal(result.status, 0, result.output);
    assert.equal(writes.at(-1), join(directory, 'package.json'), tag);
    assert.deepEqual(writes.sort(), Object.keys(files).map((path) => join(directory, path)).sort(), tag);
  }
});

test('docs extracts a version 3 builder with the version 2 file inventory', async (t) => {
  const target = docsProduct(t);
  const before = docsTree(target);
  const builder = { ...docsPackage(NEXT_TAG), 'package.json': '{"name":"fixture-builder","fabraikProductDocs":3}\n' };
  // The version 2 notice inventory, written out by hand as this test's own oracle.
  const notices = {
    LICENSE: 'Fixture builder licence.\n',
    COPYRIGHT: 'Fixture builder copyright.\n',
    'prism-react-renderer-2.4.1.LICENSE': 'Fixture upstream licence.\n',
    '.gitattributes': '/prism-react-renderer-2.4.1.LICENSE -text\n',
  };
  const releaseNotices = Object.fromEntries(Object.entries(notices).map(([path, bytes]) => ['.agents/licenses/fabraik/' + path, bytes]));
  const replies = updateReplies(docsRelease(TAG, docsPackage(TAG)), docsRelease(NEXT_TAG, builder, releaseNotices));

  const { runDocs } = await import('./fabraik-docs.mjs');
  const lines = [];
  assert.equal(await runDocs({ target, tag: NEXT_TAG, exec: fixtureExec(replies), log: (line) => lines.push(line) }), 0, lines.join('\n'));
  assertDocsPackage(target, 'fabraik-docs-' + NEXT_TAG, { ...builder, ...notices }, before);
});

test('ANTI-REGRESSION: docs refuses unsafe inputs and preserves occupied paths', async (t) => {
  const target = docsProduct(t);
  const first = docsPackage(TAG);
  const second = docsRelease(NEXT_TAG, docsPackage(NEXT_TAG));
  const release = docsRelease(TAG, first);
  const replies = updateReplies(release, second);
  const tampered = { ...release, bytes: release.bytes.replace('Keep customer files.', 'Fake customer files.') };
  const badReplies = updateReplies(tampered, second);
  const before = docsTree(target);

  const wire = docsWire(t, target, TAG, badReplies);
  const moduleUrl = new URL('./fabraik-docs.mjs', import.meta.url);
  const direct = await import(moduleUrl.href).then(
    (module) => ({ module }),
    (error) => ({ error }),
  );
  assert.deepEqual(docsTree(target), before);
  if ('error' in direct) {
    // Capture both declared absences before failing with the direct observer's original error.
    assert.equal(wire.status, 2, wire.output);
    assert.match(wire.stderr, /^usage: node scripts\/fabraik\.mjs init /);
    assert.deepEqual(wire.calls, []);
    assert.equal(direct.error.code, 'ERR_MODULE_NOT_FOUND');
    assert.equal(direct.error.url, moduleUrl.href);
    t.diagnostic('CLI status ' + wire.status + ' for docs: ' + wire.stderr.trim());
    throw direct.error;
  }
  assert.equal(wire.status, 1, wire.output);
  assert.match(wire.output, /SHA-256 digest differs from canonical metadata/);
  assert.match(wire.output, /nothing was written/i);
  const { runDocs } = direct.module;

  const invoke = async (tag, exec = fixtureExec(replies)) => {
    const lines = [];
    const status = await runDocs({ target, tag, exec, log: (line) => lines.push(line) });
    return { status, output: lines.join('\n') };
  };
  const refused = async (tag, diagnostic, exec = fixtureExec(replies)) => {
    const held = docsTree(target);
    const result = await invoke(tag, exec);
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, diagnostic);
    assert.match(result.output, /nothing was written/i);
    assert.deepEqual(docsTree(target), held);
  };

  let externalCalls = 0;
  const badTag = await invoke('../outside', () => { externalCalls += 1; assert.fail('bad tag reached gh'); });
  assert.equal(badTag.status, 2, badTag.output);
  assert.match(badTag.output, /usage:.*docs/i);
  assert.equal(externalCalls, 0);
  assert.deepEqual(docsTree(target), before);
  await refused(TAG, /SHA-256 digest differs from canonical metadata/, fixtureExec(badReplies));

  for (const marker of ['{"name":"legacy-builder"}\n', '{"fabraikProductDocs":"1"}\n']) {
    const incompatible = docsRelease(TAG, { ...first, 'package.json': marker });
    await refused(TAG, /fabraikProductDocs|standalone builder/i, fixtureExec(updateReplies(incompatible, second)));
  }
  const incomplete = { ...first };
  delete incomplete['search.mjs'];
  await refused(TAG, /missing[^\n]*search\.mjs|search\.mjs[^\n]*missing/i, fixtureExec(updateReplies(docsRelease(TAG, incomplete), second)));

  const installed = await invoke(TAG);
  assert.equal(installed.status, 0, installed.output);
  const candidate = join(target, 'fabraik-docs-0.1.0-fixture.1');
  const build = join(candidate, 'build');
  writeFileSync(build, 'A customer file named build.\n');
  await refused(TAG, /fabraik-docs-0\.1\.0-fixture\.1/);
  rmSync(build);
  const generated = join(candidate, '.docusaurus');
  symlinkSync(join(target, 'docs'), generated, process.platform === 'win32' ? 'junction' : 'dir');
  await refused(TAG, /fabraik-docs-0\.1\.0-fixture\.1/);
  rmSync(generated);
  writeFileSync(join(candidate, 'build.mjs'), 'Customer edit to the pinned builder.\n');
  await refused(TAG, /fabraik-docs-0\.1\.0-fixture\.1/);

  const nextCandidate = 'fabraik-docs-0.1.0-fixture.2';
  const nextPath = join(target, nextCandidate);
  symlinkSync(join(target, 'docs'), nextPath, process.platform === 'win32' ? 'junction' : 'dir');
  await refused(NEXT_TAG, /linked|symlink|symbolic link|junction/i);
  rmSync(nextPath);

  const held = docsTree(target);
  const opened = join(nextPath, 'build.mjs');
  const racingBytes = 'Customer file created during extraction.\n';
  const nativeWrite = fs.writeFileSync;
  let interrupted = false;
  const writing = t.mock.method(fs, 'writeFileSync', (...args) => {
    // A competing write after directory creation must interrupt exclusive file creation.
    if (!interrupted && args[0] === opened) {
      nativeWrite(opened, racingBytes, { flag: 'wx' });
      interrupted = true;
    }
    return Reflect.apply(nativeWrite, fs, args);
  });
  syncBuiltinESMExports();
  let partial;
  try {
    partial = await invoke(NEXT_TAG);
  } finally {
    writing.mock.restore();
    syncBuiltinESMExports();
  }
  assert.ok(interrupted, 'the scoped interruption reached a candidate write');
  assert.equal(partial.status, 4, partial.output);
  assert.match(partial.output, /\bincomplete\b/i);
  assert.ok(partial.output.includes(nextCandidate), partial.output);
  assert.match(partial.output, /move[^\n]*aside/i);
  assert.match(partial.output, /retry/i);
  assert.equal(lstatSync(join(nextPath, 'package.json'), { throwIfNoEntry: false }), undefined);
  assert.equal(readFileSync(opened, 'utf8'), racingBytes);
  assert.deepEqual(outsideDocsCandidate(docsTree(target), nextCandidate), held);
});

test('docs extraction review: preserves the caller’s restrictive file permissions', {
  skip: process.platform === 'win32' ? 'Windows does not implement POSIX file modes' : false,
}, async (t) => {
  const { runDocs } = await import('./fabraik-docs.mjs');
  const target = docsProduct(t);
  const { exec } = transport(docsRelease(TAG, docsPackage(TAG)));
  const lines = [];
  const previousMask = process.umask(0o077);
  try {
    assert.equal(await runDocs({ target, tag: TAG, exec, log: (line) => lines.push(line) }), 0, lines.join('\n'));
  } finally {
    process.umask(previousMask);
  }
  const mode = lstatSync(join(target, 'fabraik-docs-' + TAG, 'build.mjs')).mode;
  assert.equal(mode & 0o700, 0o600, 'build.mjs retains owner read and write access');
  assert.equal(mode & 0o077, 0, 'build.mjs respects the caller’s group and other restrictions');
});

test('docs extraction review: missing owner execute during projection refuses before the package manifest', {
  skip: process.platform === 'win32' ? 'Windows does not implement POSIX file modes' : false,
}, async (t) => {
  const { runDocs } = await import('./fabraik-docs.mjs');
  const files = docsPackage(TAG);
  const fixture = docsRelease(TAG, files);
  const entry = /** @type {FixtureEntry} */ (fixture.payload.manifest.entries.find(({ path }) => path === 'docs-site/build.mjs'));
  entry.executable = true;
  fixture.bytes = JSON.stringify(fixture.payload);
  fixture.metadata.assets[0].size = Buffer.byteLength(fixture.bytes);
  fixture.metadata.assets[0].digest = 'sha256:' + hash(fixture.bytes);
  const { exec } = transport(fixture);

  async function extractWithMask(mask) {
    const target = docsProduct(t);
    gitAt(target, 'config', '--local', 'core.fileMode', 'true');
    const candidate = join(target, 'fabraik-docs-' + TAG);
    const executable = join(candidate, 'build.mjs');
    const lines = [];
    const nativeWrite = fs.writeFileSync;
    // Scope the restrictive mask to the real file write so new directories remain traversable.
    const writing = t.mock.method(fs, 'writeFileSync', (...args) => {
      if (args[0] !== executable) return Reflect.apply(nativeWrite, fs, args);
      const previousMask = process.umask(mask);
      try {
        return Reflect.apply(nativeWrite, fs, args);
      } finally {
        process.umask(previousMask);
      }
    });
    syncBuiltinESMExports();
    const previousMask = process.umask(0o077);
    try {
      const status = await runDocs({ target, tag: TAG, exec, log: (line) => lines.push(line) });
      return { status, output: lines.join('\n'), candidate, executable };
    } finally {
      process.umask(previousMask);
      writing.mock.restore();
      syncBuiltinESMExports();
    }
  }

  const allowed = await extractWithMask(0o077);
  assert.equal(allowed.status, 0, allowed.output);
  assert.match(allowed.output, /\binstalled\b/i);
  assert.equal(lstatSync(join(allowed.candidate, 'src', 'theme')).mode & 0o100, 0o100);
  assert.equal(lstatSync(allowed.executable).mode & 0o100, 0o100);
  assert.equal(readFileSync(join(allowed.candidate, 'package.json'), 'utf8'), files['package.json']);

  const refused = await extractWithMask(0o177);
  assert.equal(refused.status, 4, refused.output);
  assert.match(refused.output, /\bincomplete\b[^\n]*build\.mjs[^\n]*executable mode/i);
  assert.equal(lstatSync(join(refused.candidate, 'src', 'theme')).mode & 0o100, 0o100);
  assert.equal(lstatSync(refused.executable).mode & 0o100, 0);
  assert.equal(lstatSync(join(refused.candidate, 'package.json'), { throwIfNoEntry: false }), undefined);
});

test('docs extraction review: refuses a same-tag no-op with a mismatched Git index mode', async (t) => {
  const { runDocs } = await import('./fabraik-docs.mjs');
  const target = docsProduct(t);
  const { exec } = transport(docsRelease(TAG, docsPackage(TAG)));
  const path = 'fabraik-docs-' + TAG + '/build.mjs';
  const lines = [];
  const invoke = () => {
    lines.length = 0;
    return runDocs({ target, tag: TAG, exec, log: (line) => lines.push(line) });
  };
  assert.equal(await invoke(), 0, lines.join('\n'));
  gitAt(target, 'config', 'core.fileMode', 'false');
  gitAt(target, 'add', '--', path);
  assert.match(gitAt(target, 'ls-files', '--stage', '--', path), /^100644 /);
  const installed = docsTree(target);
  assert.equal(await invoke(), 3, lines.join('\n'));
  assert.match(lines.join('\n'), /verified no-op/i);
  assert.deepEqual(docsTree(target), installed);

  gitAt(target, 'update-index', '--chmod=+x', '--', path);
  commitFixture(target);
  assert.match(gitAt(target, 'ls-tree', 'HEAD', '--', path), /^100755 /);
  assert.match(gitAt(target, 'ls-files', '--stage', '--', path), /^100755 /);
  const held = docsTree(target);
  assert.equal(await invoke(), 1, lines.join('\n'));
  assert.match(lines.join('\n'), /build\.mjs/);
  assert.match(lines.join('\n'), /nothing was written/i);
  assert.deepEqual(docsTree(target), held);
});

test('docs extraction review: existing behaviour verifies the worktree root, installed files and package inventory', async (t) => {
  const workflowOnly = new Set(['docs-site/build-releases.mjs', 'docs-site/release-catalog.mjs']);
  const packageInventory = readManifest(REPOSITORY).entries.map(({ path }) => path)
    .filter((path) => path.startsWith('docs-site/') && !workflowOnly.has(path))
    .map((path) => path.slice('docs-site/'.length)).sort();
  assert.deepEqual(packageInventory, DOCS_PACKAGE_PATHS);

  const { runDocs } = await import('./fabraik-docs.mjs');
  const target = docsProduct(t);
  const { exec, calls } = transport(docsRelease(TAG, docsPackage(TAG)));
  const lines = [];
  const invoke = (directory = target) => {
    lines.length = 0;
    return runDocs({ target: directory, tag: TAG, exec, log: (line) => lines.push(line) });
  };
  const before = docsTree(target);
  assert.equal(await invoke(join(target, 'docs')), 1, lines.join('\n'));
  assert.match(lines.join('\n'), /target must be a Git worktree root/i);
  assert.deepEqual(calls, []);
  assert.deepEqual(docsTree(target), before);

  assert.equal(await invoke(), 0, lines.join('\n'));
  const path = join(target, 'fabraik-docs-' + TAG, 'build.mjs');
  const refused = async (diagnostic) => {
    const held = docsTree(target);
    assert.equal(await invoke(), 1, lines.join('\n'));
    assert.match(lines.join('\n'), diagnostic);
    assert.match(lines.join('\n'), /nothing was written/i);
    assert.deepEqual(docsTree(target), held);
  };
  if (process.platform !== 'win32') {
    gitAt(target, 'config', 'core.fileMode', 'true');
    const mode = lstatSync(path).mode & 0o777;
    chmodSync(path, mode | 0o100);
    await refused(/build\.mjs[^\n]*executable mode/i);
    chmodSync(path, mode);
  }
  rmSync(path);
  await refused(/missing standalone builder file[^\n]*build\.mjs/i);
});

const withoutPaths = (fixture, paths) => versionFixture(NEXT_TAG, Object.fromEntries(fixture.payload.files
  .filter(({ path }) => !paths.includes(path))
  .map(({ path, base64 }) => [path, Buffer.from(base64, 'base64')])));

async function refusedUpdate(f, tag, replies, cause) {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const before = snapshot(f.target); const lines = [];
  assert.equal(await runUpdate({ target: f.target, tag, exec: fixtureExec(replies), log: (line) => lines.push(line) }), 1, lines.join('\n'));
  assert.match(lines.join('\n'), cause); assert.match(lines.join('\n'), /nothing was written/);
  assert.deepEqual(snapshot(f.target), before);
}

test('ANTI-REGRESSION: update preserves the retired lead omission for a Herdr-off installation', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const settings = { version: 1, seats: {}, herdr: false };
  const extra = {
    'scripts/lead.mjs': '// Retired lead entry point.\n',
    'scripts/lib/lead.test.mjs': '// Retired lead tests.\n',
    'scripts/lib/lead.mjs': '// Retired cap lock.\n',
  };
  const retired = Object.keys(extra);
  const { target, previous, next: withRetired } = updateInstallation(t, { settings, extra });
  for (const path of retired) assert.ok(previous.payload.manifest.entries.some((entry) => entry.path === path), path);

  // Reproduce the old installation's omissions regardless of the current Herdr path list.
  const copied = retired.filter((path) => lstatSync(join(target, path), { throwIfNoEntry: false }));
  for (const path of copied) rmSync(join(target, path));
  if (copied.length > 0) commitFixture(target);
  for (const path of retired) assert.equal(lstatSync(join(target, path), { throwIfNoEntry: false }), undefined, path);
  assert.equal(gitAt(target, 'ls-tree', '-r', '--name-only', 'HEAD', '--', ...retired), '');

  const next = withoutPaths(withRetired, retired);
  for (const path of retired) assert.ok(!next.payload.manifest.entries.some((entry) => entry.path === path), path);

  const lines = [];
  const exec = fixtureExec(updateReplies(previous, next));
  assert.equal(await runUpdate({ target, tag: NEXT_TAG, exec, log: (line) => lines.push(line) }), 0, lines.join('\n'));
  const manifest = JSON.parse(readFileSync(join(target, MANIFEST_PATH), 'utf8'));
  assert.deepEqual(manifest.release, { tag: NEXT_TAG, id: 20, assetId: 200, digest: next.metadata.assets[0].digest });
  for (const path of retired) {
    assert.equal(lstatSync(join(target, path), { throwIfNoEntry: false }), undefined, path);
    assert.ok(!manifest.entries.some((entry) => entry.path === path), path);
  }
  assert.equal(readFileSync(join(target, 'customer.txt'), 'utf8'), 'Dirty customer sentinel.\n');
  assert.equal(readFileSync(join(target, SETTINGS_PATH), 'utf8'), JSON.stringify(settings));
});

// new behaviour: the update holds no record of the install's standards answers, so the written policy's instruction roots
// are the fallback the plan names, docs/LOCAL-CI.md alone.
test('update writes the starter lane policy only where it is absent and the gate is present', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const POLICY = '.agents/lane-policy.json';
  const GATE = 'scripts/gates/pre-push-main';
  /** @param {{ gate: boolean, policy?: string }} options */
  const update = async ({ gate, policy }) => {
    const f = updateInstallation(t);
    if (gate) f.put(GATE, '#!/bin/sh\nexec node scripts/lane.mjs gate "$1" "$2"\n');
    if (policy !== undefined) f.put(POLICY, policy);
    commitFixture(f.target);
    const lines = [];
    assert.equal(await runUpdate({ target: f.target, tag: NEXT_TAG, exec: fixtureExec(f.replies), log: (line) => lines.push(line) }), 0, lines.join('\n'));
    return lstatSync(join(f.target, POLICY), { throwIfNoEntry: false }) && readFileSync(join(f.target, POLICY), 'utf8');
  };

  const written = await update({ gate: true });
  assert.ok(written, 'an absent policy beside the gate is written');
  assert.equal(written, starterLanePolicy([]));
  assert.deepEqual(JSON.parse(written).instructionRoots, ['docs/LOCAL-CI.md']);

  const customer = '{"schema":1,"direct":[],"settingsSave":"render","assets":[],"reviewAssets":[],"prose":[],"releaseNotes":[],"instructionRoots":[],"citations":[]}\n';
  assert.equal(await update({ gate: true, policy: customer }), customer, 'a present policy is never changed');
  assert.equal(await update({ gate: false }), undefined, 'no policy is written where the gate is absent');
});

// new behaviour: the oracle is the card's outcome, observed through the real lane command; home-release.test.mjs pins the
// Home policy's full value.
test('ANTI-REGRESSION: an update writes the Home lane policy into a Home and the lane command judges an enrolled project by it', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const POLICY = '.agents/lane-policy.json';
  const product = mkdtempSync(join(tmpdir(), 'fabraik-product-'));
  t.after(() => rmSync(product, { recursive: true, force: true }));
  gitAt(product, 'init', '--quiet');
  const commitGuide = (text) => {
    mkdirSync(join(product, 'docs'), { recursive: true });
    writeFileSync(join(product, 'docs/guide.md'), text);
    commitFixture(product);
    return gitAt(product, 'rev-parse', 'HEAD').trim();
  };
  const main = commitGuide('# Guide\n');
  const head = commitGuide('# Guide\n\nOne more line.\n');

  const f = updateInstallation(t);
  f.put('scripts/gates/pre-push-main', '#!/bin/sh\nexec node scripts/lane.mjs gate "$1" "$2"\n');
  f.put('.agents/home-projects.json', JSON.stringify({ projects: [{ name: 'widgets', path: product, repository: 'octocat/widgets', board: { tracker: 'github', owner: 'octocat', project: 17 } }] }));
  commitFixture(f.target);
  const lines = [];
  assert.equal(await runUpdate({ target: f.target, tag: NEXT_TAG, exec: fixtureExec(f.replies), log: (line) => lines.push(line) }), 0, lines.join('\n'));
  assert.ok(lstatSync(join(f.target, POLICY), { throwIfNoEntry: false }), 'the update writes the absent policy');
  commitFixture(f.target);

  const verdict = spawnSync(process.execPath, [join(REPOSITORY, 'scripts/lane.mjs'), 'verdict', '--json', '--repo', product, '--main', main, '--head', head,
    '--policy-repo', f.target, '--policy-main', gitAt(f.target, 'rev-parse', 'HEAD').trim(), '--product', 'widgets'], { encoding: 'utf8', env: gitEnvironment() });
  assert.equal(verdict.status, 0, `the lane command refuses an enrolled project: ${verdict.stderr}`);
  assert.equal(JSON.parse(verdict.stdout).route, 'inert', 'the default product policy admits a page under docs/');
  assert.deepEqual(JSON.parse(readFileSync(join(f.target, POLICY), 'utf8')).direct, [], 'the Home itself takes no direct route');
});

// new behaviour: the oracle is the ownership table's row, its repair for a Home that holds the project starter included.
test('ANTI-REGRESSION: an update keeps the lane policy a Home holds and, once its removal is committed, writes the Home policy without a push gate', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const POLICY = '.agents/lane-policy.json';
  const f = updateInstallation(t);
  f.put('.agents/home-projects.json', '{"projects":[]}\n');
  f.put(POLICY, starterLanePolicy([]));
  commitFixture(f.target);
  const update = async () => {
    const lines = [];
    const status = await runUpdate({ target: f.target, tag: NEXT_TAG, exec: fixtureExec(f.replies), log: (line) => lines.push(line) });
    return { status, text: lines.join('\n') };
  };
  const first = await update();
  assert.equal(first.status, 0, first.text);
  assert.equal(readFileSync(join(f.target, POLICY), 'utf8'), starterLanePolicy([]), 'a present policy is never changed');

  rmSync(join(f.target, POLICY));
  commitFixture(f.target);
  const again = await update();
  assert.equal(again.status, 0, `a Home without the push gate gets no policy: ${again.text}`);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(f.target, POLICY), 'utf8')).products), ['default']);
});

// new behaviour: the oracle is that a committed project list makes a Home, on the disk or not.
test('ANTI-REGRESSION: an update writes the Home lane policy where the project list is committed but missing from the disk', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const POLICY = '.agents/lane-policy.json';
  const LIST = '.agents/home-projects.json';
  const f = updateInstallation(t);
  f.put('scripts/gates/pre-push-main', '#!/bin/sh\nexec node scripts/lane.mjs gate "$1" "$2"\n');
  f.put(LIST, '{"projects":[]}\n');
  commitFixture(f.target);
  rmSync(join(f.target, LIST));
  const lines = [];
  assert.equal(await runUpdate({ target: f.target, tag: NEXT_TAG, exec: fixtureExec(f.replies), log: (line) => lines.push(line) }), 0, lines.join('\n'));
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(f.target, POLICY), 'utf8')).products ?? {}), ['default']);
});

// new behaviour: the oracle is that a project list makes a Home by being there, whatever its content.
test('ANTI-REGRESSION: an update knows a committed Home by its project list without reading the list', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const POLICY = '.agents/lane-policy.json';
  const LIST = '.agents/home-projects.json';
  const f = updateInstallation(t);
  f.put('scripts/gates/pre-push-main', '#!/bin/sh\nexec node scripts/lane.mjs gate "$1" "$2"\n');
  f.put(LIST, '{"projects":[],"unread":true}\n');
  commitFixture(f.target);
  const id = gitAt(f.target, 'rev-parse', `HEAD:${LIST}`).trim();
  const blob = join(f.target, gitAt(f.target, 'rev-parse', '--git-path', 'objects').trim(), id.slice(0, 2), id.slice(2));
  rmSync(join(f.target, LIST));
  chmodSync(blob, 0o600);
  rmSync(blob);
  const lines = [];
  assert.equal(await runUpdate({ target: f.target, tag: NEXT_TAG, exec: fixtureExec(f.replies), log: (line) => lines.push(line) }), 0, lines.join('\n'));
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(f.target, POLICY), 'utf8')).products ?? {}), ['default']);
});

// existing behaviour: the oracle is that an update never touches what stands at a customer-owned path.
test('ANTI-REGRESSION: an update of a Home without a push gate completes and leaves what stands at the lane policy path', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const POLICY = '.agents/lane-policy.json';
  const f = updateInstallation(t);
  f.put('.agents/home-projects.json', '{"projects":[]}\n');
  commitFixture(f.target);
  f.put(`${POLICY}/kept.txt`, 'Kept customer bytes.\n');
  const lines = [];
  assert.equal(await runUpdate({ target: f.target, tag: NEXT_TAG, exec: fixtureExec(f.replies), log: (line) => lines.push(line) }), 0, lines.join('\n'));
  assert.equal(readFileSync(join(f.target, POLICY, 'kept.txt'), 'utf8'), 'Kept customer bytes.\n');
});

// existing behaviour: the oracle is that a gated target's lane policy path must hold a regular file or nothing.
test('ANTI-REGRESSION: an update of a Home with a push gate refuses what is no regular file at the lane policy path', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const POLICY = '.agents/lane-policy.json';
  const f = updateInstallation(t);
  f.put('.agents/home-projects.json', '{"projects":[]}\n');
  f.put('scripts/gates/pre-push-main', '#!/bin/sh\nexec node scripts/lane.mjs gate "$1" "$2"\n');
  commitFixture(f.target);
  f.put(`${POLICY}/kept.txt`, 'Kept customer bytes.\n');
  const manifest = readFileSync(join(f.target, MANIFEST_PATH));
  const lines = [];
  assert.equal(await runUpdate({ target: f.target, tag: NEXT_TAG, exec: fixtureExec(f.replies), log: (line) => lines.push(line) }), 1, lines.join('\n'));
  assert.match(lines.join('\n'), /\.agents\/lane-policy\.json is not a regular file/);
  assert.equal(readFileSync(join(f.target, POLICY, 'kept.txt'), 'utf8'), 'Kept customer bytes.\n');
  assert.deepEqual(readFileSync(join(f.target, MANIFEST_PATH)), manifest);
});

const RETIRED_DEPLOY = '.github/workflows/docs-site-deploy.yml';
test('ANTI-REGRESSION: update proves a retired docs site deploy workflow against the previous release, removing exact bytes and refusing an edited copy, an online installation that lacks it and a missing copy the requested release still lists, with zero writes', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const extra = { [RETIRED_DEPLOY]: 'name: Retired docs site deploy\n' };
  const off = { version: 1, seats: {} };
  const online = { version: 1, seats: {}, docsSite: 'online' };

  // Exact bytes of the previous release are verified and removed.
  const exact = updateInstallation(t, { settings: off, extra });
  assert.ok(exact.previous.payload.manifest.entries.some((entry) => entry.path === RETIRED_DEPLOY));
  assert.equal(gitAt(exact.target, 'ls-tree', '-r', '--name-only', 'HEAD', '--', RETIRED_DEPLOY).trim(), RETIRED_DEPLOY);
  const next = withoutPaths(exact.next, [RETIRED_DEPLOY]);
  assert.ok(!next.payload.manifest.entries.some((entry) => entry.path === RETIRED_DEPLOY));
  const lines = [];
  assert.equal(await runUpdate({ target: exact.target, tag: NEXT_TAG, exec: fixtureExec(updateReplies(exact.previous, next)), log: (line) => lines.push(line) }), 0, lines.join('\n'));
  const manifest = JSON.parse(readFileSync(join(exact.target, MANIFEST_PATH), 'utf8'));
  assert.deepEqual(manifest.release, { tag: NEXT_TAG, id: 20, assetId: 200, digest: next.metadata.assets[0].digest });
  assert.equal(lstatSync(join(exact.target, RETIRED_DEPLOY), { throwIfNoEntry: false }), undefined);
  assert.ok(!manifest.entries.some((entry) => entry.path === RETIRED_DEPLOY));

  // An edited copy is refused and kept.
  const edited = updateInstallation(t, { settings: off, extra });
  edited.put(RETIRED_DEPLOY, 'name: Customer edited deploy\n'); commitFixture(edited.target);
  await refusedUpdate(edited, NEXT_TAG, updateReplies(edited.previous, withoutPaths(edited.next, [RETIRED_DEPLOY])), /docs-site-deploy\.yml: edited shared bytes/);
  assert.equal(readFileSync(join(edited.target, RETIRED_DEPLOY), 'utf8'), 'name: Customer edited deploy\n');

  // An online installation holds the file, so a missing copy is refused.
  const lacking = updateInstallation(t, { settings: online, extra });
  rmSync(join(lacking.target, RETIRED_DEPLOY)); commitFixture(lacking.target);
  await refusedUpdate(lacking, NEXT_TAG, updateReplies(lacking.previous, withoutPaths(lacking.next, [RETIRED_DEPLOY])), /docs-site-deploy\.yml: edited shared bytes/);

  // A docs-site-off installation lacking it is refused while the requested release still lists the path.
  const listed = updateInstallation(t, { settings: off, extra });
  rmSync(join(listed.target, RETIRED_DEPLOY)); commitFixture(listed.target);
  await refusedUpdate(listed, NEXT_TAG, listed.replies, /docs-site-deploy\.yml: edited shared bytes/);
  assert.equal(lstatSync(join(listed.target, RETIRED_DEPLOY), { throwIfNoEntry: false }), undefined);
});

test('ANTI-REGRESSION: update treats the retired docs site deploy workflow a docs-site-off installation never held as already removed', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  for (const settings of [{ version: 1, seats: {} }, { version: 1, seats: {}, docsSite: 'local' }]) {
    const f = updateInstallation(t, { settings, extra: { [RETIRED_DEPLOY]: 'name: Retired docs site deploy\n' } });
    rmSync(join(f.target, RETIRED_DEPLOY)); commitFixture(f.target);
    assert.equal(lstatSync(join(f.target, RETIRED_DEPLOY), { throwIfNoEntry: false }), undefined);
    assert.equal(gitAt(f.target, 'ls-tree', '-r', '--name-only', 'HEAD', '--', RETIRED_DEPLOY).trim(), '');
    const next = withoutPaths(f.next, [RETIRED_DEPLOY]);
    const customer = readFileSync(join(f.target, 'customer.txt'), 'utf8');
    const saved = readFileSync(join(f.target, SETTINGS_PATH), 'utf8');
    const lines = [];
    assert.equal(await runUpdate({ target: f.target, tag: NEXT_TAG, exec: fixtureExec(updateReplies(f.previous, next)), log: (line) => lines.push(line) }), 0, lines.join('\n'));
    const manifest = JSON.parse(readFileSync(join(f.target, MANIFEST_PATH), 'utf8'));
    assert.deepEqual(manifest.release, { tag: NEXT_TAG, id: 20, assetId: 200, digest: next.metadata.assets[0].digest });
    assert.ok(!manifest.entries.some((entry) => entry.path === RETIRED_DEPLOY));
    assert.equal(lstatSync(join(f.target, RETIRED_DEPLOY), { throwIfNoEntry: false }), undefined);
    assert.equal(readFileSync(join(f.target, 'customer.txt'), 'utf8'), customer);
    assert.equal(readFileSync(join(f.target, SETTINGS_PATH), 'utf8'), saved);
  }
});

test('ANTI-REGRESSION: update still refuses a missing retired file that only uncommitted settings leave out, or at a path no retired rule names', async (t) => {
  // The committed settings say online, so only the uncommitted turning off must not excuse the missing file.
  const working = updateInstallation(t, { settings: { version: 1, seats: {}, docsSite: 'online' }, extra: { [RETIRED_DEPLOY]: 'name: Retired docs site deploy\n' } });
  rmSync(join(working.target, RETIRED_DEPLOY)); commitFixture(working.target);
  writeFileSync(join(working.target, SETTINGS_PATH), JSON.stringify({ version: 1, seats: {} }));
  await refusedUpdate(working, NEXT_TAG, updateReplies(working.previous, withoutPaths(working.next, [RETIRED_DEPLOY])), /docs-site-deploy\.yml: edited shared bytes/);

  // A docs-site-off installation gets no such allowance for any other path the release drops.
  const other = '.github/workflows/retired-other.yml';
  const elsewhere = updateInstallation(t, { settings: { version: 1, seats: {} }, extra: { [other]: 'name: Retired other\n' } });
  rmSync(join(elsewhere.target, other)); commitFixture(elsewhere.target);
  await refusedUpdate(elsewhere, NEXT_TAG, updateReplies(elsewhere.previous, withoutPaths(elsewhere.next, [other])), /retired-other\.yml: edited shared bytes/);
});

// The same literal oracle as init exercises the independent update boundary.
test('update adds Codex compaction settings without owning the project config', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const { parse } = createRequire(import.meta.url)(join(REPOSITORY, PARSER, 'dist/index.cjs'));
  const path = '.codex/config.toml';
  const defaults = 'model_auto_compact_token_limit = 200000\nmodel_auto_compact_token_limit_scope = "total"\n';
  const owner = '# Keep project comments where no normalization is needed.\nmodel = "project-model"\n"quoted.key" = "literal key"\nnotes = """first line\nsecond line"""\nflags = [true, false]\ncount = 1\namount = 1.0\n[profiles.custom]\napproval_policy = "on-request"\n[model_providers.custom]\nname = "Owner provider"\n';
  const unrelated = {
    model: 'project-model', 'quoted.key': 'literal key', notes: 'first line\nsecond line', flags: [true, false], count: 1n, amount: 1,
    profiles: { custom: { approval_policy: 'on-request' } }, model_providers: { custom: { name: 'Owner provider' } },
  };
  /** @type {[string, string | undefined, number, string?][]} */
  const cases = [
    ['absent config', undefined, 200000, defaults],
    ['both root keys missing', owner, 200000, defaults + owner],
    ['leading BOM with both root keys missing', '\uFEFF' + owner, 200000, '\uFEFF' + defaults + owner],
    ['threshold missing', 'model_auto_compact_token_limit_scope = "total"\n' + owner, 200000, 'model_auto_compact_token_limit = 200000\nmodel_auto_compact_token_limit_scope = "total"\n' + owner],
    ['scope missing with a stricter limit', 'model_auto_compact_token_limit = 150000\n' + owner, 150000, 'model_auto_compact_token_limit_scope = "total"\nmodel_auto_compact_token_limit = 150000\n' + owner],
    ['scope missing at the bound', 'model_auto_compact_token_limit = 200000\n' + owner, 200000, 'model_auto_compact_token_limit_scope = "total"\nmodel_auto_compact_token_limit = 200000\n' + owner],
    ['stricter limit already satisfied', '# Exact owner bytes.\nmodel_auto_compact_token_limit = 150000\nmodel_auto_compact_token_limit_scope = "total"\n' + owner, 150000, '# Exact owner bytes.\nmodel_auto_compact_token_limit = 150000\nmodel_auto_compact_token_limit_scope = "total"\n' + owner],
    ['bound already satisfied', defaults + owner, 200000, defaults + owner],
    ['smallest positive limit', 'model_auto_compact_token_limit = 1\nmodel_auto_compact_token_limit_scope = "total"\n' + owner, 1, 'model_auto_compact_token_limit = 1\nmodel_auto_compact_token_limit_scope = "total"\n' + owner],
    ['higher threshold', 'model_auto_compact_token_limit = 300000\nmodel_auto_compact_token_limit_scope = "total"\n' + owner, 200000],
    ['conflicting values', 'model_auto_compact_token_limit = 300000\nmodel_auto_compact_token_limit_scope = "body_after_prefix"\n' + owner, 200000],
    ['wrong scope preserves a stricter limit', 'model_auto_compact_token_limit = 150000\nmodel_auto_compact_token_limit_scope = "body_after_prefix"\n' + owner, 150000],
    ['wrong scope at the bound', 'model_auto_compact_token_limit = 200000\nmodel_auto_compact_token_limit_scope = "body_after_prefix"\n' + owner, 200000],
    ['missing threshold and wrong scope', 'model_auto_compact_token_limit_scope = "body_after_prefix"\n' + owner, 200000],
  ];
  const failures = [];
  for (const [what, original, threshold, expectedText] of cases) {
    try {
      const fx = updateInstallation(t);
      if (original !== undefined) {
        fx.put(path, '# Committed owner baseline.\nmodel = "baseline"\n'); commitFixture(fx.target);
        fx.put(path, original); chmodSync(join(fx.target, path), 0o600);
      }
      const mode = original === undefined ? DEFAULT_CODEX_CONFIG_MODE : lstatSync(join(fx.target, path)).mode;
      const customers = customerSnapshot(fx.target); const lines = [];
      const exec = fixtureExec(fx.replies);
      assert.equal(await runUpdate({ target: fx.target, tag: NEXT_TAG, exec, log: (line) => lines.push(line) }), 0, `${what}: ${lines.join('\n')}`);
      assert.ok(lstatSync(join(fx.target, path), { throwIfNoEntry: false }), `${what}: update must create the owner config`);
      const text = readFileSync(join(fx.target, path), 'utf8');
      assert.deepEqual(structuredClone(parse(text, { integersAsBigInt: true })), {
        ...(original === undefined ? {} : unrelated), model_auto_compact_token_limit: BigInt(threshold), model_auto_compact_token_limit_scope: 'total',
      }, what);
      if (expectedText !== undefined) assert.equal(text, expectedText, what);
      else assert.ok(lines.join('\n').includes('.codex/config.toml: compaction settings normalized. Other parsed settings are retained except that a negative-zero float may become positive zero. Comments, formatting, number spelling and date-time representations may change.'), `${what}: disclose normalization limits`);
      assert.ok(!readManifest(fx.target).entries.some((entry) => entry.path === path), 'config remains customer-owned');
      assert.equal(lstatSync(join(fx.target, path)).mode, mode, what);
      assert.deepEqual(customerSnapshot(fx.target), { ...customers, [path]: `${mode}:${hash(expectedText ?? text)}` }, what);
      commitFixture(fx.target); const before = snapshot(fx.target);
      assert.equal(await runUpdate({ target: fx.target, tag: NEXT_TAG, exec, log: () => {} }), 3, `${what}: same-release retry is a no-op`);
      assert.deepEqual(snapshot(fx.target), before, what);
    } catch (error) {
      failures.push(`${what}: ${/** @type {Error} */ (error).message}`);
    }
  }
  for (const [what, oldRuntimes, currentRuntimes, original] of /** @type {[string, string[], string[], string | undefined][]} */ ([
    ['Claude-only absent config', ['claude'], ['claude'], undefined],
    ['Claude-only malformed config', ['claude'], ['claude'], 'private = "unfinished\n'],
    ['working settings turn Codex on', ['claude'], ['claude', 'codex'], undefined],
    ['working settings turn Codex off', ['claude', 'codex'], ['claude'], undefined],
    ['turning Codex off leaves owner config', ['claude', 'codex'], ['claude'], 'private = "unfinished\n'],
  ])) {
    try {
      const fx = updateInstallation(t, { settings: { version: 1, seats: {}, runtimes: oldRuntimes } });
      if (!oldRuntimes.includes('codex')) { rmSync(join(fx.target, SEAT_PATH)); commitFixture(fx.target); }
      if (original !== undefined) fx.put(path, original);
      fx.put(SETTINGS_PATH, JSON.stringify({ version: 1, seats: {}, runtimes: currentRuntimes }));
      const customers = customerSnapshot(fx.target); const lines = [];
      const exec = fixtureExec(fx.replies);
      assert.equal(await runUpdate({ target: fx.target, tag: NEXT_TAG, exec, log: (line) => lines.push(line) }), 0, `${what}: ${lines.join('\n')}`);
      if (currentRuntimes.includes('codex')) {
        assert.equal(readFileSync(join(fx.target, path), 'utf8'), defaults, what);
        assert.deepEqual(customerSnapshot(fx.target), { ...customers, [path]: `${DEFAULT_CODEX_CONFIG_MODE}:${hash(defaults)}` }, what);
      } else {
        assert.deepEqual(customerSnapshot(fx.target), customers, what);
        if (original === undefined) assert.equal(lstatSync(join(fx.target, path), { throwIfNoEntry: false }), undefined, what);
        else assert.equal(readFileSync(join(fx.target, path), 'utf8'), original, what);
      }
      commitFixture(fx.target); const before = snapshot(fx.target);
      assert.equal(await runUpdate({ target: fx.target, tag: NEXT_TAG, exec, log: () => {} }), 3, `${what}: same-release retry is a no-op`);
      assert.deepEqual(snapshot(fx.target), before, what);
    } catch (error) {
      failures.push(`${what}: ${/** @type {Error} */ (error).message}`);
    }
  }
  const sentinel = 'PRIVATE_IGNORED_CONFIG_SENTINEL_724';
  for (const [what, original, expectedCode] of /** @type {[string, string, number][]} */ ([
    ['ignored config already satisfied', '# Keep ignored owner comments.\nmodel_auto_compact_token_limit = 150000\nmodel_auto_compact_token_limit_scope = "total"\nsecret = "' + sentinel + '"\n' + owner, 0],
    ['ignored config needing a write', '# Keep ignored owner comments.\nmodel_auto_compact_token_limit = 300000\nmodel_auto_compact_token_limit_scope = "total"\nsecret = "' + sentinel + '"\n' + owner, 1],
  ])) {
    try {
      const fx = updateInstallation(t);
      fx.put('.gitignore', '.codex/config.toml\n'); commitFixture(fx.target);
      fx.put(path, original); chmodSync(join(fx.target, path), 0o600);
      assert.equal(gitAt(fx.target, 'ls-files', '--', path), '', `${what}: config remains untracked`);
      assert.equal(gitAt(fx.target, 'check-ignore', '--', path), `${path}\n`, `${what}: exact config path is ignored`);
      const bytes = readFileSync(join(fx.target, path)); const mode = lstatSync(join(fx.target, path)).mode;
      const customers = customerSnapshot(fx.target); const before = snapshot(fx.target); const lines = [];
      const code = await runUpdate({ target: fx.target, tag: NEXT_TAG, exec: fixtureExec(fx.replies), log: (line) => lines.push(line) });
      const output = lines.join('\n');
      assert.equal(code, expectedCode, `${what}: ${output}`);
      assert.deepEqual(readFileSync(join(fx.target, path)), bytes, what);
      assert.equal(lstatSync(join(fx.target, path)).mode, mode, what);
      assert.deepEqual(customerSnapshot(fx.target), customers, what);
      assert.ok(!readManifest(fx.target).entries.some((entry) => entry.path === path), 'config remains customer-owned');
      if (expectedCode === 0) {
        assert.equal(readManifest(fx.target).release.tag, NEXT_TAG, what);
      } else {
        assert.ok(output.includes(path), `${what}: name the config path`);
        assert.match(output, /ignored/i, `${what}: name the refusal cause`);
        assert.match(output, /nothing was written/i, what);
        assert.ok(!output.includes(sentinel), `${what}: never disclose owner values`);
        assert.doesNotMatch(output, /300000|project-model|Owner provider/, what);
        assert.deepEqual(snapshot(fx.target), before, `${what}: preserve full target and index`);
      }
    } catch (error) {
      failures.push(`${what}: ${/** @type {Error} */ (error).message}`);
    }
  }
  assert.deepEqual(failures, [], failures.join('\n'));
});

test('ANTI-REGRESSION: update refuses unsafe Codex config without writes or value disclosure', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const path = '.codex/config.toml'; const sentinel = 'PRIVATE_CONFIG_SENTINEL_724';
  const needsChange = `model_auto_compact_token_limit = 300000\nsecret = "${sentinel}"\n`;
  /** @type {[string, string | Buffer, RegExp][]} */
  const invalid = [
    ['invalid UTF-8', Buffer.concat([Buffer.from(`secret = "${sentinel}"\n`), Buffer.from([0xff])]), /UTF-8/i],
    ['malformed TOML', `secret = "${sentinel}\n`, /TOML/i],
    ['duplicate-key TOML', `secret = "${sentinel}"\nsecret = "again"\n`, /TOML/i],
    ...['0', '-1', '1.5', '200000.0', `"${sentinel}"`, 'true', 'inf', 'nan', '9007199254740992'].map((value) => /** @type {[string, string, RegExp]} */ ([
      `invalid threshold ${value === `"${sentinel}"` ? 'string' : value}`,
      `model_auto_compact_token_limit = ${value}\nsecret = "${sentinel}"\n`, /positive|safe.integer|threshold/i,
    ])),
  ];
  /** @type {[string, (fx: ReturnType<typeof updateInstallation>) => void, RegExp][]} */
  const cases = invalid.map(([what, bytes, diagnostic]) => [what, (fx) => fx.put(path, bytes), diagnostic]);
  cases.push(
    ['final symlink', (fx) => {
      fx.put('owner-alias.toml', needsChange);
      symlinkSync(join(fx.target, 'owner-alias.toml'), join(fx.target, path), 'file');
    }, /symlink|link/i],
    ['linked parent', (fx) => {
      renameSync(join(fx.target, '.codex'), join(fx.target, 'owner-alias'));
      fx.put('owner-alias/config.toml', needsChange);
      symlinkSync(join(fx.target, 'owner-alias'), join(fx.target, '.codex'), 'junction');
    }, /symlink|link/i],
    ['hard-linked config needing change', (fx) => {
      fx.put('owner-alias.toml', needsChange);
      linkSync(join(fx.target, 'owner-alias.toml'), join(fx.target, path));
    }, /hard.link|link/i],
  );
  const failures = [];
  for (const [what, arrange, diagnostic] of cases) {
    try {
      const fx = updateInstallation(t); arrange(fx);
      const before = snapshot(fx.target); const lines = [];
      const code = await runUpdate({ target: fx.target, tag: NEXT_TAG, exec: fixtureExec(fx.replies), log: (line) => lines.push(line) });
      const output = lines.join('\n');
      assert.equal(code, 1, `${what}: unsafe config must fail preflight`);
      assert.deepEqual(snapshot(fx.target), before, `${what}: preserve target and aliases`);
      if (what === 'hard-linked config needing change') {
        assert.equal(lstatSync(join(fx.target, path)).nlink, 2);
        assert.equal(lstatSync(join(fx.target, 'owner-alias.toml')).nlink, 2);
      }
      assert.ok(output.includes(path), `${what}: name the config path`);
      assert.ok(diagnostic.test(output), `${what}: name the refusal cause`);
      assert.match(output, /nothing was written/i, what);
      assert.match(output, /repair|fix|correct|valid|remove|restore|replace|unlink/i, what);
      assert.ok(!output.includes(sentinel), `${what}: never disclose input values`);
    } catch (error) {
      failures.push(`${what}: ${/** @type {Error} */ (error).message}`);
    }
  }
  assert.deepEqual(failures, [], failures.join('\n'));
});

function runtimeDistribution(t) {
  const distribution = mkdtempSync(join(tmpdir(), 'fabraik-runtime-only-'));
  t.after(() => rmSync(distribution, { recursive: true, force: true }));
  const temporarySource = join(distribution, 'fixture-source'); mkdirSync(temporarySource);
  cpSync(fileURLToPath(new URL('..', import.meta.url)), temporarySource, { recursive: true });
  cpSync(temporarySource, join(distribution, 'scripts'), { recursive: true }); rmSync(temporarySource, { recursive: true });
  cpSync(join(REPOSITORY, 'src'), join(distribution, 'src'), { recursive: true });
  cpSync(join(REPOSITORY, '.agents', 'card-kinds.json'), join(distribution, '.agents', 'card-kinds.json'));
  for (const [path, data] of Object.entries(PARSER_FILES)) {
    mkdirSync(dirname(join(distribution, path)), { recursive: true }); writeFileSync(join(distribution, path), data);
  }
  assert.equal(lstatSync(join(distribution, '.git'), { throwIfNoEntry: false }), undefined);
  return distribution;
}

function legacyReleaseDistribution(t) {
  const distribution = runtimeDistribution(t);
  const manifest = join(distribution, MANIFEST_PATH);
  mkdirSync(dirname(manifest), { recursive: true });
  writeFileSync(manifest, JSON.stringify({ canonical: CANONICAL, entries: [] }));
  return distribution;
}

function updateWire(t, distribution, replies, { cwd = distribution, env = {}, publicReplies = {}, attested = attestedDigests(replies), canonical = CANONICAL, preload = '' } = {}) {
  const cli = join(distribution, 'scripts/fabraik.mjs');
  const releaseFile = join(distribution, 'release-replies.json');
  const publicFile = join(distribution, 'public-replies.json');
  writeFileSync(releaseFile, JSON.stringify(replies));
  writeFileSync(publicFile, JSON.stringify(publicReplies));
  const fake = installFakeGh('fabraik-update-wire-', `
const { appendFileSync, readFileSync } = require('node:fs');
const args = process.argv.slice(2);
appendFileSync(process.env.FAKE_RELEASE_CALLS, JSON.stringify({ gh: args }) + '\\n');
const replies = JSON.parse(readFileSync(process.env.FAKE_RELEASE, 'utf8'));
${wireAttestation}
const endpoint = args[1];
const headers = endpoint?.includes('/assets/') ? ['-H', 'Accept: application/octet-stream']
  : endpoint?.endsWith('?per_page=100') ? ['--paginate', '--slurp'] : [];
const expected = ['api', endpoint, '--hostname', 'github.com', '--method', 'GET', '-H', 'X-GitHub-Api-Version: 2026-03-10', ...headers];
if (args[0] === 'release') attestRelease(args);
else if (!Object.hasOwn(replies, endpoint) || JSON.stringify(args) !== JSON.stringify(expected)) {
  process.stderr.write('unexpected gh invocation: ' + args.join(' '));
  process.exitCode = 2;
} else process.stdout.write(replies[endpoint]);
`);
  t.after(() => fake.cleanup());
  return (...args) => {
    const callsFile = fake.newCallsFile();
    writeFileSync(callsFile, '');
    // A run with its own preload, which may signal the child, is bounded so a child that outlives it is killed and reaped.
    const result = spawnSync(process.execPath, [releaseFetchPreload, ...(preload ? [preload] : []), cli, ...args], {
      encoding: 'utf8', cwd, ...(preload ? { timeout: 60000, killSignal: 'SIGKILL' } : {}),
      env: fake.env({ ...env, FAKE_RELEASE: releaseFile, FAKE_PUBLIC_RELEASE: publicFile, FAKE_RELEASE_CALLS: callsFile, FAKE_ATTESTED: JSON.stringify(attested), FAKE_CANONICAL: canonical }),
    });
    const calls = readFileSync(callsFile, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)).map((entry) => entry.gh ? { gh: normalizedCall(entry.gh) } : entry);
    return { ...result, calls };
  };
}

function refuseFetch(t) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (input) => {
    calls.push(String(input));
    throw new Error(`unexpected fetch invocation: ${input}`);
  });
  return calls;
}

const installedReceipt = (target) => JSON.parse(readFileSync(join(target, MANIFEST_PATH), 'utf8')).release;
const trackedIndex = (target) => gitAt(target, 'ls-files', '--stage', '-z');

test('ANTI-REGRESSION: update refuses a concurrently replaced installed receipt', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const { target, put, replies } = updateInstallation(t);
  const fetchCalls = refuseFetch(t);
  const lines = []; const calls = [];
  const previous = installedReceipt(target);
  const replacement = { ...previous, id: 167 };
  const reply = fixtureExec(replies);
  let held;
  const status = await runUpdate({ target, tag: NEXT_TAG, exec: (args) => {
    const endpoint = args[1];
    calls.push(args[0] === 'release' ? `release ${endpoint}` : endpoint);
    if (endpoint === 'repos/zaingulel/fabraik/releases/assets/200') {
      const manifest = JSON.parse(readFileSync(join(target, MANIFEST_PATH), 'utf8'));
      put(MANIFEST_PATH, JSON.stringify({ ...manifest, release: replacement }));
      commitFixture(target);
      held = { head: gitAt(target, 'rev-parse', 'HEAD'), index: trackedIndex(target), tree: snapshot(target) };
    }
    return reply(args);
  }, log: (line) => lines.push(line) });
  assert.ok(held, 'the valid candidate request must reach the concurrent commit');
  assert.deepEqual(calls, [
    'release verify',
    'repos/zaingulel/fabraik/releases/tags/0.1.0-fixture.1',
    'repos/zaingulel/fabraik/releases/assets/100',
    'release verify-asset',
    'release verify',
    'repos/zaingulel/fabraik/releases/tags/0.1.0-fixture.2',
    'repos/zaingulel/fabraik/releases/assets/200',
    'release verify-asset',
  ]);
  assert.deepEqual(fetchCalls, []);
  assert.equal(status, 1, lines.join('\n'));
  assert.match(lines.join('\n'), /manifest.*chang|chang.*manifest/i);
  assert.deepEqual(installedReceipt(target), replacement);
  assert.equal(gitAt(target, 'rev-parse', 'HEAD'), held.head);
  assert.equal(trackedIndex(target), held.index);
  assert.deepEqual(snapshot(target), held.tree);
});

test('ANTI-REGRESSION: runtime update refuses an invalid distribution manifest before release reads', (t) => {
  const distribution = runtimeDistribution(t);
  const path = join(distribution, MANIFEST_PATH);
  const failures = [];
  const invalid = [
    { name: 'malformed JSON', write: () => writeFileSync(path, '{'), cause: /factory-manifest\.json.*not valid JSON/i },
    { name: 'unsupported repository', write: () => writeFileSync(path, JSON.stringify({ canonical: 'someone/else', entries: [] })), cause: /unsupported canonical release repository/i },
    { name: 'dangling manifest symlink', write: () => symlinkSync('missing-manifest.json', path, 'file'), cause: /factory-manifest\.json.*(regular file|symlink)/i },
  ];
  for (const { name, write, cause } of invalid) {
    try {
      write();
    } catch (error) {
      if (name !== 'dangling manifest symlink' || process.platform !== 'win32' || /** @type {NodeJS.ErrnoException} */ (error).code !== 'EPERM') throw error;
      t.diagnostic('Skipped dangling manifest symlink because Windows denied symbolic link creation');
      continue;
    }
    const { target, replies } = updateInstallation(t);
    const initial = { tree: snapshot(target), index: trackedIndex(target), receipt: installedReceipt(target) };
    const result = updateWire(t, distribution, replies)('update', NEXT_TAG, '--target', target);
    try {
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.match(result.stdout + result.stderr, cause);
      assert.deepEqual(result.calls, []);
      assert.equal(trackedIndex(target), initial.index);
      assert.deepEqual(installedReceipt(target), initial.receipt);
      assert.deepEqual(snapshot(target), initial.tree);
    } catch (error) {
      failures.push(`${name}: ${/** @type {Error} */ (error).message}`);
    } finally {
      rmSync(path);
    }
  }
  assert.deepEqual(failures, [], failures.join('\n'));
});

test('ANTI-REGRESSION: update refuses the public canonical repository as a target', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const { target, replies } = updateInstallation(t);
  gitAt(target, 'remote', 'add', 'origin', 'https://github.com/merzalimited/fabraik.git');
  const before = { tree: snapshot(target), index: trackedIndex(target), receipt: installedReceipt(target) };
  const fetchCalls = refuseFetch(t);
  const lines = []; const calls = [];
  const reply = fixtureExec(replies);
  const status = await runUpdate({ target, tag: NEXT_TAG, exec: (args) => {
    calls.push(args);
    return reply(args);
  }, log: (line) => lines.push(line) });
  assert.equal(status, 1, lines.join('\n'));
  assert.match(lines.join('\n'), /never update the canonical repository/);
  assert.deepEqual(calls, []);
  assert.deepEqual(fetchCalls, []);
  assert.equal(trackedIndex(target), before.index);
  assert.deepEqual(installedReceipt(target), before.receipt);
  assert.deepEqual(snapshot(target), before.tree);
});

test('release update replaces and renders shared files while preserving the adopter profile', async (t) => {
  const config = '.codex/config.toml';
  const defaults = 'model_auto_compact_token_limit = 200000\nmodel_auto_compact_token_limit_scope = "total"\n';
  const { runUpdate, planUpdate } = await import('./fabraik-update.mjs');
  const { loadRelease } = await import('./fabraik-release.mjs');
  const claudePath = '.claude/agents/builder.md';
  const claudeBytes = '---\nmodel: sonnet\n---\nBuild the approved plan.\n';
  const extra = { [claudePath]: claudeBytes };
  const { target, put, next, replies } = updateInstallation(t, { extra });
  put('.gitignore', starterIgnore()); commitFixture(target);
  put('customer.txt', 'Dirty customer sentinel after ignore block.\n');
  const exec = fixtureExec(replies); const customers = customerSnapshot(target); const before = snapshot(target);
  const plan = planUpdate({ target, previous: await loadRelease({ tag: TAG, exec }), next: await loadRelease({ tag: NEXT_TAG, exec }) });
  assert.ok(plan.writes.some(({ path }) => path === SEAT_PATH)); assert.ok(plan.removals.some(({ path }) => path === 'shared/retired.txt'));
  assert.deepEqual(snapshot(target), before);
  const lines = [];
  assert.equal(await runUpdate({ target, tag: NEXT_TAG, exec, log: (line) => lines.push(line) }), 0, lines.join('\n'));
  assert.equal(readFileSync(join(target, SEAT_PATH), 'utf8'), NEW_RENDERED);
  assert.equal(readFileSync(join(target, claudePath), 'utf8'), claudeBytes);
  assert.equal(readFileSync(join(target, '.githooks/fixture'), 'utf8'), NEW_HOOK);
  assert.equal(readFileSync(join(target, 'AGENTS.md'), 'utf8'), `# Adopter synthetic fixture\n${REGION_START}\nNext shared rules.\n${REGION_END}\nAdopter product tail.\n`);
  assert.equal(lstatSync(join(target, 'shared/retired.txt'), { throwIfNoEntry: false }), undefined);
  assert.equal(readFileSync(join(target, 'shared/new.txt'), 'utf8'), 'New shared bytes.\n');
  const manifest = JSON.parse(readFileSync(join(target, MANIFEST_PATH), 'utf8'));
  assert.deepEqual(manifest.release, { tag: NEXT_TAG, id: 20, assetId: 200, digest: next.metadata.assets[0].digest });
  assert.deepEqual(manifest.seatDefaults, { codex: { builder: { model: 'gpt-6-sol' } } });
  assert.deepEqual(customerSnapshot(target), { ...customers, [config]: `${DEFAULT_CODEX_CONFIG_MODE}:${hash(defaults)}` });
  commitFixture(target); const updated = snapshot(target);
  assert.equal(await runUpdate({ target, tag: NEXT_TAG, exec, log: () => {} }), 3);
  assert.deepEqual(snapshot(target), updated);
  // Runtime-only distribution, removed source fixture, and poisoned cwd/repository variables.
  const wire = updateInstallation(t, { extra });
  wire.put('.gitignore', starterIgnore());
  const wireManifest = JSON.parse(readFileSync(join(wire.target, MANIFEST_PATH), 'utf8'));
  delete wireManifest.release;
  wire.put(MANIFEST_PATH, JSON.stringify(wireManifest)); commitFixture(wire.target);
  wire.put('customer.txt', 'Dirty customer sentinel after ignore block.\n');
  const custom = '# Owner CLI configuration.\nmodel = "cli-owner"\ncount = 1\namount = 1.0\n[profiles.custom]\napproval_policy = "on-request"\n';
  wire.put(config, custom);
  const distribution = runtimeDistribution(t);
  const sentinel = installation(t); commitFixture(sentinel.target); const sentinelBefore = snapshot(sentinel.target);
  const run = updateWire(t, distribution, wire.replies, {
    cwd: sentinel.target, env: { GIT_DIR: join(sentinel.target, '.git'), GIT_WORK_TREE: sentinel.target, GIT_INDEX_FILE: join(sentinel.target, '.git/index') },
  });
  const wireCustomers = customerSnapshot(wire.target);
  const wireConfigMode = lstatSync(join(wire.target, config)).mode;
  const result = run('update', NEXT_TAG, '--target', wire.target, '--from', TAG);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(readFileSync(join(wire.target, SEAT_PATH), 'utf8'), NEW_RENDERED);
  assert.equal(readFileSync(join(wire.target, claudePath), 'utf8'), claudeBytes);
  assert.deepEqual(JSON.parse(readFileSync(join(wire.target, MANIFEST_PATH), 'utf8')).release, { tag: NEXT_TAG, id: 20, assetId: 200, digest: wire.next.metadata.assets[0].digest });
  assert.equal(readFileSync(join(wire.target, config), 'utf8'), defaults + custom);
  const { parse } = createRequire(import.meta.url)(join(distribution, PARSER, 'dist/index.cjs'));
  assert.deepEqual(structuredClone(parse(readFileSync(join(wire.target, config), 'utf8'), { integersAsBigInt: true })), {
    model_auto_compact_token_limit: 200000n, model_auto_compact_token_limit_scope: 'total', model: 'cli-owner', count: 1n, amount: 1,
    profiles: { custom: { approval_policy: 'on-request' } },
  });
  assert.deepEqual(customerSnapshot(wire.target), { ...wireCustomers, [config]: `${wireConfigMode}:${hash(defaults + custom)}` });
  const check = run('check', '--target', wire.target);
  assert.equal(check.status, 0, check.stdout + check.stderr);
  commitFixture(wire.target);
  const privateValue = 'PRIVATE_CONFIG_SENTINEL_724';
  wire.put(config, `secret = "${privateValue}\n`);
  const refusedBefore = snapshot(wire.target);
  const refused = run('update', NEXT_TAG, '--target', wire.target);
  assert.equal(refused.status, 1, refused.stdout + refused.stderr);
  assert.match(refused.stdout + refused.stderr, /config\.toml.*TOML/i);
  assert.match(refused.stdout + refused.stderr, /nothing was written/i);
  assert.doesNotMatch(refused.stdout + refused.stderr, new RegExp(privateValue));
  assert.deepEqual(snapshot(wire.target), refusedBefore);
  assert.deepEqual(snapshot(sentinel.target), sentinelBefore);
});

test('update preserves non-executable permission bits on a verified no-op', { skip: process.platform === 'win32' ? 'Windows does not expose the disk executable bit protected by this test.' : false }, async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const { target, replies } = updateInstallation(t);
  const exec = fixtureExec(replies); const first = [];
  assert.equal(await runUpdate({ target, tag: NEXT_TAG, exec, log: (line) => first.push(line) }), 0, first.join('\n'));
  commitFixture(target);
  chmodSync(join(target, '.githooks/fixture'), 0o775);
  chmodSync(join(target, SEAT_PATH), 0o600);
  assert.equal(gitAt(target, 'config', '--get', 'core.fileMode').trim(), 'true');
  assert.equal(lstatSync(join(target, '.githooks/fixture')).mode & 0o777, 0o775);
  assert.equal(lstatSync(join(target, SEAT_PATH)).mode & 0o777, 0o600);
  const before = snapshot(target); const lines = [];
  assert.equal(await runUpdate({ target, tag: NEXT_TAG, exec, log: (line) => lines.push(line) }), 3, lines.join('\n'));
  assert.match(lines.join('\n'), /verified no-op/);
  assert.deepEqual(snapshot(target), before);
  assert.equal(lstatSync(join(target, '.githooks/fixture')).mode & 0o777, 0o775);
  assert.equal(lstatSync(join(target, SEAT_PATH)).mode & 0o777, 0o600);
});

// An installation whose checkout takes modes from the index and whose next release only swaps the executable
// classification of `.githooks/fixture` (to 100644) and `shared/gain.txt` (to 100755).
function modeOnlyInstallation(t) {
  const { target, put } = installation(t);
  const hook = '.githooks/fixture'; const gain = 'shared/gain.txt';
  const gainText = 'Gain executable classification only.\n';
  const files = { 'AGENTS.md': REGION, [hook]: HOOK, [gain]: gainText };
  const previous = versionFixture(TAG, files); const next = versionFixture(NEXT_TAG, files);
  const entryOf = (path) => /** @type {FixtureEntry} */ (next.payload.manifest.entries.find((entry) => entry.path === path));
  delete entryOf(hook).executable;
  entryOf(gain).executable = true;
  next.bytes = JSON.stringify(next.payload);
  next.metadata.assets[0].size = Buffer.byteLength(next.bytes);
  next.metadata.assets[0].digest = `sha256:${hash(next.bytes)}`;
  put(gain, gainText);
  put(MANIFEST_PATH, JSON.stringify({ ...previous.payload.manifest, release: { tag: TAG, id: 10, assetId: 100, digest: previous.metadata.assets[0].digest } }));
  gitAt(target, 'config', 'core.fileMode', 'false');
  gitAt(target, 'add', '--all');
  gitAt(target, 'update-index', '--chmod=+x', '--', hook);
  gitAt(target, 'update-index', '--chmod=-x', '--', gain);
  commitFixture(target);
  assert.equal(gitAt(target, 'config', '--get', 'core.fileMode').trim(), 'false');
  const replies = updateReplies(previous, next);
  return { target, hook, gain, next, replies, exec: fixtureExec(replies) };
}

test('update applies mode-only releases through the Git index', async (t) => {
  const config = '.codex/config.toml';
  const defaults = 'model_auto_compact_token_limit = 200000\nmodel_auto_compact_token_limit_scope = "total"\n';
  const { runUpdate } = await import('./fabraik-update.mjs');
  const { target, hook, gain, next, exec } = modeOnlyInstallation(t);
  const indexEntry = (path) => {
    const row = gitAt(target, 'ls-files', '--stage', '--', path).trim();
    const match = /^(100644|100755) ([0-9a-f]+) 0\t(.+)$/.exec(row);
    assert.ok(match, row); assert.equal(match[3], path);
    return { mode: match[1], blob: match[2] };
  };
  const oldHook = indexEntry(hook); const oldGain = indexEntry(gain);
  assert.equal(oldHook.mode, '100755'); assert.equal(oldGain.mode, '100644');
  const hookBytes = readFileSync(join(target, hook)); const gainBytes = readFileSync(join(target, gain));
  const manual = readFileSync(join(target, 'AGENTS.md')); const customers = customerSnapshot(target);
  const lines = [];
  assert.equal(await runUpdate({ target, tag: NEXT_TAG, exec, log: (line) => lines.push(line) }), 0, lines.join('\n'));
  assert.match(lines.join('\n'), /update: updated/);
  assert.match(lines.join('\n'), /affected paths.*\.githooks\/fixture.*shared\/gain\.txt/);
  assert.ok(lines.join('\n').includes(JSON.stringify(config)), 'report owner config among affected paths');
  assert.deepEqual(indexEntry(hook), { mode: '100644', blob: oldHook.blob });
  assert.deepEqual(indexEntry(gain), { mode: '100755', blob: oldGain.blob });
  assert.deepEqual(readFileSync(join(target, hook)), hookBytes);
  assert.deepEqual(readFileSync(join(target, gain)), gainBytes);
  assert.deepEqual(readFileSync(join(target, 'AGENTS.md')), manual);
  assert.deepEqual(customerSnapshot(target), { ...customers, [config]: `${DEFAULT_CODEX_CONFIG_MODE}:${hash(defaults)}` });
  assert.deepEqual(JSON.parse(readFileSync(join(target, MANIFEST_PATH), 'utf8')).release, { tag: NEXT_TAG, id: 20, assetId: 200, digest: next.metadata.assets[0].digest });
  commitFixture(target); const before = snapshot(target); const noop = [];
  assert.equal(await runUpdate({ target, tag: NEXT_TAG, exec, log: (line) => noop.push(line) }), 3, noop.join('\n'));
  assert.match(noop.join('\n'), /verified no-op/); assert.deepEqual(snapshot(target), before);
});

// The worktree outside `.git`, with the index rows, so a restored tree compares equal whatever Git rewrote inside `.git`.
const liveState = (target) => ({ tree: Object.fromEntries(Object.entries(snapshot(target)).filter(([path]) => !path.startsWith('.git/'))), index: trackedIndex(target) });
const slashed = (path) => String(path).replaceAll('\\', '/');
const inActivationFolder = (path) => /\/\.fabraik-activation-[^/]+\//.test(slashed(path));
// The manifest bytes with the `.githooks/fixture` entry left out, in the serialization the update writes.
const withoutHookEntry = (data) => {
  const manifest = JSON.parse(String(data));
  return Buffer.from(`${JSON.stringify({ ...manifest, entries: manifest.entries.filter(({ path }) => path !== '.githooks/fixture') }, null, 2)}\n`);
};
/**
 * Runs an update with each named `fs` function, and `child_process.spawnSync`, wrapped for the run; a wrapper takes the
 * native function first. Every rename and link the run makes is recorded as its two paths.
 * @param {import('node:test').TestContext} context @param {string} target @param {(args: string[]) => string} exec
 * @param {{ fs?: Partial<Record<WrappedFs, (native: Function, ...args: any[]) => unknown>>, spawnSync?: (native: Function, ...args: any[]) => unknown }} wrappers any because each wraps a differently typed native
 * @typedef {'chmodSync' | 'linkSync' | 'lstatSync' | 'mkdirSync' | 'renameSync' | 'rmdirSync' | 'unlinkSync' | 'writeFileSync'} WrappedFs
 */
async function wrappedUpdate(context, target, exec, wrappers) {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const moves = [];
  const mocks = [];
  for (const name of new Set(/** @type {WrappedFs[]} */ (['renameSync', 'linkSync', ...Object.keys(wrappers.fs ?? {})]))) {
    const native = fs[name];
    const wrapper = wrappers.fs?.[name] ?? ((call, ...args) => call(...args));
    mocks.push(context.mock.method(fs, name, (...args) => {
      if (name === 'renameSync' || name === 'linkSync') moves.push(args.slice(0, 2).map(String));
      return wrapper((...callArgs) => Reflect.apply(native, fs, callArgs), ...args);
    }));
  }
  if (wrappers.spawnSync) {
    const native = childProcess.spawnSync; const wrapper = wrappers.spawnSync;
    mocks.push(context.mock.method(childProcess, 'spawnSync', (...args) => wrapper((...callArgs) => Reflect.apply(native, childProcess, callArgs), ...args)));
  }
  syncBuiltinESMExports();
  const lines = [];
  let status;
  try {
    status = await runUpdate({ target, tag: NEXT_TAG, exec, log: (line) => lines.push(line) });
  } finally {
    for (const mock of mocks) mock.mock.restore();
    syncBuiltinESMExports();
  }
  return { status, output: lines.join('\n'), moves };
}

// new behaviour: the oracle is the manifest's executable classification and the tree as it stood before the run.
test('refuses a file mode that differs from the manifest', async (t) => {
  await t.test('on disk', { skip: process.platform === 'win32' ? 'Windows does not expose the disk executable bit this case changes.' : false }, async (child) => {
    const { target, replies } = updateInstallation(child);
    const before = liveState(target);
    let fired = false;
    // The link probe follows every staged write and its first stat, so the mode changes only before verification.
    const run = await wrappedUpdate(child, target, fixtureExec(replies), { fs: { linkSync: (call, existing, link) => {
      if (!fired && slashed(link).endsWith('/link-probe')) {
        fired = true;
        fs.chmodSync(join(dirname(link), 'staged', '.githooks/fixture'), 0o644);
      }
      return call(existing, link);
    } } });
    assert.ok(fired, 'the wrapper must set the staged hook file to a non-executable mode after its first stat');
    assert.equal(run.status, 1, run.output);
    assert.ok(run.output.includes('.githooks/fixture: the staged file\'s mode differs from the planned mode'), run.output);
    assert.deepEqual(run.moves.filter((paths) => !paths.every(inActivationFolder)), []);
    assert.deepEqual(liveState(target), before);
  });

  await t.test('in the index', async (child) => {
    const { target, gain, exec } = modeOnlyInstallation(child);
    const before = liveState(target);
    let fired = false;
    const run = await wrappedUpdate(child, target, exec, { spawnSync: (call, file, args, options) => {
      const at = !fired && file === 'git' && Array.isArray(args) && args.includes('update-index') ? args.findIndex((arg) => arg.startsWith('100755,') && arg.endsWith(`,${gain}`)) : -1;
      if (at === -1) return call(file, args, options);
      fired = true;
      return call(file, args.with(at, args[at].replace('100755,', '100644,')), options);
    } });
    assert.ok(fired, `the wrapper must record ${gain} as 100644`);
    assert.equal(run.status, 1, run.output);
    // The read-back after recording refuses it, before the final manifest check could.
    assert.ok(run.output.includes(`${gain}: the index records mode 100644 for it, and the plan gives it 100755`), run.output);
    assert.deepEqual(liveState(target), before);
  });
});

// new behaviour: the oracle is the verified release's bytes and the tree as it stood before the run.
test('refuses a candidate file whose bytes differ from the verified manifest', async (t) => {
  const { target, replies } = updateInstallation(t);
  const before = liveState(target);
  let fired = false;
  const run = await wrappedUpdate(t, target, fixtureExec(replies), { fs: { writeFileSync: (call, path, data, ...rest) => {
    if (!slashed(path).endsWith('/.githooks/fixture')) return call(path, data, ...rest);
    fired = true;
    return call(path, Buffer.concat([Buffer.from(data), Buffer.from('// altered\n')]), ...rest);
  } } });
  assert.ok(fired, 'the wrapper must alter the hook file bytes');
  assert.equal(run.status, 1, run.output);
  assert.deepEqual(run.moves.filter((paths) => !paths.every(inActivationFolder)), []);
  assert.deepEqual(liveState(target), before);
});

// new behaviour: the oracle is the tree as it stood before the run; the replacement keeps the staged bytes and
// mode, so only the staged file's identity tells it apart.
test('refuses a staged file replaced after it was written', async (t) => {
  const { target, replies } = updateInstallation(t);
  const before = liveState(target);
  let fired = false;
  // The link probe follows every staged write and its first stat, so the replacement lands before verification.
  const run = await wrappedUpdate(t, target, fixtureExec(replies), { fs: { linkSync: (call, existing, link) => {
    if (!fired && slashed(link).endsWith('/link-probe')) {
      fired = true;
      const staged = join(dirname(link), 'staged', '.githooks/fixture');
      const swap = `${staged}.other`;
      fs.writeFileSync(swap, readFileSync(staged));
      fs.chmodSync(swap, lstatSync(staged).mode & 0o777);
      fs.renameSync(swap, staged);
    }
    return call(existing, link);
  } } });
  assert.ok(fired, 'the wrapper must replace the staged hook file with the same bytes and mode');
  assert.equal(run.status, 1, run.output);
  assert.ok(run.output.includes('.githooks/fixture: the staged file was replaced after it was written'), run.output);
  assert.deepEqual(run.moves.filter((paths) => !paths.every(inActivationFolder)), []);
  assert.deepEqual(liveState(target), before);
});

// new behaviour: the oracle is the target's own folder, which no publication may write through, and the tree before
// the run.
test('refuses a planned path whose parent became a symlink after its preflight', async (t) => {
  const fresh = 'fresh'; const path = `${fresh}/new.txt`;
  const { target, replies } = updateInstallation(t, { added: { [path]: 'New shared bytes in a new folder.\n' } });
  const outside = mkdtempSync(join(tmpdir(), 'fabraik-outside-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  const before = liveState(target);
  let fired = false;
  // The folder this run creates for the path is a link to the outside folder by the time the path is published.
  const run = await wrappedUpdate(t, target, fixtureExec(replies), { fs: { mkdirSync: (call, folder, ...rest) => {
    if (fired || inActivationFolder(folder) || !slashed(folder).endsWith(`/${fresh}`)) return call(folder, ...rest);
    fired = true;
    symlinkSync(outside, folder, process.platform === 'win32' ? 'junction' : 'dir');
  } } });
  assert.ok(fired, `the wrapper must put a link at ${fresh} in place of the folder the run creates`);
  assert.equal(run.status, 4, run.output);
  assert.match(run.output, new RegExp(`${path}: its parent [^\\n]*${fresh} is a symlink`));
  assert.ok(run.output.includes(`${fresh} (a folder this run created, now a symlink, so it was left as it stands)`), run.output);
  assert.deepEqual(readdirSync(outside), []);
  assert.ok(lstatSync(join(target, fresh)).isSymbolicLink());
  // The link is the one this test planted, which a restore leaves to its owner and names, with the activation folder.
  const others = ({ tree, index }) => ({ tree: Object.fromEntries(Object.entries(tree).filter(([entry]) => entry !== fresh && !entry.startsWith('.fabraik-activation-'))), index });
  assert.deepEqual(others(liveState(target)), others(before));
});

// new behaviour: the oracle is the planned receipt, which lists `.githooks/fixture`, and the tree before the run.
test('refuses an installed manifest that differs from the planned receipt', async (t) => {
  await t.test('staged', async (child) => {
    const { target, replies } = updateInstallation(child);
    const before = liveState(target);
    let fired = false;
    const run = await wrappedUpdate(child, target, fixtureExec(replies), { fs: { writeFileSync: (call, path, data, ...rest) => {
      if (!slashed(path).endsWith(`/${MANIFEST_PATH}`)) return call(path, data, ...rest);
      fired = true;
      return call(path, withoutHookEntry(data), ...rest);
    } } });
    assert.ok(fired, 'the wrapper must drop the hook entry from the written manifest');
    assert.equal(run.status, 1, run.output);
    assert.deepEqual(run.moves.filter((paths) => !paths.every(inActivationFolder)), []);
    assert.deepEqual(liveState(target), before);
  });

  // Declared absence: the baseline publishes through no link, so the wrapper never fires there.
  await t.test('live', async (child) => {
    const { target, replies } = updateInstallation(child);
    const before = liveState(target);
    let rewritten;
    const run = await wrappedUpdate(child, target, fixtureExec(replies), { fs: { linkSync: (call, existing, live) => {
      const result = call(existing, live);
      if (rewritten === undefined && slashed(live).endsWith(`/${MANIFEST_PATH}`) && !inActivationFolder(live)) {
        rewritten = withoutHookEntry(readFileSync(live));
        fs.writeFileSync(live, rewritten);
      }
      return result;
    } } });
    assert.ok(rewritten, 'the wrapper must rewrite the live manifest in place after linking it');
    assert.equal(run.status, 4, run.output);
    assert.ok(run.output.includes(MANIFEST_PATH), run.output);
    assert.deepEqual(readFileSync(join(target, MANIFEST_PATH)), rewritten);
    const after = liveState(target);
    const others = (tree) => Object.fromEntries(Object.entries(tree).filter(([path]) => path !== MANIFEST_PATH && !path.startsWith('.fabraik-activation-')));
    assert.deepEqual({ tree: others(after.tree), index: after.index }, { tree: others(before.tree), index: before.index });
  });
});

// new behaviour: the oracle is the tree, modes and index rows as they stood before the run.
test('a failed activation leaves the prior tree', async (t) => {
  await t.test('an index write fails', async (child) => {
    const { target, exec } = modeOnlyInstallation(child);
    const before = liveState(target);
    let batches = 0;
    const run = await wrappedUpdate(child, target, exec, { spawnSync: (call, file, args, options) => {
      if (file !== 'git' || !Array.isArray(args) || !args.includes('update-index')) return call(file, args, options);
      batches += 1;
      if (batches !== 2) return call(file, args, options);
      return { pid: 0, output: [null, '', 'fixture update-index failure'], stdout: '', stderr: 'fixture update-index failure', status: 1, signal: null };
    } });
    assert.ok(batches >= 2, 'the wrapper must fail the second update-index batch');
    assert.equal(run.status, 1, run.output);
    assert.deepEqual(liveState(target), before);
  });

  // Declared absence: the baseline records no index row, so the wrapper never fires there.
  await t.test('the read-back after recording fails', async (child) => {
    const { target, exec } = modeOnlyInstallation(child);
    const before = liveState(target);
    let recorded = false;
    let fired = false;
    const run = await wrappedUpdate(child, target, exec, { spawnSync: (call, file, args, options) => {
      if (file === 'git' && Array.isArray(args) && args.includes('update-index')) recorded = true;
      else if (recorded && !fired && file === 'git' && Array.isArray(args) && args.includes('ls-files')) {
        fired = true;
        return { pid: 0, output: [null, '', 'fixture ls-files failure'], stdout: '', stderr: 'fixture ls-files failure', status: 1, signal: null };
      }
      return call(file, args, options);
    } });
    assert.ok(fired, 'the wrapper must fail the first index read after recording');
    assert.equal(run.status, 1, run.output);
    assert.ok(run.output.includes('fixture ls-files failure'), run.output);
    assert.deepEqual(liveState(target), before);
  });

  // Declared absence: the baseline records no index row, so the wrapper never fires there.
  await t.test('the read-back after recording fails and another command then stages one of its paths', async (child) => {
    const { target, gain, exec } = modeOnlyInstallation(child);
    const before = liveState(target);
    // A blob already in the repository, unlike the row this run records for the path, at the mode the run attempted for
    // it, so a comparison of the mode alone would still accept the row.
    const blob = gitAt(target, 'rev-parse', 'HEAD:AGENTS.md').trim();
    let recorded = false;
    let changed;
    const run = await wrappedUpdate(child, target, exec, { spawnSync: (call, file, args, options) => {
      if (file === 'git' && Array.isArray(args) && args.includes('update-index')) recorded = true;
      else if (recorded && changed === undefined && file === 'git' && Array.isArray(args) && args.includes('ls-files')) {
        const update = call('git', ['-C', target, 'update-index', '--cacheinfo', `100755,${blob},${gain}`], options);
        assert.equal(update.status, 0, update.stderr);
        changed = `100755 ${blob} 0\t${gain}`;
        return { pid: 0, output: [null, '', 'fixture ls-files failure'], stdout: '', stderr: 'fixture ls-files failure', status: 1, signal: null };
      }
      return call(file, args, options);
    } });
    assert.ok(changed, `the wrapper must stage other bytes at ${gain} and fail the first index read after recording`);
    assert.equal(run.status, 4, run.output);
    assert.ok(run.output.includes(`the index row of ${gain} (changed after this run recorded it`), run.output);
    const expected = before.index.split('\0').map((row) => (row.endsWith(`\t${gain}`) ? changed : row)).join('\0');
    assert.equal(trackedIndex(target), expected);
    const others = (tree) => Object.fromEntries(Object.entries(tree).filter(([path]) => !path.startsWith('.fabraik-activation-')));
    assert.deepEqual(others(liveState(target).tree), others(before.tree));
  });
});

// new behaviour: the oracle is the folder the run created for a new path, which the injected fault keeps in place.
test('a rollback names a folder it created and could not remove', async (t) => {
  const fresh = 'fresh'; const path = `${fresh}/new.txt`;
  const { target, replies } = updateInstallation(t, { added: { [path]: 'New shared bytes in a new folder.\n' } });
  let removals = 0;
  const run = await wrappedUpdate(t, target, fixtureExec(replies), { fs: {
    linkSync: (call, existing, live) => {
      if (!slashed(live).endsWith(`/${path}`) || inActivationFolder(live)) return call(existing, live);
      throw fixtureFault('fixture publication failure');
    },
    rmdirSync: (call, folder, ...rest) => {
      if (!slashed(folder).endsWith(`/${fresh}`)) return call(folder, ...rest);
      removals += 1;
      throw fixtureFault('fixture rmdir failure');
    },
  } });
  assert.equal(removals, 1, `the wrapper must fail the restore's removal of ${fresh}`);
  assert.equal(run.status, 4, run.output);
  assert.ok(run.output.includes(`${fresh} (a folder this run created, and it could not be removed: fixture rmdir failure)`), run.output);
  assert.ok(lstatSync(join(target, fresh)).isDirectory());
});

// new behaviour: the oracle is the tree as it stood before the run, which never held the folder another process removed.
test('a rollback counts a folder it created and another process removed as removed', async (t) => {
  const fresh = 'fresh'; const path = `${fresh}/new.txt`;
  const { target, replies } = updateInstallation(t, { added: { [path]: 'New shared bytes in a new folder.\n' } });
  const before = liveState(target);
  let fired = false;
  const run = await wrappedUpdate(t, target, fixtureExec(replies), { fs: { linkSync: (call, existing, live) => {
    if (!slashed(live).endsWith(`/${path}`) || inActivationFolder(live)) return call(existing, live);
    fired = true;
    fs.rmdirSync(join(target, fresh));
    throw fixtureFault('fixture publication failure');
  } } });
  assert.ok(fired, `the wrapper must remove ${fresh} and fail the publication of ${path}`);
  assert.equal(run.status, 1, run.output);
  assert.ok(!run.output.includes(`${fresh} (`), run.output);
  assert.deepEqual(liveState(target), before);
});

// new behaviour: the oracle is the empty folder with a distinct inode that the wrapper put in place of the one the run
// created. It is empty because an ordinary folder removal would already refuse a non-empty folder.
test('a rollback leaves a folder it created that another folder replaced', async (t) => {
  const fresh = 'fresh'; const path = `${fresh}/new.txt`;
  const { target, replies } = updateInstallation(t, { added: { [path]: 'New shared bytes in a new folder.\n' } });
  let fired = false;
  const run = await wrappedUpdate(t, target, fixtureExec(replies), { fs: { linkSync: (call, existing, live) => {
    if (!slashed(live).endsWith(`/${path}`) || inActivationFolder(live)) return call(existing, live);
    fired = true;
    // Made while the run's folder still stands, so it cannot take that folder's inode.
    fs.mkdirSync(join(target, `${fresh}.other`));
    fs.rmdirSync(join(target, fresh));
    fs.renameSync(join(target, `${fresh}.other`), join(target, fresh));
    throw fixtureFault('fixture publication failure');
  } } });
  assert.ok(fired, `the wrapper must replace ${fresh} with another folder and fail the publication of ${path}`);
  assert.equal(run.status, 4, run.output);
  assert.ok(run.output.includes(`${fresh} (a folder this run created, now replaced by another folder, so it was left as it stands)`), run.output);
  assert.deepEqual(readdirSync(join(target, fresh)), []);
});

// new behaviour: the oracle is the published file the link now points at, outside the target, which no restore
// may remove.
test('a rollback removes no published file through a parent that became a symlink', async (t) => {
  const { target, replies } = updateInstallation(t);
  const aside = mkdtempSync(join(tmpdir(), 'fabraik-aside-'));
  t.after(() => rmSync(aside, { recursive: true, force: true }));
  const path = '.githooks/fixture';
  let published = false;
  let fired = false;
  // Once the hook file is published, its folder moves outside the target behind a link, and the next publication fails.
  const run = await wrappedUpdate(t, target, fixtureExec(replies), { fs: { linkSync: (call, existing, live) => {
    if (inActivationFolder(live)) return call(existing, live);
    if (!published) {
      published = slashed(live).endsWith(`/${path}`);
      return call(existing, live);
    }
    fired = true;
    fs.renameSync(join(target, '.githooks'), join(aside, '.githooks'));
    symlinkSync(join(aside, '.githooks'), join(target, '.githooks'), process.platform === 'win32' ? 'junction' : 'dir');
    throw fixtureFault('fixture publication failure');
  } } });
  assert.ok(fired, `the wrapper must link the folder of ${path} outside the target after its publication`);
  assert.equal(run.status, 4, run.output);
  assert.ok(lstatSync(join(aside, path), { throwIfNoEntry: false }), 'the file behind the link must not be removed');
  assert.equal(readFileSync(join(aside, path), 'utf8'), NEW_HOOK);
  assert.ok(run.output.includes(`${path} (this run's file could not be removed`), run.output);
});

// new behaviour: the oracle is a folder outside the target, which no restore may write into, and the backup the
// activation folder keeps.
test('a rollback puts no backup back through a parent that became a symlink', async (t) => {
  const { target, replies } = updateInstallation(t);
  const outside = mkdtempSync(join(tmpdir(), 'fabraik-outside-'));
  const aside = mkdtempSync(join(tmpdir(), 'fabraik-aside-'));
  t.after(() => { rmSync(outside, { recursive: true, force: true }); rmSync(aside, { recursive: true, force: true }); });
  const path = '.githooks/fixture';
  let fired = false;
  // Once the hook file is backed up, its folder becomes a link outside the target, so its publication then fails.
  const run = await wrappedUpdate(t, target, fixtureExec(replies), { fs: { renameSync: (call, from, to) => {
    const result = call(from, to);
    if (!fired && slashed(from).endsWith(`/${path}`) && !inActivationFolder(from) && inActivationFolder(to)) {
      fired = true;
      const folder = dirname(String(from));
      fs.renameSync(folder, join(aside, '.githooks'));
      symlinkSync(outside, folder, process.platform === 'win32' ? 'junction' : 'dir');
    }
    return result;
  } } });
  assert.ok(fired, `the wrapper must link the folder of ${path} outside the target after its backup`);
  assert.equal(run.status, 4, run.output);
  assert.deepEqual(readdirSync(outside), []);
  const [folder] = readdirSync(target).filter((entry) => entry.startsWith('.fabraik-activation-'));
  assert.ok(lstatSync(join(target, folder, 'backup', path)).isFile());
  assert.ok(run.output.includes(`${path} (its previous file could not be put back, and it is ${folder}/backup/${path}`), run.output);
});

const gitRefusal = (message) => ({ pid: 0, output: [null, '', message], stdout: '', stderr: message, status: 1, signal: null });

// new behaviour: the oracle is the index as it stood before the run, with the row another command staged at a path of
// the batch this run never reached; that row is the planned one, so only the batches that ran tell it apart.
test('a rollback undoes no index row of a batch that never ran', async (t) => {
  for (const readBack of ['fails', 'succeeds']) {
    await t.test(`the first batch fails, another command stages a later batch's path with its planned row, and the read-back ${readBack}`, async (child) => {
      const { target, hook, gain, exec } = modeOnlyInstallation(child);
      const before = liveState(target);
      const blob = gitAt(target, 'rev-parse', `HEAD:${hook}`).trim();
      let firstBatch;
      let staged;
      const run = await wrappedUpdate(child, target, exec, { spawnSync: (call, file, args, options) => {
        const git = file === 'git' && Array.isArray(args);
        if (git && firstBatch === undefined && args.includes('update-index')) {
          firstBatch = args.filter((arg) => arg.includes(','));
          return gitRefusal('fixture update-index failure');
        }
        if (git && firstBatch !== undefined && staged === undefined && args.includes('ls-files')) {
          const update = call('git', ['-C', target, 'update-index', '--cacheinfo', `100644,${blob},${hook}`], options);
          assert.equal(update.status, 0, update.stderr);
          staged = `100644 ${blob} 0\t${hook}`;
          if (readBack === 'fails') return gitRefusal('fixture ls-files failure');
        }
        return call(file, args, options);
      } });
      assert.deepEqual(firstBatch?.map((arg) => arg.replace(/,[0-9a-f]+,/, ',<blob>,')), [`100755,<blob>,${gain}`], 'the first batch records only the gained executable');
      assert.ok(staged, `the wrapper must stage ${hook} with its planned row at the read-back after the failed batch`);
      assert.equal(run.status, 1, run.output);
      const expected = before.index.split('\0').map((row) => (row.endsWith(`\t${hook}`) ? staged : row)).join('\0');
      assert.equal(trackedIndex(target), expected);
      assert.deepEqual(liveState(target).tree, before.tree);
    });
  }
});

/**
 * Runs `activate` with each named `fs` function wrapped for the run; a wrapper takes the native function first.
 * @param {import('node:test').TestContext} context @param {Parameters<typeof import('./activation.mjs').activate>[0]} activation
 * @param {Partial<Record<'lstatSync' | 'mkdirSync', (native: Function, ...args: any[]) => unknown>>} wrappers any because each wraps a differently typed native
 */
async function wrappedActivate(context, activation, wrappers) {
  const { activate } = await import('./activation.mjs');
  const mocks = Object.entries(wrappers).map(([name, wrapper]) => {
    const native = fs[/** @type {'lstatSync' | 'mkdirSync'} */ (name)];
    return context.mock.method(fs, /** @type {'lstatSync' | 'mkdirSync'} */ (name), (...args) => wrapper((...callArgs) => Reflect.apply(native, fs, callArgs), ...args));
  });
  syncBuiltinESMExports();
  try {
    return await activate(activation);
  } finally {
    for (const mock of mocks) mock.mock.restore();
    syncBuiltinESMExports();
  }
}

// new behaviour: the oracle is the folder the run created, which the fault in its first identity read leaves on disk.
test('a rollback names and leaves a folder it created whose identity could not be read', async (t) => {
  const { target, fixture } = installation(t);
  const fresh = join(target, 'fresh');
  let fired = false;
  // The identity read just after the folder is made, not the look for a missing folder, which takes no bigint.
  const result = await wrappedActivate(t, {
    root: target, writes: [{ path: 'fresh/new.txt', data: 'New bytes in a new folder.\n', prior: null }],
    manifest: { entries: fixture.payload.manifest.entries }, plannedManifestBytes: readFileSync(join(target, MANIFEST_PATH)),
  }, { lstatSync: (call, path, options) => {
    if (!fired && path === fresh && options?.bigint === true && options.throwIfNoEntry === undefined) {
      fired = true;
      throw fixtureFault('fixture lstat failure');
    }
    return call(path, options);
  } });
  assert.ok(fired, 'the wrapper must fail the first identity read of the created folder');
  assert.ok('restored' in result && result.restored === false, JSON.stringify(result));
  assert.match(result.cause, /fixture lstat failure/);
  assert.ok(result.kept.some((line) => line.startsWith('fresh (a folder this run created')), JSON.stringify(result.kept));
  assert.ok(lstatSync(fresh).isDirectory());
});

// new behaviour: the oracle is a folder outside the target, which no folder this run creates may land in.
test('activation creates no folder through a parent that became a symlink after it was created', async (t) => {
  const { target, fixture } = installation(t);
  const outside = mkdtempSync(join(tmpdir(), 'fabraik-outside-'));
  const aside = mkdtempSync(join(tmpdir(), 'fabraik-aside-'));
  t.after(() => { rmSync(outside, { recursive: true, force: true }); rmSync(aside, { recursive: true, force: true }); });
  const fresh = join(target, 'fresh');
  let fired = false;
  // Once the first level is made, it moves aside and a link to the outside folder takes its place.
  const result = await wrappedActivate(t, {
    root: target, writes: [{ path: 'fresh/deep/new.txt', data: 'New bytes two folders down.\n', prior: null }],
    manifest: { entries: fixture.payload.manifest.entries }, plannedManifestBytes: readFileSync(join(target, MANIFEST_PATH)),
  }, { mkdirSync: (call, path, ...rest) => {
    const made = call(path, ...rest);
    if (!fired && path === fresh) {
      fired = true;
      fs.renameSync(fresh, join(aside, 'fresh'));
      symlinkSync(outside, fresh, process.platform === 'win32' ? 'junction' : 'dir');
    }
    return made;
  } });
  assert.ok(fired, 'the wrapper must link the first created level outside the target');
  assert.ok('restored' in result, JSON.stringify(result));
  assert.deepEqual(readdirSync(outside), []);
});

// The activation folder an update left in the target.
const activationFolder = (target) => readdirSync(target).filter((entry) => entry.startsWith('.fabraik-activation-'))[0];

// new behaviour: the oracle is a file outside the target that is a hard link to the backup this run moved aside, so it
// passes the backup identity check; only the backup containment check refuses to restore through the link, leaving the
// outside file untouched, and no restore may link it into the target or remove it.
test('a rollback puts back no backup whose folder became a symlink', async (t) => {
  const { target, replies } = updateInstallation(t);
  const outside = mkdtempSync(join(tmpdir(), 'fabraik-outside-'));
  const aside = mkdtempSync(join(tmpdir(), 'fabraik-aside-'));
  t.after(() => { rmSync(outside, { recursive: true, force: true }); rmSync(aside, { recursive: true, force: true }); });
  const path = '.githooks/fixture';
  const victim = readFileSync(join(target, path));
  const outsideFile = join(outside, 'fixture');
  let fired = false;
  // At the hook file's publication, after its backup, the backup's folder moves aside and a link outside takes its place, and the publication fails.
  const run = await wrappedUpdate(t, target, fixtureExec(replies), { fs: { linkSync: (call, existing, live) => {
    if (fired || inActivationFolder(live) || !slashed(live).endsWith(`/${path}`)) return call(existing, live);
    fired = true;
    const backups = join(target, activationFolder(target), 'backup', '.githooks');
    fs.renameSync(backups, join(aside, '.githooks'));
    fs.linkSync(join(aside, '.githooks', 'fixture'), outsideFile);
    symlinkSync(outside, backups, process.platform === 'win32' ? 'junction' : 'dir');
    throw fixtureFault('fixture publication failure');
  } } });
  assert.ok(fired, `the wrapper must link the backup folder of ${path} outside the target at its publication`);
  assert.deepEqual(readdirSync(outside), ['fixture']);
  assert.equal(lstatSync(outsideFile).ino, lstatSync(join(aside, '.githooks', 'fixture')).ino, 'the outside file must be the backup this run moved aside');
  assert.deepEqual(readFileSync(outsideFile), victim);
  // The backup and the outside link name the file; the rollback added no third link.
  assert.equal(lstatSync(outsideFile).nlink, 2);
  assert.equal(run.status, 4, run.output);
  assert.ok(run.output.includes(`${path} (its previous file could not be put back, and it is ${activationFolder(target)}/backup/${path}`), run.output);
});

// new behaviour: the oracle is the file the wrapper put at the backup path, with the backup's bytes and mode, which
// is not the file this run moved aside.
test('a rollback keeps a backup replaced by another file with the same bytes', async (t) => {
  const { target, replies } = updateInstallation(t);
  const path = '.githooks/fixture';
  let replacement;
  const run = await wrappedUpdate(t, target, fixtureExec(replies), { fs: { linkSync: (call, existing, live) => {
    if (replacement !== undefined || inActivationFolder(live) || !slashed(live).endsWith(`/${path}`)) return call(existing, live);
    const backup = join(target, activationFolder(target), 'backup', path);
    // Written beside the backup while it stands, so it is another file.
    fs.writeFileSync(`${backup}.other`, readFileSync(backup));
    fs.chmodSync(`${backup}.other`, lstatSync(backup).mode & 0o777);
    fs.renameSync(`${backup}.other`, backup);
    replacement = lstatSync(backup).ino;
    throw fixtureFault('fixture publication failure');
  } } });
  assert.ok(replacement !== undefined, `the wrapper must replace the backup of ${path} at its publication`);
  assert.equal(run.status, 4, run.output);
  const folder = activationFolder(target);
  assert.ok(run.output.includes(`${folder}/backup/${path}`), run.output);
  assert.equal(lstatSync(join(target, folder, 'backup', path)).ino, replacement);
  assert.equal(lstatSync(join(target, path), { throwIfNoEntry: false }), undefined);
});

// new behaviour: the oracle is the saved file the wrapper put at the live path, its bytes and inode, and the tree as it
// stood once the save was made, outside the activation folder.
test('a rollback puts back a file saved over its path between its check and its backup', async (t) => {
  const { target, replies } = updateInstallation(t);
  // The first entry the next release lists, and so the first planned replacement and the first backup.
  const first = 'AGENTS.md';
  const live = join(target, first);
  const saved = Buffer.from('Saved by the customer between the check and the backup.\n');
  let savedIno;
  let afterSave;
  // The backup folder is made after the live file passed its check and before the rename moves it aside.
  const run = await wrappedUpdate(t, target, fixtureExec(replies), { fs: { mkdirSync: (call, folder, ...rest) => {
    if (savedIno === undefined && inActivationFolder(folder) && slashed(folder).endsWith('/backup')) {
      // An editor's atomic save: a sibling file renamed over the path, so the saved file has its own inode.
      fs.writeFileSync(`${live}.save`, saved);
      fs.renameSync(`${live}.save`, live);
      savedIno = lstatSync(live).ino;
      const { tree, index } = liveState(target);
      afterSave = { tree: Object.fromEntries(Object.entries(tree).filter(([path]) => !path.startsWith('.fabraik-activation-'))), index };
    }
    return call(folder, ...rest);
  } } });
  assert.ok(savedIno !== undefined, `the wrapper must save over ${first} as its backup folder is made`);
  assert.equal(run.status, 1, run.output);
  assert.ok(run.output.includes(`${first} changed since it was read, so it was not overwritten`), run.output);
  assert.deepEqual(readFileSync(live), saved);
  assert.equal(lstatSync(live).ino, savedIno);
  assert.equal(activationFolder(target), undefined);
  assert.deepEqual(liveState(target), afterSave);
});

// existing behaviour: the identity read of a backup just after its rename landed in c3a2753, before this test; the
// oracle is the backup this run moved aside, still in the activation folder with the live bytes read before the run.
test('a rollback keeps and names a backup whose identity could not be read once moved aside', async (t) => {
  const { target, replies } = updateInstallation(t);
  const path = '.githooks/fixture';
  const victim = readFileSync(join(target, path));
  let fired = false;
  // The first lstat of the backup file's own path is its identity read, since containment reads only the folders above it.
  const run = await wrappedUpdate(t, target, fixtureExec(replies), { fs: { lstatSync: (call, file, ...rest) => {
    if (!fired && inActivationFolder(file) && slashed(file).endsWith(`/backup/${path}`)) {
      fired = true;
      throw fixtureFault('fixture identity read failure');
    }
    return call(file, ...rest);
  } } });
  assert.ok(fired, `the wrapper must fail the identity read of the backup of ${path}`);
  assert.equal(run.status, 4, run.output);
  const folder = activationFolder(target);
  assert.ok(run.output.includes(`${path} (its previous file was not put back: ${folder}/backup/${path} could not be identified once moved aside`), run.output);
  assert.deepEqual(readFileSync(join(target, folder, 'backup', path)), victim);
  assert.equal(lstatSync(join(target, path), { throwIfNoEntry: false }), undefined);
});

// new behaviour: the oracle is the tree as it stood before the run; the linked folder holds the staged file itself, so
// only its place, outside the target, tells it apart.
test('refuses a staged copy whose folder became a symlink after it was written', async (t) => {
  const { target, replies } = updateInstallation(t);
  const aside = mkdtempSync(join(tmpdir(), 'fabraik-aside-'));
  t.after(() => rmSync(aside, { recursive: true, force: true }));
  const before = liveState(target);
  let fired = false;
  // The fixture's own move, which the wrapped rename records among the update's moves.
  let fixtureMove = ['', ''];
  // The link probe follows every staged write and its first stat, so the folder moves before verification.
  const run = await wrappedUpdate(t, target, fixtureExec(replies), { fs: { linkSync: (call, existing, link) => {
    const result = call(existing, link);
    if (!fired && slashed(link).endsWith('/link-probe')) {
      fired = true;
      const staged = join(dirname(link), 'staged', '.githooks');
      fixtureMove = [staged, join(aside, '.githooks')];
      fs.renameSync(staged, join(aside, '.githooks'));
      symlinkSync(join(aside, '.githooks'), staged, process.platform === 'win32' ? 'junction' : 'dir');
    }
    return result;
  } } });
  assert.ok(fired, 'the wrapper must move the staged hook folder outside the target behind a link');
  assert.equal(run.status, 1, run.output);
  assert.match(run.output, /staged\/\.githooks\/fixture: its parent [^\n]* is a symlink/);
  assert.deepEqual(run.moves.filter((paths) => !paths.every(inActivationFolder) && !(paths[0] === fixtureMove[0] && paths[1] === fixtureMove[1])), []);
  assert.deepEqual(liveState(target), before);
});

// Signals the update's own process at its first `hash-object`, which both the in-place writes and a staged activation
// reach only after changing the live tree; the marker file the environment names records that it fired.
const INTERRUPT_PRELOAD = `--import=data:text/javascript;base64,${Buffer.from(`
import childProcess from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const native = childProcess.spawnSync;
let fired = false;
childProcess.spawnSync = (file, args, options) => {
  if (!fired && file === 'git' && Array.isArray(args) && args.includes('hash-object')) {
    fired = true;
    writeFileSync(process.env.FIXTURE_INTERRUPTED, '');
    process.kill(process.pid, 'SIGTERM');
  }
  return native(file, args, options);
};
syncBuiltinESMExports();
`).toString('base64')}`;

// new behaviour: the oracle is the tree, modes and index rows as they stood before the run, and the plan's message.
test('a caught interruption during activation restores the prior tree', { skip: process.platform === 'win32' ? 'Windows has no SIGTERM a process can send itself and catch.' : false }, (t) => {
  const { target, replies } = modeOnlyInstallation(t);
  const distribution = runtimeDistribution(t);
  const marker = join(distribution, 'interrupted');
  const before = liveState(target);
  const result = updateWire(t, distribution, replies, { preload: INTERRUPT_PRELOAD, env: { FIXTURE_INTERRUPTED: marker } })('update', NEXT_TAG, '--target', target);
  const output = result.stdout + result.stderr;
  assert.ok(lstatSync(marker, { throwIfNoEntry: false }), 'the preload must signal the update at its first hash-object');
  assert.equal(result.signal, null, output);
  assert.equal(result.status, 1, output);
  assert.match(output, /interrupted by SIGTERM/);
  assert.deepEqual(liveState(target), before);
});

const fixtureFault = (message) => Object.assign(new Error(message), { code: 'EIO' });
// The target-relative path of a live path the run names under its resolved root.
const underRoot = (target, path) => slashed(path).slice(slashed(realpathSync(target)).length + 1);
// A run that kept a save at `first`: exit 4, the save in place, the prior bytes as one backup in the activation folder the
// output names, and every other path and index row as it stood before.
function assertKeptSave(target, before, run, first, saved) {
  assert.equal(run.status, 4, run.output);
  assert.deepEqual(readFileSync(join(target, first)), saved);
  const after = liveState(target);
  const backups = Object.keys(after.tree).filter((path) => path.startsWith('.fabraik-activation-') && path.endsWith(`/${first}`) && after.tree[path] === before.tree[first]);
  assert.equal(backups.length, 1, `one backup of ${first} with its prior bytes: ${JSON.stringify(Object.keys(after.tree))}`);
  assert.ok(run.output.includes(backups[0].split('/')[0]), run.output);
  const others = (tree) => Object.fromEntries(Object.entries(tree).filter(([path]) => path !== first && !path.startsWith('.fabraik-activation-')));
  assert.deepEqual({ tree: others(after.tree), index: after.index }, { tree: others(before.tree), index: before.index });
}

// new behaviour: the oracle is the bytes the fault wrapper saved and the tree as it stood before the run.
test('a rollback keeps a file saved over a written path', async (t) => {
  const saved = Buffer.from('Saved by the customer over a written path.\n');

  await t.test('saved before its backup', async (child) => {
    const { target, replies } = updateInstallation(child);
    // The first entry the next release lists, and so the first planned replacement.
    const first = 'AGENTS.md';
    const before = liveState(target);
    // The two verified release assets are written first, so the third write is the first under the target.
    let writes = 0;
    let fired = false;
    const run = await wrappedUpdate(child, target, fixtureExec(replies), { fs: { writeFileSync: (call, path, data, ...rest) => {
      writes += 1;
      if (writes === 3) {
        fired = true;
        call(join(target, first), saved);
      }
      return call(path, data, ...rest);
    } } });
    assert.ok(fired, 'the wrapper must save over the first planned replacement at the third write');
    // Refused before its backup rename: the saved file never left its path.
    assert.deepEqual(run.moves.filter((paths) => !paths.every(inActivationFolder)), []);
    assert.deepEqual(readFileSync(join(target, first)), saved);
    const [mode] = before.tree[first].split(':');
    assert.deepEqual(liveState(target), { tree: { ...before.tree, [first]: `${mode}:${hash(saved)}` }, index: before.index });
    assert.equal(run.status, 1, run.output);
    assert.ok(run.output.includes(first), run.output);
  });

  // Declared absence: the baseline publishes through no link, so the wrapper never fires there.
  await t.test('in place after publication', async (child) => {
    const { target, replies } = updateInstallation(child);
    const before = liveState(target);
    const published = [];
    let fired = false;
    const run = await wrappedUpdate(child, target, fixtureExec(replies), { fs: { linkSync: (call, existing, live) => {
      if (inActivationFolder(live)) return call(existing, live);
      published.push(live);
      if (published.length !== 3) return call(existing, live);
      fired = true;
      // An editor's save through the path, which keeps the published file's device and inode.
      fs.writeFileSync(published[0], saved);
      throw fixtureFault('fixture publication failure');
    } } });
    assert.ok(fired, 'the wrapper must save over the first published file in place at the third publication');
    const first = underRoot(target, published[0]);
    assertKeptSave(target, before, run, first, saved);
    // The kept file has no second link in the activation folder, which a retry would refuse as hard-linked.
    assert.equal(lstatSync(join(target, first)).nlink, 1);
    const [folder] = readdirSync(target).filter((entry) => entry.startsWith('.fabraik-activation-'));
    assert.equal(lstatSync(join(target, folder, 'staged', first), { throwIfNoEntry: false }), undefined);
  });

  // Declared absence: the baseline publishes through no link, so the wrapper never fires there.
  await t.test('in place after publication, with its staged copy since replaced', async (child) => {
    const { target, replies } = updateInstallation(child);
    const before = liveState(target);
    const replacement = Buffer.from('Another file now at the staged path.\n');
    const published = [];
    let fired = false;
    const run = await wrappedUpdate(child, target, fixtureExec(replies), { fs: { linkSync: (call, existing, live) => {
      if (inActivationFolder(live)) return call(existing, live);
      published.push({ live, existing });
      if (published.length !== 3) return call(existing, live);
      fired = true;
      fs.writeFileSync(published[0].live, saved);
      // Written beside the staged copy while it stands, so it is another file.
      const swap = `${published[0].existing}.other`;
      fs.writeFileSync(swap, replacement);
      fs.renameSync(swap, published[0].existing);
      throw fixtureFault('fixture publication failure');
    } } });
    assert.ok(fired, 'the wrapper must save over the first published file and replace its staged copy at the third publication');
    const first = underRoot(target, published[0].live);
    assertKeptSave(target, before, run, first, saved);
    const [folder] = readdirSync(target).filter((entry) => entry.startsWith('.fabraik-activation-'));
    assert.ok(lstatSync(join(target, folder, 'staged', first), { throwIfNoEntry: false }), 'the replaced staged copy must be left');
    assert.deepEqual(readFileSync(join(target, folder, 'staged', first)), replacement);
    assert.ok(run.output.includes(`its staged copy ${folder}/staged/${first} was left as it stands`), run.output);
  });

  // Declared absence: the baseline publishes through no link, so the wrapper never fires there.
  await t.test('in place after publication, with its staged folder since linked outside the target', async (child) => {
    const { target, replies } = updateInstallation(child);
    const outside = mkdtempSync(join(tmpdir(), 'fabraik-outside-'));
    const aside = mkdtempSync(join(tmpdir(), 'fabraik-aside-'));
    child.after(() => { rmSync(outside, { recursive: true, force: true }); rmSync(aside, { recursive: true, force: true }); });
    const published = [];
    let fired = false;
    let outsideFile;
    const run = await wrappedUpdate(child, target, fixtureExec(replies), { fs: { linkSync: (call, existing, live) => {
      if (inActivationFolder(live)) return call(existing, live);
      published.push({ live, existing });
      if (published.length !== 3) return call(existing, live);
      fired = true;
      fs.writeFileSync(published[0].live, saved);
      // The staged copy's folder moves aside, and a link to an outside folder takes its place. The outside folder holds
      // a hard link to the staged copy itself, so its dev and ino match what this run staged and hold the saved bytes the
      // published path shares with it; only the containment check can keep it.
      const folder = dirname(published[0].existing);
      outsideFile = join(outside, basename(published[0].existing));
      fs.linkSync(published[0].existing, outsideFile);
      fs.renameSync(folder, join(aside, basename(folder)));
      symlinkSync(outside, folder, process.platform === 'win32' ? 'junction' : 'dir');
      throw fixtureFault('fixture publication failure');
    } } });
    assert.ok(fired, 'the wrapper must save over the first published file and link its staged folder outside the target at the third publication');
    assert.equal(run.status, 4, run.output);
    assert.ok(lstatSync(outsideFile, { throwIfNoEntry: false }), 'nothing outside the target may be removed');
    assert.deepEqual(readFileSync(outsideFile), saved);
    assert.deepEqual(readdirSync(outside), [basename(outsideFile)]);
    const copy = `.fabraik-activation-${slashed(published[0].existing).split('/.fabraik-activation-')[1]}`;
    assert.ok(run.output.includes(`its staged copy ${copy} was left as it stands`), run.output);
  });

  // Declared absence: the baseline publishes through no link, so the wrapper never fires there.
  await t.test('by replacement after publication', async (child) => {
    const { target, replies } = updateInstallation(child);
    const before = liveState(target);
    const published = [];
    let fired = false;
    const run = await wrappedUpdate(child, target, fixtureExec(replies), { fs: { linkSync: (call, existing, live) => {
      if (inActivationFolder(live)) return call(existing, live);
      published.push(live);
      if (published.length !== 3) return call(existing, live);
      fired = true;
      const replacement = `${published[0]}.saved`;
      fs.writeFileSync(replacement, saved);
      fs.renameSync(replacement, published[0]);
      throw fixtureFault('fixture publication failure');
    } } });
    assert.ok(fired, 'the wrapper must rename a new file over the first published path at the third publication');
    const first = underRoot(target, published[0]);
    assertKeptSave(target, before, run, first, saved);
    // The kept line is the only report of the path, and it names both why the file was kept and the backup it replaced.
    assert.equal(run.output.split(`${first} (`).length - 1, 1, run.output);
    const keptLine = run.output.split('\n').find((line) => line.includes(`${first} (`));
    assert.ok(keptLine, run.output);
    assert.ok(keptLine.includes('changed after this run wrote it, so it was left as it is'), run.output);
    assert.ok(keptLine.includes('the file it replaced is'), run.output);
  });

  // A file saved at the path between the restore's removal of this run's file and the relink of its backup.
  await t.test('saved during the restore', async (child) => {
    const { target, replies } = updateInstallation(child);
    const before = liveState(target);
    const published = [];
    let fired = false;
    const run = await wrappedUpdate(child, target, fixtureExec(replies), { fs: {
      linkSync: (call, existing, live) => {
        if (inActivationFolder(live)) return call(existing, live);
        published.push(slashed(live));
        if (published.length !== 3) return call(existing, live);
        throw fixtureFault('fixture publication failure');
      },
      unlinkSync: (call, path) => {
        const result = call(path);
        if (!fired && slashed(path) === published[0]) {
          fired = true;
          fs.writeFileSync(path, saved);
        }
        return result;
      },
    } });
    assert.ok(fired, 'the wrapper must save at the first published path once the restore removes this run\'s file');
    const first = underRoot(target, published[0]);
    assertKeptSave(target, before, run, first, saved);
    assert.ok(run.output.includes(`${first} (its previous file could not be put back`), run.output);
  });

  // Declared absence: the baseline backs up nothing, so the wrapper never fires there.
  await t.test('a replacement whose publication failed', async (child) => {
    const { target, replies } = updateInstallation(child);
    const before = liveState(target);
    const backedUp = new Set();
    let fired = false;
    const run = await wrappedUpdate(child, target, fixtureExec(replies), { fs: {
      renameSync: (call, from, to) => {
        const result = call(from, to);
        if (!inActivationFolder(from) && inActivationFolder(to)) backedUp.add(slashed(from));
        return result;
      },
      linkSync: (call, existing, live) => {
        if (fired || !backedUp.has(slashed(live))) return call(existing, live);
        fired = true;
        throw fixtureFault('fixture publication failure');
      },
    } });
    assert.ok(fired, 'the wrapper must fail the first replacement\'s publication after its backup');
    assert.equal(run.status, 1, run.output);
    assert.deepEqual(liveState(target), before);
  });

  // Declared absence: the baseline makes no link probe, so the wrapper never fires there.
  await t.test('no hard links', async (child) => {
    const { target, replies } = updateInstallation(child);
    const before = liveState(target);
    let fired = false;
    const run = await wrappedUpdate(child, target, fixtureExec(replies), { fs: { linkSync: (call, existing, live) => {
      if (fired || !inActivationFolder(live)) return call(existing, live);
      fired = true;
      throw Object.assign(new Error('fixture: operation not permitted'), { code: 'EPERM' });
    } } });
    assert.ok(fired, 'the wrapper must refuse the link probe');
    assert.equal(run.status, 1, run.output);
    assert.match(run.output, /hard links/);
    assert.deepEqual(run.moves.filter((paths) => !paths.every(inActivationFolder)), []);
    assert.deepEqual(liveState(target), before);
  });
});

// new behaviour: the oracle is the hooks path Git reads back and the callback's recorded call.
test('a run that only sets the hooks path makes no hard-link probe and sets the hooks path', async (t) => {
  const { activate } = await import('./activation.mjs');
  const { target, fixture } = installation(t);
  assert.equal(spawnSync('git', ['-C', target, 'config', '--local', '--get', 'core.hooksPath'], { encoding: 'utf8', env: gitEnvironment() }).status, 1);
  let probed = 0; let hooksCalls = 0;
  const mock = t.mock.method(fs, 'linkSync', (existing, live) => {
    if (inActivationFolder(live)) { probed += 1; throw Object.assign(new Error('fixture: operation not permitted'), { code: 'EPERM' }); }
    return Reflect.apply(linkSync, fs, [existing, live]);
  });
  syncBuiltinESMExports();
  let result;
  try {
    result = await activate({ root: target, writes: [], manifest: fixture.payload.manifest, plannedManifestBytes: readFileSync(join(target, MANIFEST_PATH)), hooksPath: () => { hooksCalls += 1; } });
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
  assert.deepEqual(result, { done: true });
  assert.equal(probed, 0);
  assert.equal(hooksCalls, 1);
  assert.equal(gitAt(target, 'config', '--local', '--get', 'core.hooksPath').trim(), '.githooks');
});

// new behaviour: the oracle is the row the wrapper changed and the index rows as they stood before the run.
test('a rollback keeps an index row or hooks path changed after this run wrote it', async (t) => {
  // Declared absence: the baseline reads no rows back after the failed batch, so the wrapper never changes one there.
  await t.test('index row', async (child) => {
    const { target, exec } = modeOnlyInstallation(child);
    const before = liveState(target);
    // A blob already in the repository, unlike any row's own.
    const blob = gitAt(target, 'rev-parse', 'HEAD:AGENTS.md').trim();
    let batches = 0;
    let written;
    let changed;
    const run = await wrappedUpdate(child, target, exec, { spawnSync: (call, file, args, options) => {
      const git = file === 'git' && Array.isArray(args);
      if (git && batches < 2 && args.includes('update-index')) {
        batches += 1;
        if (batches === 1) {
          written = args[args.indexOf('--cacheinfo') + 1].split(',');
          return call(file, args, options);
        }
        return { pid: 0, output: [null, '', 'fixture update-index failure'], stdout: '', stderr: 'fixture update-index failure', status: 1, signal: null };
      }
      const result = call(file, args, options);
      if (git && batches === 2 && changed === undefined) {
        const [mode, , path] = written;
        const update = call('git', ['-C', target, 'update-index', '--cacheinfo', `${mode},${blob},${path}`], options);
        assert.equal(update.status, 0, update.stderr);
        changed = { path, row: `${mode} ${blob} 0\t${path}` };
      }
      return result;
    } });
    assert.ok(changed, 'the wrapper must change a row of the first batch after the read-back following the failed second batch');
    assert.equal(run.status, 4, run.output);
    assert.ok(run.output.includes(changed.path), run.output);
    const expected = before.index.split('\0').map((row) => (row.endsWith(`\t${changed.path}`) ? changed.row : row)).join('\0');
    assert.equal(trackedIndex(target), expected);
  });
});

test('update refuses an edited rendered seat with its diff and zero writes', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const fixture = updateInstallation(t);
  fixture.put(SEAT_PATH, OLD_RENDERED.replace('Build the approved plan.', 'Customer edited charter.\u001b[31m'));
  commitFixture(fixture.target);
  const before = snapshot(fixture.target); const lines = [];
  assert.equal(await runUpdate({ target: fixture.target, tag: NEXT_TAG, exec: fixtureExec(fixture.replies), log: (line) => lines.push(line) }), 1);
  const output = lines.join('\n');
  assert.match(output, /diff.*builder.toml/); assert.match(output, /-developer_instructions.*Build the approved plan/);
  assert.match(output, /\+developer_instructions.*Customer edited charter/); assert.ok(!output.includes('\u001b'));
  assert.match(output, /nothing was written/); assert.match(output, /restore.*committed settings baseline/);
  assert.deepEqual(snapshot(fixture.target), before);
  const distribution = runtimeDistribution(t);
  writeFileSync(join(distribution, MANIFEST_PATH), JSON.stringify(fixture.previous.payload.manifest));
  const wire = updateWire(t, distribution, fixture.replies)('update', NEXT_TAG, '--target', fixture.target);
  assert.equal(wire.status, 1, wire.stdout + wire.stderr); assert.match(wire.stdout, /diff.*builder.toml/);
  assert.deepEqual(snapshot(fixture.target), before);
  // Every refusal preserves full disk and index bytes, including customer files.
  for (const [change, cause] of /** @type {[(f: ReturnType<typeof updateInstallation>) => void, RegExp][]} */ ([
    [(f) => { const m = JSON.parse(readFileSync(join(f.target, MANIFEST_PATH), 'utf8')); delete m.release; f.put(MANIFEST_PATH, JSON.stringify(m)); commitFixture(f.target); }, /no installed release baseline/],
    [(f) => f.put(MANIFEST_PATH, '{'), /factory-manifest\.json.*not valid JSON/],
    [(f) => { const m = JSON.parse(readFileSync(join(f.target, MANIFEST_PATH), 'utf8')); m.release.digest = 'bad'; f.put(MANIFEST_PATH, JSON.stringify(m)); }, /invalid release record/],
    [(f) => f.put(SETTINGS_PATH, '{'), /factory-settings\.json.*not valid JSON/],
    [(f) => f.put('shared/new.txt', 'Customer occupied sentinel.\n'), /shared\/new\.txt: new path is occupied/],
    [(f) => { rmSync(join(f.target, SEAT_PATH)); symlinkSync(join(f.target, 'customer.txt'), join(f.target, SEAT_PATH)); }, /builder\.toml.*not a regular file.*symlink/],
    [(f) => gitAt(f.target, 'update-index', '--skip-worktree', '--', SEAT_PATH), /builder\.toml: index marks skip-worktree or assume-unchanged/],
    [(f) => gitAt(f.target, 'update-index', '--assume-unchanged', '--', SETTINGS_PATH), /factory-settings\.json: index marks skip-worktree or assume-unchanged/],
    [(f) => { f.put('.gitignore', 'shared/new.txt\n'); commitFixture(f.target); }, /affected path is ignored.*shared\/new\.txt/],
    [(f) => { gitAt(f.target, 'remote', 'add', 'origin', `https://github.com/${CANONICAL}`); }, /never update the canonical repository/],
    [(f) => { f.put('.githooks/fixture', 'Edited committed hook\n'); commitFixture(f.target); }, /fixture: edited shared bytes/],
    [(f) => { f.put('AGENTS.md', `# Customer\n${REGION_START}\n${REGION}${REGION_END}\n` + 'x'.repeat(32768)); commitFixture(f.target); }, /resulting root AGENTS\.md reaches the default combined allowance/],
  ])) {
    const f = updateInstallation(t); change(f); const held = snapshot(f.target); const observed = [];
    assert.equal(await runUpdate({ target: f.target, tag: NEXT_TAG, exec: fixtureExec(f.replies), log: (line) => observed.push(line) }), 1, observed.join('\n'));
    assert.match(observed.join('\n'), /refused.*nothing was written/);
    assert.match(observed.join('\n'), cause); assert.deepEqual(snapshot(f.target), held);
  }
});

test('update refuses a forged retired entry with its true hash and zero writes', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const fixture = updateInstallation(t); const path = 'customer/forged-retirement.txt'; const sentinel = 'Customer file, never shared by either release.\n';
  fixture.put(path, sentinel);
  const manifest = JSON.parse(readFileSync(join(fixture.target, MANIFEST_PATH), 'utf8'));
  manifest.entries.push({ path, sha256: hash(sentinel) });
  assert.equal(manifest.entries.at(-1).sha256, hash(readFileSync(join(fixture.target, path))));
  fixture.put(MANIFEST_PATH, JSON.stringify(manifest)); commitFixture(fixture.target);
  const before = snapshot(fixture.target); const lines = [];
  const status = await runUpdate({ target: fixture.target, tag: NEXT_TAG, exec: fixtureExec(fixture.replies), log: (line) => lines.push(line) });
  assert.equal(readFileSync(join(fixture.target, path), 'utf8'), sentinel);
  assert.equal(status, 1, lines.join('\n'));
  assert.match(lines.join('\n'), /complete.*entry.*trusted previous release.*restore/i);
  assert.deepEqual(snapshot(fixture.target), before);
});

// The fixture release for full init includes the guide and the starter manual's required security link target.
const GUIDE = '# The workflow\n\nHow a job runs.\n';
const GUARD_SKILL_PATH = '.agents/skills/shared-files/SKILL.md';
const GUARD_SKILL_TEXT = '# Shared files\n\n## Guard and capability activation\n';
/** @param {(payload: FixturePayload) => void} [change] */
const initRelease = (change = () => {}) => releaseFixture((payload) => {
  for (const [path, text] of [['docs/AI-WORKFLOW.md', GUIDE], [GUARD_SKILL_PATH, GUARD_SKILL_TEXT]]) {
    payload.manifest.entries.push({ path, sha256: hash(text) });
    payload.files.push({ path, base64: Buffer.from(text).toString('base64') });
  }
  change(payload);
});
// A copy of the workflow that is the top folder of its own git work tree, its HEAD carrying `tags`: its manifest is
// the fixture release's manifest and its sources, which stand only under src/, that release's bytes. Each case gets its
// own target repository.
const INIT_PACKAGE = `${JSON.stringify({ name: 'fixture-workflow', private: true, engines: { node: '>=20.19.0' }, scripts: { 'lint:docs': 'node scripts/gates/candidate.mjs run lint:docs', prepare: 'git config core.hooksPath .githooks || true', test: 'npm run test:scripts', 'test:scripts': 'node scripts/gates/candidate.mjs run test:scripts', 'tree:lint:docs': 'node scripts/doc-lint.mjs', 'tree:test:scripts': 'node --test "scripts/lib/*.test.mjs"' }, devDependencies: { '@eslint/js': '^10.0.1', eslint: '^10.5.0', globals: '^17.6.0' } }, null, 2)}\n`;
// The board is an existing GitHub Project, so an install reads it with one graphql call that initFrom answers; every other gh call is a release call.
const INIT_ANSWERS = validateAnswers({ version: 1, runtimes: ['claude'], board: { owner: 'octocat', ownerType: 'user', repository: 'widgets', project: 7 }, greptile: false, herdr: false, docsSite: 'off', directDocs: false, userInterface: false, webInterface: false, codingStandards: 'starter', testingStrategy: 'starter' }, 'answers');
function taggedSource(t, tags, release = initRelease()) {
  const base = mkdtempSync(join(tmpdir(), 'fabraik-init-release-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const source = join(base, 'source'); const target = join(base, 'target');
  const env = { ...gitEnvironment(), GIT_CONFIG_GLOBAL: join(base, 'absent-config'), GIT_CONFIG_NOSYSTEM: '1', XDG_CONFIG_HOME: join(base, 'config') };
  const files = {
    ...Object.fromEntries(release.payload.files.map(({ path, base64 }) => [sourcePath(path), Buffer.from(base64, 'base64')])),
    'src/AGENTS.md': `# Workflow\n${REGION_START}\n${REGION}${REGION_END}\n`,
    'AGENTS.md': '# Workflow\n\nThis repository\'s own text.\n',
    'package.json': INIT_PACKAGE,
    ...Object.fromEntries(CARRIED_PATHS.map((path) => [path, '// A carried fixture file.\n'])),
    [MANIFEST_PATH]: `${JSON.stringify(release.payload.manifest, null, 2)}\n`,
  };
  for (const [path, data] of Object.entries(files)) { mkdirSync(dirname(join(source, path)), { recursive: true }); writeFileSync(join(source, path), data); }
  for (const folder of [source, target]) {
    const init = spawnSync('git', ['init', '--quiet', folder], { encoding: 'utf8', env });
    assert.equal(init.status, 0, init.stderr);
  }
  commitFixture(source);
  for (const tag of tags) gitAt(source, 'tag', tag);
  // The commit the release must attest: the one `source` is at now.
  return { source, target, env, get commit() { return gitAt(source, 'rev-parse', 'HEAD').trim(); } };
}
const projectField = (id, name, options) => ({ id, name, dataType: 'SINGLE_SELECT', options: options.map((option, at) => ({ id: `${id}_${at}`, name: option })) });
const PROJECT_REPLY = JSON.stringify({ data: { user: { login: 'octocat', projectV2: { id: 'PVT_board', number: 7, closed: false, fields: { totalCount: 2, nodes: [projectField('PVTSSF_status', 'Status', STATUS_OPTIONS), projectField('PVTSSF_routing', ROUTING_FIELD, ROUTING_OPTIONS)] } } } } });
async function initFrom(fx, exec, answers = INIT_ANSWERS) {
  const { runInit } = await import('./init.mjs');
  const lines = []; const calls = [];
  const code = await runInit({ yes: true, source: fx.source, target: fx.target, readAnswers: async () => answers, exec: (args) => { calls.push(args); return args[0] === 'api' && args[1] === 'graphql' ? PROJECT_REPLY : exec(args); }, log: (line) => lines.push(line), env: fx.env });
  return { code, output: lines.join('\n'), calls };
}
const releaseCall = (args) => args[0] === 'release' || args[1].startsWith(`repos/${CANONICAL}/releases`);

test('a fresh install from a release tag records that release, and check and update then need no --from', async (t) => {
  const { runCheck } = await import('./fabraik-check.mjs');
  const { runUpdate } = await import('./fabraik-update.mjs');
  const fx = taggedSource(t, [TAG]);
  const fetchCalls = refuseFetch(t);
  const release = initRelease();
  const installed = await initFrom(fx, transport(release, fx.commit).exec);
  assert.equal(installed.code, 0, installed.output);
  // The record is the canonical metadata of the release the copy was proven equal to: id 10, asset 100 and its digest.
  assert.deepEqual(JSON.parse(readFileSync(join(fx.target, MANIFEST_PATH), 'utf8')).release, { tag: TAG, id: 10, assetId: 100, digest: release.metadata.assets[0].digest });
  commitFixture(fx.target);
  // A second run over a target that already holds a manifest proves its release again, with the same four calls.
  const rerun = await initFrom(fx, transport(release, fx.commit).exec);
  assert.equal(rerun.code, 3, rerun.output);
  const proof = installed.calls.filter(releaseCall).map(normalizedCall);
  assert.equal(proof.length, 4);
  assert.deepEqual(rerun.calls.filter(releaseCall).map(normalizedCall), proof);
  // The install verified the answered project, number 7, before it wrote anything.
  assert.equal(installed.calls.filter((args) => args[1] === 'graphql' && args.some((arg) => arg.includes('projectV2(number:7)'))).length, 1);
  const checked = [];
  await runCheck({ target: fx.target, exec: checkTransport(release, [[release.metadata]]), log: (line) => checked.push(line) });
  const output = checked.join('\n');
  assert.doesNotMatch(output, /no installed release baseline/);
  assert.doesNotMatch(output, /^drift: .*unavailable/m);
  assert.doesNotMatch(output, /^lag: unavailable/m);
  assert.match(output, /^drift: healthy/m);
  assert.match(output, /^lag: 0 published releases after 0\.1\.0-fixture\.1;/m);
  const next = versionFixture(NEXT_TAG, { 'AGENTS.md': 'Next shared rules.\n', '.githooks/fixture': NEW_HOOK, [GUARD_SKILL_PATH]: GUARD_SKILL_TEXT });
  const updated = [];
  assert.equal(await runUpdate({ target: fx.target, tag: NEXT_TAG, exec: fixtureExec(updateReplies(release, next)), log: (line) => updated.push(line) }), 0, updated.join('\n'));
  assert.deepEqual(JSON.parse(readFileSync(join(fx.target, MANIFEST_PATH), 'utf8')).release, { tag: NEXT_TAG, id: 20, assetId: 200, digest: next.metadata.assets[0].digest });
  assert.deepEqual(fetchCalls, []);
});

test('ANTI-REGRESSION: a tagged fresh install preserves the customer licence and installs Fabraik notices', async (t) => {
  const root = '.agents/licenses/fabraik/';
  const manifest = readManifest(process.cwd());
  const notices = ['LICENSE', 'COPYRIGHT', 'prism-react-renderer-2.4.1.LICENSE', '.gitattributes'].map((file) => {
    const path = root + file;
    const entry = manifest.entries.find((entry) => entry.path === path);
    assert.ok(entry, `missing canonical notice manifest entry: ${path}`);
    const bytes = readFileSync(join('src', path));
    return { entry, bytes };
  });
  const release = initRelease((payload) => {
    for (const { entry, bytes } of notices) {
      payload.manifest.entries.push(entry);
      payload.files.push({ path: entry.path, base64: bytes.toString('base64') });
    }
  });
  const fx = taggedSource(t, [TAG], release);
  const customer = {
    LICENSE: 'Customer licence.\n',
    COPYRIGHT: 'Customer copyright.\n',
    'PRIVATE-AGREEMENT.md': 'Customer agreement.\n',
    '.gitattributes': '* text=auto eol=lf\n',
  };
  for (const [path, bytes] of Object.entries(customer)) writeFileSync(join(fx.target, path), bytes);
  const occupied = join(fx.target, root, 'LICENSE');
  mkdirSync(dirname(occupied), { recursive: true });
  writeFileSync(occupied, 'Customer bytes at the new notice path.\n');
  const before = snapshot(fx.target);
  const refused = await initFrom(fx, transport(release, fx.commit).exec);
  assert.equal(refused.code, 1, refused.output);
  assert.match(refused.output, /\.agents\/licenses\/fabraik\/LICENSE: a shared file of this install belongs at this path/);
  assert.deepEqual(snapshot(fx.target), before);
  rmSync(occupied);

  const installed = await initFrom(fx, transport(release, fx.commit).exec);
  assert.equal(installed.code, 0, installed.output);
  const installedManifest = readManifest(fx.target);
  for (const { entry, bytes } of notices) {
    assert.deepEqual(installedManifest.entries.find(({ path }) => path === entry.path), entry);
    assert.deepEqual(readFileSync(join(fx.target, entry.path)), bytes, entry.path);
  }
  for (const [path, bytes] of Object.entries(customer)) assert.deepEqual(readFileSync(join(fx.target, path)), Buffer.from(bytes), path);
});

const MANIFEST_MISMATCH_REFUSAL = /cannot be proven to be that release \(its manifest differs from the one published with that release\)/;
test('a fresh install refuses a tagged copy that differs from its published release and writes nothing', async (t) => {
  const { loadRelease } = await import('./fabraik-release.mjs');
  const published = 'console.log("published fixture");\n';
  const differing = initRelease((payload) => { payload.files[1].base64 = Buffer.from(published).toString('base64'); payload.manifest.entries[1].sha256 = hash(published); });
  // The differing release is internally consistent, so only comparing it with the copy can refuse it.
  await loadRelease({ tag: TAG, exec: transport(differing).exec });
  for (const [exec, cause] of /** @type {[(args: string[]) => string, RegExp][]} */ ([
    [transport(differing).exec, MANIFEST_MISMATCH_REFUSAL],
    [() => { throw new Error('GitHub unavailable'); }, /cannot be proven to be that release \(release \S+ attestation could not be verified \(GitHub unavailable\)\)/],
  ])) {
    const fx = taggedSource(t, [TAG]);
    const before = snapshot(fx.target);
    const refused = await initFrom(fx, exec);
    assert.equal(refused.code, 1, refused.output);
    assert.ok(refused.output.includes(TAG), refused.output);
    assert.match(refused.output, cause);
    assert.deepEqual(snapshot(fx.target), before);
    assert.deepEqual(refused.calls.filter((args) => !releaseCall(args)), [], 'no board call');
  }
});

test('a fresh install proves its release before it creates a board: a tagged copy that cannot be proven reaches no board call', async (t) => {
  const published = 'console.log("published fixture");\n';
  const differing = initRelease((payload) => { payload.files[1].base64 = Buffer.from(published).toString('base64'); payload.manifest.entries[1].sha256 = hash(published); });
  const creating = validateAnswers({ version: 1, runtimes: ['claude'], board: { owner: 'octocat', ownerType: 'user', repository: 'widgets', create: true }, greptile: false, herdr: false, docsSite: 'off', directDocs: false, userInterface: false, webInterface: false, codingStandards: 'starter', testingStrategy: 'starter' }, 'answers');
  const fx = taggedSource(t, [TAG]);
  const before = snapshot(fx.target);
  const refused = await initFrom(fx, transport(differing, fx.commit).exec, creating);
  assert.equal(refused.code, 1, refused.output);
  assert.match(refused.output, MANIFEST_MISMATCH_REFUSAL);
  assert.deepEqual(snapshot(fx.target), before);
  assert.deepEqual(refused.calls.filter((args) => !releaseCall(args)), [], 'no board call');
  assert.doesNotMatch(refused.output, /created GitHub Project/);
});

test('a fresh install refuses a tagged copy whose manifest names another canonical repository, though its entries are the release\'s, and writes nothing', async (t) => {
  const fx = taggedSource(t, [TAG]);
  const fetchCalls = refuseFetch(t);
  const manifest = JSON.parse(readFileSync(join(fx.source, MANIFEST_PATH), 'utf8'));
  writeFileSync(join(fx.source, MANIFEST_PATH), `${JSON.stringify({ ...manifest, canonical: 'someone/else' }, null, 2)}\n`);
  commitFixture(fx.source); gitAt(fx.source, 'tag', '--force', TAG);
  const before = snapshot(fx.target);
  const refused = await initFrom(fx, transport(initRelease(), fx.commit).exec);
  assert.equal(refused.code, 1, refused.output);
  assert.match(refused.output, /cannot be proven.*its manifest names "someone\/else"/);
  assert.deepEqual(snapshot(fx.target), before);
  assert.deepEqual(fetchCalls, []);
  assert.deepEqual(refused.calls, [], 'unsupported tagged identity must refuse before release reads');
});

test('a fresh install refuses where git cannot read the source tag, rather than installing as an untagged copy, and writes nothing', async (t) => {
  const fx = taggedSource(t, [TAG]);
  rmSync(join(fx.source, '.git'), { recursive: true, force: true });
  writeFileSync(join(fx.source, '.git'), 'not a gitfile\n');
  const before = snapshot(fx.target);
  const refused = await initFrom(fx, (args) => { throw new Error(`unexpected gh call: ${args.join(' ')}`); });
  assert.equal(refused.code, 1, refused.output);
  assert.match(refused.output, /The release tag of this copy of the workflow could not be read.*nothing was installed/);
  assert.doesNotMatch(refused.output, /Release record: none/);
  assert.deepEqual(snapshot(fx.target), before);
  assert.deepEqual(refused.calls, []);
});

test('a fresh install from a copy with several release tags refuses and writes nothing', async (t) => {
  const fx = taggedSource(t, [TAG, 'v0.1.0']);
  const before = snapshot(fx.target);
  const refused = await initFrom(fx, (args) => { throw new Error(`unexpected gh call: ${args.join(' ')}`); });
  assert.equal(refused.code, 1, refused.output);
  assert.ok(refused.output.includes(TAG), refused.output);
  assert.ok(refused.output.includes('v0.1.0'), refused.output);
  assert.deepEqual(snapshot(fx.target), before);
  assert.deepEqual(refused.calls, []);
});

test('update prints decisions before missing setup questions and preserves settings', async (t) => {
  const config = '.codex/config.toml';
  const defaults = 'model_auto_compact_token_limit = 200000\nmodel_auto_compact_token_limit_scope = "total"\n';
  const { runUpdate } = await import('./fabraik-update.mjs');
  const greptile = '.agents/skills/greptile/SKILL.md'; const addon = '# Synthetic optional add-on\n';
  const f = updateInstallation(t, { requiredSettings: ['greptile'], extra: { [greptile]: addon } });
  const before = snapshot(f.target); const lines = [];
  assert.equal(await runUpdate({ target: f.target, tag: NEXT_TAG, exec: fixtureExec(f.replies), log: (line) => lines.push(line), readAnswers: async (missing) => {
    assert.deepEqual(missing, ['greptile']); assert.match(lines.join('\n'), /^decision:/m); lines.push('question observed'); return { greptile: true };
  } }), 1);
  const output = lines.join('\n');
  assert.ok(output.indexOf('decision:') < output.indexOf('question observed'));
  assert.match(output, /"greptile": true/); assert.match(output, /uncommitted.*rerun.*commit.*together/);
  assert.deepEqual(snapshot(f.target), before);
  const settings = JSON.parse(readFileSync(join(f.target, SETTINGS_PATH), 'utf8')); settings.greptile = true;
  f.put(SETTINGS_PATH, JSON.stringify(settings)); const customers = customerSnapshot(f.target); const retryLines = [];
  assert.equal(await runUpdate({ target: f.target, tag: NEXT_TAG, exec: fixtureExec(f.replies), log: (line) => retryLines.push(line), readAnswers: () => assert.fail('retry must not ask answered keys') }), 0, retryLines.join('\n'));
  assert.match(retryLines.join('\n'), /^decision:/m); assert.equal(readFileSync(join(f.target, greptile), 'utf8'), addon);
  assert.deepEqual(customerSnapshot(f.target), { ...customers, [greptile]: snapshot(f.target)[greptile], [config]: `${DEFAULT_CODEX_CONFIG_MODE}:${hash(defaults)}` });
  // Runtime reduction uses old HEAD's omitted-key default of both runtimes.
  const claude = '.claude/agents/builder.md'; const claudeBytes = '---\nmodel: sonnet\n---\nBuild the approved plan.\n';
  const runtime = updateInstallation(t, { requiredSettings: ['runtimes'], extra: { [claude]: claudeBytes } });
  const asked = [];
  assert.equal(await runUpdate({ target: runtime.target, tag: NEXT_TAG, exec: fixtureExec(runtime.replies), log: (line) => asked.push(line) }), 1);
  assert.match(asked.join('\n'), /runtimes.*--answers FILE/);
  const runtimeSettings = JSON.parse(readFileSync(join(runtime.target, SETTINGS_PATH), 'utf8')); runtimeSettings.runtimes = ['codex']; runtime.put(SETTINGS_PATH, JSON.stringify(runtimeSettings));
  gitAt(runtime.target, 'add', '--', SETTINGS_PATH); const runtimeCustomers = customerSnapshot(runtime.target); const runtimeLines = [];
  assert.equal(await runUpdate({ target: runtime.target, tag: NEXT_TAG, exec: fixtureExec(runtime.replies), log: (line) => runtimeLines.push(line) }), 0, runtimeLines.join('\n'));
  assert.equal(lstatSync(join(runtime.target, claude), { throwIfNoEntry: false }), undefined);
  const runtimeAfter = customerSnapshot(runtime.target); const expectedCustomers = { ...runtimeCustomers, [config]: `${DEFAULT_CODEX_CONFIG_MODE}:${hash(defaults)}` }; delete expectedCustomers[claude]; assert.deepEqual(runtimeAfter, expectedCustomers);
  // An absent HEAD settings blob is a proven default baseline, with required structure added by the customer.
  const absent = updateInstallation(t, { settings: null, requiredSettings: ['greptile'], extra: { [greptile]: addon } });
  absent.put(SETTINGS_PATH, '{"version":1,"seats":{},"greptile":true}\n'); const absentSettings = readFileSync(join(absent.target, SETTINGS_PATH));
  const absentLines = [];
  assert.equal(await runUpdate({ target: absent.target, tag: NEXT_TAG, exec: fixtureExec(absent.replies), log: (line) => absentLines.push(line) }), 0, absentLines.join('\n'));
  assert.equal(readFileSync(join(absent.target, config), 'utf8'), defaults);
  assert.ok(readFileSync(join(absent.target, SETTINGS_PATH)).equals(absentSettings)); assert.equal(readFileSync(join(absent.target, greptile), 'utf8'), addon);
  for (const [caseIndex, change] of [
    (x) => { x.put(SETTINGS_PATH, '{'); commitFixture(x.target); x.put(SETTINGS_PATH, '{"version":1,"seats":{},"greptile":true}'); },
    (x) => { rmSync(join(x.target, SETTINGS_PATH)); symlinkSync(join(x.target, '.agents/REPOSITORY.md'), join(x.target, SETTINGS_PATH)); commitFixture(x.target); rmSync(join(x.target, SETTINGS_PATH)); x.put(SETTINGS_PATH, '{"version":1,"seats":{},"greptile":true}'); },
    (x) => { rmSync(join(x.target, SETTINGS_PATH)); x.put(`${SETTINGS_PATH}/child`, 'non-file committed settings'); commitFixture(x.target); rmSync(join(x.target, SETTINGS_PATH), { recursive: true }); x.put(SETTINGS_PATH, '{"version":1,"seats":{},"greptile":true}'); },
    (x) => { const value = JSON.parse(readFileSync(join(x.target, SETTINGS_PATH), 'utf8')); value.seats.codex.builder.model = 'gpt-6-sol'; value.greptile = true; x.put(SETTINGS_PATH, JSON.stringify(value)); },
    (x) => { const value = JSON.parse(readFileSync(join(x.target, SETTINGS_PATH), 'utf8')); value.planApproval = true; x.put(SETTINGS_PATH, JSON.stringify(value)); },
    (x) => { const value = JSON.parse(readFileSync(join(x.target, SETTINGS_PATH), 'utf8')); value.greptile = false; x.put(SETTINGS_PATH, JSON.stringify(value)); gitAt(x.target, 'add', '--', SETTINGS_PATH); value.greptile = true; x.put(SETTINGS_PATH, JSON.stringify(value)); },
    (x) => gitAt(x.target, 'rm', '--cached', '--quiet', '--', SETTINGS_PATH),
  ].entries()) {
    const x = updateInstallation(t, { requiredSettings: ['greptile'] });
    const answered = JSON.parse(readFileSync(join(x.target, SETTINGS_PATH), 'utf8')); answered.greptile = true; x.put(SETTINGS_PATH, JSON.stringify(answered)); change(x); const held = snapshot(x.target); const observed = [];
    assert.equal(await runUpdate({ target: x.target, tag: NEXT_TAG, exec: fixtureExec(x.replies), log: (line) => observed.push(line) }), 1, observed.join('\n'));
    assert.match(observed.join('\n'), [/settings.*not valid JSON/, /HEAD is not a regular-file blob/, /HEAD is not a regular-file blob/, /existing seats changed/, /planApproval is not a newly required addition/, /staged contents differ from both HEAD and working settings/, /settings.*index entry is absent/][caseIndex]);
    assert.match(observed.join('\n'), /nothing was written/); assert.doesNotMatch(observed.join('\n'), /missing required settings/); assert.deepEqual(snapshot(x.target), held);
  }
  const invalid = updateInstallation(t, { requiredSettings: ['greptile'] }); const invalidBefore = snapshot(invalid.target); const invalidLines = [];
  assert.equal(await runUpdate({ target: invalid.target, tag: NEXT_TAG, exec: fixtureExec(invalid.replies), log: (line) => invalidLines.push(line), readAnswers: async () => {
    assert.match(invalidLines.join('\n'), /^decision:/m);
    invalidLines.push('failed answer callback observed');
    return JSON.parse('yes');
  } }), 2);
  const invalidOutput = invalidLines.join('\n');
  assert.ok(invalidOutput.indexOf('decision:') < invalidOutput.indexOf('failed answer callback observed'));
  assert.match(invalidOutput, /invalid answers.*nothing was written.*correct the supplied answers and retry/);
  assert.doesNotMatch(invalidOutput, /answers file|rerun at a terminal/);
  assert.deepEqual(snapshot(invalid.target), invalidBefore);
});


// The paths whose bytes or mode differ between two snapshots, leaving out git's own folder and the manifest.
const changedPaths = (before, after) => [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((path) => !path.startsWith('.git/') && path !== MANIFEST_PATH && before[path] !== after[path]).sort();
// The check's exit status at `target` and the paths its drift lines name, sorted.
async function checkedDrift(target, exec) {
  const { runCheck } = await import('./fabraik-check.mjs');
  const lines = [];
  const status = await runCheck({ target, exec, log: (line) => lines.push(line) });
  const drift = lines.filter((line) => line.startsWith('drift: "')).map((line) => JSON.parse(/** @type {RegExpExecArray} */ (/^drift: ("(?:[^"\\]|\\.)*")/.exec(line))[1])).sort();
  return { status, drift, output: lines.join('\n') };
}

test('update applies changed runtimes, greptile and herdr settings at the installed and a newer release, and check fails before and passes after each update', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const claude = '.claude/agents/builder.md'; const claudeBytes = '---\nmodel: sonnet\n---\nBuild the approved plan.\n';
  const greptile = '.agents/skills/greptile/SKILL.md'; const addon = '# Synthetic optional add-on\n';
  const herdr = ['.agents/skills/herdr-setup/SKILL.md', '.claude/skills/herdr-setup/SKILL.md']; const herdrBytes = '# Synthetic Herdr add-on\n';
  const main = updateInstallation(t, { settings: { version: 1, seats: {}, greptile: false }, extra: { [claude]: claudeBytes, [greptile]: addon, ...Object.fromEntries(herdr.map((path) => [path, herdrBytes])) } });
  // The updated target is a linked worktree of the main checkout, as a job worktree is, so the line must name the main checkout.
  const linked = `${main.target}-linked`; t.after(() => rmSync(linked, { recursive: true, force: true }));
  gitAt(main.target, 'worktree', 'add', '--quiet', '--detach', linked);
  const f = { ...main, target: linked, put: (path, data) => { mkdirSync(dirname(join(linked, path)), { recursive: true }); writeFileSync(join(linked, path), data); } };
  const source = "/opt/fab'raik";
  const owed = `This machine still owes Herdr setup unless herdr-check reports every step done: install Herdr and start its core as steps 1 and 2 of the herdr-setup skill say, where not done; then, once this change is on main, run node '/opt/fab'\\''raik/scripts/fabraik.mjs' herdr-setup --target '${realpathSync(main.target)}'; herdr-check the same way reports each step.`;
  const setSettings = (value) => f.put(SETTINGS_PATH, JSON.stringify(value));
  const checked = (exec) => checkedDrift(f.target, exec);
  const absent = (path) => lstatSync(join(f.target, path), { throwIfNoEntry: false });
  const text = (path) => readFileSync(join(f.target, path), 'utf8');
  const toggled = [greptile, ...herdr, SEAT_PATH].sort();
  // Step 1, the installed release: claude only, both add-ons on. The one-release catalog leaves no lag after the update.
  setSettings({ version: 1, seats: {}, runtimes: ['claude'], greptile: true, herdr: true });
  const sameTag = fixtureExec({ ...f.replies, [`repos/${CANONICAL}/releases?per_page=100`]: JSON.stringify([[f.previous.metadata]]) });
  let seen = await checked(sameTag);
  assert.equal(seen.status, 1, seen.output); assert.deepEqual(seen.drift, toggled);
  let before = snapshot(f.target); let lines = [];
  const firstCalls = [];
  assert.equal(await runUpdate({ target: f.target, source, tag: TAG, exec: recordingExec(sameTag, firstCalls), log: (line) => lines.push(line) }), 0, lines.join('\n'));
  assert.equal(lines.some((line) => line.startsWith('adopt:')), false, lines.join('\n'));
  assert.equal(firstCalls.includes(`repos/${CANONICAL}/releases?per_page=100`), false);
  assert.equal(lines.at(-1), owed); assert.notEqual(realpathSync(f.target), realpathSync(main.target));
  assert.deepEqual(changedPaths(before, snapshot(f.target)), toggled);
  assert.equal(text(greptile), addon); assert.equal(absent(SEAT_PATH), undefined);
  for (const path of herdr) assert.equal(text(path), herdrBytes);
  assert.deepEqual(JSON.parse(text(MANIFEST_PATH)), { canonical: CANONICAL, release: { tag: TAG, id: 10, assetId: 100, digest: f.previous.metadata.assets[0].digest }, entries: f.previous.payload.manifest.entries });
  seen = await checked(sameTag);
  assert.equal(seen.status, 0, seen.output);
  commitFixture(f.target);
  // The same release again is a verified no-op that still names the setup the machine owes, and writes nothing.
  before = snapshot(f.target); lines = [];
  const noopCalls = [];
  assert.equal(await runUpdate({ target: f.target, source, tag: TAG, exec: recordingExec(sameTag, noopCalls), log: (line) => lines.push(line) }), 3, lines.join('\n'));
  assert.equal(lines.some((line) => line.startsWith('adopt:')), false, lines.join('\n'));
  assert.equal(noopCalls.includes(`repos/${CANONICAL}/releases?per_page=100`), false);
  assert.match(lines.at(-2), /verified no-op/); assert.equal(lines.at(-1), owed);
  assert.deepEqual(snapshot(f.target), before);
  // Step 2, a newer release: both runtimes on, both add-ons off.
  setSettings({ version: 1, seats: {}, greptile: false, herdr: false });
  const newer = fixtureExec(f.replies);
  seen = await checked(newer);
  assert.equal(seen.status, 1, seen.output); assert.deepEqual(seen.drift, toggled);
  before = snapshot(f.target); lines = [];
  assert.equal(await runUpdate({ target: f.target, source, tag: NEXT_TAG, exec: newer, log: (line) => lines.push(line) }), 0, lines.join('\n'));
  assert.doesNotMatch(lines.join('\n'), /Herdr setup/);
  assert.deepEqual(changedPaths(before, snapshot(f.target)), ['.githooks/fixture', greptile, ...herdr, 'AGENTS.md', SEAT_PATH, 'shared/new.txt', 'shared/retired.txt', '.codex/config.toml'].sort());
  assert.equal(absent(greptile), undefined); assert.equal(absent('shared/retired.txt'), undefined);
  for (const path of herdr) assert.equal(absent(path), undefined);
  assert.equal(text(SEAT_PATH), NEW_SEAT); assert.equal(text('shared/new.txt'), 'New shared bytes.\n');
  assert.equal(text('.githooks/fixture'), NEW_HOOK);
  assert.equal(text('AGENTS.md'), `# Adopter synthetic fixture\n${REGION_START}\nNext shared rules.\n${REGION_END}\nAdopter product tail.\n`);
  assert.deepEqual(JSON.parse(text(MANIFEST_PATH)).release, { tag: NEXT_TAG, id: 20, assetId: 200, digest: f.next.metadata.assets[0].digest });
  seen = await checked(newer);
  assert.equal(seen.status, 0, seen.output);
});

test('update adds and removes the docs site files as docsSite moves from off to online to local to off, and check fails before and passes after each update', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const build = 'docs-site/build.mjs'; const open = 'docs-site/open.mjs'; const workflow = '.github/workflows/docs-site-build.yml';
  const extra = { [build]: 'console.log("build fixture");\n', [open]: 'console.log("open fixture");\n', [workflow]: 'name: docs site fixture\n' };
  const f = updateInstallation(t, { settings: { version: 1, seats: {} }, extra });
  // The off baseline: an installation that never received the docs site files.
  for (const path of Object.keys(extra)) rmSync(join(f.target, path));
  // A Codex configuration that already holds the compaction settings, so no update step writes one.
  f.put('.codex/config.toml', 'model_auto_compact_token_limit = 200000\nmodel_auto_compact_token_limit_scope = "total"\n');
  commitFixture(f.target);
  const sameTag = fixtureExec({ ...f.replies, [`repos/${CANONICAL}/releases?per_page=100`]: JSON.stringify([[f.previous.metadata]]) });
  const absent = (path) => lstatSync(join(f.target, path), { throwIfNoEntry: false });

  for (const [docsSite, changed] of /** @type {[string, string[]][]} */ ([['online', [workflow, build, open]], ['local', [workflow]], ['off', [build, open]]])) {
    f.put(SETTINGS_PATH, JSON.stringify({ version: 1, seats: {}, docsSite }));
    let seen = await checkedDrift(f.target, sameTag);
    assert.equal(seen.status, 1, `${docsSite}: ${seen.output}`); assert.deepEqual(seen.drift, [...changed].sort(), docsSite);
    const before = snapshot(f.target); const lines = [];
    assert.equal(await runUpdate({ target: f.target, tag: TAG, exec: sameTag, log: (line) => lines.push(line) }), 0, `${docsSite}: ${lines.join('\n')}`);
    assert.deepEqual(changedPaths(before, snapshot(f.target)), [...changed].sort(), docsSite);
    for (const path of changed) {
      if (docsSite === 'online') assert.equal(readFileSync(join(f.target, path), 'utf8'), extra[path], `${docsSite}: ${path}`);
      else assert.equal(absent(path), undefined, `${docsSite}: ${path}`);
    }
    seen = await checkedDrift(f.target, sameTag);
    assert.equal(seen.status, 0, `${docsSite}: ${seen.output}`);
    commitFixture(f.target);
  }
});

const SWEEP_FILES = ['.github/workflows/sweep-scope.yml', 'scripts/lib/sweep-scope-corpus.mjs', 'scripts/lib/sweep-scope-evaluate.mjs', 'scripts/lib/sweep-scope.mjs', 'scripts/lib/sweep-scope.test.mjs', 'scripts/sweep-scope-check.mjs'];
const STANDARD_PATH = 'docs/DOCUMENTATION-STANDARD.md';
/**
 * A committed installation of a release that shipped the documentation sweep, updating to one that retires it. `settings` is the
 * committed settings file's text; `omitted` names previous-release paths the tree does not hold.
 * @param {import('node:test').TestContext} t @param {string} settings @param {string[]} [omitted]
 */
function sweepRetirement(t, settings, omitted = []) {
  const base = installation(t);
  const previous = versionFixture(TAG, { 'AGENTS.md': REGION, ...Object.fromEntries(SWEEP_FILES.map((path) => [path, `// ${path} fixture\n`])), [STANDARD_PATH]: '# Previous documentation standard\n' });
  const next = versionFixture(NEXT_TAG, { 'AGENTS.md': REGION, [STANDARD_PATH]: '# Next documentation standard\n' });
  rmSync(join(base.target, '.githooks'), { recursive: true });
  for (const { path, base64 } of previous.payload.files) if (path !== 'AGENTS.md' && !omitted.includes(path)) base.put(path, Buffer.from(base64, 'base64'));
  base.put(SETTINGS_PATH, settings);
  base.put(MANIFEST_PATH, JSON.stringify({ ...previous.payload.manifest, release: { tag: TAG, id: 10, assetId: 100, digest: previous.metadata.assets[0].digest } }));
  commitFixture(base.target);
  return { ...base, next, exec: fixtureExec(updateReplies(previous, next)) };
}

// existing behaviour: the next release's path list is the oracle; an update removes what it no longer lists.
test('update from a release that shipped the documentation sweep to one that retires it, under docSweep true, removes the six sweep files, keeps the settings file and passes check', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const settings = '{"version":1,"seats":{},"docSweep":true}';
  const f = sweepRetirement(t, settings);
  const lines = [];
  assert.equal(await runUpdate({ target: f.target, tag: NEXT_TAG, exec: f.exec, log: (line) => lines.push(line) }), 0, lines.join('\n'));
  for (const path of SWEEP_FILES) assert.equal(lstatSync(join(f.target, path), { throwIfNoEntry: false }), undefined, path);
  assert.equal(readFileSync(join(f.target, STANDARD_PATH), 'utf8'), '# Next documentation standard\n');
  assert.equal(readFileSync(join(f.target, SETTINGS_PATH), 'utf8'), settings);
  const seen = await checkedDrift(f.target, f.exec);
  assert.equal(seen.status, 0, seen.output);
});

// existing behaviour: both refusals are the base code's own, observed and frozen.
test('update refuses a committed docSweep that is not true or false, and a sweep file present where the committed settings left the sweep out, each with zero writes', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const refusal = async (f) => {
    const before = snapshot(f.target); const lines = [];
    assert.equal(await runUpdate({ target: f.target, tag: NEXT_TAG, exec: f.exec, log: (line) => lines.push(line) }), 1, lines.join('\n'));
    assert.deepEqual(snapshot(f.target), before);
    return lines.at(-1);
  };
  const written = 'nothing was written to the installed workflow; restore the baseline or GitHub read access and retry';
  assert.equal(await refusal(sweepRetirement(t, '{"version":1,"seats":{},"docSweep":"no"}')), `update: refused (".agents/factory-settings.json: docSweep: must be true or false; found \\"no\\""); ${written}`);
  // Only the workflow, the first of the six, is present.
  assert.equal(await refusal(sweepRetirement(t, '{"version":1,"seats":{},"docSweep":false}', [STANDARD_PATH, ...SWEEP_FILES.slice(1)])), `update: refused (".github/workflows/sweep-scope.yml: old omission differs from committed settings baseline; restore that baseline and keep new required answers and runtimes, greptile, herdr, docSweep or docsSite changes uncommitted, then retry"); ${written}`);
});

// new behaviour: card #504's criterion 3 and the next release's path list are the oracle; a docSweep false install held
// neither the sweep files nor the standard, and the retiring release ships the standard to every install.
test('update from a release that shipped the documentation sweep to one that retires it, under docSweep false, writes the documentation standard, keeps the settings file, passes check, and a same-tag retry is a verified no-op', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const settings = '{"version":1,"seats":{},"docSweep":false}';
  const f = sweepRetirement(t, settings, [STANDARD_PATH, ...SWEEP_FILES]);
  const lines = [];
  assert.equal(await runUpdate({ target: f.target, tag: NEXT_TAG, exec: f.exec, log: (line) => lines.push(line) }), 0, lines.join('\n'));
  assert.equal(readFileSync(join(f.target, STANDARD_PATH), 'utf8'), '# Next documentation standard\n');
  for (const path of SWEEP_FILES) assert.equal(lstatSync(join(f.target, path), { throwIfNoEntry: false }), undefined, path);
  assert.equal(readFileSync(join(f.target, SETTINGS_PATH), 'utf8'), settings);
  const seen = await checkedDrift(f.target, f.exec);
  assert.equal(seen.status, 0, seen.output);
  commitFixture(f.target); const before = snapshot(f.target); const noop = [];
  assert.equal(await runUpdate({ target: f.target, tag: NEXT_TAG, exec: f.exec, log: (line) => noop.push(line) }), 3, noop.join('\n'));
  assert.match(noop.join('\n'), /verified no-op/); assert.deepEqual(snapshot(f.target), before);
});

// new behaviour: card #504 review finding SR1; the update's predecessor omission is the oracle.
test('check before the update judges a docSweep false installation of a release that shipped the documentation sweep as free of drift', async (t) => {
  const f = sweepRetirement(t, '{"version":1,"seats":{},"docSweep":false}', [STANDARD_PATH, ...SWEEP_FILES]);
  const seen = await checkedDrift(f.target, f.exec);
  assert.deepEqual(seen.drift, [], seen.output);
  assert.ok(seen.output.split('\n').includes('drift: healthy; no action needed'), seen.output);
});

// new behaviour: card #504 owner answer 8; the bytes the installed release shipped are the oracle.
test('check before the update accepts a documentation sweep file the installed release shipped whether present unchanged or absent, and reports an edited one as drift', async (t) => {
  const f = sweepRetirement(t, '{"version":1,"seats":{},"docSweep":false}', [STANDARD_PATH, ...SWEEP_FILES.slice(2)]);
  f.put(SWEEP_FILES[1], '# edited\n');
  const seen = await checkedDrift(f.target, f.exec);
  assert.deepEqual(seen.drift, [SWEEP_FILES[1]], seen.output);
  assert.ok(seen.output.split('\n').some((line) => line.startsWith(`drift: ${JSON.stringify(SWEEP_FILES[1])} differs (`)), seen.output);
});

// new behaviour: card #504 review finding a4-1; check reads no settings for the documentation sweep.
test('check before the update judges the documentation sweep files without reading the settings, so committed settings the update would refuse give no removal advice', async (t) => {
  const f = sweepRetirement(t, '{"version":2,"seats":{},"docSweep":false}');
  f.put(SETTINGS_PATH, '{"version":1,"seats":{},"docSweep":true}');
  const seen = await checkedDrift(f.target, f.exec);
  assert.deepEqual(seen.drift, [], seen.output);
  assert.ok(seen.output.split('\n').includes('drift: healthy; no action needed'), seen.output);
});

// new behaviour: card #504 review finding a4-3; the fallback judges the sweep paths as the trusted path does.
test('check without a trusted baseline accepts documentation sweep files absent from an installation of a release that shipped the sweep', async (t) => {
  const { runCheck } = await import('./fabraik-check.mjs');
  const f = sweepRetirement(t, '{"version":1,"seats":{},"docSweep":true}', [STANDARD_PATH, ...SWEEP_FILES]);
  const manifest = JSON.parse(readFileSync(join(f.target, MANIFEST_PATH), 'utf8'));
  delete manifest.release;
  f.put(MANIFEST_PATH, JSON.stringify(manifest));
  const lines = [];
  assert.equal(await runCheck({ target: f.target, exec: () => assert.fail('missing baseline reached GitHub'), log: (line) => lines.push(line) }), 4, lines.join('\n'));
  assert.ok(lines.includes('drift: local manifest-relative observations only, 0 differences; this does not verify release bytes'), lines.join('\n'));
});

// existing behaviour: the retiring release's path list is the oracle; it ships the standard to every install and no witness.
test('check after the update that retired the documentation sweep reports a missing documentation standard as drift', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const f = sweepRetirement(t, '{"version":1,"seats":{},"docSweep":true}');
  const lines = [];
  assert.equal(await runUpdate({ target: f.target, tag: NEXT_TAG, exec: f.exec, log: (line) => lines.push(line) }), 0, lines.join('\n'));
  rmSync(join(f.target, STANDARD_PATH));
  const seen = await checkedDrift(f.target, f.exec);
  assert.deepEqual(seen.drift, [STANDARD_PATH], seen.output);
});

test('update refuses a release that lists a retired workflow guide and migrates an opted-out guide baseline', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const extra = {
    'docs/AI-WORKFLOW.md': '# Fixture workflow\n',
    'docs/AI-WORKFLOW-board.md': '# Fixture board\n',
    'docs/AI-WORKFLOW-enforcement.md': '# Fixture enforcement\n',
    'docs/AI-WORKFLOW-evidence.md': '# Fixture evidence\n',
    'docs/AI-WORKFLOW-job.md': '# Fixture job\n',
    'docs/AI-WORKFLOW-runtimes.md': '# Fixture runtimes\n',
    'docs/AI-WORKFLOW-seats.md': '# Fixture seats\n',
  };
  const guidePaths = Object.keys(extra).sort();
  const settings = { version: 1, seats: {} };
  const fx = updateInstallation(t, { settings, extra });
  const { target, put, previous, next, replies } = fx;
  const customerFiles = {
    '.agents/REPOSITORY.md': '# Customer profile\n\nRepository conventions.\n',
    '.codex/config.toml': 'model_auto_compact_token_limit = 200000\nmodel_auto_compact_token_limit_scope = "total"\n',
    'docs/README.md': '# Customer index\n\nProject documents.\n',
  };
  const manual = (shared) => '# Customer manual\n' + REGION_START + '\n' + shared + REGION_END + '\nCustomer operating rules.\n';
  put('AGENTS.md', manual(REGION));
  for (const [path, bytes] of Object.entries(customerFiles)) put(path, bytes);
  commitFixture(target);
  const destination = withoutPaths(next, guidePaths);
  const destinationReplies = updateReplies(previous, destination);
  const destinationExec = fixtureExec(destinationReplies);
  const update = async (tag, exec, expectedStatus = 0) => {
    const lines = [];
    assert.equal(await runUpdate({ target, tag, exec, log: (line) => lines.push(line) }), expectedStatus, lines.join('\n'));
  };
  const verifyInstallation = async (fixture, release, exec) => {
    assert.deepEqual(JSON.parse(readFileSync(join(target, MANIFEST_PATH), 'utf8')), {
      canonical: CANONICAL,
      release: { ...release, digest: fixture.metadata.assets[0].digest },
      entries: fixture.payload.manifest.entries,
    });
    for (const path of guidePaths) assert.equal(lstatSync(join(target, path), { throwIfNoEntry: false }), undefined, path);
    assert.deepEqual(readFileSync(join(target, 'AGENTS.md')), Buffer.from(manual('Next shared rules.\n')));
    for (const [path, bytes] of Object.entries(customerFiles)) assert.deepEqual(readFileSync(join(target, path)), Buffer.from(bytes), path);
    const seen = await checkedDrift(target, exec);
    assert.equal(seen.status, 0, seen.output);
  };

  await refusedUpdate(fx, NEXT_TAG, replies,
    /docs\/AI-WORKFLOW\.md: the requested release lists a retired workflow guide, so nothing was written; update to a release that lists none/);
  await refusedUpdate(fx, NEXT_TAG, updateReplies(previous, withoutPaths(next, ['docs/AI-WORKFLOW.md'])),
    /docs\/AI-WORKFLOW-board\.md: the requested release lists a retired workflow guide, so nothing was written; update to a release that lists none/);
  // A previous release that lists no guides, so the refusal comes from the destination's lower-case spelling alone.
  const caseVariant = updateInstallation(t, { settings, added: { 'docs/ai-workflow.md': extra['docs/AI-WORKFLOW.md'] } });
  await refusedUpdate(caseVariant, NEXT_TAG, caseVariant.replies,
    /docs\/ai-workflow\.md: the requested release lists a retired workflow guide, so nothing was written; update to a release that lists none/);

  for (const path of guidePaths) rmSync(join(target, path));
  put(SETTINGS_PATH, JSON.stringify({ ...settings, workflowGuides: false }));
  commitFixture(target);
  await refusedUpdate(fx, NEXT_TAG, destinationReplies,
    /\.agents\/factory-settings\.json: workflowGuides is retired with the workflow guides: remove it; fabraik update reads a committed value only to verify the release it replaces/);

  put(SETTINGS_PATH, JSON.stringify(settings));
  await update(NEXT_TAG, destinationExec);
  await verifyInstallation(destination, { tag: NEXT_TAG, id: 20, assetId: 200 }, destinationExec);
  assert.equal(Object.hasOwn(JSON.parse(readFileSync(join(target, SETTINGS_PATH), 'utf8')), 'workflowGuides'), false);

  commitFixture(target);
  const before = snapshot(target);
  await update(NEXT_TAG, destinationExec, 3);
  assert.deepEqual(snapshot(target), before);
});

test('update refuses unsafe workflow guide removal without writing', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const guide = 'docs/AI-WORKFLOW.md';
  const guardSkill = '.agents/skills/shared-files/SKILL.md';
  const guardBytes = '# Shared files\n\n## Guard and capability activation\n';
  const options = {
    settings: { version: 1, seats: {} },
    extra: {
      [guide]: '# Workflow guide\n\n## Security review\n',
      [guardSkill]: guardBytes,
    },
  };
  const optOut = JSON.stringify({ ...options.settings, workflowGuides: false });
  const guidePaths = [
    guide,
    'docs/AI-WORKFLOW-board.md',
    'docs/AI-WORKFLOW-enforcement.md',
    'docs/AI-WORKFLOW-evidence.md',
    'docs/AI-WORKFLOW-job.md',
    'docs/AI-WORKFLOW-runtimes.md',
    'docs/AI-WORKFLOW-seats.md',
  ];
  const manual = (shared, target) => '# Customer manual\n\n' + REGION_START + '\n' + shared + REGION_END + '\n\n' + [
    '## Product',
    '',
    'Customer operating rules.',
    '',
    '## Hard constraints',
    '',
    'Follow the project rules.',
    '',
    '## Architecture seams',
    '',
    'Keep the project boundaries intact.',
    '',
    '## Surfaces',
    '',
    '| Surface | This project |',
    '|---|---|',
    '| plan-first | Package releases |',
    '| owner-directed | Product scope |',
    '| sign-off | Workflow permissions |',
    '| security review | See the [security review guidance](' + target + '). |',
    '| hard to undo | Removing records |',
    '| wide reach | Shared configuration |',
    '',
    '1. Preserve customer records.',
    '',
  ].join('\n');

  const linked = updateInstallation(t, options);
  linked.put('AGENTS.md', manual(REGION, './docs/AI-WORKFLOW.md#security-review'));
  commitFixture(linked.target);
  const linkedReplies = updateReplies(linked.previous, withoutPaths(linked.next, guidePaths));
  await refusedUpdate(linked, NEXT_TAG, linkedReplies,
    /(?=[^\n]*AGENTS\.md)(?=[^\n]*docs\/AI-WORKFLOW\.md)(?=[^\n]*retarget)(?=[^\n]*commit)/i);

  const retargeted = '.agents/skills/shared-files/SKILL.md#guard-and-capability-activation';
  linked.put('AGENTS.md', manual(REGION, retargeted));
  linked.put(SETTINGS_PATH, JSON.stringify({ ...options.settings, workflowGuides: true }));
  commitFixture(linked.target);
  linked.put(SETTINGS_PATH, JSON.stringify(options.settings));
  const lines = [];
  assert.equal(await runUpdate({ target: linked.target, tag: NEXT_TAG, exec: fixtureExec(linkedReplies), log: (line) => lines.push(line) }), 0, lines.join('\n'));
  assert.equal(lstatSync(join(linked.target, guide), { throwIfNoEntry: false }), undefined);
  assert.equal(readFileSync(join(linked.target, guardSkill), 'utf8'), guardBytes);
  assert.equal(readFileSync(join(linked.target, 'AGENTS.md'), 'utf8'), manual('Next shared rules.\n', retargeted));

  const edited = updateInstallation(t, options);
  edited.put(guide, '# Committed customer edit to the shared guide\n');
  commitFixture(edited.target);
  await refusedUpdate(edited, NEXT_TAG, updateReplies(edited.previous, withoutPaths(edited.next, guidePaths)), /docs\/AI-WORKFLOW\.md: edited shared bytes/);

  const early = updateInstallation(t, options);
  early.put(SETTINGS_PATH, optOut);
  commitFixture(early.target);
  early.put(SETTINGS_PATH, JSON.stringify(options.settings));
  await refusedUpdate(early, NEXT_TAG, updateReplies(early.previous, withoutPaths(early.next, guidePaths)), /docs\/AI-WORKFLOW\.md: old omission differs from committed settings baseline/);

  const malformed = updateInstallation(t, options);
  malformed.put(SETTINGS_PATH, JSON.stringify({ ...options.settings, workflowGuides: 'false' }));
  commitFixture(malformed.target);
  malformed.put(SETTINGS_PATH, JSON.stringify(options.settings));
  await refusedUpdate(malformed, NEXT_TAG, updateReplies(malformed.previous, withoutPaths(malformed.next, guidePaths)),
    /factory-settings\.json: committed workflowGuides: must be true or false; found \\"false\\"/);
  const objectValue = updateInstallation(t, options);
  objectValue.put(SETTINGS_PATH, JSON.stringify({ ...options.settings, workflowGuides: JSON.parse('{"toString":null}') }));
  commitFixture(objectValue.target);
  objectValue.put(SETTINGS_PATH, JSON.stringify(options.settings));
  await refusedUpdate(objectValue, NEXT_TAG, updateReplies(objectValue.previous, withoutPaths(objectValue.next, guidePaths)),
    /factory-settings\.json: committed workflowGuides: must be true or false; found \{\\"toString\\":null\}/);
  const referencePaths = [
    'docs-site/reference-pages.mjs',
    'docs-site/reference/seat-models.mdx',
    'docs-site/reference/settings-keys.mdx',
    'docs-site/reference/what-ships.mdx',
    'docs-site/src/components/ReferenceTable.js',
  ];
  const retired = [...guidePaths, ...referencePaths];
  const build = 'docs-site/build.mjs';
  const extra = {
    ...Object.fromEntries(retired.map((path) => [path, 'Verified old release bytes for ' + path + '\n'])),
    [build]: '// Retained site build.\n',
  };
  const indexPath = 'docs/README.md';
  const stockRow = '| [AI-WORKFLOW.md](AI-WORKFLOW.md) | explanation | The front page of the shared workflow guide, with a routing table to its topic pages. |';
  const prefix = [
    '# Customer index', '', '~~~markdown', stockRow, '~~~', '',
    '| Document | Type | Purpose |', '| --- | --- | --- |',
    '| [Project rules](CODING-STANDARDS.md) | reference | Keep these bytes. |', '',
  ].join('\r\n');
  const suffix = '| [Project design](DESIGN-SYSTEM.md) | reference | Project notes. |\n\nPreserve this final line.';
  const exact = prefix + stockRow + '\r\n' + suffix;
  const rowLine = 10;
  const editedRow = '| [AI-WORKFLOW.md](AI-WORKFLOW.md) | explanation | Customer instructions. |';
  const indexRemedy = '(?=[^\\n]*\\bsave\\b)(?=[^\\n]*\\b(?:remove|retarget)\\b)(?=[^\\n]*\\bcommit\\b)(?=[^\\n]*\\bretry\\b)';
  /** @param {number} [line] */
  const indexRefusal = (line) => new RegExp(indexRemedy +
    (line === undefined ? 'docs/README\\.md' : "docs/README\\.md(?::\\s*|[^\\n]*\\bline\\s+)" + line + '\\b'), 'i');

  /** @param {import('node:test').TestContext} context @param {{ rows?: string | Buffer, docsSite?: 'local' | 'off', workflowGuides?: boolean }} [setup] */
  const retirement = (context, { rows = exact, docsSite = 'local', workflowGuides = true } = {}) => {
    const settings = { ...options.settings, docsSite };
    const fx = updateInstallation(context, { settings: workflowGuides ? settings : { ...settings, workflowGuides }, extra });
    if (!workflowGuides) for (const path of guidePaths) rmSync(join(fx.target, path));
    if (docsSite === 'off') for (const path of [...referencePaths, build]) rmSync(join(fx.target, path));
    fx.put('.codex/config.toml', 'model_auto_compact_token_limit = 200000\nmodel_auto_compact_token_limit_scope = "total"\n');
    fx.put('.gitattributes', 'docs/README.md text eol=crlf\n');
    fx.put(indexPath, rows);
    if (process.platform !== 'win32') chmodSync(join(fx.target, indexPath), 0o640);
    commitFixture(fx.target);
    if (!workflowGuides) fx.put(SETTINGS_PATH, JSON.stringify(settings));
    const next = withoutPaths(fx.next, retired);
    return { ...fx, next, replies: updateReplies(fx.previous, next) };
  };

  for (const [name, setup] of /** @type {[string, Parameters<typeof retirement>[1]][]} */ ([
    ['removes only the exact live row and preserves raw bytes and mode', {}],
    ['removes the stock row even if the previous guide setting omitted the files', { workflowGuides: false }],
    ['leaves a dirty index with no live guide row untouched with the site off', { docsSite: 'off', rows: prefix + suffix }],
  ])) {
    await t.test(name, async (child) => {
      const { target, put, next, replies } = retirement(child, setup);
      const noRow = setup?.docsSite === 'off';
      const localNotes = noRow ? '\nLocal project notes.\n' : '';
      if (noRow) put(indexPath, prefix + suffix + localNotes);
      put('unrelated.txt', 'Staged customer work.\n');
      gitAt(target, 'add', '--', 'unrelated.txt');
      const originalIndex = lstatSync(join(target, indexPath), { bigint: true });
      assert.ok(originalIndex.isFile());
      const stage = gitAt(target, 'ls-files', '--stage', '--', indexPath, 'unrelated.txt');
      const keepCustomerFiles = () => Object.fromEntries(Object.entries(customerSnapshot(target))
        .filter(([path]) => path !== indexPath && !retired.includes(path)));
      const customers = keepCustomerFiles();
      const output = [];
      const exec = fixtureExec(replies);
      assert.equal(await runUpdate({ target, tag: NEXT_TAG, exec, log: (line) => output.push(line) }), 0, output.join('\n'));
      assert.deepEqual(readFileSync(join(target, indexPath)), Buffer.from(prefix + suffix + localNotes), 'preserve all raw bytes surrounding the stock row');
      const updatedIndex = lstatSync(join(target, indexPath), { bigint: true });
      assert.ok(updatedIndex.isFile());
      // A removed row is published as a new file; an index left untouched stays the same file.
      if (noRow) assert.deepEqual([updatedIndex.dev, updatedIndex.ino], [originalIndex.dev, originalIndex.ino], 'preserve the existing index file');
      else assert.notEqual(updatedIndex.ino, originalIndex.ino);
      assert.equal(updatedIndex.mode, originalIndex.mode);
      assert.equal(gitAt(target, 'ls-files', '--stage', '--', indexPath, 'unrelated.txt'), stage);
      assert.deepEqual(keepCustomerFiles(), customers);
      assert.equal(lstatSync(join(target, build), { throwIfNoEntry: false }) !== undefined, !noRow);
      for (const path of retired) {
        assert.equal(lstatSync(join(target, path), { throwIfNoEntry: false }), undefined, path);
      }
      const manifest = readManifest(target);
      assert.deepEqual(manifest.entries, next.payload.manifest.entries);
      const checked = await checkedDrift(target, exec);
      assert.equal(checked.status, 0, checked.output);
      if (!noRow) assert.match(output.join('\n'), /docs\/README\.md/);
    });
  }

  for (const [name, rows, line] of /** @type {[string, string, number?][]} */ ([
    ['refuses a committed wording edit', prefix + editedRow + '\r\n' + suffix, rowLine],
    ['refuses the stock filename as plain text', prefix + '| AI-WORKFLOW.md | explanation | Customer instructions. |\r\n' + suffix, rowLine],
    ['refuses the stock filename as backticked text', prefix + '| `AI-WORKFLOW.md` | explanation | Customer instructions. |\r\n' + suffix, rowLine],
    ['refuses trailing whitespace on the stock row', prefix + stockRow + ' \t\r\n' + suffix, rowLine],
    ['refuses duplicate live stock rows', prefix + stockRow + '\r\n' + stockRow + '\n' + suffix],
  ])) {
    await t.test(name, async (child) => {
      const fx = retirement(child, { rows });
      await refusedUpdate(fx, NEXT_TAG, fx.replies, indexRefusal(line));
    });
  }

  const commentedPrefix = ['<!--', stockRow, '-->', '', 'Keep this project note.', '', ''].join('\r\n') + prefix;
  const retainedIndex = Buffer.from(commentedPrefix + suffix);
  for (const [name, liveRow] of [
    ['preserves a commented stock row without a live row', ''],
    ['removes the live stock row and preserves the commented example', stockRow + '\r\n'],
  ]) {
    await t.test(name, async (child) => {
      const { target, put, replies } = retirement(child, { rows: commentedPrefix + liveRow + suffix });
      const full = join(target, indexPath);
      put('unrelated.txt', 'Staged customer work.\n');
      gitAt(target, 'add', '--', 'unrelated.txt');
      const originalIndex = lstatSync(full, { bigint: true });
      const stage = gitAt(target, 'ls-files', '--stage', '--', indexPath, 'unrelated.txt');
      const output = [];
      assert.equal(await runUpdate({ target, tag: NEXT_TAG, exec: fixtureExec(replies), log: (line) => output.push(line) }), 0, output.join('\n'));
      assert.ok(readFileSync(full).equals(retainedIndex), 'preserve the comment and surrounding raw bytes');
      const updatedIndex = lstatSync(full, { bigint: true });
      if (liveRow) assert.notEqual(updatedIndex.ino, originalIndex.ino);
      else assert.deepEqual([updatedIndex.dev, updatedIndex.ino], [originalIndex.dev, originalIndex.ino], 'preserve the existing index file');
      assert.equal(gitAt(target, 'ls-files', '--stage', '--', indexPath, 'unrelated.txt'), stage);
      assert.equal(lstatSync(join(target, guide), { throwIfNoEntry: false }), undefined);
    });
  }

  await t.test('refuses to edit a workflow guide index with special permission bits', {
    skip: process.platform === 'win32' ? 'Windows does not expose the set-group-ID bit protected by this test.' : false,
  }, async (child) => {
    const fx = retirement(child);
    const full = join(fx.target, indexPath);
    chmodSync(full, 0o2640);
    assert.equal(lstatSync(full).mode & 0o2000, 0o2000, 'fixture has the set-group-ID bit');
    await refusedUpdate(fx, NEXT_TAG, fx.replies, /docs\/README\.md[^\n]*special permission bits/i);
  });

  await t.test('refuses a changed target that keeps the stock label', async (child) => {
    const retainedPath = 'docs/CODING-STANDARDS.md';
    const redirected = stockRow.replace('(AI-WORKFLOW.md)', '(DESIGN-SYSTEM.md)');
    const fx = retirement(child, { rows: prefix + redirected + '\r\n' + suffix });
    const remedy = new RegExp('(?=[^\\n]*\\b(?:label|(?:display|link) text)\\b)(?=[^\\n]*\\b(?:destination|target)\\b)'
      + indexRefusal(rowLine).source, 'i');
    await refusedUpdate(fx, NEXT_TAG, fx.replies, remedy);

    const retainedRow = '| [Project conventions](CODING-STANDARDS.md) | explanation | Customer instructions. |';
    const repaired = Buffer.from(prefix + retainedRow + '\r\n' + suffix);
    const retainedPage = readFileSync(join(fx.target, retainedPath));
    fx.put(indexPath, repaired);
    commitFixture(fx.target);
    const output = [];
    assert.equal(await runUpdate({ target: fx.target, tag: NEXT_TAG, exec: fixtureExec(fx.replies), log: (line) => output.push(line) }), 0, output.join('\n'));
    assert.deepEqual(readFileSync(join(fx.target, indexPath)), repaired);
    assert.deepEqual(readFileSync(join(fx.target, retainedPath)), retainedPage);
    assert.equal(lstatSync(join(fx.target, guide), { throwIfNoEntry: false }), undefined);
  });

  await t.test('refuses a working row edit', async (child) => {
    const fx = retirement(child);
    fx.put(indexPath, prefix + editedRow + '\r\n' + suffix);
    await refusedUpdate(fx, NEXT_TAG, fx.replies, indexRefusal(rowLine));
  });

  await t.test('refuses staged index drift while the working bytes match the committed file', async (child) => {
    const fx = retirement(child);
    fx.put(indexPath, exact + '\nStaged project notes.\n');
    gitAt(fx.target, 'add', '--', indexPath);
    fx.put(indexPath, exact);
    await refusedUpdate(fx, NEXT_TAG, fx.replies, indexRefusal());
  });

  await t.test('refuses invalid UTF-8 in an index containing a stock row', async (child) => {
    const fx = retirement(child, { rows: Buffer.concat([Buffer.from(exact), Buffer.from([0xff])]) });
    await refusedUpdate(fx, NEXT_TAG, fx.replies, /docs\/README\.md[^\n]*invalid UTF-8/i);
  });

  await t.test('preserves invalid UTF-8 outside any guide row or link', async (child) => {
    const rows = Buffer.concat([Buffer.from('# Customer index\n\nProduct documentation.\n'), Buffer.from([0xff])]);
    const fx = retirement(child, { rows });
    const output = [];
    assert.equal(await runUpdate({ target: fx.target, tag: NEXT_TAG, exec: fixtureExec(fx.replies), log: (line) => output.push(line) }), 0, output.join('\n'));
    assert.deepEqual(readFileSync(join(fx.target, indexPath)), rows);
    assert.equal(lstatSync(join(fx.target, guide), { throwIfNoEntry: false }), undefined);
  });

  await t.test('preserves an editor save after the final index Git status', async (child) => {
    const fx = retirement(child);
    const before = snapshot(fx.target);
    const root = realpathSync(fx.target);
    const full = join(root, indexPath);
    const mode = lstatSync(full).mode;
    const savedBytes = Buffer.from(exact + '\nEditor saved local project notes.\n');
    const nativeSpawn = childProcess.spawnSync;
    const nativeTemp = fs.mkdtempSync;
    const nativeLstat = fs.lstatSync;
    let indexStatuses = 0;
    let activating = false;
    let saved = false;
    const processes = child.mock.method(childProcess, 'spawnSync', (file, args, spawnOptions) => {
      const result = nativeSpawn(file, args, spawnOptions);
      if (file === 'git' && args[0] === '-C' && args[1] === root && args[2] === '--literal-pathspecs'
        && args[3] === 'status' && args.at(-2) === '--' && args.at(-1) === indexPath) {
        indexStatuses += 1;
      }
      return result;
    });
    // The plan's Git proof and the final recheck's have both checked the index before activation starts.
    const staging = child.mock.method(fs, 'mkdtempSync', (prefix, ...rest) => {
      if (indexStatuses === 2 && String(prefix).endsWith('.fabraik-activation-')) activating = true;
      return nativeTemp(prefix, ...rest);
    });
    // The save lands at the look activation takes at the index just before moving it aside.
    const looking = child.mock.method(fs, 'lstatSync', (path, ...rest) => {
      if (activating && !saved && path === full) {
        fx.put(indexPath, savedBytes);
        saved = true;
      }
      return nativeLstat(path, ...rest);
    });
    syncBuiltinESMExports();
    const lines = [];
    let status;
    try {
      status = await runUpdate({ target: fx.target, tag: NEXT_TAG, exec: fixtureExec(fx.replies), log: (line) => lines.push(line) });
    } finally {
      processes.mock.restore();
      staging.mock.restore();
      looking.mock.restore();
      syncBuiltinESMExports();
    }
    const output = lines.join('\n');
    assert.ok(saved, 'the editor save must land before the guide index is moved aside');
    assert.equal(status, 1, output);
    assert.match(output, /docs\/README\.md[^\n]*changed/i);
    assert.match(output, /nothing was written/i);
    assert.deepEqual(readFileSync(full), savedBytes);
    assert.deepEqual(snapshot(fx.target), { ...before, [indexPath]: `${mode}:${hash(savedBytes)}` });
  });

  await t.test('refuses an interrupted staging write to the existing index before any managed changes', async (child) => {
    const fx = retirement(child);
    const before = snapshot(fx.target);
    const nativeWrite = fs.writeFileSync;
    const stagedIndex = join('staged', indexPath);
    let interrupted = false;
    const writing = child.mock.method(fs, 'writeFileSync', (...args) => {
      if (!interrupted && typeof args[0] === 'string' && args[0].endsWith(stagedIndex)) {
        interrupted = true;
        throw Object.assign(new Error('fixture index write interrupted'), { code: 'EIO' });
      }
      return Reflect.apply(nativeWrite, fs, args);
    });
    syncBuiltinESMExports();
    const lines = [];
    let status;
    try {
      status = await runUpdate({ target: fx.target, tag: NEXT_TAG, exec: fixtureExec(fx.replies), log: (line) => lines.push(line) });
    } finally {
      writing.mock.restore();
      syncBuiltinESMExports();
    }
    const output = lines.join('\n');
    assert.equal(status, 1, output);
    assert.ok(interrupted, 'the write failure must be on the staged index');
    assert.deepEqual(snapshot(fx.target), before);
  });

  await t.test('preserves edited shared copies and gives the recovery steps before writing', async (child) => {
    const fx = retirement(child);
    fx.put(guide, '# Committed customer edit to the departing guide\n');
    commitFixture(fx.target);
    await refusedUpdate(fx, NEXT_TAG, fx.replies,
      /(?=[^\n]*docs\/AI-WORKFLOW\.md)(?=[^\n]*\bsave\b)(?=[^\n]*\brestore\b)(?=[^\n]*\bmode\b)(?=[^\n]*\bcommit(?:ted)?\b)(?=[^\n]*\bworking\b)/i);
  });
});

test('ANTI-REGRESSION: update refuses removal through a security review symbolic link', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const guide = 'docs/AI-WORKFLOW.md';
  const guideBytes = '# Workflow guide\n';
  const alias = 'docs/security-review-alias.md';
  const retainedPath = 'docs/customer-security-review.md';
  const retainedBytes = '# Customer security review\n\nKeep these operating rules.\n';
  const settings = { version: 1, seats: {} };
  const options = { settings, extra: { [guide]: guideBytes } };
  const tail = `
## Product

Customer operating rules.

## Hard constraints

Follow the project rules.

## Architecture seams

Keep the project boundaries intact.

## Surfaces

| Surface | This project |
|---|---|
| plan-first | Package releases |
| owner-directed | Product scope |
| sign-off | Workflow permissions |
| security review | See the [security review guidance](./${alias}). |
| hard to undo | Removing records |
| wide reach | Shared configuration |

1. Preserve customer records.
`;
  const manual = (shared) => `# Customer manual\n\n${REGION_START}\n${shared}${REGION_END}\n${tail}`;
  const linked = updateInstallation(t, options);
  const retained = updateInstallation(t, options);
  retained.put(retainedPath, retainedBytes);
  for (const { fixture, destination, bytes } of [
    { fixture: linked, destination: guide, bytes: guideBytes },
    { fixture: retained, destination: retainedPath, bytes: retainedBytes },
  ]) {
    fixture.put('AGENTS.md', manual(REGION));
    const aliasPath = join(fixture.target, alias);
    symlinkSync(basename(destination), aliasPath, 'file');
    commitFixture(fixture.target);
    assert.match(gitAt(fixture.target, 'ls-tree', 'HEAD', '--', alias), /^120000 blob /);
    assert.equal(readFileSync(aliasPath, 'utf8'), bytes);
  }

  const lines = [];
  assert.equal(await runUpdate({ target: retained.target, tag: NEXT_TAG, exec: fixtureExec(updateReplies(retained.previous, withoutPaths(retained.next, [guide]))), log: (line) => lines.push(line) }), 0, lines.join('\n'));
  assert.equal(lstatSync(join(retained.target, guide), { throwIfNoEntry: false }), undefined);
  assert.equal(readFileSync(join(retained.target, 'AGENTS.md'), 'utf8'), manual('Next shared rules.\n'));
  assert.equal(readlinkSync(join(retained.target, alias)), basename(retainedPath));
  assert.equal(readFileSync(join(retained.target, retainedPath), 'utf8'), retainedBytes);

  await refusedUpdate(linked, NEXT_TAG, updateReplies(linked.previous, withoutPaths(linked.next, [guide])),
    /(?=[^\n]*AGENTS\.md)(?=[^\n]*docs\/AI-WORKFLOW\.md)(?=[^\n]*docs\/security-review-alias\.md)(?=[^\n]*retarget)(?=[^\n]*commit)/i);
});

test('ANTI-REGRESSION: update checks the physical security review target before removing guides', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const guide = 'docs/AI-WORKFLOW.md';
  const guideBytes = '# Workflow guide\n';
  const alias = 'security-review-alias.md';
  const retainedPath = 'docs/customer-security-review.md';
  const retainedBytes = '# Customer security review\n';
  const settings = { version: 1, seats: {} };
  const options = { settings, extra: { [guide]: guideBytes } };
  const cause = /(?=[^\n]*AGENTS\.md)(?=[^\n]*security-review-alias\.md)(?=[^\n]*resolves to docs\/AI-WORKFLOW\.md)(?=[^\n]*Retarget)(?=[^\n]*commit)/;
  const installAlias = (fixture, destination, bytes) => {
    fixture.put('AGENTS.md', `# Customer manual

${REGION_START}
${REGION}${REGION_END}

## Product

Customer operating rules.

## Hard constraints

Follow the project rules.

## Architecture seams

Keep the project boundaries intact.

## Surfaces

| Surface | This project |
|---|---|
| plan-first | Package releases |
| owner-directed | Product scope |
| sign-off | Workflow permissions |
| security review | See the [security review guidance](./${alias}). |
| hard to undo | Removing records |
| wide reach | Shared configuration |

1. Preserve customer records.
`);
    const path = join(realpathSync(fixture.target), alias);
    symlinkSync(destination, path, 'file');
    commitFixture(fixture.target);
    assert.match(gitAt(fixture.target, 'ls-tree', 'HEAD', '--', alias), /^120000 blob /);
    assert.equal(readFileSync(path, 'utf8'), bytes);
    return path;
  };

  if (process.platform !== 'win32') {
    const nested = updateInstallation(t, options);
    nested.put('docs/nested/sentinel.txt', 'Keep the directory target in Git.\n');
    symlinkSync('docs/nested', join(nested.target, 'pointer'), 'dir');
    const literal = 'pointer/../AI-WORKFLOW.md';
    const nestedAlias = installAlias(nested, literal, guideBytes);
    assert.equal(readlinkSync(nestedAlias), literal);
    assert.match(gitAt(nested.target, 'ls-tree', 'HEAD', '--', 'pointer'), /^120000 blob /);
    await refusedUpdate(nested, NEXT_TAG, updateReplies(nested.previous, withoutPaths(nested.next, [guide])), cause);
  }

  const nativeRealpath = realpathSync.native;
  const alternateCase = updateInstallation(t, options);
  const caseAlias = installAlias(alternateCase, guide, guideBytes);
  const caseLookup = t.mock.method(realpathSync, 'native', (path, options) => {
    const destination = nativeRealpath(path, options);
    return path === caseAlias && typeof destination === 'string'
      ? join(dirname(destination), 'ai-workflow.md') : destination;
  });
  try {
    await refusedUpdate(alternateCase, NEXT_TAG, updateReplies(alternateCase.previous, withoutPaths(alternateCase.next, [guide])), cause);
  } finally {
    caseLookup.mock.restore();
  }

  const racing = updateInstallation(t, options);
  racing.put(retainedPath, retainedBytes);
  const racingAlias = installAlias(racing, retainedPath, retainedBytes);
  let afterAliasChange;
  const racingLookup = t.mock.method(realpathSync, 'native', (path, options) => {
    const destination = nativeRealpath(path, options);
    if (path === racingAlias && !afterAliasChange) {
      rmSync(racingAlias);
      symlinkSync(guide, racingAlias, 'file');
      afterAliasChange = snapshot(racing.target);
    }
    return destination;
  });
  const lines = [];
  try {
    assert.equal(await runUpdate({ target: racing.target, tag: NEXT_TAG, exec: fixtureExec(updateReplies(racing.previous, withoutPaths(racing.next, [guide]))), log: (line) => lines.push(line) }), 1, lines.join('\n'));
  } finally {
    racingLookup.mock.restore();
  }
  assert.match(lines.join('\n'), cause);
  assert.match(lines.join('\n'), /nothing was written/);
  assert.ok(afterAliasChange, 'the lookup changed the tracked alias');
  assert.deepEqual(snapshot(racing.target), afterAliasChange);
});

test('ANTI-REGRESSION: update distinguishes working guide aliases from retained file entries', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const guide = 'docs/AI-WORKFLOW.md';
  const guideBytes = '# Workflow guide\n';
  const alias = 'security-review-alias.md';
  const settings = { version: 1, seats: {} };
  const options = { settings, extra: { [guide]: guideBytes } };
  const installAlias = (fixture, destination) => {
    fixture.put('AGENTS.md', `# Customer manual

${REGION_START}
${REGION}${REGION_END}

## Surfaces

| Surface | This project |
|---|---|
| security review | See the [security review guidance](./${alias}). |
`);
    const path = join(realpathSync(fixture.target), alias);
    symlinkSync(destination, path, 'file');
    commitFixture(fixture.target);
    assert.match(gitAt(fixture.target, 'ls-tree', 'HEAD', '--', alias), /^120000 blob /);
    assert.equal(readFileSync(path, 'utf8'), guideBytes);
    return path;
  };

  const nativeRealpath = realpathSync.native;
  const unresolved = updateInstallation(t, options);
  const unresolvedAlias = installAlias(unresolved, guide);
  const unresolvedLookup = t.mock.method(realpathSync, 'native', (path, options) => {
    if (path === unresolvedAlias) throw Object.assign(new Error('fixture native guide lookup failed'), { code: 'ENOENT' });
    return nativeRealpath(path, options);
  });
  try {
    await refusedUpdate(unresolved, NEXT_TAG, updateReplies(unresolved.previous, withoutPaths(unresolved.next, [guide])),
      /(?=[^\n]*AGENTS\.md)(?=[^\n]*security-review-alias\.md)(?=[^\n]*(?:cannot resolve|could not resolve|could not be resolved|resolution failed))(?=[^\n]*retarget)(?=[^\n]*commit)/i);
  } finally {
    unresolvedLookup.mock.restore();
  }

  const alternate = updateInstallation(t, options);
  const alternateAlias = installAlias(alternate, guide);
  const root = dirname(alternateAlias);
  const alternateRoot = join(dirname(root), basename(root).replace(/^fabraik/, 'FABRAIK'));
  assert.notEqual(alternateRoot, root);
  if (!lstatSync(alternateRoot, { throwIfNoEntry: false })) {
    symlinkSync(root, alternateRoot, process.platform === 'win32' ? 'junction' : 'dir');
    t.after(() => rmSync(alternateRoot));
  }
  const alternateGuide = join(alternateRoot, guide);
  assert.equal(readFileSync(join(root, guide), 'utf8'), guideBytes);
  assert.equal(readFileSync(alternateGuide, 'utf8'), guideBytes);
  const alternateLookup = t.mock.method(realpathSync, 'native', (path, options) =>
    path === alternateAlias ? alternateGuide : nativeRealpath(path, options));
  try {
    await refusedUpdate(alternate, NEXT_TAG, updateReplies(alternate.previous, withoutPaths(alternate.next, [guide])),
      /(?=[^\n]*AGENTS\.md)(?=[^\n]*security-review-alias\.md)(?=[^\n]*resolves to docs\/AI-WORKFLOW\.md)(?=[^\n]*retarget)(?=[^\n]*commit)/i);
  } finally {
    alternateLookup.mock.restore();
  }

  const retained = updateInstallation(t, options);
  const outside = mkdtempSync(join(tmpdir(), 'fabraik-exterior-guide-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  const localGuide = join(retained.target, guide);
  const exteriorGuide = join(outside, basename(guide));
  try {
    linkSync(localGuide, exteriorGuide);
  } catch (error) {
    const { code } = /** @type {NodeJS.ErrnoException} */ (error);
    if (process.platform !== 'win32' || !['EACCES', 'ENOSYS', 'ENOTSUP', 'EPERM'].includes(code ?? '')) throw error;
    writeFileSync(exteriorGuide, guideBytes);
  }
  const retainedAlias = installAlias(retained, exteriorGuide);
  const lines = [];
  assert.equal(await runUpdate({ target: retained.target, tag: NEXT_TAG, exec: fixtureExec(updateReplies(retained.previous, withoutPaths(retained.next, [guide]))), log: (line) => lines.push(line) }), 0, lines.join('\n'));
  assert.equal(lstatSync(localGuide, { throwIfNoEntry: false }), undefined);
  assert.equal(readFileSync(exteriorGuide, 'utf8'), guideBytes);
  assert.equal(readFileSync(retainedAlias, 'utf8'), guideBytes);
});

test('ANTI-REGRESSION: a release update that brings the docs site to a repository already set to online says the site publishes nowhere and what to set', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const added = { 'docs-site/build.mjs': 'console.log("build fixture");\n', 'docs-site/open.mjs': 'console.log("open fixture");\n', '.github/workflows/docs-site-build.yml': 'name: docs site fixture\n' };
  const f = updateInstallation(t, { settings: { version: 1, seats: {}, docsSite: 'online' }, added });
  const lines = [];
  assert.equal(await runUpdate({ target: f.target, tag: NEXT_TAG, exec: fixtureExec(f.replies), log: (line) => lines.push(line) }), 0, lines.join('\n'));
  for (const [path, bytes] of Object.entries(added)) assert.equal(readFileSync(join(f.target, path), 'utf8'), bytes, path);
  assert.deepEqual(lines.filter((line) => line.startsWith('docs site:')), ['docs site: .github/workflows/docs-site-build.yml builds the site on each push to main and keeps it as the build output docs-site; it publishes nowhere, so publish that output with a workflow of your own, as the distribution\'s docs/INSTALL-DOCS-SITE.md says']);
});

test('update refuses to turn the Herdr add-on off while an add-on copy differs from the release, and writes nothing', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const agents = '.agents/skills/herdr-setup/SKILL.md'; const herdrBytes = '# Synthetic Herdr add-on\n';
  const f = updateInstallation(t, { settings: { version: 1, seats: {} }, extra: { [agents]: herdrBytes, '.claude/skills/herdr-setup/SKILL.md': herdrBytes } });
  const sameTag = fixtureExec({ ...f.replies, [`repos/${CANONICAL}/releases?per_page=100`]: JSON.stringify([[f.previous.metadata]]) });
  f.put(SETTINGS_PATH, JSON.stringify({ version: 1, seats: {}, herdr: true }));
  let lines = [];
  assert.equal(await runUpdate({ target: f.target, source: '/opt/fabraik', tag: TAG, exec: sameTag, log: (line) => lines.push(line) }), 0, lines.join('\n'));
  commitFixture(f.target);
  f.put(agents, '# Customer edited Herdr add-on\n'); commitFixture(f.target);
  f.put(SETTINGS_PATH, JSON.stringify({ version: 1, seats: {}, herdr: false }));
  const before = snapshot(f.target); lines = [];
  assert.equal(await runUpdate({ target: f.target, tag: TAG, exec: sameTag, log: (line) => lines.push(line) }), 1, lines.join('\n'));
  assert.match(lines.join('\n'), /\.agents\/skills\/herdr-setup\/SKILL\.md: edited shared bytes/); assert.match(lines.join('\n'), /nothing was written/);
  assert.deepEqual(snapshot(f.target), before);
  assert.equal(readFileSync(join(f.target, agents), 'utf8'), '# Customer edited Herdr add-on\n');
});

const PUBLIC_CANONICAL = 'merzalimited/fabraik';
const SKIPPED_FILES = { 'AGENTS.md': REGION };
// The private releases an update from TAG to NEXT_TAG skips, and the catalog rows outside that range, which get no reply.
const SKIPPED_1 = versionFixture('0.1.0-skipped.1', SKIPPED_FILES, [], { id: 11, publishedAt: '2026-01-01T06:00:00Z' });
const SKIPPED_2 = versionFixture('0.1.0-skipped.2', SKIPPED_FILES, [], { adoptable: ['Standards rule: skipped two.'], id: 12, publishedAt: '2026-01-01T12:00:00Z' });
const EARLIER = versionFixture('0.0.9-earlier', SKIPPED_FILES, [], { id: 5, publishedAt: '2025-12-31T00:00:00Z' });
const LATER = versionFixture('0.1.0-later', SKIPPED_FILES, [], { id: 30, publishedAt: '2026-01-03T00:00:00Z' });
const ADOPT_NEXT = 'adopt: 0.1.0-fixture.2: "Pack: next one."';
const predatesList = (tag) => `adopt: ${tag}: none (release predates the list)`;
const adoptUnavailable = (cause) => `adopt: unavailable ("${cause}"); read the notes of each release in between`;
const adoptLinesOf = (lines) => lines.filter((line) => line.startsWith('adopt:'));
/** `count` format 1 releases, 0.1.0-skipped.1 onwards, published an hour apart from 01:00 on TAG's day. @param {number} count */
const skippedReleases = (count) => Array.from({ length: count }, (_, at) => versionFixture(`0.1.0-skipped.${at + 1}`, SKIPPED_FILES, [], { id: 41 + at, publishedAt: `2026-01-01T${String(at + 1).padStart(2, '0')}:00:00Z` }));

// new behaviour: the oracle is the card's criterion 3, each crossed release's own list in the order releaseReplies publishes them.
test('ANTI-REGRESSION: update prints the adopt lines of each release it crossed in publication order, before the owed Herdr setup line', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const herdrBytes = '# Synthetic Herdr add-on\n';
  const f = updateInstallation(t, {
    settings: { version: 1, seats: {} }, extra: { '.agents/skills/herdr-setup/SKILL.md': herdrBytes, '.claude/skills/herdr-setup/SKILL.md': herdrBytes },
    canonical: PUBLIC_CANONICAL, nextRelease: { adoptable: ['Pack: next one.', 'Setting: "two"\nlines.'] },
  });
  f.put(SETTINGS_PATH, JSON.stringify({ version: 1, seats: {}, herdr: true }));
  const crossed = [
    f.previous,
    versionFixture('0.1.0-skipped.1', SKIPPED_FILES, [], { canonical: PUBLIC_CANONICAL }),
    versionFixture('0.1.0-skipped.2', SKIPPED_FILES, [], { adoptable: ['Standards rule: skipped two.'], canonical: PUBLIC_CANONICAL }),
    f.next,
  ];
  const { publicFetch, attested } = releaseReplies(crossed.map(({ payload: { tag }, bytes }) => ({ canonical: PUBLIC_CANONICAL, tag, bytes, commit: 'a'.repeat(40) })));
  const releases = `https://api.github.com/repos/${PUBLIC_CANONICAL}/releases`;
  const [previous, skipped1, skipped2, next] = crossed.map(({ payload: { tag } }) => JSON.parse(publicFetch[`${releases}/tags/${tag}`].body));
  const outside = (tag, id, publishedAt) => versionFixture(tag, SKIPPED_FILES, [], { id, publishedAt, canonical: PUBLIC_CANONICAL }).metadata;
  const rows = [outside('0.1.0-later', 30, '2026-01-05T00:00:00Z'), skipped2, next, outside('0.0.9-earlier', 5, '2025-12-31T00:00:00Z'), previous, skipped1];
  t.mock.method(globalThis, 'fetch', async (input) => {
    const url = String(input);
    if (url === `${releases}?per_page=100&page=1`) return new Response(JSON.stringify(rows), { status: 200 });
    if (Object.hasOwn(publicFetch, url)) return new Response(publicFetch[url].body, { status: 200 });
    throw new Error(`unexpected fetch invocation: ${url}`);
  });
  // A private gh route fails the update: only the public releases' attestations are answered.
  const exec = (args) => {
    if (args[0] === 'release') return attestationReply(args, { ...attested[PUBLIC_CANONICAL], '@commits': attested['@commits'][PUBLIC_CANONICAL] }, PUBLIC_CANONICAL);
    throw new Error(`unexpected gh call: ${args.join(' ')}`);
  };
  const lines = [];
  assert.equal(await runUpdate({ target: f.target, source: '/opt/fabraik', canonical: PUBLIC_CANONICAL, tag: NEXT_TAG, exec, log: (line) => lines.push(line) }), 0, lines.join('\n'));
  assert.deepEqual(lines.slice(-5, -1), [
    'adopt: 0.1.0-skipped.1: none (release predates the list)',
    'adopt: 0.1.0-skipped.2: "Standards rule: skipped two."',
    'adopt: 0.1.0-fixture.2: "Pack: next one."',
    'adopt: 0.1.0-fixture.2: "Setting: \\"two\\"\\nlines."',
  ], lines.join('\n'));
  assert.match(lines.at(-1) ?? '', /^This machine still owes Herdr setup/);
  assert.equal(adoptLinesOf(lines).length, 4, lines.join('\n'));
});

// new behaviour: the oracle is the card's criterion 3, each release's own list or its predating the list.
test('update after one release, from --from, or across ten skipped releases prints each release\'s own lines', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const nextRelease = { adoptable: ['Pack: next one.'] };
  const adopted = async (f, fixtures, from) => {
    const lines = [];
    const replies = catalogReplies(fixtures, [LATER, ...fixtures, EARLIER]);
    assert.equal(await runUpdate({ target: f.target, tag: NEXT_TAG, from, exec: fixtureExec(replies), log: (line) => lines.push(line) }), 0, lines.join('\n'));
    return adoptLinesOf(lines);
  };
  let f = updateInstallation(t, { nextRelease });
  assert.deepEqual(await adopted(f, [f.previous, f.next]), [ADOPT_NEXT], 'with the receipt');
  f = updateInstallation(t, { nextRelease });
  const unrecorded = JSON.parse(readFileSync(join(f.target, MANIFEST_PATH), 'utf8'));
  delete unrecorded.release;
  f.put(MANIFEST_PATH, JSON.stringify(unrecorded)); commitFixture(f.target);
  assert.deepEqual(await adopted(f, [f.previous, f.next], TAG), [ADOPT_NEXT], 'from --from');
  f = updateInstallation(t);
  assert.deepEqual(await adopted(f, [f.previous, f.next]), [predatesList(NEXT_TAG)], 'a format 1 destination');
  f = updateInstallation(t, { nextRelease });
  assert.deepEqual(await adopted(f, [f.previous, ...skippedReleases(10), f.next]),
    [...Array.from({ length: 10 }, (_, at) => predatesList(`0.1.0-skipped.${at + 1}`)), ADOPT_NEXT], 'ten skipped releases');
  f = updateInstallation(t, { nextRelease });
  const entries = Array.from({ length: 150000 }, (_, at) => `Entry ${at}.`);
  const many = versionFixture('0.1.0-skipped.1', SKIPPED_FILES, [], { adoptable: entries, id: 11, publishedAt: '2026-01-01T06:00:00Z' });
  assert.deepEqual(await adopted(f, [f.previous, many, f.next]),
    [...entries.map((entry) => `adopt: 0.1.0-skipped.1: "${entry}"`), ADOPT_NEXT], '150,000 entries in one skipped release');
});

// new behaviour: the oracle is the plan's fixed cause for each unreadable step; the update itself still succeeds.
test('ANTI-REGRESSION: update reports the adopt list unavailable with its cause, prints the new release\'s own lines and still exits 0', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const between = (f) => [f.previous, SKIPPED_1, SKIPPED_2, f.next];
  const deniedAsset = (exec) => (args) => {
    if (args[0] === 'release' && args[1] === 'verify-asset' && args[2] === '0.1.0-skipped.2') {
      throw Object.assign(new Error('Command failed: gh release verify-asset\nopen /home/private/attest: permission denied'), { status: 1, stderr: 'open /home/private/attest: permission denied' });
    }
    return exec(args);
  };
  const unsafeCode = (exec) => (args) => {
    if (args[0] === 'release' && args[1] === 'verify-asset' && args[2] === '0.1.0-skipped.1') {
      throw Object.assign(new Error('fixture verify failure'), { code: 'enoent /home/private/attest' });
    }
    return exec(args);
  };
  const cases = [
    { cause: 'the release catalog of zaingulel/fabraik could not be read', replies: (f) => catalogReplies([f.previous, f.next], [{ metadata: {} }]) },
    { cause: 'installed release 0.1.0-fixture.1 is not in the release catalog as verified',
      replies: (f) => catalogReplies([f.previous, f.next], [{ metadata: { ...f.previous.metadata, id: 13, url: `https://api.github.com/repos/${CANONICAL}/releases/13` } }, f.next]) },
    { cause: 'release 0.1.0-fixture.2 is not in the release catalog as verified',
      replies: (f) => catalogReplies([f.previous, f.next], [f.previous, { metadata: { ...f.next.metadata, published_at: '2026-01-02T01:00:00Z' } }]) },
    { cause: 'release 0.1.0-fixture.2 was published before the installed release 0.1.0-fixture.1', publishedAt: '2025-12-31T00:00:00Z', replies: (f) => catalogReplies([f.previous, f.next]) },
    { cause: 'release 0.1.0-skipped.2 could not be loaded and verified (status 1)', replies: (f) => catalogReplies(between(f)), exec: deniedAsset },
    { cause: 'release 0.1.0-skipped.1 differs from its catalog entry',
      replies: (f) => catalogReplies([f.previous, { ...SKIPPED_1, metadata: { ...SKIPPED_1.metadata, published_at: '2026-01-01T07:00:00Z' } }, SKIPPED_2, f.next], between(f)) },
    { cause: 'release 0.1.0-skipped.1 differs from its catalog entry',
      replies: (f) => catalogReplies([f.previous, versionFixture('0.1.0-skipped.1', SKIPPED_FILES, [], { id: 14, publishedAt: '2026-01-01T06:00:00Z' }), SKIPPED_2, f.next], between(f)) },
    { cause: 'release 0.1.0-skipped.1 could not be loaded and verified', replies: (f) => catalogReplies(between(f)), exec: unsafeCode },
    { cause: '11 releases lie between 0.1.0-fixture.1 and 0.1.0-fixture.2, more than the 10 an update loads', replies: (f) => catalogReplies([f.previous, f.next], [f.previous, ...skippedReleases(11), f.next]) },
  ];
  for (const { cause, publishedAt, replies, exec = (base) => base } of cases) {
    const f = updateInstallation(t, { nextRelease: { adoptable: ['Pack: next one.'], ...(publishedAt ? { publishedAt } : {}) } });
    const lines = [];
    assert.equal(await runUpdate({ target: f.target, tag: NEXT_TAG, exec: exec(fixtureExec(replies(f))), log: (line) => lines.push(line) }), 0, `${cause}\n${lines.join('\n')}`);
    assert.deepEqual(adoptLinesOf(lines), [adoptUnavailable(cause), ADOPT_NEXT], cause);
    assert.doesNotMatch(lines.join('\n'), /\/home\/private/, cause);
  }
});


// new behaviour
test('1108 lane-changing update archives only finished receipts without a running holder', async (t) => {
  if (!['linux', 'win32'].includes(process.platform)) return t.skip('requires a host with coordinated delivery');
  const { runUpdate } = await import('./fabraik-update.mjs');
  const laneContract = 'scripts/lib/delivery-lane-contract.test.mjs';
  const oldLane = '// Installed delivery lane.\n';
  const newLane = '// Destination delivery lane.\n';
  const origin = 'https://github.com/example/one.git';
  const laneKey = '683c0e8bf0d96e4a52ac6df91d99f17cc0e0cc5a233dc106aad1d1685513f8b0';
  const priorHead = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
  const closed = {
    number: 16, url: 'https://github.com/example/one/pull/16', state: 'CLOSED', isDraft: false, isCrossRepository: false,
    headRefName: 'job/6', headRefOid: priorHead, baseRefName: 'main', autoMergeRequest: null, mergedAt: null, mergeCommit: null,
  };
  const merged = {
    ...closed, state: 'MERGED', mergedAt: '2026-11-19T13:00:00Z',
    mergeCommit: { oid: 'cccccccccccccccccccccccccccccccccccccccc' },
  };
  const open = { ...closed, state: 'OPEN' };
  const refusedOpen = /open.*pull request|pull request.*open/i;
  const cases = [
    { name: 'merged replacement with exited holder' },
    { name: 'closed removal with reused holder ID', remove: true, pull: closed, start: '303' },
    { name: 'live holder', start: '202', refusal: /holder.*(?:still live|still running|has not exited)/i },
    { name: 'unverifiable holder', start: Object.assign(new Error('fixture process probe denied'), { code: 'EPERM' }),
      refusal: /(?:could not|cannot|unable to).*(?:prove|verify|confirm).*holder|holder.*(?:uncertain|could not|cannot)/i },
    { name: 'ordinary open pull request', pull: open, refusal: refusedOpen },
    { name: 'open draft with no auto-merge', pull: { ...open, isDraft: true }, refusal: refusedOpen },
    { name: 'open pull request with auto-merge', pull: { ...open, autoMergeRequest: {
      enabledAt: '2026-11-19T12:00:00Z', enabledBy: { login: 'octocat' }, mergeMethod: 'SQUASH',
    } }, refusal: refusedOpen },
    { name: 'corrupt receipt', corrupt: true, refusal: /delivery record is unreadable/i },
    { name: 'readiness without a receipt', record: 'readiness', refusal: /readiness record|delivery reservation/i },
    { name: 'watcher without a receipt', record: 'watcher', refusal: /(?:watch|watcher|merge-watch).*(?:record|state|cleanup)/i },
  ];

  const settings = { version: 1, seats: {}, herdr: true };
  const stateRoot = process.platform === 'win32' ? homedir() : tmpdir();
  for (const { name, remove, pull = merged, start, refusal, corrupt, record } of cases) {
    const { target, put, next, replies } = updateInstallation(t, {
      settings, extra: { [laneContract]: oldLane }, added: { [laneContract]: newLane },
    });
    put(laneContract, oldLane);
    commitFixture(target);
    gitAt(target, 'remote', 'add', 'origin', origin);
    if (remove) put(SETTINGS_PATH, JSON.stringify({ ...settings, herdr: false }));

    const scratch = realpathSync(mkdtempSync(join(stateRoot, 'fabraik-update-delivery-')));
    t.after(() => rmSync(scratch, { force: true, recursive: true }));
    const accountHome = join(scratch, 'account');
    const lockRoot = join(process.platform === 'win32' ? accountHome : scratch, 'lanes');
    const receiptFolder = join(accountHome, '.local', 'state', 'fabraik-merge-watch');
    const watchStateDir = join(accountHome, 'xdg', 'fabraik-merge-watch');
    const receiptBase = `delivery-${laneKey}`;
    const receiptPath = join(receiptFolder, `${receiptBase}.json`);
    for (const folder of [receiptFolder, watchStateDir, join(lockRoot, laneKey)]) {
      mkdirSync(folder, { mode: 0o700, recursive: true });
    }
    const receipt = record ? undefined : Buffer.from(corrupt ? '{"holder":' : `{\n  "repositoryId":"R_kgDO/fabraik-947", "repo":"example/one", "card":6, "pr":16,
  "branch":"job/6", "base":"main", "head":"${priorHead}", "watchDigest":"${hash(watchStateDir)}",
  "holder":{"pid":4102,"start":"202"}
}\n`);
    if (receipt) writeFileSync(receiptPath, receipt, { mode: 0o600 });
    if (record === 'readiness') {
      writeFileSync(join(lockRoot, laneKey, 'ready.json'), JSON.stringify({
        repositoryId: 'R_kgDO/fabraik-947', origin, worktree: realpathSync(target),
        process: { pid: 4101, start: '101' },
        terminal: { address: 't7', cwd: realpathSync(target), created_ms: 1795090122648, parent: 't1', pid: 4101,
          labels: { 'fabraik.role': 'job', 'fabraik.card': '7', 'fabraik.runstart': '2026-11-19T12:00:00Z',
            'fabraik.session': '3f2b8c1e-5d4a-4b7c-9e1f-2a6d8b0c4e7f' } },
      }), { mode: 0o600 });
    }
    if (record === 'watcher') {
      writeFileSync(join(watchStateDir, 'f2d370c2dba7ae00.json'), JSON.stringify({
        watch: { pid: 4100, started: 'Thu Nov 19 12:00:00 2026' }, launcher: null, forwarder: null, hookId: null,
      }), { mode: 0o600 });
    }
    /** @type {Map<number, string | Error>} */
    const processTable = new Map([[4101, '101']]);
    if (start !== undefined) processTable.set(4102, start);
    const readProcessStart = (pid) => {
      const seen = processTable.get(pid);
      if (seen === undefined) throw Object.assign(new Error('no such fixture process'), { code: 'ESRCH' });
      if (seen instanceof Error) throw seen;
      return seen;
    };
    let processTableReads = 0;
    const deliveryState = {
      accountHome, lockRoot, watchStateDir, readProcessStart,
      readProcessTable: () => {
        if (record === 'watcher') processTableReads += 1;
        return [];
      },
      signalProcess: (pid, signal) => {
        assert.equal(signal, 0, 'the holder probe must not send a signal');
        readProcessStart(pid);
      },
    };
    const release = fixtureExec(replies);
    const exec = (args) => {
      if (args[0] === 'api' || args[0] === 'release') return release(args);
      if (args[0] === 'repo') {
        assert.deepEqual(args, ['repo', 'view', '--json', 'id,nameWithOwner,defaultBranchRef', '--', origin]);
        return '{"id":"R_kgDO/fabraik-947","nameWithOwner":"example/one","defaultBranchRef":{"name":"main"}}';
      }
      assert.deepEqual(args, ['pr', 'view', '--repo', 'github.com/example/one', '16', '--json',
        'number,url,state,isDraft,isCrossRepository,headRefName,headRefOid,baseRefName,autoMergeRequest,mergedAt,mergeCommit']);
      return JSON.stringify(pull);
    };

    const before = snapshot(target);
    const lanePath = join(target, laneContract);
    const manifestPath = join(target, MANIFEST_PATH);
    const oldFiles = [readFileSync(lanePath), readFileSync(manifestPath)];
    const archivedFiles = [];
    const lines = [];
    const options = { target, source: REPOSITORY, tag: NEXT_TAG, exec, deliveryState, log: (line) => {
      lines.push(line);
      if (line.startsWith('Archived the previous delivery receipt at ')) {
        archivedFiles.push([readFileSync(lanePath), readFileSync(manifestPath)]);
      }
    } };
    const code = await runUpdate(options);
    const output = `${name}\n${lines.join('\n')}`;
    const archives = readdirSync(receiptFolder).filter((entry) => entry.startsWith(`${receiptBase}.retired-`));
    if (refusal) {
      assert.equal(code, 1, output);
      assert.match(output, refusal);
      assert.deepEqual(snapshot(target), before, `${name}: workflow and manifest bytes are unchanged`);
      if (receipt) assert.deepEqual(readFileSync(receiptPath), receipt, `${name}: active receipt bytes are unchanged`);
      else assert.equal(lstatSync(receiptPath, { throwIfNoEntry: false }), undefined, `${name}: no active receipt appears`);
      assert.deepEqual(archives, [], `${name}: refusal creates no archive`);
      if (record === 'watcher') {
        assert.equal(processTableReads, 0, `${name}: update must refuse without reading the process table`);
      }
    } else {
      assert.equal(code, 0, output);
      assert.deepEqual(archivedFiles, [oldFiles], `${name}: archive announcement observes the old lane and manifest bytes`);
      assert.deepEqual(JSON.parse(readFileSync(join(target, MANIFEST_PATH), 'utf8')), {
        canonical: CANONICAL, release: { tag: NEXT_TAG, id: 20, assetId: 200, digest: next.metadata.assets[0].digest },
        entries: next.payload.manifest.entries,
      }, name);
      if (remove) assert.equal(lstatSync(join(target, laneContract), { throwIfNoEntry: false }), undefined, name);
      else assert.equal(readFileSync(join(target, laneContract), 'utf8'), newLane, name);
      assert.equal(lstatSync(receiptPath, { throwIfNoEntry: false }) !== undefined, false, `${name}: successful update leaves no active receipt`);
      assert.equal(archives.length, 1, `${name}: one retired receipt archive`);
      assert.deepEqual(readFileSync(join(receiptFolder, archives[0], 'receipt.json')), receipt, `${name}: archived receipt keeps its exact bytes`);
    }
  }
});

test('ANTI-REGRESSION: a settings-driven update refuses an edited file it would remove and a setting committed before its update, each with zero writes', async (t) => {
  const claudeOnly = JSON.stringify({ version: 1, seats: {}, runtimes: ['claude'] });
  // A setting committed before its update leaves the old files unproven by the committed baseline.
  const early = updateInstallation(t, { settings: { version: 1, seats: {} } });
  early.put(SETTINGS_PATH, claudeOnly); commitFixture(early.target);
  await refusedUpdate(early, TAG, early.replies, /builder\.toml: old omission differs from committed settings baseline/);
  // A runtime turned off removes only files proven equal to the release: a customer edit is refused and kept.
  const edited = updateInstallation(t, { settings: { version: 1, seats: {} } });
  const charter = OLD_SEAT.replace('Build the approved plan.', 'Customer edited charter.');
  edited.put(SEAT_PATH, charter); commitFixture(edited.target);
  edited.put(SETTINGS_PATH, claudeOnly);
  await refusedUpdate(edited, TAG, edited.replies, /builder\.toml: edited shared bytes/);
  assert.equal(readFileSync(join(edited.target, SEAT_PATH), 'utf8'), charter);
});


test('update recovers from a retired seat override through render and commit', async (t) => {
  const config = '.codex/config.toml';
  const defaults = 'model_auto_compact_token_limit = 200000\nmodel_auto_compact_token_limit_scope = "total"\n';
  const { runUpdate } = await import('./fabraik-update.mjs');
  const f = updateInstallation(t);
  const next = versionFixture(NEXT_TAG, { 'AGENTS.md': 'Next shared rules.\n', '.githooks/fixture': NEW_HOOK, 'shared/new.txt': 'New shared bytes.\n' });
  const exec = fixtureExec(updateReplies(f.previous, next));
  const oldReceipt = JSON.parse(readFileSync(join(f.target, MANIFEST_PATH), 'utf8')).release;
  const before = snapshot(f.target); const refused = [];
  assert.equal(await runUpdate({ target: f.target, tag: NEXT_TAG, exec, log: (line) => refused.push(line) }), 1);
  const output = refused.join('\n');
  assert.match(output, /release does not share.*builder\.toml.*remove.*retired seat override.*factory-settings\.json/);
  assert.match(output, /node scripts\/factory-sync\.mjs --render/);
  assert.match(output, /commit.*settings.*seat.*manifest.*retry/);
  assert.deepEqual(snapshot(f.target), before);
  const settings = JSON.parse(readFileSync(join(f.target, SETTINGS_PATH), 'utf8'));
  delete settings.seats.codex.builder;
  f.put(SETTINGS_PATH, JSON.stringify(settings));
  renderSettings(f.target);
  assert.equal(readFileSync(join(f.target, SEAT_PATH), 'utf8'), OLD_SEAT);
  const renderedManifest = JSON.parse(readFileSync(join(f.target, MANIFEST_PATH), 'utf8'));
  assert.equal(renderedManifest.seatDefaults, undefined);
  assert.deepEqual(renderedManifest.release, oldReceipt);
  commitFixture(f.target);
  const customers = customerSnapshot(f.target); const recovered = [];
  assert.equal(await runUpdate({ target: f.target, tag: NEXT_TAG, exec, log: (line) => recovered.push(line) }), 0, recovered.join('\n'));
  assert.equal(lstatSync(join(f.target, SEAT_PATH), { throwIfNoEntry: false }), undefined);
  assert.deepEqual(JSON.parse(readFileSync(join(f.target, MANIFEST_PATH), 'utf8')).release, { tag: NEXT_TAG, id: 20, assetId: 200, digest: next.metadata.assets[0].digest });
  assert.deepEqual(customerSnapshot(f.target), { ...customers, [config]: `${DEFAULT_CODEX_CONFIG_MODE}:${hash(defaults)}` });
});

test('update reports partial I/O failure honestly', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  const failModeRecording = (target) => {
    gitAt(target, 'config', 'core.fileMode', 'false');
    gitAt(target, 'config', 'filter.fixture-failure.required', 'true');
    gitAt(target, 'config', 'filter.fixture-failure.clean', `${JSON.stringify(process.execPath)} -e "process.stderr.write('fixture mode recording failure');process.exit(1)"`);
  };
  const attrs = 'shared/new.txt filter=fixture-failure\n';
  const f = updateInstallation(t);
  f.put('.gitattributes', attrs); commitFixture(f.target);
  failModeRecording(f.target);
  // A rollback leaves the loose objects activation wrote unreferenced, for git gc; the index rows are compared below.
  const withoutObjects = (files) => Object.fromEntries(Object.entries(files).filter(([path]) => !path.startsWith('.git/objects/')));
  const customers = customerSnapshot(f.target); const before = withoutObjects(snapshot(f.target)); const rows = gitAt(f.target, 'ls-files', '--stage'); const lines = [];
  const calls = [];
  assert.equal(await runUpdate({ target: f.target, tag: NEXT_TAG, exec: recordingExec(fixtureExec(f.replies), calls), log: (line) => lines.push(line) }), 1, lines.join('\n'));
  assert.equal(lines.some((line) => line.startsWith('adopt:')), false, lines.join('\n'));
  assert.equal(calls.includes(`repos/${CANONICAL}/releases?per_page=100`), false);
  const restored = /refused and the previous files were restored: cannot record [^"\r\n]*shared\/new\.txt as /;
  assert.match(lines.join('\n'), restored);
  assert.deepEqual(withoutObjects(snapshot(f.target)), before);
  assert.deepEqual(customerSnapshot(f.target), customers);
  assert.equal(gitAt(f.target, 'ls-files', '--stage'), rows);

  const guide = 'docs/AI-WORKFLOW.md';
  const index = 'docs/README.md';
  // The literal from the retirement observer pins the historical row in this failure fixture.
  const stockRow = '| [AI-WORKFLOW.md](AI-WORKFLOW.md) | explanation | The front page of the shared workflow guide, with a routing table to its topic pages. |';
  const indexHeader = '# Customer index\n\n| Document | Kind | What it is |\n|---|---|---|\n';
  const retained = '| [Project rules](CODING-STANDARDS.md) | instruction | Keep this row. |\n';
  const retiring = updateInstallation(t, { extra: { [guide]: '# Verified old guide\n' } });
  retiring.put(index, indexHeader + stockRow + '\n' + retained);
  retiring.put('.gitattributes', attrs); commitFixture(retiring.target);
  failModeRecording(retiring.target);
  const next = withoutPaths(retiring.next, [guide]);
  const retiringRows = gitAt(retiring.target, 'ls-files', '--stage');
  const retiringLines = [];
  const exec = fixtureExec(updateReplies(retiring.previous, next));
  assert.equal(await runUpdate({ target: retiring.target, tag: NEXT_TAG, exec, log: (line) => retiringLines.push(line) }), 1, retiringLines.join('\n'));
  assert.match(retiringLines.join('\n'), restored);
  assert.equal(readFileSync(join(retiring.target, index), 'utf8'), indexHeader + stockRow + '\n' + retained);
  assert.equal(readFileSync(join(retiring.target, guide), 'utf8'), '# Verified old guide\n');
  assert.equal(gitAt(retiring.target, 'ls-files', '--stage'), retiringRows);
});


test('update refuses multiply-linked affected files with zero writes', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  for (const path of ['.githooks/fixture', MANIFEST_PATH]) {
    const f = updateInstallation(t); const alias = join(f.target, 'customer-alias');
    const original = readFileSync(join(f.target, path));
    linkSync(join(f.target, path), alias);
    assert.equal(lstatSync(alias).nlink, 2);
    const before = snapshot(f.target); const lines = [];
    const status = await runUpdate({ target: f.target, tag: NEXT_TAG, exec: fixtureExec(f.replies), log: (line) => lines.push(line) });
    assert.deepEqual(readFileSync(alias), original);
    assert.equal(lstatSync(alias).nlink, 2); assert.equal(lstatSync(join(f.target, path)).nlink, 2);
    assert.equal(status, 1, lines.join('\n'));
    assert.ok(lines.join('\n').includes(path));
    assert.match(lines.join('\n'), /multiple hard links.*independent regular file.*retry/);
    assert.match(lines.join('\n'), /nothing was written/);
    assert.deepEqual(snapshot(f.target), before);
  }
});


test('update refuses invalid UTF-8 customer manual bytes with zero writes', async (t) => {
  const { runUpdate } = await import('./fabraik-update.mjs');
  for (const position of ['prefix', 'tail']) {
    const f = updateInstallation(t); const original = readFileSync(join(f.target, 'AGENTS.md'));
    const manual = position === 'prefix' ? Buffer.concat([Buffer.from([0xff]), original]) : Buffer.concat([original, Buffer.from([0xff])]);
    f.put('AGENTS.md', manual); commitFixture(f.target);
    const before = snapshot(f.target); const lines = [];
    const status = await runUpdate({ target: f.target, tag: NEXT_TAG, exec: fixtureExec(f.replies), log: (line) => lines.push(line) });
    assert.deepEqual(readFileSync(join(f.target, 'AGENTS.md')), manual);
    assert.equal(status, 1, lines.join('\n'));
    assert.match(lines.join('\n'), /AGENTS.md.*invalid UTF-8.*save.*valid UTF-8.*retry/);
    assert.match(lines.join('\n'), /nothing was written/);
    assert.deepEqual(snapshot(f.target), before);
  }
});

const PANEL = '.agents/herdr/fabraik-queue';
const PANEL_FILES = { 'main.js': 'export default class FabraikQueue {}\n', 'mod.json': '{"place":"right"}\n', 'queue.mjs': 'export const COLLECTOR_FORMAT = 1;\n' };
// A release carrying the panel beside a file that is not the panel's, so the install proves it takes only the panel.
const panelRelease = (tag, files = PANEL_FILES) => versionFixture(tag, { 'AGENTS.md': REGION, ...Object.fromEntries(Object.entries(files).map(([name, data]) => [`${PANEL}/${name}`, data])) });
function herdrMachine(t) {
  const root = mkdtempSync(join(tmpdir(), 'fabraik-herdr-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const folders = { home: join(root, 'home'), outside: join(root, 'outside'), a: join(root, 'repository-a'), b: join(root, 'repository-b') };
  for (const folder of Object.values(folders)) mkdirSync(folder);
  writeFileSync(join(folders.outside, 'keep.txt'), 'Outside the Herdr home.\n');
  const state = join(folders.home, 'fabraik-queue');
  return { ...folders, root, state, panel: join(folders.home, 'mods', 'fabraik-queue'), record: join(state, 'machine.json') };
}
// snapshot records files only, so the top-level listing shows a folder created and left empty.
const herdrTree = (home) => ({ entries: readdirSync(home).sort(), files: snapshot(home) });
const refusedLine = (cause, remedy) => `herdr: refused (${JSON.stringify(cause)}); nothing was written; ${remedy}`;

// The two anchor lines of Herdr's shipped `mods/tabs/main.js` and the lines around them, quoted from Herdr's own file.
const TABS_ENABLED = '    const enabled = shared("workspace.panels") ?? ["files", "changes"];\n';
const TABS_FILES = '      .when(enabled.includes("files"), el => el.child(panelButton("files", "Files", "mods/files/file.svg")))\n';
// The fixtures stand in for Herdr's files as complete modules: the receiver and the tail close the quoted fragments.
const TABS_RECEIVER = '    return h_flex()\n';
const FIXTURE_TAIL = ';\n}\n';
const TABS_TEXT = [
  'function tabs() {\n',
  '    const panel = find(root, "panel"), body = find(root, "panel-body");\n',
  TABS_ENABLED,
  '    this.syncPanel(space, panel, body, enabled);\n',
  TABS_RECEIVER,
  '      .child(button("tab-new", "+", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 })))\n',
  TABS_FILES,
  '      .when(enabled.includes("changes"), el => el.child(panelButton("changes", "Changes", "mods/changes/changes.svg")))\n',
  FIXTURE_TAIL,
].join('');
const TABS_MOD = '{ "place": "none", "title": "Tabs" }\n';
// The two anchor lines of Herdr's shipped `mods/spaces/main.js`, its gpui-kit import and its letter tile, and a
// neighbouring line of each, quoted from Herdr's own file.
const SPACES_IMPORT = 'import { View, div, svg } from "gpui-kit";\n';
const SPACES_TILE = '          .when(!tree, el => el.child(h_flex().size(18).flex_none().rounded(5).bg(fill).items_center().justify_center().text_size(10.5).font_bold().text_color("#ffffff").child([...w.name][0]?.toUpperCase() ?? "?")))\n';
const SPACES_RECEIVER = 'function spaces() {\n  return h_flex()\n';
const SPACES_TEXT = [
  SPACES_IMPORT,
  'import { v_flex, h_flex, ScrollHandle } from "gpui-base";\n',
  SPACES_RECEIVER,
  '          .when(Boolean(tree), el => el.pl(22).child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none().text_color(t.dim)))\n',
  SPACES_TILE,
  '          .child(div().flex_initial().min_w(SIDE_MIN).truncate().text_color(t.foreground).child(w.name))\n',
  FIXTURE_TAIL,
].join('');
const AGENTS_MOD = '{ "place": "none", "title": "Agents" }\n';
// The runnable subset of the pinned stock Agents view keeps the derivation anchors and nested row path.
const AGENTS_TEXT = [
  "import { View, div, image, svg } from \"gpui-kit\";\n",
  "import { v_flex, h_flex } from \"gpui-base\";\n",
  "import { agents, terminals, panes, focused, spaces, run, theme, shared, setShared, setAgentOrder, openOverlay, closeOverlay, props, window, layout } from \"herdr\";\n",
  "\n",
  "const kidStatus = (k, listed) => {\n",
  "  const s = listed.get(k.address) ?? k.status;\n",
  "  return s === \"error\" ? \"blocked\" : s === \"done\" ? \"idle\" : s;\n",
  "};\n",
  "\n",
  "function icon(p, size, color) {\n",
  "  if (!p?.icon) return null;\n",
  "  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();\n",
  "}\n",
  "\n",
  "export default class Agents extends View {\n",
  "  init(_props, cx) {\n",
  "    if (props()?.sortMenu) return;\n",
  "    this.folded = new Set();\n",
  "  }\n",
  "\n",
  "  peek(addr) {\n",
  "    run(\"terminal.peek\", { terminal: addr });\n",
  "  }\n",
  "\n",
  "  // Live sub-agents of `addr`, depth first, each with the tree lines in front of it.\n",
  "  tree(all, addr, lead = []) {\n",
  "    const kids = all.filter((k) => k.parent === addr && k.state === \"live\");\n",
  "    return kids.flatMap((k, i) => {\n",
  "      const last = i === kids.length - 1;\n",
  "      return [\n",
  "        { t: k, lines: [...lead, last ? \"└\" : \"├\"] },\n",
  "        ...this.tree(all, k.address, [...lead, last ? \"\" : \"│\"]),\n",
  "      ];\n",
  "    });\n",
  "  }\n",
  "\n",
  "  subRow(t, s, shown, compact) {\n",
  "    const k = s.t;\n",
  "    const st = kidStatus(k, this.listed);\n",
  "    const pic = icon(k.program, 14, t.foreground);\n",
  "    const on = k.address === shown;\n",
  "    return h_flex()\n",
  "      .id(`sub-${k.address}`)\n",
  "      .pl(39)\n",
  "      .pr(8)\n",
  "      .rounded(8)\n",
  "      .h(26)\n",
  "      .flex_none()\n",
  "      .gap(0)\n",
  "      .items_center()\n",
  "      .text_size(12.5)\n",
  "      .when(on, (el) => el.bg(t.raised))\n",
  "      .hover((s) => s.bg(t.hover))\n",
  "      .on_click(() => (this.listed.has(k.address) ? run(\"pane.focus\", { terminal: k.address }) : this.peek(k.address)))\n",
  "      .children(s.lines.map(l => div().self_start().mt(-4).w(9).h(17).mr(4).flex_none()\n",
  "        .when(Boolean(l), el => el.border_l(1.5).border_color(t.input))\n",
  "        .when(l === \"└\" || l === \"├\", el => el.border_b(1.5).rounded_bl(6))))\n",
  "      .when(Boolean(pic), el => el.child(div().mr(8).child(pic)))\n",
  "      .child(div().flex_1().truncate().text_color(on ? t.foreground : t.muted).child(k.name || k.template || k.program?.name || k.address))\n",
  "      .child(this.status(t, { status: st }, compact));\n",
  "  }\n",
  "\n",
  "  status(t, a, compact = false) {\n",
  "    if (a.status === \"blocked\") return div().text_color(t.blocked).child(compact ? \"!\" : \"Needs you\");\n",
  "    return div().text_color(t.foreground).child(a.status);\n",
  "  }\n",
  "\n",
  "  render(cx) {\n",
  "    const t = theme();\n",
  "    const collapsed = layout().children[0].size.px < 160;\n",
  "    let list = agents();\n",
  "    this.listed = new Map(list.map((a) => [a.address, a.status]));\n",
  "    const all = terminals();\n",
  "    const shown = focused()?.agent;\n",
  "    const nested = new Set(collapsed ? [] : list.flatMap((a) => this.tree(all, a.address).map((s) => s.t.address)));\n",
  "    list = list.filter((a) => a.pinned || !nested.has(a.address));\n",
  "    const byPriority = false;\n",
  "    const withKids = (a, i) => {\n",
  "      const subs = collapsed ? [] : this.tree(all, a.address);\n",
  "      const r = row(a, i, subs);\n",
  "      if (this.folded.has(a.address)) return [r];\n",
  "      return [r, ...subs.map((s) => this.subRow(t, s, shown, byPriority))];\n",
  "    };\n",
  "\n",
  "    const row = (a, i, subs = []) => {\n",
  "      if (collapsed) {\n",
  "        return h_flex()\n",
  "          .id(`ag-${a.address}`)\n",
  "          .on_click(() => run(\"pane.focus\", { pane: a.pane }))\n",
  "          .child(div().child(String(i + 1)))\n",
  "          .child(h_flex().w(14).flex_none().items_center().justify_center().child(this.status(t, a, true)));\n",
  "      }\n",
  "      const isPinned = a.pinned;\n",
  "      return h_flex()\n",
  "        .id(`ag-${a.address}`)\n",
  "        .on_click(() => run(\"pane.focus\", { pane: a.pane }))\n",
  "        .child(div().text_color(t.foreground).child(a.tab_name))\n",
  "        .child(this.status(t, a, byPriority && !isPinned));\n",
  "    };\n",
  "    const rows = list.flatMap(withKids);\n",
  "    return v_flex()\n",
  "      .when(!collapsed, (el) => el.child(div()\n",
  "                .id(\"ag-sort\")\n",
  "                .on_click(() => openOverlay({ mod: \"agents\", kind: \"popup\", width: 200, height: 140, props: { sortMenu: true } }))\n",
  "                .child(\"Sort agents\")))\n",
  "      .child(v_flex().id(\"ag-list\").children(rows));\n",
  "  }\n",
  "}\n",
].join('');
/** @typedef {{ id: string, type: string, children: Layout[], content: { mod: string }, size?: { px?: number, weight?: number }, min?: number, window_drag?: boolean, hidden?: boolean, active?: string }} Layout a node of a Herdr layout tree; the tests edit the nodes that hold children, or a block's content, by path */
const AGENTS_BLOCK = { id: 'agents', type: 'block', size: { weight: 1 }, min: 90, content: { mod: 'agents' } };
const DERIVED_AGENTS = { ...AGENTS_BLOCK, content: { mod: 'fabraik-agents' } };
const AGENTS_PATH = 'mods/fabraik-agents';
const AGENTS_FILES = ['main.js', 'mod.json'];

// Herdr's shipped `layouts/main.json` cut to the paths from its root to the `tabs` block, the `panel-body` stack and the
// `spaces` and `agents` blocks; the layout derivation does not depend on sidebar order.
const MAIN_LAYOUT = {
  id: 'root', type: 'row', children: [{ id: 'work', type: 'column', children: [
    { id: 'tabs', type: 'block', size: { px: 42 }, window_drag: true, content: { mod: 'tabs' } },
    { id: 'work-body', type: 'row', children: [{ id: 'panel', type: 'column', hidden: true, children: [
      { id: 'panel-body', type: 'stack', active: 'files', children: [
        { id: 'files', type: 'block', content: { mod: 'files' } },
        { id: 'changes', type: 'block', content: { mod: 'changes' } },
      ] },
    ] }] },
  ] }, { id: 'sidebar', type: 'column', children: [{ id: 'sidebar-lists', type: 'column', children: [
    { id: 'spaces', type: 'block', content: { mod: 'spaces' } },
    AGENTS_BLOCK,
  ] }] }],
};
// The stock Herdr files used to derive the Fabraik layout and its three mods.
function herdrShipped(home) {
  mkdirSync(join(home, 'mods', 'tabs'), { recursive: true });
  writeFileSync(join(home, 'mods', 'tabs', 'main.js'), TABS_TEXT);
  writeFileSync(join(home, 'mods', 'tabs', 'mod.json'), TABS_MOD);
  mkdirSync(join(home, 'mods', 'spaces'));
  writeFileSync(join(home, 'mods', 'spaces', 'main.js'), SPACES_TEXT);
  writeFileSync(join(home, 'mods', 'spaces', 'mod.json'), `${JSON.stringify({ place: 'none', title: 'Spaces' })}\n`);
  mkdirSync(join(home, 'mods', 'agents'));
  writeFileSync(join(home, 'mods', 'agents', 'main.js'), AGENTS_TEXT);
  writeFileSync(join(home, 'mods', 'agents', 'mod.json'), AGENTS_MOD);
  mkdirSync(join(home, 'layouts'));
  writeFileSync(join(home, 'layouts', 'main.json'), `${JSON.stringify(MAIN_LAYOUT, null, 2)}\n`);
}
// Hash the installed bytes independently of the installer that wrote the record.
const agentsHashes = (home) => Object.fromEntries(AGENTS_FILES.map((name) => [AGENTS_PATH + '/' + name, hash(readFileSync(join(home, AGENTS_PATH, name)))]));
const derivedHashes = (home) => ({
  'mods/fabraik-tabs/main.js': hash(readFileSync(join(home, 'mods', 'fabraik-tabs', 'main.js'))),
  'mods/fabraik-tabs/mod.json': hash(readFileSync(join(home, 'mods', 'fabraik-tabs', 'mod.json'))),
  'mods/fabraik-spaces/main.js': hash(readFileSync(join(home, 'mods', 'fabraik-spaces', 'main.js'))),
  'mods/fabraik-spaces/mod.json': hash(readFileSync(join(home, 'mods', 'fabraik-spaces', 'mod.json'))),
  ...agentsHashes(home),
  'layouts/fabraik.json': hash(readFileSync(join(home, 'layouts', 'fabraik.json'))),
});

test('ANTI-REGRESSION: explicit extraction proves the running distribution release', (t) => {
  const canonical = 'merzalimited/fabraik';
  const api = 'https://api.github.com/repos/merzalimited/fabraik/releases';
  const distribution = runtimeDistribution(t);
  writeFileSync(join(distribution, MANIFEST_PATH), JSON.stringify({ canonical, entries: [] }));

  const publicDocs = docsPackage('public fixture');
  const publicPanel = { ...PANEL_FILES, 'queue.mjs': 'export const COLLECTOR_FORMAT = 2;\n' };
  const withPanel = (docs, panel) => docsRelease(TAG, docs, Object.fromEntries(
    Object.entries(panel).map(([name, data]) => [`${PANEL}/${name}`, data]),
  ));
  const decoy = withPanel(docsPackage('legacy decoy'), PANEL_FILES);
  const { payload, metadata } = withPanel(publicDocs, publicPanel);
  payload.manifest.canonical = canonical;
  const bytes = JSON.stringify(payload);
  const receipt = { tag: TAG, id: 31, assetId: 301, digest: `sha256:${hash(bytes)}` };
  const tagUrl = `${api}/tags/${TAG}`;
  const assetUrl = `${api}/assets/301`;
  const proof = {
    [tagUrl]: { body: JSON.stringify({ ...metadata, id: 31, url: `${api}/31`, assets: [
      { ...metadata.assets[0], id: 301, url: assetUrl, size: Buffer.byteLength(bytes), digest: receipt.digest },
    ] }) },
    [assetUrl]: { body: bytes },
  };
  const corrupt = { ...proof, [assetUrl]: { body: bytes.replace('Keep customer files.', 'Fake customer files.') } };
  const replies = updateReplies(decoy, docsRelease(NEXT_TAG, docsPackage(NEXT_TAG)));
  const verify = { gh: ['release', 'verify', TAG, '--repo', `github.com/${canonical}`, '--format', 'json'] };
  const verifyAsset = { gh: ['release', 'verify-asset', TAG, '<asset>', '--repo', `github.com/${canonical}`] };
  const publicCalls = [
    { fetch: { url: tagUrl, method: 'GET', credentials: 'omit', redirect: 'error',
      headers: { accept: 'application/vnd.github+json', 'x-github-api-version': '2026-03-10' } } },
    { fetch: { url: assetUrl, method: 'GET', credentials: 'omit', redirect: 'manual',
      headers: { accept: 'application/octet-stream', 'x-github-api-version': '2026-03-10' } } },
  ];
  // The decoy's own bytes stay unattested: gh attests only the public release, and only a digest-true asset reaches verify-asset.
  const attestation = { canonical, attested: { [TAG]: hash(bytes) } };

  const target = docsProduct(t);
  const untouched = docsProduct(t);
  const before = docsTree(target);
  const untouchedBefore = docsTree(untouched);
  const candidate = 'fabraik-docs-0.1.0-fixture.1';
  const docs = updateWire(t, distribution, replies, { cwd: target, publicReplies: proof, ...attestation })('docs', TAG, '--target', target);
  const docsRefused = updateWire(t, distribution, replies, { cwd: untouched, publicReplies: corrupt, ...attestation })('docs', TAG, '--target', untouched);
  const machine = herdrMachine(t);
  const refusedMachine = herdrMachine(t);
  herdrShipped(machine.home);
  herdrShipped(refusedMachine.home);
  const shipped = herdrTree(refusedMachine.home);
  const installPanel = (m, publicReplies) => updateWire(t, distribution, replies, {
    cwd: m.outside, publicReplies, env: { HERDR_APP_HOME: m.home, PATH: m.outside, Path: m.outside }, ...attestation,
  })('herdr', TAG, '--repository', m.a);
  const panel = installPanel(machine, proof);
  const panelRefused = installPanel(refusedMachine, corrupt);

  const readIfPresent = (path) => lstatSync(path, { throwIfNoEntry: false }) ? readFileSync(path, 'utf8') : null;
  const machineRecord = readIfPresent(machine.record);
  const runs = [docs, panel, docsRefused, panelRefused];
  // Compare installed output first so a valid legacy install is the counterexample even before examining the wire.
  assert.deepEqual({
    statuses: runs.map(({ status }) => status),
    document: readIfPresent(join(target, candidate, 'build.mjs')),
    release: machineRecord === null ? null : JSON.parse(machineRecord).release,
  }, { statuses: [0, 0, 1, 1], document: publicDocs['build.mjs'], release: receipt },
  runs.map(({ stdout, stderr }) => stdout + stderr).join('\n'));

  for (const { calls } of [docs, panel]) assert.deepEqual(calls, [verify, ...publicCalls, verifyAsset]);
  for (const { calls } of [docsRefused, panelRefused]) assert.deepEqual(calls, [verify, ...publicCalls]);
  assertDocsPackage(target, candidate, publicDocs, before);
  assert.deepEqual(readdirSync(machine.panel).sort(), Object.keys(publicPanel).sort());
  for (const [name, data] of Object.entries(publicPanel)) assert.equal(readFileSync(join(machine.panel, name), 'utf8'), data, name);
  const record = { format: 2, release: receipt, files: Object.fromEntries(Object.entries(publicPanel).map(([name, data]) => [name, hash(data)])),
    repositories: [machine.a], derived: derivedHashes(machine.home) };
  assert.equal(machineRecord, `${JSON.stringify(record, null, 2)}\n`);
  for (const refusal of [docsRefused, panelRefused]) assert.match(refusal.stdout + refusal.stderr, /digest/i);
  assert.deepEqual(docsTree(untouched), untouchedBefore);
  assert.deepEqual(herdrTree(refusedMachine.home), shipped);
});

test('the queue panel installs from one verified release and records it', async (t) => {
  const { runHerdr } = await import('./fabraik-herdr.mjs');
  const first = panelRelease(TAG); const replies = updateReplies(first, panelRelease(NEXT_TAG));
  const machine = herdrMachine(t); herdrShipped(machine.home);
  const fake = installFakeGh('fabraik-herdr-wire-', `const replies = JSON.parse(process.env.REPLIES); const args = process.argv.slice(2); const endpoint = args[1];
${wireAttestation}
if (args[0] === 'release') attestRelease(args); else if (!Object.hasOwn(replies, endpoint)) { process.stderr.write('unexpected call'); process.exitCode = 2; } else process.stdout.write(replies[endpoint]);`);
  t.after(() => fake.cleanup());
  // A search path holding no herdr-app, so the CLI's install cannot reach a real Herdr window and logs the switch for the
  // owner instead.
  const env = fake.env({ REPLIES: JSON.stringify(replies), FAKE_ATTESTED: JSON.stringify(attestedDigests(replies)), HERDR_APP_HOME: machine.home, PATH: machine.outside }, ['Path']);
  const distribution = legacyReleaseDistribution(t);
  const run = (...args) => spawnSync(process.execPath, [join(distribution, 'scripts/fabraik.mjs'), ...args], { encoding: 'utf8', env, cwd: machine.outside });
  const outside = snapshot(machine.outside); const shipped = herdrTree(machine.home);
  for (const args of [['herdr', TAG, '--repository', machine.a, '--target', machine.home], ['check', '--repository', machine.a]]) {
    const refused = run(...args);
    assert.equal(refused.status, 2, refused.stdout + refused.stderr);
    assert.match(refused.stderr, /^usage:/); assert.equal(refused.stdout, '');
    assert.deepEqual(herdrTree(machine.home), shipped);
  }
  const installed = run('herdr', TAG, '--repository', machine.a, '--repository', machine.b);
  assert.equal(installed.status, 0, installed.stdout + installed.stderr);
  const [installedLine, switchLine, ...rest] = installed.stdout.split('\n');
  assert.equal(installedLine, `herdr: installed the queue panel from release ${TAG} at ${machine.panel}; repositories ${JSON.stringify(machine.a)}, ${JSON.stringify(machine.b)}`);
  assert.match(switchLine, /^herdr: the Herdr window was not switched to the fabraik layout \(".+"\); with Herdr open, run herdr-app do layout\.switch --name fabraik$/);
  assert.deepEqual(rest, ['']);
  assert.deepEqual(readdirSync(machine.panel).sort(), Object.keys(PANEL_FILES));
  for (const [name, data] of Object.entries(PANEL_FILES)) assert.equal(readFileSync(join(machine.panel, name), 'utf8'), data, name);
  const record = { format: 2, release: { tag: TAG, id: 10, assetId: 100, digest: first.metadata.assets[0].digest }, files: Object.fromEntries(Object.entries(PANEL_FILES).map(([name, data]) => [name, hash(data)])), repositories: [machine.a, machine.b], derived: derivedHashes(machine.home) };
  assert.equal(readFileSync(machine.record, 'utf8'), `${JSON.stringify(record, null, 2)}\n`);
  assert.deepEqual(readdirSync(machine.home).sort(), ['fabraik-queue', 'layouts', 'mods']);
  assert.deepEqual(readdirSync(join(machine.home, 'mods')).sort(), ['agents', 'fabraik-agents', 'fabraik-queue', 'fabraik-spaces', 'fabraik-tabs', 'spaces', 'tabs']);
  assert.deepEqual(readdirSync(join(machine.home, 'layouts')).sort(), ['fabraik.json', 'main.json']);
  assert.deepEqual(readdirSync(machine.state), ['machine.json']);
  assert.deepEqual(snapshot(machine.outside), outside);

  const calls = [];
  const unreached = (args) => { calls.push(args); assert.fail('herdr reached gh before its arguments and home were valid'); };
  const inProcess = async (home, repositories) => {
    const lines = [];
    return { status: await runHerdr({ run: herdrAppFake().run, tag: TAG, repositories, env: { HERDR_APP_HOME: home }, exec: unreached, log: (line) => lines.push(line) }), lines };
  };
  const fresh = herdrMachine(t); const freshOutside = snapshot(fresh.outside);
  const notFolder = join(fresh.outside, 'keep.txt');
  assert.deepEqual(await inProcess(fresh.home, [notFolder]), { status: 2, lines: [`usage: herdr --repository ${JSON.stringify(notFolder)} is not an existing folder`] });
  assert.deepEqual(await inProcess(fresh.home, []), { status: 2, lines: ['usage: herdr needs at least one --repository on a first install'] });
  const absent = join(fresh.root, 'absent-home');
  assert.deepEqual(await inProcess(absent, [fresh.a]), { status: 1, lines: [refusedLine(`the Herdr home ${absent} does not exist`, 'install Herdr or set HERDR_APP_HOME, then retry')] });
  assert.equal(lstatSync(absent, { throwIfNoEntry: false }), undefined);
  assert.deepEqual(calls, []);
  assert.deepEqual(herdrTree(fresh.home), { entries: [], files: {} });
  assert.deepEqual(snapshot(fresh.outside), freshOutside);

  const withoutPanel = updateReplies(versionFixture(TAG, { 'AGENTS.md': REGION, '.githooks/fixture': HOOK }), panelRelease(NEXT_TAG));
  for (const { arrange, line, answers = replies } of [
    { arrange: (m) => { mkdirSync(m.panel, { recursive: true }); writeFileSync(join(m.panel, 'keep.txt'), 'A panel no record owns.\n'); },
      line: (m) => refusedLine(`${m.panel} does not match the panel ${m.record} records`, 'move it aside, then retry') },
    { arrange: (m) => { mkdirSync(m.state); writeFileSync(m.record, '{"format":1}\n'); },
      line: (m) => refusedLine(`${m.record} records a panel that is not at ${m.panel}`, 'move the record aside, then retry') },
    { arrange: (m) => { mkdirSync(m.state); symlinkSync(m.outside, join(m.state, 'panel-new'), 'junction'); },
      line: (m) => refusedLine(`${join(m.state, 'panel-new')} exists: an earlier install stopped part way`, 'remove it, then retry') },
    { arrange: () => {}, answers: withoutPanel,
      line: () => refusedLine(`release ${TAG} carries no queue panel files`, 'choose a release that carries the panel, then retry') },
  ]) {
    const m = herdrMachine(t); arrange(m);
    const home = herdrTree(m.home); const kept = snapshot(m.outside); const lines = [];
    assert.equal(await runHerdr({ run: herdrAppFake().run, tag: TAG, repositories: [m.a], env: { HERDR_APP_HOME: m.home }, exec: fixtureExec(answers), log: (entry) => lines.push(entry) }), 1, lines.join('\n'));
    assert.deepEqual(lines, [line(m)]);
    assert.deepEqual(herdrTree(m.home), home);
    assert.deepEqual(snapshot(m.outside), kept);
  }
});

test('the queue panel records a repository given twice, spelled with a trailing slash, once', async (t) => {
  const { runHerdr } = await import('./fabraik-herdr.mjs');
  const first = panelRelease(TAG);
  const machine = herdrMachine(t); herdrShipped(machine.home); const lines = [];
  const status = await runHerdr({ run: herdrAppFake().run, tag: TAG, repositories: [machine.a, `${machine.a}/`], env: { HERDR_APP_HOME: machine.home }, exec: fixtureExec(updateReplies(first, panelRelease(NEXT_TAG))), log: (line) => lines.push(line) });
  assert.equal(status, 0, lines.join('\n'));
  assert.deepEqual(JSON.parse(readFileSync(machine.record, 'utf8')).repositories, [machine.a]);
  assert.deepEqual(lines, [`herdr: installed the queue panel from release ${TAG} at ${machine.panel}; repositories ${JSON.stringify(machine.a)}`]);
});

test('a release that fails verification installs nothing', async (t) => {
  const { runHerdr } = await import('./fabraik-herdr.mjs');
  const tampered = panelRelease(TAG);
  tampered.bytes = tampered.bytes.replace('Keep customer files.', 'Fake customer files.');
  const machine = herdrMachine(t); const outside = snapshot(machine.outside); const lines = [];
  assert.equal(await runHerdr({ run: herdrAppFake().run, tag: TAG, repositories: [machine.a], env: { HERDR_APP_HOME: machine.home }, exec: fixtureExec(updateReplies(tampered, panelRelease(NEXT_TAG))), log: (line) => lines.push(line) }), 1, lines.join('\n'));
  assert.deepEqual(lines, ['herdr: refused ("release asset size or SHA-256 digest differs from canonical metadata"); nothing was written; restore GitHub read access or choose another release, then retry']);
  assert.deepEqual(herdrTree(machine.home), { entries: [], files: {} });
  assert.deepEqual(snapshot(machine.outside), outside);
});

test('the queue panel install refuses linked folders before writing', async (t) => {
  const { runHerdr } = await import('./fabraik-herdr.mjs');
  const replies = updateReplies(panelRelease(TAG), panelRelease(NEXT_TAG));
  for (const linked of [(m) => m.state, (m) => join(m.home, 'mods')]) {
    const m = herdrMachine(t); const path = linked(m);
    symlinkSync(m.outside, path, 'junction');
    const home = herdrTree(m.home); const kept = snapshot(m.outside); const lines = [];
    assert.equal(await runHerdr({ run: herdrAppFake().run, tag: TAG, repositories: [m.a], env: { HERDR_APP_HOME: m.home }, exec: fixtureExec(replies), log: (entry) => lines.push(entry) }), 1, lines.join('\n'));
    assert.deepEqual(lines, [refusedLine(`${path} is a symlink where a real folder belongs`, 'move it aside, then retry')]);
    assert.deepEqual(herdrTree(m.home), home);
    assert.deepEqual(snapshot(m.outside), kept);
  }
});

test('a second install replaces only an owned panel, whole', async (t) => {
  const { runHerdr } = await import('./fabraik-herdr.mjs');
  const withExtra = { ...PANEL_FILES, 'extra.js': 'export const extra = true;\n' };
  const first = panelRelease(TAG, withExtra); const second = panelRelease(NEXT_TAG);
  const tampered = panelRelease(TAG, withExtra);
  tampered.bytes = tampered.bytes.replace('Keep customer files.', 'Fake customer files.');
  const install = async (m, release, repositories = []) => {
    const lines = [];
    return { status: await runHerdr({ run: herdrAppFake().run, tag: release.payload.tag, repositories, env: { HERDR_APP_HOME: m.home }, exec: fixtureExec(updateReplies(release, second)), log: (line) => lines.push(line) }), lines };
  };
  const notOwned = (m) => refusedLine(`${m.panel} does not match the panel ${m.record} records`, 'move it aside, then retry');
  const machine = herdrMachine(t); herdrShipped(machine.home);
  assert.equal((await install(machine, first, [machine.a, machine.b])).status, 0);
  assert.deepEqual(await install(machine, second), { status: 0, lines: [`herdr: installed the queue panel from release ${NEXT_TAG} at ${machine.panel}; repositories ${JSON.stringify(machine.a)}, ${JSON.stringify(machine.b)}`] });
  assert.deepEqual(readdirSync(machine.panel).sort(), Object.keys(PANEL_FILES));
  for (const [name, data] of Object.entries(PANEL_FILES)) assert.equal(readFileSync(join(machine.panel, name), 'utf8'), data, name);
  const record = { format: 2, release: { tag: NEXT_TAG, id: 20, assetId: 200, digest: second.metadata.assets[0].digest }, files: Object.fromEntries(Object.entries(PANEL_FILES).map(([name, data]) => [name, hash(data)])), repositories: [machine.a, machine.b], derived: derivedHashes(machine.home) };
  assert.equal(readFileSync(machine.record, 'utf8'), `${JSON.stringify(record, null, 2)}\n`);
  assert.deepEqual(readdirSync(machine.home).sort(), ['fabraik-queue', 'layouts', 'mods']);
  assert.deepEqual(readdirSync(join(machine.home, 'mods')).sort(), ['agents', 'fabraik-agents', 'fabraik-queue', 'fabraik-spaces', 'fabraik-tabs', 'spaces', 'tabs']);
  assert.deepEqual(readdirSync(join(machine.home, 'layouts')).sort(), ['fabraik.json', 'main.json']);
  assert.deepEqual(readdirSync(machine.state), ['machine.json']);

  let held = herdrTree(machine.home);
  assert.deepEqual(await install(machine, tampered), { status: 1, lines: [refusedLine('release asset size or SHA-256 digest differs from canonical metadata', 'restore GitHub read access or choose another release, then retry')] });
  assert.deepEqual(herdrTree(machine.home), held);

  writeFileSync(join(machine.panel, 'main.js'), '\n', { flag: 'a' });
  held = herdrTree(machine.home);
  assert.deepEqual(await install(machine, first), { status: 1, lines: [notOwned(machine)] });
  assert.equal(readFileSync(join(machine.panel, 'main.js'), 'utf8'), `${PANEL_FILES['main.js']}\n`);
  assert.deepEqual(herdrTree(machine.home), held);

  const other = herdrMachine(t); herdrShipped(other.home);
  assert.equal((await install(other, first, [other.a])).status, 0);
  writeFileSync(other.record, '{');
  held = herdrTree(other.home);
  assert.deepEqual(await install(other, first), { status: 1, lines: [notOwned(other)] });
  assert.deepEqual(herdrTree(other.home), held);
});

test('a second install replaces an owned panel beside the files Herdr writes', async (t) => {
  const { runHerdr } = await import('./fabraik-herdr.mjs');
  const nextFiles = { ...PANEL_FILES, 'main.js': 'export default class FabraikQueueNext {}\n' };
  const first = panelRelease(TAG); const second = panelRelease(NEXT_TAG, nextFiles);
  const install = async (m, release, repositories = []) => {
    const lines = [];
    return { status: await runHerdr({ run: herdrAppFake().run, tag: release.payload.tag, repositories, env: { HERDR_APP_HOME: m.home }, exec: fixtureExec(updateReplies(first, second)), log: (line) => lines.push(line) }), lines };
  };
  const shown = async (m) => {
    herdrShipped(m.home);
    assert.equal((await install(m, first, [m.a])).status, 0);
    for (const name of ['gpui-kit.d.ts', 'jsconfig.json']) writeFileSync(join(m.panel, name), `Written by Herdr: ${name}\n`);
  };

  const machine = herdrMachine(t);
  await shown(machine);
  assert.deepEqual(await install(machine, second), { status: 0, lines: [`herdr: installed the queue panel from release ${NEXT_TAG} at ${machine.panel}; repositories ${JSON.stringify(machine.a)}`] });
  assert.deepEqual(readdirSync(machine.panel).sort(), Object.keys(nextFiles));
  for (const [name, data] of Object.entries(nextFiles)) assert.equal(readFileSync(join(machine.panel, name), 'utf8'), data, name);
  const record = { format: 2, release: { tag: NEXT_TAG, id: 20, assetId: 200, digest: second.metadata.assets[0].digest }, files: Object.fromEntries(Object.entries(nextFiles).map(([name, data]) => [name, hash(data)])), repositories: [machine.a], derived: derivedHashes(machine.home) };
  assert.equal(readFileSync(machine.record, 'utf8'), `${JSON.stringify(record, null, 2)}\n`);
  assert.deepEqual(readdirSync(machine.state), ['machine.json']);

  for (const arrange of [
    (m) => writeFileSync(join(m.panel, 'notes.txt'), 'An entry Herdr does not write.\n'),
    (m) => { rmSync(join(m.panel, 'jsconfig.json')); symlinkSync(join(m.outside, 'keep.txt'), join(m.panel, 'jsconfig.json')); },
    (m) => { rmSync(join(m.panel, 'gpui-kit.d.ts')); mkdirSync(join(m.panel, 'gpui-kit.d.ts')); },
  ]) {
    const m = herdrMachine(t);
    await shown(m); arrange(m);
    const held = herdrTree(m.home); const kept = snapshot(m.outside);
    assert.deepEqual(await install(m, second), { status: 1, lines: [refusedLine(`${m.panel} does not match the panel ${m.record} records`, 'move it aside, then retry')] });
    assert.deepEqual(herdrTree(m.home), held);
    assert.deepEqual(snapshot(m.outside), kept);
  }
});

// deriveTabs, deriveSpaces and deriveLayout are checked against Herdr's text and layout as quoted above, with each
// expected result written out by hand from the planned mod and layout edits.
const TABS_DERIVED = [
  'function tabs() {\n',
  '    const panel = find(root, "panel"), body = find(root, "panel-body");\n',
  '    const enabled = [...(shared("workspace.panels") ?? ["files", "changes"]), "fabraik-queue"];\n',
  '    this.syncPanel(space, panel, body, enabled);\n',
  TABS_RECEIVER,
  '      .child(button("tab-new", "+", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 })))\n',
  '      .when(enabled.includes("files"), el => el.child(panelButton("files", "Files", "mods/files/file.svg")))\n',
  '      .child(panelButton("fabraik-queue", "Inbox", "mods/fabraik-queue/inbox.svg"))\n',
  '      .when(enabled.includes("changes"), el => el.child(panelButton("changes", "Changes", "mods/changes/changes.svg")))\n',
  FIXTURE_TAIL,
].join('');
const FABRAIK_LAYOUT = {
  id: 'root', type: 'row', children: [{ id: 'work', type: 'column', children: [
    { id: 'tabs', type: 'block', size: { px: 42 }, window_drag: true, content: { mod: 'fabraik-tabs' } },
    { id: 'work-body', type: 'row', children: [{ id: 'panel', type: 'column', hidden: true, children: [
      { id: 'panel-body', type: 'stack', active: 'files', children: [
        { id: 'files', type: 'block', content: { mod: 'files' } },
        { id: 'changes', type: 'block', content: { mod: 'changes' } },
        { id: 'fabraik-queue', type: 'block', content: { mod: 'fabraik-queue' } },
      ] },
    ] }] },
  ] }, { id: 'sidebar', type: 'column', children: [{ id: 'sidebar-lists', type: 'column', children: [
    { id: 'spaces', type: 'block', content: { mod: 'fabraik-spaces' } },
    DERIVED_AGENTS,
  ] }] }],
};
// The run seam the install calls `herdr-app` through, faked so no test reaches a real Herdr window; it records each call
// and answers as a switch Herdr accepted.
function herdrAppFake() {
  const calls = [];
  return { calls, run: (command, args) => { calls.push({ command, args }); return { status: 0, stdout: '', stderr: '' }; } };
}

test('the Inbox tab bar is Herdr\'s shipped tab bar with the queue panel enabled and its button after Files', async () => {
  const { deriveTabs } = await import('./fabraik-herdr.mjs');
  assert.equal(deriveTabs(TABS_TEXT), TABS_DERIVED);
});

test('the Inbox tab bar refuses a Herdr tab bar whose anchor is missing or repeated', async () => {
  const { deriveTabs } = await import('./fabraik-herdr.mjs');
  for (const [anchor, named, lead] of [[TABS_ENABLED, 'shared("workspace.panels")', ''], [TABS_FILES, 'enabled.includes("files")', TABS_RECEIVER]]) {
    for (const [text, count] of [[TABS_TEXT.replace(anchor, ''), 0], [`${TABS_TEXT}function again() {\n${lead}${anchor}${FIXTURE_TAIL}`, 2]]) {
      assert.throws(() => deriveTabs(text), ({ message }) => {
        assert.match(message, new RegExp(`^Herdr's tab bar changed: .+ found ${count} times$`));
        assert.ok(message.includes(named), message);
        return true;
      }, `${named} found ${count} times`);
    }
  }
  const lastButton = TABS_TEXT.replace(/ {6}\.when\(enabled\.includes\("changes"\).*\n/, '').replace(TABS_FILES, `${TABS_FILES.trimEnd()};\n`);
  assert.throws(() => deriveTabs(lastButton), ({ message }) => /^Herdr's tab bar changed: /.test(message), 'a Files line that is not the whole anchor, ending in a semicolon');
});

test('the Inbox layout is Herdr\'s main layout with the derived tab bar and the queue panel in the panel stack, and refuses a layout without either node', async () => {
  const { deriveLayout } = await import('./fabraik-herdr.mjs');
  const derived = deriveLayout(JSON.stringify(MAIN_LAYOUT, null, 2));
  assert.deepEqual(typeof derived === 'string' ? JSON.parse(derived) : derived, FABRAIK_LAYOUT);
  const withoutTabs = /** @type {Layout} */ (structuredClone(MAIN_LAYOUT)); withoutTabs.children[0].children.shift();
  const withoutStack = /** @type {Layout} */ (structuredClone(MAIN_LAYOUT)); withoutStack.children[0].children[1].children[0].children = [];
  for (const [layout, node] of /** @type {[Layout, string][]} */ ([[withoutTabs, 'tabs'], [withoutStack, 'panel-body']])) {
    assert.throws(() => deriveLayout(JSON.stringify(layout)), ({ message }) => message.includes(node), node);
  }
});

test('the derived spaces list draws a named logo in the letter tile\'s place and keeps the letter tile otherwise', async () => {
  const { deriveSpaces } = await import('./fabraik-herdr.mjs');
  const derived = (logos) => [
    'import { View, div, svg, image } from "gpui-kit";\n',
    '// The project logos the Fabraik install copied beside this file, keyed as each place\'s git info keys its repo.\n',
    `const LOGOS = ${logos};\n`,
    'import { v_flex, h_flex, ScrollHandle } from "gpui-base";\n',
    SPACES_RECEIVER,
    '          .when(Boolean(tree), el => el.pl(22).child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none().text_color(t.dim)))\n',
    '          .when(!tree, el => el.child(LOGOS[g?.repo] ? image(LOGOS[g.repo]).size(18).flex_none().rounded(5) : h_flex().size(18).flex_none().rounded(5).bg(fill).items_center().justify_center().text_size(10.5).font_bold().text_color("#ffffff").child([...w.name][0]?.toUpperCase() ?? "?")))\n',
    '          .child(div().flex_initial().min_w(SIDE_MIN).truncate().text_color(t.foreground).child(w.name))\n',
    FIXTURE_TAIL,
  ].join('');
  assert.equal(
    deriveSpaces(SPACES_TEXT, { '[null,"/r/.git"]': 'mods/fabraik-spaces/logo-0123456789abcdef.svg' }),
    derived('{"[null,\\"/r/.git\\"]":"mods/fabraik-spaces/logo-0123456789abcdef.svg"}'),
  );
  assert.equal(deriveSpaces(SPACES_TEXT, {}), derived('{}'));
});

test('the derived spaces list refuses a Herdr spaces list whose anchor is missing or repeated', async () => {
  const { deriveSpaces } = await import('./fabraik-herdr.mjs');
  for (const [anchor, named, again] of [[SPACES_IMPORT, 'from "gpui-kit"', SPACES_IMPORT], [SPACES_TILE, '.when(!tree, ', `function again() {\n  return h_flex()\n${SPACES_TILE}${FIXTURE_TAIL}`]]) {
    for (const [text, count] of [[SPACES_TEXT.replace(anchor, ''), 0], [`${SPACES_TEXT}${again}`, 2]]) {
      assert.throws(() => deriveSpaces(text, {}), ({ message }) => {
        assert.match(message, new RegExp(`^Herdr's spaces list changed: .+ found ${count} times$`));
        assert.ok(message.includes(named), message);
        return true;
      }, `${named} found ${count} times`);
    }
  }
  const commented = SPACES_TEXT.replace(SPACES_TILE, `// ${SPACES_TILE}`);
  assert.notEqual(commented, SPACES_TEXT);
  assert.throws(() => deriveSpaces(commented, {}), ({ message }) => message.startsWith("Herdr's spaces list changed: ") && message.endsWith('found only outside live code'), 'the tile anchor found only in a comment');
});

// Herdr's current spaces list draws the letter tile through its own spaceAvatar function, quoted from Herdr's own file.
const AVATAR_CHILD = 'h_flex().size(18).flex_none().rounded(5).bg(fill).items_center().justify_center().text_size(10.5).font_bold().text_color("#ffffff").child(spaceAvatar(w.name))';
const AVATAR_TILE = `          .when(!tree, el => el.child(${AVATAR_CHILD}))\n`;
const AVATAR_FUNCTION = 'function spaceAvatar(name) { return [...name][0]?.toUpperCase() ?? "?"; }\n';

test('the derived spaces list keeps Herdr\'s spaceAvatar child in the letter tile\'s place where Herdr draws the tile with spaceAvatar', async () => {
  const { deriveSpaces } = await import('./fabraik-herdr.mjs');
  const shipped = SPACES_TEXT.replace(SPACES_TILE, AVATAR_TILE) + AVATAR_FUNCTION;
  assert.notEqual(shipped, SPACES_TEXT);
  assert.equal(deriveSpaces(shipped, {}), [
    'import { View, div, svg, image } from "gpui-kit";\n',
    '// The project logos the Fabraik install copied beside this file, keyed as each place\'s git info keys its repo.\n',
    'const LOGOS = {};\n',
    'import { v_flex, h_flex, ScrollHandle } from "gpui-base";\n',
    SPACES_RECEIVER,
    '          .when(Boolean(tree), el => el.pl(22).child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none().text_color(t.dim)))\n',
    '          .when(!tree, el => el.child(LOGOS[g?.repo] ? image(LOGOS[g.repo]).size(18).flex_none().rounded(5) : h_flex().size(18).flex_none().rounded(5).bg(fill).items_center().justify_center().text_size(10.5).font_bold().text_color("#ffffff").child(spaceAvatar(w.name))))\n',
    '          .child(div().flex_initial().min_w(SIDE_MIN).truncate().text_color(t.foreground).child(w.name))\n',
    FIXTURE_TAIL,
    AVATAR_FUNCTION,
  ].join(''));
});

test('the derived spaces list refuses a Herdr spaces list holding both the letter tile and the spaceAvatar tile', async () => {
  const { deriveSpaces } = await import('./fabraik-herdr.mjs');
  const both = SPACES_TEXT.replace(SPACES_TILE, SPACES_TILE + AVATAR_TILE) + AVATAR_FUNCTION;
  assert.notEqual(both, SPACES_TEXT);
  assert.throws(() => deriveSpaces(both, {}), ({ message }) => message.startsWith("Herdr's spaces list changed: "));
});

// A second expression that holds the spaceAvatar tile's text up to the tile's own closing, with `.pl(1)` after the `el.child(...)` call.
const NEAR_TILE = `          .when(!tree, el => el.child(${AVATAR_CHILD}).pl(1))\n`;

test('the derived spaces list keeps the one complete inline letter tile where another expression only starts like the spaceAvatar tile', async () => {
  const { deriveSpaces } = await import('./fabraik-herdr.mjs');
  const near = SPACES_TEXT.replace(SPACES_TILE, SPACES_TILE + NEAR_TILE) + AVATAR_FUNCTION;
  assert.notEqual(near, SPACES_TEXT);
  const derived = deriveSpaces(near, {});
  assert.ok(derived.includes(NEAR_TILE), 'the near match was left as Herdr ships it');
  assert.equal(derived.replace(NEAR_TILE, ''), deriveSpaces(SPACES_TEXT + AVATAR_FUNCTION, {}));
});

test('the derived spaces list refuses a Herdr spaces list whose spaceAvatar tile appears only in a comment', async () => {
  const { deriveSpaces } = await import('./fabraik-herdr.mjs');
  const commented = SPACES_TEXT.replace(SPACES_TILE, `// ${AVATAR_TILE.trimStart()}`) + AVATAR_FUNCTION;
  assert.notEqual(commented, SPACES_TEXT);
  assert.throws(() => deriveSpaces(commented, {}), ({ message }) => message.startsWith("Herdr's spaces list changed: "));
});

test('the derived spaces list keeps the live inline letter tile where a comment holds the spaceAvatar expression', async () => {
  const { deriveSpaces } = await import('./fabraik-herdr.mjs');
  const comment = `// ${AVATAR_TILE.trimStart()}`;
  const withComment = SPACES_TEXT.replace(SPACES_TILE, `${SPACES_TILE}${comment}`) + AVATAR_FUNCTION;
  assert.notEqual(withComment, SPACES_TEXT + AVATAR_FUNCTION);
  const derived = deriveSpaces(withComment, {});
  assert.ok(derived.includes(comment), 'the comment was left as Herdr ships it');
  assert.equal(derived.replace(comment, ''), deriveSpaces(SPACES_TEXT + AVATAR_FUNCTION, {}));
});

test('the derived spaces list keeps the live inline letter tile where a comment holds a copy of the same tile', async () => {
  const { deriveSpaces } = await import('./fabraik-herdr.mjs');
  const comment = `// ${SPACES_TILE.trimStart()}`;
  const withComment = SPACES_TEXT.replace(SPACES_TILE, `${SPACES_TILE}${comment}`) + AVATAR_FUNCTION;
  assert.notEqual(withComment, SPACES_TEXT + AVATAR_FUNCTION);
  const derived = deriveSpaces(withComment, {});
  assert.ok(derived.includes(comment), 'the comment was left as Herdr ships it');
  assert.equal(derived.replace(comment, ''), deriveSpaces(SPACES_TEXT + AVATAR_FUNCTION, {}));
});

test('the derived spaces list replaces the live inline letter tile where a comment holding a copy of it comes first', async () => {
  const { deriveSpaces } = await import('./fabraik-herdr.mjs');
  const comment = `// ${SPACES_TILE.trimStart()}`;
  const withComment = SPACES_TEXT.replace(SPACES_TILE, `${comment}${SPACES_TILE}`) + AVATAR_FUNCTION;
  assert.notEqual(withComment, SPACES_TEXT + AVATAR_FUNCTION);
  const derived = deriveSpaces(withComment, {});
  assert.ok(derived.includes(comment), 'the comment was left as Herdr ships it');
  assert.equal(derived.replace(comment, ''), deriveSpaces(SPACES_TEXT + AVATAR_FUNCTION, {}));
});

test('the Fabraik layout shows the derived spaces list and refuses a layout without a spaces block', async () => {
  const { deriveLayout } = await import('./fabraik-herdr.mjs');
  const derived = JSON.parse(deriveLayout(JSON.stringify(MAIN_LAYOUT, null, 2)));
  assert.deepEqual(derived.children[1].children[0].children[0], { id: 'spaces', type: 'block', content: { mod: 'fabraik-spaces' } });
  const withoutSpaces = /** @type {Layout} */ (structuredClone(MAIN_LAYOUT)); withoutSpaces.children[1].children[0].children = [];
  const otherMod = /** @type {Layout} */ (structuredClone(MAIN_LAYOUT)); otherMod.children[1].children[0].children[0].content.mod = 'agents';
  for (const layout of [withoutSpaces, otherMod]) {
    assert.throws(() => deriveLayout(JSON.stringify(layout)), { message: "Herdr's main layout changed: no spaces block shows the spaces mod" });
  }
});

test('the queue panel install refuses a derived Herdr layout no record owns and writes nothing', async (t) => {
  const { runHerdr } = await import('./fabraik-herdr.mjs');
  const m = herdrMachine(t); herdrShipped(m.home);
  const layout = join(m.home, 'layouts', 'fabraik.json');
  writeFileSync(layout, '{"id":"root","type":"row"}\n');
  const home = herdrTree(m.home); const kept = snapshot(m.outside); const lines = []; const herdrApp = herdrAppFake();
  const status = await runHerdr({ tag: TAG, repositories: [m.a], env: { HERDR_APP_HOME: m.home }, exec: fixtureExec(updateReplies(panelRelease(TAG), panelRelease(NEXT_TAG))), run: herdrApp.run, log: (line) => lines.push(line) });
  assert.equal(status, 1, lines.join('\n'));
  assert.equal(lines.length, 1, lines.join('\n'));
  assert.ok(lines[0].startsWith('herdr: refused (') && lines[0].includes('; nothing was written; ') && lines[0].includes(JSON.stringify(layout).slice(1, -1)), lines[0]);
  assert.deepEqual(herdrTree(m.home), home);
  assert.deepEqual(snapshot(m.outside), kept);
  assert.deepEqual(herdrApp.calls, [], 'a refused install switched the layout');
});

test('the queue panel install refuses a mods/fabraik-tabs folder no record owns and leaves it as it was', async (t) => {
  const { runHerdr } = await import('./fabraik-herdr.mjs');
  const m = herdrMachine(t); herdrShipped(m.home);
  const tabs = join(m.home, 'mods', 'fabraik-tabs');
  mkdirSync(tabs); writeFileSync(join(tabs, 'main.js'), '// The owner\'s own tab bar.\n');
  const home = herdrTree(m.home); const kept = snapshot(m.outside); const lines = []; const herdrApp = herdrAppFake();
  const status = await runHerdr({ tag: TAG, repositories: [m.a], env: { HERDR_APP_HOME: m.home }, exec: fixtureExec(updateReplies(panelRelease(TAG), panelRelease(NEXT_TAG))), run: herdrApp.run, log: (line) => lines.push(line) });
  assert.equal(status, 1, lines.join('\n'));
  assert.equal(lines.length, 1, lines.join('\n'));
  assert.ok(lines[0].startsWith('herdr: refused (') && lines[0].includes('; nothing was written; ') && lines[0].includes(JSON.stringify(tabs).slice(1, -1)), lines[0]);
  assert.deepEqual(herdrTree(m.home), home);
  assert.equal(readFileSync(join(tabs, 'main.js'), 'utf8'), '// The owner\'s own tab bar.\n');
  assert.equal(lstatSync(join(m.panel, 'tabs-old'), { throwIfNoEntry: false }), undefined, 'the owner\'s folder was moved aside');
  assert.deepEqual(snapshot(m.outside), kept);
  assert.deepEqual(herdrApp.calls, [], 'a refused install switched the layout');
});

test('the queue panel install refuses an owned format 2 install whose derived tab bar was edited and writes nothing', async (t) => {
  const { runHerdr } = await import('./fabraik-herdr.mjs');
  const m = herdrMachine(t); herdrShipped(m.home);
  const install = async (tag) => {
    const lines = []; const herdrApp = herdrAppFake();
    const status = await runHerdr({ tag, repositories: [m.a], env: { HERDR_APP_HOME: m.home }, exec: fixtureExec(updateReplies(panelRelease(TAG), panelRelease(NEXT_TAG))), run: herdrApp.run, log: (line) => lines.push(line) });
    return { status, lines, herdrApp };
  };
  const first = await install(TAG);
  assert.equal(first.status, 0, first.lines.join('\n'));
  const edited = join(m.home, 'mods', 'fabraik-tabs', 'main.js');
  writeFileSync(edited, `${readFileSync(edited, 'utf8')}// The owner's edit.\n`);
  const home = herdrTree(m.home); const kept = snapshot(m.outside);
  const second = await install(NEXT_TAG);
  assert.equal(second.status, 1, second.lines.join('\n'));
  assert.equal(second.lines.length, 1, second.lines.join('\n'));
  assert.ok(second.lines[0].startsWith('herdr: refused (') && second.lines[0].includes('; nothing was written; ') && second.lines[0].includes(JSON.stringify(join(m.home, 'mods', 'fabraik-tabs')).slice(1, -1)), second.lines[0]);
  assert.deepEqual(herdrTree(m.home), home);
  assert.ok(readFileSync(edited, 'utf8').endsWith("// The owner's edit.\n"), 'the edited file changed');
  assert.deepEqual(snapshot(m.outside), kept);
  assert.deepEqual(second.herdrApp.calls, [], 'a refused install switched the layout');
});

test('an install over an owned format 1 panel writes the derived tab bar and layout, records them in format 2 and switches the window to the fabraik layout', async (t) => {
  const { runHerdr } = await import('./fabraik-herdr.mjs');
  const first = panelRelease(TAG); const second = panelRelease(NEXT_TAG);
  const m = herdrMachine(t); herdrShipped(m.home);
  // The panel and record a format 1 install left, written by hand since an install now writes format 2.
  mkdirSync(m.panel, { recursive: true }); mkdirSync(m.state);
  for (const [name, data] of Object.entries(PANEL_FILES)) writeFileSync(join(m.panel, name), data);
  const files = Object.fromEntries(Object.entries(PANEL_FILES).map(([name, data]) => [name, hash(data)]));
  writeFileSync(m.record, `${JSON.stringify({ format: 1, release: { tag: TAG, id: 10, assetId: 100, digest: first.metadata.assets[0].digest }, files, repositories: [m.a] }, null, 2)}\n`);
  const lines = []; const herdrApp = herdrAppFake();
  const status = await runHerdr({ tag: NEXT_TAG, repositories: [], env: { HERDR_APP_HOME: m.home }, exec: fixtureExec(updateReplies(first, second)), run: herdrApp.run, log: (line) => lines.push(line) });
  assert.equal(status, 0, lines.join('\n'));
  const record = JSON.parse(readFileSync(m.record, 'utf8'));
  assert.equal(record.format, 2, 'the record was not upgraded to format 2');
  const tabs = join(m.home, 'mods', 'fabraik-tabs'); const layout = join(m.home, 'layouts', 'fabraik.json');
  assert.deepEqual(readdirSync(tabs).sort(), ['main.js', 'mod.json']);
  assert.equal(readFileSync(join(tabs, 'main.js'), 'utf8'), TABS_DERIVED);
  assert.equal(readFileSync(join(tabs, 'mod.json'), 'utf8'), TABS_MOD);
  assert.deepEqual(JSON.parse(readFileSync(layout, 'utf8')), FABRAIK_LAYOUT);
  assert.deepEqual(record, { format: 2, release: { tag: NEXT_TAG, id: 20, assetId: 200, digest: second.metadata.assets[0].digest }, files, repositories: [m.a], derived: {
    'mods/fabraik-tabs/main.js': hash(TABS_DERIVED), 'mods/fabraik-tabs/mod.json': hash(TABS_MOD),
    'mods/fabraik-spaces/main.js': hash(readFileSync(join(m.home, 'mods', 'fabraik-spaces', 'main.js'))), 'mods/fabraik-spaces/mod.json': hash(readFileSync(join(m.home, 'mods', 'fabraik-spaces', 'mod.json'))),
    ...agentsHashes(m.home),
    'layouts/fabraik.json': hash(readFileSync(layout)),
  } });
  assert.equal(readFileSync(join(m.home, 'mods', 'tabs', 'main.js'), 'utf8'), TABS_TEXT, "Herdr's own tab bar changed");
  assert.deepEqual(herdrApp.calls.map(({ command, args }) => [basename(command), ...args]), [['herdr-app', 'do', 'layout.switch', '--name', 'fabraik']]);
});

// Herdr's own key for a repository, from its own command (mods/spaces/main.js:237-256): git's absolute common directory
// with one terminating newline removed, never trimmed.
const commonDir = (dir) => spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: dir, encoding: 'utf8' }).stdout.replace(/\n$/, '');
const logoName = (bytes) => `logo-${hash(bytes).slice(0, 16)}.svg`;
async function herdrInstall(m, tag, repositories) {
  const { runHerdr } = await import('./fabraik-herdr.mjs');
  const lines = []; const herdrApp = herdrAppFake();
  const fetched = fixtureExec(updateReplies(panelRelease(TAG), panelRelease(NEXT_TAG))); const calls = [];
  const exec = (args) => { calls.push(args[1]); return fetched(args); };
  const status = await runHerdr({ tag, repositories, env: { HERDR_APP_HOME: m.home }, exec, run: herdrApp.run, log: (line) => lines.push(line) });
  return { status, lines, calls, layoutCalls: herdrApp.calls };
}
const gitInit = (dir, ...options) => assert.equal(spawnSync('git', ['init', '-q', ...options, dir], { encoding: 'utf8' }).status, 0);

// The format 2 record used before Agents records the real bytes of its other derived files.
async function ownedHerdrWithoutAgents(machine, release, repositories) {
  const { deriveSpaces } = await import('./fabraik-herdr.mjs');
  const layout = /** @type {Layout} */ (structuredClone(FABRAIK_LAYOUT));
  layout.children[1].children[0].children[1] = /** @type {Layout} */ (AGENTS_BLOCK);
  const files = {
    'mods/fabraik-tabs/main.js': TABS_DERIVED,
    'mods/fabraik-tabs/mod.json': TABS_MOD,
    'mods/fabraik-spaces/main.js': deriveSpaces(SPACES_TEXT, {}),
    'mods/fabraik-spaces/mod.json': readFileSync(join(machine.home, 'mods', 'spaces', 'mod.json')),
    'layouts/fabraik.json': `${JSON.stringify(layout, null, 2)}\n`,
  };
  for (const [name, bytes] of Object.entries(files)) {
    const path = join(machine.home, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes);
  }
  mkdirSync(machine.panel);
  for (const [name, bytes] of Object.entries(PANEL_FILES)) writeFileSync(join(machine.panel, name), bytes);
  mkdirSync(machine.state);
  const record = {
    format: 2,
    release: { tag: TAG, id: 10, assetId: 100, digest: release.metadata.assets[0].digest },
    files: Object.fromEntries(Object.entries(PANEL_FILES).map(([name, bytes]) => [name, hash(bytes)])),
    repositories,
    derived: Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, hash(bytes)])),
  };
  writeFileSync(machine.record, `${JSON.stringify(record, null, 2)}\n`);
  return record;
}

function agentsBindings(node) {
  const bindings = node.id === 'agents' || ['agents', 'fabraik-agents'].includes(node.content?.mod) ? [node] : [];
  return [...bindings, ...(node.children ?? []).flatMap(agentsBindings)];
}

test('ANTI-REGRESSION: derived Agents refuses unowned or changed paths before installation', async (t) => {
  const first = panelRelease(TAG);
  for (const variant of ['unowned', 'modified', 'malformed record', 'source anchor drift']) {
    const m = herdrMachine(t);
    herdrShipped(m.home);
    const agentsPath = join(m.home, AGENTS_PATH);
    const isReinstall = variant === 'modified' || variant === 'malformed record';
    if (variant === 'source anchor drift') {
      writeFileSync(join(m.home, 'mods', 'agents', 'main.js'), AGENTS_TEXT.replace('width: 200, height: 140', 'width: 201, height: 140'));
    } else {
      mkdirSync(agentsPath);
      writeFileSync(join(agentsPath, 'main.js'), AGENTS_TEXT);
      writeFileSync(join(agentsPath, 'mod.json'), '{ "place": "none", "title": "Agents", "focusable": true }\n');
    }
    if (isReinstall) {
      const record = await ownedHerdrWithoutAgents(m, first, [m.a]);
      Object.assign(record.derived, agentsHashes(m.home));
      if (variant === 'modified') writeFileSync(join(agentsPath, 'main.js'), '// Changed after installation.\n');
      else record.derived[`${AGENTS_PATH}/main.js`] = 'not-a-sha256';
      writeFileSync(m.record, `${JSON.stringify(record, null, 2)}\n`);
    }
    const before = herdrTree(m.home); const outside = snapshot(m.outside);
    const result = await herdrInstall(m, isReinstall ? NEXT_TAG : TAG, isReinstall ? [] : [m.a]);
    assert.equal(result.status, 1, `${variant}: ${result.lines.join('\n')}`);
    assert.deepEqual(result.layoutCalls, [], `${variant} switched the layout`);
    assert.deepEqual(herdrTree(m.home), before, variant);
    assert.deepEqual(snapshot(m.outside), outside, variant);
  }
});

test('the derived Agents list refuses an anchor found only outside live code', async () => {
  const { deriveAgents } = await import('./fabraik-herdr.mjs');
  const kids = '    const kids = all.filter((k) => k.parent === addr && k.state === "live");';
  const reordered = '    const kids = all.filter((k) => k.state === "live" && k.parent === addr);';
  const pairs = [
    ['    /*', '    */'],
    ['    /*/', '    */'],
    ['    run(); /*', '    */'],
    ['    let count = 4; const relative = count++ / 2; /*', '    */'],
    ['    const note = `${(() => { /*', '    */ })()}`;'],
    ['    const weight = ({ if: () => 4 }).if() / 2; /*', '    */'],
    ['    const half = (of => { return of / 2; /*', '    */ })(all.length);'],
    ['    const typeChars = [...typeof /[//]/]; /*', '    */'],
    ['    const threshold = ++/[//]/.lastIndex; /*', '    */'],
    ['    for (let of = 4; of / 2 > 0; of--) { /*', '    */ }'],
    ['    const quoted = `', '    `;'],
  ];
  for (const [opener, closer] of pairs) {
    const commented = AGENTS_TEXT.replace(`${kids}\n`, `${opener}\n${kids}\n${closer}\n${reordered}\n`);
    assert.notEqual(commented, AGENTS_TEXT);
    assert.throws(() => deriveAgents(commented), ({ message }) => message.startsWith("Herdr's Agents sub-agent filter changed: ") && message.endsWith('found only outside live code'), `the sub-agent filter found only in a context that is not live code, opened by ${opener.trim()}`);
  }
  const railStatus = '.child(h_flex().w(14).flex_none().items_center().justify_center().child(this.status(t, a, true)));';
  const respelled = railStatus.replace('.w(14)', '.w( 14 )');
  const escaped = AGENTS_TEXT.replace(railStatus, `${respelled}\n    const railPattern = /\\${railStatus}/u;`);
  assert.equal(escaped.split(railStatus).length, 2, 'the rail status occurs once, inside the regular expression');
  assert.throws(() => deriveAgents(escaped), ({ message }) => message.startsWith("Herdr's Agents rail status changed: ") && message.endsWith('found only outside live code'), 'the rail status found only in a regular expression whose first character is escaped');
});

test('the derived Agents list still derives stock text holding a block-comment opener inside a line comment or a string', async () => {
  const { deriveAgents } = await import('./fabraik-herdr.mjs');
  const kids = '    const kids = all.filter((k) => k.parent === addr && k.state === "live");';
  for (const line of ['    // A block comment starts with /*', '    const glob = "src/*";']) {
    const input = AGENTS_TEXT.replace(`${kids}\n`, `${line}\n${kids}\n`);
    assert.notEqual(input, AGENTS_TEXT);
    const derived = deriveAgents(input);
    assert.ok(derived.includes(' && k.program?.agent);'), `derived filter kept for ${line.trim()}`);
  }
});

test('the derived Agents list still derives stock text whose strings, template literals, regular expressions and closed comments hold comment markers', async () => {
  const { deriveAgents } = await import('./fabraik-herdr.mjs');
  const kids = '    const kids = all.filter((k) => k.parent === addr && k.state === "live");';
  const cases = {
    'a block comment closed by the second line': ['    /*', '    /*/'],
    'a double-quoted string continued by a backslash': ['    const glob = "src\\', '/*";'],
    'a template literal holding a comment opener': ['    const help = `', '/* not a comment', '    `;'],
    'a regular expression holding an escaped slash and star': ['    const slashes = /a\\/*/;'],
    'a closed block comment after division': ['    const half = 4 / 2; /* closed */ const n = half;'],
    'a regular expression starting an if body': ['    if (addr) /[/*]/.test(addr);'],
    'a regular expression after of': ['    for (const tag of /[/*]/.source) { if (tag === addr) break; }'],
    'a postfix increment followed by a plus and a regular expression': ['    let up = 4; const tagged = up+++ /[/*]/.test(addr);'],
    'a postfix decrement followed by a minus and a regular expression': ['    let down = 4; const marked = down--- /[/*]/.test(addr);'],
    'a regular expression after typeof in a spread': ['    const typeChars = [...typeof /[/*]/];'],
    'a regular expression after a prefix increment': ['    const threshold = ++/[/*]/.lastIndex;'],
    'a regular expression after of in a for await head': ['    async function tags() { for await (const tag of /[/*]/.source) { if (tag === addr) break; } }'],
    'a regular expression after in following a decimal point': ['    const matches = 1. in /[/*]/;'],
  };
  const ended = {
    'a line comment ended by a carriage return': '    // note\r',
    'a line comment ended by a line separator': '    // note\u2028',
  };
  const prefixes = [...Object.entries(cases).map(([name, lines]) => [name, `${lines.join('\n')}\n`]), ...Object.entries(ended)];
  for (const [name, prefix] of prefixes) {
    const input = AGENTS_TEXT.replace(`${kids}\n`, `${prefix}${kids}\n`);
    assert.notEqual(input, AGENTS_TEXT, name);
    let derived;
    assert.doesNotThrow(() => { derived = deriveAgents(input); }, name);
    assert.ok(derived.includes(' && k.program?.agent);'), name);
  }
  const renderLine = AGENTS_TEXT.split('\n').find((line, i, lines) => lines[i + 1] === '    return v_flex()');
  const trailing = AGENTS_TEXT.replace(`${renderLine}\n    return v_flex()`, `${renderLine} // trailing note\n    return v_flex()`);
  assert.notEqual(trailing, AGENTS_TEXT, 'a trailing line comment before the render root');
  let derived;
  assert.doesNotThrow(() => { derived = deriveAgents(trailing); }, 'a trailing line comment before the render root');
  assert.ok(derived.includes(' && k.program?.agent);'), 'a trailing line comment before the render root');
});

test('Herdr\'s tab bar, spaces list and Agents list derivations refuse a Herdr file that no longer parses', async () => {
  const { deriveTabs, deriveSpaces, deriveAgents } = await import('./fabraik-herdr.mjs');
  /** @type {[string, string, (text: string) => unknown][]} */
  const cases = [
    ['the tab bar', TABS_TEXT, deriveTabs],
    ['the spaces list', SPACES_TEXT, (text) => deriveSpaces(text, {})],
    ['the Agents list', AGENTS_TEXT, deriveAgents],
  ];
  for (const [name, text, derive] of cases) {
    assert.doesNotThrow(() => derive(text), `${name} fixture derives`);
    const broken = `${text}\n)\n`;
    assert.throws(() => derive(broken), ({ message }) => message.startsWith("Herdr's ") && message.endsWith('changed: it no longer parses'), `${name} of a file that no longer parses`);
  }
});

test('Herdr\'s derivations fail loudly when Node\'s parser cannot run', async (t) => {
  const { deriveTabs } = await import('./fabraik-herdr.mjs');
  const execPath = process.execPath;
  const missing = join(mkdtempSync(join(tmpdir(), 'fabraik-no-node-')), 'missing-node');
  t.after(() => rmSync(dirname(missing), { recursive: true, force: true }));
  process.execPath = missing;
  try {
    assert.throws(() => deriveTabs(TABS_TEXT), (error) => error instanceof Error && error.message.startsWith("Node's parser could not run: ") && error.message.includes(missing));
  } finally {
    process.execPath = execPath;
  }
});

test('ANTI-REGRESSION: Herdr installation preserves Agents paths changed during release retrieval', async (t) => {
  const { runHerdr } = await import('./fabraik-herdr.mjs');
  const first = panelRelease(TAG);
  const next = panelRelease(NEXT_TAG);
  const userBytes = '// User bytes written during release retrieval.\n';
  const outcomes = [];
  for (const reinstall of [false, true]) {
    const label = reinstall ? 'reinstall' : 'first install';
    const m = herdrMachine(t);
    herdrShipped(m.home);
    const agents = join(m.home, AGENTS_PATH);
    const userFile = join(agents, reinstall ? 'main.js' : 'local-notes.txt');
    if (reinstall) {
      const installed = await herdrInstall(m, TAG, [m.a]);
      assert.equal(installed.status, 0, installed.lines.join('\n'));
      assert.ok(lstatSync(userFile).isFile(), 'the previous install did not create Agents main.js');
    }
    const previousRecord = reinstall ? readFileSync(m.record) : null;
    const requested = reinstall ? next : first;
    const asset = `repos/${CANONICAL}/releases/assets/${requested.metadata.assets[0].id}`;
    const fetched = fixtureExec(updateReplies(first, next));
    const herdrApp = herdrAppFake();
    const lines = [];
    let injected = false;
    const status = await runHerdr({
      tag: requested.payload.tag, repositories: reinstall ? [] : [m.a], env: { HERDR_APP_HOME: m.home },
      run: herdrApp.run, log: (line) => lines.push(line),
      exec: (args) => {
        const bytes = fetched(args);
        if (args[1] === asset && !injected) {
          if (!reinstall) mkdirSync(agents);
          writeFileSync(userFile, userBytes);
          injected = true;
        }
        return bytes;
      },
    });
    assert.equal(injected, true, `${label} did not retrieve the release asset: ${lines.join('\n')}`);
    const stored = lstatSync(userFile, { throwIfNoEntry: false }) ? readFileSync(userFile, 'utf8') : null;
    const record = lstatSync(m.record, { throwIfNoEntry: false }) ? readFileSync(m.record) : null;
    outcomes.push({ label, stored, status, lines, layoutCalls: herdrApp.calls, record, previousRecord });
  }
  assert.deepEqual(outcomes.map(({ stored }) => stored), [userBytes, userBytes], 'first install and reinstall must both preserve the exact user bytes');
  for (const { label, status, lines, layoutCalls, record, previousRecord } of outcomes) {
    assert.equal(status, 1, `${label}: ${lines.join('\n')}`);
    assert.deepEqual(layoutCalls, [], `${label} switched the layout`);
    assert.deepEqual(record, previousRecord, `${label} changed the machine record`);
  }
});

// The installed module executes its own rendering and handlers against Herdr's host interfaces.
function agentsFixtureElement() {
  const record = { kids: /** @type {unknown[]} */ ([]), elementId: null, click: null };
  const node = new Proxy(record, { get(target, name) {
    if (Object.hasOwn(target, name)) return target[name];
    if (name === 'id') return (id) => { target.elementId = id; return node; };
    if (name === 'child') return (child) => { target.kids.push(child); return node; };
    if (name === 'children') return (children) => { target.kids.push(...children); return node; };
    if (name === 'when') return (condition, build) => { if (condition) build(node); return node; };
    if (name === 'on_click') return (click) => { target.click = click; return node; };
    if (name === 'border_color') return (color) => { assert.notEqual(color, 'transparent'); return node; };
    return () => node;
  } });
  return node;
}
const agentsFixtureElements = (node) => node?.kids instanceof Array ? [node, ...node.kids.flatMap(agentsFixtureElements)] : [];
const agentsFixtureWords = (node) => typeof node === 'string' ? [node] : (node?.kids ?? []).flatMap(agentsFixtureWords);
let agentsModuleLoads = 0;
async function loadAgentsModule(source, host) {
  globalThis.fabraikAgentsFixtureHost = {
    View: class {}, div: agentsFixtureElement, image: agentsFixtureElement, svg: agentsFixtureElement,
    v_flex: agentsFixtureElement, h_flex: agentsFixtureElement, ...host,
  };
  try {
    agentsModuleLoads += 1;
    const loaded = source.replace(/^import \{ ([^}]*) \} from "(?:gpui-kit|gpui-base|herdr)";$/gm, (_, names) =>
      `const { ${names.replaceAll(' as ', ': ')} } = globalThis.fabraikAgentsFixtureHost;`) + `\n// load ${agentsModuleLoads}`;
    return await import(`data:text/javascript,${encodeURIComponent(loaded)}`);
  } finally {
    delete globalThis.fabraikAgentsFixtureHost;
  }
}
async function installedAgentsSource(t) {
  const m = herdrMachine(t);
  herdrShipped(m.home);
  const result = await herdrInstall(m, TAG, [m.a]);
  assert.equal(result.status, 0, result.lines.join('\n'));
  const bindings = agentsBindings(JSON.parse(readFileSync(join(m.home, 'layouts', 'fabraik.json'), 'utf8')));
  assert.equal(bindings.length, 1);
  return { bindings, source: readFileSync(join(m.home, 'mods', bindings[0].content.mod, 'main.js'), 'utf8') };
}

test('ANTI-REGRESSION: the Agents pull request action opens only its exact GitHub URL', async (t) => {
  const { bindings, source } = await installedAgentsSource(t);

  const elements = agentsFixtureElements; const words = agentsFixtureWords;
  const job = { address: 't17', pane: 'p17', status: 'working', tab_name: 'Job 17', program: { agent: true, key: 'claude', name: 'Claude', icon: null, tint: false, shell: false } };
  const unrelated = { address: 't18', pane: 'p18', status: 'idle', tab_name: 'Other agent', program: { agent: true, key: 'claude', name: 'Claude', icon: null, tint: false, shell: false } };
  const opened = []; const runs = []; const overlays = [];
  const parents = [];
  let agent = job; let terminal; let collapsed = false; let stopped = 0;
  const props = () => ({});
  const mod = await loadAgentsModule(source, {
    agents: () => [...parents, agent, unrelated], terminals: () => [...parents, terminal, unrelated],
    panes: () => [], spaces: () => [], focused: () => ({ agent: agent.address, pane: agent.pane }),
    nextCommand: () => new Promise(() => {}),
    notify() {},
    run: (name, args) => runs.push([name, args]),
    theme: () => new Proxy({}, { get: (_target, name) => String(name) }),
    props, shared: () => undefined, setShared() {}, setAgentOrder() {}, window: () => ({}),
    openOverlay: (spec) => overlays.push(spec), closeOverlay() {},
    layout: () => ({ id: 'root', children: [{ id: 'sidebar', size: { px: collapsed ? 44 : 268 } }] }),
  });
  const panel = new mod.default();
  const spawned = [];
  const cx = {
    open_url: (url) => opened.push(url), stop_propagation: () => { stopped += 1; }, notify() {}, bind_keys() {},
    spawn: (callback) => spawned.push(callback),
    focus_handle: () => ({ focus() {}, is_focused: () => false, release() {} }),
  };
  panel.init({}, cx);
  const row = (tree, address) => elements(tree).find((node) => node.elementId === `ag-${address}`);
  const setDelivery = (delivery, { role = 'job', address = 't17' } = {}) => {
    agent = { ...job, address };
    terminal = { ...agent, state: 'live', labels: { 'fabraik.role': role, 'fabraik.delivery': JSON.stringify(delivery) } };
  };
  const clickControl = (row, label) => {
    const control = elements(row).slice(1).reverse().find((node) => node.click && words(node).includes(label));
    if (!control) return;
    const before = stopped;
    control.click({}, cx);
    if (stopped === before) row.click({}, cx);
  };
  const delivery = { phase: 'open', repo: 'example/one', pr: 17 };
  setDelivery(delivery);
  const expanded = panel.render(cx);
  const openRow = row(expanded, 't17');
  clickControl(openRow, 'Open');
  const expandedOther = words(row(expanded, 't18'));
  collapsed = true;
  setDelivery({ ...delivery, phase: 'merged' });
  const rail = panel.render(cx);
  const mergedRow = row(rail, 't17');
  clickControl(mergedRow, 'Merged');
  assert.deepEqual({ binding: bindings[0], opened, stopped, runs, open: words(openRow).includes('Open'), merged: words(mergedRow).includes('Merged') }, {
    binding: DERIVED_AGENTS, opened: ['https://github.com/example/one/pull/17', 'https://github.com/example/one/pull/17'],
    stopped: 2, runs: [], open: true, merged: true,
  });
  for (const other of [expandedOther, words(row(rail, 't18'))]) {
    assert.ok(other.length > 0, 'the unrelated row renders');
    assert.ok(!other.includes('Open') && !other.includes('Merged') && !other.includes('Pull request state unavailable'));
  }

  collapsed = false;
  const good = { ...delivery };
  for (const [label, data, identity] of /** @type {[string, object, { role?: string, address?: string }?][]} */ ([
    ['extra key', { ...good, url: 'https://example.invalid/' }],
    ['wrong role', good, { role: 'coordinator' }],
    ['wrong address', good, { address: 'not-a-terminal' }],
    ['remote address', good, { address: 'remote/t14g' }],
    ['malformed local address', good, { address: 't14a' }],
    ['injected host', { ...good, repo: 'https://example.invalid/one' }],
    ['path escape', { ...good, repo: 'example/../one' }],
    ['non-string reason', { phase: 'stopped', reason: 17 }],
    ['unbounded reason', { phase: 'stopped', reason: 'x'.repeat(10_000) }],
  ])) {
    setDelivery(data, identity);
    const invalid = row(panel.render(cx), agent.address);
    assert.ok(words(invalid).includes('Pull request state unavailable'), label);
    for (const action of ['Open', 'Merged', 'Pull request state unavailable']) clickControl(invalid, action);
    assert.deepEqual(opened, ['https://github.com/example/one/pull/17', 'https://github.com/example/one/pull/17'], label);
    assert.deepEqual(runs, [], label);
  }
  row(expanded, 't18').click({}, cx);
  assert.deepEqual(runs, [['pane.focus', { pane: 'p18' }]]);
  assert.equal(opened.length, 2);
  elements(expanded).find((node) => node.elementId === 'ag-sort').click({}, cx);
  assert.deepEqual(overlays, [{ mod: 'fabraik-agents', kind: 'popup', width: 200, height: 140, props: { sortMenu: true } }]);

  const coordinator = { address: 't9y', pane: 'p9', status: 'working', tab_name: 'Coordinator', state: 'live', labels: { 'fabraik.role': 'coordinator' }, program: { agent: true, key: 'claude', name: 'Claude', icon: null, tint: false, shell: false } };
  parents.push(coordinator);
  const renderNestedJob = (data) => {
    setDelivery(data, { address: 't14g' });
    terminal = { ...terminal, parent: coordinator.address, name: 'Job 17' };
    const rendered = elements(panel.render(cx));
    assert.ok(rendered.some((node) => node.elementId === 'ag-t9y' && words(node).includes('Coordinator')));
    const nested = rendered.filter((node) => node.elementId === 'sub-t14g');
    assert.equal(nested.length, 1, 'one existing nested job row renders');
    assert.ok(words(nested[0]).includes('Job 17'));
    assert.ok(!rendered.some((node) => node.elementId === 'ag-t14g'), 'the unpinned job has no top-level duplicate');
    return nested[0];
  };

  const nestedPull = { repo: 'example/nested', pr: 47 };
  for (const [phase, label] of [['open', 'Open'], ['merged', 'Merged']]) {
    const nested = renderNestedJob({ ...nestedPull, phase });
    assert.ok(words(nested).includes(label), 'the existing nested job row shows ' + label);
    const openedBefore = opened.length;
    const stoppedBefore = stopped;
    clickControl(nested, label);
    assert.deepEqual(opened.slice(openedBefore), ['https://github.com/example/nested/pull/47']);
    assert.equal(stopped, stoppedBefore + 1);
    assert.deepEqual(runs, [['pane.focus', { pane: 'p18' }]]);
  }

  const reason = 'The delivery watch was stopped';
  const stoppedRow = renderNestedJob({ phase: 'stopped', reason });
  assert.ok(words(stoppedRow).includes(reason), 'the existing nested job row shows the stopped reason');
  assert.ok(!words(stoppedRow).includes('Merged'));
});

test('the Agents list draws agents started under an agent and leaves out their background commands', async (t) => {
  const { source } = await installedAgentsSource(t);
  const program =(agent) => ({ agent, key: agent ? 'claude' : 'sh', name: agent ? 'Claude' : 'sh', icon: null, tint: false, shell: false });
  const row = (address, parent, state, isAgent, status) => ({
    address, pane: `p${address.slice(1)}`, parent, state, name: address, program: program(isAgent), ...(status ? { status } : {}),
  });
  const coordinator = row('t20', null, 'live', true, 'idle');
  const jobAgent = row('t22', 't20', 'live', true, 'working');
  const terminals = [
    coordinator, row('t21', 't20', 'live', false), jobAgent, row('t23', 't22', 'live', false), row('t24', 't20', 'exited', true, 'idle'),
  ];
  const mod = await loadAgentsModule(source, {
    agents: () => [coordinator, jobAgent], terminals: () => terminals,
    panes: () => [], spaces: () => [], focused: () => ({ agent: 't20', pane: 'p20' }),
    nextCommand: () => new Promise(() => {}), notify() {}, run() {},
    theme: () => new Proxy({}, { get: (_target, name) => String(name) }),
    props: () => ({}), shared: () => undefined, setShared() {}, setAgentOrder() {}, window: () => ({}),
    openOverlay() {}, closeOverlay() {},
    layout: () => ({ id: 'root', children: [{ id: 'sidebar', size: { px: 268 } }] }),
  });
  const panel = new mod.default();
  const cx = {
    open_url() {}, stop_propagation() {}, notify() {}, bind_keys() {}, spawn() {},
    focus_handle: () => ({ focus() {}, is_focused: () => false, release() {} }),
  };
  panel.init({}, cx);
  const ids = agentsFixtureElements(panel.render(cx)).map((node) => node.elementId).filter((id) => /^(?:ag|sub)-t\d+$/.test(id));
  assert.deepEqual(ids, ['ag-t20', 'sub-t22']);
});

// new behaviour; oracle: card #560 and durations worked out by hand from fixed UTC times.
test('ANTI-REGRESSION: a nested job row shows how long its job has run and never a made-up time', async (t) => {
  const { source } = await installedAgentsSource(t);
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-09T12:00:00Z') });
  const program = { agent: true, key: 'claude', name: 'Claude', icon: null, tint: false, shell: false };
  const coordinator = { address: 't20', pane: 'p20', parent: null, state: 'live', name: 't20', status: 'idle', program };
  const job = { address: 't22', pane: 'p22', parent: 't20', state: 'live', name: 'Job 22', status: 'working', program };
  let terminal = job;
  const mod = await loadAgentsModule(source, {
    agents: () => [coordinator, terminal], terminals: () => [coordinator, terminal],
    panes: () => [], spaces: () => [], focused: () => ({ agent: 't20', pane: 'p20' }),
    nextCommand: () => new Promise(() => {}), notify() {}, run() {},
    theme: () => new Proxy({}, { get: (_target, name) => String(name) }),
    props: () => ({}), shared: () => undefined, setShared() {}, setAgentOrder() {}, window: () => ({}),
    openOverlay() {}, closeOverlay() {},
    layout: () => ({ id: 'root', children: [{ id: 'sidebar', size: { px: 268 } }] }),
  });
  const panel = new mod.default();
  const cx = {
    open_url() {}, stop_propagation() {}, notify() {}, bind_keys() {}, spawn() {},
    focus_handle: () => ({ focus() {}, is_focused: () => false, release() {} }),
  };
  panel.init({}, cx);
  const wordsFor = (labels) => {
    terminal = labels ? { ...job, labels } : job;
    const row = agentsFixtureElements(panel.render(cx)).find((node) => node.elementId === 'sub-t22');
    assert.ok(row, 'sub-t22 renders');
    return agentsFixtureWords(row);
  };
  const started = (start) => ({ 'fabraik.role': 'job', 'fabraik.runstart': start });

  for (const [start, duration] of [
    ['2026-12-09T12:00:00Z', 'under 1m'],
    ['2026-12-09T11:59:01Z', 'under 1m'],
    ['2026-12-09T11:59:00Z', '1m'],
    ['2026-12-09T11:18:00Z', '42m'],
    ['2026-12-09T11:00:01Z', '59m'],
    ['2026-12-09T11:00:00Z', '1h 0m'],
    ['2026-12-09T08:48:00Z', '3h 12m'],
    ['2026-12-06T07:55:00Z', '76h 5m'],
  ]) {
    assert.deepEqual(wordsFor(started(start)), ['Job 22', duration, 'working'], 'a job started at ' + start);
  }

  for (const [name, labels] of /** @type {[string, Record<string, unknown> | undefined][]} */ ([
    ['no labels', undefined],
    ['job without a start', { 'fabraik.role': 'job' }],
    ['empty start', started('')],
    ['start in words', started('yesterday')],
    ['numeric start', started(1)],
    ['start one second in the future', started('2026-12-09T12:00:01Z')],
    ['impossible month and hour', started('2026-13-40T25:00:00Z')],
    ['impossible day', started('2026-02-30T00:00:00Z')],
    ['offset instead of Z', started('2026-12-09T11:18:00+00:00')],
    ['coordinator with a valid start', { 'fabraik.role': 'coordinator', 'fabraik.runstart': '2026-12-09T11:18:00Z' }],
    ['valid start without a role', { 'fabraik.runstart': '2026-12-09T11:18:00Z' }],
  ])) {
    assert.deepEqual(wordsFor(labels), ['Job 22', 'working'], name);
  }

  const running = started('2026-12-09T08:48:00Z');
  const delivered = (delivery) => wordsFor({ ...running, 'fabraik.delivery': JSON.stringify(delivery) });
  assert.deepEqual(delivered({ phase: 'open', repo: 'example/one', pr: 17 }),
    ['Job 22', '3h 12m', 'Open', 'working'], 'an open delivery follows the time');
  const reason = 'The delivery watch was stopped';
  assert.deepEqual(delivered({ phase: 'stopped', reason }),
    ['Job 22', '3h 12m', 'working', reason], 'a stopped delivery keeps its reason below the row');
});

test('a verified Codex question marks only its live Agents row and clears', async (t) => {
  const { source } = await installedAgentsSource(t);
  const home = '/herdr/home';
  const asks = home + '/data/fabraik-asks';
  const now = 1_795_000_000_000;
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now });
  const tick = () => new Promise((resolve) => { setImmediate(resolve); });
  const codex = { agent: true, key: 'codex', name: 'Codex', icon: null, tint: false, shell: false };
  const job = { address: 't17', pane: 'p17', name: 'Job 17', tab_name: 'Job 17', app: 'codex', program: codex, status: 'working' };
  const live = { ...job, state: 'live', pid: 2401, created_ms: 1_794_999_999_000, foreground: { pid: 2402 }, report: { state: 'working', app: 'codex' } };
  const unrelated = { ...live, address: 't18', pane: 'p18', name: 'Other job', tab_name: 'Other job' };
  const parent = { ...job, address: 't20', pane: 'p20', tab_name: 'Coordinator', program: { ...codex, key: 'claude' } };
  let terminal = live;
  let collapsed = false;
  let nested = false;
  let pinned = false;
  let notifications = 0;
  /** @type {unknown[]} */
  const warnings = [];
  const watches = new Map();
  let questionNumber = 0;
  const question = () => {
    const askId = String(++questionNumber).padStart(32, '0');
    return {
      category: 'menu', key: 'menu:t17/' + askId, terminal: 't17', askId, role: 'job', card: '17',
      kind: 'question', toolName: 'request_user_input', terminalPid: 2401, terminalCreatedMs: 1_794_999_999_000,
      askedAt: Date.now() - 1, deadline: Date.now() + 1_000, answerable: true,
    };
  };
  const output = (item) => ({ code: 0, stdout: JSON.stringify({ items: item ? [item] : [], problems: [] }), stderr: '' });
  let ask = question();
  let result = output(ask);
  /** @type {Promise<unknown> | null} */
  let heldRead = null;
  let reads = 0;
  const mod = await loadAgentsModule(source, {
    agents: () => [...(nested ? [parent] : []), { ...job, pinned }, unrelated],
    terminals: () => [...(nested ? [parent] : []), { ...terminal, ...(nested && { parent: parent.address }) }, unrelated],
    panes: () => [], spaces: () => [], focused: () => ({ agent: job.address, pane: job.pane }),
    nextCommand: () => new Promise(() => {}), notify: (message) => { warnings.push(message); }, run() {},
    theme: () => new Proxy({}, { get: (_target, name) => String(name) }),
    props: () => ({}), shared: () => undefined, setShared() {}, setAgentOrder() {}, window: () => ({}),
    openOverlay() {}, closeOverlay() {},
    layout: () => ({ id: 'root', children: [{ id: 'sidebar', size: { px: collapsed ? 44 : 268 } }] }),
    appHome: () => home,
    exec: async (_program, [path, command]) => {
      assert.equal(path, home + '/mods/fabraik-queue/queue.mjs');
      assert.equal(command, 'menus');
      reads += 1;
      const read = result;
      await heldRead;
      return read;
    },
    watchFolder: (path) => {
      const { promise, resolve } = Promise.withResolvers();
      watches.set(path, resolve);
      return Object.assign(promise, { cancel: () => resolve([]) });
    },
  });
  const panel = new mod.default();
  const cx = {
    notify() { notifications += 1; }, bind_keys() {},
    spawn: (callback) => callback(cx),
    sleep: (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }),
    timer: { after: (ms, callback) => {
      const timer = setTimeout(() => callback(cx), ms);
      return { cancel: () => clearTimeout(timer) };
    } },
    focus_handle: () => ({ focus() {}, is_focused: () => false, release() {} }),
  };
  t.after(() => panel.close?.(cx));
  const rowWords = (tree, id) => {
    const row = agentsFixtureElements(tree).find((node) => node.elementId === id);
    assert.ok(row, id + ' renders');
    return agentsFixtureWords(row);
  };
  const marked = (expected, why, id = 'ag-t17') => {
    const tree = panel.render(cx);
    const words = rowWords(tree, id);
    assert.ok(words.includes(expected ? '!' : 'working'), why + ': ' + words.join(', '));
    assert.ok(!words.includes(expected ? 'working' : '!'), why);
    const other = rowWords(tree, 'ag-t18');
    assert.ok(other.includes('working') && !other.includes('!'), 'the other Codex row stays working');
  };
  const warned = (body) => {
    assert.deepEqual(warnings.splice(0), [{ title: 'Question status unavailable', body, level: 'warning' }]);
  };
  const batch = async (name = 'ask.json') => {
    const resolve = watches.get(asks);
    assert.ok(resolve, 'the ask store has a watch');
    watches.delete(asks);
    resolve([asks + '/t17/' + ask.askId + '/' + name]);
    await tick();
  };
  const nextQuestion = async () => {
    ask = question();
    result = output(ask);
    await batch();
    marked(true, 'a new question marks its live row');
  };

  panel.init({}, cx);
  panel.render(cx);
  await tick();
  marked(true, 'the verified question uses the compact blocked indicator');
  collapsed = true;
  marked(true, 'the rail uses the compact blocked indicator');
  collapsed = false;
  nested = true;
  marked(true, 'the nested row uses the compact blocked indicator', 'sub-t17');
  pinned = true;
  marked(true, 'the pinned row uses the compact blocked indicator');
  nested = pinned = false;

  result = output({ ...ask, answerable: false, delivery: 'queued' });
  await batch('answer.json');
  marked(false, 'a watch batch clears a queued answer while the terminal stays working');

  await nextQuestion();
  terminal = { ...live, report: { ...live.report, state: 'idle' } };
  marked(false, 'cancellation clears the cached question on the terminal report alone');

  terminal = live;
  await nextQuestion();
  const beforeExpiry = notifications;
  t.mock.timers.tick(ask.deadline - Date.now());
  await tick();
  assert.ok(notifications > beforeExpiry, 'the deadline wakes the view without a store event');
  marked(false, 'an expired question leaves the row working');

  await nextQuestion();
  result = { code: 0, stdout: 'not JSON', stderr: '' };
  await batch();
  marked(false, 'malformed menus output clears a previously verified question');
  warned('The Inbox reader printed invalid JSON.');
  await nextQuestion();
  result = { code: 1, stdout: '', stderr: 'queue read failed' };
  await batch();
  marked(false, 'a failed menus read clears a previously verified question');
  warned('The Inbox reader could not read the waiting menus.');

  await nextQuestion();
  const timedOutRead = Promise.withResolvers();
  heldRead = timedOutRead.promise;
  await batch();
  timedOutRead.reject(Object.assign(new Error('Inbox reader timed out'), { code: 'ETIMEDOUT' }));
  heldRead = null;
  await tick();
  marked(false, 'a rejected menus read clears a previously verified question');
  warned('The Inbox reader did not complete.');

  await nextQuestion();
  terminal = { ...live, state: 'exited' };
  marked(false, 'the cached question cannot mark an exited terminal');

  terminal = live;
  await nextQuestion();
  const stale = Promise.withResolvers();
  heldRead = stale.promise;
  const beforeReplacement = reads;
  await batch();
  assert.ok(reads > beforeReplacement, 'a menu read is still pending when the terminal is replaced');
  terminal = { ...live, pid: 2403, created_ms: 1_795_000_000_500 };
  marked(false, 'the previous generation cannot mark a replacement during a read');
  heldRead = null;
  result = output();
  stale.resolve(undefined);
  await tick();
  marked(false, 'the old read cannot mark the replacement after completing');

  const mismatches = {
    'different PID': { terminalCreatedMs: 1_795_000_000_500 },
    'different creation time': { terminalPid: 2403 },
  };
  for (const [why, generation] of Object.entries(mismatches)) {
    result = output({ ...ask, ...generation });
    await batch();
    marked(false, why + ' prevents even an answerable item from marking the replacement');
  }
});

test('an owned v2 Herdr install adds the derived Agents row on reinstall', async (t) => {
  const m = herdrMachine(t);
  herdrShipped(m.home);
  const record = await ownedHerdrWithoutAgents(m, panelRelease(TAG), [m.a, m.b]);
  assert.equal(lstatSync(join(m.home, AGENTS_PATH), { throwIfNoEntry: false }), undefined);
  const result = await herdrInstall(m, NEXT_TAG, []);
  assert.equal(result.status, 0, result.lines.join('\n'));
  const installed = JSON.parse(readFileSync(m.record, 'utf8'));
  assert.equal(installed.format, 2);
  assert.equal(installed.release.tag, NEXT_TAG);
  assert.deepEqual(installed.repositories, [m.a, m.b]);
  assert.deepEqual(Object.keys(installed.derived).sort(), [...Object.keys(record.derived), ...AGENTS_FILES.map((name) => `${AGENTS_PATH}/${name}`)].sort());
  assert.deepEqual(readdirSync(join(m.home, AGENTS_PATH)).sort(), AGENTS_FILES);
  assert.deepEqual(installed.derived, derivedHashes(m.home));
  const layout = JSON.parse(readFileSync(join(m.home, 'layouts', 'fabraik.json'), 'utf8'));
  assert.deepEqual(agentsBindings(layout), [DERIVED_AGENTS]);
  assert.deepEqual(JSON.parse(readFileSync(join(m.home, AGENTS_PATH, 'mod.json'), 'utf8')), { place: 'none', title: 'Agents', focusable: true });
});

test('the queue panel install writes the derived spaces list with each listed repository\'s logo', async (t) => {
  const { deriveSpaces } = await import('./fabraik-herdr.mjs');
  const m = herdrMachine(t); herdrShipped(m.home);
  gitInit(m.a); mkdirSync(join(m.a, '.agents')); const logo = '<svg xmlns="http://www.w3.org/2000/svg"></svg>\n';
  writeFileSync(join(m.a, '.agents', 'herdr-logo.svg'), logo);
  const keyA = JSON.stringify([null, commonDir(m.a)]); const path = `mods/fabraik-spaces/${logoName(logo)}`;
  const run = await herdrInstall(m, TAG, [m.a, m.b]);
  assert.equal(run.status, 0, run.lines.join('\n'));
  const spaces = join(m.home, 'mods', 'fabraik-spaces');
  assert.equal(readFileSync(join(spaces, 'main.js'), 'utf8'), deriveSpaces(SPACES_TEXT, { [keyA]: path }));
  assert.equal(readFileSync(join(m.home, path), 'utf8'), logo);
  assert.deepEqual(readdirSync(spaces).sort(), [logoName(logo), 'main.js', 'mod.json'].sort());
  assert.equal(JSON.parse(readFileSync(m.record, 'utf8')).derived[path], hash(logo));
  assert.equal(readFileSync(join(spaces, 'main.js'), 'utf8').includes(JSON.stringify(commonDir(m.b))), false, 'a repository with no logo has an entry');
});

test('the queue panel install derives Herdr modules saved with Windows line endings exactly as it derives them saved with plain ones', async (t) => {
  const { deriveTabs, deriveSpaces, deriveAgents } = await import('./fabraik-herdr.mjs');
  const m = herdrMachine(t); herdrShipped(m.home);
  for (const name of ['tabs', 'spaces', 'agents']) {
    const path = join(m.home, 'mods', name, 'main.js');
    const text = readFileSync(path, 'utf8');
    assert.ok(!text.includes('\r'), name);
    writeFileSync(path, text.replaceAll('\n', '\r\n'));
  }
  const run = await herdrInstall(m, TAG, [m.a, m.b]);
  assert.equal(run.status, 0, run.lines.join('\n'));
  const written = (name) => readFileSync(join(m.home, 'mods', name, 'main.js'), 'utf8');
  assert.equal(written('fabraik-tabs'), deriveTabs(TABS_TEXT));
  assert.equal(written('fabraik-spaces'), deriveSpaces(SPACES_TEXT, {}));
  assert.equal(written('fabraik-agents'), deriveAgents(AGENTS_TEXT));
  for (const name of ['fabraik-tabs', 'fabraik-spaces', 'fabraik-agents']) assert.ok(!written(name).includes('\r'), name);
});

test('the queue panel install copies a Herdr module\'s other files byte for byte where they hold Windows line endings', async (t) => {
  const m = herdrMachine(t); herdrShipped(m.home);
  const other = Buffer.from('first\r\nsecond\r\n');
  writeFileSync(join(m.home, 'mods', 'tabs', 'notes.txt'), other);
  const run = await herdrInstall(m, TAG, [m.a, m.b]);
  assert.equal(run.status, 0, run.lines.join('\n'));
  assert.deepEqual(readFileSync(join(m.home, 'mods', 'fabraik-tabs', 'notes.txt')), other);
});

test('the logo key comes from each repository even when git location variables are set', async (t) => {
  const { deriveSpaces } = await import('./fabraik-herdr.mjs');
  const m = herdrMachine(t); herdrShipped(m.home);
  const logos = {};
  for (const [dir, body] of [[m.a, 'a'], [m.b, 'b']]) {
    gitInit(dir); mkdirSync(join(dir, '.agents')); const logo = `<svg xmlns="http://www.w3.org/2000/svg"><!-- ${body} --></svg>\n`;
    writeFileSync(join(dir, '.agents', 'herdr-logo.svg'), logo);
    logos[JSON.stringify([null, commonDir(dir)])] = `mods/fabraik-spaces/${logoName(logo)}`;
  }
  const previous = process.env.GIT_DIR;
  t.after(() => { if (previous === undefined) delete process.env.GIT_DIR; else process.env.GIT_DIR = previous; });
  process.env.GIT_DIR = join(m.a, '.git');
  const run = await herdrInstall(m, TAG, [m.a, m.b]);
  assert.equal(run.status, 0, run.lines.join('\n'));
  assert.equal(readFileSync(join(m.home, 'mods', 'fabraik-spaces', 'main.js'), 'utf8'), deriveSpaces(SPACES_TEXT, logos));
});

test('the logo key keeps the trailing space of a separate git directory path', { skip: process.platform === 'win32' ? 'Windows drops a trailing space from a folder name' : false }, async (t) => {
  const { deriveSpaces } = await import('./fabraik-herdr.mjs');
  const m = herdrMachine(t); herdrShipped(m.home);
  gitInit(m.a, '--separate-git-dir', join(m.root, 'store ')); mkdirSync(join(m.a, '.agents'));
  const logo = '<svg xmlns="http://www.w3.org/2000/svg"></svg>\n';
  writeFileSync(join(m.a, '.agents', 'herdr-logo.svg'), logo);
  const oracle = commonDir(m.a);
  assert.ok(oracle.endsWith('/store '), JSON.stringify(oracle));
  const run = await herdrInstall(m, TAG, [m.a]);
  assert.equal(run.status, 0, run.lines.join('\n'));
  const main = readFileSync(join(m.home, 'mods', 'fabraik-spaces', 'main.js'), 'utf8');
  assert.equal(main, deriveSpaces(SPACES_TEXT, { [JSON.stringify([null, oracle])]: `mods/fabraik-spaces/${logoName(logo)}` }));
});

test('the queue panel install refuses a derived folder no record owns and leaves it as it was', async (t) => {
  const contents = [['empty', {}], ['only Herdr files', { 'gpui-kit.d.ts': '// Herdr.\n', 'jsconfig.json': '{}\n' }], ['one other file', { 'main.js': '// The owner\'s own.\n' }]];
  for (const name of ['fabraik-spaces', 'fabraik-tabs']) for (const [label, files] of contents) for (const second of [false, true]) {
    const m = herdrMachine(t); herdrShipped(m.home);
    const folder = join(m.home, 'mods', name);
    if (second) {
      const first = await herdrInstall(m, TAG, [m.a]);
      assert.equal(first.status, 0, first.lines.join('\n'));
      const record = JSON.parse(readFileSync(m.record, 'utf8'));
      record.derived = Object.fromEntries(Object.entries(record.derived).filter(([key]) => !key.startsWith(`mods/${name}/`)));
      writeFileSync(m.record, `${JSON.stringify(record, null, 2)}\n`);
      rmSync(folder, { recursive: true });
    }
    mkdirSync(folder);
    for (const [file, data] of Object.entries(files)) writeFileSync(join(folder, file), data);
    const home = herdrTree(m.home);
    const run = await herdrInstall(m, second ? NEXT_TAG : TAG, [m.a]);
    const where = `${name}, ${label}, ${second ? 'second' : 'first'} install`;
    assert.equal(run.status, 1, `${where}: ${run.lines.join('\n')}`);
    assert.deepEqual(run.lines, [refusedLine(`${folder} is not owned by the queue panel record ${m.record}`, 'move it aside, then retry')], where);
    assert.deepEqual(herdrTree(m.home), home, where);
  }
});

test('a second install replaces an owned derived spaces list whole', async (t) => {
  const { deriveSpaces, panelPaths } = await import('./fabraik-herdr.mjs');
  const m = herdrMachine(t); herdrShipped(m.home);
  gitInit(m.a); mkdirSync(join(m.a, '.agents'));
  const x = '<svg xmlns="http://www.w3.org/2000/svg"><g id="x"/></svg>\n'; const y = '<svg xmlns="http://www.w3.org/2000/svg"><g id="y"/></svg>\n';
  writeFileSync(join(m.a, '.agents', 'herdr-logo.svg'), x);
  const first = await herdrInstall(m, TAG, [m.a]);
  assert.equal(first.status, 0, first.lines.join('\n'));
  const spaces = join(m.home, 'mods', 'fabraik-spaces');
  assert.ok(readdirSync(spaces).includes(logoName(x)), 'the first logo was not written');
  writeFileSync(join(m.a, '.agents', 'herdr-logo.svg'), y);
  const second = await herdrInstall(m, NEXT_TAG, [m.a]);
  assert.equal(second.status, 0, second.lines.join('\n'));
  assert.deepEqual(readdirSync(spaces).sort(), [logoName(y), 'main.js', 'mod.json'].sort());
  assert.equal(readFileSync(join(spaces, 'main.js'), 'utf8'), deriveSpaces(SPACES_TEXT, { [JSON.stringify([null, commonDir(m.a)])]: `mods/fabraik-spaces/${logoName(y)}` }));
  const derived = JSON.parse(readFileSync(m.record, 'utf8')).derived;
  assert.equal(derived[`mods/fabraik-spaces/${logoName(y)}`], hash(y));
  assert.equal(Object.hasOwn(derived, `mods/fabraik-spaces/${logoName(x)}`), false);
  for (const staged of panelPaths(m.home).staging.filter((path) => basename(path).startsWith('spaces-'))) assert.equal(lstatSync(staged, { throwIfNoEntry: false }), undefined, `${basename(staged)} is left behind`);
});

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// A structurally valid PNG of exactly `size` bytes: signature, a 1x1 IHDR, a padding chunk, IEND.
const pngChunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]); const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body)); return Buffer.concat([length, body, crc]);
};
const pngOf = (size) => {
  const header = Buffer.alloc(13); header.writeUInt32BE(1, 0); header.writeUInt32BE(1, 4); header.set([8, 6, 0, 0, 0], 8);
  const head = Buffer.concat([PNG_SIGNATURE, pngChunk('IHDR', header)]); const end = pngChunk('IEND', Buffer.alloc(0));
  return Buffer.concat([head, pngChunk('tEXt', Buffer.alloc(size - head.length - end.length - 12)), end]);
};

test('the queue panel install refuses a hostile project logo and writes nothing', async (t) => {
  const SVG = '<svg xmlns="http://www.w3.org/2000/svg"></svg>\n';
  const logoAt = (m, name = 'herdr-logo.svg') => join(m.a, '.agents', name);
  const withLogo = (m, name, data) => { gitInit(m.a); mkdirSync(join(m.a, '.agents')); writeFileSync(logoAt(m, name), data); };
  const retry = 'move it aside, then retry'; const image = 'replace it with a PNG or SVG image, then retry';
  const rows = [
    { name: '.agents a symlink to a folder', arrange: (m) => { gitInit(m.a); symlinkSync(m.outside, join(m.a, '.agents'), 'junction'); },
      line: (m) => refusedLine(`${join(m.a, '.agents')} is a symlink where a real folder belongs`, retry) },
    { name: '.agents a file', arrange: (m) => { gitInit(m.a); writeFileSync(join(m.a, '.agents'), 'not a folder\n'); },
      line: (m) => refusedLine(`${join(m.a, '.agents')} is a regular file where a real folder belongs`, retry) },
    { name: 'both logo files', arrange: (m) => { withLogo(m, 'herdr-logo.svg', SVG); writeFileSync(logoAt(m, 'herdr-logo.png'), pngOf(64)); },
      line: (m) => refusedLine(`${join(m.a, '.agents')} holds both herdr-logo.svg and herdr-logo.png`, 'keep one, then retry') },
    { name: 'a linked logo', arrange: (m) => { gitInit(m.a); mkdirSync(join(m.a, '.agents')); symlinkSync(join(m.outside, 'keep.txt'), logoAt(m, 'herdr-logo.png'), 'file'); },
      line: (m) => refusedLine(`${logoAt(m, 'herdr-logo.png')} is a symlink, not a regular file`, 'replace it with the image itself, then retry') },
    { name: 'a logo over 1 MiB', arrange: (m) => withLogo(m, 'herdr-logo.png', pngOf(1_048_577)),
      line: (m) => refusedLine(`${logoAt(m, 'herdr-logo.png')} is over 1 MiB`, 'use a smaller image, then retry') },
    { name: 'a PNG without the signature', arrange: (m) => withLogo(m, 'herdr-logo.png', Buffer.from(SVG)),
      line: (m) => refusedLine(`${logoAt(m, 'herdr-logo.png')} is not a PNG image`, image) },
    { name: 'an SVG without an svg element', arrange: (m) => withLogo(m, 'herdr-logo.svg', 'not an image\n'),
      line: (m) => refusedLine(`${logoAt(m)} is not an SVG image`, image) },
    { name: 'an SVG whose only svg tag is in a comment', arrange: (m) => withLogo(m, 'herdr-logo.svg', '<!-- <svg -->'),
      line: (m) => refusedLine(`${logoAt(m)} is not an SVG image`, image) },
    { name: 'a PNG that is only the signature', arrange: (m) => withLogo(m, 'herdr-logo.png', PNG_SIGNATURE),
      line: (m) => refusedLine(`${logoAt(m, 'herdr-logo.png')} is not a PNG image`, image) },
    { name: 'a logo in a folder git cannot read', arrange: (m) => { mkdirSync(join(m.a, '.agents')); writeFileSync(logoAt(m), SVG); },
      line: (m) => refusedLine(`git could not read the repository at ${m.a}`, 'name a git repository, then retry') },
  ];
  for (const { name, arrange, line } of rows) {
    const m = herdrMachine(t); herdrShipped(m.home); arrange(m);
    const home = herdrTree(m.home); const repository = snapshot(m.a); const kept = snapshot(m.outside);
    const run = await herdrInstall(m, TAG, [m.a]);
    assert.equal(run.status, 1, `${name}: ${run.lines.join('\n')}`);
    assert.deepEqual(run.lines, [line(m)], name);
    assert.deepEqual(run.calls, [], `${name}: the release was fetched`);
    assert.deepEqual(herdrTree(m.home), home, name);
    assert.deepEqual(snapshot(m.a), repository, name);
    assert.deepEqual(snapshot(m.outside), kept, name);
  }
  const edge = herdrMachine(t); herdrShipped(edge.home); withLogo(edge, 'herdr-logo.png', pngOf(1_048_576));
  const run = await herdrInstall(edge, TAG, [edge.a]);
  assert.equal(run.status, 0, run.lines.join('\n'));
});


// Stock Sheet entry points import siblings by relative URL. Only Herdr's bare host imports need a double.
async function loadSheetModule(root, source, host) {
  const destination = join(root, basename(source));
  mkdirSync(destination, { recursive: true });
  for (const name of readdirSync(source).filter((name) => name.endsWith('.js'))) {
    const body = readFileSync(join(source, name), 'utf8').replace(
      /^import \{ ([^}]*) \} from "(?:gpui-kit|gpui-base|herdr)";$/gm,
      (_, names) => 'const { ' + names.replaceAll(' as ', ': ') + ' } = globalThis.fabraikAgentsFixtureHost;',
    );
    writeFileSync(join(destination, name), body);
  }
  globalThis.fabraikAgentsFixtureHost = host;
  try {
    return (await import(pathToFileURL(join(destination, 'main.js')).href)).default;
  } finally {
    delete globalThis.fabraikAgentsFixtureHost;
  }
}

const sheetNodes = (node) => [node, ...(node.children ?? []).flatMap(sheetNodes)];
const sheetNode = (layout, id) => sheetNodes(layout).find((node) => node.id === id);
const sheetSwitch = [{ command: 'herdr-app', args: ['do', 'layout.switch', '--name', 'fabraik'] }];
const sheetWatchTick = () => new Promise((resolve) => { setImmediate(resolve); });

test('Herdr 0.1.20 derives and renders the Fabraik sheet', async (t) => {
  const { deriveLayout } = await import('./fabraik-herdr.mjs');
  const m = herdrMachine(t);
  herdrShipped(m.home);
  writeSheetStock(m.home);
  gitInit(m.a);
  mkdirSync(join(m.a, '.agents'));
  const logo = '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h18v18H0z"/></svg>\n';
  writeFileSync(join(m.a, '.agents', 'herdr-logo.svg'), logo);
  const installed = await herdrInstall(m, TAG, [m.a, m.b]);
  assert.equal(installed.status, 0, installed.lines.join('\n'));
  assert.deepEqual(installed.layoutCalls, sheetSwitch);

  const expected = structuredClone(sheetLayout);
  const bindings = { tabs: 'fabraik-tabs', spaces: 'fabraik-spaces', agents: 'fabraik-agents' };
  for (const [id, mod] of Object.entries(bindings)) sheetNode(expected, id).content.mod = mod;
  sheetNode(expected, 'panel-body').children.push({ id: 'fabraik-queue', type: 'block', content: { mod: 'fabraik-queue' } });
  const renderedLayout = JSON.parse(readFileSync(join(m.home, 'layouts', 'fabraik.json'), 'utf8'));
  assert.deepEqual(renderedLayout, expected);
  assert.deepEqual(JSON.parse(deriveLayout(JSON.stringify(sheetLayout))), expected);

  const root = join(m.root, 'modules');
  mkdirSync(root);
  writeFileSync(join(root, 'package.json'), '{"type":"module"}\n');
  const storage = new Map();
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, value: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
  });
  t.after(() => {
    if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  const attached = new WeakSet();
  const element = (asset = undefined, kind = 'div') => {
    const node = agentsFixtureElement();
    const append = (child) => {
      if (child && typeof child === 'object') attached.add(child);
      node.kids.push(child);
    };
    return Object.assign(node, {
      asset, sizeValue: undefined, accessibility: undefined, resize: undefined,
      focusHandle: undefined, keyDown: undefined, borderColor: undefined,
      child(child) { append(child); return node; },
      children(children) { children.forEach(append); return node; },
      border_color(color) {
        // GPUI takes ownership of the child when it is attached.
        assert.ok(!attached.has(node), "element '" + kind + "' was already added to a parent");
        node.borderColor = color;
        return node;
      },
      track_focus(handle) { node.focusHandle = handle; return node; },
      on_key_down(callback) { node.keyDown = callback; return node; },
      size(value) { node.sizeValue = value; return node; },
      accessibility_label(value) { node.accessibility = value; return node; },
      on_size_change(callback) { node.resize = callback; return node; },
    });
  };
  const byId = (view, id) => {
    const node = agentsFixtureElements(view).find((item) => item.elementId === id);
    assert.ok(node, id + ' renders');
    return node;
  };
  const assetIn = (view, name) => agentsFixtureElements(view).find((node) => node.asset === name);
  const now = 1_795_000_000_000;
  t.mock.timers.enable({ apis: ['Date'], now });
  const space = { id: 's1', active: true, name: 'Branded', folder: m.a, machine: null, tabs: [] };
  const bare = { ...space, id: 's2', active: false, name: '🧪 Plain', folder: m.b };
  const program = { agent: true, key: 'codex', name: 'Codex', icon: null, tint: false };
  const agent = (address) => ({
    address, pane: 'p' + address.slice(1), space: 's1', space_name: 'Branded', tab: address, tab_name: address,
    status: 'working', state: 'live', program,
  });
  const job = { ...agent('t17'), pid: 2401, created_ms: now - 1000, report: { app: 'codex', state: 'working' },
    labels: { 'fabraik.role': 'job', 'fabraik.delivery': '{"phase":"open","repo":"example/one","pr":17}' } };
  const helper = { ...agent('t18'), parent: 't17', pinned: true };
  const command = { ...agent('t19'), parent: 't17', program: { agent: false, key: 'sh', name: 'sh' } };
  const nested = { ...agent('t20'), parent: 't17', pid: 2404, created_ms: now - 1000, report: { app: 'codex', state: 'working' },
    labels: { 'fabraik.role': 'job', 'fabraik.runstart': new Date(now - 192 * 60_000).toISOString().replace('.000Z', 'Z') } };
  let terminal = nested;
  const ask = { category: 'menu', terminal: nested.address, role: 'job', kind: 'question',
    toolName: 'request_user_input', terminalPid: nested.pid, terminalCreatedMs: nested.created_ms,
    deadline: now + 1000, answerable: true };
  const data = { items: [ask], problems: [] };
  const calls = [];
  const overlays = [];
  const opened = [];
  const watches = [];
  const active = sheetNode(renderedLayout, 'panel-body');
  const panel = sheetNode(renderedLayout, 'panel');
  let options = {};
  let marks = 'letter';
  let stopped = 0;
  let deliveryFocused = false;
  const host = {
    View: class {}, div: element, svg: element, image: element,
    v_flex: () => element(undefined, 'v_flex'), h_flex: () => element(undefined, 'h_flex'),
    ScrollHandle: { new: () => ({ scroll_to_item() {} }) },
    agents: () => [job, helper, nested], terminals: () => [job, helper, command, terminal],
    spaces: () => [space, bare], panes: () => [], machines: () => [], focused: () => ({ agent: job.address }),
    theme: () => new Proxy({}, { get: (_target, name) => String(name) }), checking: () => false,
    window: () => ({}), settings: () => ({ zoom: 1 }), layout: () => renderedLayout,
    layoutOptions: () => ({ space_marks: marks }), props: () => options,
    shared: () => undefined, setShared() {}, setAgentOrder() {},
    nextCommand: () => new Promise(() => {}), notify: (message) => assert.fail(JSON.stringify(message)),
    openOverlay: (spec) => overlays.push(spec),
    appHome: () => m.home,
    watchFolder: (path) => {
      const { promise, resolve } = Promise.withResolvers();
      const watch = { path, cancel: () => resolve([]) };
      watches.push(watch);
      return Object.assign(promise, { cancel: watch.cancel });
    },
    run: (name, args) => {
      calls.push([name, args]);
      if (name === 'layout.select') active.active = args.child;
      if (name === 'layout.show' || name === 'layout.hide') panel.hidden = name === 'layout.hide';
      if (name === 'pane.go' && args.direction === 'right') deliveryFocused = false;
    },
    exec: async (program, args, options) => {
      if (program === 'git') {
        assert.deepEqual(args, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
        assert.equal(options.cwd, m.a);
        return { code: 0, stdout: commonDir(m.a) + '\n', stderr: '' };
      }
      assert.equal(program, 'node');
      assert.deepEqual(args.slice(0, 2), [m.home + '/mods/fabraik-queue/queue.mjs', 'menus']);
      return { code: 0, stdout: JSON.stringify(data), stderr: '' };
    },
  };
  const cx = {
    open_url: (url) => opened.push(url), stop_propagation() { stopped += 1; }, notify() {}, bind_keys() {},
    spawn: (callback) => callback(cx), timer: { after: () => ({ cancel() {} }), every: () => ({ cancel() {} }) },
    focus_handle: () => ({ focus() { deliveryFocused = true; }, is_focused: () => deliveryFocused, release() {} }),
  };
  const load = async (id) => {
    const { mod, props } = sheetNode(renderedLayout, id).content;
    const View = await loadSheetModule(root, join(m.home, 'mods', mod), host);
    const view = new View();
    options = props ?? {};
    view.init(options, cx);
    t.after(() => view.close?.(cx));
    return view;
  };

  const tabs = await load('tabs');
  const inboxId = 'panel-fabraik-queue';
  const tabIds = (view) => agentsFixtureElements(view).map((node) => node.elementId).filter((id) => id?.startsWith('panel-'));
  let row = tabs.render(cx);
  assert.deepEqual(tabIds(row), ['panel-files', inboxId, 'panel-changes']);
  assert.ok(agentsFixtureWords(byId(row, inboxId)).includes('Inbox'));
  byId(row, inboxId).click({}, cx);
  row = tabs.render(cx);
  byId(row, inboxId).click({}, cx);
  assert.deepEqual(calls.splice(0), [
    ['layout.select', { stack: 'panel-body', child: 'fabraik-queue' }],
    ['layout.show', { id: 'panel' }],
    ['layout.hide', { id: 'panel' }],
  ]);
  row.resize({ width: 340 }, cx);
  row = tabs.render(cx);
  assert.equal(byId(row, inboxId).accessibility, 'Inbox');
  assert.ok(!agentsFixtureWords(byId(row, inboxId)).includes('Inbox'), 'the icon budget applies before showing labels');
  row.resize({ width: 240 }, cx);
  assert.deepEqual(tabIds(tabs.render(cx)), [], 'the tab row reserves room for the Inbox icon');

  const spaces = await load('spaces');
  await sheetWatchTick();
  const logoFile = 'mods/fabraik-spaces/' + logoName(logo);
  const sidebar = sheetNode(renderedLayout, 'sidebar');
  for (const setting of ['letter', 'dot']) {
    marks = setting;
    const view = spaces.render(cx);
    const branded = byId(view, 'space-s1');
    const unbranded = byId(view, 'space-s2');
    assert.equal(assetIn(branded, logoFile)?.sizeValue, 18, setting);
    assert.ok(!assetIn(unbranded, logoFile), setting);
    assert.ok(agentsFixtureWords(unbranded).includes('🧪'), setting + ' preserves the native emoji');
  }
  sidebar.size.px = 44;
  assert.ok(!assetIn(byId(spaces.render(cx), 'space-s1'), logoFile), 'the rail keeps its native mark');
  sidebar.size.px = 268;

  const agents = await load('agents');
  agents.render(cx);
  await sheetWatchTick();
  const expanded = agents.render(cx);
  const delivery = agentsFixtureElements(byId(expanded, 'agent-t17')).find((node) => node.click && agentsFixtureWords(node).includes('Open') && node.accessibility);
  assert.ok(delivery, 'the job row has an accessible delivery action');
  delivery.click({}, cx);
  assert.deepEqual(opened, ['https://github.com/example/one/pull/17']);
  assert.equal(stopped, 1);
  assert.ok(agentsFixtureWords(byId(expanded, 'agent-t18')).length > 0);
  assert.ok(!agentsFixtureElements(expanded).some((node) => ['helper-t17-t18', 'helper-t17-t19'].includes(node.elementId)));
  byId(expanded, 'sheet-agent-sort').click({}, cx);
  assert.deepEqual(overlays, [{ mod: 'agents', kind: 'popup', width: 200, height: 140, props: { sortMenu: true } }]);
  const questionMarker = (view, id) => agentsFixtureElements(byId(view, id)).some(
    (node) => node.accessibility === 'Needs you' || agentsFixtureWords(node).includes('Needs you'),
  );
  assert.equal(questionMarker(expanded, 'helper-t17-t20'), true, 'the verified question marks its nested row');
  const runningIn = (view) => agentsFixtureElements(byId(view, 'helper-t17-t20'))
    .filter((node) => node.accessibility?.startsWith('Running for'));
  const running = runningIn(expanded).filter((node) => node.accessibility === 'Running for 3h 12m');
  assert.equal(running.length, 1, "the nested job row has one element named 'Running for 3h 12m'");
  assert.deepEqual(agentsFixtureWords(running[0]), ['3h 12m']);
  terminal = { ...nested, labels: { ...nested.labels, 'fabraik.runstart': 'yesterday' } };
  const unreadable = agents.render(cx);
  assert.deepEqual(runningIn(unreadable), [], 'an unreadable start names no running time');
  const nestedWords = agentsFixtureWords(byId(expanded, 'helper-t17-t20'));
  assert.ok(nestedWords.includes('t20') && nestedWords.includes('3h 12m'), 'the row draws its name and time');
  assert.deepEqual(agentsFixtureWords(byId(unreadable, 'helper-t17-t20')), nestedWords.filter((word) => word !== '3h 12m'), 'an unreadable start draws no words in place of the time');
  terminal = nested;
  sidebar.size.px = 44;
  assert.equal(questionMarker(agents.render(cx), 'agent-t20'), true, 'the question marks the same agent on the rail');
  terminal = { ...nested, pid: 2410, created_ms: now - 10 };
  assert.equal(questionMarker(agents.render(cx), 'agent-t20'), false, 'a replacement terminal cannot inherit the question');
  assert.ok(watches.some(({ path }) => path === m.home + '/data/fabraik-asks'));

  opened.length = 0;
  for (const [width, activationKey] of [[268, 'enter'], [44, 'space']]) {
    sidebar.size.px = width;
    byId(agents.render(cx), 'sheet-agents').focusHandle.focus();
    const focusedView = agents.render(cx);
    assert.equal(byId(focusedView, 'fabraik-delivery-t17').borderColor, 'foreground');
    const focusedRoot = byId(focusedView, 'sheet-agents');
    assert.equal(focusedRoot.focusHandle.is_focused(), true);
    focusedRoot.keyDown({ key: activationKey }, cx);
    assert.deepEqual(opened.splice(0), ['https://github.com/example/one/pull/17']);
    focusedRoot.keyDown({ key: 'escape' }, cx);
    assert.deepEqual(calls.splice(0), [['pane.go', { direction: 'right' }]]);
    assert.equal(focusedRoot.focusHandle.is_focused(), false);
  }
});


const sheetSideFiles = ['main.js', 'mod.json', 'agents.js', 'spaces.js', 'menus.js', 'sidebar.js'];
const sheetDerivedFiles = [
  'layouts/fabraik.json',
  'mods/fabraik-tabs/main.js', 'mods/fabraik-tabs/mod.json', 'mods/fabraik-tabs/sidebar.js',
  ...sheetSideFiles.map((name) => 'mods/fabraik-spaces/' + name),
  ...sheetSideFiles.map((name) => 'mods/fabraik-agents/' + name),
];
const sheetEntryHashes = (home) => Object.fromEntries(sheetDerivedFiles.map((name) => [name, hash(readFileSync(join(home, name)))]));
// The file snapshot omits empty directories, including an abandoned staging or destination folder.
const sheetTree = (home) => ({
  files: snapshot(home),
  directories: readdirSync(home, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isDirectory()).map((entry) => join(entry.parentPath, entry.name)).sort(),
});
const sheetReleaseCalls = (tag, asset) => [
  'verify', 'repos/' + CANONICAL + '/releases/tags/' + tag,'repos/' + CANONICAL + '/releases/assets/' + asset, 'verify-asset',
];

test('ANTI-REGRESSION: Herdr 0.1.20 installs only owned sheet outputs', async (t) => {
  const { ownedRecord } = await import('./fabraik-herdr.mjs');
  const first = panelRelease(TAG);
  const next = panelRelease(NEXT_TAG);
  const failures = [];
  // Each refusal has its own input so a missing upgrade cannot hide an ownership regression.
  const observe = async (scenario, check) => {
    try { await check(); }
    catch (error) { failures.push(scenario + '\n' + String(error)); }
  };
  const fresh = () => {
    const m = herdrMachine(t);
    herdrShipped(m.home);
    writeSheetStock(m.home);
    return m;
  };
  const refusesUnchanged = async (m, diagnosis, { tag = TAG, repositories = [m.a], releaseCalls = sheetReleaseCalls(TAG, 100) } = {}) => {
    const before = sheetTree(m.home);
    const outside = snapshot(m.outside);
    const result = await herdrInstall(m, tag, repositories);
    assert.deepEqual(result.layoutCalls, []);
    assert.deepEqual(sheetTree(m.home), before);
    assert.deepEqual(snapshot(m.outside), outside);
    assert.deepEqual(result.calls, releaseCalls, result.lines.join('\n'));
    assert.equal(result.status, 1, result.lines.join('\n'));
    assert.match(result.lines.join('\n'), /^herdr: refused .*; nothing was written;/);
    diagnosis(result.lines.join('\n'));
  };

  const records = fresh();
  const base = await ownedHerdrWithoutAgents(records, first, [records.a]);
  const legacyKeys = ['mods/fabraik-agents/main.js', 'mods/fabraik-agents/mod.json'];
  const sheetKeys = [
    'mods/fabraik-agents/main.js', 'mods/fabraik-agents/mod.json', 'mods/fabraik-agents/agents.js',
    'mods/fabraik-agents/spaces.js', 'mods/fabraik-agents/menus.js', 'mods/fabraik-agents/sidebar.js',
  ];
  const withKeys = (keys) => ({ ...base.derived, ...Object.fromEntries(keys.map((key) => [key, 'a'.repeat(64)])) });
  for (const [caseName, format, keys, valid] of [
    ['absent Agents', 2, [], true],
    ['exact legacy Agents pair', 2, legacyKeys, true],
    ['full Sheet Agents set', 2, sheetKeys, true],
    ['string format 2', '2', [], false],
    ['string format 1', '1', [], false],
    ['partial legacy Agents set', 2, legacyKeys.slice(0, 1), false],
    ['partial Sheet Agents set', 2, sheetKeys.slice(0, 5), false],
    ['wrong two-of-six Agents keys', 2, [sheetKeys[2], sheetKeys[5]], false],
  ]) {
    await observe(caseName, () => {
      const record = { ...base, format, derived: withKeys(keys) };
      if (format === '1') Reflect.deleteProperty(record, 'derived');
      writeFileSync(records.record, JSON.stringify(record));
      const owned = ownedRecord(records.record, records.panel);
      assert.equal(owned !== null, valid, valid ? 'The valid ownership record was refused' : 'The invalid ownership record was accepted');
      if (valid) assert.deepEqual(owned, record);
    });
  }

  /** @type {[string, (layout: typeof sheetLayout) => void, RegExp][]} */
  const invalidLayouts = [
    ['mixed bindings', (layout) => { sheetNode(layout, 'spaces').content.mod = 'spaces'; }, /mix|coherent|bindings/i],
    ['duplicate tabs slot', (layout) => { layout.children.push(sheetNode(layout, 'tabs')); }, /duplicate|one tabs|tabs.*twice/i],
    ['duplicate panel-body stack', (layout) => { layout.children.push(sheetNode(layout, 'panel-body')); }, /duplicate|one panel-body|panel-body.*twice/i],
    ['wrongly typed tabs slot', (layout) => { sheetNode(layout, 'tabs').type = 'row'; }, /tabs.*block|type.*tabs/i],
    ['incorrect Sheet Spaces part', (layout) => { sheetNode(layout, 'spaces').content.props.part = 'agents'; }, /spaces.*part|part.*spaces|bindings/i],
    ['incorrect Sheet Agents part', (layout) => { sheetNode(layout, 'agents').content.props.part = 'foot'; }, /agents.*part|part.*agents|bindings/i],
    ['pre-bound Fabraik slot', (layout) => { sheetNode(layout, 'agents').content.mod = 'fabraik-agents'; }, /Fabraik|coherent|bindings/i],
  ];
  for (const [scenario, arrange, detail] of invalidLayouts) {
    await observe(scenario, async () => {
      const m = fresh();
      const layout = structuredClone(sheetLayout);
      arrange(layout);
      writeFileSync(join(m.home, 'layouts', 'main.json'), JSON.stringify(layout));
      await refusesUnchanged(m, (line) => {
        assert.match(line, /main layout changed/i);
        assert.match(line.split('; nothing was written;')[0], detail);
      });
    });
  }

  for (const scenario of ['missing', 'linked']) {
    await observe(scenario + ' Sheet dependency', async () => {
      const m = fresh();
      const path = join(m.home, 'mods', 'sheet-side', 'menus.js');
      if (scenario === 'linked') {
        const target = join(m.outside, 'menus.js');
        writeFileSync(target, readFileSync(path));
        rmSync(path);
        symlinkSync(target, path, 'file');
      } else rmSync(path);
      await refusesUnchanged(m, (line) => {
        assert.ok(line.includes('sheet-side') && line.includes('menus.js'), line);
        assert.match(line, scenario === 'missing' ? /missing/i : /regular|not a file|link/i);
      });
    });
  }

  for (const mod of ['fabraik-tabs', 'fabraik-spaces']) {
    await observe('changed owned ' + mod + ' dependency', async () => {
      const m = fresh();
      const record = await ownedHerdrWithoutAgents(m, first, [m.a]);
      for (const name of sheetDerivedFiles) {
        const target = join(m.home, name);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, '// owned fixture bytes for ' + name + '\n');
      }
      record.derived = sheetEntryHashes(m.home);
      writeFileSync(m.record, JSON.stringify(record));
      writeFileSync(join(m.home, 'mods', mod, 'sidebar.js'), '// edited after installation\n');
      await refusesUnchanged(m, (line) => {
        assert.ok(line.includes(mod) && line.includes('not owned by the queue panel record'), line);
      }, { tag: NEXT_TAG, repositories: [], releaseCalls: [] });
    });
  }

  await observe('partial Agents record refuses before release retrieval', async () => {
    const m = fresh();
    const record = await ownedHerdrWithoutAgents(m, first, [m.a]);
    Object.assign(record.derived, { 'mods/fabraik-agents/agents.js': 'b'.repeat(64) });
    writeFileSync(m.record, JSON.stringify(record));
    await refusesUnchanged(m, (line) => assert.match(line, /does not match the panel .* records/), {
      tag: NEXT_TAG, repositories: [], releaseCalls: [],
    });
  });

  await observe('legacy upgrade and retained-repository reinstall', async () => {
    const m = herdrMachine(t);
    herdrShipped(m.home);
    const legacy = await herdrInstall(m, TAG, [m.a, m.b]);
    assert.equal(legacy.status, 0, legacy.lines.join('\n'));
    assert.deepEqual(legacy.layoutCalls, sheetSwitch);
    const stockFiles = writeSheetStock(m.home);
    const upgraded = await herdrInstall(m, NEXT_TAG, []);
    assert.equal(upgraded.status, 0, upgraded.lines.join('\n'));
    assert.deepEqual(upgraded.calls, sheetReleaseCalls(NEXT_TAG, 200));
    assert.deepEqual(upgraded.layoutCalls, sheetSwitch);

    const release = { tag: NEXT_TAG, id: 20, assetId: 200, digest: next.metadata.assets[0].digest };
    const recorded = JSON.parse(readFileSync(m.record, 'utf8'));
    assert.deepEqual(recorded, {
      format: 2, release, repositories: [m.a, m.b],
      files: Object.fromEntries(Object.entries(PANEL_FILES).map(([name, bytes]) => [name, hash(bytes)])),
      derived: sheetEntryHashes(m.home),
    });
    /** @type {[string, string, string[]][]} */
    const unchangedFiles = [
      ['fabraik-tabs', 'sheet-tabs', ['mod.json', 'sidebar.js']],
      ['fabraik-spaces', 'sheet-side', ['mod.json', 'agents.js', 'menus.js', 'sidebar.js']],
      ['fabraik-agents', 'sheet-side', ['spaces.js', 'menus.js', 'sidebar.js']],
    ];
    for (const [mod, stock, unchanged] of unchangedFiles) {
      for (const name of unchanged) {
        assert.equal(readFileSync(join(m.home, 'mods', mod, name), 'utf8'), stockFiles['mods/' + stock + '/' + name], mod + '/' + name);
      }
    }
    assert.deepEqual(JSON.parse(readFileSync(join(m.home, 'mods', 'fabraik-agents', 'mod.json'), 'utf8')), { place: 'none', focusable: true });
    assert.deepEqual(readdirSync(m.state), ['machine.json']);
    const before = sheetTree(m.home);
    const reinstalled = await herdrInstall(m, NEXT_TAG, []);
    assert.equal(reinstalled.status, 0, reinstalled.lines.join('\n'));
    assert.deepEqual(reinstalled.calls, sheetReleaseCalls(NEXT_TAG, 200));
    assert.deepEqual(reinstalled.layoutCalls, sheetSwitch);
    assert.deepEqual(sheetTree(m.home), before);
  });

  assert.deepEqual(failures, [], failures.join('\n\n'));
});
