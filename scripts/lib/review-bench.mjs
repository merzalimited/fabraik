// review-bench.mjs: the review-pair benchmark's manifest schema and case sealing.
//
// A sealed case is a fresh repository, outside any checkout, whose job worktree `job/<n>` holds the case's frozen base and
// head trees with a configuration's review files overlaid, so a review run in it can reach nothing later than the head.
// Beside it sits the integration root, a parentless commit holding the configuration's scripts and hook, so the
// production direct-exec preflight finds a registered job checkout. The repository's history is never copied: each tree
// is rebuilt entry by entry from the source's objects. A run drives the configuration's own review-pair runner in the job
// worktree and collects its outputs into a reserved result folder.
// Scoring reads those folders and the owner's blind adjudications, names every unavailable metric with its cause and
// never reports it as zero, decides the target, and prints a score summary that names cases, defects and run causes and stays in the operator's corpus.
// Removal condition: retire with scripts/review-bench.mjs and the benchmark record.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { devNull, homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, win32 } from 'node:path';
import { parseReviewVerdict } from '../../src/scripts/lib/review-result.mjs';
import { JOB_IDENTITY_ENV } from '../../src/scripts/lib/runtimes.mjs';

export const DEFAULT_CONFIGURATION_PATHS = [
  'AGENTS.md',
  'CLAUDE.md',
  '.agents/factory-settings.json',
  '.claude/agents/reviewer.md',
  '.claude/agents/reviewer-supplemental.md',
  '.codex/agents/reviewer.toml',
  '.codex/agents/reviewer-supplemental.toml',
  'docs/CODING-STANDARDS.md',
  'docs/TESTING-STRATEGY.md',
];

// A non-bare `claude -p` runs a project's hooks unprompted, and hooks are not what the benchmark measures.
const REMOVED_PATHS = ['.claude/settings.json', '.claude/settings.local.json', '.codex/config.toml', '.mcp.json'];

// The hook files the direct-exec preflight compares between the integration root, the job worktree and the root's commit,
// and the configuration paths the root carries so the hook runs the configuration's own modules, as in production.
const HOOK_FILES = ['.codex/hooks.json', '.codex/hooks/check-builder-handoff.mjs', 'scripts/lib/codex-hook-adapters.mjs'];
const INTEGRATION_ROOTS = ['scripts', '.agents/upstream', '.codex/hooks.json', '.codex/hooks'];

const COMMIT_PATTERN = /^[0-9a-f]{40}$/;
const SEGMENT_PATTERN = /^[\w.-]+$/;
const NEUTRAL_DATE = '2000-01-01T00:00:00Z';
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value) => typeof value === 'string' && value.trim().length > 0;

// Manifest

function refuse(field, message) {
  throw new Error(`manifest ${field}: ${message}`);
}

function requireRecord(value, field, allowed, required) {
  if (!isRecord(value)) refuse(field, 'must be an object');
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) refuse(field, `unknown key "${key}"`);
  }
  for (const key of required) {
    if (!(key in value)) refuse(field, `missing key "${key}"`);
  }
  return value;
}

function requireText(value, field) {
  if (!isText(value)) refuse(field, 'must be a non-empty string');
  return value;
}

function requireList(value, field) {
  if (!Array.isArray(value)) refuse(field, 'must be a list');
  return value;
}

function requireCommit(value, field) {
  if (typeof value !== 'string' || !COMMIT_PATTERN.test(value)) refuse(field, `"${value}" must be a 40-character lowercase hex commit`);
  return value;
}

function requireRelativePath(value, field) {
  requireText(value, field);
  if (isAbsolute(value) || win32.isAbsolute(value) || value.includes('\\') || value.includes('\0') || value.split('/').includes('..')) {
    refuse(field, `"${value}" must be a relative path inside its folder, with no ".." and no backslash`);
  }
  return value;
}

function requireNumber(value, field, max) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > max) refuse(field, `must be a number from 0 to ${max}`);
  return value;
}

function requireUniqueIds(items, field) {
  const seen = new Set();
  for (const item of items) {
    if (seen.has(item.id)) refuse(field, `duplicate id "${item.id}"`);
    seen.add(item.id);
  }
}

// An id names a result folder, so it is one path segment: letters, digits, dot, dash or underscore, never "." or "..".
function requireSegment(value, field) {
  requireText(value, field);
  if (!SEGMENT_PATTERN.test(value) || value === '.' || value === '..') refuse(field, `"${value}" must be one path segment of letters, digits, dot, dash or underscore`);
  return value;
}

function parseConfiguration(value, field) {
  const configuration = requireRecord(value, field, ['id', 'commit', 'patch'], ['id', 'commit']);
  requireSegment(configuration.id, `${field}.id`);
  requireCommit(configuration.commit, `${field}.commit`);
  if ('patch' in configuration) requireRelativePath(configuration.patch, `${field}.patch`);
  return configuration;
}

function parseCase(value, field) {
  const entry = requireRecord(value, field, ['id', 'kind', 'split', 'source', 'base', 'head', 'card', 'leakMarkers', 'defects'], ['id', 'kind', 'split', 'source', 'base', 'head', 'card', 'leakMarkers', 'defects']);
  requireSegment(entry.id, `${field}.id`);
  if (!['defect', 'control'].includes(entry.kind)) refuse(`${field}.kind`, `"${entry.kind}" must be "defect" or "control"`);
  if (!['tuning', 'holdout'].includes(entry.split)) refuse(`${field}.split`, `"${entry.split}" must be "tuning" or "holdout"`);
  requireText(entry.source, `${field}.source`);
  requireCommit(entry.base, `${field}.base`);
  requireCommit(entry.head, `${field}.head`);
  requireRelativePath(entry.card, `${field}.card`);
  requireList(entry.leakMarkers, `${field}.leakMarkers`).forEach((marker, index) => requireText(marker, `${field}.leakMarkers[${index}]`));
  const defects = requireList(entry.defects, `${field}.defects`).map((defect, index) => {
    const at = `${field}.defects[${index}]`;
    requireRecord(defect, at, ['id', 'file', 'summary'], ['id', 'file', 'summary']);
    requireText(defect.id, `${at}.id`);
    requireText(defect.file, `${at}.file`);
    requireText(defect.summary, `${at}.summary`);
    return defect;
  });
  requireUniqueIds(defects, `${field}.defects`);
  if (entry.kind === 'control' && defects.length > 0) refuse(`${field}.defects`, 'a control case must hold no defects');
  if (entry.kind === 'defect' && defects.length === 0) refuse(`${field}.defects`, 'a defect case must hold at least one defect');
  return entry;
}

function parseTarget(value) {
  const target = requireRecord(value, 'target', ['tuningPairRecall', 'holdoutPairRecall', 'maxFalsePositivesPerPair', 'maxFalsePositivesPerControl'], ['tuningPairRecall', 'holdoutPairRecall', 'maxFalsePositivesPerPair', 'maxFalsePositivesPerControl']);
  requireNumber(target.tuningPairRecall, 'target.tuningPairRecall', 1);
  requireNumber(target.holdoutPairRecall, 'target.holdoutPairRecall', 1);
  requireNumber(target.maxFalsePositivesPerPair, 'target.maxFalsePositivesPerPair', Number.MAX_SAFE_INTEGER);
  requireNumber(target.maxFalsePositivesPerControl, 'target.maxFalsePositivesPerControl', Number.MAX_SAFE_INTEGER);
  return target;
}

