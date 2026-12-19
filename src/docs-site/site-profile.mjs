// The one reader of a repository's documentation-site profile: the site's name and address, its brand files, the documents
// it renders and its sidebar.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { validReleaseTag } from './releases.mjs';
import { sourceOnlyOriginals } from './rule-source.mjs';

export const PROFILE_PATH = '.agents/docs-site.json';
export const PRODUCT_PROFILE_PATH = 'docs-site.json';

const PRODUCT_KEYS = ['title', 'url', 'repository', 'brand', 'documents', 'sidebar'];
const ICON_RELS = ['icon', 'apple-touch-icon'];

function isProductSite(siteDir) {
  const folder = path.basename(siteDir);
  const prefix = 'fabraik-docs-';
  return folder.startsWith(prefix) && validReleaseTag(folder.slice(prefix.length));
}

// The tree a site renders and its mode. FABRAIK_DOCS_PRODUCT_ROOT names a product the builder sits outside of, which
// must be the absolute path of a Git worktree root; unset, the site renders the repository it sits in, as a product
// when its folder is a standalone package's.
export function siteSource(siteDir, env = process.env) {
  const root = env.FABRAIK_DOCS_PRODUCT_ROOT;
  if (root === undefined) return { root: path.dirname(siteDir), product: isProductSite(siteDir), external: false };
  let answer;
  if (path.isAbsolute(root)) {
    try {
      answer = execFileSync('git', ['rev-parse', '--is-inside-work-tree', '--show-prefix'], {
        cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, LC_ALL: 'C' },
      });
    } catch {
      // A folder that is missing or outside Git is refused below like any other.
    }
  }
  // A .git folder has no prefix either, so only a folder inside a work tree and at its top is a root.
  const [insideWorkTree, prefix] = answer?.split('\n') ?? [];
  if (insideWorkTree !== 'true' || prefix !== '') throw new Error(`FABRAIK_DOCS_PRODUCT_ROOT must be the absolute path of a Git worktree root, not ${JSON.stringify(root)}`);
  return { root, product: true, external: true };
}

// Docusaurus requests each page as '@site/' plus its path relative to the site folder, which on Windows is absolute when
// the product is on another drive; webpack's resolver stops at the first alias that matches, so this one must come
// before '@site'.
export function withProductDriveAlias(siteDir, root, alias, pathModule) {
  const relative = pathModule.relative(siteDir, root);
  if (!pathModule.isAbsolute(relative)) return alias;
  return { [`@site/${relative.split(pathModule.sep).join('/')}`]: root, ...alias };
}

