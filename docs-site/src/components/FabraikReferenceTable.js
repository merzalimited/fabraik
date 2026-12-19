import React from 'react';
import { usePluginData } from '@docusaurus/useGlobalData';
import { RELEASE_FACTS_PLUGIN, displayFacts } from '../../build-facts.mjs';

const h = React.createElement;

// A file's link to its source at the build, as each page's source line links one. `sources` is the page's map from an
// installed path to the original the link must reach instead.
export function SourceLink({ path, sources }) {
  const originals = displayFacts(/** @type {import('../../build-facts.mjs').ReleaseFacts} */ (usePluginData(RELEASE_FACTS_PLUGIN))).sources;
  return h('a', { href: originals + (sources[path] ?? path) }, h('code', null, path));
}

// One generated reference table: the first cell names a file linked to its source, or a settings key.
export default function FabraikReferenceTable({ table: { firstColumn, head, rows }, sources }) {
  const firstCell = (cell) => (firstColumn === 'path' ? h(SourceLink, { path: cell, sources }) : h('code', null, cell));
  return h(
    'table',
    { className: 'reference-table', tabIndex: 0 },
    h('thead', null, h('tr', null, head.map((label) => h('th', { key: label, scope: 'col' }, label)))),
    h('tbody', null, rows.map((row) => h('tr', { key: row[0] }, row.map((cell, index) => h('td', { key: index }, index === 0 ? firstCell(cell) : cell))))),
  );
}
