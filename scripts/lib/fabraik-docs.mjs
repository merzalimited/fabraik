import { spawn, spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, posix, relative, resolve, sep } from 'node:path';
import { TextDecoder } from 'node:util';
import { readRegular } from './fabraik-check.mjs';
import { gitEnvironment, honoursFileModes, indexModes, longRealpath } from './factory-sync.mjs';
import { loadRelease, quote, validReleaseTag } from './fabraik-release.mjs';
import { LOCK_PATH, cacheParentProblem, cacheRoot, committedLockState, lockProblem, parseLock, verifyCache } from './home-release.mjs';
import { holdsHomeLock } from './home-update.mjs';
import { isWorkTreeRoot, sameDirectory } from './init.mjs';
import { checkContained, isRecord, kindOf } from './runtimes.mjs';

const PACKAGE = 'package.json';
const PACKAGE_PATHS = [
  '.gitignore',
  'build-facts.mjs',
  'build.mjs',
  'docusaurus.config.mjs',
  'open.mjs',
  'package-lock.json',
  'page-checks.mjs',
  'preview.mjs',
  'releases.mjs',
  'rule-source.mjs',
  'search.mjs',
  'serve.mjs',
  'sidebar-places.mjs',
  'sidebars.mjs',
  'site-profile.mjs',
  'src/components/ReleaseNotice.js',
  'src/css/custom.css',
  'src/theme/DocItem/Content/index.js',
  'src/theme/Footer/index.js',
  'src/theme/MDXComponents.js',
  'src/theme/Mermaid/index.js',
  'src/theme/SearchBar/index.js',
];
const NOTICE_PATHS = [
  'LICENSE',
  'COPYRIGHT',
  'prism-react-renderer-2.4.1.LICENSE',
  '.gitattributes',
];
const GENERATED_DIRECTORIES = new Set(['build', '.docusaurus', 'node_modules']);

function requireProductCapability(data) {
  let metadata;
  try {
    metadata = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data));
  } catch {
    throw new Error('docs-site/package.json is invalid UTF-8 JSON');
  }
  const version = isRecord(metadata) ? metadata.fabraikProductDocs : undefined;
  if (version !== 1 && version !== 2 && version !== 3) {
    throw new Error('docs-site/package.json must declare numeric fabraikProductDocs of 1, 2 or 3; use a compatible release and extractor');
  }
  return version;
}

/** @param {Awaited<ReturnType<typeof loadRelease>>} release */
function projectPackage(release) {
  const entries = new Map(release.manifest.entries.map((entry) => [entry.path, entry]));
  /** @param {string} source */
  function requireFile(source) {
    const entry = entries.get(source);
    const data = release.files.get(source);
    if (!entry || !data) throw new Error('missing standalone builder file ' + source);
    return { data, mode: entry.executable ? 0o755 : 0o644 };
  }

  const manifestFile = requireFile('docs-site/' + PACKAGE);
  const version = requireProductCapability(manifestFile.data);
  const files = new Map(PACKAGE_PATHS.map((path) => [path, requireFile('docs-site/' + path)]));
  if (version >= 2) {
    for (const path of NOTICE_PATHS) files.set(path, requireFile('.agents/licenses/fabraik/' + path));
  }
  // Write the package manifest last so partial installs lack a build entry point.
  files.set(PACKAGE, manifestFile);
  return files;
}

/** @param {Iterable<string>} paths */
function packageDirectories(paths) {
  const directories = new Set();
  for (const path of paths) {
    for (let dir = posix.dirname(path); dir !== '.'; dir = posix.dirname(dir)) directories.add(dir);
  }
  return [...directories].sort();
}

// Writes the package's folders and files, with flag wx, into the folder `name` the caller has just made under `root`.
/** @param {string} root @param {string} name @param {ReturnType<typeof projectPackage>} files @param {string[]} directories @param {boolean} checkModes */
function placePackage(root, name, files, directories, checkModes) {
  const destination = join(root, name);
  for (const dir of directories) {
    checkContained(root, name + '/' + dir);
    mkdirSync(join(destination, dir));
  }
  for (const [path, { data, mode }] of files) {
    checkContained(root, name + '/' + path);
    const full = join(destination, path);
    writeFileSync(full, data, { flag: 'wx', mode });
    const stat = lstatSync(full);
    if (!stat.isFile()) throw new Error(quote(path) + ' was replaced by ' + kindOf(stat));
    if (checkModes && (stat.mode & 0o100) !== (mode & 0o100)) {
      throw new Error(quote(path) + ' differs from the verified release executable mode');
    }
  }
}

