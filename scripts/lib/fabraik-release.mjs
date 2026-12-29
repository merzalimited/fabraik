// The requested GitHub repository's release metadata supplies the asset identity and digest.
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TextDecoder } from 'node:util';
import { parseManifest, MANIFEST_PATH, REGION_START, REGION_END } from '../../src/scripts/lib/factory-sync.mjs';
import { CUSTOMER_PATHS, CARRIED_PATHS } from './init.mjs';
import { SETTINGS_PATH, isRecord } from '../../src/scripts/lib/runtimes.mjs';

export const CANONICAL = 'zaingulel/fabraik';
const PUBLIC_CANONICAL = 'merzalimited/fabraik';
export const quote = (value) => JSON.stringify(String(value)).replace(/[\u007f-\u009f\u2028\u2029]/g, (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`);
const ASSET = 'fabraik-release.json';
const API_VERSION = '2026-03-10';
const ASSET_MEDIA = 'application/octet-stream';
const PAGE_SIZE = 100;
const NEXT_PAGE = /<[^>]*>\s*;\s*rel="next"\s*(?=[,;]|$)/i;
const DEADLINE_MS = 60_000;
export const MAX_BYTES = 64 * 1024 * 1024;
const TAG = /^v?\d+\.\d+\.\d+(?:-[A-Za-z0-9][A-Za-z0-9.-]*)?$/;
const DIGEST = /^sha256:[0-9a-f]{64}$/;
const COMMIT = /^[0-9a-f]{40}$/;
export const REQUIRABLE_SETTINGS = ['runtimes', 'greptile', 'planApproval'];
// The documentation sweep's six files and the documentation standard, which a release that shipped the sweep left out
// of a tree whose settings held docSweep false; that release's manifest lists SWEEP_WITNESS.
export const SWEEP_OMISSIONS = ['.github/workflows/sweep-scope.yml', 'scripts/lib/sweep-scope-corpus.mjs', 'scripts/lib/sweep-scope-evaluate.mjs', 'scripts/lib/sweep-scope.mjs', 'scripts/lib/sweep-scope.test.mjs', 'scripts/sweep-scope-check.mjs', 'docs/DOCUMENTATION-STANDARD.md'];
const SWEEP_WITNESS = 'scripts/sweep-scope-check.mjs';
// Whether the release `manifest` records shipped the documentation sweep.
export const releaseShippedSweep = (manifest) => manifest.entries.some(({ path }) => path === SWEEP_WITNESS);
// Whether the release `manifest` records left SWEEP_OMISSIONS out of a tree whose parsed settings are `settings`. The
// retired docSweep key, which every settings reader ignores, is read here alone.
export const releaseOmitsSweep = (settings, manifest) => isRecord(settings) && settings.docSweep === false && releaseShippedSweep(manifest);
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const fold = (path) => path.normalize('NFC').toLowerCase();
const sameKeys = (value, keys) => isRecord(value) && Object.keys(value).sort().join(',') === keys.sort().join(',');
const positiveId = (value) => Number.isSafeInteger(value) && value > 0;

export function validReleaseTag(tag) {
  return typeof tag === 'string' && TAG.test(tag);
}

// The longest tag compareReleaseTags orders, so an untrusted tag cannot make the comparison costly.
export const MAX_COMPARED_TAG = 64;

// A tag's major, minor and patch numbers and its suffix, undefined where it has none; throws where it is no numbered
// release tag of at most MAX_COMPARED_TAG characters.
function tagOrder(tag) {
  if (!validReleaseTag(tag) || tag.length > MAX_COMPARED_TAG) throw new Error(`a release tag must be a numbered release tag of at most ${MAX_COMPARED_TAG} characters`);
  const [version, ...suffix] = tag.replace(/^v/, '').split('-');
  return { numbers: version.split('.').map(BigInt), suffix: suffix.length > 0 ? suffix.join('-') : undefined };
}

/** -1, 0 or 1 as release tag `a` is older than, the same release as, or newer than `b`. A leading v is ignored, and on
 * equal numbers a tag with no suffix is newer than one with a suffix, two suffixes ordering by code unit. */
export function compareReleaseTags(a, b) {
  const left = tagOrder(a);
  const right = tagOrder(b);
  const differing = left.numbers.findIndex((number, index) => number !== right.numbers[index]);
  if (differing !== -1) return left.numbers[differing] < right.numbers[differing] ? -1 : 1;
  if (left.suffix === right.suffix) return 0;
  if (left.suffix === undefined) return 1;
  if (right.suffix === undefined) return -1;
  return left.suffix < right.suffix ? -1 : 1;
}

function api(exec, endpoint, extra = []) {
  return exec(['api', `repos/${CANONICAL}/${endpoint}`, '--hostname', 'github.com', '--method', 'GET', '-H', `X-GitHub-Api-Version: ${API_VERSION}`, ...extra]);
}

export function requireReleaseRepository(canonical) {
  if (canonical !== CANONICAL && canonical !== PUBLIC_CANONICAL) throw new Error('unsupported canonical release repository');
}

const releasesUrl = (canonical) => `https://api.github.com/repos/${canonical}/releases`;

/** @param {string | URL} url @param {RequestInit} options */
async function fetchPublic(url, options) {
  let response;
  try {
    response = await fetch(url, { ...options, method: 'GET', credentials: 'omit' });
  } catch {
    // A fetch error may include the asset's signed URL.
    throw new Error(options.signal?.aborted ? 'public release request timed out' : 'public release request failed');
  }
  if (response.status === 200) return response;
  await response.body?.cancel().catch(() => {});
  if (response.status === 302 && options.redirect === 'manual') return response;
  throw new Error(`public release request returned HTTP ${response.status}`);
}

function publicApi(url, signal, asset = false) {
  return fetchPublic(url, {
    signal,
    redirect: asset ? 'manual' : 'error',
    headers: { Accept: asset ? ASSET_MEDIA : 'application/vnd.github+json', 'X-GitHub-Api-Version': API_VERSION },
  });
}

/** @param {Response} response */
async function readPublicBody(response, limit, label) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error(`${label} has no body`);
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read().catch(() => { throw new Error(`${label} body could not be read`); });
      if (done) return Buffer.concat(chunks, size);
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel().catch(() => {});
        throw new Error(`${label} exceeds its size limit`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

async function readPublicAsset(url, size, signal) {
  let response = await publicApi(url, signal, true);
  if (response.status === 302) {
    const target = URL.parse(response.headers.get('location') ?? '');
    // The numeric asset endpoint may hand off once to a known GitHub asset host.
    if (!target || target.protocol !== 'https:' || target.port || target.username || target.password ||
        !['release-assets.githubusercontent.com', 'objects.githubusercontent.com'].includes(target.hostname)) {
      throw new Error('public release asset redirected outside the allowed GitHub asset hosts');
    }
    response = await fetchPublic(target, { signal, redirect: 'error' });
  }
  return readPublicBody(response, size, 'public release asset');
}

function parseJson(bytes, label) {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new Error(`${label} is not valid UTF-8 JSON`);
  }
}

async function publicPages(releases, signal) {
  const pages = [];
  let remaining = MAX_BYTES;
  for (let page = 1; ; page += 1) {
    const response = await publicApi(`${releases}?per_page=${PAGE_SIZE}&page=${page}`, signal);
    const body = await readPublicBody(response, remaining, 'public release catalog');
    remaining -= body.length;
    const rows = parseJson(body, 'public release catalog page');
    if (!Array.isArray(rows) || rows.length > PAGE_SIZE) throw new Error('release catalog is malformed or incomplete');
    pages.push(rows);
    // Link advertises pagination; the request address always comes from the pinned repository.
    if (rows.length < PAGE_SIZE && !NEXT_PAGE.test(response.headers.get('link') ?? '')) return pages;
  }
}

function metadataProblem(release, releases) {
  if (!isRecord(release) || !positiveId(release.id) || typeof release.tag_name !== 'string' ||
      typeof release.draft !== 'boolean' || typeof release.immutable !== 'boolean' || typeof release.prerelease !== 'boolean') return 'malformed release metadata';
  if (!release.draft && (typeof release.published_at !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(release.published_at) || !Number.isFinite(Date.parse(release.published_at)))) return 'missing or invalid publication time';
  if (release.url !== `${releases}/${release.id}`) return 'release self-URL differs from its repository or ID';
  return null;
}

function eligible(release) {
  return !release.draft && release.immutable && validReleaseTag(release.tag_name);
}

/** The first field of a release record `{ tag, id, assetId, digest }` that is malformed, as `{ field, cause }`, or null. */
export function receiptProblem(receipt) {
  if (!sameKeys(receipt, ['tag', 'id', 'assetId', 'digest'])) return { field: 'keys', cause: 'must be exactly tag, id, assetId and digest' };
  if (!validReleaseTag(receipt.tag)) return { field: 'tag', cause: 'must be a numbered release tag' };
  if (!positiveId(receipt.id)) return { field: 'id', cause: 'must be a positive safe integer' };
  if (!positiveId(receipt.assetId)) return { field: 'assetId', cause: 'must be a positive safe integer' };
  if (typeof receipt.digest !== 'string' || !DIGEST.test(receipt.digest)) return { field: 'digest', cause: 'must be sha256: followed by 64 lowercase hex digits' };
  return null;
}

export function validateReceipt(receipt) {
  if (receiptProblem(receipt) !== null) throw new Error('invalid release record; restore the manifest release record or supply --from TAG when no record exists');
  return receipt;
}

export function checkOwnership(manifest) {
  const owned = [...CUSTOMER_PATHS, ...CARRIED_PATHS, SETTINGS_PATH, MANIFEST_PATH].map(fold);
  for (const entry of manifest.entries) {
    const key = fold(entry.path);
    const parts = entry.path.split('/');
    if (parts.some((part) => [...part].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127) || /[<>:"|?*]/.test(part) || /[ .]$/.test(part) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) {
      throw new Error(`reserved release path ${JSON.stringify(entry.path)}`);
    }
    if (owned.some((path) => key === path || key.startsWith(`${path}/`) || path.startsWith(`${key}/`))) throw new Error(`customer-owned release path ${JSON.stringify(entry.path)}`);
    if (key === 'agents.md' ? entry.path !== 'AGENTS.md' || entry.region !== 'factory-shared' : 'region' in entry) throw new Error('AGENTS.md may only carry its shared region; no other region kind is supported');
  }
}

function parsePayload(bytes, tag, canonical) {
  const payload = parseJson(bytes, 'release payload');
  const format = isRecord(payload) ? payload.format : undefined;
  const keys = ['format', 'tag', 'renderer', 'decisions', 'requiredSettings', ...(format === 2 ? ['adoptable'] : []), 'manifest', 'files'];
  if (!sameKeys(payload, keys) || (format !== 1 && format !== 2) || payload.renderer !== 1) throw new Error('unsupported release format or renderer; use a newer Fabraik distribution');
  if (payload.tag !== tag || !Array.isArray(payload.decisions) || !payload.decisions.every((value) => typeof value === 'string' && value.trim().length > 0) || !Array.isArray(payload.requiredSettings) || new Set(payload.requiredSettings).size !== payload.requiredSettings.length || !payload.requiredSettings.every((value) => REQUIRABLE_SETTINGS.includes(value))) throw new Error('invalid release tag, decisions or required settings; use a newer Fabraik distribution');
  if (format === 2 && (!Array.isArray(payload.adoptable) || !payload.adoptable.every((value) => typeof value === 'string' && value.trim().length > 0))) throw new Error('invalid adoptable list; use a newer Fabraik distribution');
  if (!sameKeys(payload.manifest, ['canonical', 'entries']) || payload.manifest.canonical !== canonical) throw new Error('release manifest must name the requested canonical repository and entries');
  const manifest = parseManifest(JSON.stringify(payload.manifest), 'release manifest');
  checkOwnership(manifest);
  if (!Array.isArray(payload.files) || payload.files.length !== manifest.entries.length) throw new Error('release file set differs from its manifest');
  const files = new Map();
  let decodedSize = 0;
  for (const file of payload.files) {
    if (!sameKeys(file, ['path', 'base64']) || typeof file.path !== 'string' || typeof file.base64 !== 'string' || files.has(file.path) || !manifest.entries.some((entry) => entry.path === file.path)) throw new Error('invalid or duplicate release file');
    const data = Buffer.from(file.base64, 'base64');
    if (data.toString('base64') !== file.base64) throw new Error('release file is not canonical base64');
    decodedSize += data.length;
    if (decodedSize > MAX_BYTES) throw new Error('release payload exceeds the 64 MiB read limit');
    const entry = manifest.entries.find((candidate) => candidate.path === file.path);
    if (hash(data) !== entry.sha256) throw new Error(`release hash differs for ${JSON.stringify(file.path)}`);
    if ('region' in entry) {
      let text;
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(data); } catch { throw new Error('release shared region is not UTF-8'); }
      if ((text !== '' && !text.endsWith('\n')) || text.includes(REGION_START) || text.includes(REGION_END)) throw new Error('release region must contain only shared-region bytes, ending on a line boundary');
    }
    files.set(file.path, data);
  }
  return { manifest, files, decisions: payload.decisions, requiredSettings: payload.requiredSettings, adoptable: format === 2 ? payload.adoptable : null };
}

export function validAssetSize(size) {
  return Number.isSafeInteger(size) && size >= 1 && size <= MAX_BYTES;
}

export function parseReleaseAsset(bytes, tag, canonical = CANONICAL) {
  if (!validAssetSize(bytes.length)) throw new Error('release asset size is outside 1 byte to 64 MiB');
  requireReleaseRepository(canonical);
  return parsePayload(bytes, tag, canonical);
}

// Why a gh attestation call failed: its first stderr line, else the spawn code, else the exit status, else the message.
function attestationCause(error) {
  const line = String(error?.stderr ?? '').split('\n').find((text) => text.trim());
  if (line) return line.trim();
  if (typeof error?.code === 'string') return error.code === 'ENOENT' ? 'ENOENT; install GitHub CLI and run gh auth login' : error.code;
  if (typeof error?.status === 'number') return `gh exited with status ${error.status}${error.status === 4 ? '; run gh auth login' : ''}`;
  const message = String(error?.message ?? error).split('\n')[0].slice(0, 200);
  return error?.cause?.message ? `${message}: ${error.cause.message}` : message;
}

async function attest(exec, args, step) {
  try {
    return await exec(args);
  } catch (error) {
    throw new Error(`${step} attestation could not be verified (${attestationCause(error)})`, { cause: error });
  }
}

/** The commit the release attestation names for this tag, or an error when its output is not exactly that. */
function attestedCommit(output, tag, canonical) {
  let result;
  try { result = JSON.parse(output); } catch { /* reported below */ }
  const subjects = result?.verificationResult?.statement?.subject;
  const uri = `pkg:github/${canonical}@${tag}`;
  const commit = Array.isArray(subjects) ? subjects.find((subject) => subject?.uri === uri)?.digest?.sha1 : undefined;
  if (!isRecord(result) || typeof commit !== 'string' || !COMMIT.test(commit)) throw new Error('release verification output unreadable');
  return commit;
}

export async function loadRelease({ tag, exec, canonical = CANONICAL }) {
  if (!validReleaseTag(tag)) throw new Error('invalid numbered release tag');
  requireReleaseRepository(canonical);
  const repository = `github.com/${canonical}`;
  const commit = attestedCommit(await attest(exec, ['release', 'verify', tag, '--repo', repository, '--format', 'json'], `release ${tag}`), tag, canonical);
  const releases = releasesUrl(canonical);
  const signal = canonical === PUBLIC_CANONICAL ? AbortSignal.timeout(DEADLINE_MS) : undefined;
  const tagPath = `tags/${encodeURIComponent(tag)}`;
  const label = 'public release metadata';
  const release = signal
    ? parseJson(await readPublicBody(await publicApi(`${releases}/${tagPath}`, signal), MAX_BYTES, label), label)
    : JSON.parse(await api(exec, `releases/${tagPath}`));
  const problem = metadataProblem(release, releases);
  if (problem || !eligible(release) || release.tag_name !== tag) throw new Error(problem ?? 'release must be named, published, immutable and non-draft');
  if (!Array.isArray(release.assets)) throw new Error('release has no asset catalog');
  const assets = release.assets.filter((asset) => asset?.name === ASSET);
  const asset = assets[0];
  if (assets.length !== 1 || !positiveId(asset.id) || asset.state !== 'uploaded' || typeof asset.digest !== 'string' || !DIGEST.test(asset.digest) || !validAssetSize(asset.size)) throw new Error('release requires one uploaded fabraik-release.json with a SHA-256 digest and bounded size');
  const assetPath = `assets/${asset.id}`;
  const assetUrl = `${releases}/${assetPath}`;
  if (asset.url !== assetUrl) throw new Error('release asset self-URL differs from its repository or ID');
  const bytes = signal
    ? await readPublicAsset(assetUrl, asset.size, signal)
    : Buffer.from(await api(exec, `releases/${assetPath}`, ['-H', `Accept: ${ASSET_MEDIA}`]));
  if (bytes.length !== asset.size || bytes.length > MAX_BYTES || `sha256:${hash(bytes)}` !== asset.digest) throw new Error('release asset size or SHA-256 digest differs from canonical metadata');
  const folder = mkdtempSync(join(tmpdir(), 'fabraik-release-'));
  try {
    const file = join(folder, ASSET);
    writeFileSync(file, bytes, { mode: 0o600 });
    await attest(exec, ['release', 'verify-asset', tag, file, '--repo', repository], `release asset ${ASSET} of ${tag}`);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
  return { metadata: validateReceipt({ tag, id: release.id, assetId: asset.id, digest: asset.digest }), publishedAt: release.published_at, commit, ...parsePayload(bytes, tag, canonical) };
}

export async function listReleases({ exec, canonical = CANONICAL }) {
  requireReleaseRepository(canonical);
  const releases = releasesUrl(canonical);
  const pages = canonical === PUBLIC_CANONICAL
    ? await publicPages(releases, AbortSignal.timeout(DEADLINE_MS))
    : JSON.parse(await api(exec, `releases?per_page=${PAGE_SIZE}`, ['--paginate', '--slurp']));
  if (!Array.isArray(pages) || pages.length === 0 || !pages.every(Array.isArray)) throw new Error('release catalog is malformed or incomplete');
  const ids = new Set();
  const tags = new Set();
  const catalog = [];
  for (const release of pages.flat()) {
    const problem = metadataProblem(release, releases);
    if (problem) throw new Error(`release catalog: ${problem}`);
    if (ids.has(release.id)) throw new Error('release catalog has duplicate IDs');
    ids.add(release.id);
    if (!eligible(release)) continue;
    if (tags.has(release.tag_name)) throw new Error('release catalog has duplicate eligible tags');
    tags.add(release.tag_name);
    catalog.push({ tag: release.tag_name, id: release.id, publishedAt: release.published_at });
  }
  return catalog.sort((a, b) => Date.parse(a.publishedAt) - Date.parse(b.publishedAt) || a.id - b.id);
}

export const decisionLines = (release) => release.decisions.map((decision) => `decision: ${quote(decision)}`);

// Each skipped load makes its own release requests, anonymous and rate-limited per address for a public release.
const MAX_SKIPPED_RELEASES = 10;
// A detail safe to publish: an exit status or an error code, never a message, which can carry a path or gh's stderr.
function safeDiagnostic(error) {
  for (const value of [error, error?.cause]) if (Number.isSafeInteger(value?.status)) return `status ${value.status}`;
  for (const value of [error, error?.cause]) if (typeof value?.code === 'string' && /^[A-Z][A-Z0-9_]{0,39}$/.test(value.code)) return value.code;
  return undefined;
}
export async function adoptLines({ previous, next, from, to, exec }) {
  if (from === to && previous.metadata.id === next.metadata.id) return [];
  const own = (release) => release.adoptable === null
    ? [`adopt: ${release.metadata.tag}: none (release predates the list)`]
    : release.adoptable.length ? release.adoptable.map((entry) => `adopt: ${release.metadata.tag}: ${quote(entry)}`) : [`adopt: ${release.metadata.tag}: none`];
  const unavailable = (cause) => [`adopt: unavailable (${quote(cause)}); read the notes of each release in between`, ...own(next)];
  const failed = (stage, error) => { const diagnostic = safeDiagnostic(error); return diagnostic ? `${stage} (${diagnostic})` : stage; };
  if (from !== to) return unavailable(`the installed release is on ${from} and the new one on ${to}`);
  let catalog;
  try { catalog = await listReleases({ exec, canonical: to }); } catch (error) { return unavailable(failed(`the release catalog of ${to} could not be read`, error)); }
  // The match fabraik check uses: id, tag and publication time.
  const at = (release) => catalog.findIndex((row) => row.id === release.metadata.id && row.tag === release.metadata.tag && row.publishedAt === release.publishedAt);
  const start = at(previous);
  if (start < 0) return unavailable(`installed release ${previous.metadata.tag} is not in the release catalog as verified`);
  const end = at(next);
  if (end < 0) return unavailable(`release ${next.metadata.tag} is not in the release catalog as verified`);
  if (end < start) return unavailable(`release ${next.metadata.tag} was published before the installed release ${previous.metadata.tag}`);
  const skipped = catalog.slice(start + 1, end);
  if (skipped.length > MAX_SKIPPED_RELEASES) return unavailable(`${skipped.length} releases lie between ${previous.metadata.tag} and ${next.metadata.tag}, more than the ${MAX_SKIPPED_RELEASES} an update loads`);
  const lines = [];
  for (const row of skipped) {
    let release;
    try { release = await loadRelease({ tag: row.tag, exec, canonical: to }); } catch (error) { return unavailable(failed(`release ${row.tag} could not be loaded and verified`, error)); }
    if (release.metadata.id !== row.id || release.publishedAt !== row.publishedAt) return unavailable(`release ${row.tag} differs from its catalog entry`);
    for (const line of own(release)) lines.push(line);
  }
  return [...lines, ...own(next)];
}
