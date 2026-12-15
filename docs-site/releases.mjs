// Works out a build's facts from the tree and the release catalog: a tag counts as a release only when the host
// publishes it, and as a site release only when its tree holds a site build that this repository builds (`siteRoute`) and the profile does not record it without a site. A local build reads no catalog, so its
// facts hold its commit alone. Also works out which site releases the host has no site for yet.
import { releaseOrigin } from './build-facts.mjs';

const SITE_BUILD = 'docs-site/build.mjs';
const SOURCE_SITE_BUILD = `src/${SITE_BUILD}`;
const SITE_PROFILE = '.agents/docs-site.json';
const LEGACY_SITE_BUILD = 'site/build.mjs';
// What the inventory keeps of a deployment: a branch that could name a release, at a full commit.
const DEPLOYED_BRANCH = /^[A-Za-z0-9.-]+$/;
const COMMIT = /^[0-9a-f]{40}$/;

const RELEASE_TAG = /^v?\d+\.\d+\.\d+(?:-[A-Za-z0-9][A-Za-z0-9.-]*)?$/;
const PUBLISHED_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const positiveId = (value) => Number.isSafeInteger(value) && value > 0;

export function validReleaseTag(tag) {
  return typeof tag === 'string' && RELEASE_TAG.test(tag);
}

function metadataProblem(release) {
  if (!isRecord(release) || !positiveId(release.id) || typeof release.tag_name !== 'string' ||
      typeof release.draft !== 'boolean' || typeof release.immutable !== 'boolean' || typeof release.prerelease !== 'boolean') return 'malformed release metadata';
  if (!release.draft && (typeof release.published_at !== 'string' || !PUBLISHED_AT.test(release.published_at) || !Number.isFinite(Date.parse(release.published_at)))) return 'missing or invalid publication time';
  return null;
}

// The canonical repository's release tooling runs only there, so a site built in any other repository reads its own
// releases here: same call, same checks, same order.
/** The tags of `repository`'s published, immutable releases, oldest first. */
export async function readPublishedTags({ exec, repository }) {
  const pages = JSON.parse(await exec([
    'api', `repos/${repository}/releases?per_page=100`, '--hostname', 'github.com', '--method', 'GET', '-H', 'X-GitHub-Api-Version: 2026-03-10', '--paginate', '--slurp',
  ]));
  if (!Array.isArray(pages) || pages.length === 0 || !pages.every(Array.isArray)) throw new Error('release catalog is malformed or incomplete');
  const ids = new Set();
  const tags = new Set();
  const catalog = [];
  for (const release of pages.flat()) {
    const problem = metadataProblem(release);
    if (problem) throw new Error(`release catalog: ${problem}`);
    if (ids.has(release.id)) throw new Error('release catalog has duplicate IDs');
    ids.add(release.id);
    if (release.draft || !release.immutable || !validReleaseTag(release.tag_name)) continue;
    if (tags.has(release.tag_name)) throw new Error('release catalog has duplicate eligible tags');
    tags.add(release.tag_name);
    catalog.push(release);
  }
  return catalog.sort((a, b) => Date.parse(a.published_at) - Date.parse(b.published_at) || a.id - b.id).map(({ tag_name: tag }) => tag);
}

/** The published tags a workflow hands over in FABRAIK_DOCS_PUBLISHED: a JSON list of distinct release tags. */
export function parsePublished(text) {
  let tags;
  try {
    tags = JSON.parse(text);
  } catch (error) {
    throw new Error(`FABRAIK_DOCS_PUBLISHED is not JSON: ${/** @type {Error} */ (error).message}`);
  }
  if (!Array.isArray(tags) || !tags.every(validReleaseTag) || new Set(tags).size !== tags.length) {
    throw new Error('FABRAIK_DOCS_PUBLISHED must be a JSON list of distinct release tags');
  }
  return tags;
}

/**
 * The site releases without a site at their own commit. `deployedText` is DEPLOYED, the inventory's JSON list of
 * `{branch, commit}` preview sites, which also holds sites that are not releases. Throws naming DEPLOYED for any other
 * shape.
 */
export function missingReleases(releases, deployedText) {
  let deployed;
  try {
    deployed = JSON.parse(deployedText);
  } catch (error) {
    throw new Error(`DEPLOYED is not JSON: ${/** @type {Error} */ (error).message}`);
  }
  const isSite = (site) => typeof site === 'object' && site !== null && Object.keys(site).sort().join(',') === 'branch,commit' &&
    typeof site.branch === 'string' && DEPLOYED_BRANCH.test(site.branch) && typeof site.commit === 'string' && COMMIT.test(site.commit);
  if (!Array.isArray(deployed) || !deployed.every(isSite)) {
    throw new Error('DEPLOYED must be a JSON list of {branch, commit} sites, each at a full commit hash');
  }
  return releases.filter(({ tag, commit }) => !deployed.some((site) => site.branch === tag && site.commit === commit));
}

