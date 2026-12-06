// Pure helpers for docs-site/sidebars.mjs. They live here because Docusaurus treats every named export of the sidebar file as
// a sidebar.

// Release file stems that are release tags such as v0.11.1, 0.11.1 or v1.0.0-rc.1, sorted newest first by Semantic
// Versioning 2.0.0 precedence; any other stem throws, naming its file under `dirName`.
export function newestFirst(names, dirName) {
  const release = (name) => {
    const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([A-Za-z0-9][A-Za-z0-9.-]*))?$/.exec(name);
    if (!match) {
      throw new Error(`${dirName}/${name}.md is not named after a release tag such as v1.2.3 or v1.2.3-rc.1; rename it.`);
    }
    return { name, numbers: match.slice(1, 4).map(BigInt), prerelease: match[4]?.split('.') ?? null };
  };
  return names
    .map(release)
    .sort((a, b) => precedence(b, a))
    .map(({ name }) => name);
}

// Ascending order of two releases, following Semantic Versioning 2.0.0 section 11.
function precedence(a, b) {
  for (let i = 0; i < 3; i += 1) {
    const order = compareBigInt(a.numbers[i], b.numbers[i]);
    if (order !== 0) return order;
  }
  if (!a.prerelease || !b.prerelease) return (a.prerelease ? 0 : 1) - (b.prerelease ? 0 : 1);
  for (let i = 0; i < Math.min(a.prerelease.length, b.prerelease.length); i += 1) {
    const [x, y] = [a.prerelease[i], b.prerelease[i]];
    if (x === y) continue;
    const [xNumeric, yNumeric] = [/^\d+$/.test(x), /^\d+$/.test(y)];
    if (xNumeric && yNumeric) return compareBigInt(BigInt(x), BigInt(y));
    if (xNumeric !== yNumeric) return xNumeric ? -1 : 1;
    return x < y ? -1 : 1;
  }
  return a.prerelease.length - b.prerelease.length;
}

// BigInt, not Number, so numbers past 2^53 stay exact. Returns a Number because Array.prototype.sort rejects a BigInt.
function compareBigInt(x, y) {
  if (x === y) return 0;
  return x < y ? -1 : 1;
}

// The document ids no sidebar item places yet, in name order.
export function unplacedDocuments(placedIds, ids) {
  const placed = new Set(placedIds);
  return ids.filter((id) => !placed.has(id)).sort();
}

// The ids of the documents the items place, at any depth: doc ids, document links of categories, bare ids, and the pages
// `releasePages(item)` gives for a `releaseNotes` item.
function placedIds(items, releasePages) {
  return items.flatMap((item) => {
    if (typeof item === 'string') return [item];
    if (item.type === 'releaseNotes') return releasePages(item);
    const own = item.type === 'doc' ? [item.id] : item.link?.type === 'doc' ? [item.link.id] : [];
    return [...own, ...placedIds(item.items ?? [], releasePages)];
  });
}

// Compatibility for profiles that still name one of the retired shared documents.
const retiredIds = new Set([
  'docs/AI-WORKFLOW',
  'docs/AI-WORKFLOW-board',
  'docs/AI-WORKFLOW-enforcement',
  'docs/AI-WORKFLOW-evidence',
  'docs/AI-WORKFLOW-job',
  'docs/AI-WORKFLOW-runtimes',
  'docs/AI-WORKFLOW-seats',
  'docs-site/reference/what-ships',
  'docs-site/reference/seat-models',
  'docs-site/reference/settings-keys',
]);

function pruneRetiredItems(items, hasDocument, changedCategories) {
  const retired = (id) => retiredIds.has(id) && !hasDocument(id);
  const retiredRoute = (href) => {
    if (typeof href !== 'string' || !href.startsWith('/')) return false;
    const route = href.slice(1).split(/[?#]/, 1)[0].replace(/\/$/, '');
    if (route.startsWith('docs/')) return retired(route);
    return route.startsWith('reference/') && retired('docs-site/' + route) && !hasDocument(route);
  };
  const prune = (list) => list.flatMap((item) => {
    if (typeof item === 'string') return retired(item) ? [] : [item];
    if ((item.type === 'doc' || item.type === 'ref') && retired(item.id)) return [];
    if (item.type === 'link' && retiredRoute(item.href)) return [];
    if (item.type !== 'category') return [item];

    const { items: children, link, ...category } = item;
    const kept = prune(children);
    const retiredLink = link?.type === 'doc' && retired(link.id);
    if (kept.length === 0 && (retiredLink || (link === undefined && children.length > 0))) return [];
    if (!retiredLink && kept.length === children.length && kept.every((child, index) => child === children[index])) {
      return [item];
    }
    const changed = { ...(retiredLink ? category : item), items: kept };
    changedCategories.add(changed);
    return [changed];
  });
  return prune(items);
}

// Turns the profile's sidebar into the generator's: a `releaseNotes` item becomes its folder's pages, newest release
// first; an `unplaced` item becomes a collapsed category of its folder's pages no other item places, release pages
// included, and is left out when none remain. `stems(dirName)` gives the Markdown file names directly under that folder,
// without their extension.
export function expandSidebar(items, { stems, hasDocument = (_id) => true }) {
  const pageIds = (dirName, names) => names.map((name) => `${dirName}/${name}`);
  const releasePages = (item) => pageIds(item.dirName, newestFirst(stems(item.dirName), item.dirName));
  const changedCategories = new WeakSet();
  const kept = pruneRetiredItems(items, hasDocument, changedCategories);
  const placed = placedIds(kept, releasePages);
  const expand = (list) => list.flatMap((item) => {
    if (item.type === 'releaseNotes') return releasePages(item);
    if (item.type === 'unplaced') {
      const pages = unplacedDocuments(placed, pageIds(item.dirName, stems(item.dirName)));
      return pages.length > 0 ? [{ type: 'category', label: item.label, collapsed: true, items: pages }] : [];
    }
    if (item.type !== 'category') return [item];
    const children = expand(item.items);
    if (children.length === 0 && item.link === undefined && changedCategories.has(item)) return [];
    return [{ ...item, items: children }];
  });
  return expand(kept);
}
