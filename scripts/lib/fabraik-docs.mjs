import { lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import { TextDecoder } from 'node:util';
import { gitEnvironment, honoursFileModes, indexModes } from './factory-sync.mjs';
import { loadRelease, quote, validReleaseTag } from './fabraik-release.mjs';
import { isWorkTreeRoot } from './init.mjs';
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
    for (const dir of directories) {
      checkContained(root, candidate + '/' + dir);
      mkdirSync(join(destination, dir));
    }
    for (const [path, { data, mode }] of files) {
      checkContained(root, candidate + '/' + path);
      const full = join(destination, path);
      writeFileSync(full, data, { flag: 'wx', mode });
      const stat = lstatSync(full);
      if (!stat.isFile()) throw new Error(quote(path) + ' was replaced by ' + kindOf(stat));
      if (checkModes && (stat.mode & 0o100) !== (mode & 0o100)) {
        throw new Error(quote(path) + ' differs from the verified release executable mode');
      }
    }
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
