// init-project-files.mjs — the machine-read files `fabraik init` writes into a customer repository, each as text.
//
// starterSettings: the seat settings file records the settings answers: the sweep, the add-ons, the owner gates, the Herdr
// coordinator's runtime, a yes to cross-family review and, only with both runtimes cross-checking, the Antigravity reviewer.
// boardConfigParts / starterBoardConfig: the board configuration module. The two parts surround the project number, so the
// preflight can recognise a file this command wrote and read its number without running it; a markdown install writes
// them around `null` and ends on MARKDOWN_TRACKER_LINES; a Linear install also writes null routing and ends on
// LINEAR_TRACKER_LINES; Jira and Azure write their validated native configuration with no routing or parked lane.
// lintScript / activatesHooks / starterPackage / mergePackage: the package.json, new or merged into the customer's.
// IGNORE_LINES / starterIgnore / mergeIgnore: the ignore block. ATTRIBUTES_LINE: the one line a root attributes file holds.
// BROWSER_RULES / starterBrowserRule: the Codex rule file for a browser launch; it only ever prompts.
// CODEX_CONFIG_PATH / CODEX_CONFIG_NORMALIZATION_NOTICE / mergeCodexCompaction: the owner config, normalization limits and bounded native compaction settings.
// STARTER_WORKFLOW: the workflow that reports the check named `test`, and asks for nothing beyond reading the repository.
// starterDirectDocsGate: the customer-owned shell entry point, passing linked standards to the documentation helper.
//
// Functions do not write files. The Codex merge lazily loads the distribution's trusted TOML parser.
// A refusal throws an Error whose message says what to change; Codex refusals never disclose config values.

import { createRequire } from 'node:module';
import { isRecord } from './runtimes.mjs';
import { validateJiraConfig } from './jira-config.mjs';
import { validateAzureConfig } from './azure-config.mjs';
import {
  KIND_LABELS, PARKED_LANE, PICKABLE_STATUSES, ROUTING_FIELD, ROUTING_OPTIONS, STATUS_OPTIONS, TERMINAL_STATUSES, WAIT_STATUSES,
} from './board-config.mjs';

export const CODEX_CONFIG_PATH = '.codex/config.toml';
export const CODEX_CONFIG_NORMALIZATION_NOTICE = `${CODEX_CONFIG_PATH}: compaction settings normalized. Other parsed settings are retained except that a negative-zero float may become positive zero. Comments, formatting, number spelling and date-time representations may change.`;
const COMPACTION_LIMIT = 'model_auto_compact_token_limit';
const COMPACTION_SCOPE = 'model_auto_compact_token_limit_scope';
const COMPACTION_DEFAULT = 'model_auto_compact_token_limit = 200000\nmodel_auto_compact_token_limit_scope = "total"\n';

export function mergeCodexCompaction(text) {
  if (text === undefined) return { text: COMPACTION_DEFAULT, normalized: false };
  const { parse, stringify } = createRequire(import.meta.url)('../../.agents/upstream/squirrelchat-smol-toml/dist/index.cjs');
  let config;
  try {
    config = parse(text, { integersAsBigInt: true });
  } catch {
    throw new Error(`${CODEX_CONFIG_PATH}: invalid TOML, so nothing was written. Repair the configuration and run again.`);
  }
  const limit = config[COMPACTION_LIMIT];
  if (limit !== undefined && (typeof limit !== 'bigint' || limit <= 0n || limit > BigInt(Number.MAX_SAFE_INTEGER))) {
    throw new Error(`${CODEX_CONFIG_PATH}: the compaction threshold must be a positive safe integer, so nothing was written. Correct the threshold and run again.`);
  }
  const scope = config[COMPACTION_SCOPE];
  const normalized = (limit !== undefined && limit > 200000n) || (scope !== undefined && scope !== 'total');
  if (!normalized) {
    const missing = [
      ...(limit === undefined ? ['model_auto_compact_token_limit = 200000'] : []),
      ...(scope === undefined ? ['model_auto_compact_token_limit_scope = "total"'] : []),
    ];
    if (missing.length === 0) return { text, normalized: false };
    const byteOrderMark = text.startsWith('\uFEFF') ? '\uFEFF' : '';
    return { text: `${byteOrderMark}${missing.join('\n')}\n${text.slice(byteOrderMark.length)}`, normalized: false };
  }
  config[COMPACTION_LIMIT] = limit === undefined || limit > 200000n ? 200000n : limit;
  config[COMPACTION_SCOPE] = 'total';
  try {
    return { text: stringify(config, { numbersAsFloat: true }), normalized: true };
  } catch {
    throw new Error(`${CODEX_CONFIG_PATH}: TOML normalization failed, so nothing was written. Repair the configuration and run again.`);
  }
}

