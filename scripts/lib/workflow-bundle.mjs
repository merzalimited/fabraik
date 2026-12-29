// A bundle combines one verified workflow with selected objects from the Home's reviewed main.
// Neither checkout supplies code to the materializer.
import { execFileSync, spawnSync as spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  chmodSync, closeSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { devNull, homedir, userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { aclGrantsOthers, changeableAncestor, leadStateFolder, lockLeadFile, openLeadFile } from '../../src/scripts/lib/cap-lock.mjs';
import { longRealpath, MANIFEST_PATH, parseManifest, readManifest, regionText, renderedSeats, replaceRegion } from '../../src/scripts/lib/factory-sync.mjs';
import { ghExec } from '../../src/scripts/lib/gh-exec.mjs';
import { projectsFromListBytes } from '../../src/scripts/lib/home-project.mjs';
import { policyText } from '../../src/scripts/lib/lane/command.mjs';
import { parsePolicy } from '../../src/scripts/lib/lane/policy.mjs';
import { insideWindowsProfile, isCanonicalLeadFolder } from '../../src/scripts/lib/pre-approved-run.mjs';
import { SETTINGS_PATH } from '../../src/scripts/lib/runtimes.mjs';
import { checkOwnership, loadRelease, MAX_BYTES } from './fabraik-release.mjs';
import { sourcePath } from './factory-commit.mjs';
import { PROJECT_LIST_PATH } from './home-init.mjs';
import { localReadEnv, LOCK_PATH, lockProblem, parseLock, requireNoFetch } from './home-release.mjs';
import { LANE_POLICY_PATH } from './init.mjs';
import { groupedBySize } from './release-asset.mjs';

const REMOTE = 'https://github.com/merzalimited/fabraik.git';
const REVIEWED = 'refs/remotes/origin/main';
const MANUAL = 'AGENTS.md';
const DOC_LINT = 'scripts/lib/doc-lint.mjs';
const HOME_FILES = [
  SETTINGS_PATH, PROJECT_LIST_PATH, LANE_POLICY_PATH, '.agents/REPOSITORY.md', MANUAL, 'scripts/lib/board-config.mjs',
  'GLOSSARY.md', 'docs/README.md', 'docs/CODING-STANDARDS.md', 'docs/TESTING-STRATEGY.md', 'docs/DESIGN-SYSTEM.md',
  'docs/ISSUE-TRACKER.md', 'docs/HOME-COORDINATOR.md',
];
const METADATA = 'bundle.json';
const LEDGER = 'verified.json';
const LOCK = 'bundle.lock';
const COMMIT = /^[0-9a-f]{40}$/;
const BUNDLE_KEY = /^[0-9a-f]{12}-[0-9a-f]{64}$/;
const bundleKey = (commit, configHash) => `${commit.slice(0, 12)}-${configHash}`;
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const blobId = (bytes, length) => createHash(length === 40 ? 'sha1' : 'sha256').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
const sealedMode = (mode) => mode === '100755' ? 0o555 : 0o444;

function gitRunner(env, root, spawnSync) {
  const kept = Object.entries(env).filter(([name, value]) =>
    value !== undefined && ['PATH', 'SYSTEMROOT', 'TEMP', 'TMP'].includes(name.toUpperCase()));
  // A fresh HOME also keeps Git's HTTP transport from reading the user's .netrc.
  const isolated = localReadEnv({
    ...Object.fromEntries(kept), HOME: root, USERPROFILE: root,
    GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0', GIT_ALLOW_PROTOCOL: 'https',
  });
  requireNoFetch(isolated);
  return (cwd, objects = '') => (args, input = '', maxBuffer = MAX_BYTES) => {
    const run = spawnSync('git', ['-c', `core.hooksPath=${devNull}`, '-c', 'core.fsmonitor=false', ...args], {
      cwd, env: objects ? { ...isolated, GIT_OBJECT_DIRECTORY: objects } : isolated, input, maxBuffer,
    });
    if (args[0] === 'merge-base' && !run.error && run.status === 1) return null;
    if (run.error || run.status !== 0) {
      const cause = run.error?.message ?? (run.stderr?.toString().trim().split('\n')[0] || run.signal || `exit ${run.status}`);
      throw new Error(`git ${args.join(' ')} failed (${cause})`);
    }
    return run.stdout;
  };
}

function commitAt(git, ref) {
  const commit = git(['rev-parse', '--verify', ref]).toString().trim();
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(commit) || git(['cat-file', '-t', commit]).toString().trim() !== 'commit') {
    throw new Error(`${ref} must name a commit directly`);
  }
  return commit;
}

function treeAt(git, commit, paths) {
  const listing = policyText(git(['ls-tree', '-r', '-t', '-l', '-z', '--full-tree', commit, '--', ...paths]), 'git ls-tree');
  const rows = listing.split('\0');
  if (rows.pop() !== '') throw new Error('truncated git ls-tree listing');
  const tree = new Map();
  for (const row of rows) {
    const tab = row.indexOf('\t');
    const [mode, kind, object, size] = row.slice(0, tab).split(/ +/);
    const path = row.slice(tab + 1);
    if (tab < 0 || tree.has(path) || !/^[0-9a-f]+$/.test(object) || object.length !== commit.length) {
      throw new Error('invalid git ls-tree record');
    }
    tree.set(path, { mode, kind, object, size: Number(size) });
  }
  return tree;
}

// workflow-pin's readBlobs inherits the caller's Git settings. Keep these reads on the isolated runner and
// match each batch record to its tree entry, including the size and the hash of the literal blob.
/** @param {string[]} paths */
function readFiles(git, tree, paths) {
  const sizes = new Map();
  const wanted = paths.map((path) => {
    const entry = tree.get(path);
    if (!entry) throw new Error(`${path} is missing from the commit`);
    const { mode, kind, object, size } = entry;
    if (kind !== 'blob' || !['100644', '100755'].includes(mode)) throw new Error(`${path} must be a regular file, found mode ${mode}`);
    if (!Number.isSafeInteger(size) || size < 0 || size > MAX_BYTES) throw new Error(`${path} has an invalid or excessive blob size`);
    sizes.set(object, size);
    return { path, object, mode, size };
  });
  const files = new Map();
  for (const group of groupedBySize(wanted, sizes)) {
    const request = group.map(({ object }) => `${object}\n`).join('');
    // Allow for the object id, type, decimal size and both newlines in each batch record.
    const output = git(['cat-file', '--batch'], request, MAX_BYTES + group.length * 100);
    let offset = 0;
    for (const { path, object, mode, size } of group) {
      const header = Buffer.from(`${object} blob ${size}\n`);
      const start = offset + header.length;
      const end = start + size;
      const data = output.subarray(start, end);
      if (!header.equals(output.subarray(offset, start)) || output[end] !== 10 || blobId(data, object.length) !== object) {
        throw new Error(`${path} blob identity or size differs from the committed tree`);
      }
      files.set(path, { data, mode, oid: object });
      offset = end + 1;
    }
    if (offset !== output.length) throw new Error('unexpected data after git cat-file batch');
  }
  return files;
}

function reviewedHome(home, git, pinned = false) {
  if (git(['rev-parse', '--show-prefix']).toString() !== '\n' || git(['rev-parse', '--is-inside-work-tree']).toString() !== 'true\n') {
    throw new Error('the Home must be the root of a checkout');
  }
  const commit = commitAt(git, REVIEWED);
  if (!pinned) {
    if (git(['branch', '--show-current']).toString() !== 'main\n') throw new Error('the Home must be on main');
    if (commit !== commitAt(git, 'HEAD')) throw new Error('Home main must match fetched origin/main');
    if (git(['--no-optional-locks', 'status', '--porcelain', '-z', '--untracked-files=all', '--ignore-submodules=none']).length) {
      throw new Error('the Home must be clean, with no uncommitted changes');
    }
  }
  const tree = treeAt(git, commit, [LOCK_PATH, ...HOME_FILES, DOC_LINT]);
  const paths = tree.has(DOC_LINT) ? [...HOME_FILES, DOC_LINT] : [...HOME_FILES];
  const files = readFiles(git, tree, [LOCK_PATH, ...paths]);
  const lock = parseLock(files.get(LOCK_PATH).data);
  const policy = files.get(LANE_POLICY_PATH);
  if (policy.mode !== '100644') throw new Error(`${LANE_POLICY_PATH} must not be executable`);
  parsePolicy(policyText(policy.data, LANE_POLICY_PATH));
  projectsFromListBytes(policyText(files.get(PROJECT_LIST_PATH).data, PROJECT_LIST_PATH), (cause) => new Error(`${PROJECT_LIST_PATH}: ${cause}`), home);
  // The installed shared region changes independently of the Home's own manual.
  const manual = files.get(MANUAL);
  manual.data = Buffer.from(replaceRegion(policyText(manual.data, MANUAL), '', MANUAL));
  manual.oid = blobId(manual.data, manual.oid.length);
  const inputs = paths.sort().map((path) => {
    const { mode, oid } = files.get(path);
    return { path, mode, oid };
  });
  return { commit, lock, files, inputs, configHash: hash(JSON.stringify(inputs)) };
}

function fetchTip(git) {
  try {
    git(['-c', 'http.followRedirects=false', '-c', 'fetch.fsckObjects=true', 'fetch', '--no-auto-maintenance',
      '--no-tags', '--no-recurse-submodules', REMOTE, `+refs/heads/main:${REVIEWED}`]);
  } catch (cause) {
    throw new Error(`${/** @type {Error} */ (cause).message}. Retry when connected.`, { cause });
  }
  git(['fsck', '--full', '--strict']);
  return commitAt(git, REVIEWED);
}

function gitWorkflow(git, commit, canonical) {
  const tree = treeAt(git, commit, [MANIFEST_PATH, 'src']);
  const bytes = readFiles(git, tree, [MANIFEST_PATH]).get(MANIFEST_PATH).data;
  const manifest = parseManifest(policyText(bytes, MANIFEST_PATH), MANIFEST_PATH);
  if (manifest.canonical !== canonical || manifest.seatDefaults.size) throw new Error('expected the canonical manifest with empty seat defaults');
  checkOwnership(manifest);
  const sources = readFiles(git, tree, [...new Set(manifest.entries.map(({ path }) => sourcePath(path)))]);
  const files = new Map();
  for (const entry of manifest.entries) {
    const path = sourcePath(entry.path);
    const source = sources.get(path);
    if ((source.mode === '100755') !== (entry.executable === true)) throw new Error(`${path} mode differs from the manifest`);
    const data = 'region' in entry ? Buffer.from(regionText(policyText(source.data, path), path)) : source.data;
    if (hash(data) !== entry.sha256) throw new Error(`${path} fingerprint differs from the manifest`);
    files.set(entry.path, data);
  }
  return { commit, manifest, files };
}

async function verifiedWorkflow(lock, root, runner, exec) {
  if (lock.mode === 'git') {
    const bare = mkdtempSync(join(root, '.fetch-'));
    try {
      const git = runner(bare);
      git(['init', '--bare', '--template=']);
      return gitWorkflow(git, fetchTip(git), lock.canonical);
    } finally {
      rmSync(bare, { recursive: true, force: true });
    }
  }
  const release = await loadRelease({ tag: lock.tag, canonical: lock.canonical, exec });
  const problem = lockProblem(lock, release);
  if (problem) throw new Error(problem);
  return release;
}

function composeBundle({ inputs, files, configHash }, { commit, manifest, files: shared }) {
  const payload = new Map();
  for (const { path, mode } of inputs) payload.set(path, { mode: sealedMode(mode), data: files.get(path).data });
  const entries = manifest.entries.filter(({ path }) => path.toLowerCase() !== '.codex/hooks.json');
  for (const { path, executable } of entries) {
    if (path === MANUAL) continue;
    if (payload.has(path) || path === METADATA) throw new Error(`${path} would replace a bundle input`);
    payload.set(path, { mode: executable ? 0o555 : 0o444, data: shared.get(path) });
  }
  if (!shared.has(MANUAL)) throw new Error('the workflow lacks the AGENTS.md shared region');
  const manual = payload.get(MANUAL);
  manual.data = Buffer.from(replaceRegion(manual.data.toString(), shared.get(MANUAL).toString(), MANUAL));
  const rendered = renderedSeats({
    manifest: { ...manifest, entries }, settingsText: policyText(files.get(SETTINGS_PATH).data, SETTINGS_PATH),
    read: (path) => payload.get(path),
  });
  for (const [path, file] of rendered.files) payload.set(path, file);
  payload.set(MANIFEST_PATH, { mode: 0o444, data: Buffer.from(rendered.manifestText) });
  const inventory = [...payload.keys()].sort().map((path) => {
    const { mode, data } = payload.get(path);
    return { path, mode, sha256: hash(data) };
  });
  const metadata = { commit, configHash, inputs, files: inventory };
  payload.set(METADATA, { mode: 0o444, data: Buffer.from(`${JSON.stringify(metadata, null, 2)}\n`) });
  return payload;
}

function writeBundle(folder, payload) {
  const folders = new Set([folder]);
  for (const [path, { data, mode }] of payload) {
    const file = join(folder, path);
    mkdirSync(dirname(file), { recursive: true });
    for (let parent = dirname(file); !folders.has(parent); parent = dirname(parent)) folders.add(parent);
    writeFileSync(file, data, { flag: 'wx' });
    chmodSync(file, mode);
  }
  if (process.platform !== 'win32') {
    for (const directory of [...folders].sort().reverse()) chmodSync(directory, 0o555);
  }
}

function sealedFile(file, mode) {
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.nlink !== 1) throw new Error(`expected a regular bundle file with one link at ${file}`);
  if (process.platform === 'win32' ? stat.mode & 0o222 : (stat.mode & 0o7777) !== mode) {
    throw new Error(`bundle file mode differs at ${file}`);
  }
  return readFileSync(file);
}

