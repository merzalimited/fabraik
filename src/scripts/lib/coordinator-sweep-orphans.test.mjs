// coordinator-sweep-orphans.test.mjs: the coordinator sweep's holds and retirements around finished and live orphan descendants of a job.

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OFF_LINUX, settingsText, space, ENROLLED_OWNER, WAKE_PARENT, wakeBytes, wakeIdentity, wakeSweepFixture, wakeAbsent,
  wakeClose, wakePane, wakeGitEffect, wakeOutcome, wakeChangeNative, wakeProofBytes, wakeHeld } from './coordinator-fixtures.mjs';

// Taken before the native world changes: `held` asserts the sweep held the card for `reason` and left its checkout,
// branch, witness, targets and the native world `start` exactly as they were.
function wakeHoldCheck(f, card) {
  const address = f.addressOf(card);
  const proof = f.coordinates.bytes(card);
  const witness = f.original.get(card);
  const admin = f.git(f.checkout(card), 'rev-parse', '--absolute-git-dir');
  const branchLog = f.inRoot('rev-parse', '--path-format=absolute', '--git-path', `logs/refs/heads/job/${card}`);
  const protectedPaths = [f.checkout(card), admin, branchLog, proof.witness];
  const identities = protectedPaths.map(wakeIdentity);
  const held = (observed, start, reason) => {
    wakeHeld(observed, address);
    assert.match(observed.said, reason);
    assert.deepEqual(observed.writes, []);
    assert.deepEqual(observed.trace.filter(wakeGitEffect), []);
    assert.deepEqual(f.targets(card), f.before.get(card));
    assert.deepEqual(protectedPaths.map(wakeIdentity), identities);
    assert.equal(wakeBytes(proof.witness), witness);
    assert.deepEqual(observed.after, start);
  };
  return { proof, witness, held };
}

// new behaviour
test('ANTI-REGRESSION: coordinator sweep skips finished orphan ancestry without admitting live descendants', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 5;
  const review = 't67';
  const grandchild = 't68';
  const cases = [
    { state: 'live', reason: /the native parent chain of t67 is unreadable/ },
    { state: 'finished', descendant: true, reason: /native descendant t68 is live or unreadable/ },
    { state: 'finished' },
  ];
  for (const { state, descendant, reason } of cases) {
    const f = wakeSweepFixture(t);
    const address = f.addressOf(card);
    const pane = f.paneOf(card);
    const { proof, witness, held } = wakeHoldCheck(f, card);
    wakeChangeNative(f, (world) => {
      world.records[review] = { address: review, name: 'Review', cwd: f.root,
        parent: descendant ? address : 't66', state, created_ms: 1795089990000 };
      if (descendant) {
        world.records[grandchild] = { address: grandchild, name: 'Follow-up', cwd: f.root,
          parent: review, state: 'live', created_ms: 1795089990001 };
      }
    });
    const start = f.readNative();
    const observed = wakeOutcome(f.effect());
    if (reason) {
      held(observed, start, reason);
      continue;
    }
    const { result, said, writes, trace, after } = observed;
    const gitEffects = trace.filter(wakeGitEffect);
    assert.equal(result.status, 0, said);
    assert.deepEqual(writes, [['hc', 'kill', address], wakeClose(pane), ['hc', 'rm', address]]);
    assert.deepEqual(gitEffects.map(({ command }) => [command[0], command[1], command.at(-1)]),
      [['worktree', 'remove', f.checkout(card)], ['branch', '-d', 'job/5'], ['branch', '-D', 'job/5']]);
    assert.equal(gitEffects[0].before.witness, witness);
    assert.deepEqual(f.targets(card), wakeAbsent);
    assert.deepEqual(after.records[review], start.records[review]);
    assert.equal(after.records[address], undefined);
    assert.equal(wakePane(after.listings, address, pane), false);
    assert.deepEqual(wakeProofBytes(proof), { checkpoint: null, witness: null });
  }
});

