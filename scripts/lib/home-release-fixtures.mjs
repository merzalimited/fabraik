import { createHash } from 'node:crypto';
import { chmodSync, lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const TAG = 'v1.4.0';
export const CANONICAL = 'merzalimited/fabraik';
export const COMMIT = '0123456789abcdef0123456789abcdef01234567';
export const ID = 41;
export const ASSET_ID = 410;
export const LOCK = '.agents/fabraik-lock.json';
export const HOME_POLICY_TEXT = '{"schema":1,"direct":[],"settingsSave":"render","assets":[],"reviewAssets":[],"prose":[],"releaseNotes":[],"instructionRoots":[],"citations":[]}\n';
export const FILES = [
  { path: '.githooks/home-fixture', bytes: '#!/bin/sh\nexit 0\n', executable: true },
  { path: 'docs/home-fixture.md', bytes: '# Home fixture\n' },
  { path: 'scripts/lib/home-fixture.mjs', bytes: 'export const fixture = 1;\n' },
];

export const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const RELEASES = `https://api.github.com/repos/${CANONICAL}/releases`;

// A synthetic release from hand-written files: its payload, metadata, digest, cache folder name and the folders its
// files sit in.
export function release({ tag, id, assetId, commit, publishedAt, files, decisions = ['Keep customer files.'], adoptable = /** @type {string[] | undefined} */ (undefined) }) {
  const entries = files.map(({ path, bytes, executable, region }) => ({ path, ...(region ? { region } : {}), ...(executable ? { executable: true } : {}), sha256: hash(bytes) }));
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
export const T1 = release({ tag: TAG, id: ID, assetId: ASSET_ID, commit: COMMIT, publishedAt: '2026-01-01T00:00:00Z', files: FILES });
export const T2 = release({
  tag: 'v1.6.0', id: 43, assetId: 430, commit: '2'.repeat(40), publishedAt: '2026-02-01T00:00:00Z',
  files: [FILES[0], { path: 'docs/home-fixture.md', bytes: '# Home fixture, release two\n' }, FILES[2], { path: '.claude/agents/builder.md', bytes: '---\nname: builder\nmodel: opus\n---\n' }],
  adoptable: ['Standards rule: release two.'],
});
export const T3 = release({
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
export const HOLD_BASE = holdRelease('v2.0.0', 50, '2026-04-01T00:00:00Z');
export const LANE_ONLY = holdRelease('v2.1.0', 51, '2026-04-02T00:00:00Z', { lane: '// lane v2\n' });
export const COORDINATOR_ONLY = holdRelease('v2.2.0', 52, '2026-04-03T00:00:00Z', { coordinator: '// coordinator v2\n' });
export const NEITHER = holdRelease('v2.3.0', 53, '2026-04-04T00:00:00Z', { docs: '# Home fixture, contracts, edited\n' });

// The releases served the way GitHub serves them: attestation through `exec`, metadata, assets and the one catalog
// page through fetch. A supplied release replaces T1, including its attested commit.
export function serve(t, { first = T1, metadata = first.metadata, asset = first.payload, catalog = [first, T2, T3], onCatalog = async () => {} } = {}) {
  const others = [T2, T3, HOLD_BASE, LANE_ONLY, COORDINATOR_ONLY, NEITHER];
  t.mock.method(globalThis, 'fetch', async (input) => {
    const url = String(input);
    if (url === `${RELEASES}/tags/${first.tag}`) return new Response(metadata);
    if (url === `${RELEASES}/assets/${first.assetId}`) return new Response(asset);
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
      const verified = [first, ...others].find((candidate) => candidate.tag === args[2]);
      if (verified === undefined) throw new Error(`unexpected release ${args[2]}`);
      return JSON.stringify({ attestation: {}, verificationResult: { statement: { subject: [{ uri: `pkg:github/${CANONICAL}@${verified.tag}`, digest: { sha1: verified.commit } }] } } });
    }
    if (args[0] === 'release' && args[1] === 'verify-asset') return '';
    throw new Error(`unexpected gh invocation: ${args.join(' ')}`);
  };
}

export function makeWritable(root) {
  const stat = lstatSync(root, { throwIfNoEntry: false });
  if (stat === undefined || stat.isSymbolicLink()) return;
  if (!stat.isDirectory()) {
    chmodSync(root, 0o644);
    return;
  }
  chmodSync(root, 0o755);
  for (const name of readdirSync(root)) makeWritable(join(root, name));
}
