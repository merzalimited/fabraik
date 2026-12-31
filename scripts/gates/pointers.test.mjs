// pointers.test.mjs — the root of this repository tracks the ten retained installed files and no other manifest path,
// and each of the ten equals its source under src/ (AGENTS.md by its shared region). The guide to trusting a worker keeps
// its reviewed words about the access a job there leaves behind.
// Run: node --test scripts/gates/pointers.test.mjs
//
// The oracle is the list of ten and the paragraph written by hand below, the manifest's paths, the git index and the file bytes. This
// file imports only node: modules and the dependency-free factory-sync library, because the test workflow runs it before `npm ci`.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { regionText } from '../../src/scripts/lib/factory-sync.mjs';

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
const read = (path) => readFileSync(`${ROOT}/${path}`);

// Index mode of every tracked path, from `git ls-files --stage -z` records `<mode> <oid> <stage>\t<path>`.
function indexModes() {
  const records = execFileSync('git', ['ls-files', '--stage', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\0')
    .filter(Boolean);
  return new Map(records.map((record) => {
    const tab = record.indexOf('\t');
    return [record.slice(tab + 1), record.slice(0, record.indexOf(' '))];
  }));
}

test('ANTI-REGRESSION: the root tracks exactly the ten retained files among the manifest\'s paths', () => {
  const manifest = JSON.parse(read('.agents/factory-manifest.json').toString('utf8'));
  const listed = new Set(manifest.entries.map((entry) => entry.path));
  const tracked = [...indexModes().keys()].filter((path) => listed.has(path));
  const missing = RETAINED.filter((path) => !tracked.includes(path));
  const extra = tracked.filter((path) => !RETAINED.includes(path));
  assert.deepEqual({ missing, extra }, { missing: [], extra: [] });
});

test('ANTI-REGRESSION: each retained root file equals its source', () => {
  const modes = indexModes();
  for (const path of RETAINED) {
    assert.equal(modes.get(path), modes.get(`src/${path}`), `${path} index mode ${modes.get(path)} differs from src/${path} index mode ${modes.get(`src/${path}`)}`);
    if (path === 'AGENTS.md') {
      assert.equal(regionText(read(path).toString('utf8'), path), regionText(read(`src/${path}`).toString('utf8'), `src/${path}`), `${path} shared region differs from src/${path}`);
    } else {
      assert.ok(read(path).equals(read(`src/${path}`)), `${path} differs from src/${path}`);
    }
  }
});

test('ANTI-REGRESSION: the guide to trusting a worker states what its RunGrant gives and when it ends', () => {
  const guide = read('docs/INSTALL-RUNTIME-TRUST.md').toString('utf8');
  const [, section = ''] = guide.split('\n## Trust a worker\n');
  const paragraphs = section.split('\n## ')[0].split('\n\n').map((paragraph) => paragraph.trim().replaceAll('\n', ' '));
  assert.equal(paragraphs.find((paragraph) => paragraph.startsWith('The first job started on a worker')),
    "The first job started on a worker also gives that machine access to your Coordinator's terminal, which Herdr calls a `RunGrant`. "
    + 'Any program on the worker that can reach Herdr can send text to that terminal, read it, wait on it and post notes to it. '
    + 'The access belongs to the machine, not the job: it stays after the job ends, and an unknown launch may have given it too. '
    + "It ends when that Coordinator's terminal is gone from Herdr. Place projects only on a machine you trust that far.");
  assert.equal(paragraphs.find((paragraph) => paragraph.startsWith('With automatic reconciliation on')),
    'With automatic reconciliation on, placing a project on a worker is enough for that first job to start, without a further question to you.');
});
