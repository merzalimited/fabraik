import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { gzipSync } from 'node:zlib';
import { Parser } from 'htmlparser2';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';
import { blankFencedBlocks } from './doc-lint.mjs';
import { listReleases } from './fabraik-release.mjs';
import { gitEnvironment } from './factory-sync.mjs';
import { runSampleGit } from '../integration/init-fixture.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const RELEASES = [
  { tag: 'v0.13.0', commit: '1'.repeat(40), origin: 'https://v0-13-0.fabraik-docs.pages.dev' },
  { tag: 'v0.12.0', commit: '3'.repeat(40), origin: 'https://v0-12-0.fabraik-docs.pages.dev' },
];
// A main build's facts; the hash's first twelve characters recur nowhere else in it, so a wrong cut shows.
const BUILD_FACTS = { commit: '0123456789abcdeffedcba98765432100f1e2d3c', release: null, latest: 'v0.13.0', releases: RELEASES };
// Fabraik's own site and repository, as its profile names them.
const SITE = { origin: 'https://fabraik-docs.pages.dev', repository: 'zaingulel/fabraik' };
// Another repository's, with release origins and links written out by hand.
const WIDGETS = { origin: 'https://widgets-docs.example.org', repository: 'octocat/widgets' };
const WIDGET_RELEASES = [
  { tag: 'v0.13.0', commit: '1'.repeat(40), origin: 'https://v0-13-0.widgets-docs.example.org' },
  { tag: 'v0.12.0', commit: '3'.repeat(40), origin: 'https://v0-12-0.widgets-docs.example.org' },
];
const hex = (digit) => digit.repeat(40);
// Newest version first, as the tag listing sorts; v0.12.1 is tagged but never published, v0.11.1 predates the site.
// `files` lists which of the probed site paths the tag's tree holds. With PUBLISHED, the site releases are RELEASES.
const TAGGED = [
  { tag: 'v0.13.0', commit: hex('1'), files: ['site/build.mjs'] },
  { tag: 'v0.12.1', commit: hex('2'), files: ['site/build.mjs'] },
  { tag: 'v0.12.0', commit: hex('3'), files: ['site/build.mjs'] },
  { tag: 'v0.11.1', commit: hex('4'), files: [] },
];
const PUBLISHED = ['v0.13.0', 'v0.12.0', 'v0.11.1'];

const SITE_PROBES = ['docs-site/build.mjs', 'src/docs-site/build.mjs', '.agents/docs-site.json', 'site/build.mjs'];

// `exec(args)` runs the version control tool in the tree and returns its stdout. These are the only calls answered,
// each in exactly this argument form; any other call throws.
function versionControl({ head, tags, shallow = false }) {
  const call = (...args) => JSON.stringify(args);
  const answers = new Map([
    [call('rev-parse', '--is-shallow-repository'), `${shallow}\n`],
    [call('rev-parse', 'HEAD'), `${head}\n`],
    [call('-c', 'versionsort.suffix=-', 'tag', '--merged', 'HEAD', '--sort=-v:refname'), tags.map(({ tag }) => `${tag}\n`).join('')],
    [call('tag', '--list'), tags.map(({ tag }) => `${tag}\n`).join('')],
    ...tags.flatMap(({ tag, commit, files }) => [
      [call('rev-parse', `${tag}^{commit}`), `${commit}\n`],
      ...SITE_PROBES.map((file) => [call('ls-tree', '--name-only', tag, file), files.includes(file) ? `${file}\n` : '']),
    ]),
  ]);
  return (args) => {
    const key = JSON.stringify(args);
    if (!answers.has(key)) throw new Error(`unexpected version control call ${key}`);
    return answers.get(key);
  };
}

test('release facts refuse a missing or malformed hand-off', async (t) => {
  const { releaseFactsPlugin } = await import('../../docs-site/build-facts.mjs');
  const inherited = process.env.FABRAIK_DOCS_FACTS;
  t.after(() => {
    if (inherited === undefined) delete process.env.FABRAIK_DOCS_FACTS;
    else process.env.FABRAIK_DOCS_FACTS = inherited;
  });
  for (const facts of [null, '{']) {
    if (facts === null) delete process.env.FABRAIK_DOCS_FACTS;
    else process.env.FABRAIK_DOCS_FACTS = facts;
    await assert.rejects(async () => releaseFactsPlugin({ siteConfig: { url: SITE.origin } }, SITE).loadContent(),
      facts === null ? /so run npm --prefix docs-site run docs:build$/ : /FABRAIK_DOCS_FACTS/, `site plugin with facts ${facts}`);
  }
  const loaded = async ({ origin, repository }, facts) => {
    process.env.FABRAIK_DOCS_FACTS = JSON.stringify(facts);
    const plugin = releaseFactsPlugin({ siteConfig: { url: origin } }, { repository });
    const content = await plugin.loadContent();
    const globalData = [];
    await plugin.contentLoaded({ content, actions: { setGlobalData: (data) => globalData.push(data) } });
    return { content, globalData };
  };
  const fabraik = await loaded(SITE, BUILD_FACTS);
  assert.deepEqual(fabraik.content, BUILD_FACTS);
  assert.deepEqual(fabraik.globalData, [{ ...BUILD_FACTS, origin: 'https://fabraik-docs.pages.dev', repository: 'zaingulel/fabraik' }],
    'the checked facts, the site address and the repository become the site global data');
  const widgets = { ...BUILD_FACTS, releases: WIDGET_RELEASES };
  assert.deepEqual((await loaded(WIDGETS, widgets)).globalData,
    [{ ...widgets, origin: 'https://widgets-docs.example.org', repository: 'octocat/widgets' }]);
  process.env.FABRAIK_DOCS_FACTS = JSON.stringify(BUILD_FACTS);
  await assert.rejects(async () => releaseFactsPlugin({ siteConfig: { url: WIDGETS.origin } }, WIDGETS).loadContent(), /v0\.13\.0 must have the origin https:\/\/v0-13-0\.widgets-docs\.example\.org/,
    'release origins from another site are refused');
});

test('release facts name the release and commit of a build and refuse what they cannot prove', async () => {
  const { displayFacts, parseFacts, releaseAlias, releaseOrigin } = await import('../../docs-site/build-facts.mjs');
  const { parsePublished, readPublishedTags, readReleaseFacts } = await import('../../docs-site/releases.mjs');
  const mainBuild = { commit: hex('5'), release: null, latest: 'v0.13.0', releases: RELEASES };
  const releaseBuild = { commit: hex('1'), release: 'v0.13.0', latest: null, releases: RELEASES };

  const producedMain = await readReleaseFacts({ exec: versionControl({ head: hex('5'), tags: TAGGED }), published: PUBLISHED, origin: SITE.origin, canonical: SITE.repository, repository: SITE.repository });
  assert.deepEqual(producedMain, mainBuild);
  const producedRelease = await readReleaseFacts({ exec: versionControl({ head: hex('1'), tags: TAGGED }), release: 'v0.13.0', published: PUBLISHED, origin: SITE.origin, canonical: SITE.repository, repository: SITE.repository });
  assert.deepEqual(producedRelease, releaseBuild);
  assert.deepEqual(parseFacts(JSON.stringify(producedMain), SITE.origin), mainBuild);
  assert.deepEqual(parseFacts(JSON.stringify(producedRelease), SITE.origin), releaseBuild);
  assert.throws(() => parseFacts(JSON.stringify({ ...mainBuild, release: 'v0.13.0' }), SITE.origin), Error, 'a main build cannot carry a release');
  assert.throws(() => parseFacts(JSON.stringify({ ...releaseBuild, latest: 'v0.13.0' }), SITE.origin), Error, 'a release build cannot carry a latest');
  const widgetsMain = await readReleaseFacts({ exec: versionControl({ head: hex('5'), tags: TAGGED }), published: PUBLISHED, origin: WIDGETS.origin, canonical: SITE.repository, repository: SITE.repository });
  assert.deepEqual(widgetsMain, { ...mainBuild, releases: WIDGET_RELEASES }, 'release origins extend the profile\'s site address');
  assert.deepEqual(parseFacts(JSON.stringify(widgetsMain), WIDGETS.origin), widgetsMain);
  assert.throws(() => parseFacts(JSON.stringify(widgetsMain), SITE.origin), /release v0\.13\.0 must have the origin https:\/\/v0-13-0\.fabraik-docs\.pages\.dev/,
    'release origins of another site are refused');
  assert.throws(() => parseFacts(JSON.stringify({ ...mainBuild, releases: [{ ...RELEASES[0], commit: [RELEASES[0].commit] }, RELEASES[1]] }), SITE.origin), /FABRAIK_DOCS_FACTS/,
    'a release commit in a list');

  const refused = (options, expected, message) => assert.rejects(async () => readReleaseFacts({ origin: SITE.origin, canonical: SITE.repository, repository: SITE.repository, ...options }), expected, message);
  await refused({ exec: versionControl({ head: hex('5'), tags: TAGGED, shallow: true }), published: PUBLISHED }, /shallow/i, 'a shallow clone');
  await refused({ exec: versionControl({ head: hex('2'), tags: TAGGED }), release: 'v0.12.1', published: PUBLISHED }, /v0\.12\.1/, 'a tagged release never published');
  await refused({ exec: versionControl({ head: hex('5'), tags: TAGGED }), release: 'v0.12.0', published: PUBLISHED }, /v0\.12\.0/, 'a release that is not HEAD');
  await refused({ exec: versionControl({ head: hex('5'), tags: TAGGED }), published: ['v0.14.0', ...PUBLISHED] },
    (error) => error.message.includes('v0.14.0') && /fetch/i.test(error.message), 'a published release whose tag the clone lacks');
  await refused({
    exec: versionControl({ head: hex('5'), tags: [{ tag: 'v1.0.0-a.b', commit: hex('6'), files: ['site/build.mjs'] }, { tag: 'v1.0.0-a-b', commit: hex('7'), files: ['site/build.mjs'] }] }),
    published: ['v1.0.0-a.b', 'v1.0.0-a-b'],
  }, (error) => error.message.includes('v1.0.0-a.b') && error.message.includes('v1.0.0-a-b'), 'two releases with one alias');

  assert.equal(releaseAlias('v0.13.0'), 'v0-13-0');
  assert.equal(releaseAlias('v1.0.0-RC.1'), 'v1-0-0-rc-1');
  assert.equal(releaseOrigin('v0.13.0', SITE.origin), 'https://v0-13-0.fabraik-docs.pages.dev');
  assert.equal(releaseOrigin('v0.13.0', WIDGETS.origin), 'https://v0-13-0.widgets-docs.example.org');
  const longest = `v1.0.0-${'a'.repeat(56)}`;
  assert.equal(releaseAlias(longest), `v1-0-0-${'a'.repeat(56)}`, 'an alias of 63 characters is a host name label');
  assert.throws(() => releaseAlias(`${longest}a`), Error, 'an alias above 63 characters is refused');

  const commit = BUILD_FACTS.commit;
  const shown = (facts, { identity, notice, menu, menuEmpty, sources }) => {
    const display = displayFacts({ ...facts, ...SITE });
    assert.equal(display.before + display.commit.text + display.after, identity);
    assert.deepEqual(display.commit, { text: '0123456789ab', href: `https://github.com/zaingulel/fabraik/commit/${commit}` });
    assert.deepEqual(display.notice, notice, identity);
    assert.deepEqual(display.menu, menu, identity);
    assert.equal(display.menuEmpty, menuEmpty, identity);
    assert.equal(display.sources, sources, identity);
  };
  const main = { label: 'Main branch', href: 'https://fabraik-docs.pages.dev/', current: true };
  const entries = (current) => [
    { ...main, current: current === 'Main branch' },
    { label: 'v0.13.0', href: 'https://v0-13-0.fabraik-docs.pages.dev/', current: current === 'v0.13.0' },
    { label: 'v0.12.0', href: 'https://v0-12-0.fabraik-docs.pages.dev/', current: current === 'v0.12.0' },
  ];
  const menuLink = { text: 'The Releases menu', href: '#release-menu' };
  const listed = ' lists each release that has its own documentation site.';
  const none = 'No release has its own documentation site yet.';
  shown({ commit, release: 'v0.13.0', latest: null, releases: RELEASES }, {
    identity: 'Release v0.13.0, built from commit 0123456789ab.', notice: null, menu: entries('v0.13.0'), menuEmpty: null, sources: 'https://github.com/zaingulel/fabraik/blob/v0.13.0/',
  });
  shown({ commit, release: null, latest: 'v0.13.0', releases: RELEASES }, {
    identity: 'Main branch, built from commit 0123456789ab, newer than its newest published release, v0.13.0.',
    notice: { before: 'This site describes the main branch, which is newer than its newest published release, v0.13.0. ', link: menuLink, after: listed },
    menu: entries('Main branch'), menuEmpty: null, sources: `https://github.com/zaingulel/fabraik/blob/${commit}/`,
  });
  // v0.13.0's site was built from this very commit, as when main's tip is the release just published.
  shown({ commit, release: null, latest: 'v0.13.0', releases: [{ ...RELEASES[0], commit }, RELEASES[1]] }, {
    identity: 'Main branch at release v0.13.0, built from commit 0123456789ab.',
    notice: { before: 'This site describes the main branch at its newest published release, v0.13.0. ', link: menuLink, after: listed },
    menu: entries('Main branch'), menuEmpty: null, sources: `https://github.com/zaingulel/fabraik/blob/${commit}/`,
  });
  // v0.11.1 predates the site, so no release has one.
  shown({ commit, release: null, latest: 'v0.11.1', releases: [] }, {
    identity: 'Main branch, built from commit 0123456789ab, newer than its newest published release, v0.11.1.',
    notice: { before: `This site describes the main branch, which is newer than its newest published release, v0.11.1. ${none}`, link: null, after: '' },
    menu: [main], menuEmpty: none, sources: `https://github.com/zaingulel/fabraik/blob/${commit}/`,
  });
  shown({ commit, release: null, latest: null, releases: [] }, {
    identity: 'Main branch, built from commit 0123456789ab, before any published release.',
    notice: { before: 'This site describes the main branch, which has no published release yet.', link: null, after: '' },
    menu: [main], menuEmpty: none, sources: `https://github.com/zaingulel/fabraik/blob/${commit}/`,
  });

  // The same widgets site from the same facts, with its links written out by hand.
  const widgetsDisplay = displayFacts({ commit, release: null, latest: 'v0.13.0', releases: WIDGET_RELEASES, ...WIDGETS });
  assert.deepEqual(widgetsDisplay.commit, { text: '0123456789ab', href: `https://github.com/octocat/widgets/commit/${commit}` });
  assert.equal(widgetsDisplay.sources, `https://github.com/octocat/widgets/blob/${commit}/`);
  assert.deepEqual(widgetsDisplay.menu, [
    { label: 'Main branch', href: 'https://widgets-docs.example.org/', current: true },
    { label: 'v0.13.0', href: 'https://v0-13-0.widgets-docs.example.org/', current: false },
    { label: 'v0.12.0', href: 'https://v0-12-0.widgets-docs.example.org/', current: false },
  ]);
  assert.equal(displayFacts({ commit: hex('1'), release: 'v0.13.0', latest: null, releases: WIDGET_RELEASES, ...WIDGETS }).sources,
    'https://github.com/octocat/widgets/blob/v0.13.0/', 'a release site links its sources at its tag');

  // Catalog records carry every field the catalog read checks; only the published, immutable release counts. The site's
  // copy of the read and listReleases, the release tooling's own, answer the same catalogs alike, errors included.
  const record = (id, tag, draft, immutable, publishedAt = '2026-11-01T10:00:00Z') => ({
    id, url: `https://api.github.com/repos/zaingulel/fabraik/releases/${id}`, tag_name: tag, draft, immutable, prerelease: false, published_at: draft ? null : publishedAt,
  });
  const good = record(1, 'v0.13.0', false, true);
  const pages = (...records) => JSON.stringify([records]);
  const catalogs = [
    ['drafts and mutable releases are skipped', pages(record(3, 'v0.14.0', true, false), record(2, 'v0.13.1', false, false), good)],
    ['oldest first by publication, then id, skipping a tag that is no release', JSON.stringify([
      [record(5, 'v0.12.0', false, true, '2026-11-02T10:00:00Z'), record(4, 'v0.11.0', false, true)],
      [record(2, 'v0.10.1', false, true), record(3, 'not-a-release', false, true)],
    ])],
    ['duplicate id', pages(good, { ...good, tag_name: 'v0.12.0' })],
    ['duplicate eligible tag', pages(good, record(2, 'v0.13.0', false, true))],
    ['malformed record', pages(good, { id: 2 })],
    ['bad published_at', pages(good, record(2, 'v0.12.0', false, true, '2026-13-45T10:00:00Z'))],
    ['published_at that is no time', pages(good, record(2, 'v0.12.0', false, true, 'yesterday'))],
    ['empty pages', '[]'],
    ['no pages', '{}'],
  ];
  const outcome = async (reader, catalog) => {
    const calls = [];
    const result = await reader({ exec: (args) => { calls.push(args); return catalog; } }).then((tags) => ({ tags }), (error) => ({ error: error.message }));
    return { result, calls };
  };
  const siteRead = (options) => readPublishedTags({ ...options, repository: SITE.repository });
  const toolRead = async (options) => (await listReleases(options)).map(({ tag }) => tag);
  for (const [name, catalog] of catalogs) {
    assert.deepEqual(await outcome(siteRead, catalog), await outcome(toolRead, catalog), `the site's catalog read agrees with listReleases on: ${name}`);
  }
  assert.deepEqual((await outcome(siteRead, catalogs[0][1])).result, { tags: ['v0.13.0'] });
  assert.deepEqual((await outcome(siteRead, catalogs[1][1])).result, { tags: ['v0.10.1', 'v0.11.0', 'v0.12.0'] });
  const widgetRead = await outcome((options) => readPublishedTags({ ...options, repository: WIDGETS.repository }), catalogs[0][1]);
  assert.deepEqual(widgetRead.result, { tags: ['v0.13.0'] });
  assert.deepEqual(widgetRead.calls, [[
    'api', 'repos/octocat/widgets/releases?per_page=100', '--hostname', 'github.com', '--method', 'GET', '-H', 'X-GitHub-Api-Version: 2026-03-10', '--paginate', '--slurp',
  ]], 'the catalog is read from the profile\'s repository');

  assert.deepEqual(parsePublished('["v0.13.0","v0.12.0"]'), ['v0.13.0', 'v0.12.0']);
  for (const text of ['{}', '["v1"]', '["v0.13.0","v0.13.0"]', 'not json']) {
    assert.throws(() => parsePublished(text), /FABRAIK_DOCS_PUBLISHED/, text);
  }
});

test('ANTI-REGRESSION: a main build without release sites names its newest release and links no release site', async () => {
  const { displayFacts, parseFacts } = await import('../../docs-site/build-facts.mjs');
  const { readReleaseFacts, releaseSitesSetting } = await import('../../docs-site/releases.mjs');
  const off = 'Release sites are not published with this site.';

  const facts = await readReleaseFacts({ exec: versionControl({ head: hex('1'), tags: TAGGED }), published: PUBLISHED, origin: SITE.origin, canonical: SITE.repository, repository: SITE.repository, sites: false });
  assert.deepEqual(facts, { commit: hex('1'), release: null, latest: 'v0.13.0', releases: RELEASES, sites: false });
  assert.deepEqual(parseFacts(JSON.stringify(facts), SITE.origin), facts);

  const display = displayFacts({ ...facts, ...SITE });
  assert.equal(display.before, 'Main branch at release v0.13.0, built from commit ');
  assert.deepEqual(display.menu, [{ label: 'Main branch', href: `${SITE.origin}/`, current: true }]);
  assert.ok(display.notice);
  assert.equal(display.notice.link, null);
  assert.ok(display.notice.before.endsWith(off), display.notice.before);
  assert.equal(display.notice.after, '');
  assert.equal(display.menuEmpty, off);

  assert.equal(releaseSitesSetting(undefined, undefined), true);
  assert.equal(releaseSitesSetting('none', undefined), false);
  for (const [value, release] of [['None', undefined], ['', undefined], ['none', 'v0.13.0']]) {
    assert.throws(() => releaseSitesSetting(value, release), /FABRAIK_DOCS_RELEASE_SITES/, `${JSON.stringify(value)} with release ${release}`);
  }
  assert.throws(() => parseFacts(JSON.stringify({ ...facts, sites: true }), SITE.origin), /FABRAIK_DOCS_FACTS/, 'sites is only ever false');
  const releaseFacts = { commit: hex('1'), release: 'v0.13.0', latest: null, releases: RELEASES, sites: false };
  assert.throws(() => parseFacts(JSON.stringify(releaseFacts), SITE.origin), /FABRAIK_DOCS_FACTS/, 'a release build takes no sites key');
});

test('ANTI-REGRESSION: a main build without release sites builds when two releases would share one release site address', async () => {
  const { releaseOrigin } = await import('../../docs-site/build-facts.mjs');
  const { readReleaseFacts } = await import('../../docs-site/releases.mjs');
  const tags = [
    { tag: 'v1.2.3-RC.1', commit: hex('1'), files: ['site/build.mjs'] },
    { tag: 'v1.2.3-rc-1', commit: hex('2'), files: ['site/build.mjs'] },
  ];
  assert.equal(releaseOrigin(tags[0].tag, SITE.origin), releaseOrigin(tags[1].tag, SITE.origin), 'the two tags map to one release site address');
  const read = (sites) => readReleaseFacts({ exec: versionControl({ head: hex('5'), tags }), published: tags.map(({ tag }) => tag), origin: SITE.origin, canonical: SITE.repository, repository: SITE.repository, sites });

  const facts = await read(false);
  assert.equal(facts.latest, 'v1.2.3-RC.1');
  assert.equal(facts.sites, false);
  assert.deepEqual(facts.releases.map(({ tag }) => tag), ['v1.2.3-RC.1', 'v1.2.3-rc-1']);
  await assert.rejects(read(true), /share the site address/);
});

