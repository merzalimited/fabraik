// linked-entry.test.mjs — shared and Fabraik commands run through a linked repository behave as direct runs.
// Recurring cost: 48 short node processes and fixture setup; no network.
// Run: node --test scripts/lib/linked-entry.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, realpathSync, copyFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = realpathSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..'));

const COMMANDS = [
  'scripts/board.mjs',
  'scripts/board-add.mjs',
  'scripts/board-move.mjs',
  'scripts/azure-card.mjs',
  'scripts/jira-card.mjs',
  'scripts/linear-card.mjs',
  'scripts/closeout-cleanup.mjs',
  'scripts/local-retro.mjs',
  'scripts/merge-watch.mjs',
  'scripts/owner-queue.mjs',
  'scripts/pre-approved-run.mjs',
  'scripts/verify-issue-publish.mjs',
  'scripts/lib/check-agents.mjs',
  'scripts/lib/linear-api.mjs',
  'scripts/run-log.mjs',
  'scripts/lib/azure-api.mjs',
  'scripts/lib/jira-api.mjs',
  '.agents/herdr/fabraik-queue/queue.mjs',
  'docs-site/open.mjs',
  'docs-site/build-releases.mjs',
];

function run(base, path, cwd) {
  // The published list is removed so build-releases refuses on its missing list whatever the caller's environment. A
  // copied environment keeps each name's own case, and Windows matches names in any case, so every ASCII spelling goes;
  // a non-Unicode /i never folds a non-ASCII letter such as ſ onto an ASCII one, so a distinct name is kept.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^FABRAIK_DOCS_PUBLISHED$/i.test(name)));
  const r = spawnSync(process.execPath, [join(base, path), '--no-such-option'], {
    cwd,
    input: '',
    encoding: 'utf8',
    env,
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

test('linked entry: every shared command run through a linked repository behaves as a direct run', async (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'linked-entry-'));
  try {
    // A junction needs no privilege on Windows; elsewhere the type is ignored and a plain symlink is made.
    const link = join(temp, 'link');
    symlinkSync(root, link, 'junction');
    const cwd = join(temp, 'cwd');
    mkdirSync(cwd);
    const unlink = (text) => text.split(link).join(root);

    for (const path of COMMANDS) {
      await t.test(path, () => {
        // The direct run is the oracle: known-good behaviour the linked run must match.
        const direct = run(root, path, cwd);
        const linked = run(link, path, cwd);
        const shown = `${path}\ndirect: ${JSON.stringify(direct)}\nlinked: ${JSON.stringify(linked)}`;
        assert.ok(
          typeof direct.status === 'number' && direct.status !== 0 && (direct.stdout + direct.stderr).length > 0,
          `direct run must be a non-silent refusal\n${shown}`,
        );
        assert.equal(linked.status, direct.status, `status differs\n${shown}`);
        assert.equal(unlink(linked.stdout), direct.stdout, `stdout differs\n${shown}`);
        assert.equal(unlink(linked.stderr), direct.stderr, `stderr differs\n${shown}`);
      });
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});


test('linked entry: Fabraik commands report direct-run refusals', async (t) => {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), 'linked-entry-fabraik-')));
  try {
    const fixture = join(temp, 'fixture');
    mkdirSync(join(fixture, 'scripts', 'lib'), { recursive: true });
    mkdirSync(join(fixture, '.agents'));
    // Importing the doc-lint fixture helper would also register its unrelated tests.
    for (const path of [
      'scripts/doc-lint.mjs', 'scripts/lib/doc-lint.mjs', 'scripts/lib/doc-lint-links.mjs',
      'scripts/lib/doc-lint-citations.mjs', 'scripts/lib/doc-lint-verdict.mjs', 'scripts/lib/runtimes.mjs',
    ]) copyFileSync(join(root, path), join(fixture, path));
    writeFileSync(join(fixture, '.agents', 'factory-settings.json'), '{invalid');
    const cwd = join(temp, 'cwd');
    mkdirSync(cwd);
    const link = join(temp, 'link');
    const fixtureLink = join(temp, 'fixture-link');
    symlinkSync(root, link, 'junction');
    symlinkSync(fixture, fixtureLink, 'junction');
    const cases = [
      { path: 'scripts/doc-lint.mjs', base: fixture, linked: fixtureLink, status: 1, diagnostic: 'is not valid JSON' },
      { path: 'scripts/lib/docs-route.mjs', base: root, linked: link, status: 1, diagnostic: 'no changed paths to admit' },
      { path: 'scripts/lib/factory-commit.mjs', base: root, linked: link, status: 2, diagnostic: 'usage: factory-commit.mjs' },
      { path: 'scripts/lib/init-docs-route.mjs', base: root, linked: link, status: 1, diagnostic: 'cannot read .agents/factory-manifest.json' },
    ];
    for (const { path, base, linked, status, diagnostic } of cases) {
      await t.test(path, () => {
        const direct = run(base, path, cwd);
        const throughLink = run(linked, path, cwd);
        const shown = `direct: ${JSON.stringify(direct)}\nlinked: ${JSON.stringify(throughLink)}`;
        assert.equal(direct.status, status, `canonical status\n${shown}`);
        assert.equal(direct.stdout, '', `canonical stdout\n${shown}`);
        assert.ok(direct.stderr.includes(diagnostic), `canonical diagnostic\n${shown}`);
        assert.equal(throughLink.status, status, `linked status\n${shown}`);
        assert.equal(throughLink.stdout, '', `linked stdout\n${shown}`);
        assert.ok(throughLink.stderr.includes(diagnostic), `linked diagnostic\n${shown}`);
      });
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
