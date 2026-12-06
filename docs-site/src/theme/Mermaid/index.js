import React from 'react';
import Mermaid from '@theme-original/Mermaid';
import { useColorMode } from '@docusaurus/theme-common';

const h = React.createElement;

// A diagram keeps one id and Mermaid deletes the element holding it before each render, so a dark first load
// (server renders light) loses the first render's SVG; a key per mode mounts a fresh diagram with a fresh id.
export default function MermaidWrapper(props) {
  return h(Mermaid, { ...props, key: useColorMode().colorMode });
}
