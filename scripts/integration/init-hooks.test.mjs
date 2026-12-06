import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { childSuiteCounts, installSample, runSample, runSampleGit } from './init-fixture.mjs';

// The hook proof runs in the sweep-on profile, where a few tests depend on the installed profile and so are not
// proved by the Windows manual npm suite. On Windows these and the sweep-scope tests run on their own.
/** @type {[string, string[]][]} */
const PROFILE_TESTS = [
  ['scripts/lib/workflow-contract.test.mjs', [
    'ANTI-REGRESSION: the sweep scope workflow retains its reviewed job gate and execution configuration',
    'the fixed product documents exist',
    'skill copies are byte-identical to their sources and no skill is a symlink',
    'no shared file names a path only this repository has',
  ]],
  ['scripts/lib/doc-lint-links.test.mjs', ['repo-pass: the delivered documentation verdict has zero findings across all four blocking scans']],
];
test('installed Git hooks permit and refuse real commits and local pushes', (t) => {
  const sample = installSample(t, 'both-greptile', { docSweep: true });
  const git = runSampleGit.bind(null, sample);
  // One read-only npm-config process per platform preserves the native cache even for direct Node runs.
  const cache = runSample(sample, 'npm', ['config', 'get', 'cache'], { env: process.env });
  assert.equal(cache.status, 0, cache.diagnostic);
  const cachePath = cache.stdout.trim();
  assert.notEqual(cachePath, '', cache.diagnostic);
  const dependencies = runSample(sample, 'npm', ['install', '--no-audit', '--no-fund'], {
    env: { ...sample.env, npm_config_cache: cachePath },
  });
  assert.equal(dependencies.status, 0, dependencies.diagnostic);
  const head = git('rev-parse', 'HEAD');
  const remoteMain = git('--git-dir', sample.remote, 'rev-parse', 'refs/heads/main');
  const reviewer = join(sample.target, '.codex/agents/reviewer.toml');
  const original = readFileSync(reviewer, 'utf8');
  const closing = original.lastIndexOf('"""');
  assert.ok(closing > original.indexOf('"""'));
  writeFileSync(reviewer, original.slice(0, closing));
  git('add', '--all');
  const refusedCommit = runSample(sample, 'git', ['commit', '--quiet', '-m', 'Malformed installed reviewer']);
  assert.notEqual(refusedCommit.status, 0, refusedCommit.diagnostic);
  assert.match(refusedCommit.stdout + refusedCommit.stderr, /reviewer\.toml: developer_instructions triple-quote never closes/);
  assert.equal(git('rev-parse', 'HEAD'), head);
  writeFileSync(reviewer, original);
  git('add', '--all');
  git('commit', '--quiet', '-m', 'Install factory');
  const installedHead = git('rev-parse', 'HEAD');
  assert.notEqual(installedHead, head);
  const receiptHead = installedHead;
  const receiptLog = join(sample.target, '.claude/worklog/job_installed-proof.md');
  mkdirSync(join(sample.target, '.claude/worklog'), { recursive: true });
  // This is an unauthenticated fixture input, not evidence that the command actually ran.
  writeFileSync(receiptLog, [['npm', 'run', 'lint']].map((command) =>
    `- 2026-01-01T00:00:00.000Z | synthetic clean receipt fixture | \`${JSON.stringify(command)}\` | exit 0 | completed=2026-01-01T00:00:00.000Z | elapsedMs=0 | rerunReason=\`null\` | scope=root | head=${receiptHead} tree=clean diff=none\n`).join(''));
  assert.equal(git('status', '--porcelain'), '');
  const reused = runSample(sample, 'git', ['push', 'origin', 'HEAD:refs/heads/receipt-proof']);
  assert.equal(reused.status, 0, reused.diagnostic);
  assert.match(reused.stdout + reused.stderr, /reus.*lint/i);
  assert.doesNotMatch(reused.stdout + reused.stderr, /pre-push: npm run lint|pre-push: node --test/);
  assert.equal(git('--git-dir', sample.remote, 'rev-parse', 'refs/heads/receipt-proof'), receiptHead);
  git('reset', '--hard', '--quiet', installedHead);
  git('restore', '--', 'scripts/lib');
  assert.equal(git('status', '--porcelain'), '');
  const refusedPush = runSample(sample, 'git', ['push', 'origin', 'HEAD:refs/heads/main']);
  assert.notEqual(refusedPush.status, 0, refusedPush.diagnostic);
  assert.match(refusedPush.stdout + refusedPush.stderr, /pre-push: scripts\/gates\/pre-push-main is missing or not executable on the remote's main/);
  assert.equal(git('--git-dir', sample.remote, 'rev-parse', 'refs/heads/main'), remoteMain);
  // Native object transfer represents the installation merged through a pull request, without another push suite.
  git('--git-dir', sample.remote, 'fetch', '--no-tags', sample.target, installedHead);
  git('--git-dir', sample.remote, 'update-ref', 'refs/heads/main', installedHead);
  writeFileSync(join(sample.target, 'README.md'), '# Customer documentation\n');
  git('add', '--all');
  git('commit', '--quiet', '-m', 'Document the customer project');
  const docsHead = git('rev-parse', 'HEAD');
  if (process.platform === 'win32') {
    for (const [file, titles] of PROFILE_TESTS) {
      const focused = runSample(sample, process.execPath, [
        '--test', '--test-reporter=tap', ...titles.map((title) => `--test-name-pattern=^${title}$`), file,
      ]);
      assert.equal(focused.status, 0, focused.diagnostic);
      assert.equal(childSuiteCounts(focused.stdout, focused.diagnostic).pass, titles.length, focused.diagnostic);
    }
    const sweepScope = runSample(sample, process.execPath, ['--test', '--test-reporter=tap', 'scripts/lib/sweep-scope.test.mjs']);
    assert.equal(sweepScope.status, 0, sweepScope.diagnostic);
    childSuiteCounts(sweepScope.stdout, sweepScope.diagnostic);
  }
  const pushed = runSample(sample, 'git', ['push', 'origin', 'HEAD:refs/heads/main']);
  assert.equal(pushed.status, 0, pushed.diagnostic);
  const output = pushed.stdout + pushed.stderr;
  assert.match(output, /pre-push: npm run lint/);
  assert.doesNotMatch(output, /skipping lint gate/);
  assert.doesNotMatch(output, /pre-push: node --test/);
  assert.equal(git('--git-dir', sample.remote, 'rev-parse', 'refs/heads/main'), docsHead);
  git('restore', '--', 'scripts/lib');
  for (const [what, files] of /** @type {[string, Record<string, string>][]} */ ([
    ['code', { 'scripts/customer-code.mjs': 'export const answer = 42;\n' }],
    ['mixed code and docs', { 'scripts/customer-code.mjs': 'export const answer = 42;\n', 'README.md': '# Mixed change\n' }],
    ['helper rewrite', { 'scripts/lib/docs-route.mjs': 'process.exit(0);\n' }],
    ['gate rewrite', { 'scripts/gates/pre-push-main': '#!/bin/sh\nexit 0\n' }],
  ])) {
    for (const [path, text] of Object.entries(files)) writeFileSync(join(sample.target, path), text);
    git('add', '--all');
    git('commit', '--quiet', '-m', what);
    const refused = runSample(sample, 'git', ['push', 'origin', 'HEAD:refs/heads/main']);
    assert.notEqual(refused.status, 0, refused.diagnostic);
    assert.match(refused.stdout + refused.stderr, /docs-route: refused/);
    assert.doesNotMatch(refused.stdout + refused.stderr, /pre-push: node --test/);
    assert.equal(git('--git-dir', sample.remote, 'rev-parse', 'refs/heads/main'), docsHead, what);
    git('reset', '--hard', '--quiet', docsHead);
  }
});
