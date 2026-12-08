// init-features.mjs — the list of optional features an install closes with.
//
// featureSummary({ settings, github, azure, gate }): the lines that name every optional settings key with its state and
// the change that turns it on, then the documentation gate's line, which has no key, then the warning where the docs site
// is on and the documentation sweep is off. `settings` is what readSettingsHeader (runtimes.mjs) returns; `github` is
// whether the repository's cards are on a GitHub Project, the one tracker the sweep files its issues on; `azure` is
// whether they are on Azure Boards, where setup does not install the default gate; `gate` is 'written' where this run wrote the gate, 'kept' where a regular file already held it, else 'absent'.

import { SETTINGS_KEYS } from './runtimes.mjs';

const HEADING = 'Optional features. Each one with a key is set in `.agents/factory-settings.json` as the `shared-files` skill says under "Repository settings and requirements":';
const GATE_PATH = 'scripts/gates/pre-push-main';
const GATE_STATES = { written: `installed at \`${GATE_PATH}\``, kept: `kept at \`${GATE_PATH}\`; this run did not write it, so its behavior is unverified`, absent: 'not installed' };
const GATE_TURN_ON = 'Turn on: run the `init` command again with an answers file, from a copy of the workflow whose manifest matches the installed one, such as the release or commit this repository was installed from, as "Add the gate after install" in the distribution\'s `docs/INSTALL-DOC-ROUTE.md` says.';
const GATE_AZURE = 'Azure Boards setup does not install the default gate.';
const GATE_REVIEW = 'Review its policy before anyone relies on it, as the distribution\'s `docs/INSTALL-DOC-ROUTE.md` says.';
const SWEEP_UNAVAILABLE = 'Unavailable: the sweep files a GitHub issue, so it needs cards on a GitHub Project.';
const DOCS_SITE_SWEEP_CLAUSE = '. Turn the documentation sweep on too, so it keeps the documents in its scope current';
const WARNING = 'Warning: the docs site is on and the documentation sweep is off, so no sweep keeps the documents in its scope current';

/** @typedef {ReturnType<typeof import('./runtimes.mjs').readSettingsHeader>} Settings */

/** Each optional feature by settings key: its name, how the settings file states it and the change that turns it on. */
const FEATURES = /** @type {Record<string, { name: string, state: (settings: Settings) => string, how: (github: boolean) => string }>} */ ({
  planApproval: {
    name: 'Plan approval',
    state: ({ settings }) => (settings.planApproval === true ? 'on' : 'off'),
    how: () => 'add `"planApproval": true` in a commit of its own that reaches `main`',
  },
  greptile: {
    name: 'Greptile external review',
    state: ({ greptile }) => (greptile ? 'on' : 'off'),
    how: () => 'connect the repository in the Greptile dashboard, then set `"greptile": true` and run a release update with that change uncommitted',
  },
  herdr: {
    name: 'Herdr add-on',
    state: ({ herdr }) => (herdr ? 'on' : 'off'),
    how: () => 'set `"herdr": true`, run a release update with that change uncommitted, then follow the `herdr-setup` skill on each machine',
  },
  docSweep: {
    name: 'Documentation sweep',
    state: ({ docSweep }) => (docSweep ? 'on' : 'off'),
    how: () => 'set `"docSweep": true`, run a release update with that change uncommitted, then follow "The sweep turned on" in the distribution\'s `docs/INSTALL-UPDATE.md`',
  },
  docsSite: {
    name: 'Docs site',
    state: ({ docsSite }) => (docsSite === 'off' ? 'off' : `on (${docsSite})`),
    how: (github) => `set \`"docsSite": "local"\`, or \`"online"\` to build it on each push to \`main\` as the build output \`docs-site\`, run a release update with that change uncommitted. Then write the site profile, and for \`online\` publish that output with a workflow of your own, as the distribution's \`docs/INSTALL-DOCS-SITE.md\` says${github ? DOCS_SITE_SWEEP_CLAUSE : ''}`,
  },
  crossFamilyReview: {
    name: 'Cross-family review',
    state: ({ crossFamilyReview }) => (crossFamilyReview ? 'on' : 'off'),
    how: () => 'where both runtimes run, as they do when `runtimes` is left out, add `"crossFamilyReview": true` in a commit of its own that reaches `main`; that records your standing authorization for every review the tiers call cross-family to send the code it reads, the diff, the plan and the card with its comments to the other runtime\'s provider',
  },
  waitForOwner: {
    name: 'Merging on evidence',
    state: ({ waitForOwner }) => (waitForOwner === 'always' ? 'off (always)' : `on (${waitForOwner})`),
    how: () => 'add `"waitForOwner": "when-needed"`, or `"on-screen"` to hold work on screen, in a commit of its own that reaches `main`, as the `resume` skill\'s merge-on-evidence reference says. Either value also lets a pre-approved run take `Ready` cards; jobs a Herdr coordinator starts ignore it',
  },
  jobHistory: {
    name: 'Job history',
    state: ({ settings }) => (settings.jobHistory === true ? 'on' : 'off'),
    how: () => 'add `"jobHistory": true` in a commit of its own that reaches `main`',
  },
});

/**
 * The heading, one line per optional feature in settings-key order, the documentation gate's line and, last, the warning
 * where the docs site is on and the sweep is off. Where cards are not on GitHub the sweep line says it is unavailable
 * instead of how to turn it on; under Azure Boards the gate's line says that setup does not install the default gate, and elsewhere a kept gate's line says to review its policy.
 * @param {{ settings: Settings, github: boolean, azure: boolean, gate: 'written' | 'kept' | 'absent' }} input
 * @returns {string[]}
 */
export function featureSummary({ settings, github, azure, gate }) {
  const lines = SETTINGS_KEYS.filter((key) => Object.hasOwn(FEATURES, key)).map((key) => {
    const { name, state, how } = FEATURES[key];
    const turnOn = key === 'docSweep' && !github ? SWEEP_UNAVAILABLE : `Turn on: ${how(github)}.`;
    return `- ${name} (\`${key}\`): ${state(settings)}. ${turnOn}`;
  });
  const gateLine = `- Documentation gate (no settings key): ${GATE_STATES[gate]}. ${azure ? GATE_AZURE : gate === 'kept' ? GATE_REVIEW : GATE_TURN_ON}`;
  const warning = settings.docsSite !== 'off' && !settings.docSweep ? [github ? `${WARNING}. Turn the sweep on as its line above says.` : `${WARNING}; the sweep needs cards on a GitHub Project.`] : [];
  return [HEADING, ...lines, gateLine, ...warning];
}