function sealedDirectory(directory) {
  const stat = lstatSync(directory);
  if (!stat.isDirectory() || (process.platform !== 'win32' && (stat.mode & 0o7777) !== 0o555)) {
    throw new Error(`expected a sealed bundle directory at ${directory}`);
  }
}

// The metadata digest comes from the independent composition or a private publication record.
// Walk actual names without following links, including empty folders absent from the inventory.
function verifyBundle(folder, { key, sha256 }) {
  sealedDirectory(folder);
  const bytes = sealedFile(join(folder, METADATA), 0o444);
  if (hash(bytes) !== sha256) throw new Error(`bundle metadata differs at ${folder}`);
  const { commit, configHash, files } = JSON.parse(policyText(bytes, METADATA));
  if (bundleKey(commit, configHash) !== key) throw new Error(`bundle identity differs at ${folder}`);
  const pending = new Map();
  const directories = new Set();
  const paths = [METADATA];
  const folders = [''];
  for (const file of files) {
    pending.set(file.path, file);
    const parts = file.path.split('/');
    for (let i = 1; i < parts.length; i++) directories.add(parts.slice(0, i).join('/'));
  }
  function walk(directory, prefix) {
    for (const name of readdirSync(directory, { encoding: 'buffer' })) {
      const path = prefix + policyText(name, 'bundle filename');
      if (path === METADATA) continue;
      const full = join(folder, path);
      if (directories.delete(path)) {
        sealedDirectory(full);
        folders.push(path);
        walk(full, path + '/');
      } else {
        const file = pending.get(path);
        if (!file) throw new Error(`unexpected bundle entry ${path}`);
        if (hash(sealedFile(full, file.mode)) !== file.sha256) throw new Error(`bundle hash differs for ${path}`);
        paths.push(path);
        pending.delete(path);
      }
    }
  }
  walk(folder, '');
  if (pending.size) throw new Error(`missing bundle file ${pending.keys().next().value}`);
  return { commit, paths, folders };
}

