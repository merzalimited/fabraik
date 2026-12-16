// Checks each built page other than 404.html against the generator markup the site relies on: exactly one sidebar
// link marked current, at the page's own address; desktop "On this page" links in the order of the h2 and h3 headings
// of its Markdown content; and every pre in that content inside the theme code block container, the element the
// generator's copy control attaches to in the browser. A Mermaid diagram is drawn in the browser and leaves no pre in
// the built page, so it needs no exception. Throws one error naming every failing page.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { Parser } from 'htmlparser2';

// What one page holds of the markers the checks read, read with each element's place among its ancestors.
function readPage(html) {
  /** @type {{ current: (string | undefined)[], tocLinks: (string | undefined)[], headings: string[], strayPres: number }} */
  const page = { current: [], tocLinks: [], headings: [], strayPres: 0 };
  const open = [];
  const parser = new Parser({
    onopentag(name, attributes) {
      const parent = open.at(-1) ?? {};
      const classes = (attributes.class ?? '').split(/\s+/);
      const place = {
        sidebar: parent.sidebar || (name === 'nav' && attributes['aria-label'] === 'Docs sidebar'),
        toc: parent.toc || classes.includes('theme-doc-toc-desktop'),
        content: parent.content || classes.includes('theme-doc-markdown'),
        codeBlock: parent.codeBlock || classes.includes('theme-code-block'),
      };
      if (place.sidebar && attributes['aria-current'] === 'page') page.current.push(attributes.href);
      if (place.toc && name === 'a') page.tocLinks.push(attributes.href);
      if (place.content && (name === 'h2' || name === 'h3')) page.headings.push(`#${attributes.id}`);
      if (place.content && name === 'pre' && !place.codeBlock) page.strayPres += 1;
      open.push(place);
    },
    onclosetag() {
      open.pop();
    },
  });
  parser.write(html);
  parser.end();
  return page;
}

// `address` is the page's file path without its trailing index page file name. The generator links a folder's own page with a trailing slash
// (/docs/) and every other page without one (/docs/HTML-RENDERING); both reach that same file.
function pageProblems({ current, tocLinks, headings, strayPres }, address) {
  const problems = [];
  if (current.length !== 1) problems.push(`${current.length} sidebar links are marked current, not one`);
  else if (current[0]?.replace(/(.)\/$/, '$1') !== address) problems.push(`its sidebar link marked current points to ${current[0]}`);
  if (tocLinks.join(' ') !== headings.join(' ')) {
    problems.push(`its On this page links (${tocLinks.join(' ') || 'none'}) differ from its h2 and h3 headings (${headings.join(' ') || 'none'})`);
  }
  if (strayPres > 0) problems.push(`${strayPres} pre outside a code block`);
  return problems;
}

// The built pages under outDir, as paths relative to it: every HTML file but the 404 page.
export function builtPages(outDir) {
  return /** @type {string[]} */ (readdirSync(outDir, { recursive: true })).filter((file) => file.endsWith('.html') && file !== '404.html');
}

export function checkBuiltPages({ outDir }) {
  const failures = [];
  for (const file of builtPages(outDir)) {
    const address = `/${file.split(path.sep).join('/')}`.replace(/\/index\.html$/, '') || '/';
    const problems = pageProblems(readPage(readFileSync(path.join(outDir, file), 'utf8')), address);
    if (problems.length > 0) failures.push(`${address}: ${problems.join(', ')}`);
  }
  if (failures.length > 0) throw new Error(`page checks: ${failures.join('; ')}`);
}
