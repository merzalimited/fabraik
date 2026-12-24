import { after, test } from 'node:test';
import { SOURCE } from './init-fixture.mjs';
import { assertReleaseUpgrade, upgradeReleases } from './upgrade-fixture.mjs';

// The synthetic predecessor records its release through its tagged init.
// Linux also runs the upgraded shared suite of the enrolled home.
// The name sorts before release-upgrade-oldest, so the two longest files, this and both-greptile, run in different shards.
/** @type {ReturnType<typeof upgradeReleases> | undefined} */
let releases;
// Every scratch repository a setup attempt created, including one a failed attempt left, is removed after the file.
/** @type {(() => void)[]} */
const scratchRemovals = [];
// Built on first use, so each selected case shares one scratch repository and its two release assets.
const predecessor = () => (releases ??= upgradeReleases(SOURCE, { recorded: true }, (remove) => { scratchRemovals.push(remove); }));
after(() => { for (const remove of scratchRemovals) remove(); });

test('release upgrade: immediate predecessor, documentation site local, Herdr on', async (t) => {
  await assertReleaseUpgrade(t, { name: 'upgrade-predecessor-local', releases: predecessor(), herdr: true, docsSite: 'local', home: false, suite: false, notices: true });
});

test('release upgrade: immediate predecessor, enrolled home, documentation site off, Herdr on', async (t) => {
  await assertReleaseUpgrade(t, { name: 'upgrade-predecessor-home', releases: predecessor(), herdr: true, home: true, suite: true });
});
