// tracker.test.mjs — direct tests of the tracker choice and of a card's identity.
// Run: node --test scripts/lib/tracker.test.mjs
//
// tracker.mjs imports no configuration, so these tests load it directly. Each expected value is
// written by hand from the GitHub output the board tools already print.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { cardRef, compareCardIds, kindTypesOf, parseCardKinds, trackerOf } from './tracker.mjs';

test('trackerOf reads a configuration without TRACKER as github and accepts github', () => {
  assert.equal(trackerOf({}), 'github');
  assert.equal(trackerOf({ TRACKER: 'github' }), 'github');
});

test('trackerOf refuses a value other than github', () => {
  assert.throws(
    () => trackerOf({ TRACKER: 'Markdown' }),
    { message: 'scripts/lib/board-config.mjs: TRACKER must be "github"; found "Markdown"' },
  );
  assert.throws(() => trackerOf({ TRACKER: 'Linear' }), { message: /; found "Linear"$/ });
  assert.throws(() => trackerOf({ TRACKER: null }), { message: /; found null$/ });
});

// new behaviour
test('trackerOf refuses each retired tracker, naming the archive tag archive/multi-tracker-2026-12', () => {
  for (const tracker of ['linear', 'jira', 'azure', 'markdown']) {
    assert.throws(
      () => trackerOf({ TRACKER: tracker }),
      { message: `scripts/lib/board-config.mjs: TRACKER "${tracker}" is retired; GitHub Projects is the only supported tracker, and the retired trackers are kept in Fabraik's Git tag archive/multi-tracker-2026-12` },
      tracker,
    );
  }
});

test('compareCardIds orders numbers numerically and null last', () => {
  const order = (ids) => [...ids].sort(compareCardIds);
  assert.deepEqual(order([10, 9, 100]), [9, 10, 100]);
  assert.deepEqual(order([12, 3]), [3, 12]);
  assert.deepEqual(order([null, 3, null, 1]), [1, 3, null, null]);
  assert.equal(compareCardIds(null, null), 0);
  assert.ok(compareCardIds(5, null) < 0);
  assert.ok(compareCardIds(null, 5) > 0);
});

test('cardRef prints any value, a sentinel string included, as #<value>', () => {
  assert.equal(cardRef(272), '#272');
  assert.equal(cardRef('(summary)'), '#(summary)');
  assert.equal(cardRef('?'), '#?');
});

const KIND_TYPES = { epic: 'Epic', feature: 'Feature', task: 'Task', bug: 'Bug', docs: 'Documentation' };
const KIND_LABELS = { epic: 'epic', feature: 'enhancement', task: 'task', bug: 'bug', docs: 'documentation' };

test('kindTypesOf reads a configuration without KIND_TYPES as labels on every owner', () => {
  for (const BOARD_OWNER_TYPE of ['user', 'organization']) {
    assert.equal(kindTypesOf({ BOARD_OWNER_TYPE, KIND_LABELS }), null, BOARD_OWNER_TYPE);
  }
  assert.equal(kindTypesOf({ KIND_LABELS }), null);
});

test('kindTypesOf returns the map of a configuration owned by an organisation', () => {
  assert.deepEqual(kindTypesOf({ BOARD_OWNER_TYPE: 'organization', KIND_LABELS, KIND_TYPES }), KIND_TYPES);
  assert.deepEqual(kindTypesOf({ TRACKER: 'github', BOARD_OWNER_TYPE: 'organization', KIND_TYPES }), KIND_TYPES);
});

test('kindTypesOf refuses a personal account and a malformed map', () => {
  assert.throws(
    () => kindTypesOf({ BOARD_OWNER_TYPE: 'user', KIND_TYPES }),
    { message: 'scripts/lib/board-config.mjs: KIND_TYPES chooses GitHub native issue types, which only an organisation\'s repositories have, but BOARD_OWNER_TYPE is "user"; remove KIND_TYPES' },
  );
  assert.throws(() => kindTypesOf({ BOARD_OWNER_TYPE: 'user', KIND_TYPES: null }), { message: /but BOARD_OWNER_TYPE is "user"/ });

  const missingKey = /** @type {Partial<typeof KIND_TYPES>} */ ({ ...KIND_TYPES });
  delete missingKey.docs;
  const malformed = [null, [], ['Epic', 'Feature', 'Task', 'Bug', 'Documentation'], 'Epic', missingKey, { ...KIND_TYPES, story: 'Story' }, {},
    { ...KIND_TYPES, task: '' }, { ...KIND_TYPES, task: ' Task' }, { ...KIND_TYPES, task: 'Task ' }, { ...KIND_TYPES, task: 7 },
    { ...KIND_TYPES, task: 'Epic' }];
  for (const types of malformed) {
    assert.throws(
      () => kindTypesOf({ BOARD_OWNER_TYPE: 'organization', KIND_TYPES: types }),
      { message: 'scripts/lib/board-config.mjs: KIND_TYPES must map exactly the kinds epic, feature, task, bug, docs to unique non-empty type names' },
      JSON.stringify(types),
    );
  }
});

const CARD_KINDS_FILE = new URL('../../.agents/card-kinds.json', import.meta.url);

test('a repository that declares .agents/card-kinds.json exports those card kinds from its board-config', { skip: !existsSync(CARD_KINDS_FILE) }, async () => { // existing behaviour
  const { KIND_LABELS: labels, KIND_TYPES: types } = await import('./board-config.mjs');
  const declared = parseCardKinds(readFileSync(CARD_KINDS_FILE, 'utf8'), '.agents/card-kinds.json');
  assert.deepEqual(types ? { labels, types } : { labels }, declared);
});
