// command.mjs — the lane command over a real repository, which scripts/lane.mjs launches.
//
//   gate <remote> <local>       judges a push to main: exit 0 admits it, printing `setting-only` exactly when every
//                               judged diff is a settings save or setting-only seat change; exit 1 refuses it with
//                               `lane:` lines on stderr. Nothing else ever reaches stdout.
//   verdict --json --main <oid> --head <oid> [--repo <path>] [--policy-repo <path>] [--policy-main <oid>]
//           [--product <name>]  prints the lane, route, direct answer, reasons and binding as one JSON object; exit 1
//                               is a failed Git read, a malformed diff record or an invalid policy, exit 2 a usage error.
//
// runGate(argv, env, io) and runVerdict(argv, env, io) return the exit code. `io` is { git, stdout, stderr }, where
// git(args, input?) returns spawnSync's result with Buffer output; the default runs real Git under trustedGitEnv(env),
// keeping the hook's GIT_DIR and GIT_WORK_TREE for the gate alone.
// Each command judges every introduced commit against each of its parents, then the whole change; the policy is the
// lane policy at main, an absent one the empty policy. Every Git call turns replacement objects off, and every output
// is parsed strictly, so a failed or truncated read refuses rather than judging less.

import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { MANIFEST_PATH, parseManifest } from '../factory-sync.mjs';
import { SETTINGS_PATH } from '../runtimes.mjs';
import { classify, parseRawDiff } from './classify.mjs';
import { instructionSet } from './instructions.mjs';
import { EMPTY_POLICY, parsePolicy, policyDigest, selectPolicy } from './policy.mjs';
import { decodeSettingsText } from './settings.mjs';

const LANE_POLICY = '.agents/lane-policy.json';
const OBJECT_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const EMPTY_TREES = {
  40: '4b825dc642cb6eb9a060e54bf8d69288fbee4904',
  64: '6ef19b41225c5369f1c104d45d8d85efa9b057b53b14b4b9b939dd74decc5321',
};
const TREE_RECORD = /^([0-7]{6}) (blob|commit) ([0-9a-f]+)\t([^]+)$/;
const BLOB_HEADER = /^([0-9a-f]+) blob (\d+)$/;
const REGULAR_MODES = ['100644', '100755'];
// The files the instruction graph reads for edges.
const READABLE = /\.(?:md|txt|ya?ml|toml)$/i;
const SETTING_KINDS = ['settings-save', 'seat-setting'];
const MAX_OUTPUT = 1024 * 1024 * 1024;
const PUSH_ROUTE = 'use the pull request route.';

const fold = (path) => path.normalize('NFC').toLowerCase();
// A message as one line, so each refusal stays one `lane:` line.
const oneLine = (text) => text.trim().replace(/\s*\n\s*/g, ' ');
// eslint-disable-next-line no-control-regex -- a path holding a control character would break its refusal line
const CONTROL = /[\u0000-\u001f\u007f]/;
// A path as one safe line: escaped where it holds a control character.
const shownPath = (path) => (CONTROL.test(path) ? JSON.stringify(path) : path);

/** The environment real Git runs under: none of Git's repository-scoped variables, and replacement objects off. With
 * `keepRepo`, which only the gate passes, GIT_DIR and GIT_WORK_TREE stay, naming the judged repository as the hook sets
 * them; anywhere else an inherited one would redirect the judged repository. */
export function trustedGitEnv(env, { keepRepo = false } = {}) {
  const listed = spawnSync('git', ['rev-parse', '--local-env-vars'], { env, encoding: 'utf8' });
  if (listed.status !== 0 || !listed.stdout.endsWith('\n')) {
    throw new Error(`git rev-parse --local-env-vars failed (${listed.error?.message ?? (oneLine(listed.stderr ?? '') || `exit ${listed.status ?? listed.signal}`)})`);
  }
  const trusted = { ...env };
  for (const name of listed.stdout.split('\n').filter(Boolean)) delete trusted[name];
  if (keepRepo) for (const name of ['GIT_DIR', 'GIT_WORK_TREE']) if (env[name] !== undefined) trusted[name] = env[name];
  return { ...trusted, GIT_NO_REPLACE_OBJECTS: '1' };
}

