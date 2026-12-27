import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';

const markdown = (file) => fromMarkdown(readFileSync(file, 'utf8'), {
  extensions: [gfm()],
  mdastExtensions: [gfmFromMarkdown()],
});

// A table or destination can sit inside a list. Struck-through instructions are withdrawn.
function nodesOf(node, type) {
  if (node.type === 'delete') return [];
  if (node.type === type) return [node];
  return (node.children ?? []).flatMap((child) => nodesOf(child, type));
}

const text = (node) => node.type === 'delete' ? '' : node.value ?? node.children.map(text).join('');

// new behaviour
test('ANTI-REGRESSION: the Home drain admits only the verified live updater', () => {
  const guide = markdown('docs/INSTALL-UPDATE.md').children;
  const start = guide.findIndex((node) => node.type === 'heading' && node.depth === 2 && text(node) === 'Drain the delivery lane');
  assert.notEqual(start, -1, 'the update guide must have a delivery lane drain section');
  const end = guide.findIndex((node, index) => index > start && node.type === 'heading' && node.depth <= 2);
  const section = guide.slice(start + 1, end === -1 ? undefined : end);
  const tables = section.flatMap((node) => nodesOf(node, 'table'))
    .filter((table) => text(table.children[0].children[0]) === 'Updater');
  assert.equal(tables.length, 1, 'the drain section must contain the Home updater decision table');

  const [headers, ...rows] = tables[0].children.map((row) => row.children.map(text));
  assert.deepEqual(headers, ['Updater', 'Other jobs', 'Watchers', 'Reservations', 'Decision']);
  assert.deepEqual(rows.sort(), [
    ['verified', '0', '0', '0', 'proceed'],
    ['verified', 'Home live', '0', '0', 'pause'],
    ['verified', 'Home retained', '0', '0', 'pause'],
    ['verified', 'project live', '0', '0', 'pause'],
    ['verified', 'project retained', '0', '0', 'pause'],
    ['mismatch', '0', '0', '0', 'pause'],
    ['missing', '0', '0', '0', 'pause'],
    ['uncertain', '0', '0', '0', 'pause'],
    ['verified', '0', '1+', '0', 'pause'],
    ['verified', '0', '0', '1+', 'pause'],
  ].sort());

  const reference = markdown('src/.agents/skills/resume/references/release-update.md');
  const destination = '<distribution>/docs/INSTALL-UPDATE.md#drain-the-delivery-lane';
  assert.ok(nodesOf(reference, 'inlineCode').some((node) => node.value === destination),
    `the release update reference must point to ${destination}`);
});