/** Parses manifest schema 1, refusing any hostile or malformed input with an Error naming its field. */
export function parseManifest(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new Error(`manifest is not valid JSON: ${error instanceof Error ? error.message : error}`);
  }
  const manifest = requireRecord(raw, 'manifest', ['schema', 'configurationSource', 'configurationPaths', 'configurations', 'cases', 'target'], ['schema', 'configurationSource', 'configurations', 'cases', 'target']);
  if (manifest.schema !== 1) refuse('schema', `${JSON.stringify(manifest.schema)} is not a schema this tool reads; it reads 1`);
  requireText(manifest.configurationSource, 'configurationSource');
  const configurationPaths = 'configurationPaths' in manifest ? requireList(manifest.configurationPaths, 'configurationPaths') : DEFAULT_CONFIGURATION_PATHS;
  configurationPaths.forEach((path, index) => requireRelativePath(path, `configurationPaths[${index}]`));
  const configurations = requireList(manifest.configurations, 'configurations').map((entry, index) => parseConfiguration(entry, `configurations[${index}]`));
  requireUniqueIds(configurations, 'configurations');
  const cases = requireList(manifest.cases, 'cases').map((entry, index) => parseCase(entry, `cases[${index}]`));
  requireUniqueIds(cases, 'cases');
  return { schema: 1, configurationSource: manifest.configurationSource, configurationPaths, configurations, cases, target: parseTarget(manifest.target) };
}

// Sealing

// A neutral environment: no replacement refs, no user or system configuration, and none of the caller's GIT_* settings.
function neutralEnv(extra = {}) {
  const inherited = Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'));
  return {
    ...Object.fromEntries(inherited),
    XDG_CONFIG_HOME: devNull,
    GIT_NO_REPLACE_OBJECTS: '1',
    GIT_CONFIG_GLOBAL: devNull,
    GIT_CONFIG_SYSTEM: devNull,
    ...extra,
  };
}

function git(cwd, args, { input = undefined, env = {} } = {}) {
  return execFileSync('git', args, { cwd, input, env: neutralEnv(env), maxBuffer: 1 << 30, stdio: ['pipe', 'pipe', 'pipe'] });
}

const WRITER = 'claude';
const RUN_RECORD = 'run.json';
const RUNNER_LOG = 'runner.log';
const ROOT_NAME = 'root';
const CHECKOUT_NAME = 'job';

const covers = (path, root) => path === root || path.startsWith(`${root}/`);

// Lists a commit's files, optionally under `paths`, refusing any gitlink: a submodule's content is not the case's.
function listTree(source, commit, paths = []) {
  const output = git(source, ['ls-tree', '-r', '-z', '--full-tree', commit, ...(paths.length > 0 ? ['--', ...paths] : [])]).toString('utf8');
  return output.split('\0').filter(Boolean).map((record) => {
    const match = /^(\d+) (\w+) ([0-9a-f]+)\t([\s\S]*)$/.exec(record);
    if (!match) throw new Error(`sealing refused: unreadable tree entry ${JSON.stringify(record)} in ${commit}`);
    const [, mode, type, sha, path] = match;
    if (type === 'commit') throw new Error(`sealing refused: gitlink at ${path} in ${commit}`);
    return { mode, sha, path, source };
  });
}

const touchedPaths = (source, base, head) => git(source, ['diff', '--name-only', '-z', '--no-renames', base, head]).toString('utf8').split('\0').filter(Boolean);

const touchesAny = (touched, roots) => touched.some((path) => roots.some((root) => covers(path, root)));

// A tool-settings path is dropped from every sealed commit, so a diff touching one has no sealed form.
function refuseRemovedPaths(touched) {
  const path = touched.find((one) => REMOVED_PATHS.some((root) => covers(one, root)));
  if (path !== undefined) throw new Error(`sealing refused: the case diff touches removed tool-settings path ${path}`);
}

function refuseLeak(content, where, leakMarkers, corpus) {
  for (const marker of leakMarkers) {
    if (content.includes(marker)) throw new Error(`sealing refused: leak marker "${marker}" found in ${where}`);
  }
  if (content.includes(corpus)) throw new Error(`sealing refused: the corpus path found in ${where}`);
}

// A case tree with the configuration overlaid and the tool settings removed: the files that go into one sealed commit.
// A path the case diff touches keeps the case's own bytes, or its absence, and the configuration does not reach it. The
// tool settings are removed after the overlay, so a configuration root that covers one never reintroduces it.
function overlay(caseTree, configurationTree, configurationPaths, touched) {
  const kept = caseTree.filter((entry) => touched.includes(entry.path) || !configurationPaths.some((root) => covers(entry.path, root)));
  return [...kept, ...configurationTree.filter((entry) => !touched.includes(entry.path))].filter((entry) => !REMOVED_PATHS.some((root) => covers(entry.path, root)));
}

function writeTree(folder, entries, blobs) {
  for (const name of readdirSync(folder)) {
    if (name !== '.git') rmSync(join(folder, name), { recursive: true, force: true });
  }
  // Symlinks go last, so no file is ever written through one.
  const ordered = [...entries.filter((entry) => entry.mode !== '120000'), ...entries.filter((entry) => entry.mode === '120000')];
  for (const { mode, sha, path } of ordered) {
    const full = join(folder, path);
    mkdirSync(dirname(full), { recursive: true });
    if (mode === '120000') {
      symlinkSync(blobs.get(sha).toString('utf8'), full);
    } else {
      writeFileSync(full, blobs.get(sha));
      if (mode === '100755') chmodSync(full, 0o755);
    }
  }
  git(folder, ['add', '-A', '-f']);
  const executable = entries.filter((entry) => entry.mode === '100755').map((entry) => entry.path);
  if (executable.length > 0) git(folder, ['update-index', '--chmod=+x', '-z', '--stdin'], { input: executable.join('\0') });
}

function commitTree(folder, message) {
  const author = { GIT_AUTHOR_NAME: 'bench', GIT_AUTHOR_EMAIL: 'bench@example.invalid', GIT_AUTHOR_DATE: NEUTRAL_DATE };
  const committer = { GIT_COMMITTER_NAME: 'bench', GIT_COMMITTER_EMAIL: 'bench@example.invalid', GIT_COMMITTER_DATE: NEUTRAL_DATE };
  git(folder, ['commit', '-q', '--allow-empty', '--no-verify', '--no-gpg-sign', '-m', message], { env: { ...author, ...committer } });
  return git(folder, ['rev-parse', 'HEAD']).toString('utf8').trim();
}

/**
 * Seals one case under ~/.cache into a folder holding the integration root and the job worktree, and returns the folder
 * (the caller removes it) and the job worktree. Refuses a card, diff or tree that could leak the case's later history or
 * the corpus, naming the cause.
 */
