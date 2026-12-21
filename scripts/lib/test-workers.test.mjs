// test-workers.test.mjs — how many test files a local suite runs at once: scripts/lib/test-workers.mjs.
// Run: node --test scripts/lib/test-workers.test.mjs
//
// The oracle is the formula worked by hand: slots are the override, or max(2, min(6, floor(processors / 4))); a
// standalone run takes the slots and an installed run takes max(2, floor(slots / 2)).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testWorkers } from './test-workers.mjs';

const OVERRIDE = 'FABRAIK_TEST_CONCURRENCY';

// new behaviour
test('test workers: a standalone script-suite run takes max(2, min(6, floor(processors / 4)))', () => {
  for (const [processors, workers] of [[1, 2], [4, 2], [8, 2], [12, 3], [24, 6], [64, 6]]) {
    assert.equal(testWorkers('standalone', {}, processors), workers, `${processors} processors`);
  }
});

// new behaviour
test('test workers: an installed-suite run takes max(2, floor(slots / 2))', () => {
  for (const [processors, workers] of [[4, 2], [12, 2], [24, 3]]) {
    assert.equal(testWorkers('installed', {}, processors), workers, `${processors} processors`);
  }
  for (const [value, workers] of [['10', 5], ['32', 16], ['2', 2]]) {
    assert.equal(testWorkers('installed', { [OVERRIDE]: value }, 24), workers, `override ${value}`);
  }
});

// new behaviour
test('test workers: FABRAIK_TEST_CONCURRENCY replaces the computed slots', () => {
  for (const value of ['2', '7', '32']) {
    for (const processors of [4, 24]) {
      assert.equal(testWorkers('standalone', { [OVERRIDE]: value }, processors), Number(value), `override ${value} on ${processors} processors`);
    }
  }
});

// new behaviour
test('test workers: an invalid FABRAIK_TEST_CONCURRENCY is refused with the range it takes', () => {
  for (const value of ['', '1', '33', '0', '-3', '4.0', '04', '1e1', 'six', ' 4']) {
    assert.throws(
      () => testWorkers('standalone', { [OVERRIDE]: value }, 24),
      { message: `${OVERRIDE} must be a whole number from 2 to 32, not "${value}"` },
      JSON.stringify(value),
    );
  }
});
