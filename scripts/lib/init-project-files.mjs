// init-project-files.mjs — the machine-read files `fabraik init` writes into a customer repository, each as text.
//
// starterSettings: the seat settings file records the settings answers: the add-ons, the owner gates, the Herdr
// coordinator's runtime, a yes to cross-family review and, only with both runtimes cross-checking, the Antigravity reviewer.
// boardConfigParts / starterBoardConfig: the board configuration module. The two parts surround the project number, so the
// preflight can recognise a file this command wrote and read its number without running it.
// lintScript / activatesHooks / starterPackage / mergePackage: the package.json, new or merged into the customer's.
// IGNORE_LINES / starterIgnore / mergeIgnore: the ignore block. ATTRIBUTES_LINE: the one line a root attributes file holds.
// BROWSER_RULES / starterBrowserRule: the Codex rule file for a browser launch; it only ever prompts.
// CODEX_CONFIG_PATH / CODEX_CONFIG_NORMALIZATION_NOTICE / mergeCodexCompaction: the owner config, normalization limits and bounded native compaction settings.
// STARTER_WORKFLOW: the workflow that reports the check named `test`, and asks for nothing beyond reading the repository.
// starterDirectDocsGate / starterLanePolicy: the customer-owned direct-route gate, a shell entry point over the shared lane
// engine, and the lane policy it reads, whose instruction roots are the local CI manual and the standards the answers link.
//
// Functions do not write files. The Codex merge lazily loads the distribution's trusted TOML parser.
// A refusal throws an Error whose message says what to change; Codex refusals never disclose config values.

import { createRequire } from 'node:module';
import { isRecord } from '../../src/scripts/lib/runtimes.mjs';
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
  const { parse, stringify } = createRequire(import.meta.url)('../../src/.agents/upstream/squirrelchat-smol-toml/dist/index.cjs');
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

/** @param {{ runtimes: readonly string[], greptile: unknown, herdr: unknown, docsSite?: unknown, crossFamilyReview?: unknown, gemini?: unknown, coordinator?: unknown, waitForOwner?: unknown, planApproval?: unknown }} answers */
export function starterSettings({ runtimes, greptile, herdr, docsSite, crossFamilyReview, gemini, coordinator, waitForOwner, planApproval }) {
  return `${JSON.stringify({
    version: 1, runtimes, seats: {}, greptile, herdr,
    ...(docsSite === 'off' ? {} : { docsSite }),
    ...(crossFamilyReview === true ? { crossFamilyReview } : {}),
    planApproval, waitForOwner,
    ...(herdr === true ? { coordinator: { runtime: coordinator } } : {}),
    ...(gemini === true && crossFamilyReview === true ? { supplementalReviewer: { runtime: 'antigravity' } } : {}),
  }, null, 2)}\n`;
}