function readLedger(root) {
  const path = join(root, LEDGER);
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return { current: null, publications: [] };
  if (!stat.isFile()) throw new Error('expected a regular workflow bundle ledger');
  const fd = openLeadFile(path);
  try {
    const ledger = JSON.parse(policyText(readFileSync(fd), LEDGER));
    const keys = new Set();
    if (!Array.isArray(ledger?.publications) || Object.keys(ledger).length !== 2) throw new Error('invalid workflow bundle ledger');
    for (const entry of ledger.publications) {
      if (typeof entry?.key !== 'string' || !BUNDLE_KEY.test(entry.key) || keys.has(entry.key) ||
          typeof entry.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(entry.sha256) || Object.keys(entry).length !== 2) {
        throw new Error('invalid workflow bundle publication');
      }
      keys.add(entry.key);
    }
    if (!keys.has(ledger.current)) throw new Error('missing current workflow bundle publication');
    return ledger;
  } finally {
    closeSync(fd);
  }
}

class SmokeFailure extends Error {}

function smokeProblem(folder, spawnSync) {
  const result = spawnSync(process.execPath, ['scripts/coordinator.mjs'], {
    cwd: folder, env: {}, timeout: 10000, killSignal: 'SIGKILL', maxBuffer: 65536,
  });
  if (result.error || result.status !== 2 || result.stdout.length ||
      !/^usage: node scripts\/coordinator\.mjs open --login [^\r\n]+\r?\n$/.test(result.stderr.toString())) {
    return new SmokeFailure(`coordinator.mjs smoke failed (${result.error?.message ?? result.signal ?? `unexpected usage response, exit ${result.status}`})`);
  }
  return null;
}