/** @param {{ runtimes: readonly string[], greptile: unknown, herdr: unknown, docSweep: unknown, docsSite?: unknown, crossFamilyReview?: unknown, gemini?: unknown, coordinator?: unknown, waitForOwner?: unknown, planApproval?: unknown }} answers */
export function starterSettings({ runtimes, greptile, herdr, docSweep, docsSite, crossFamilyReview, gemini, coordinator, waitForOwner, planApproval }) {
  const reviewed = crossFamilyReview === true && runtimes.length > 1;
  return `${JSON.stringify({
    version: 1, runtimes, seats: {}, greptile, herdr, docSweep,
    ...(docsSite === 'off' ? {} : { docsSite }),
    ...(crossFamilyReview === true ? { crossFamilyReview } : {}),
    planApproval, waitForOwner,
    ...(herdr === true ? { coordinator: { runtime: coordinator } } : {}),
    ...(gemini === true && reviewed ? { supplementalReviewer: { runtime: 'antigravity' } } : {}),
  }, null, 2)}\n`;
}

// The eight values the board check reads come from the module the check imports, so an install and `assertFieldSchema`
// cannot disagree. The owner type is the answered one: this copy's own describes Fabraik's board.
/** @param {{ owner: string, ownerType: string, repository: string, tracker?: string }} board */
export function boardConfigParts({ owner, ownerType, repository, tracker }, { routingField = ROUTING_FIELD, routingOptions = ROUTING_OPTIONS, parkedLane = PARKED_LANE, kindLabels = KIND_LABELS } = {}) {
  const literal = (value) => JSON.stringify(value);
  const unrouted = tracker === 'linear' || tracker === 'jira' || tracker === 'azure';
  return {
    before: `// board-config.mjs: the one home for every board value the board reader and writers use. Written by fabraik init.

export const BOARD_OWNER = ${literal(owner)};
export const BOARD_OWNER_TYPE = ${literal(ownerType)};
export const BOARD_PROJECT_NUMBER = `,
    after: `;
export const BOARD_REPOSITORY = ${literal(repository)};

export const STATUS_OPTIONS = ${literal(STATUS_OPTIONS)};
export const PICKABLE_STATUSES = ${literal(PICKABLE_STATUSES)};
export const WAIT_STATUSES = ${literal(WAIT_STATUSES)};
export const TERMINAL_STATUSES = ${literal(TERMINAL_STATUSES)};

export const ROUTING_FIELD = ${literal(unrouted ? null : routingField)};
export const ROUTING_OPTIONS = ${literal(unrouted ? [] : routingOptions)};
export const PARKED_LANE = ${literal(tracker === 'jira' || tracker === 'azure' ? null : parkedLane)};
export const KIND_LABELS = ${literal(kindLabels)};
`,
  };
}

// A markdown install has no project, so its project number is null, and two lines after the GitHub starter's name the tracker.
const MARKDOWN_TRACKER_LINES = `// Cards are markdown files under .agents/cards; docs/MARKDOWN-CARDS.md says how each card step works.
export const TRACKER = "markdown";
`;

// The Linear state each Status column starts out mapped to: Linear's default Backlog, Todo, In Progress, In Review and Done,
// and an Awaiting Push state the team adds.
const LINEAR_STARTER_STATES = { 'Backlog': 'Backlog', 'Ready': 'Todo', 'In progress': 'In Progress', 'Awaiting push': 'Awaiting Push', 'In review': 'In Review', 'Done': 'Done' };

const LINEAR_TRACKER_LINES = (team) => `// Cards are Linear issues of one team; docs/LINEAR-CARDS.md says how each card step works.
export const TRACKER = "linear";
export const LINEAR_TEAM = ${JSON.stringify(team)};
export const LINEAR_STATES = ${JSON.stringify(LINEAR_STARTER_STATES)};
`;