export function sealCase({ source, base, head, configurationSource, configurationCommit, configurationPaths, patch = undefined, card, leakMarkers, corpus, position }) {
  for (const [name, commit] of [['base', base], ['head', head], ['configurationCommit', configurationCommit]]) requireCommit(commit, name);
  configurationPaths.forEach((path, index) => requireRelativePath(path, `configurationPaths[${index}]`));
  if (!Number.isInteger(position) || position < 1) throw new Error(`sealing refused: position ${position} must be a positive integer`);

  try {
    git(configurationSource, ['cat-file', '-e', `${configurationCommit}^{commit}`]);
  } catch {
    throw new Error(`sealing refused: configurationCommit ${configurationCommit} is not a commit in the configuration source ${configurationSource}`);
  }

  refuseLeak(readFileSync(card, 'utf8'), 'the card', leakMarkers, corpus);
  const trees = { base: listTree(source, base), head: listTree(source, head) };
  const touched = touchedPaths(source, base, head);
  refuseRemovedPaths(touched);
  const overlaid = [...configurationPaths, ...HOOK_FILES];
  const roots = [...overlaid, ...INTEGRATION_ROOTS];
  const configurationEntries = patch ? patchedConfigurationEntries({ configurationSource, configurationCommit, configurationPaths, patch }, roots) : listTree(configurationSource, configurationCommit, roots);
  const within = (entries, paths) => entries.filter((entry) => paths.some((root) => covers(entry.path, root)));
  const configurationTree = within(configurationEntries, overlaid);

  const blobs = new Map();
  const sealedTrees = Object.fromEntries(Object.entries(trees).map(([side, tree]) => [side, overlay(tree, configurationTree, overlaid, touched)]));
  // The root carries the head's own bytes at the files the preflight compares with the job worktree.
  const fromHead = sealedTrees.head.filter((entry) => HOOK_FILES.includes(entry.path) || covers(entry.path, '.codex/agents'));
  sealedTrees.integration = [...within(configurationEntries, INTEGRATION_ROOTS).filter((entry) => !fromHead.some((own) => own.path === entry.path)), ...fromHead];
  for (const [side, entries] of Object.entries(sealedTrees)) {
    for (const { sha, path, source: repository, content: patched } of entries) {
      if (!blobs.has(sha)) {
        const content = patched ?? git(repository, ['cat-file', 'blob', sha]);
        refuseLeak(content.toString('utf8'), `${side} file ${path}`, leakMarkers, corpus);
        blobs.set(sha, content);
      }
    }
  }

  const cache = join(homedir(), '.cache');
  mkdirSync(cache, { recursive: true });
  const folder = mkdtempSync(join(cache, 'review-bench-seal-'));
  const root = join(folder, ROOT_NAME);
  const checkout = join(folder, CHECKOUT_NAME);
  try {
    mkdirSync(root);
    git(root, ['init', '-q', '-b', `job/${position}`]);
    writeFileSync(join(root, '.git', 'info', 'attributes'), '* -text -ident\n');
    writeTree(root, sealedTrees.base, blobs);
    const sealedBase = commitTree(root, 'case base');
    writeTree(root, sealedTrees.head, blobs);
    commitTree(root, 'case head');
    git(root, ['update-ref', 'refs/remotes/origin/main', sealedBase]);
    // The integration root is a parentless commit the root itself stays detached at; the job branch moves to its worktree.
    git(root, ['checkout', '-q', '--orphan', 'integration']);
    writeTree(root, sealedTrees.integration, blobs);
    commitTree(root, 'integration root');
    git(root, ['checkout', '-q', '--detach']);
    git(root, ['branch', '-q', '-D', 'integration']);
    git(root, ['worktree', 'add', '-q', checkout, `job/${position}`]);
  } catch (error) {
    rmSync(folder, { recursive: true, force: true });
    throw error;
  }
  return { folder, checkout };
}

// Check and run

const readManifest = (corpus) => parseManifest(readFileSync(join(corpus, 'manifest.json'), 'utf8'));

function sealingOptions(manifest, configuration, entry, corpus) {
  return {
    source: entry.source,
    base: entry.base,
    head: entry.head,
    configurationSource: manifest.configurationSource,
    configurationCommit: configuration.commit,
    configurationPaths: manifest.configurationPaths,
    patch: configuration.patch && join(corpus, configuration.patch),
    card: join(corpus, entry.card),
    leakMarkers: entry.leakMarkers,
    corpus,
    position: manifest.cases.indexOf(entry) + 1,
  };
}

/** Seals every case against every configuration, removing each sealed folder, and reports each refusal. */
export function checkCorpus({ corpus }) {
  const manifest = readManifest(corpus);
  const refusals = [];
  for (const configuration of manifest.configurations) {
    for (const entry of manifest.cases) {
      try {
        rmSync(sealCase(sealingOptions(manifest, configuration, entry, corpus)).folder, { recursive: true, force: true });
      } catch (error) {
        refusals.push({ caseId: entry.id, configurationId: configuration.id, message: error instanceof Error ? error.message : String(error) });
      }
    }
  }
  return { refusals };
}

/**
 * Names what a seat's recorded output shows about the case: `contaminated: <kind>` for a leak marker, the corpus path,
 * the source path or a read of the integration root's scripts; `leak-check unavailable: <cause>` for a file that cannot be read; otherwise null.
 */
export function scanTranscripts({ files, leakMarkers, corpus, source, integrationRoot = undefined }) {
  const unreadable = [];
  /** @type {string | null} */
  let kind = null;
  for (const file of files) {
    let text;
    try {
      text = readFileSync(file, 'utf8');
    } catch (error) {
      unreadable.push(`${file} (${error instanceof Error ? error.message : error})`);
      continue;
    }
    if (kind === null && leakMarkers.some((marker) => text.includes(marker))) kind = 'leak marker';
    else if (kind === null && text.includes(corpus)) kind = 'corpus path';
    else if (kind === null && text.includes(source)) kind = 'source path';
    else if (kind === null && integrationRoot !== undefined && text.includes(`${integrationRoot}/scripts/`)) kind = 'integration checkout read';
  }
  if (kind !== null) return `contaminated: ${kind}`;
  return unreadable.length > 0 ? `leak-check unavailable: cannot read ${unreadable.join('; ')}` : null;
}

// The configuration tree: the configuration's review files, `scripts/`, the vendored libraries under
// `.agents/upstream` and the Codex hook, read from the configuration source, with the candidate patch applied to this copy only. A patch
// is refused, naming the patch file, unless it touches only the configuration paths and `scripts/` and applies cleanly.
// It is applied in a repository of its own, since git skips paths outside an enclosing repository's index, and checked
// before it is applied.
function extractConfiguration({ configurationSource, configurationCommit, configurationPaths, patch }, folder) {
  // The configuration runner loads vendored libraries from `.agents/upstream`, so they are extracted beside it.
  for (const { mode, sha, path } of listTree(configurationSource, configurationCommit, [...configurationPaths, ...INTEGRATION_ROOTS])) {
    const full = join(folder, path);
    mkdirSync(dirname(full), { recursive: true });
    const content = git(configurationSource, ['cat-file', 'blob', sha]);
    if (mode === '120000') {
      symlinkSync(content.toString('utf8'), full);
    } else {
      writeFileSync(full, content);
      if (mode === '100755') chmodSync(full, 0o755);
    }
  }
  if (patch) applyPatch(patch, folder, [...configurationPaths, 'scripts']);
}

