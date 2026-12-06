// Linux and macOS also run the upgraded shared suite of the documentation-site-off case.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { MANIFEST_PATH, gitEnvironment } from '../lib/factory-sync.mjs';
import { SOURCE, runSampleGit } from './init-fixture.mjs';
import { assertReleaseUpgrade, upgradeReleases } from './upgrade-fixture.mjs';

// Every scratch repository a setup attempt created, including one a failed attempt left, is removed after the file.
/** @type {(() => void)[]} */
const scratchRemovals = [];
const oldest = (source = SOURCE) => upgradeReleases(source, { recorded: false }, (remove) => { scratchRemovals.push(remove); });
after(() => { for (const remove of scratchRemovals) remove(); });

test('release upgrade: oldest adopter release, documentation site off, Herdr off', async (t) => {
  await assertReleaseUpgrade(t, { name: 'upgrade-oldest-off', releases: oldest(), herdr: false, home: false, suite: true });
});

test('ANTI-REGRESSION: installed release checks run from a tagless public tree', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'fabraik-tagless-public-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const config = join(root, 'gitconfig');
  writeFileSync(config, '');
  const env = { ...gitEnvironment(), GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: '1' };
  const clone = (from, to) => runSampleGit({ target: root, env }, 'clone', '--quiet', '--depth=1', '--no-tags', '--template=', pathToFileURL(from).href, to);

  const staging = join(root, 'staging');
  clone(SOURCE, staging);
  const staged = { target: staging, env };
  assert.equal(runSampleGit(staged, 'rev-parse', 'HEAD'), runSampleGit({ target: SOURCE, env }, 'rev-parse', 'HEAD'));
  const manifestPath = join(staging, MANIFEST_PATH);
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (manifest.canonical !== 'merzalimited/fabraik') {
    manifest.canonical = 'merzalimited/fabraik';
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    runSampleGit(staged, 'add', '--', MANIFEST_PATH);
    runSampleGit(staged, '-c', 'user.name=Upgrade fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '-m', 'Set public fixture identity');
  }

  const source = join(root, 'public');
  clone(staging, source);
  const candidate = { target: source, env };
  assert.equal(runSampleGit(candidate, 'rev-parse', '--is-shallow-repository'), 'true');
  assert.equal(runSampleGit(candidate, 'rev-list', '--count', '--all'), '1');
  assert.equal(runSampleGit(candidate, 'tag', '--no-column', '--list'), '');
  assert.doesNotMatch(runSampleGit(candidate, 'count-objects', '-v'), /^alternate:/m);
  assert.equal(JSON.parse(runSampleGit(candidate, 'show', `HEAD:${MANIFEST_PATH}`)).canonical, 'merzalimited/fabraik');

  await assertReleaseUpgrade(t, { name: 'upgrade-oldest-online', releases: oldest(source), herdr: true, docsSite: 'online', home: false, suite: false, contaminate: true });
});