/** @param {string} root @param {string} candidate @param {ReturnType<typeof projectPackage>} files @param {string[]} directories @param {ReturnType<typeof indexModes>} modes */
function verifyPackage(root, candidate, files, directories, modes) {
  const pending = new Set(files.keys());
  const expectedDirectories = new Set(directories);
  function inspect(dir = '') {
    for (const name of readdirSync(join(root, candidate, dir))) {
      const path = dir ? dir + '/' + name : name;
      const full = join(root, candidate, path);
      const stat = lstatSync(full);
      if (stat.isDirectory() && !dir && GENERATED_DIRECTORIES.has(name)) continue;
      if (stat.isDirectory() && expectedDirectories.has(path)) {
        inspect(path);
        continue;
      }
      const expected = files.get(path);
      if (!stat.isFile() || !expected) throw new Error(quote(path) + ' is occupied by ' + kindOf(stat));
      const executable = modes ? modes.get(candidate + '/' + path) === '100755' : (stat.mode & 0o100) !== 0;
      if (!readFileSync(full).equals(expected.data) || executable !== ((expected.mode & 0o100) !== 0)) {
        throw new Error(quote(path) + ' differs from the verified release bytes or executable mode');
      }
      pending.delete(path);
    }
  }
  inspect();
  if (pending.size) throw new Error('missing standalone builder file ' + quote(pending.values().next().value));
}

/** @param {{ target: string, tag: string | undefined, canonical?: string, exec: (args: string[]) => string, log: (line: string) => void }} options */
export async function runDocs({ target, tag, canonical, exec, log }) {
  if (!validReleaseTag(tag)) {
    log('usage: docs TAG [--target DIR] requires a numbered release tag');
    return 2;
  }
  const candidate = 'fabraik-docs-' + tag;
  let destination = candidate;
  let created = false;
  try {
    // eslint-disable-next-line no-restricted-syntax -- plain realpath: uncompared, the root is only joined and written under; identity goes through isWorkTreeRoot
    const root = realpathSync(resolve(target));
    if (!isWorkTreeRoot(root, gitEnvironment())) throw new Error('target must be a Git worktree root; name its top folder with --target DIR');
    destination = join(root, candidate);
    const files = projectPackage(await loadRelease({ tag, exec, canonical }));
    const directories = packageDirectories(files.keys());
    const existing = lstatSync(destination, { throwIfNoEntry: false });
    if (existing) {
      if (!existing.isDirectory()) throw new Error('the version path is occupied by ' + kindOf(existing));
      verifyPackage(root, candidate, files, directories, indexModes(root));
      log('Docs verified no-op at ' + quote(destination) + '.');
      return 3;
    }
    const checkModes = honoursFileModes(root);
    mkdirSync(destination);
    created = true;
    placePackage(root, candidate, files, directories, checkModes);
  } catch (error) {
    const reason = /** @type {Error} */ (error).message;
    if (created) {
      log('Docs extraction incomplete at ' + quote(destination) + ' (' + reason + '). Move that folder aside before retrying.');
      return 4;
    }
    log('Docs extraction refused at ' + quote(destination) + ' (' + reason + '). Nothing was written.');
    return 1;
  }
  log('Docs installed at ' + quote(destination) + '.');
  return 0;
}

/** @typedef {(command: string, args: string[], options: { cwd: string, env: Record<string, string | undefined> }) => Promise<{ status: number | null, signal: NodeJS.Signals | null }>} PreviewRun */

// npm's arguments are fixed literals; Windows needs a shell for npm.cmd, and the paths travel only as cwd and env.
/** @type {PreviewRun} */
function launch(command, args, { cwd, env }) {
  return new Promise((settle, reject) => {
    const child = spawn(command, args, { cwd, env, stdio: 'inherit', shell: process.platform === 'win32' });
    child.once('error', reject);
    child.once('close', (status, signal) => settle({ status, signal }));
  });
}