/** @param {{ owner: string, ownerType: string, repository: string, project?: unknown, tracker?: string, team?: unknown, jira?: unknown, azure?: unknown }} board */
export function starterBoardConfig({ owner, ownerType, repository, project, tracker, team, jira, azure }, configuration = {}) {
  const { before, after } = boardConfigParts({ owner, ownerType, repository, tracker }, tracker === 'markdown' || tracker === 'linear' || tracker === 'jira' || tracker === 'azure' ? {} : configuration);
  if (tracker === 'markdown') return `${before}null${after}${MARKDOWN_TRACKER_LINES}`;
  if (tracker === 'linear') return `${before}null${after}${LINEAR_TRACKER_LINES(team)}`;
  if (tracker === 'jira') {
    const config = validateJiraConfig(jira, 'board.jira');
    return `${before}null${after}// Cards are Jira project issues; docs/JIRA-CARDS.md owns setup and card commands.
export const TRACKER = "jira";
export const JIRA_CONFIG = ${JSON.stringify(config)};
`;
  }
  if (tracker === 'azure') {
    const config = validateAzureConfig(azure, 'board.azure');
    return `${before}null${after}// Cards are Azure Boards work items; docs/AZURE-CARDS.md owns setup and card commands.
export const TRACKER = "azure";
export const AZURE_CONFIG = ${JSON.stringify(config)};
`;
  }
  return `${before}${String(project)}${after}`;
}

// `--config` makes ESLint skip its search for a configuration file, so a customer's own is never read.
/** @param {readonly string[]} runtimes */
export function lintScript(runtimes) {
  const directories = ['scripts', ...(runtimes.includes('claude') ? ['.claude/hooks'] : []), ...(runtimes.includes('codex') ? ['.codex/hooks'] : [])];
  return `eslint --config scripts/lib/lint-config.mjs ${directories.join(' ')}`;
}

const BARE_PREPARE = 'git config core.hooksPath .githooks';
const STOCK_PREPARE = `${BARE_PREPARE} || true`;

// A string test alone: the installed test runs `npm run prepare` in a repository holding only package.json, and a
// fallback cannot be shown valid without parsing or running it, so only the one this repository runs is accepted.
export function activatesHooks(script) {
  if (typeof script !== 'string') return false;
  const trimmed = script.trim();
  return trimmed === BARE_PREPARE || trimmed === STOCK_PREPARE;
}

const LINT_PACKAGES = ['@eslint/js', 'eslint', 'globals'];
const SWEEP_PACKAGES = ['htmlparser2', 'mdast-util-from-markdown', 'mdast-util-gfm', 'micromark-extension-gfm', 'nunjucks'];
const COPIED_SCRIPTS = ['lint:docs', 'prepare', 'test', 'test:scripts'];

/** @param {{ scripts: Record<string, string> }} sourcePackage @param {readonly string[]} runtimes */
const scriptsOf = (sourcePackage, runtimes) => ({ lint: lintScript(runtimes), ...Object.fromEntries(COPIED_SCRIPTS.map((script) => [script, sourcePackage.scripts[script]])) });

/**
 * @param {{ engines: { node: string }, scripts: Record<string, string>, dependencies: Record<string, string>, devDependencies: Record<string, string> }} sourcePackage
 * @param {{ repository: string, runtimes: readonly string[], docSweep?: unknown }} answers
 */
export function starterPackage(sourcePackage, { repository, runtimes, docSweep }) {
  const name = repository.toLowerCase();
  const devDependencies = Object.fromEntries(LINT_PACKAGES.map((pkg) => [pkg, sourcePackage.devDependencies[pkg]]));
  return `${JSON.stringify({
    ...(/^[a-z0-9]/.test(name) ? { name } : {}),
    private: true,
    engines: { node: sourcePackage.engines.node },
    scripts: scriptsOf(sourcePackage, runtimes),
    ...(docSweep ? { dependencies: Object.fromEntries(SWEEP_PACKAGES.map((pkg) => [pkg, sourcePackage.dependencies[pkg]])) } : {}),
    devDependencies,
  }, null, 2)}\n`;
}

const refuse = (reason) => new Error(`package.json: ${reason}`);

const indentOf = (text) => text.match(/^([ \t]+)\S/m)?.[1] ?? '  ';

