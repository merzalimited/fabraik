// linked-entry.test.mjs — every shared command run through a linked path to the repository behaves as a direct run.
// Recurring cost: 40 short node processes (each command refused once directly, once linked); no network.
// Run: node --test scripts/lib/linked-entry.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, realpathSync } from 'node:fs';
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
