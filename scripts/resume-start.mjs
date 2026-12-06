#!/usr/bin/env node
// resume-start.mjs runs resume's intake and prepares repository and home job worktrees.
//
//   node scripts/resume-start.mjs <folder> > <folder>/resume-start.txt
//   node scripts/resume-start.mjs --repo-job <issue> <claude|codex> <fetched-commit>
//   node scripts/resume-start.mjs --home-job <project> <card> <claude|codex> --preflight-only
//   node scripts/resume-start.mjs --home-job <project> <card> <claude|codex>
//   node scripts/resume-start.mjs --help
//
// The logic and its exit codes live in lib/resume-start.mjs.

import { main } from './lib/resume-start.mjs';

process.exitCode = await main();
