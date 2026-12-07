#!/usr/bin/env node
// job-evidence.mjs — read-only inspection of owed vs. reusable verification checks and PR Evidence/Review assembly.
//
//   node scripts/job-evidence.mjs [--checks-only | --render | --render-evidence] [--allow-dirty] [--tier document|code|sign-off]
//                                 (--check '<JSON>' ... | --no-checks) [--no-visual-change] [--worklog <file>]
//                                 [--publish-receipt <line> ...] [--tester-recovery '<JSON>'] [--release-check '<JSON>']
//                                 [--review-attempt <name> ...] [--codex-native-verified] [--extra-rounds <n>]
//                                 [--fixed <n> --dismissed <n> --deferred <n> [--raised <n>]]
//                                 [--greptile-rounds <n> --greptile-raised <n> --greptile-true <n>]
//                                 [--format text|json]
//
// The logic and its exit codes (0 all-present, 3 owed, 2 invalid/unreadable) live in lib/job-evidence.mjs.

import { main } from './lib/job-evidence.mjs';

process.exitCode = main();
