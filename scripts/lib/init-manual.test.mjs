// init-manual.test.mjs — the shared workflow section goes into a customer's AGENTS.md without disturbing it.
// Every expected manual is written out by hand; regionText of factory-sync.mjs, the reader the installed manifest
// check uses, is the oracle for what the result's shared section holds.
// Run: node --test scripts/lib/init-manual.test.mjs   (or `npm run test:scripts`)
// Price tag: four in-process tests, no disk, no subprocess.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { regionText } from './factory-sync.mjs';
import { insertSharedRegion } from './init-manual.mjs';

const START = '<!-- factory-shared:start -->';
const END = '<!-- factory-shared:end -->';
const REGION = 'The shared rules.\n\nA second paragraph of them.\n';
const TAIL = '## Product\n\nWhat the project is.\n';
const TITLE = 'Widgets';
const ADDED = `${START}\nThe shared rules.\n\nA second paragraph of them.\n${END}\n\n## Product\n\nWhat the project is.\n`;

const insert = (existing, region = REGION) => insertSharedRegion(existing, region, TAIL, TITLE);

test('insertSharedRegion appends the shared section and the tail to an existing manual and leaves every byte above the start marker as it was', () => {
  const existing = '# Our own rules\n\nNever deploy on a Friday.\n\n## Product\n\nAlready described here.\n';
  const result = insert(existing);
  assert.deepEqual(result, { text: `${existing}\n${ADDED}`, changed: true });
  assert.equal(result.text.slice(0, result.text.indexOf(START)), `${existing}\n`);
  assert.equal(regionText(result.text, 'AGENTS.md'), REGION);

  // A manual with no final newline is given one, and nothing else above the marker moves.
  const unterminated = '# Our own rules\r\n\r\nNever deploy on a Friday.';
  assert.deepEqual(insert(unterminated), { text: `${unterminated}\n\n${ADDED}`, changed: true });
});

test('insertSharedRegion writes a new manual where none exists', () => {
  const result = insert(undefined);
  assert.deepEqual(result, { text: `# Widgets\n\n${ADDED}`, changed: true });
  assert.equal(regionText(result.text, 'AGENTS.md'), REGION);
});

test('insertSharedRegion returns a manual that already holds the same shared section unchanged, and refuses one that holds a different one', () => {
  const installed = `# Widgets\n\nOur own opening line.\n\n${START}\n${REGION}${END}\n\n## Product\n\nWritten by us since.\n`;
  assert.deepEqual(insert(installed), { text: installed, changed: false });

  assert.throws(
    () => insert(installed, 'The shared rules, as a later version words them.\n'),
    (err) => /different|differs/.test(/** @type {Error} */ (err).message) && /Updating an install is not what this command does/.test(/** @type {Error} */ (err).message),
  );
});

test('insertSharedRegion refuses a manual whose own text holds a marker string', () => {
  const refusesAt = (existing, line) => assert.throws(
    () => insert(existing),
    (err) => /** @type {Error} */ (err).message.includes(`AGENTS.md line ${line} `) && /run again/.test(/** @type {Error} */ (err).message),
    `expected a refusal naming line ${line}`,
  );

  // In a sentence, with no marker line anywhere, and beside a well-formed pair.
  refusesAt(`# Rules\n\nThe line \`${START}\` opens the shared part.\n`, 3);
  refusesAt(`# Rules\n${START}\n${REGION}${END}\n\nNever edit above \`${END}\`.\n`, 8);
  // Twice.
  refusesAt(`# Rules\n${START}\n${REGION}${END}\n${START}\n`, 7);
  // Out of order, and one without its partner.
  refusesAt(`# Rules\n${END}\n${REGION}${START}\n`, 2);
  refusesAt(`# Rules\n\n${START}\n${REGION}`, 3);
});
