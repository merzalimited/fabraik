// review-bench.mjs: the review-pair benchmark's manifest schema and case sealing.
//
// A sealed case is a fresh two-commit repository, outside any checkout, holding the case's frozen base and head trees
// with a configuration's review files overlaid, so a review run in it can reach nothing later than the head. The
// repository's history is never copied: each tree is rebuilt entry by entry from the source's objects.
// Removal condition: retire with scripts/review-bench.mjs and the benchmark record.

import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { devNull, homedir } from 'node:os';
import { dirname, isAbsolute, join, win32 } from 'node:path';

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

const COMMIT_PATTERN = /^[0-9a-f]{40}$/;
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

function parseConfiguration(value, field) {
  const configuration = requireRecord(value, field, ['id', 'commit', 'patch'], ['id', 'commit']);
  requireText(configuration.id, `${field}.id`);
  requireCommit(configuration.commit, `${field}.commit`);
  if ('patch' in configuration) requireRelativePath(configuration.patch, `${field}.patch`);
  return configuration;
}

function parseCase(value, field) {
  const entry = requireRecord(value, field, ['id', 'kind', 'split', 'source', 'base', 'head', 'card', 'leakMarkers', 'defects'], ['id', 'kind', 'split', 'source', 'base', 'head', 'card', 'leakMarkers', 'defects']);
  requireText(entry.id, `${field}.id`);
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

function refuseTouchedPaths(source, base, head, configurationPaths) {
  const touched = git(source, ['diff', '--name-only', '-z', '--no-renames', base, head]).toString('utf8').split('\0').filter(Boolean);
  for (const path of touched) {
    if (configurationPaths.some((root) => covers(path, root))) throw new Error(`sealing refused: the case diff touches configuration path ${path}`);
    if (REMOVED_PATHS.some((root) => covers(path, root))) throw new Error(`sealing refused: the case diff touches removed tool-settings path ${path}`);
  }
}

function refuseLeak(content, where, leakMarkers, corpus) {
  for (const marker of leakMarkers) {
    if (content.includes(marker)) throw new Error(`sealing refused: leak marker "${marker}" found in ${where}`);
  }
  if (content.includes(corpus)) throw new Error(`sealing refused: the corpus path found in ${where}`);
}

// A case tree with the configuration overlaid and the tool settings removed: the files that go into one sealed commit.
function overlay(caseTree, configurationTree, configurationPaths) {
  const dropped = [...configurationPaths, ...REMOVED_PATHS];
  return [...caseTree.filter((entry) => !dropped.some((root) => covers(entry.path, root))), ...configurationTree];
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
 * Seals one case into a fresh two-commit repository under ~/.cache and returns its path. Refuses a card, diff or tree
 * that could leak the case's later history or the corpus, naming the cause.
 */
export function sealCase({ source, base, head, configurationSource, configurationCommit, configurationPaths, card, leakMarkers, corpus, position }) {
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
  refuseTouchedPaths(source, base, head, configurationPaths);
  const configurationTree = listTree(configurationSource, configurationCommit, configurationPaths);

  const blobs = new Map();
  const sealedTrees = Object.fromEntries(Object.entries(trees).map(([side, tree]) => [side, overlay(tree, configurationTree, configurationPaths)]));
  for (const [side, entries] of Object.entries(sealedTrees)) {
    for (const { sha, path, source: repository } of entries) {
      if (!blobs.has(sha)) {
        const content = git(repository, ['cat-file', 'blob', sha]);
        refuseLeak(content.toString('utf8'), `${side} file ${path}`, leakMarkers, corpus);
        blobs.set(sha, content);
      }
    }
  }

  const cache = join(homedir(), '.cache');
  mkdirSync(cache, { recursive: true });
  const folder = mkdtempSync(join(cache, 'review-bench-seal-'));
  try {
    git(folder, ['init', '-q', '-b', `job/${position}`]);
    writeFileSync(join(folder, '.git', 'info', 'attributes'), '* -text -ident\n');
    writeTree(folder, sealedTrees.base, blobs);
    const sealedBase = commitTree(folder, 'case base');
    writeTree(folder, sealedTrees.head, blobs);
    commitTree(folder, 'case head');
    git(folder, ['update-ref', 'refs/remotes/origin/main', sealedBase]);
  } catch (error) {
    rmSync(folder, { recursive: true, force: true });
    throw error;
  }
  return folder;
}