function profileRefusal(profilePath) {
  return (field, reason) => {
    throw new Error(`Cannot read ${profilePath}: ${field} ${reason}`);
  };
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isText = (value) => typeof value === 'string' && value !== '';

function checkKeys(refuse, value, field, keys, optional = []) {
  if (!isObject(value)) refuse(field, 'is not an object');
  const prefix = field === 'file' ? '' : `${field}.`;
  for (const key of Object.keys(value)) {
    if (!keys.includes(key) && !optional.includes(key)) refuse(`${prefix}${key}`, 'is not a key this file holds');
  }
  for (const key of keys) {
    if (!Object.hasOwn(value, key)) refuse(`${prefix}${key}`, 'is missing');
  }
}

// A relative folder of plain segments: no empty, `.` or `..` segment, no backslash and no leading slash.
function checkFolder(refuse, value, field) {
  if (!isText(value) || value.includes('\\') || value.split('/').some((segment) => segment === '' || segment === '.' || segment === '..')) {
    refuse(field, 'is not a relative folder of plain segments such as assets/brand');
  }
}

function checkFileName(refuse, value, field) {
  if (!isText(value) || /[\\/]/.test(value) || value === '.' || value === '..') refuse(field, 'is not a plain file name');
  if (/[#?]/.test(value)) refuse(field, 'is not a file name the site can serve (it holds # or ?)');
}

function checkGlob(refuse, value, field) {
  if (!isText(value) || value.startsWith('/') || value.includes('\\') || value.split('/').includes('..')) {
    refuse(field, 'is not a relative glob without a leading slash, backslash or .. segment');
  }
}

function checkDistinctList(refuse, value, field, check) {
  if (!Array.isArray(value)) refuse(field, 'is not a list');
  value.forEach((entry, index) => check(entry, `${field}[${index}]`));
  if (new Set(value).size !== value.length) refuse(field, 'names the same entry twice');
}

function checkUrl(refuse, value) {
  /** @type {string | null} */
  let origin = null;
  try {
    ({ origin } = new URL(value));
  } catch {
    // A value that is not a URL fails the comparison below like any other.
  }
  if (typeof value !== 'string' || !value.startsWith('https://') || origin !== value) {
    refuse('url', 'is not an https origin such as https://docs.example.org, with no path, query or credentials');
  }
}

function checkRepository(refuse, value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(value) || /\/\.\.?$/.test(value)) {
    refuse('repository', 'is not an owner/name such as example-org/example');
  }
}

function checkIcon(refuse, icon, field) {
  checkKeys(refuse, icon, field, ['rel', 'file'], ['type', 'sizes']);
  if (!ICON_RELS.includes(icon.rel)) refuse(`${field}.rel`, `is not ${ICON_RELS.join(' or ')}`);
  checkFileName(refuse, icon.file, `${field}.file`);
  if (icon.type !== undefined && !(typeof icon.type === 'string' && /^image\/[a-z0-9.+-]+$/.test(icon.type))) {
    refuse(`${field}.type`, 'is not an image media type such as image/png');
  }
  if (icon.sizes !== undefined && !(typeof icon.sizes === 'string' && /^\d+x\d+$/.test(icon.sizes))) {
    refuse(`${field}.sizes`, 'is not a size such as 32x32');
  }
}

function checkBrand(refuse, brand) {
  checkKeys(refuse, brand, 'brand', ['folder', 'logo', 'icons']);
  checkFolder(refuse, brand.folder, 'brand.folder');
  checkKeys(refuse, brand.logo, 'brand.logo', ['light', 'dark']);
  checkFileName(refuse, brand.logo.light, 'brand.logo.light');
  checkFileName(refuse, brand.logo.dark, 'brand.logo.dark');
  if (!Array.isArray(brand.icons)) refuse('brand.icons', 'is not a list');
  brand.icons.forEach((icon, index) => checkIcon(refuse, icon, `brand.icons[${index}]`));
}

// Calls `visit(item, field)` for each sidebar item that is an object, at any depth, and refuses an entry that is
// neither a document id nor an item with a type. The generator checks the rest of its own items.
function walkSidebar(refuse, items, field, visit) {
  if (!Array.isArray(items)) refuse(field, 'is not a list');
  items.forEach((item, index) => {
    const at = `${field}[${index}]`;
    if (typeof item === 'string') {
      if (item === '') refuse(at, 'is an empty document id');
      return;
    }
    if (!isObject(item) || !isText(item.type)) refuse(at, 'is neither a document id nor an item with a type');
    visit(item, at);
    if (item.type === 'category') walkSidebar(refuse, item.items, `${at}.items`, visit);
  });
}

function checkSidebarItem(refuse, item, at) {
  if (item.type !== 'releaseNotes' && item.type !== 'unplaced') return;
  checkFolder(refuse, item.dirName, `${at}.dirName`);
  if (item.type === 'unplaced' && !isText(item.label)) refuse(`${at}.label`, 'is not a non-empty string');
}

// The releases the profile records without a site: each a tag and the reason it has none, a tag at most once.
function checkReleasesWithoutSite(refuse, entries) {
  if (!Array.isArray(entries)) refuse('releasesWithoutSite', 'is not a list');
  entries.forEach((entry, index) => {
    const field = `releasesWithoutSite[${index}]`;
    checkKeys(refuse, entry, field, ['tag', 'reason']);
    if (!validReleaseTag(entry.tag)) refuse(`${field}.tag`, 'is not a release tag such as v1.2.3');
    if (!isText(entry.reason) || entry.reason.trim() === '') refuse(`${field}.reason`, 'is not a non-empty string');
  });
  if (new Set(entries.map((entry) => entry.tag)).size !== entries.length) refuse('releasesWithoutSite', 'names the same release twice');
}

/**
 * Parses a site profile; a workflow profile may also hold `releasesWithoutSite`, a list of `{ tag, reason }`, and a
 * retired key only absent or empty, so a profile written before its retirement still builds.
 */
export function parseSiteProfile(text, { product = false } = {}) {
  const refuse = profileRefusal(product ? PRODUCT_PROFILE_PATH : PROFILE_PATH);
  let profile;
  try {
    profile = JSON.parse(text);
  } catch (error) {
    refuse('file', `is not JSON: ${/** @type {Error} */ (error).message}`);
  }
  if (!isObject(profile)) refuse('file', 'is not one JSON object');
  checkKeys(refuse, profile, 'file', PRODUCT_KEYS, product ? [] : ['releasesWithoutSite', 'agentsNoteGroups']);
  if (!isText(profile.title)) refuse('title', 'is not a non-empty string');
  checkUrl(refuse, profile.url);
  checkRepository(refuse, profile.repository);
  checkBrand(refuse, profile.brand);
  if (Array.isArray(profile.documents) && profile.documents.length === 0) refuse('documents', 'is empty');
  checkDistinctList(refuse, profile.documents, 'documents', (glob, field) => checkGlob(refuse, glob, field));
  walkSidebar(refuse, profile.sidebar, 'sidebar', (item, at) => checkSidebarItem(refuse, item, at));
  if (product) return profile;
  if (profile.releasesWithoutSite !== undefined) checkReleasesWithoutSite(refuse, profile.releasesWithoutSite);
  if (profile.agentsNoteGroups !== undefined && !(Array.isArray(profile.agentsNoteGroups) && profile.agentsNoteGroups.length === 0)) {
    refuse('agentsNoteGroups', 'is retired: the site renders only your own documentation and no page carries a note for agents; remove the key');
  }
  return profile;
}

// The real path of `relative` under `realParent` when it exists as the kind `isKind` accepts and stays inside
// `realParent` after links are followed, else null.
function resolveInside(realParent, relative, isKind) {
  try {
    // eslint-disable-next-line no-restricted-syntax -- plain realpath: trust, containment of the profile file under the plain-resolved root
    const real = realpathSync(path.join(realParent, relative));
    const inside = path.relative(realParent, real);
    if (inside === '' || inside.split(path.sep)[0] === '..' || path.isAbsolute(inside)) return null;
    return isKind(statSync(real)) ? real : null;
  } catch {
    return null;
  }
}

const isDirectory = (stats) => stats.isDirectory();
const isFile = (stats) => stats.isFile();

export function checkProductDocuments(root, matchedPaths) {
  const refuse = profileRefusal(PRODUCT_PROFILE_PATH);
  // eslint-disable-next-line no-restricted-syntax -- plain realpath: trust, the root the profile containment check resolves under
  const realRoot = realpathSync(root);
  for (const matchedPath of matchedPaths) {
    if (resolveInside(realRoot, matchedPath, isFile) === null) {
      refuse('documents', `matched "${matchedPath}", which does not resolve to a regular file inside the product worktree`);
    }
  }
}

// The generator follows aliases when it copies the whole brand directory into public output.
function checkProductBrandEntries(refuse, brandFolder, configuredFolder, relativeFolder = '') {
  for (const entry of readdirSync(path.join(brandFolder, relativeFolder), { withFileTypes: true })) {
    if (entry.isFile()) continue;
    const relativeEntry = path.posix.join(relativeFolder, entry.name);
    if (entry.isDirectory()) {
      checkProductBrandEntries(refuse, brandFolder, configuredFolder, relativeEntry);
    } else if (!entry.isSymbolicLink() || resolveInside(brandFolder, relativeEntry, isFile) === null) {
      refuse('brand.folder', `contains a linked or special entry that cannot be published: ${configuredFolder}/${relativeEntry}`);
    }
  }
}

// The site serves the brand folder as plain files, so a Markdown file in it would be published unrendered and unlisted.
function checkBrandMarkdown(refuse, brandFolder, configuredFolder) {
  const markdown = readdirSync(brandFolder, { recursive: true, encoding: 'utf8' }).filter((entry) => /\.mdx?$/i.test(entry));
  if (markdown.length > 0) {
    const named = markdown.map((entry) => `${configuredFolder}/${entry.split(path.sep).join('/')}`).join(', ');
    refuse('brand.folder', `holds a Markdown file the site would publish as a plain file: ${named}`);
  }
}

export function readSiteProfile(root, { product = false } = {}) {
  const profilePath = product ? PRODUCT_PROFILE_PATH : PROFILE_PATH;
  const refuse = profileRefusal(profilePath);
  let text;
  try {
    text = readFileSync(path.join(root, profilePath), 'utf8');
  } catch (error) {
    refuse('file', `cannot be read (${/** @type {NodeJS.ErrnoException} */ (error).code})`);
  }
  const profile = parseSiteProfile(text, { product });
  // eslint-disable-next-line no-restricted-syntax -- plain realpath: trust, the root the profile containment check resolves under
  const realRoot = realpathSync(root);

  const brandFolder = resolveInside(realRoot, profile.brand.folder, isDirectory);
  if (brandFolder === null) refuse('brand.folder', `is not a folder inside the repository: ${profile.brand.folder}`);
  checkBrandMarkdown(refuse, brandFolder, profile.brand.folder);
  if (product) checkProductBrandEntries(refuse, brandFolder, profile.brand.folder);
  const brandFiles = [
    ['brand.logo.light', profile.brand.logo.light],
    ['brand.logo.dark', profile.brand.logo.dark],
    ...profile.brand.icons.map((icon, index) => [`brand.icons[${index}].file`, icon.file]),
  ];
  for (const [field, file] of brandFiles) {
    if (resolveInside(brandFolder, file, isFile) === null) refuse(field, `is not a file inside ${profile.brand.folder}: ${file}`);
  }

  walkSidebar(refuse, profile.sidebar, 'sidebar', (item, at) => {
    if ((item.type === 'releaseNotes' || item.type === 'unplaced') && resolveInside(realRoot, item.dirName, isDirectory) === null) {
      refuse(`${at}.dirName`, `is not a folder inside the repository: ${item.dirName}`);
    }
  });
  return profile;
}

/**
 * The shared files of a workflow site's repository at `root` that a source link must reach at their `src/` original,
 * installed path to original. `canonical` and `paths` are the manifest's and `repository` the profile's: only the canonical
 * repository may leave an installed copy out of its commit, so any other answers `{}` and reads nothing. The commit is
 * read, never the index or the disk, because a composed checkout holds and stages the copies its commit lacks.
 * @type {(root: string, site: { canonical: string, paths: string[], repository: string }) => Record<string, string>}
 */
export function readSourceOnlyOriginals(root, { canonical, paths, repository }) {
  if (canonical !== repository) return {};
  return sourceOnlyOriginals(paths, committedFiles(root));
}

/** The text of the Fabraik manifest a product root holds, read only where it resolves to a file inside the root; null where it holds none. */
export function readProductManifest(root) {
  // eslint-disable-next-line no-restricted-syntax -- plain realpath: trust, the root the containment check resolves under
  const manifest = resolveInside(realpathSync(root), '.agents/factory-manifest.json', isFile);
  return manifest === null ? null : readFileSync(manifest, 'utf8');
}

/** The repository path of every file in the commit checked out at `root`. */
export function committedFiles(root) {
  const committed = execFileSync('git', ['ls-tree', '-r', '-z', '--name-only', 'HEAD'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  return new Set(committed.split('\0').filter((file) => file !== ''));
}

// The root address of a brand file: its name encoded as one path segment, so a name such as mark 1.svg keeps its space as %20.
export function brandHref(file) {
  return `/${encodeURIComponent(file)}`;
}