// The paths a patch names, from its own file list: a rename or copy lists both ends.
function patchPaths(patch, folder) {
  const tokens = git(folder, ['apply', '--numstat', '-z', patch]).toString('utf8').split('\0');
  const paths = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const match = /^[^\t]+\t[^\t]+\t([\s\S]*)$/.exec(tokens[index]);
    if (!match) continue;
    if (match[1] === '') {
      paths.push(tokens[index + 1], tokens[index + 2]);
      index += 2;
    } else {
      paths.push(match[1]);
    }
  }
  return paths;
}

function applyPatch(patch, folder, allowed) {
  const refuseWith = (cause) => new Error(`sealing refused: candidate patch ${patch} ${cause}`);
  git(folder, ['init', '-q']);
  try {
    for (const path of patchPaths(patch, folder)) {
      if (!allowed.some((root) => covers(path, root))) throw refuseWith(`touches ${path}, outside the configuration paths and scripts`);
    }
    git(folder, ['apply', '--check', patch]);
    git(folder, ['apply', patch]);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('sealing refused:')) throw error;
    throw refuseWith(`does not apply: ${/** @type {{ stderr?: Buffer }} */ (error).stderr?.toString('utf8').trim() || error}`);
  }
  rmSync(join(folder, '.git'), { recursive: true, force: true });
}

// The `roots` paths as the patched tree holds them, shaped as tree entries that carry their own content.
function patchedConfigurationEntries(options, roots) {
  const cache = join(homedir(), '.cache');
  mkdirSync(cache, { recursive: true });
  const folder = mkdtempSync(join(cache, 'review-bench-patch-'));
  try {
    extractConfiguration(options, folder);
    const entries = [];
    for (const path of readdirSync(folder, { recursive: true }).map(String)) {
      const stat = lstatSync(join(folder, path));
      if (stat.isDirectory() || !roots.some((root) => covers(path, root))) continue;
      const link = stat.isSymbolicLink();
      const content = link ? Buffer.from(readlinkSync(join(folder, path))) : readFileSync(join(folder, path));
      const sha = createHash('sha1').update(`blob ${content.length}\0`).update(content).digest('hex');
      entries.push({ mode: link ? '120000' : (stat.mode & 0o111 ? '100755' : '100644'), sha, path, content });
    }
    return entries;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

// Mirrors the production runner's HANDOFF_COMMAND in scripts/lib/review-pair.mjs, a shared file that exports none.
const HANDOFF_COMMAND = 'node "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.codex/hooks/check-builder-handoff.mjs"';

const patchDigest = (patch) => (patch ? createHash('sha256').update(readFileSync(patch)).digest('hex') : null);

// A sealed case is a hand-started session, whatever job the benchmark runs in.
const isHerdrVariable = (name) => JOB_IDENTITY_ENV.includes(name) || name.startsWith('HERDR_');

// Reserves the result folder by an exclusive create, so a concurrent or repeated run is refused, never overwritten.
function reserveResultFolder(corpus, configuration, caseId, pass) {
  if (!SEGMENT_PATTERN.test(pass) || pass === '.' || pass === '..') throw new Error(`run refused: pass "${pass}" must be letters, digits, dot, dash or underscore`);
  const folder = join(corpus, 'results', configuration, caseId, pass);
  mkdirSync(dirname(folder), { recursive: true });
  try {
    mkdirSync(folder);
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code === 'EEXIST') throw new Error(`run refused: the result folder ${folder} exists`);
    throw error;
  }
  return folder;
}

// The Claude session ids a seat recorded in the attempt folder's result files.
function sessionIds(attempt) {
  const ids = [];
  for (const name of readdirSync(attempt, { recursive: true }).map(String).filter((entry) => entry.endsWith('result.json'))) {
    try {
      const id = JSON.parse(readFileSync(join(attempt, name), 'utf8'))?.session_id;
      if (typeof id === 'string' && id !== '') ids.push(id);
    } catch {
      // A corrupt result file names no session; the scan still reads the file itself.
    }
  }
  return ids;
}

function findTranscript(id) {
  const projects = join(homedir(), '.claude', 'projects');
  if (!existsSync(projects)) return null;
  const folder = readdirSync(projects).find((name) => existsSync(join(projects, name, `${id}.jsonl`)));
  return folder === undefined ? null : join(projects, folder, `${id}.jsonl`);
}

// The run's leak flag from every file the seats left in its result folder: a leak marker, the corpus path, the source path,
// the integration root's scripts, or a Claude session whose transcript was not collected. The run's own record names the
// root and the runner's log is not a seat output, so neither is scanned. Scoring recomputes it from the same folder.
function leakFlag({ resultFolder, entry, corpus }) {
  const attempt = join(resultFolder, 'attempt');
  if (!existsSync(attempt)) return 'leak-check unavailable: the run left no attempt folder';
  const files = readdirSync(resultFolder, { recursive: true }).map(String).filter((name) => name !== RUN_RECORD && name !== RUNNER_LOG)
    .map((name) => join(resultFolder, name)).filter((file) => statSync(file).isFile());
  const recorded = readJsonFile(join(resultFolder, RUN_RECORD), '');
  const integrationRoot = recorded.cause === null && isText(recorded.value?.integrationRoot) ? recorded.value.integrationRoot : undefined;
  const flag = scanTranscripts({ files, leakMarkers: entry.leakMarkers, corpus, source: entry.source, integrationRoot });
  const missing = sessionIds(attempt).filter((id) => !existsSync(join(resultFolder, `${id}.jsonl`)));
  if (flag !== null || missing.length === 0) return flag;
  return `leak-check unavailable: no transcript found for session ${missing.join(', ')}`;
}

// Copies the attempt folder and any Claude transcripts into the result folder and returns the run's leak flag.
function collect({ sealed, position, resultFolder, entry, corpus }) {
  const attempt = join(sealed, '.claude', 'worklog', `job/${position}-cross-review`, 'bench');
  if (!existsSync(attempt)) return 'leak-check unavailable: the runner left no attempt folder';
  cpSync(attempt, join(resultFolder, 'attempt'), { recursive: true });
  for (const id of sessionIds(attempt)) {
    const transcript = findTranscript(id);
    if (transcript !== null) cpSync(transcript, join(resultFolder, `${id}.jsonl`));
  }
  return leakFlag({ resultFolder, entry, corpus });
}

// Codex loads a project's seats only in a repository its configuration trusts by exact path, and every sealed repository
// is new. The runner gets a private Codex home: links to every real entry but config.toml, whose bytes are copied with the
// integration root added as trusted, so the owner's own configuration is never changed. Session folders and SQLite
// files stay private: the runner's native verification refuses a linked session folder and reads the run's own records,
// and no benchmark thread or memory reaches the owner's Codex history. The private home also pins SQLite to itself: the
// runner's environment drops CODEX_SQLITE_HOME and a configuration that sets sqlite_home refuses the run.
const isPrivateEntry = (name) => ['config.toml', 'sessions', 'archived_sessions'].includes(name) || name.endsWith('.sqlite') || name.includes('.sqlite-');

function makeCodexHome(home, root) {
  const real = process.env.CODEX_HOME ?? join(homedir(), '.codex');
  mkdirSync(home);
  for (const name of existsSync(real) ? readdirSync(real) : []) {
    if (!isPrivateEntry(name)) symlinkSync(join(real, name), join(home, name));
  }
  const file = join(real, 'config.toml');
  let config = existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (/^\s*sqlite_home\s*=/m.test(config)) throw new Error(`run refused: ${file} sets sqlite_home, which would move the runner's SQLite state out of the private Codex home; remove it for the benchmark`);
  if (config !== '' && !config.endsWith('\n')) config += '\n';
  const trusted = `${config}[projects.${JSON.stringify(root)}]\ntrust_level = "trusted"\n`;
  writeFileSync(join(home, 'config.toml'), trusted, { mode: 0o600 });
}

// The runner's hook runs from the integration root, and Codex runs a project hook only once its hash is trusted. The
// root's own handoff hook is the one entry trusted, in the private home only; the root's bytes must be the configuration's,
// its command exactly the production one, and its hooks.json entry must block when the hook fails.
async function trustHandoffHook({ listHooks, home, root, checkout, env, configurationTree }) {
  for (const path of HOOK_FILES) {
    if (!readFileSync(join(root, path)).equals(readFileSync(join(configurationTree, path)))) throw new Error(`run refused: the integration root's ${path} differs from the configuration's`);
  }
  const entries = (JSON.parse(readFileSync(join(root, '.codex', 'hooks.json'), 'utf8'))?.hooks?.PreToolUse ?? []).flatMap((group) => group?.hooks ?? []).filter((hook) => hook?.command === HANDOFF_COMMAND);
  if (entries.length === 0 || entries.some((hook) => hook.onFailure !== 'block')) throw new Error(`run refused: the integration root's .codex/hooks.json must hold the handoff hook with "onFailure": "block"`);
  let listed;
  try {
    ({ data: listed } = await listHooks({ file: 'codex', prefix: [] }, [], { cwd: checkout, env }));
  } catch (error) {
    throw new Error(`run refused: the Codex hook listing failed: ${error instanceof Error ? error.message : error}`);
  }
  const source = join(root, '.codex', 'hooks.json');
  const matches = (Array.isArray(listed) ? listed.flatMap((entry) => entry?.hooks ?? []) : []).filter((hook) => hook?.sourcePath === source && hook.eventName === 'preToolUse' && hook.matcher == null
    && hook.command === HANDOFF_COMMAND);
  if (matches.length !== 1 || !isText(matches[0].key) || !isText(matches[0].currentHash)) {
    throw new Error(`run refused: the Codex hook listing holds ${matches.length} handoff hooks sourced at ${source}, not exactly one with a key and hash to trust`);
  }
  appendFileSync(join(home, 'config.toml'), `[hooks.state.${JSON.stringify(matches[0].key)}]\ntrusted_hash = ${JSON.stringify(matches[0].currentHash)}\n`);
}

/**
 * Runs one case under one configuration in its own sealed repository and collects the outputs into a reserved folder.
 * `spawn` runs the runner and resolves `{ status, stdout }`; `listHooks` is the Codex hook listing of the runner's module.
 */
export async function runCase({ corpus, configuration: configurationId, case: caseId, pass, spawn, listHooks }) {
  const manifest = readManifest(corpus);
  const configuration = manifest.configurations.find((candidate) => candidate.id === configurationId);
  if (!configuration) throw new Error(`run refused: no configuration "${configurationId}" in the manifest`);
  const entry = manifest.cases.find((candidate) => candidate.id === caseId);
  if (!entry) throw new Error(`run refused: no case "${caseId}" in the manifest`);

  const resultFolder = reserveResultFolder(corpus, configurationId, caseId, pass);
  const cache = join(homedir(), '.cache');
  mkdirSync(cache, { recursive: true });
  const work = mkdtempSync(join(cache, 'review-bench-run-'));
  let sealed;
  try {
    const options = sealingOptions(manifest, configuration, entry, corpus);
    const configurationTree = join(work, 'configuration');
    extractConfiguration(options, configurationTree);
    sealed = sealCase(options);
    const { folder, checkout } = sealed;
    const root = join(folder, ROOT_NAME);
    const card = join(work, 'card.md');
    const plan = join(work, 'plan.md');
    cpSync(options.card, card);
    writeFileSync(plan, 'Benchmark plan stub: review the change as the card describes it.\n');
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !isHerdrVariable(name) && !name.startsWith('GIT_') && name !== 'CODEX_SQLITE_HOME'));
    const codexHome = join(work, 'codex-home');
    makeCodexHome(codexHome, root);
    env.CODEX_HOME = codexHome;
    await trustHandoffHook({ listHooks, home: codexHome, root, checkout, env, configurationTree });
    const args = [join(configurationTree, 'scripts', 'review-pair.mjs'), '--issue', String(options.position), '--attempt', 'bench', '--plan', plan, '--pending', 'none', '--settled', 'none', '--card', card, '--writer', WRITER];
    const started = new Date();
    const { status, stdout } = await spawn(process.execPath, args, { cwd: checkout, env });
    const exited = new Date();
    writeFileSync(join(resultFolder, RUNNER_LOG), stdout);
    const patchSha256 = patchDigest(options.patch);
    writeFileSync(join(resultFolder, RUN_RECORD), `${JSON.stringify({
      schema: 1, writer: WRITER, configuration: configurationId, commit: configuration.commit, patch: configuration.patch ?? null, patchSha256,
      case: caseId, pass, integrationRoot: root, startedAt: started.toISOString(), exitedAt: exited.toISOString(), elapsedMs: exited.getTime() - started.getTime(), runnerExit: status,
    }, null, 2)}\n`);
    return { resultFolder, exitStatus: status, flag: collect({ sealed: checkout, position: options.position, resultFolder, entry, corpus }) };
  } catch (error) {
    if (readdirSync(resultFolder).length === 0) rmSync(resultFolder, { recursive: true, force: true });
    throw error;
  } finally {
    rmSync(work, { recursive: true, force: true });
    if (sealed) rmSync(sealed.folder, { recursive: true, force: true });
  }
}
// Scoring

