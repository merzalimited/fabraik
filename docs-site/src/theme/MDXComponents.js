import React from 'react';
import MDXComponents from '@theme-original/MDXComponents';

const h = React.createElement;

// Every table takes keyboard focus, because any table can grow wider than its column at a narrow width and scroll.
export default {
  ...MDXComponents,
  table: (props) => h('table', { tabIndex: 0, ...props }),
};
