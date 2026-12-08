// init-features.test.mjs — the feature summary an install closes with (scripts/lib/init-features.mjs).
// Run: node --test scripts/lib/init-features.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { featureSummary } from './init-features.mjs';
import { readSettingsHeader, SETTINGS_KEYS } from './runtimes.mjs';

// ── the closing feature summary ───────────────────────────────────────────────
// Every expected line is typed out here by hand, never built from the module's own table; the settings keys that are
// not features are listed test-side; `deliveryLane`, like `coordinator`, tunes the Herdr add-on rather than turning a
// feature on.

const NOT_FEATURES = ['version', 'runtimes', 'seats', 'deliveryLane', 'coordinator', 'externalReviewUnavailable', 'supplementalReviewer', 'claudeReviewFallback'];
const HEADING = 'Optional features. Each one with a key is set in `.agents/factory-settings.json` as the `shared-files` skill says under "Repository settings and requirements":';
const SWEEP_CLAUSE = '. Turn the documentation sweep on too, so it keeps the documents in its scope current';
const DOCS_SITE_HOW = 'set `"docsSite": "local"`, or `"online"` to build it on each push to `main` as the build output `docs-site`, run a release update with that change uncommitted. Then write the site profile, and for `online` publish that output with a workflow of your own, as the distribution\'s `docs/INSTALL-DOCS-SITE.md` says';
const SWEEP_HOW = 'set `"docSweep": true`, run a release update with that change uncommitted, then follow "The sweep turned on" in the distribution\'s `docs/INSTALL-UPDATE.md`';
const PLAN_HOW = 'add `"planApproval": true` in a commit of its own that reaches `main`';
const JOB_HISTORY_HOW = 'add `"jobHistory": true` in a commit of its own that reaches `main`';
const GREPTILE_HOW = 'connect the repository in the Greptile dashboard, then set `"greptile": true` and run a release update with that change uncommitted';
const HERDR_HOW = 'set `"herdr": true`, run a release update with that change uncommitted, then follow the `herdr-setup` skill on each machine';
const CROSS_HOW = 'where both runtimes run, as they do when `runtimes` is left out, add `"crossFamilyReview": true` in a commit of its own that reaches `main`; that records your standing authorization for every review the tiers call cross-family to send the code it reads, the diff, the plan and the card with its comments to the other runtime\'s provider';
const WAIT_HOW = 'add `"waitForOwner": "when-needed"`, or `"on-screen"` to hold work on screen, in a commit of its own that reaches `main`, as the `resume` skill\'s merge-on-evidence reference says. Either value also lets a pre-approved run take `Ready` cards; jobs a Herdr coordinator starts ignore it';
const GATE_ON = '- Documentation gate (no settings key): installed at `scripts/gates/pre-push-main`. ';
const GATE_KEPT = '- Documentation gate (no settings key): kept at `scripts/gates/pre-push-main`; this run did not write it, so its behavior is unverified. ';
const GATE_OFF = '- Documentation gate (no settings key): not installed. ';
const GATE_HOW = 'Turn on: run the `init` command again with an answers file, from a copy of the workflow whose manifest matches the installed one, such as the release or commit this repository was installed from, as "Add the gate after install" in the distribution\'s `docs/INSTALL-DOC-ROUTE.md` says.';
const GATE_REVIEW = 'Review its policy before anyone relies on it, as the distribution\'s `docs/INSTALL-DOC-ROUTE.md` says.';
const GATE_AZURE = 'Azure Boards setup does not install the default gate.';
const WARNING_GITHUB = 'Warning: the docs site is on and the documentation sweep is off, so no sweep keeps the documents in its scope current. Turn the sweep on as its line above says.';
const WARNING_OTHER = 'Warning: the docs site is on and the documentation sweep is off, so no sweep keeps the documents in its scope current; the sweep needs cards on a GitHub Project.';

