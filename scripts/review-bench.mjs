#!/usr/bin/env node
// Seals and runs the review-pair benchmark's cases: `check --corpus <dir>` or
// `run --corpus <dir> --configuration <id> --case <id> --pass <p>`.

import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';
import { checkCorpus, runCase } from './lib/review-bench.mjs';

const runner = (command, args, options) => new Promise((resolve, reject) => {
  const child = spawn(command, args, { ...options, stdio: ['ignore', 'ignore', 'inherit'] });
  child.on('error', reject);
  child.on('close', (status) => resolve({ status }));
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
    const { resultFolder, exitStatus, flag } = await runCase({ corpus: values.corpus, configuration: values.configuration, case: values.case, pass: values.pass, spawn: runner });
    console.log(`${resultFolder}: runner exit ${exitStatus}${flag ? `; ${flag}` : ''}`);
    return exitStatus === 0 ? 0 : 1;
  }
  throw new Error('usage: review-bench.mjs check|run --corpus <dir> [--configuration <id> --case <id> --pass <p>]');
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
