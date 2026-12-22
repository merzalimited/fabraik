import { test } from 'node:test';
import { assertInstalledSuite, assertRepeatedInit, installSample } from './init-fixture.mjs';

const name = 'both-greptile';

test(`installed factory: ${name}`, async (t) => {
  const sample = installSample(t, name);
  assertRepeatedInit(sample);
  assertInstalledSuite(t, sample, name);
});