/** @typedef {{ status: number | null, stdout: Buffer, stderr: Buffer | string, error?: Error, signal?: string | null }} GitResult */
/** @typedef {{ git: (args: string[], input?: string) => GitResult, stdout: (text: string) => void, stderr: (text: string) => void }} Io */

/** @param {NodeJS.ProcessEnv} env @param {{ keepRepo?: boolean }} [options] @returns {Io} */
function launcherIo(env, options) {
  /** @type {Record<string, string | undefined> | undefined} */
  let trusted;
  return {
    git: (args, input) => {
      trusted ??= trustedGitEnv(env, options);
      return spawnSync('git', args, { env: trusted, input, maxBuffer: MAX_OUTPUT });
    },
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
  };
}

const malformed = (what) => new Error(`malformed or truncated output from ${what}`);

/**
 * One repository's reads, each cached: object IDs `length` characters long, run in `folder` where given.
 * @param {Io['git']} git
 * @param {number} length
 * @param {string} [folder]
 */
function repository(git, length, folder) {
  const prefix = ['--no-replace-objects', '--no-optional-locks', '-c', 'core.quotePath=false', ...(folder === undefined ? [] : ['-C', folder])];
  // The output of a call whose exit status is one of `accepted`; any other status, or no status, is a failed read.
  /** @param {string[]} args @param {{ input?: string, accepted?: number[] }} [options] */
  const run = (args, { input, accepted = [0] } = {}) => {
    const result = git([...prefix, ...args], input);
    const name = `git ${args[0]}`;
    if (result.status === null || result.error) {
      throw new Error(`${name} could not run (${result.error?.message ?? `stopped by ${result.signal}`})`);
    }
    if (!accepted.includes(result.status)) {
      throw new Error(`${name} failed with exit ${result.status}${result.stderr.length > 0 ? `: ${oneLine(result.stderr.toString())}` : ''}`);
    }
    return result;
  };
  const objectIds = (text, what) => {
    if (text !== '' && !text.endsWith('\n')) throw malformed(what);
    const lines = text === '' ? [] : text.slice(0, -1).split('\n').map((line) => line.split(' '));
    if (lines.some((ids) => ids.some((id) => !OBJECT_ID.test(id) || id.length !== length))) throw malformed(what);
    return lines;
  };

  const trees = new Map();
  /** @type {Map<string, Map<string, { mode: string, oid: string }>>} */
  const listings = new Map();
  /** @type {Map<string, Buffer>} */
  const blobs = new Map();
  const manifests = new Map();

  const self = {
    emptyTree: EMPTY_TREES[length],
    /** Whether the work tree, or with `cached` the index, differs from HEAD. */
    isDirty: (cached) => run(['diff', '--quiet', '--ignore-submodules=none', ...(cached ? ['--cached'] : []), 'HEAD'], { accepted: [0, 1] }).status === 1,
    isAncestor: (ancestor, commit) => run(['merge-base', '--is-ancestor', ancestor, commit], { accepted: [0, 1] }).status === 0,
    mergeBase(a, b) {
      const [[base] = [], ...rest] = objectIds(run(['merge-base', a, b]).stdout.toString(), 'git merge-base');
      if (base === undefined || rest.length > 0) throw malformed('git merge-base');
      return base;
    },
    /** Each commit `base..head` lists, with its parents. */
    commits(base, head) {
      return objectIds(run(['rev-list', '--parents', `${base}..${head}`]).stdout.toString(), 'git rev-list').map(([commit, ...parents]) => ({ commit, parents }));
    },
    /** Records the tree of each named object; the empty tree is its own. */
    resolveTrees(names) {
      const wanted = [...new Set(names)].filter((name) => !trees.has(name));
      if (wanted.length === 0) return;
      const lines = objectIds(run(['rev-parse', ...wanted.map((name) => `${name}^{tree}`)]).stdout.toString(), 'git rev-parse');
      if (lines.length !== wanted.length || lines.some((ids) => ids.length !== 1)) throw malformed('git rev-parse');
      wanted.forEach((name, index) => trees.set(name, lines[index][0]));
    },
    treeOf(name) {
      self.resolveTrees([name]);
      return trees.get(name);
    },
    diff: (a, b) => parseRawDiff(run(['diff-tree', '-r', '-z', '--raw', '--no-renames', '--no-abbrev', '--ignore-submodules=none', a, b]).stdout.toString()),
    /** Every file of a tree by its path, as `{ mode, oid }`. */
    listing(tree) {
      if (!listings.has(tree)) {
        const text = run(['ls-tree', '-r', '-z', '--full-tree', tree]).stdout.toString();
        if (text !== '' && !text.endsWith('\0')) throw malformed('git ls-tree');
        const entries = new Map();
        for (const record of text.split('\0').slice(0, -1)) {
          const match = TREE_RECORD.exec(record);
          if (!match || match[3].length !== length) throw malformed('git ls-tree');
          entries.set(match[4], { mode: match[1], oid: match[3] });
        }
        listings.set(tree, entries);
      }
      return /** @type {Map<string, { mode: string, oid: string }>} */ (listings.get(tree));
    },
    /** Reads the named blobs through one `git cat-file --batch`. */
    prefetch(ids) {
      const wanted = [...new Set(ids)].filter((id) => !blobs.has(id));
      if (wanted.length === 0) return;
      const out = run(['cat-file', '--batch'], { input: wanted.map((id) => `${id}\n`).join('') }).stdout;
      let offset = 0;
      for (const id of wanted) {
        const end = out.indexOf(0x0a, offset);
        const header = end < 0 ? null : BLOB_HEADER.exec(out.subarray(offset, end).toString('latin1'));
        if (!header || header[1] !== id) throw malformed('git cat-file');
        const start = end + 1;
        const stop = start + Number(header[2]);
        if (out.length <= stop || out[stop] !== 0x0a) throw malformed('git cat-file');
        blobs.set(id, out.subarray(start, stop));
        offset = stop + 1;
      }
      if (offset !== out.length) throw malformed('git cat-file');
    },
    blob(id) {
      self.prefetch([id]);
      return /** @type {Buffer} */ (blobs.get(id));
    },
    /** The manifest a tree holds, `{ entries: [] }` where it holds none; a throw where it cannot be read. */
    manifest(tree) {
      if (!manifests.has(tree)) {
        const entry = self.listing(tree).get(MANIFEST_PATH);
        if (entry === undefined) manifests.set(tree, { entries: [] });
        else {
          const label = `${MANIFEST_PATH} in tree ${tree}`;
          if (!REGULAR_MODES.includes(entry.mode)) throw new Error(`${label} is not a regular file`);
          const text = self.blob(entry.oid).toString('utf8');
          try {
            manifests.set(tree, parseManifest(text, MANIFEST_PATH));
          } catch (error) {
            throw new Error(`${label} cannot be read: ${/** @type {Error} */ (error).message}`);
          }
        }
      }
      return manifests.get(tree);
    },
  };
  return self;
}

