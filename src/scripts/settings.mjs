#!/usr/bin/env node
// settings.mjs — saves this machine's Herdr job cap to its lead file, under the coordinator's cap lock.
// The cap is a whole number from 1, or `off`, which skips the running-place count; a running coordinator applies it at its
// next start.
// Exit 0 when saved; 1 when this repository has Herdr off or lacks the Herdr add-on's files, or the save failed, the reason
// on stdout; 2 on a bad argument, before any file is read, the reason and usage on stderr.
// Run: node scripts/settings.mjs machine cap=<whole number from 1|off>

import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { treeSettings } from './lib/runtimes.mjs';
import { leadFilePath, parseCap, writeCap } from './lib/settings-state.mjs';

const USAGE = 'usage: node scripts/settings.mjs machine cap=<whole number from 1|off>';
// The cap lock is a Herdr add-on file, so it is loaded only after the tree's settings turn Herdr on.
const CAP_LOCK = new URL('./lib/cap-lock.mjs', import.meta.url);

/** @param {string[]} args @param {{ root?: string, env?: NodeJS.ProcessEnv, print?: (line: string) => void, printError?: (line: string) => void, loadCapLock?: () => Promise<{ lockMachineCap: (work: () => unknown, env: NodeJS.ProcessEnv) => Promise<unknown> }> }} [dependencies] */
export async function main(args, {
  root = fileURLToPath(new URL('..', import.meta.url)),
  env = process.env,
  print = console.log,
  printError = console.error,
  loadCapLock = () => import('./lib/cap-lock.mjs'),
} = {}) {
  const token = args.length === 2 && args[0] === 'machine' && args[1].startsWith('cap=') ? args[1].slice('cap='.length) : undefined;
  if (token === undefined) {
    printError(USAGE);
    return 2;
  }
  let value;
  try {
    value = parseCap(token);
  } catch (error) {
    printError(/** @type {Error} */ (error).message);
    printError(USAGE);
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

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await main(process.argv.slice(2));
}
