import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertHostileDrift, assertHostileLint, assertInstalledSuite, assertRepeatedInit, installSample, runSample, seedInstalledHazards, snapshot } from './init-fixture.mjs';

const CLI = fileURLToPath(new URL('../fabraik.mjs', import.meta.url));
const SENTINEL = 'CUSTOMER-ISOLATION-SENTINEL-45';
const name = 'existing-manual';

test(`installed factory: ${name}`, async (t) => {
  // The contaminated installation stays alive until the fresh sample observes isolation.
  const contaminated = installSample(t, 'empty');
  writeFileSync(join(contaminated.target, SENTINEL), SENTINEL);
  writeFileSync(join(contaminated.target, '.git', SENTINEL), SENTINEL);
  const sample = installSample(t, name);
  assertRepeatedInit(sample);
  assert.equal(readFileSync(join(contaminated.target, SENTINEL), 'utf8'), SENTINEL);
  assert.equal(readFileSync(join(contaminated.target, '.git', SENTINEL), 'utf8'), SENTINEL);
  assert.notEqual(sample.target, contaminated.target);
  assert.equal(existsSync(join(sample.target, SENTINEL)), false);
  assert.equal(existsSync(join(sample.target, '.git', SENTINEL)), false);
  seedInstalledHazards(sample);
  assertHostileLint(sample);
  await assertHostileDrift(sample);
  assertInstalledSuite(t, sample, name);
  const settingsPath = join(sample.target, '.agents/factory-settings.json');
  const settings = readFileSync(settingsPath);
  writeFileSync(settingsPath, '{invalid JSON\n');
  const corrupt = snapshot(sample.target);
  const refused = runSample(sample, process.execPath, [CLI, 'init', '--target', sample.target, '--answers', sample.answersPath, '--yes'], { env: sample.initEnv });
  assert.equal(refused.status, 1, refused.diagnostic);
  assert.match(refused.stdout + refused.stderr, /factory-settings\.json: is not valid JSON/);
  assert.deepEqual(snapshot(sample.target), corrupt);
  writeFileSync(settingsPath, settings);
});