/**
 * The text of lane policy bytes as the engine decodes them: strict UTF-8, any byte-order mark kept so the parse refuses
 * it. Bytes that are not UTF-8 throw `<label> is not UTF-8 text`.
 * @param {Buffer} bytes @param {string} label
 */
export function policyText(bytes, label) {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new Error(`${label} is not UTF-8 text`);
  }
}

/**
 * The policy at `commit`: the empty policy where it holds none, else the parsed file, selected for `product` where one
 * is named.
 * @param {ReturnType<typeof repository>} repo
 * @param {string} commit
 * @param {string} [product]
 */
function policyAt(repo, commit, product) {
  const entry = repo.listing(repo.treeOf(commit)).get(LANE_POLICY);
  if (entry === undefined) return { policy: EMPTY_POLICY, digest: policyDigest(null, product) };
  if (entry.mode !== '100644') throw new Error(`${LANE_POLICY} at ${commit} is not a regular non-executable file`);
  const bytes = repo.blob(entry.oid);
  const parsed = parsePolicy(policyText(bytes, `${LANE_POLICY} at ${commit}`));
  return { policy: product === undefined ? parsed : selectPolicy(parsed, product), digest: policyDigest(bytes, product) };
}

/**
 * The classifier's verdict on `base..head`: every listed commit against each of its parents, then the whole change.
 * The instruction closure is the union over each side of each diff and the tree at `main`.
 * @param {ReturnType<typeof repository>} repo
 * @param {{ base: string, head: string, main: string, policy: ReturnType<typeof parsePolicy> }} change
 */
