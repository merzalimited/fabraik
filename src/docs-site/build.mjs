// Builds the documentation site: works out which release and commit the build comes from, runs the site build with
// those facts in FABRAIK_DOCS_FACTS, checks the built pages, then indexes the output for search. A workflow hands in
// FABRAIK_DOCS_PUBLISHED (the published tags) and, for a release site, FABRAIK_DOCS_RELEASE; without them the build is
// local, needs no account and names its commit alone. A main build told FABRAIK_DOCS_RELEASE_SITES=none still names its
// newest release but lists and links no release site.
// A standalone product build uses its local commit, and FABRAIK_DOCS_PRODUCT_ROOT points a product build at a product
// outside the builder's folder. Every build refuses to overwrite files its own worktree tracks in its output folder.
// Exit status: 0 built, 1 refused or a build failed.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parsePublished, readLocalFacts, readReleaseFacts, releaseSitesSetting, validReleaseTag } from './releases.mjs';
import { checkBuiltPages } from './page-checks.mjs';
import { buildSearchIndex } from './search.mjs';
import { sharedFilesFrom } from './rule-source.mjs';
import { readSiteProfile, siteSource } from './site-profile.mjs';

const siteDir = path.dirname(fileURLToPath(import.meta.url));
const prefix = path.basename(siteDir);

function run(args, env) {
  const result = spawnSync(process.execPath, args, { cwd: siteDir, env, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`${args.join(' ')} failed${result.error ? `: ${result.error.message}` : ''}`);
}

// Asks the builder's own worktree, not the product's, since the output folder is the builder's. A builder outside Git
// has nothing tracked to protect.
function refuseTrackedOutput() {
  const git = (args) => execFileSync('git', args, { cwd: siteDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, LC_ALL: 'C' } });
  let showPrefix;
  try {
    showPrefix = git(['rev-parse', '--show-prefix']).trimEnd();
  } catch (error) {
    const { status, stderr } = /** @type {{ status: number | null, stderr: string }} */ (error);
    if (status === 128 && stderr.includes('not a git repository')) return;
    throw error;
  }
  const [tracked] = git(['ls-files', '-z', '--full-name', '--', 'build']).split('\0');
  if (tracked) throw new Error(`${showPrefix}build/ holds files the repository tracks, such as ${tracked}; the build writes that folder, so move them out of it and build again`);
}

async function readBuildFacts({ root, product }) {
  let release;
  let published;
  let sites;
  if (!product) {
    release = process.env.FABRAIK_DOCS_RELEASE;
    if (release !== undefined && !validReleaseTag(release)) throw new Error(`FABRAIK_DOCS_RELEASE must be a release tag, not ${JSON.stringify(release)}`);
    published = process.env.FABRAIK_DOCS_PUBLISHED;
    if (release !== undefined && published === undefined) throw new Error('FABRAIK_DOCS_RELEASE needs FABRAIK_DOCS_PUBLISHED, the published tags a release build is checked against');
    sites = releaseSitesSetting(process.env.FABRAIK_DOCS_RELEASE_SITES, release);
  }
  const profile = readSiteProfile(root, { product });
  const exec = (args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  if (published === undefined) return readLocalFacts({ exec });
  return readReleaseFacts({
    exec, release, published: parsePublished(published), origin: profile.url, repository: profile.repository, sites, withoutSite: profile.releasesWithoutSite,
    canonical: sharedFilesFrom(readFileSync(path.join(root, '.agents/factory-manifest.json'), 'utf8')).canonical,
  });
}

async function build() {
  // The npm that started this build runs the site's own build, so the site uses the same package manager.
  const npm = process.env.npm_execpath;
  if (!npm) throw new Error(`npm_execpath is not set; run the build as npm --prefix ${prefix} run docs:build`);
  const source = siteSource(siteDir);
  const { product } = source;
  refuseTrackedOutput();
  const facts = await readBuildFacts(source);
  const env = { ...process.env, FABRAIK_DOCS_FACTS: JSON.stringify(facts) };
  // Docusaurus would otherwise prefer a docusaurus.config.js placed beside the site's own configuration.
  run([npm, 'run', 'build', ...(product ? ['--', '--config', path.join(siteDir, 'docusaurus.config.mjs')] : [])], env);
  const outDir = path.join(siteDir, 'build');
  checkBuiltPages({ outDir, requireTemplateGuidance: !product });
  await buildSearchIndex({ outDir });
}

try {
  await build();
} catch (error) {
  console.error(`docs:build: ${/** @type {Error} */ (error).message}`);
  process.exitCode = 1;
}
