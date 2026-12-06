// Builds the documentation site: works out which release and commit the build comes from, runs the site build with
// those facts in FABRAIK_DOCS_FACTS, checks the built pages, then indexes the output for search. A workflow hands in
// FABRAIK_DOCS_PUBLISHED (the published tags) and, for a release site, FABRAIK_DOCS_RELEASE; without them the build is
// local, needs no account and names its commit alone. A main build told FABRAIK_DOCS_RELEASE_SITES=none still names its
// newest release but lists and links no release site.
// A standalone product build uses its local commit. Every build refuses to overwrite files tracked in its output folder.
// Exit status: 0 built, 1 refused or a build failed.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parsePublished, readLocalFacts, readReleaseFacts, releaseSitesSetting, validReleaseTag } from './releases.mjs';
import { checkBuiltPages } from './page-checks.mjs';
import { buildSearchIndex } from './search.mjs';
import { sharedFilesFrom } from './rule-source.mjs';
import { isProductSite, readSiteProfile } from './site-profile.mjs';

const siteDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(siteDir);
const prefix = path.basename(siteDir);
const product = isProductSite(siteDir);

function run(args, env) {
  const result = spawnSync(process.execPath, args, { cwd: root, env, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`${args.join(' ')} failed${result.error ? `: ${result.error.message}` : ''}`);
}

async function readBuildFacts() {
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
    exec, release, published: parsePublished(published), origin: profile.url, repository: profile.repository, sites,
    canonical: sharedFilesFrom(readFileSync(path.join(root, '.agents/factory-manifest.json'), 'utf8')).canonical,
  });
}

async function build() {
  // The npm that started this build runs the site's own build, so the site uses the same package manager.
  const npm = process.env.npm_execpath;
  if (!npm) throw new Error(`npm_execpath is not set; run the build as npm --prefix ${prefix} run docs:build`);
  const output = `${prefix}/build`;
  const [tracked] = execFileSync('git', ['ls-files', '-z', '--', output], { cwd: root, encoding: 'utf8' }).split('\0');
  if (tracked) throw new Error(`${output}/ holds files the repository tracks, such as ${tracked}; the build writes that folder, so move them out of it and build again`);
  const facts = await readBuildFacts();
  const env = { ...process.env, FABRAIK_DOCS_FACTS: JSON.stringify(facts) };
  run([npm, '--prefix', prefix, 'run', 'build'], env);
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