// The eight values the board check reads come from the module the check imports, so an install and `assertFieldSchema`
// cannot disagree. The owner type is the answered one: this copy's own describes Fabraik's board.
/** @param {{ owner: string, ownerType: string, repository: string }} board */
export function boardConfigParts({ owner, ownerType, repository }, { routingField = ROUTING_FIELD, routingOptions = ROUTING_OPTIONS, parkedLane = PARKED_LANE, kindLabels = KIND_LABELS } = {}) {
  const literal = (value) => JSON.stringify(value);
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

export const ROUTING_FIELD = ${literal(routingField)};
export const ROUTING_OPTIONS = ${literal(routingOptions)};
export const PARKED_LANE = ${literal(parkedLane)};
export const KIND_LABELS = ${literal(kindLabels)};
`,
  };
}

/** @param {{ owner: string, ownerType: string, repository: string, project?: unknown }} board */
export function starterBoardConfig({ owner, ownerType, repository, project }, configuration = {}) {
  const { before, after } = boardConfigParts({ owner, ownerType, repository }, configuration);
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
// Each script a customer receives, by the script of this repository that holds its direct command: the public names of
// the first and last run this repository's own composer.
const COPIED_SCRIPTS = { 'lint:docs': 'tree:lint:docs', prepare: 'prepare', test: 'test', 'test:scripts': 'tree:test:scripts' };

/** @param {{ scripts: Record<string, string> }} sourcePackage @param {readonly string[]} runtimes */
const scriptsOf = (sourcePackage, runtimes) => ({ lint: lintScript(runtimes), ...Object.fromEntries(Object.entries(COPIED_SCRIPTS).map(([script, held]) => [script, sourcePackage.scripts[held]])) });

/**
 * @param {{ engines: { node: string }, scripts: Record<string, string>, devDependencies: Record<string, string> }} sourcePackage
 * @param {{ repository: string, runtimes: readonly string[] }} answers
 */
export function starterPackage(sourcePackage, { repository, runtimes }) {
  const name = repository.toLowerCase();
  const devDependencies = Object.fromEntries(LINT_PACKAGES.map((pkg) => [pkg, sourcePackage.devDependencies[pkg]]));
  return `${JSON.stringify({
    ...(/^[a-z0-9]/.test(name) ? { name } : {}),
    private: true,
    engines: { node: sourcePackage.engines.node },
    scripts: scriptsOf(sourcePackage, runtimes),
    devDependencies,
  }, null, 2)}\n`;
}

const refuse = (reason) => new Error(`package.json: ${reason}`);

const indentOf = (text) => text.match(/^([ \t]+)\S/m)?.[1] ?? '  ';

// Adds what is missing and never rewrites what exists. `kept` lists each existing value that differs from what this
// command would write, as { key, value, expected }. A missing `@eslint/js` is added at the value the target holds for
// `eslint`, since every eslint release needs the `@eslint/js` of its own version; an `eslint` value with a `:` or `/`, a
// leading `.`, or an archive ending (`.tgz`, `.tar.gz`, `.tar`) names a source (an alias, a file, a workspace, an address,
// a GitHub shorthand, an archive, a dot folder) and is no version, so it is refused.
export function mergePackage(text, sourcePackage, runtimes) {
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

// The workflow of this repository with one suite job and without its Windows, merge-queue and release-notes lanes, its
// inert fast path judged by the installed lane engine on main and its draft runs queued apart from ready ones.
// `\${{` and `\${` are template-literal escapes for the GitHub expression opener and a shell parameter expansion.
export const STARTER_WORKFLOW = `# Written by fabraik init. On a ready pull request, one check named test: lint and the script tests,
# or, where the lane engine on main judges the change inert, the documentation check alone. A draft
# runs only the gate job under another name, so no check named test is reported until it is ready.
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
  reach:
    if: github.event.pull_request.draft == false
    runs-on: ubuntu-latest
    timeout-minutes: 5
    outputs:
      suites: \${{ steps.lane.outputs.suites }}
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7
        with:
          fetch-depth: 0
          persist-credentials: false
      - uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6
        with:
          node-version: '26.15.1'
      - name: Judge the change with the lane engine on main
        id: lane
        env:
          BASE_REF: \${{ github.base_ref }}
          MERGE_SHA: \${{ github.sha }}
        run: |
          set -euo pipefail
          decision='full: the base is not main'
          if [[ "\${GITHUB_EVENT_NAME:-}" == "pull_request" && "\${BASE_REF:-}" == "main" ]]; then
            engine=$(mktemp -d "$RUNNER_TEMP/lane-engine.XXXXXX")
            if [[ ! "\${MERGE_SHA:-}" =~ ^[0-9a-f]{40}$ || "$MERGE_SHA" != "$(git rev-parse HEAD)" ]]; then
              decision='full: the checkout is not the tested merge commit'
            elif ! pin=$(git rev-parse --verify "refs/remotes/origin/main^{commit}" 2>/dev/null); then
              decision='full: the fetched main could not be read'
            elif ! git cat-file -e "$pin:scripts/lane.mjs" 2>/dev/null; then
              decision='full: main holds no lane engine'
            elif ! git archive --format=tar "$pin" scripts/lane.mjs scripts/lib | tar -x -C "$engine"; then
              decision='full: the lane engine could not be unpacked from main'
            elif [[ "$(git rev-parse "$MERGE_SHA^1" 2>/dev/null)" != "$pin" ]]; then
              decision='full: main moved after the tested merge was built'
            elif ! verdict=$(node "$engine/scripts/lane.mjs" verdict --json --repo . --main "$pin" --head "$MERGE_SHA"); then
              decision='full: the lane engine failed'
            else
              printf '%s\\n' "$verdict"
              decision=$(printf '%s' "$verdict" | PIN="$pin" node -e '
          const v = JSON.parse(require("fs").readFileSync(0, "utf8"));
          const keys = (o) => (o !== null && typeof o === "object" && !Array.isArray(o) ? Object.keys(o).sort().join() : "");
          const b = keys(v) === "binding,direct,kinds,lane,reasons,route" ? v.binding : null;
          const ok = keys(b) === "head,main,policy" && b.main === process.env.PIN && b.head === process.env.MERGE_SHA && typeof b.policy === "string" && /^[0-9a-f]{64}$/.test(b.policy) &&
            v.lane === "document" && typeof v.direct === "boolean" && Array.isArray(v.reasons) && Array.isArray(v.kinds) && v.kinds.length > 0;
          const inert = ok && v.route === "inert" && v.kinds.every((k) => k === "prose" || k === "inert-asset");
          process.stdout.write(inert ? "inert" : "full: the verdict is not an inert document verdict bound to main and the tested commit");
          ') || decision='full: the verdict could not be read'
            fi
          fi
          suites=full
          if [[ "$decision" == "inert" ]]; then
            suites=inert
            echo "::notice::Only the documentation check runs: the lane engine on main judged every change inert."
          else
            echo "::notice::The standard suite rules apply (\${decision#full: })."
          fi
          echo "suites=$suites" >> "$GITHUB_OUTPUT"

  quality:
    needs: [reach]
    if: github.event.pull_request.draft == false && needs.reach.outputs.suites != 'inert'
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7
        with:
          persist-credentials: false
      - uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6
        with:
          node-version: '26.15.1'
          cache: npm
      - run: npm ci
      - run: npm run lint
      - run: npm run test:scripts

  docs_check:
    needs: [reach]
    if: github.event.pull_request.draft == false && needs.reach.outputs.suites == 'inert'
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7
        with:
          persist-credentials: false
      - uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6
        with:
          node-version: '26.15.1'
      - run: npm ci --ignore-scripts --no-audit --no-fund
      - run: npm run --ignore-scripts lint:docs

  test:
    name: \${{ github.event.pull_request.draft == false && 'test' || 'ci-control-no-test' }}
    needs: [reach, quality, docs_check]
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
          REACH: \${{ needs.reach.result }}
          SUITES: \${{ needs.reach.outputs.suites }}
          QUALITY: \${{ needs.quality.result }}
          DOCS_CHECK: \${{ needs.docs_check.result }}
        run: |
          echo "reach=$REACH suites=$SUITES quality=$QUALITY docs_check=$DOCS_CHECK"
          if [[ "$SUITES" == "inert" ]]; then
            [[ "$REACH" == "success" && "$DOCS_CHECK" == "success" && "$QUALITY" == "skipped" ]] || { echo "::error::reach chose the documentation check alone, so it must pass and quality must be skipped."; exit 1; }
            echo "::notice::Inert document change: the lane engine on main judged it inert, so only the documentation check ran."
            exit 0
          fi
          [[ "$REACH" == "success" && "$QUALITY" == "success" ]]
`;


export function starterDirectDocsGate() {
  return `#!/bin/sh
# The direct-route gate, run by .githooks/pre-push from a copy of the remote main's tree: the lane engine on that
# main judges the push, so a branch cannot admit itself by changing the engine, its policy or this file.
if [ "$#" -ne 2 ]; then
  echo "lane: exactly two object IDs are required; use the pull request route." >&2
  exit 1
fi
if ! command -v node >/dev/null 2>&1; then
  echo "lane: Node.js is required; install it and retry or use the pull request route." >&2
  exit 1
fi
exec node scripts/lane.mjs gate "$1" "$2"
`;
}

export function starterLanePolicy(linked) {
  return `${JSON.stringify({
    schema: 1,
    direct: ['settings-save', 'inert-asset', 'prose'],
    settingsSave: 'render',
    assets: ['docs/'],
    reviewAssets: [
      { path: '.agents/herdr-logo.png', maxBytes: 1048576 },
      { path: '.agents/herdr-logo.svg', maxBytes: 1048576 },
    ],
    prose: ['docs/', 'README.md', 'GLOSSARY.md'],
    releaseNotes: [],
    instructionRoots: ['docs/LOCAL-CI.md', ...linked],
    citations: [],
  }, null, 2)}\n`;
}
