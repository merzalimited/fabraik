// The facts every page shows about the build it came from: the commit, the release it is or includes, and the published
// releases that have a site. They reach the site build as FABRAIK_DOCS_FACTS. This module imports nothing, so both the
// site config, which registers the release facts plugin below, and the browser bundle's source banner, release notice,
// footer and reference pages load it. The site's address and repository come from the profile, through the plugin below.
// The plugin name under which the site's pages read the facts as global data.
export const RELEASE_FACTS_PLUGIN = 'fabraik-release-facts';

const VARIABLE = 'FABRAIK_DOCS_FACTS';
const COMMIT = /^[0-9a-f]{40}$/;
// Characters a tag needs; the host name label and the page text take nothing else.
const SAFE_TAG = /^[A-Za-z0-9][A-Za-z0-9.-]*$/;
// The longest label a host name may hold.
const MAX_ALIAS = 63;

/** The host's branch alias of a release: lowercased, every other character than a letter or digit turned into `-`. */
export function releaseAlias(tag) {
  const alias = tag.toLowerCase().replace(/[^a-z0-9]/g, '-');
  if (alias.length > MAX_ALIAS) throw new Error(`release ${tag} gives an alias longer than ${MAX_ALIAS} characters, which no host name can hold`);
  return alias;
}

/** The address of a release's site: its alias in front of the host of the profile's `origin`. */
export function releaseOrigin(tag, origin) {
  return `https://${releaseAlias(tag)}.${new URL(origin).host}`;
}

const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const hasExactly = (value, keys) => isRecord(value) && Object.keys(value).sort().join(',') === [...keys].sort().join(',');
const isTag = (value) => typeof value === 'string' && SAFE_TAG.test(value);

/**
 * Checks the hand-off text and returns its facts. A release build is `{release: <tag>, latest: null}`; a main build is
 * `{release: null, latest: <tag> or null}`, each release site at its alias under `origin`; a local build is exactly
 * `{commit, release: null, latest: null, releases: [], local: true}`. A main build may also hold `sites: false`, which
 * says it lists and links no release site. Throws naming FABRAIK_DOCS_FACTS for anything
 * else, including no text.
 */
export function parseFacts(text, origin) {
  const refuse = (reason) => {
    throw new Error(`${VARIABLE} ${reason}; the docs build sets it, so run npm --prefix docs-site run docs:build`);
  };
  if (typeof text !== 'string') refuse('is not set');
  let facts;
  try {
    facts = JSON.parse(text);
  } catch (error) {
    refuse(`is not JSON: ${/** @type {Error} */ (error).message}`);
  }
  const local = isRecord(facts) && 'local' in facts;
  const noSites = isRecord(facts) && 'sites' in facts;
  const keys = ['commit', 'release', 'latest', 'releases'];
  if (local) keys.push('local');
  if (noSites) keys.push('sites');
  if (!hasExactly(facts, keys)) {
    refuse('must hold exactly commit, release, latest and releases, local in a local build and sites in a main build');
  }
  if (typeof facts.commit !== 'string' || !COMMIT.test(facts.commit)) refuse('commit must be a full 40-character commit hash');
  if (local) {
    if (noSites) refuse('a local build holds no sites');
    if (facts.local !== true || facts.release !== null || facts.latest !== null || !Array.isArray(facts.releases) || facts.releases.length > 0) {
      refuse('a local build must hold local true, no release, no latest and no releases');
    }
    return facts;
  }
  const releaseBuild = isTag(facts.release) && facts.latest === null;
  const mainBuild = facts.release === null && (facts.latest === null || isTag(facts.latest));
  if (!releaseBuild && !mainBuild) refuse('must name a release and no latest, or no release and a latest release or null');
  if (noSites && (facts.sites !== false || !mainBuild)) refuse('may hold sites only as false in a main build');
  if (!Array.isArray(facts.releases)) refuse('releases must be a list');
  for (const release of facts.releases) {
    if (!hasExactly(release, ['tag', 'commit', 'origin']) || !isTag(release.tag) || typeof release.commit !== 'string' || !COMMIT.test(release.commit)) {
      refuse('releases must each hold a tag, its full commit hash and its origin');
    }
    if (release.origin !== releaseOrigin(release.tag, origin)) refuse(`release ${release.tag} must have the origin ${releaseOrigin(release.tag, origin)}`);
  }
  return facts;
}

