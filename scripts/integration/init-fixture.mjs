// Fresh installs observe construction, so targets cannot be cloned or shared: six installs per platform.
// Linux runs seven full suites; macOS runs the Herdr-enabled sample's only; Windows runs the manual npm suite, and the hook install runs
// the profile-dependent tests on their own.
// The existing-manual sample is also hostile: it holds a home marker, customer folders and scripts, a readme citing a customer
// path, a non-default epic label and a lint that counts the customer folder as a root, with line-ending conversion and run marks on.
// It runs the adopter documentation lint, judges a CRLF checkout of the contract files by its drift check, then runs the full suite on Linux and Windows.
// Windows and macOS omit the other
// empty-repository and absent-runtime child contexts, and Windows also the dependency-free Greptile one.
// Only the wire fixture installs npm dependencies. Retire with the installed-platform proof,
// not the narrower installer and hook policy tests.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { arch, release, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ROUTING_FIELD, ROUTING_OPTIONS, STATUS_OPTIONS } from '../lib/board-config.mjs';
import { gitEnvironment, readManifest, regionText, verifyManifest } from '../../src/scripts/lib/factory-sync.mjs';
import { CANONICAL, validReleaseTag } from '../lib/fabraik-release.mjs';
import { installFakeGh } from '../../src/scripts/lib/fake-gh.mjs';

// Install before the CLI so even an unexpected public request stays offline. Each process
// appends to the same transcript as its gh stand-in when the caller needs request order.
export const releaseFetchPreload = `--import=data:text/javascript;base64,${Buffer.from(`
import { appendFileSync, readFileSync } from 'node:fs';
const { FAKE_PUBLIC_RELEASE, FAKE_RELEASE_CALLS } = process.env;
const replies = JSON.parse(readFileSync(FAKE_PUBLIC_RELEASE, 'utf8'));
globalThis.fetch = async (input, options) => {
  const url = String(input);
  const { method, credentials, redirect } = options ?? {};
  const headers = Object.fromEntries(new Headers(options?.headers));
  appendFileSync(FAKE_RELEASE_CALLS, JSON.stringify({ fetch: { url, method, headers, redirect, credentials } }) + '\\n');
  if (method !== 'GET' || !Object.hasOwn(replies, url)) throw new Error('unexpected fetch invocation: ' + url);
  const { body, status, headers: replyHeaders } = replies[url];
  return new Response(body, { status, headers: replyHeaders });
};
`).toString('base64')}`;

