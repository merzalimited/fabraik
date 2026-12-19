// Named-release updates prove the installed baseline before replacing shared bytes and merge bounded owner Codex settings.
// Existing owner TOML is decoded and parsed with the distribution parser before any write. The planned files go live
// through `activate` (activation.mjs), which puts the target back as it stood unless every check passes. A target that
// holds a Home lock is updated by runHomeUpdate (home-update.mjs) instead.
import { isUtf8 } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import { closeSync, constants, existsSync, fstatSync, lstatSync, mkdtempSync, openSync, rmSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { activate, capture, parseRows } from './activation.mjs';
import { MANIFEST_PATH, gitEnvironment, honoursFileModes, isGithubRepository, parseManifest, regionText, renderSeat, replaceRegion } from '../../src/scripts/lib/factory-sync.mjs';
import { CANONICAL, listReleases, loadRelease, quote, requireReleaseRepository, validateReceipt, validReleaseTag } from './fabraik-release.mjs';
import { MANUAL_LIMIT } from '../../src/scripts/lib/repository-shape.mjs';
import { checkContained, DOCS_SITE_WORKFLOW, isRecord, leftOutCause, readSettingsFile, SETTINGS_PATH } from '../../src/scripts/lib/runtimes.mjs';
import { blankFencedBlocks } from './doc-lint.mjs';
import { extractMarkdownLinks, resolveLinkTarget } from '../../src/scripts/lib/doc-lint-links.mjs';
import { manualSecurityLinkTargets } from './init-manual.mjs';
import { parseSettings, seatsRecord } from '../../src/scripts/lib/seat-settings.mjs';
import { holdsHomeLock, runHomeUpdate } from './home-update.mjs';
import { DIRECT_DOCS_GATE, LANE_POLICY_PATH, herdrSetupLine, sameDirectory } from './init.mjs';
import { CODEX_CONFIG_NORMALIZATION_NOTICE, CODEX_CONFIG_PATH, mergeCodexCompaction, starterLanePolicy } from './init-project-files.mjs';

const fold = (value) => value.normalize('NFC').toLowerCase();
const DELIVERY_LANE_CONTRACT = 'scripts/lib/delivery-lane-contract.test.mjs';
const WORKFLOW_GUIDE = 'docs/AI-WORKFLOW.md';
const WORKFLOW_GUIDE_PATHS = new Set([
  'docs/AI-WORKFLOW.md',
  'docs/AI-WORKFLOW-board.md',
  'docs/AI-WORKFLOW-enforcement.md',
  'docs/AI-WORKFLOW-evidence.md',
  'docs/AI-WORKFLOW-job.md',
  'docs/AI-WORKFLOW-runtimes.md',
  'docs/AI-WORKFLOW-seats.md',
]);
const isWorkflowGuidePath = (path) => WORKFLOW_GUIDE_PATHS.has(path);
const FOLDED_WORKFLOW_GUIDE_PATHS = new Set([...WORKFLOW_GUIDE_PATHS].map(fold));
const GUIDE_INDEX = 'docs/README.md';
const STOCK_GUIDE_ROW = '| [AI-WORKFLOW.md](AI-WORKFLOW.md) | explanation | The front page of the shared workflow guide, with a routing table to its topic pages. |';
const GUIDE_INDEX_OPEN_FLAGS = (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
const RETIRED_REFERENCE_PATHS = [
  'docs-site/reference-pages.mjs',
  'docs-site/reference/seat-models.mdx',
  'docs-site/reference/settings-keys.mdx',
  'docs-site/reference/what-ships.mdx',
  'docs-site/src/components/ReferenceTable.js',
];
const RESTORE_RETIRED_BASELINE = "save your edits outside the managed paths, restore the verified release's bytes and mode in the commit and working copy, then retry";
// Each skipped load makes its own release requests, anonymous and rate-limited per address for a public release.
const MAX_SKIPPED_RELEASES = 10;
/**
 * @overload
 * @param {string} target
 * @param {string[]} args
 * @param {{ input?: string, optional?: false }} [options]
 * @returns {Buffer}
 */
/**
 * @overload
 * @param {string} target
 * @param {string[]} args
 * @param {{ input?: string, optional: true }} options
 * @returns {Buffer | undefined}
 */
/**
 * @param {string} target
 * @param {string[]} args
 * @param {{ input?: string, optional?: boolean }} [options]
 */
function git(target, args, { input, optional = false } = {}) {
  const result = spawnSync('git', ['-C', target, ...args], { env: { ...gitEnvironment(), GIT_OPTIONAL_LOCKS: '0' }, input, maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) {
    if (optional && result.status === 1) return undefined;
    throw new Error(`cannot read Git ${args[0]} (${/** @type {NodeJS.ErrnoException | undefined} */ (result.error)?.code ?? result.stderr?.toString().trim()}); repair the repository and retry`);
  }
  return result.stdout;
}
function rootOf(target) {
  // eslint-disable-next-line no-restricted-syntax -- plain realpath: uncompared, the typed root goes to Git -C and sameDirectory and anchors manifest reads and planned writes
  const root = realpathSync(resolve(target));
  if (!sameDirectory(git(root, ['rev-parse', '--show-toplevel']).toString().trim(), root)) throw new Error('target must be a git-worktree root; name its top folder with --target DIR');
  const origin = git(root, ['config', '--get', 'remote.origin.url'], { optional: true })?.toString().trim();
  // Protect both canonical origins independently of the installed and distribution manifests.
  if (isGithubRepository(origin, CANONICAL) || isGithubRepository(origin, 'merzalimited/fabraik')) throw new Error('never update the canonical repository; use a consumer worktree');
  return root;
}
function sameCapture(a, b) {
  return a === null ? b === null : b !== null && a.mode === b.mode && a.data.equals(b.data);
}
function checkWriteLinks(path, prior, current = prior) {
  if (current?.nlink > 1 || current?.nlink !== prior?.nlink) throw new Error(`${path}: multiple hard links or changed link count; replace this path with an independent regular file before retrying`);
}
function committed(target, path, { scanRegularOnly = false } = {}) {
  const listing = git(target, ['--literal-pathspecs', 'ls-tree', '-z', 'HEAD', '--', path]).toString();
  if (!listing) return undefined;
  const rows = listing.split('\0').filter(Boolean);
  if (rows.length !== 1 || rows[0].slice(rows[0].indexOf('\t') + 1) !== path) throw new Error(`${path}: cannot prove its exact HEAD entry; restore the committed baseline and retry`);
  const [mode, kind, object] = rows[0].slice(0, rows[0].indexOf('\t')).split(' ');
  if (!['100644', '100755'].includes(mode) || kind !== 'blob') {
    if (scanRegularOnly) return undefined;
    throw new Error(`${path}: HEAD is not a regular-file blob; restore the committed baseline and retry`);
  }
  return { data: git(target, ['cat-file', 'blob', object]), mode: mode === '100755' ? 0o755 : 0o644 };
}
function settingsValue(held) {
  const text = held?.data.toString('utf8');
  const { seats: overrides, ...values } = parseSettings(text, SETTINGS_PATH);
  return { ...values, overrides, raw: text === undefined ? undefined : JSON.parse(text) };
}
// The documentation sweep's six files and the documentation standard, which a release that shipped the sweep left out
// of a tree whose settings held docSweep false; that release's manifest lists SWEEP_WITNESS.
const SWEEP_OMISSIONS = ['.github/workflows/sweep-scope.yml', 'scripts/lib/sweep-scope-corpus.mjs', 'scripts/lib/sweep-scope-evaluate.mjs', 'scripts/lib/sweep-scope.mjs', 'scripts/lib/sweep-scope.test.mjs', 'scripts/sweep-scope-check.mjs', 'docs/DOCUMENTATION-STANDARD.md'];
const SWEEP_WITNESS = 'scripts/sweep-scope-check.mjs';
// The committed settings alone may still hold the retired workflowGuides key: it proves which guides the release being
// replaced left out. The working copy goes through settingsValue, which refuses the key. The retired docSweep key,
// which every reader ignores, is read here alone, to prove which paths the verified `previous` release left out.
function committedSettingsValue(held, previous) {
  let raw;
  try { raw = held && JSON.parse(held.data.toString('utf8')); } catch { /* settingsValue gives the invalid-JSON refusal */ }
  const sweepOmitted = isRecord(raw) && raw.docSweep === false && previous.manifest.entries.some(({ path }) => path === SWEEP_WITNESS);
  if (!isRecord(raw) || !Object.hasOwn(raw, 'workflowGuides')) return { ...settingsValue(held), guidesOmitted: false, sweepOmitted };
  const { workflowGuides, ...rest } = raw;
  if (typeof workflowGuides !== 'boolean') throw new Error(`${SETTINGS_PATH}: committed workflowGuides: must be true or false; found ${JSON.stringify(workflowGuides)}`);
  const { seats: overrides, ...values } = parseSettings(JSON.stringify(rest), SETTINGS_PATH);
  return { ...values, overrides, raw: rest, guidesOmitted: workflowGuides === false, sweepOmitted };
}
// The settings leftOutCause (runtimes.mjs) reads to choose a tree's shared files, except the retired docSweep, which
// committedSettingsValue reads alone for the predecessor omission; an update applies a change to these, HEAD's values
// proving the installed files and the working file's values choosing the new ones.
const SELECTION_KEYS = ['runtimes', 'greptile', 'herdr', 'docSweep', 'docsSite'];
// Paths an older release left out under a rule the current omission rules no longer name. Where the requested release
// no longer lists one, that rule left it out under the committed settings and it is absent, the update counts it as
// already removed; a present one is still proven against the previous release's bytes.
const RETIRED_OMISSIONS = new Map([['.github/workflows/docs-site-deploy.yml', (settings) => settings.docsSite !== 'online']]);
const APPLIED = 'an update applies only runtimes, greptile, herdr, docSweep and docsSite changes';
const UNCOMMITTED = 'new required answers and runtimes, greptile, herdr, docSweep or docsSite changes';
function settingsChange(target, old, current, next) {
  const baseline = old.raw ?? { version: 1, seats: {} };
  const requested = current.raw ?? { version: 1, seats: {} };
  for (const key of Object.keys(baseline)) if (!SELECTION_KEYS.includes(key) && !isDeepStrictEqual(baseline[key], requested[key])) throw new Error(`${SETTINGS_PATH}: existing ${key} changed; ${APPLIED}, so restore ${key} or commit its change on its own first (seat overrides through node scripts/factory-sync.mjs --render), then retry`);
  for (const key of Object.keys(requested)) if (!Object.hasOwn(baseline, key) && !SELECTION_KEYS.includes(key) && !next.requiredSettings.includes(key)) throw new Error(`${SETTINGS_PATH}: ${key} is not a newly required addition; ${APPLIED}, so remove ${key} or commit it on its own first, then retry`);
  const listing = stagedEntries(target, [SETTINGS_PATH]).toString();
  if (!listing && old.held) throw new Error(`${SETTINGS_PATH}: committed settings index entry is absent; restore the staged baseline and retry`);
  if (listing) {
    const rows = listing.split('\0').filter(Boolean);
    const match = rows.length === 1 ? /^(100644|100755) ([0-9a-f]+) 0\t/.exec(rows[0]) : null;
    if (!match) throw new Error(`${SETTINGS_PATH}: conflicting or non-file index entry; restore the index and retry`);
    const data = git(target, ['cat-file', 'blob', match[2]]);
    if (!data.equals(old.held?.data ?? Buffer.alloc(0)) && !data.equals(current.held?.data ?? Buffer.alloc(0))) throw new Error(`${SETTINGS_PATH}: staged contents differ from both HEAD and working settings; restore the staged baseline or stage the requested additions and retry`);
  }
}
function rendered(release, settings, remedy) {
  const files = new Map(); const defaults = new Map();
  for (const path of settings.overrides.keys()) if (!release.manifest.entries.some((entry) => entry.path === path && !('region' in entry))) throw new Error(`${SETTINGS_PATH}: release does not share ${path}; ${remedy}`);
  for (const entry of release.manifest.entries) {
    if (leftOutCause(settings, entry.path) || (settings.guidesOmitted && isWorkflowGuidePath(entry.path)) || (settings.sweepOmitted && SWEEP_OMISSIONS.includes(entry.path))) continue;
    const shared = release.files.get(entry.path);
    const values = settings.overrides.get(entry.path);
    const seat = values ? renderSeat(entry.path, shared, values) : undefined;
    files.set(entry.path, seat?.data ?? shared);
    if (seat) defaults.set(entry.path, seat.replaced);
  }
  return { files, defaults };
}
export function collision(target, path) {
  const parts = path.split('/'); let dir = target;
  for (const part of parts) {
    const stat = lstatSync(dir, { throwIfNoEntry: false });
    if (!stat) return;
    if (!stat.isDirectory()) throw new Error(`${path}: parent is not a directory; move the occupied path and retry`);
    const twin = readdirSync(dir).find((name) => name !== part && fold(name) === fold(part));
    if (twin) throw new Error(`${path}: collides with ${twin}; move the occupied path and retry`);
    dir = join(dir, part);
  }
}
function stagedEntries(target, paths) {
  return git(target, ['--literal-pathspecs', 'ls-files', '--stage', '-z', '--', ...paths]);
}
function pathStatus(target, paths) {
  return git(target, ['--literal-pathspecs', 'status', '--porcelain', '--untracked-files=all', '--', ...paths]).toString();
}
function gitProof(target, paths, ignoreCheckPaths) {
  const index = stagedEntries(target, paths);
  const flags = git(target, ['--literal-pathspecs', 'ls-files', '-v', '-z', '--', ...paths]);
  for (const row of flags.toString().split('\0').filter(Boolean)) if (row[0] !== 'H') throw new Error(`${row.slice(2)}: index marks skip-worktree or assume-unchanged; clear both marks, restore or commit the baseline, then retry`);
  const ignored = git(target, ['check-ignore', '--no-index', '-z', '--stdin'], { input: `${ignoreCheckPaths.join('\0')}\0`, optional: true });
  if (ignored?.length) throw new Error(`affected path is ignored (${ignored.toString().split('\0').map(quote).join(' ')}); repair ignore rules and retry`);
  // Working settings are independently constrained by settingsChange; owner Codex config may be dirty and is captured and rechecked.
  const affected = paths.filter((path) => path !== SETTINGS_PATH && path !== CODEX_CONFIG_PATH);
  const status = pathStatus(target, affected);
  return { index, flags, status, head: git(target, ['rev-parse', 'HEAD']) };
}
function seatDiff(path, expected, observed) {
  const scratch = mkdtempSync(join(tmpdir(), 'fabraik-update-diff-'));
  try {
    const left = join(scratch, 'expected-old'); const right = join(scratch, 'observed');
    writeFileSync(left, expected); writeFileSync(right, observed);
    const result = spawnSync('git', ['--no-pager', 'diff', '--no-index', '--no-ext-diff', '--no-textconv', '--color=never', '--', left, right], { env: gitEnvironment(), maxBuffer: 1024 * 1024 });
    if (result.status !== 0 && result.status !== 1 && /** @type {NodeJS.ErrnoException | undefined} */ (result.error)?.code !== 'ENOBUFS') return `diff ${quote(path)} unavailable (${quote(/** @type {NodeJS.ErrnoException | undefined} */ (result.error)?.code ?? result.stderr?.toString())}); restore expected shared bytes and retry`;
    const output = result.stdout ?? Buffer.alloc(0); const cap = 32768;
    return `diff ${quote(path)} (expected old rendering versus observed):\n${output.subarray(0, cap).toString().split('\n').map(quote).join('\n')}${output.length > cap || result.error ? '\nDiff truncated at 32768 bytes; review the full file locally before restoring it.' : ''}`;
  } finally { rmSync(scratch, { recursive: true, force: true }); }
}
function checkWorkflowGuideDependencies(root, manual, removals) {
  const departingGuides = new Set(removals.map(({ path }) => path).filter(isWorkflowGuidePath));
  if (!manual || !departingGuides.size) return;

  const remedy = 'Retarget the link to a document that will remain, commit AGENTS.md, and retry';
  const links = manualSecurityLinkTargets(manual.data.toString('utf8'))
    .map((target) => ({ target, alias: resolveLinkTarget('AGENTS.md', target) }));
  const direct = links.find(({ alias }) => alias !== null && departingGuides.has(alias));
  if (direct) throw new Error(`AGENTS.md: its security review row links ${direct.alias}, which this update would remove. ${remedy}`);

  for (const { target, alias } of links) {
    if (alias === null) continue;
    const path = resolve(root, target);
    const lexical = relative(root, path);
    if (isAbsolute(lexical) || lexical === '..' || lexical.startsWith(`..${sep}`)) continue;
    let destination;
    // Native resolution follows symlinks before interpreting ".." within their stored targets.
    try {
      destination = realpathSync.native(path);
    } catch {
      if (!existsSync(path)) continue;
      throw new Error(`AGENTS.md: its security review row links ${alias}, but cannot resolve its destination to verify that this update will keep the link working. ${remedy}`);
    }
    const destinationName = fold(basename(destination));
    const guide = [...departingGuides].find((guide) => {
      if (fold(basename(guide)) !== destinationName) return false;
      // Unlinking a guide leaves a hard link under a different parent intact.
      const destinationParent = statSync(dirname(destination), { bigint: true });
      const guideParent = statSync(dirname(join(root, guide)), { bigint: true });
      return destinationParent.dev === guideParent.dev && destinationParent.ino === guideParent.ino;
    });
    if (guide) throw new Error(`AGENTS.md: its security review row links ${alias}, which resolves to ${guide}. This update would remove the guide. ${remedy}`);
  }
}
function guideIndexProblem(reason, cause) {
  return new Error(`${GUIDE_INDEX}: ${reason}. Save your row, then remove it or change both its label (the displayed guide filename) and link destination to a retained document. Commit the repair and retry`, { cause });
}
const markdownText = (data) => data.toString('utf8').replace(/\r\n/g, '\n');

function hasStockGuideLabel(row) {
  const cell = /^\s*\|?\s*(?:\[([^\]]+)\]\s*(?:\(|\[|\|)|([^|]+)\|)/.exec(row);
  const label = (cell?.[1] ?? cell?.[2])?.trim();
  return label === 'AI-WORKFLOW.md' || label === '`AI-WORKFLOW.md`';
}

function guideIndexRow(data, departingGuides) {
  if (!data) return undefined;
  const live = blankFencedBlocks(markdownText(data))
    .replace(/<!--.*?(?:-->|$)/gs, (comment) => comment.replace(/[^\n]/g, ' '));
  const linked = new Set(extractMarkdownLinks(live)
    .filter(({ target }) => departingGuides.has(fold(resolveLinkTarget(GUIDE_INDEX, target) ?? '')))
    .map(({ line }) => line));
  let stockLine;
  for (const [offset, row] of live.split('\n').entries()) {
    const line = offset + 1;
    if (row === STOCK_GUIDE_ROW) {
      if (stockLine !== undefined) return { line, problem: `line ${line} duplicates the stock guide row on line ${stockLine}` };
      stockLine = line;
    } else if (linked.has(line) || hasStockGuideLabel(row)) {
      return { line, problem: `line ${line} contains a guide row or link that differs from the stock row` };
    }
  }
  return stockLine === undefined ? undefined : { line: stockLine };
}

function withoutIndexRow(data, line) {
  let start = 0;
  for (let index = 1; index < line; index += 1) start = data.indexOf(10, start) + 1;
  const newline = data.indexOf(10, start);
  const suffix = data.subarray(newline === -1 ? data.length : newline + 1);
  return Buffer.concat([data.subarray(0, start), suffix]);
}

/** @param {import('node:fs').BigIntStats | undefined} current */
function sameGuideIndexIdentity(original, current) {
  return current?.isFile() && current.dev === original.dev && current.ino === original.ino
    && current.mode === original.mode && current.nlink === original.nlink;
}

function readGuideIndex(target) {
  const full = join(target, GUIDE_INDEX);
  const stat = /** @type {const} */ ({ bigint: true, throwIfNoEntry: false });
  if (!lstatSync(dirname(full), stat)?.isDirectory()) return undefined;
  const original = lstatSync(full, stat);
  if (!original?.isFile()) return undefined;
  checkContained(target, GUIDE_INDEX);
  const handle = openSync(full, constants.O_RDONLY | GUIDE_INDEX_OPEN_FLAGS);
  try {
    const { dev, ino, mode, nlink } = original;
    const identity = { dev, ino, mode, nlink };
    if (!sameGuideIndexIdentity(identity, fstatSync(handle, { bigint: true }))) throw new Error('working file changed while opening it to look for the guide row');
    return { data: readFileSync(handle), identity };
  } finally {
    closeSync(handle);
  }
}

function guideIndexEdit(target, departingGuides) {
  try {
    const head = committed(target, GUIDE_INDEX, { scanRegularOnly: true });
    const listing = stagedEntries(target, [GUIDE_INDEX]);
    const indexed = listing.toString().split('\0').filter(Boolean);
    const stages = indexed.flatMap((row) => {
      const [identity, path] = row.split('\t');
      const entry = /^(100644|100755) ([0-9a-f]+) ([0-3])$/.exec(identity);
      return entry && path === GUIDE_INDEX
        ? [{ data: git(target, ['cat-file', 'blob', entry[2]]), mode: entry[1] === '100755' ? 0o755 : 0o644, stage: entry[3] }]
        : [];
    });
    const working = readGuideIndex(target);
    const views = [head, ...stages, working].filter((view) => view !== undefined);
    const rows = views.map(({ data }) => guideIndexRow(data, departingGuides));
    const candidate = rows.find((row) => row !== undefined);
    if (candidate === undefined) return undefined;
    const { line } = candidate;

    if (views.some(({ data }) => !isUtf8(data))) throw new Error(`line ${line} has a guide candidate and an index view contains invalid UTF-8`);
    const edited = rows.find((row) => row?.problem !== undefined);
    if (edited?.problem) throw new Error(edited.problem);

    const [staged] = stages;
    if (indexed.length !== 1 || staged?.stage !== '0') throw new Error(`line ${line} requires a single regular, non-conflicting Git index entry`);
    if (!head || !working) throw new Error(`line ${line} requires regular committed and working files`);
    const { ino, mode, nlink } = working.identity;
    if (ino <= 0n || nlink !== 1n) throw new Error(`line ${line} requires a working file with a verifiable identity and a single hard link`);
    // A write can clear the set-user-ID and set-group-ID bits.
    if (mode & 0o6000n) throw new Error(`line ${line} has special permission bits that an in-place write could clear`);
    collision(target, GUIDE_INDEX);
    const proof = gitProof(target, [GUIDE_INDEX], [GUIDE_INDEX]);
    if (rows.some((row) => row?.line !== line) || !proof.index.equals(listing)
      || proof.status || !sameCapture(head, staged) || markdownText(head.data) !== markdownText(working.data)) {
      throw new Error(`line ${line} requires identical committed, staged and working contents apart from Git line endings`);
    }
    return { proof, working, line, data: withoutIndexRow(working.data, line) };
  } catch (caught) {
    const error = /** @type {Error} */ (caught);
    throw guideIndexProblem(error.message, error);
  }
}
function recheckGuideIndex(plan) {
  if (!plan.departingGuides) return;
  const current = guideIndexEdit(plan.target, plan.departingGuides);
  if (!isDeepStrictEqual(plan.indexEdit, current)) {
    throw guideIndexProblem(`line ${plan.indexEdit?.line ?? current?.line} changed during preflight`);
  }
}

/** @typedef {Awaited<ReturnType<typeof loadRelease>>} VerifiedRelease */
/** @param {{ target: string, previous: VerifiedRelease, next: VerifiedRelease, expectedManifest?: ReturnType<typeof capture> }} options */
export function planUpdate({ target, previous, next, expectedManifest }) {
  const root = rootOf(target);
  const currentManifest = capture(root, MANIFEST_PATH);
  if (expectedManifest && !sameCapture(expectedManifest, currentManifest)) throw new Error(`${MANIFEST_PATH}: changed during release verification; review the concurrent change and retry`);
  const localHeld = expectedManifest ?? currentManifest;
  if (!localHeld) throw new Error('missing installed manifest; restore the installed baseline and retry');
  const local = parseManifest(localHeld.data.toString('utf8'), MANIFEST_PATH);
  if (local.canonical !== previous.manifest.canonical || local.entries.length !== previous.manifest.entries.length || !previous.manifest.entries.every((entry) => local.entries.some((observed) => isDeepStrictEqual(observed, entry)))) throw new Error('local canonical or complete entry set differs from trusted previous release; restore the manifest from that release and retry');
  const manifestHead = committed(root, MANIFEST_PATH);
  if (!manifestHead?.data.equals(localHeld.data)) throw new Error('manifest disk bytes differ from HEAD; restore or commit the verified installed manifest and retry');
  const oldHeld = committed(root, SETTINGS_PATH); const currentHeld = capture(root, SETTINGS_PATH);
  const old = { ...committedSettingsValue(oldHeld, previous), held: oldHeld }; const current = { ...settingsValue(currentHeld), held: currentHeld };
  settingsChange(root, old, current, next);
  const previousPaths = new Set(previous.manifest.entries.map(({ path }) => path));
  const nextPaths = new Set(next.manifest.entries.map(({ path }) => path));
  const listedGuide = next.manifest.entries.find(({ path }) => FOLDED_WORKFLOW_GUIDE_PATHS.has(fold(path)));
  if (listedGuide) throw new Error(`${listedGuide.path}: the requested release lists a retired workflow guide, so nothing was written; update to a release that lists none`);
  const retiringGuides = previousPaths.has(WORKFLOW_GUIDE);
  const departingGuides = retiringGuides
    ? new Set([...previousPaths].filter(isWorkflowGuidePath).map(fold))
    : undefined;
  const retiredPaths = new Set(retiringGuides ? [...previousPaths]
    .filter((path) => !nextPaths.has(path) && (isWorkflowGuidePath(path) || RETIRED_REFERENCE_PATHS.includes(path))) : []);
  const before = rendered(previous, old, 'restore the committed settings baseline and retry');
  const after = rendered(next, current, `remove the named retired seat override from ${SETTINGS_PATH}, run node scripts/factory-sync.mjs --render, commit the resulting settings/seat/manifest, then retry the update`);
  if (!isDeepStrictEqual(local.seatDefaults, before.defaults)) throw new Error('seatDefaults differs from trusted old rendering; restore committed settings and render seat overrides with node scripts/factory-sync.mjs --render, then retry');
  const codex = current.runtimes.includes('codex');
  // A gate this release runs reads the lane policy, so one that is absent is written; a present one is never changed.
  // The update keeps no standards answers, so the starter policy names no linked document.
  const writesPolicy = lstatSync(join(root, DIRECT_DOCS_GATE), { throwIfNoEntry: false })?.isFile() === true && capture(root, LANE_POLICY_PATH) === null;
  const paths = [...new Set([...(codex ? [CODEX_CONFIG_PATH] : []), ...(writesPolicy ? [LANE_POLICY_PATH] : []), ...[...previous.manifest.entries, ...next.manifest.entries].map(({ path }) => path), MANIFEST_PATH, SETTINGS_PATH])];
  for (const path of paths) for (const other of paths) if (path !== other && (fold(path) === fold(other) || fold(path).startsWith(`${fold(other)}/`))) throw new Error(`${path}: old/new path collision with ${other}; use a release with compatible paths`);
  const captured = new Map();
  for (const path of paths) {
    captured.set(path, path === MANIFEST_PATH ? localHeld : capture(root, path));
    collision(root, path);
  }
  let codexWrite;
  if (codex) {
    const prior = captured.get(CODEX_CONFIG_PATH);
    if (prior && !isUtf8(prior.data)) throw new Error(`${CODEX_CONFIG_PATH}: invalid UTF-8, so nothing was written. Repair or replace the configuration with valid UTF-8 and retry`);
    const { text, normalized } = mergeCodexCompaction(prior?.data.toString('utf8'));
    const data = Buffer.from(text);
    if (!prior || !prior.data.equals(data)) codexWrite = { path: CODEX_CONFIG_PATH, data, mode: prior?.mode ?? 0o644, prior, normalized };
  }
  const ignoreCheckPaths = paths.filter((path) => path !== CODEX_CONFIG_PATH || codexWrite !== undefined);
  const proof = gitProof(root, paths, ignoreCheckPaths); const modes = honoursFileModes(root);
  const indexed = new Map(proof.index.toString().split('\0').filter(Boolean).map((row) => [row.slice(row.indexOf('\t') + 1), row.slice(0, 6)]));
  for (const entry of previous.manifest.entries) {
    const held = captured.get(entry.path); const head = committed(root, entry.path); const expected = before.files.get(entry.path);
    const retired = retiredPaths.has(entry.path);
    if (!expected) {
      if (held || head) throw new Error(`${entry.path}: old omission differs from committed settings baseline; ${retired
        ? 'save your edits outside the managed paths, restore the committed and working omission, then retry'
        : `restore that baseline and keep ${UNCOMMITTED} uncommitted, then retry`}`);
      continue;
    }
    if (!held && !head && !nextPaths.has(entry.path) && RETIRED_OMISSIONS.get(entry.path)?.(old)) {
      before.files.delete(entry.path);
      continue;
    }
    const bytes = (value) => {
      if (!value) return undefined;
      if ('region' in entry && !isUtf8(value.data)) throw new Error(`${entry.path}: invalid UTF-8 in the committed or working customer manual; save it as valid UTF-8 before retrying`);
      return 'region' in entry ? Buffer.from(regionText(value.data.toString('utf8'), entry.path)) : value.data;
    };
    if (!bytes(held)?.equals(expected) || !bytes(head)?.equals(expected)) {
      const error = /** @type {Error & { diff?: string }} */ (new Error(`${entry.path}: edited shared bytes; ${retired
        ? RESTORE_RETIRED_BASELINE
        : `restore the committed settings baseline and shared file, keeping ${UNCOMMITTED} uncommitted, then retry`}`));
      if (old.overrides.has(entry.path) && (held || head)) error.diff = seatDiff(entry.path, expected, held?.data ?? /** @type {{ data: Buffer }} */ (head).data);
      throw error;
    }
    if (!('region' in entry)) {
      const expectedMode = entry.executable ? 0o755 : 0o644;
      if (/** @type {{ mode: number }} */ (head).mode !== expectedMode || (modes ? Boolean(held.mode & 0o100) !== Boolean(expectedMode & 0o100) : indexed.get(entry.path) !== (entry.executable ? '100755' : '100644'))) throw new Error(`${entry.path}: old file mode differs; ${retired ? RESTORE_RETIRED_BASELINE : 'restore the shared mode and retry'}`);
    }
  }
  const writes = []; const removals = [];
  for (const entry of previous.manifest.entries) if (before.files.has(entry.path) && !after.files.has(entry.path)) {
    if ('region' in entry) throw new Error(`${entry.path}: never remove a customer-owned shared region; use a compatible release`);
    removals.push({ path: entry.path, prior: captured.get(entry.path) });
  }
  checkWorkflowGuideDependencies(root, captured.get('AGENTS.md'), removals);
  for (const entry of next.manifest.entries) {
    if (!after.files.has(entry.path)) {
      if (!before.files.has(entry.path) && captured.get(entry.path)) throw new Error(`${entry.path}: omitted path is occupied; move that file and retry`);
      continue;
    }
    const prior = captured.get(entry.path);
    if (!before.files.has(entry.path) && prior) throw new Error(`${entry.path}: new path is occupied; move that file and retry`);
    const data = 'region' in entry ? Buffer.from(replaceRegion(prior.data.toString('utf8'), after.files.get(entry.path).toString('utf8'), entry.path)) : after.files.get(entry.path);
    if (entry.path === 'AGENTS.md' && data.length >= MANUAL_LIMIT) throw new Error('resulting root AGENTS.md reaches the default combined allowance; shorten the customer manual and retry');
    const mode = 'region' in entry ? prior.mode : entry.executable ? 0o755 : 0o644;
    const modeChanged = prior && !('region' in entry) && (modes
      ? Boolean(prior.mode & 0o100) !== Boolean(mode & 0o100)
      : indexed.get(entry.path) !== (entry.executable ? '100755' : '100644'));
    if (!prior || !prior.data.equals(data) || modeChanged) writes.push({ path: entry.path, data, mode, prior, entry });
  }
  if (codexWrite) writes.push(codexWrite);
  if (writesPolicy) writes.push({ path: LANE_POLICY_PATH, data: Buffer.from(starterLanePolicy([])), mode: 0o644, prior: undefined });
  // Inspect shared bytes first so an edited rendered seat reports its diff before the cleanliness refusal.
  if (proof.status) {
    const retiredStatus = retiredPaths.size ? pathStatus(root, [...retiredPaths]) : '';
    if (retiredStatus) throw new Error(`retiring paths are not clean (${quote(retiredStatus)}); ${RESTORE_RETIRED_BASELINE}`);
    throw new Error(`affected paths are not clean (${quote(proof.status)}); commit or restore them and retry`);
  }
  const indexEdit = departingGuides ? guideIndexEdit(root, departingGuides) : undefined;
  const manifest = { canonical: next.manifest.canonical, release: next.metadata, ...(after.defaults.size ? { seatDefaults: seatsRecord(after.defaults) } : {}), entries: next.manifest.entries };
  const manifestBytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`);
  if (!localHeld.data.equals(manifestBytes)) writes.push({ path: MANIFEST_PATH, data: manifestBytes, mode: localHeld.mode, prior: localHeld });
  for (const { path, prior } of writes) checkWriteLinks(path, prior);
  return { target: root, writes, removals, captured, proof, paths, ignoreCheckPaths, departingGuides, indexEdit, manifest: { entries: next.manifest.entries, seatDefaults: after.defaults }, manifestBytes };
}
function recheck(plan) {
  const proof = gitProof(plan.target, plan.paths, plan.ignoreCheckPaths);
  if (!isDeepStrictEqual(proof, plan.proof)) throw new Error('Git state changed during preflight; review the concurrent change and retry');
  for (const [path, prior] of plan.captured) {
    const current = capture(plan.target, path);
    if (plan.writes.some((write) => write.path === path)) checkWriteLinks(path, prior, current);
    if (!sameCapture(current, prior)) throw new Error(`${path}: changed during preflight; review the concurrent change and retry`);
  }
  checkWorkflowGuideDependencies(plan.target, plan.captured.get('AGENTS.md'), plan.removals);
  recheckGuideIndex(plan);
}
// The guide index edit as a planned write over the working file it was read from, which keeps its mode.
function guideIndexWrite({ data, working: { data: held, identity } }) {
  const mode = Number(identity.mode & 0o777n);
  return { path: GUIDE_INDEX, data, mode, prior: { data: held, mode, dev: identity.dev, ino: identity.ino, nlink: Number(identity.nlink) } };
}
async function apply(plan, log) {
  recheck(plan);
  const writes = [...(plan.indexEdit ? [guideIndexWrite(plan.indexEdit)] : []), ...plan.writes];
  const result = await activate({
    root: plan.target,
    writes,
    removals: plan.removals,
    manifest: plan.manifest,
    plannedManifestBytes: plan.manifestBytes,
    recheck: () => { if (!sameCapture(capture(plan.target, SETTINGS_PATH), plan.captured.get(SETTINGS_PATH))) throw new Error('settings changed during apply'); },
    indexEntries: plan.writes.map(({ entry }) => entry).filter((entry) => entry !== undefined && !('region' in entry)),
    priorRows: parseRows(plan.proof.index),
    env: gitEnvironment(),
  });
  if ('done' in result) {
    if (plan.writes.some(({ normalized }) => normalized)) log(CODEX_CONFIG_NORMALIZATION_NOTICE);
    const affected = [...(plan.indexEdit ? [GUIDE_INDEX] : []), ...plan.removals.map(({ path }) => path), ...plan.writes.map(({ path }) => path)];
    log(`update: updated; affected paths ${affected.map(quote).join(', ')}; review and commit the update with your settings`);
    if (result.problem === undefined) return 0;
    log(`update: ${result.problem}`);
    return 4;
  }
  if (result.restored) {
    log(result.touched
      ? `update: refused and the previous files were restored: ${result.cause}; correct the cause and retry`
      : `update: refused (${quote(result.cause)}); nothing was written to the installed workflow; restore the baseline and retry`);
    return 1;
  }
  log(`update: incomplete (${quote(result.cause)}); every other path was restored; left as they now stand: ${result.kept.join('; ')}. Review each, save any edits you want to keep, then retry.`);
  return 4;
}
// A detail safe to publish: an exit status or an error code, never a message, which can carry a path or gh's stderr.
function safeDiagnostic(error) {
  for (const value of [error, error?.cause]) if (Number.isSafeInteger(value?.status)) return `status ${value.status}`;
  for (const value of [error, error?.cause]) if (typeof value?.code === 'string' && /^[A-Z][A-Z0-9_]{0,39}$/.test(value.code)) return value.code;
  return undefined;
}
async function adoptLines({ previous, next, from, to, exec }) {
  if (from === to && previous.metadata.id === next.metadata.id) return [];
  const own = (release) => release.adoptable === null
    ? [`adopt: ${release.metadata.tag}: none (release predates the list)`]
    : release.adoptable.length ? release.adoptable.map((entry) => `adopt: ${release.metadata.tag}: ${quote(entry)}`) : [`adopt: ${release.metadata.tag}: none`];
  const unavailable = (cause) => [`adopt: unavailable (${quote(cause)}); read the notes of each release in between`, ...own(next)];
  const failed = (stage, error) => { const diagnostic = safeDiagnostic(error); return diagnostic ? `${stage} (${diagnostic})` : stage; };
  if (from !== to) return unavailable(`the installed release is on ${from} and the new one on ${to}`);
  let catalog;
  try { catalog = await listReleases({ exec, canonical: to }); } catch (error) { return unavailable(failed(`the release catalog of ${to} could not be read`, error)); }
  // The match fabraik check uses: id, tag and publication time.
  const at = (release) => catalog.findIndex((row) => row.id === release.metadata.id && row.tag === release.metadata.tag && row.publishedAt === release.publishedAt);
  const start = at(previous);
  if (start < 0) return unavailable(`installed release ${previous.metadata.tag} is not in the release catalog as verified`);
  const end = at(next);
  if (end < 0) return unavailable(`release ${next.metadata.tag} is not in the release catalog as verified`);
  if (end < start) return unavailable(`release ${next.metadata.tag} was published before the installed release ${previous.metadata.tag}`);
  const skipped = catalog.slice(start + 1, end);
  if (skipped.length > MAX_SKIPPED_RELEASES) return unavailable(`${skipped.length} releases lie between ${previous.metadata.tag} and ${next.metadata.tag}, more than the ${MAX_SKIPPED_RELEASES} an update loads`);
  const lines = [];
  for (const row of skipped) {
    let release;
    try { release = await loadRelease({ tag: row.tag, exec, canonical: to }); } catch (error) { return unavailable(failed(`release ${row.tag} could not be loaded and verified`, error)); }
    if (release.metadata.id !== row.id || release.publishedAt !== row.publishedAt) return unavailable(`release ${row.tag} differs from its catalog entry`);
    for (const line of own(release)) lines.push(line);
  }
  return [...lines, ...own(next)];
}
export function validUpdateTags(tag, from) {
  return validReleaseTag(tag) && (from === undefined || validReleaseTag(from));
}

/** @param {{ target: string, source?: string, canonical?: string, tag?: string, from?: string, readAnswers?: (missing: string[]) => unknown, exec: (args: string[]) => string, log: (line: string) => void, deliveryState?: import('../../src/scripts/lib/coordinator.mjs').DeliveryState, herdrApp?: import('../../src/scripts/lib/board-claim.mjs').HerdrCommand, hc?: import('../../src/scripts/lib/board-claim.mjs').HerdrCommand, gh?: (args: string[]) => string, env?: Record<string, string | undefined>, platform?: string, home?: string }} options */
export async function runUpdate({ target, source, canonical = CANONICAL, tag, from, readAnswers, exec, log, deliveryState, herdrApp, hc, gh, env = process.env, platform = process.platform, home = homedir() }) {
  // A Home names its release in its lock, so it takes no --from, and its canonical repository is the lock's.
  if (holdsHomeLock(target)) {
    if (from !== undefined) { log('usage: --from names the release of an installed workflow, and a Home names its release in its lock'); return 2; }
    return runHomeUpdate({ root: resolve(target), tag, exec, log, env, platform, home, herdrApp, hc, gh, deliveryState });
  }
  if (!validUpdateTags(tag, from)) { log('usage: update TAG requires numbered release tags'); return 2; }
  try {
    const root = rootOf(target); const held = capture(root, MANIFEST_PATH);
    if (!held) throw new Error('missing installed manifest; restore it and supply --from TAG for the release originally installed');
    const local = parseManifest(held.data.toString('utf8'), MANIFEST_PATH);
    requireReleaseRepository(local.canonical);
    requireReleaseRepository(canonical);
    if (local.canonical !== CANONICAL && canonical === CANONICAL) throw new Error('cannot migrate a public installation to the legacy canonical repository; run update from the public distribution');
    const receipt = local.release === undefined ? undefined : validateReceipt(local.release);
    if (receipt && from !== undefined && receipt.tag !== from) throw new Error('--from disagrees with recorded release; use the recorded tag');
    const baseline = receipt?.tag ?? from;
    if (!baseline) throw new Error('no installed release baseline; supply --from TAG for the release originally installed');
    const previous = await loadRelease({ tag: baseline, exec, canonical: local.canonical });
    if (receipt && !isDeepStrictEqual(receipt, previous.metadata)) throw new Error('release record differs from canonical release metadata; restore the release record');
    const next = await loadRelease({ tag, exec, canonical });
    for (const decision of next.decisions) log(`decision: ${quote(decision)}`);
    const settingsText = readSettingsFile(root);
    const settings = parseSettings(settingsText, SETTINGS_PATH);
    const raw = settingsText === undefined ? {} : JSON.parse(settingsText);
    const missing = next.requiredSettings.filter((key) => !Object.hasOwn(raw, key));
    if (missing.length) {
      log(`setup: missing required settings ${missing.map(quote).join(', ')}${readAnswers ? '' : '; answer with --answers FILE (a JSON object containing these keys), or rerun at a terminal'}`);
      let answers;
      try {
        answers = readAnswers ? await readAnswers(missing) : undefined;
        if (answers !== undefined) {
          if (!isRecord(answers) || Object.keys(answers).some((key) => !missing.includes(key))) throw new Error('answers must contain only the missing required setting keys');
          parseSettings(JSON.stringify({ version: 1, seats: {}, ...answers }), 'update answers');
        }
      } catch (error) { log(`update: invalid answers (${quote(/** @type {Error} */ (error).message)}); nothing was written; correct the supplied answers and retry`); return 2; }
      if (settingsText === undefined && answers !== undefined) log(`setup: create ${SETTINGS_PATH} with JSON members "version": 1 and "seats": {}, plus the chosen answers`);
      if (answers !== undefined) for (const [key, value] of Object.entries(answers)) log(`setup: add ${JSON.stringify(key)}: ${JSON.stringify(value)} to ${SETTINGS_PATH}`);
      const unanswered = missing.filter((key) => !Object.hasOwn(answers ?? {}, key));
      if (unanswered.length) log(`setup: still need explicit values for ${unanswered.map(quote).join(', ')} via --answers FILE`);
      log('update: refused; nothing was written. Add the chosen JSON members yourself, leave these additions uncommitted, rerun the update, then commit the settings and update together.');
      return 1;
    }
    const plan = planUpdate({ target: root, previous, next, expectedManifest: held });
    // Read before any write, so a failed Git read refuses with nothing written rather than after files changed.
    const herdrLine = settings.herdr ? herdrSetupLine({ source, target: root, env: gitEnvironment() }) : null;
    const owed = () => { if (herdrLine) log(herdrLine); };
    if (!plan.removals.length && !plan.writes.length && !plan.indexEdit) { recheck(plan); log('update: verified no-op; already at the requested release; no action needed'); owed(); return 3; }
    const replacesLane = plan.writes.some(({ path, prior }) => path === DELIVERY_LANE_CONTRACT && prior)
      || plan.removals.some(({ path }) => path === DELIVERY_LANE_CONTRACT);
    let code;
    if (replacesLane) {
      const { withDeliveryReceiptForUpdate } = await import('../../src/scripts/lib/coordinator.mjs');
      code = await withDeliveryReceiptForUpdate({
        git: (args) => git(root, args).toString('utf8'), gh: exec, log, state: deliveryState,
      }, async () => apply(plan, log));
    } else {
      code = await apply(plan, log);
    }
    if (code === 0) {
      if (plan.writes.some(({ path }) => path === DOCS_SITE_WORKFLOW)) log(`docs site: ${DOCS_SITE_WORKFLOW} builds the site on each push to main and keeps it as the build output docs-site; it publishes nowhere, so publish that output with a workflow of your own, as the distribution's docs/INSTALL-DOCS-SITE.md says`);
      for (const line of await adoptLines({ previous, next, from: local.canonical, to: canonical, exec })) log(line);
      owed();
    }
    return code;
  } catch (caught) { const error = /** @type {Error & { diff?: string }} */ (caught); if (error.diff) log(error.diff); log(`update: refused (${quote(error.message)}); nothing was written to the installed workflow; restore the baseline or GitHub read access and retry`); return 1; }
}
