// sweep-scope-live.test.mjs — the documentation sweep's scope guard, judged on this product's own manual.
//
// The shared sweep-scope tests carry every adopter's contract, the content-only comparison included;
// this product-owned file pins the live manual's may-edit, content-only and never-edit lists.
// Retire these checks with the sweep. Where the repository's settings leave the sweep off, its scope
// module and manual are absent by design and every test is skipped with a printed reason.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfm } from 'micromark-extension-gfm';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { sweepOn } from './runtimes.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SWEEP_ON = sweepOn(ROOT);
const SWEEP = { skip: !SWEEP_ON && 'the documentation sweep is off in this repository' };
const MANUAL = SWEEP_ON ? readFileSync(join(ROOT, 'docs/DOC-SWEEP.md'), 'utf8') : '';
const { parseContentOnlyMarkdown, parseMayEdit } = SWEEP_ON ? await import('./sweep-scope.mjs') : {};

test('parseMayEdit reads exactly the may-edit column of the live manual', SWEEP, () => {
  assert.deepEqual(/** @type {NonNullable<typeof parseMayEdit>} */ (parseMayEdit)(MANUAL), ['GLOSSARY.md', 'README.md', 'docs/README.md']);
});

test('the live manual has no content-only table', SWEEP, () => {
  assert.deepEqual(/** @type {NonNullable<typeof parseContentOnlyMarkdown>} */ (parseContentOnlyMarkdown)(MANUAL, /** @type {NonNullable<typeof parseMayEdit>} */ (parseMayEdit)(MANUAL)), []);
});

function neverEditPaths(manualText) {
  const tree = fromMarkdown(manualText, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
  const headerCell = (cell, text) => cell.children.length === 1 && cell.children[0].type === 'text' && cell.children[0].value === text;
  const table = tree.children.find(
    (node) => node.type === 'table' && node.children[0].children.length === 2 && headerCell(node.children[0].children[0], 'May edit') && headerCell(node.children[0].children[1], 'Never edit'),
  );
  if (!table) throw new Error('docs/DOC-SWEEP.md has no May edit | Never edit table');
  return /** @type {import('mdast').Table} */ (table).children
    .slice(1)
    .flatMap((row) => row.children[1].children.filter((node) => node.type === 'inlineCode').map((node) => node.value));
}

test('the never-edit reader ignores a table whose header is not exactly May edit | Never edit', SWEEP, () => {
  const synthetic = [
    '| May edit**example** | Never edit |',
    '|---|---|',
    '| `a.md` | `decoy/` |',
    '',
    '| May edit | Never edit |',
    '|---|---|',
    '| `b.md` | `real/` |',
  ].join('\n');
  assert.deepEqual(neverEditPaths(synthetic), ['real/']);
});

test('the never-edit column of the live manual names exactly the protected paths', SWEEP, () => {
  assert.deepEqual(neverEditPaths(MANUAL), [
    'docs/DOC-SWEEP.md',
    'docs/SWEEP-TRIAGE.md',
    'docs/WEEKLY-RETRO.md',
    'docs/ISSUE-TRACKER.md',
    'docs/CODING-STANDARDS.md',
    'docs/TESTING-STRATEGY.md',
    'docs/DESIGN-SYSTEM.md',
    'workflow/',
    'docs/EXTRACTION-RECORD.md',
    'AGENTS.md',
    'CLAUDE.md',
    'src/',
    '.agents/',
    '.claude/',
    '.codex/',
    '.github/',
  ]);
});