function writeRecord(path, text, lock) {
  const temporary = join(dirname(path), `.record-${randomUUID()}`);
  writeFileSync(temporary, text, { flag: 'wx', mode: 0o600 });
  lock.check();
  renameSync(temporary, path);
}

function writeLedger(root, ledger, lock) {
  writeRecord(join(root, LEDGER), `${JSON.stringify(ledger, null, 2)}\n`, lock);
}

async function publishBundle(root, config, workflow, spawnSync, selection) {
  const { commit } = workflow;
  const { configHash } = config;
  const payload = composeBundle(config, workflow);
  const key = bundleKey(commit, configHash);
  const folder = join(root, key);
  const publication = { key, sha256: hash(payload.get(METADATA).data) };
  const recorded = readLedger(root).publications.find((entry) => entry.key === key);
  if (recorded && recorded.sha256 !== publication.sha256) throw new Error(`workflow bundle publication differs at ${folder}`);
  const built = !lstatSync(folder, { throwIfNoEntry: false });
  const candidate = built ? mkdtempSync(join(root, '.stage-')) : folder;
  let staged = false;
  try {
    if (built || !recorded) {
      // An interrupted rename or collection can leave an unrecorded key. Prove it afresh in place.
      if (built) writeBundle(candidate, payload);
      verifyBundle(candidate, publication);
      staged = built;
      const problem = smokeProblem(candidate, spawnSync);
      if (problem) {
        if (!built) verifyBundle(candidate, publication);
        throw problem;
      }
    }
    return await withStoreLock(root, (lock) => {
      selection?.checkSelection();
      lock.check();
      const { current, publications } = readLedger(root);
      const latest = publications.find((entry) => entry.key === key);
      verifyBundle(candidate, publication);
      if (recorded?.sha256 !== latest?.sha256 || (built && lstatSync(folder, { throwIfNoEntry: false }))) {
        throw new Error(`workflow bundle publication collision at ${folder}. Retry selection.`);
      }
      lock.check();
      if (built) {
        renameSync(candidate, folder);
        staged = false;
      }
      if (!latest) publications.push(publication);
      if (key !== current) writeLedger(root, { current: key, publications }, lock);
      if (selection?.pinPath) writeRecord(selection.pinPath, `${commit}\n`, lock);
      return { folder, built, commit, configHash };
    });
  } finally {
    if (staged) removeStagedBundle(candidate, verifyBundle(candidate, publication));
  }
}

