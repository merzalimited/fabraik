// init.test.mjs — `fabraik init` against a synthetic copy of the workflow and an empty scratch repository. entryState
// and verifyManifest of factory-sync.mjs, the functions the installed manifest check uses, are the oracle for what a
// copy holds and for which shared paths an install writes; for the board configuration it is the marker file a hostile
// module would write if it were run; for a refusal or a notice it is the text the plan fixes, written out by hand; for
// the order of work it is the tree of the target before and after a run, and the calls a scripted GitHub received.
// Run: node --test scripts/lib/init.test.mjs   (or `npm run test:scripts`)
// Price tag: in-process tests, about two seconds together on the Linux machine they were measured on.
// Each scratch fixture costs one `git init`, each preflight one `git config` read and, where it accepts a target with
// something to write or a linked document, one `git check-ignore`, each install a few more git calls, and each run of
// the whole command two `git rev-parse` before its preflight; the tests that run their cases against both a new and an installed target
// build one fixture per case and state. The positive and negative Windows identity wires each add two real
// PowerShell starts and C# compilations. Compaction tables add small scratch repositories and trusted parser loads,
// with in-process init and repeat calls per accepted case. No test reaches GitHub.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import childProcess, { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { appendFileSync, chmodSync, cpSync, existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MANIFEST_PATH, REGION_END, REGION_START, computeEntries, entryState, gitEnvironment, honoursFileModes, readManifest, regionText, renderSettings, verifyManifest } from './factory-sync.mjs';
import { ROUTING_FIELD, ROUTING_OPTIONS, STATUS_OPTIONS } from './board-config.mjs';
import { sourcePath } from './factory-commit.mjs';
import { applyInstall, preflight, proveSource, readConfiguredBoard, renderInstall, runInit, withoutRepositoryVariables } from './init.mjs';
import { askAnswers, parseAnswers, validateAnswers } from './init-answers.mjs';
import { STARTER_MARKER, manualTail, noInterfacePage, starterProfile } from './init-documents.mjs';
import { buildTrackedSet, checkPathRefs, extractPathRefs, pathExists } from './doc-lint.mjs';
import { profileShapeProblem } from './repository-shape.mjs';
import { ATTRIBUTES_LINE, BROWSER_RULES, STARTER_WORKFLOW, starterBoardConfig, starterBrowserRule, starterIgnore } from './init-project-files.mjs';
import { parseContentOnlyMarkdown, parseMayEdit } from './sweep-scope.mjs';

/** @typedef {ReturnType<typeof fixture>} Fixture */
/** @typedef {Error & { incomplete?: boolean, restored?: boolean }} InstallError */

const CANONICAL = 'example-owner/example-workflow';
const BOARD_CONFIG = 'scripts/lib/board-config.mjs';
const EXECUTABLE = '.githooks/pre-push';
const SETTINGS = '.agents/factory-settings.json';

