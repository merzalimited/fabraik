#!/usr/bin/env node
// ci-runners.mjs — the runner-lifecycle checks of docs/LOCAL-CI.md (Runner lifecycle).
//
//   node scripts/ci-runners.mjs recover
//   node scripts/ci-runners.mjs start
//   node scripts/ci-runners.mjs stop <windows|mac> [...]
//   node scripts/ci-runners.mjs --help
//
// The logic and its exit codes live in lib/ci-runners.mjs. Fabraik-only: not a shared file.

import { main } from './lib/ci-runners.mjs';

process.exitCode = main();
