#!/usr/bin/env node
// static-checks.mjs — runs pinned ShellCheck and actionlint (and, on Windows, PSScriptAnalyzer) over the tracked
// shell scripts, workflow files and PowerShell scripts. Exits 1 on any finding or tool failure, 75 when the checks
// could not run (an unsupported platform or a failed pinned-tool download), 0 when clean.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runStaticChecks } from './lib/static-checks.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

try {
  process.exitCode = await runStaticChecks({ cwd: ROOT });
} catch (err) {
  console.error(/** @type {Error} */ (err).message);
  process.exitCode = 1;
}