const summaryOf = (text, github = true) => featureSummary({ settings: readSettingsHeader(text, 'settings'), github, azure: false, gate: 'absent' });
const withKeys = (keys) => JSON.stringify({ version: 1, seats: {}, ...keys });
// Each feature line's state, read back from the summary's own text; every other line (heading, gate, warning) is ignored.
const stateByKey = (lines) => Object.fromEntries(lines.flatMap((line) => {
  const match = /^- [^(]+ \(`(\w+)`\): ([^.]+)\./.exec(line);
  return match ? [[match[1], match[2]]] : [];
}));

test('the closing summary has a line for every settings key that is an optional feature, then one for the documentation gate', () => {
  const lines = summaryOf(withKeys({})).filter((line) => line.startsWith('-'));
  const keys = lines.slice(0, -1).map((line) => /\(`([^`]+)`\)/.exec(line)?.[1]);
  assert.deepEqual(keys, SETTINGS_KEYS.filter((key) => !NOT_FEATURES.includes(key)));
  const last = lines.at(-1) ?? '';
  assert.ok(last.startsWith('- Documentation gate (no settings key): '), last);
});

test('the closing summary gives the documentation gate\'s state as this run left it, and how to add it except under Azure', () => {
  const of = (github, azure, gate) => featureSummary({ settings: readSettingsHeader(withKeys({}), 'settings'), github, azure, gate }).filter((line) => line.startsWith('- Documentation gate'));
  assert.deepEqual(of(true, false, 'written'), [`${GATE_ON}${GATE_HOW}`]);
  assert.deepEqual(of(true, false, 'kept'), [`${GATE_KEPT}${GATE_REVIEW}`]);
  assert.deepEqual(of(true, false, 'absent'), [`${GATE_OFF}${GATE_HOW}`]);
  assert.deepEqual(of(false, false, 'absent'), [`${GATE_OFF}${GATE_HOW}`]);
  assert.deepEqual(of(false, true, 'absent'), [`${GATE_OFF}${GATE_AZURE}`]);
  assert.deepEqual(of(false, true, 'kept'), [`${GATE_KEPT}${GATE_AZURE}`]);
});

test('the closing summary gives each feature\'s state as the settings file reads', () => {
  assert.deepEqual(summaryOf(withKeys({})), [
    HEADING,
    `- Plan approval (\`planApproval\`): off. Turn on: ${PLAN_HOW}.`,
    `- Greptile external review (\`greptile\`): off. Turn on: ${GREPTILE_HOW}.`,
    `- Herdr add-on (\`herdr\`): off. Turn on: ${HERDR_HOW}.`,
    `- Documentation sweep (\`docSweep\`): on. Turn on: ${SWEEP_HOW}.`,
    `- Docs site (\`docsSite\`): off. Turn on: ${DOCS_SITE_HOW}${SWEEP_CLAUSE}.`,
    `- Cross-family review (\`crossFamilyReview\`): off. Turn on: ${CROSS_HOW}.`,
    `- Merging on evidence (\`waitForOwner\`): off (always). Turn on: ${WAIT_HOW}.`,
    `- Job history (\`jobHistory\`): off. Turn on: ${JOB_HISTORY_HOW}.`,
    `${GATE_OFF}${GATE_HOW}`,
  ]);
  const everythingOn = withKeys({ runtimes: ['claude', 'codex'], planApproval: true, greptile: true, herdr: true, docSweep: true, docsSite: 'online', crossFamilyReview: true, waitForOwner: 'when-needed', jobHistory: true });
  assert.deepEqual(summaryOf(everythingOn), [
    HEADING,
    `- Plan approval (\`planApproval\`): on. Turn on: ${PLAN_HOW}.`,
    `- Greptile external review (\`greptile\`): on. Turn on: ${GREPTILE_HOW}.`,
    `- Herdr add-on (\`herdr\`): on. Turn on: ${HERDR_HOW}.`,
    `- Documentation sweep (\`docSweep\`): on. Turn on: ${SWEEP_HOW}.`,
    `- Docs site (\`docsSite\`): on (online). Turn on: ${DOCS_SITE_HOW}${SWEEP_CLAUSE}.`,
    `- Cross-family review (\`crossFamilyReview\`): on. Turn on: ${CROSS_HOW}.`,
    `- Merging on evidence (\`waitForOwner\`): on (when-needed). Turn on: ${WAIT_HOW}.`,
    `- Job history (\`jobHistory\`): on. Turn on: ${JOB_HISTORY_HOW}.`,
    `${GATE_OFF}${GATE_HOW}`,
  ]);
  assert.deepEqual(stateByKey(summaryOf(withKeys({ planApproval: true, greptile: false, herdr: false, docSweep: false }))), {
    planApproval: 'on', greptile: 'off', herdr: 'off', docSweep: 'off', docsSite: 'off', crossFamilyReview: 'off', waitForOwner: 'off (always)', jobHistory: 'off',
  });
  assert.deepEqual(stateByKey(summaryOf(withKeys({ planApproval: false, greptile: true, herdr: false, docSweep: false }))), {
    planApproval: 'off', greptile: 'on', herdr: 'off', docSweep: 'off', docsSite: 'off', crossFamilyReview: 'off', waitForOwner: 'off (always)', jobHistory: 'off',
  });
  assert.deepEqual(stateByKey(summaryOf(withKeys({ planApproval: false, greptile: false, herdr: true, docSweep: false }))), {
    planApproval: 'off', greptile: 'off', herdr: 'on', docSweep: 'off', docsSite: 'off', crossFamilyReview: 'off', waitForOwner: 'off (always)', jobHistory: 'off',
  });
  assert.deepEqual(stateByKey(summaryOf(withKeys({ planApproval: false, greptile: false, herdr: false, docSweep: true }))), {
    planApproval: 'off', greptile: 'off', herdr: 'off', docSweep: 'on', docsSite: 'off', crossFamilyReview: 'off', waitForOwner: 'off (always)', jobHistory: 'off',
  });
  assert.deepEqual(stateByKey(summaryOf(withKeys({ planApproval: false, greptile: false, herdr: false, docSweep: false, crossFamilyReview: true }))), {
    planApproval: 'off', greptile: 'off', herdr: 'off', docSweep: 'off', docsSite: 'off', crossFamilyReview: 'on', waitForOwner: 'off (always)', jobHistory: 'off',
  });
});

test('the closing summary warns where the docs site is on and the sweep is off, and recommends the sweep only where cards are on GitHub', () => {
  for (const docsSite of ['local', 'online']) {
    const lines = summaryOf(withKeys({ docsSite, docSweep: false }));
    assert.equal(lines.at(-1), WARNING_GITHUB, `docsSite ${docsSite}`);
    assert.equal(lines.filter((line) => line.startsWith('Warning')).length, 1);
  }
  assert.ok(!summaryOf(withKeys({ docsSite: 'local', docSweep: true })).some((line) => line.startsWith('Warning')));
  assert.ok(!summaryOf(withKeys({ docsSite: 'off', docSweep: false })).some((line) => line.startsWith('Warning')));

  const lines = summaryOf(withKeys({ docsSite: 'local', docSweep: false }), false);
  assert.equal(lines.at(-1), WARNING_OTHER);
  assert.ok(lines.includes(`- Documentation sweep (\`docSweep\`): off. Unavailable: the sweep files a GitHub issue, so it needs cards on a GitHub Project.`));
  assert.ok(lines.includes(`- Docs site (\`docsSite\`): on (local). Turn on: ${DOCS_SITE_HOW}.`));
});
