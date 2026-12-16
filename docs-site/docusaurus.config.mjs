// Renders the repository's own documents in place: one docs instance rooted at the repository, or at the product root
// siteSource names, so relative links between folders resolve natively, and every broken link, Markdown link or anchor
// fails the build.
import { globSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { displayFacts, parseFacts, releaseFactsPlugin } from './build-facts.mjs';
import { agentsNotePlaces, sharedFilesFrom, sourceNotesPlugin } from './rule-source.mjs';
import { brandHref, checkProductDocuments, committedFiles, readSiteProfile, readSourceOnlyOriginals, siteSource, withProductDriveAlias } from './site-profile.mjs';
import sidebars from './sidebars.mjs';

const siteDir = path.dirname(fileURLToPath(import.meta.url));
const { root: repositoryRoot, product, external } = siteSource(siteDir);
const profile = readSiteProfile(repositoryRoot, { product });

function workflowFields() {
  // Docusaurus loads this config synchronously, and the standalone package has no workflow settings reader.
  const { treeSettings } = /** @type {typeof import('../scripts/lib/runtimes.mjs')} */ (createRequire(import.meta.url)('../scripts/lib/runtimes.mjs'));
  const manifestText = readFileSync(new URL('../.agents/factory-manifest.json', import.meta.url), 'utf8');
  const { canonical, paths: sharedPaths } = sharedFilesFrom(manifestText);
  const upstream = new URL('../.agents/upstream/', import.meta.url);
  // Skill folders under any upstream repository folder are vendored: replaced whole, never edited.
  const vendoredSkills = readdirSync(upstream, { withFileTypes: true })
    .filter((repository) => repository.isDirectory())
    .flatMap((repository) => readdirSync(new URL(`${repository.name}/`, upstream), { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  const { runtimes } = treeSettings(repositoryRoot);
  return {
    sharedPaths,
    vendoredSkills,
    runtimes,
    installed: canonical !== profile.repository,
    sharedFrom: canonical === profile.repository ? null : canonical,
    agentsNotePlaces: agentsNotePlaces(sidebars.documents, profile.agentsNoteGroups),
    sources: readSourceOnlyOriginals(repositoryRoot, { canonical, paths: sharedPaths, repository: profile.repository }),
  };
}

const sourceFields = product
  ? { sharedPaths: [], vendoredSkills: [], runtimes: [], installed: false, sharedFrom: null, agentsNotePlaces: { ids: [], folders: [] }, sources: {} }
  : workflowFields();
// Each vendored skill's SKILL.md, by absolute path, to its folder name, which Previous and Next show as the sidebar does:
// a vendored SKILL.md may open without a heading, and the generator would then title it "SKILL".
const vendoredSkillPages = new Map(sourceFields.vendoredSkills.map((name) => [path.join(repositoryRoot, '.agents/skills', name, 'SKILL.md'), name]));

// A target is local when the generator's own test (parseLocalURLPath) says so. Its username and password checks add
// nothing, since the URL standard refuses credentials without a host; one that does not parse is checked too.
function isLocalTarget(target) {
  try {
    const { protocol, host } = new URL(target, 'unspecified://');
    return protocol === 'unspecified:' && !host;
  } catch {
    return true;
  }
}

// Runs before the generator turns local targets into build-time requires, which decode them first.
function refuseLoaderMarks() {
  const visit = (node, file) => {
    if (typeof node.url === 'string' && isLocalTarget(node.url)) {
      let decoded;
      try {
        decoded = decodeURIComponent(node.url);
      } catch {
        throw new Error(`${file.path}: "${node.url}" has malformed percent-encoding in a local target.`);
      }
      if (decoded.includes('!')) {
        throw new Error(`${file.path}: "${node.url}" has a "!" (possibly percent-encoded) in a local target, which is webpack loader syntax the build would execute.`);
      }
    }
    node.children?.forEach((child) => visit(child, file));
  };
  return (tree, file) => visit(tree, file);
}

// A file the docs plugin renders, by repository path: its include and exclude patterns, as it selects them.
function renders(file) {
  const { include, exclude } = docsPreset[1].docs;
  return include.some((pattern) => path.matchesGlob(file, pattern)) && !exclude.some((pattern) => path.matchesGlob(file, pattern));
}

// Points a relative link or definition at a repository file or folder the site does not render to its GitHub copy at
// the build's release tag or commit, when that commit holds it, so the strict link checks pass it. Every other target
// stays as written for those checks to judge. The commit's files and the facts are read on the first page, so loading
// this config runs no git and needs no facts.
function linkUnrenderedToGitHub() {
  let github;
  const readGitHub = () => {
    const facts = parseFacts(process.env.FABRAIK_DOCS_FACTS, profile.url);
    const blob = displayFacts({ ...facts, origin: profile.url, repository: profile.repository }).sources;
    const files = committedFiles(repositoryRoot);
    const folders = new Set();
    for (const file of files) {
      for (let end = file.lastIndexOf('/'); end > 0; end = file.lastIndexOf('/', end - 1)) folders.add(file.slice(0, end));
    }
    const tree = blob.replace(`https://github.com/${profile.repository}/blob/`, `https://github.com/${profile.repository}/tree/`);
    return { files, folders, blob, tree };
  };
  const gitHubCopy = (url, file) => {
    if (!isLocalTarget(url) || /^(?:[/#]|@site\/)/.test(url)) return null;
    const hash = url.indexOf('#');
    const fragment = hash === -1 ? '' : url.slice(hash);
    let decoded;
    try {
      decoded = decodeURIComponent(hash === -1 ? url : url.slice(0, hash));
    } catch {
      return null;
    }
    if (decoded === '') return null;
    const relative = path.relative(repositoryRoot, path.resolve(path.dirname(file.path), decoded));
    if (relative === '' || relative.split(path.sep)[0] === '..' || path.isAbsolute(relative)) return null;
    const target = relative.split(path.sep).join('/');
    if (renders(target)) return null;
    github ??= readGitHub();
    const source = sourceFields.sources[target] ?? target;
    const base = github.files.has(source) ? github.blob : github.folders.has(source) ? github.tree : null;
    return base && `${base}${source.split('/').map(encodeURIComponent).join('/')}${fragment}`;
  };
  const visit = (node, file) => {
    if (node.type === 'link' || node.type === 'definition') node.url = gitHubCopy(node.url, file) ?? node.url;
    node.children?.forEach((child) => visit(child, file));
  };
  return (tree, file) => visit(tree, file);
}

// Puts a decorative swatch before each inline-code hex colour, filled with the value as written, and wraps the pair in
// one span so a line never breaks between them. The empty text node carries its element through `data`, which survives
// both Markdown and MDX pages; GitHub shows the value as code.
function colorSwatches() {
  const hexColour = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
  const visit = (node) => {
    if (!node.children) return;
    node.children = node.children.flatMap((child) => {
      visit(child);
      if (child.type !== 'inlineCode' || !hexColour.test(child.value)) return [child];
      const swatch = {
        type: 'text',
        value: '',
        data: { hName: 'span', hProperties: { className: ['color-swatch'], ariaHidden: 'true', style: `background-color: ${child.value}` } },
      };
      return [{ type: 'colorValue', data: { hName: 'span', hProperties: { className: ['color-value'] } }, children: [swatch, child] }];
    });
  };
  return (tree) => visit(tree);
}

// The default parser hands front matter to gray-matter, whose `javascript` engine (also `js`) evals it, so the language
// is read the way gray-matter reads it (after one BOM, the first line after `---`, trimmed) and only YAML passes.
function refuseNonYamlFrontMatter(file, text) {
  const body = text.replace(/^\uFEFF/, '');
  if (!body.startsWith('---') || body[3] === '-') return;
  const rest = body.slice(3);
  const language = rest.slice(0, rest.search(/\r?\n/)).trim().toLowerCase();
  if (language && language !== 'yaml' && language !== 'yml') {
    throw new Error(`${file}: front matter written in "${language}" is refused; only YAML front matter is accepted because other parser languages can run code in the build.`);
  }
}

// Names each skill by its folder, since many skill pages share the title "SKILL": a folder holding only SKILL.md is
// one item, and a folder with more pages is a category linked to SKILL.md. Other folders keep the default items. A
// folder the default generator already linked (its README, index or folder-named page) or one without SKILL.md throws.
async function sidebarItemsGenerator({ defaultSidebarItemsGenerator, ...args }) {
  const items = await defaultSidebarItemsGenerator(args);
  if (product || args.item.dirName !== '.agents/skills') return items;
  return items.map((category) => {
    const skill = category.items.find((item) => item.type === 'doc' && item.id.endsWith('/SKILL'));
    if (!skill) throw new Error(`The skill folder "${category.label}" has no SKILL.md; add it.`);
    if (category.link) {
      throw new Error(`The skill folder "${category.label}" already links to a page, which this sidebar would replace; rename that page.`);
    }
    const label = skill.id.split('/').at(-2);
    const pages = category.items.filter((item) => item !== skill);
    if (pages.length === 0) return { type: 'doc', id: skill.id, label };
    return { ...category, label, link: { type: 'doc', id: skill.id }, items: pages };
  });
}

// The pr skill is vendored and replaced whole, so its diagram's text equivalent is added here, on the site only.
const prSkillPath = fileURLToPath(new URL('../.agents/skills/pr/SKILL.md', import.meta.url));
const prDiagram = [
  '```mermaid',
  'sequenceDiagram',
  '    participant User',
  '    participant UI',
  '    participant Daemon',
  '    User->>UI: choose command',
  '    UI->>Daemon: send expanded prompt',
  '    Daemon-->>UI: stream result',
  '```',
].join('\n');
// Held once: accDescr opens "The user", and the words after "In words:" open "the user".
const prDiagramDescription = 'user chooses a command in the UI, the UI sends the expanded prompt to the daemon, and the daemon streams the result back to the UI.';
const prDiagramWithText = prDiagram
  .replace(
    'sequenceDiagram\n',
    `sequenceDiagram\n    accTitle: Example sequence diagram: a command from the user to the daemon\n    accDescr: The ${prDiagramDescription}\n`,
  )
  .concat(`\n\nIn words: the ${prDiagramDescription}`);

const pullRequestTemplatePath = fileURLToPath(new URL('../.github/pull_request_template.md', import.meta.url));

function addPrDiagramText(fileContent) {
  const parts = fileContent.split(prDiagram);
  if (parts.length !== 2) {
    throw new Error('.agents/skills/pr/SKILL.md: the vendored diagram changed, so the text equivalent the site adds to it needs revisiting.');
  }
  return parts.join(prDiagramWithText);
}

// GitHub hides the template's HTML comments, so its page shows each one's guidance in its place, marked as guidance. A
// comment that does not open a line or never closes fails the build rather than vanishing from the page. The scan runs
// top to bottom and whichever construct opens first owns its text: a comment holds any fence lines inside it, and a
// comment inside a fenced code block stays code. A fence closes as CommonMark says; an unclosed one runs to the end.
const templateScan = /^<!--([\s\S]*?)-->|^ {0,3}(`{3,})[^`\n]*\n(?:[\s\S]*?^ {0,3}\2`*[ \t]*\r?$|[\s\S]*)|^ {0,3}(~{3,})[^\n]*\n(?:[\s\S]*?^ {0,3}\3~*[ \t]*\r?$|[\s\S]*)/gm;

function showTemplateGuidance(fileContent) {
  const plain = (text) => {
    if (text.includes('<!--')) {
      throw new Error('.github/pull_request_template.md: a comment does not open its line or never closes, so the site cannot show its guidance.');
    }
    return text;
  };
  let shown = '';
  let end = 0;
  for (const match of fileContent.matchAll(templateScan)) {
    const [text, guidance] = match;
    shown += plain(fileContent.slice(end, match.index));
    shown += guidance === undefined
      ? text
      : `<div class="template-guidance" role="note">\n<p class="template-guidance-label">Guidance, hidden on GitHub</p>\n\n${plain(guidance).trim()}\n\n</div>\n`;
    end = match.index + text.length;
  }
  return shown + plain(fileContent.slice(end));
}

function preprocessMarkdown({ filePath, fileContent }) {
  if (product) return fileContent;
  const file = path.resolve(filePath);
  if (file === prSkillPath) return addPrDiagramText(fileContent);
  if (file === pullRequestTemplatePath) return showTemplateGuidance(fileContent);
  return fileContent;
}

// The code colours are prism-react-renderer 2.4.1's vsLight and oceanicNext, written here so the workflow config loads
// without site packages. Two values differ, to keep 4.5:1: vsLight's attr-name red is #ee0000, not rgb(255, 0, 0), and oceanicNext's
// namespace opacity of 0.7 is removed.
const codeLight = {
  plain: { color: '#000000', backgroundColor: '#ffffff' },
  styles: [
    { types: ['comment'], style: { color: 'rgb(0, 128, 0)' } },
    { types: ['builtin'], style: { color: 'rgb(0, 112, 193)' } },
    { types: ['number', 'variable', 'inserted'], style: { color: 'rgb(9, 134, 88)' } },
    { types: ['operator'], style: { color: 'rgb(0, 0, 0)' } },
    { types: ['constant', 'char'], style: { color: 'rgb(129, 31, 63)' } },
    { types: ['tag'], style: { color: 'rgb(128, 0, 0)' } },
    { types: ['attr-name'], style: { color: '#ee0000' } },
    { types: ['deleted', 'string'], style: { color: 'rgb(163, 21, 21)' } },
    { types: ['changed', 'punctuation'], style: { color: 'rgb(4, 81, 165)' } },
    { types: ['function', 'keyword'], style: { color: 'rgb(0, 0, 255)' } },
    { types: ['class-name'], style: { color: 'rgb(38, 127, 153)' } },
  ],
};
const codeDark = {
  plain: { backgroundColor: '#282c34', color: '#ffffff' },
  styles: [
    { types: ['attr-name'], style: { color: '#c5a5c5' } },
    { types: ['attr-value'], style: { color: '#8dc891' } },
    { types: ['comment', 'block-comment', 'prolog', 'doctype', 'cdata', 'shebang'], style: { color: '#999999' } },
    { types: ['property', 'number', 'function-name', 'constant', 'symbol', 'deleted'], style: { color: '#5a9bcf' } },
    { types: ['boolean'], style: { color: '#ff8b50' } },
    { types: ['tag'], style: { color: '#fc929e' } },
    { types: ['string'], style: { color: '#8dc891' } },
    { types: ['punctuation'], style: { color: '#8dc891' } },
    { types: ['selector', 'char', 'builtin', 'inserted'], style: { color: '#D8DEE9' } },
    { types: ['function'], style: { color: '#79b6f2' } },
    { types: ['operator', 'entity', 'url', 'variable'], style: { color: '#d7deea' } },
    { types: ['keyword'], style: { color: '#c5a5c5' } },
    { types: ['atrule', 'class-name'], style: { color: '#FAC863' } },
    { types: ['important'], style: { fontWeight: '400' } },
    { types: ['bold'], style: { fontWeight: 'bold' } },
    { types: ['italic'], style: { fontStyle: 'italic' } },
  ],
};

/**
 * The classic preset's options this site sets and its tests read.
 * @typedef {[string, {
 *   docs: {
 *     include: string[],
 *     exclude: string[],
 *     beforeDefaultRemarkPlugins: Array<() => (tree: object, file: { path: string }) => void>,
 *     remarkPlugins: unknown,
 *     sidebarItemsGenerator: (args: { item: { type: string, dirName: string }, defaultSidebarItemsGenerator: (args: { item: { dirName: string } }) => Promise<unknown[]> }) => Promise<unknown[]>,
 *   } & Record<string, unknown>,
 *   pages: boolean,
 *   theme: { customCss: string },
 * } & Record<string, unknown>]} DocsPreset
 */

// Docusaurus serialises the exclude list into the browser bundle, so the vendored skill kept off workflow sites is named
// only where the include patterns select a file of it. Node's own glob keeps this check loadable without the generator.
const keepsAccessibilitySkillOut = !product
  && globSync(profile.documents, { cwd: repositoryRoot })
    .some((file) => file.split(path.sep).join('/').startsWith('.agents/skills/accessibility-review/'));

/** @type {DocsPreset} */
const docsPreset = [
  'classic',
  {
    docs: {
      path: external ? repositoryRoot : '..',
      routeBasePath: '/',
      sidebarPath: './sidebars.mjs',
      sidebarItemsGenerator,
      beforeDefaultRemarkPlugins: product ? [refuseLoaderMarks] : [refuseLoaderMarks, linkUnrenderedToGitHub],
      remarkPlugins: [colorSwatches],
      include: profile.documents,
      // The default patterns, plus the vendored skill kept off workflow sites that render it.
      exclude: [
        '**/_*.{js,jsx,ts,tsx,md,mdx}',
        '**/_*/**',
        ...(keepsAccessibilitySkillOut ? ['.agents/skills/accessibility-review/**'] : []),
      ],
    },
    blog: false,
    pages: false,
    theme: { customCss: './src/css/custom.css' },
  },
];

if (product) {
  const { Globby } = createRequire(import.meta.url)('@docusaurus/utils');
  const { include, exclude } = docsPreset[1].docs;
  // Check the plug-in's selection before it reads Markdown that could resolve outside the product.
  checkProductDocuments(repositoryRoot, Globby.sync(include, { cwd: repositoryRoot, ignore: exclude }));
}

const sourcePrefix = `@site/${path.relative(siteDir, repositoryRoot).split(path.sep).join('/')}/`;

export default {
  title: profile.title,
  url: profile.url,
  baseUrl: '/',
  // Read by the content wrapper in src/theme/DocItem/Content: the mode places the workflow release notice, and sourcePrefix, the start Docusaurus gives every rendered document's source, is stripped to get its repository path. The source notes plugin gives the browser only the workflow fields the agents notes on rendered pages use.
  customFields: {
    mode: product ? 'product' : 'workflow',
    sourcePrefix,
  },
  // The brand files are served from their one home, at the root of the output.
  staticDirectories: [external ? path.join(repositoryRoot, profile.brand.folder) : `../${profile.brand.folder}`],
  // The brand icons, in the order the profile lists them.
  headTags: profile.brand.icons.map(({ rel, file, type, sizes }) => ({
    tagName: 'link',
    attributes: { rel, href: brandHref(file), ...(type && { type }), ...(sizes && { sizes }) },
  })),
  // Pagefind writes its component script and stylesheet into the output after this build (docs-site/search.mjs).
  scripts: [{ src: '/pagefind/pagefind-component-ui.js', type: 'module' }],
  stylesheets: ['/pagefind/pagefind-component-ui.css'],
  onBrokenLinks: 'throw',
  onBrokenAnchors: 'throw',
  markdown: {
    format: 'detect',
    mermaid: true,
    hooks: { onBrokenMarkdownLinks: 'throw' },
    preprocessor: preprocessMarkdown,
    // A document's own front matter can switch its page to MDX (`mdx.format`) or name a file the build loads (`image`),
    // and documents reach main without review, so the site keeps only the two keys it uses and sets a vendored skill's
    // pagination label itself.
    parseFrontMatter: async (params) => {
      refuseNonYamlFrontMatter(params.filePath, params.fileContent);
      const result = await params.defaultParseFrontMatter(params);
      const { title, description } = result.frontMatter;
      const frontMatter = {};
      if (typeof title === 'string') frontMatter.title = title;
      if (typeof description === 'string') frontMatter.description = description;
      const skill = vendoredSkillPages.get(path.resolve(params.filePath));
      if (skill !== undefined) frontMatter.pagination_label = skill;
      // GitHub pastes the template's front matter into every pull request body, so the site gives the page its title.
      if (!product && path.resolve(params.filePath) === pullRequestTemplatePath && !frontMatter.title) frontMatter.title = 'Pull request template';
      return { ...result, frontMatter };
    },
  },
  themes: ['@docusaurus/theme-mermaid'],
  // The footer and source links read the build's release facts from FABRAIK_DOCS_FACTS.
  plugins: [
    [releaseFactsPlugin, { repository: profile.repository }],
    sourceNotesPlugin(sourceFields, sourcePrefix),
    // A returned alias would be merged after '@site' and never reached, so the configuration's own alias is replaced.
    ...(external ? [() => ({
      name: 'product-drive-alias',
      configureWebpack(config) {
        config.resolve.alias = withProductDriveAlias(siteDir, repositoryRoot, config.resolve.alias, path);
        return {};
      },
    })] : []),
  ],
  themeConfig: {
    colorMode: { respectPrefersColorScheme: true },
    prism: { theme: codeLight, darkTheme: codeDark },
    // The diagram font is the documentation font token.
    mermaid: { theme: { light: 'neutral', dark: 'dark' }, options: { fontFamily: '"Instrument Sans Variable", "Trebuchet MS", Arial, sans-serif' } },
    navbar: {
      title: profile.title,
      logo: {
        alt: '',
        src: brandHref(profile.brand.logo.light),
        srcDark: brandHref(profile.brand.logo.dark),
        href: '/',
        style: { height: 'max(1.5rem, 24px)' },
      },
      items: [
        { label: 'Guides', href: '/', position: 'left' },
        { type: 'search', position: 'right' },
      ],
    },
  },
  presets: [docsPreset],
};