const SEATS = ['primary', 'supplemental'];
const VERDICT_PATTERN = /^(known:\S.*|new:\S.*|false-positive)$/;
const FALSE_POSITIVE = 'false-positive';

// A reading is a value or the cause it is unavailable; a metric built from a reading that holds a cause is that cause.
const ok = (value) => ({ value, cause: null });
const unavailable = (cause) => ({ value: undefined, cause });
const mapReading = (reading, transform) => (reading.cause === null ? ok(transform(reading.value)) : reading);
const bothSeats = (run, read) => {
  const readings = SEATS.map((seat) => read(run.seats[seat]));
  return readings.find((reading) => reading.cause !== null) ?? ok(readings.map((reading) => reading.value));
};

const sum = (values) => values.reduce((total, value) => total + value, 0);
const mean = (values) => sum(values) / values.length;
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

const fingerprint = (caseId, { file, line, summary }) => createHash('sha256').update(JSON.stringify([caseId, file, line, summary])).digest('hex');

function readAdjudications(corpus) {
  const file = join(corpus, 'adjudications.json');
  if (!existsSync(file)) return {};
  let raw;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`adjudications.json is not valid JSON: ${error instanceof Error ? error.message : error}`);
  }
  if (!isRecord(raw)) throw new Error('adjudications.json must be an object keyed by finding fingerprint');
  for (const [key, ruling] of Object.entries(raw)) {
    if (!isRecord(ruling) || !isText(ruling.reason)) throw new Error(`adjudications.json ${key}: must be an object with a verdict and a one-line reason`);
    if (typeof ruling.verdict !== 'string' || !VERDICT_PATTERN.test(ruling.verdict)) {
      throw new Error(`adjudications.json ${key}: verdict ${JSON.stringify(ruling.verdict)} must be known:<defectId>, new:<label> or ${FALSE_POSITIVE}`);
    }
  }
  return raw;
}

