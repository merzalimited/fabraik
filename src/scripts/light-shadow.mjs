#!/usr/bin/env node
// light-shadow.mjs — `report [--limit N]` prints the Light shadow catch rate over merged pull requests, read through
// `gh`. Exit 0 computed, 3 unavailable (no Full findings), 1 `gh` failed, 2 usage. scripts/lib/light-shadow.mjs owns
// the format and the counting.

import { spawnSync } from 'node:child_process';
import { summarise } from './lib/light-shadow.mjs';

const USAGE = 'usage: light-shadow.mjs report [--limit N]';

/** Runs `gh` with the arguments and returns its spawn result. `--limit` and GitHub's body cap bound the response, which
 *  outgrows Node's 1 MiB default buffer. */
const runGh = (args) => spawnSync('gh', args, { encoding: 'utf8', maxBuffer: Infinity });

/** Runs the command and returns its exit status; `run` is the injected `gh` runner. */
export function main(argv, run = runGh) {
  const [command, ...rest] = argv;
  const limit = rest.length === 0 ? '200' : rest.length === 2 && rest[0] === '--limit' ? rest[1] : null;
  if (command !== 'report' || !/^[1-9]\d*$/.test(limit ?? '')) {
    console.error(USAGE);
    return 2;
  }
  const listed = run(['pr', 'list', '--state', 'merged', '--limit', limit, '--json', 'number,body']);
  let pulls;
  try {
    if (listed.status !== 0) throw new Error(listed.stderr || listed.error?.message || `gh exited ${listed.status}`);
    pulls = JSON.parse(listed.stdout);
  } catch (error) {
    console.error(`light-shadow: cannot read merged pull requests: ${error}`);
    return 1;
  }
  const { shadowed, full, caught, missed, models, skipped } = summarise(pulls);
  const trailer = [`Skipped: ${skipped}`, 'Body lines are trusted as published (D2).'];
  if (full === 0) {
    console.log([`Light shadow catch rate: unavailable (no Full findings across ${shadowed} shadowed pull requests)`, ...trailer].join('\n'));
    return 3;
  }
  console.log([
    `Light shadow catch rate: ${caught}/${full} Full findings matched by file and line within 3 (${Math.round((100 * caught) / full)}%) over ${shadowed} shadowed pull requests, models ${models.join(', ')}`,
    `Missed: ${missed.length ? missed.map((number) => `#${number}`).join(', ') : 'none'}`,
    ...trailer,
  ].join('\n'));
  return 0;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
