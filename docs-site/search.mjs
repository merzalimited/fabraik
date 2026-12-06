// Builds the search index over the content of every HTML page under the output folder. Each document's content carries
// data-pagefind-body, so the index leaves out the 404 page, as the sitemap does. The build fails when Pagefind reports an
// error or writes an index whose page count differs from the HTML pages other than 404.html, so a page left out of search
// cannot go unnoticed. It also fails when a page's opening text has no section of its own in search.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { builtPages } from './page-checks.mjs';

const reported = (errors) => errors.map((error) => `Pagefind reported: ${error}`);

function refuse(problems) {
  if (problems.length > 0) throw new Error(`search index: ${problems.join('; ')}`);
}

// Pagefind counts the pages it wrote in the entry file; addDirectory's own count is the files it read, 404.html included.
function indexedPageCount(entryPath) {
  let pageCount;
  try {
    pageCount = JSON.parse(readFileSync(entryPath, 'utf8'))?.languages?.en?.page_count;
  } catch (error) {
    throw new Error(`search index: cannot read ${entryPath}: ${/** @type {Error} */ (error).message}`);
  }
  if (!Number.isSafeInteger(pageCount) || pageCount < 0) {
    throw new Error(`search index: cannot read ${entryPath}: languages.en.page_count is not a count of pages`);
  }
  return pageCount;
}

// Pagefind writes one gzip record per page: `pagefind_dcd` then JSON, whose first anchor must be the titled opening
// marker, so the page's opening text has a section of its own.
function pagesWithoutOpeningSection(fragmentFolder, pageCount) {
  let files;
  try {
    files = readdirSync(fragmentFolder).filter((file) => file.endsWith('.pf_fragment'));
  } catch (error) {
    throw new Error(`search index: cannot read ${fragmentFolder}: ${/** @type {Error} */ (error).message}`);
  }
  if (files.length !== pageCount) {
    throw new Error(`search index: ${fragmentFolder} holds ${files.length} page records but Pagefind indexed ${pageCount} pages`);
  }
  const missing = [];
  for (const file of files) {
    const recordPath = path.join(fragmentFolder, file);
    let record;
    try {
      const bytes = gunzipSync(readFileSync(recordPath));
      if (bytes.subarray(0, 12).toString() !== 'pagefind_dcd') throw new Error('it does not begin with pagefind_dcd');
      record = JSON.parse(bytes.subarray(12).toString());
      if (!Array.isArray(record?.anchors)) throw new Error('it has no list of sections');
    } catch (error) {
      throw new Error(`search index: cannot read ${recordPath}: ${/** @type {Error} */ (error).message}`);
    }
    const [opening] = record.anchors;
    if (!(opening?.id === 'pageTop' && opening.location === 0 && typeof opening.title === 'string' && opening.title !== '')) {
      missing.push(record.url);
    }
  }
  return missing;
}

/**
 * @param {{
 *   outDir: string,
 *   loadPagefind?: () => Promise<{ createIndex: (config: { forceLanguage: string }) => Promise<{
 *     index?: {
 *       addDirectory: (source: { path: string }) => Promise<{ errors: string[] }>,
 *       writeFiles: (target: { outputPath: string }) => Promise<{ errors: string[], outputPath: string }>,
 *     },
 *     errors: string[],
 *   }> }>,
 * }} options
 */
export async function buildSearchIndex({ outDir, loadPagefind = () => import('pagefind') }) {
  const pagefind = await loadPagefind();
  const { index, errors: createErrors } = await pagefind.createIndex({ forceLanguage: 'en' });
  refuse(reported(createErrors));
  if (!index) throw new Error('search index: Pagefind created no index and reported no error');
  const { errors } = await index.addDirectory({ path: outDir });
  refuse(reported(errors));
  const htmlPages = builtPages(outDir).length;
  const written = await index.writeFiles({ outputPath: path.join(outDir, 'pagefind') });
  refuse(reported(written.errors));
  const pageCount = indexedPageCount(path.join(written.outputPath, 'pagefind-entry.json'));
  if (pageCount !== htmlPages) {
    throw new Error(`search index: Pagefind indexed ${pageCount} pages but the output holds ${htmlPages} HTML pages other than 404.html`);
  }
  const missing = pagesWithoutOpeningSection(path.join(written.outputPath, 'fragment'), pageCount);
  if (missing.length > 0) throw new Error(`search index: these pages have no opening section in search: ${missing.join(', ')}`);
}
