// The site's one sidebar, read from the repository's profile; pagination follows its order. Release notes list newest
// first from their folder and a top-level page no item places falls into the profile's unplaced group, so a new
// document needs no edit to the profile. A docs-site test fails when a rendered document is in no item or in two.
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isProductSite, readSiteProfile } from './site-profile.mjs';
import { expandSidebar } from './sidebar-places.mjs';

const siteDir = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.dirname(siteDir);
const product = isProductSite(siteDir);
// The Markdown file names directly under a folder, without their extension; the site skips underscore-prefixed files.
const stems = (dirName) => readdirSync(path.join(repositoryRoot, dirName))
  .filter((file) => file.endsWith('.md') && !file.startsWith('_'))
  .map((file) => file.slice(0, -'.md'.length));

const hasDocument = (id) => ['.md', '.mdx'].some((ext) => statSync(path.join(repositoryRoot, id + ext), { throwIfNoEntry: false })?.isFile());

export default {
  documents: expandSidebar(readSiteProfile(repositoryRoot, { product }).sidebar, { stems, hasDocument }),
};
