#!/usr/bin/env node
// Jira card rows print only after the complete operation; errors never leave success rows on stdout.
import * as boardConfig from './lib/board-config.mjs';
import { trackerOf } from './lib/tracker.mjs';
import { jiraExec } from './lib/jira-api.mjs';
import { USAGE, parseCardArgs, runCardCommand } from './lib/jira-card.mjs';

export function main(args = process.argv.slice(2), dependencies = {}) {
  const output = dependencies.output ?? console;
  let command;
  try { command = parseCardArgs(args); }
  catch (error) { output.error(`jira-card: ${/** @type {Error} */ (error).message}\n${USAGE}`); return 2; }
  try {
    if (trackerOf(boardConfig) !== 'jira') throw new Error('board-config.mjs must select the Jira tracker for jira-card');
    const rows = runCardCommand(command, dependencies.jiraExec ?? jiraExec);
    for (const row of rows) output.log(JSON.stringify(row));
    return 0;
  } catch (error) {
    output.error(`jira-card: ${/** @type {Error} */ (error).message}`);
    return 1;
  }
}
if (import.meta.main) process.exitCode = main();