// Adds what is missing and never rewrites what exists. `kept` lists each existing value that differs from what this
// command would write, as { key, value, expected }, except that with the sweep on a differing pin of the four guard
// parsers is refused, since the sweep-scope check's four parsers are pinned at the versions it was tested with; `nunjucks`,
// loaded only for a Content-only Markdown table and version-checked there, is kept with a notice. A missing `@eslint/js` is added at the value the target holds for
// `eslint`, since every eslint release needs the `@eslint/js` of its own version; an `eslint` value with a `:` or `/`, a
// leading `.`, or an archive ending (`.tgz`, `.tar.gz`, `.tar`) names a source (an alias, a file, a workspace, an address,
// a GitHub shorthand, an archive, a dot folder) and is no version, so it is refused.
export function mergePackage(text, sourcePackage, runtimes, docSweep) {
  let pkg;
  try {
    pkg = JSON.parse(text);
  } catch {
    throw refuse('is not valid JSON, so nothing was written');
  }
  if (!isRecord(pkg)) throw refuse('must hold one JSON object, so nothing was written');
  for (const key of ['scripts', 'engines', 'devDependencies', 'dependencies']) {
    if (pkg[key] !== undefined && !isRecord(pkg[key])) throw refuse(`"${key}" must be an object, so nothing was written`);
  }
  if (pkg.scripts && 'prepare' in pkg.scripts && !activatesHooks(pkg.scripts.prepare)) {
    throw refuse(`its "prepare" script is ${JSON.stringify(pkg.scripts.prepare)}, which does not turn the git hooks on, so nothing was written. The installed test runs \`npm run prepare\` in a repository that holds only package.json, so "prepare" must be one of these two lines: "${BARE_PREPARE}" or "${STOCK_PREPARE}". Make "prepare" one of them and move the other work of that script to a script of another name.`);
  }

  if (docSweep) {
    for (const name of SWEEP_PACKAGES) {
      if (pkg.devDependencies?.[name] !== undefined && pkg.dependencies?.[name] === undefined) {
        throw refuse(`"${name}" is under "devDependencies", and the sweep-scope workflow installs only "dependencies" with npm ci --omit=dev, so nothing was written. Move it to "dependencies" and run again.`);
      }
    }
    for (const name of SWEEP_PACKAGES.filter((pkgName) => pkgName !== 'nunjucks')) {
      const held = pkg.dependencies?.[name];
      const expected = sourcePackage.dependencies[name];
      if (held !== undefined && held !== expected) {
        throw refuse(`"${name}" is ${JSON.stringify(held)}, and the sweep-scope check's four parsers are pinned at the versions it was tested with, so nothing was written. Set "${name}" to ${JSON.stringify(expected)} under "dependencies" and run again.`);
      }
    }
  }

  const eslintKept = pkg.devDependencies?.eslint ?? pkg.dependencies?.eslint;
  const holdsEslintJs = pkg.devDependencies?.['@eslint/js'] !== undefined || pkg.dependencies?.['@eslint/js'] !== undefined;
  if (!holdsEslintJs && /[:/]|^\.|\.(tgz|tar\.gz|tar)$/i.test(eslintKept)) {
    throw refuse(`its "eslint" is ${JSON.stringify(eslintKept)}, which names a source and not a version, so this command cannot choose the "@eslint/js" that matches it, and nothing was written. Add "@eslint/js" to "devDependencies" at the version of that eslint and run again.`);
  }
  /** @type {{ homes: string[], name: string, expected: unknown, addedValue?: unknown }[]} */
  const wanted = [
    ...Object.entries(scriptsOf(sourcePackage, runtimes)).map(([name, expected]) => ({ homes: ['scripts'], name, expected })),
    { homes: ['engines'], name: 'node', expected: sourcePackage.engines.node },
    ...LINT_PACKAGES.map((name) => ({
      homes: ['devDependencies', 'dependencies'],
      name,
      expected: sourcePackage.devDependencies[name],
      addedValue: name === '@eslint/js' ? eslintKept : undefined,
    })),
    ...(docSweep ? SWEEP_PACKAGES.map((name) => ({ homes: ['dependencies'], name, expected: sourcePackage.dependencies[name] })) : []),
  ];
  const kept = [];
  let added = false;
  for (const { homes, name, expected, addedValue = expected } of wanted) {
    const home = homes.find((key) => pkg[key]?.[name] !== undefined);
    if (home === undefined) {
      pkg[homes[0]] ??= {};
      pkg[homes[0]][name] = addedValue;
      added = true;
    } else if (pkg[home][name] !== expected) {
      kept.push({ key: `${home}.${name}`, value: pkg[home][name], expected });
    }
  }
  return { text: added ? `${JSON.stringify(pkg, null, indentOf(text))}\n` : text, kept };
}