function judge(repo, { base, head, main, policy }) {
  const pairs = repo.commits(base, head).flatMap(({ commit, parents }) => (parents.length === 0 ? [repo.emptyTree] : parents).map((parent) => [parent, commit]));
  pairs.push([base, head]);
  const diffs = pairs.map(([from, to]) => ({ base: from, head: to, entries: repo.diff(from, to) }));
  repo.resolveTrees([main, ...pairs.flat()]);
  const treeOf = (commit) => repo.treeOf(commit);
  const entryAt = (commit, path) => repo.listing(treeOf(commit)).get(path);

  /** @type {(Map<string, string[]> & { tooLarge: string[] })[] | undefined} */
  let closures;
  const closure = () => {
    closures ??= [...new Set([main, ...pairs.flat()].map(treeOf))].map((tree) => {
      const listing = repo.listing(tree);
      const readable = [...listing].filter(([path, { mode }]) => READABLE.test(path) && REGULAR_MODES.includes(mode));
      repo.prefetch(readable.map(([, { oid }]) => oid));
      const chains = instructionSet({
        paths: [...listing.keys()],
        readText: (path) => {
          const entry = listing.get(path);
          return entry && REGULAR_MODES.includes(entry.mode) ? repo.blob(entry.oid).toString('utf8') : null;
        },
        manifestPaths: repo.manifest(tree).entries.map(({ path }) => path),
        policy,
      });
      // A reached symlink is never read, whatever its name, so it could hide its target's edges: it escalates as an unread
      // large file does.
      for (const [path, { mode }] of listing) if (mode === '120000' && chains.has(fold(path))) chains.tooLarge.push(path);
      return chains;
    });
    return closures;
  };
  /** @type {Map<string, Map<string, number>>} */
  const folds = new Map();
  const context = {
    readBlob: (id) => repo.blob(id),
    instructionChain: (folded) => closure().find((chains) => chains.has(folded))?.get(folded) ?? null,
    get tooLarge() {
      return closure().flatMap(({ tooLarge }) => tooLarge);
    },
    manifestAt: (commit) => repo.manifest(treeOf(commit)),
    foldCollision(commit, path) {
      const tree = treeOf(commit);
      if (!folds.has(tree)) {
        const counts = new Map();
        for (const listed of repo.listing(tree).keys()) counts.set(fold(listed), (counts.get(fold(listed)) ?? 0) + 1);
        folds.set(tree, counts);
      }
      return (/** @type {Map<string, number>} */ (folds.get(tree)).get(fold(path)) ?? 0) > 1;
    },
    settingsAt(commit) {
      const entry = entryAt(commit, SETTINGS_PATH);
      if (entry === undefined) return undefined;
      return entry.mode === '100644' ? decodeSettingsText(repo.blob(entry.oid)) : null;
    },
    entryAt,
  };
  return classify({ diffs, policy, context });
}

const isObjectId = (value) => typeof value === 'string' && OBJECT_ID.test(value);