// existing behaviour: retirement holds on H5's cycle, H6's verified descendant and each other case's orphan, whose
// chain could belong to the job or is unreadable.
test('ANTI-REGRESSION: coordinator sweep holds on a live orphan that could still belong to the job', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 5;
  const unreadable = /the native parent chain of t67 is unreadable/;
  const orphan = (fields) => ({ address: 't67', name: 'Review', cwd: '/srv/elsewhere', parent: 't66', state: 'live',
    created_ms: 1795089990000, ...fields });
  const child = { address: 't68', name: 'Follow-up', cwd: '/srv/elsewhere', parent: 't67', state: 'live',
    created_ms: 1795089990001 };
  const cases = [
    { name: 'H1', records: (f) => [orphan({ cwd: f.root })], elsewhere: [['t67', 'p-else']], reason: unreadable },
    { name: 'H2', records: () => [orphan({ state: 'finished' }), child], notes: [['t67', 'p-notes']],
      elsewhere: [['t68', 'p-else']], reason: /the native parent chain of t68 is unreadable/ },
    { name: 'H3', records: () => [orphan()], elsewhere: [['t67', 'p-else']], notes: [['t66', 'p-notes']], reason: unreadable },
    { name: 'H4', records: () => [orphan()], // new behaviour: the condition
      reason: /^sweep record t5: held: the native parent chain of t67 is unreadable; clears when terminal t67 has finished$/m },
    { name: 'H5', records: () => [orphan({ parent: 't68' }), child], elsewhere: [['t67', 'p-else'], ['t68', 'p-else2']],
      reason: unreadable },
    { name: 'H6', records: (f) => [orphan({ state: 'finished', parent: f.addressOf(card) }), child],
      elsewhere: [['t68', 'p-else']], // new behaviour: the condition
      reason: /^sweep record t5: held: native descendant t68 is live or unreadable; clears when terminal t68 has finished$/m },
    { name: 'H7', records: () => [orphan({ parent: 't5 unknown' })], elsewhere: [['t67', 'p-else']], reason: unreadable },
    { name: 'H8', records: (f) => [orphan({ parent: [f.addressOf(card)] })], elsewhere: [['t67', 'p-else']],
      reason: unreadable },
    { name: 'H9', records: (f) => [orphan({ cwd: `${f.root}/docs-site` })], elsewhere: [['t67', 'p-else']],
      reason: unreadable },
    { name: 'H10', records: () => [orphan({ parent: 't70 x' }), orphan({ address: 't70 x', parent: 't66', state: 'finished' })],
      elsewhere: [['t67', 'p-else']], reason: unreadable },
    { name: 'H11', records: () => [orphan({ parent: 'w1:t70' }),
      orphan({ address: 'w1:t70', parent: 't66', state: 'finished' })], elsewhere: [['t67', 'p-else']], reason: unreadable },
  ];
  const placed = (entries) => entries.map(([terminal, pane]) => ({ terminal, pane }));
  const failed = [];
  for (const { name, records, elsewhere = [], notes = [], reason } of cases) {
    const f = wakeSweepFixture(t);
    const { held } = wakeHoldCheck(f, card);
    wakeChangeNative(f, (world) => {
      for (const record of records(f)) world.records[record.address] = record;
      if (elsewhere.length) {
        world.listings.spaces.push({ ...space('s-else', 'elsewhere', [], null, '/srv/elsewhere'),
          tabs: [{ id: 'tab-else', name: 'shell', terminals: placed(elsewhere) }] });
      }
      if (notes.length) {
        world.listings.spaces.find(({ folder }) => folder === f.root).tabs
          .push({ id: 'tab-notes', name: 'notes', terminals: placed(notes) });
      }
    });
    const start = f.readNative();
    try {
      held(wakeOutcome(f.effect()), start, reason);
    } catch (error) {
      failed.push(`${name}: ${/** @type {Error} */ (error).message}`);
    }
  }
  assert.deepEqual(failed, []);
});

// new behaviour
test('ANTI-REGRESSION: coordinator sweep retires past a live orphan held only in another local space', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 5;
  const orphan = 't67';
  const cases = [
    { name: 'C1', options: { finished: true, lastTab: false }, kill: false },
    { name: 'C2', options: {}, kill: true },
  ];
  const failed = [];
  for (const { name, options, kill } of cases) {
    const f = wakeSweepFixture(t, options);
    const address = f.addressOf(card);
    const pane = f.paneOf(card);
    const proof = f.coordinates.bytes(card);
    wakeChangeNative(f, (world) => {
      world.records[orphan] = { address: orphan, name: 'Review', cwd: '/srv/elsewhere', parent: 't66', state: 'live',
        created_ms: 1795089990000 };
      world.listings.spaces.push({ ...space('s-else', 'elsewhere', [], null, '/srv/elsewhere'),
        tabs: [{ id: 'tab-else', name: 'shell', terminals: [{ terminal: orphan, pane: 'p-else' }] }] });
    });
    const start = f.readNative();
    try {
      const { result, said, writes, trace, after } = wakeOutcome(f.effect());
      assert.equal(result.status, 0, said);
      assert.deepEqual(writes, [...kill ? [['hc', 'kill', address]] : [], wakeClose(pane), ['hc', 'rm', address]]);
      assert.deepEqual(trace.filter(wakeGitEffect).map(({ command }) => [command[0], command[1], command.at(-1)]),
        [['worktree', 'remove', f.checkout(card)], ['branch', '-d', 'job/5'], ['branch', '-D', 'job/5']]);
      assert.deepEqual(f.targets(card), wakeAbsent);
      assert.deepEqual(after.records[orphan], start.records[orphan]);
      assert.equal(wakePane(after.listings, orphan, 'p-else'), true);
      assert.deepEqual(wakeProofBytes(proof), { checkpoint: null, witness: null });
    } catch (error) {
      failed.push(`${name}: ${/** @type {Error} */ (error).message}`);
    }
  }
  assert.deepEqual(failed, []);
});

// existing behaviour: a missing ancestor of the coordinator that launched the job leaves the job's own lineage unreadable.
test('ANTI-REGRESSION: coordinator home: sweep holds when the job parent has a missing parent', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const card = 6;
  const f = wakeSweepFixture(t, { local: [card], enrolled: 'selected', addressPrefix: 't1' });
  const projects = [{ name: 'selected', path: f.root, repository: `${ENROLLED_OWNER}/selected`,
    board: { tracker: 'github', owner: ENROLLED_OWNER, project: 7 }, coordinated: true }];
  mkdirSync(join(f.launchRoot, '.agents'));
  writeFileSync(join(f.launchRoot, '.agents', 'home-projects.json'), JSON.stringify({ projects }));
  writeFileSync(join(f.launchRoot, '.agents', 'factory-settings.json'), settingsText());
  f.git(f.launchRoot, 'add', '--', '.agents');
  f.git(f.launchRoot, 'commit', '-qm', 'enroll the fixture repository');
  const { held } = wakeHoldCheck(f, card);
  wakeChangeNative(f, (world) => {
    world.records[WAKE_PARENT].parent = 't66';
  });
  const start = f.readNative();
  held(wakeOutcome(f.effect(['sweep', '--project', 'selected'])), start, /the native parent chain of t99 is unreadable/);
});
