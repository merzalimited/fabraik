#!/usr/bin/env node
// settings.mjs — saves a batch of Tier 2 project settings changes straight to the remote's main, or this machine's Herdr
// job cap to its lead file.
// `main`: settings-save.mjs owns the save. Step lines go to stderr; stdout is exactly `Saved to main as <commit>` or
// `Nothing to save`. Exit 0 when saved or nothing changes; 1 when the batch is refused, the save fails or its landing
// cannot be confirmed, the reason on stderr.
// `machine`: the cap, under the coordinator's cap lock, is a whole number from 1, or `off`, which skips the running-place
// count; a running coordinator applies it at its next start. Exit 0 when saved; 1 when this repository has Herdr off or
// lacks the Herdr add-on's files, or the save failed, the reason on stdout.
// Both exit 2 on a bad argument, before any file is read, the reason and usage on stderr.
// Run: node scripts/settings.mjs main <key>=<value|default>... | machine cap=<whole number from 1|off>

import { fileURLToPath } from 'node:url';
import { treeSettings } from './lib/runtimes.mjs';
import { parseChanges, saveToMain } from './lib/settings-save.mjs';
import { leadFilePath, parseCap, writeCap } from './lib/settings-state.mjs';

const USAGE = [
  'usage: node scripts/settings.mjs main <key>=<value|default> | seat.<runtime>.<seat>.<setting>=<value|default> ...',
  'usage: node scripts/settings.mjs machine cap=<whole number from 1|off>',
];
// The cap lock is a Herdr add-on file, so it is loaded only after the tree's settings turn Herdr on.
const CAP_LOCK = new URL('./lib/cap-lock.mjs', import.meta.url);

/** @param {string[]} args @param {{ root?: string, env?: NodeJS.ProcessEnv, print?: (line: string) => void, printError?: (line: string) => void, printProgress?: (line: string) => void, loadCapLock?: () => Promise<{ lockMachineCap: (work: () => unknown, env: NodeJS.ProcessEnv) => Promise<unknown> }> }} [dependencies] */
export async function main(args, {
  root = fileURLToPath(new URL('..', import.meta.url)),
  env = process.env,
  print = console.log,
  printError = console.error,
  printProgress = console.error,
  loadCapLock = () => import('./lib/cap-lock.mjs'),
} = {}) {
  const usage = () => USAGE.forEach((line) => printError(line));
  if (args[0] === 'main') {
    let changes;
    try {
      changes = parseChanges(args.slice(1));
    } catch (error) {
      printError(/** @type {Error} */ (error).message);
      usage();
      return 2;
    }
    return saveToMain(changes, { root, print, printError, printProgress });
  }
  const token = args.length === 2 && args[0] === 'machine' && args[1].startsWith('cap=') ? args[1].slice('cap='.length) : undefined;
  if (token === undefined) {
    usage();
    return 2;
  }
  let value;
  try {
    value = parseCap(token);
  } catch (error) {
    printError(/** @type {Error} */ (error).message);
    usage();
    return 2;
  }
  try {
    if (!treeSettings(root).herdr) {
      print('The cap is a machine-wide Herdr setting and this repository has Herdr turned off: change it from a repository with Herdr turned on.');
      return 1;
    }
    let lock;
    try {
      lock = await loadCapLock();
    } catch (error) {
      const { code, url } = /** @type {{ code?: string, url?: string }} */ (error);
      if (code !== 'ERR_MODULE_NOT_FOUND' || url !== CAP_LOCK.href) throw error;
      print('This repository turns Herdr on but lacks the Herdr add-on\'s files: install them, then retry.');
      return 1;
    }
    await lock.lockMachineCap(() => writeCap(leadFilePath(env), value), env);
  } catch (error) {
    const { message, saved } = /** @type {Error & { saved?: boolean }} */ (error);
    print(saved ? `The cap is saved and applies at once, but ${message}, so a crash may undo it.` : message);
    return 1;
  }
  print('Saved on this machine. Applies at once.');
  return 0;
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2));
}