function previousBundle(root) {
  try {
    const { current, publications } = readLedger(root);
    if (!current) return;
    verifyBundle(join(root, current), publications.find((entry) => entry.key === current));
    return current;
  } catch {
    // A damaged ledger or bundle cannot support a fallback claim.
    return;
  }
}

function privateFolder(path) {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  // Match checkLockFolder before preparation, including directories that never hold a lock.
  if (process.platform === 'win32') {
    const profile = longRealpath(homedir());
    if (!insideWindowsProfile(profile, longRealpath(path))) throw new Error(`${path} must be inside the user profile ${profile} on Windows`);
    return path;
  }
  if (!isCanonicalLeadFolder(path) || changeableAncestor(path)) {
    throw new Error(`expected a private workflow directory at ${path}`);
  }
  if (process.platform === 'darwin' && aclGrantsOthers(execFileSync('/bin/ls', ['-lde', path], { encoding: 'utf8' }), userInfo().username, true)) {
    throw new Error(`${path} has an access control list that lets another account change it`);
  }
  return path;
}

function bundleStore(home, env) {
  const physical = longRealpath(home);
  const root = join(leadStateFolder(env), 'bundles', hash(physical));
  privateFolder(root);
  return { physical, root };
}

async function withStoreLock(root, work) {
  const lock = await lockLeadFile(join(root, LOCK));
  if (!lock) throw new Error(`could not lock the workflow bundle store ${root}`);
  try {
    return await work(lock);
  } finally {
    lock.release();
  }
}