// The block is the `.claude` part of this repository's ignore file, then `node_modules`, in that file's order.
export const IGNORE_LINES = [
  '.claude/*',
  '!.claude/agents/',
  '.claude/agents/*',
  '!.claude/agents/*.md',
  '.claude/agents/*.local.md',
  '!.claude/rules/',
  '.claude/rules/*',
  '!.claude/rules/*.md',
  '.claude/rules/*.local.md',
  '!.claude/skills/',
  '!.claude/settings.json',
  '!.claude/hooks/',
  'node_modules',
];

const IGNORE_COMMENT = '# Fabraik workflow';

export function starterIgnore() {
  return `${IGNORE_COMMENT}\n${IGNORE_LINES.join('\n')}\n`;
}

export function mergeIgnore(text) {
  if (text.split(/\r?\n/).includes(IGNORE_COMMENT)) return text;
  return `${text}${text.endsWith('\n') ? '' : '\n'}\n${starterIgnore()}`;
}

export const ATTRIBUTES_LINE = '* text=auto eol=lf';

export const BROWSER_RULES = `prefix_rule(
    pattern = ["npx", "--yes", "playwright"],
    decision = "prompt",
    justification = "A direct Playwright invocation launches a browser the sandbox blocks",
    match = ["npx --yes playwright test"],
    not_match = ["npx --yes http-server . -p 8000 -c-1"],
)

prefix_rule(
    pattern = ["npx", "playwright"],
    decision = "prompt",
    justification = "A direct Playwright invocation launches a browser the sandbox blocks",
    match = ["npx playwright test"],
    not_match = ["npx --yes http-server . -p 8000 -c-1"],
)
`;

export function starterBrowserRule() {
  return `# Written by fabraik init. Add a prefix_rule with decision = "prompt" below for each script of this project that
# launches a browser, so Codex asks before it runs.

${BROWSER_RULES}`;
}

// The workflow of this repository without its path-sensitive Windows lane, its draft runs queued apart from ready ones.
// `\${{` is a template-literal escape for the GitHub expression opener.
export const STARTER_WORKFLOW = `# Written by fabraik init. Lint and the script tests on every ready pull request, behind one
# check named test. A draft runs only the gate job under another name, so no check named test
# is reported until the pull request is marked ready.
name: tests

on:
  pull_request:
    types: [opened, synchronize, reopened, ready_for_review]

permissions:
  contents: read

# Draft and ready runs of a pull request queue apart, so a draft run never cancels the suite; a newer ready run
# still cancels an older one of the same pull request.
concurrency:
  group: \${{ github.workflow }}-pr-\${{ github.event.pull_request.number }}-draft-\${{ github.event.pull_request.draft }}
  cancel-in-progress: true

jobs:
  quality:
    if: github.event.pull_request.draft == false
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7
        with:
          persist-credentials: false
      - uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6
        with:
          node-version: '26.13.1'
          cache: npm
      - run: npm ci
      - run: npm run lint
      - run: npm run test:scripts

  test:
    name: \${{ github.event.pull_request.draft == false && 'test' || 'ci-control-no-test' }}
    needs: [quality]
    if: \${{ always() }}
    runs-on: ubuntu-latest
    timeout-minutes: 2
    steps:
      - name: Record a draft event without exposing the required check
        if: github.event.pull_request.draft == true
        run: echo "Draft pull request; no suite runs and no check named test is emitted."
      - name: Confirm the suite passed
        if: github.event.pull_request.draft == false
        env:
          QUALITY: \${{ needs.quality.result }}
        run: |
          echo "quality=$QUALITY"
          [[ "$QUALITY" == "success" ]]
`;


export function starterDirectDocsGate(linked) {
  return `#!/bin/sh
if [ "$#" -ne 2 ]; then
  echo "docs-route: exactly two object IDs are required; use the pull request route." >&2
  exit 1
fi
if ! command -v node >/dev/null 2>&1; then
  echo "docs-route: Node.js is required; install it and retry or use the pull request route." >&2
  exit 1
fi
exec node scripts/lib/docs-route.mjs "$1" "$2"${linked.map((path) => ` '${path}'`).join('')}
`;
}
