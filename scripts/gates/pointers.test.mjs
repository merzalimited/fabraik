// pointers.test.mjs — the root of this repository tracks the ten retained installed files and no other manifest path,
// and each of the ten equals its source under src/ (AGENTS.md by its shared region).
// Run: node --test scripts/gates/pointers.test.mjs
//
// The oracle is the list of ten written by hand below, the manifest's paths, the git index and the file bytes. This
// file imports only node: modules, because the test workflow runs it before `npm ci`.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const RETAINED = [
  'AGENTS.md',
  'CLAUDE.md',
  '.claude/settings.json',
  '.codex/hooks.json',
  '.agents/plugins/fabraik-guard/hooks.json',
  '.agents/plugins/fabraik-guard/plugin.json',
  '.githooks/pre-push',
  '.githooks/pre-commit',
  '.githooks/pre-merge-commit',
  '.githooks/.gitattributes',
];
const REGION_START = '<!-- factory-shared:start -->';
const REGION_END = '<!-- factory-shared:end -->';

const read = (path) => readFileSync(`${ROOT}/${path}`);

function region(path) {
  const text = read(path).toString('utf8');
  const start = text.indexOf(REGION_START);
  const end = text.indexOf(REGION_END);
  assert.ok(start !== -1, `${path} lacks ${REGION_START}`);
  assert.ok(end !== -1, `${path} lacks ${REGION_END}`);
  return text.slice(start, end + REGION_END.length);
}

test('ANTI-REGRESSION: the root tracks exactly the ten retained files among the manifest\'s paths', () => {
  const manifest = JSON.parse(read('.agents/factory-manifest.json').toString('utf8'));
  const listed = new Set(manifest.entries.map((entry) => entry.path));
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\0')
    .filter((path) => listed.has(path));
  const missing = RETAINED.filter((path) => !tracked.includes(path));
  const extra = tracked.filter((path) => !RETAINED.includes(path));
  assert.deepEqual({ missing, extra }, { missing: [], extra: [] });
});

test('ANTI-REGRESSION: each retained root file equals its source', () => {
  for (const path of RETAINED) {
    if (path === 'AGENTS.md') {
      assert.equal(region(path), region(`src/${path}`), `${path} shared region differs from src/${path}`);
    } else {
      assert.ok(read(path).equals(read(`src/${path}`)), `${path} differs from src/${path}`);
    }
  }
});