function readJsonFile(file, label) {
  try {
    return ok(JSON.parse(readFileSync(file, 'utf8')));
  } catch {
    return unavailable(`${label} ${basename(file)} is missing, unreadable or not JSON`);
  }
}

// The findings of a valid seat's review.md, as the production parser reads it; a refusal is the cause.
function readVerdict(folder) {
  let text;
  try {
    text = readFileSync(join(folder, 'review.md'), 'utf8');
  } catch {
    return unavailable('review.md is missing or unreadable');
  }
  const { cause, verdict } = parseReviewVerdict(text);
  if (verdict === null) return unavailable(cause);
  return ok(verdict.findings.map(({ file, line, summary }) => ({ file, line, summary })));
}

function readTimes(folder, label) {
  const outcome = readJsonFile(join(folder, 'outcome.json'), label);
  if (outcome.cause !== null) return outcome;
  const launch = Date.parse(outcome.value?.launchedAt);
  const exit = Date.parse(outcome.value?.exitedAt);
  return exit >= launch ? ok({ launch, exit }) : unavailable(`${label} outcome.json holds no valid launchedAt and exitedAt`);
}

const tokenTotal = (usage) => (isRecord(usage) && Number.isFinite(usage.input_tokens) && Number.isFinite(usage.output_tokens) ? usage.input_tokens + usage.output_tokens : null);

// Tokens follow the `runtime` the seat's outcome.json records. Codex usage is the sum over its `turn.completed` events,
// Claude's the `usage` of its result file, Antigravity's the `usage` of the last `result` event.
function readTokens(folder, label) {
  const outcome = readJsonFile(join(folder, 'outcome.json'), label);
  if (outcome.cause !== null) return outcome;
  const runtime = outcome.value?.runtime;
  if (runtime === 'claude') {
    const result = readJsonFile(join(folder, 'result.json'), label);
    if (result.cause !== null) return result;
    const total = tokenTotal(result.value?.usage);
    return total === null ? unavailable(`${label} result.json holds no usage`) : ok(total);
  }
  if (runtime !== 'codex' && runtime !== 'antigravity') return unavailable(`${label} tokens are unavailable for runtime ${JSON.stringify(runtime)}`);
  let text;
  try {
    text = readFileSync(join(folder, 'events.jsonl'), 'utf8');
  } catch {
    return unavailable(`${label} events.jsonl is missing or unreadable`);
  }
  const events = [];
  for (const line of text.split('\n').filter((one) => one.trim() !== '')) {
    try {
      events.push(JSON.parse(line));
    } catch {
      return unavailable(`${label} events.jsonl holds an unparseable line`);
    }
  }
  if (runtime === 'antigravity') {
    const final = events.findLast((event) => event?.event === 'result');
    const total = tokenTotal(final?.result?.usage);
    return total === null ? unavailable(`${label} events.jsonl holds no result event with usage`) : ok(total);
  }
  let total = 0;
  let turns = 0;
  for (const event of events.filter((one) => one?.type === 'turn.completed')) {
    const turn = tokenTotal(event.usage);
    if (turn === null) return unavailable(`${label} events.jsonl holds a turn.completed with no usage`);
    total += turn;
    turns += 1;
  }
  return turns > 0 ? ok(total) : unavailable(`${label} events.jsonl holds no turn.completed usage`);
}

// One seat's readings of a run. A seat whose outcome.json is missing or does not record `valid: true`, or whose review.md the
// production parser refuses, is invalid, and every reading of it names that cause. Findings are judged later, only for a
// seat of a resolved case.
function readSeat(folder, label) {
  const outcome = readJsonFile(join(folder, 'outcome.json'), label);
  /** @type {string | null} */
  let invalid = null;
  if (outcome.cause !== null) invalid = 'outcome.json is missing, unreadable or not JSON';
  else if (outcome.value?.valid !== true) invalid = isText(outcome.value?.cause) ? outcome.value.cause : 'outcome.json does not record valid: true';
  const findings = invalid === null ? readVerdict(folder) : null;
  if (findings?.cause) invalid = findings.cause;
  if (invalid !== null) {
    const reading = unavailable(`${label} invalid: ${invalid}`);
    return { label, outcome, invalid, findings: reading, times: reading, tokens: reading };
  }
  return { label, outcome, invalid, findings, times: readTimes(folder, label), tokens: readTokens(folder, label) };
}

const catchesOf = (run) => bothSeats(run, ({ rulings }) => mapReading(rulings, (list) => new Set(list.filter((ruling) => ruling.verdict !== FALSE_POSITIVE).map((ruling) => ruling.verdict))));
const falsePositivesOf = (run) => mapReading(bothSeats(run, ({ rulings }) => rulings), (lists) => new Set(lists.flat().filter((ruling) => ruling.verdict === FALSE_POSITIVE).map((ruling) => ruling.key)).size);

// One metric leaf: `unavailable: <cause>` when its scope is blocked, has no run or holds an unavailable input.
function leaf({ blocked, runs, none, read, finish }) {
  if (blocked !== null) return `unavailable: ${blocked}`;
  if (runs.length === 0) return `unavailable: ${none}`;
  const values = [];
  for (const run of runs) {
    const reading = read(run);
    if (reading.cause !== null) return `unavailable: ${reading.cause}`;
    values.push(reading.value);
  }
  return finish(values);
}

function splitMetrics({ scope, entries, runs, blocked }) {
  const control = runs.filter((run) => run.entry.kind === 'control');
  const over = (selected, none, read, finish) => leaf({ blocked, runs: selected, none: `${none} in ${scope}`, read, finish });
  const everyRun = (read, finish) => over(runs, 'no included runs', read, finish);
  const unique = (seat, other) => everyRun(catchesOf, (sets) => sum(sets.map((pair) => [...pair[seat]].filter((id) => !pair[other].has(id)).length)));
  const seatWall = (seat) => everyRun((run) => mapReading(run.seats[seat].times, ({ launch, exit }) => exit - launch), median);
  const seatTokens = (seat) => everyRun((run) => run.seats[seat].tokens, sum);
  return {
    cases: { scored: new Set(runs.map((run) => run.entry.id)).size, total: entries.length },
    pairRecall: over(runs.filter((run) => run.entry.kind === 'defect'), 'no defect-case runs', (run) => mapReading(catchesOf(run), (sets) => ({ defects: run.entry.defects.map((defect) => defect.id), found: new Set(sets.flatMap((set) => [...set])) })), (found) => {
      const missed = found.map(({ defects, found: ids }) => defects.filter((id) => !ids.has(`known:${id}`)));
      const total = sum(found.map(({ defects }) => defects.length));
      const caught = total - sum(missed.map((ids) => ids.length));
      return { caught, total, value: caught / total, missed: [...new Set(missed.flat())] };
    }),
    uniqueCatches: { primary: unique(0, 1), supplemental: unique(1, 0) },
    newFindings: everyRun(catchesOf, (sets) => sum(sets.map(([primary, supplemental]) => [...new Set([...primary, ...supplemental])].filter((id) => id.startsWith('new:')).length))),
    falsePositives: { perPairReview: everyRun(falsePositivesOf, mean), perControl: over(control, 'no control runs', falsePositivesOf, mean) },
    wallTimeMs: { primary: seatWall('primary'), supplemental: seatWall('supplemental'), pair: everyRun((run) => mapReading(bothSeats(run, (seat) => seat.times), (times) => Math.max(...times.map((time) => time.exit)) - Math.min(...times.map((time) => time.launch))), median) },
    tokens: { primary: seatTokens('primary'), supplemental: seatTokens('supplemental'), pair: everyRun((run) => mapReading(bothSeats(run, (seat) => seat.tokens), sum), sum) },
  };
}