// Whether this machine lets an unprivileged process create a file symlink. Only Windows without Developer Mode or
// administrator rights refuses, with EPERM; any other failure, and any failure elsewhere, is thrown.
function fileSymlinksAvailable() {
  const dir = mkdtempSync(join(tmpdir(), 'fabraik-init-probe-'));
  try {
    writeFileSync(join(dir, 'target'), '');
    symlinkSync('target', join(dir, 'link'), 'file');
    return true;
  } catch (error) {
    if (process.platform === 'win32' && /** @type {NodeJS.ErrnoException} */ (error).code === 'EPERM') return false;
    throw error;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const FILE_SYMLINKS = fileSymlinksAvailable();

// Shared path witnesses for the workflow guides, the runtime files, the sweep, executable mode and the starter security link.
const GUARD_SKILL = '.agents/skills/shared-files/SKILL.md';
const SHARED_FILES = {
  'docs/AI-WORKFLOW.md': '# The workflow\n\nHow a job runs.\n',
  [EXECUTABLE]: '#!/bin/sh\nexit 0\n',
  'CLAUDE.md': '@AGENTS.md\n',
  '.codex/hooks.json': '{}\n',
  'scripts/sweep-scope-check.mjs': '// The sweep scope check.\n',
  [GUARD_SKILL]: '# Shared files\n\n## Guard and capability activation\n',
};
const CARRIED_FILES = {
  'scripts/doc-lint.mjs': '// The document lint command.\n',
  'scripts/lib/doc-lint.mjs': '// The document lint library.\n',
  'scripts/lib/doc-lint.test.mjs': '// The document lint tests.\n',
  'scripts/lib/lint-config.mjs': 'export default [];\n',
};
// The two real manual templates, which init copies whole where the answers turn the sweep on.
const SWEEP_TEMPLATES = Object.fromEntries(['scripts/lib/init-doc-sweep.md', 'scripts/lib/init-sweep-triage.md'].map((path) => [path, readFileSync(new URL(`../../${path}`, import.meta.url))]));
// The five real pack templates, which init copies whole for the packs the answers select. Only the tests that select
// packs write them into the copy, unlisted like the sweep templates.
const PACK_TEMPLATES = Object.fromEntries(['cli-infra', 'ui-web', 'api-data', 'typescript', 'python'].map((name) => [`scripts/lib/init-packs/${name}.md`, readFileSync(new URL(`./init-packs/${name}.md`, import.meta.url))]));
const SOURCE_MANUAL = `# Workflow\n\n${REGION_START}\nThe shared rules.\n${REGION_END}\n\n## Product\n\nThe workflow itself.\n`;
const ROOT_MANUAL = '# Workflow\n\nThis repository\'s own text.\n';
const SOURCE_PACKAGE = `${JSON.stringify({
  name: 'example-workflow',
  private: true,
  type: 'module',
  engines: { node: '>=20.19.0' },
  scripts: {
    lint: 'eslint scripts',
    'lint:docs': 'node scripts/gates/candidate.mjs run lint:docs',
    prepare: 'git config core.hooksPath .githooks || true',
    test: 'npm run test:scripts',
    'test:scripts': 'node scripts/gates/candidate.mjs run test:scripts',
    'tree:lint:docs': 'node scripts/doc-lint.mjs',
    'tree:test:scripts': 'node --test "scripts/lib/*.test.mjs"',
  },
  dependencies: {
    htmlparser2: '10.1.0',
    'mdast-util-from-markdown': '2.0.3',
    'mdast-util-gfm': '3.1.0',
    'micromark-extension-gfm': '3.0.0',
    nunjucks: '3.2.4',
  },
  devDependencies: { '@eslint/js': '^10.0.1', eslint: '^10.5.0', globals: '^17.6.0' },
}, null, 2)}\n`;

// The lane launcher and engine the starter gate runs, read from this checkout.
function laneFiles() {
  return Object.fromEntries([
    ['scripts/lane.mjs', readFileSync(new URL('../lane.mjs', import.meta.url))],
    ...readdirSync(new URL('./lane/', import.meta.url)).map((name) => [`scripts/lib/lane/${name}`, readFileSync(new URL(`./lane/${name}`, import.meta.url))]),
  ]);
}

function write(root, path, text) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}

// A synthetic copy of the workflow that matches its own manifest, an empty repository to install into, and the
// environment every git call of a test takes, so neither the Git configuration of the machine nor the ignore file of
// its user, which git reads from the configuration folder, ever decides one. The copy holds its shared files only
// under src/, and its root manual holds no shared region, so nothing read from a root path can pass for a source.
// `extraShared` adds shared files to the copy and its manifest.
/** @param {import('node:test').TestContext} t @param {Record<string, string | Buffer>} [extraShared] @param {Record<string, string | Buffer>} [sharedFiles] */
function fixture(t, extraShared = {}, sharedFiles = SHARED_FILES) {
  const base = mkdtempSync(join(tmpdir(), 'fabraik-init-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const source = join(base, 'source');
  const target = join(base, 'target');
  const globalConfig = join(base, 'gitconfig');
  writeFileSync(globalConfig, '');
  const env = { ...gitEnvironment(), GIT_CONFIG_GLOBAL: globalConfig, GIT_CONFIG_NOSYSTEM: '1', XDG_CONFIG_HOME: join(base, 'config') };

  for (const [path, text] of Object.entries({ 'AGENTS.md': SOURCE_MANUAL, ...sharedFiles, ...extraShared, ...laneFiles() })) write(source, sourcePath(path), text);
  for (const [path, text] of Object.entries({ 'AGENTS.md': ROOT_MANUAL, ...CARRIED_FILES, ...SWEEP_TEMPLATES, 'package.json': SOURCE_PACKAGE })) write(source, path, text);
  chmodSync(join(source, sourcePath(EXECUTABLE)), 0o755);
  const listed = [{ path: 'AGENTS.md', region: 'factory-shared' }, ...Object.keys({ ...sharedFiles, ...extraShared }).map((path) => ({ path }))];
  // A committed manifest records the executable file as executable, whatever bit the disk of the machine keeps.
  const entries = computeEntries(source, { entries: listed.map((entry) => ({ ...entry, path: sourcePath(entry.path) })) })
    .map((entry, at) => ({ ...entry, path: listed[at].path, ...(listed[at].path === EXECUTABLE ? { executable: true } : {}) }));
  const manifest = { canonical: CANONICAL, entries };
  write(source, MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);

  const init = spawnSync('git', ['init', '--quiet', target], { encoding: 'utf8', env });
  assert.equal(init.status, 0, init.stderr);
  return { base, source, target, env, manifest };
}

const BOARD = { owner: 'octocat', ownerType: 'user', repository: 'widgets', project: 7 };
const WEB = { runtimes: ['claude', 'codex'], crossFamilyReview: false, userInterface: true, webInterface: true, designSystem: 'starter' };

// Claude Code alone, no add-on, no user interface and two starter documents, unless `changes` says otherwise.
const rawAnswersFor = (changes = {}) => ({
  version: 1, runtimes: ['claude'], board: BOARD, greptile: false, herdr: false, docsSite: 'off', userInterface: false, webInterface: false, codingStandards: 'starter', testingStrategy: 'starter', docSweep: false, ...changes,
});
const answersFor = (changes = {}) => validateAnswers(rawAnswersFor(changes), 'answers');

const read = (root, path) => readFileSync(join(root, path), 'utf8');
const FEATURES_HEADING = 'Optional features. Each one with a key is set in `.agents/factory-settings.json` as the `shared-files` skill says under "Repository settings and requirements":';
// Every line logged between the count of files written and the closing feature summary.
const closingSteps = (lines) => {
  const from = lines.findIndex((line) => /^installed: \d+ files written$/.test(line));
  const to = lines.indexOf(FEATURES_HEADING);
  assert.ok(from !== -1 && to > from, JSON.stringify(lines));
  return lines.slice(from + 1, to);
};
const GATE_HOW = 'Turn on: run the `init` command again with an answers file, from a copy of the workflow whose manifest matches the installed one, such as the release or commit this repository was installed from, as "Add the gate after install" in the distribution\'s `docs/INSTALL-DOC-ROUTE.md` says.';
const GATE_REVIEW = 'Review its policy before anyone relies on it, as the distribution\'s `docs/INSTALL-DOC-ROUTE.md` says.';
const GATE_ON_LINE = `- Documentation gate (no settings key): installed at \`scripts/gates/pre-push-main\`. ${GATE_HOW}`;
const GATE_KEPT_LINE = `- Documentation gate (no settings key): kept at \`scripts/gates/pre-push-main\`; this run did not write it, so its behavior is unverified. ${GATE_REVIEW}`;
const GATE_OFF_LINE = `- Documentation gate (no settings key): not installed. ${GATE_HOW}`;
const LANE_POLICY = '.agents/lane-policy.json';
// The plan's starter gate and adopter lane policy, written out by hand.
const STARTER_GATE = [
  '#!/bin/sh',
  '# The direct-route gate, run by .githooks/pre-push from a copy of the remote main\'s tree: the lane engine on that',
  '# main judges the push, so a branch cannot admit itself by changing the engine, its policy or this file.',
  'if [ "$#" -ne 2 ]; then',
  '  echo "lane: exactly two object IDs are required; use the pull request route." >&2',
  '  exit 1',
  'fi',
  'if ! command -v node >/dev/null 2>&1; then',
  '  echo "lane: Node.js is required; install it and retry or use the pull request route." >&2',
  '  exit 1',
  'fi',
  'exec node scripts/lane.mjs gate "$1" "$2"',
  '',
].join('\n');
const lanePolicyText = (standards) => `${JSON.stringify({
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
  instructionRoots: ['docs/LOCAL-CI.md', ...standards],
  citations: [],
}, null, 2)}\n`;

// An existing install's direct route as the release before the lane engine wrote it: the starter wrapper naming the
// standards its answers linked, and the helper the wrapper runs, both byte for byte, inlined from the base commit.
const HELPER = 'scripts/lib/docs-route.mjs';
const HELPER_KEPT_LINE = `${HELPER}: kept; this release's gate runs the shared lane engine instead. In one pull request, replace scripts/gates/pre-push-main with this release's starter gate, keep .agents/lane-policy.json, adding to its instructionRoots any path your current gate names, and delete this helper.`;
const oldWrapper = (linked) => [
  '#!/bin/sh',
  'if [ "$#" -ne 2 ]; then',
  '  echo "docs-route: exactly two object IDs are required; use the pull request route." >&2',
  '  exit 1',
  'fi',
  'if ! command -v node >/dev/null 2>&1; then',
  '  echo "docs-route: Node.js is required; install it and retry or use the pull request route." >&2',
  '  exit 1',
  'fi',
  `exec node scripts/lib/docs-route.mjs "$1" "$2"${linked.map((path) => ` '${path}'`).join('')}`,
  '',
].join('\n');
const OLD_HELPER = [
  '// The customer-owned direct route admits documentation paths and settings saves only. A settings save is a change to',
  '// the settings file, a regular non-executable file on the pushed side and absent or one on the parent, which the workflow\'s settings reader reads',
  '// on both sides and whose pushed side is the settings save\'s own serialization, which changes at least one setting,',
  '// whose every changed setting is Tier 2 by settingsChangeTiers in runtimes.mjs and whose other changed paths, with their bytes and modes, are exactly the seats',
  '// and manifest renderedSeats in factory-sync.mjs renders from the new settings over the parent commit. Its refusals',
  '// quote nothing of the settings file.',
  'import { spawnSync } from \'node:child_process\';',
  'import { createHash } from \'node:crypto\';',
  'import { MANIFEST_PATH, parseManifest, readManifest, renderedSeats } from \'./factory-sync.mjs\';',
  'import { settingsChangeTiers, SETTINGS_PATH } from \'./runtimes.mjs\';',
  'import { parseSettings, seatsRecord } from \'./seat-settings.mjs\';',
  '',
  'const ROOT_DOCUMENTS = new Set([\'README.md\', \'GLOSSARY.md\']);',
  'const EXTENSIONS = new Set([\'md\', \'txt\', \'png\', \'jpg\', \'jpeg\', \'gif\', \'svg\', \'webp\', \'mp4\', \'mov\', \'webm\', \'pdf\']);',
  'const INSTRUCTION_DOCUMENTS = [',
  '  \'docs/CODING-STANDARDS.md\',',
  '  \'docs/TESTING-STRATEGY.md\',',
  '  \'docs/DESIGN-SYSTEM.md\',',
  '  \'docs/ISSUE-TRACKER.md\',',
  '  \'docs/DOC-SWEEP.md\',',
  '  \'docs/SWEEP-TRIAGE.md\',',
  '  \'docs/LOCAL-CI.md\',',
  '  \'docs/packs/cli-infra.md\',',
  '  \'docs/packs/ui-web.md\',',
  '  \'docs/packs/api-data.md\',',
  '  \'docs/packs/typescript.md\',',
  '  \'docs/packs/python.md\',',
  '];',
  'const folded = (path) => path.normalize(\'NFC\').toLowerCase();',
  '',
  'function normalPath(path) {',
  '  // eslint-disable-next-line no-control-regex -- Path validation must reject control bytes, including NUL.',
  '  return typeof path === \'string\' && !/[\\\\:\\u0000-\\u001f\\u007f]/.test(path)',
  '    && !path.split(\'/\').some((segment) => [\'\', \'.\', \'..\', \'.git\'].includes(segment.toLowerCase()));',
  '}',
  '',
  'export function docsRouteRefusals(paths, manifestPaths, excludedDocuments = []) {',
  '  const shared = new Set(manifestPaths.map(folded));',
  '  const instructions = new Set([...INSTRUCTION_DOCUMENTS, ...excludedDocuments].map(folded));',
  '  return paths.flatMap((path) => {',
  '    let reason;',
  '    if (!normalPath(path)) reason = \'not a normal relative path\';',
  '    else if (!ROOT_DOCUMENTS.has(path) && !path.startsWith(\'docs/\')) reason = \'outside the documentation locations\';',
  '    else if (!EXTENSIONS.has(path.match(/\\.([^./]+)$/)?.[1].toLowerCase())) reason = \'not a documentation or media file type\';',
  '    // The five pack pages init writes are instruction pages; other documentation under docs/packs is admitted.',
  '    else if (instructions.has(folded(path)) || /^(agents|claude)\\.md$/i.test(path.split(\'/\').at(-1))) reason = \'an instruction document\';',
  '    else if (shared.has(folded(path))) reason = \'a shared factory file\';',
  '    return reason ? [{ path, reason }] : [];',
  '  });',
  '}',
  '',
  'const REGULAR_MODES = [\'100644\', \'100755\'];',
  '',
  '// Git\'s object ID of a blob holding `data`, in the hash its object IDs of `length` characters use.',
  'const blobId = (data, length) => createHash(length === 40 ? \'sha1\' : \'sha256\').update(`blob ${data.length}\\0`).update(data).digest(\'hex\');',
  '',
  '/**',
  ' * The refusals of a change from `parent` to `commit` that touches the settings file, whose changed paths are `paths`;',
  ' * none admits it as a settings save. `entryAt(commit, path)` gives a path\'s { mode, oid } at a commit or undefined',
  ' * where it has none, `bytesOf(path, oid)` its exact bytes where they are UTF-8 text, and `blobOf(oid)` its bytes as',
  ' * they are, since a seat\'s charter need not be UTF-8.',
  ' */',
  'function settingsSaveRefusals(paths, parent, commit, { entryAt, bytesOf, blobOf }) {',
  '  const refused = (reason) => [{ path: SETTINGS_PATH, reason }];',
  '  const texts = [];',
  '  for (const [side, at] of [[\'before\', parent], [\'after\', commit]]) {',
  '    const entry = entryAt(at, SETTINGS_PATH);',
  '    if (entry && entry.mode !== \'100644\') return refused(`not a regular non-executable file on the ${side} side`);',
  '    texts.push(entry && bytesOf(SETTINGS_PATH, entry.oid).toString(\'utf8\'));',
  '  }',
  '  if (texts[1] === undefined) return refused(\'the after side has no settings file, which the settings save always writes\');',
  '  const overrides = [];',
  '  for (const [side, text] of [[\'before\', texts[0]], [\'after\', texts[1]]]) {',
  '    try {',
  '      overrides.push(JSON.stringify(seatsRecord(parseSettings(text, SETTINGS_PATH).seats)));',
  '    } catch {',
  '      return refused(`the ${side} side is not a settings file this copy of the shared workflow reads`);',
  '    }',
  '  }',
  '  if (texts[1] !== `${JSON.stringify(JSON.parse(texts[1]), null, 2)}\\n`) return refused(\'the after side is not in the form the settings save writes\');',
  '  let tiers;',
  '  try {',
  '    tiers = settingsChangeTiers(texts[0], texts[1]);',
  '  } catch (error) {',
  '    return refused(/** @type {Error} */ (error).message);',
  '  }',
  '  // The tiers compare the raw seats objects, so seats count as changed only where a stored override changed.',
  '  if (overrides[0] === overrides[1]) tiers = tiers.filter(({ key }) => key !== \'seats\');',
  '  if (tiers.length === 0) return refused(\'the settings file changes no setting\');',
  '  const beyond = tiers.find(({ tier }) => tier !== 2);',
  '  if (beyond) return refused(`${beyond.key} changes at Tier ${beyond.tier}, and only a Tier 2 change is a settings save`);',
  '',
  '  const manifestEntry = entryAt(parent, MANIFEST_PATH);',
  '  if (manifestEntry?.mode !== \'100644\') return refused(\'the parent commit has no regular manifest to render the seats by\');',
  '  const manifestText = bytesOf(MANIFEST_PATH, manifestEntry.oid).toString(\'utf8\');',
  '  let render;',
  '  try {',
  '    render = renderedSeats({',
  '      manifest: parseManifest(manifestText, MANIFEST_PATH),',
  '      settingsText: texts[1],',
  '      read: (path) => {',
  '        const entry = entryAt(parent, path);',
  '        if (!entry || !REGULAR_MODES.includes(entry.mode)) throw new Error(`${path} is not a regular file at the parent commit`);',
  '        return { data: blobOf(entry.oid), mode: entry.mode };',
  '      },',
  '    });',
  '  } catch {',
  '    return refused(\'its seats cannot be rendered over the parent commit\');',
  '  }',
  '  const expected = new Map(render.files);',
  '  if (render.manifestText !== manifestText) expected.set(MANIFEST_PATH, { data: Buffer.from(render.manifestText), mode: \'100644\' });',
  '  const others = paths.filter((path) => path !== SETTINGS_PATH);',
  '  return [...new Set([...others, ...expected.keys()])].flatMap((path) => {',
  '    const want = expected.get(path);',
  '    const entry = others.includes(path) ? entryAt(commit, path) : undefined;',
  '    if (want && entry && entry.mode === want.mode && entry.oid === blobId(want.data, entry.oid.length)) return [];',
  '    return [{ path, reason: want ? \'not the seat or manifest the settings render\' : \'beside the settings file, a path the settings do not render\' }];',
  '  });',
  '}',
  '',
  'export function runDirectDocsGate(remoteSha, localSha, excludedDocuments = [], { git, manifestPaths }) {',
  '  try {',
  '    const objectId = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i;',
  '    if (!objectId.test(remoteSha) || !objectId.test(localSha) || remoteSha.length !== localSha.length) {',
  '      throw new Error(\'two full hexadecimal object IDs of matching length are required\');',
  '    }',
  '    if (/^0+$/.test(remoteSha)) throw new Error(\'creating main is never a direct push\');',
  '    if (/^0+$/.test(localSha)) throw new Error(\'deleting main is never a direct push\');',
  '    if (remoteSha.toLowerCase() === localSha.toLowerCase()) throw new Error(\'the push carries no new commits\');',
  '    if (!Array.isArray(manifestPaths) || !manifestPaths.every(normalPath)) throw new Error(\'malformed manifest paths\');',
  '    if (!Array.isArray(excludedDocuments) || !excludedDocuments.every(normalPath)) throw new Error(\'malformed linked instruction paths\');',
  '    // A read of `bytes` asks the runner for the output as a Buffer rather than UTF-8 text.',
  '    const readGit = (args, refusal, bytes = false) => {',
  '      const result = git([\'--no-replace-objects\', ...args], bytes);',
  '      if (result.status !== 0 || result.error || result.signal || (bytes ? !Buffer.isBuffer(result.stdout) : typeof result.stdout !== \'string\')) {',
  '        throw new Error(`${refusal}: ${result.error?.message || result.stderr?.trim() || result.signal || `Git exit ${result.status}`}`);',
  '      }',
  '      return result.stdout;',
  '    };',
  '    const entryAt = (commit, path) => {',
  '      const output = readGit([\'ls-tree\', \'-z\', \'--full-tree\', commit, \'--\', path], \'reading a tree entry failed\');',
  '      if (!output) return undefined;',
  '      const [, mode, oid, listed] = output.match(/^(\\d{6}) \\w+ ([0-9a-f]+)\\t([^\\0]*)\\0$/) ?? [];',
  '      if (listed !== path || oid.length !== localSha.length) throw new Error(\'malformed or truncated tree entry listing\');',
  '      return { mode, oid };',
  '    };',
  '    // Git\'s output reaches this gate as UTF-8 text, so bytes are exact only where they hash back to their object ID.',
  '    const bytesOf = (path, oid) => {',
  '      const data = Buffer.from(readGit([\'cat-file\', \'blob\', oid], \'reading a file failed\'), \'utf8\');',
  '      if (blobId(data, oid.length) !== oid) throw new Error(`${path} is not UTF-8 text, so it cannot be compared byte for byte`);',
  '      return data;',
  '    };',
  '    const blobOf = (oid) => readGit([\'cat-file\', \'blob\', oid], \'reading a file failed\', true);',
  '    readGit([\'merge-base\', \'--is-ancestor\', remoteSha, localSha], \'the push is not a fast-forward of main or Git could not check it\');',
  '    const listing = readGit([\'rev-list\', \'--parents\', `${remoteSha}..${localSha}`], \'listing pushed commits failed\');',
  '    if (!listing) throw new Error(\'the push carries no new commits\');',
  '    if (!listing.endsWith(\'\\n\')) throw new Error(\'malformed or truncated pushed commit listing\');',
  '    const commits = listing.slice(0, -1).split(\'\\n\').map((line) => line.split(\' \'));',
  '    if (commits.some((row) => row.length < 2 || row.some((id) => !objectId.test(id) || id.length !== localSha.length))) {',
  '      throw new Error(\'malformed pushed commit or parent object IDs\');',
  '    }',
  '    let changed = false;',
  '    for (const [commit, ...parents] of commits) {',
  '      // A merge may restore code from its first parent while rolling back another parent.',
  '      for (const parent of parents) {',
  '        const output = readGit([\'diff-tree\', \'--no-commit-id\', \'--name-only\', \'-r\', \'-z\', \'--no-renames\', \'--ignore-submodules=none\', parent, commit, \'--\'], \'listing changed paths failed\');',
  '        if (output && !output.endsWith(\'\\0\')) throw new Error(\'malformed or truncated changed path listing\');',
  '        const paths = output ? output.slice(0, -1).split(\'\\0\') : [];',
  '        if (paths.some((path) => !path)) throw new Error(\'malformed changed path listing\');',
  '        const refusals = paths.includes(SETTINGS_PATH)',
  '          ? settingsSaveRefusals(paths, parent, commit, { entryAt, bytesOf, blobOf })',
  '          : docsRouteRefusals(paths, manifestPaths, excludedDocuments);',
  '        if (refusals.length) throw new Error(refusals.map(({ path, reason }) => `refused ${JSON.stringify(path)}: ${reason}`).join(\'\\n\'));',
  '        changed ||= paths.length > 0;',
  '      }',
  '    }',
  '    if (!changed) throw new Error(\'the push carries no documentation change\');',
  '    const treeAt = (revision) => {',
  '      const output = readGit([\'rev-parse\', \'--verify\', revision], \'reading a tree failed\');',
  '      if (!output.endsWith(\'\\n\') || !objectId.test(output.slice(0, -1)) || output.length !== localSha.length + 1) {',
  '        throw new Error(\'malformed or truncated tree object ID\');',
  '      }',
  '      return output;',
  '    };',
  '    if (treeAt(`${localSha}^{tree}`) !== treeAt(\'HEAD^{tree}\')) throw new Error(\'the pushed commit is not the checked-out content\');',
  '    readGit([\'diff\', \'--quiet\', \'--ignore-submodules=none\', \'--\'], \'the working tree has uncommitted changes or Git could not check it\');',
  '    readGit([\'diff\', \'--cached\', \'--quiet\', \'--ignore-submodules=none\', \'--\'], \'the index has uncommitted changes or Git could not check it\');',
  '    return { status: 0, diagnostics: [] };',
  '  } catch (error) {',
  '    return { status: 1, diagnostics: [`docs-route: ${/** @type {Error} */ (error).message}; use the pull request route.`] };',
  '  }',
  '}',
  '',
  'if (import.meta.main) {',
  '  try {',
  '    const [remoteSha, localSha, ...excludedDocuments] = process.argv.slice(2);',
  '    const manifestPaths = readManifest(process.cwd()).entries.map(({ path }) => path);',
  '    const result = runDirectDocsGate(remoteSha, localSha, excludedDocuments, {',
  '      git: (args, bytes) => (bytes ? spawnSync(\'git\', args) : spawnSync(\'git\', args, { encoding: \'utf8\' })),',
  '      manifestPaths,',
  '    });',
  '    for (const diagnostic of result.diagnostics) console.error(diagnostic);',
  '    process.exitCode = result.status;',
  '  } catch (error) {',
  '    console.error(`docs-route: ${/** @type {Error} */ (error).message}; use the pull request route.`);',
  '    process.exitCode = 1;',
  '  }',
  '}',
].join('\n') + '\n';
const pathsOf = (items) => items.map((item) => item.path);

// The parser closeout cleanup loads, by the paths this repository's manifest lists, so an install proves what every
// consumer receives.
const REPOSITORY = fileURLToPath(new URL('../..', import.meta.url));
const PARSER = '.agents/upstream/squirrelchat-smol-toml';
const PARSER_FILES = Object.fromEntries(readManifest(REPOSITORY).entries
  .filter(({ path }) => path.startsWith(`${PARSER}/`)).map(({ path }) => [path, readFileSync(join(REPOSITORY, path))]));
const ROOT_KEY = 'git-worktree-root';
const SETTING = `[desktop]\n${ROOT_KEY} = "/srv/worktrees"\n`;
const loadParser = (target) => createRequire(import.meta.url)(join(target, PARSER, 'dist/index.cjs'));

// Two installs, because require caches a module it has loaded.
test('ANTI-REGRESSION: an install delivers a TOML parser that loads in a CommonJS repository, and fails to load once its file is missing', async (t) => {
  const loaded = fixture(t, PARSER_FILES);
  await install(loaded, answersFor());
  write(loaded.target, 'package.json', '{"type":"commonjs"}\n');
  assert.equal(loadParser(loaded.target).parse(SETTING).desktop[ROOT_KEY], '/srv/worktrees');
  const missing = fixture(t, PARSER_FILES);
  await install(missing, answersFor());
  rmSync(join(missing.target, PARSER, 'dist/index.cjs'));
  const path = `${PARSER}/dist/index.cjs`;
  assert.deepEqual(verifyManifest(missing.target), [{ path, expected: missing.manifest.entries.find((entry) => entry.path === path).sha256, actual: 'missing' }]);
  assert.throws(() => loadParser(missing.target), { code: 'MODULE_NOT_FOUND' });
});

const check = ({ source, manifest, target, env }, answers) => preflight({ source, manifest, target, answers, env });

// What the command plans for a target the preflight accepts.
function plan(fx, answers) {
  const { refusals, state } = check(fx, answers);
  assert.deepEqual(refusals, []);
  return renderInstall({ source: fx.source, manifest: fx.manifest, target: fx.target, answers: state.answers, board: BOARD, state });
}

// Installs into a target the preflight accepts and returns what was written.
async function install(fx, answers) {
  const { refusals, state } = check(fx, answers);
  assert.deepEqual(refusals, []);
  const { writes } = renderInstall({ source: fx.source, manifest: fx.manifest, target: fx.target, answers: state.answers, board: BOARD, state });
  await applyInstall({ target: fx.target, manifest: fx.manifest, writes, state, env: fx.env });
  return writes;
}

// The mode the index of the target records for a path, or nothing where the index does not hold it.
function indexMode(fx, path) {
  const run = spawnSync('git', ['-C', fx.target, 'ls-files', '--stage', '--', path], { encoding: 'utf8', env: fx.env });
  assert.equal(run.status, 0, run.stderr);
  return run.stdout.split(' ')[0];
}

// Every folder, file and link beneath `root`, the `.git` folder included: each file as its mode and the fingerprint of
// its bytes, so a write that leaves the size and the time alone still shows, and each link as where it points.
function treeDigest(root) {
  const digest = {};
  const walk = (folder, prefix) => {
    for (const name of readdirSync(folder).sort()) {
      const full = join(folder, name);
      const stat = lstatSync(full);
      if (stat.isDirectory()) {
        digest[`${prefix}${name}/`] = 'a folder';
        walk(full, `${prefix}${name}/`);
      } else if (stat.isSymbolicLink()) {
        digest[`${prefix}${name}`] = `a link to ${readlinkSync(full)}`;
      } else {
        digest[`${prefix}${name}`] = `${stat.mode.toString(8)} ${createHash('sha256').update(readFileSync(full)).digest('hex')}`;
      }
    }
  };
  walk(root, '');
  return digest;
}

// Runs `run` with `plant` done at the first look applyInstall takes at `full`, the one just before it is put live there.
async function plantedAtPublication(t, full, plant, run) {
  const lstat = fs.lstatSync;
  let planted = false;
  const looking = t.mock.method(fs, 'lstatSync', (/** @type {Parameters<typeof lstat>} */ ...args) => {
    if (!planted && args[0] === full) {
      planted = true;
      plant();
    }
    return lstat(...args);
  });
  syncBuiltinESMExports();
  try {
    await run();
  } finally {
    looking.mock.restore();
    syncBuiltinESMExports();
  }
  assert.ok(planted, `${full} was planted before its publication`);
}

// Runs a case against a target that holds no manifest and against one already installed with `base`: a rule about a
// file must give the same outcome whichever run meets the file.
async function inBothStates(t, base, run) {
  for (const installed of [false, true]) {
    const fx = fixture(t);
    if (installed) await install(fx, base);
    await run(fx, installed ? 'a target already installed' : 'a target that holds no manifest');
  }
}

// One refusal, which begins with the path it is about.
function assertRefused(refusals, path, pattern, what) {
  assert.equal(refusals.length, 1, `${what}: ${JSON.stringify(refusals)}`);
  assert.ok(refusals[0].startsWith(`${path}: `), `${what}: ${refusals[0]}`);
  assert.match(refusals[0], pattern, what);
}

test('init refuses a copy of the workflow whose bytes differ from its own manifest, naming each file', (t) => {
  const { source, manifest } = fixture(t);
  const differing = () => manifest.entries.filter((entry) => entryState(source, { ...entry, path: sourcePath(entry.path) }, null).value !== entry.sha256).map((entry) => entry.path);

  // A disk that keeps no executable bit, as on Windows, reports the executable file as not executable, which the manifest
  // records as executable.
  const bitOnDisk = (statSync(join(source, sourcePath(EXECUTABLE))).mode & 0o100) !== 0;
  assert.deepEqual(verifyManifest(join(source, 'src'), manifest), bitOnDisk ? [] : [{ path: EXECUTABLE, expected: 'executable', actual: 'not executable' }]);
  assert.deepEqual(proveSource(source), readManifest(source));
  assert.deepEqual(proveSource(source).entries, manifest.entries);
  assert.equal(manifest.entries.find((entry) => entry.path === EXECUTABLE).executable, true);

  // A copy on a file system that keeps no modes: the executable bit is the manifest's to say, so it still proves.
  chmodSync(join(source, sourcePath(EXECUTABLE)), 0o644);
  assert.deepEqual(proveSource(source).entries, manifest.entries);

  writeFileSync(join(source, 'src/docs/AI-WORKFLOW.md'), '# The workflow\n\nHow a job runs, with one line added.\n');
  rmSync(join(source, 'src/.codex/hooks.json'));
  assert.deepEqual(differing(), ['docs/AI-WORKFLOW.md', '.codex/hooks.json']);
  assert.throws(
    () => proveSource(source),
    (err) => /** @type {Error} */ (err).message.includes('src/docs/AI-WORKFLOW.md')
      && /** @type {Error} */ (err).message.includes('src/.codex/hooks.json (missing)')
      && !/** @type {Error} */ (err).message.includes('CLAUDE.md')
      && !/** @type {Error} */ (err).message.includes(EXECUTABLE)
      && !/** @type {Error} */ (err).message.includes('scripts/sweep-scope-check.mjs')
      && /nothing was installed/.test(/** @type {Error} */ (err).message),
  );
});

test('readConfiguredBoard reads the default generated profile without running it and refuses unrecognized bytes, a module with a side effect included', (t) => {
  const fx = fixture(t);
  const { base, target } = fx;
  const board = { owner: 'octocat', ownerType: 'user', repository: 'widgets' };
  const starter = starterBoardConfig({ ...board, project: 7 });
  const read = () => readConfiguredBoard(target, board);
  const refuses = (text, what) => {
    write(target, BOARD_CONFIG, text);
    assert.throws(
      read,
      (err) => /** @type {Error} */ (err).message.includes(BOARD_CONFIG)
        && /** @type {Error} */ (err).message.includes('octocat/widgets as a personal account')
        && /Nothing was run and nothing was written\./.test(/** @type {Error} */ (err).message)
        && /Move the file aside and run again naming its project number\./.test(/** @type {Error} */ (err).message),
      what,
    );
  };

  assert.equal(read(), undefined);

  write(target, BOARD_CONFIG, starter);
  assert.deepEqual(read(), { ...board, project: 7 });

  // The preflight holds the answers to the number the file names.
  const agreeing = check(fx, answersFor());
  assert.deepEqual(agreeing.refusals, []);
  assert.deepEqual(agreeing.state.configuredBoard, { ...board, project: 7 });
  assert.deepEqual(check(fx, answersFor({ board: { ...BOARD, project: 9 } })).refusals, [
    `${BOARD_CONFIG}: it names project 7, and the answers name project 9. Nothing was written. Answer with the number the file holds, or move the file aside, and run again.`,
  ]);
  assert.equal(readFileSync(join(target, BOARD_CONFIG), 'utf8'), starter);

  refuses(starter.replace('\nexport const BOARD_OWNER =', '\n// Ours.\nexport const BOARD_OWNER ='), 'one comment line added');
  refuses(`${starter}// Ours.\n`, 'one comment line added at the end');

  const marker = join(base, 'marker');
  refuses(`import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(marker)}, 'ran');\n${starter}`, 'a module with a side effect');
  assert.equal(existsSync(marker), false, 'the module was run');

  refuses(
    'export const BOARD_OWNER = "octocat";\nexport const BOARD_OWNER_TYPE = "user";\nexport const BOARD_PROJECT_NUMBER = 7;\nexport const BOARD_REPOSITORY = "widgets";\n',
    'only the four identity values',
  );
  refuses(starterBoardConfig({ ...board, owner: 'hubot', project: 7 }), 'written for another owner');
  refuses(starterBoardConfig({ ...board, ownerType: 'organization', project: 7 }), 'written for the same login as an organisation');

  const numbered = (digits) => starter.replace('BOARD_PROJECT_NUMBER = 7;', `BOARD_PROJECT_NUMBER = ${digits};`);
  refuses(numbered('07'), 'a leading zero');
  refuses(numbered('0'), 'zero');
  refuses(numbered('9007199254740993'), 'not a safe integer');
  refuses(numbered('7; process.exit(1)'), 'a statement after the number');

  write(target, BOARD_CONFIG, numbered('9007199254740991'));
  assert.deepEqual(read(), { ...board, project: 9007199254740991 });
});

// new behaviour: the oracle is card 348's third criterion and the plan's message for this reader. The bytes are the
// linear and markdown starters the generator before the retirement wrote for octocat/widgets (linear with team ENG).
test('init refuses a board-config the old generator wrote for a retired tracker, naming the archive tag, and writes nothing', async (t) => {
  const OLD_LINEAR_STARTER = "// board-config.mjs: the one home for every board value the board reader and writers use. Written by fabraik init.\n\nexport const BOARD_OWNER = \"octocat\";\nexport const BOARD_OWNER_TYPE = \"user\";\nexport const BOARD_PROJECT_NUMBER = null;\nexport const BOARD_REPOSITORY = \"widgets\";\n\nexport const STATUS_OPTIONS = [\"Backlog\",\"Ready\",\"In progress\",\"Awaiting push\",\"In review\",\"Done\"];\nexport const PICKABLE_STATUSES = [\"Backlog\",\"Ready\"];\nexport const WAIT_STATUSES = [\"Awaiting push\"];\nexport const TERMINAL_STATUSES = [\"Done\"];\n\nexport const ROUTING_FIELD = null;\nexport const ROUTING_OPTIONS = [];\nexport const PARKED_LANE = null;\nexport const KIND_LABELS = {\"epic\":\"epic\",\"feature\":\"enhancement\",\"task\":\"task\",\"bug\":\"bug\",\"docs\":\"documentation\"};\n// Cards are Linear issues of one team; docs/LINEAR-CARDS.md says how each card step works.\nexport const TRACKER = \"linear\";\nexport const LINEAR_TEAM = \"ENG\";\nexport const LINEAR_STATES = {\"Backlog\":\"Backlog\",\"Ready\":\"Todo\",\"In progress\":\"In Progress\",\"Awaiting push\":\"Awaiting Push\",\"In review\":\"In Review\",\"Done\":\"Done\"};\n";
  const OLD_MARKDOWN_STARTER = "// board-config.mjs: the one home for every board value the board reader and writers use. Written by fabraik init.\n\nexport const BOARD_OWNER = \"octocat\";\nexport const BOARD_OWNER_TYPE = \"user\";\nexport const BOARD_PROJECT_NUMBER = null;\nexport const BOARD_REPOSITORY = \"widgets\";\n\nexport const STATUS_OPTIONS = [\"Backlog\",\"Ready\",\"In progress\",\"Awaiting push\",\"In review\",\"Done\"];\nexport const PICKABLE_STATUSES = [\"Backlog\",\"Ready\"];\nexport const WAIT_STATUSES = [\"Awaiting push\"];\nexport const TERMINAL_STATUSES = [\"Done\"];\n\nexport const ROUTING_FIELD = \"Workstream\";\nexport const ROUTING_OPTIONS = [\"Go-to-market\",\"Product\",\"Platform\"];\nexport const PARKED_LANE = null;\nexport const KIND_LABELS = {\"epic\":\"epic\",\"feature\":\"enhancement\",\"task\":\"task\",\"bug\":\"bug\",\"docs\":\"documentation\"};\n// Cards are markdown files under .agents/cards; docs/MARKDOWN-CARDS.md says how each card step works.\nexport const TRACKER = \"markdown\";\n";
  for (const [tracker, starter] of [['linear', OLD_LINEAR_STARTER], ['markdown', OLD_MARKDOWN_STARTER]]) {
    const fx = fixture(t);
    write(fx.target, BOARD_CONFIG, starter);
    const before = treeDigest(fx.target);

    const { code, lines, calls } = await command(fx, answersFor(), []);

    assert.equal(code, 1, JSON.stringify(lines));
    assert.ok(lines.includes(`${BOARD_CONFIG}: TRACKER "${tracker}" is retired; GitHub Projects is the only supported tracker, and the retired trackers are kept in Fabraik's Git tag archive/multi-tracker-2026-12. Nothing was run and nothing was written.`), `${tracker} ${JSON.stringify(lines)}`);
    assert.deepEqual(calls, []);
    assert.deepEqual(treeDigest(fx.target), before);
  }
});

test('init never overwrites a different file at a shared path: it names every such path and plans no write', (t) => {
  const fx = fixture(t);
  const answers = answersFor();
  const fingerprint = (path) => fx.manifest.entries.find((entry) => entry.path === path).sha256;

  assert.deepEqual(pathsOf(check(fx, answers).state.sharedWrites), ['docs/AI-WORKFLOW.md', EXECUTABLE, 'CLAUDE.md', GUARD_SKILL]);

  // Different bytes at one shared path, and the right bytes under the wrong mode at another.
  write(fx.target, 'docs/AI-WORKFLOW.md', '# Our own guide\n');
  write(fx.target, EXECUTABLE, SHARED_FILES[EXECUTABLE]);
  const { refusals, state } = check(fx, answers);

  assert.equal(refusals.length, 2, JSON.stringify(refusals));
  assert.ok(refusals[0].startsWith('docs/AI-WORKFLOW.md: '), refusals[0]);
  assert.ok(refusals[0].includes(fingerprint('docs/AI-WORKFLOW.md')), refusals[0]);
  // A checkout that takes no file mode from the disk holds the right bytes at an unindexed path as written and not yet
  // indexed, which it answers with the advice to record the mode rather than with a refusal of the path.
  if (honoursFileModes(fx.target)) {
    assert.ok(refusals[1].startsWith(`${EXECUTABLE}: `), refusals[1]);
    assert.match(refusals[1], /expected executable, found not executable/);
  } else {
    assert.match(refusals[1], /^These files hold the bytes of this install and are not recorded as executable: \.githooks\/pre-push\. .*core\.fileMode is false.* git update-index --add --chmod=\+x -- "\.githooks\/pre-push"$/);
  }
  assert.deepEqual(pathsOf(state.sharedWrites), ['CLAUDE.md', GUARD_SKILL]);
  assert.equal(read(fx.target, 'docs/AI-WORKFLOW.md'), '# Our own guide\n');
});

test('init refuses a CLAUDE.md that is not the shared one, whether Claude Code is among the runtimes or not, and says to move its content into AGENTS.md', (t) => {
  const cases = /** @type {[string[], RegExp][]} */ ([
    [['claude'], /The CLAUDE\.md this install writes loads AGENTS\.md\.$/],
    [['codex'], /An install without Claude Code holds no CLAUDE\.md\.$/],
  ]);
  for (const [runtimes, ending] of cases) {
    const fx = fixture(t);
    write(fx.target, 'CLAUDE.md', '# Our notes for Claude\n');
    const { refusals, state } = check(fx, answersFor({ runtimes }));

    assertRefused(refusals, 'CLAUDE.md', /Move the content of that file into AGENTS\.md, remove the file and run again\./, runtimes[0]);
    assert.match(refusals[0], ending);
    assert.ok(!pathsOf(state.sharedWrites).includes('CLAUDE.md'), runtimes[0]);
    assert.equal(read(fx.target, 'CLAUDE.md'), '# Our notes for Claude\n');
  }
});

test('init writes nothing at a path the answers leave out, and refuses a target that holds something there', (t) => {
  const fx = fixture(t);
  const answers = answersFor();
  const left = ['.codex/hooks.json', 'scripts/sweep-scope-check.mjs'];

  const written = pathsOf(plan(fx, answers).writes);
  assert.deepEqual(written.filter((path) => path.startsWith('.codex/') || left.includes(path)), []);
  for (const path of ['docs/AI-WORKFLOW.md', EXECUTABLE, 'CLAUDE.md', GUARD_SKILL]) assert.ok(written.includes(path), path);

  // The shared bytes themselves are refused at a path this install leaves out.
  for (const path of left) write(fx.target, path, SHARED_FILES[path]);
  const { refusals, state } = check(fx, answers);
  assert.equal(refusals.length, 2, JSON.stringify(refusals));
  assert.ok(refusals[0].startsWith('.codex/hooks.json: ') && /absent/.test(refusals[0]), refusals[0]);
  assert.ok(refusals[1].startsWith('scripts/sweep-scope-check.mjs: ') && /absent/.test(refusals[1]), refusals[1]);
  assert.deepEqual(pathsOf(state.sharedWrites), ['docs/AI-WORKFLOW.md', EXECUTABLE, 'CLAUDE.md', GUARD_SKILL]);
});

test('init refuses a target that already holds a different manifest', (t) => {
  const fx = fixture(t);
  const answers = answersFor();
  const holds = (manifest) => {
    const text = JSON.stringify(manifest);
    write(fx.target, MANIFEST_PATH, text);
    return text;
  };
  const refuses = (manifest, what) => {
    const text = holds(manifest);
    assertRefused(check(fx, answers).refusals, MANIFEST_PATH, /differs from the one this copy installs/, what);
    assert.equal(read(fx.target, MANIFEST_PATH), text, what);
  };

  refuses({ ...fx.manifest, canonical: 'someone/else' }, 'another canonical repository');
  refuses({ ...fx.manifest, entries: fx.manifest.entries.slice(0, -1) }, 'one entry fewer');
  refuses({ ...fx.manifest, entries: fx.manifest.entries.map((entry) => (entry.path === 'CLAUDE.md' ? { ...entry, sha256: 'a'.repeat(64) } : entry)) }, 'another fingerprint');

  // The same canonical repository and entries, in the target's own formatting, is left untouched.
  const text = holds(fx.manifest);
  const written = pathsOf(plan(fx, answers).writes);
  assert.ok(!written.includes(MANIFEST_PATH));
  assert.ok(written.includes('CLAUDE.md'));
  assert.equal(read(fx.target, MANIFEST_PATH), text);
});

test('after an install the target passes the installed manifest check, and a plan that leaves a shared file out is refused and restored', async (t) => {
  const answers = answersFor();
  const whole = fixture(t);
  const writes = await install(whole, answers);
  assert.deepEqual(verifyManifest(whole.target), []);
  for (const { path, data } of writes) assert.ok(readFileSync(join(whole.target, path)).equals(Buffer.from(data)), path);
  if (honoursFileModes(whole.target)) assert.equal(statSync(join(whole.target, EXECUTABLE)).mode & 0o777, 0o755);
  else assert.equal(indexMode(whole, EXECUTABLE), '100755');

  const LEFT_OUT = 'docs/AI-WORKFLOW.md';
  const short = fixture(t);
  const { state } = check(short, answers);
  const planned = renderInstall({ source: short.source, manifest: short.manifest, target: short.target, answers, board: BOARD, state }).writes;
  const partial = planned.filter(({ path }) => path !== LEFT_OUT);
  assert.equal(partial.length, planned.length - 1);
  const missing = [{ path: LEFT_OUT, expected: short.manifest.entries.find((entry) => entry.path === LEFT_OUT).sha256, actual: 'missing' }];
  const before = treeDigest(short.target);
  await assert.rejects(applyInstall({ target: short.target, manifest: short.manifest, writes: partial, state, env: short.env }), (/** @type {InstallError} */ err) => err.restored === true && err.message.includes(`${LEFT_OUT}: expected ${missing[0].expected}, found missing`));
  assert.deepEqual(treeDigest(short.target), before);
});

test('applyInstall refuses a link that appeared at a path after the preflight and writes nothing through it', { skip: !FILE_SYMLINKS && 'this machine cannot create a file symlink' }, async (t) => {
  const answers = answersFor();
  const LINKED = 'GLOSSARY.md';
  const OUTSIDE = 'outside.txt';
  const KEPT = 'bytes that belong to someone else\n';
  for (const [name, outsideText] of /** @type {[string, string | undefined][]} */ ([['a link to a file outside the target', KEPT], ['a dangling link', undefined]])) {
    const fx = fixture(t);
    const outside = join(fx.base, OUTSIDE);
    if (outsideText !== undefined) writeFileSync(outside, outsideText);
    const { refusals, state } = check(fx, answers);
    assert.deepEqual(refusals, []);
    const { writes } = renderInstall({ source: fx.source, manifest: fx.manifest, target: fx.target, answers, board: BOARD, state });
    const before = pathsOf(writes).slice(0, pathsOf(writes).indexOf(LINKED));
    assert.ok(before.length > 0, 'a path is written before the link');

    await plantedAtPublication(t, join(fx.target, LINKED), () => symlinkSync(outside, join(fx.target, LINKED), 'file'), () => assert.rejects(
      applyInstall({ target: fx.target, manifest: fx.manifest, writes, state, env: fx.env }),
      (err) => {
        const thrown = /** @type {InstallError} */ (err);
        assert.equal(thrown.restored, true, name);
        assert.equal(thrown.message, `The install was refused and the previous files were restored: ${LINKED} is a symlink that appeared since the preflight, so nothing was written through it; remove the link.`);
        return true;
      },
      name,
    ));
    assert.ok(lstatSync(join(fx.target, LINKED)).isSymbolicLink(), name);
    if (outsideText === undefined) assert.equal(existsSync(outside), false, name);
    else assert.equal(readFileSync(outside, 'utf8'), outsideText, name);
  }
});

test('install refuses a manifest that appeared after the preflight and never takes it as its receipt', async (t) => {
  const answers = answersFor();
  const fx = fixture(t);
  const { refusals, state } = check(fx, answers);
  assert.deepEqual(refusals, []);
  const THEIRS = `${JSON.stringify({ canonical: fx.manifest.canonical, entries: fx.manifest.entries.slice(0, 1) }, null, 2)}\n`;
  write(fx.target, MANIFEST_PATH, THEIRS);
  const before = treeDigest(fx.target);
  const { writes } = renderInstall({ source: fx.source, manifest: fx.manifest, target: fx.target, answers, board: BOARD, state });
  assert.ok(pathsOf(writes).includes(MANIFEST_PATH));

  await assert.rejects(
    applyInstall({ target: fx.target, manifest: fx.manifest, writes, state, env: fx.env }),
    (err) => {
      const thrown = /** @type {InstallError} */ (err);
      assert.equal(thrown.restored, true);
      assert.ok(thrown.message.startsWith(`The install was refused and the previous files were restored: ${MANIFEST_PATH} appeared since the preflight, so it was not overwritten`), thrown.message);
      return true;
    },
  );
  assert.equal(read(fx.target, MANIFEST_PATH), THEIRS);
  assert.deepEqual(treeDigest(fx.target), before);
});

test('install refuses a manifest replaced after the preflight and never takes it as its receipt', async (t) => {
  const answers = answersFor();
  const fx = fixture(t);
  const OURS = `${JSON.stringify({ canonical: fx.manifest.canonical, entries: fx.manifest.entries }, null, 2)}\n`;
  write(fx.target, MANIFEST_PATH, OURS);
  const { refusals, state } = check(fx, answers);
  assert.deepEqual(refusals, []);
  assert.equal(state.manifestHeld, true);
  const THEIRS = `${OURS}\n`;
  write(fx.target, MANIFEST_PATH, THEIRS);
  const before = treeDigest(fx.target);
  const { writes } = renderInstall({ source: fx.source, manifest: fx.manifest, target: fx.target, answers, board: BOARD, state });
  assert.ok(writes.length > 0);
  assert.equal(pathsOf(writes).includes(MANIFEST_PATH), false);

  await assert.rejects(
    applyInstall({ target: fx.target, manifest: fx.manifest, writes, state, env: fx.env }),
    (err) => {
      const thrown = /** @type {InstallError} */ (err);
      assert.equal(thrown.restored, true);
      assert.ok(thrown.message.includes(`${MANIFEST_PATH}: the installed manifest differs from the planned receipt`), thrown.message);
      return true;
    },
  );
  assert.equal(read(fx.target, MANIFEST_PATH), THEIRS);
  assert.deepEqual(treeDigest(fx.target), before);
});

// Runs `run` with each hard link applyInstall makes into the target itself recorded, outside its activation folder;
// `plant`, where given, is done at the first such link, before it is made. Returns the paths linked.
async function linkedLive(t, run, plant) {
  const link = fs.linkSync;
  const live = [];
  const linking = t.mock.method(fs, 'linkSync', (/** @type {Parameters<typeof link>} */ ...args) => {
    if (!String(args[1]).includes('.fabraik-activation-')) {
      if (live.length === 0) plant?.();
      live.push(String(args[1]));
    }
    return link(...args);
  });
  syncBuiltinESMExports();
  try {
    await run();
  } finally {
    linking.mock.restore();
    syncBuiltinESMExports();
  }
  return live;
}

// An installed target missing only GLOSSARY.md, and the plan that puts it back, which writes nothing under `.agents`
// or `.githooks`.
async function glossaryOnly(t, answers) {
  const fx = fixture(t);
  await install(fx, answers);
  rmSync(join(fx.target, 'GLOSSARY.md'));
  const { refusals, state } = check(fx, answers);
  assert.deepEqual(refusals, []);
  const { writes } = renderInstall({ source: fx.source, manifest: fx.manifest, target: fx.target, answers, board: BOARD, state });
  assert.ok(pathsOf(writes).includes('GLOSSARY.md'));
  assert.deepEqual(pathsOf(writes).filter((path) => path.startsWith('.agents/') || path.startsWith('.githooks/')), []);
  return { fx, state, writes };
}

const folderLink = (from, to) => symlinkSync(from, to, process.platform === 'win32' ? 'junction' : 'dir');

// new behaviour: the oracle is the tree as it stood once the receipt became a link, and the plan's refusal of a receipt
// that is not a regular file.
test('install refuses a receipt replaced after the preflight by a symlink to the same bytes, before any live change', { skip: !FILE_SYMLINKS && 'this machine cannot create a file symlink' }, async (t) => {
  const answers = answersFor();
  const fx = fixture(t);
  const OURS = `${JSON.stringify({ canonical: fx.manifest.canonical, entries: fx.manifest.entries }, null, 2)}\n`;
  write(fx.target, MANIFEST_PATH, OURS);
  const { refusals, state } = check(fx, answers);
  assert.deepEqual(refusals, []);
  assert.equal(state.manifestHeld, true);
  const { writes } = renderInstall({ source: fx.source, manifest: fx.manifest, target: fx.target, answers, board: BOARD, state });
  assert.equal(pathsOf(writes).includes(MANIFEST_PATH), false);
  const moved = join(fx.base, 'manifest.json');
  fs.renameSync(join(fx.target, MANIFEST_PATH), moved);
  symlinkSync(moved, join(fx.target, MANIFEST_PATH), 'file');
  const before = treeDigest(fx.target);

  let thrown;
  const live = await linkedLive(t, async () => {
    thrown = /** @type {InstallError | undefined} */ (await applyInstall({ target: fx.target, manifest: fx.manifest, writes, state, env: fx.env }).then(() => undefined, (error) => error));
  });
  assert.deepEqual(live, []);
  assert.ok(thrown, 'the install must be refused');
  assert.equal(thrown.restored, true, thrown.message);
  assert.ok(thrown.message.includes(`${MANIFEST_PATH} is not a regular file (a symlink)`), thrown.message);
  assert.deepEqual(treeDigest(fx.target), before);
  assert.equal(readFileSync(moved, 'utf8'), OURS);
});

// new behaviour: the oracle is the tree as it stood before the run, with the receipt the link the wrapper put there.
test('install rolls back where its receipt became a symlink to the same bytes during publication, and leaves the link', { skip: !FILE_SYMLINKS && 'this machine cannot create a file symlink' }, async (t) => {
  const answers = answersFor();
  const fx = fixture(t);
  const OURS = `${JSON.stringify({ canonical: fx.manifest.canonical, entries: fx.manifest.entries }, null, 2)}\n`;
  write(fx.target, MANIFEST_PATH, OURS);
  const { refusals, state } = check(fx, answers);
  assert.deepEqual(refusals, []);
  assert.equal(state.manifestHeld, true);
  const { writes } = renderInstall({ source: fx.source, manifest: fx.manifest, target: fx.target, answers, board: BOARD, state });
  assert.equal(pathsOf(writes).includes(MANIFEST_PATH), false);
  const before = treeDigest(fx.target);
  const moved = join(fx.base, 'manifest.json');

  const live = await linkedLive(t, () => assert.rejects(
    applyInstall({ target: fx.target, manifest: fx.manifest, writes, state, env: fx.env }),
    (err) => {
      const thrown = /** @type {InstallError} */ (err);
      assert.equal(thrown.restored, true, thrown.message);
      assert.ok(thrown.message.includes(`${MANIFEST_PATH} is not a regular file (a symlink)`), thrown.message);
      return true;
    },
  ), () => {
    fs.renameSync(join(fx.target, MANIFEST_PATH), moved);
    symlinkSync(moved, join(fx.target, MANIFEST_PATH), 'file');
  });
  assert.ok(live.length > 0, 'the wrapper must link the receipt at the first publication');
  assert.equal(readlinkSync(join(fx.target, MANIFEST_PATH)), moved);
  assert.equal(readFileSync(moved, 'utf8'), OURS);
  assert.deepEqual(treeDigest(fx.target), { ...before, [MANIFEST_PATH]: `a link to ${moved}` });
});

// new behaviour: the oracle is the tree as it stood once the receipt's folder became a link, which no publication may
// precede.
test('install refuses a receipt whose folder became a link to the same bytes after the preflight, before any live change', async (t) => {
  const answers = answersFor();
  const { fx, state, writes } = await glossaryOnly(t, answers);
  const moved = join(fx.base, 'agents-moved');
  fs.renameSync(join(fx.target, '.agents'), moved);
  folderLink(moved, join(fx.target, '.agents'));
  const before = treeDigest(fx.target);

  let thrown;
  const live = await linkedLive(t, async () => {
    thrown = /** @type {InstallError | undefined} */ (await applyInstall({ target: fx.target, manifest: fx.manifest, writes, state, env: fx.env }).then(() => undefined, (error) => error));
  });
  assert.deepEqual(live, []);
  assert.ok(thrown, 'the install must be refused');
  assert.equal(thrown.restored, true, thrown.message);
  assert.match(thrown.message, new RegExp(`${MANIFEST_PATH.replaceAll('.', '\\.')}: its parent [^\\n]* is a symlink`));
  assert.deepEqual(treeDigest(fx.target), before);
});

// new behaviour: the oracle is the tree as it stood before the run, with the shared entry's folder the link the wrapper
// put there, and that folder's own files, moved whole behind it.
test('install rolls back where a shared entry\'s folder became a link to the same bytes during publication', async (t) => {
  const answers = answersFor();
  const { fx, state, writes } = await glossaryOnly(t, answers);
  const before = treeDigest(fx.target);
  const moved = join(fx.base, 'githooks-moved');

  const live = await linkedLive(t, () => assert.rejects(
    applyInstall({ target: fx.target, manifest: fx.manifest, writes, state, env: fx.env }),
    (err) => {
      const thrown = /** @type {InstallError} */ (err);
      assert.equal(thrown.restored, true, thrown.message);
      assert.match(thrown.message, new RegExp(`${EXECUTABLE.replaceAll('.', '\\.')}: its parent [^\\n]* is a symlink`));
      return true;
    },
  ), () => {
    fs.renameSync(join(fx.target, '.githooks'), moved);
    folderLink(moved, join(fx.target, '.githooks'));
  });
  assert.ok(live.length > 0, 'the wrapper must link the hooks folder at the first publication');
  const hooks = Object.entries(before).filter(([path]) => path.startsWith('.githooks/'));
  assert.deepEqual(treeDigest(fx.target), { ...Object.fromEntries(Object.entries(before).filter(([path]) => !path.startsWith('.githooks/'))), '.githooks': `a link to ${moved}` });
  assert.deepEqual(treeDigest(moved), Object.fromEntries(hooks.filter(([path]) => path !== '.githooks/').map(([path, value]) => [path.slice('.githooks/'.length), value])));
});

test('applyInstall never replaces a file that appeared or changed after the preflight: it refuses, restores the prior tree and leaves the file as it was', async (t) => {
  const answers = answersFor();
  const THEIRS = 'bytes that belong to someone else\n';
  const appeared = (path) => `${path} appeared since the preflight, so it was not overwritten; move it aside`;
  const changed = (path) => `${path} changed since it was read, so it was not overwritten`;
  // Each case: what the target holds when the plan is made, the file that is put at `path` afterwards, and the message.
  const cases = [
    { name: 'a file at a shared path planned as absent', path: 'CLAUDE.md', then: THEIRS, message: appeared('CLAUDE.md') },
    { name: 'an ignore file planned as absent', path: '.gitignore', then: THEIRS, message: appeared('.gitignore') },
    { name: 'an ignore file that was read', path: '.gitignore', before: 'dist/\n', then: THEIRS, message: changed('.gitignore') },
    { name: 'a package file that was read', path: 'package.json', before: '{"name":"mine"}\n', then: '{"name":"theirs"}\n', message: changed('package.json') },
    { name: 'a manual that was read', path: 'AGENTS.md', before: '# Mine\n', then: '# Theirs\n', message: changed('AGENTS.md') },
  ];
  for (const { name, path, before, then, message } of cases) {
    const fx = fixture(t);
    if (before !== undefined) write(fx.target, path, before);
    const { refusals, state } = check(fx, answers);
    assert.deepEqual(refusals, [], name);
    const { writes } = renderInstall({ source: fx.source, manifest: fx.manifest, target: fx.target, answers, board: BOARD, state });
    const planned = pathsOf(writes);
    assert.ok(planned.includes(path), name);

    await plantedAtPublication(t, join(fx.target, path), () => write(fx.target, path, then), () => assert.rejects(
      applyInstall({ target: fx.target, manifest: fx.manifest, writes, state, env: fx.env }),
      (err) => {
        const thrown = /** @type {InstallError} */ (err);
        assert.equal(thrown.restored, true, name);
        assert.ok(thrown.message.startsWith(`The install was refused and the previous files were restored: ${message}`), thrown.message);
        return true;
      },
      name,
    ));
    assert.equal(read(fx.target, path), then, name);
    assert.deepEqual(planned.filter((other) => other !== path && existsSync(join(fx.target, other))), [], name);
  }

  // The manual is read once: an edit saved after that read must still be what the write is held against. The
  // edit is saved from inside the first read, and a second read would take it as the text the merge was built from.
  const fx = fixture(t);
  const MINE = '# Mine\n';
  const manualPath = join(fx.target, 'AGENTS.md');
  write(fx.target, 'AGENTS.md', MINE);
  const { state } = check(fx, answers);
  const readFile = fs.readFileSync;
  const reads = t.mock.method(fs, 'readFileSync', (/** @type {Parameters<typeof readFile>} */ ...args) => {
    const text = readFile(...args);
    if (args[0] === manualPath) fs.writeFileSync(manualPath, '# Theirs\n');
    return text;
  });
  syncBuiltinESMExports();
  let manual;
  try {
    manual = renderInstall({ source: fx.source, manifest: fx.manifest, target: fx.target, answers, board: BOARD, state }).writes.find(({ path }) => path === 'AGENTS.md');
  } finally {
    reads.mock.restore();
    syncBuiltinESMExports();
  }
  assert.equal(manual.prior.data.toString('utf8'), MINE);
  assert.ok(manual.data.startsWith(MINE), 'the text written was merged from the text held');
});

test('init turns the hooks on, leaves a hooks path that is already right, and refuses any other hooks path, whichever scope sets it', async (t) => {
  const answers = answersFor();
  const localConfig = (fx) => read(fx.target, '.git/config');
  const localHooksPath = (fx) => {
    const run = spawnSync('git', ['-C', fx.target, 'config', '--local', '--get', 'core.hooksPath'], { encoding: 'utf8', env: fx.env });
    return run.status === 1 ? undefined : run.stdout.trimEnd();
  };
  // Spelled as git never writes it, so setting the same value again would change the bytes of the file.
  const setLocal = (fx, value) => appendFileSync(join(fx.target, '.git/config'), `[core]\n  hooksPath = ${value}\n`);

  const none = fixture(t);
  assert.equal(check(none, answers).state.hooksPath, undefined);
  await install(none, answers);
  assert.equal(localHooksPath(none), '.githooks');

  const right = fixture(t);
  setLocal(right, '.githooks');
  const configured = localConfig(right);
  assert.equal(check(right, answers).state.hooksPath, '.githooks');
  await install(right, answers);
  assert.equal(localConfig(right), configured);

  const local = fixture(t);
  setLocal(local, '.husky');
  const husky = localConfig(local);
  const locally = check(local, answers);
  assertRefused(locally.refusals, 'core.hooksPath', /"\.husky"/, 'another local value');
  assert.ok(locally.refusals[0].includes('file:.git/config'), locally.refusals[0]);
  assert.equal(locally.state.hooksPath, '.husky');
  assert.equal(localConfig(local), husky);

  const inherited = fixture(t);
  const untouched = localConfig(inherited);
  // A file name git prints in quotes, with an octal escape for the letter, on every platform.
  const quotedConfig = join(inherited.base, 'gitconfig-é');
  writeFileSync(quotedConfig, '[core]\n\thooksPath = /opt/shared-hooks\n');
  const globally = check({ ...inherited, env: { ...inherited.env, GIT_CONFIG_GLOBAL: quotedConfig } }, answers);
  assertRefused(globally.refusals, 'core.hooksPath', /"\/opt\/shared-hooks"/, 'a value from the user configuration');
  assert.ok(globally.refusals[0].includes(`file:${quotedConfig},`), globally.refusals[0]);
  assert.equal(localHooksPath(inherited), undefined);
  assert.equal(localConfig(inherited), untouched);
});

test('preflight refuses a path whose parent folder is a link or a file, and plans no write beneath it', (t) => {
  const beneath = ['docs/AI-WORKFLOW.md', 'docs/CODING-STANDARDS.md', 'docs/DESIGN-SYSTEM.md', 'docs/ISSUE-TRACKER.md', 'docs/README.md', 'docs/TESTING-STRATEGY.md'];
  const judge = (fx, what) => {
    const { refusals, state } = check(fx, answersFor());
    assert.deepEqual(refusals.map((refusal) => refusal.slice(0, refusal.indexOf(':'))).sort(), beneath, what);
    for (const refusal of refusals) {
      assert.match(refusal, /a parent folder of this path is a link or a file/, what);
      assert.match(refusal, /Put a real folder there and run again\.$/, what);
      assert.doesNotMatch(refusal, /git rm|sync/, what);
    }
    assert.deepEqual(pathsOf(state.sharedWrites), [EXECUTABLE, 'CLAUDE.md', GUARD_SKILL], what);
  };

  const linked = fixture(t);
  const outside = join(linked.base, 'outside');
  mkdirSync(outside);
  symlinkSync(outside, join(linked.target, 'docs'), 'junction');
  judge(linked, 'docs is a link');
  assert.deepEqual(readdirSync(outside), []);

  const blocked = fixture(t);
  writeFileSync(join(blocked.target, 'docs'), 'A file where the folder belongs.\n');
  judge(blocked, 'docs is a file');

  // A link standing at a path this command writes whole would take the write to wherever it points. The linked inputs
  // run wherever a file symlink can be made, which on Windows needs Developer Mode or administrator rights.
  const linkedFiles = /** @type {[string, string, (fx: Fixture, held: string) => void][]} */ ([
    ['AGENTS.md', 'a symlink', (fx, held) => symlinkSync(held, join(fx.target, 'AGENTS.md'))],
    [SETTINGS, 'a symlink', (fx, held) => {
      mkdirSync(join(fx.target, '.agents'));
      symlinkSync(held, join(fx.target, SETTINGS));
    }],
  ]);
  const standing = /** @type {[string, string, (fx: Fixture, held: string) => void][]} */ ([
    ...(FILE_SYMLINKS ? linkedFiles : []),
    ['AGENTS.md', 'a directory', (fx) => mkdirSync(join(fx.target, 'AGENTS.md'))],
    // A path of the customer's own.
    ['GLOSSARY.md', 'a directory', (fx) => mkdirSync(join(fx.target, 'GLOSSARY.md'))],
  ]);
  // Settings that agree with the answers, so only the link can be what is refused.
  const bytes = '{ "version": 1, "runtimes": ["claude"], "docSweep": false }\n';
  for (const [path, kind, arrange] of standing) {
    const fx = fixture(t);
    const held = join(fx.base, 'held');
    writeFileSync(held, bytes);
    arrange(fx, held);
    const what = `${kind} at ${path}`;
    const { refusals, state } = check(fx, answersFor());
    assert.deepEqual(refusals, [`${path}: this command keeps or writes a regular file at this path, and it holds ${kind}. Move it aside and run again.`], what);
    assert.deepEqual(pathsOf(state.sharedWrites), ['docs/AI-WORKFLOW.md', EXECUTABLE, 'CLAUDE.md', GUARD_SKILL], what);
    assert.equal(state.manualBytes === undefined, path === 'AGENTS.md', what);
    assert.equal(readFileSync(held, 'utf8'), bytes, what);
  }
});

test('a linked document gets a pointer page at the fixed path and is itself left as it was; a document answered at its own fixed path is kept with no pointer; a link to a file that does not exist, a link through a linked folder, or a different file already at the fixed path, is refused', async (t) => {
  const FIXED = 'docs/CODING-STANDARDS.md';
  const LINKED = 'policy/coding.md';
  const OURS = '# How we write code\n\nCarefully.\n';
  const POINTER = '# Coding standards\n\nThe authority for this is [policy/coding.md](../policy/coding.md). The shared workflow reads the path of this page,\nso this page only points there.\n';
  const link = answersFor({ codingStandards: LINKED });

  await inBothStates(t, answersFor(), (fx, state) => {
    rmSync(join(fx.target, FIXED), { force: true });
    write(fx.target, LINKED, OURS);
    const first = plan(fx, link);
    assert.deepEqual(first.writes.filter(({ path }) => path === FIXED), [{ path: FIXED, data: POINTER }], state);
    assert.ok(!pathsOf(first.writes).includes(LINKED), state);

    // The pointer, once there, is the file this command writes: nothing more is planned and nothing is said of it.
    write(fx.target, FIXED, POINTER);
    const second = plan(fx, link);
    assert.ok(!pathsOf(second.writes).includes(FIXED), state);
    assert.deepEqual(second.kept.filter((notice) => notice.startsWith(FIXED)), [], state);
    assert.equal(read(fx.target, LINKED), OURS, state);
  });

  await inBothStates(t, answersFor(), (fx, state) => {
    const own = 'docs/TESTING-STRATEGY.md';
    write(fx.target, own, OURS);
    const { writes, kept } = plan(fx, answersFor({ testingStrategy: own }));
    assert.ok(!pathsOf(writes).includes(own), state);
    assert.ok(kept.includes(`${own}: kept, it is your own file.`), `${state}: ${JSON.stringify(kept)}`);
    assert.equal(read(fx.target, own), OURS, state);
  });

  const refuses = (arrange, path, pattern, held) => inBothStates(t, answersFor(), (fx, state) => {
    rmSync(join(fx.target, FIXED), { force: true });
    arrange(fx);
    assertRefused(check(fx, link).refusals, path, pattern, state);
    assert.equal(existsSync(join(fx.target, FIXED)) ? read(fx.target, FIXED) : undefined, held, state);
  });

  await refuses(() => {}, LINKED, /holds no regular file there/, undefined);

  // Security invariant: no pointer ever names a file outside the repository.
  await refuses((fx) => {
    const outside = join(fx.base, 'outside');
    write(outside, 'coding.md', OURS);
    symlinkSync(outside, join(fx.target, 'policy'), 'junction');
  }, LINKED, /a parent folder of this path is a link or a file/, undefined);

  await refuses((fx) => {
    write(fx.target, LINKED, OURS);
    write(fx.target, FIXED, '# Something else\n');
  }, FIXED, /answer with the fixed path itself, docs\/CODING-STANDARDS\.md, which keeps that file as the document, or move that file aside/, '# Something else\n');
});

const PROFILE = '.agents/REPOSITORY.md';
const OWN_PROFILE = [
  '# Widgets', '', '## Product', '', 'Widgets for everyone.', '', '## Architecture seams', '', 'None yet.', '', '## Grounding', '', 'The framework manual.', '',
  '## Conventions', '', '| Convention | Widgets |', '|---|---|', '| generated artifacts | None |', '| visual verification | By hand, for now |', '| fixtures | None |', '| documentation routines | None |', '',
].join('\n');

test('an existing profile is kept where it holds the headings and rows the installed test requires, and its notice prints the visual verification text the answers call for', async (t) => {
  for (const answers of [answersFor(), answersFor(WEB)]) {
    const cell = starterProfile(answers).split('\n').find((line) => line.startsWith('| visual verification |'))?.split('|')[2].trim();
    await inBothStates(t, answers, (fx, state) => {
      write(fx.target, PROFILE, OWN_PROFILE);
      const { writes, kept } = plan(fx, answers);
      assert.ok(!pathsOf(writes).includes(PROFILE), state);
      assert.ok(
        kept.includes(`${PROFILE}: kept. Its visual verification row was left as it is. For the answers given, this command writes there: ${cell}`),
        `${state}: ${JSON.stringify(kept)}`,
      );
      assert.equal(read(fx.target, PROFILE), OWN_PROFILE, state);
    });
  }
});

test('init refuses a profile that lacks the headings or rows the installed test requires, and a design system page that contradicts the interface answer', async (t) => {
  const DESIGN = 'docs/DESIGN-SYSTEM.md';
  const withInterface = answersFor({ userInterface: true, designSystem: 'starter' });
  const refuses = (path, text, answers, pattern) => inBothStates(t, answersFor(), (fx, state) => {
    write(fx.target, path, text);
    assertRefused(check(fx, answers).refusals, path, pattern, state);
    assert.equal(read(fx.target, path), text, state);
  });
  const accepts = (path, text, answers) => inBothStates(t, answersFor(), (fx, state) => {
    write(fx.target, path, text);
    assert.deepEqual(check(fx, answers).refusals, [], state);
  });

  const noGrounding = OWN_PROFILE.replace('## Grounding\n\nThe framework manual.\n\n', '');
  const noFixtures = OWN_PROFILE.replace('| fixtures | None |\n', '');
  assert.ok(noGrounding !== OWN_PROFILE && noFixtures !== OWN_PROFILE);
  await refuses(PROFILE, noGrounding, answersFor(), /The profile must hold exactly the headings Product, Architecture seams, Grounding, Conventions/);
  await refuses(PROFILE, noFixtures, answersFor(), /The Conventions table must hold exactly the rows generated artifacts, visual verification, fixtures, documentation routines/);

  await refuses(DESIGN, '# Our design system\n', answersFor(), /no user interface/);
  await refuses(DESIGN, noInterfacePage(), withInterface, /no user interface/);
  await accepts(DESIGN, noInterfacePage(), answersFor());
  await accepts(DESIGN, '# Our design system\n', withInterface);
});

test('an existing browser rule is kept where it still holds the two rules this command writes, and refused where it does not', async (t) => {
  const RULE = '.codex/rules/playwright.rules';
  const answers = answersFor(WEB);
  const ownRule = 'prefix_rule(\n    pattern = ["npm", "run", "e2e"],\n    decision = "prompt",\n)\n';
  const judge = (text, verify) => inBothStates(t, answers, (fx, state) => {
    write(fx.target, RULE, text);
    verify(fx, state);
    assert.equal(read(fx.target, RULE), text, state);
  });
  const keeps = (text, notices) => judge(text, (fx, state) => {
    const { writes, kept } = plan(fx, answers);
    assert.ok(!pathsOf(writes).includes(RULE), state);
    assert.deepEqual(kept.filter((notice) => notice.startsWith(RULE)), notices, state);
  });
  const refuses = (text) => judge(text, (fx, state) => {
    assertRefused(check(fx, answers).refusals, RULE, /Move it aside, run again, and add the rules of the project beneath the two this command writes\./, state);
  });

  await keeps(starterBrowserRule(), []);
  await keeps(`${starterBrowserRule()}\n${ownRule}`, [`${RULE}: kept, it is your own file.`]);
  await keeps(`# The rules of Widgets.\n\n${BROWSER_RULES}\n${ownRule}`, [`${RULE}: kept, it is your own file.`]);

  // One of the two rules changed, the header comment left as it was.
  const allowing = starterBrowserRule().replace(BROWSER_RULES, BROWSER_RULES.replace('decision = "prompt"', 'decision = "allow"'));
  assert.notEqual(allowing, starterBrowserRule());
  await refuses(allowing);
  await refuses(ownRule);
});

test('a carried file that differs from this copy is refused, naming the file and the way out, and an identical one is left alone', async (t) => {
  const answers = answersFor();
  for (const [path, text] of Object.entries(CARRIED_FILES)) {
    await inBothStates(t, answers, (fx, state) => {
      const edited = `${text}// Our own change.\n`;
      write(fx.target, path, edited);
      assertRefused(check(fx, answers).refusals, path, /Move the file aside, run again, and make the changes of the project in the file this command writes\./, `${path}, ${state}`);
      assert.equal(read(fx.target, path), edited, state);

      write(fx.target, path, text);
      const { writes, kept } = plan(fx, answers);
      assert.ok(!pathsOf(writes).includes(path), `${path}, ${state}`);
      assert.deepEqual(kept.filter((notice) => notice.startsWith(path)), [], `${path}, ${state}`);
    });
  }
});

test('a kept workflow file that is not the one this command writes is named as unproven, and an identical one is not', (t) => {
  const WORKFLOW = '.github/workflows/tests.yml';
  const NOTICE = '.github/workflows/tests.yml: kept, it is your own workflow. This command cannot tell whether it reports a check named test, which the deliver steps wait for on a ready pull request. Require test in a ruleset only after you have seen a check of exactly that name reported.';
  const answers = answersFor();
  const noticesFor = (text) => {
    const fx = fixture(t);
    write(fx.target, WORKFLOW, text);
    const { writes, kept } = plan(fx, answers);
    assert.ok(!pathsOf(writes).includes(WORKFLOW));
    assert.equal(read(fx.target, WORKFLOW), text);
    return kept.filter((notice) => notice.startsWith(WORKFLOW));
  };

  assert.deepEqual(noticesFor('name: tests\non: push\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm test\n'), [NOTICE]);
  assert.deepEqual(noticesFor(STARTER_WORKFLOW), []);
  assert.ok(pathsOf(plan(fixture(t), answers).writes).includes(WORKFLOW));
});

test('a kept attributes file that is not the one this command writes is named as unproven, and an identical one is not', (t) => {
  const ATTRIBUTES = '.gitattributes';
  const NOTICE = '.gitattributes: kept, it is your own file. This command cannot tell whether it keeps line-feed line endings for the workflow files: in an attributes file a later rule overrides an earlier one, so the default "* text=auto eol=lf" can be missing from it or undone by another of its rules. A workflow file checked out with carriage-return line endings, as a Windows clone commonly does, stops matching its fingerprint and the installed manifest check fails. Keep that line in the file, with no rule after it that sets eol for a workflow path.';
  const answers = answersFor();
  const noticesFor = (text) => {
    const fx = fixture(t);
    write(fx.target, ATTRIBUTES, text);
    const { writes, kept } = plan(fx, answers);
    assert.ok(!pathsOf(writes).includes(ATTRIBUTES));
    assert.equal(read(fx.target, ATTRIBUTES), text);
    return kept.filter((notice) => notice.startsWith(ATTRIBUTES));
  };

  assert.equal(ATTRIBUTES_LINE, '* text=auto eol=lf');
  assert.deepEqual(noticesFor('*.png binary\n'), [NOTICE], 'a file without the line');
  assert.deepEqual(noticesFor('* text=auto eol=lf\nscripts/** text eol=crlf\n'), [NOTICE], 'the line, overridden by a later rule');
  assert.deepEqual(noticesFor('* text=auto eol=lf\n'), [], 'the file this command writes');
});

test('a kept lint script is reported with the folders that hold the code files this install adds', (t) => {
  // A code file under each runtime's folder: with Claude Code alone the Codex one is not installed, so its folder is
  // not named, and the sweep's file is left out too. The carried files put scripts/ last.
  const fx = fixture(t, { '.claude/hooks/guard.mjs': '// A hook.\n', '.codex/hooks/guard.mjs': '// A hook.\n', 'tools/build.ts': '// A tool.\n' });
  const own = `${JSON.stringify({ name: 'widgets', scripts: { lint: 'eslint .' } }, null, 2)}\n`;
  write(fx.target, 'package.json', own);

  const { writes, kept } = plan(fx, answersFor());
  assert.deepEqual(kept.filter((notice) => notice.startsWith('package.json')), [
    'package.json: your lint script is kept. The stop gate, the pre-push hook and the tests workflow run it. This install adds code files under .claude/, tools/, scripts/; if your lint reads them by rules that do not fit them it fails, so leave those folders out of what it reads.',
  ]);
  const merged = JSON.parse(writes.find(({ path }) => path === 'package.json').data);
  assert.equal(merged.scripts.lint, 'eslint .');
  assert.equal(merged.scripts['test:scripts'], 'node --test "scripts/lib/*.test.mjs"');
  assert.equal(read(fx.target, 'package.json'), own);

  // A package.json this command cannot add to is a refusal of the preflight, before anything is written.
  const hooked = fixture(t);
  const husky = `${JSON.stringify({ name: 'widgets', scripts: { prepare: 'husky' } }, null, 2)}\n`;
  write(hooked.target, 'package.json', husky);
  assertRefused(check(hooked, answersFor()).refusals, 'package.json', /^package\.json: its "prepare" script is "husky", which does not turn the git hooks on, so nothing was written\./, 'a prepare script of husky');
  assert.equal(read(hooked.target, 'package.json'), husky);
});

test('init refuses a manual that already holds the shared section where the part after it would fail the installed test, and leaves the file as it was', (t) => {
  const fx = fixture(t);
  const answers = answersFor();
  const built = plan(fx, answers).writes.find(({ path }) => path === 'AGENTS.md').data;
  assert.equal(regionText(built, 'AGENTS.md'), 'The shared rules.\n');
  const refusalsFor = (manual) => {
    write(fx.target, 'AGENTS.md', manual);
    const { refusals } = check(fx, answers);
    assert.equal(read(fx.target, 'AGENTS.md'), manual);
    return refusals;
  };

  // The manual this command builds is accepted as it is, which holds the check to the starter tail.
  assert.deepEqual(refusalsFor(built), []);
  assert.ok(!pathsOf(plan(fx, answers).writes).includes('AGENTS.md'));

  const faults = /** @type {[string, (manual: string) => string, string][]} */ ([
    ['a fifth heading', (manual) => `${manual}\n## Notes\n\nOur own notes.\n`, 'after the shared section it must hold exactly the headings Product, Hard constraints, Architecture seams, Surfaces, in that order; it holds Product, Hard constraints, Architecture seams, Surfaces, Notes.'],
    ['the wide reach row removed', (manual) => manual.replace(/^\| wide reach \|.*\n/m, ''), 'its Surfaces table must hold exactly the rows plan-first, owner-directed, sign-off, security review, hard to undo, wide reach, in that order; it holds plan-first, owner-directed, sign-off, security review, hard to undo.'],
    ['the guarantees beginning at 2', (manual) => manual.replace('\n1. **Guard outcomes**', '\n2. **Guard outcomes**').replace('\n2. **Secret custody**', '\n3. **Secret custody**'), 'under Surfaces, the numbered guarantees must begin with an item 1.'],
    ['no link in the security review row', (manual) => manual.replace(`[Guard and capability activation](${GUARD_SKILL}#guard-and-capability-activation)`, 'Guard and capability activation'), 'its security review row must link at least one document.'],
    ['a link to a document that is not there', (manual) => manual.replace(`(${GUARD_SKILL}#guard-and-capability-activation)`, '(docs/NOT-THERE.md)'), 'its security review row links docs/NOT-THERE.md, which this repository does not hold and this install does not write.'],
  ]);
  for (const [what, spoil, sentence] of faults) {
    const faulty = spoil(built);
    assert.notEqual(faulty, built, what);
    assert.deepEqual(
      refusalsFor(faulty),
      [`AGENTS.md already holds the shared section, and the part after it would fail the installed test: ${sentence} Nothing in the file was changed. Put that part right and run again.`],
      what,
    );
  }
});

test('init refuses a manual that would reach 32768 bytes and reports the measured size otherwise', (t) => {
  const answers = answersFor();
  // What an install adds to a manual that holds no shared section: a blank line, the two marker lines around the
  // shared rules of the fixture, a blank line and the starter tail.
  const added = Buffer.byteLength(`\n${REGION_START}\nThe shared rules.\n${REGION_END}\n\n${manualTail()}`);
  // One letter of two bytes, so a count of characters comes out one short of the count of bytes.
  const HEAD = '# Wídgets\n\n';
  const manualLeaving = (bytes) => `${HEAD}${'x'.repeat(bytes - added - Buffer.byteLength(HEAD) - 1)}\n`;

  const under = fixture(t);
  write(under.target, 'AGENTS.md', manualLeaving(32767));
  const accepted = check(under, answers);
  assert.deepEqual(accepted.refusals, []);
  assert.equal(accepted.state.manualBytes, 32767);
  const planned = plan(under, answers).writes.find(({ path }) => path === 'AGENTS.md').data;
  assert.equal(Buffer.byteLength(planned), 32767);

  const at = fixture(t);
  const manual = manualLeaving(32768);
  write(at.target, 'AGENTS.md', manual);
  const refused = check(at, answers);
  assert.deepEqual(refused.refusals, [
    'AGENTS.md: the manual this install would leave is 32768 bytes, and it must stay under 32768, the size the installed test and Codex allow. Shorten the part of the manual above the shared section, or move text of it into a linked document, and run again.',
  ]);
  assert.equal(refused.state.manualBytes, 32768);
  assert.equal(read(at.target, 'AGENTS.md'), manual);
});

test('a second run plans no write and leaves every file as it was', async (t) => {
  const cases = /** @type {[string, ReturnType<typeof answersFor>, (fx: Fixture) => void][]} */ ([
    ['an empty target', answersFor(), () => {}],
    ['a target with a manual and a package.json of its own, both runtimes and a web interface', answersFor(WEB), (fx) => {
      write(fx.target, 'AGENTS.md', '# Widgets\n\nOur own rules.\n');
      write(fx.target, 'package.json', '{\n  "name": "widgets"\n}\n');
      write(fx.target, '.gitignore', 'dist\n');
    }],
  ]);
  for (const [what, answers, arrange] of cases) {
    const fx = fixture(t);
    arrange(fx);
    assert.ok((await await install(fx, answers)).length > 0, what);
    const before = treeDigest(fx.target);
    assert.ok('.git/config' in before && 'AGENTS.md' in before, what);

    assert.deepEqual(plan(fx, answers), { writes: [], kept: [] }, what);
    assert.deepEqual(await install(fx, answers), [], what);
    assert.deepEqual(treeDigest(fx.target), before, what);
  }
});

test('init keeps a customer-owned file that differs, says so, and writes the ones that are missing', async (t) => {
  const fx = fixture(t);
  const answers = answersFor();
  const own = {
    'GLOSSARY.md': '# Our words\n\nWidget: a thing we sell.\n',
    'docs/README.md': '# Our documents\n\nNone yet.\n',
    'docs/ISSUE-TRACKER.md': '# How we track work\n\nOn a board.\n',
  };
  for (const [path, text] of Object.entries(own)) write(fx.target, path, text);
  const missing = ['.agents/REPOSITORY.md', 'docs/CODING-STANDARDS.md', 'docs/TESTING-STRATEGY.md', 'docs/DESIGN-SYSTEM.md', '.github/workflows/tests.yml', '.gitattributes'];

  const { writes, kept } = plan(fx, answers);
  assert.deepEqual(kept, Object.keys(own).map((path) => `${path}: kept, it is your own file.`));
  assert.deepEqual(pathsOf(writes).filter((path) => path in own), []);
  for (const path of missing) assert.ok(pathsOf(writes).includes(path), path);

  await install(fx, answers);
  for (const [path, text] of Object.entries(own)) assert.equal(read(fx.target, path), text, path);
  for (const path of missing) assert.ok(existsSync(join(fx.target, path)), path);
});

test('the web-interface answer decides the Codex browser rule and the visual verification row', (t) => {
  const RULE = '.codex/rules/playwright.rules';
  const cases = /** @type {[string, object, boolean][]} */ ([
    ['a web interface with Codex', WEB, true],
    ['a web interface with Claude Code alone', { ...WEB, runtimes: ['claude'], crossFamilyReview: undefined }, false],
    ['an interface that is not a web interface, with Codex', { ...WEB, webInterface: false }, false],
  ]);
  for (const [what, changes, ruled] of cases) {
    const fx = fixture(t);
    const { writes } = plan(fx, answersFor(changes));
    const profile = writes.find(({ path }) => path === PROFILE).data;
    const cell = profile.match(/^\| visual verification \| (.*) \|$/m)[1];
    assert.ok(cell.startsWith('Starter: '), what);
    assert.equal(cell.includes(RULE), ruled, what);
    assert.deepEqual(writes.filter(({ path }) => path === RULE), ruled ? [{ path: RULE, data: starterBrowserRule() }] : [], what);
  }
});

// The sentence every refusal of a settings file that disagrees with the answers ends on.
const RECORD = 'An existing settings file is the record and is never rewritten: change it or the answer and run again.';

test('the settings an install writes name the answered runtimes and add-on, and a target whose settings file disagrees with the answers is refused', async (t) => {
  const settingsOf = (changes) => JSON.parse(plan(fixture(t), answersFor(changes)).writes.find(({ path }) => path === SETTINGS).data);
  assert.deepEqual(settingsOf({}), { version: 1, runtimes: ['claude'], seats: {}, greptile: false, herdr: false, docSweep: false, planApproval: false, waitForOwner: 'on-screen' });
  assert.deepEqual(settingsOf({ runtimes: ['codex'], greptile: true }), { version: 1, runtimes: ['codex'], seats: {}, greptile: true, herdr: false, docSweep: false, planApproval: false, waitForOwner: 'on-screen' });
  assert.deepEqual(settingsOf({ runtimes: ['claude', 'codex'], crossFamilyReview: true }), { version: 1, runtimes: ['claude', 'codex'], seats: {}, greptile: false, herdr: false, docSweep: false, crossFamilyReview: true, planApproval: false, waitForOwner: 'on-screen' });
  assert.deepEqual(settingsOf({ runtimes: ['claude', 'codex'], crossFamilyReview: false }), { version: 1, runtimes: ['claude', 'codex'], seats: {}, greptile: false, herdr: false, docSweep: false, planApproval: false, waitForOwner: 'on-screen' });
  assert.deepEqual(settingsOf({ docSweep: true }), { version: 1, runtimes: ['claude'], seats: {}, greptile: false, herdr: false, docSweep: true, planApproval: false, waitForOwner: 'on-screen' });
  assert.deepEqual(settingsOf({ herdr: true }), { version: 1, runtimes: ['claude'], seats: {}, greptile: false, herdr: true, docSweep: false, planApproval: false, waitForOwner: 'on-screen', coordinator: { runtime: 'claude' } });

  // A settings file that says what the answers say, in the customer's own layout, is the record and is left as it is.
  const agreeing = fixture(t);
  const ownLayout = '{"docSweep":false,"greptile":false,"runtimes":["claude"],"seats":{},"version":1}\n';
  write(agreeing.target, SETTINGS, ownLayout);
  assert.ok(!pathsOf(await install(agreeing, answersFor({}))).includes(SETTINGS));
  assert.equal(read(agreeing.target, SETTINGS), ownLayout);

  const refuses = (held, sentence, what, extraShared, answers = answersFor()) => {
    const fx = fixture(t, extraShared);
    const text = `${JSON.stringify({ version: 1, seats: {}, ...held })}\n`;
    write(fx.target, SETTINGS, text);
    assert.deepEqual(check(fx, answers).refusals, [`${SETTINGS}: ${sentence}`], what);
    assert.equal(read(fx.target, SETTINGS), text, what);
  };
  refuses({ runtimes: ['codex'], docSweep: false }, `it names the runtimes codex, and the answers name claude. ${RECORD}`, 'other runtimes');
  refuses({ runtimes: ['claude'], greptile: true, docSweep: false }, `it turns the Greptile add-on on, and the answers turn it off. ${RECORD}`, 'the add-on turned on');
  refuses({ runtimes: ['claude'], herdr: true, docSweep: false }, `it turns the Herdr add-on on, and the answers turn it off. ${RECORD}`, 'the Herdr add-on turned on where the answers turn it off');
  refuses({ runtimes: ['claude'], herdr: false, docSweep: false }, `it turns the Herdr add-on off, and the answers turn it on. ${RECORD}`, 'the Herdr add-on turned off where the answers turn it on', undefined, answersFor({ herdr: true }));
  refuses({ runtimes: ['claude'] }, `it turns the documentation sweep on, and the answers turn it off. ${RECORD}`, 'the documentation sweep turned on where the answers turn it off');
  refuses({ runtimes: ['claude'], docSweep: false }, `it turns the documentation sweep off, and the answers turn it on. ${RECORD}`, 'the documentation sweep turned off where the answers turn it on', undefined, answersFor({ docSweep: true }));
  const both = ['claude', 'codex'];
  refuses({ runtimes: both, docSweep: false, crossFamilyReview: true }, `it records the authorization of cross-family review, and the answers do not give it. ${RECORD}`, 'a recorded authorization the answers decline', undefined, answersFor({ runtimes: both, crossFamilyReview: false }));
  refuses({ runtimes: both, docSweep: false }, `it does not record the authorization of cross-family review, and the answers give it. ${RECORD}`, 'an authorization the answers give and the file does not record', undefined, answersFor({ runtimes: both, crossFamilyReview: true }));
  refuses(
    { runtimes: ['claude'], docSweep: false, seats: { claude: { builder: { model: 'opus' } } } },
    'it names seat settings while the repository holds no manifest, so they are settings for seats that are not installed. Take them out and run again; they can be named once the workflow is installed.',
    'seat settings in a target that holds no manifest',
    { '.claude/agents/builder.md': '---\nname: builder\nmodel: sonnet\n---\nBuilds.\n' },
  );
});

test('init compares a held settings file only on the settings the answers give, refusing a difference and keeping an agreeing or unasked value', (t) => {
  const both = ['claude', 'codex'];
  const OWN = { version: 1, seats: {}, greptile: false, herdr: false, docSweep: false };
  const COORDINATOR = { runtime: 'claude', model: 'sonnet', effort: 'high' };
  const judged = (held, raw, left = []) => {
    const fx = fixture(t);
    const text = `${JSON.stringify({ ...OWN, ...held })}\n`;
    write(fx.target, SETTINGS, text);
    const answers = rawAnswersFor(raw);
    for (const key of left) delete answers[key];
    const { refusals } = check(fx, validateAnswers(answers, 'answers'));
    assert.equal(read(fx.target, SETTINGS), text, 'the held bytes stay as they were');
    return refusals;
  };
  const differs = (held, raw, key, heldValue, givenValue, what) => {
    assert.deepEqual(judged(held, raw), [`${SETTINGS}: it holds ${key} ${heldValue}, and the answers give ${givenValue}. ${RECORD}`], what);
  };
  differs({ runtimes: ['claude'], waitForOwner: 'always' }, { waitForOwner: 'on-screen' }, 'waitForOwner', '"always"', '"on-screen"', 'a wait level the answers change');
  differs({ runtimes: both, crossFamilyReview: true }, { runtimes: both, crossFamilyReview: true, gemini: true }, 'gemini', 'false', 'true', 'a reviewer the file does not name');
  differs({ runtimes: both, herdr: true, coordinator: COORDINATOR }, { runtimes: both, crossFamilyReview: false, herdr: true, coordinator: 'codex' }, 'coordinator', '"claude"', '"codex"', 'a coordinator runtime the answers change');
  differs({ runtimes: ['claude'] }, { planApproval: true }, 'planApproval', 'unset', 'true', 'plan approval the file does not record');

  assert.deepEqual(judged({ runtimes: both, herdr: true, coordinator: COORDINATOR }, { runtimes: both, crossFamilyReview: false, herdr: true, coordinator: 'claude' }), [], 'a coordinator runtime the file holds, with its own model and effort');
  assert.deepEqual(judged({ runtimes: both, herdr: true, coordinator: COORDINATOR, waitForOwner: 'always', planApproval: true, supplementalReviewer: { runtime: 'antigravity' }, crossFamilyReview: true }, { runtimes: both, crossFamilyReview: true, herdr: true }), [], 'an older answers file that gives none of the new settings');
  assert.deepEqual(judged({ runtimes: ['claude'], greptile: true }, {}, ['greptile']), [], 'a Greptile setting the answers leave out');
  assert.deepEqual(judged({ runtimes: both }, { runtimes: both, crossFamilyReview: false, gemini: true }), [], 'a reviewer the answers give but would not write without cross-family review');
});

// new behaviour: the oracle is the brief's effective rule, the held runtimes and cross-family review where the answers
// leave them out, and the judgeSettings message written by hand.
test('init judges a gemini answer against a held settings file by the runtimes and cross-family review that govern, the held ones where the answers leave them out', (t) => {
  const both = ['claude', 'codex'];
  const REVIEWER = { supplementalReviewer: { runtime: 'antigravity' } };
  const judged = (held, answers) => {
    const fx = fixture(t);
    write(fx.target, SETTINGS, `${JSON.stringify({ version: 1, runtimes: both, seats: {}, greptile: false, herdr: false, docSweep: false, crossFamilyReview: true, ...held })}\n`);
    return check(fx, answers).refusals;
  };
  // Only claude on PATH, so answers that leave runtimes out resolve to one runtime before the held file is read.
  const claudeOnPath = (raw) => validateAnswers(rawAnswersFor({ runtimes: undefined, ...raw }), 'answers', { claude: true });
  assert.deepEqual(judged(REVIEWER, claudeOnPath({ gemini: true })), [], 'the reviewer the file names, where the answers leave runtimes and cross-family review to it');
  assert.deepEqual(judged(REVIEWER, answersFor({ runtimes: both, crossFamilyReview: false, gemini: true })), [
    `${SETTINGS}: it records the authorization of cross-family review, and the answers do not give it. ${RECORD}`,
    `${SETTINGS}: it holds gemini true, and the answers give false. ${RECORD}`,
  ], 'the reviewer the file names, where the answers decline the cross-family review it needs');
  assert.deepEqual(judged({}, claudeOnPath({ gemini: true })), [`${SETTINGS}: it holds gemini false, and the answers give true. ${RECORD}`], 'a reviewer the file does not name, where the answers leave runtimes and cross-family review to it');
});

// new behaviour: the oracle is the brief's refusal, in the judgeSettings form that says the file turns Herdr off.
test('init refuses a coordinator answer where a held settings file turns Herdr off and the answers leave herdr out', (t) => {
  const fx = fixture(t);
  write(fx.target, SETTINGS, `${JSON.stringify({ version: 1, runtimes: ['claude'], seats: {}, greptile: false, herdr: false, docSweep: false })}\n`);
  const answers = answersFor({ herdr: undefined, coordinator: 'claude' });
  assertRefused(check(fx, answers).refusals, SETTINGS, /^\.agents\/factory-settings\.json: it turns the Herdr add-on off, and the answers .*coordinator.*\. An existing settings file is the record and is never rewritten: change it or the answer and run again\.$/, 'a coordinator the held Herdr setting drops');
});

// new behaviour: the oracle is the launcher's coordinatorRuntimesOf rule (an Antigravity coordinator is admitted beside the
// runtimes) and the brief's sentence, written by hand.
test('init refuses a held settings file whose Herdr coordinator runs on a runtime the file does not install, and accepts Antigravity or a file with Herdr off', (t) => {
  /** @param {object} held @param {boolean} [herdr] */
  const judged = (held, herdr) => {
    const fx = fixture(t);
    const bytes = `${JSON.stringify({ version: 1, seats: {}, greptile: false, docSweep: false, ...held })}\n`;
    write(fx.target, SETTINGS, bytes);
    const answers = validateAnswers(rawAnswersFor({ runtimes: undefined, herdr }), 'answers', { claude: true });
    const { refusals } = check(fx, answers);
    assert.equal(read(fx.target, SETTINGS), bytes, 'the held bytes stay as they were');
    return refusals;
  };
  const CODEX_UNINSTALLED = `${SETTINGS}: it runs the Herdr coordinator on codex, which its runtimes, claude, do not include, so the coordinator could not start. ${RECORD}`;
  assert.deepEqual(judged({ runtimes: ['claude'], herdr: true, coordinator: { runtime: 'codex' } }), [CODEX_UNINSTALLED], 'a Codex coordinator in a Claude-only file');
  assert.deepEqual(judged({ runtimes: ['codex'], herdr: true }), [`${SETTINGS}: it runs the Herdr coordinator on claude by default, which its runtimes, codex, do not include, so the coordinator could not start. ${RECORD}`], 'the default coordinator in a Codex-only file');
  assert.deepEqual(judged({ runtimes: ['claude'], herdr: true, coordinator: { runtime: 'antigravity' } }), [], 'an Antigravity coordinator, which the launcher admits beside the runtimes');
  assert.deepEqual(judged({ runtimes: ['claude'], herdr: false, coordinator: { runtime: 'codex' } }), [], 'a coordinator the file leaves unused with Herdr off');
  assert.deepEqual(judged({ runtimes: ['claude'], herdr: false, coordinator: { runtime: 'codex' } }, true), [`${SETTINGS}: it turns the Herdr add-on off, and the answers turn it on. ${RECORD}`, CODEX_UNINSTALLED], 'a coordinator the answers put to use by turning Herdr on');
});

test("init plans with a held settings file's own values where the answers leave them out", (t) => {
  const SWEEP_WORKFLOW = '.github/workflows/sweep-scope.yml';
  const held = `${JSON.stringify({ version: 1, runtimes: ['claude'], seats: {}, greptile: false, herdr: false, docSweep: false })}\n`;
  const planned = (answers) => {
    const fx = fixture(t, { [SWEEP_WORKFLOW]: 'name: sweep-scope\n' });
    write(fx.target, SETTINGS, held);
    const { refusals, state } = check(fx, answers);
    assert.deepEqual(refusals, []);
    const { writes } = renderInstall({ source: fx.source, manifest: fx.manifest, target: fx.target, answers: state.answers, board: BOARD, state });
    assert.equal(read(fx.target, SETTINGS), held, 'the held bytes stay as they were');
    return writes;
  };
  const { docSweep, ...omitted } = rawAnswersFor();
  const writes = planned(validateAnswers(omitted, 'answers'));
  assert.ok(!pathsOf(writes).includes(SWEEP_WORKFLOW));
  const baseline = planned(answersFor({ docSweep: false }));
  assert.deepEqual(pathsOf(writes), pathsOf(baseline));
  assert.equal(writes.find(({ path }) => path === 'package.json').data, baseline.find(({ path }) => path === 'package.json').data);
});

test("init writes the sweep's shared files only where the answers turn the sweep on", (t) => {
  const SWEEP_FILE = 'scripts/sweep-scope-check.mjs';
  const on = plan(fixture(t), answersFor({ docSweep: true }));
  assert.ok(pathsOf(on.writes).includes(SWEEP_FILE));
  assert.deepEqual(JSON.parse(on.writes.find(({ path }) => path === 'package.json').data).dependencies, JSON.parse(SOURCE_PACKAGE).dependencies);
  const off = plan(fixture(t), answersFor({ docSweep: false }));
  assert.ok(!pathsOf(off.writes).includes(SWEEP_FILE));
  assert.equal('dependencies' in JSON.parse(off.writes.find(({ path }) => path === 'package.json').data), false);
});

test('init writes the docs site files only where the answers turn the docs site on and the workflow only where they turn it online, records docsSite only when it is not off, and refuses a settings file that disagrees', (t) => {
  const SITE_FILE = 'docs-site/build.mjs';
  const SITE_WORKFLOW = '.github/workflows/docs-site-build.yml';
  const site = { [SITE_FILE]: '// The docs site build.\n', [SITE_WORKFLOW]: 'name: docs site\n' };
  const answersAt = (docsSite) => answersFor(docsSite === undefined ? {} : { docsSite });
  const planned = (docsSite) => {
    const { writes } = plan(fixture(t, site), answersAt(docsSite));
    return { paths: pathsOf(writes).filter((path) => path in site).sort(), settings: JSON.parse(writes.find(({ path }) => path === SETTINGS).data) };
  };
  for (const [docsSite, paths] of [[undefined, []], ['off', []], ['local', [SITE_FILE]], ['online', [SITE_WORKFLOW, SITE_FILE]]]) {
    const what = `docsSite ${docsSite ?? 'not answered'}`;
    const written = planned(docsSite);
    assert.deepEqual(written.paths, paths, what);
    if (docsSite === 'local' || docsSite === 'online') assert.equal(written.settings.docsSite, docsSite, what);
    else assert.equal('docsSite' in written.settings, false, what);
  }

  const judged = (held, given) => {
    const fx = fixture(t, site);
    write(fx.target, SETTINGS, `${JSON.stringify({ version: 1, runtimes: ['claude'], seats: {}, docSweep: false, ...(held === undefined ? {} : { docsSite: held }) })}\n`);
    return check(fx, answersAt(given)).refusals;
  };
  for (const [held, given] of [['local', 'local'], ['online', 'online'], ['off', undefined], [undefined, 'off']]) {
    assert.deepEqual(judged(held, given), [], `a settings file holding ${held ?? 'no docsSite'} agrees with the answer ${given ?? 'left out'}`);
  }
  for (const [held, given] of [['local', 'off'], ['online', 'local'], ['off', 'online'], [undefined, 'local']]) {
    assert.deepEqual(judged(held, given), [`${SETTINGS}: it turns the docs site ${held ?? 'off'}, and the answers turn it ${given}. ${RECORD}`], `held ${held ?? 'no docsSite'}, answered ${given}`);
  }
});

test('an install with the sweep on writes the two manuals from the templates and the three format starters and names them in the index and the next steps, and an install with it off writes none', async (t) => {
  const MANUALS = { 'docs/DOC-SWEEP.md': 'scripts/lib/init-doc-sweep.md', 'docs/SWEEP-TRIAGE.md': 'scripts/lib/init-sweep-triage.md' };
  const FORMAT_PAGES = ['docs/ARCHITECTURE.md', 'docs/TOURS.md', 'docs/DIAGRAMS.md'];
  const INDEXED = ['ARCHITECTURE.md', 'TOURS.md', 'DIAGRAMS.md', 'DOCUMENTATION-STANDARD.md', 'DOC-SWEEP.md', 'SWEEP-TRIAGE.md'];
  const SWEEP_STEP = 'Require the check named `sweep-scope` beside `test`, then create the documentation sweep and its day-after triage as weekly cloud routines on your Claude account, each as its manual says under "Routine configuration", and record their schedule in the documentation routines row of `.agents/REPOSITORY.md`.';
  const FILL = 'Fill the starter pages: AGENTS.md, .agents/REPOSITORY.md, GLOSSARY.md, docs/ISSUE-TRACKER.md, docs/CODING-STANDARDS.md, docs/TESTING-STRATEGY.md';
  const numbered = (steps) => steps.map((step, at) => `${at + 1}. ${step}`);
  const STEPS = (sweep) => numbered([
    'Run `npm install` and commit `package-lock.json`, which the `tests` workflow needs.',
    'Commit the install on a branch without `.github/workflows/tests.yml` and push it, then commit that workflow alone and push again, and open the pull request: a repository that has never run a workflow can miss one that first arrives in a push of more than 300 files, the pre-push hook refuses a push that creates `main`, and direct pushes require a qualifying gate already on remote `main`.',
    'Mark the pull request ready and see the `tests` workflow report the check named `test`.',
    'Only then set up the two branch rulesets and require `test`, as the `shared-files` skill says under "What a repository needs".',
    'Turn on the repository\'s "Allow auto-merge" setting, for example with `gh repo edit --enable-auto-merge` run from the repository root: delivery queues GitHub auto-merge, which GitHub refuses while the setting is off.',
    ...(sweep ? [SWEEP_STEP] : []),
    'Have each runtime trust the hooks.',
    'Create any missing GitHub issue-kind labels named by `KIND_LABELS` in `scripts/lib/board-config.mjs`.',
    sweep ? `${FILL}, ${FORMAT_PAGES.join(', ')}.` : `${FILL}.`,
  ]);
  const indexLinks = (target) => INDEXED.filter((name) => read(target, 'docs/README.md').includes(`](${name})`));
  // Every line logged after the count of files written.
  const installWith = async (fx, docSweep) => {
    const { code, lines } = await command(fx, answersFor({ docSweep }), [projectReply(BOARD.project)]);
    assert.equal(code, 0, JSON.stringify(lines));
    return closingSteps(lines);
  };

  const on = fixture(t);
  assert.deepEqual(await installWith(on, true), STEPS(true));
  for (const [path, template] of Object.entries(MANUALS)) {
    assert.ok(readFileSync(join(on.target, path)).equals(SWEEP_TEMPLATES[template]), `${path} holds the bytes of ${template}`);
  }
  const manual = read(on.target, 'docs/DOC-SWEEP.md');
  const mayEdit = parseMayEdit(manual);
  assert.deepEqual(mayEdit, ['GLOSSARY.md', 'docs/README.md', 'docs/ARCHITECTURE.md', 'docs/TOURS.md', 'docs/DIAGRAMS.md']);
  assert.deepEqual(parseContentOnlyMarkdown(manual, mayEdit), []);
  const scopeTable = manual.match(/^\| May edit \| Never edit \|\n(?:\|.*\|\n)+/m)?.[0];
  assert.ok(scopeTable, 'the installed sweep manual has a scope table');
  assert.match(manual, /A page that still holds the\s+line \x60<!-- fabraik-starter:blank -->\x60 is left whole/);
  assert.doesNotMatch(scopeTable, /docs\/AI-WORKFLOW/);
  for (const path of FORMAT_PAGES) assert.ok(read(on.target, path).split('\n').includes(STARTER_MARKER), `${path} is a starter`);
  assert.deepEqual(indexLinks(on.target), INDEXED);

  const off = fixture(t);
  assert.deepEqual(await installWith(off, false), STEPS(false));
  for (const path of [...Object.keys(MANUALS), ...FORMAT_PAGES]) assert.equal(existsSync(join(off.target, path)), false, `${path} is not written`);
  assert.deepEqual(indexLinks(off.target), []);

  // A file the repository already holds at one of these paths is kept, the manual with the table the check reads named.
  const held = fixture(t);
  write(held.target, 'docs/DOC-SWEEP.md', '# Our sweep\n');
  write(held.target, 'docs/TOURS.md', '# Our tours\n');
  const { writes, kept } = plan(held, answersFor({ docSweep: true }));
  assert.ok(!pathsOf(writes).includes('docs/DOC-SWEEP.md') && !pathsOf(writes).includes('docs/TOURS.md'));
  assert.deepEqual(kept.filter((line) => line.startsWith('docs/DOC-SWEEP.md') || line.startsWith('docs/TOURS.md')), [
    'docs/DOC-SWEEP.md: kept, it is your own manual. The sweep-scope check reads its table headed "| May edit | Never edit |" from the base commit, so keep that table in it.',
    'docs/TOURS.md: kept, it is your own file.',
  ]);
});

// new behaviour: the oracle is the owner-approved fix for round-three finding V1. npm ignores lifecycle scripts, `prepare` included, under
// `ignore-scripts=true`, so `npm ci` alone leaves `core.hooksPath` unset; `npm run prepare` still runs the named script.
// Mutation: delete `npm run prepare` from either Install step.
test('ANTI-REGRESSION: the installed sweep and triage manuals arm the git hooks with npm run prepare after npm ci and stop unless core.hooksPath is .githooks, so an ignore-scripts setting cannot leave a push unguarded', () => {
  // Only the exact commands and setting are pinned; the stop rule's meaning is judged in review (docs/TESTING-STRATEGY.md, section 2).
  for (const [path, bytes] of Object.entries(SWEEP_TEMPLATES)) {
    const text = bytes.toString();
    const start = text.search(/^2\. \*\*Install\.\*\*/m);
    assert.notEqual(start, -1, `${path} has an Install item`);
    const item = text.slice(start).split(/^3\. /m)[0];
    assert.ok(item.includes('`npm ci`'), `${path} names npm ci`);
    assert.ok(item.includes('`npm run prepare`'), `${path} names npm run prepare`);
    assert.ok(item.includes('`git config core.hooksPath`'), `${path} checks git config core.hooksPath`);
    assert.ok(item.includes('`.githooks`'), `${path} expects core.hooksPath to print .githooks`);
  }
});

test('something other than a regular file at a documentation sweep page is refused only where the answers turn the sweep on', (t) => {
  for (const docSweep of [false, true]) {
    const fx = fixture(t);
    mkdirSync(join(fx.target, 'docs/ARCHITECTURE.md'), { recursive: true });
    const { refusals } = check(fx, answersFor({ docSweep }));
    assert.deepEqual(refusals, docSweep ? ['docs/ARCHITECTURE.md: this command keeps or writes a regular file at this path, and it holds a directory. Move it aside and run again.'] : [], `the sweep turned ${docSweep ? 'on' : 'off'}`);
  }
  // A held settings file that turns the sweep off governs where the answers leave the sweep out, which they would turn on.
  const fx = fixture(t);
  mkdirSync(join(fx.target, 'docs/ARCHITECTURE.md'), { recursive: true });
  write(fx.target, SETTINGS, `${JSON.stringify({ version: 1, runtimes: ['claude'], seats: {}, greptile: false, herdr: false, docSweep: false })}\n`);
  const { docSweep, ...omitted } = rawAnswersFor();
  assert.deepEqual(check(fx, validateAnswers(omitted, 'answers')).refusals, [], 'the sweep the held file turns off');
});

// A fixture whose copy also holds the pack templates.
const packFixture = (t) => {
  const fx = fixture(t);
  for (const [path, bytes] of Object.entries(PACK_TEMPLATES)) write(fx.source, path, bytes);
  return fx;
};
const packTemplate = (name) => PACK_TEMPLATES[`scripts/lib/init-packs/${name}.md`];
// The plan's index row for each pack, written out by hand.
const PACK_TRIGGERS = {
  'cli-infra': 'work on a command-line tool, a script or infrastructure automation',
  'ui-web': 'work on the web interface',
  'api-data': 'work on an API, a data store, a migration or a payment flow',
  typescript: 'writing or changing TypeScript or JavaScript',
  python: 'writing or changing Python',
};
const packRow = (name) => `| [packs/${name}.md](packs/${name}.md) | instruction | Read before ${PACK_TRIGGERS[name]}. |`;

// new behaviour: the oracle is the plan's selection rule and index rows, and the bytes of the real templates.
test('init writes only the packs the answers select, each byte-equal to its template and named by one index row, and a repository answered without a web interface or TypeScript receives no ui-web or typescript bytes and no TypeScript guidance', async (t) => {
  const installed = async (changes, packs) => {
    const fx = packFixture(t);
    await install(fx, answersFor({ ...changes, packs }));
    const what = packs.join(', ');
    assert.deepEqual(readdirSync(join(fx.target, 'docs/packs')).sort(), packs.map((name) => `${name}.md`).sort(), what);
    for (const name of packs) assert.ok(readFileSync(join(fx.target, `docs/packs/${name}.md`)).equals(packTemplate(name)), `docs/packs/${name}.md holds the bytes of its template`);
    assert.deepEqual(read(fx.target, 'docs/README.md').split('\n').filter((line) => line.includes('](packs/')), Object.keys(PACK_TRIGGERS).filter((name) => packs.includes(name)).map(packRow), `${what}: the index rows follow the fixed pack order`);
    return fx;
  };

  await installed({}, ['typescript', 'cli-infra', 'python']);
  const plain = await installed({}, ['python', 'api-data']);
  assert.doesNotMatch(read(plain.target, 'docs/CODING-STANDARDS.md'), /TypeScript/);
  await installed(WEB, ['ui-web', 'typescript']);
});

// new behaviour: the oracle is the plan's two frozen refusal lines and the tree of the target before each run.
test('ANTI-REGRESSION: init refuses a linked docs/packs folder and a folder at a pack page, exits 1, names the path and writes nothing, and installs the same packs into a real folder', async (t) => {
  const answers = answersFor({ packs: ['python'] });
  const refused = async (arrange, line, what) => {
    const fx = packFixture(t);
    arrange(fx);
    const before = treeDigest(fx.target);
    const { code, lines } = await command(fx, answers, [projectReply(BOARD.project)]);
    assert.equal(code, 1, `${what}: ${JSON.stringify(lines)}`);
    assert.deepEqual(lines.filter((logged) => logged.startsWith('docs/packs/')), [line], what);
    assert.deepEqual(treeDigest(fx.target), before, what);
    return fx;
  };

  const linked = await refused((fx) => {
    mkdirSync(join(fx.base, 'outside'));
    mkdirSync(join(fx.target, 'docs'));
    folderLink(join(fx.base, 'outside'), join(fx.target, 'docs/packs'));
  }, 'docs/packs/python.md: a parent folder of this path is a link or a file, so nothing is read or written there. Put a real folder there and run again.', 'a linked docs/packs');
  assert.deepEqual(readdirSync(join(linked.base, 'outside')), []);
  await refused((fx) => mkdirSync(join(fx.target, 'docs/packs/python.md'), { recursive: true }),
    'docs/packs/python.md: this command keeps or writes a regular file at this path, and it holds a directory. Move it aside and run again.', 'a folder at the pack page');

  const real = packFixture(t);
  mkdirSync(join(real.target, 'docs/packs'), { recursive: true });
  const { code, lines } = await command(real, answers, [projectReply(BOARD.project)]);
  assert.equal(code, 0, JSON.stringify(lines));
  assert.ok(readFileSync(join(real.target, 'docs/packs/python.md')).equals(packTemplate('python')));
});

// new behaviour: the oracle is the plan's selection rule (every selected pack has a page) and the frozen refusal line for a link at a path.
test('ANTI-REGRESSION: init judges the page of every selected pack and refuses a link standing at a pack page, exits 1, names the path and writes nothing', { skip: !FILE_SYMLINKS && 'this machine cannot create a file symlink' }, async (t) => {
  const answers = answersFor({ packs: ['api-data', 'python'] });
  const line = 'docs/packs/python.md: this command keeps or writes a regular file at this path, and it holds a symlink. Move it aside and run again.';
  for (const [what, destination] of [['inside the target', 'README-held.md'], ['outside the target', join('..', 'outside.md')]]) {
    const fx = packFixture(t);
    write(fx.target, 'README-held.md', 'held\n');
    writeFileSync(join(fx.base, 'outside.md'), 'outside\n');
    mkdirSync(join(fx.target, 'docs/packs'), { recursive: true });
    symlinkSync(join(fx.target, destination), join(fx.target, 'docs/packs/python.md'), 'file');
    const before = treeDigest(fx.target);
    const { code, lines } = await command(fx, answers, [projectReply(BOARD.project)]);
    assert.equal(code, 1, `${what}: ${JSON.stringify(lines)}`);
    assert.deepEqual(lines.filter((logged) => logged.startsWith('docs/packs/')), [line], what);
    assert.deepEqual(treeDigest(fx.target), before, what);
  }
});

test("init installs with a held settings file's own values where the answers leave them out", async (t) => {
  const SWEEP_WORKFLOW = '.github/workflows/sweep-scope.yml';
  const fx = fixture(t, { [SWEEP_WORKFLOW]: 'name: sweep-scope\n' });
  const held = `${JSON.stringify({ version: 1, runtimes: ['claude'], seats: {}, greptile: false, herdr: false, docSweep: false })}\n`;
  write(fx.target, SETTINGS, held);
  const { docSweep, ...omitted } = rawAnswersFor();
  const { code, lines } = await command(fx, validateAnswers(omitted, 'answers'), [projectReply(BOARD.project)]);
  assert.equal(code, 0, JSON.stringify(lines));
  assert.equal(existsSync(join(fx.target, SWEEP_WORKFLOW)), false, 'no sweep workflow is written');
  assert.equal(existsSync(join(fx.target, 'docs/DOC-SWEEP.md')), false, 'no sweep manual is written');
  assert.equal(read(fx.target, SETTINGS), held, 'the held bytes stay as they were');
});

test('a target whose checkout does not honour file modes gets the mode of each executable file recorded in its index', async (t) => {
  const fx = fixture(t);
  const config = spawnSync('git', ['-C', fx.target, 'config', 'core.fileMode', 'false'], { encoding: 'utf8', env: fx.env });
  assert.equal(config.status, 0, config.stderr);
  assert.equal(indexMode(fx, EXECUTABLE), '', 'the index of the target must start without the file');

  await install(fx, answersFor());
  assert.equal(indexMode(fx, EXECUTABLE), '100755');
  assert.equal(indexMode(fx, 'docs/AI-WORKFLOW.md'), '100644');
  assert.equal(indexMode(fx, 'CLAUDE.md'), '100644');
  assert.deepEqual(verifyManifest(fx.target), []);
});

test('init refuses a path its target ignores and a linked document its target ignores, naming the rule', (t) => {
  const HIDDEN = '.claude/settings.json';
  const answers = answersFor();

  const ignoring = fixture(t, { [HIDDEN]: '{}\n' });
  const rules = '# Ours\n.claude/\n';
  write(ignoring.target, '.gitignore', rules);
  assert.deepEqual(check(ignoring, answers).refusals, [
    `${HIDDEN}: the ignore rules of the repository hide this path (.gitignore line 2: .claude/), so a file written there would stay out of every commit. Nothing was written. Take that rule out, or narrow it, and run again.`,
  ]);
  assert.equal(read(ignoring.target, '.gitignore'), rules);
  assert.equal(existsSync(join(ignoring.target, '.claude')), false);

  // The rules this command writes hide the folder and then show this file again, which is not a rule that hides it.
  const showing = fixture(t, { [HIDDEN]: '{}\n' });
  write(showing.target, '.gitignore', starterIgnore());
  assert.ok(pathsOf(plan(showing, answers).writes).includes(HIDDEN));

  // A linked document is never written here, and one a rule hides would leave its pointer page naming a file no
  // commit holds.
  const LINKED = 'policy/coding.md';
  const linking = fixture(t);
  write(linking.target, LINKED, '# How we write code\n');
  write(linking.target, '.gitignore', 'policy/\n');
  assert.deepEqual(check(linking, answersFor({ codingStandards: LINKED })).refusals, [
    `${LINKED}: the ignore rules of the repository hide this path (.gitignore line 1: policy/), so the document the answers name there would stay out of every commit. Nothing was written. Take that rule out, or narrow it, or answer with a document the repository commits, and run again.`,
  ]);
  assert.equal(existsSync(join(linking.target, 'docs/CODING-STANDARDS.md')), false);
});

test('init refuses a linked document under .claude/ that git does not track, and accepts it once it is tracked', (t) => {
  const LINKED = '.claude/rules/coding.md';
  const answers = answersFor({ codingStandards: LINKED });
  const fx = fixture(t);
  write(fx.target, LINKED, '# How we write code\n');
  const before = treeDigest(fx.target);

  assert.deepEqual(check(fx, answers).refusals, [
    `${LINKED}: the answer names this document, git does not track it, and the ignore rules this install adds for .claude/ can hide it, so it could stay out of every commit. Nothing was written. Commit the document, or move it out of .claude/, and run again.`,
  ]);
  assert.deepEqual(treeDigest(fx.target), before);

  const added = spawnSync('git', ['-C', fx.target, 'add', '--', LINKED], { encoding: 'utf8', env: fx.env });
  assert.equal(added.status, 0, added.stderr);
  assert.ok(pathsOf(plan(fx, answers).writes).includes('docs/CODING-STANDARDS.md'));

  // git reads a name with glob characters as a pattern, so `[ab].md` would match the tracked `a.md` and pass. The
  // answers validator refuses such a name, so the preflight is called directly with it.
  const GLOB = '.claude/rules/[ab].md';
  write(fx.target, GLOB, '# Glob\n');
  write(fx.target, '.claude/rules/a.md', '# A\n');
  const tracked = spawnSync('git', ['-C', fx.target, 'add', '--', '.claude/rules/a.md'], { encoding: 'utf8', env: fx.env });
  assert.equal(tracked.status, 0, tracked.stderr);
  assert.deepEqual(check(fx, { ...answersFor(), codingStandards: GLOB }).refusals, [
    `${GLOB}: the answer names this document, git does not track it, and the ignore rules this install adds for .claude/ can hide it, so it could stay out of every commit. Nothing was written. Commit the document, or move it out of .claude/, and run again.`,
  ]);

  // Where git ignores case, the rule `.claude/*` also hides `.CLAUDE/coding.md`; where it does not, that is another folder.
  const FOLDED = '.CLAUDE/coding.md';
  const folded = [`${FOLDED}: the answer names this document, git does not track it, and the ignore rules this install adds for .claude/ can hide it, so it could stay out of every commit. Nothing was written. Commit the document, or move it out of .claude/, and run again.`];
  for (const [ignoreCase, refusals] of /** @type {[string, string[]][]} */ ([['true', folded], ['false', []]])) {
    const folding = fixture(t);
    const set = spawnSync('git', ['-C', folding.target, 'config', '--local', 'core.ignorecase', ignoreCase], { encoding: 'utf8', env: folding.env });
    assert.equal(set.status, 0, set.stderr);
    write(folding.target, FOLDED, '# How we write code\n');
    assert.deepEqual(check(folding, answersFor({ codingStandards: FOLDED })).refusals, refusals, `core.ignorecase ${ignoreCase}`);
  }
});

const boardField =(id, name, options) => ({ id, name, dataType: 'SINGLE_SELECT', options: options.map((option, at) => ({ id: `${id}_${at}`, name: option })) });

// What GitHub answers for a project of the board's owner: one holding the fields the workflow reads, unless `changes`
// says otherwise.
function projectReply(number, changes = {}) {
  const nodes = [boardField('PVTSSF_status', 'Status', STATUS_OPTIONS), boardField('PVTSSF_routing', ROUTING_FIELD, ROUTING_OPTIONS)];
  return JSON.stringify({
    data: { user: { login: BOARD.owner, projectV2: { id: 'PVT_board', number, closed: false, fields: { totalCount: nodes.length, nodes }, ...changes } } },
  });
}

// The five calls of a creation that goes through, in the order createBoard sends them.
const creationReplies = (number) => [JSON.stringify({ number }), projectReply(number), '{}', '', projectReply(number)];

const CREATING = answersFor({ board: { owner: BOARD.owner, ownerType: BOARD.ownerType, repository: BOARD.repository, create: true } });

// Runs the command against a fixture, with GitHub answering each call from `replies` in order and refusing any call
// beyond them; a reply that is a function is called with the arguments of its call and answers with what it returns.
// Returns the exit code, the lines logged and the calls sent.
/** @param {Fixture} fx */
async function command(fx, answers, replies) {
  const calls = [];
  const exec = (args) => {
    calls.push(args);
    const reply = replies[calls.length - 1];
    if (reply === undefined) throw new Error(`unexpected exec call: ${args.join(' ')}`);
    return typeof reply === 'function' ? reply(args) : reply;
  };
  const lines = [];
  const code = await runInit({ yes: true, source: fx.source, target: fx.target, readAnswers: async () => answers, exec, log: (line) => lines.push(line), env: fx.env });
  return { code, lines, calls };
}

test('init refuses a target settings file holding the retired workflowGuides key and installs no workflow guides', async (t) => {
  const guide = 'docs/AI-WORKFLOW.md';
  const index = 'docs/README.md';
  const stockRow = '| [AI-WORKFLOW.md](AI-WORKFLOW.md) | explanation | The front page of the shared workflow guide, with a routing table to its topic pages. |';
  const shared = Object.fromEntries(Object.entries(SHARED_FILES).filter(([path]) => path !== guide));
  const fresh = () => fixture(t, {}, shared);
  const baseAnswers = rawAnswersFor();
  const run = async (fx) => {
    const lines = [];
    const code = await runInit({
      yes: true,
      source: fx.source, target: fx.target, env: fx.env,
      readAnswers: async () => parseAnswers(JSON.stringify(baseAnswers), 'answers.json'),
      exec: (args) => { if (args[1] === 'graphql') return projectReply(BOARD.project); throw new Error('unexpected exec call: ' + args.join(' ')); },
      log: (line) => lines.push(line),
    });
    return { code, lines };
  };

  const fx = fresh();
  const { code, lines } = await run(fx);
  assert.equal(code, 0, lines.join('\n'));
  assert.equal(Object.hasOwn(JSON.parse(read(fx.target, SETTINGS)), 'workflowGuides'), false, 'fresh settings omit the legacy key');
  assert.equal(read(fx.target, index).split(/\r?\n/).includes(stockRow), false, 'the starter index omits the stock guide row');
  assert.doesNotMatch(lines.join('\n'), /Workflow guides \(/i);
  assert.equal(existsSync(join(fx.target, guide)), false);
  assert.deepEqual(verifyManifest(fx.target), []);

  const securityRow = read(fx.target, 'AGENTS.md').split('\n').find((line) => /^\|\s*security review\s*\|/.test(line));
  assert.ok(securityRow?.includes('](' + GUARD_SKILL + '#guard-and-capability-activation)'),
    'the security review row links the required guard section');

  const existing = fresh();
  const ownerSettings = Buffer.from('{\r\n  "docSweep": false, "workflowGuides": false,\r\n  "runtimes": ["claude"], "seats": {}, "version": 1\r\n}\r\n');
  write(existing.target, SETTINGS, ownerSettings);
  const beforeExisting = treeDigest(existing.target);
  const refused = await run(existing);
  assert.equal(refused.code, 1, refused.lines.join('\n'));
  assert.ok(refused.lines.includes('.agents/factory-settings.json: workflowGuides is retired with the workflow guides: remove it; fabraik update reads a committed value only to verify the release it replaces. Nothing was written. Put the settings file right, or move it aside, and run again.'), refused.lines.join('\n'));
  assert.deepEqual(treeDigest(existing.target), beforeExisting);
});

test('init adds Codex compaction settings without owning the project config', async (t) => {
  const path = '.codex/config.toml';
  const defaults = 'model_auto_compact_token_limit = 200000\nmodel_auto_compact_token_limit_scope = "total"\n';
  const owner = '# Keep project comments where no normalization is needed.\nmodel = "project-model"\n"quoted.key" = "literal key"\nnotes = """first line\nsecond line"""\nflags = [true, false]\ncount = 1\namount = 1.0\n[profiles.custom]\napproval_policy = "on-request"\n[model_providers.custom]\nname = "Owner provider"\n';
  const unrelated = {
    model: 'project-model', 'quoted.key': 'literal key', notes: 'first line\nsecond line', flags: [true, false], count: 1n, amount: 1,
    profiles: { custom: { approval_policy: 'on-request' } }, model_providers: { custom: { name: 'Owner provider' } },
  };
  const cases = /** @type {[string, string | undefined, number, string?][]} */ ([
    ['absent config', undefined, 200000, defaults],
    ['both root keys missing', owner, 200000, defaults + owner],
    ['leading BOM with both root keys missing', '\uFEFF' + owner, 200000, '\uFEFF' + defaults + owner],
    ['threshold missing', 'model_auto_compact_token_limit_scope = "total"\n' + owner, 200000, 'model_auto_compact_token_limit = 200000\nmodel_auto_compact_token_limit_scope = "total"\n' + owner],
    ['scope missing with a stricter limit', 'model_auto_compact_token_limit = 150000\n' + owner, 150000, 'model_auto_compact_token_limit_scope = "total"\nmodel_auto_compact_token_limit = 150000\n' + owner],
    ['scope missing at the bound', 'model_auto_compact_token_limit = 200000\n' + owner, 200000, 'model_auto_compact_token_limit_scope = "total"\nmodel_auto_compact_token_limit = 200000\n' + owner],
    ['stricter limit already satisfied', '# Exact owner bytes.\nmodel_auto_compact_token_limit = 150000\nmodel_auto_compact_token_limit_scope = "total"\n' + owner, 150000, '# Exact owner bytes.\nmodel_auto_compact_token_limit = 150000\nmodel_auto_compact_token_limit_scope = "total"\n' + owner],
    ['bound already satisfied', defaults + owner, 200000, defaults + owner],
    ['smallest positive limit', 'model_auto_compact_token_limit = 1\nmodel_auto_compact_token_limit_scope = "total"\n' + owner, 1, 'model_auto_compact_token_limit = 1\nmodel_auto_compact_token_limit_scope = "total"\n' + owner],
    ['higher threshold', 'model_auto_compact_token_limit = 300000\nmodel_auto_compact_token_limit_scope = "total"\n' + owner, 200000],
    ['conflicting values', 'model_auto_compact_token_limit = 300000\nmodel_auto_compact_token_limit_scope = "body_after_prefix"\n' + owner, 200000],
    ['wrong scope preserves a stricter limit', 'model_auto_compact_token_limit = 150000\nmodel_auto_compact_token_limit_scope = "body_after_prefix"\n' + owner, 150000],
    ['wrong scope at the bound', 'model_auto_compact_token_limit = 200000\nmodel_auto_compact_token_limit_scope = "body_after_prefix"\n' + owner, 200000],
    ['missing threshold and wrong scope', 'model_auto_compact_token_limit_scope = "body_after_prefix"\n' + owner, 200000],
  ]);
  const failures = [];
  for (const [what, original, threshold, expectedText] of cases) {
    try {
      const fx = fixture(t, PARSER_FILES);
      // A prior config readable only by its owner stays so: a merged write keeps the mode of the file it replaces.
      const ownerOnly = original !== undefined && process.platform !== 'win32';
      if (original !== undefined) write(fx.target, path, original);
      if (ownerOnly) chmodSync(join(fx.target, path), 0o600);
      const answers = answersFor({ runtimes: ['codex'] });
      const first = await command(fx, answers, [projectReply(BOARD.project)]);
      assert.equal(first.code, 0, `${what}: ${first.lines.join('\n')}`);
      assert.deepEqual(first.calls.map((args) => args[1]), ['graphql']);
      assert.ok(existsSync(join(fx.target, path)), `${what}: init must create the owner config`);
      if (ownerOnly) assert.equal(statSync(join(fx.target, path)).mode & 0o777, 0o600, what);
      const text = read(fx.target, path);
      assert.deepEqual(structuredClone(loadParser(join(fx.source, 'src')).parse(text, { integersAsBigInt: true })), {
        ...(original === undefined ? {} : unrelated), model_auto_compact_token_limit: BigInt(threshold), model_auto_compact_token_limit_scope: 'total',
      }, what);
      if (expectedText !== undefined) assert.equal(text, expectedText, what);
      else assert.ok(first.lines.join('\n').includes('.codex/config.toml: compaction settings normalized. Other parsed settings are retained except that a negative-zero float may become positive zero. Comments, formatting, number spelling and date-time representations may change.'), `${what}: disclose normalization limits`);
      assert.ok(!readManifest(fx.target).entries.some((entry) => entry.path === path), 'config remains customer-owned');
      const before = treeDigest(fx.target);
      const second = await command(fx, answers, [projectReply(BOARD.project)]);
      assert.equal(second.code, 3, `${what}: repeated init is a no-op`);
      assert.deepEqual(second.calls.map((args) => args[1]), ['graphql']);
      assert.deepEqual(treeDigest(fx.target), before, what);
    } catch (error) {
      failures.push(`${what}: ${/** @type {Error} */ (error).message}`);
    }
  }
  for (const [what, original] of /** @type {[string, string | undefined][]} */ ([['Claude-only absent config', undefined], ['Claude-only malformed config', 'private = "unfinished\n']])) {
    try {
      const fx = fixture(t, PARSER_FILES);
      if (original !== undefined) write(fx.target, path, original);
      const answers = answersFor();
      const first = await command(fx, answers, [projectReply(BOARD.project)]);
      assert.equal(first.code, 0, what);
      assert.deepEqual(first.calls.map((args) => args[1]), ['graphql']);
      if (original === undefined) assert.equal(existsSync(join(fx.target, path)), false, what);
      else assert.equal(read(fx.target, path), original, what);
      const before = treeDigest(fx.target);
      const second = await command(fx, answers, [projectReply(BOARD.project)]);
      assert.equal(second.code, 3, what);
      assert.deepEqual(second.calls.map((args) => args[1]), ['graphql']);
      assert.deepEqual(treeDigest(fx.target), before, what);
    } catch (error) {
      failures.push(`${what}: ${/** @type {Error} */ (error).message}`);
    }
  }
  assert.deepEqual(failures, [], failures.join('\n'));
});

test('ANTI-REGRESSION: init refuses unsafe Codex config without writes or value disclosure', async (t) => {
  const path = '.codex/config.toml';
  const sentinel = 'PRIVATE_CONFIG_SENTINEL_724';
  const needsChange = `model_auto_compact_token_limit = 300000\nsecret = "${sentinel}"\n`;
  const invalid = /** @type {[string, string | Buffer, RegExp][]} */ ([
    ['invalid UTF-8', Buffer.concat([Buffer.from(`secret = "${sentinel}"\n`), Buffer.from([0xff])]), /UTF-8/i],
    ['malformed TOML', `secret = "${sentinel}\n`, /TOML/i],
    ['duplicate-key TOML', `secret = "${sentinel}"\nsecret = "again"\n`, /TOML/i],
    ...['0', '-1', '1.5', '200000.0', `"${sentinel}"`, 'true', 'inf', 'nan', '9007199254740992'].map((value) => [
      `invalid threshold ${value === `"${sentinel}"` ? 'string' : value}`,
      `model_auto_compact_token_limit = ${value}\nsecret = "${sentinel}"\n`, /positive|safe.integer|threshold/i,
    ]),
  ]);
  const cases = /** @type {[string, (fx: Fixture) => void, RegExp][]} */ (invalid.map(([what, bytes, diagnostic]) => [what, (fx) => write(fx.target, path, bytes), diagnostic]));
  if (FILE_SYMLINKS) cases.push(
    ['final symlink', (fx) => {
      const alias = join(fx.base, 'alias.toml');
      writeFileSync(alias, needsChange);
      mkdirSync(join(fx.target, '.codex'));
      symlinkSync(alias, join(fx.target, path), 'file');
    }, /symlink|link/i],
    ['linked parent', (fx) => {
      const alias = join(fx.base, 'alias');
      mkdirSync(alias);
      writeFileSync(join(alias, 'config.toml'), needsChange);
      symlinkSync(alias, join(fx.target, '.codex'), 'junction');
    }, /symlink|link/i],
  );
  cases.push(['hard-linked config needing change', (fx) => {
    const alias = join(fx.base, 'alias.toml');
    writeFileSync(alias, needsChange);
    mkdirSync(join(fx.target, '.codex'));
    linkSync(alias, join(fx.target, path));
  }, /hard.link|link/i]);
  const failures = [];
  for (const [what, arrange, diagnostic] of cases) {
    try {
      const fx = fixture(t, PARSER_FILES);
      arrange(fx);
      const before = treeDigest(fx.base);
      const answers = answersFor({ runtimes: ['codex'], board: { owner: BOARD.owner, ownerType: BOARD.ownerType, repository: BOARD.repository, create: true } });
      const run = await command(fx, answers, creationReplies(12));
      assert.equal(run.code, 1, `${what}: unsafe config must fail preflight`);
      assert.deepEqual(run.calls, [], `${what}: no external mutation or call`);
      assert.deepEqual(treeDigest(fx.base), before, `${what}: preserve target and aliases`);
      const output = run.lines.join('\n');
      assert.ok(output.includes(path), `${what}: name the config path`);
      assert.ok(diagnostic.test(output), `${what}: name the refusal cause`);
      assert.ok(/repair|fix|correct|valid|remove|restore|replace|unlink/i.test(output), `${what}: give repair advice`);
      assert.ok(!output.includes(sentinel), `${what}: never disclose input values`);
    } catch (error) {
      failures.push(`${what}: ${/** @type {Error} */ (error).message}`);
    }
  }
  assert.deepEqual(failures, [], failures.join('\n'));
});

test('applyInstall refuses a Codex config that became hard-linked after the preflight and writes nothing through it', async (t) => {
  const path = '.codex/config.toml';
  const SHARED = 'secret = "kept"\n';
  const fx = fixture(t, PARSER_FILES);
  const alias = join(fx.base, 'alias.toml');
  writeFileSync(alias, SHARED);
  write(fx.target, path, SHARED);
  const answers = answersFor({ runtimes: ['codex'] });
  const { refusals, state } = check(fx, answers);
  assert.deepEqual(refusals, []);
  const { writes } = renderInstall({ source: fx.source, manifest: fx.manifest, target: fx.target, answers, board: BOARD, state });
  const planned = pathsOf(writes);
  assert.ok(planned.includes(path), 'the config is planned for a write');
  const relink = () => {
    rmSync(join(fx.target, path));
    linkSync(alias, join(fx.target, path));
  };

  await plantedAtPublication(t, join(fx.target, path), relink, () => assert.rejects(
    applyInstall({ target: fx.target, manifest: fx.manifest, writes, state, env: fx.env }),
    (err) => {
      const thrown = /** @type {InstallError} */ (err);
      assert.equal(thrown.restored, true);
      assert.equal(thrown.message, `The install was refused and the previous files were restored: ${path} is hard-linked, so it was not overwritten; replace the link with an independent file.`);
      return true;
    },
  ));
  assert.equal(readFileSync(alias, 'utf8'), SHARED);
  assert.equal(read(fx.target, path), SHARED);
});

// Literal generated-format input and GitHub reply are independent of the constructors being extended.
const PREPARED_BOARD = { owner: 'acme-org', ownerType: 'organization', repository: 'widgets', project: 7 };
const PREPARED_CONFIG = `// board-config.mjs: the one home for every board value the board reader and writers use. Written by fabraik init.

export const BOARD_OWNER = "acme-org";
export const BOARD_OWNER_TYPE = "organization";
export const BOARD_PROJECT_NUMBER = 7;
export const BOARD_REPOSITORY = "widgets";

export const STATUS_OPTIONS = ["Backlog","Ready","In progress","Awaiting push","In review","Done"];
export const PICKABLE_STATUSES = ["Backlog","Ready"];
export const WAIT_STATUSES = ["Awaiting push"];
export const TERMINAL_STATUSES = ["Done"];

export const ROUTING_FIELD = null;
export const ROUTING_OPTIONS = [];
export const PARKED_LANE = {"field":"Lane","option":"Waiting for product"};
export const KIND_LABELS = {"epic":"work-item","feature":"enhancement","task":"task","bug":"bug","docs":"documentation"};
`;

function preparedProjectReply(changes = {}) {
  const nodes = [
    { id: 'PVTF_title', name: 'Title', dataType: 'TITLE' },
    boardField('PVTSSF_status', 'Status', ['Backlog', 'Ready', 'In progress', 'Awaiting push', 'In review', 'Done']),
    boardField('PVTSSF_lane', 'Lane', ['Ours', 'Waiting for product']),
  ];
  return JSON.stringify({ data: { organization: { login: 'acme-org', projectV2: {
    id: 'PVT_prepared', number: 7, closed: false, fields: { totalCount: nodes.length, nodes }, ...changes,
  } } } });
}

test('init preserves a supported generated organisation board profile', async (t) => {
  const fx = fixture(t);
  const answers = answersFor({ board: PREPARED_BOARD });
  write(fx.target, BOARD_CONFIG, PREPARED_CONFIG);
  const first = await command(fx, answers, [preparedProjectReply()]);
  assert.equal(first.code, 0, first.lines.join('\n'));
  assert.equal(read(fx.target, BOARD_CONFIG), PREPARED_CONFIG);
  assert.deepEqual(verifyManifest(fx.target), []);
  assert.equal(first.calls.length, 1);
  assert.deepEqual(first.calls[0].slice(0, 3), ['api', 'graphql', '-f']);
  assert.match(first.calls[0][3], /^query=query \{ organization\(login:"acme-org"\) \{ login projectV2\(number:7\)/);
  assert.doesNotMatch(first.calls[0][3], /mutation|items\(/);

  const tracker = read(fx.target, 'docs/ISSUE-TRACKER.md');
  assert.doesNotMatch(tracker, /Workstream|Go-to-market|Product|Platform/);
  assert.ok(tracker.includes('node scripts/board-add.mjs <issue#> <Status>'));
  assert.ok(!tracker.includes('<routing option>'));
  for (const key of ['KIND_LABELS', 'KIND_LABELS.epic', 'PARKED_LANE', 'scripts/lib/board-config.mjs']) {
    assert.ok(tracker.includes(key), key);
  }
  assert.doesNotMatch(tracker, /`epic`|`enhancement`|`task`|`bug`|`documentation`|work-item|Waiting for product/);
  const labelStep = first.lines.find((line) => line.includes('GitHub issue-kind labels'));
  assert.ok(labelStep?.includes('`KIND_LABELS`') && labelStep.includes('`scripts/lib/board-config.mjs`'), first.lines.join('\n'));
  assert.doesNotMatch(labelStep, /`epic`/);

  const before = treeDigest(fx.target);
  const again = await command(fx, answers, [preparedProjectReply()]);
  assert.equal(again.code, 3, again.lines.join('\n'));
  assert.deepEqual(treeDigest(fx.target), before);
  assert.deepEqual(again.calls, first.calls, 'repeated init makes only the same schema query');
});

test('ANTI-REGRESSION: supported board profiles refuse unsafe input before writes', async (t) => {
  const slot = (name, literal) => PREPARED_CONFIG.replace(new RegExp(`^export const ${name} = .*;$`, 'm'), `export const ${name} = ${literal};`);
  const cases = /** @type {[string, string | ((marker: string) => string)][]} */ ([
    ['wrong owner', PREPARED_CONFIG.replace('"acme-org"', '"other-org"')],
    ['wrong owner type', PREPARED_CONFIG.replace('"organization"', '"user"')],
    ['wrong repository', PREPARED_CONFIG.replace('"widgets"', '"other-repository"')],
    ['wrong project', slot('BOARD_PROJECT_NUMBER', '8')],
    ['missing export', PREPARED_CONFIG.replace('export const ROUTING_FIELD = null;\n', '')],
    ['extra export', `${PREPARED_CONFIG}export const EXTRA = null;\n`],
    ['duplicate export', `${PREPARED_CONFIG}export const ROUTING_FIELD = null;\n`],
    ['altered comment', PREPARED_CONFIG.replace('Written by fabraik init.', 'Our prepared board.')],
    ['malformed JSON', slot('PARKED_LANE', '{"field":"Lane",}')],
    ['duplicate JSON property', slot('PARKED_LANE', '{"field":"Other","field":"Lane","option":"Waiting for product"}')],
    ['routing field type', slot('ROUTING_FIELD', '7')],
    ['routing options type', slot('ROUTING_OPTIONS', '"none"')],
    ['null routing with options', slot('ROUTING_OPTIONS', '["Product"]')],
    ['canonical routing without its options', slot('ROUTING_FIELD', '"Workstream"')],
    ['arbitrary routing vocabulary', slot('ROUTING_FIELD', '"Team"')],
    ['parked lane array', slot('PARKED_LANE', '[]')],
    ['parked lane scalar', slot('PARKED_LANE', 'true')],
    ['missing parked key', slot('PARKED_LANE', '{"field":"Lane"}')],
    ['extra parked key', slot('PARKED_LANE', '{"field":"Lane","option":"Waiting for product","extra":true}')],
    ['parked Status collision', slot('PARKED_LANE', '{"field":"Status","option":"Waiting for product"}')],
    ['parked routing collision', slot('ROUTING_FIELD', '"Workstream"').replace('ROUTING_OPTIONS = []', 'ROUTING_OPTIONS = ["Go-to-market","Product","Platform"]').replace('"field":"Lane"', '"field":"Workstream"')],
    ['empty parked field', slot('PARKED_LANE', '{"field":"","option":"Waiting for product"}')],
    ['non-string parked option', slot('PARKED_LANE', '{"field":"Lane","option":7}')],
    ['parked whitespace', slot('PARKED_LANE', '{"field":" Lane","option":"Waiting for product"}')],
    ['parked control character', slot('PARKED_LANE', '{"field":"Lane","option":"Wait\\nthere"}')],
    ['parked quote', slot('PARKED_LANE', '{"field":"Lane","option":"Wait\\"there"}')],
    ['parked backslash', slot('PARKED_LANE', '{"field":"Lane","option":"Wait\\\\there"}')],
    ['kind labels array', slot('KIND_LABELS', '[]')],
    ['kind labels null', slot('KIND_LABELS', 'null')],
    ['missing kind key', slot('KIND_LABELS', '{"feature":"enhancement","task":"task","bug":"bug","docs":"documentation"}')],
    ['extra kind key', PREPARED_CONFIG.replace('"docs":"documentation"', '"docs":"documentation","other":"other"')],
    ['duplicate kind label', PREPARED_CONFIG.replace('"epic":"work-item"', '"epic":"task"')],
    ['non-string kind label', PREPARED_CONFIG.replace('"epic":"work-item"', '"epic":7')],
    ['empty kind label', PREPARED_CONFIG.replace('"epic":"work-item"', '"epic":""')],
    ['kind label whitespace', PREPARED_CONFIG.replace('"epic":"work-item"', '"epic":"work-item "')],
    ['kind label control character', PREPARED_CONFIG.replace('"epic":"work-item"', '"epic":"work\\nitem"')],
    ['kind label C1 control character', PREPARED_CONFIG.replace('"epic":"work-item"', `"epic":${JSON.stringify('work\u0085item')}`)],
    ['kind label quote', PREPARED_CONFIG.replace('"epic":"work-item"', '"epic":"work\\"item"')],
    ['kind label backslash', PREPARED_CONFIG.replace('"epic":"work-item"', '"epic":"work\\\\item"')],
    ['added statement', (marker) => `${PREPARED_CONFIG}process.getBuiltinModule('node:fs').writeFileSync(${JSON.stringify(marker)}, 'ran');\n`],
    ['added import', (marker) => `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(marker)}, 'ran');\n${PREPARED_CONFIG}`],
    ['call expression', (marker) => slot('PARKED_LANE', `(process.getBuiltinModule('node:fs').writeFileSync(${JSON.stringify(marker)}, 'ran'), {"field":"Lane","option":"Waiting for product"})`)],
  ]);
  for (const [name, input] of cases) {
    await t.test(name, async (t) => {
      const fx = fixture(t);
      const marker = join(fx.base, 'marker');
      write(fx.target, BOARD_CONFIG, typeof input === 'function' ? input(marker) : input);
      const before = treeDigest(fx.target);
      const run = await command(fx, answersFor({ board: PREPARED_BOARD }), []);
      assert.equal(run.code, 1, run.lines.join('\n'));
      assert.ok(run.lines.some((line) => line.startsWith(`${BOARD_CONFIG}: `) && /run again|supported|correct/i.test(line)), run.lines.join('\n'));
      assert.deepEqual(run.calls, []);
      assert.deepEqual(treeDigest(fx.target), before);
      assert.equal(existsSync(marker), false, 'the target configuration must never execute');
    });
  }
});

test('ANTI-REGRESSION: configured board schema failures leave the target unchanged', async (t) => {
  const reply = JSON.parse(preparedProjectReply());
  const fields = reply.data.organization.projectV2.fields.nodes;
  const cases = /** @type {[string, string, RegExp][]} */ ([
    ['wrong owner', preparedProjectReply().replace('"login":"acme-org"', '"login":"other-org"'), /other-org/],
    ['wrong root', preparedProjectReply().replace('"organization":', '"user":'), /organization|organisation/],
    ['wrong project', preparedProjectReply({ number: 8 }), /project 8/],
    ['closed board', preparedProjectReply({ closed: true }), /closed/],
    ['missing Lane', preparedProjectReply({ fields: { totalCount: 2, nodes: fields.slice(0, 2) } }), /Lane/],
    ['missing parked option', preparedProjectReply({ fields: { totalCount: 3, nodes: [...fields.slice(0, 2), boardField('lane', 'Lane', ['Ours'])] } }), /Waiting for product/],
    ['wrong field type', preparedProjectReply({ fields: { totalCount: 3, nodes: [...fields.slice(0, 2), { ...fields[2], dataType: 'TEXT' }] } }), /Lane|single.select/i],
    ['missing Status option', preparedProjectReply({ fields: { totalCount: 3, nodes: [fields[0], boardField('status', 'Status', ['Backlog', 'Ready', 'In progress', 'Awaiting push', 'In review']), fields[2]] } }), /Status/],
    ['duplicate required field', preparedProjectReply({ fields: { totalCount: 4, nodes: [...fields, { ...fields[2], id: 'other_lane' }] } }), /Lane|duplicate|ambiguous/i],
    ['duplicate option', preparedProjectReply({ fields: { totalCount: 3, nodes: [...fields.slice(0, 2), boardField('lane', 'Lane', ['Ours', 'Waiting for product', 'Waiting for product'])] } }), /Lane|duplicate/i],
    ['incomplete connection', preparedProjectReply({ fields: { totalCount: 4, nodes: fields } }), /fields|fetched|complete/i],
    ['malformed connection', preparedProjectReply({ fields: { totalCount: 3, nodes: null } }), /fields|malformed/i],
    ['invalid JSON', 'not JSON', /JSON|Unexpected token/i],
  ]);
  for (const [name, response, cause] of cases) {
    await t.test(name, async (t) => {
      const fx = fixture(t);
      write(fx.target, BOARD_CONFIG, PREPARED_CONFIG);
      const before = treeDigest(fx.target);
      const run = await command(fx, answersFor({ board: PREPARED_BOARD }), [response]);
      assert.equal(run.code, 1, run.lines.join('\n'));
      assert.equal(run.calls.length, 1, 'the prepared profile must reach the read-only schema check');
      assert.deepEqual(run.calls[0].slice(0, 3), ['api', 'graphql', '-f']);
      assert.doesNotMatch(run.calls[0][3], /mutation|items\(/);
      assert.ok(run.lines.some((line) => line.includes(BOARD_CONFIG)), run.lines.join('\n'));
      assert.match(run.lines.join('\n'), cause);
      assert.deepEqual(treeDigest(fx.target), before);
    });
  }
});

test('init accepts only a distinct repository root across native path spellings', async (t) => {
  const fx = fixture(t);
  const initialized = spawnSync('git', ['init', '--quiet', fx.source], { encoding: 'utf8', env: fx.env });
  assert.equal(initialized.status, 0, initialized.stderr);
  const child = join(fx.target, 'child');
  const nonRepository = join(fx.base, 'non-repository');
  mkdirSync(child);
  mkdirSync(nonRepository);
  const topLevel = spawnSync('git', ['-C', fx.source, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', env: fx.env });
  assert.equal(topLevel.status, 0, topLevel.stderr);
  const gitSource = topLevel.stdout.trim();
  const before = treeDigest(fx.base);
  const cases = [
    { target: child, source: fx.source, diagnostic: `${child} is not the top folder of a git repository, so nothing was installed. Run \`git init\` there, or name the top folder of the repository, and run again.` },
    { target: nonRepository, source: fx.source, diagnostic: `${nonRepository} is not the top folder of a git repository, so nothing was installed. Run \`git init\` there, or name the top folder of the repository, and run again.` },
    { target: fx.source, source: gitSource, diagnostic: `${fx.source} is the copy of the workflow this command installs from, so nothing was installed. Name the repository to install into and run again.` },
    { target: gitSource, source: fx.source, diagnostic: `${gitSource} is the copy of the workflow this command installs from, so nothing was installed. Name the repository to install into and run again.` },
  ];
  for (const { target, source, diagnostic } of cases) {
    let asked = 0;
    let boardCalls = 0;
    const lines = [];
    const code = await runInit({
      yes: true,
      source, target, env: fx.env,
      readAnswers: async () => {
        asked += 1;
        return answersFor();
      },
      exec: () => {
        boardCalls += 1;
        throw new Error('unexpected board call');
      },
      log: (line) => lines.push(line),
    });
    t.diagnostic(`refused target=${JSON.stringify(target)} code=${code} answer calls=${asked} board calls=${boardCalls} diagnostics=${JSON.stringify(lines)}`);
    assert.equal(code, 1);
    assert.deepEqual(lines, [diagnostic]);
    assert.equal(asked, 0);
    assert.equal(boardCalls, 0);
    assert.deepEqual(treeDigest(fx.base), before);
  }

  const accepted = await command(fx, answersFor(), [projectReply(BOARD.project)]);
  assert.equal(accepted.code, 0, accepted.lines.join('\n'));
  assert.deepEqual(verifyManifest(fx.target), []);
});

test('init installs a distinct repository when Windows native directory resolution is unavailable', {
  skip: process.platform !== 'win32' && 'the real directory identity interpreter is Windows-only',
}, async (t) => {
  const fx = fixture(t);
  for (const name of ['source', 'target']) {
    const literal = join(fx.base, `${name} literal';$é`);
    fs.renameSync(fx[name], literal);
    fx[name] = literal;
  }
  const absoluteSource = fx.source;
  const absoluteTarget = fx.target;
  const callerCwd = process.cwd();
  const relativeSource = "./source literal';$é";
  const relativeTarget = "./target literal';$é";
  const bridges = [];
  const nativeSpawn = childProcess.spawnSync;
  const resolution = t.mock.method(fs.realpathSync, 'native', () => {
    throw Object.assign(new Error('native directory resolution unavailable for the wire observer'), { code: 'EISDIR' });
  });
  const processes = t.mock.method(childProcess, 'spawnSync', (file, args, options) => {
    const run = nativeSpawn(file, args, options);
    if (args.includes('-EncodedCommand') && /powershell\.exe$/i.test(file)) {
      bridges.push({ paths: JSON.parse(options.input), cwd: options.cwd, status: run.status, stdout: run.stdout, stderr: run.stderr, error: run.error, signal: run.signal });
    }
    return run;
  });
  syncBuiltinESMExports();
  let accepted;
  try {
    process.chdir(fx.base);
    accepted = await command({ ...fx, source: relativeSource, target: relativeTarget }, answersFor(), [projectReply(BOARD.project)]);
  } finally {
    process.chdir(callerCwd);
    resolution.mock.restore();
    processes.mock.restore();
    syncBuiltinESMExports();
  }

  t.diagnostic('Relative identity observation ' + JSON.stringify({
    callerCwd: fx.base,
    relativeSource, relativeTarget, code: accepted.code, statuses: bridges.map(({ status }) => status),
    firstPaths: bridges[0]?.paths, childCwd: bridges[0]?.cwd, diagnostics: accepted.lines,
  }));
  assert.equal(bridges.length, 2, 'both identity guards must reach the real Windows interpreter');
  assert.equal(bridges[0].paths[1], absoluteTarget);
  assert.deepEqual(bridges[1].paths, [absoluteTarget, absoluteSource], 'literal punctuation and Unicode must reach the interpreter as unchanged data');
  for (const bridge of bridges) {
    assert.equal(bridge.status, 0, bridge.stderr);
    assert.equal(bridge.error, undefined);
    assert.equal(bridge.signal, null);
  }
  assert.deepEqual(bridges.map(({ stdout }) => stdout), ['same', 'different']);
  assert.equal(accepted.code, 0, accepted.lines.join('\n'));
  assert.deepEqual(verifyManifest(absoluteTarget), []);
});

test('init refuses Windows directory identity failures before questions or writes', {
  skip: process.platform !== 'win32' && 'the real directory identity interpreter is Windows-only',
}, async (t) => {
  const fx = fixture(t);
  const source = join(fx.base, 'absent-source');
  assert.equal(existsSync(source), false, 'the identity oracle requires a deliberately absent source');
  const before = treeDigest(fx.target);
  const bridges = [];
  const nativeSpawn = childProcess.spawnSync;
  const resolution = t.mock.method(fs.realpathSync, 'native', () => {
    throw Object.assign(new Error('native directory resolution unavailable for the wire observer'), { code: 'EISDIR' });
  });
  const processes = t.mock.method(childProcess, 'spawnSync', (file, args, options) => {
    const run = nativeSpawn(file, args, options);
    if (args.includes('-EncodedCommand') && /powershell\.exe$/i.test(file)) {
      bridges.push({ paths: JSON.parse(options.input), temporary: options.cwd, status: run.status, stdout: run.stdout, error: run.error, signal: run.signal });
    }
    return run;
  });
  syncBuiltinESMExports();
  let asked = 0;
  let boardCalls = 0;
  let code;
  let thrown;
  const lines = [];
  try {
    code = await runInit({
      yes: true,
      source, target: fx.target, env: fx.env,
      readAnswers: async () => { asked += 1; return answersFor(); },
      exec: () => { boardCalls += 1; throw new Error('unexpected board call'); },
      log: (line) => lines.push(line),
    });
  } catch (error) {
    thrown = error;
  } finally {
    resolution.mock.restore();
    processes.mock.restore();
    syncBuiltinESMExports();
  }

  assert.equal(bridges.length, 2, 'both actual comparisons must execute before the missing-source identity failure');
  assert.equal(bridges[0].status, 0);
  assert.equal(bridges[0].stdout, 'same');
  assert.deepEqual(bridges[1].paths, [fx.target, source]);
  assert.equal(bridges[1].status, 1, 'the real interpreter must fail resolving the absent source');
  for (const bridge of bridges) {
    assert.equal(bridge.error, undefined);
    assert.equal(bridge.signal, null);
    assert.equal(existsSync(bridge.temporary), false, 'each observed owned compiler directory must be removed');
  }
  assert.equal(asked, 0);
  assert.equal(boardCalls, 0);
  assert.deepEqual(treeDigest(fx.target), before);
  t.diagnostic(`Real identity calls=${bridges.length}, statuses=${bridges.map(({ status }) => status).join(',')}, questions=${asked}, board calls=${boardCalls}, thrown=${thrown?.message ?? 'none'}`);
  assert.equal(thrown, undefined, 'identity failure must return controlled exit 1 instead of rejecting');
  assert.equal(code, 1);
  assert.deepEqual(lines, ['Directory identity could not be verified, so nothing was installed. Check that the source and target folders exist and are accessible and that Windows PowerShell is available, then run again.']);
});

test('init bounds the Windows identity process and rejects unavailable results', {
  skip: process.platform !== 'win32' && 'the Windows identity process boundary is Windows-only',
}, async (t) => {
  const fx = fixture(t);
  const before = treeDigest(fx.base);
  const top = spawnSync('git', ['-C', fx.target, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', env: fx.env });
  assert.equal(top.status, 0, top.stderr);
  const gitTarget = top.stdout.replace(/\n$/, '');
  const rootEntries = Object.entries(process.env).filter(([name]) => name.toUpperCase() === 'SYSTEMROOT');
  const systemRoot = rootEntries[0]?.[1];
  assert.ok(systemRoot && win32.isAbsolute(systemRoot), 'the boundary fixture requires the actual absolute Windows SystemRoot');
  const system32 = win32.join(systemRoot, 'System32');
  const powershell = win32.join(system32, 'WindowsPowerShell', 'v1.0');
  const env = { ...fx.env, SystemRoot: win32.join('Z:/', 'untrusted-root'), PSModulePath: win32.join('Z:/', 'untrusted-modules'), TEMP: win32.join('Z:/', 'untrusted-temp') };
  const refusal = 'Directory identity could not be verified, so nothing was installed. Check that the source and target folders exist and are accessible and that Windows PowerShell is available, then run again.';
  const nativeSpawn = childProcess.spawnSync;
  const nativeMkdtemp = fs.mkdtempSync;
  const nativeRemove = fs.rmSync;
  const allOwned = new Set();
  let mode;
  let bridges;
  let made;
  let nativeCalls;
  let encoded;
  const setRoot = (value) => {
    for (const name of Object.keys(process.env)) if (name.toUpperCase() === 'SYSTEMROOT') delete process.env[name];
    if (value !== undefined) process.env.SystemRoot = value;
  };
  const restoreRoot = () => {
    setRoot(undefined);
    for (const [name, value] of rootEntries) process.env[name] = value;
  };
  const resolution = t.mock.method(fs.realpathSync, 'native', (path) => {
    const guard = nativeCalls++;
    if (mode.fast) return path === fx.source ? 'native-source' : 'native-target';
    if (mode.invalidRoot && guard === mode.position) setRoot(mode.root);
    const code = mode.nativeError && guard === mode.position ? 'EACCES' : 'EISDIR';
    throw Object.assign(new Error('injected native directory error'), { code });
  });
  const workspace = t.mock.method(fs, 'mkdtempSync', (prefix, ...args) => {
    const owned = nativeMkdtemp(prefix, ...args);
    allOwned.add(owned);
    made.push({ path: owned, prefix });
    return owned;
  });
  const processes = t.mock.method(childProcess, 'spawnSync', (file, args, options) => {
    if (file === 'git') return nativeSpawn(file, args, options);
    const at = bridges.length;
    bridges.push({ file, args, options });
    return mode.replies?.[at] ?? { status: 0, stdout: at === 0 ? 'same' : 'different', stderr: '', signal: null };
  });
  const cleanup = t.mock.method(fs, 'rmSync', (path, options) => {
    if (mode.cleanup && allOwned.has(path) && bridges.length - 1 === mode.position) throw new Error('injected owned-temp cleanup failure');
    return nativeRemove(path, options);
  });
  syncBuiltinESMExports();
  try {
    const observe = async (selected) => {
      mode = selected;
      bridges = [];
      made = [];
      nativeCalls = 0;
      let asked = 0;
      let boardCalls = 0;
      let code;
      let thrown;
      const lines = [];
      try {
        code = await runInit({
          yes: true,
          source: fx.source, target: fx.target, env,
          readAnswers: async () => {
            asked += 1;
            if (!selected.later) throw new Error('later answer boundary');
            return answersFor();
          },
          exec: () => { boardCalls += 1; throw new Error('later board boundary'); },
          log: (line) => {
            lines.push(line);
            if (selected.later && line === 'The board was not accepted and nothing was written: later board boundary') throw new Error('later diagnostic callback failure');
          },
        });
      } catch (error) {
        thrown = error;
      } finally {
        restoreRoot();
      }
      // Assertions stay outside the product catch: a caught assertion would otherwise imitate honest refusal.
      for (const [i, bridge] of bridges.entries()) {
        assert.equal(bridge.file, win32.join(powershell, 'powershell.exe'));
        assert.deepEqual(bridge.args.slice(0, 3), ['-NoProfile', '-NonInteractive', '-EncodedCommand']);
        assert.equal(bridge.args.length, 4);
        assert.equal(typeof bridge.args[3], 'string');
        encoded ??= bridge.args[3];
        assert.equal(bridge.args[3], encoded, 'the script must remain fixed across path data and outcomes');
        const script = Buffer.from(bridge.args[3], 'base64').toString('utf16le');
        assert.equal(script.includes(fx.source) || script.includes(fx.target), false, 'literal paths must never enter script text');
        assert.equal(bridge.options.input, JSON.stringify(i === 0 ? [win32.normalize(gitTarget), fx.target] : [fx.target, fx.source]));
        assert.equal(bridge.options.encoding, 'utf8');
        assert.equal(bridge.options.timeout, 30_000, 'the Windows identity process must refuse after the fixed 30-second deadline');
        assert.equal(bridge.options.shell, false);
        assert.equal(bridge.options.cwd, made[i].path);
        assert.equal(made[i].prefix, join(tmpdir(), 'fabraik-init-identity-'));
        assert.deepEqual(bridge.options.env, {
          SystemRoot: systemRoot, WINDIR: systemRoot, ComSpec: win32.join(system32, 'cmd.exe'),
          PATH: `${system32};${systemRoot}`, PSModulePath: win32.join(powershell, 'Modules'),
          TEMP: made[i].path, TMP: made[i].path,
        }, 'only the seven fixed trusted entries may reach the child');
      }
      assert.equal(made.length, bridges.length);
      for (const [i, owned] of made.entries()) {
        assert.equal(existsSync(owned.path), selected.cleanup === true && i === selected.position, 'only the exact injected retained workspace may survive');
      }
      assert.deepEqual(treeDigest(fx.base), before, 'every scenario must leave the reused fixture untouched');
      return { code, thrown, lines, asked, boardCalls, bridges, made };
    };
    const noEffects = (actual) => {
      assert.equal(actual.thrown, undefined);
      assert.equal(actual.code, 1);
      assert.equal(actual.asked, 0);
      assert.equal(actual.boardCalls, 0);
    };
    const different = await observe({ replies: [{ status: 0, stdout: 'different' }] });
    noEffects(different);
    assert.equal(different.bridges.length, 1);
    assert.deepEqual(different.lines, [`${fx.target} is not the top folder of a git repository, so nothing was installed. Run \`git init\` there, or name the top folder of the repository, and run again.`]);
    const same = await observe({ replies: [{ status: 0, stdout: 'same' }, { status: 0, stdout: 'same' }] });
    noEffects(same);
    assert.equal(same.bridges.length, 2);
    assert.deepEqual(same.lines, [`${fx.target} is the copy of the workflow this command installs from, so nothing was installed. Name the repository to install into and run again.`]);

    const unavailable = [
      { status: 5, stdout: '', stderr: 'access denied' },
      { status: null, stdout: '', error: Object.assign(new Error('spawn denied'), { code: 'EACCES' }) },
      { status: null, stdout: '', error: Object.assign(new Error('identity deadline expired'), { code: 'ETIMEDOUT' }) },
      { status: null, stdout: '', signal: 'SIGTERM' },
      { status: 0, stdout: 'same\n' },
      { status: 0, stdout: '' },
    ];
    for (const position of [0, 1]) {
      for (const reply of unavailable) {
        const replies = position === 0 ? [reply] : [{ status: 0, stdout: 'same' }, reply];
        const failed = await observe({ replies });
        noEffects(failed);
        assert.equal(failed.bridges.length, position + 1);
        assert.deepEqual(failed.lines, [refusal]);
      }
      const native = await observe({ nativeError: true, position });
      noEffects(native);
      assert.equal(native.bridges.length, position, 'non-EISDIR native failure must not start its own process');
      assert.deepEqual(native.lines, [refusal]);
      for (const root of [undefined, 'relative-windows']) {
        const invalid = await observe({ invalidRoot: true, root, position });
        noEffects(invalid);
        assert.equal(invalid.bridges.length, position, 'missing or relative actual SystemRoot must refuse before process/temp creation');
        assert.deepEqual(invalid.lines, [refusal]);
      }
      const retained = await observe({ cleanup: true, position });
      noEffects(retained);
      assert.equal(retained.bridges.length, position + 1);
      const owned = retained.made[position].path;
      assert.deepEqual(retained.lines, [`The temporary directory ${JSON.stringify(owned)} could not be removed after checking directory identity, so nothing was installed. Remove that directory when no check is running, then run again.`]);
      nativeRemove(owned, { recursive: true, force: true });
    }
    const fast = await observe({ fast: true });
    assert.equal(fast.thrown, undefined);
    assert.equal(fast.code, 2);
    assert.deepEqual(fast.lines, ['later answer boundary']);
    assert.equal(fast.asked, 1);
    assert.equal(fast.boardCalls, 0);
    assert.equal(fast.bridges.length, 0);
    assert.equal(fast.made.length, 0, 'native success must avoid compiler workspace creation');
    const later = await observe({ later: true });
    assert.equal(later.thrown?.message, 'later diagnostic callback failure', 'later callbacks must remain outside the identity catch');
    assert.equal(later.asked, 1);
    assert.equal(later.boardCalls, 1);
    assert.equal(later.bridges.length, 2);
  } finally {
    resolution.mock.restore();
    workspace.mock.restore();
    processes.mock.restore();
    cleanup.mock.restore();
    syncBuiltinESMExports();
    restoreRoot();
    for (const path of allOwned) nativeRemove(path, { recursive: true, force: true });
  }
});

const creations = (calls) => calls.filter((args) => args[0] === 'project' && args[1] === 'create');
const readOf = (number) => new RegExp(`^query=query \\{ user\\(login:"${BOARD.owner}"\\) \\{ login projectV2\\(number:${number}\\)`);

test('init verifies the board before it writes anything: a board that fails the check leaves the target exactly as it was', async (t) => {
  const refused = fixture(t);
  const before = treeDigest(refused.target);
  const closed = await command(refused, answersFor(), [projectReply(BOARD.project, { closed: true })]);
  assert.equal(closed.code, 1);
  assert.equal(closed.calls.length, 1);
  assert.match(closed.lines.at(-1), /^The board was not accepted and nothing was written: .*is closed/);
  assert.deepEqual(treeDigest(refused.target), before);

  // The same answers with a board the check accepts install, so it is the board that held the first run back.
  const accepted = fixture(t);
  assert.equal((await command(accepted, answersFor(), [projectReply(BOARD.project)])).code, 0);
  assert.deepEqual(verifyManifest(accepted.target), []);
});

// Plants `bytes`, `'not json'` unless given, in the settings file right after the activation's settings recheck has
// read it, which is the first read of that file once this run has set core.hooksPath (`afterHooks` runs on that call).
// It is a one-shot wrapper over fs.readFileSync, so the manifest check that follows reads the planted bytes.
/** @param {(nativeSpawn: typeof childProcess.spawnSync, options: import('node:child_process').SpawnSyncOptionsWithStringEncoding) => void} [afterHooks] */
function plantSettingsAfterRecheck(t, fx, afterHooks, bytes = 'not json') {
  const nativeSpawn = childProcess.spawnSync;
  const nativeRead = fs.readFileSync;
  let armed = false;
  let planted = false;
  const processes = t.mock.method(childProcess, 'spawnSync', (file, args, options) => {
    const result = nativeSpawn(file, args, options);
    if (!armed && file === 'git' && Array.isArray(args) && args[2] === 'config' && args.slice(-2).join(' ') === 'core.hooksPath .githooks' && result.status === 0) {
      armed = true;
      afterHooks?.(nativeSpawn, options);
    }
    return result;
  });
  const reads = t.mock.method(fs, 'readFileSync', (path, ...rest) => {
    const result = nativeRead(path, ...rest);
    if (armed && !planted && String(path) === join(fx.target, SETTINGS)) {
      planted = true;
      writeFileSync(join(fx.target, SETTINGS), bytes);
    }
    return result;
  });
  syncBuiltinESMExports();
  return {
    armed: () => armed,
    planted: () => planted,
    restore() {
      processes.mock.restore();
      reads.mock.restore();
      syncBuiltinESMExports();
    },
  };
}

test('a final manifest check that cannot run restores the prior tree and hooks setting, exit 1, where the board already existed', async (t) => {
  const answers = answersFor();
  const fx = fixture(t);
  const planned = pathsOf(plan(fx, answers).writes).filter((path) => path !== SETTINGS);
  // The settings file cannot be read as settings by the final manifest check. The plant comes after the settings
  // binding because S6 refuses an earlier change. The file is a held one, so that the plant replaces a file this run
  // did not publish and the rollback restores the rest.
  write(fx.target, SETTINGS, heldSettings());
  const plant = plantSettingsAfterRecheck(t, fx);
  let run;
  try {
    run = await command(fx, answers, [projectReply(BOARD.project)]);
  } finally {
    plant.restore();
  }
  assert.ok(plant.planted(), 'the plant must follow the settings recheck');

  assert.equal(run.code, 1, run.lines.join('\n'));
  assert.equal(creations(run.calls).length, 0);
  assert.equal(run.lines.at(-1), `The install was refused and the previous files were restored: the installed manifest check could not be run (${SETTINGS}: is not valid JSON).`);
  assert.equal(read(fx.target, SETTINGS), 'not json');
  for (const path of planned) assert.ok(!existsSync(join(fx.target, path)), path);
  assert.equal(spawnSync('git', ['-C', fx.target, 'config', '--local', '--get', 'core.hooksPath'], { encoding: 'utf8', env: fx.env }).status, 1);
});

// new behaviour: the oracle is the hooks path and settings bytes the wrapper and the plant left, and the target before the run.
test('a rollback keeps an index row or hooks path changed after this run wrote it', async (t) => {
  await t.test('hooks path', async (child) => {
    const answers = answersFor();
    const fx = fixture(child);
    const planned = pathsOf(plan(fx, answers).writes).filter((path) => path !== SETTINGS);
    let fired = false;
    // The plant comes after the settings binding because S6 refuses an earlier change.
    const plant = plantSettingsAfterRecheck(child, fx, (nativeSpawn, options) => {
      fired = true;
      const other = nativeSpawn('git', ['-C', fx.target, 'config', '--local', 'core.hooksPath', 'other'], options);
      assert.equal(other.status, 0, other.stderr);
    });
    let run;
    try {
      run = await command(fx, answers, [projectReply(BOARD.project)]);
    } finally {
      plant.restore();
    }
    const output = run.lines.join('\n');
    assert.ok(fired, 'the wrapper must set core.hooksPath to other right after this run set it');
    assert.equal(run.code, 4, output);
    assert.equal(spawnSync('git', ['-C', fx.target, 'config', '--local', 'core.hooksPath'], { encoding: 'utf8', env: fx.env }).stdout, 'other\n');
    assert.equal(read(fx.target, SETTINGS), 'not json');
    assert.deepEqual(planned.filter((path) => existsSync(join(fx.target, path))), []);
    assert.match(output, /core\.hooksPath/);
  });
});

// Security invariant: a repository-scoped git variable of the caller never moves a read or a write of this command to
// another repository. Git takes GIT_DIR as the repository of every command that inherits it, whatever `-C` names.
test('init reads and writes only in its target where its caller exported GIT_DIR for another repository', async (t) => {
  const fx = fixture(t);
  const other = join(fx.base, 'other');
  const made = spawnSync('git', ['init', '--quiet', other], { encoding: 'utf8', env: fx.env });
  assert.equal(made.status, 0, made.stderr);
  const otherConfig = read(other, '.git/config');

  const exported = { ...fx, env: { ...fx.env, GIT_DIR: join(other, '.git') } };
  const run = await command(exported, answersFor(), [projectReply(BOARD.project)]);
  assert.equal(run.code, 0, run.lines.join('\n'));
  const hooksPath = spawnSync('git', ['-C', fx.target, 'config', '--local', '--get', 'core.hooksPath'], { encoding: 'utf8', env: fx.env });
  assert.equal(hooksPath.stdout, '.githooks\n');
  assert.equal(read(other, '.git/config'), otherConfig);
  assert.deepEqual(verifyManifest(fx.target), []);
});

test('a second run after a permitted seat override was rendered is already installed and writes nothing', async (t) => {
  const SEAT = '.claude/agents/builder.md';
  const fx = fixture(t, { [SEAT]: '---\nname: builder\nmodel: sonnet\neffort: medium\nmaxTurns: 60\n---\nBuild the slice.\n' });
  const answers = answersFor();
  await install(fx, answers);

  const settings = { ...JSON.parse(read(fx.target, SETTINGS)), seats: { claude: { builder: { effort: 'high' } } } };
  write(fx.target, SETTINGS, `${JSON.stringify(settings, null, 2)}\n`);
  assert.deepEqual(renderSettings(fx.target), { seats: [SEAT], manifest: true });
  assert.deepEqual(verifyManifest(fx.target), [], 'the installed manifest check accepts the rendered override');

  const before = treeDigest(fx.target);
  const again = await command(fx, answers, [projectReply(BOARD.project)]);
  assert.equal(again.code, 3, again.lines.join('\n'));
  assert.equal(again.lines.at(-1), 'already installed: nothing written');
  assert.deepEqual(treeDigest(fx.target), before);
});

test('a second run whose receipt changed or vanished since the preflight exits 1, names the manifest and writes nothing', async (t) => {
  for (const { what, change } of [
    { what: 'removed', change: (/** @type {Fixture} */ fx) => rmSync(join(fx.target, MANIFEST_PATH)) },
    { what: 'changed', change: (/** @type {Fixture} */ fx) => appendFileSync(join(fx.target, MANIFEST_PATH), '\n') },
  ]) {
    const fx = fixture(t);
    const answers = answersFor();
    await install(fx, answers);
    let after;
    const again = await command(fx, answers, [() => {
      change(fx);
      after = treeDigest(fx.target);
      return projectReply(BOARD.project);
    }]);
    assert.equal(again.code, 1, `${what}: ${again.lines.join('\n')}`);
    assert.ok(again.lines.some((line) => line.startsWith(MANIFEST_PATH) && line.includes('since the preflight')), `${what}: ${again.lines.join('\n')}`);
    assert.equal(again.lines.includes('already installed: nothing written'), false, what);
    assert.deepEqual(treeDigest(fx.target), after, what);
  }
});

// new behaviour: the oracle is the plan's exit code and refusal naming the manifest and the link, and the tree as the
// plant left it. The link is planted as the kept notice is logged, once the install is rendered, because every read of
// rendering under `.agents` would otherwise meet it first and the receipt check would never be reached.
test('a second run whose receipt folder became a link to the same bytes after rendering exits 1, names the manifest and the link and writes nothing', async (t) => {
  const fx = fixture(t);
  const answers = answersFor();
  await install(fx, answers);
  write(fx.target, 'GLOSSARY.md', '# My glossary\n');
  const moved = join(fx.base, 'agents-moved');
  const lines = [];
  let after;
  const code = await runInit({
    yes: true,
    source: fx.source, target: fx.target, readAnswers: async () => answers, env: fx.env,
    exec: () => projectReply(BOARD.project),
    log: (line) => {
      lines.push(line);
      if (after === undefined && line.startsWith('GLOSSARY.md: ')) {
        fs.renameSync(join(fx.target, '.agents'), moved);
        folderLink(moved, join(fx.target, '.agents'));
        after = treeDigest(fx.target);
      }
    },
  });
  const output = lines.join('\n');
  assert.ok(after, 'the link must be planted as the kept glossary is logged');
  assert.equal(code, 1, output);
  assert.ok(lines.some((line) => line.startsWith(MANIFEST_PATH) && /its parent [^\n]* is a symlink/.test(line)), output);
  assert.equal(lines.includes('already installed: nothing written'), false, output);
  assert.deepEqual(treeDigest(fx.target), after);
});

// new behaviour: the oracle is the plan's exit code and the injected cause in a refusal naming the manifest, and the
// tree as it stood after the preflight.
test('a second run whose receipt cannot be read after the preflight exits 1, names the manifest and the cause and writes nothing', async (t) => {
  const fx = fixture(t);
  const answers = answersFor();
  await install(fx, answers);
  const receipt = join(fx.target, MANIFEST_PATH);
  const nativeRead = fs.readFileSync;
  let armed = false;
  let fired = false;
  const reading = t.mock.method(fs, 'readFileSync', (...args) => {
    if (armed && !fired && args[0] === receipt) {
      fired = true;
      throw Object.assign(new Error('EIO: i/o error, read'), { code: 'EIO' });
    }
    return Reflect.apply(nativeRead, fs, args);
  });
  syncBuiltinESMExports();
  let after;
  let failure;
  let run;
  try {
    run = await command(fx, answers, [() => {
      after = treeDigest(fx.target);
      armed = true;
      return projectReply(BOARD.project);
    }]).catch((error) => { failure = error; });
  } finally {
    reading.mock.restore();
    syncBuiltinESMExports();
  }
  assert.ok(fired, 'the wrapper must fail the receipt read after the preflight');
  assert.ifError(failure);
  assert.ok(run);
  const output = run.lines.join('\n');
  assert.equal(run.code, 1, output);
  assert.ok(run.lines.some((line) => line.startsWith(MANIFEST_PATH) && line.includes('EIO')), output);
  assert.equal(run.lines.includes('already installed: nothing written'), false, output);
  assert.deepEqual(treeDigest(fx.target), after);
});

// new behaviour: the oracle is the plan's exit code and refusal of a parent link, no hard link made live in the target,
// and the tree as the plant left it.
test('a run whose kept folder became a link to the same bytes after the preflight exits 1 naming the link, before any live change', async (t) => {
  const fx = fixture(t);
  const answers = answersFor();
  await install(fx, answers);
  rmSync(join(fx.target, 'GLOSSARY.md'));
  const moved = join(fx.base, 'docs-moved');
  let after;
  let run;
  const live = await linkedLive(t, async () => {
    run = await command(fx, answers, [() => {
      fs.renameSync(join(fx.target, 'docs'), moved);
      folderLink(moved, join(fx.target, 'docs'));
      after = treeDigest(fx.target);
      return projectReply(BOARD.project);
    }]);
  });
  const output = run.lines.join('\n');
  assert.equal(run.code, 1, output);
  assert.deepEqual(live, [], output);
  assert.ok(run.lines.some((line) => /^docs\/\S+: its parent [^\n]* is a symlink/.test(line)), output);
  assert.deepEqual(treeDigest(fx.target), after);
});

// new behaviour: the oracle is the plan's exit code and capture's refusal of a file that is not a regular one, which
// names the path and what stands there, and the tree as the plant left it.
test('a run whose package file became a link after the preflight exits 1 naming it, with no uncaught error and nothing written', { skip: !FILE_SYMLINKS && 'this machine cannot create a file symlink' }, async (t) => {
  const fx = fixture(t);
  const answers = answersFor();
  write(fx.target, 'package.json', '{"name":"mine"}\n');
  const outside = join(fx.base, 'package.json');
  let after;
  let failure;
  const run = await command(fx, answers, [() => {
    fs.renameSync(join(fx.target, 'package.json'), outside);
    symlinkSync(outside, join(fx.target, 'package.json'), 'file');
    after = treeDigest(fx.target);
    return projectReply(BOARD.project);
  }]).catch((error) => { failure = error; });
  assert.ifError(failure);
  assert.ok(run);
  const output = run.lines.join('\n');
  assert.equal(run.code, 1, output);
  assert.ok(run.lines.some((line) => line.startsWith('package.json is not a regular file (a symlink)')), output);
  assert.deepEqual(treeDigest(fx.target), after);
});

test('an install ends by listing every optional feature with the state its settings file gives, after its last step', async (t) => {
  const fx = fixture(t, { 'docs-site/build.mjs': '// The docs site build.\n' });
  write(fx.target, SETTINGS, `${JSON.stringify({ version: 1, runtimes: ['claude'], seats: {}, greptile: false, herdr: false, docSweep: false, docsSite: 'local', planApproval: true, waitForOwner: 'on-screen' })}\n`);
  write(fx.target, 'scripts/gates/pre-push-main', '#!/bin/sh\nexit 0\n');
  const { code, lines } = await command(fx, answersFor({ docsSite: 'local', docSweep: false, directDocs: false }), [projectReply(BOARD.project)]);
  assert.equal(code, 0, lines.join('\n'));
  const at = lines.indexOf(FEATURES_HEADING);
  assert.ok(at > 0, `the output holds the heading: ${JSON.stringify(lines)}`);
  assert.match(lines[at - 1], /^\d+\. /, 'the line before the heading is the last numbered step');
  const list = lines.slice(at + 1);
  const states = Object.fromEntries(list.flatMap((line) => {
    const match = /^- [^(]+ \(`(\w+)`\): ([^.]+)\./.exec(line);
    return match ? [[match[1], match[2]]] : [];
  }));
  assert.deepEqual(states, { planApproval: 'on', greptile: 'off', herdr: 'off', docSweep: 'off', docsSite: 'on (local)', crossFamilyReview: 'off', waitForOwner: 'on (on-screen)', autoReviewFallback: 'off', jobHistory: 'off' });
  assert.equal(list.length, 11, JSON.stringify(list));
  assert.equal(list.at(-2), GATE_KEPT_LINE);
  assert.match(list.at(-1), /^Warning: /);
});

test('an install that declines the documentation gate lists it as not installed, and a second run that answers yes adds only the gate and its lane policy and lists the gate installed', async (t) => {
  const gate = 'scripts/gates/pre-push-main';
  const fx = fixture(t);
  const first = await command(fx, answersFor({ directDocs: false }), [projectReply(BOARD.project)]);
  assert.equal(first.code, 0, first.lines.join('\n'));
  const before = treeDigest(fx.target);
  const second = await command(fx, answersFor({ directDocs: true }), [projectReply(BOARD.project)]);
  assert.equal(second.code, 0, second.lines.join('\n'));
  assert.ok(second.lines.includes('installed: 2 files written'), second.lines.join('\n'));
  const after = treeDigest(fx.target);
  const files = (digest) => Object.fromEntries(Object.entries(digest).filter(([key]) => !key.startsWith('.git/') && !key.endsWith('/')));
  const [was, now] = [files(before), files(after)];
  assert.deepEqual(Object.keys(was).filter((key) => !(key in now)), []);
  assert.deepEqual(Object.keys(now).filter((key) => was[key] !== now[key]).sort(), [LANE_POLICY, gate]);
  if (honoursFileModes(fx.target)) assert.equal(statSync(join(fx.target, gate)).mode & 0o777, 0o755);
  else assert.equal(indexMode(fx, gate), '100755');
  assert.ok(first.lines.includes(GATE_OFF_LINE), first.lines.join('\n'));
  assert.ok(second.lines.includes(GATE_ON_LINE), second.lines.join('\n'));
});

test('an install with the Herdr add-on on names the Herdr setup command as its last step', async (t) => {
  const fx = fixture(t);
  const line = `This machine still owes Herdr setup unless herdr-check reports every step done: install Herdr and start its core as steps 1 and 2 of the herdr-setup skill say, where not done; then, once this change is on main, run node '${fx.source}/scripts/fabraik.mjs' herdr-setup --target '${realpathSync(fx.target)}'; herdr-check the same way reports each step.`;
  const answers = answersFor({ herdr: true });

  const first = await command(fx, answers, [projectReply(BOARD.project)]);
  assert.equal(first.code, 0, first.lines.join('\n'));
  const last = first.lines[first.lines.indexOf(FEATURES_HEADING) - 1];
  assert.match(last, /^\d+\. /);
  assert.equal(last.replace(/^\d+\. /, ''), line);

  const installed = treeDigest(fx.target);
  const second = await command(fx, answers, [projectReply(BOARD.project)]);
  assert.equal(second.code, 3, second.lines.join('\n'));
  assert.deepEqual(second.lines.slice(-2), ['already installed: nothing written', line]);
  assert.deepEqual(treeDigest(fx.target), installed);

  const off = await command(fixture(t), answersFor(), [projectReply(BOARD.project)]);
  assert.equal(off.code, 0, off.lines.join('\n'));
  assert.doesNotMatch(off.lines.join('\n'), /Herdr setup/);
});

// new behaviour: the oracle is the plan's exit code and message, and the planned files on disk.
test('a reporting failure after commit says installed and verified', async (t) => {
  const fx = fixture(t);
  const answers = answersFor({ herdr: true });
  const planned = pathsOf(plan(fx, answers).writes);
  const nativeRead = fs.readFileSync;
  const lines = [];
  let installed = false;
  let fired = false;
  // The first read of a target file after the install reports itself installed is the first starter page read.
  const reading = t.mock.method(fs, 'readFileSync', (...args) => {
    if (installed && !fired && String(args[0]).startsWith(fx.target)) {
      fired = true;
      throw Object.assign(new Error('fixture starter page read failure'), { code: 'EIO' });
    }
    return Reflect.apply(nativeRead, fs, args);
  });
  syncBuiltinESMExports();
  let run;
  try {
    run = await runInit({
      yes: true,
      source: fx.source, target: fx.target, readAnswers: async () => answers, env: fx.env,
      exec: () => projectReply(BOARD.project),
      log: (line) => { lines.push(line); installed ||= line.startsWith('installed:'); },
    }).then((code) => ({ code }), (error) => ({ error }));
  } finally {
    reading.mock.restore();
    syncBuiltinESMExports();
  }
  const output = lines.join('\n');
  assert.ok(fired, 'the wrapper must fail the first starter page read after the install reports itself installed');
  assert.ifError(run.error);
  assert.equal(run.code, 4, output);
  assert.match(output, /installed and verified, but the next steps could not be listed/);
  for (const path of planned) assert.ok(existsSync(join(fx.target, path)), path);
});

test('init creates a board only where the answers say so, and never where the target already names one', async (t) => {
  const NUMBER = 12;
  // The settings shown and the confirmation come before any board call, so the lines this test reads leave them out.
  const withoutSettings = (lines) => [...lines.slice(0, lines.findIndex((line) => line === SETTINGS_HEADING || line === HELD_SETTINGS_HEADING)), ...lines.slice(lines.indexOf('Confirmed by --yes.') + 1)];

  const fresh = fixture(t);
  const first = await command(fresh, CREATING, creationReplies(NUMBER));
  assert.equal(first.code, 0);
  assert.deepEqual(creations(first.calls), [['project', 'create', '--owner', BOARD.owner, '--title', BOARD.repository, '--format', 'json']]);
  // The sizes are read from what the install left, and the count from the files a target that held none now holds.
  const measured = `AGENTS.md is ${statSync(join(fresh.target, 'AGENTS.md')).size} bytes of the 32768 the installed test and Codex allow (the shared section is ${Buffer.byteLength('The shared rules.\n')}). Keep your own part a short index that points to other documents.`;
  const installed = treeDigest(fresh.target);
  const files = Object.keys(installed).filter((path) => !path.startsWith('.git/') && !path.endsWith('/'));
  const disclosure = 'The direct documentation route uses a local hook and requires GitHub to allow your identity to bypass the required checks on main. This command does not check or change that setting. Skipping the hook bypasses its path restriction. Push authorisation is still required.';
  assert.deepEqual(withoutSettings(first.lines).slice(0, 7), [measured, `created GitHub Project ${NUMBER} under ${BOARD.owner}`, disclosure, 'Local documentation gate: installed.', 'GitHub bypass readiness: unverified.', 'Release record: none, because this copy of the workflow is not at a release tag, so check and update need --from TAG.', `installed: ${files.length} files written`]);
  assert.equal(read(fresh.target, BOARD_CONFIG), starterBoardConfig({ ...BOARD, project: NUMBER }));

  // The board configuration the first run wrote names the project, so the same answers only have it verified.
  const second = await command(fresh, CREATING, [projectReply(NUMBER)]);
  assert.equal(second.code, 3);
  assert.deepEqual(creations(second.calls), []);
  assert.equal(second.calls.length, 1);
  assert.match(second.calls[0][3], readOf(NUMBER));
  assert.deepEqual(withoutSettings(second.lines), [measured, disclosure, 'Local documentation gate: existing gate preserved; behavior is unverified.', 'GitHub bypass readiness: unverified.', 'already installed: nothing written']);
  assert.deepEqual(treeDigest(fresh.target), installed);

  const named = fixture(t);
  const third = await command(named, answersFor(), [projectReply(BOARD.project)]);
  assert.equal(third.code, 0);
  assert.equal(third.calls.length, 1);
  assert.match(third.calls[0][3], readOf(BOARD.project));
  assert.deepEqual(third.lines.filter((line) => line.startsWith('created GitHub Project')), []);
});

test('every local refusal comes before a board is created', async (t) => {
  const linked = /** @type {[string, string, (fx: Fixture) => void]} */ (['docs linked to an empty folder', 'docs/', (fx) => {
    const outside = join(fx.base, 'outside');
    mkdirSync(outside);
    symlinkSync(outside, join(fx.target, 'docs'), 'junction');
  }]);
  const cases = /** @type {[string, string, (fx: Fixture) => void][]} */ ([
    ['a different file at a shared path', 'docs/AI-WORKFLOW.md: ', (fx) => write(fx.target, 'docs/AI-WORKFLOW.md', '# Our own guide\n')],
    ...(FILE_SYMLINKS ? [linked] : []),
    ['docs as a regular file', 'docs/', (fx) => writeFileSync(join(fx.target, 'docs'), 'A file where the folder belongs.\n')],
    ['a board configuration this command did not write', `${BOARD_CONFIG}: `, (fx) => write(fx.target, BOARD_CONFIG, `${starterBoardConfig(BOARD)}// Ours.\n`)],
  ]);
  for (const [what, refusedPath, arrange] of cases) {
    const fx = fixture(t);
    arrange(fx);
    const before = treeDigest(fx.target);
    const { code, lines, calls } = await command(fx, CREATING, []);
    assert.equal(code, 1, what);
    assert.deepEqual(calls, [], what);
    assert.ok(lines.some((line) => line.startsWith(refusedPath)), `${what}: ${JSON.stringify(lines)}`);
    assert.deepEqual(treeDigest(fx.target), before, what);
  }
});

// A creation that goes through, during whose `field-create` call a folder appears at `path`. The preflight has passed
// by then, so the write planned at that path is the one that fails.
const creationPlanting = (fx, number, path) => creationReplies(number).map((reply) => (args) => {
  if (args[1] === 'field-create') mkdirSync(join(fx.target, path), { recursive: true });
  return reply;
});

const boardLeft = (number) => `This run created GitHub Project ${number} under octocat. The board exists. Run again with "project": ${number} in place of "create": true.`;

test('a write that fails after a board was created exits 4, prints the project number, and a second run with the same answers creates no second board', async (t) => {
  const NUMBER = 12;
  const PLANTED = 'GLOSSARY.md';
  const COMMAND = `git update-index --add --chmod=+x -- "${EXECUTABLE}"`;
  const RESUMING = answersFor({ board: { ...BOARD, project: NUMBER } });

  const fx = fixture(t);
  const planned = pathsOf(plan(fx, CREATING).writes).filter((path) => path !== PLANTED);
  assert.ok(planned.includes(BOARD_CONFIG));
  const first = await command(fx, CREATING, creationPlanting(fx, NUMBER, PLANTED));
  assert.equal(first.code, 4);
  assert.equal(creations(first.calls).length, 1);
  assert.ok(first.lines.at(-2).startsWith(`The install was refused and the previous files were restored: ${PLANTED} appeared since the preflight, so it was not overwritten; move it aside.`), first.lines.at(-2));
  assert.equal(first.lines.at(-1), boardLeft(NUMBER));
  for (const path of planned) assert.ok(!existsSync(join(fx.target, path)), path);

  rmSync(join(fx.target, PLANTED), { recursive: true });
  const second = await command(fx, RESUMING, [projectReply(NUMBER)]);
  assert.equal(second.code, 0);
  assert.equal(creations([...first.calls, ...second.calls]).length, 1);
  assert.match(second.calls[0][3], readOf(NUMBER));
  assert.deepEqual(verifyManifest(fx.target), []);

  // A checkout that takes no file mode from the disk.
  const modeless = fixture(t);
  const config = spawnSync('git', ['-C', modeless.target, 'config', 'core.fileMode', 'false'], { encoding: 'utf8', env: modeless.env });
  assert.equal(config.status, 0, config.stderr);

  const stopped = await command(modeless, CREATING, creationPlanting(modeless, NUMBER, PLANTED));
  assert.equal(stopped.code, 4);
  assert.ok(stopped.lines.at(-2).startsWith(`The install was refused and the previous files were restored: ${PLANTED} appeared since the preflight, so it was not overwritten; move it aside.`), stopped.lines.at(-2));
  assert.ok(!stopped.lines.at(-2).includes(COMMAND), stopped.lines.at(-2));
  assert.equal(stopped.lines.at(-1), boardLeft(NUMBER));
  assert.equal(existsSync(join(modeless.target, BOARD_CONFIG)), false);

  rmSync(join(modeless.target, PLANTED), { recursive: true });
  const third = await command(modeless, RESUMING, [projectReply(NUMBER)]);
  assert.equal(third.code, 0);
  assert.deepEqual(creations(third.calls), []);
  assert.deepEqual(verifyManifest(modeless.target), []);
});

test('a failure before the board configuration is written exits 4 and says to run again naming the project number', async (t) => {
  const NUMBER = 12;
  const fx = fixture(t);
  const before = treeDigest(fx.target);

  const first = await command(fx, CREATING, creationPlanting(fx, NUMBER, BOARD_CONFIG));
  assert.equal(first.code, 4);
  assert.equal(first.lines.at(-2).startsWith(`The install was refused and the previous files were restored: ${BOARD_CONFIG} appeared since the preflight, so it was not overwritten; move it aside.`), true, first.lines.at(-2));
  assert.equal(first.lines.at(-1), boardLeft(NUMBER));
  // Only the planted folder and the folders above it are new.
  assert.deepEqual(treeDigest(fx.target), { ...before, 'scripts/': 'a folder', 'scripts/lib/': 'a folder', [`${BOARD_CONFIG}/`]: 'a folder' });

  // The way out the message names: the same answers with the project number in place of the request to create one.
  rmSync(join(fx.target, BOARD_CONFIG), { recursive: true });
  const second = await command(fx, answersFor({ board: { ...BOARD, project: NUMBER } }), [projectReply(NUMBER)]);
  assert.equal(second.code, 0);
  assert.deepEqual(creations(second.calls), []);
  assert.equal(read(fx.target, BOARD_CONFIG), starterBoardConfig({ ...BOARD, project: NUMBER }));
});

test('an unconfirmed creation exits 4 and writes nothing', async (t) => {
  const fx = fixture(t);
  const before = treeDigest(fx.target);
  const { code, lines, calls } = await command(fx, CREATING, [() => {
    throw new Error('HTTP 502');
  }]);

  assert.equal(code, 4);
  assert.deepEqual(calls, [['project', 'create', '--owner', BOARD.owner, '--title', BOARD.repository, '--format', 'json']]);
  assert.match(lines.at(-1), /^GitHub did not confirm whether a project named "widgets" was created under octocat \(creating the project failed: HTTP 502\)\. Nothing was written to the repository\./);
  assert.deepEqual(lines.filter((line) => line.includes('The board exists.')), []);
  assert.deepEqual(treeDigest(fx.target), before);
});

// The same run as `command`, with the confirmation the caller hands it, and the lines logged and the tree of the
// target as the first call to GitHub found them.
/** @param {Fixture} fx */
async function confirming(fx, answers, replies, confirmation) {
  const calls = [];
  const lines = [];
  const seen = [];
  const exec = (args) => {
    calls.push(args);
    seen.push({ lines: [...lines], tree: treeDigest(fx.target) });
    const reply = replies[calls.length - 1];
    if (reply === undefined) throw new Error(`unexpected exec call: ${args.join(' ')}`);
    return reply;
  };
  const code = await runInit({ source: fx.source, target: fx.target, readAnswers: async () => answers, exec, log: (line) => lines.push(line), env: fx.env, ...confirmation });
  return { code, lines, calls, seen };
}

// A terminal that answers each question from `replies` and keeps the questions it was asked.
const typing = (replies) => {
  const asked = [];
  return { asked, ask: async (question) => { asked.push(question); return replies.shift(); } };
};

const SETTINGS_HEADING = 'Settings this install writes to .agents/factory-settings.json:';
const HELD_SETTINGS_HEADING = 'Settings in .agents/factory-settings.json, which this install keeps as it is and the answers agree with:';
// The disclosures the terminal questions give, which the summary repeats under each value it will write.
const CROSS_FAMILY_DISCLOSURE = "With both runtimes, a review the workflow's tiers call cross-family goes to the other model family: the code it reads, the diff, the plan and the card with its comments are sent to that runtime's provider, so your Claude Code and your Codex subscriptions each receive them.";
const GEMINI_REVIEW_DISCLOSURE = "A review Gemini runs sends the code it reads, the diff, the plan and the card with its comments to Google's Antigravity.";
const COORDINATOR_DISCLOSURE = "antigravity runs it in Google's Antigravity, which then receives the coordinator's conversation.";
const SETTINGS_LINES = [
  '- runtimes: claude and codex',
  '- crossFamilyReview: on',
  `  ${CROSS_FAMILY_DISCLOSURE}`,
  '- supplementalReviewer: runtime antigravity',
  `  ${GEMINI_REVIEW_DISCLOSURE}`,
  '- greptile: off',
  '- docSweep: on',
  '- herdr: on',
  '- coordinator: runtime claude, model opus, effort medium',
  '- docsSite: off',
  '- waitForOwner: on-screen',
  '- planApproval: off',
];
const CONFIRM_QUESTION = 'Write these settings and install the workflow? (yes/no)';
const DECLINED = 'Nothing was written to the repository and no board was created. Run again and answer the questions as you want them recorded.';
const NO_TERMINAL = 'No terminal is attached to confirm these settings, and --yes was not given, so nothing was written to the repository and no board was created. Read the settings above, then run again with --yes to accept them.';
const QUESTIONS_ENDED = 'The questions ended before every answer was given, so nothing was installed.';
const CREATING_BOARD = { owner: BOARD.owner, ownerType: BOARD.ownerType, repository: BOARD.repository, create: true };

test('runInit shows the settings it will record before it creates a board or writes a file', async (t) => {
  const NUMBER = 12;
  const answers = validateAnswers(rawAnswersFor({
    runtimes: ['claude', 'codex'], crossFamilyReview: true, gemini: true, herdr: true, coordinator: 'claude', docSweep: true,
    waitForOwner: 'on-screen', planApproval: false, board: CREATING_BOARD,
  }), 'answers');

  const fresh = fixture(t);
  const before = treeDigest(fresh.target);
  const first = await confirming(fresh, answers, creationReplies(NUMBER), { yes: true });
  assert.equal(first.code, 0, first.lines.join('\n'));
  assert.deepEqual(creations(first.calls), [['project', 'create', '--owner', BOARD.owner, '--title', BOARD.repository, '--format', 'json']]);
  const [atCreate] = first.seen;
  const heading = atCreate.lines.indexOf(SETTINGS_HEADING);
  assert.notEqual(heading, -1, JSON.stringify(atCreate.lines));
  assert.deepEqual(atCreate.lines.slice(heading, heading + 1 + SETTINGS_LINES.length), [SETTINGS_HEADING, ...SETTINGS_LINES]);
  assert.deepEqual(atCreate.tree, before);

  // A target that already holds agreeing settings shows them as held, with the same lines.
  const second = await confirming(fresh, answers, [projectReply(NUMBER)], { yes: true });
  assert.equal(second.code, 3, second.lines.join('\n'));
  const held = second.lines.indexOf(HELD_SETTINGS_HEADING);
  assert.notEqual(held, -1, JSON.stringify(second.lines));
  assert.deepEqual(second.lines.slice(held, held + 1 + SETTINGS_LINES.length), [HELD_SETTINGS_HEADING, ...SETTINGS_LINES]);
  assert.equal(second.lines.includes(SETTINGS_HEADING), false);
});

// new behaviour: the oracle is the coordinator readSettingsHeader resolves, its defaults written by hand.
test("runInit shows the coordinator a held settings file resolves to, with the runtime and the model and effort its launcher passes, where the file leaves any of them out", async (t) => {
  for (const [coordinator, line, runtimes] of /** @type {[object, string, string[]][]} */ ([
    [{}, '- coordinator: runtime claude, model opus, effort medium', ['claude']],
    [{ model: 'sonnet' }, '- coordinator: runtime claude, model sonnet, effort medium', ['claude']],
    [{ runtime: 'codex' }, "- coordinator: runtime codex, with Codex's own model and effort", ['claude', 'codex']],
  ])) {
    const what = JSON.stringify(coordinator);
    const fx = fixture(t);
    write(fx.target, SETTINGS, `${JSON.stringify({ version: 1, runtimes, seats: {}, greptile: false, herdr: true, docSweep: false, coordinator })}\n`);
    const run = await confirming(fx, answersFor({ herdr: undefined, runtimes }), [], {});
    assert.equal(run.lines.at(-1), NO_TERMINAL, `${what}: ${run.lines.join('\n')}`);
    assert.ok(run.lines.includes(HELD_SETTINGS_HEADING), `${what}: ${run.lines.join('\n')}`);
    assert.equal(run.lines.find((shown) => shown.startsWith('- coordinator:')), line, what);
  }
});

// new behaviour: the oracle is the disclosure each terminal question gives, copied by hand from the question text.
test('runInit shows, under a cross-family review, an Antigravity reviewer or an Antigravity coordinator it will write or hold, the disclosure the terminal questions give for it, and no cross-family disclosure where none is written', async (t) => {
  const both = ['claude', 'codex'];
  const next = (lines, line) => {
    assert.ok(lines.includes(line), `${line}: ${lines.join('\n')}`);
    return lines[lines.indexOf(line) + 1];
  };

  // An answers file that leaves crossFamilyReview out with both runtimes, which records it on.
  const cross = await confirming(fixture(t), answersFor({ runtimes: both }), [], {});
  assert.equal(cross.lines.at(-1), NO_TERMINAL, cross.lines.join('\n'));
  assert.equal(next(cross.lines, '- crossFamilyReview: on'), `  ${CROSS_FAMILY_DISCLOSURE}`);

  const antigravity = await confirming(fixture(t), answersFor({ runtimes: both, crossFamilyReview: false, gemini: true, herdr: true, coordinator: 'antigravity' }), [], {});
  assert.equal(antigravity.lines.at(-1), NO_TERMINAL, antigravity.lines.join('\n'));
  const coordinatorLine = antigravity.lines.find((line) => line.startsWith('- coordinator: runtime antigravity'));
  assert.ok(coordinatorLine, antigravity.lines.join('\n'));
  assert.equal(next(antigravity.lines, coordinatorLine), `  ${COORDINATOR_DISCLOSURE}`);
  assert.equal(antigravity.lines.some((line) => line.includes(CROSS_FAMILY_DISCLOSURE)), false, 'no cross-family review is written');

  // A held Antigravity reviewer under crossFamilyReview off: the Gemini disclosure stands on its own.
  const reviewer = fixture(t);
  write(reviewer.target, SETTINGS, `${JSON.stringify({ version: 1, runtimes: both, seats: {}, greptile: false, herdr: false, docSweep: false, supplementalReviewer: { runtime: 'antigravity' } })}\n`);
  const held = await confirming(reviewer, answersFor({ runtimes: both }), [], {});
  assert.equal(held.lines.at(-1), NO_TERMINAL, held.lines.join('\n'));
  assert.ok(held.lines.includes('- crossFamilyReview: off'), held.lines.join('\n'));
  assert.equal(next(held.lines, '- supplementalReviewer: runtime antigravity'), `  ${GEMINI_REVIEW_DISCLOSURE}`);
  assert.equal(held.lines.some((line) => line.includes(CROSS_FAMILY_DISCLOSURE)), false, 'no cross-family review is held');
});

test('runInit asks for confirmation only where it has a terminal to ask and --yes is not given, and records --yes as the confirmation', async (t) => {
  const answers = answersFor();

  const confirmed = fixture(t);
  const terminal = typing(['yes']);
  const typed = await confirming(confirmed, answers, [projectReply(BOARD.project)], { ask: terminal.ask });
  assert.equal(typed.code, 0, typed.lines.join('\n'));
  assert.deepEqual(terminal.asked, [CONFIRM_QUESTION]);
  assert.ok(typed.lines.includes(SETTINGS_HEADING), 'the settings are shown before the question');
  assert.equal(typed.lines.includes('Confirmed by --yes.'), false);
  assert.deepEqual(verifyManifest(confirmed.target), []);

  // --yes is the confirmation: a terminal that could be asked is not asked, and a line says what confirmed.
  const flagged = fixture(t);
  const unused = typing([]);
  const withBoth = await confirming(flagged, answers, [projectReply(BOARD.project)], { yes: true, ask: unused.ask });
  assert.equal(withBoth.code, 0, withBoth.lines.join('\n'));
  assert.deepEqual(unused.asked, []);
  assert.ok(withBoth.lines.includes('Confirmed by --yes.'), JSON.stringify(withBoth.lines));
  assert.ok(withBoth.lines.indexOf('Confirmed by --yes.') > withBoth.lines.indexOf(SETTINGS_HEADING), 'the settings come first');

  // With --yes and no terminal at all the run installs as well.
  const alone = fixture(t);
  const withYes = await confirming(alone, answers, [projectReply(BOARD.project)], { yes: true });
  assert.equal(withYes.code, 0, withYes.lines.join('\n'));
  assert.ok(withYes.lines.includes('Confirmed by --yes.'));
});

test('runInit writes nothing to the repository and creates no board when the settings are declined or no confirmation can be given, refuses a reply that is neither yes nor no with its cause, and exits 2 when the input ends first', async (t) => {
  // A creating answer set, so a board would be made were the run to go on: no call to GitHub may come.
  const creating = validateAnswers(rawAnswersFor({ board: CREATING_BOARD }), 'answers');

  const declined = fixture(t);
  const before = treeDigest(declined.target);
  const terminal = typing(['maybe', 'no']);
  const no = await confirming(declined, creating, [], { ask: terminal.ask });
  assert.equal(no.code, 1, no.lines.join('\n'));
  assert.deepEqual(terminal.asked, [CONFIRM_QUESTION, `"maybe" is not one of yes/no, so it was not taken. ${CONFIRM_QUESTION}`]);
  assert.equal(no.lines.at(-1), DECLINED);
  assert.deepEqual(no.calls, []);
  assert.deepEqual(treeDigest(declined.target), before);

  for (const { what, confirmation } of [{ what: 'neither --yes nor a terminal', confirmation: {} }, { what: '--yes false and no terminal', confirmation: { yes: false } }]) {
    const silent = fixture(t);
    const quiet = treeDigest(silent.target);
    const run = await confirming(silent, creating, [], confirmation);
    assert.equal(run.code, 1, `${what}: ${run.lines.join('\n')}`);
    assert.equal(run.lines.at(-1), NO_TERMINAL, what);
    assert.ok(run.lines.includes(SETTINGS_HEADING), `${what}: the settings are shown before the refusal`);
    assert.deepEqual(run.calls, [], what);
    assert.deepEqual(treeDigest(silent.target), quiet, what);
  }

  const ended = fixture(t);
  const kept = treeDigest(ended.target);
  const gone = await confirming(ended, creating, [], { ask: async () => { throw new Error(QUESTIONS_ENDED); } });
  assert.equal(gone.code, 2, gone.lines.join('\n'));
  assert.equal(gone.lines.at(-1), QUESTIONS_ENDED);
  assert.deepEqual(gone.calls, []);
  assert.deepEqual(treeDigest(ended.target), kept);
});

test('the next steps follow what was kept: a kept workflow file changes the step about the check named test, and a kept lint script adds a step to run it', async (t) => {
  const NPM_INSTALL = 'Run `npm install` and commit `package-lock.json`, which the `tests` workflow needs.';
  const PULL_REQUEST = 'Commit the install on a branch and open it as a pull request: the pre-push hook refuses a push that creates `main`, and direct pushes require a qualifying gate already on remote `main`.';
  const OUR_PULL_REQUEST = 'Commit the install on a branch without `.github/workflows/tests.yml` and push it, then commit that workflow alone and push again, and open the pull request: a repository that has never run a workflow can miss one that first arrives in a push of more than 300 files, the pre-push hook refuses a push that creates `main`, and direct pushes require a qualifying gate already on remote `main`.';
  const OUR_CHECK = 'Mark the pull request ready and see the `tests` workflow report the check named `test`.';
  const AFTER_THE_CHECK = [
    'Only then set up the two branch rulesets and require `test`, as the `shared-files` skill says under "What a repository needs".',
    'Turn on the repository\'s "Allow auto-merge" setting, for example with `gh repo edit --enable-auto-merge` run from the repository root: delivery queues GitHub auto-merge, which GitHub refuses while the setting is off.',
    'Have each runtime trust the hooks.',
    'Create any missing GitHub issue-kind labels named by `KIND_LABELS` in `scripts/lib/board-config.mjs`.',
  ];
  const FILL = 'Fill the starter pages: AGENTS.md, .agents/REPOSITORY.md, GLOSSARY.md, docs/ISSUE-TRACKER.md, docs/CODING-STANDARDS.md, docs/TESTING-STRATEGY.md.';
  const THEIR_CHECK = 'Mark the pull request ready and look for a check named `test` from your own workflow; if none is reported, add a job named `test` to it before any ruleset requires `test`.';
  const LINT = 'Run `npm run lint`, and if it reports files this install wrote, leave those folders out of what your lint reads.';
  const numbered = (steps) => steps.map((step, at) => `${at + 1}. ${step}`);
  // Every line logged after the count of files written.
  const stepsOf = async (arrange, answers = answersFor()) => {
    const fx = fixture(t);
    arrange(fx);
    const { code, lines } = await command(fx, answers, [projectReply(BOARD.project)]);
    assert.equal(code, 0);
    if (answers.directDocs === false) assert.ok(!existsSync(join(fx.target, 'scripts/gates/pre-push-main')));
    assert.ok(!existsSync(join(fx.target, 'scripts/lib/docs-route.mjs')), 'no helper is written');
    return closingSteps(lines);
  };

  assert.deepEqual(await stepsOf(() => {}, answersFor({ directDocs: false })), [
    '1. Run `npm install` and commit `package-lock.json`, which the `tests` workflow needs.',
    '2. Commit the install on a branch without `.github/workflows/tests.yml` and push it, then commit that workflow alone and push again, and open the pull request: a repository that has never run a workflow can miss one that first arrives in a push of more than 300 files, the pre-push hook refuses a push that creates `main`, and direct pushes require a qualifying gate already on remote `main`.',
    '3. Mark the pull request ready and see the `tests` workflow report the check named `test`.',
    '4. Only then set up the two branch rulesets and require `test`, as the `shared-files` skill says under "What a repository needs".',
    '5. Turn on the repository\'s "Allow auto-merge" setting, for example with `gh repo edit --enable-auto-merge` run from the repository root: delivery queues GitHub auto-merge, which GitHub refuses while the setting is off.',
    '6. Have each runtime trust the hooks.',
    '7. Create any missing GitHub issue-kind labels named by `KIND_LABELS` in `scripts/lib/board-config.mjs`.',
    '8. Fill the starter pages: AGENTS.md, .agents/REPOSITORY.md, GLOSSARY.md, docs/ISSUE-TRACKER.md, docs/CODING-STANDARDS.md, docs/TESTING-STRATEGY.md.',
  ]);

  assert.deepEqual(
    await stepsOf((fx) => write(fx.target, '.github/workflows/tests.yml', 'name: ours\non: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm test\n')),
    numbered([NPM_INSTALL, PULL_REQUEST, THEIR_CHECK, ...AFTER_THE_CHECK, FILL]),
    'a kept workflow file',
  );

  // Git has nothing to commit for a starter workflow the last commit already holds, so the two-push step cannot be followed.
  assert.deepEqual(
    await stepsOf((fx) => {
      write(fx.target, '.github/workflows/tests.yml', STARTER_WORKFLOW);
      for (const args of [['add', '--', '.github/workflows/tests.yml'], ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '--quiet', '-m', 'starter workflow']]) {
        const run = spawnSync('git', ['-C', fx.target, ...args], { encoding: 'utf8', env: fx.env });
        assert.equal(run.status, 0, run.stderr);
      }
    }),
    numbered([NPM_INSTALL, PULL_REQUEST, OUR_CHECK, ...AFTER_THE_CHECK, FILL]),
    'a committed starter workflow',
  );

  // A staged starter workflow is first published by the next push, so the two-push step still applies.
  assert.deepEqual(
    await stepsOf((fx) => {
      write(fx.target, '.github/workflows/tests.yml', STARTER_WORKFLOW);
      const added = spawnSync('git', ['-C', fx.target, 'add', '--', '.github/workflows/tests.yml'], { encoding: 'utf8', env: fx.env });
      assert.equal(added.status, 0, added.stderr);
    }),
    numbered([NPM_INSTALL, OUR_PULL_REQUEST, OUR_CHECK, ...AFTER_THE_CHECK, FILL]),
    'a staged starter workflow',
  );

  assert.deepEqual(
    await stepsOf((fx) => write(fx.target, 'package.json', `${JSON.stringify({ name: 'widgets', scripts: { lint: 'eslint .' } }, null, 2)}\n`)),
    numbered([NPM_INSTALL, LINT, OUR_PULL_REQUEST, OUR_CHECK, ...AFTER_THE_CHECK, FILL]),
    'a kept lint script',
  );

  // The starter pages are the ones check reports blank, a page still carrying the starter marker: GLOSSARY.md, which the
  // repository already holds with its own text, is not named as one to fill.
  assert.equal(
    (await stepsOf((fx) => write(fx.target, 'GLOSSARY.md', '# Our words\n'))).at(-1),
    '8. Fill the starter pages: AGENTS.md, .agents/REPOSITORY.md, docs/ISSUE-TRACKER.md, docs/CODING-STANDARDS.md, docs/TESTING-STRATEGY.md.',
  );
});

test('the next steps name exactly the starter pages check reports blank after the install, and turn on auto-merge after the rulesets', async (t) => {
  const { runCheck } = await import('./fabraik-check.mjs');
  const RULESETS = 'Only then set up the two branch rulesets and require `test`, as the `shared-files` skill says under "What a repository needs".';
  const AUTO_MERGE = 'Turn on the repository\'s "Allow auto-merge" setting, for example with `gh repo edit --enable-auto-merge` run from the repository root: delivery queues GitHub auto-merge, which GitHub refuses while the setting is off.';
  const SEVEN = ['AGENTS.md', '.agents/REPOSITORY.md', 'GLOSSARY.md', 'docs/ISSUE-TRACKER.md', 'docs/CODING-STANDARDS.md', 'docs/TESTING-STRATEGY.md', 'docs/DESIGN-SYSTEM.md'];
  const FORMAT_PAGES = ['docs/ARCHITECTURE.md', 'docs/TOURS.md', 'docs/DIAGRAMS.md'];
  const INTERFACE = { userInterface: true, webInterface: true, designSystem: 'starter' };
  const filled = (lines) => lines.filter((line) => /^\d+\. Fill the starter pages: /.test(line)).map((line) => line.replace(/^\d+\. Fill the starter pages: /, '').replace(/\.$/, '').split(', '));
  // The paths check reports blank, read from its own lines for the installed target.
  const blanksOf = async (target) => {
    const lines = [];
    await runCheck({ target, exec: () => { throw new Error('check asked GitHub for a release'); }, log: (line) => lines.push(line) });
    return lines.flatMap((line) => line.match(/^blanks: "([^"]+)" is still a blank starter/)?.[1] ?? []);
  };

  for (const docSweep of [false, true]) {
    const fx = fixture(t);
    const { code, lines } = await command(fx, answersFor({ ...INTERFACE, docSweep }), [projectReply(BOARD.project)]);
    assert.equal(code, 0, JSON.stringify(lines));
    const expected = docSweep ? [...SEVEN, ...FORMAT_PAGES] : SEVEN;
    assert.deepEqual(filled(lines), [expected], `the sweep turned ${docSweep ? 'on' : 'off'}`);
    assert.deepEqual(await blanksOf(fx.target), expected, 'check reports exactly the printed pages');
    assert.ok(!expected.includes('docs/README.md'));
  }

  // A page the repository already holds, still carrying the starter marker, is kept by the install and reads as blank to check too.
  const kept = fixture(t);
  const glossary = `# Our words\n${STARTER_MARKER}\n`;
  write(kept.target, 'GLOSSARY.md', glossary);
  const run = await command(kept, answersFor({ ...INTERFACE, docSweep: false }), [projectReply(BOARD.project)]);
  assert.equal(run.code, 0, JSON.stringify(run.lines));
  assert.equal(read(kept.target, 'GLOSSARY.md'), glossary, 'the install keeps the page unchanged');
  assert.deepEqual(filled(run.lines), [SEVEN], 'the fill list names the kept page in its usual position');
  assert.deepEqual(await blanksOf(kept.target), SEVEN, 'check reports the same pages');

  // The step after the rulesets is the auto-merge step.
  const { code, lines } = await command(fixture(t), answersFor(), [projectReply(BOARD.project)]);
  assert.equal(code, 0, JSON.stringify(lines));
  const at = lines.findIndex((line) => line.endsWith(`. ${RULESETS}`));
  assert.notEqual(at, -1, JSON.stringify(lines));
  assert.equal(lines[at + 1].replace(/^\d+\. /, ''), AUTO_MERGE);
});

test('a fresh install from a copy at no release tag records no release and says check and update need --from', async (t) => {
  const UNTAGGED = 'Release record: none, because this copy of the workflow is not at a release tag, so check and update need --from TAG.';
  const plain = fixture(t);
  // A copy nested in a repository whose HEAD carries a release tag takes none of its tags, whether it has no `.git` entry
  // or only an empty `.git` folder, which git does not take for a repository.
  const nested = fixture(t);
  const outer = join(nested.base, 'outer');
  cpSync(nested.source, join(outer, 'workflow'), { recursive: true });
  for (const args of [['init', '--quiet', outer], ['-C', outer, 'add', '--all'], ['-C', outer, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'core.hooksPath=/dev/null', 'commit', '--quiet', '-m', 'fixture'], ['-C', outer, 'tag', '0.1.0-fixture.1']]) {
    const run = spawnSync('git', args, { encoding: 'utf8', env: nested.env });
    assert.equal(run.status, 0, run.stderr);
  }
  const emptyGit = { ...fixture(t), source: join(outer, 'empty-git') };
  cpSync(nested.source, emptyGit.source, { recursive: true });
  mkdirSync(join(emptyGit.source, '.git'));
  for (const fx of [plain, { ...nested, source: join(outer, 'workflow') }, emptyGit]) {
    const { code, lines, calls } = await command(fx, answersFor(), [projectReply(BOARD.project)]);
    assert.equal(code, 0, JSON.stringify(lines));
    assert.equal(Object.hasOwn(JSON.parse(read(fx.target, MANIFEST_PATH)), 'release'), false);
    assert.deepEqual(lines.filter((line) => line === UNTAGGED), [UNTAGGED], JSON.stringify(lines));
    assert.ok(lines.indexOf(UNTAGGED) < lines.findIndex((line) => line.startsWith('1. ')), 'the line comes before the numbered next steps');
    assert.deepEqual(calls.map((args) => args[1]), ['graphql'], 'no release lookup, only the project read');
  }
});

test('init reads the answers only after its source is proven: a copy that differs from its manifest exits 1 unasked, and a board the customer declines exits 1 with nothing written', async (t) => {
  // The command run with the answers read by `readAnswers`, and every GitHub call it makes recorded and refused.
  const run = async (fx, readAnswers) => {
    const calls = [];
    const lines = [];
    const exec = (args) => {
      calls.push(args);
      throw new Error(`unexpected exec call: ${args.join(' ')}`);
    };
    const code = await runInit({ yes: true, source: fx.source, target: fx.target, readAnswers, exec, log: (line) => lines.push(line), env: fx.env });
    return { code, lines, calls };
  };

  // A copy with one changed byte in a shared file: the answers are never asked for, and nothing is written.
  const changed = fixture(t);
  write(changed.source, 'src/docs/AI-WORKFLOW.md', '# The workflow\n\nhow a job runs.\n');
  const beforeChanged = treeDigest(changed.target);
  let asked = 0;
  const unproven = await run(changed, async () => {
    asked += 1;
    return answersFor();
  });
  assert.equal(unproven.code, 1);
  assert.equal(asked, 0);
  assert.deepEqual(unproven.calls, []);
  assert.deepEqual(unproven.lines, [`This copy of the workflow differs from its own manifest, ${MANIFEST_PATH}, so nothing was installed from it: src/docs/AI-WORKFLOW.md (changed). Take a fresh copy and run again.`]);
  assert.deepEqual(treeDigest(changed.target), beforeChanged);

  // The customer answers no to the creation of the board: the answers are read to that question, and exit 1 writes nothing.
  const replies = ['claude', 'no', '', '', 'github', 'octocat', 'personal', 'widgets', 'create', 'no'];
  const declined = fixture(t);
  const beforeDeclined = treeDigest(declined.target);
  const refused = await run(declined, () => askAnswers(async () => replies.shift()));
  assert.equal(refused.code, 1);
  assert.deepEqual(replies, []);
  assert.deepEqual(refused.calls, []);
  assert.deepEqual(refused.lines, ['No board was created and nothing was written. Run again and answer with the number of an existing GitHub Project.']);
  assert.deepEqual(treeDigest(declined.target), beforeDeclined);

  // Any other failure to read the answers is exit 2, and writes nothing either.
  const unreadable = fixture(t);
  const beforeUnreadable = treeDigest(unreadable.target);
  const broken = await run(unreadable, async () => {
    throw new Error('answers: is not valid JSON');
  });
  assert.equal(broken.code, 2);
  assert.deepEqual(broken.calls, []);
  assert.deepEqual(broken.lines, ['answers: is not valid JSON']);
  assert.deepEqual(treeDigest(unreadable.target), beforeUnreadable);
});

// Real installed-contract wiring: one install, seven preflights and seven Node launches. Malformed permutations
// stay in the in-process shape test; these examples prove both callers judge the same customer bytes.
test('installer and installed contract agree on the same repository shape examples', async (t) => {
  const sharedPaths = [
    'scripts/lib/workflow-contract.test.mjs', 'scripts/lib/factory-sync.mjs', 'scripts/lib/runtimes.mjs',
    'scripts/lib/unsafe-git.mjs', 'scripts/lib/checkout-context.mjs', 'scripts/lib/merge-evidence.mjs', 'scripts/lib/run-receipt.mjs', 'scripts/lib/posix-shell.mjs',
    'scripts/lib/seat-settings.mjs', 'scripts/lib/check-agents.mjs', 'scripts/lib/workflow-pin.mjs', 'scripts/lib/home-project.mjs', 'scripts/lib/tracker.mjs',
    'scripts/lib/gh-exec.mjs', 'scripts/lib/job-cards.mjs', 'scripts/lib/owner-menu.mjs',
    '.agents/skills/resume/SKILL.md', '.agents/skills/resume/references/runs.md', 'scripts/lib/repository-shape.mjs',
  ];
  const shared = Object.fromEntries(sharedPaths.map((path) => [path, readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')]));
  const fx = fixture(t, shared);
  const answers = answersFor();
  await install(fx, answers);
  const originalManual = read(fx.target, 'AGENTS.md');
  const originalProfile = read(fx.target, PROFILE);
  const tailAt = originalManual.indexOf(REGION_END) + REGION_END.length + 1;
  const unreadableManual = originalManual.slice(0, tailAt) + originalManual.slice(tailAt).replaceAll('\n', '\r\n');
  const atBytes = (bytes) => {
    const head = '# Wídgets\n';
    return head + 'x'.repeat(bytes - Buffer.byteLength(head + originalManual) - 1) + '\n' + originalManual;
  };
  const manualTitle = 'AGENTS.md carries one shared workflow region followed by the product headings and the Surfaces table';
  const profileTitle = 'the profile file carries its four headings and the Conventions table';
  const surfacesUnread = 'The Surfaces heading must end its line with a line feed and stand above its table: the installed test reads neither carriage-return line endings nor a heading that ends the file.';
  const conventionsUnread = 'The Conventions heading must end its line with a line feed and stand above its table: the installed test reads neither carriage-return line endings nor a heading that ends the file.';
  const manualRefusal = (fault) => `AGENTS.md already holds the shared section, and the part after it would fail the installed test: ${fault} Nothing in the file was changed. Put that part right and run again.`;
  const profileRefusal = (fault) => `${PROFILE}: ${fault} The installed test would fail on this file. Put it right, or move it aside, and run again.`;
  const cases = [
    { name: 'manual missing row', manual: originalManual.replace(/^\| wide reach \|.*\n/m, ''), title: manualTitle,
      fault: 'its Surfaces table must hold exactly the rows plan-first, owner-directed, sign-off, security review, hard to undo, wide reach, in that order; it holds plan-first, owner-directed, sign-off, security review, hard to undo.',
      refusal: manualRefusal('its Surfaces table must hold exactly the rows plan-first, owner-directed, sign-off, security review, hard to undo, wide reach, in that order; it holds plan-first, owner-directed, sign-off, security review, hard to undo.') },
    { name: 'unreadable Surfaces', manual: unreadableManual, title: manualTitle, fault: surfacesUnread, refusal: manualRefusal(surfacesUnread) },
    { name: '32768 UTF-8 bytes', manual: atBytes(32768), title: manualTitle, bytes: 32768,
      fault: 'AGENTS.md must stay under the 32768 byte Codex read cap',
      refusal: 'AGENTS.md: the manual this install would leave is 32768 bytes, and it must stay under 32768, the size the installed test and Codex allow. Shorten the part of the manual above the shared section, or move text of it into a linked document, and run again.' },
    { name: '32767 UTF-8 bytes', manual: atBytes(32767), title: manualTitle, bytes: 32767 },
    { name: 'profile missing row', profile: originalProfile.replace(/^\| fixtures \|.*\n/m, ''), title: profileTitle,
      fault: 'The Conventions table must hold exactly the rows generated artifacts, visual verification, fixtures, documentation routines, in that order, and may end with the row before ready; it holds generated artifacts, visual verification, documentation routines, before ready.',
      refusal: profileRefusal('The Conventions table must hold exactly the rows generated artifacts, visual verification, fixtures, documentation routines, in that order, and may end with the row before ready; it holds generated artifacts, visual verification, documentation routines, before ready.') },
    { name: 'unreadable Conventions', profile: originalProfile.replaceAll('\n', '\r\n'), title: profileTitle, fault: conventionsUnread, refusal: profileRefusal(conventionsUnread) },
    { name: 'valid profile', profile: OWN_PROFILE, title: profileTitle },
  ];
  const contractEnv = /** @type {NodeJS.ProcessEnv} */ ({ ...fx.env });
  // Node's test context suppresses a child test runner; the child must run independently with the same Git isolation.
  delete contractEnv.NODE_TEST_CONTEXT;
  for (const example of cases) {
    const manual = example.manual ?? originalManual;
    const profile = example.profile ?? originalProfile;
    write(fx.target, 'AGENTS.md', manual);
    write(fx.target, PROFILE, profile);
    const { refusals, state } = check(fx, answers);
    assert.deepEqual(refusals, example.refusal ? [example.refusal] : [], example.name);
    if (example.bytes) {
      assert.equal(Buffer.byteLength(manual), example.bytes, example.name);
      assert.ok(manual.length < example.bytes, 'the boundary example contains multibyte text');
      assert.equal(state.manualBytes, example.bytes, example.name);
    }
    const contract = spawnSync(process.execPath, [
      '--test', '--test-reporter=tap', `--test-name-pattern=^${example.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'scripts/lib/workflow-contract.test.mjs',
    ], { cwd: fx.target, env: contractEnv, encoding: 'utf8' });
    const output = `${contract.stdout}\n${contract.stderr}`;
    assert.equal(contract.error, undefined, output);
    assert.match(output, /# tests 1\n/, output);
    assert.equal(contract.status, example.refusal ? 1 : 0, `${example.name}: ${output}`);
    assert.match(output, example.refusal ? /# fail 1\n/ : /# pass 1\n/, output);
    if (example.fault) assert.ok(output.includes(example.fault), `${example.name}: ${output}`);
    assert.doesNotMatch(output, /TypeError/, example.name);
    assert.equal(refusals.length === 0, contract.status === 0, example.name);
    assert.deepEqual(readFileSync(join(fx.target, 'AGENTS.md')), Buffer.from(manual), example.name);
    assert.deepEqual(readFileSync(join(fx.target, PROFILE)), Buffer.from(profile), example.name);
  }
});


test('direct docs installation is write-once, decline-safe, and executable', async (t) => {
  const gate = 'scripts/gates/pre-push-main';
  // A policy the engine reads, which init keeps: a held policy it cannot parse is refused where the gate is installed.
  const customerPolicy = lanePolicyText(['docs/own-standard.md']);
  for (const directDocs of [true, false]) {
    const fx = fixture(t);
    write(fx.target, gate, '#!/bin/sh\nexit 99\n');
    write(fx.target, LANE_POLICY, customerPolicy);
    await install(fx, answersFor({ directDocs }));
    assert.equal(read(fx.target, gate), '#!/bin/sh\nexit 99\n');
    assert.equal(read(fx.target, LANE_POLICY), customerPolicy);
    const { kept, writes } = plan(fx, answersFor({ directDocs }));
    assert.ok(!pathsOf(writes).includes(gate));
    assert.ok(!pathsOf(writes).includes(LANE_POLICY));
    assert.ok(kept.some((line) => /behavior is unverified/.test(line)));
  }
  for (const directDocs of [undefined, true, false]) {
    const fx = fixture(t);
    const answers = answersFor({ directDocs });
    const writes = await install(fx, answers);
    const profile = read(fx.target, '.agents/REPOSITORY.md');
    const tracked = buildTrackedSet(pathsOf(writes));
    assert.ok(profile.split('\n').includes(STARTER_MARKER));
    assert.equal(profileShapeProblem(profile), undefined);
    assert.deepEqual(checkPathRefs(extractPathRefs(profile), (path) => pathExists(tracked, path)), []);
    for (const path of [gate, LANE_POLICY]) {
      assert.equal(existsSync(join(fx.target, path)), directDocs !== false, path);
      assert.ok(!readManifest(fx.target).entries.some((entry) => entry.path === path));
    }
    assert.ok(!existsSync(join(fx.target, 'scripts/lib/docs-route.mjs')), 'no helper is written');
    if (directDocs !== false) {
      assert.equal(read(fx.target, gate), STARTER_GATE);
      assert.equal(read(fx.target, LANE_POLICY), lanePolicyText([]));
      assert.equal(writes.at(-1).path, gate);
      if (process.platform !== 'win32') assert.equal(statSync(join(fx.target, gate)).mode & 0o777, 0o755);
      for (const args of [[], ['one'], ['one', 'two', 'three']]) {
        const malformed = spawnSync('sh', [join(fx.target, gate), ...args], { cwd: fx.target, encoding: 'utf8', env: fx.env });
        assert.notEqual(malformed.status, 0);
        assert.match(malformed.stderr, /two object IDs/);
      }
    }
    const before = treeDigest(fx.target);
    assert.equal((await command(fx, answers, [projectReply(7)])).code, 3);
    assert.deepEqual(treeDigest(fx.target), before);
  }
  const interrupted = fixture(t);
  write(interrupted.target, LANE_POLICY, lanePolicyText([]));
  assert.ok(!pathsOf(plan(interrupted, answersFor()).writes).includes(LANE_POLICY));
  assert.ok(pathsOf(await install(interrupted, answersFor())).includes(gate));
  const linked = fixture(t);
  for (const path of ['docs/team-code.md', 'policy/testing.md', 'docs/design.md']) write(linked.target, path, '# Our standard\n');
  const linkedAnswers = answersFor({ ...WEB, codingStandards: 'docs/team-code.md', testingStrategy: 'policy/testing.md', designSystem: 'docs/design.md' });
  await install(linked, linkedAnswers);
  assert.equal(read(linked.target, gate), STARTER_GATE);
  for (const path of ['docs/team-code.md', 'policy/testing.md', 'docs/design.md']) assert.ok(JSON.parse(read(linked.target, LANE_POLICY)).instructionRoots.includes(path), path);
  const modeless = fixture(t);
  assert.equal(spawnSync('git', ['-C', modeless.target, 'config', 'core.fileMode', 'false'], { env: modeless.env }).status, 0);
  await install(modeless, answersFor());
  assert.equal(indexMode(modeless, gate), '100755');
  assert.deepEqual(plan(modeless, answersFor()), { writes: [], kept: [] });
});

// new behaviour
test("init writes the starter gate over the lane command, a lane policy naming the answers' standards and the local CI manual, and no helper", async (t) => {
  const standards = ['docs/team-code.md', 'policy/testing.md', 'docs/design.md'];
  const fx = fixture(t);
  for (const path of standards) write(fx.target, path, '# Our standard\n');
  const writes = await install(fx, answersFor({ ...WEB, codingStandards: standards[0], testingStrategy: standards[1], designSystem: standards[2] }));
  assert.equal(read(fx.target, 'scripts/gates/pre-push-main'), STARTER_GATE);
  assert.equal(read(fx.target, LANE_POLICY), lanePolicyText(standards));
  assert.ok(!existsSync(join(fx.target, 'scripts/lib/docs-route.mjs')), 'no helper is written');
  assert.ok(!pathsOf(writes).includes('scripts/lib/docs-route.mjs'));
});

// new behaviour: the oracle is the gate's planned 100755 and the target as it stood before the run.
test('refuses an index-backed direct-docs gate mode that differs from its plan', async (t) => {
  const gate = 'scripts/gates/pre-push-main';
  const fx = fixture(t);
  assert.equal(spawnSync('git', ['-C', fx.target, 'config', 'core.fileMode', 'false'], { env: fx.env }).status, 0);
  // The worktree outside `.git`, with the index rows, so a restored target compares equal whatever Git rewrote inside `.git`.
  const state = () => ({
    tree: Object.fromEntries(Object.entries(treeDigest(fx.target)).filter(([path]) => !path.startsWith('.git/'))),
    index: spawnSync('git', ['-C', fx.target, 'ls-files', '--stage'], { encoding: 'utf8', env: fx.env }).stdout,
  });
  const before = state();
  const nativeSpawn = childProcess.spawnSync;
  let fired = false;
  const processes = t.mock.method(childProcess, 'spawnSync', (file, args, options) => {
    const at = !fired && file === 'git' && Array.isArray(args) && args.includes('update-index') ? args.findIndex((arg) => arg.startsWith('100755,') && arg.endsWith(`,${gate}`)) : -1;
    if (at === -1) return nativeSpawn(file, args, options);
    fired = true;
    return nativeSpawn(file, args.with(at, args[at].replace('100755,', '100644,')), options);
  });
  syncBuiltinESMExports();
  let run;
  try {
    run = await command(fx, answersFor({ directDocs: true }), [projectReply(7)]);
  } finally {
    processes.mock.restore();
    syncBuiltinESMExports();
  }
  assert.ok(fired, 'the wrapper must record the gate as 100644');
  assert.equal(run.code, 1, run.lines.join('\n'));
  assert.ok(run.lines.join('\n').includes(gate), run.lines.join('\n'));
  assert.deepEqual(state(), before);
});


test('direct docs installation refuses unsafe paths and lane policy collisions before external work', async (t) => {
  const gate = 'scripts/gates/pre-push-main';
  const cases = /** @type {[string, (fx: Fixture) => void, RegExp][]} */ ([
    ['gate directory', (fx) => mkdirSync(join(fx.target, gate), { recursive: true }), /pre-push-main/],
    ['policy directory', (fx) => mkdirSync(join(fx.target, LANE_POLICY), { recursive: true }), /lane-policy\.json/],
    ['corrupt policy', (fx) => write(fx.target, LANE_POLICY, 'not json'), /\.agents\/lane-policy\.json: .+; put it right or move it aside, and run again\./],
    ['linked parent', (fx) => {
      mkdirSync(join(fx.base, 'outside'));
      mkdirSync(join(fx.target, 'scripts'));
      symlinkSync(join(fx.base, 'outside'), join(fx.target, 'scripts/gates'), 'junction');
    }, /parent folder/],
  ]);
  if (FILE_SYMLINKS) for (const path of [gate, LANE_POLICY]) cases.push(['linked ' + path, (fx) => {
    write(fx.base, 'outside.txt', 'customer bytes\n');
    mkdirSync(dirname(join(fx.target, path)), { recursive: true });
    symlinkSync(join(fx.base, 'outside.txt'), join(fx.target, path), 'file');
  }, /symlink/]);
  for (const [what, plant, refusal] of cases) {
    const fx = fixture(t);
    plant(fx);
    const before = treeDigest(fx.base);
    const run = await command(fx, CREATING, []);
    assert.equal(run.code, 1, what + ': ' + run.lines.join('\n'));
    assert.deepEqual(run.calls, [], what);
    assert.match(run.lines.join('\n'), refusal, what);
    assert.deepEqual(treeDigest(fx.base), before, what);
  }
  const declined = fixture(t);
  write(declined.target, LANE_POLICY, 'customer policy\n');
  await install(declined, answersFor({ directDocs: false }));
  assert.equal(read(declined.target, LANE_POLICY), 'customer policy\n');
  assert.ok(!existsSync(join(declined.target, gate)));
  for (const path of [LANE_POLICY, gate]) {
    const fx = fixture(t);
    const replies = creationReplies(12).map((reply) => (args) => {
      if (args[1] === 'field-create') write(fx.target, path, 'racing customer bytes\n');
      return reply;
    });
    const run = await command(fx, CREATING, replies);
    assert.equal(run.code, 4, run.lines.join('\n'));
    assert.ok(run.lines.join('\n').includes(path + ' appeared since the preflight'));
    assert.equal(read(fx.target, path), 'racing customer bytes\n');
  }
  const fx = fixture(t);
  assert.equal(spawnSync('git', ['-C', fx.target, 'config', 'core.fileMode', 'false'], { env: fx.env }).status, 0);
  // The fault lands on the staged gate, inside the activation folder, before anything is put live.
  const stagedGate = join('staged', gate);
  const originalChmod = fs.chmodSync;
  let interrupted = false;
  fs.chmodSync = (path, mode) => {
    if (String(path).includes('.fabraik-activation-') && String(path).endsWith(stagedGate)) {
      interrupted = true;
      throw new Error('interrupted after wrapper write');
    }
    return originalChmod(path, mode);
  };
  syncBuiltinESMExports();
  const before = treeDigest(fx.target);
  let stopped;
  try {
    stopped = await command(fx, answersFor(), [projectReply(7)]);
  } finally {
    fs.chmodSync = originalChmod;
    syncBuiltinESMExports();
  }
  assert.ok(interrupted, 'the fault must hit the staged gate');
  assert.equal(stopped.code, 1);
  assert.match(stopped.lines.join('\n'), /interrupted after wrapper write/);
  assert.ok(!stopped.lines.join('\n').includes('git update-index'));
  assert.deepEqual(treeDigest(fx.target), before);
  assert.equal((await command(fx, answersFor(), [projectReply(7)])).code, 0);
  assert.equal(indexMode(fx, gate), '100755');
});

// new behaviour: the oracle is the plan's kept line, the starter gate and policy bytes written out by hand, and the verdict
// of the lane gate on the pushes the old helper's rules differ on, after the three-file pull request the line names.
test("init keeps an existing gate and helper, writes the lane policy where absent, and names the three-file pull request; after it the old helper's pdf and linked-page pushes are refused", async (t) => {
  const gate = 'scripts/gates/pre-push-main';
  const standard = 'docs/team-code.md';
  const own = oldWrapper([standard]);

  const fx = fixture(t);
  write(fx.target, standard, '# Our coding standard\n\nSee the [team notes](team-notes.md).\n');
  write(fx.target, 'docs/team-notes.md', '# Team notes\n');
  write(fx.target, gate, own);
  chmodSync(join(fx.target, gate), 0o755);
  write(fx.target, HELPER, OLD_HELPER);
  const run = await command(fx, answersFor({ codingStandards: standard }), [projectReply(BOARD.project)]);
  const output = run.lines.join('\n');
  assert.equal(run.code, 0, output);
  assert.equal(read(fx.target, gate), own);
  assert.equal(read(fx.target, HELPER), OLD_HELPER);
  assert.equal(read(fx.target, LANE_POLICY), lanePolicyText([standard]));
  assert.ok(run.lines.some((line) => line.startsWith(`${gate}: kept, it is your own gate; its behavior is unverified.`)), output);
  assert.ok(run.lines.includes(HELPER_KEPT_LINE), output);

  // No gate and a helper: the starter gate and the policy are written, and the helper is kept with the same line.
  const bare = fixture(t);
  write(bare.target, HELPER, OLD_HELPER);
  const second = await command(bare, answersFor(), [projectReply(BOARD.project)]);
  assert.equal(second.code, 0, second.lines.join('\n'));
  assert.equal(read(bare.target, gate), STARTER_GATE);
  assert.equal(read(bare.target, LANE_POLICY), lanePolicyText([]));
  assert.equal(read(bare.target, HELPER), OLD_HELPER);
  assert.ok(second.lines.includes(HELPER_KEPT_LINE), second.lines.join('\n'));

  // The existing install holds the engine and the policy on main; the pull request then replaces the gate and deletes the helper.
  const env = { ...fx.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@test.dev', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@test.dev' };
  const git = (...args) => {
    const result = spawnSync('git', ['-C', fx.target, '-c', 'commit.gpgSign=false', ...args], { encoding: 'utf8', env });
    assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
    return result.stdout.trim();
  };
  cpSync(join(REPOSITORY, 'scripts/lane.mjs'), join(fx.target, 'scripts/lane.mjs'));
  cpSync(join(REPOSITORY, 'scripts/lib'), join(fx.target, 'scripts/lib'), { recursive: true, filter: (path) => !path.endsWith('.test.mjs') });
  git('add', '--all');
  git('commit', '-q', '-m', 'the install');
  write(fx.target, gate, STARTER_GATE);
  chmodSync(join(fx.target, gate), 0o755);
  rmSync(join(fx.target, HELPER));
  git('add', '--all');
  git('commit', '-q', '-m', 'the three-file pull request');
  const main = git('rev-parse', 'HEAD');

  const judge = (what, files) => {
    for (const [path, text] of Object.entries(files)) write(fx.target, path, text);
    git('add', '--all');
    git('commit', '-q', '-m', what);
    const judged = spawnSync('sh', [gate, main, git('rev-parse', 'HEAD')], { cwd: fx.target, encoding: 'utf8', env });
    git('reset', '--hard', '-q', main);
    return judged;
  };
  for (const [what, path, text] of [['a pdf', 'docs/manual.pdf', '%PDF-1.4\n%%EOF\n'], ['a page the standard links', 'docs/team-notes.md', '# Team notes\n\nEdited.\n']]) {
    const refused = judge(what, { [path]: text });
    assert.equal(refused.status, 1, `${what}: ${refused.stdout}${refused.stderr}`);
    assert.ok(refused.stderr.includes(`lane: refused ${path}: `), `${what}: ${refused.stderr}`);
  }
  const admitted = judge('plain prose', { 'docs/guide.md': '# Guide\n\nPlain prose.\n' });
  assert.equal(admitted.status, 0, `${admitted.stdout}${admitted.stderr}`);
});

// new behaviour: the oracle is the plan's refusal sentence, the calls GitHub received and the tree before and after.
test('init refuses a lane policy the engine cannot parse', async (t) => {
  const refusal = /\.agents\/lane-policy\.json: .+; put it right or move it aside, and run again\./;
  const unknownKey = lanePolicyText([]).replace('"schema": 1,', '"schema": 1,\n  "extra": true,');
  // A valid policy whose one string holds a 0xff byte, which no UTF-8 sequence begins with.
  const notUtf8 = Buffer.from(lanePolicyText([]).replace('"README.md"', '"READXME.md"'));
  notUtf8[notUtf8.indexOf('READXME') + 4] = 0xff;
  for (const [what, bytes, cause, executable = false] of /** @type {[string, string | Buffer, RegExp, boolean?][]} */ ([
    ['text that is not JSON', 'not json', /JSON/],
    ['a policy with a key the engine does not know', unknownKey, /extra/],
    ['a policy holding a 0xff byte', notUtf8, /UTF-8/],
    ['an executable policy', lanePolicyText([]), /executable/, true],
  ])) {
    for (const gate of [undefined, oldWrapper([])]) {
      const fx = fixture(t);
      write(fx.target, LANE_POLICY, bytes);
      // Where the file system keeps no executable bit, the gate's check reads the mode from the index.
      if (executable && honoursFileModes(fx.target)) chmodSync(join(fx.target, LANE_POLICY), 0o755);
      else if (executable) {
        assert.equal(spawnSync('git', ['-C', fx.target, 'add', '--chmod=+x', LANE_POLICY], { env: fx.env }).status, 0);
      }
      if (gate !== undefined) {
        write(fx.target, 'scripts/gates/pre-push-main', gate);
        write(fx.target, HELPER, OLD_HELPER);
      }
      const before = treeDigest(fx.base);
      const run = await command(fx, CREATING, []);
      const output = run.lines.join('\n');
      assert.equal(run.code, 1, `${what}: ${output}`);
      assert.deepEqual(run.calls, [], what);
      assert.match(output, refusal, what);
      assert.match(output, cause, what);
      assert.deepEqual(treeDigest(fx.base), before, what);
    }
  }
});

// The oracle for the two tests below is Git's own rule for the mode it records: a tracked file's index mode, and an
// untracked file's owner execute bit alone.
// new behaviour
test('init refuses a tracked lane policy committed executable whose working bit is cleared', (t) => {
  const fx = fixture(t);
  write(fx.target, LANE_POLICY, lanePolicyText([]));
  const gitIn = (...args) => assert.equal(spawnSync('git', ['-C', fx.target, ...args], { env: fx.env }).status, 0, args.join(' '));
  gitIn('add', '--chmod=+x', LANE_POLICY);
  gitIn('-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgSign=false', 'commit', '-q', '-m', 'policy');
  chmodSync(join(fx.target, LANE_POLICY), 0o644);
  assert.equal(indexMode(fx, LANE_POLICY), '100755', 'Git records the policy as executable');
  const { refusals } = check(fx, answersFor());
  assert.ok(refusals.some((line) => /\.agents\/lane-policy\.json: .*executable.*; put it right or move it aside, and run again\./.test(line)), `refusals: ${JSON.stringify(refusals)}`);
});

// new behaviour
test('init accepts an untracked lane policy whose only execute bit is the group one', async (t) => {
  const fx = fixture(t);
  write(fx.target, LANE_POLICY, lanePolicyText([]));
  chmodSync(join(fx.target, LANE_POLICY), 0o654);
  await install(fx, answersFor());
  assert.equal(read(fx.target, LANE_POLICY), lanePolicyText([]));
});

const SETTINGS_MOVED = '.agents/factory-settings.json changed after the settings were shown';
const MOVED_SENTENCE = `${SETTINGS_MOVED}, so nothing was installed. Run again to see the settings as they now stand.`;
const ANSWERS_MOVED_SENTENCE = '.agents/factory-settings.json changed while the answers were being read, so nothing was installed. Run again to answer against the settings as they now stand.';
const replacementSettings = () => `${JSON.stringify({ version: 1, runtimes: ['claude'], seats: {}, greptile: false, herdr: false, docSweep: false, docsSite: 'off', waitForOwner: 'when-needed' })}\n`;
const heldSettings = () => `${JSON.stringify({ version: 1, runtimes: ['claude'], seats: {}, greptile: false, herdr: false, docSweep: false, docsSite: 'off' })}\n`;
// A byte-distinct twin of the held file that decodes to the same text: an earlier duplicate key holds an invalid UTF-8
// byte that the later valid member overrides, which both settings parsers accept.
const twin = (byte) => Buffer.concat([Buffer.from('{"version": 1, "waitForOwner": "'), Buffer.from([byte]), Buffer.from('", "version": 1, "runtimes": ["claude"], "seats": {}, "greptile": false, "herdr": false, "docSweep": false, "docsSite": "off", "waitForOwner": "on-screen"}\n')]);

// new behaviour: the oracle is the plan's sentence, the calls GitHub received and the settings bytes the reply left.
test('init refuses a settings file that appears or changes while the settings await confirmation, before it creates a board', async (t) => {
  const creating = answersFor({ board: CREATING_BOARD });
  for (const [name, held] of /** @type {[string, string | undefined][]} */ ([['appears', undefined], ['changes', heldSettings()]])) {
    const fx = fixture(t);
    if (held !== undefined) write(fx.target, SETTINGS, held);
    const moved = replacementSettings();
    let asked = 0;
    const ask = async () => {
      asked += 1;
      write(fx.target, SETTINGS, moved);
      return 'yes';
    };
    const run = await confirming(fx, creating, creationReplies(BOARD.project), { ask });
    assert.equal(asked, 1, `${name}: the settings were put to the terminal`);
    assert.equal(run.code, 1, `${name}: ${run.lines.join('\n')}`);
    assert.equal(run.lines.at(-1), MOVED_SENTENCE, name);
    assert.deepEqual(creations(run.calls), [], `${name}: no board is created`);
    assert.equal(read(fx.target, SETTINGS), moved, name);
  }
});

// new behaviour: the oracle is the plan's sentence; the replacement lands when GitHub answers `project create`, after
// the check before the board has passed, so only the check inside renderInstall can refuse it.
test('init refuses a settings file that changes while the board is created, before it writes a file', async (t) => {
  const fx = fixture(t);
  const moved = replacementSettings();
  const before = treeDigest(fx.target);
  const replies = creationReplies(BOARD.project);
  const calls = [];
  const lines = [];
  const exec = (args) => {
    calls.push(args);
    const reply = replies[calls.length - 1];
    if (reply === undefined) throw new Error(`unexpected exec call: ${args.join(' ')}`);
    if (args[0] === 'project' && args[1] === 'create') write(fx.target, SETTINGS, moved);
    return reply;
  };
  const code = await runInit({ source: fx.source, target: fx.target, readAnswers: async () => answersFor({ board: CREATING_BOARD }), exec, log: (line) => lines.push(line), env: fx.env, ask: async () => 'yes' });
  assert.equal(creations(calls).length, 1, 'the board was created before the settings moved');
  assert.equal(code, 4, lines.join('\n'));
  assert.equal(lines.at(-2), MOVED_SENTENCE);
  assert.equal(lines.at(-1), boardLeft(BOARD.project));
  assert.equal(read(fx.target, SETTINGS), moved);
  // Only the replacement and the folder holding it differ from the target before the run.
  const without = (digest) => Object.fromEntries(Object.entries(digest).filter(([path]) => path !== SETTINGS && path !== '.agents/'));
  assert.deepEqual(without(treeDigest(fx.target)), without(before));
});

// new behaviour: the oracle is the plan's sentence, the bytes the replacement left and the target before the run.
test('install refuses a settings file replaced after its install was planned or published, and a rollback keeps the replacement', async (t) => {
  const THEIRS = replacementSettings();

  // Held: replaced after the install was planned.
  const held = fixture(t);
  write(held.target, SETTINGS, heldSettings());
  const { refusals, state } = check(held, answersFor());
  assert.deepEqual(refusals, []);
  const { writes } = renderInstall({ source: held.source, manifest: held.manifest, target: held.target, answers: state.answers, board: BOARD, state });
  assert.ok(writes.length > 0);
  assert.equal(pathsOf(writes).includes(SETTINGS), false);
  write(held.target, SETTINGS, THEIRS);
  const before = treeDigest(held.target);
  await assert.rejects(
    applyInstall({ target: held.target, manifest: held.manifest, writes, state, env: held.env }),
    (err) => {
      const thrown = /** @type {InstallError} */ (err);
      assert.equal(thrown.restored, true);
      assert.ok(thrown.message.includes(SETTINGS_MOVED), thrown.message);
      return true;
    },
  );
  assert.equal(read(held.target, SETTINGS), THEIRS);
  assert.deepEqual(treeDigest(held.target), before);

  // Fresh: replaced after this run published it, right after it set core.hooksPath.
  const answers = answersFor();
  const fx = fixture(t);
  const planned = pathsOf(plan(fx, answers).writes).filter((path) => path !== SETTINGS);
  const nativeSpawn = childProcess.spawnSync;
  let fired = false;
  const processes = t.mock.method(childProcess, 'spawnSync', (file, args, options) => {
    const result = nativeSpawn(file, args, options);
    if (!fired && file === 'git' && Array.isArray(args) && args[2] === 'config' && args.slice(-2).join(' ') === 'core.hooksPath .githooks' && result.status === 0) {
      fired = true;
      writeFileSync(join(fx.target, SETTINGS), THEIRS);
    }
    return result;
  });
  syncBuiltinESMExports();
  let run;
  try {
    run = await command(fx, answers, [projectReply(BOARD.project)]);
  } finally {
    processes.mock.restore();
    syncBuiltinESMExports();
  }
  const output = run.lines.join('\n');
  assert.ok(fired, 'the wrapper must replace the settings right after this run set core.hooksPath');
  assert.equal(run.code, 4, output);
  assert.ok(output.includes(SETTINGS_MOVED), output);
  assert.ok(output.includes('changed after this run wrote it, so it was left as it is'), output);
  assert.equal(read(fx.target, SETTINGS), THEIRS);
  assert.deepEqual(planned.filter((path) => existsSync(join(fx.target, path))), []);
});

// new behaviour: the oracle is the brief's rollback for a valid change past the recheck, the existing activation
// refusal's sentence, and, for a second run that writes nothing, the plan's moved-settings sentence and exit 1.
test('init refuses a valid settings change made after the activation recheck, and a second run that would write nothing refuses one made after the summary', async (t) => {
  // Held, so the plant replaces a file this run did not publish and the rollback restores the rest.
  const answers = answersFor();
  const fx = fixture(t);
  const planned = pathsOf(plan(fx, answers).writes).filter((path) => path !== SETTINGS);
  write(fx.target, SETTINGS, heldSettings());
  const moved = replacementSettings();
  const plant = plantSettingsAfterRecheck(t, fx, undefined, moved);
  let run;
  try {
    run = await command(fx, answers, [projectReply(BOARD.project)]);
  } finally {
    plant.restore();
  }
  assert.ok(plant.planted(), 'the plant must follow the settings recheck');
  assert.equal(run.code, 1, run.lines.join('\n'));
  assert.equal(run.lines.at(-1), `The install was refused and the previous files were restored: ${SETTINGS_MOVED}.`);
  assert.equal(read(fx.target, SETTINGS), moved);
  for (const path of planned) assert.ok(!existsSync(join(fx.target, path)), path);
  assert.equal(spawnSync('git', ['-C', fx.target, 'config', '--local', '--get', 'core.hooksPath'], { encoding: 'utf8', env: fx.env }).status, 1);

  // Already installed, so the run plans no write and no activation runs: the change lands as the kept glossary is
  // logged, after the settings were shown and the install was rendered.
  const again = fixture(t);
  await install(again, answers);
  write(again.target, 'GLOSSARY.md', '# My glossary\n');
  const changed = `${JSON.stringify({ ...JSON.parse(read(again.target, SETTINGS)), waitForOwner: 'when-needed' }, null, 2)}\n`;
  const lines = [];
  let after;
  const code = await runInit({
    yes: true,
    source: again.source, target: again.target, readAnswers: async () => answers, env: again.env,
    exec: () => projectReply(BOARD.project),
    log: (line) => {
      lines.push(line);
      if (after === undefined && line.startsWith('GLOSSARY.md: ')) {
        write(again.target, SETTINGS, changed);
        after = treeDigest(again.target);
      }
    },
  });
  const output = lines.join('\n');
  assert.ok(after, 'the change must land as the kept glossary is logged');
  assert.equal(code, 1, output);
  assert.equal(lines.at(-1), MOVED_SENTENCE, output);
  assert.equal(lines.includes('already installed: nothing written'), false, output);
  assert.deepEqual(treeDigest(again.target), after);
});

// new behaviour: the oracle is the plan's moved-settings sentence, exit 1 and no call to GitHub.
test('init refuses, before any board call and without throwing, a settings path that became a folder or whose folder became a link while the settings awaited confirmation', async (t) => {
  const creating = answersFor({ board: CREATING_BOARD });
  // Each plant runs on a fresh plan (no settings file) and on a held one, whose file the plant must move or remove first.
  for (const held of [undefined, heldSettings()]) {
    for (const { what, plant } of [
      {
        what: 'a folder at the settings path',
        plant: (/** @type {Fixture} */ fx) => {
          rmSync(join(fx.target, SETTINGS), { force: true });
          mkdirSync(join(fx.target, SETTINGS), { recursive: true });
        },
      },
      {
        what: 'a link at the settings folder',
        plant: (/** @type {Fixture} */ fx) => {
          const elsewhere = join(fx.base, 'elsewhere');
          if (existsSync(join(fx.target, '.agents'))) fs.renameSync(join(fx.target, '.agents'), elsewhere);
          else mkdirSync(elsewhere);
          folderLink(elsewhere, join(fx.target, '.agents'));
        },
      },
    ]) {
      const name = held === undefined ? what : `${what}, with a held settings file`;
      const fx = fixture(t);
      if (held !== undefined) write(fx.target, SETTINGS, held);
      let run;
      let thrown;
      try {
        run = await confirming(fx, creating, creationReplies(BOARD.project), { ask: async () => { plant(fx); return 'yes'; } });
      } catch (error) {
        thrown = error;
      }
      assert.ifError(thrown);
      assert.ok(run, name);
      assert.equal(run.code, 1, `${name}: ${run.lines.join('\n')}`);
      assert.equal(run.lines.at(-1), MOVED_SENTENCE, name);
      assert.deepEqual(run.calls, [], `${name}: no board is created`);
    }
  }

  const held = twin(0xc3);
  const replaced = twin(0xc2);
  assert.notDeepEqual(held, replaced);
  assert.equal(held.toString('utf8'), replaced.toString('utf8'));
  const fx = fixture(t);
  write(fx.target, SETTINGS, held);
  const run = await confirming(fx, creating, creationReplies(BOARD.project), { ask: async () => { write(fx.target, SETTINGS, replaced); return 'yes'; } });
  assert.equal(run.code, 1, run.lines.join('\n'));
  assert.equal(run.lines.at(-1), MOVED_SENTENCE);
  assert.deepEqual(run.calls, [], 'no board is created');
});

// new behaviour: the oracle is the brief's single snapshot, the held bytes handed to readAnswers, and the plan's
// early-refusal sentence (P1), exit 1, no board call and no write where the file moves before the preflight.
test('init refuses, before any board call and write, a settings file that was removed, replaced or that appeared, between the answers read and the preflight', async (t) => {
  const creating = answersFor({ board: CREATING_BOARD });
  for (const { what, held, folder, move } of /** @type {{ what: string, held?: string | Buffer, folder?: true, move: (fx: Fixture) => void }[]} */ ([
    { what: 'removed', held: heldSettings(), move: (fx) => rmSync(join(fx.target, SETTINGS)) },
    { what: 'replaced', held: twin(0xc3), move: (fx) => write(fx.target, SETTINGS, twin(0xc2)) },
    { what: 'appeared', move: (fx) => write(fx.target, SETTINGS, replacementSettings()) },
    { what: 'a folder that became a file', folder: true, move: (fx) => { rmSync(join(fx.target, SETTINGS), { recursive: true }); write(fx.target, SETTINGS, replacementSettings()); } },
    { what: 'a file that became a folder', held: heldSettings(), move: (fx) => { rmSync(join(fx.target, SETTINGS)); mkdirSync(join(fx.target, SETTINGS)); } },
  ])) {
    const fx = fixture(t);
    if (held !== undefined) write(fx.target, SETTINGS, held);
    if (folder) mkdirSync(join(fx.target, SETTINGS), { recursive: true });
    const calls = [];
    const lines = [];
    let after;
    const readAnswers = async (...received) => {
      assert.deepEqual(received, [folder ? null : held === undefined ? undefined : Buffer.from(held)], `${what}: the settings bytes the answers read is handed`);
      move(fx);
      after = treeDigest(fx.target);
      return creating;
    };
    const code = await runInit({ source: fx.source, target: fx.target, readAnswers, exec: (args) => { calls.push(args); throw new Error('no call is expected'); }, log: (line) => lines.push(line), env: fx.env, yes: true });
    assert.equal(code, 1, `${what}: ${lines.join('\n')}`);
    assert.equal(lines.at(-1), ANSWERS_MOVED_SENTENCE, what);
    assert.deepEqual(calls, [], `${what}: no board call`);
    assert.deepEqual(treeDigest(fx.target), after, `${what}: nothing is written`);
  }
});

// existing behaviour: the oracle is the refusal judgeSettings gives for a settings path that holds no regular file, exit 1,
// no board call and no write, and not the sentence for a file that moved while the answers were read.
test('init refuses, before any board call and write, a folder held at the settings path throughout, with the unreadable settings refusal', async (t) => {
  const fx = fixture(t);
  mkdirSync(join(fx.target, SETTINGS), { recursive: true });
  const before = treeDigest(fx.target);
  const calls = [];
  const lines = [];
  const readAnswers = async (...received) => {
    assert.deepEqual(received, [null], 'the settings bytes the answers read is handed');
    return answersFor({ board: CREATING_BOARD });
  };
  const code = await runInit({ source: fx.source, target: fx.target, readAnswers, exec: (args) => { calls.push(args); throw new Error('no call is expected'); }, log: (line) => lines.push(line), env: fx.env, yes: true });
  assert.equal(code, 1, lines.join('\n'));
  assert.equal(lines.at(-1), `${SETTINGS}: this command keeps or writes a regular file at this path, and it holds a directory. Move it aside and run again.`);
  assert.deepEqual(calls, [], 'no board call');
  assert.deepEqual(treeDigest(fx.target), before, 'nothing is written');
});

test('withoutRepositoryVariables drops a repository variable in any case and keeps the rest', () => {
  const kept = withoutRepositoryVariables({ Git_Dir: '/elsewhere', git_index_file: '/elsewhere/index', PATH: process.env.PATH });
  assert.deepEqual(kept, { PATH: process.env.PATH });
});

// new behaviour: the oracle is the plan's fixed index row and kept-index notice, and the customer's edited bytes.
test('a second run that selects packs writes only their pages, keeps every customer-owned standards page and the index, and names the index rows to add where missing', async (t) => {
  const fx = packFixture(t);
  await install(fx, answersFor());
  const own = {
    'docs/CODING-STANDARDS.md': '# Our coding rules\n\nWe write it our way.\n',
    'docs/README.md': '# Our documents\n\nNone yet.\n',
  };
  for (const [path, text] of Object.entries(own)) write(fx.target, path, text);
  const before = treeDigest(fx.target);

  const { code, lines } = await command(fx, answersFor({ packs: ['cli-infra'] }), [projectReply(BOARD.project)]);
  const output = lines.join('\n');
  assert.equal(code, 0, output);
  const after = treeDigest(fx.target);
  const changed = Object.keys({ ...before, ...after }).filter((path) => before[path] !== after[path]).sort();
  assert.deepEqual(changed, ['docs/packs/', 'docs/packs/cli-infra.md'], output);
  assert.ok(readFileSync(join(fx.target, 'docs/packs/cli-infra.md')).equals(packTemplate('cli-infra')));
  for (const [path, text] of Object.entries(own)) assert.equal(read(fx.target, path), text, path);
  assert.ok(lines.includes(`docs/README.md: kept, it is your own file. To have sessions read the selected packs only for their work, add to its table any of these rows it lacks: ${packRow('cli-infra')}`), output);
});

// new behaviour: the oracle is the customer's edited bytes, the template bytes and the kept notice init.mjs names.
test('a second run keeps a customised pack page byte for byte, names it as kept, and still writes another selected pack', async (t) => {
  const fx = packFixture(t);
  await install(fx, answersFor({ packs: ['python'] }));
  const customised = '# My Python rules\n';
  write(fx.target, 'docs/packs/python.md', customised);

  const { code, lines } = await command(fx, answersFor({ packs: ['python', 'cli-infra'] }), [projectReply(BOARD.project)]);
  const output = lines.join('\n');
  assert.equal(code, 0, output);
  assert.equal(read(fx.target, 'docs/packs/python.md'), customised);
  assert.ok(readFileSync(join(fx.target, 'docs/packs/cli-infra.md')).equals(packTemplate('cli-infra')));
  assert.ok(lines.includes('docs/packs/python.md: kept, it is your own file.'), output);
});

test("ANTI-REGRESSION: a second run under the default gate keeps any helper byte for byte, whether or not it is the base's, and names the three-file pull request for it", async (t) => {
  const first = answersFor({ directDocs: true, packs: ['python'] });
  const second = answersFor({ directDocs: true, packs: ['python', 'cli-infra'] });
  for (const held of [OLD_HELPER, '// an older helper\n']) {
    const fx = packFixture(t);
    await install(fx, first);
    write(fx.target, HELPER, held);
    const gate = read(fx.target, 'scripts/gates/pre-push-main');

    const { code, lines } = await command(fx, second, [projectReply(BOARD.project)]);
    const output = lines.join('\n');
    assert.equal(code, 0, output);
    assert.ok(readFileSync(join(fx.target, 'docs/packs/cli-infra.md')).equals(packTemplate('cli-infra')));
    assert.equal(read(fx.target, HELPER), held);
    assert.equal(read(fx.target, 'scripts/gates/pre-push-main'), gate);
    assert.ok(lines.includes(HELPER_KEPT_LINE), output);
  }
});

test('ANTI-REGRESSION: a second run under the default gate names no kept helper where the helper has been deleted', async (t) => {
  const helper = 'scripts/lib/docs-route.mjs';
  const fx = packFixture(t);
  await install(fx, answersFor({ directDocs: true, packs: ['python'] }));
  write(fx.target, helper, '// a helper an earlier release installed\n');
  rmSync(join(fx.target, helper));

  const { code, lines } = await command(fx, answersFor({ directDocs: true, packs: ['python', 'cli-infra'] }), [projectReply(BOARD.project)]);
  const output = lines.join('\n');
  assert.equal(code, 0, output);
  assert.ok(!lines.some((line) => line.includes(`${helper}: kept`)), output);
  assert.ok(!existsSync(join(fx.target, helper)), output);
});
