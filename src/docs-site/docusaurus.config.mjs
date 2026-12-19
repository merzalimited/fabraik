// Renders the repository's own documents in place: one docs instance rooted at the repository, or at the product root
// siteSource names, so relative links between folders resolve natively, and every broken link, Markdown link or anchor
// fails the build.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { displayFacts, parseFacts, releaseFactsPlugin } from './build-facts.mjs';
import { sharedFilesFrom, sourceNotesPlugin } from './rule-source.mjs';
import { PRODUCT_PROFILE_PATH, PROFILE_PATH, brandHref, checkProductDocuments, committedFiles, readProductManifest, readSiteProfile, readSourceOnlyOriginals, siteSource, withProductDriveAlias } from './site-profile.mjs';

const siteDir = path.dirname(fileURLToPath(import.meta.url));
const { root: repositoryRoot, product, external } = siteSource(siteDir);
const profile = readSiteProfile(repositoryRoot, { product });

// The source-only originals of the shared files (the workflow route only) and, on a repository other than the canonical
// one, the manifest's paths, which its site must not render. A product root holds a manifest only if it installs the
// workflow, and one with none has nothing to refuse.
function manifestFields() {
  const manifestText = product ? readProductManifest(repositoryRoot) : readFileSync(new URL('../.agents/factory-manifest.json', import.meta.url), 'utf8');
  if (manifestText === null) return { sources: {}, workflowPaths: [] };
  const { canonical, paths } = sharedFilesFrom(manifestText);
  return {
    sources: product ? {} : readSourceOnlyOriginals(repositoryRoot, { canonical, paths, repository: profile.repository }),
    workflowPaths: canonical === profile.repository ? [] : paths,
  };
}

const sourceFields = manifestFields();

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
 *   } & Record<string, unknown>,
 *   pages: boolean,
 *   theme: { customCss: string },
 * } & Record<string, unknown>]} DocsPreset
 */

/** @type {DocsPreset} */
const docsPreset = [
  'classic',
  {
    docs: {
      path: external ? repositoryRoot : '..',
      routeBasePath: '/',
      sidebarPath: './sidebars.mjs',
      beforeDefaultRemarkPlugins: product ? [refuseLoaderMarks] : [refuseLoaderMarks, linkUnrenderedToGitHub],
      remarkPlugins: [colorSwatches],
      include: profile.documents,
      exclude: ['**/_*.{js,jsx,ts,tsx,md,mdx}', '**/_*/**'],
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
  // Read by the content wrapper in src/theme/DocItem/Content: the mode places the workflow release notice, and sourcePrefix, the start Docusaurus gives every rendered document's source, is stripped to get its repository path. The source notes plugin gives the browser only the source-only originals of the rendered pages.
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
    // A document's own front matter can switch its page to MDX (`mdx.format`) or name a file the build loads (`image`),
    // and documents reach main without review, so the site keeps only the two keys it uses.
    parseFrontMatter: async (params) => {
      refuseNonYamlFrontMatter(params.filePath, params.fileContent);
      const result = await params.defaultParseFrontMatter(params);
      const { title, description } = result.frontMatter;
      const frontMatter = {};
      if (typeof title === 'string') frontMatter.title = title;
      if (typeof description === 'string') frontMatter.description = description;
      return { ...result, frontMatter };
    },
  },
  themes: ['@docusaurus/theme-mermaid'],
  // The footer and source links read the build's release facts from FABRAIK_DOCS_FACTS.
  plugins: [
    [releaseFactsPlugin, { repository: profile.repository }],
    sourceNotesPlugin(sourceFields, sourcePrefix, product ? PRODUCT_PROFILE_PATH : PROFILE_PATH),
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
