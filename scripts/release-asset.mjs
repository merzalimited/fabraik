#!/usr/bin/env node
// release-asset.mjs — build a release's fabraik-release.json from a pinned commit of this repository.
//
//   node scripts/release-asset.mjs <tag> --revision <commit> --out <file>
//
// Exits 0 having written the file, 1 on a refused build having written nothing or on a failed write, and 2 on a
// usage error before any repository call.
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gitEnvironment } from '../src/scripts/lib/factory-sync.mjs';
import { validReleaseTag } from './lib/fabraik-release.mjs';
import { buildReleaseAsset } from './lib/release-asset.mjs';

const USAGE = 'usage: node scripts/release-asset.mjs <tag> --revision <40-character commit id> --out <file>';

/** @param {string[]} args */
function parseArgs(args) {
  /** @type {{ tag?: string, revision?: string, out?: string }} */
  const parsed = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--revision' || arg === '--out') {
      const flag = arg === '--revision' ? 'revision' : 'out';
      const value = args[index += 1];
      if (value === undefined || value.startsWith('-') || parsed[flag] !== undefined) return undefined;
      parsed[flag] = value;
    } else if (arg.startsWith('-') || parsed.tag !== undefined) {
      return undefined;
    } else {
      parsed.tag = arg;
    }
  }
  const { tag, revision, out } = parsed;
  if (!validReleaseTag(tag) || !/^[0-9a-f]{40}$/.test(revision ?? '') || !out) return undefined;
  return { tag: /** @type {string} */ (tag), revision: /** @type {string} */ (revision), out };
}

const options = parseArgs(process.argv.slice(2));
if (!options) {
  console.error(USAGE);
  process.exit(2);
}
const { tag, revision, out } = options;
let built;
try {
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8', env: gitEnvironment() });
  if (top.status !== 0) throw new Error(`the current folder is not inside a git repository (${top.stderr.trim()})`);
  built = buildReleaseAsset({ root: top.stdout.trim(), tag, revision });
} catch (error) {
  console.error(`release asset: refused: ${/** @type {Error} */ (error).message}; nothing was written`);
  process.exit(1);
}
const file = resolve(out);
try {
  writeFileSync(file, built.bytes);
} catch (error) {
  console.error(`release asset: could not write ${file}: ${/** @type {Error} */ (error).message}`);
  process.exit(1);
}
console.log(`release asset: ${file} tag ${tag} commit ${built.commit} size ${built.bytes.length} ${built.digest}; ${built.decisions.length} decisions; ${built.adoptable.length} adoptable; required settings ${built.requiredSettings.join(', ') || 'none'}`);