export const SOURCE = realpathSync(fileURLToPath(new URL('../..', import.meta.url)));
export const BOARD = { owner: 'octocat', ownerType: 'user', repository: 'widgets', project: 7 };
export const SAMPLES = [
  { name: 'empty', runtimes: ['claude', 'codex'], greptile: false, herdr: false, docsSite: 'local' },
  { name: 'existing-manual', runtimes: ['claude', 'codex'], greptile: false, herdr: false },
  { name: 'claude-only', runtimes: ['claude'], greptile: false, herdr: false },
  { name: 'codex-only', runtimes: ['codex'], greptile: false, herdr: false },
  { name: 'both-greptile', runtimes: ['claude', 'codex'], greptile: true, herdr: true },
];
export const MANUAL = '# Customer operating manual\n\nCUSTOMER-MANUAL-SENTINEL-45\nKeep this exact text, including its final blank line.\n\n';
export const HOSTILE_FILES = {
  '.agents/home-projects.json': '{"projects":[]}\n',
  'supabase/config.toml': 'project_id = "customer"\n',
  'supabase/migrations/20260101000000_init.sql': 'select 1;\n',
  'web/index.html': '<!doctype html>\n',
  'scripts/seed-database.mjs': "console.log('seed');\n",
  'scripts/deploy-preview.mjs': "console.log('deploy');\n",
  'README.md': '# Customer app\n\nDatabase settings live in `supabase/config.toml`.\n',
};
const HOSTILE_RUN_MARKS = {
  PRE_APPROVED_RUN_SESSION: 'hostile-session', PRE_APPROVED_RUN_CARD: '9999',
  PRODUCT_MANAGER_RUN_SESSION: 'hostile-manager', FABRAIK_COORDINATED_JOB: '1',
};
// The pinned contract paths of each runtime in scripts/lib/workflow-pin.mjs, written by hand, never read from the module
// under test.
const CONTRACT_PATHS = ['.claude/settings.json', 'scripts/lib/workflow-pin.mjs', 'scripts/lib/delivery-lane-contract.test.mjs'];
const CODEX_CONTRACT_PATHS = [
  '.codex/hooks.json',
  '.codex/hooks/block-unsafe-git.mjs',
  '.codex/hooks/check-builder-handoff.mjs',
  '.codex/hooks/owner-menu.mjs',
  '.codex/hooks/record-factory-dispatch.mjs',
  '.codex/hooks/verify-green.mjs',
  '.codex/hooks/verify-green.sh',
  'scripts/lib/workflow-pin.mjs',
  'scripts/lib/process-inspection.mjs',
  'scripts/lib/posix-shell.mjs',
  'scripts/lib/delivery-lane-contract.test.mjs',
];
const RUNTIME_WITNESSES = {
  claude: ['CLAUDE.md', '.claude/settings.json', '.claude/agents/reviewer.md', '.claude/agents/reviewer-supplemental.md', '.claude/hooks/verify-green.sh', 'scripts/lib/test-output-filter.mjs'],
  codex: ['.codex/hooks.json', '.codex/agents/reviewer.toml', '.codex/agents/reviewer-supplemental.toml', '.codex/hooks/verify-green.mjs', 'scripts/lib/codex-hook-adapters.mjs'],
};
const RETIRED_WORKFLOW_PAGES = [
  'docs/AI-WORKFLOW.md',
  'docs/AI-WORKFLOW-board.md',
  'docs/AI-WORKFLOW-enforcement.md',
  'docs/AI-WORKFLOW-evidence.md',
  'docs/AI-WORKFLOW-job.md',
  'docs/AI-WORKFLOW-runtimes.md',
  'docs/AI-WORKFLOW-seats.md',
  'docs-site/reference-pages.mjs',
  'docs-site/reference/seat-models.mdx',
  'docs-site/reference/settings-keys.mdx',
  'docs-site/reference/what-ships.mdx',
  'docs-site/src/components/ReferenceTable.js',
];
const LOCAL_SITE_WITNESSES = ['docs-site/build.mjs', 'docs-site/docusaurus.config.mjs', 'docs-site/search.mjs'];

/** @param {Omit<import('node:child_process').SpawnSyncOptionsWithStringEncoding, 'encoding'>} [options] */
export function runSample(sample, command, args, options = {}) {
  const wired = command === process.execPath && args[1] === 'init' && options.env && options.env === sample.initEnv
    ? [releaseFetchPreload, ...args] : args;
  // npm's arguments are fixed literals at every caller. Windows needs a shell for npm.cmd;
  // paths travel only as cwd or non-shell Git/Node arguments.
  const result = spawnSync(command, wired, {
    cwd: sample.target, env: sample.env, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'], shell: command === 'npm' && process.platform === 'win32',
    ...options,
  });
  const diagnostic = `${command} ${args.join(' ')}\nexit ${result.status}, signal ${result.signal}\n${result.error ?? ''}\n${result.stdout ?? ''}${result.stderr ?? ''}`;
  assert.ifError(result.error);
  assert.equal(result.signal, null, diagnostic);
  return { ...result, diagnostic };
}

export function runSampleGit(sample, ...args) {
  const result = runSample(sample, 'git', args);
  assert.equal(result.status, 0, result.diagnostic);
  return result.stdout.trim();
}

export function childSuiteCounts(output, diagnostic) {
  const counts = Object.fromEntries(['tests', 'pass', 'fail', 'skipped'].map((key) => {
    const match = [...output.matchAll(new RegExp(`^(?:#|ℹ) ${key} (\\d+)$`, 'gm'))].at(-1);
    assert.ok(match, `missing child ${key}: ${diagnostic}`);
    return [key, Number(match[1])];
  }));
  assert.ok(counts.tests > 0 && counts.pass > 0, diagnostic);
  assert.equal(counts.fail, 0, diagnostic);
  return counts;
}

