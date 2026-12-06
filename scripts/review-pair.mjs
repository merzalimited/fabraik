#!/usr/bin/env node
// Runs and validates one job's paired cross-review.

import { main } from './lib/review-pair.mjs';

process.exitCode = await main();
