// test-file-timings.test.mjs — scripts/lib/test-file-timings.mjs prints how long each test file took.
//
// The reporter reads each file's outer completion event (nesting 0, no entryFile key), whose duration is the file's
// wall time; the inner events of its tests carry entryFile and only identify the file. A file seen only through inner
// events prints an unavailable line, never a blank. The wire test runs real `node --test` over nested paths.
// Mutation: sum the inner durations, or key the identified files on `file` instead of `entryFile`, and the first case
// goes red; drop the unavailable branch and the second goes red.
// Each case imports the reporter inside its body, so a missing module fails each title instead of the whole file.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const REPORTER = new URL('./test-file-timings.mjs', import.meta.url);

async function* eventsOf(events) {
  yield* events;
}

async function reportOf(events) {
  const { default: reporter } = await import(REPORTER.href);
  let output = '';
  for await (const chunk of reporter(eventsOf(events))) output += chunk;
  return output;
}

const complete = (data) => ({ type: 'test:complete', data: { nesting: 0, ...data } });

test('per-file duration: the outer completion event sets each file\'s duration, not the sum of its tests', async () => {
  const entryFile = join(process.cwd(), 'scripts/lib/a.test.mjs');
  const file = join(process.cwd(), 'scripts/lib/helper.mjs');
  const output = await reportOf([
    complete({ file: entryFile, name: 'scripts/lib/a.test.mjs', details: { duration_ms: 500.4 } }),
    complete({ entryFile, file, name: 'first', details: { duration_ms: 100 } }),
    { type: 'test:complete', data: { nesting: 1, entryFile, file, name: 'second', details: { duration_ms: 150 } } },
  ]);
  assert.equal(output, 'per-file duration: 500 ms scripts/lib/a.test.mjs\n');
});

test('per-file duration: files print slowest first, whatever order their completion events arrive in', async () => {
  const fast = join(process.cwd(), 'scripts/lib/fast.test.mjs');
  const slow = join(process.cwd(), 'scripts/lib/slow.test.mjs');
  const output = await reportOf([
    complete({ file: fast, name: 'scripts/lib/fast.test.mjs', details: { duration_ms: 200 } }),
    complete({ file: slow, name: 'scripts/lib/slow.test.mjs', details: { duration_ms: 900 } }),
  ]);
  assert.equal(output, 'per-file duration: 900 ms scripts/lib/slow.test.mjs\nper-file duration: 200 ms scripts/lib/fast.test.mjs\n');
});

test('ANTI-REGRESSION: a test file with no outer completion event prints per-file duration unavailable, never a blank', async () => {
  const entryFile = join(process.cwd(), 'scripts/lib/b.test.mjs');
  const file = join(process.cwd(), 'scripts/lib/helper.mjs');
  const output = await reportOf([
    complete({ entryFile, file, name: 'first', details: { duration_ms: 100 } }),
    complete({ entryFile, file, name: 'second', details: { duration_ms: 150 } }),
  ]);
  assert.equal(output, 'per-file duration unavailable: scripts/lib/b.test.mjs\n');
});

test('per-file duration: a real run prints one line for each selected nested path, passing, failing or failing to load', async () => {
  await import(REPORTER.href);
  const cwd = mkdtempSync(join(realpathSync(tmpdir()), 'test-file-timings-'));
  try {
    const folder = join(cwd, 'scripts/integration');
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'pass.test.mjs'), "import { test } from 'node:test';\ntest('passes', () => {});\n");
    writeFileSync(join(folder, 'fail.test.mjs'), "import { test } from 'node:test';\ntest('fails', () => { throw new Error('boom'); });\n");
    writeFileSync(join(folder, 'broken.test.mjs'), "throw new Error('load failure');\n");
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const result = spawnSync(
      process.execPath,
      ['--test', `--test-reporter=${REPORTER.href}`, '--test-reporter-destination=stdout', 'scripts/integration/*.test.mjs'],
      { cwd, encoding: 'utf8', env },
    );
    const paths = result.stdout.split('\n').filter((line) => line.startsWith('per-file duration: ')).map((line) => line.replace(/^per-file duration: \d+ ms /, ''));
    assert.equal(result.status, 1, result.stderr);
    assert.deepEqual(paths.sort(), ['scripts/integration/broken.test.mjs', 'scripts/integration/fail.test.mjs', 'scripts/integration/pass.test.mjs']);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test('the timing reporter leaves a clean run\'s exit status at 0', async () => {
  await import(REPORTER.href);
  const cwd = mkdtempSync(join(realpathSync(tmpdir()), 'test-file-timings-'));
  try {
    const folder = join(cwd, 'scripts/integration');
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'pass.test.mjs'), "import { test } from 'node:test';\ntest('passes', () => {});\n");
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const result = spawnSync(
      process.execPath,
      ['--test', `--test-reporter=${REPORTER.href}`, '--test-reporter-destination=stdout', 'scripts/integration/*.test.mjs'],
      { cwd, encoding: 'utf8', env },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^per-file duration: \d+ ms scripts\/integration\/pass\.test\.mjs$/m);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
