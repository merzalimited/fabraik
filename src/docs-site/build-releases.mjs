// Builds the site of every published release the host has no site for yet, each from its own tree, into _releases/<tag>.
// _releases/expected.txt lists every release that must have a site (not one the profile records without a site) and built.txt the ones this run built, one
// `tag commit alias` line each, for the deploy job to upload and check. A workflow hands in FABRAIK_DOCS_PUBLISHED (the
// published tags) and DEPLOYED (the release inventory's list of preview sites).
// Exit status: 0 built or nothing to build, 1 refused or a build failed.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { releaseAlias } from './build-facts.mjs';
import { missingReleases, parsePublished, readReleaseFacts, siteRoute } from './releases.mjs';
import { sharedFilesFrom } from './rule-source.mjs';
import { readSiteProfile } from './site-profile.mjs';

const listLine = ({ tag, commit }) => `${tag} ${commit} ${releaseAlias(tag)}\n`;

/**
 * Builds into `<root>/_releases` the site of each published site release merged into `root`'s HEAD that `deployed`
 * (DEPLOYED's text) does not list at its commit, and returns those releases. `origin` is the profile's site address, `canonical`
 * the repository the shared files come from and `repository` this one: a delivered site builds with its own command, and a
 * source-only site, which composes its installed layout first, or a legacy site only where the two are the same. `withoutSite` lists the profile's releases without a site, which are neither built nor expected.
 * `exec(file, args, { cwd, env })` runs git or npm and returns its standard output. Refuses what `readReleaseFacts` and `missingReleases` refuse before it
 * builds or writes anything.
 */
export async function buildReleases({ root, exec, published, deployed, origin, canonical, repository, withoutSite }) {
  const git = (args) => exec('git', args, { cwd: root });
  const { releases } = await readReleaseFacts({ exec: git, published, origin, canonical, repository, withoutSite });
  const missing = missingReleases(releases, deployed);
  const out = path.join(root, '_releases');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out);
  for (const { tag } of missing) {
    // The tree sits outside the checkout, so neither the artifact nor the checkout's status picks it up.
    const parent = mkdtempSync(path.join(tmpdir(), 'fabraik-release-'));
    const tree = path.join(parent, tag);
    try {
      exec('git', ['worktree', 'add', '--detach', tree, tag], { cwd: root });
      try {
        const env = { ...process.env, FABRAIK_DOCS_RELEASE: tag, FABRAIK_DOCS_PUBLISHED: JSON.stringify(published) };
        // The facts kept only releases with a route, so none is null here.
        const output = async (...args) => (await git(args)).trim();
        const route = await siteRoute({ output, tag, inCanonical: canonical === repository });
        if (route === 'source') exec('npm', ['run', 'compose'], { cwd: tree });
        if (route !== 'legacy') {
          exec('npm', ['ci', '--ignore-scripts', '--prefix', 'docs-site'], { cwd: tree });
          exec('npm', ['--prefix', 'docs-site', 'run', 'docs:build'], { cwd: tree, env });
          cpSync(path.join(tree, 'docs-site/build'), path.join(out, tag), { recursive: true });
        } else {
          exec('npm', ['ci', '--ignore-scripts'], { cwd: tree });
          exec('npm', ['ci', '--ignore-scripts', '--prefix', 'site'], { cwd: tree });
          exec('npm', ['run', 'docs:build'], { cwd: tree, env });
          cpSync(path.join(tree, '_site'), path.join(out, tag), { recursive: true });
        }
      } finally {
        exec('git', ['worktree', 'remove', '--force', tree], { cwd: root });
      }
    } finally {
      rmSync(parent, { recursive: true, force: true });
    }
  }
  writeFileSync(path.join(out, 'expected.txt'), releases.map(listLine).join(''));
  writeFileSync(path.join(out, 'built.txt'), missing.map(listLine).join(''));
  return missing;
}

if (import.meta.main) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  // Git's answers are read; npm's output goes straight to the log.
  const exec = (file, args, { cwd, env }) =>
    execFileSync(file, args, { cwd, env, encoding: 'utf8', stdio: ['ignore', file === 'git' ? 'pipe' : 'inherit', 'inherit'] }) ?? '';
  try {
    const profile = readSiteProfile(root);
    const built = await buildReleases({
      root, exec, published: parsePublished(process.env.FABRAIK_DOCS_PUBLISHED), deployed: process.env.DEPLOYED, origin: profile.url,
      canonical: sharedFilesFrom(readFileSync(path.join(root, '.agents/factory-manifest.json'), 'utf8')).canonical, repository: profile.repository,
      withoutSite: profile.releasesWithoutSite,
    });
    console.log(built.length > 0
      ? `Built the release sites of ${built.map(({ tag }) => tag).join(', ')}`
      : 'Every release site is already deployed; nothing to build.');
  } catch (error) {
    console.error(`build-releases: ${/** @type {Error} */ (error).message}`);
    process.exitCode = 1;
  }
}
