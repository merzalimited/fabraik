import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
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

/** A PNG chunk: its length, type, data and the CRC over type and data. */
function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

// A one-pixel 8-bit greyscale PNG, valid to its IEND chunk.
const PNG_HEADER = Buffer.alloc(13);
PNG_HEADER.writeUInt32BE(1, 0);
PNG_HEADER.writeUInt32BE(1, 4);
PNG_HEADER[8] = 8;
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  pngChunk('IHDR', PNG_HEADER),
  pngChunk('IDAT', deflateSync(Buffer.from([0, 0]))),
  pngChunk('IEND', Buffer.alloc(0)),
]);

test('installed Git hooks permit and refuse real commits and local pushes', async (t) => {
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

  // new behaviour
  await t.test('ANTI-REGRESSION installed lane gate: pdf, a scripted SVG, a PNG with a trailing byte, an executable page and a page a standard links are refused, and plain prose still reaches main', () => {
    const refuse = (what, path, base) => {
      git('add', '--all');
      git('commit', '--quiet', '-m', what);
      const refused = runSample(sample, 'git', ['push', 'origin', 'HEAD:refs/heads/main']);
      assert.notEqual(refused.status, 0, `${what}: ${refused.diagnostic}`);
      assert.ok((refused.stdout + refused.stderr).includes(`lane: refused ${path}: `), `${what}: ${refused.diagnostic}`);
      assert.equal(git('--git-dir', sample.remote, 'rev-parse', 'refs/heads/main'), base, what);
      git('reset', '--hard', '--quiet', base);
    };
    writeFileSync(join(sample.target, 'docs/manual.pdf'), '%PDF-1.4\n%%EOF\n');
    refuse('a pdf', 'docs/manual.pdf', docsHead);
    writeFileSync(join(sample.target, 'docs/chart.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>\n');
    refuse('a scripted SVG', 'docs/chart.svg', docsHead);
    writeFileSync(join(sample.target, 'docs/pixel.png'), Buffer.concat([PNG, Buffer.from([0])]));
    refuse('a PNG with a trailing byte', 'docs/pixel.png', docsHead);
    // The mode is set on disk and in the index, so the commit records it on every platform and the checkout stays clean.
    writeFileSync(join(sample.target, 'docs/run.md'), '# Run\n\nRun the checks.\n');
    chmodSync(join(sample.target, 'docs/run.md'), 0o755);
    git('add', 'docs/run.md');
    git('update-index', '--chmod=+x', 'docs/run.md');
    refuse('an executable page', 'docs/run.md', docsHead);

    // A standard gains a link to the notes through a pull request, represented as before by native object transfer.
    const standards = join(sample.target, 'docs/CODING-STANDARDS.md');
    writeFileSync(standards, `${readFileSync(standards, 'utf8')}\nSee the [team notes](team-notes.md).\n`);
    writeFileSync(join(sample.target, 'docs/team-notes.md'), '# Team notes\n');
    git('add', '--all');
    git('commit', '--quiet', '-m', 'Link the team notes from the standards');
    const linkedHead = git('rev-parse', 'HEAD');
    git('--git-dir', sample.remote, 'fetch', '--no-tags', sample.target, linkedHead);
    git('--git-dir', sample.remote, 'update-ref', 'refs/heads/main', linkedHead);
    writeFileSync(join(sample.target, 'docs/team-notes.md'), '# Team notes\n\nEdited.\n');
    refuse('a page a standard links', 'docs/team-notes.md', linkedHead);

    writeFileSync(join(sample.target, 'docs/guide.md'), '# Guide\n\nPlain prose.\n');
    git('add', '--all');
    git('commit', '--quiet', '-m', 'Plain prose');
    const proseHead = git('rev-parse', 'HEAD');
    const admitted = runSample(sample, 'git', ['push', 'origin', 'HEAD:refs/heads/main']);
    assert.equal(admitted.status, 0, admitted.diagnostic);
    assert.equal(git('--git-dir', sample.remote, 'rev-parse', 'refs/heads/main'), proseHead);
  });
  // The rewrite rows below start again from the documented project on both sides.
  git('reset', '--hard', '--quiet', docsHead);
  git('--git-dir', sample.remote, 'update-ref', 'refs/heads/main', docsHead);

  for (const [what, files] of /** @type {[string, Record<string, string>][]} */ ([
    ['code', { 'scripts/customer-code.mjs': 'export const answer = 42;\n' }],
    ['mixed code and docs', { 'scripts/customer-code.mjs': 'export const answer = 42;\n', 'README.md': '# Mixed change\n' }],
    ['policy rewrite', { '.agents/lane-policy.json': '{"schema":1}\n' }],
    ['gate rewrite', { 'scripts/gates/pre-push-main': '#!/bin/sh\nexit 0\n' }],
  ])) {
    for (const [path, text] of Object.entries(files)) writeFileSync(join(sample.target, path), text);
    git('add', '--all');
    git('commit', '--quiet', '-m', what);
    const refused = runSample(sample, 'git', ['push', 'origin', 'HEAD:refs/heads/main']);
    assert.notEqual(refused.status, 0, refused.diagnostic);
    assert.match(refused.stdout + refused.stderr, /lane: refused/);
    assert.doesNotMatch(refused.stdout + refused.stderr, /pre-push: node --test/);
    assert.equal(git('--git-dir', sample.remote, 'rev-parse', 'refs/heads/main'), docsHead, what);
    git('reset', '--hard', '--quiet', docsHead);
  }
});
