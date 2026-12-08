// test-file-timings.mjs — a Node test reporter that prints how long each test file took.
//
// A file's outer completion event (nesting 0, no entryFile key) carries its wall time, module load included, so that is
// the duration printed; the inner events of its tests carry entryFile and only identify the file. A file seen only
// through inner events prints an unavailable line, never a blank. The reporter never changes the exit status.
// Use: node --test --test-reporter=./scripts/lib/test-file-timings.mjs

import { relative, sep } from 'node:path';

const display = (file) => relative(process.cwd(), file).split(sep).join('/');

export default async function* testFileTimings(source) {
  const durations = new Map();
  const identified = new Set();
  for await (const { type, data } of source) {
    if (type !== 'test:complete') continue;
    if (data.entryFile) identified.add(data.entryFile);
    else if (data.nesting === 0) durations.set(data.file, data.details.duration_ms);
  }
  const timed = [...durations].sort((a, b) => b[1] - a[1]);
  for (const [file, ms] of timed) yield `per-file duration: ${Math.round(ms)} ms ${display(file)}\n`;
  for (const file of identified) {
    if (!durations.has(file)) yield `per-file duration unavailable: ${display(file)}\n`;
  }
}
