import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { longRealpath } from '../../src/scripts/lib/factory-sync.mjs';
import { runSampleGit, sampleSandbox } from './init-fixture.mjs';

test("sample sandbox: a local push succeeds where the remote's object paths pass Windows' 260-character limit", (t) => {
  // Git works under the long form of a short-named temporary folder, so the root is sized there: near 185 characters only the remote's loose-object paths pass 260, so the push meets the limit on the receiving side alone.
  const longTemp = longRealpath(tmpdir());
  const name = 'long-path'.padEnd(Math.max(9, 185 - longTemp.length - '/fabraik-installed--XXXXXX'.length), 'x');
  const sample = sampleSandbox(t, name, { hostile: false, replies: undefined });
  assert.ok(join(longRealpath(sample.remote), 'objects', 'tmp_objdir-incoming-XXXXXX', 'ab', 'x'.repeat(38)).length > 260, 'the remote path is too short to pass the limit');
  assert.ok(join(longRealpath(sample.target), '.git', 'objects', 'ab', 'x'.repeat(38)).length < 260, "the sample's own object paths reach the limit");
  writeFileSync(join(sample.target, 'pushed.txt'), 'pushed\n');
  runSampleGit(sample, 'add', 'pushed.txt');
  runSampleGit(sample, 'commit', '--quiet', '-m', 'Push past the path limit');
  runSampleGit(sample, 'push', '--quiet', 'origin', 'HEAD:refs/heads/long-path');
  assert.equal(runSampleGit(sample, '--git-dir', sample.remote, 'rev-parse', 'refs/heads/long-path'), runSampleGit(sample, 'rev-parse', 'HEAD'));
});
