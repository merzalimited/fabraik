// test-workers.mjs — how many test files a local suite runs at once, for the candidate runner (scripts/gates/candidate.mjs).
// A standalone script-suite run takes the slots: FABRAIK_TEST_CONCURRENCY, else max(2, min(6, floor(processors / 4))).
// An installed-suite run nests a child suite of its own, so it takes max(2, floor(slots / 2)).

const OVERRIDE = 'FABRAIK_TEST_CONCURRENCY';

/** @param {'standalone' | 'installed'} kind @param {Record<string, unknown>} env @param {number} processors */
export function testWorkers(kind, env, processors) {
  const given = env[OVERRIDE];
  let slots = Math.max(2, Math.min(6, Math.floor(processors / 4)));
  if (given !== undefined) {
    if (!/^[1-9][0-9]*$/.test(String(given)) || Number(given) < 2 || Number(given) > 32) {
      throw new Error(`${OVERRIDE} must be a whole number from 2 to 32, not "${given}"`);
    }
    slots = Number(given);
  }
  return kind === 'installed' ? Math.max(2, Math.floor(slots / 2)) : slots;
}