// The run's own record: its writer and wall time.
function readRunRecord(folder, label) {
  const record = readJsonFile(join(folder, RUN_RECORD), label);
  if (record.cause !== null) return record;
  const { writer, elapsedMs } = record.value ?? {};
  return isText(writer) && Number.isFinite(elapsedMs) && elapsedMs >= 0 ? ok({ writer, elapsedMs }) : unavailable(`${label} ${RUN_RECORD} holds no writer and elapsedMs`);
}

const runtimeOf = ({ label, outcome }, withTransport) => {
  if (outcome.cause !== null) return outcome;
  const { runtime, transport } = outcome.value ?? {};
  if (!isText(runtime)) return unavailable(`${label} outcome.json holds no runtime`);
  return ok(withTransport && isText(transport) ? `${runtime}/${transport}` : runtime);
};

// What the included runs record of how they ran: writers, the writer and runtime of each pairing, the invalid attempts,
// the cases without a usable run, and the wall time the runs took. A reading no run can give is `unavailable: <cause>`.
function runsMetrics({ runs, cases }) {
  const over = (read, finish) => leaf({ blocked: null, runs, none: 'no included runs', read, finish });
  const distinct = (values) => [...new Set(values)].sort();
  const direction = (run) => {
    const kinds = [runtimeOf(run.seats.primary, true), runtimeOf(run.seats.supplemental, false)];
    const unreadable = kinds.find((reading) => reading.cause !== null);
    if (unreadable !== undefined) return unreadable;
    const [primary, supplemental] = kinds.map(({ value }) => value);
    return mapReading(run.record, ({ writer }) => `writer ${writer}: primary ${primary}, supplemental ${supplemental}`);
  };
  const invalid = runs.flatMap(({ entry, pass, seats }) => SEATS.filter((seat) => seats[seat].invalid !== null).map((seat) => ({ caseId: entry.id, pass, seat, cause: seats[seat].invalid })));
  return {
    writers: over((run) => mapReading(run.record, ({ writer }) => writer), distinct),
    directions: over(direction, distinct),
    invalidAttempts: { count: invalid.length, causes: invalid },
    unresolvedCases: cases.filter((entry) => {
      const own = runs.filter((run) => run.entry.id === entry.id);
      return own.length === 0 || own.some((run) => SEATS.some((seat) => run.seats[seat].invalid !== null));
    }).map((entry) => entry.id),
    elapsedMs: over((run) => mapReading(run.record, ({ elapsedMs }) => elapsedMs), sum),
  };
}

// A run's record must exist and match its folder and the manifest, so a stale or foreign result never mixes into a score.
function verifyRunRecord({ resultFolder, entry, pass, configuration, corpus }) {
  const where = `case ${entry.id} pass ${pass}`;
  const record = readJsonFile(join(resultFolder, RUN_RECORD), where);
  if (record.cause !== null) throw new Error(`score refused: ${record.cause}`);
  const expected = { case: entry.id, pass, configuration: configuration.id, commit: configuration.commit, patchSha256: patchDigest(configuration.patch && join(corpus, configuration.patch)) };
  for (const [field, value] of Object.entries(expected)) {
    if (record.value?.[field] !== value) throw new Error(`score refused: ${where} ${RUN_RECORD} holds ${field} ${JSON.stringify(record.value?.[field])}, not ${JSON.stringify(value)}`);
  }
}

/**
 * Scores one configuration's collected runs against the blind adjudications. While a finding lacks a verdict it writes
 * the blind sheet to <corpus>/blind-sheet.json and returns `metrics: null`.
 */
export function scoreCorpus({ corpus, configuration }) {
  const manifest = readManifest(corpus);
  if (!manifest.configurations.some((candidate) => candidate.id === configuration)) throw new Error(`score refused: no configuration "${configuration}" in the manifest`);
  const configurationEntry = manifest.configurations.find((candidate) => candidate.id === configuration);
  const adjudications = readAdjudications(corpus);
  /** @type {Map<string, Map<string, { file: string, line: unknown, summary: string }>>} */
  const unadjudicated = new Map();
  const judgeFor = (entry) => (finding) => {
    const key = fingerprint(entry.id, finding);
    const ruling = adjudications[key];
    if (ruling === undefined) {
      unadjudicated.set(entry.id, (unadjudicated.get(entry.id) ?? new Map()).set(key, finding));
      return null;
    }
    if (ruling.verdict.startsWith('known:') && !entry.defects.some((defect) => `known:${defect.id}` === ruling.verdict)) {
      throw new Error(`adjudications.json ${key}: verdict ${ruling.verdict} names no defect of case ${entry.id}`);
    }
    return { key, verdict: ruling.verdict };
  };

  const runs = [];
  const excluded = [];
  const blockedCases = new Map();
  for (const entry of manifest.cases) {
    const caseFolder = join(corpus, 'results', configuration, entry.id);
    const passes = existsSync(caseFolder) ? readdirSync(caseFolder).sort() : [];
    const flags = [];
    for (const pass of passes) {
      const resultFolder = join(caseFolder, pass);
      verifyRunRecord({ resultFolder, entry, pass, configuration: configurationEntry, corpus });
      const flag = leakFlag({ resultFolder, entry, corpus });
      if (flag !== null) {
        excluded.push({ caseId: entry.id, pass, flag });
        flags.push(flag.split(': ')[0]);
        continue;
      }
      const seats = Object.fromEntries(SEATS.map((seat) => [seat, readSeat(join(resultFolder, 'attempt', seat), `case ${entry.id} pass ${pass} ${seat}`)]));
      runs.push({ entry, pass, seats, record: readRunRecord(resultFolder, `case ${entry.id} pass ${pass}`) });
    }
    if (flags.length === passes.length) {
      blockedCases.set(entry.id, passes.length === 0 ? `case ${entry.id} has no runs` : `every run of case ${entry.id} is excluded (${[...new Set(flags)].join(', ')})`);
    }
  }

  // A case with an invalid seat in any run is unresolved: its runs leave every aggregate, its findings are never judged and
  // never reach the blind sheet, and a scope whose every case is unresolved has nothing to score.
  const unresolvedIds = new Set(runs.filter((run) => SEATS.some((seat) => run.seats[seat].invalid !== null)).map((run) => run.entry.id));
  const resolved = runs.filter((run) => !unresolvedIds.has(run.entry.id)).map((run) => {
    const judge = judgeFor(run.entry);
    return { ...run, seats: Object.fromEntries(SEATS.map((seat) => [seat, { ...run.seats[seat], rulings: mapReading(run.seats[seat].findings, (list) => list.map(judge).filter((ruling) => ruling !== null)) }])) };
  });

  const sheet = manifest.cases.flatMap((entry) => {
    const findings = [...(unadjudicated.get(entry.id)?.values() ?? [])];
    return findings.length === 0 ? [] : [{
      caseId: entry.id,
      defects: entry.defects.map(({ id, file, summary }) => ({ id, file, summary })),
      findings: findings.map(({ file, line, summary }) => ({ file, line, summary })),
    }];
  });
  const sheetFile = join(corpus, 'blind-sheet.json');
  if (sheet.length > 0) {
    writeFileSync(sheetFile, `${JSON.stringify(sheet, null, 2)}\n`);
    return { sheet, metrics: null };
  }
  rmSync(sheetFile, { force: true });

  const scopeMetrics = (scope, entries) => {
    const ids = new Set(entries.map((entry) => entry.id));
    const blocked = entries.map((entry) => blockedCases.get(entry.id)).find((cause) => cause !== undefined)
      ?? (entries.length > 0 && entries.every((entry) => unresolvedIds.has(entry.id)) ? `every case of ${scope} is unresolved by an invalid seat` : null);
    return splitMetrics({ scope, entries, runs: resolved.filter((run) => ids.has(run.entry.id)), blocked });
  };
  const [tuning, holdout] = ['tuning', 'holdout'].map((name) => scopeMetrics(`the ${name} split`, manifest.cases.filter((entry) => entry.split === name)));
  const isClean = (entry) => !touchesAny(touchedPaths(entry.source, entry.base, entry.head), manifest.configurationPaths);
  const cleanEntries = manifest.cases.filter(isClean);
  const clean = scopeMetrics('the non-mixed cases', cleanEntries);
  const pooled = scopeMetrics('all splits', manifest.cases);
  return { sheet, metrics: { excluded, tuning, holdout, clean, mixedCases: manifest.cases.length - cleanEntries.length, overall: { falsePositives: pooled.falsePositives }, runs: runsMetrics({ runs, cases: manifest.cases }) } };
}