const reasonOf = (error) => /** @type {NodeJS.ErrnoException} */ (error).code ?? /** @type {Error} */ (error).message;

// Checks the product, its Home's lock and release cache and the preview folder's place, creating nothing. Returns what
// the preview builds from, or the exit status and cause of a refusal: 4 where Git cannot be read, else 1.
async function previewInputs({ target, exec, env, platform, home }) {
  const refusal = (cause, status = 1) => ({ status, cause });
  let gitEnv;
  try {
    gitEnv = gitEnvironment();
  } catch (error) {
    return refusal(`Git could not be run (${reasonOf(error)}); install Git, then run again`, 4);
  }
  let root;
  try {
    root = longRealpath(resolve(target), platform);
  } catch (error) {
    return refusal(`target ${quote(target)} cannot be read (${reasonOf(error)}); name the product's top folder with --target DIR`);
  }
  const notRoot = refusal('target must be a Git worktree root; name its top folder with --target DIR');
  const top = spawnSync('git', ['-C', root, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', env: { ...gitEnv, LC_ALL: 'C' } });
  if (top.error || top.signal) return refusal(`Git could not be run (${top.error ? reasonOf(top.error) : top.signal}); install Git, then run again`, 4);
  if (top.status === 0) {
    if (!sameDirectory(top.stdout.replace(/\n$/, ''), root)) return notRoot;
  } else if (top.stderr.includes('not a git repository')) {
    return notRoot;
  } else {
    return refusal(`Git cannot read the target ${quote(root)} (${top.stderr.trim().split('\n')[0]}); fix what Git reports, then run again`, 4);
  }
  let homeRoot = dirname(root);
  while (!holdsHomeLock(homeRoot)) {
    if (dirname(homeRoot) === homeRoot) return refusal(`no Fabraik Home holds the product, as no folder above it holds ${LOCK_PATH}; preview a product inside a Home`);
    homeRoot = dirname(homeRoot);
  }
  let lock;
  try {
    lock = parseLock(readRegular(homeRoot, LOCK_PATH));
  } catch (error) {
    return refusal(`the Home lock cannot be read (${quote(/** @type {Error} */ (error).message)}); restore ${LOCK_PATH} from Git history`);
  }
  let committed;
  try {
    committed = committedLockState(homeRoot, { ...gitEnv, GIT_OPTIONAL_LOCKS: '0' }, lock);
  } catch (error) {
    return refusal(`the Home lock committed at HEAD could not be read (${quote(/** @type {Error} */ (error).message)}); make the Home repository readable to Git, then run again`, 4);
  }
  if (committed === 'untracked') return refusal(`lock is not committed at HEAD; run fabraik init --home ${lock.tag} to commit it`);
  if (committed === 'irregular') return refusal(`the lock committed at HEAD is not a regular file; commit ${LOCK_PATH} as a regular file`);
  if (committed === 'differs') return refusal(`lock differs from the lock committed at HEAD; restore ${LOCK_PATH} from Git history`);
  let releases;
  try {
    releases = cacheRoot(env, platform, home);
  } catch (error) {
    return refusal(`${/** @type {Error} */ (error).message}; put the cache location right and run again`);
  }
  const releasesProblem = cacheParentProblem(releases);
  if (releasesProblem !== null) return refusal(`${releasesProblem}, then run fabraik init --home ${lock.tag}`);
  let release;
  try {
    release = await loadRelease({ tag: lock.tag, exec, canonical: lock.canonical });
  } catch (error) {
    return refusal(`the Home's release could not be verified (${quote(/** @type {Error} */ (error).message)}); sign in to gh and restore read access, then run again`);
  }
  const problem = lockProblem(lock, release);
  if (problem !== null) return refusal(`${problem}; restore ${LOCK_PATH} from Git history`);
  const digestName = release.metadata.digest.replace(':', '-');
  const folder = join(releases, digestName);
  const findings = verifyCache({ release, folder, platform });
  if (findings.length === 1 && findings[0].path === '.' && findings[0].cause === 'missing') {
    return refusal(`the release cache ${quote(folder)} is absent; run fabraik init --home ${lock.tag} to rebuild it`);
  }
  if (findings.length > 0) {
    return refusal(`the release cache ${quote(folder)} does not verify (${findings.map(({ path, cause }) => `${quote(path)} ${cause}`).join(', ')}); remove the folder after making it writable, then run fabraik init --home ${lock.tag}`);
  }
  const updateHome = 'update the Home with fabraik update to a release whose builder declares fabraikProductDocs 3';
  let files;
  let version;
  try {
    files = projectPackage(release);
    version = requireProductCapability(release.files.get('docs-site/' + PACKAGE));
  } catch (error) {
    return refusal(`${/** @type {Error} */ (error).message}; ${updateHome}`);
  }
  if (version !== 3) return refusal(`the Home's release ${lock.tag} declares fabraikProductDocs ${version}, and docs preview needs 3; ${updateHome}`);
  const previewParent = join(dirname(releases), 'docs-preview');
  const parentProblem = cacheParentProblem(previewParent);
  if (parentProblem !== null) return refusal(parentProblem);
  // The preview folder may not exist yet, so its place is judged through its nearest existing folder.
  let existing = previewParent;
  const missing = [];
  while (!existsSync(existing)) {
    missing.unshift(basename(existing));
    existing = dirname(existing);
  }
  let location;
  try {
    location = relative(root, join(longRealpath(existing, platform), ...missing));
  } catch (error) {
    return refusal(`${quote(existing)} cannot be read (${reasonOf(error)}); restore read access to it`);
  }
  if (!isAbsolute(location) && location !== '..' && !location.startsWith('..' + sep)) {
    return refusal(`the docs preview folder ${quote(previewParent)} would sit inside the product ${quote(root)}; move the cache folder outside the product`);
  }
  return { root, files, digestName, previewParent };
}

// `fabraik docs preview`: builds and serves the product's docs with the Home's verified builder, placed in a fresh
// workspace of this invocation's own under the docs-preview folder beside the release cache, and removes only that
// workspace when the preview ends. Exits: 0 the preview ended, by its own end or by Ctrl-C; 1 refused, or the preview
// failed and its workspace was removed; 4 Git could not be read, or the workspace could not be removed.
/** @param {{ target: string, exec: (args: string[]) => string, env: Record<string, string | undefined>, platform: string, home: string, log: (line: string) => void, run?: PreviewRun }} options */
export async function runDocsPreview({ target, exec, env, platform, home, log, run = launch }) {
  const inputs = await previewInputs({ target, exec, env, platform, home });
  if ('cause' in inputs) {
    log(`docs preview: refused (${inputs.cause}); nothing was created.`);
    return inputs.status;
  }
  const { root, files, digestName, previewParent } = inputs;
  let workspace;
  let status = 1;
  try {
    mkdirSync(previewParent, { recursive: true });
    workspace = mkdtempSync(join(previewParent, digestName + '-'));
    const site = join(workspace, 'docs-site');
    mkdirSync(site);
    placePackage(workspace, 'docs-site', files, packageDirectories(files.keys()), honoursFileModes(workspace));
    // Ctrl-C reaches npm too; this process waits for it to end so it can remove the workspace.
    let interrupted = false;
    const stop = () => {
      interrupted = true;
    };
    process.on('SIGINT', stop);
    let ended;
    try {
      ended = await run('npm', ['run', 'docs:open'], { cwd: site, env: { ...env, FABRAIK_DOCS_PRODUCT_ROOT: root } });
    } finally {
      process.off('SIGINT', stop);
    }
    if (ended.status === 0 || interrupted || ended.signal === 'SIGINT') status = 0;
    else log('docs preview: the preview build failed; its output is above.');
  } catch (error) {
    log(`docs preview: failed (${quote(/** @type {Error} */ (error).message)}).`);
  }
  if (workspace === undefined) return status;
  try {
    rmSync(workspace, { recursive: true });
  } catch (error) {
    log(`docs preview: the workspace ${quote(workspace)} could not be removed (${reasonOf(error)}); remove that folder yourself.`);
    return 4;
  }
  return status;
}
