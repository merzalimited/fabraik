// An adopter and a standalone product build their documentation sites from shared site files and their own documents
// and profiles. A product can also be built from its root by a builder outside it. Recurring cost: seven full builds, one
// broken-link build that stops before indexing, and early refusals.
// The site builds use the packages installed in this checkout and skip where those packages are absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { DomUtils, parseDocument } from 'htmlparser2';
import { load } from 'js-yaml';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';
import { parseSiteProfile } from '../../docs-site/site-profile.mjs';
import { gitEnvironment } from './factory-sync.mjs';
import { runSample, runSampleGit } from '../integration/init-fixture.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sitePackages = path.join(root, 'docs-site/node_modules');
const noSitePackages = !existsSync(path.join(sitePackages, '@docusaurus/core/package.json'))
  && 'the site packages are not installed here (npm ci --ignore-scripts --prefix docs-site)';

// Every address the sample's documents give, written out by hand; the output holds index.html under each, plus 404.html.
const PAGES = [
  '/',
  '/docs/AI-WORKFLOW-widget/',
  '/handbook/extra/',
  '/handbook/guide/',
  '/handbook/releases/v1.0.0/',
  '/handbook/releases/v1.1.0/',
];
const FABRAIK_NAMES = ['Fabraik documentation', 'fabraik-docs.pages.dev', 'zaingulel/fabraik'];
const WORKFLOW = '.github/workflows/docs-site-build.yml';
const STANDALONE_FOLDER = 'fabraik-docs-v1.2.3';
const STANDALONE_TITLE = 'Zephyr Works Widget Handbook';
const BRAND_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16"/></svg>\n';

const SKILL = '---\nname: hello\ndescription: Greets a widget owner.\n---\n# Hello\n\nSay hello to the widget owner.\n';
const GUIDE = [
  '# The widget guide',
  '',
  'This guide sets up a widget.',
  '',
  '## Install the widget',
  '',
  'Run the installer once. The zephyrine coil ships inside.',
  '',
  'The coil colour is `#155a75`.',
  '',
  '```sh',
  'npm install widget',
  '```',
  '',
  '### Check the coil',
  '',
  'Read [the extra notes](extra.md#extra-notes) before you start.',
  '',
  'See [widget settings](../docs/AI-WORKFLOW-widget.md#widget-settings) for the workflow.',
  '',
  '![Coil layout](images/wide.svg)',
  '',
  'The quillwort marks sit beside each terminal.',
  '',
  '![Coil icon](images/icon.svg)',
  '',
  'The drawing ![Coil in a sentence](images/wide.svg) shows the winding.',
  '',
  '[![Coil with a link](images/wide.svg)](extra.md)',
  '',
].join('\n');

const PROFILE = {
  title: 'Widget handbook',
  url: 'https://widgets-docs.example.org',
  repository: 'octocat/widgets',
  brand: {
    folder: 'handbook/brand',
    logo: { light: 'mark 1.svg', dark: 'mark 1.svg' },
    icons: [{ rel: 'icon', file: 'mark 1.svg', type: 'image/svg+xml' }],
  },
  documents: ['README.md', 'handbook/**/*.md', 'docs/**/*.md'],
  sidebar: [
    { type: 'category', label: 'Start', collapsed: false, items: [{ type: 'doc', id: 'README', label: 'Widgets' }, 'handbook/guide'] },
    { type: 'category', label: 'Widget workflow', collapsed: false, items: ['docs/AI-WORKFLOW-widget'] },
    { type: 'unplaced', dirName: 'handbook', label: 'More pages' },
    { type: 'category', label: 'Releases', collapsed: false, items: [{ type: 'releaseNotes', dirName: 'handbook/releases' }] },
  ],
};

const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const [SEAT_FRONT_MATTER] = /** @type {RegExpMatchArray} */ (readFileSync(path.join(root, '.claude/agents/explorer.md'), 'utf8').match(/^---\n[\s\S]*?\n---\n/));
const SEAT = `${SEAT_FRONT_MATTER}# Explorer\n\nFinds where a widget's code lives.\n`;
const CANONICAL = 'octocat/workflow-source';
const MANIFEST = {
  canonical: CANONICAL,
  entries: [
    { path: '.agents/skills/hello/SKILL.md', sha256: sha256(SKILL) },
    { path: '.claude/agents/explorer.md', sha256: sha256(SEAT) },
    { path: '.claude/skills/hello/SKILL.md', sha256: sha256(SKILL) },
    // The tree runs Claude Code only, so it holds no Codex seat.
    { path: '.codex/agents/explorer.toml', sha256: '0'.repeat(64) },
    // The docs site is local, so the tree holds no build workflow.
    { path: WORKFLOW, sha256: '0'.repeat(64) },
  ],
};
const manifestText = (manifest) => `${JSON.stringify(manifest, null, 2)}\n`;
const listedPaths = () => JSON.parse(readFileSync(path.join(root, '.agents/factory-manifest.json'), 'utf8')).entries.map((entry) => entry.path);

function sampleWriter(target) {
  return (file, content) => {
    mkdirSync(path.dirname(path.join(target, file)), { recursive: true });
    writeFileSync(path.join(target, file), content);
  };
}

// Only manifest-listed site files and script modules can satisfy the site's imports in this repository.
function writeSample(target, extraFiles) {
  const write = sampleWriter(target);
  const listed = listedPaths();
  for (const file of listed) {
    if (file.startsWith('docs-site/') || (/^scripts\/lib\/[^/]+\.mjs$/.test(file) && !file.endsWith('.test.mjs'))) {
      write(file, readFileSync(path.join(root, file)));
    }
  }

  write('.agents/factory-settings.json', `${JSON.stringify({ version: 1, runtimes: ['claude'], seats: {}, docsSite: 'local' }, null, 2)}\n`);
  write('.agents/factory-manifest.json', manifestText(MANIFEST));
  write('.agents/docs-site.json', `${JSON.stringify(PROFILE, null, 2)}\n`);
  mkdirSync(path.join(target, '.agents/upstream'), { recursive: true });
  write('.agents/skills/hello/SKILL.md', SKILL);
  write('.claude/skills/hello/SKILL.md', SKILL);
  write('.claude/agents/explorer.md', SEAT);
  write('README.md', '# Widgets\n\nThe widgets handbook.\n');
  write('AGENTS.md', '# Widget agents\n\n<!-- factory-shared:start -->\nShared rules for agents.\n<!-- factory-shared:end -->\n\nRules for this repository.\n');
  write('docs/AI-WORKFLOW-widget.md', '# Widget workflow\n\n## Widget settings\n\nChoose a coil for the widget.\n');
  write('handbook/guide.md', GUIDE);
  write('handbook/images/wide.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360"/></svg>\n');
  write('handbook/images/icon.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32"/></svg>\n');
  write('handbook/extra.md', '# Extra pages\n\n## Extra notes\n\nSpare notes about widgets.\n');
  write('handbook/releases/v1.0.0.md', '# Widgets v1.0.0\n\nThe first release.\n');
  write('handbook/releases/v1.1.0.md', '# Widgets v1.1.0\n\nThe second release.\n');
  write('handbook/brand/mark 1.svg', BRAND_SVG);
  write('package.json', `${JSON.stringify({ name: 'widgets', private: true, scripts: { 'docs:build': 'node docs-site/build.mjs' } }, null, 2)}\n`);
  for (const [file, content] of Object.entries(extraFiles)) write(file, content);
}

