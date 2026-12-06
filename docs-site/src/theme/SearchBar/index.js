import React from 'react';

const h = React.createElement;

// The navbar's search item: Pagefind's own trigger and modal, which the component script from /pagefind/ upgrades.
export default function SearchBar() {
  return h(React.Fragment, null, h('pagefind-modal-trigger'), h('pagefind-modal'));
}
