#!/usr/bin/env node
// verify-issue-publish.mjs — fail-loud publication check for an issue, optionally with expected children.
// One argument does not assert the issue HAS no children: the verifier queries the real
// native child count and reports it, so a forgotten child list stays visible.
// On a markdown-tracked board (TRACKER = 'markdown' in board-config.mjs) the cards are read from their files.
// Run: node scripts/verify-issue-publish.mjs <issue#> [child#...]

import { fetchBoard } from './lib/board.mjs';
import { ghExec } from './lib/gh-exec.mjs';
import { configuredTracker, readCards } from './lib/board-markdown.mjs';
import { verifyIssuePublication, verifyMarkdownPublication } from './lib/issue-publish.mjs';

export function main(args = process.argv.slice(2), dependencies = {}) {
  const output = dependencies.output ?? console;
  const boardReader = dependencies.fetchBoard ?? fetchBoard;
  const executor = dependencies.ghExec ?? ghExec;

  try {
    const tracker = configuredTracker();
    const lines = tracker === 'markdown'
      ? verifyMarkdownPublication(args, readCards())
      : verifyIssuePublication(args, {
        fetchBoard: (exec) => boardReader(exec, { onOmission: (advisory) => output.error(`issue-publish: ${advisory}`) }),
        ghExec: executor,
      });
    for (const line of lines) output.log(line);
    return 0;
  } catch (err) {
    output.error(`issue-publish: ${/** @type {Error} */ (err).message}`);
    return 1;
  }
}

if (import.meta.main) {
  process.exitCode = main();
}