export async function materializeWorkflowBundle({ home, env = process.env, exec = ghExec, spawnSync = spawn }) {
  const { physical, root } = bundleStore(home, env);
  try {
    const runner = gitRunner(env, root, spawnSync);
    const config = reviewedHome(physical, runner(physical));
    const workflow = await verifiedWorkflow(config.lock, root, runner, exec);
    return await publishBundle(root, config, workflow, spawnSync);
  } catch (cause) {
    const previous = await withStoreLock(root, () => previousBundle(root));
    if (!previous) throw cause;
    throw new Error(`${/** @type {Error} */ (cause).message}. Previous verified bundle ${previous} remains available.`, { cause });
  }
}

function readSelection(directory, name) {
  const path = join(directory, name);
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return '';
  if (!stat.isFile() || stat.size > 41) throw new Error(`invalid workflow ${name} record`);
  const fd = openLeadFile(path);
  try {
    const bytes = readFileSync(fd);
    const value = bytes.toString().replace(/\n$/, '');
    if (!COMMIT.test(value) && !(name === 'pin' && value === '')) {
      throw new Error(`invalid workflow ${name} record, expected a full commit`);
    }
    return value;
  } finally {
    closeSync(fd);
  }
}

function hasCommit(git, commit) {
  const type = git(['cat-file', '--batch-check=%(objecttype)'], `${commit}\n`).toString().trim();
  if (type === `${commit} missing`) return false;
  if (type !== 'commit') throw new Error(`${commit} is not a commit object`);
  return true;
}

function properAncestor(git, commit, tip) {
  return commit !== tip && git(['merge-base', '--is-ancestor', commit, tip]) !== null;
}

