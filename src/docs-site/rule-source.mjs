// The one place that maps a rendered document to its source line and builds it: the shared files the manifest lists,
// the `src/` original a source line links where the commit lacks the installed copy, and the line's elements.
const SITE_SOURCE_PREFIX = '@site/../';
const SITE_LOCAL_PREFIX = '@site/';

export function sharedFilesFrom(manifestText) {
  const refuse = (reason) => {
    throw new Error(`Cannot read .agents/factory-manifest.json: ${reason}; restore it from main`);
  };
  let manifest;
  try {
    manifest = JSON.parse(manifestText);
  } catch (error) {
    refuse(/** @type {Error} */ (error).message);
  }
  if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) refuse('not one JSON object');
  if (typeof manifest.canonical !== 'string') refuse('canonical is not a string');
  if (!Array.isArray(manifest.entries)) refuse('entries is not an array');
  if (!manifest.entries.every((entry) => typeof entry?.path === 'string')) refuse('an entry has no string path');
  return { canonical: manifest.canonical, paths: manifest.entries.map((entry) => entry.path) };
}

// `src/` holds no `.claude/skills/` tree: the skill originals live in the source tree's one skills folder only.
const originalOf = (path) => `src/${path.replace(/^\.claude\/skills\//, '.agents/skills/')}`;

/**
 * Each shared path the canonical repository's commit, whose files are `committed`, holds only as its `src/` original, to
 * that original. AGENTS.md is shared only as a region, so it is always committed at the root and never listed.
 * @type {(sharedPaths: string[], committed: Set<string>) => Record<string, string>}
 */
export function sourceOnlyOriginals(sharedPaths, committed) {
  return Object.fromEntries(sharedPaths.filter((path) => !committed.has(path)).map((path) => [path, originalOf(path)]));
}

// Docusaurus gives a doc's source as `sourcePrefix<repository path>`, where the prefix is `@site/` and the root's path
// from the site folder (`@site/../` for the repository the site sits in), and a document inside the site folder a
// site-relative `@site/<path>`; any other shape means the generator changed.
export function repositoryPath(source, sourcePrefix = SITE_SOURCE_PREFIX) {
  if (typeof source === 'string' && source.startsWith(sourcePrefix) && source !== sourcePrefix) {
    return source.slice(sourcePrefix.length);
  }
  if (typeof source === 'string' && source.startsWith(SITE_LOCAL_PREFIX) && source !== SITE_LOCAL_PREFIX && !source.startsWith(sourcePrefix)) {
    return `docs-site/${source.slice(SITE_LOCAL_PREFIX.length)}`;
  }
  throw new Error(`Unexpected doc source ${JSON.stringify(source)}; expected ${sourcePrefix}<repository path> or ${SITE_LOCAL_PREFIX}<site path>`);
}

export const SOURCE_NOTES_PLUGIN = 'fabraik-source-notes';

// A Docusaurus plugin (a function, as the configuration lists it) that hands the pages, as its global data, the `sources`
// of the documents the docs plugin rendered: the original each source line links where the commit holds no installed copy
// of its page. On a repository other than the canonical one, `workflowPaths` are the manifest's paths, and a rendered page
// among them fails the build, because only the canonical repository's site publishes the files the workflow installs.
// The full maps stay in this closure, because the generator serialises the whole site configuration.
export function sourceNotesPlugin({ sources, workflowPaths }, sourcePrefix, profilePath) {
  return () => ({
    name: SOURCE_NOTES_PLUGIN,
    async allContentLoaded({ allContent, actions: { setGlobalData } }) {
      const { loadedVersions } = allContent['docusaurus-plugin-content-docs'].default;
      const docPaths = loadedVersions.flatMap((version) => version.docs.map((doc) => repositoryPath(doc.source, sourcePrefix)));
      const installed = docPaths.filter((docPath) => workflowPaths.includes(docPath));
      if (installed.length > 0) {
        throw new Error(`${profilePath} documents selects files the Fabraik workflow installs, which only Fabraik's own site publishes: ${installed.join(', ')}; list only your own documentation`);
      }
      const moved = docPaths.filter((docPath) => Object.hasOwn(sources, docPath));
      setGlobalData({ sources: Object.fromEntries(moved.map((docPath) => [docPath, sources[docPath]])) });
    },
  });
}

// The elements of a document page: its content, then the source line that links its source file. React comes in as a
// parameter, so the site's tests build them without the site's packages.
export function sourceNoteElements({ createElement: h }, { docPath, sources, originals, content }) {
  const sourceFile = sources[docPath] ?? docPath;
  const sourceLine = h('p', { className: 'page-source' }, 'This page’s source file is ', h('a', { href: originals + sourceFile }, h('code', null, sourceFile)), '.');
  return [content, sourceLine];
}