const STANDALONE_GUIDE = '# The widget guide\n\n## Install the widget\n\nThe zephyrine coil ships inside.\n\n## Check the coil\n\nCheck its fit.\n';

function writeStandaloneSample(target, extraFiles) {
  const write = sampleWriter(target);
  for (const file of listedPaths()) {
    if (!file.startsWith('docs-site/') || ['docs-site/build-releases.mjs', 'docs-site/release-catalog.mjs'].includes(file)) continue;
    write(file.replace('docs-site/', STANDALONE_FOLDER + '/'), readFileSync(path.join(root, file)));
  }
  writeProduct(target, extraFiles);
}

// The product's own files alone: its profile, pages and branding.
function writeProduct(target, extraFiles) {
  const write = sampleWriter(target);
  const { url, repository, brand } = PROFILE;
  const profile = {
    title: STANDALONE_TITLE, url, repository, brand,
    documents: ['README.md', 'handbook/guide.md'],
    sidebar: [{ type: 'category', label: 'Start', collapsed: false, items: ['README', 'handbook/guide'] }],
  };
  for (const [file, content] of Object.entries({
    'docs-site.json': JSON.stringify(profile),
    'README.md': '# Widgets\n\nThe widgets handbook.\n',
    'handbook/guide.md': STANDALONE_GUIDE,
    'handbook/brand/mark 1.svg': BRAND_SVG,
    ...extraFiles,
  })) write(file, content);
}

const hasClass = (name) => (element) => (element.attribs.class ?? '').split(/\s+/).includes(name);
const findAll = (test, node) => DomUtils.findAll(test, [node]);
const findOne = (test, node) => DomUtils.findOne(test, [node]);
const text = (node) => DomUtils.textContent(node);

// The nearest enclosing element of this name, or null.
function ancestor(node, name) {
  for (let above = node.parent; above; above = above.parent) if (DomUtils.isTag(above) && above.name === name) return above;
  return null;
}

// Each top-level sidebar group: its label and the addresses it lists, which a collapsed group renders none of.
function sidebarGroups(page) {
  const nav = findOne((element) => element.name === 'nav' && element.attribs['aria-label'] === 'Docs sidebar', page);
  const list = findOne((element) => element.name === 'ul', nav);
  return /** @type {NonNullable<ReturnType<typeof findOne>>} */ (list).children.filter(DomUtils.isTag).map((item) => {
    const [heading, ...links] = DomUtils.getElementsByTagName('a', item);
    return { label: text(heading), links: links.map((link) => link.attribs.href) };
  });
}

// A committed sample repository, with `extraFiles` (path to content) tracked beside its own, and, where it holds a
// builder folder, the site packages linked in after the commit so its history holds only its own files.
/**
 * @param {import('node:test').TestContext} t
 * @param {{ builderFolder?: string, writeFiles: (target: string, extraFiles: object) => void, extraFiles: object }} options
 */