/** @param {string[]} argv @param {NodeJS.ProcessEnv} env @param {Io} [io] */
export function runGate(argv, env, io = launcherIo(env, { keepRepo: true })) {
  const say = (reason) => {
    io.stderr(`lane: ${reason}; ${PUSH_ROUTE}\n`);
    return 1;
  };
  const [remote, local] = argv;
  if (argv.length !== 2 || !isObjectId(remote) || !isObjectId(local) || remote.length !== local.length) {
    return say('exactly two object IDs are required');
  }
  if (/^0+$/.test(remote)) return say('creating main is never a direct push');
  if (/^0+$/.test(local)) return say('deleting main is never a direct push');
  let result;
  try {
    const repo = repository(io.git, remote.length);
    if (!repo.isAncestor(remote, local)) return say('the push is not a fast-forward of main');
    if (repo.commits(remote, local).length === 0) return say('the push has no new commits');
    const { policy } = policyAt(repo, remote);
    result = judge(repo, { base: remote, head: local, main: remote, policy });
    if (result.route === 'no-op' || !result.direct) {
      for (const { path, reason, chain } of result.reasons) {
        const shown = chain === undefined ? reason : `instruction: ${chain.map(shownPath).join(' -> ')}`;
        io.stderr(`lane: refused ${shownPath(path)}: ${shown}.\n`);
      }
      if (result.route === 'no-op') return say('the whole push makes no change on main, so there is no documentation change to admit');
      io.stderr(`lane: refused; ${PUSH_ROUTE}\n`);
      return 1;
    }
    if (repo.treeOf(local) !== repo.treeOf('HEAD')) return say('the pushed commit is not the checked-out content, so the local checks ran on something else');
    if (repo.isDirty(false) || repo.isDirty(true)) return say('the working tree has uncommitted changes, so the local checks ran on something else');
  } catch (error) {
    return say(oneLine(/** @type {Error} */ (error).message));
  }
  if (result.kinds.every((kind) => SETTING_KINDS.includes(kind))) io.stdout('setting-only\n');
  return 0;
}

const VERDICT_OPTIONS = ['--main', '--head', '--repo', '--policy-repo', '--policy-main', '--product'];

/** The verdict's options, or the usage error that refuses them. */
function verdictOptions(argv) {
  if (argv[0] !== '--json') return 'the first argument must be --json';
  /** @type {Record<string, string>} */
  const options = {};
  for (let index = 1; index < argv.length; index += 2) {
    const [name, value] = [argv[index], argv[index + 1]];
    if (!VERDICT_OPTIONS.includes(name)) return `unknown argument ${JSON.stringify(name)}`;
    if (value === undefined) return `${name} needs a value`;
    if (Object.hasOwn(options, name)) return `${name} is given twice`;
    options[name] = value;
  }
  const ids = ['--main', '--head', '--policy-main'].filter((name) => Object.hasOwn(options, name));
  if (!Object.hasOwn(options, '--main') || !Object.hasOwn(options, '--head')) return '--main and --head are required';
  if (ids.some((name) => !isObjectId(options[name]) || options[name].length !== options['--main'].length)) {
    return '--main, --head and --policy-main must each be a full object ID of one hash, never a ref name';
  }
  const repo = resolve(options['--repo'] ?? '.');
  const policyRepo = resolve(options['--policy-repo'] ?? repo);
  if ((policyRepo !== repo) !== Object.hasOwn(options, '--product')) return '--product is required exactly when --policy-repo differs from --repo';
  return { main: options['--main'], head: options['--head'], repo, policyRepo, policyMain: options['--policy-main'], product: options['--product'] };
}

/** @param {string[]} argv @param {NodeJS.ProcessEnv} env @param {Io} [io] */
export function runVerdict(argv, env, io = launcherIo(env)) {
  const options = verdictOptions(argv);
  if (typeof options === 'string') {
    io.stderr(`lane: ${options}\n`);
    return 2;
  }
  const { main, head, policyMain, product } = options;
  try {
    const repo = repository(io.git, main.length, options.repo);
    const policyRepo = options.policyRepo === options.repo ? repo : repository(io.git, main.length, options.policyRepo);
    const { policy, digest } = policyAt(policyRepo, policyMain ?? main, product);
    const result = judge(repo, { base: repo.mergeBase(main, head), head, main, policy });
    const binding = { main, head, policy: digest, ...(policyMain === undefined ? {} : { policyMain }) };
    io.stdout(`${JSON.stringify({ ...result, binding })}\n`);
    return 0;
  } catch (error) {
    io.stderr(`lane: ${oneLine(/** @type {Error} */ (error).message)}\n`);
    return 1;
  }
}

const COMMANDS = { gate: runGate, verdict: runVerdict };

/** The launcher's entry: `gate` or `verdict` and its arguments; the exit code. */
export function main(argv, env) {
  const [name, ...rest] = argv;
  if (!Object.hasOwn(COMMANDS, name)) {
    process.stderr.write('lane: usage: lane.mjs gate <remote> <local> | lane.mjs verdict --json --main <oid> --head <oid> [options]\n');
    return 2;
  }
  return COMMANDS[name](rest, env);
}
