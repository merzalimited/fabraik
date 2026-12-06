import React from 'react';
import { usePluginData } from '@docusaurus/useGlobalData';
import { RELEASE_FACTS_PLUGIN, displayFacts } from '../../build-facts.mjs';

const h = React.createElement;

// A main build's notice of what the site describes, opening every document and reference page; a release site shows
// none. Search leaves it out of its index, since every page repeats it.
export default function ReleaseNotice() {
  const { notice } = displayFacts(/** @type {import('../../build-facts.mjs').ReleaseFacts} */ (usePluginData(RELEASE_FACTS_PLUGIN)));
  if (notice === null) return null;
  const { before, link, after } = notice;
  return h('div', { className: 'release-notice', 'data-pagefind-ignore': '' }, h('p', null, before, link && h('a', { href: link.href }, link.text), after));
}