function committedSample(t, { builderFolder, writeFiles, extraFiles }) {
  const dir = mkdtempSync(path.join(tmpdir(), 'docs-site-sample-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const target = path.join(dir, 'widgets');
  const env = {
    ...gitEnvironment(), GIT_CONFIG_GLOBAL: path.join(dir, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Sample fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
    GIT_COMMITTER_NAME: 'Sample fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
    // A local build needs no account: gh has no sign-in here and no published releases are handed in.
    GH_CONFIG_DIR: path.join(dir, 'gh'),
    // The linked node_modules would otherwise take the sample's entries into this checkout's webpack cache.
    DOCUSAURUS_NO_PERSISTENT_CACHE: '1',
    // The generated client configuration and global data are read back from a folder the test knows.
    DOCUSAURUS_GENERATED_FILES_DIR_NAME: '.docusaurus',
  };
  for (const name of ['FABRAIK_DOCS_PUBLISHED', 'GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN']) delete env[name];
  mkdirSync(env.GH_CONFIG_DIR);
  writeFileSync(env.GIT_CONFIG_GLOBAL, '');
  const sample = { target, env };
  writeFiles(target, extraFiles);
  runSampleGit(sample, 'init', '--quiet', '--initial-branch=main');
  runSampleGit(sample, 'add', '--all');
  // Forced, so an ignore file among the tracked site files cannot drop a file the test commits by intent.
  if (Object.keys(extraFiles).length > 0) runSampleGit(sample, 'add', '--force', '--', ...Object.keys(extraFiles));
  runSampleGit(sample, 'commit', '--quiet', '-m', 'sample');
  const commit = runSampleGit(sample, 'rev-parse', 'HEAD');
  if (builderFolder) symlinkSync(sitePackages, path.join(target, builderFolder, 'node_modules'), 'junction');
  return { sample, target, commit };
}

function sampleRepository(t, extraFiles = {}) {
  return committedSample(t, { builderFolder: 'docs-site', writeFiles: writeSample, extraFiles });
}

/** @param {(target: string) => void} [prepare] */
function runStandaloneSample(t, extraFiles = {}, prepare) {
  const { sample, target } = committedSample(t, { builderFolder: STANDALONE_FOLDER, writeFiles: writeStandaloneSample, extraFiles });
  prepare?.(target);
  return buildStandaloneSample(sample);
}

function buildStandaloneSample(sample) {
  return {
    build: runSample(sample, 'npm', ['--prefix', STANDALONE_FOLDER, 'run', 'docs:build']),
    out: path.join(sample.target, STANDALONE_FOLDER, 'build'),
  };
}

// Docusaurus prefers docusaurus.config.js over the site's own .mjs, so a build that loads this wrapper shows its item.
const WRAPPER_CONFIG = [
  "import config from './docusaurus.config.mjs';",
  '',
  "const items = [...config.themeConfig.navbar.items, { label: 'WRAPPER-WITNESS', href: '/', position: 'left' }];",
  'export default { ...config, themeConfig: { ...config.themeConfig, navbar: { ...config.themeConfig.navbar, items } } };',
  '',
].join('\n');

// A product committed at <tmp>/widgets with no builder files, and beside it a builder at <tmp>/builder/docs-site holding
// the manifest-listed site files, the wrapper configuration and the only link to the site packages.
function productRootSample(t, extraFiles = {}) {
  const { sample, target, commit } = committedSample(t, { writeFiles: writeProduct, extraFiles });
  const builder = path.join(path.dirname(target), 'builder');
  const write = sampleWriter(builder);
  for (const file of listedPaths()) if (file.startsWith('docs-site/')) write(file, readFileSync(path.join(root, file)));
  write('docs-site/docusaurus.config.js', WRAPPER_CONFIG);
  const siteDir = path.join(builder, 'docs-site');
  symlinkSync(sitePackages, path.join(siteDir, 'node_modules'), 'junction');
  return { sample, target, commit, builder, siteDir, out: path.join(siteDir, 'build') };
}

function buildProductRoot({ sample, siteDir }, productRoot, env = {}) {
  return runSample(sample, 'npm', ['run', 'docs:build'], { cwd: siteDir, env: { ...sample.env, ...env, FABRAIK_DOCS_PRODUCT_ROOT: productRoot } });
}

const LINKED_BRAND_ENTRY = `${PROFILE.brand.folder}/icons/linked`;

function linkBrandEntry(target) {
  const emptyFolder = path.join(target, 'empty-brand-target');
  const link = path.join(target, LINKED_BRAND_ENTRY);
  mkdirSync(emptyFolder);
  mkdirSync(path.dirname(link));
  symlinkSync(emptyFolder, link, 'junction');
}

function siteOutputFiles(out) {
  return readdirSync(out, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    .map((entry) => path.relative(out, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));
}

// Pagefind writes one gzip record per page: pagefind_dcd, then JSON.
function pagefindFragments(out) {
  const fragmentFolder = path.join(out, 'pagefind/fragment');
  return readdirSync(fragmentFolder).map((file) => {
    const bytes = gunzipSync(readFileSync(path.join(fragmentFolder, file)));
    assert.equal(bytes.subarray(0, 12).toString(), 'pagefind_dcd', file);
    return JSON.parse(bytes.subarray(12).toString());
  });
}

function assertGuideSearchSection(fragments) {
  const guideRecord = fragments.find((fragment) => fragment.url === '/handbook/guide/');
  const anchor = (id) => guideRecord.anchors.find((entry) => entry.id === id).location;
  const word = guideRecord.content.split(/\s+/).findIndex((entry) => entry.includes('zephyrine'));
  assert.ok(anchor('install-the-widget') <= word && word < anchor('check-the-coil'), 'zephyrine is word ' + word
    + ', outside the install section: ' + JSON.stringify(guideRecord.anchors));
}

// Every output file and search record as bytes, labelled for a failure message.
function searchedBytes(out, outputFiles, fragments) {
  return [
    ...outputFiles.map((file) => [file, readFileSync(path.join(out, file))]),
    ...fragments.map((fragment) => [`search record ${fragment.url}`, Buffer.from(JSON.stringify(fragment))]),
  ];
}

const namesIn = (searched, names) => searched.flatMap(([file, bytes]) => names.filter((name) => bytes.includes(name)).map((name) => `${file}: ${name}`));

// The one code block of the owner page that carries this language and file title.
function ownerPageExample(lang, file) {
  const page = fromMarkdown(readFileSync(path.join(root, 'docs/INSTALL-DOCS-SITE.md'), 'utf8'), { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
  const examples = [];
  const collect = (node) => {
    if (node.type === 'code' && node.lang === lang && node.meta === `title="${file}"`) examples.push(node.value);
    for (const child of node.children ?? []) collect(child);
  };
  collect(page);
  assert.equal(examples.length, 1, `the owner page holds one ${file} example`);
  return examples[0];
}

const startingProfile = () => parseSiteProfile(ownerPageExample('json', '.agents/docs-site.json'));

const WORKFLOW_FIELDS = ['sharedPaths', 'vendoredSkills', 'runtimes', 'sharedFrom'];

// Every workflow field with a value, found anywhere in a parsed object.
function workflowFieldValues(value, where = '$') {
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, child]) => {
    const here = `${where}.${key}`;
    const filled = WORKFLOW_FIELDS.includes(key) && child !== null && !(Array.isArray(child) && child.length === 0);
    return filled ? [`${here} = ${JSON.stringify(child)}`] : workflowFieldValues(child, here);
  });
}

// What the build hands the browser besides pages: the generated client configuration and the global data.
async function clientWorkflowFields(target) {
  const generated = path.join(target, 'docs-site/.docusaurus');
  const { default: config } = await import(pathToFileURL(path.join(generated, 'docusaurus.config.mjs')).href);
  const globalData = JSON.parse(readFileSync(path.join(generated, 'globalData.json'), 'utf8'));
  return [...workflowFieldValues(config, 'config'), ...workflowFieldValues(globalData, 'globalData')];
}

// A repository build from the install guide's starting profile, which keeps the release pages out and so sends no
// workflow page.
function buildStartingSample(t) {
  const { sample, target } = sampleRepository(t, {
    '.agents/docs-site.json': `${JSON.stringify({ ...startingProfile(), documents: ['README.md', 'handbook/*.md'] }, null, 2)}\n`,
    'handbook/guide.md': STANDALONE_GUIDE,
    '.agents/upstream/acme/zephyr-vendored/SKILL.md': SKILL,
  });
  const build = runSample(sample, 'npm', ['run', 'docs:build']);
  assert.equal(build.status, 0, build.diagnostic);
  const out = path.join(target, 'docs-site/build');
  const outputFiles = siteOutputFiles(out);
  return { target, outputFiles, searched: searchedBytes(out, outputFiles, pagefindFragments(out)) };
}

test('a sample repository builds its own site with its own pages, links and search', { skip: noSitePackages }, (t) => {
  const { sample, target, commit } = sampleRepository(t);
  const profilePath = path.join(target, '.agents/docs-site.json');
  const profile = readFileSync(profilePath);

  const started = performance.now();
  const build = runSample(sample, 'npm', ['run', 'docs:build']);
  t.diagnostic(`sample build: ${Math.round(performance.now() - started)} ms`);
  assert.equal(build.status, 0, build.diagnostic);
  assert.deepEqual(readFileSync(profilePath), profile, 'the site build preserves the profile bytes');

  const out = path.join(target, 'docs-site/build');
  const outputFiles = siteOutputFiles(out);
  assert.deepEqual(
    outputFiles.filter((file) => file.endsWith('.html')).sort(),
    ['404.html', ...PAGES.map((address) => `${address.slice(1)}index.html`)].sort(),
    'only product pages are rendered',
  );
  const page = (address) => parseDocument(readFileSync(path.join(out, address.slice(1), 'index.html'), 'utf8'));

  // The brand file's name has a space that a raw address would leave unencoded, so each address holds it encoded.
  assert.ok(outputFiles.includes('mark 1.svg'), 'the brand file is served at the output root');
  const home = page('/');
  const navbar = findOne((element) => element.name === 'nav' && hasClass('navbar')(element), home);
  assert.equal(findOne((element) => element.name === 'a' && text(element) === 'Reference', navbar), null, 'the navbar omits the Reference menu');
  const navbarLogos = findAll((element) => element.name === 'img', findOne(hasClass('navbar__brand'), home));
  assert.deepEqual(navbarLogos.map((logo) => logo.attribs.src), ['/mark%201.svg', '/mark%201.svg'], 'the light and dark logos');
  assert.deepEqual(
    findAll((element) => element.name === 'link' && element.attribs.rel === 'icon', home).map((icon) => icon.attribs.href),
    ['/mark%201.svg'],
  );

  // The unplaced group is open only on its own page.
  assert.deepEqual(sidebarGroups(page('/handbook/extra/')), [
    { label: 'Start', links: ['/', '/handbook/guide'] },
    { label: 'Widget workflow', links: ['/docs/AI-WORKFLOW-widget'] },
    { label: 'More pages', links: ['/handbook/extra'] },
    { label: 'Releases', links: ['/handbook/releases/v1.1.0', '/handbook/releases/v1.0.0'] },
  ]);

  const guide = page('/handbook/guide/');
  const guideContent = findOne(hasClass('theme-doc-markdown'), guide);
  const link = findOne((element) => element.name === 'a' && text(element) === 'the extra notes', guideContent);
  assert.equal(/** @type {NonNullable<ReturnType<typeof findOne>>} */ (link).attribs.href, '/handbook/extra#extra-notes');
  assert.ok(findOne((element) => element.attribs.id === 'extra-notes', page('/handbook/extra/')), 'the extra page holds the anchor the guide links');
  const widgetSettings = findOne((element) => element.name === 'a' && text(element) === 'widget settings', guideContent);
  assert.equal(widgetSettings?.attribs.href, '/docs/AI-WORKFLOW-widget#widget-settings');
  assert.ok(findOne((element) => element.attribs.id === 'widget-settings', page('/docs/AI-WORKFLOW-widget/')), 'the widget workflow holds the anchor the guide links');
  const toc = findOne(hasClass('theme-doc-toc-desktop'), guide);
  assert.deepEqual(findAll((element) => element.name === 'a', toc).map((entry) => entry.attribs.href), ['#install-the-widget', '#check-the-coil']);
  assert.deepEqual(
    findAll((element) => element.name === 'h2' || element.name === 'h3', guideContent).map((heading) => `${heading.name}#${heading.attribs.id}`),
    ['h2#install-the-widget', 'h3#check-the-coil'],
  );
  const colourCode = /** @type {NonNullable<ReturnType<typeof findOne>>} */ (findOne((element) => element.name === 'code' && text(element) === '#155a75', guideContent));
  const colourValue = /** @type {import('domhandler').Element | null} */ (colourCode.parent);
  assert.ok(colourValue?.name === 'span' && hasClass('color-value')(colourValue), 'the colour code sits in a color-value span');
  const swatch = /** @type {import('domhandler').Element | null} */ (colourCode.prev);
  assert.ok(swatch?.name === 'span' && hasClass('color-swatch')(swatch), 'a swatch span directly precedes the colour code');
  assert.equal(swatch.attribs['aria-hidden'], 'true');
  assert.match(swatch.attribs.style, /^background-color:\s*#155a75;?$/);
  const codeBlocks = findAll(hasClass('theme-code-block'), guideContent);
  assert.equal(codeBlocks.length, 1);
  assert.equal(text(findOne((element) => element.name === 'pre', codeBlocks[0])).trim(), 'npm install widget');

  // Only the large image alone in its paragraph expands.
  const images = findAll((element) => element.name === 'img', guideContent);
  assert.deepEqual(images.map((image) => image.attribs.alt), ['Coil layout', 'Coil icon', 'Coil in a sentence', 'Coil with a link']);
  assert.deepEqual(images.filter((image) => ancestor(image, 'button')).map((image) => image.attribs.alt), ['Coil layout']);
  const [expandable, ...plain] = images;
  const trigger = /** @type {import('domhandler').Element} */ (ancestor(expandable, 'button'));
  assert.equal(trigger.attribs['aria-label'], 'Expand image: Coil layout');
  assert.equal(ancestor(trigger, 'p'), null, 'the expandable image sits in no paragraph');
  for (const image of plain) assert.ok(ancestor(image, 'p'), `${image.attribs.alt} stays in its paragraph`);
  // Without JavaScript the built page offers no viewer.
  assert.ok('disabled' in trigger.attribs, 'the expand button is disabled as built');
  assert.equal(findOne((element) => element.name === 'dialog', guide), null);

  const fragments = pagefindFragments(out);
  assert.deepEqual(fragments.map((fragment) => fragment.url).sort(), [...PAGES].sort());
  assertGuideSearchSection(fragments);
  const guideRecord = fragments.find((fragment) => fragment.url === '/handbook/guide/');
  assert.ok(guideRecord.content.includes('quillwort'), 'the sentence beside the expandable image is indexed');
  assert.ok(!guideRecord.content.includes('Expand'), 'the expand hint is not indexed: ' + guideRecord.content);

  const sourceLine = /** @type {NonNullable<ReturnType<typeof findOne>>} */ (findOne(hasClass('page-source'), guide));
  assert.equal(/** @type {NonNullable<ReturnType<typeof findOne>>} */ (findOne((element) => element.name === 'a', sourceLine)).attribs.href, `https://github.com/octocat/widgets/blob/${commit}/handbook/guide.md`);

  // A local build names its commit, links no hosted site and offers no Releases disclosure.
  assert.equal(text(findOne(hasClass('build-identity'), guide)), `Local build of this checkout, based on commit ${commit.slice(0, 12)}. Uncommitted changes show here but not in source links.`);
  assert.equal(text(findOne(hasClass('release-notice'), guide)), 'This local build reads no published release, so it links no release site or hosted page.');
  const siteHost = new URL(PROFILE.url).hostname;
  const isHosted = (href) => {
    const { hostname } = new URL(href ?? '', 'https://sample.invalid/');
    return hostname === siteHost || hostname.endsWith(`.${siteHost}`);
  };
  for (const file of outputFiles.filter((name) => name.endsWith('.html'))) {
    const document = parseDocument(readFileSync(path.join(out, file), 'utf8'));
    assert.equal(findAll((element) => element.name === 'details' && element.attribs.id === 'release-menu', document).length, 0, `${file} shows a Releases disclosure`);
    assert.deepEqual(findAll((element) => element.name === 'a', document).map((anchor) => anchor.attribs.href).filter(isHosted), [], `${file} links the hosted site`);
  }
  assert.deepEqual(namesIn(searchedBytes(out, outputFiles, fragments), FABRAIK_NAMES), []);
});

test('ANTI-REGRESSION: a repository build whose profile lists only product documents publishes no workflow metadata', { skip: noSitePackages }, async (t) => {
  // Mutation: send the manifest's paths to the browser beside the sources the source notes plugin sets and this goes red.
  const { target, outputFiles, searched } = buildStartingSample(t);
  assert.ok(outputFiles.includes('handbook/guide/index.html'), 'the product guide is rendered');
  const workflowStrings = [CANONICAL, ...MANIFEST.entries.map((entry) => entry.path), 'zephyr-vendored'];
  assert.deepEqual(namesIn(searched, workflowStrings), []);
  assert.deepEqual(await clientWorkflowFields(target), []);
});

test('a standalone docs site builds only its product pages, navigation and search', { skip: noSitePackages }, (t) => {
  const { build, out } = runStandaloneSample(t);
  t.diagnostic('standalone product build exit ' + build.status);
  assert.equal(build.status, 0, build.diagnostic);

  assert.deepEqual(siteOutputFiles(out).filter((file) => file.endsWith('.html')).sort(), [
    '404.html', 'handbook/guide/index.html', 'index.html',
  ]);
  const page = (file) => parseDocument(readFileSync(path.join(out, file), 'utf8'));
  const home = page('index.html');
  const guide = page('handbook/guide/index.html');
  assert.ok(text(findOne((element) => element.name === 'title', home)).includes(STANDALONE_TITLE));
  assert.equal(readFileSync(path.join(out, 'mark 1.svg'), 'utf8'), BRAND_SVG);
  const navbar = findOne((element) => element.name === 'nav' && hasClass('navbar')(element), home);
  const logos = findAll((element) => element.name === 'img', findOne(hasClass('navbar__brand'), navbar));
  assert.deepEqual(logos.map((logo) => logo.attribs.src), ['/mark%201.svg', '/mark%201.svg']);
  assert.equal(findOne((element) => element.name === 'a' && text(element) === 'Reference', navbar), null);
  assert.deepEqual(sidebarGroups(guide), [{ label: 'Start', links: ['/', '/handbook/guide'] }]);
  for (const productPage of [home, guide]) assert.equal(findOne(hasClass('release-notice'), productPage), null);

  const stylesheets = findAll((element) => element.name === 'link' && element.attribs.rel === 'stylesheet', home);
  assert.ok(stylesheets.some(({ attribs: { href = '' } }) => /^\/(?!\/).+\.css$/.test(href)
    && /--rule-banner-panel\s*:/.test(readFileSync(path.join(out, href.slice(1)), 'utf8'))), 'a served stylesheet declares the shared theme token');

  const fragments = pagefindFragments(out);
  assert.deepEqual(fragments.map((fragment) => fragment.url).sort(), ['/', '/handbook/guide/']);
  assertGuideSearchSection(fragments);
});

test('a standalone docs site refuses bad input before producing a searchable site', { skip: noSitePackages }, (t) => {
  const cases = [
    {
      input: 'malformed product profile',
      files: { 'docs-site.json': '{\n' },
      cause: /^docs:build: Cannot read docs-site\.json: file is not JSON\b/m,
    },
    {
      input: 'broken Markdown link',
      files: { 'handbook/guide.md': STANDALONE_GUIDE + '\nSee [the missing page](missing.md).\n' },
      cause: /Markdown link with URL .*missing\.md.*handbook[\\/]guide\.md.*couldn't be resolved/,
    },
  ];
  const observed = cases.map(({ input, files, cause }) => {
    const { build, out } = runStandaloneSample(t, files);
    t.diagnostic(input + '\n' + build.diagnostic);
    return { input, status: build.status, namedCause: cause.test(build.stderr), indexed: existsSync(path.join(out, 'pagefind')) };
  });
  assert.deepEqual(observed, cases.map(({ input }) => ({ input, status: 1, namedCause: true, indexed: false })));
});

test('standalone docs review: a product pull request template renders and indexes as ordinary Markdown', { skip: noSitePackages }, (t) => {
  const template = '.github/pull_request_template';
  const paragraph = 'Check the cobalt fastener before opening a change.';
  const asset = 'icons/fastener.svg';
  const { url, repository, brand } = PROFILE;
  const { build, out } = runStandaloneSample(t, {
    'docs-site.json': JSON.stringify({
      title: STANDALONE_TITLE, url, repository, brand,
      documents: ['README.md', `${template}.md`],
      sidebar: ['README', template],
    }),
    [`${template}.md`]: `# Changes\n\n${paragraph}\n`,
    [`handbook/brand/${asset}`]: BRAND_SVG,
  });
  assert.equal(build.status, 0, build.diagnostic);
  const page = parseDocument(readFileSync(path.join(out, template, 'index.html'), 'utf8'));
  assert.ok(findOne((element) => element.name === 'p' && text(element) === paragraph, findOne(hasClass('theme-doc-markdown'), page)));
  const indexed = pagefindFragments(out).find((fragment) => fragment.url === `/${template}/`);
  assert.ok(indexed?.content.includes(paragraph), 'Pagefind indexes the template paragraph at its own address');
  assert.equal(readFileSync(path.join(out, asset), 'utf8'), BRAND_SVG);
});

test('standalone docs containment: Markdown sources resolve inside the product', async (t) => {
  const checkProductDocuments = Reflect.get(await import('../../docs-site/site-profile.mjs'), 'checkProductDocuments');
  assert.equal(typeof checkProductDocuments, 'function', 'checkProductDocuments is unavailable');

  const dir = mkdtempSync(path.join(tmpdir(), 'docs-site-sample-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const productRoot = path.join(dir, 'product');
  const write = sampleWriter(dir);
  write('product/inside.md', '# Product page\n');
  write('sibling.md', '# Synthetic sibling page\n');

  assert.doesNotThrow(() => checkProductDocuments(productRoot, ['inside.md']));
  assert.throws(() => checkProductDocuments(productRoot, ['inside.md', '../sibling.md']), /\.\.\/sibling\.md/);
});

// Docusaurus requests a page as '@site/' plus the posix form of its path relative to the site folder, which on Windows
// is absolute when the product sits on another drive than the builder.
test('a product root on another Windows drive than its builder resolves through the @site request Docusaurus generates', { skip: noSitePackages }, async () => {
  const withProductDriveAlias = Reflect.get(await import('../../docs-site/site-profile.mjs'), 'withProductDriveAlias');
  assert.equal(typeof withProductDriveAlias, 'function', 'withProductDriveAlias is unavailable');

  const siteDir = 'C:\\cache\\fabraik\\docs-preview\\ws\\docs-site';
  const productRoot = 'D:\\products\\widgets';
  const page = 'D:\\products\\widgets\\README.md';
  const alias = { '@site': siteDir };
  const result = withProductDriveAlias(siteDir, productRoot, alias, path.win32);
  assert.deepEqual(Object.keys(result), ['@site/D:/products/widgets', '@site']);
  assert.deepEqual(alias, { '@site': siteDir }, 'the alias handed in is unchanged');

  // A file system holding only the product page and the folders above it, named the Windows way.
  const folders = new Set(['C:\\', 'D:\\', 'D:\\products', productRoot]);
  const stats = (file) => {
    const name = path.win32.normalize(file);
    const isFile = name === page;
    if (!isFile && !folders.has(name)) throw Object.assign(new Error(`ENOENT: ${file}`), { code: 'ENOENT' });
    return { isFile: () => isFile, isDirectory: () => !isFile, isSymbolicLink: () => false };
  };
  const fileSystem = {
    statSync: stats,
    lstatSync: stats,
    readFileSync: (file) => { throw Object.assign(new Error(`ENOENT: ${file}`), { code: 'ENOENT' }); },
    readdirSync: () => [],
    readlinkSync: (file) => { throw Object.assign(new Error(`EINVAL: ${file}`), { code: 'EINVAL' }); },
  };
  const { ResolverFactory } = createRequire(path.join(sitePackages, 'package.json'))('enhanced-resolve');
  const resolver = ResolverFactory.createResolver({ fileSystem, useSyncFileSystemCalls: true, alias: result });
  assert.equal(resolver.resolveSync({}, siteDir, '@site/D:/products/widgets/README.md'), page);

  const sameDrive = { '@site': siteDir };
  assert.equal(withProductDriveAlias(siteDir, 'C:\\products\\widgets', sameDrive, path.win32), sameDrive);
  const posix = { '@site': '/cache/fabraik/docs-preview/ws/docs-site' };
  assert.equal(withProductDriveAlias('/cache/fabraik/docs-preview/ws/docs-site', '/products/widgets', posix, path.posix), posix);
});

test('standalone docs containment: a regular file alias confined to product branding is publishable', { skip: noSitePackages }, (t) => {
  const { sample, target } = committedSample(t, { builderFolder: STANDALONE_FOLDER, writeFiles: writeStandaloneSample, extraFiles: {} });
  const alias = 'mark-alias.svg';
  try {
    symlinkSync('mark 1.svg', path.join(target, PROFILE.brand.folder, alias), 'file');
  } catch (error) {
    if (process.platform !== 'win32' || /** @type {NodeJS.ErrnoException} */ (error).code !== 'EPERM') throw error;
    return t.skip('this Windows account may not create file symlinks (EPERM)');
  }

  const { build, out } = buildStandaloneSample(sample);
  assert.equal(build.status, 0, build.diagnostic);
  assert.deepEqual(readFileSync(path.join(out, alias)), Buffer.from(BRAND_SVG));
});

test('standalone docs review: refuses linked branding', { skip: noSitePackages }, (t) => {
  const { build, out } = runStandaloneSample(t, {}, linkBrandEntry);
  assert.deepEqual({
    status: build.status,
    namedEntry: build.stderr.replaceAll('\\', '/').includes(LINKED_BRAND_ENTRY),
    html: existsSync(out) ? siteOutputFiles(out).filter((file) => file.endsWith('.html')) : [],
    indexed: existsSync(path.join(out, 'pagefind')),
  }, { status: 1, namedEntry: true, html: [], indexed: false }, build.diagnostic);
});

test('standalone docs review: existing tracked output protection preserves a dirty product file', { skip: noSitePackages }, (t) => {
  const tracked = 'own.txt';
  const relative = `${STANDALONE_FOLDER}/build/${tracked}`;
  const dirty = 'An uncommitted edit to the tracked output.\n';
  const { build, out } = runStandaloneSample(t, { [relative]: 'A tracked product file.\n' }, (target) => {
    writeFileSync(path.join(target, relative), dirty);
  });
  assert.equal(build.status, 1, build.diagnostic);
  assert.ok(build.stderr.includes(`${STANDALONE_FOLDER}/build/ holds files the repository tracks, such as ${relative}`), build.diagnostic);
  assert.equal(readFileSync(path.join(out, tracked), 'utf8'), dirty);
  assert.deepEqual(readdirSync(out), [tracked]);
});

test('a docs site build refuses to start where the repository tracks files in its output folder, and leaves them as they were', { skip: noSitePackages }, (t) => {
  const { sample, target } = sampleRepository(t, { 'docs-site/build/own.txt': 'a file the repository tracks\n' });
  const build = runSample(sample, 'npm', ['run', 'docs:build']);
  assert.equal(build.status, 1, build.diagnostic);
  assert.match(build.stderr, /^docs:build: docs-site\/build\/ holds files the repository tracks, such as docs-site\/build\/own\.txt; the build writes that folder, so move them out of it and build again$/m);
  assert.equal(readFileSync(path.join(target, 'docs-site/build/own.txt'), 'utf8'), 'a file the repository tracks\n');
  assert.ok(!existsSync(path.join(target, 'docs-site/build/index.html')), 'nothing was built into the folder');
});

test("a product-root build renders only the product's pages from a builder outside the product and writes nothing into the product", { skip: noSitePackages }, (t) => {
  const fixture = productRootSample(t);
  const { out } = fixture;
  const build = buildProductRoot(fixture, fixture.target);
  assert.equal(build.status, 0, build.diagnostic);

  const outputFiles = siteOutputFiles(out);
  assert.deepEqual(outputFiles.filter((file) => file.endsWith('.html')).sort(), ['404.html', 'handbook/guide/index.html', 'index.html']);
  assert.equal(readFileSync(path.join(out, 'mark 1.svg'), 'utf8'), BRAND_SVG);
  const guide = parseDocument(readFileSync(path.join(out, 'handbook/guide/index.html'), 'utf8'));
  const sourceLine = findOne(hasClass('page-source'), guide);
  assert.ok(sourceLine, 'the guide carries a source line');
  assert.equal(findOne((element) => element.name === 'a', sourceLine)?.attribs.href,
    `https://github.com/octocat/widgets/blob/${fixture.commit}/handbook/guide.md`);
  const named = outputFiles.flatMap((file) => {
    const bytes = readFileSync(path.join(out, file));
    return [...FABRAIK_NAMES, 'WRAPPER-WITNESS'].filter((name) => bytes.includes(name)).map((name) => `${file}: ${name}`);
  });
  assert.deepEqual(named, []);
  assert.equal(runSampleGit(fixture.sample, 'status', '--porcelain', '--ignored'), '', 'the build wrote nothing into the product');
});

test('a product-root build outside any Git repository proceeds whatever language Git reports in', {
  skip: noSitePackages || (process.platform === 'win32' && 'the stand-in Git is a POSIX shell script'),
}, (t) => {
  const fixture = productRootSample(t);
  const realGit = runSample(fixture.sample, 'sh', ['-c', 'command -v git']).stdout.trim();
  assert.ok(path.isAbsolute(realGit), `the real git resolves to an absolute path, not ${JSON.stringify(realGit)}`);
  // A Git that reports its failures in German unless LC_ALL=C asks for its untranslated messages.
  const bin = path.join(path.dirname(fixture.target), 'german-git');
  sampleWriter(bin)('git', [
    '#!/bin/sh',
    'stderr_file=$(mktemp) || exit 1',
    `'${realGit.replaceAll("'", "'\\''")}' "$@" 2>"$stderr_file"`,
    'status=$?',
    'if [ "$status" -eq 128 ] && [ "${LC_ALL-}" != C ]; then',
    "  echo 'Schwerwiegend: Kein Git-Repository (oder irgendein Elternverzeichnis bis zum Einhängepunkt /)' >&2",
    'else',
    '  cat "$stderr_file" >&2',
    'fi',
    'rm -f "$stderr_file"',
    'exit "$status"',
    '',
  ].join('\n'));
  chmodSync(path.join(bin, 'git'), 0o755);

  const build = buildProductRoot(fixture, fixture.target, {
    PATH: `${bin}${path.delimiter}${process.env.PATH}`, LANGUAGE: 'de', LC_ALL: 'de_DE.UTF-8',
  });
  assert.equal(build.status, 0, build.diagnostic);
  assert.deepEqual(siteOutputFiles(fixture.out).filter((file) => file.endsWith('.html')).sort(), ['404.html', 'handbook/guide/index.html', 'index.html']);
});

test("ANTI-REGRESSION: a product-root build refuses a product root that is not an absolute Git worktree root, linked branding, and output its builder's worktree tracks, before producing a searchable site", { skip: noSitePackages }, (t) => {
  const rootRefusal = (productRoot) => `FABRAIK_DOCS_PRODUCT_ROOT must be the absolute path of a Git worktree root, not ${JSON.stringify(productRoot)}`;
  const ownOutput = 'docs-site/build/own.txt';
  const cases = [
    // From the builder's site folder this names the product, so only its being relative is wrong.
    { input: 'relative root', productRoot: () => path.join('..', '..', 'widgets'), cause: rootRefusal },
    { input: 'product subfolder', productRoot: ({ target }) => path.join(target, 'handbook'), cause: rootRefusal },
    { input: 'Git administrative directory', productRoot: ({ target }) => path.join(target, '.git'), cause: rootRefusal },
    {
      input: 'linked branding', productRoot: ({ target }) => target, cause: () => LINKED_BRAND_ENTRY,
      prepare: ({ target }) => linkBrandEntry(target),
    },
    {
      input: 'tracked builder output', productRoot: ({ target }) => target,
      cause: () => `docs-site/build/ holds files the repository tracks, such as ${ownOutput}`,
      prepare: ({ sample, builder }) => {
        const builderRepository = { ...sample, target: builder };
        sampleWriter(builder)(ownOutput, 'a file the builder repository tracks\n');
        runSampleGit(builderRepository, 'init', '--quiet', '--initial-branch=main');
        runSampleGit(builderRepository, 'add', '--force', '--', ownOutput);
        runSampleGit(builderRepository, 'commit', '--quiet', '-m', 'builder');
      },
    },
  ];
  const slashes = (value) => value.replaceAll('\\', '/');
  const observed = cases.map(({ input, productRoot, cause, prepare }) => {
    const fixture = productRootSample(t);
    prepare?.(fixture);
    const value = productRoot(fixture);
    const build = buildProductRoot(fixture, value);
    t.diagnostic(input + '\n' + build.diagnostic);
    const repositories = [fixture.target, fixture.builder].filter((dir) => existsSync(path.join(dir, '.git')));
    return {
      input,
      status: build.status,
      namedCause: slashes(build.stderr).includes(slashes(cause(value))),
      html: existsSync(fixture.out) ? siteOutputFiles(fixture.out).filter((file) => file.endsWith('.html')) : [],
      indexed: existsSync(path.join(fixture.out, 'pagefind')),
      trackedChanges: repositories.map((dir) => runSampleGit({ ...fixture.sample, target: dir }, 'status', '--porcelain', '--untracked-files=no')).join(''),
    };
  });
  assert.deepEqual(observed, cases.map(({ input }) => ({ input, status: 1, namedCause: true, html: [], indexed: false, trackedChanges: '' })));
});

const WORKFLOW_PATH = path.join(root, '.github/workflows/docs-site-product-build.yml');
const occurrences = (value, expression) => value.split(expression).length - 1;

test('ANTI-REGRESSION: the central product docs workflow builds only on a push or a manual run of main, with a read-only token, no secret, no cache, no persisted credentials and the builder from its own pinned commit', () => {
  assert.ok(existsSync(WORKFLOW_PATH), 'the central workflow .github/workflows/docs-site-product-build.yml exists');
  const source = readFileSync(WORKFLOW_PATH, 'utf8');
  const workflow = load(source);

  assert.deepEqual(Object.keys(workflow.on), ['workflow_call'], 'a called workflow only: no pull request, schedule or other trigger');
  assert.deepEqual(workflow.on.workflow_call ?? {}, {}, 'it takes no inputs and no secrets');
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  assert.equal(workflow['cache-mode'], 'none', 'the workflow must set cache-mode: none');
  assert.equal(occurrences(source, 'secrets.'), 0, 'the workflow names no secret');

  const names = Object.keys(workflow.jobs);
  assert.deepEqual(names, ['build'], 'exactly one job');
  const build = workflow.jobs.build;
  assert.equal(build['runs-on'], 'ubuntu-latest', 'the job runs on a GitHub-hosted runner');
  assert.deepEqual(build.permissions, { contents: 'read' }, 'the job holds its own read-only token');
  assert.equal(build.environment, undefined, 'the job names no environment');
  assert.equal(build['cache-mode'], undefined, 'the job must not set its own cache-mode');
  assert.equal(build.if, "github.event_name == 'push' || (github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main')", 'the job builds only on a push or a manual run of main');
  for (const step of build.steps) {
    const where = step.name ?? step.uses ?? step.run;
    assert.equal(step.with?.cache, undefined, `${where} must not pass a cache input`);
    assert.ok(!step.uses?.startsWith('actions/cache'), `${where} must not use actions/cache`);
    if (step.uses) assert.match(step.uses, /@[0-9a-f]{40}$/, `${where} must pin a full commit SHA`);
  }

  const checkouts = build.steps.filter((step) => step.uses?.startsWith('actions/checkout@'));
  assert.equal(checkouts.length, 2, 'the product and the builder are the only checkouts');
  for (const checkout of checkouts) assert.equal(checkout.with['persist-credentials'], false, 'every checkout must drop the token from the tree');
  const product = checkouts.find((checkout) => checkout.with.repository === undefined);
  assert.equal(product?.with.ref, '${{ github.sha }}', "the product is built at the run's commit");
  const builder = checkouts.find((checkout) => checkout.with.repository !== undefined);
  assert.equal(builder?.with.repository, '${{ job.workflow_repository }}');
  assert.equal(builder?.with.ref, '${{ job.workflow_sha }}', 'the builder comes from the commit its caller pinned');

  const node = build.steps.findIndex((step) => step.uses?.startsWith('actions/setup-node@'));
  assert.ok(node >= 0, 'the job sets up Node');
  assert.deepEqual(build.steps.slice(node + 1, node + 3), [
    { run: 'node fabraik/scripts/gates/candidate.mjs here' },
    { run: 'npm ci --ignore-scripts --prefix fabraik/docs-site' },
  ], 'the builder is composed right after Node setup, then its packages are installed');

  const buildStep = build.steps.find((step) => step.env?.FABRAIK_DOCS_PRODUCT_ROOT !== undefined);
  assert.equal(buildStep?.env.FABRAIK_DOCS_PRODUCT_ROOT, '${{ github.workspace }}/product');
  const upload = build.steps.find((step) => step.uses?.startsWith('actions/upload-artifact@'));
  assert.equal(upload?.with.name, 'docs-site', 'the publisher downloads the artifact docs-site');
  assert.equal(upload?.with.path, 'fabraik/docs-site/build');
});

// new behaviour. Recurring cost: two reads of the owner page and one YAML parse.
test("the owner page's central calling workflow builds on a push to main that changes a file its example site reads, or on a manual run, and on nothing else", () => {
  const { documents, brand } = JSON.parse(ownerPageExample('json', 'docs-site.json'));
  assert.deepEqual({ documents, brand: brand.folder }, { documents: ['README.md', 'handbook/**/*.md'], brand: 'handbook/brand' }, 'the example profile the paths below cover');
  assert.deepEqual(load(ownerPageExample('yaml', '.github/workflows/docs-build.yml')).on, {
    push: {
      branches: ['main'],
      // The profile, its documents and brand folder, the manifest the build reads to refuse workflow files, and the caller.
      paths: ['docs-site.json', 'README.md', 'handbook/**', '.agents/factory-manifest.json', '.github/workflows/docs-build.yml'],
    },
    workflow_dispatch: null,
  });
});

test("the owner page's starting profile is valid and keeps only values the sample repository builds", () => {
  const example = startingProfile();
  const built = (value, known, field) => assert.ok(known.some((entry) => isDeepStrictEqual(entry, value)),
    `${field} ${JSON.stringify(value)} is not in the sample profile`);
  for (const key of ['title', 'url', 'repository', 'brand']) assert.deepEqual(example[key], PROFILE[key], key);
  assert.deepEqual(example.documents, ['README.md', 'handbook/**/*.md'], 'documents');
  for (const glob of example.documents) built(glob, PROFILE.documents, 'documents');
  for (const { items = [], ...group } of example.sidebar) {
    const known = PROFILE.sidebar.find((entry) => entry.label === group.label);
    assert.ok(known, `sidebar group ${group.label} is not in the sample profile`);
    const { items: knownItems = [], ...knownGroup } = known;
    assert.deepEqual(group, knownGroup, `sidebar group ${group.label}`);
    for (const item of items) built(item, knownItems, `sidebar group ${group.label} item`);
  }
});