// The id of the Releases menu, which the release notice links to.
export const RELEASE_MENU_ID = 'release-menu';
const NO_RELEASE_SITE = 'No release has its own documentation site yet.';
const RELEASE_SITES_OFF = 'Release sites are not published with this site.';

function identity(local, release, latest, atLatest) {
  if (local) return ['Local build of this checkout, based on commit ', '. Uncommitted changes show here but not in source links.'];
  if (release !== null) return [`Release ${release}, built from commit `, '.'];
  if (latest === null) return ['Main branch, built from commit ', ', before any published release.'];
  if (atLatest) return [`Main branch at release ${latest}, built from commit `, '.'];
  return ['Main branch, built from commit ', `, newer than its newest published release, ${latest}.`];
}

// A local or main build's notice: what the site describes, then the menu that links each release site, or that none has
// one. A local build links no hosted site, so it has no menu to point to.
function notice(local, latest, atLatest, hasSites, sites) {
  if (local) return { before: 'This local build reads no published release, so it links no release site or hosted page.', link: null, after: '' };
  if (latest === null) return { before: 'This site describes the main branch, which has no published release yet.', link: null, after: '' };
  const describes = atLatest
    ? `This site describes the main branch at its newest published release, ${latest}.`
    : `This site describes the main branch, which is newer than its newest published release, ${latest}.`;
  if (!sites) return { before: `${describes} ${RELEASE_SITES_OFF}`, link: null, after: '' };
  if (!hasSites) return { before: `${describes} ${NO_RELEASE_SITE}`, link: null, after: '' };
  return { before: `${describes} `, link: { text: 'The Releases menu', href: `#${RELEASE_MENU_ID}` }, after: ' lists each release that has its own documentation site.' };
}

/**
 * The release facts plugin's global data, validated by parseFacts before the plugin publishes it.
 * @typedef {Parameters<typeof displayFacts>[0]} ReleaseFacts
 */

/**
 * What every page shows: the identity sentence around the commit link, a local or main build's release notice, the
 * release menu with its empty-state sentence, which a local build leaves empty, and where the repository's files are
 * linked.
 */
export function displayFacts({ commit, release, latest, releases, local = false, sites = true, origin, repository }) {
  const link = { text: commit.slice(0, 12), href: `https://github.com/${repository}/commit/${commit}` };
  // A release built from this commit always has a site entry, since this tree holds docs-site/build.mjs and its profile.
  const atLatest = releases.some((site) => site.tag === latest && site.commit === commit);
  const [before, after] = identity(local, release, latest, atLatest);
  return {
    before,
    commit: link,
    after,
    notice: release === null ? notice(local, latest, atLatest, releases.length > 0, sites) : null,
    menu: local ? [] : [
      { label: 'Main branch', href: `${origin}/`, current: release === null },
      ...(sites ? releases : []).map(({ tag, origin }) => ({ label: tag, href: `${origin}/`, current: tag === release })),
    ],
    menuEmpty: !local && !sites ? RELEASE_SITES_OFF : !local && releases.length === 0 ? NO_RELEASE_SITE : null,
    // A release site links its sources at its tag; any other build at the commit it was built from.
    sources: `https://github.com/${repository}/blob/${release ?? commit}/`,
  };
}

/**
 * A Docusaurus plugin that checks FABRAIK_DOCS_FACTS against the site's address and hands the facts, with that address
 * as `origin` and the profile's `repository`, to the pages as its global data.
 */
export function releaseFactsPlugin(context, { repository }) {
  const origin = context.siteConfig.url;
  return {
    name: RELEASE_FACTS_PLUGIN,
    async loadContent() {
      return parseFacts(process.env.FABRAIK_DOCS_FACTS, origin);
    },
    async contentLoaded({ content, actions: { setGlobalData } }) {
      setGlobalData({ ...content, origin, repository });
    },
  };
}