const figure = (value) => (typeof value === 'string' || Number.isInteger(value) ? String(value) : value.toFixed(3));

/** Decides the pre-declared target: `met`, `gaps` naming every miss, or `undecided: <cause>` when an input is unavailable. */
export function decideTarget({ target, metrics }) {
  const tuning = metrics.tuning.pairRecall;
  const holdout = metrics.holdout.pairRecall;
  const { perPairReview, perControl } = metrics.overall.falsePositives;
  const unavailableInputs = [['tuning pair recall', tuning], ['holdout pair recall', holdout], ['false positives per pair review', perPairReview], ['false positives per control review', perControl]]
    .filter(([, input]) => typeof input === 'string').map(([name, input]) => `${name} ${input}`);
  if (unavailableInputs.length > 0) return { outcome: `undecided: ${unavailableInputs.join('; ')}`, gaps: [] };
  const gaps = [];
  for (const [key, recall] of [['tuningPairRecall', tuning], ['holdoutPairRecall', holdout]]) {
    if (recall.value < target[key]) gaps.push(`${key}: ${figure(recall.value)} is below ${target[key]}; missed ${recall.missed.join(', ')}`);
  }
  if (perPairReview > target.maxFalsePositivesPerPair) gaps.push(`maxFalsePositivesPerPair: ${figure(perPairReview)} exceeds ${target.maxFalsePositivesPerPair}`);
  if (perControl > target.maxFalsePositivesPerControl) gaps.push(`maxFalsePositivesPerControl: ${figure(perControl)} exceeds ${target.maxFalsePositivesPerControl}`);
  return { outcome: gaps.length === 0 ? 'met' : 'gaps', gaps };
}

const listText = (value) => (typeof value === 'string' ? value : value.join('; '));

function runsLines({ writers, directions, invalidAttempts, unresolvedCases, elapsedMs }) {
  return [
    'runs',
    `  writers: ${listText(writers)}`,
    `  directions: ${listText(directions)}`,
    `  invalid attempts: ${invalidAttempts.count}`,
    ...invalidAttempts.causes.map(({ caseId, pass, seat, cause }) => `    ${caseId} pass ${pass} ${seat}: ${cause}`),
    `  unresolved cases: ${unresolvedCases.length > 0 ? unresolvedCases.join(', ') : 'none'}`,
    `  elapsed ms: ${figure(elapsedMs)}`,
  ];
}

const recallText = (recall) => (typeof recall === 'string' ? recall : `${recall.caught}/${recall.total} (${figure(recall.value)}), missed ${recall.missed.length > 0 ? recall.missed.join(', ') : 'none'}`);

function splitLines(name, split) {
  const { cases, pairRecall, uniqueCatches, newFindings, falsePositives, wallTimeMs, tokens } = split;
  return [
    `${name}`,
    `  cases scored: ${cases.scored} of ${cases.total}`,
    `  pair recall: ${recallText(pairRecall)}`,
    `  unique catches: primary ${figure(uniqueCatches.primary)}, supplemental ${figure(uniqueCatches.supplemental)}`,
    `  new findings: ${figure(newFindings)}`,
    `  false positives: ${figure(falsePositives.perPairReview)} per pair review, ${figure(falsePositives.perControl)} per control review`,
    `  median wall time ms: primary ${figure(wallTimeMs.primary)}, supplemental ${figure(wallTimeMs.supplemental)}, pair ${figure(wallTimeMs.pair)}`,
    `  tokens: primary ${figure(tokens.primary)}, supplemental ${figure(tokens.supplemental)}, pair ${figure(tokens.pair)}`,
  ];
}

/** The scored configuration as the score summary: case and defect ids, kinds, splits, aggregates, run causes and the target outcome; it stays in the operator's corpus. */
export function scoreSummary({ corpus, configuration }) {
  const { metrics } = scoreCorpus({ corpus, configuration });
  if (metrics === null) throw new Error('summary refused: findings still lack a verdict; see blind-sheet.json in the corpus folder');
  const manifest = readManifest(corpus);
  const decision = decideTarget({ target: manifest.target, metrics });
  return [
    `configuration ${configuration}`,
    'cases:',
    ...manifest.cases.map((entry) => `  ${entry.id}: ${entry.kind}, ${entry.split}`),
    ...splitLines('tuning', metrics.tuning),
    ...splitLines('holdout', metrics.holdout),
    ...splitLines('clean', metrics.clean),
    `mixed cases: ${metrics.mixedCases}`,
    'all runs',
    `  false positives: ${figure(metrics.overall.falsePositives.perPairReview)} per pair review, ${figure(metrics.overall.falsePositives.perControl)} per control review`,
    ...(metrics.excluded.length > 0 ? ['excluded runs:', ...metrics.excluded.map(({ caseId, pass, flag }) => `  ${caseId} pass ${pass}: ${flag.split(': ')[0]}`)] : []),
    ...runsLines(metrics.runs),
    `target: ${decision.outcome}`,
    ...decision.gaps.map((gap) => `  ${gap}`),
    '',
  ].join('\n');
}