function previousAncestor(root, git, tip) {
  for (const publication of readLedger(root).publications.reverse()) {
    const folder = join(root, publication.key);
    if (!lstatSync(folder, { throwIfNoEntry: false })) continue;
    const { commit } = verifyBundle(folder, publication);
    if (typeof commit !== 'string' || !COMMIT.test(commit)) throw new Error(`invalid bundle commit at ${folder}`);
    if (hasCommit(git, commit) && properAncestor(git, commit, tip)) return commit;
  }
  throw new Error('no previously verified proper ancestor of the checked workflow tip');
}

// Only the checked tip gives retained objects authority. Never reuse refs, config or hooks from an earlier fetch.
async function selectedGitWorkflow({ root, runner, proof, config, target, selection, publishTip }) {
  const objects = privateFolder(join(proof, 'objects'));
  const bare = mkdtempSync(join(proof, '.fetch-'));
  try {
    const git = runner(bare, objects);
    git(['init', '--bare', '--template=']);
    const { tip } = selection;
    const available = tip && hasCommit(git, tip);
    if (available) git(['update-ref', REVIEWED, tip]);
    const explicit = target && target !== 'previous';
    const present = explicit && hasCommit(git, target);
    if (!target || !available || (explicit && !present)) await publishTip(fetchTip(git));
    let commit = selection.tip;
    if (target === 'previous') {
      commit = previousAncestor(root, git, selection.tip);
    } else if (target) {
      if (!(present || hasCommit(git, target)) || !properAncestor(git, target, selection.tip)) {
        throw new Error('pin must be a proper ancestor of the checked workflow tip');
      }
      commit = target;
    }
    return gitWorkflow(git, commit, config.lock.canonical);
  } finally {
    rmSync(bare, { recursive: true, force: true });
  }
}

/** @param {{home: string, env?: NodeJS.ProcessEnv, exec?: typeof ghExec, spawnSync?: typeof spawn, action?: 'run' | 'resume' | {pin: string}}} options */
export async function resolveWorkflowBundle({ home, env = process.env, exec = ghExec, spawnSync = spawn, action = 'run' }) {
  const requested = typeof action === 'object' ? action.pin : undefined;
  if (requested !== undefined && requested !== 'previous' && !COMMIT.test(requested)) {
    throw new Error('pin requires a full commit of 40 lowercase hex digits or previous');
  }
  const { physical, root } = bundleStore(home, env);
  const id = hash(physical);
  const settings = privateFolder(join(env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'fabraik', id));
  const pinPath = join(settings, 'pin');
  const readPin = () => readSelection(settings, 'pin');
  if (action === 'resume') {
    return withStoreLock(root, (lock) => {
      if (!readPin()) throw new Error(`No active workflow pin for Home ${physical}. Run resume from the pinned Home root.`);
      writeRecord(pinPath, '', lock);
      return { commit: null };
    });
  }

  const runner = gitRunner(env, root, spawnSync);
  const homeGit = runner(physical);
  const pin = await withStoreLock(root, readPin);
  const target = requested ?? pin;
  const config = reviewedHome(physical, homeGit, Boolean(target));
  const gitMode = config.lock.mode === 'git';
  if (target && !gitMode) throw new Error('workflow pins require Git mode, the Home has a release lock');
  const proof = join(leadStateFolder(env), 'workflow-git', id);
  if (gitMode) privateFolder(proof);
  const readTip = () => gitMode ? readSelection(proof, 'tip') : '';
  const selection = { tip: await withStoreLock(root, readTip) };
  const checkSelection = () => {
    if (pin !== readPin() || selection.tip !== readTip() || config.commit !== commitAt(homeGit, REVIEWED)) {
      throw new Error('workflow selection changed during preparation. Retry selection.');
    }
  };
  const publishTip = (commit) => withStoreLock(root, (lock) => {
    checkSelection();
    writeRecord(join(proof, 'tip'), `${commit}\n`, lock);
    selection.tip = commit;
  });
  const workflow = gitMode
    ? await selectedGitWorkflow({ root, runner, proof, config, target, selection, publishTip })
    : await verifiedWorkflow(config.lock, root, runner, exec);
  try {
    return await publishBundle(root, config, workflow, spawnSync, { checkSelection, pinPath: requested ? pinPath : undefined });
  } catch (cause) {
    if (gitMode && !target && cause instanceof SmokeFailure && await withStoreLock(root, () => previousBundle(root))) {
      throw new Error(`${cause.message}. Run fabraik-run.mjs pin previous to roll back.`, { cause });
    }
    throw cause;
  }
}

