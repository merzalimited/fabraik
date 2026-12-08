import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { SAMPLES, assertInstalledSuite, assertRepeatedInit, childSuiteCounts, childSuiteOutcomes, installSample, omittedOn, runSample, runSampleGit } from './init-fixture.mjs';

for (const { name } of SAMPLES.slice(2)) {
  test(`installed factory: ${name}`, async (t) => {
    const sample = installSample(t, name);
    assertRepeatedInit(sample);
    if (name === 'codex-only') {
      const config = await import(pathToFileURL(join(sample.target, 'scripts/lib/board-config.mjs')).href);
      assert.equal(config.TRACKER, 'azure');
      assert.deepEqual(config.AZURE_CONFIG, JSON.parse(readFileSync(sample.answersPath, 'utf8')).board.azure);
      assert.equal(config.BOARD_PROJECT_NUMBER, null);
      assert.equal(config.ROUTING_FIELD, null);
      assert.deepEqual(config.ROUTING_OPTIONS, []);
      assert.equal(config.PARKED_LANE, null);
    }
    assertInstalledSuite(t, sample, name);
    if (name === 'codex-only' && omittedOn(name)) {
      const title = 'Azure commands route native card identities without GitHub issue writes';
      const azure = runSample(sample, process.execPath, [
        '--test', '--test-reporter=tap',
        `--test-name-pattern=^${title}$`,
        'scripts/lib/azure-workflow.test.mjs',
      ]);
      assert.equal(azure.status, 0, azure.diagnostic);
      assert.deepEqual(childSuiteOutcomes(azure.stdout, (found) => found === title), [{ title, result: 'pass' }], azure.diagnostic);
      const counts = childSuiteCounts(azure.stdout, azure.diagnostic);
      assert.equal(counts.pass, 1, azure.diagnostic);
      t.diagnostic(`installed Azure command proof: ${JSON.stringify(counts)}`);
    }
    if (name === 'claude-only') {
      const cards = join(sample.target, '.agents/cards');
      mkdirSync(cards, { recursive: true });
      for (let number = 1; number <= 12; number++) {
        writeFileSync(join(cards, `${number}.md`), `# Card ${number}\n\nStatus: Backlog\nKind: task\nWorkstream: Product\n`);
      }
      runSampleGit(sample, 'add', '--all');
      runSampleGit(sample, 'commit', '-m', 'Track installed Markdown cards');

      const scan = () => runSample(sample, process.execPath, [
        '--test', '--test-reporter=tap', '--test-name-pattern=^no shared file names a path only this repository has$',
        'scripts/lib/workflow-contract.test.mjs',
      ]);
      const accepted = scan();
      assert.equal(accepted.status, 0, accepted.diagnostic);
      assert.match(accepted.stdout, /^# pass 1$/m, accepted.diagnostic);
      assert.match(accepted.stdout, /^# fail 0$/m, accepted.diagnostic);

      const shared = join(sample.target, 'scripts/lib/board-markdown.test.mjs');
      const original = readFileSync(shared);
      try {
        writeFileSync(join(sample.target, 'private-product.md'), '# Private product\n');
        runSampleGit(sample, 'add', 'private-product.md');
        writeFileSync(shared, Buffer.concat([original, Buffer.from('\n// private-product.md\n')]));
        const rejected = scan();
        assert.notEqual(rejected.status, 0, rejected.diagnostic);
        assert.match(rejected.diagnostic, /scripts\/lib\/board-markdown\.test\.mjs: private-product\.md/);
      } finally {
        writeFileSync(shared, original);
      }
    }
  });
}
