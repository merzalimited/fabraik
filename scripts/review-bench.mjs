#!/usr/bin/env node
// Seals, runs and scores the review-pair benchmark's cases: `check --corpus <dir>`,
// `run --corpus <dir> --configuration <id> --case <id> --pass <p>` or `score --corpus <dir> --configuration <id>`.
// Score exits 0 with the score summary, which names cases, defects and run causes and stays in the operator's corpus, or 3 with the blind sheet written while a finding lacks a verdict.

import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { checkCorpus, runCase, scoreCorpus, scoreSummary } from './lib/review-bench.mjs';
import { directHookList } from '../src/scripts/lib/review-pair.mjs';

// Resolves the runner's exit status and its stdout, which the run keeps as runner.log.
const runner = (command, args, options) => new Promise((resolve, reject) => {
  const child = spawn(command, args, { ...options, stdio: ['ignore', 'pipe', 'inherit'] });
  const chunks = [];
  child.stdout.on('data', (chunk) => chunks.push(chunk));
  child.on('error', reject);
  child.on('close', (status) => resolve({ status, stdout: Buffer.concat(chunks).toString('utf8') }));
});

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const { values } = parseArgs({ args: rest, options: { corpus: { type: 'string' }, configuration: { type: 'string' }, case: { type: 'string' }, pass: { type: 'string' } } });
  if (!values.corpus) throw new Error('--corpus <dir> is required');
  if (command === 'check') {
    const { refusals } = checkCorpus({ corpus: values.corpus });
    for (const { caseId, configurationId, message } of refusals) console.error(`${configurationId} / ${caseId}: ${message}`);
    return refusals.length === 0 ? 0 : 1;
  }
  if (command === 'run') {
    for (const name of ['configuration', 'case', 'pass']) if (!values[name]) throw new Error(`--${name} is required`);
    const { resultFolder, exitStatus, flag } = await runCase({ corpus: values.corpus, configuration: values.configuration, case: values.case, pass: values.pass, spawn: runner, listHooks: directHookList });
    console.log(`${resultFolder}: runner exit ${exitStatus}${flag ? `; ${flag}` : ''}`);
    return exitStatus === 0 ? 0 : 1;
  }
  if (command === 'score') {
    if (!values.configuration) throw new Error('--configuration is required');
    const { sheet, metrics } = scoreCorpus({ corpus: values.corpus, configuration: values.configuration });
    if (metrics === null) {
      console.error(`${sheet.reduce((count, entry) => count + entry.findings.length, 0)} findings lack a verdict: adjudicate the blind sheet at ${join(values.corpus, 'blind-sheet.json')} into adjudications.json`);
      return 3;
    }
    console.log(scoreSummary({ corpus: values.corpus, configuration: values.configuration }));
    return 0;
  }
  throw new Error('usage: review-bench.mjs check|run|score --corpus <dir> [--configuration <id> --case <id> --pass <p>]');
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