// Top-level tests only, read from the TAP or spec lines before the counts summary: the spec reporter repeats failures after it.
// A spec line gives only title and duration, as its result is ambiguous (a TODO reason may end in `(200ms)`); a TAP line gives
// the result too (pass, fail, skip, todo), and a TAP skip or TODO carries no duration, so its ms is null.
function topLevelResults(output) {
  const summary = output.search(/^(?:#|ℹ) tests \d+$/m);
  const results = [];
  /** @type {{ title: string, result: string } | null} */
  let pending = null;
  for (const line of (summary < 0 ? output : output.slice(0, summary)).split(/\r?\n/)) {
    const spec = line.match(/^[✔✖⚠﹣] (.+) \((\d+(?:\.\d+)?)ms\)( # .*)?$/);
    const tap = line.match(/^(not )?ok \d+ - (.*)$/);
    const duration = line.match(/^ {2}duration_ms: (\d+(?:\.\d+)?)$/);
    if (spec) results.push({ title: spec[1], ms: Number(spec[2]) });
    else if (tap) {
      const directive = tap[2].match(/ # (SKIP|TODO)\b.*$/i);
      if (directive) {
        results.push({ title: tap[2].slice(0, directive.index), result: directive[1].toLowerCase() === 'todo' ? 'todo' : 'skip', ms: null });
        pending = null;
      } else pending = { title: tap[2], result: tap[1] ? 'fail' : 'pass' };
    } else if (duration && pending !== null) {
      results.push({ ...pending, ms: Number(duration[1]) });
      pending = null;
    } else if (/^\S/.test(line)) pending = null;
  }
  return results;
}

export function childSuiteTimings(output) {
  return topLevelResults(output).filter(({ ms }) => ms !== null).map(({ title, ms }) => ({ title, ms }))
    .sort((a, b) => b.ms - a.ms).slice(0, 20);
}

export function childSuiteOutcomes(output, wanted) {
  if (!/^TAP version /m.test(output)) throw new Error('child suite outcomes need TAP output');
  return topLevelResults(output).filter(({ title }) => wanted(title)).map(({ title, result }) => ({ title, result }));
}

export function reportChildSuiteTimings(t, label, output) {
  const timings = childSuiteTimings(output);
  if (timings.length === 0) t.diagnostic(`${label} test timings unavailable: no top-level test durations in the child output`);
  timings.forEach(({ title, ms }, at) => t.diagnostic(`${label} slowest test ${at + 1}: ${Math.round(ms)} ms ${title}`));
}

/**
 * Answers the two attestation forms of a release `attested` names (canonical, then tag, to the SHA-256 of its release bytes), and
 * refuses every other call. The file a verify-asset call names is validated now: an absolute path ending /fabraik-release.json
 * whose bytes hash to the attested digest. The commit it attests is `attested['@commits'][canonical][tag]`, the real commit of the tag. It names only `readFileSync`, `createHash` and `isAbsolute`, so a fake gh script embeds its source.
 * @param {string[]} args @param {Record<string, Record<string, string>>} attested any because it also holds the reserved `@commits` map of canonical to tag to commit
 */
export function attestationReply(args, attested) {
  const [command, form, tag] = args;
  const canonical = (form === 'verify' ? args[4] : args[5])?.replace(/^github\.com\//, '');
  const is = (expected) => args.length === expected.length && expected.every((part, index) => part === args[index]);
  if (command === 'release' && attested[canonical] !== undefined && Object.hasOwn(attested[canonical], tag)) {
    const repo = ['--repo', 'github.com/' + canonical];
    if (form === 'verify' && is(['release', 'verify', tag, ...repo, '--format', 'json'])) {
      return JSON.stringify({ attestation: {}, verificationResult: { statement: { subject: [{ uri: 'pkg:github/' + canonical + '@' + tag, digest: { sha1: attested['@commits']?.[canonical]?.[tag] ?? 'a'.repeat(40) } }] } } });
    }
    if (form === 'verify-asset' && is(['release', 'verify-asset', tag, args[3], ...repo]) && isAbsolute(args[3]) && /[\\/]fabraik-release\.json$/.test(args[3])) {
      if (createHash('sha256').update(readFileSync(args[3])).digest('hex') !== attested[canonical][tag]) throw new Error('asset digest differs from the attested digest');
      return '';
    }
  }
  throw new Error('unexpected release attestation call: ' + args.join(' '));
}

/**
 * The replies that publish releases in order: release i has id 10 + i, asset 100 + i and is published on
 * 2026-01-0<i + 1>, so at most nine releases.
 * @param {{ canonical: string, tag: string, bytes: string, commit: string }[]} releases
 */
export function releaseReplies(releases) {
  /** @type {Record<string, string>} */
  const gh = {};
  /** @type {Record<string, { body: string }>} */
  const publicFetch = {};
  /** @type {Record<string, any>} any because it also holds the reserved `@commits` map */
  const attested = { '@commits': {} };
  releases.forEach(({ canonical, tag, bytes, commit }, at) => {
    const id = 10 + at;
    const assetId = 100 + at;
    const route = `repos/${canonical}/releases`;
    (attested['@commits'][canonical] ??= {})[tag] = commit;
    (attested[canonical] ??= {})[tag] = createHash('sha256').update(bytes).digest('hex');
    const url = `https://api.github.com/${route}`;
    const metadata = { id, url: `${url}/${id}`, tag_name: tag, draft: false, prerelease: false, immutable: true, published_at: `2026-01-0${at + 1}T00:00:00Z`,
      assets: [{ id: assetId, url: `${url}/assets/${assetId}`, name: 'fabraik-release.json', state: 'uploaded', size: Buffer.byteLength(bytes), digest: `sha256:${createHash('sha256').update(bytes).digest('hex')}` }] };
    if (canonical === CANONICAL) {
      gh[`${route}/tags/${tag}`] = JSON.stringify(metadata);
      gh[`${route}/assets/${assetId}`] = bytes;
    } else {
      publicFetch[`${url}/tags/${tag}`] = { body: JSON.stringify(metadata) };
      publicFetch[`${url}/assets/${assetId}`] = { body: bytes };
    }
  });
  return { gh, publicFetch, attested };
}

// Use the checkout's own identity and bytes when its HEAD names one release; otherwise both transports refuse calls.
function sourceRelease() {
  const listed = spawnSync('git', ['-C', SOURCE, 'tag', '--no-column', '--points-at', 'HEAD'], { encoding: 'utf8', env: gitEnvironment() });
  assert.equal(listed.status, 0, listed.stderr);
  const tags = listed.stdout.split('\n').filter(validReleaseTag);
  if (tags.length !== 1) return undefined;
  const [tag] = tags;
  const { canonical, entries } = readManifest(SOURCE);
  const files = entries.map(({ path, region }) => {
    const data = readFileSync(join(SOURCE, path));
    return { path, base64: (region === undefined ? data : Buffer.from(regionText(data.toString('utf8'), path))).toString('base64') };
  });
  const { stdout } = spawnSync('git', ['-C', SOURCE, 'rev-parse', 'HEAD'], { encoding: 'utf8', env: gitEnvironment() });
  return releaseReplies([{ canonical, tag, commit: stdout.trim(), bytes: JSON.stringify({ format: 1, tag, renderer: 1, decisions: ['Keep customer files.'], requiredSettings: [], manifest: { canonical, entries }, files }) }]);
}

/**
 * An isolated sample repository: a temporary root removed after `t`, an environment with its own home and Git
 * configuration, fake board and release replies, and a target repository whose `main` is pushed
 * to a bare `remote` and which is left on the branch `job/installed-proof`.
 * @param {{ after: (cleanup: () => void) => unknown }} t the test context, or a stand-in holding its `after` hook
 * @param {string} name the sample name, part of the temporary root's name
 * @param {{ hostile: boolean, replies: ReturnType<typeof releaseReplies> | undefined }} options
 *   `hostile` turns on line-ending conversion and the run marks
 * @returns {{ root: string, target: string, remote: string, env: NodeJS.ProcessEnv, initEnv: NodeJS.ProcessEnv }}
 *   `env` runs commands in the sample and `initEnv` selects fake gh and public fetch
 */
export function sampleSandbox(t, name, { hostile, replies }) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), `fabraik-installed-${name}-`)));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const target = join(root, 'target');
  const remote = join(root, 'remote.git');
  const home = join(root, 'home');
  mkdirSync(target);
  mkdirSync(home);
  const globalConfig = join(root, 'gitconfig');
  // Git for Windows resolves a short-named temporary folder to its long form, so a local push into the remote can write past 260 characters.
  writeFileSync(globalConfig, `[core]\n\tlongpaths = true\n${hostile ? '\tautocrlf = true\n' : ''}`);
  const env = {
    ...gitEnvironment(), HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(root, 'config'),
    GIT_CONFIG_GLOBAL: globalConfig, GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Installed fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
    GIT_COMMITTER_NAME: 'Installed fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
    npm_config_update_notifier: 'false', npm_config_logs_dir: join(root, 'npm-logs'),
    ...(hostile ? HOSTILE_RUN_MARKS : {}),
  };
  for (const key of Object.keys(env)) {
    if (key === 'BOARD_TOOLKIT_GH' || key === 'NODE_TEST_CONTEXT' || key === 'GIT_NAMESPACE' || key.startsWith('GIT_TRACE')) delete env[key];
  }
  // The release replies travel in a file: a whole release payload exceeds what one environment variable may hold.
  const releasePath = join(root, 'release-replies.json');
  const publicPath = join(root, 'public-replies.json');
  if (replies !== undefined) writeFileSync(releasePath, JSON.stringify(replies.gh));
  writeFileSync(publicPath, JSON.stringify(replies?.publicFetch ?? {}));
  const fake = installFakeGh('fabraik-installed-gh-', `
const [command, endpoint] = process.argv.slice(2);
const attest = (() => {
  const { readFileSync } = require('node:fs'); const { createHash } = require('node:crypto'); const { isAbsolute } = require('node:path');
  return ${attestationReply};
})();
const release = process.env.FAKE_RELEASE ? JSON.parse(require('node:fs').readFileSync(process.env.FAKE_RELEASE, 'utf8')) : {};
if (command === 'api' && endpoint === 'graphql') process.stdout.write(process.env.FAKE_BOARD);
else if (command === 'release') {
  try { process.stdout.write(attest(process.argv.slice(2), JSON.parse(process.env.FAKE_ATTESTED))); } catch (error) { process.stderr.write(error.message); process.exitCode = 2; }
} else if (command === 'api' && Object.hasOwn(release, endpoint)) process.stdout.write(release[endpoint]);
else {
  process.stderr.write('unexpected gh invocation'); process.exitCode = 2;
}
`);
  t.after(() => fake.cleanup());
  const field = (id, name, options) => ({ id, name, dataType: 'SINGLE_SELECT', options: options.map((name, at) => ({ id: id + at, name })) });
  const fields = [field('status', 'Status', STATUS_OPTIONS), field('routing', ROUTING_FIELD, ROUTING_OPTIONS)];
  const initEnv = fake.env({
    ...env,
    FAKE_BOARD: JSON.stringify({ data: { user: { login: BOARD.owner, projectV2: { id: 'PVT_board', number: 7, closed: false, fields: { totalCount: 2, nodes: fields } } } } }),
    ...(replies === undefined ? {} : { FAKE_RELEASE: releasePath, FAKE_ATTESTED: JSON.stringify(replies.attested) }),
    FAKE_PUBLIC_RELEASE: publicPath,
    FAKE_RELEASE_CALLS: join(root, 'release-calls.ndjson'),
  }, Object.keys(process.env).filter((key) => !(key in env) && key !== 'BOARD_TOOLKIT_GH'));
  const sandbox = { root, target, remote, env, initEnv };
  const git = runSampleGit.bind(null, sandbox);
  git('init', '--quiet', '--initial-branch=main');
  git('config', 'commit.gpgSign', 'false');
  git('config', 'tag.gpgSign', 'false');
  git('config', 'core.autocrlf', hostile ? 'true' : 'false');
  git('commit', '--quiet', '--allow-empty', '-m', 'Seed isolated main');
  git('init', '--quiet', '--bare', '--initial-branch=main', remote);
  git('remote', 'add', 'origin', remote);
  git('push', '--quiet', 'origin', 'main');
  git('switch', '--quiet', '-c', 'job/installed-proof');
  return sandbox;
}

export function installSample(t, name) {
  const shape = SAMPLES.find((sample) => sample.name === name);
  assert.ok(shape, `unknown sample: ${name}`);
  const hostile = name === 'existing-manual';
  const { root, target, remote, env, initEnv } = sampleSandbox(t, name, { hostile, replies: sourceRelease() });
  const { docsSite } = shape;
  const expectedSettings = { version: 1, runtimes: shape.runtimes, seats: {}, greptile: shape.greptile, herdr: shape.herdr, ...(docsSite === undefined ? {} : { docsSite }), ...(shape.runtimes.length === 2 ? { crossFamilyReview: true } : {}), planApproval: false, waitForOwner: 'on-screen', ...(shape.herdr ? { coordinator: { runtime: shape.runtimes[0] } } : {}) };
  const answers = {
    version: 1, runtimes: shape.runtimes, gemini: false, greptile: shape.greptile, herdr: shape.herdr,
    board: BOARD,
    userInterface: false, webInterface: false, codingStandards: 'starter', testingStrategy: 'starter',
    docsSite: docsSite ?? 'off',
    ...(expectedSettings.crossFamilyReview === true ? { crossFamilyReview: true } : {}),
  };
  const answersPath = join(root, 'answers.json');
  writeFileSync(answersPath, JSON.stringify(answers));
  const sample = { root, target, remote, answersPath, env, initEnv };
  const git = runSampleGit.bind(null, sample);
  if (hostile) {
    writeFileSync(join(target, 'AGENTS.md'), MANUAL);
    for (const [path, text] of Object.entries(HOSTILE_FILES)) {
      mkdirSync(dirname(join(target, path)), { recursive: true });
      writeFileSync(join(target, path), text);
    }
  }

  const sha = runSample(sample, 'git', ['-C', SOURCE, 'rev-parse', 'HEAD']);
  assert.equal(sha.status, 0, sha.diagnostic);
  assert.match(sha.stdout.trim(), /^[0-9a-f]{40}$/);
  const dirty = runSample(sample, 'git', ['-C', SOURCE, 'status', '--porcelain', '--untracked-files=normal']);
  assert.equal(dirty.status, 0, dirty.diagnostic);
  t.diagnostic(JSON.stringify({ source: sha.stdout.trim(), tree: dirty.stdout ? 'dirty' : 'clean', pullRequestHead: process.env.PR_HEAD_SHA ?? null, platform: process.platform, osRelease: release(), arch: arch(), node: process.version, git: git('--version'), sample: name, settings: expectedSettings }));
  const installed = runSample(sample, process.execPath, [join(SOURCE, 'scripts/fabraik.mjs'), 'init', '--target', target, '--answers', answersPath, '--yes'], { env: initEnv });
  assert.equal(installed.status, 0, installed.diagnostic);
  const actualSettings = JSON.parse(readFileSync(join(target, '.agents/factory-settings.json'), 'utf8'));
  assert.deepEqual(actualSettings, expectedSettings);
  for (const [runtime, paths] of Object.entries(RUNTIME_WITNESSES)) {
    for (const path of paths) assert.equal(existsSync(join(target, path)), shape.runtimes.includes(runtime), path);
  }
  for (const path of ['.greptile/config.json', '.agents/skills/greptile/SKILL.md']) assert.equal(existsSync(join(target, path)), shape.greptile, path);
  assert.equal(existsSync(join(target, '.claude/skills/greptile/SKILL.md')), shape.greptile && shape.runtimes.includes('claude'));
  assert.equal(existsSync(join(target, '.agents/skills/herdr-setup/SKILL.md')), shape.herdr);
  assert.equal(existsSync(join(target, '.claude/skills/herdr-setup/SKILL.md')), shape.herdr && shape.runtimes.includes('claude'));
  const manifestPaths = new Set(readManifest(target).entries.map(({ path }) => path));
  for (const path of RETIRED_WORKFLOW_PAGES) {
    assert.equal(manifestPaths.has(path), false, path);
    assert.equal(existsSync(join(target, path)), false, path);
  }
  if (docsSite === 'local') {
    for (const path of LOCAL_SITE_WITNESSES) assert.ok(existsSync(join(target, path)), path);
  }
  assert.deepEqual(verifyManifest(target), []);
  for (const skill of ['resume', 'cross-review']) {
    const path = `.agents/skills/${skill}/SKILL.md`;
    assert.deepEqual(readFileSync(join(target, path)), readFileSync(join(SOURCE, 'src', path)), path);
  }
  if (hostile) {
    assert.deepEqual(readFileSync(join(target, 'AGENTS.md')).subarray(0, Buffer.byteLength(MANUAL)), Buffer.from(MANUAL));
    for (const [path, text] of Object.entries(HOSTILE_FILES)) assert.equal(readFileSync(join(target, path), 'utf8'), text, path);
  }
  return sample;
}

// Includes .git/config and links as links, so an idempotent exit cannot hide a rewrite; withGit: false leaves out
// the top-level .git folder for comparisons that discard it.
export function snapshot(root, { withGit = true } = {}) {
  const entries = {};
  function walk(folder, prefix) {
    for (const name of readdirSync(folder).sort()) {
      const path = join(folder, name);
      const key = `${prefix}${name}`;
      const stat = lstatSync(path);
      if (!withGit && key === '.git' && stat.isDirectory()) continue;
      if (stat.isSymbolicLink()) entries[key] = { mode: stat.mode, link: readlinkSync(path) };
      else if (stat.isDirectory()) {
        entries[`${key}/`] = { mode: stat.mode };
        walk(path, `${key}/`);
      } else entries[key] = { mode: stat.mode, sha256: createHash('sha256').update(readFileSync(path)).digest('hex') };
    }
  }
  walk(root, '');
  return entries;
}

export function assertRepeatedInit(sample) {
  const before = snapshot(sample.target);
  const repeated = runSample(sample, process.execPath, [join(SOURCE, 'scripts/fabraik.mjs'), 'init', '--target', sample.target, '--answers', sample.answersPath, '--yes'], { env: sample.initEnv });
  assert.equal(repeated.status, 3, repeated.diagnostic);
  assert.deepEqual(snapshot(sample.target), before);
}

function replaceOnce(path, from, to) {
  const text = readFileSync(path, 'utf8');
  assert.equal(text.split(from).length - 1, 1, `${path}: expected exactly one ${from}`);
  writeFileSync(path, text.replace(from, () => to));
}

function contractPaths(sample) {
  const installed = CONTRACT_PATHS.filter((path) => existsSync(join(sample.target, path)));
  const absent = CONTRACT_PATHS.filter((path) => !installed.includes(path));
  assert.deepEqual(installed, ['.claude/settings.json', 'scripts/lib/workflow-pin.mjs']);
  // A Herdr-only file, and this sample has Herdr off.
  assert.deepEqual(absent, ['scripts/lib/delivery-lane-contract.test.mjs']);
  const codexAbsent = CODEX_CONTRACT_PATHS.filter((path) => !existsSync(join(sample.target, path)));
  assert.deepEqual(codexAbsent, ['scripts/lib/delivery-lane-contract.test.mjs']);
  const codexInstalled = CODEX_CONTRACT_PATHS.filter((path) => !codexAbsent.includes(path));
  return { files: [...new Set([...installed, ...codexInstalled])], absent, codexAbsent };
}

// existing behaviour: edits a repeated init would refuse, then the contract files checked out again under the sample's line-ending conversion.
export function seedInstalledHazards(sample) {
  replaceOnce(join(sample.target, 'scripts/lib/board-config.mjs'), '"epic":"epic"', '"epic":"type: epic"');
  replaceOnce(join(sample.target, 'scripts/lib/doc-lint.mjs'), "'docs/', 'workflow/',", "'docs/', 'supabase/', 'workflow/',");
  runSampleGit(sample, 'add', '--all');
  const { files } = contractPaths(sample);
  for (const path of files) rmSync(join(sample.target, path));
  runSampleGit(sample, 'checkout', '--', ...files);
  for (const path of files) assert.ok(!readFileSync(join(sample.target, path)).includes(0x0d), `${path} holds a carriage return`);
}

// existing behaviour: the adopter documentation lint passes beside a customer folder.
export function assertHostileLint(sample) {
  const lint = runSample(sample, 'npm', ['run', 'lint:docs']);
  assert.equal(lint.status, 0, lint.diagnostic);
}

// existing behaviour: the installed drift check accepts CRLF checkouts of the installed contract files.
export async function assertHostileDrift(sample) {
  runSampleGit(sample, 'commit', '--quiet', '--no-verify', '-m', 'Hostile contract files');
  const commit = runSampleGit(sample, 'rev-parse', 'HEAD');
  const { files, absent, codexAbsent } = contractPaths(sample);
  const attributes = join(sample.target, '.git/info/attributes');
  mkdirSync(dirname(attributes), { recursive: true });
  writeFileSync(attributes, files.map((path) => `${path} text eol=crlf\n`).join(''));
  for (const path of files) rmSync(join(sample.target, path));
  runSampleGit(sample, 'checkout', '--', ...files);
  for (const path of files) assert.ok(readFileSync(join(sample.target, path)).includes('\r\n'), `${path} lacks CRLF`);
  const { workflowDrift } = await import(pathToFileURL(join(sample.target, 'scripts/lib/workflow-pin.mjs')).href);
  assert.deepEqual(workflowDrift({ cwd: sample.target, commit, root: sample.target }), absent);
  assert.deepEqual(workflowDrift({ cwd: sample.target, commit, root: sample.target, runtime: 'codex' }), codexAbsent);
  rmSync(attributes);
  for (const path of files) rmSync(join(sample.target, path));
  runSampleGit(sample, 'checkout', '--', ...files);
}

// Linux runs every profile's full child suite; a scoped platform runs one profile's and names each omission.
/** @type {Partial<Record<NodeJS.Platform, { label: string, profile: string }>>} */
const SCOPED_PLATFORMS = {
  win32: { label: 'Windows', profile: 'existing-manual' },
  darwin: { label: 'macOS', profile: 'both-greptile' },
};
export function omittedOn(name, platform = process.platform) {
  const scoped = SCOPED_PLATFORMS[platform];
  return scoped && scoped.profile !== name ? scoped.label : null;
}

// Child-suite titles whose outcome each profile reports, so every lane shows them ran.
const LANE_TITLES = new Set([
  '929 refuses unverifiable Codex Herdr bind callbacks',
  "a coordinated job bound to its project's repository publishes only where its origin carries that repository id",
  'a coordinated job bound to its project publishes only from its registered job checkout',
  "answer-menu writes only the named ask's answer and refuses a changed, answered or no longer waiting ask",
  "homeJobWorktrees lists a job worktree linked to its enrolled clone and leaves out a substitute clone's job worktree with the same branch and origin",
  'checks wait: origin, repository, identity and default-branch refusals stop before the reads they guard',
]);

// Sits under each installed lane's job limit (20 min on Linux and macOS, 30 on Windows) and above the slowest
// observed child suite, about 15 min on Windows.
const CHILD_SUITE_TIMEOUT_SECONDS = (process.platform === 'win32' ? 25 : 15) * 60;

export function assertInstalledSuite(t, sample, name, platform = process.platform, timeoutSeconds = CHILD_SUITE_TIMEOUT_SECONDS) {
  const pkg = JSON.parse(readFileSync(join(sample.target, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts['test:scripts'], 'node --test --test-concurrency=2 "scripts/lib/*.test.mjs"');
  const label = omittedOn(name, platform);
  if (label) {
    t.diagnostic(`installed profile ${name}: full child suite omitted on ${label}`);
    return;
  }
  runSampleGit(sample, 'add', '--all');
  const env = { ...sample.env, NODE_OPTIONS: `${sample.env.NODE_OPTIONS ?? ''} --test-reporter=tap`.trim() };
  // run-log puts its run folder under the inherited temporary folder, so a nested run-log would lengthen every child
  // temporary path by a folder name, past the socket and Windows path limits; beside the parent's folder the depth
  // stays as it was, and the inner run-log still ends and clears its own folder.
  const inherited = env.TMPDIR ?? env.TMP ?? env.TEMP ?? tmpdir();
  if (basename(inherited).startsWith('fabraik-run-')) Object.assign(env, { TMPDIR: dirname(inherited), TMP: dirname(inherited), TEMP: dirname(inherited) });
  const suite = runSample(sample, process.execPath, [join(SOURCE, 'src/scripts/run-log.mjs'), '--timeout', String(timeoutSeconds), 'installed', 'child', 'suite', '--', 'npm', 'run', 'test:scripts'], { env });
  assert.equal(suite.status, 0, suite.diagnostic);
  const counts = childSuiteCounts(suite.stdout, suite.diagnostic);
  t.diagnostic(`installed child suite ${name}: ${JSON.stringify(counts)}`);
  reportChildSuiteTimings(t, `installed child suite ${name}`, suite.stdout);
  const wanted = (title) => title.startsWith('cap lock: ') || LANE_TITLES.has(title);
  childSuiteOutcomes(suite.stdout, wanted).forEach(({ title, result }) => t.diagnostic(`installed child suite ${name} outcome: ${result} ${title}`));
  return suite.stdout;
}
