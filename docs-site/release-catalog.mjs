// Prints the published release tags as a workflow output line, `published=<JSON list>`, for the build to read as
// FABRAIK_DOCS_PUBLISHED. Exit status: 0 printed, 1 the release catalog could not be read, with nothing printed to
// standard output.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runGh } from '../scripts/lib/gh-exec.mjs';
import { readPublishedTags } from './releases.mjs';
import { readSiteProfile } from './site-profile.mjs';

try {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const tags = await readPublishedTags({ exec: runGh, repository: readSiteProfile(root).repository });
  process.stdout.write(`published=${JSON.stringify(tags)}\n`);
} catch (error) {
  console.error(`release-catalog: could not read the published releases: ${/** @type {Error} */ (error).message.trim()}`);
  process.exitCode = 1;
}