test('a local build reads no release catalog, keeps no release a tagged tree holds, and its pages link no hosted site', async () => {
  const { displayFacts, parseFacts } = await import('../../docs-site/build-facts.mjs');
  const { readLocalFacts } = await import('../../docs-site/releases.mjs');
  const localBuild = { commit: BUILD_FACTS.commit, release: null, latest: null, releases: [], local: true };

  assert.deepEqual(parseFacts(JSON.stringify(localBuild), SITE.origin), localBuild);
  for (const [change, reason] of /** @type {[object, string][]} */ ([
    [{ release: 'v0.13.0' }, 'a release'],
    [{ latest: 'v0.13.0' }, 'a latest release'],
    [{ releases: RELEASES }, 'a release site'],
    [{ local: false }, 'local false'],
    [{ commit: [BUILD_FACTS.commit] }, 'a commit in a list'],
  ])) {
    assert.throws(() => parseFacts(JSON.stringify({ ...localBuild, ...change }), SITE.origin), /FABRAIK_DOCS_FACTS/, `a local build with ${reason}`);
  }

  // The tree's tags include site-bearing releases, which a local build keeps none of.
  assert.deepEqual(await readLocalFacts({ exec: versionControl({ head: hex('5'), tags: TAGGED }) }),
    { commit: hex('5'), release: null, latest: null, releases: [], local: true });

  assert.deepEqual(displayFacts({ ...localBuild, ...WIDGETS }), {
    before: 'Local build of this checkout, based on commit ',
    commit: { text: '0123456789ab', href: `https://github.com/octocat/widgets/commit/${BUILD_FACTS.commit}` },
    after: '. Uncommitted changes show here but not in source links.',
    notice: { before: 'This local build reads no published release, so it links no release site or hosted page.', link: null, after: '' },
    menu: [],
    menuEmpty: null,
    sources: `https://github.com/octocat/widgets/blob/${BUILD_FACTS.commit}/`,
  });
});

// `buildReleases({ root, exec, published, deployed, origin, canonical, repository, withoutSite })` builds into `<root>/_releases`;
// `exec(file, args, { cwd, env })` runs git or npm and returns its standard output. The fake makes the worktree folder
// and, for the root route's `npm run docs:build`, the release's _site, or, for the site route's `npm --prefix docs-site
// run docs:build`, its docs-site/build.
/**
 * @param {import('node:test').TestContext} t
 * @param {Function} buildReleases
 * @param {{ deployed: string, tags?: typeof TAGGED, published?: string[], repository?: string, withoutSite?: { tag: string, reason: string }[], failing?: string }} options
 */
