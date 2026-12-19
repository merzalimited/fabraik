import React from 'react';
import Content from '@theme-original/DocItem/Content';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import { usePluginData } from '@docusaurus/useGlobalData';
import { useDoc } from '@docusaurus/plugin-content-docs/client';
import { RELEASE_FACTS_PLUGIN, displayFacts } from '../../../../build-facts.mjs';
import ReleaseNotice from '../../../components/ReleaseNotice.js';
import { SOURCE_NOTES_PLUGIN, repositoryPath, sourceNoteElements } from '../../../../rule-source.mjs';

const h = React.createElement;

// Pagefind indexes only this content. The empty marker gives text before the first h2 a section named by the page title;
// generated heading ids are lower case, so pageTop never repeats one. The release notice and the source line sit outside
// the indexed part because every page repeats them.
export default function ContentWrapper(props) {
  const { metadata } = useDoc();
  const { siteConfig } = useDocusaurusContext();
  const originals = displayFacts(/** @type {import('../../../../build-facts.mjs').ReleaseFacts} */ (usePluginData(RELEASE_FACTS_PLUGIN))).sources;
  const { sources } = /** @type {{ sources: Record<string, string> }} */ (usePluginData(SOURCE_NOTES_PLUGIN));
  const [content, sourceLine] = sourceNoteElements(React, { docPath: repositoryPath(metadata.source, /** @type {string} */ (siteConfig.customFields?.sourcePrefix)), sources, originals, content: h(Content, props) });
  return h(
    React.Fragment,
    null,
    siteConfig.customFields?.mode !== 'product' && h(ReleaseNotice),
    h(
      'div',
      { 'data-pagefind-body': '' },
      h('span', { id: 'pageTop', className: 'search-section-start', 'data-pagefind-title': metadata.title }),
      content,
    ),
    sourceLine,
  );
}
