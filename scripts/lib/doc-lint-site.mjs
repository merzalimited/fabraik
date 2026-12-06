import path from 'node:path';
import { pathToFileURL } from 'node:url';

export async function publishedLinkErrors({ root, files, resolutionFiles, read }) {
  const configPath = 'docs-site/docusaurus.config.mjs';
  if (!files.includes(configPath)) return [];

  const [{ default: config }, { fromMarkdown }] = await Promise.all([
    import(pathToFileURL(path.join(root, configPath)).href),
    import('mdast-util-from-markdown'),
  ]);
  const docs = config.presets.find(([name]) => name === 'classic')[1].docs;
  const contentRoot = path.posix.join('docs-site', docs.path);
  const published = (file) => {
    const relative = path.posix.relative(contentRoot, file);
    return docs.include.some((pattern) => path.posix.matchesGlob(relative, pattern))
      && !docs.exclude.some((pattern) => path.posix.matchesGlob(relative, pattern));
  };
  const targets = new Set(resolutionFiles.filter(published));
  const repositoryFiles = new Set(resolutionFiles);
  const errors = [];
  for (const file of files.filter(published)) {
    const sourceRoot = path.posix.dirname(file);
    const visit = (node) => {
      if ((node.type === 'link' || node.type === 'definition') && typeof node.url === 'string') {
        const target = node.url;
        const pathname = target.split(/[?#]/, 1)[0];
        const markdown = /\.mdx?$/i.test(pathname);
        const explicitRelative = pathname.startsWith('./') || pathname.startsWith('../');
        const extensionlessRelative = explicitRelative && !path.posix.extname(pathname);
        if ((markdown || extensionlessRelative) && !/^(?:[a-z][a-z\d+.-]*:|\/|@site\/)/i.test(pathname)) {
          const decoded = decodeURIComponent(pathname);
          const roots = explicitRelative ? [sourceRoot] : [sourceRoot, contentRoot, 'docs-site'];
          // Docusaurus treats an extensionless relative file link as a route, so an unpublished file breaks the build.
          const extensionlessFile = extensionlessRelative && !path.posix.extname(decoded)
            && repositoryFiles.has(path.posix.join(sourceRoot, decoded));
          if ((markdown || extensionlessFile) && !roots.some((targetRoot) => targets.has(path.posix.join(targetRoot, decoded)))) {
            errors.push(`${file}:${node.position.start.line} — Markdown link ${target} is outside the docs-site plugin`);
          }
        }
      }
      node.children?.forEach(visit);
    };
    const fileContent = read(file);
    const markdown = config.markdown?.preprocessor
      ? config.markdown.preprocessor({ filePath: path.join(root, file), fileContent })
      : fileContent;
    visit(fromMarkdown(markdown));
  }
  return errors;
}
