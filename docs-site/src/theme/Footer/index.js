import React from 'react';
import Footer from '@theme-original/Footer';
import { usePluginData } from '@docusaurus/useGlobalData';
import { RELEASE_FACTS_PLUGIN, RELEASE_MENU_ID, displayFacts } from '../../../build-facts.mjs';

const h = React.createElement;

// The original footer renders nothing while the theme config has no footer; the build identity follows it on every page,
// then the Releases menu, which a local build, linking no hosted site, leaves out.
export default function FooterWrapper(props) {
  const { before, commit, after, menu, menuEmpty } = displayFacts(/** @type {import('../../../build-facts.mjs').ReleaseFacts} */ (usePluginData(RELEASE_FACTS_PLUGIN)));
  const entries = menu.map(({ label, href, current }) => h('li', { key: label }, h('a', { href, 'aria-current': current ? 'true' : undefined }, label)));
  return h(
    React.Fragment,
    null,
    h(Footer, props),
    h(
      'footer',
      { className: 'build-footer container' },
      h('p', { className: 'build-identity' }, before, h('a', { href: commit.href }, h('code', null, commit.text)), after),
      menu.length > 0 && h('details', { className: 'release-menu', id: RELEASE_MENU_ID }, h('summary', null, 'Releases'), h('ul', null, entries), menuEmpty && h('p', null, menuEmpty)),
    ),
  );
}
