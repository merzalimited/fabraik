#!/usr/bin/env node
// Azure card rows print only after complete native confirmation.
import * as boardConfig from './lib/board-config.mjs';
import { trackerOf } from './lib/tracker.mjs';
import { azureExec } from './lib/azure-api.mjs';
import { USAGE, parseCardArgs, runCardCommand } from './lib/azure-card.mjs';

export function main(args = process.argv.slice(2), dependencies = {}) {
  const output = dependencies.output ?? console;
  let command;
  try { command = parseCardArgs(args); }
  catch (error) { output.error(`azure-card: ${/** @type {Error} */ (error).message}\n${USAGE}`); return 2; }
  try {
    if (trackerOf(boardConfig) !== 'azure') throw new Error('board-config.mjs must select the Azure tracker for azure-card');
    const rows = runCardCommand(command, dependencies.azureExec ?? azureExec);
    for (const row of rows) output.log(JSON.stringify(row));
    return 0;
  } catch (error) {
    output.error(`azure-card: ${/** @type {Error} */ (error).message}`);
    return /** @type {{ rateLimited?: boolean }} */ (error).rateLimited ? 3 : 1;
  }
}
if (import.meta.main) process.exitCode = main();
