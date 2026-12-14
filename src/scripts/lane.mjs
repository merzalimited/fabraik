#!/usr/bin/env node
// lane.mjs — the lane command: `gate <remote> <local>` judges a push to main, and `verdict --json ...` prints the lane
// of a change. scripts/lib/lane/command.mjs owns both; this file only launches it.

import { main } from './lib/lane/command.mjs';

process.exitCode = main(process.argv.slice(2), process.env);