export async function resolveWorkflowCommand(home, command) {
  if (!/^scripts\/[^/\\]+\.mjs$/.test(command)) throw new Error('expected a top-level scripts/<command>.mjs path');
  const { folder } = await resolveWorkflowBundle({ home });
  // The bundle also contains Home inputs. Only the verified workflow manifest authorizes a command.
  if (!readManifest(folder).entries.some(({ path }) => path === command)) {
    throw new Error('command is not listed in the verified workflow manifest');
  }
  return join(folder, command);
}

function referenceKeys(inventory) {
  const categories = ['live', 'parked', 'resumable', 'unresolved', 'rollback'];
  if (!inventory || typeof inventory !== 'object' || Array.isArray(inventory) || Object.keys(inventory).length !== categories.length) {
    throw new Error('expected a complete workflow bundle reference inventory');
  }
  const keys = new Set();
  for (const category of categories) {
    if (!Object.hasOwn(inventory, category) || !Array.isArray(inventory[category])) {
      throw new Error(`missing or invalid ${category} bundle references`);
    }
    for (const key of inventory[category]) {
      if (typeof key !== 'string' || !BUNDLE_KEY.test(key)) throw new Error(`expected an exact ${category} bundle key`);
      keys.add(key);
    }
  }
  return keys;
}

// Only touch names the sealed walk verified. A partial removal stays outside the published namespace.
function removeStagedBundle(stage, { folders, paths }) {
  if (process.platform !== 'win32') {
    for (const folder of folders) chmodSync(join(stage, folder), 0o755);
  }
  for (const path of paths) {
    const file = join(stage, path);
    if (process.platform === 'win32') chmodSync(file, 0o644);
    unlinkSync(file);
  }
  for (const folder of folders.reverse()) rmdirSync(join(stage, folder));
}

export async function collectWorkflowBundles({ home, env = process.env, readReferences }) {
  const { root } = bundleStore(home, env);
  return withStoreLock(root, async (lock) => {
    if (typeof readReferences !== 'function') throw new Error('missing workflow bundle reference reader');
    const referenced = referenceKeys(await readReferences());
    lock.check();
    const ledger = readLedger(root);
    const known = new Set([LOCK, LEDGER, ...ledger.publications.map(({ key }) => key)]);
    const problems = readdirSync(root).filter((name) => !known.has(name)).map((name) => `unrecorded workflow bundle store entry: ${name}`);
    const removed = [];
    let verified = 0;
    for (let i = ledger.publications.length - 1; i >= 0; i--) {
      const record = ledger.publications[i];
      const folder = join(root, record.key);
      let inventory;
      try {
        inventory = verifyBundle(folder, record);
      } catch (cause) {
        problems.push(`${record.key}: ${/** @type {Error} */ (cause).message}`);
        continue;
      }
      verified++;
      if (verified <= 5 || record.key === ledger.current || referenced.has(record.key)) continue;
      const stage = join(root, `.collect-${randomUUID()}`);
      // A stop before the move leaves a recoverable unrecorded folder, never a record for a missing key.
      ledger.publications.splice(i, 1);
      writeLedger(root, ledger, lock);
      lock.check();
      renameSync(folder, stage);
      removeStagedBundle(stage, inventory);
      removed.push(record.key);
    }
    return { removed, retained: ledger.publications.map(({ key }) => key), problems };
  });
}