/**
 * How the tree of `tag` builds its site: `'delivered'` where it holds docs-site/build.mjs and the repository's own site
 * profile, and null where it holds no site this repository builds. Two more routes exist only where `inCanonical` is set:
 * `'source'` where it holds that profile and its site build only under src/, and `'legacy'` where it holds the original
 * site/build.mjs. `output(...args)` runs the version control tool in the repository and returns its trimmed output.
 * @type {(site: { output: (...args: string[]) => Promise<string>, tag: string, inCanonical: boolean }) => Promise<'delivered' | 'source' | 'legacy' | null>}
 */
export async function siteRoute({ output, tag, inCanonical }) {
  const holds = async (file) => (await output('ls-tree', '--name-only', tag, file)) === file;
  if (await holds(SITE_BUILD)) return (await holds(SITE_PROFILE)) ? 'delivered' : null;
  if (!inCanonical) return null;
  if ((await holds(SOURCE_SITE_BUILD)) && (await holds(SITE_PROFILE))) return 'source';
  return (await holds(LEGACY_SITE_BUILD)) ? 'legacy' : null;
}

/**
 * The facts of a local build of HEAD, which reads no release catalog and no tag: its commit, and no release.
 * @type {(facts: { exec: (args: string[]) => string | Promise<string> }) => Promise<{ commit: string, release: null, latest: null, releases: [], local: true }>}
 */
export async function readLocalFacts({ exec }) {
  return { commit: (await exec(['rev-parse', 'HEAD'])).trim(), release: null, latest: null, releases: [], local: true };
}

/**
 * Whether a build lists and links its release sites: FABRAIK_DOCS_RELEASE_SITES is unset (true) or `none` (false) on a
 * main build, and a release build takes no value. Throws naming the variable for anything else.
 * @type {(value: string | undefined, release: string | undefined) => boolean}
 */
export function releaseSitesSetting(value, release) {
  if (value === undefined) return true;
  if (value === 'none' && release === undefined) return false;
  throw new Error(`FABRAIK_DOCS_RELEASE_SITES must be none or unset, and a release build takes no value, not ${JSON.stringify(value)}`);
}

/**
 * The facts of the build of HEAD. `exec(args)` runs the version control tool in the tree and returns its output;
 * `release` names the release being built, or is undefined for a main build; `published` lists the published tags;
 * `origin` is the profile's site address, which each release site's address extends. `canonical` names the repository the
 * shared files come from and `repository` this one; only the canonical repository's own history holds source-only and legacy site builds.
 * Refuses a shallow clone, a published release whose tag the clone lacks, a release that is not a published tag at HEAD,
 * and, where release sites are published, two site releases sharing one alias. A tag in `withoutSite` (the profile's releases without a site) is no site release. With `sites` false, the facts add `sites: false` and the build lists no
 * release site, though `releases` stays complete.
 * @type {(facts: { exec: (args: string[]) => string | Promise<string>, release?: string, published: string[], origin: string, canonical: string, repository: string, sites?: boolean, withoutSite?: { tag: string, reason: string }[] }) => Promise<{ commit: string, release: string | null, latest: string | null, releases: { tag: string, commit: string, origin: string }[], sites?: false }>}
 */
export async function readReleaseFacts({ exec, release, published, origin, canonical, repository, sites = true, withoutSite = [] }) {
  const output = async (...args) => (await exec(args)).trim();
  if ((await output('rev-parse', '--is-shallow-repository')) !== 'false') {
    throw new Error('the clone is shallow, so its release tags are incomplete; fetch the full history and tags first');
  }
  const localTags = (await output('tag', '--list')).split('\n').filter(Boolean);
  const unfetched = published.filter((tag) => !localTags.includes(tag));
  if (unfetched.length > 0) {
    throw new Error(`published releases missing from this clone's tags: ${unfetched.join(', ')}; fetch tags (git fetch --tags) and build again`);
  }
  const head = await output('rev-parse', 'HEAD');
  // Newest version first; the `-` suffix sorts a prerelease before its release.
  const merged = (await output('-c', 'versionsort.suffix=-', 'tag', '--merged', 'HEAD', '--sort=-v:refname')).split('\n').filter(Boolean);
  const kept = merged.filter((tag) => published.includes(tag));
  const commits = new Map();
  for (const tag of kept) commits.set(tag, await output('rev-parse', `${tag}^{commit}`));

  if (release !== undefined) {
    if (!kept.includes(release)) throw new Error(`${release} is not a published release merged into HEAD`);
    if (commits.get(release) !== head) throw new Error(`${release} is at ${commits.get(release)}, not at HEAD ${head}`);
  }

  const releases = [];
  const aliases = new Map();
  for (const tag of kept) {
    if (withoutSite.some((entry) => entry.tag === tag)) continue;
    if ((await siteRoute({ output, tag, inCanonical: canonical === repository })) === null) continue;
    const siteOrigin = releaseOrigin(tag, origin);
    if (sites && aliases.has(siteOrigin)) throw new Error(`releases ${aliases.get(siteOrigin)} and ${tag} share the site address ${siteOrigin}`);
    aliases.set(siteOrigin, tag);
    releases.push({ tag, commit: commits.get(tag), origin: siteOrigin });
  }
  return {
    commit: head,
    release: release ?? null,
    latest: release === undefined ? kept[0] ?? null : null,
    releases,
    ...(sites ? {} : { sites: false }),
  };
}
