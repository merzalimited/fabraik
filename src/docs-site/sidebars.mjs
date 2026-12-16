// The site's one sidebar, read from the repository's profile; pagination follows its order. Release notes list newest
// first from their folder, only those the profile's documents select, and a top-level page no item places falls into the
// profile's unplaced group. A docs-site test fails when a rendered document is in no item or in two.
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSiteProfile, siteSource } from './site-profile.mjs';
import { expandSidebar } from './sidebar-places.mjs';

const siteDir = path.dirname(fileURLToPath(import.meta.url));
const { root: repositoryRoot, product } = siteSource(siteDir);
const profile = readSiteProfile(repositoryRoot, { product });
// The Markdown file names directly under a folder, without their extension; the site skips underscore-prefixed files and
// renders only the files the profile's documents select.
const stems = (dirName) => readdirSync(path.join(repositoryRoot, dirName))
  .filter((file) => file.endsWith('.md') && !file.startsWith('_') && profile.documents.some((pattern) => path.matchesGlob(`${dirName}/${file}`, pattern)))
  .map((file) => file.slice(0, -'.md'.length));

const hasDocument = (id) => ['.md', '.mdx'].some((ext) => statSync(path.join(repositoryRoot, id + ext), { throwIfNoEntry: false })?.isFile());

export default {
  documents: expandSidebar(profile.sidebar, { stems, hasDocument }),
};