function runReleaseBuild(t, buildReleases, { deployed, tags = TAGGED, published = PUBLISHED, repository = SITE.repository, withoutSite, failing }) {
  const root = mkdtempSync(path.join(tmpdir(), 'fabraik-release-builds-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const calls = [];
  const facts = versionControl({ head: hex('5'), tags });
  const exec = (file, args, { cwd = root, env } = /** @type {{ cwd?: string, env?: Record<string, string> }} */ ({})) => {
    calls.push({ file, args, cwd, env });
    if (file === 'git' && args[0] === 'worktree') {
      if (args[1] === 'add') {
        const tree = path.resolve(cwd, args.at(-2));
        t.after(() => rmSync(tree, { recursive: true, force: true }));
        mkdirSync(tree, { recursive: true });
      }
      return '';
    }
    if (file === 'git') return facts(args);
    if (file === 'npm' && args.at(-1) === 'docs:build' && env?.FABRAIK_DOCS_RELEASE === failing) throw new Error(`docs:build failed for ${failing}`);
    if (file === 'npm' && args.join(' ') === 'run docs:build') {
      assert.ok(env, 'the build runs with an environment');
      mkdirSync(path.join(cwd, '_site'));
      writeFileSync(path.join(cwd, '_site/index.html'), `site of ${env.FABRAIK_DOCS_RELEASE}`);
    }
    if (file === 'npm' && args.join(' ') === '--prefix docs-site run docs:build') {
      assert.ok(env, 'the build runs with an environment');
      mkdirSync(path.join(cwd, 'docs-site/build'), { recursive: true });
      writeFileSync(path.join(cwd, 'docs-site/build/index.html'), `delivered site of ${env.FABRAIK_DOCS_RELEASE}`);
    }
    return '';
  };
  const building = buildReleases({ root, exec, published, deployed, origin: SITE.origin, canonical: SITE.repository, repository, withoutSite });
  return { root, calls, building };
}

// Each build step as [program, arguments, folder], an npm --prefix folded into the folder it names.
const releaseBuildSteps = (calls) => calls.filter(({ file, args }) => file === 'npm' || (args[0] === 'worktree' && args[1] === 'add'))
  .map(({ file, args, cwd }) => {
    const prefix = args.indexOf('--prefix');
    return prefix === -1 ? [file, args, cwd] : [file, args.toSpliced(prefix, 2), path.resolve(cwd, args[prefix + 1])];
  });

test('release builds skip deployed releases and refuse a hostile inventory', async (t) => {
  const { missingReleases } = await import('../../docs-site/releases.mjs');
  const { buildReleases } = await import('../../docs-site/build-releases.mjs');
  // DEPLOYED as the inventory writes it: v0.13.0 has its site, and the privacy probe's preview is not a release.
  const deployed = JSON.stringify([{ branch: 'v0.13.0', commit: hex('1') }, { branch: 'privacy-probe', commit: hex('b') }]);
  const [, unbuilt] = RELEASES;
  assert.deepEqual(missingReleases(RELEASES, deployed), [unbuilt]);
  assert.deepEqual(missingReleases(RELEASES, '[]'), RELEASES);
  assert.deepEqual(missingReleases(RELEASES, JSON.stringify([...JSON.parse(deployed), { branch: 'v0.12.0', commit: hex('a') }])),
    [unbuilt], 'a site built from another commit is not the release site');
  for (const text of [
    '', 'not json', '{}', '[null]', '["v0.13.0"]', '[{"branch":"v0.13.0"}]',
    JSON.stringify([{ branch: 'v0.13.0', commit: hex('1'), extra: true }]),
    JSON.stringify([{ branch: '', commit: hex('1') }]),
    JSON.stringify([{ branch: 'v0.13.0;touch injected', commit: hex('1') }]),
    JSON.stringify([{ branch: 'v0.13.0', commit: 'abc123' }]),
  ]) {
    assert.throws(() => missingReleases(RELEASES, text), /DEPLOYED/, text);
  }

  const { root, calls, building } = runReleaseBuild(t, buildReleases, { deployed });
  await building;
  const steps = releaseBuildSteps(calls);
  assert.ok(steps.length > 0, 'v0.12.0 is built');
  const [, worktreeArgs, worktreeCwd] = steps[0];
  const tree = path.resolve(worktreeCwd, worktreeArgs.at(-2));
  assert.deepEqual(steps, [
    ['git', ['worktree', 'add', '--detach', worktreeArgs.at(-2), 'v0.12.0'], worktreeCwd],
    ['npm', ['ci', '--ignore-scripts'], tree],
    ['npm', ['ci', '--ignore-scripts'], path.join(tree, 'site')],
    ['npm', ['run', 'docs:build'], tree],
  ], 'only v0.12.0 is built: v0.13.0 has its site, v0.12.1 is unpublished and v0.11.1 predates the site');
  const { env } = calls.find(({ args }) => args.join(' ') === 'run docs:build');
  assert.equal(env.FABRAIK_DOCS_RELEASE, 'v0.12.0');
  assert.deepEqual(JSON.parse(env.FABRAIK_DOCS_PUBLISHED), PUBLISHED, 'the release build reads the same published list');
  const releasesDir = path.join(root, '_releases');
  assert.deepEqual(readdirSync(releasesDir).sort(), ['built.txt', 'expected.txt', 'v0.12.0']);
  assert.equal(readFileSync(path.join(releasesDir, 'v0.12.0/index.html'), 'utf8'), 'site of v0.12.0');
  assert.equal(readFileSync(path.join(releasesDir, 'expected.txt'), 'utf8'), `v0.13.0 ${hex('1')} v0-13-0\nv0.12.0 ${hex('3')} v0-12-0\n`);
  assert.equal(readFileSync(path.join(releasesDir, 'built.txt'), 'utf8'), `v0.12.0 ${hex('3')} v0-12-0\n`);

  const hostile = runReleaseBuild(t, buildReleases, { deployed: JSON.stringify([{ branch: 'v0.13.0;touch injected', commit: hex('1') }]) });
  await assert.rejects(hostile.building, /DEPLOYED/);
  assert.deepEqual(releaseBuildSteps(hostile.calls), [], 'a hostile inventory builds nothing');
  assert.ok(!existsSync(path.join(hostile.root, '_releases/built.txt')), 'a hostile inventory writes no artifact list');
});

test('release builds keep the canonical site releases, skip a tag that carries the delivered site without its profile or a legacy site outside the canonical repository, and build a configured one with the site\'s own command', async (t) => {
  const { buildReleases } = await import('../../docs-site/build-releases.mjs');
  // v0.14.0 carries the delivered site without its profile; v0.15.0 carries both, so it is a configured site.
  const tags = [
    { tag: 'v0.15.0', commit: hex('6'), files: ['docs-site/build.mjs', '.agents/docs-site.json'] },
    { tag: 'v0.14.0', commit: hex('7'), files: ['docs-site/build.mjs'] },
    ...TAGGED,
  ];
  const published = ['v0.15.0', 'v0.14.0', ...PUBLISHED];
  const deployed = JSON.stringify([{ branch: 'v0.13.0', commit: hex('1') }]);
  const releasesDir = (root) => path.join(root, '_releases');

  const canonical = runReleaseBuild(t, buildReleases, { deployed, tags, published });
  await canonical.building;
  assert.equal(readFileSync(path.join(releasesDir(canonical.root), 'expected.txt'), 'utf8'),
    `v0.15.0 ${hex('6')} v0-15-0\nv0.13.0 ${hex('1')} v0-13-0\nv0.12.0 ${hex('3')} v0-12-0\n`,
    'v0.15.0 is a site release and v0.14.0, without a profile, is not');
  assert.equal(readFileSync(path.join(releasesDir(canonical.root), 'built.txt'), 'utf8'), `v0.15.0 ${hex('6')} v0-15-0\nv0.12.0 ${hex('3')} v0-12-0\n`);
  const steps = releaseBuildSteps(canonical.calls);
  const trees = steps.filter(([file]) => file === 'git').map(([, args, folder]) => path.resolve(folder, args.at(-2)));
  assert.equal(trees.length, 2, 'v0.15.0 and v0.12.0 are built');
  assert.deepEqual(steps, [
    ['git', ['worktree', 'add', '--detach', steps[0][1].at(-2), 'v0.15.0'], steps[0][2]],
    ['npm', ['ci', '--ignore-scripts'], path.join(trees[0], 'docs-site')],
    ['npm', ['run', 'docs:build'], path.join(trees[0], 'docs-site')],
    ['git', ['worktree', 'add', '--detach', steps[3][1].at(-2), 'v0.12.0'], steps[3][2]],
    ['npm', ['ci', '--ignore-scripts'], trees[1]],
    ['npm', ['ci', '--ignore-scripts'], path.join(trees[1], 'site')],
    ['npm', ['run', 'docs:build'], trees[1]],
  ], 'the configured v0.15.0 builds with the site\'s own two steps, and v0.12.0 keeps the root route');
  assert.equal(readFileSync(path.join(releasesDir(canonical.root), 'v0.15.0/index.html'), 'utf8'), 'delivered site of v0.15.0');
  assert.equal(readFileSync(path.join(releasesDir(canonical.root), 'v0.12.0/index.html'), 'utf8'), 'site of v0.12.0');

  const elsewhere = runReleaseBuild(t, buildReleases, { deployed, tags, published, repository: 'octocat/widgets' });
  await elsewhere.building;
  assert.equal(readFileSync(path.join(releasesDir(elsewhere.root), 'expected.txt'), 'utf8'), `v0.15.0 ${hex('6')} v0-15-0\n`,
    'outside the canonical repository the legacy site tags are no site releases');
});

// new behaviour: the canonical repository's tags may hold their site build only under src/, so such a tag composes its
// installed layout before the site's own two steps.
test('release builds give a source-only tag its own site', async (t) => {
  const { buildReleases } = await import('../../docs-site/build-releases.mjs');
  // v0.15.0 carries the source-only site without its profile; v0.14.0 carries both layouts, so it needs no composing.
  const tags = [
    { tag: 'v0.16.0', commit: hex('8'), files: ['src/docs-site/build.mjs', '.agents/docs-site.json'] },
    { tag: 'v0.15.0', commit: hex('6'), files: ['src/docs-site/build.mjs'] },
    { tag: 'v0.14.0', commit: hex('7'), files: ['docs-site/build.mjs', 'src/docs-site/build.mjs', '.agents/docs-site.json'] },
    ...TAGGED,
  ];
  const published = ['v0.16.0', 'v0.15.0', 'v0.14.0', ...PUBLISHED];
  const deployed = JSON.stringify([{ branch: 'v0.13.0', commit: hex('1') }, { branch: 'v0.12.0', commit: hex('3') }]);
  const list = (root, name) => readFileSync(path.join(root, '_releases', name), 'utf8');

  const { root: canonical, calls, building } = runReleaseBuild(t, buildReleases, { deployed, tags, published });
  await building;
  assert.equal(list(canonical, 'expected.txt'), `v0.16.0 ${hex('8')} v0-16-0\nv0.14.0 ${hex('7')} v0-14-0\nv0.13.0 ${hex('1')} v0-13-0\nv0.12.0 ${hex('3')} v0-12-0\n`,
    'v0.16.0 and v0.14.0 are site releases and v0.15.0, without a profile, is not');
  assert.equal(list(canonical, 'built.txt'), `v0.16.0 ${hex('8')} v0-16-0\nv0.14.0 ${hex('7')} v0-14-0\n`);
  const steps = releaseBuildSteps(calls);
  const trees = steps.filter(([file]) => file === 'git').map(([, args, folder]) => path.resolve(folder, args.at(-2)));
  assert.equal(trees.length, 2, 'v0.16.0 and v0.14.0 are built');
  assert.deepEqual(steps, [
    ['git', ['worktree', 'add', '--detach', trees[0], 'v0.16.0'], canonical],
    ['npm', ['run', 'compose'], trees[0]],
    ['npm', ['ci', '--ignore-scripts'], path.join(trees[0], 'docs-site')],
    ['npm', ['run', 'docs:build'], path.join(trees[0], 'docs-site')],
    ['git', ['worktree', 'add', '--detach', trees[1], 'v0.14.0'], canonical],
    ['npm', ['ci', '--ignore-scripts'], path.join(trees[1], 'docs-site')],
    ['npm', ['run', 'docs:build'], path.join(trees[1], 'docs-site')],
  ], 'v0.16.0 composes its tree before the site\'s own two steps, and v0.14.0 runs those two alone');
  assert.deepEqual(calls.find(({ args }) => args.at(-1) === 'docs:build').env,
    { ...process.env, FABRAIK_DOCS_RELEASE: 'v0.16.0', FABRAIK_DOCS_PUBLISHED: JSON.stringify(published) });
  assert.equal(list(canonical, 'v0.16.0/index.html'), 'delivered site of v0.16.0');
  assert.equal(list(canonical, 'v0.14.0/index.html'), 'delivered site of v0.14.0');

  const sourceOnly = tags.filter(({ tag }) => tag !== 'v0.14.0');
  const elsewhere = runReleaseBuild(t, buildReleases, { deployed, tags: sourceOnly, published: published.filter((tag) => tag !== 'v0.14.0'), repository: 'octocat/widgets' });
  await elsewhere.building;
  assert.deepEqual([list(elsewhere.root, 'expected.txt'), list(elsewhere.root, 'built.txt'), releaseBuildSteps(elsewhere.calls)], ['', '', []],
    'outside the canonical repository a source-only tag is no site release');

  // The route calls the script by name, so the name must reach the composer in the tree it builds.
  assert.equal(JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).scripts.compose, 'node scripts/gates/candidate.mjs here');
});

test('release builds leave out a release the profile records without a site: no build, no expected line and no Releases menu link', async (t) => {
  const { displayFacts } = await import('../../docs-site/build-facts.mjs');
  const { readReleaseFacts } = await import('../../docs-site/releases.mjs');
  const { buildReleases } = await import('../../docs-site/build-releases.mjs');
  const withoutSite = [{ tag: 'v0.12.0', reason: 'x' }];

  const options = { exec: versionControl({ head: hex('5'), tags: TAGGED }), published: PUBLISHED, origin: SITE.origin, canonical: SITE.repository, repository: SITE.repository, withoutSite };
  const facts = await readReleaseFacts(options);
  assert.deepEqual(facts.releases, [RELEASES[0]]);
  assert.equal(facts.latest, 'v0.13.0');
  const { menu } = displayFacts({ ...facts, ...SITE });
  assert.ok(!JSON.stringify(menu).includes('v0.12.0'), 'the menu links no site for v0.12.0');
  assert.ok(JSON.stringify(menu).includes('v0.13.0'), 'the menu keeps v0.13.0');

  const deployed = JSON.stringify([{ branch: 'v0.13.0', commit: hex('1') }]);
  const { root, calls, building } = runReleaseBuild(t, buildReleases, { deployed, withoutSite, failing: 'v0.12.0' });
  await building;
  assert.deepEqual(releaseBuildSteps(calls), [], 'v0.12.0 is not built');
  const releasesDir = path.join(root, '_releases');
  assert.equal(readFileSync(path.join(releasesDir, 'expected.txt'), 'utf8'), `v0.13.0 ${hex('1')} v0-13-0\n`);
  assert.equal(readFileSync(path.join(releasesDir, 'built.txt'), 'utf8'), '');
});

test('ANTI-REGRESSION: a release absent from the recorded list whose site build fails fails the release build', async (t) => {
  const { buildReleases } = await import('../../docs-site/build-releases.mjs');
  const { root, building } = runReleaseBuild(t, buildReleases, { deployed: '[]', withoutSite: [{ tag: 'v0.13.0', reason: 'x' }], failing: 'v0.12.0' });
  await assert.rejects(building, /docs:build failed for v0\.12\.0/);
  assert.ok(!existsSync(path.join(root, '_releases/expected.txt')), 'no expected list is written');
  assert.ok(!existsSync(path.join(root, '_releases/built.txt')), 'no built list is written');
});

// A valid profile, written out by hand from the profile's key table; the files and folders it names are made in the
// temporary root by `profileRoot`.
const SITE_PROFILE = {
  title: 'Example documentation',
  url: 'https://docs.example.org',
  repository: 'example-org/example.repo',
  brand: {
    folder: 'docs/brand',
    logo: { light: 'logo-on-light.svg', dark: 'logo-on-dark.svg' },
    icons: [
      { rel: 'icon', file: 'favicon.svg', type: 'image/svg+xml' },
      { rel: 'icon', file: 'favicon-32.png', type: 'image/png', sizes: '32x32' },
      { rel: 'apple-touch-icon', file: 'icon-180.png', sizes: '180x180' },
    ],
  },
  documents: ['README.md', 'docs/*.md', '.agents/skills/**/*.md'],
  sidebar: [
    { type: 'category', label: 'Start here', collapsed: false, items: ['README', { type: 'doc', id: 'docs/INSTALL', label: 'Install' }] },
    { type: 'category', label: 'Skills', items: [{ type: 'autogenerated', dirName: '.agents/skills' }] },
    { type: 'releaseNotes', dirName: 'docs/releases' },
    { type: 'unplaced', dirName: 'docs', label: 'Other documents' },
  ],
  agentsNoteGroups: ['Start here', 'Skills'],
};
const BRAND_FILES = ['logo-on-light.svg', 'logo-on-dark.svg', 'favicon.svg', 'favicon-32.png', 'icon-180.png'];
const PROFILE_ERROR = 'Cannot read .agents/docs-site.json: ';

// A temporary repository root holding a brand folder with the files `SITE_PROFILE` names and the folders its sidebar names.
function profileRoot(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'fabraik-profile-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(path.join(dir, 'docs/releases'), { recursive: true });
  mkdirSync(path.join(dir, 'docs/brand'));
  mkdirSync(path.join(dir, '.agents/skills'), { recursive: true });
  for (const file of BRAND_FILES) writeFileSync(path.join(dir, 'docs/brand', file), 'x');
  return dir;
}

const withBrand = (brand) => ({ ...SITE_PROFILE, brand: { ...SITE_PROFILE.brand, ...brand } });
const withoutKey = (key) => Object.fromEntries(Object.entries(SITE_PROFILE).filter(([name]) => name !== key));

// A refusal starts with the file's name and then the field it refuses, so the message says where to look.
const refusing = (field) => (error) => {
  assert.ok(error.message.startsWith(`${PROFILE_ERROR}${field}`), `"${error.message}" does not start with "${PROFILE_ERROR}${field}"`);
  return true;
};

test('site profile refuses a missing, malformed or hostile .agents/docs-site.json by field', async (t) => {
  const { PROFILE_PATH, brandHref, parseSiteProfile, readSiteProfile } = await import('../../docs-site/site-profile.mjs');
  assert.equal(PROFILE_PATH, '.agents/docs-site.json');
  assert.equal(brandHref('mark 1.svg'), '/mark%201.svg', 'a brand file name is one encoded path segment');
  assert.equal(brandHref('logo-on-light.svg'), '/logo-on-light.svg', 'a plain name is unchanged');
  const dir = profileRoot(t);
  const place = (text) => writeFileSync(path.join(dir, PROFILE_PATH), text);

  place(JSON.stringify(SITE_PROFILE));
  assert.deepEqual(readSiteProfile(dir), SITE_PROFILE);
  assert.deepEqual(parseSiteProfile(JSON.stringify(SITE_PROFILE)), SITE_PROFILE);
  const recorded = { ...SITE_PROFILE, releasesWithoutSite: [{ tag: 'v0.12.0', reason: 'x' }] };
  assert.deepEqual(parseSiteProfile(JSON.stringify(recorded)), recorded, 'a release recorded without a site round-trips');
  place(JSON.stringify(recorded));
  assert.deepEqual(readSiteProfile(dir), recorded);
  const { agentsNoteGroups: _workflowOnly, ...baseProductShaped } = SITE_PROFILE;
  const productShaped = { ...baseProductShaped, releasesWithoutSite: recorded.releasesWithoutSite };
  assert.throws(() => parseSiteProfile(JSON.stringify(productShaped), { product: true }), { message: 'Cannot read docs-site.json: releasesWithoutSite is not a key this file holds' },
    'a product profile holds no releasesWithoutSite');

  // Each refusal is asserted as the whole message.
  const withoutSite = (value) => JSON.stringify({ ...SITE_PROFILE, releasesWithoutSite: value });
  const whole = [
    ['a releasesWithoutSite that is not a list', withoutSite({}), 'releasesWithoutSite is not a list'],
    ['an entry that is not an object', withoutSite(['v0.12.0']), 'releasesWithoutSite[0] is not an object'],
    ['an entry with an unknown key', withoutSite([{ tag: 'v0.12.0', reason: 'x', url: 'https://x.org' }]), 'releasesWithoutSite[0].url is not a key this file holds'],
    ['an entry without a reason', withoutSite([{ tag: 'v0.12.0' }]), 'releasesWithoutSite[0].reason is missing'],
    ['a tag that is no release tag', withoutSite([{ tag: 'release-1', reason: 'x' }]), 'releasesWithoutSite[0].tag is not a release tag such as v1.2.3'],
    ['an empty reason', withoutSite([{ tag: 'v0.12.0', reason: '' }]), 'releasesWithoutSite[0].reason is not a non-empty string'],
    ['a blank reason', withoutSite([{ tag: 'v0.12.0', reason: ' \t\n' }]), 'releasesWithoutSite[0].reason is not a non-empty string'],
    ['the same release twice', withoutSite([{ tag: 'v0.12.0', reason: 'x' }, { tag: 'v0.12.0', reason: 'y' }]), 'releasesWithoutSite names the same release twice'],
  ];
  for (const [name, text, message] of whole) {
    assert.throws(() => parseSiteProfile(text), { message: `${PROFILE_ERROR}${message}` }, `parse refuses ${name}`);
    place(text);
    assert.throws(() => readSiteProfile(dir), { message: `${PROFILE_ERROR}${message}` }, `read refuses ${name}`);
  }

  // Refused by the shape and lexical rules alone, as the text read from the file.
  const lexical = [
    ['not JSON', '{"title": ', ''],
    ['an array', JSON.stringify([]), ''],
    ['an unknown key', JSON.stringify({ ...SITE_PROFILE, colour: 'red' }), 'colour'],
    ['a missing url', JSON.stringify(withoutKey('url')), 'url'],
    ['an http url', JSON.stringify({ ...SITE_PROFILE, url: 'http://x.org' }), 'url'],
    ['a url with a path', JSON.stringify({ ...SITE_PROFILE, url: 'https://x.org/docs' }), 'url'],
    ['a url with credentials', JSON.stringify({ ...SITE_PROFILE, url: 'https://u:p@x.org' }), 'url'],
    ['a repository of three parts', JSON.stringify({ ...SITE_PROFILE, repository: 'a/b/c' }), 'repository'],
    ['a repository that climbs', JSON.stringify({ ...SITE_PROFILE, repository: '../x' }), 'repository'],
    ['a brand folder that is ..', JSON.stringify(withBrand({ folder: '..' })), 'brand.folder'],
    ['an absolute brand folder', JSON.stringify(withBrand({ folder: '/abs' })), 'brand.folder'],
    ['a brand folder with a backslash', JSON.stringify(withBrand({ folder: 'a\\b' })), 'brand.folder'],
    ['a brand folder that climbs out', JSON.stringify(withBrand({ folder: 'docs/../..' })), 'brand.folder'],
    ['a brand folder that climbs and returns', JSON.stringify(withBrand({ folder: 'docs/../docs/brand' })), 'brand.folder'],
    ['a missing brand folder', JSON.stringify({ ...SITE_PROFILE, brand: { logo: SITE_PROFILE.brand.logo, icons: SITE_PROFILE.brand.icons } }), 'brand.folder'],
    ['a logo in a subfolder', JSON.stringify(withBrand({ logo: { ...SITE_PROFILE.brand.logo, light: 'x/y.svg' } })), 'brand.logo'],
    ['a logo name with a #', JSON.stringify(withBrand({ logo: { ...SITE_PROFILE.brand.logo, light: 'mark#1.svg' } })), 'brand.logo.light'],
    ['an icon name with a ?', JSON.stringify(withBrand({ icons: [{ rel: 'icon', file: 'favicon.svg?v=2' }] })), 'brand.icons[0].file'],
    ['a missing logo', JSON.stringify(withBrand({ logo: { dark: 'logo-on-dark.svg' } })), 'brand.logo'],
    ['an icon rel of stylesheet', JSON.stringify(withBrand({ icons: [{ rel: 'stylesheet', file: 'favicon.svg' }] })), 'brand.icons'],
    ['an icon size of 32', JSON.stringify(withBrand({ icons: [{ rel: 'icon', file: 'favicon-32.png', sizes: '32' }] })), 'brand.icons'],
    ['no documents', JSON.stringify({ ...SITE_PROFILE, documents: [] }), 'documents'],
    ['a document glob that climbs', JSON.stringify({ ...SITE_PROFILE, documents: ['../**'] }), 'documents'],
    ['an absolute document glob', JSON.stringify({ ...SITE_PROFILE, documents: ['/etc/*'] }), 'documents'],
    ['duplicate documents', JSON.stringify({ ...SITE_PROFILE, documents: ['docs/*.md', 'docs/*.md'] }), 'documents'],
    ['a sidebar that is not a list', JSON.stringify({ ...SITE_PROFILE, sidebar: {} }), 'sidebar'],
    ['release notes without a folder', JSON.stringify({ ...SITE_PROFILE, sidebar: [{ type: 'releaseNotes' }] }), 'sidebar'],
    ['release notes in a folder that climbs', JSON.stringify({ ...SITE_PROFILE, sidebar: [{ type: 'releaseNotes', dirName: '../x' }] }), 'sidebar'],
    ['unplaced documents without a label', JSON.stringify({ ...SITE_PROFILE, sidebar: [{ type: 'unplaced', dirName: 'docs' }] }), 'sidebar'],
    ['a duplicate note group', JSON.stringify({ ...SITE_PROFILE, agentsNoteGroups: ['Skills', 'Skills'] }), 'agentsNoteGroups'],
  ];
  for (const [name, text, field] of lexical) {
    assert.throws(() => parseSiteProfile(text), refusing(field), `parse refuses ${name}`);
    place(text);
    assert.throws(() => readSiteProfile(dir), refusing(field), `read refuses ${name}`);
  }

  // Refused only by what is on disk.
  rmSync(path.join(dir, PROFILE_PATH));
  assert.throws(() => readSiteProfile(dir), (error) => error instanceof Error && refusing('')(error) && error.message.includes(PROFILE_PATH), 'read refuses an absent file by its name');
  place(JSON.stringify(withBrand({ folder: 'docs/missing' })));
  assert.throws(() => readSiteProfile(dir), refusing('brand.folder'), 'read refuses an absent brand folder');
  place(JSON.stringify(withBrand({ logo: { ...SITE_PROFILE.brand.logo, light: 'absent.svg' } })));
  assert.throws(() => readSiteProfile(dir), refusing('brand.logo'), 'read refuses a logo that is not a file in the folder');

  // A folder that is a link to a folder outside the root is refused by its real path.
  const outside = mkdtempSync(path.join(tmpdir(), 'fabraik-outside-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  for (const file of BRAND_FILES) writeFileSync(path.join(outside, file), 'x');
  symlinkSync(outside, path.join(dir, 'docs/linked'), 'junction');
  place(JSON.stringify(withBrand({ folder: 'docs/linked' })));
  assert.throws(() => readSiteProfile(dir), refusing('brand.folder'), 'read refuses a brand folder that links outside the root');
});

test('navbar title names the logo link independently of either theme image', async () => {
  const config = await canonicalConfig();
  assert.equal(Reflect.get(config.themeConfig.navbar, 'title'), 'Fabraik documentation');
  assert.ok(!config.themeConfig.navbar.logo.alt);
});

test('navbar title stays visually hidden and available to assistive technology', () => {
  const site = cssRules(readFileSync(path.join(root, 'src/docs-site/src/css/custom.css'), 'utf8'));
  const rule = site.find(([selectors]) => selectors.includes('.navbar__brand > .navbar__title'));
  assert.ok(rule, 'the navbar title has a visually hidden rule');
  const body = rule[1];
  assert.match(body, /(?:^|;)\s*position\s*:\s*absolute\s*(?:!\s*important\s*)?(?:;|$)/i, 'the title is positioned outside layout');
  assert.match(body, /(?:^|;)\s*clip-path\s*:\s*inset\(\s*50%\s*\)\s*(?:!\s*important\s*)?(?:;|$)/i, 'the title is visually clipped');
  assert.doesNotMatch(body, /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse)|content-visibility\s*:\s*hidden)\s*(?:!\s*important\s*)?(?:;|$)/i, 'the title remains available to assistive technology');
});

// The public user documents, written out by hand: the site renders these and nothing else but the stable release notes.
const PUBLIC_DOCUMENTS = [
  'README.md',
  'GLOSSARY.md',
  'docs/GETTING-STARTED.md',
  'docs/INSTALL.md',
  'docs/INSTALL-CHECK.md',
  'docs/INSTALL-DOC-ROUTE.md',
  'docs/INSTALL-DOCS-SITE.md',
  'docs/INSTALL-EVIDENCE.md',
  'docs/INSTALL-HOME-CHIEF.md',
  'docs/INSTALL-INIT-REFERENCE.md',
  'docs/INSTALL-ISSUE-TYPES.md',
  'docs/INSTALL-QUEUE-PANEL.md',
  'docs/INSTALL-RELEASE-REFERENCE.md',
  'docs/INSTALL-RUNTIME-TRUST.md',
  'docs/INSTALL-SETTINGS-REFERENCE.md',
  'docs/INSTALL-SETUP.md',
  'docs/INSTALL-UPDATE.md',
  'docs/INSTALL-WORKFLOW.md',
  'docs/QUEUE-PANEL.md',
  'workflow/AI-WORKFLOW.md',
  'workflow/AI-WORKFLOW-board.md',
  'workflow/AI-WORKFLOW-enforcement.md',
  'workflow/AI-WORKFLOW-evidence.md',
  'workflow/AI-WORKFLOW-job.md',
  'workflow/AI-WORKFLOW-runtimes.md',
  'workflow/AI-WORKFLOW-seats.md',
  'docs-site/fabraik-reference/what-ships.mdx',
  'docs-site/fabraik-reference/seat-models.mdx',
  'docs-site/fabraik-reference/settings-keys.mdx',
];
// The stable release notes from v0.20.0 are published; the patterns match digits only, so no prerelease note matches.
const PUBLISHED_RELEASE_PATTERNS = ['docs/releases/v0.[2-9][0-9].[0-9].md', 'docs/releases/v0.[2-9][0-9].[0-9][0-9].md'];
const PUBLIC_DOCUMENT_PATTERNS = [...PUBLIC_DOCUMENTS, ...PUBLISHED_RELEASE_PATTERNS];

// The release notes on disk named after a stable release from v0.20.0, newest first, by numeric comparison.
function publishedReleaseNotes() {
  const stable = readdirSync(path.join(root, 'docs/releases'))
    .flatMap((file) => {
      const match = /^v(\d+)\.(\d+)\.(\d+)\.md$/.exec(file);
      return match ? [{ file: `docs/releases/${file}`, version: match.slice(1).map(Number) }] : [];
    })
    .filter(({ version: [major, minor] }) => major > 0 || minor >= 20);
  return stable
    .sort((a, b) => b.version[0] - a.version[0] || b.version[1] - a.version[1] || b.version[2] - a.version[2])
    .map(({ file }) => file);
}

test('site config keeps strict link checks and renders each skill once', async () => {
  const config = await canonicalConfig();
  const sitePackage = JSON.parse(readFileSync(path.join(root, 'docs-site/package.json'), 'utf8'));
  const presetOptions = config.presets[0][1];
  const { include, exclude } = presetOptions.docs;

  assert.equal(config.onBrokenLinks, 'throw');
  assert.equal(config.onBrokenAnchors, 'throw');
  assert.equal(config.markdown.hooks.onBrokenMarkdownLinks, 'throw');
  assert.equal(config.markdown.format, 'detect');
  assert.equal(config.markdown.mermaid, true);
  assert.ok(config.themes.includes('@docusaurus/theme-mermaid'));
  assert.deepEqual(config.staticDirectories, ['../docs/brand']);
  assert.equal(presetOptions.pages, false);
  assert.equal(Reflect.get(config, 'trailingSlash'), undefined);

  assert.deepEqual([...include].sort(), [...PUBLIC_DOCUMENT_PATTERNS].sort(), 'include selects exactly the public documents and the stable release note patterns');
  assert.ok(include.every((pattern) => !pattern.includes('.claude/skills')), 'each skill renders from .agents/skills only');
  for (const pattern of ['**/_*.{js,jsx,ts,tsx,md,mdx}', '**/_*/**']) {
    assert.ok(exclude.includes(pattern), `exclude holds ${pattern}`);
  }

  const parse = (frontMatter, filePath = 'docs/x.md') => config.markdown.parseFrontMatter({ filePath, fileContent: '', defaultParseFrontMatter: async () => ({ frontMatter }) });
  assert.deepEqual((await parse({ tags: 'a, b', title: 't' })).frontMatter, { title: 't' });
  assert.deepEqual((await parse({ tags: ['a'], title: 't' })).frontMatter, { title: 't' });
  assert.deepEqual((await parse({}, path.join(root, '.github/pull_request_template.md'))).frontMatter, { title: 'Pull request template' }, 'the template, which carries no front matter, is titled by the site');
  assert.deepEqual((await parse({})).frontMatter, {}, 'another file without front matter stays untitled');

  assert.equal(sitePackage.scripts.build, 'docusaurus build');

  // The brand files are served from docs/brand, so each icon and logo path names a file there.
  const { logo } = config.themeConfig.navbar;
  for (const brandPath of [...config.headTags.map((tag) => tag.attributes.href), logo.src, logo.srcDark]) {
    assert.ok(existsSync(path.join(root, 'docs/brand', brandPath.replace(/^\//, ''))), `${brandPath} is a file in docs/brand`);
  }

  // The diagrams follow the colour mode and set their text in the design system's text font.
  const designSystem = fromMarkdown(readFileSync(path.join(root, 'docs/DESIGN-SYSTEM.md'), 'utf8'), { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
  const tokenRows = [];
  const collectRows = (node) => (node.type === 'tableRow' ? tokenRows.push(node) : node.children?.forEach(collectRows));
  collectRows(designSystem);
  const fontText = tokenRows.find((row) => row.children[0].children[0]?.value === 'font-text').children[1].children[0].value;
  assert.deepEqual(config.themeConfig.mermaid.theme, { light: 'neutral', dark: 'dark' });
  assert.equal(config.themeConfig.mermaid.options.fontFamily, fontText);

  const reference = config.themeConfig.navbar.items.find((item) => item.label === 'Reference');
  assert.equal(reference?.type, 'dropdown', 'the navbar has a Reference dropdown');
  assert.ok(reference.items);
  assert.deepEqual(reference.items.map((item) => item.to), ['/reference/what-ships', '/reference/seat-models', '/reference/settings-keys']);

  assert.ok(config.themeConfig.navbar.items.some((item) => item.type === 'search'), 'the navbar has the search item');
  const loaded = (entries, key) => entries.map((entry) => (typeof entry === 'string' ? entry : entry[key]));
  assert.ok(loaded(config.scripts ?? [], 'src').includes('/pagefind/pagefind-component-ui.js'), 'the site loads the Pagefind component script');
  assert.ok(loaded(config.stylesheets ?? [], 'href').includes('/pagefind/pagefind-component-ui.css'), 'the site loads the Pagefind component stylesheet');
});

test('markdown preprocessor gives the vendored pr skill diagram its text equivalent on that page only', async () => {
  const config = await canonicalConfig();
  const prPath = path.join(root, '.agents/skills/pr/SKILL.md');
  const prContent = readFileSync(prPath, 'utf8');
  const preprocess = (filePath, fileContent) => config.markdown.preprocessor({ filePath, fileContent });

  const withText = prContent
    .replace(
      'sequenceDiagram\n',
      'sequenceDiagram\n'
        + '    accTitle: Example sequence diagram: a command from the user to the daemon\n'
        + '    accDescr: The user chooses a command in the UI, the UI sends the expanded prompt to the daemon, and the daemon streams the result back to the UI.\n',
    )
    .replace(
      '    Daemon-->>UI: stream result\n```\n',
      '    Daemon-->>UI: stream result\n```\n\n'
        + 'In words: the user chooses a command in the UI, the UI sends the expanded prompt to the daemon, and the daemon streams the result back to the UI.\n',
    );
  assert.notEqual(withText, prContent);
  assert.equal(preprocess(prPath, prContent), withText);

  const upstreamPath = path.join(root, '.agents/upstream/mattpocock-skills/pr/SKILL.md');
  const upstreamContent = readFileSync(upstreamPath, 'utf8');
  assert.equal(upstreamContent, prContent);
  assert.equal(preprocess(upstreamPath, upstreamContent), upstreamContent);

  assert.throws(
    () => preprocess(prPath, prContent.replace('stream result', 'return result')),
    (error) => error instanceof Error && error.message.includes('.agents/skills/pr/SKILL.md'),
  );
});

// The markup the preprocessor wraps each template comment's guidance in, written out here rather than imported.
const templateGuidanceOpen = '<div class="template-guidance" role="note">\n<p class="template-guidance-label">Guidance, hidden on GitHub</p>\n\n';
const templateGuidanceClose = '\n\n</div>\n';

test('markdown preprocessor shows the pull request template comment guidance on that page only', async () => {
  const { config, rendered } = await siteRenderedSet();
  const preprocess = (filePath, fileContent) => config.markdown.preprocessor({ filePath, fileContent });
  const templatePath = path.join(root, '.github/pull_request_template.md');

  const fixture = '<!-- One line. -->\n\n## Merge Danger\n\n<!-- Two\n\n~~~text\nReview: x\n~~~\n\n| Field | Value |\n|---|---|\n| a | b |\n-->\nUndo:\n';
  assert.equal(
    preprocess(templatePath, fixture),
    templateGuidanceOpen + 'One line.' + templateGuidanceClose + '\n\n## Merge Danger\n\n' + templateGuidanceOpen + 'Two\n\n~~~text\nReview: x\n~~~\n\n| Field | Value |\n|---|---|\n| a | b |' + templateGuidanceClose + '\nUndo:\n',
  );
  assert.equal(preprocess(path.join(root, 'docs/x.md'), fixture), fixture);

  const output = preprocess(templatePath, readFileSync(templatePath, 'utf8'));
  assert.equal(output.split(templateGuidanceOpen).length - 1, 10, 'each of the template\'s ten comments is shown');
  assert.ok(!output.includes('<!--') && !output.includes('-->'), 'no comment opener or closer remains');
  const danger = output.indexOf('## Merge Danger');
  const answers = output.indexOf('The two answers the review tier was chosen from');
  const undo = output.indexOf('\nUndo:');
  assert.ok(danger !== -1 && danger < answers && answers < undo, 'the Merge Danger guidance stays in its place');
  const reviewStart = output.indexOf('## Review\n');
  const slot = output.indexOf('\nReview: tier= rounds=');
  assert.ok(reviewStart !== -1 && slot !== -1, 'the Review section and its slot line are found');
  const positions = [
    'title="Review line, base form"',
    'title="Review line, add-on form"',
    '| `deferred` |',
    '| `greptile_true` |',
    'did not look, never that it found the change clean.',
  ].map((needle) => output.indexOf(needle, reviewStart));
  assert.ok(positions.every((position) => position !== -1 && position < slot), 'the Review guidance lies before the slot line');
  assert.ok(output.lastIndexOf(templateGuidanceClose, slot) > Math.max(...positions), 'a guidance block closes before the slot line');

  for (const file of rendered.filter((name) => name !== '.github/pull_request_template.md' && name !== '.agents/skills/pr/SKILL.md')) {
    const content = readFileSync(path.join(root, file), 'utf8');
    assert.equal(preprocess(path.join(root, file), content), content, `${file} is returned unchanged`);
  }
});

test('markdown preprocessor refuses a pull request template comment it cannot show', async () => {
  const { config } = await siteRenderedSet();
  const templatePath = path.join(root, '.github/pull_request_template.md');
  for (const fileContent of ['## Summary\n\n<!-- never closed\n', '## Summary\n\nText <!-- inline --> more\n', '<!-- first\n\n## Summary\n\n<!-- second -->\n']) {
    assert.throws(
      () => config.markdown.preprocessor({ filePath: templatePath, fileContent }),
      (error) => error instanceof Error && error.message.includes('.github/pull_request_template.md'),
    );
  }
});

test('markdown preprocessor leaves comments inside fenced code blocks as code', async () => {
  const { config } = await siteRenderedSet();
  const templatePath = path.join(root, '.github/pull_request_template.md');
  const fences = '```md\n<!-- example comment -->\n```\n\n~~~\n<!-- unclosed example\n~~~\n';
  const fileContent = `<!-- Outer guidance. -->\n\n${fences}`;
  assert.equal(
    config.markdown.preprocessor({ filePath: templatePath, fileContent }),
    `${templateGuidanceOpen}Outer guidance.${templateGuidanceClose}\n\n${fences}`,
  );
});

test('markdown preprocessor closes a fenced code block on a longer closing fence', async () => {
  const { config } = await siteRenderedSet();
  const templatePath = path.join(root, '.github/pull_request_template.md');
  const fence = '````md\n<!-- example -->\n`````\n';
  const fileContent = `<!-- First guidance. -->\n\n${fence}\n\n<!-- Second guidance. -->\n`;
  assert.equal(
    config.markdown.preprocessor({ filePath: templatePath, fileContent }),
    `${templateGuidanceOpen}First guidance.${templateGuidanceClose}\n\n${fence}\n\n${templateGuidanceOpen}Second guidance.${templateGuidanceClose}\n`,
  );
});

// Three pages and the 404 page: the sitemap and the index list the three.
/** @param {import('node:test').TestContext} t */
const outputFolder = (t) => {
  const page = '<html lang="en"><body><p>page</p></body></html>';
  const outDir = mkdtempSync(path.join(tmpdir(), 'fabraik-search-'));
  t.after(() => rmSync(outDir, { recursive: true, force: true }));
  mkdirSync(path.join(outDir, 'reference'));
  for (const file of ['index.html', 'guide.html', 'reference/page.html', '404.html']) writeFileSync(path.join(outDir, file), page);
  writeFileSync(path.join(outDir, 'style.css'), 'body {}');
  return outDir;
};

// Pagefind 1.6.0 writes one record per page: a gzip of `pagefind_dcd` then the page's JSON, whose first anchor is the
// titled opening marker.
/** @param {object[]} [anchors] */
const pageRecord = (url, title, anchors = [{ element: 'span', id: 'pageTop', text: '', title, location: 0 }]) =>
  ({ url, content: 'page', word_count: 1, filters: {}, meta: { title }, anchors });
const pageRecords = () => [pageRecord('/', 'Home'), pageRecord('/guide/', 'Guide'), pageRecord('/reference/page/', 'Page')];
const recordBytes = (text) => gzipSync(Buffer.from(text));

// The Pagefind Node API: createIndex gives { index, errors }; index.addDirectory gives { page_count, errors }, the count
// of HTML files it read (the 404 page among them: the body filter applies when the index is built); index.writeFiles
// gives { outputPath, errors } and writes pagefind-entry.json, which holds the count of pages indexed.
/** @param {{ entry?: string, errors?: string[], records?: (object | Buffer)[] }} options */
const fakePagefind = ({ entry, errors = [], records = pageRecords() }) => {
  /** @type {{ createIndex: { forceLanguage?: string }[], addDirectory: object[], writeFiles: object[] }} */
  const calls = { createIndex: [], addDirectory: [], writeFiles: [] };
  const index = {
    addDirectory: async (options) => {
      calls.addDirectory.push(options);
      return { page_count: 4, errors };
    },
    writeFiles: async (options) => {
      calls.writeFiles.push(options);
      if (entry !== undefined) {
        mkdirSync(path.join(options.outputPath, 'fragment'), { recursive: true });
        writeFileSync(path.join(options.outputPath, 'pagefind-entry.json'), entry);
        records.forEach((record, i) => {
          const bytes = Buffer.isBuffer(record) ? record : recordBytes(`pagefind_dcd${JSON.stringify(record)}`);
          writeFileSync(path.join(options.outputPath, 'fragment', `en_${i}.pf_fragment`), bytes);
        });
      }
      return { outputPath: options.outputPath, errors: [] };
    },
  };
  const createIndex = async (config) => {
    calls.createIndex.push(config);
    return { index, errors: [] };
  };
  const loadPagefind = async () => ({ createIndex });
  return { calls, loadPagefind };
};
const counted = (pages) => JSON.stringify({ version: '1.6.0', languages: { en: { hash: 'en_0', wasm: 'en', page_count: pages } } });

test('search index refuses errors and pages it left out', async (t) => {
  const { buildSearchIndex } = await import('../../docs-site/search.mjs');

  const goodDir = outputFolder(t);
  const good = fakePagefind({ entry: counted(3) });
  await buildSearchIndex({ outDir: goodDir, loadPagefind: good.loadPagefind });
  assert.equal(good.calls.createIndex.length, 1);
  assert.equal(good.calls.createIndex[0].forceLanguage, 'en', 'the index is one language');
  assert.deepEqual(good.calls.addDirectory, [{ path: goodDir }]);
  assert.deepEqual(good.calls.writeFiles, [{ outputPath: path.join(goodDir, 'pagefind') }], 'the index is written under the output folder');

  const short = fakePagefind({ entry: counted(2) });
  await assert.rejects(buildSearchIndex({ outDir: outputFolder(t), loadPagefind: short.loadPagefind }),
    (error) => error instanceof Error && /\b2\b/.test(error.message) && /\b3\b/.test(error.message), 'a page left out names both counts');

  const unreadable = {
    'no entry file': undefined,
    'invalid JSON': '{',
    'a null entry': 'null',
    'no English language': JSON.stringify({ languages: {} }),
    'a count that is text': counted('3'),
    'a negative count': counted(-1),
    'a fractional count': counted(2.5),
  };
  for (const [name, entry] of Object.entries(unreadable)) {
    const run = fakePagefind({ entry });
    await assert.rejects(buildSearchIndex({ outDir: outputFolder(t), loadPagefind: run.loadPagefind }),
      (error) => error instanceof Error && error.message.includes('pagefind-entry.json'), `${name} names the entry file`);
  }

  const failing = fakePagefind({ entry: counted(3), errors: ['parse failure'] });
  await assert.rejects(buildSearchIndex({ outDir: outputFolder(t), loadPagefind: failing.loadPagefind }),
    (error) => error instanceof Error && error.message.includes('parse failure'), 'a Pagefind error is named');
  assert.equal(failing.calls.writeFiles.length, 0, 'a Pagefind error writes no index');
});

test('search index refuses a Pagefind that creates no index without an error', async (t) => {
  const { buildSearchIndex } = await import('../../docs-site/search.mjs');
  const loadPagefind = async () => ({ createIndex: async () => ({ errors: [] }) });
  await assert.rejects(buildSearchIndex({ outDir: outputFolder(t), loadPagefind }),
    (error) => error instanceof Error && error.message === 'search index: Pagefind created no index and reported no error');
});

test('search index refuses a page whose opening text has no section', async (t) => {
  const { buildSearchIndex } = await import('../../docs-site/search.mjs');
  const withGuide = (guide) => [pageRecord('/', 'Home'), guide, pageRecord('/reference/page/', 'Page')];
  const marker = { element: 'span', id: 'pageTop', text: '', title: 'Guide', location: 0 };
  const build = (records) => buildSearchIndex({ outDir: outputFolder(t), loadPagefind: fakePagefind({ entry: counted(3), records }).loadPagefind });

  await build(pageRecords());

  const withoutSection = {
    'a first section that is not the opening marker': [{ element: 'h2', id: 'setup', text: 'Setup', title: 'Setup', location: 0 }],
    'an opening marker that is not at the start': [{ ...marker, location: 4 }],
    'an opening marker with an empty title': [{ ...marker, title: '' }],
    'an opening marker with no title': [{ element: 'span', id: 'pageTop', text: '', location: 0 }],
    'no sections': [],
  };
  for (const [name, anchors] of Object.entries(withoutSection)) {
    await assert.rejects(build(withGuide(pageRecord('/guide/', 'Guide', anchors))),
      (error) => error instanceof Error && error.message.includes('/guide/'), `${name} names the page`);
  }

  const unreadable = {
    'bytes that are not gzip': Buffer.from('not gzip'),
    'no signature': recordBytes(`wrong_header${JSON.stringify(pageRecord('/guide/', 'Guide'))}`),
    'invalid JSON': recordBytes('pagefind_dcd{'),
    'no sections list': recordBytes(`pagefind_dcd${JSON.stringify({ url: '/guide/', meta: { title: 'Guide' } })}`),
  };
  for (const [name, record] of Object.entries(unreadable)) {
    await assert.rejects(build(withGuide(record)),
      (error) => error instanceof Error && error.message.includes('pf_fragment') && error.message.includes('cannot read'), `${name} names the record`);
  }

  await assert.rejects(build([pageRecord('/', 'Home'), pageRecord('/reference/page/', 'Page')]),
    (error) => error instanceof Error && /\b2\b/.test(error.message) && /\b3\b/.test(error.message), 'a page with no record names both counts');
});

// The page checks read the markup Fabraik's own build writes, copied here: the Docs sidebar, whose expanded category
// link is also marked active but never current; the mobile "On this page" button, which holds no links; the Markdown
// content with its anchored headings and theme code blocks; and the desktop "On this page" list, h3 entries nested
// under their h2.
const GUIDE_HEADINGS = [['h2', 'setup'], ['h3', 'install'], ['h2', 'next']];
const CODE_BLOCK = '<div class="language-sh codeBlockContainer_Ckt0 theme-code-block" style="--prism-color:#000000;--prism-background-color:#ffffff"><div class="codeBlockTitle_OeMC">Terminal</div><div class="codeBlockContent_QJqH"><pre tabindex="0" class="prism-code language-sh codeBlock_bY9V thin-scrollbar" style="color:#000000;background-color:#ffffff"><code class="codeBlockLines_e6Vv"><div class="token-line" style="color:#000000"><span class="token plain">npm run docs:build</span><br></div></code></pre></div></div>';

function desktopToc(entries) {
  const link = (id) => `<a href="#${id}" class="table-of-contents__link toc-highlight">${id}</a>`;
  const items = [];
  for (const [tag, id] of entries) {
    if (tag === 'h3' && items.length > 0) items.at(-1).children.push(id);
    else items.push({ id, children: [] });
  }
  const list = items.map(({ id, children }) =>
    `<li>${link(id)}${children.length > 0 ? `<ul>${children.map((child) => `<li>${link(child)}</li>`).join('')}</ul>` : ''}</li>`).join('');
  return `<div class="col col--3"><div class="tableOfContents_bqdL thin-scrollbar theme-doc-toc-desktop"><ul class="table-of-contents table-of-contents__left-border">${list}</ul></div></div>`;
}

function builtPage({ address = '/docs/GUIDE', current = [address], headings = GUIDE_HEADINGS, toc = headings, body = CODE_BLOCK } = {}) {
  const currentLinks = current.map((href) => `<li class="theme-doc-sidebar-item-link theme-doc-sidebar-item-link-level-2 menu__list-item"><a class="menu__link menu__link--active" aria-current="page" tabindex="0" href="${href}"><span class="linkLabel_WmDU">Guide</span></a></li>`).join('');
  const sidebar = `<aside class="theme-doc-sidebar-container docSidebarContainer_YfHR"><nav aria-label="Docs sidebar" class="menu thin-scrollbar menu_SIkG"><ul class="theme-doc-sidebar-menu menu__list"><li class="theme-doc-sidebar-item-category theme-doc-sidebar-item-category-level-1 menu__list-item"><div class="menu__list-item-collapsible"><a class="categoryLink_byQd menu__link menu__link--sublist menu__link--sublist-caret menu__link--active" role="button" aria-expanded="true" href="${address}"><span class="categoryLinkLabel_W154">Operations</span></a></div><ul class="menu__list">${currentLinks}<li class="theme-doc-sidebar-item-link theme-doc-sidebar-item-link-level-2 menu__list-item"><a class="menu__link" tabindex="0" href="/docs/OTHER"><span class="linkLabel_WmDU">Other</span></a></li></ul></li></ul></nav></aside>`;
  const content = headings.map(([tag, id]) =>
    `<${tag} class="anchor anchorTargetStickyNavbar_Vzrq" id="${id}">${id}<a href="#${id}" class="hash-link" aria-label="Direct link to ${id}" title="Direct link to ${id}" translate="no">\u200b</a></${tag}>\n<p>Text.</p>\n`).join('');
  const mobileToc = toc.length > 0 ? '<div class="tocCollapsible_ETCw theme-doc-toc-mobile tocMobile_ITEo"><button type="button" class="clean-btn tocCollapsibleButton_TO0P">On this page</button></div>' : '';
  return `<!DOCTYPE html><html lang="en"><head><title>Guide</title></head><body><div id="__docusaurus"><nav aria-label="Main" class="theme-layout-navbar navbar navbar--fixed-top"><a class="navbar__brand" href="/">Docs</a></nav><div class="main-wrapper">${sidebar}<main class="docMainContainer_TBSr"><div class="row"><div class="col docItemCol_VOVn"><article><nav class="theme-doc-breadcrumbs breadcrumbsContainer_Z_bl" aria-label="Breadcrumbs"><ul class="breadcrumbs"><li class="breadcrumbs__item breadcrumbs__item--active"><span class="breadcrumbs__link">Guide</span></li></ul></nav>${mobileToc}<div class="theme-doc-markdown markdown"><header><h1>Guide</h1></header>\n<p>Opening.</p>\n${body}\n${content}</div></article></div>${toc.length > 0 ? desktopToc(toc) : ''}</div></main></div></div></body></html>`;
}

// An output folder holding each page at its path.
function builtSite(t, pages) {
  const outDir = mkdtempSync(path.join(tmpdir(), 'fabraik-pages-'));
  t.after(() => rmSync(outDir, { recursive: true, force: true }));
  for (const [file, html] of Object.entries(pages)) {
    mkdirSync(path.dirname(path.join(outDir, file)), { recursive: true });
    writeFileSync(path.join(outDir, file), html);
  }
  return outDir;
}

test('page checks pass built pages in the generator markup and skip 404.html', async (t) => {
  const { checkBuiltPages } = await import('../../docs-site/page-checks.mjs');
  const outDir = builtSite(t, {
    'index.html': builtPage({ address: '/' }),
    'docs/GUIDE/index.html': builtPage(),
    // A folder's own page: the generator links it with a trailing slash.
    'docs/index.html': builtPage({ address: '/docs', current: ['/docs/'] }),
    'docs/PLAIN/index.html': builtPage({ address: '/docs/PLAIN', headings: [] }),
    '404.html': '<!DOCTYPE html><html lang="en"><body><main><pre>Page Not Found</pre></main></body></html>',
  });
  assert.doesNotThrow(() => checkBuiltPages({ outDir }));
});

test('page checks refuse a page by its address for each broken marker', async (t) => {
  const { checkBuiltPages } = await import('../../docs-site/page-checks.mjs');
  const broken = {
    'no current link': builtPage({ current: [] }),
    'a current link at another address': builtPage({ current: ['/docs/OTHER'] }),
    'two current links': builtPage({ current: ['/docs/GUIDE', '/docs/GUIDE'] }),
    'a missing h3 entry': builtPage({ toc: [['h2', 'setup'], ['h2', 'next']] }),
    'entries out of order': builtPage({ toc: [['h2', 'next'], ['h2', 'setup'], ['h3', 'install']] }),
    'a list on a page without headings': builtPage({ headings: [], toc: GUIDE_HEADINGS }),
    'a bare pre in the content': builtPage({ body: `${CODE_BLOCK}\n<pre>npm test</pre>` }),
  };
  for (const [name, html] of Object.entries(broken)) {
    const outDir = builtSite(t, { 'docs/GUIDE/index.html': html });
    assert.throws(() => checkBuiltPages({ outDir }), (error) => error instanceof Error && error.message.includes('/docs/GUIDE: '), name);
  }
});

test('page checks name every failing page in one error', async (t) => {
  const { checkBuiltPages } = await import('../../docs-site/page-checks.mjs');
  const outDir = builtSite(t, {
    'docs/GUIDE/index.html': builtPage(),
    'docs/NO-CURRENT/index.html': builtPage({ address: '/docs/NO-CURRENT', current: [] }),
    'docs/SHORT-LIST/index.html': builtPage({ address: '/docs/SHORT-LIST', toc: [['h2', 'setup']] }),
    'docs/BARE-PRE/index.html': builtPage({ address: '/docs/BARE-PRE', body: '<pre>npm test</pre>' }),
  });
  assert.throws(() => checkBuiltPages({ outDir }), (error) => {
    assert.ok(error instanceof Error);
    for (const address of ['/docs/NO-CURRENT', '/docs/SHORT-LIST', '/docs/BARE-PRE']) assert.ok(error.message.includes(`${address}: `), `names ${address}`);
    assert.ok(!error.message.includes('/docs/GUIDE'), 'a passing page is not named');
    return true;
  });
});

test('page checks refuse the pull request template page when its guidance does not show', async (t) => {
  const { checkBuiltPages } = await import('../../docs-site/page-checks.mjs');
  const address = '/.github/pull_request_template';
  const label = '<p class="template-guidance-label">Guidance, hidden on GitHub</p>';
  const shown = `${CODE_BLOCK}<div class="template-guidance" role="note">${label}<p>Say what changed.</p></div>`;
  const file = '.github/pull_request_template/index.html';

  const passing = builtSite(t, {
    [file]: builtPage({ address, body: shown }),
    'docs/GUIDE/index.html': builtPage({ body: shown }),
  });
  assert.doesNotThrow(() => checkBuiltPages({ outDir: passing }));

  const broken = {
    'no guidance block': CODE_BLOCK,
    'a block holding only its label': `${CODE_BLOCK}<div class="template-guidance" role="note">${label}</div>`,
  };
  for (const [name, body] of Object.entries(broken)) {
    const outDir = builtSite(t, { [file]: builtPage({ address, body }) });
    assert.throws(() => checkBuiltPages({ outDir }), (error) => error instanceof Error && error.message.includes(`${address}: `), name);
  }
});

test('site build refuses loader marks in local link targets', async () => {
  const config = await canonicalConfig();
  const plugins = config.presets[0][1].docs.beforeDefaultRemarkPlugins;
  assert.ok(Array.isArray(plugins) && typeof plugins[0] === 'function', 'the loader check runs first');
  const transformer = plugins[0]();
  const file = { path: 'docs/probe.md' };
  const refusedFor = (url) => (error) => error instanceof Error && error.message.includes('docs/probe.md') && error.message.includes(url);

  // A literal "!", the same mark percent-encoded (the generator decodes before it resolves), and a malformed encoding;
  // then spellings the generator treats as local (protocol "unspecified:" against its "unspecified://" base, with no
  // host or user) although they carry a scheme or start with "//", and a target the URL parser refuses, which is checked
  // rather than skipped.
  for (const url of [
    './loader.txt!./logo.png',
    './loader.txt%21./logo.png',
    './a%zz.png',
    'unspecified:/../x.png?!./x.png',
    'UNSPECIFIED:/../x.png?!./x.png',
    '///../x.png?!./x.png',
    '//[!/x.png',
  ]) {
    for (const node of [
      { type: 'paragraph', children: [{ type: 'image', url, alt: 'x' }] },
      { type: 'paragraph', children: [{ type: 'link', url, children: [] }] },
      { type: 'definition', identifier: 'x', url },
    ]) {
      assert.throws(() => transformer({ type: 'root', children: [node] }, file), refusedFor(url), `${node.type} target ${url} is refused`);
    }
  }
  assert.doesNotThrow(() => transformer({
    type: 'root',
    children: [{
      type: 'paragraph',
      children: [
        { type: 'image', url: './logo.png', alt: 'x' },
        { type: 'image', url: './space%20name.png', alt: 'x' },
        { type: 'link', url: 'https://example.com/#!/x', children: [] },
        { type: 'link', url: '//example.com/a!b', children: [] },
        { type: 'link', url: 'mailto:a!b@example.com', children: [] },
        { type: 'link', url: '../README.md#section', children: [] },
      ],
    }],
  }, file));
});

// Runs every remark plugin the generator runs before its own, in order, on links and definitions in docs/INSTALL.md
// under the given build facts, and returns the targets they leave. Each call loads the config afresh, so each reads its
// own facts.
async function remarkedTargets(facts, urls) {
  const inherited = process.env.FABRAIK_DOCS_FACTS;
  process.env.FABRAIK_DOCS_FACTS = JSON.stringify(facts);
  try {
    const config = await canonicalConfig();
    const links = urls.map((url) => ({ type: 'link', url, children: [] }));
    const definitions = urls.map((url, index) => ({ type: 'definition', identifier: `d${index}`, url }));
    const tree = { type: 'root', children: [{ type: 'paragraph', children: links }, ...definitions] };
    const file = { path: path.join(root, 'docs/INSTALL.md') };
    for (const plugin of config.presets[0][1].docs.beforeDefaultRemarkPlugins) await plugin()(tree, file);
    return { links: links.map(({ url }) => url), definitions: definitions.map(({ url }) => url) };
  } finally {
    if (inherited === undefined) delete process.env.FABRAIK_DOCS_FACTS;
    else process.env.FABRAIK_DOCS_FACTS = inherited;
  }
}

test("site links a repository file or folder it does not render to its GitHub copy at the build's commit or release tag", async () => {
  const urls = ['../scripts/board.mjs#L1', '../scripts/', 'INSTALL-CHECK.md'];
  const github = 'https://github.com/merzalimited/fabraik';
  const commit = '0123456789abcdeffedcba98765432100f1e2d3c';
  const atMain = [`${github}/blob/${commit}/scripts/board.mjs#L1`, `${github}/tree/${commit}/scripts`, 'INSTALL-CHECK.md'];
  assert.deepEqual(await remarkedTargets(BUILD_FACTS, urls), { links: atMain, definitions: atMain }, 'a main build links its commit');

  const releaseBuild = { commit: hex('1'), release: 'v0.13.0', latest: null, releases: RELEASES };
  const atRelease = [`${github}/blob/v0.13.0/scripts/board.mjs#L1`, `${github}/tree/v0.13.0/scripts`, 'INSTALL-CHECK.md'];
  assert.deepEqual(await remarkedTargets(releaseBuild, urls), { links: atRelease, definitions: atRelease }, 'a release build links its tag');
});

test('ANTI-REGRESSION: site leaves as written a link it must not send to GitHub: outside the repository, encoded escapes, absolute, with a scheme, missing, absent from the revision, or a rendered page', async () => {
  // In order: outside the root, the same escape percent-encoded, absolute, a scheme, missing, on disk but untracked, rendered.
  const urls = ['../../', '%2e%2e/%2e%2e/', '/AGENTS.md', 'javascript:alert(1)', 'missing.md', '../node_modules/', 'INSTALL-CHECK.md'];
  assert.deepEqual(await remarkedTargets(BUILD_FACTS, urls), { links: urls, definitions: urls });
});

test('site swatches every inline-code hex colour and leaves other code alone', async () => {
  const config = await canonicalConfig();
  const markdown = [
    '| Role | Colour |',
    '|---|---|',
    '| paper | `#eef3f8` |',
    '',
    'Sky is `#8BD5EF` and short white is `#fff`.',
    '',
    'Not colours: `#12345`, `#gggggg`, `#ffffffff` and `paper`.',
    '',
    '```css',
    'color: #eef3f8;',
    '```',
    '',
    'Plain text #eef3f8 stays text.',
    '',
  ].join('\n');
  const tree = fromMarkdown(markdown, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
  const before = structuredClone(tree);
  for (const entry of /** @type {Array<Function | [Function, unknown]>} */ (config.presets[0][1].docs.remarkPlugins ?? [])) {
    const [plugin, options] = Array.isArray(entry) ? entry : [entry];
    await plugin.call({}, options)(tree);
  }

  const swatchOf = (value) => ({ type: 'text', value: '', data: { hName: 'span', hProperties: { className: ['color-swatch'], ariaHidden: 'true', style: `background-color: ${value}` } } });
  const isWrapper = (node) => node.data?.hName === 'span' && node.data.hProperties?.className?.length === 1 && node.data.hProperties.className[0] === 'color-value';
  const wrappers = [];
  /** @param {import('mdast').Nodes} node */
  const collect = (node) => {
    if (isWrapper(node)) wrappers.push(node);
    if ('children' in node) node.children.forEach(collect);
  };
  collect(tree);

  const withoutPosition = (node) => ({ ...Object.fromEntries(Object.entries(node).filter(([key]) => key !== 'position')), ...('children' in node ? { children: node.children.map(withoutPosition) } : {}) });
  const wrapperOf = (value) => ({ type: 'colorValue', data: { hName: 'span', hProperties: { className: ['color-value'] } }, children: [swatchOf(value), { type: 'inlineCode', value }] });
  assert.deepStrictEqual(wrappers.map(withoutPosition), ['#eef3f8', '#8BD5EF', '#fff'].map(wrapperOf), 'each colour is wrapped with its swatch directly before its inline code');

  const unwrap = (node) => ({ ...node, ...('children' in node ? { children: node.children.map((child) => unwrap(isWrapper(child) ? child.children[1] : child)) } : {}) });
  assert.deepStrictEqual(unwrap(tree), before, 'nothing but the wrappers changes, so the non-colour code and the fenced block are untouched');

  const site = cssRules(readFileSync(path.join(root, 'src/docs-site/src/css/custom.css'), 'utf8'));
  const wrapperRule = site.find(([selectors]) => selectors.includes('.color-value'));
  assert.ok(wrapperRule, 'the site stylesheet has a .color-value rule');
  assert.match(wrapperRule[1], /(?:^|;|\s)white-space:\s*nowrap\b/, 'the wrapper never wraps between the swatch and its value');
});

test('site front matter keeps only the title and description', async () => {
  const config = await canonicalConfig();
  const parse = (frontMatter) => config.markdown.parseFrontMatter({
    filePath: 'docs/probe.md',
    fileContent: 'ignored',
    defaultParseFrontMatter: async () => ({ frontMatter, content: 'body text' }),
  });

  const hostile = await parse({
    title: 'T',
    description: 'D',
    mdx: { format: 'mdx' },
    image: '!!val-loader!./probe.js',
    tags: 'a, b',
    name: 'n',
    slug: '/elsewhere',
    model: 'x',
  });
  assert.deepEqual(hostile.frontMatter, { title: 'T', description: 'D' });
  assert.equal(hostile.content, 'body text');

  const wrongTypes = await parse({ title: { not: 'a string' }, description: 7 });
  assert.deepEqual(wrongTypes.frontMatter, {});
  assert.equal(wrongTypes.content, 'body text');
});

test('site front matter refuses parser languages other than YAML', async () => {
  const config = await canonicalConfig();
  const calls = [];
  const defaultParseFrontMatter = async (params) => {
    calls.push(params);
    return { frontMatter: { title: 't' }, content: '' };
  };
  const probe = (fileContent) => ({ filePath: 'docs/probe.md', fileContent, defaultParseFrontMatter });
  const hostileBody = "({title:(globalThis.__siteProbe=1,'Probe')})\n---\ntext\n";

  // gray-matter reads the first line after the opening `---` as the language, trimmed, case-insensitive, after a BOM
  const refused = {
    javascript: `---javascript\n${hostileBody}`,
    js: `---js\n${hostileBody}`,
    'upper-case JS': `---JS\n${hostileBody}`,
    'spaces around': `--- JavaScript \n${hostileBody}`,
    'CRLF line ending': `---js\r\n${hostileBody}`,
    'leading BOM': `\uFEFF---js\n${hostileBody}`,
    toml: `---toml\n${hostileBody}`,
  };
  for (const [name, fileContent] of Object.entries(refused)) {
    await assert.rejects(
      config.markdown.parseFrontMatter(probe(fileContent)),
      (error) => error instanceof Error && error.message.includes('docs/probe.md'),
      `${name} front matter is refused, naming the file`,
    );
    assert.equal(calls.length, 0, `${name} front matter never reaches the default parser`);
  }
  assert.equal(globalThis.__siteProbe, undefined);

  const allowed = {
    'plain delimiter': '---\ntitle: t\n---\ntext\n',
    yaml: '---yaml\ntitle: t\n---\ntext\n',
    'upper-case YAML': '---YAML\ntitle: t\n---\ntext\n',
    'yml with CRLF': '--- yml\r\ntitle: t\r\n---\r\ntext\r\n',
    'no front matter': 'plain text\n',
    'four dashes': '----\ntext\n',
  };
  for (const [name, fileContent] of Object.entries(allowed)) {
    calls.length = 0;
    const params = probe(fileContent);
    await config.markdown.parseFrontMatter(params);
    assert.equal(calls.length, 1, `${name} reaches the default parser once`);
    assert.equal(calls[0], params, `${name} reaches the default parser with the same params`);
  }
});

test('each vendored skill SKILL.md page takes its folder name as its Previous and Next label', async () => {
  const config = await canonicalConfig();
  const parse = (file, frontMatter) => config.markdown.parseFrontMatter({
    filePath: path.join(root, file),
    fileContent: '',
    defaultParseFrontMatter: async () => ({ frontMatter }),
  });

  assert.deepEqual(
    (await parse('.agents/skills/pr/SKILL.md', { name: 'pr', description: 'D', pagination_label: 'SKILL' })).frontMatter,
    { description: 'D', pagination_label: 'pr' },
    'a vendored skill with pages takes its folder name over the label it sets',
  );
  assert.deepEqual(
    (await parse('.agents/skills/writing-for-agents/SKILL.md', { name: 'writing-for-agents' })).frontMatter,
    { pagination_label: 'writing-for-agents' },
    'a vendored skill without a title or label takes its folder name',
  );
  for (const file of ['.agents/skills/resume/SKILL.md', '.agents/skills/pr/CREDITS.md', 'docs/INSTALL.md']) {
    assert.deepEqual(
      (await parse(file, { title: 'T', pagination_label: 'Hostile' })).frontMatter,
      { title: 'T' },
      `${file} is not a vendored skill page, so its own label is dropped`,
    );
  }
});

test('rule source maps each rule path to the paths agents read and the original to edit', async () => {
  const { repositoryPath, ruleSource, sharedFilesFrom, sourceNotes } = await import('../../docs-site/rule-source.mjs');
  const sourceFields = await builtSourceFields();
  const shared = [
    'AGENTS.md',
    '.agents/skills/resume/SKILL.md',
    '.claude/skills/resume/SKILL.md',
    '.agents/skills/tdd/SKILL.md',
    '.claude/skills/tdd/SKILL.md',
    '.claude/agents/builder.md',
    '.codex/agents/builder.toml',
  ];
  const { canonical, paths: sharedPaths } = sharedFilesFrom(JSON.stringify({ canonical: 'x/y', entries: shared.map((p) => ({ path: p, sha256: '0' })) }));
  assert.equal(canonical, 'x/y');
  assert.deepEqual(sharedPaths, shared);
  const options = { sharedPaths, vendoredSkills: ['tdd'], runtimes: ['claude', 'codex'], installed: false, sharedFrom: null };

  assert.deepEqual(ruleSource('GLOSSARY.md', options), {
    read: [{ path: 'GLOSSARY.md', runtime: null }],
    edit: ['GLOSSARY.md'],
    note: null,
  });
  assert.deepEqual(ruleSource('workflow/AI-WORKFLOW.md', options), {
    read: [{ path: 'workflow/AI-WORKFLOW.md', runtime: null }],
    edit: ['workflow/AI-WORKFLOW.md'],
    note: null,
  });

  const resume = {
    read: [
      { path: '.agents/skills/resume/SKILL.md', runtime: 'Codex' },
      { path: '.claude/skills/resume/SKILL.md', runtime: 'Claude Code' },
    ],
    edit: ['src/.agents/skills/resume/SKILL.md'],
    note: null,
  };
  assert.deepEqual(ruleSource('.agents/skills/resume/SKILL.md', options), resume);
  assert.deepEqual(ruleSource(repositoryPath('@site/../.agents/skills/resume/SKILL.md'), options), resume);
  assert.throws(() => repositoryPath('/docs-site/../.agents/skills/resume/SKILL.md'), /\/docs-site\/\.\.\/\.agents\/skills\/resume\/SKILL\.md/);
  assert.throws(() => repositoryPath('@site/../'), /@site\/\.\.\//);
  assert.equal(repositoryPath('@site/fabraik-reference/what-ships.mdx'), 'docs-site/fabraik-reference/what-ships.mdx');
  assert.deepEqual(
    sourceNotes(repositoryPath('@site/fabraik-reference/what-ships.mdx'), sourceFields),
    { agentsNote: false, sourceLink: true },
    'a site page no agent reads carries the source line, not the agents note',
  );
  assert.throws(() => repositoryPath('@site/'), /@site\//);
  assert.throws(() => repositoryPath(undefined), /undefined/);

  assert.deepEqual(ruleSource('.claude/agents/builder.md', options), {
    read: [
      { path: '.claude/agents/builder.md', runtime: 'Claude Code' },
      { path: '.codex/agents/builder.toml', runtime: 'Codex' },
    ],
    edit: ['src/.claude/agents/builder.md', 'src/.codex/agents/builder.toml'],
    note: null,
  });

  assert.deepEqual(ruleSource('AGENTS.md', options), {
    read: [{ path: 'AGENTS.md', runtime: null }],
    edit: ['src/AGENTS.md', 'AGENTS.md'],
    note: 'shared-region',
  });

  assert.deepEqual(ruleSource('.agents/skills/tdd/SKILL.md', options), {
    read: [
      { path: '.agents/skills/tdd/SKILL.md', runtime: 'Codex' },
      { path: '.claude/skills/tdd/SKILL.md', runtime: 'Claude Code' },
    ],
    edit: [],
    note: 'vendored',
  });

  const adopter = { ...options, installed: true, sharedFrom: 'octocat/workflow-source' };
  assert.deepEqual(ruleSource('.agents/skills/resume/SKILL.md', adopter), { read: resume.read, edit: [], note: 'installed', from: 'octocat/workflow-source' });
  assert.deepEqual(ruleSource('AGENTS.md', adopter), { read: [{ path: 'AGENTS.md', runtime: null }], edit: ['AGENTS.md'], note: 'installed-region' });
  assert.deepEqual(ruleSource('GLOSSARY.md', adopter), { read: [{ path: 'GLOSSARY.md', runtime: null }], edit: ['GLOSSARY.md'], note: null }, 'an unshared document is edited in place');
  assert.equal(ruleSource('.agents/skills/tdd/SKILL.md', adopter).note, 'vendored', 'a vendored skill stays vendored');

  assert.deepEqual(ruleSource('.agents/skills/resume/SKILL.md', { ...options, runtimes: ['codex'] }).read, [{ path: '.agents/skills/resume/SKILL.md', runtime: 'Codex' }]);
  assert.deepEqual(ruleSource('.claude/agents/builder.md', { ...options, runtimes: ['claude'] }).read, [{ path: '.claude/agents/builder.md', runtime: 'Claude Code' }]);
  assert.deepEqual(ruleSource('.claude/agents/builder.md', { ...options, runtimes: ['claude'] }).edit, ['src/.claude/agents/builder.md']);
});

test('rule source refuses a damaged manifest', async () => {
  const { sharedFilesFrom } = await import('../../docs-site/rule-source.mjs');
  for (const text of ['{', '[]', '{"canonical":"x/y","entries":{}}', '{"canonical":"x/y","entries":[{"path":1}]}', '{"entries":[]}', '{"canonical":1,"entries":[]}']) {
    assert.throws(() => sharedFilesFrom(text), /factory-manifest\.json/, text);
  }
});

test('ANTI-REGRESSION: the source notes plugin sends no workflow field for rendered pages that carry no agents note', async () => {
  const { noteFields } = await import('../../docs-site/rule-source.mjs');
  const fields = {
    sharedPaths: ['.agents/skills/hello/SKILL.md', '.claude/skills/hello/SKILL.md', '.claude/agents/explorer.md', 'AGENTS.md', '.github/workflows/docs-site-build.yml'],
    vendoredSkills: ['zephyr-vendored'],
    runtimes: ['claude'],
    installed: true,
    sharedFrom: 'octocat/workflow-source',
    agentsNotePlaces: { ids: [], folders: [] },
  };
  const docPaths = ['.agents/skills/hello/SKILL.md', '.agents/skills/zephyr-vendored/SKILL.md', '.claude/agents/explorer.md', 'AGENTS.md', 'README.md'];
  // The guard: the same fields send the workflow fields once these pages carry the agents note, so the empty case below is meaningful.
  const noted = noteFields({ ...fields, agentsNotePlaces: { ids: ['AGENTS'], folders: ['.agents/skills', '.claude/agents'] } }, docPaths);
  assert.ok(noted.sharedPaths.length > 0);
  // Mutation: send every shared path whenever any page is noted and this goes red.
  assert.ok(!noted.sharedPaths.includes('.github/workflows/docs-site-build.yml'));
  assert.ok(noted.sharedPaths.includes('AGENTS.md'));
  assert.equal(noted.sharedFrom, 'octocat/workflow-source');
  // Mutation: treat every rendered page as noted, or send `installed` without an installed note, and this goes red.
  assert.deepStrictEqual(noteFields(fields, docPaths), { sharedPaths: [], vendoredSkills: [], runtimes: [], installed: false, sharedFrom: null, agentsNotePlaces: { ids: [], folders: [] } });
});

// Imports a site module of the repository at `base`, this one unless a test lays out another.
const siteModule = (file, base) => import(pathToFileURL(path.join(base, 'docs-site', file)).href);

async function canonicalConfig(base = root) {
  const { default: configure } = /** @type {{ default: typeof import('../../docs-site/docusaurus.config.js') }} */ (await siteModule('docusaurus.config.js', base));
  return configure();
}

// The workflow fields the browser receives: the global data the source notes plugin sets for the canonical site's rendered pages.
async function builtSourceFields(base = root) {
  const { SOURCE_NOTES_PLUGIN } = await import('../../docs-site/rule-source.mjs');
  const config = await canonicalConfig(base);
  const { rendered } = await siteRenderedSet(base);
  const plugins = /** @type {unknown[]} */ (config.plugins)
    .filter((plugin) => typeof plugin === 'function')
    .map((plugin) => /** @type {(context: { siteDir: string }) => { name: string, allContentLoaded: (args: unknown) => Promise<void> }} */ (plugin)({ siteDir: path.join(base, 'docs-site') }))
    .filter((plugin) => plugin.name === SOURCE_NOTES_PLUGIN);
  assert.equal(plugins.length, 1, 'exactly one source notes plugin is configured');
  const { sourcePrefix } = /** @type {{ sourcePrefix: string }} */ (config.customFields);
  /** @type {Parameters<typeof import("../../docs-site/rule-source.mjs").noteFields>[0][]} */
  const sent = [];
  await plugins[0].allContentLoaded({
    allContent: { 'docusaurus-plugin-content-docs': { default: { loadedVersions: [{ docs: rendered.map((file) => ({ source: sourcePrefix + file })) }] } } },
    actions: { setGlobalData: (data) => sent.push(data) },
  });
  assert.equal(sent.length, 1, 'the plugin sets its global data once');
  return sent[0];
}

// The documents the site renders: its include globs less its exclude globs, from the site's own config.
// matchesGlob's `**` skips dot folders, so the three vendored underscore templates stay in; they have no edit path.
// globSync returns platform separators; the rule source and the globs speak forward slashes.
async function siteRenderedSet(base = root) {
  const config = await canonicalConfig(base);
  const { include, exclude } = config.presets[0][1].docs;
  const rendered = globSync(include, { cwd: base })
    .map((file) => file.split(path.sep).join('/'))
    .filter((file) => !exclude.some((pattern) => path.matchesGlob(file, pattern)));
  return { config, rendered };
}

test('rule source edit paths exist on disk for the real tree', async () => {
  const { ruleSource } = await import('../../docs-site/rule-source.mjs');
  const { rendered } = await siteRenderedSet();
  const sourceFields = await builtSourceFields();

  assert.ok(rendered.includes('docs/INSTALL.md'), 'the rendered set is found');
  for (const file of rendered) {
    for (const edit of ruleSource(file, sourceFields).edit) {
      assert.ok(existsSync(path.join(root, edit)), `${file}: edit path ${edit} exists`);
    }
  }
});

// The places sidebar items give documents: doc ids, written as items or as a category's link, and autogenerated folders.
function sidebarPlaces(items) {
  const ids = [];
  const folders = [];
  const visit = (item) => {
    if (typeof item === 'string') ids.push(item);
    else if (item.type === 'doc') ids.push(item.id);
    else if (item.type === 'autogenerated') folders.push(item.dirName);
    if (item.link?.type === 'doc') ids.push(item.link.id);
    item.items?.forEach(visit);
  };
  items.forEach(visit);
  return { ids, folders };
}

test('the sidebar places every rendered document exactly once', async () => {
  const { default: sidebars } = await import('../../docs-site/sidebars.mjs');
  const { rendered } = await siteRenderedSet();
  const { ids, folders } = sidebarPlaces(Object.values(sidebars).flat());
  const places = (file) => ids.filter((id) => `${id}.md` === file || `${id}.mdx` === file).length
    + folders.filter((folder) => file.startsWith(`${folder}/`)).length;
  const misplaced = rendered.filter((file) => places(file) !== 1).map((file) => `${file}: ${places(file)} places`);

  assert.ok(rendered.includes('docs/INSTALL.md'), 'the rendered set is found');
  assert.deepEqual(misplaced, [], `each rendered document needs exactly one sidebar place:\n${misplaced.join('\n')}`);
});

test('ANTI-REGRESSION: the public site renders exactly the public user documents and the stable release notes from v0.20.0', async () => {
  const { rendered } = await siteRenderedSet();

  assert.deepEqual([...rendered].sort(), [...PUBLIC_DOCUMENTS, ...publishedReleaseNotes()].sort());
});

test('ANTI-REGRESSION: the site profile publishes no unlisted Markdown file: no unplaced item, and no documents pattern matches a new docs/ file or a prerelease note', async () => {
  const { readSiteProfile } = await import('../../docs-site/site-profile.mjs');
  const { documents, sidebar } = readSiteProfile(root);
  const unplaced = (items) => items.flatMap((item) => (typeof item === 'string' ? [] : [...(item.type === 'unplaced' ? [item] : []), ...unplaced(item.items ?? [])]));

  assert.deepEqual(unplaced(sidebar), [], 'an unplaced item would publish every Markdown file of its folder');
  assert.ok(documents.some((pattern) => path.matchesGlob('docs/releases/v0.23.1.md', pattern)), 'a stable release note is selected');
  for (const probe of ['docs/NEW-UNLISTED.md', 'docs/releases/v0.24.0-rc.1.md']) {
    assert.deepEqual(documents.filter((pattern) => path.matchesGlob(probe, pattern)), [], `${probe} matches no documents pattern`);
  }
});

test('ANTI-REGRESSION: the brand folder the site serves holds no Markdown file', async () => {
  const config = await canonicalConfig();
  const served = config.staticDirectories.flatMap((folder) => readdirSync(path.resolve(root, 'docs-site', folder), { recursive: true, encoding: 'utf8' }));

  assert.ok(served.includes('logo-on-light.svg'), 'the served brand folder is found');
  assert.deepEqual(served.filter((file) => /\.mdx?$/i.test(file)), [], 'no Markdown file sits in a served folder');
});

test('no page the site renders carries the agents note, and each shows its source link', async () => {
  const { sourceNotes } = await import('../../docs-site/rule-source.mjs');
  const { rendered } = await siteRenderedSet();
  const sourceFields = await builtSourceFields();

  assert.ok(rendered.includes('docs/INSTALL.md'), 'the rendered set is found');
  const wrong = rendered
    .filter((file) => !isDeepStrictEqual(sourceNotes(file, sourceFields), { agentsNote: false, sourceLink: true }))
    .map((file) => `${file}: ${JSON.stringify(sourceNotes(file, sourceFields))}`);
  assert.deepEqual(wrong, [], `each page shows its source link and no agents note:\n${wrong.join('\n')}`);
});

const react = { createElement: (type, props, ...children) => ({ type, props, children }), Fragment: 'Fragment' };

test('a document page shows the banner before its text and the source line after it exactly where its source notes say', async () => {
  const { agentsNotePlaces, sourceNoteElements } = await import('../../docs-site/rule-source.mjs');
  // The site's own pages carry no agents note, so these fields place one by hand: the agents note pages of a profile that names the groups.
  const sourceFields = {
    ...await builtSourceFields(),
    sharedPaths: ['AGENTS.md', '.agents/skills/resume/SKILL.md'],
    vendoredSkills: ['wayfinder'],
    runtimes: ['claude', 'codex'],
    agentsNotePlaces: { ids: ['AGENTS', 'docs/CODING-STANDARDS'], folders: ['.agents/skills'] },
  };
  const content = { page: 'text' };
  const originals = 'https://example.test/blob/ref/';
  const elements = (docPath) => sourceNoteElements(react, { docPath, fields: sourceFields, originals, content });
  const shown = (docPath) => elements(docPath).filter(Boolean).map((element) => (element === content ? 'content' : element.props.className));

  assert.deepEqual(shown('docs/CODING-STANDARDS.md'), ['rule-source-banner', 'content']);
  assert.deepEqual(shown('docs/INSTALL-DOC-ROUTE.md'), ['content', 'page-source']);
  assert.deepEqual(shown('.agents/skills/wayfinder/SKILL.md'), ['rule-source-banner', 'content', 'page-source']);

  const adopter = { ...sourceFields, installed: true, sharedFrom: 'octocat/workflow-source', runtimes: ['codex'] };
  const adopterElements = (docPath) => sourceNoteElements(react, { docPath, fields: adopter, originals, content });
  const text = (element) => (typeof element === 'string' ? element : [].concat(element.children).map(text).join(''));
  const skill = '.agents/skills/resume/SKILL.md';
  assert.deepEqual(adopterElements(skill).filter(Boolean).map((element) => (element === content ? 'content' : element.props.className)), ['rule-source-banner', 'content', 'page-source']);
  assert.deepEqual(adopterElements(skill)[2].children[1], {
    type: 'a',
    props: { href: `https://example.test/blob/ref/${skill}` },
    children: [{ type: 'code', props: null, children: [skill] }],
  });
  const [skillReads, skillEdit] = adopterElements(skill)[0].children;
  assert.equal(text(skillReads), `Agents read this page from ${skill} (Codex).`);
  assert.equal(text(skillEdit), 'A release update replaces this shared file, so change it in octocat/workflow-source.');
  assert.deepEqual(skillEdit.children[1], { type: 'code', props: null, children: ['octocat/workflow-source'] });
  const agents = adopterElements('AGENTS.md');
  assert.deepEqual(agents.filter(Boolean).map((element) => (element === content ? 'content' : element.props.className)), ['rule-source-banner', 'content']);
  assert.equal(text(agents[0].children[1]), 'A release update replaces the text between the factory-shared markers; edit the rest in AGENTS.md.');
  assert.deepEqual(agents[0].children[1].children[1], {
    type: 'a',
    props: { href: 'https://example.test/blob/ref/AGENTS.md' },
    children: [{ type: 'code', props: null, children: ['AGENTS.md'] }],
  });
  assert.deepEqual(elements('docs/INSTALL-DOC-ROUTE.md')[2].children[1], {
    type: 'a',
    props: { href: 'https://example.test/blob/ref/docs/INSTALL-DOC-ROUTE.md' },
    children: [{ type: 'code', props: null, children: ['docs/INSTALL-DOC-ROUTE.md'] }],
  });

  const sidebar = [{ type: 'category', label: 'Rules', items: ['AGENTS', { type: 'doc', id: 'docs/CODING-STANDARDS' }, { type: 'autogenerated', dirName: '.agents/skills' }] }];
  assert.deepEqual(agentsNotePlaces(sidebar, ['Rules']), { ids: ['AGENTS', 'docs/CODING-STANDARDS'], folders: ['.agents/skills'] });
  assert.throws(() => agentsNotePlaces(sidebar, ['Templates']), /"Templates" in agentsNoteGroups/);
});

// A clone of this repository whose commit holds this worktree's site files and every root copy except `sourceOnly`,
// which stay on disk and staged, as candidate.mjs here leaves them. `repository` replaces the one its profile names, and
// `profile` replaces any other of its keys.
// Each state needs its own clone, because a site module reads the repository once, when it loads.
function siteClone(t, { sourceOnly = /** @type {string[]} */ ([]), repository = /** @type {string | null} */ (null), profile = /** @type {Record<string, unknown>} */ ({}) } = {}) {
  const folder = mkdtempSync(path.join(tmpdir(), 'fabraik-source-links-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const target = path.join(folder, 'repository');
  const env = {
    ...gitEnvironment(), GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Site fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
    GIT_COMMITTER_NAME: 'Site fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  };
  const siteFiles = runSampleGit({ target: root, env }, 'ls-files', '--cached', '--others', '--exclude-standard', '--', 'docs-site', 'src/docs-site').split('\n');
  runSampleGit({ target: root, env }, 'clone', '--quiet', '--shared', '--template=', root, target);
  const git = (...args) => runSampleGit({ target, env }, ...args);
  const shared = JSON.parse(readFileSync(path.join(root, MANIFEST_FILE), 'utf8')).entries.map((entry) => entry.path);
  const files = [...new Set([...siteFiles, MANIFEST_FILE, ...shared])].filter((file) => existsSync(path.join(root, file)));
  for (const file of files) {
    mkdirSync(path.dirname(path.join(target, file)), { recursive: true });
    copyFileSync(path.join(root, file), path.join(target, file));
  }
  git('add', '--force', '--', ...files);
  if (sourceOnly.length > 0) git('rm', '--quiet', '--cached', '--', ...sourceOnly);
  git('commit', '--quiet', '--allow-empty', '-m', 'fixture');
  if (sourceOnly.length > 0) git('add', '--force', '--', ...sourceOnly);
  assert.deepEqual(git('status', '--porcelain').split('\n').filter(Boolean), sourceOnly.map((file) => `A  ${file}`).sort(),
    'the commit lacks exactly the source-only root copies, which stay on disk and staged');
  const overrides = { ...profile, ...(repository === null ? {} : { repository }) };
  if (Object.keys(overrides).length > 0) {
    const profileFile = path.join(target, '.agents/docs-site.json');
    writeFileSync(profileFile, JSON.stringify({ ...JSON.parse(readFileSync(profileFile, 'utf8')), ...overrides }));
  }
  return target;
}

// What the site of the repository at `base` links: the page-source link of each rendered page that shows one, and what
// each reference page's data says of its links.
async function siteLinks(base) {
  const { sourceNoteElements } = /** @type {typeof import('../../docs-site/rule-source.mjs')} */ (await siteModule('rule-source.mjs', base));
  const { referencePagesPlugin } = /** @type {typeof import('../../docs-site/fabraik-reference-pages.mjs')} */ (await siteModule('fabraik-reference-pages.mjs', base));
  const fields = await builtSourceFields(base);
  const { rendered } = await siteRenderedSet(base);
  const pages = Object.fromEntries(rendered.flatMap((docPath) => {
    const sourceLine = sourceNoteElements(react, { docPath, fields, originals: 'https://example.test/blob/ref/', content: {} })[2];
    return sourceLine ? [[docPath, /** @type {{ children: unknown[] }} */ (sourceLine).children[1]]] : [];
  }));
  const content = /** @type {unknown} */ (await referencePagesPlugin({ siteDir: path.join(base, 'docs-site') }).loadContent());
  const reference = /** @type {Record<string, { sources?: unknown, switchesIn?: unknown }>} */ (content);
  return {
    pages,
    sources: Object.fromEntries(Object.entries(reference).map(([slug, page]) => [slug, page.sources])),
    switchesIn: reference['settings-keys'].switchesIn,
  };
}

// new behaviour: a link must reach a file the commit holds, so it names the src/ original of a shared file whose root
// copy the canonical repository no longer commits, and the root path everywhere else.
test('page source links name src/ only for a source-only canonical build', async (t) => {
  const sourceOnly = [
    '.agents/skills/shared-files/SKILL.md',
    '.agents/skills/wayfinder/SKILL.md',
    '.claude/agents/builder.md',
    '.claude/skills/wayfinder/SKILL.md',
    '.githooks/README.md',
    'scripts/lib/runtimes.mjs',
  ];
  const link = (file) => ({ type: 'a', props: { href: `https://example.test/blob/ref/${file}` }, children: [{ type: 'code', props: null, children: [file] }] });
  const ownLinks = (pages) => Object.fromEntries(Object.keys(pages).map((page) => [page, link(page)]));

  // The site's own profile renders none of the vendored or installed-copy pages the states below link, so a profile selects them.
  const profile = {
    documents: ['.agents/skills/wayfinder/SKILL.md', '.githooks/README.md', 'docs/WEEKLY-RETRO.md', 'docs/INSTALL-DOC-ROUTE.md'],
    sidebar: [],
    agentsNoteGroups: [],
  };
  const canonical = await siteLinks(siteClone(t, { sourceOnly, profile }));
  for (const [page, file] of [
    ['.agents/skills/wayfinder/SKILL.md', 'src/.agents/skills/wayfinder/SKILL.md'],
    ['.githooks/README.md', 'src/.githooks/README.md'],
    ['docs/WEEKLY-RETRO.md', 'docs/WEEKLY-RETRO.md'],
    ['docs/INSTALL-DOC-ROUTE.md', 'docs/INSTALL-DOC-ROUTE.md'],
  ]) {
    assert.deepEqual(canonical.pages[page], link(file), `${page} links ${file}`);
  }
  assert.deepEqual(canonical.pages, {
    ...ownLinks(canonical.pages),
    '.agents/skills/wayfinder/SKILL.md': link('src/.agents/skills/wayfinder/SKILL.md'),
    '.githooks/README.md': link('src/.githooks/README.md'),
  }, 'every other page keeps its own path');
  assert.deepEqual(canonical.sources, {
    'what-ships': {
      '.agents/skills/shared-files/SKILL.md': 'src/.agents/skills/shared-files/SKILL.md',
      '.agents/skills/wayfinder/SKILL.md': 'src/.agents/skills/wayfinder/SKILL.md',
      '.claude/agents/builder.md': 'src/.claude/agents/builder.md',
      '.claude/skills/wayfinder/SKILL.md': 'src/.agents/skills/wayfinder/SKILL.md',
      '.githooks/README.md': 'src/.githooks/README.md',
      'scripts/lib/runtimes.mjs': 'src/scripts/lib/runtimes.mjs',
    },
    'seat-models': { '.claude/agents/builder.md': 'src/.claude/agents/builder.md' },
    'settings-keys': {
      '.agents/skills/shared-files/SKILL.md': 'src/.agents/skills/shared-files/SKILL.md',
      'scripts/lib/runtimes.mjs': 'src/scripts/lib/runtimes.mjs',
    },
  });
  assert.equal(canonical.switchesIn, '.agents/skills/shared-files/SKILL.md');

  for (const [label, state] of /** @type {[string, Parameters<typeof siteClone>[1]][]} */ ([
    ['every root copy committed', { profile }],
    ['an installed site', { sourceOnly, repository: 'octocat/widgets', profile }],
  ])) {
    const { pages, sources } = await siteLinks(siteClone(t, state));
    assert.ok('.agents/skills/wayfinder/SKILL.md' in pages, `${label}: the vendored page shows its source line`);
    assert.deepEqual(pages, ownLinks(pages), `${label}: every page links its own path`);
    assert.deepEqual(sources, { 'what-ships': {}, 'seat-models': {}, 'settings-keys': {} }, label);
  }
});

// new behaviour: a reference table's source link reaches the original its page's `sources` map names, and the installed
// path itself where the map names none. The component runs for real; only the two packages the site alone installs are
// stood in for.
test('reference table links reach the original its page names', async (t) => {
  const facts = { commit: 'a'.repeat(40), release: null, latest: null, releases: [], origin: 'https://example.test', repository: 'octocat/widgets' };
  const standIns = {
    'fabraik-stand-in:react': 'export default { createElement: (type, props, ...children) => ({ type, props, children }) };',
    'fabraik-stand-in:data': `export const usePluginData = () => (${JSON.stringify(facts)});`,
  };
  const hooks = registerHooks({
    resolve: (specifier, context, next) => {
      if (specifier === 'react') return { url: 'fabraik-stand-in:react', shortCircuit: true };
      if (specifier === '@docusaurus/useGlobalData') return { url: 'fabraik-stand-in:data', shortCircuit: true };
      return next(specifier, context);
    },
    load: (url, context, next) => (url in standIns ? { format: 'module', source: standIns[url], shortCircuit: true } : next(url, context)),
  });
  t.after(() => hooks.deregister());
  // The component is loaded by path, since type-checking it needs the packages stood in for here.
  const { default: FabraikReferenceTable, SourceLink } = /** @type {{ default: (props: unknown) => { children: [unknown, { children: [{ children: [{ children: [{ props: unknown }] }[]] }[]] }] }, SourceLink: (props: unknown) => unknown }} */ (
    await siteModule('src/components/FabraikReferenceTable.js', root));

  const mapped = '.claude/skills/wayfinder/SKILL.md';
  const unmapped = 'docs/WEEKLY-RETRO.md';
  const table = { firstColumn: 'path', head: ['File'], rows: [[mapped], [unmapped]] };
  const sources = { [mapped]: 'src/.agents/skills/wayfinder/SKILL.md' };
  const [, tbody] = FabraikReferenceTable({ table, sources }).children;
  const links = tbody.children[0].map((row) => SourceLink(row.children[0][0].children[0].props));

  assert.deepEqual(links, [
    { type: 'a', props: { href: 'https://github.com/octocat/widgets/blob/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/src/.agents/skills/wayfinder/SKILL.md' }, children: [{ type: 'code', props: null, children: [mapped] }] },
    { type: 'a', props: { href: 'https://github.com/octocat/widgets/blob/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/docs/WEEKLY-RETRO.md' }, children: [{ type: 'code', props: null, children: [unmapped] }] },
  ]);
});

test('each reference page is a document with a sidebar place at its menu address', async () => {
  const { default: sidebars } = await import('../../docs-site/sidebars.mjs');
  const { referencePagesPlugin } = await import('../../docs-site/fabraik-reference-pages.mjs');
  const { config, rendered } = await siteRenderedSet();
  const reference = config.themeConfig.navbar.items.find((item) => item.label === 'Reference');
  const { ids } = sidebarPlaces(Object.values(sidebars).flat());

  assert.ok(reference?.items);
  const referenceAddresses = ['/reference/what-ships', '/reference/seat-models', '/reference/settings-keys'];
  assert.deepEqual(reference.items.map(({ to }) => to), referenceAddresses);
  const guideAddresses = [
    '/docs/AI-WORKFLOW',
    '/docs/AI-WORKFLOW-board',
    '/docs/AI-WORKFLOW-enforcement',
    '/docs/AI-WORKFLOW-evidence',
    '/docs/AI-WORKFLOW-job',
    '/docs/AI-WORKFLOW-runtimes',
    '/docs/AI-WORKFLOW-seats',
  ];
  for (const address of [...referenceAddresses, ...guideAddresses]) {
    const name = path.posix.basename(address);
    const candidates = address.startsWith('/reference/')
      ? [`docs-site/reference/${name}.mdx`, `docs-site/fabraik-reference/${name}.mdx`]
      : [`docs/${name}.md`, `workflow/${name}.md`];
    const sources = candidates.filter((file) => rendered.includes(file));
    assert.equal(sources.length, 1, `${address} has exactly one rendered document`);
    const [source] = sources;
    assert.equal(ids.filter((id) => id === source.slice(0, -path.extname(source).length)).length, 1, `${source} has exactly one sidebar place`);
    const { frontMatter } = await config.markdown.parseFrontMatter({
      filePath: path.join(root, source),
      fileContent: '',
      defaultParseFrontMatter: async () => ({ frontMatter: { slug: '/elsewhere' } }),
    });
    assert.equal(frontMatter.slug, address, `${source} takes its historical address`);
  }

  const routes = [];
  const names = [];
  const plugin = referencePagesPlugin({ siteDir: path.join(root, 'docs-site') });
  // Docusaurus also passes addRoute, which the plugin must leave unused.
  const actions = { addRoute: (route) => routes.push(route), createData: async (name) => { names.push(name); return name; } };
  await plugin.contentLoaded({ content: await plugin.loadContent(), actions });
  assert.deepEqual(routes, [], 'the reference pages add no route of their own');
  assert.deepEqual(names, ['what-ships.json', 'seat-models.json', 'settings-keys.json']);
});

test('release notes list newest version first and an unplaced document is found', async () => {
  const { newestFirst, unplacedDocuments } = await import('../../docs-site/sidebar-places.mjs');

  assert.deepEqual(newestFirst(['v0.9.0', 'v0.10.0', 'v0.10.1', 'v1.0.0', 'v0.2.0'], 'docs/releases'), ['v1.0.0', 'v0.10.1', 'v0.10.0', 'v0.9.0', 'v0.2.0']);
  assert.deepEqual(
    newestFirst(['v1.0.0-rc.2', 'v1.0.0', 'v1.0.0-rc.10', '0.9.0', 'v1.0.0-beta.1', 'v1.0.0-rc'], 'docs/releases'),
    ['v1.0.0', 'v1.0.0-rc.10', 'v1.0.0-rc.2', 'v1.0.0-rc', 'v1.0.0-beta.1', '0.9.0'],
  );
  assert.deepEqual(
    newestFirst(['v1.0.0-rc.20261110000000000', 'v1.0.0-rc.20261110000000001'], 'docs/releases'),
    ['v1.0.0-rc.20261110000000001', 'v1.0.0-rc.20261110000000000'],
  );
  assert.deepEqual(
    newestFirst(['v1.0.20261110000000000', 'v1.0.20261110000000001'], 'docs/releases'),
    ['v1.0.20261110000000001', 'v1.0.20261110000000000'],
  );
  assert.throws(() => newestFirst(['v0.9.0', 'v0.10'], 'docs/releases'), /docs\/releases\/v0\.10\.md is not named after a release tag/);
  assert.throws(() => newestFirst(['v1.0.0-'], 'docs/releases'), /docs\/releases\/v1\.0\.0-\.md is not named after a release tag/);
  assert.deepEqual(unplacedDocuments(['docs/A', 'docs/C'], ['docs/C', 'docs/B', 'docs/A', 'docs/D']), ['docs/B', 'docs/D']);
  assert.deepEqual(unplacedDocuments(['docs/A'], ['docs/A']), []);
});

test('the sidebar expands release notes and unplaced pages from any folder', async () => {
  const { expandSidebar } = await import('../../docs-site/sidebar-places.mjs');
  const folders = {
    notes: ['extra', 'intro', 'linked', 'nested', 'orphan'],
    'notes/log': ['v1.0.0', 'v1.10.0', 'v1.2.0'],
    spare: ['only'],
  };
  const stems = (dirName) => folders[dirName];
  const sidebar = [
    {
      type: 'category',
      label: 'Guide',
      collapsed: false,
      items: [
        { type: 'doc', id: 'notes/intro', label: 'Intro' },
        {
          type: 'category',
          label: 'Deep',
          collapsed: true,
          link: { type: 'doc', id: 'notes/linked' },
          items: ['notes/nested', 'spare/only', { type: 'category', label: 'Log', collapsed: true, items: [{ type: 'releaseNotes', dirName: 'notes/log' }] }],
        },
      ],
    },
    { type: 'unplaced', dirName: 'notes', label: 'More' },
    { type: 'unplaced', dirName: 'spare', label: 'Nothing left' },
    { type: 'unplaced', dirName: 'notes/log', label: 'Releases again' },
  ];

  assert.deepEqual(expandSidebar(sidebar, { stems }), [
    {
      type: 'category',
      label: 'Guide',
      collapsed: false,
      items: [
        { type: 'doc', id: 'notes/intro', label: 'Intro' },
        {
          type: 'category',
          label: 'Deep',
          collapsed: true,
          link: { type: 'doc', id: 'notes/linked' },
          items: [
            'notes/nested',
            'spare/only',
            { type: 'category', label: 'Log', collapsed: true, items: ['notes/log/v1.10.0', 'notes/log/v1.2.0', 'notes/log/v1.0.0'] },
          ],
        },
      ],
    },
    { type: 'category', label: 'More', collapsed: true, items: ['notes/extra', 'notes/orphan'] },
  ]);
  assert.throws(
    () => expandSidebar([{ type: 'releaseNotes', dirName: 'notes/log' }], { stems: () => ['v1'] }),
    /notes\/log\/v1\.md is not named after a release tag/,
  );
});

test('retired sidebar targets leave only adopter content and valid groups', async () => {
  const { expandSidebar } = await import('../../docs-site/sidebar-places.mjs');
  const folders = { handbook: ['start'] };
  const sidebar = [
    {
      type: 'category',
      label: 'Retired guides',
      items: [
        {
          type: 'category',
          label: 'Legacy workflow',
          items: [
            'docs/AI-WORKFLOW',
            { type: 'unplaced', dirName: 'handbook', label: 'More handbook pages' },
          ],
        },
      ],
    },
    {
      type: 'category',
      label: 'Handbook',
      items: [
        { type: 'ref', id: 'docs/AI-WORKFLOW-board' },
        { type: 'ref', id: 'docs/AI-WORKFLOW-evidence' },
        'handbook/start',
      ],
    },
    { type: 'category', label: 'Empty group', items: [] },
  ];

  assert.deepEqual(expandSidebar(sidebar, {
    stems: (dirName) => folders[dirName],
    hasDocument: (id) => ['docs/AI-WORKFLOW-evidence', 'handbook/start'].includes(id),
  }), [
    {
      type: 'category',
      label: 'Handbook',
      items: [
        { type: 'ref', id: 'docs/AI-WORKFLOW-evidence' },
        'handbook/start',
      ],
    },
    { type: 'category', label: 'Empty group', items: [] },
  ]);
});

test('the sidebar lists the published release notes newest first', async () => {
  const { default: sidebars } = await import('../../docs-site/sidebars.mjs');
  const { ids } = sidebarPlaces(Object.values(sidebars).flat());

  assert.deepEqual(ids.filter((id) => id.startsWith('docs/releases/')), publishedReleaseNotes().map((file) => file.slice(0, -'.md'.length)),
    'each published release note is listed once, newest first, and no other');
});

test('the sidebar names each skill by its folder and leaves other folders as generated', async () => {
  const config = await canonicalConfig();
  const { sidebarItemsGenerator } = config.presets[0][1].docs;
  const page = (id) => ({ type: 'doc', id });
  const references = { type: 'category', label: 'references', items: [page('.agents/skills/resume/references/runs')] };
  const generate = (dirName, generated) => sidebarItemsGenerator({
    item: { type: 'autogenerated', dirName },
    defaultSidebarItemsGenerator: async ({ item }) => (item.dirName === dirName ? generated : []),
  });

  const skills = await generate('.agents/skills', [
    { type: 'category', label: 'grill-me', items: [page('.agents/skills/grill-me/SKILL')] },
    { type: 'category', label: 'resume', collapsible: true, items: [references, page('.agents/skills/resume/SKILL')] },
  ]);
  assert.deepEqual(skills, [
    { type: 'doc', id: '.agents/skills/grill-me/SKILL', label: 'grill-me' },
    { type: 'category', label: 'resume', collapsible: true, link: { type: 'doc', id: '.agents/skills/resume/SKILL' }, items: [references] },
  ]);
  assert.deepEqual(sidebarPlaces(skills).ids.sort(), [
    '.agents/skills/grill-me/SKILL',
    '.agents/skills/resume/SKILL',
    '.agents/skills/resume/references/runs',
  ], 'a skill page linked from its category is placed once');

  const linked = { type: 'category', label: 'linked', link: { type: 'doc', id: '.agents/skills/linked/README' }, items: [page('.agents/skills/linked/SKILL')] };
  await assert.rejects(generate('.agents/skills', [linked]), /skill folder "linked" already links to a page/);
  await assert.rejects(generate('.agents/skills', [{ type: 'category', label: 'bare', items: [page('.agents/skills/bare/notes')] }]), /skill folder "bare" has no SKILL\.md/);

  const seats = [page('.claude/agents/builder'), page('.claude/agents/oracle')];
  assert.deepEqual(await generate('.claude/agents', seats), seats);
});

// WCAG 2.2 contrast of two opaque colours written as #rrggbb or rgb(r, g, b); any other form throws.
function contrastRatio(foreground, background) {
  const channels = (colour) => {
    const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(colour);
    const rgb = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/.exec(colour);
    if (hex) return hex.slice(1).map((pair) => parseInt(pair, 16));
    if (rgb) return rgb.slice(1).map(Number);
    throw new Error(`unparseable colour ${JSON.stringify(colour)}`);
  };
  const luminance = (colour) => {
    const [r, g, b] = channels(colour).map((value) => {
      const s = value / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [lighter, darker] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

/** @typedef {{ plain: { color: string, backgroundColor: string }, styles: { types: string[], style: { color?: string } }[] }} PrismTheme */

test('code colours reach 4.5:1 on their own background in both modes', async () => {
  const config = await canonicalConfig();
  const { theme, darkTheme } = config.themeConfig.prism;
  assert.equal(contrastRatio('#767676', '#ffffff').toFixed(2), '4.54', 'the formula matches the WCAG grey #767676 on white');
  assert.throws(() => contrastRatio('red', '#ffffff'), /unparseable colour/);

  // Contrast against black rises with a colour's luminance, so the light theme's background must score higher.
  /** @param {PrismTheme} prism */
  const againstBlack = (prism) => contrastRatio('#000000', prism.plain.backgroundColor);
  assert.ok(againstBlack(theme) > againstBlack(darkTheme), 'the light theme has the lighter background and the dark theme the darker');

  const low = [];
  for (const [mode, { plain, styles }] of /** @type {[string, PrismTheme][]} */ ([['light', theme], ['dark', darkTheme]])) {
    const colours = [['plain', plain.color], ...styles.filter(({ style }) => 'color' in style).map(({ types, style }) => [types.join(','), style.color])];
    for (const [types, colour] of colours) {
      const ratio = contrastRatio(colour, plain.backgroundColor);
      if (ratio < 4.5) low.push(`${mode} ${types} ${colour}: ${ratio.toFixed(2)}`);
    }
  }
  assert.deepEqual(low, [], `code colours below 4.5:1:\n${low.join('\n')}`);
});

// The rules of a stylesheet as [selector list, declarations] pairs; the stylesheets read here hold no nested blocks
// beyond media queries, whose inner rules this reads as they stand.
function cssRules(css) {
  return [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map(([, selectors, body]) => [selectors.split(',').map((selector) => selector.trim()), body]);
}

// A selector's specificity as [ids, classes, attributes and pseudo-classes, types] under CSS Selectors Level 3, which
// counts :root as a pseudo-class.
function specificity(selector) {
  const attributes = selector.match(/\[[^\]]*\]/g) ?? [];
  const rest = selector.replace(/\[[^\]]*\]/g, '');
  const pseudoElements = rest.match(/::[\w-]+/g) ?? [];
  const bare = rest.replace(/::[\w-]+/g, '');
  const ids = (bare.match(/#[\w-]+/g) ?? []).length;
  const classes = (bare.match(/\.[\w-]+/g) ?? []).length + attributes.length + (bare.match(/:[\w-]+/g) ?? []).length;
  const types = (bare.match(/(?:^|[\s>+~(])[a-zA-Z][\w-]*/g) ?? []).length + pseudoElements.length;
  return [ids, classes, types];
}

const INFIMA_DEFAULT_CSS = path.join(root, 'docs-site/node_modules/infima/dist/css/default/default.css');
const noInfima = !existsSync(INFIMA_DEFAULT_CSS)
  && 'the site packages are not installed here (npm ci --ignore-scripts --prefix docs-site)';

const outranks = (a, b) => (a.find((count, index) => count !== b[index]) ?? 0) > (b.find((count, index) => count !== a[index]) ?? 0);

test("site stylesheet dark tokens outrank the generator's dark theme", { skip: noInfima }, () => {
  assert.deepEqual(specificity(':root[data-theme="dark"]'), [0, 2, 0]);
  assert.deepEqual(specificity('html[data-theme="dark"]'), [0, 1, 1]);
  assert.equal(outranks([0, 1, 1], [0, 1, 0]), true);
  assert.equal(outranks([0, 1, 0], [0, 1, 1]), false);

  const site = cssRules(readFileSync(path.join(root, 'src/docs-site/src/css/custom.css'), 'utf8'));
  const siteBlock = site.find(([, body]) => /--ifm-background-color:\s*#182638\b/.test(body));
  assert.ok(siteBlock, 'the site stylesheet has a dark token block declaring the background #182638');
  const [siteSelectors, siteBody] = siteBlock;
  const siteProperties = new Set(siteBody.match(/--[\w-]+(?=\s*:)/g));

  const generator = cssRules(readFileSync(INFIMA_DEFAULT_CSS, 'utf8'));
  const rivals = generator.flatMap(([selectors, body]) => {
    const declares = (body.match(/--[\w-]+(?=\s*:)/g) ?? []).some((property) => siteProperties.has(property));
    return declares ? selectors.filter((selector) => /data-theme\W+dark/.test(selector)) : [];
  });
  assert.ok(rivals.length > 0, "the generator's dark theme rule that sets the same custom properties is found");

  for (const rival of rivals) {
    for (const selector of siteSelectors) {
      assert.ok(outranks(specificity(selector), specificity(rival)), `${selector} (${specificity(selector)}) outranks ${rival} (${specificity(rival)})`);
    }
  }
  assert.match(siteBody, /--ifm-background-color:\s*#182638\b/);
  assert.match(siteBody, /--ifm-color-emphasis-700:\s*#bccbda\b/);
});

// The path of a main-branch document on the repository's GitHub site, after the URL parser has resolved dot segments.
const GITHUB_MAIN_PATH = /^\/zaingulel\/fabraik\/blob\/(?:main|HEAD)\//;

// The href of each anchor start tag in one raw HTML node, as a browser reads the attributes.
function htmlAnchorHrefs(html) {
  const found = [];
  const parser = new Parser({
    onopentag(name, attributes) {
      if (name === 'a' && attributes.href !== undefined) found.push(attributes.href);
    },
  });
  parser.write(html);
  parser.end();
  return found;
}

// Every URL written in the Markdown: link and definition URLs, autolink literals included, and the href of each
// anchor inside raw HTML, which the site renders as written.
function markdownUrls(node) {
  const own = node.type === 'link' || node.type === 'definition' ? [node.url] : [];
  if (node.type === 'html') own.push(...htmlAnchorHrefs(node.value));
  return own.concat((node.children ?? []).flatMap(markdownUrls));
}

// The URLs in `markdown` that point at the main-branch GitHub copy of a document the site renders itself, or at its
// canonical src/ source, which is byte-identical to the installed copy.
function githubCopyLinks(markdown, renderedSet) {
  const tree = fromMarkdown(markdown, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
  return markdownUrls(tree).filter((url) => {
    if (!URL.canParse(url)) return false;
    const { hostname, pathname } = new URL(url);
    if (hostname !== 'github.com' || !GITHUB_MAIN_PATH.test(pathname)) return false;
    const file = decodeURIComponent(pathname.replace(GITHUB_MAIN_PATH, ''));
    return renderedSet.has(file) || (file.startsWith('src/') && renderedSet.has(file.slice('src/'.length)));
  });
}

test("included pages link the site's own documents, not their GitHub copies", async () => {
  const { rendered } = await siteRenderedSet();
  const renderedSet = new Set(rendered);
  const offenders = rendered.flatMap((file) => githubCopyLinks(readFileSync(path.join(root, file), 'utf8'), renderedSet).map((url) => `${file} -> ${url}`));

  assert.ok(rendered.length > 0, 'the rendered set is found');
  assert.deepEqual(offenders, [], `pages link a document the site shows on GitHub instead:\n${offenders.join('\n')}`);
});

test('the GitHub-copy link check reads raw HTML anchors, dot-segment paths and canonical src/ sources', () => {
  const blob = 'https://github.com/zaingulel/fabraik/blob/main/';
  const renderedSet = new Set(['docs/DOCUMENTATION-STANDARD.md']);
  assert.deepEqual(githubCopyLinks(`<a href="${blob}docs/DOCUMENTATION-STANDARD.md">workflow</a>`, renderedSet), [`${blob}docs/DOCUMENTATION-STANDARD.md`]);
  assert.deepEqual(githubCopyLinks(`<p><a class="x" href='${blob}docs/DOCUMENTATION-STANDARD.md#top'>workflow</a></p>`, renderedSet), [`${blob}docs/DOCUMENTATION-STANDARD.md#top`]);
  assert.deepEqual(githubCopyLinks(`[workflow](${blob}docs/../docs/DOCUMENTATION-STANDARD.md)`, renderedSet), [`${blob}docs/../docs/DOCUMENTATION-STANDARD.md`]);
  assert.deepEqual(githubCopyLinks(`[workflow](${blob}docs/DOCUMENTATION-STANDARD.md)`, renderedSet), [`${blob}docs/DOCUMENTATION-STANDARD.md`]);
  assert.deepEqual(githubCopyLinks(`[board](${blob}scripts/board.mjs) <a href="${blob}scripts/board.mjs">board</a>`, renderedSet), []);
  assert.deepEqual(githubCopyLinks(`<a title="Go > here" href="${blob}docs/DOCUMENTATION-STANDARD.md">Guide</a>`, renderedSet), [`${blob}docs/DOCUMENTATION-STANDARD.md`]);
  assert.deepEqual(githubCopyLinks(`<a data-href="${blob}docs/DOCUMENTATION-STANDARD.md" href="https://example.com/">x</a>`, renderedSet), []);
  assert.deepEqual(githubCopyLinks(`[workflow](${blob}../main/docs/DOCUMENTATION-STANDARD.md)`, renderedSet), [`${blob}../main/docs/DOCUMENTATION-STANDARD.md`]);
  assert.deepEqual(githubCopyLinks(`[skill](${blob}src/docs/DOCUMENTATION-STANDARD.md#top)`, renderedSet), [`${blob}src/docs/DOCUMENTATION-STANDARD.md#top`]);
  assert.deepEqual(githubCopyLinks(`[hook](${blob}src/.githooks/pre-push)`, renderedSet), []);
  assert.deepEqual(githubCopyLinks('[coverage](https://example.com/100%-coverage)', renderedSet), []);
});

const markdownTree = (file) => fromMarkdown(readFileSync(path.join(root, file), 'utf8'), { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });

test('the release notes template has one title and keeps the note it copies in a labelled block', () => {
  const { children } = markdownTree('docs/RELEASE-NOTES-TEMPLATE.md');
  const titles = children.filter((node) => node.type === 'heading' && node.depth === 1);
  const notes = children.flatMap((node) => (node.type === 'code' && node.lang === 'markdown' && node.meta === 'title="docs/releases/{{TAG}}.md"' ? [node.value] : []));

  assert.equal(titles.length, 1, 'the page has one h1');
  assert.equal(notes.length, 1, 'the copied note sits in one labelled Markdown block');
  const [note] = notes;
  const copied = fromMarkdown(note, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] }).children;

  assert.equal(copied.filter((node) => node.type === 'heading' && node.depth === 1).length, 1, 'the copied note keeps one title of its own');
});

test('every Operations manual and the edited records end with a list of links', async () => {
  const operations = ['docs/HTML-RENDERING', 'docs/DOCS-CREDENTIAL', 'docs/DOCS-SITE', 'docs/LOCAL-CI', '.githooks/README', 'docs/DOC-SWEEP', 'docs/SWEEP-TRIAGE', 'docs/WEEKLY-RETRO'];
  const pages = [...operations, 'docs/EXTRACTION-RECORD', 'docs/RELEASE-NOTES-TEMPLATE'].map((id) => `${id}.md`);
  const unended = pages.filter((file) => {
    const last = markdownTree(file).children.at(-1);
    return last?.type !== 'list' || !last.children.every((item) => markdownUrls(item).length > 0);
  });

  assert.deepEqual(unended, [], `each page needs to end with a list of links to its next pages:\n${unended.join('\n')}`);
});

test('the runner probe block saves the probe file that the send command reads', () => {
  const { children } = markdownTree('docs/LOCAL-CI.md');
  const send = children.findIndex((node) => node.type === 'paragraph'
    && node.children.some((child) => child.type === 'inlineCode' && child.value.endsWith(' < probe')));
  const block = children[send - 1];
  const lines = block?.type === 'code' && block.lang === 'sh' ? block.value.split('\n') : [];

  assert.ok(send > 0, 'the send command is found');
  assert.equal(lines[0], "cat > probe <<'PROBE'", 'the block opens by saving the probe file');
  assert.equal(lines.at(-1), 'PROBE', 'the block closes the probe file');
  assert.equal(lines.filter((line) => line === 'PROBE').length, 1, 'nothing inside the probe ends the file early');
});

const MANIFEST_FILE = '.agents/factory-manifest.json';
const NOT_SET = "Not set (the session's own)";
const readRepositoryFile = (file) => readFileSync(path.join(root, file));

test('reference tables list every shipped file, seat setting and settings key from their defining files', async () => {
  const { referenceTables } = await import('../../docs-site/fabraik-reference-pages.mjs');
  const manifestText = readFileSync(path.join(root, MANIFEST_FILE), 'utf8');
  const { entries } = JSON.parse(manifestText);
  const tables = referenceTables({ manifestText, readFile: readRepositoryFile });

  // What ships: one row per manifest entry, in manifest order, from the manifest and the runtimes header alone.
  assert.deepEqual(tables.whatShips.map((row) => row.path), entries.map((entry) => entry.path));
  const claude = new Set(['CLAUDE.md', 'scripts/lib/test-output-filter.mjs', 'scripts/lib/test-output-filter.test.mjs']);
  const codex = new Set([
    'scripts/lib/codex-hook-adapters.mjs',
    'scripts/lib/codex-hook-adapters.test.mjs',
    'scripts/lib/codex-hooks-windows.test.mjs',
  ]);
  const runtimeFor = (file) => {
    if (file.startsWith('.claude/') || claude.has(file)) return 'Claude Code';
    return file.startsWith('.codex/') || codex.has(file) ? 'Codex' : 'Every install';
  };
  const greptile = ['.agents/skills/greptile/SKILL.md', '.claude/skills/greptile/SKILL.md', '.greptile/config.json'];
  const herdr = [
    '.agents/herdr/fabraik-queue/inbox.svg',
    '.agents/herdr/fabraik-queue/main.js',
    '.agents/herdr/fabraik-queue/mod.json',
    '.agents/herdr/fabraik-queue/queue.mjs',
    '.agents/herdr/fabraik-queue/refresh.svg',
    '.agents/skills/herdr-setup/SKILL.md',
    '.agents/skills/herdr-setup/references/local-retro.md',
    '.agents/skills/herdr-setup/references/windows.md',
    '.claude/skills/herdr-setup/SKILL.md',
    '.claude/skills/herdr-setup/references/local-retro.md',
    '.claude/skills/herdr-setup/references/windows.md',
    'scripts/coordinator.mjs',
    'scripts/lib/coordinator.mjs',
    'scripts/lib/coordinator.test.mjs',
    'scripts/lib/coordinator-fixtures.mjs',
    'scripts/lib/coordinator-sweep.test.mjs',
    'scripts/lib/delivery-lane-contract.test.mjs',
    'scripts/lib/herdr-cleanup.mjs',
    'scripts/lib/herdr-roster.mjs',
    'scripts/lib/herdr-checkout.mjs',
    'scripts/lib/herdr-binding.mjs',
    'scripts/lib/workflow-capabilities.json',
    'scripts/lib/herdr-queue.test.mjs',
    'scripts/lib/cap-lock.mjs',
    'scripts/lib/local-retro.mjs',
    'scripts/lib/local-retro.test.mjs',
    'scripts/lib/owner-queue.mjs',
    'scripts/lib/owner-queue.test.mjs',
    'scripts/local-retro.mjs',
    'scripts/owner-queue.mjs',
  ];
  const sweep = [
    '.github/workflows/sweep-scope.yml',
    'docs/DOCUMENTATION-STANDARD.md',
    'scripts/lib/sweep-scope-corpus.mjs',
    'scripts/lib/sweep-scope-evaluate.mjs',
    'scripts/lib/sweep-scope.mjs',
    'scripts/lib/sweep-scope.test.mjs',
    'scripts/sweep-scope-check.mjs',
  ];
  const siteFile = 'docs-site/build.mjs';
  const siteWorkflow = '.github/workflows/docs-site-build.yml';
  const conditionFor = (file) => {
    if (greptile.includes(file)) return 'Only where the Greptile add-on is on';
    if (herdr.includes(file)) return 'Only where the Herdr add-on is on';
    if (sweep.includes(file)) return 'Left out where the documentation sweep is off';
    if (file === siteWorkflow) return 'Only where the docs site is online';
    return file.startsWith('docs-site/') ? 'Only where the docs site is local or online' : null;
  };
  for (const [index, entry] of entries.entries()) {
    const note = entry.executable ? 'Executable' : entry.region ? 'Shared region only' : null;
    assert.deepEqual(tables.whatShips[index], {
      path: entry.path,
      runtime: runtimeFor(entry.path),
      condition: conditionFor(entry.path),
      note,
    }, entry.path);
  }
  // The docs site's two conditions, over a manifest of its two kinds of file alone.
  const siteManifest = JSON.stringify({ canonical: 'octocat/workflow-source', entries: [siteFile, siteWorkflow].map((file) => ({ path: file, sha256: '0'.repeat(64) })) });
  assert.deepEqual(referenceTables({ manifestText: siteManifest, readFile: readRepositoryFile }).whatShips, [siteFile, siteWorkflow].map((file) => ({
    path: file,
    runtime: 'Every install',
    condition: conditionFor(file),
    note: null,
  })));
  // The same rows read by path, so a wrong table order cannot hide a wrong row.
  const row = (file) => tables.whatShips.filter((candidate) => candidate.path === file);
  assert.deepEqual(row('.agents/skills/herdr-setup/SKILL.md').map(({ runtime, condition }) => [runtime, condition]), [['Every install', 'Only where the Herdr add-on is on']]);
  assert.deepEqual(row('.claude/skills/herdr-setup/SKILL.md').map(({ runtime, condition }) => [runtime, condition]), [['Claude Code', 'Only where the Herdr add-on is on']]);
  assert.equal(row('AGENTS.md')[0].note, 'Shared region only');
  assert.equal(row('.githooks/pre-commit')[0].note, 'Executable');
  assert.equal(tables.whatShips.filter((candidate) => candidate.note === 'Executable').length, entries.filter((entry) => entry.executable).length);

  // Seat models: the manifest's seat files, per runtime, with the model, effort and turn limit each file carries on its own lines.
  const settingsLines = (file, endsAt) => {
    const lines = readRepositoryFile(file).toString('utf8').split('\n');
    const end = lines.findIndex((line, index) => (file.endsWith('.md') ? index > 0 && line === '---' : line.startsWith(endsAt)));
    return lines.slice(0, end);
  };
  const value = (lines, pattern) => lines.map((line) => pattern.exec(line)).find(Boolean)[1];
  const seatFiles = (directory, extension) => entries.map((entry) => entry.path).filter((file) => file.startsWith(`${directory}/`) && file.endsWith(extension));
  assert.deepEqual(tables.seatModels.claude, seatFiles('.claude/agents', '.md').map((file) => {
    const lines = settingsLines(file);
    return { path: file, model: value(lines, /^model: (.+)$/), effort: value(lines, /^effort: (.+)$/), maxTurns: Number(value(lines, /^maxTurns: (\d+)$/)) };
  }));
  assert.deepEqual(tables.seatModels.codex, seatFiles('.codex/agents', '.toml').map((file) => {
    const lines = settingsLines(file, 'developer_instructions');
    return { path: file, model: value(lines, /^model = "(.+)"$/), effort: value(lines, /^model_reasoning_effort = "(.+)"$/) };
  }));
  // A setting the seat file does not carry shows as not set, and no other row changes.
  const withoutTurns = referenceTables({
    manifestText,
    readFile: (file) => (file === '.claude/agents/builder.md'
      ? Buffer.from(readRepositoryFile(file).toString('utf8').replace(/^maxTurns: .*\n/m, ''))
      : readRepositoryFile(file)),
  });
  assert.deepEqual(withoutTurns.seatModels.claude.map((seat) => seat.maxTurns === NOT_SET ? seat.path : null).filter(Boolean), ['.claude/agents/builder.md']);
  assert.deepEqual(withoutTurns.seatModels.codex, tables.seatModels.codex);

  assert.deepEqual(tables.settingsKeys, {
    path: '.agents/factory-settings.json',
    keys: ['version', 'runtimes', 'seats', 'planApproval', 'greptile', 'herdr', 'deliveryLane', 'docSweep', 'docsSite', 'crossFamilyReview', 'waitForOwner', 'coordinator', 'externalReviewUnavailable', 'supplementalReviewer', 'claudeReviewFallback', 'jobHistory'],
  });
});

test('reference tables refuse a damaged manifest or seat file by name', async () => {
  const { referenceTables } = await import('../../docs-site/fabraik-reference-pages.mjs');
  const manifestText = readFileSync(path.join(root, MANIFEST_FILE), 'utf8');

  assert.throws(() => referenceTables({ manifestText: '{', readFile: readRepositoryFile }), new RegExp(MANIFEST_FILE.replace(/[.]/g, '\\.')));

  const seat = '.claude/agents/builder.md';
  const duplicated = (file) => (file === seat
    ? Buffer.from(readRepositoryFile(file).toString('utf8').replace(/^model: .*$/m, (line) => `${line}\n${line}`))
    : readRepositoryFile(file));
  assert.throws(() => referenceTables({ manifestText, readFile: duplicated }),new RegExp(seat.replace(/[.]/g, '\\.')));

  const manifest = JSON.parse(manifestText);
  const missingSeat = { path: '.claude/agents/missing-reference-seat.md', sha256: '0'.repeat(64) };
  const missing = JSON.stringify({ ...manifest, entries: [...manifest.entries, missingSeat] });
  assert.throws(() => referenceTables({ manifestText: missing, readFile: readRepositoryFile }), /\.claude\/agents\/missing-reference-seat\.md/);

  // The manifest's own validator decides what a damaged manifest is, so semantic damage is refused as well.
  const executable = manifest.entries.findIndex((entry) => entry.executable === true);
  const damaged = {
    'a duplicated entry': { ...manifest, entries: [...manifest.entries, manifest.entries[0]] },
    'an executable flag that is a string': {
      ...manifest, entries: manifest.entries.map((entry, index) => (index === executable ? { ...entry, executable: 'false' } : entry)),
    },
  };
  for (const [what, text] of Object.entries(damaged)) {
    assert.throws(() => referenceTables({ manifestText: JSON.stringify(text), readFile: readRepositoryFile }),
      new RegExp(MANIFEST_FILE.replace(/[.]/g, '\\.')), what);
  }
});

// The canonical root that builds this site holds every manifest entry whatever its own settings file leaves out, as the
// contract test requires, so every file row of the generated reference tables links to its source.
test('the reference pages link every listed file, since the root that builds them holds every entry', async () => {
  const { referencePagesPlugin } = await import('../../docs-site/fabraik-reference-pages.mjs');
  const config = await canonicalConfig();
  assert.ok(config.plugins.includes(referencePagesPlugin), 'the config carries the reference pages plugin');
  const content = await referencePagesPlugin({ siteDir: path.join(root, 'docs-site') }).loadContent();
  const tables = Object.values(content).flatMap((page) => Object.values(page.tables));
  const files = tables.filter((table) => table.firstColumn === 'path').flatMap((table) => table.rows.map(([file]) => file));
  assert.ok(files.includes('.greptile/config.json'), 'the tables list the add-on files');
  assert.deepEqual(files.filter((file) => !existsSync(path.join(root, file))), [], 'every listed file is at the root');
});

test('reference documents show each table row once, under its runtime', async () => {
  const { referencePages, referenceTables } = await import('../../docs-site/fabraik-reference-pages.mjs');
  const manifestText = readFileSync(path.join(root, MANIFEST_FILE), 'utf8');
  const expected = referenceTables({ manifestText, readFile: readRepositoryFile });
  const pages = referencePages(expected);

  // What ships: the three sections list every manifest file once between them, each under the runtime the oracle gives it.
  const runtimeOf = new Map(expected.whatShips.map((row) => [row.path, row.runtime]));
  const sections = [['everyInstall', 'Every install'], ['claude', 'Claude Code'], ['codex', 'Codex']];
  for (const [key, runtime] of sections) {
    const rows = pages['what-ships'].tables[key].rows;
    assert.ok(rows.length > 0, `the ${runtime} section lists a file`);
    for (const [file] of rows) assert.equal(runtimeOf.get(file), runtime, `${file} is listed under its runtime`);
  }
  const listed = sections.flatMap(([key]) => pages['what-ships'].tables[key].rows.map(([file]) => file));
  assert.deepEqual(listed.sort(), expected.whatShips.map((row) => row.path).sort(), 'every manifest file is listed once');

  // Seat models: each runtime's table lists its seat files once, in manifest order.
  assert.deepEqual(pages['seat-models'].tables.claude.rows.map(([file]) => file), expected.seatModels.claude.map((seat) => seat.path));
  assert.deepEqual(pages['seat-models'].tables.codex.rows.map(([file]) => file), expected.seatModels.codex.map((seat) => seat.path));

  assert.deepEqual(pages['settings-keys'].tables.keys.rows.map(([key]) => key), expected.settingsKeys.keys);
});

test('site lockfile keeps the patched tinypool and serialize-javascript', () => {
  const patched = { tinypool: '2.1.2', 'serialize-javascript': '7.1.3' };
  const manifest = JSON.parse(readFileSync(path.join(root, 'docs-site/package.json'), 'utf8'));
  const lock = JSON.parse(readFileSync(path.join(root, 'docs-site/package-lock.json'), 'utf8'));
  assert.equal(manifest.overrides['@docusaurus/core'].tinypool, patched.tinypool);
  assert.equal(manifest.overrides['@docusaurus/bundler']['serialize-javascript'], patched['serialize-javascript']);
  for (const [name, version] of Object.entries(patched)) {
    const entries = Object.entries(lock.packages).filter(([key]) => key.endsWith(`node_modules/${name}`));
    assert.ok(entries.length > 0, `${name} is in the lockfile`);
    for (const [key, entry] of entries) {
      assert.equal(entry.version, version, `${key} is ${version}`);
    }
  }
});

// Each old docs/INSTALL.md section anchor, in order, with the page and anchor that now hold its section.
const INSTALL_ANCHOR_PAIRS = [
  ['install-v010-in-a-new-repository', 'INSTALL-WORKFLOW.md'],
  ['1-prepare-your-tools-and-board', 'INSTALL-WORKFLOW.md#1-prepare-your-tools-and-board'],
  ['2-obtain-the-fixed-distribution', 'INSTALL-WORKFLOW.md#2-obtain-the-fixed-distribution'],
  ['3-create-the-target-and-install-on-a-branch', 'INSTALL-WORKFLOW.md#3-create-the-target-and-install-on-a-branch'],
  ['4-select-runtime-permissions-and-trust-the-project', 'INSTALL-RUNTIME-TRUST.md'],
  ['before-you-start', 'INSTALL-WORKFLOW.md#before-you-start'],
  ['the-command', 'INSTALL-INIT-REFERENCE.md#the-command'],
  ['the-questions', 'INSTALL-INIT-REFERENCE.md#the-questions'],
  ['what-it-writes', 'INSTALL-INIT-REFERENCE.md#what-it-writes'],
  ['documentation-lint-ownership-and-delivery', 'INSTALL-INIT-REFERENCE.md#documentation-lint-ownership-and-delivery'],
  ['the-default-documentation-route', 'INSTALL-DOC-ROUTE.md'],
  ['github-permission-and-local-limits', 'INSTALL-DOC-ROUTE.md#github-permission-and-local-limits'],
  ['the-documentation-sweep-add-on', 'INSTALL-INIT-REFERENCE.md#the-documentation-sweep-add-on'],
  ['what-it-keeps', 'INSTALL-INIT-REFERENCE.md#what-it-keeps'],
  ['what-it-refuses', 'INSTALL-INIT-REFERENCE.md#what-it-refuses'],
  ['exit-codes', 'INSTALL-INIT-REFERENCE.md#exit-codes'],
  ['after-exit-4', 'INSTALL-WORKFLOW.md#after-exit-4'],
  ['after-it-runs', 'INSTALL-WORKFLOW.md#after-it-runs'],
  ['installation-matrix-and-evidence', 'INSTALL-EVIDENCE.md#installation-matrix-and-evidence'],
  ['limits', 'INSTALL-EVIDENCE.md#limits'],
  ['complete-the-project-documents', 'INSTALL-SETUP.md'],
  ['record-kind-as-a-native-issue-type', 'INSTALL-ISSUE-TYPES.md'],
  ['check-an-install', 'INSTALL-CHECK.md'],
  ['the-installed-release-baseline', 'INSTALL-CHECK.md#the-installed-release-baseline'],
  ['update-to-a-named-release', 'INSTALL-UPDATE.md'],
  ['activate-cleanup-protection-after-an-update', 'INSTALL-UPDATE.md#activate-cleanup-protection-after-an-update'],
  ['when-a-release-needs-a-setting', 'INSTALL-UPDATE.md#when-a-release-needs-a-setting'],
  ['results-and-recovery', 'INSTALL-UPDATE.md#results-and-recovery'],
  ['settings-chosen-at-install', 'INSTALL-UPDATE.md#settings-chosen-at-install'],
  ['settings-a-session-reads', 'INSTALL-SETTINGS-REFERENCE.md'],
  ['install-the-queue-panel-on-a-machine', 'INSTALL-QUEUE-PANEL.md'],
  ['what-it-writes-and-replaces', 'INSTALL-QUEUE-PANEL.md#what-it-writes-and-replaces'],
  ['refusals-and-exit-codes', 'INSTALL-QUEUE-PANEL.md#refusals-and-exit-codes'],
  ['release-protocol-reference', 'INSTALL-RELEASE-REFERENCE.md'],
  ['versions-and-release-records', 'INSTALL-RELEASE-REFERENCE.md#versions-and-release-records'],
];

// Headings in document order as { level, slug, body }, where body is the text up to the next heading. Slugs follow
// Docusaurus's github-slugger: lowercase, punctuation dropped, spaces to hyphens, a repeat gets -1, -2 and so on.
// Fenced blocks are blanked first, so a `#` line inside one is no heading.
function markdownHeadings(markdown) {
  const used = new Set();
  const headings = [];
  for (const line of blankFencedBlocks(markdown).split('\n')) {
    const heading = line.match(/^(#{1,6})[ \t]+(.*\S)[ \t]*$/);
    if (heading) {
      const base = heading[2].toLowerCase().replace(/[^\p{L}\p{N} -]/gu, '').replace(/ /g, '-');
      let slug = base;
      for (let n = 1; used.has(slug); n += 1) slug = `${base}-${n}`;
      used.add(slug);
      headings.push({ level: heading[1].length, slug, body: '' });
    } else if (headings.length) {
      headings.at(-1).body += `${line}\n`;
    }
  }
  return headings;
}

test('old install guide anchors land on their matching section', () => {
  const oldSlugs = new Set(INSTALL_ANCHOR_PAIRS.map(([oldSlug]) => oldSlug));
  const guide = markdownHeadings(readFileSync(path.join(root, 'docs/INSTALL.md'), 'utf8')).filter(({ level, slug }) => level > 1 && oldSlugs.has(slug));
  assert.deepEqual(guide.map(({ slug }) => slug), INSTALL_ANCHOR_PAIRS.map(([oldSlug]) => oldSlug),
    'docs/INSTALL.md keeps every old section heading in order');
  for (const [index, [oldSlug, destination]] of INSTALL_ANCHOR_PAIRS.entries()) {
    const [file, anchor] = destination.split('#');
    assert.equal(guide[index].body.match(/\]\(([^)\s]+)\)/)?.[1], destination, `${oldSlug} links first to ${destination}`);
    const page = path.join(root, 'docs', file);
    assert.ok(existsSync(page), `${oldSlug} destination ${file} exists under docs/`);
    if (anchor !== undefined) {
      assert.ok(markdownHeadings(readFileSync(page, 'utf8')).some((heading) => heading.slug === anchor),
        `${oldSlug} destination #${anchor} is a heading of ${file}`);
    }
  }
});

// Runs the real docs-site/preview.mjs, which serves through docs-site/serve.mjs, as its own process in a fresh tree. The real handler is a site package the script
// suites never install, so a stand-in answers every request with the url and options the preview handed it. Settles
// with the first line the preview prints while it serves (status null), or with its exit when it stops first.
function startPreview(t, args = []) {
  const tree = realpathSync(mkdtempSync(path.join(tmpdir(), 'fabraik-preview-')));
  const handler = path.join(tree, 'docs-site/node_modules/serve-handler');
  mkdirSync(handler, { recursive: true });
  for (const file of ['preview.mjs', 'serve.mjs']) copyFileSync(path.join(root, 'docs-site', file), path.join(tree, 'docs-site', file));
  writeFileSync(path.join(handler, 'package.json'), JSON.stringify({ name: 'serve-handler', main: 'index.js' }));
  writeFileSync(path.join(handler, 'index.js'),
    'module.exports = (request, response, options) => response.end(JSON.stringify({ url: request.url, options }));\n');
  const child = spawn(process.execPath, [path.join(tree, 'docs-site/preview.mjs'), ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  const closed = once(child, 'close').then(([status]) => ({ status, stdout, stderr }));
  const printed = new Promise((resolve) => child.stdout.on('data', (chunk) => {
    stdout += chunk;
    if (stdout.includes('\n')) resolve({ status: null, stdout, stderr });
  }));
  t.after(async () => {
    child.kill();
    await closed;
    rmSync(tree, { recursive: true, force: true });
  });
  return { tree, result: Promise.race([printed, closed]) };
}

test('docs preview serves each tree on its own free port and prints the address', async (t) => {
  const config = await canonicalConfig();
  const rootPackage = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  const sitePackage = JSON.parse(readFileSync(path.join(root, 'docs-site/package.json'), 'utf8'));
  assert.equal(rootPackage.scripts['tree:docs:preview'], 'node docs-site/build.mjs && npm --prefix docs-site run serve --');
  assert.equal(sitePackage.scripts.serve, 'node preview.mjs');
  assert.equal(config.baseUrl, '/');

  const previews = [startPreview(t), startPreview(t)];
  const results = await Promise.all(previews.map(({ result }) => result));
  const ports = [];
  for (const [index, { tree }] of previews.entries()) {
    const { status, stdout, stderr } = results[index];
    const line = stdout.match(/^Serving (.+) at http:\/\/127\.0\.0\.1:(\d+)\/\n$/);
    assert.ok(line, `preview ${index} prints its address, got status ${status}, stdout ${JSON.stringify(stdout)}, stderr ${JSON.stringify(stderr)}`);
    assert.equal(line[1], path.join(tree, 'docs-site/build'));
    ports.push(line[2]);
    const response = await fetch(`http://127.0.0.1:${line[2]}/docs/HTML-RENDERING`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      url: '/docs/HTML-RENDERING',
      options: { public: path.join(tree, 'docs-site/build'), cleanUrls: true, directoryListing: false },
    });
  }
  assert.notEqual(ports[0], ports[1], 'two previews started together bind different ports');
});

test('docs preview refuses an argument and serves nothing', async (t) => {
  const { result } = startPreview(t, ['--port', '8080']);
  const { status, stdout, stderr } = await result;
  assert.equal(status, 2);
  assert.equal(stdout, '');
  assert.match(stderr, /^usage: /);
});

// A fresh tree holding the real docs-site/open.mjs and serve.mjs and stand-ins for everything they run: a package
// manager (`npm_execpath`) that records `ci` and installs the `serve-handler` stand-in, a build that records which
// FABRAIK_DOCS_ inputs it sees and writes docs-site/build/index.html, and an xdg-open, the only command on PATH, that
// records its arguments (`withOpener: false` leaves none). Every stand-in appends its name to one calls file, in the order the commands ran.
function openFixture(t, { buildFails = false, openerStatus = 0, withOpener = true } = {}) {
  const tree = realpathSync(mkdtempSync(path.join(tmpdir(), 'fabraik-open-')));
  t.after(() => rmSync(tree, { recursive: true, force: true }));
  const site = path.join(tree, 'docs-site');
  const bin = path.join(tree, 'bin');
  mkdirSync(bin, { recursive: true });
  mkdirSync(site);
  for (const file of ['open.mjs', 'serve.mjs']) copyFileSync(path.join(root, 'docs-site', file), path.join(site, file));
  const files = { calls: path.join(tree, 'calls.txt'), buildInputs: path.join(tree, 'build-inputs.json'), openerArguments: path.join(tree, 'opener-arguments.txt') };
  const npm = path.join(tree, 'npm-cli.mjs');
  writeFileSync(npm, [
    "import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';",
    "import path from 'node:path';",
    `appendFileSync(${JSON.stringify(files.calls)}, \`npm \${process.argv.slice(2).join(' ')} in \${process.cwd()}\\n\`);`,
    "const handler = path.join(process.cwd(), 'node_modules/serve-handler');",
    'mkdirSync(handler, { recursive: true });',
    "writeFileSync(path.join(handler, 'package.json'), JSON.stringify({ name: 'serve-handler', main: 'index.js' }));",
    `writeFileSync(path.join(handler, 'index.js'), ${JSON.stringify([
      "const { appendFileSync, readFileSync } = require('node:fs');",
      "const path = require('node:path');",
      `appendFileSync(${JSON.stringify(files.calls)}, 'serve-handler loaded\\n');`,
      "module.exports = (request, response, options) => response.end(readFileSync(path.join(options.public, 'index.html')));",
    ].join('\n'))});`,
  ].join('\n'));
  writeFileSync(path.join(site, 'build.mjs'), [
    "import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';",
    `appendFileSync(${JSON.stringify(files.calls)}, 'build\\n');`,
    `writeFileSync(${JSON.stringify(files.buildInputs)}, JSON.stringify(Object.keys(process.env).filter((name) => name.startsWith('FABRAIK_DOCS_'))));`,
    buildFails ? 'process.exit(1);' : '',
    "mkdirSync(new URL('./build', import.meta.url), { recursive: true });",
    "writeFileSync(new URL('./build/index.html', import.meta.url), 'the built page');",
  ].join('\n'));
  if (withOpener) {
    writeFileSync(path.join(bin, 'xdg-open'), [
      '#!/bin/sh',
      `for argument in "$@"; do printf '%s\\n' "$argument" >> '${files.openerArguments}'; done`,
      `echo xdg-open >> '${files.calls}'`,
      `exit ${openerStatus}`,
    ].join('\n'), { mode: 0o755 });
  }
  return { tree, site, bin, npm, files };
}

const readCalls = (fixture) => existsSync(fixture.files.calls) ? readFileSync(fixture.files.calls, 'utf8').split('\n').filter(Boolean) : [];

// Runs the real docs-site/open.mjs as its own process, in the folder npm runs a site script from, with the hosted inputs
// seeded into its environment. `waitFor(pattern)` settles with the first match in everything printed so far and later,
// or rejects when the process ends first; `closed` settles with its exit.
function startOpen(t, fixture, { args = /** @type {string[]} */ ([]), withoutNpm = false } = {}) {
  const env = {
    ...process.env, PATH: fixture.bin, npm_execpath: fixture.npm,
    FABRAIK_DOCS_PUBLISHED: '["v0.1.0"]', FABRAIK_DOCS_RELEASE: 'v0.1.0', FABRAIK_DOCS_FACTS: '{}',
  };
  if (withoutNpm) delete env.npm_execpath;
  const child = spawn(process.execPath, [path.join(fixture.site, 'open.mjs'), ...args], { cwd: fixture.site, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  let printed = '';
  const checks = new Set();
  const feed = (stream) => (chunk) => {
    printed += chunk;
    if (stream === 'stdout') stdout += chunk; else stderr += chunk;
    for (const check of checks) check();
  };
  child.stdout.on('data', feed('stdout'));
  child.stderr.on('data', feed('stderr'));
  const closed = once(child, 'close').then(([status]) => ({ status, stdout, stderr }));
  const waitFor = (pattern) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      checks.delete(check);
      reject(new Error(`open.mjs printed no ${pattern} within 10 s: ${JSON.stringify(printed)}`));
    }, 10_000);
    const check = () => {
      const match = pattern.exec(printed);
      if (match) { clearTimeout(timer); checks.delete(check); resolve(match); }
    };
    checks.add(check);
    closed.then((result) => {
      clearTimeout(timer);
      reject(new Error(`open.mjs exited ${result.status} before printing ${pattern}: ${JSON.stringify(printed)}`));
    });
    check();
  });
  t.after(async () => {
    child.kill();
    await closed;
  });
  return { waitFor, closed };
}

// Settles once `condition()` holds, looking again every 20 ms, and fails after 10 s so a command that never ran does not hang the suite.
async function until(condition, what) {
  for (let attempt = 0; attempt < 500 && !condition(); attempt += 1) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(condition(), `${what} did not happen`);
}

// Settles with the exit of an open process, and fails after 10 s so one that keeps running does not hang the suite;
// `startOpen` kills it in cleanup.
async function exitOf(open) {
  let timer;
  const capped = new Promise((resolve) => { timer = setTimeout(resolve, 10_000, null); });
  const result = await Promise.race([open.closed, capped]);
  clearTimeout(timer);
  assert.ok(result, 'open.mjs had not exited 10 s after it started');
  return result;
}

test('docs open installs the site packages, builds, serves and opens the browser at the printed address, and keeps serving when the browser cannot open', { skip: process.platform !== 'linux' && 'the browser stand-in is a shell script run through xdg-open' }, async (t) => {
  const fixture = openFixture(t);
  const open = startOpen(t, fixture);
  const [, directory, address] = await open.waitFor(/^Serving (.+) at (http:\/\/127\.0\.0\.1:\d+\/)$/m);
  assert.equal(directory, path.join(fixture.site, 'build'));
  await until(() => readCalls(fixture).includes('xdg-open'), 'opening the browser');
  assert.deepEqual(readCalls(fixture), [`npm ci --ignore-scripts in ${fixture.site}`, 'build', 'serve-handler loaded', 'xdg-open']);
  assert.deepEqual(JSON.parse(readFileSync(fixture.files.buildInputs, 'utf8')), [], 'the build sees no hosted input');
  assert.equal(readFileSync(fixture.files.openerArguments, 'utf8'), `${address}\n`, 'the browser opens at the printed address and nothing else');
  assert.equal(await (await fetch(address)).text(), 'the built page');

  const unopened = openFixture(t, { openerStatus: 1 });
  const refused = startOpen(t, unopened);
  const [, printedAddress] = await refused.waitFor(/^Serving .+ at (http:\/\/127\.0\.0\.1:\d+\/)$/m);
  const [, namedAddress] = await refused.waitFor(/^docs:open: could not open a browser \(.+\); open (\S+) yourself\.$/m);
  assert.equal(namedAddress, printedAddress);
  assert.equal(await (await fetch(printedAddress)).text(), 'the built page', 'it keeps serving');

  const missing = openFixture(t, { withOpener: false });
  const absent = startOpen(t, missing);
  const [, servedAddress] = await absent.waitFor(/^Serving .+ at (http:\/\/127\.0\.0\.1:\d+\/)$/m);
  const [, absentAddress] = await absent.waitFor(/^docs:open: could not open a browser \(.+\); open (\S+) yourself\.$/m);
  assert.equal(absentAddress, servedAddress, 'no browser command on PATH gives the same message');
  assert.equal(await (await fetch(servedAddress)).text(), 'the built page', 'it keeps serving');
});

test('docs open stops before serving when the build fails, refuses an argument or a missing package manager, names each platform\'s browser command, and the site package names its build and open commands', async (t) => {
  const { openerFor } = await import('../../docs-site/open.mjs');
  assert.deepEqual(['darwin', 'win32', 'linux', 'freebsd'].map(openerFor), ['open', 'explorer.exe', 'xdg-open', 'xdg-open']);

  const failing = openFixture(t, { buildFails: true });
  const failed = await exitOf(startOpen(t, failing));
  assert.equal(failed.status, 1);
  assert.doesNotMatch(failed.stdout, /Serving/);
  assert.deepEqual(readCalls(failing), [`npm ci --ignore-scripts in ${failing.site}`, 'build'], 'a failed build serves and opens nothing');
  assert.ok(!existsSync(failing.files.openerArguments), 'no browser was started');

  const refusing = openFixture(t);
  const withArgument = await exitOf(startOpen(t, refusing, { args: ['--port', '8080'] }));
  assert.equal(withArgument.status, 2);
  assert.equal(withArgument.stderr, 'usage: npm --prefix docs-site run docs:open (it takes no arguments)\n');
  assert.equal(withArgument.stdout, '');

  const bare = openFixture(t);
  const withoutNpm = await exitOf(startOpen(t, bare, { withoutNpm: true }));
  assert.equal(withoutNpm.status, 1);
  assert.equal(withoutNpm.stderr, 'docs:open: npm_execpath is not set; run it as npm --prefix docs-site run docs:open\n');
  assert.deepEqual(readCalls(bare), [], 'no package manager runs');

  const { scripts } = JSON.parse(readFileSync(path.join(root, 'docs-site/package.json'), 'utf8'));
  assert.equal(scripts['docs:build'], 'node build.mjs');
  assert.equal(scripts['docs:open'], 'node open.mjs');
});

// new behaviour: the site renders the pull request template and every skill as written, with Docusaurus's own default
// underscore excludes, no markdown preprocessor and no title the site gives the template.
test('a workflow site renders the pull request template, the pr skill and every vendored skill as written', async (t) => {
  const config = await canonicalConfig(siteClone(t, {
    profile: { documents: ['.agents/skills/**/*.md', '.github/pull_request_template.md'], sidebar: [], agentsNoteGroups: [] },
  }));

  assert.deepEqual(config.presets[0][1].docs.exclude, ['**/_*.{js,jsx,ts,tsx,md,mdx}', '**/_*/**']);
  assert.equal(config.markdown.preprocessor, undefined);
  const { frontMatter } = await config.markdown.parseFrontMatter({
    filePath: path.join(root, '.github/pull_request_template.md'),
    fileContent: '',
    defaultParseFrontMatter: async () => ({ frontMatter: {} }),
  });
  assert.deepEqual(frontMatter, {});
});
