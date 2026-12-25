// Release upgrade proof from synthetic legacy distributions to the public candidate.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { MANIFEST_PATH, REGION_END, REGION_START, gitEnvironment, readManifest } from '../../src/scripts/lib/factory-sync.mjs';
import { sourcePath } from '../lib/factory-commit.mjs';
import { CANONICAL, quote } from '../lib/fabraik-release.mjs';
import { runCheck } from '../lib/fabraik-check.mjs';
import { runUpdate } from '../lib/fabraik-update.mjs';
import { STARTER_MARKER, starterPages } from '../lib/init-documents.mjs';
import {
  BOARD, HOSTILE_FILES, MANUAL, assertHostileLint, assertInstalledSuite, attestationReply, childSuiteOutcomes, releaseReplies, runSample,
  runSampleGit, sampleSandbox, snapshot,
} from './init-fixture.mjs';

const PUBLIC_CANONICAL = 'merzalimited/fabraik';
const PUBLIC_RELEASES = 'https://api.github.com/repos/merzalimited/fabraik/releases';
const CANDIDATE = 'v0.0.0-candidate';
const CUSTOMER_ORIGIN = 'https://github.com/octocat/widgets.git';
const REPO_VIEW = ['repo', 'view', '--json', 'id,nameWithOwner,defaultBranchRef', '--', CUSTOMER_ORIGIN];
const LANE_CONTRACT = 'scripts/lib/delivery-lane-contract.test.mjs';
const SHARED_EDIT = '.agents/skills/resume/SKILL.md';
const LANE_POLICY = '.agents/lane-policy.json';
const DOCS_SITE_WORKFLOW = '.github/workflows/docs-site-build.yml';
const NOTICE_ROOT = '.agents/licenses/fabraik/';
const NOTICE_PATHS = ['LICENSE', 'COPYRIGHT', 'prism-react-renderer-2.4.1.LICENSE', '.gitattributes'].map((file) => NOTICE_ROOT + file);
const CUSTOMER_NOTICES = {
  LICENSE: 'Adopter licence.\n',
  COPYRIGHT: 'Adopter copyright.\n',
  'PRIVATE-AGREEMENT.md': 'Adopter agreement.\n',
  '.gitattributes': '* text=auto eol=lf\n',
};
// The upgraded home's own sweep and follow-main tests on the captured Codex 0.177 records.
const HOME_SUITE_TITLES = [
  '443 a root update holds on a live Codex 0.177 job as Herdr prints it, working or done',
  '443 coordinator sweep keeps a merged enrolled Codex job\'s live working tab and retires its done one as Herdr prints them',
];
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

function gitIn(cwd, env, args, input) {
  const result = spawnSync('git', args, { cwd, env, input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  assert.equal(result.status, 0, `git ${args.join(' ')}\n${result.error ?? ''}${result.stderr}`);
  return result.stdout.trim();
}

// A repository borrowing the source's objects through alternates, with its own isolated Git configuration, so a
// release tree can be committed, built and checked out without touching the source checkout.
function scratchRepository(source, env) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'fabraik-upgrade-scratch-')));
  const path = join(root, 'repository');
  mkdirSync(path);
  const config = join(root, 'gitconfig');
  writeFileSync(config, '');
  const scratchEnv = {
    ...env, GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Upgrade fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
    GIT_COMMITTER_NAME: 'Upgrade fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  };
  gitIn(path, scratchEnv, ['init', '--quiet', '--initial-branch=main']);
  const common = gitIn(source, env, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  writeFileSync(join(path, '.git', 'objects', 'info', 'alternates'), `${join(common, 'objects')}\n`);
  // A shallow source's boundary commits name parents absent from its objects.
  if (existsSync(join(common, 'shallow'))) copyFileSync(join(common, 'shallow'), join(path, '.git', 'shallow'));
  return { root, path, env: scratchEnv, git: (args, input) => gitIn(path, scratchEnv, args, input) };
}

// Index rows giving each entry whose installed path the commit does not track its source's blob and mode.
function missingMirrors(scratch, commit, entries) {
  const tree = new Map(scratch.git(['ls-tree', '-r', '-z', commit]).split('\0').filter(Boolean).map((row) => {
    const tab = row.indexOf('\t');
    return [row.slice(tab + 1), row.slice(0, tab)];
  }));
  return entries.filter(({ path }) => !tree.has(path)).map(({ path }) => `${tree.get(sourcePath(path))}\t${path}\0`).join('');
}

// Pin one synthetic release tree without changing the caller's HEAD, worktree or index; files win over mirrors.
function releaseCommit(scratch, tag, sourceCommit, files, mirrors = '') {
  const notes = `---\n{\n  "fabraikRelease": {\n    "requiredSettings": [],\n    "decisions": [\n      "Review the tree under test."\n    ],\n    "adoptable": []\n  }\n}\n---\n\n# ${tag}\n`;
  const index = { ...scratch.env, GIT_INDEX_FILE: join(scratch.root, `index-${tag}`) };
  gitIn(scratch.path, index, ['read-tree', sourceCommit]);
  gitIn(scratch.path, index, ['update-index', '-z', '--index-info'], mirrors);
  for (const [path, text] of Object.entries({ ...files, [`docs/releases/${tag}.md`]: notes })) {
    const blob = scratch.git(['hash-object', '-w', '--stdin'], text);
    gitIn(scratch.path, index, ['update-index', '--add', '--cacheinfo', `100644,${blob},${path}`]);
  }
  return scratch.git(['commit-tree', '--no-gpg-sign', gitIn(scratch.path, index, ['write-tree']), '-m', `${tag} release asset`]);
}

/** The installed lane keeps a format 1 predecessor, so each upgrade crosses format 1 to format 2. @param {string} text */
function formatOne(text) {
  const payload = JSON.parse(text);
  delete payload.adoptable;
  payload.format = 1;
  return `${JSON.stringify(payload, null, 2)}\n`;
}

function releaseAsset(source, scratch, tag, commit) {
  const out = join(scratch.root, `${tag}.json`);
  const built = spawnSync(process.execPath, [join(source, 'scripts/release-asset.mjs'), tag, '--revision', commit, '--out', out], { cwd: scratch.path, env: scratch.env, encoding: 'utf8' });
  assert.equal(built.status, 0, `release asset ${tag}: ${built.stdout}${built.stderr}`);
  return readFileSync(out, 'utf8');
}

/**
 * The scratch repository and replies for one legacy predecessor and the public candidate built from source.
 * A recorded baseline is checked out and tagged locally so that its init proves the release.
 * @param {string} source @param {{ recorded: boolean }} options
 * @param {(remove: () => void) => void} onCleanup receives the scratch repository's removal as soon as it exists, so a later throw still removes it
 */
export function upgradeReleases(source, { recorded }, onCleanup) {
  const env = gitEnvironment();
  const scratch = scratchRepository(source, env);
  onCleanup(() => rmSync(scratch.root, { recursive: true, force: true }));
  const baseline = recorded ? 'v0.0.2-predecessor-fixture' : 'v0.0.1-oldest-fixture';
  const sourceCommit = gitIn(source, env, ['rev-parse', 'HEAD^{commit}']);
  const pinnedManifest = (commit) => JSON.parse(scratch.git(['show', `${commit}:${MANIFEST_PATH}`]));
  const { entries } = pinnedManifest(sourceCommit);
  // Make the Herdr-on updates replace the lane contract and enter the real delivery-state preflight.
  const legacyContract = `${scratch.git(['show', `${sourceCommit}:${sourcePath(LANE_CONTRACT)}`])}\n// Synthetic legacy delivery contract.\n`;
  // The immediate predecessor predates the notices. Keep the oldest fixture and candidate inventory intact.
  const legacyEntries = entries.filter(({ path }) => !recorded || !NOTICE_PATHS.includes(path))
    .map((entry) => entry.path === LANE_CONTRACT ? { ...entry, sha256: digest(legacyContract) } : entry);
  // Old releases ran from root mirrors, so the baseline holds them all; the candidate ships what the source commit tracks.
  const baselineCommit = releaseCommit(scratch, baseline, sourceCommit, {
    [MANIFEST_PATH]: JSON.stringify({ canonical: CANONICAL, entries: legacyEntries }),
    [LANE_CONTRACT]: legacyContract,
    [sourcePath(LANE_CONTRACT)]: legacyContract,
  }, missingMirrors(scratch, sourceCommit, entries));
  const candidateCommit = releaseCommit(scratch, CANDIDATE, sourceCommit, {
    [MANIFEST_PATH]: JSON.stringify({ canonical: PUBLIC_CANONICAL, entries }),
  });
  const baselineBytes = formatOne(releaseAsset(source, scratch, baseline, baselineCommit));
  const candidateBytes = releaseAsset(source, scratch, CANDIDATE, candidateCommit);
  const replies = releaseReplies([
    { canonical: CANONICAL, tag: baseline, commit: baselineCommit, bytes: baselineBytes },
    { canonical: PUBLIC_CANONICAL, tag: CANDIDATE, commit: candidateCommit, bytes: candidateBytes },
  ]);
  const candidateMetadata = replies.publicFetch[`${PUBLIC_RELEASES}/tags/${CANDIDATE}`].body;
  replies.publicFetch[`${PUBLIC_RELEASES}?per_page=100&page=1`] = { body: `[${candidateMetadata}]` };
  if (recorded) {
    scratch.git(['update-ref', 'refs/heads/main', baselineCommit]);
    scratch.git(['reset', '--quiet', '--hard']);
    scratch.git(['tag', baseline, 'HEAD']);
  }
  return {
    baseline, baselineCommit, candidateCommit, recorded, source, scratch, replies,
    baselineManifest: pinnedManifest(baselineCommit),
    candidateManifest: pinnedManifest(candidateCommit),
    baselineReceipt: { tag: baseline, id: 10, assetId: 100, digest: `sha256:${digest(baselineBytes)}` },
    candidateReceipt: { tag: CANDIDATE, id: 11, assetId: 101, digest: `sha256:${digest(candidateBytes)}` },
  };
}

/**
 * Runs `fn` with `process.env` replaced by the sample's environment, so the in-process updater, check and installed
 * modules run Git under the sample's isolated configuration; the outer environment is restored afterwards.
 * @template T @param {{ env: NodeJS.ProcessEnv }} sample @param {() => T | Promise<T>} fn @returns {Promise<T>}
 */
export async function withSampleEnv(sample, fn) {
  const outer = { ...process.env };
  const replace = (values) => {
    for (const key of Object.keys(process.env)) delete process.env[key];
    Object.assign(process.env, values);
  };
  replace(sample.env);
  try {
    return await fn();
  } finally {
    replace(outer);
  }
}

// The gh boundary of the in-process updater and check: the release replies, their attestations and the customer origin's lookup only.
function releaseExec({ gh: replies, attested }) {
  return (args) => {
    if (args[0] === 'release') return attestationReply(args, attested);
    if (args[0] === 'api' && Object.hasOwn(replies, args[1])) return replies[args[1]];
    if (isDeepStrictEqual(args, REPO_VIEW)) return '{"id":"R_kgDOwidgets","nameWithOwner":"octocat/widgets","defaultBranchRef":{"name":"main"}}';
    throw new Error(`unexpected gh call: ${JSON.stringify(args)}`);
  };
}

// Empty delivery state of the sample's own: three private folders inside its home, which Windows requires of them as
// the user profile and the sample's own cleanup removes, and process readers that see no process.
function emptyDeliveryState(sample) {
  const accountHome = realpathSync(mkdtempSync(join(sample.env.HOME, 'account-')));
  const absent = () => { throw Object.assign(new Error('no such fixture process'), { code: 'ESRCH' }); };
  return {
    accountHome,
    lockRoot: realpathSync(mkdtempSync(join(accountHome, 'lanes-'))),
    watchStateDir: realpathSync(mkdtempSync(join(accountHome, 'watch-'))),
    readProcessTable: () => [], readProcessStart: absent, signalProcess: absent,
  };
}

const write = (root, path, text) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};

/**
 * A committed installation of the release `releases` publishes, made by that release's own init with customer files
 * and completed as an adopter would, its origin the customer's GitHub repository.
 * @param {import('node:test').TestContext} t
 * @param {{ name: string, releases: ReturnType<typeof upgradeReleases>, herdr: boolean, docsSite?: string, home: boolean, notices?: boolean }} kase
 */
export function installBaseline(t, kase) {
  const { releases } = kase;
  const sample = sampleSandbox(t, kase.name, { hostile: false, replies: releases.replies });
  const { root, target } = sample;
  const clone = join(target, 'projects', 'widgets');
  if (kase.home) {
    write(target, '.gitignore', '/projects/\n');
    mkdirSync(clone, { recursive: true });
    runSampleGit(sample, 'init', '--quiet', clone);
    runSampleGit(sample, '-C', clone, 'remote', 'add', 'origin', CUSTOMER_ORIGIN);
    write(target, '.agents/home-projects.json', JSON.stringify({ projects: [{ name: 'widgets', path: clone, repository: 'octocat/widgets', repositoryId: 'R_kgDOwidgets', board: { tracker: 'github', owner: 'octocat', project: 17 }, coordinated: true }] }));
  } else {
    write(target, 'AGENTS.md', MANUAL);
    for (const [path, text] of Object.entries(HOSTILE_FILES)) if (path !== '.agents/home-projects.json') write(target, path, text);
    write(target, '.codex/config.toml', 'approval_policy = "on-request"\n');
  }
  if (kase.notices) {
    for (const [path, text] of Object.entries(CUSTOMER_NOTICES)) write(target, path, text);
  }
  const answersPath = join(root, 'answers.json');
  writeFileSync(answersPath, JSON.stringify({
    version: 1, runtimes: ['claude', 'codex'], crossFamilyReview: true, greptile: false, board: BOARD,
    userInterface: false, webInterface: false, codingStandards: 'starter', testingStrategy: 'starter',
    herdr: kase.herdr, docsSite: kase.docsSite ?? 'off', ...(kase.home ? { directDocs: false } : {}),
  }));

  let distribution = releases.scratch.path;
  if (!releases.recorded) {
    // A copy with no Git history, so the old init writes no release record, as installs of that era hold none.
    distribution = join(root, 'distribution');
    const index = { ...releases.scratch.env, GIT_INDEX_FILE: join(root, 'distribution-index') };
    gitIn(releases.scratch.path, index, ['read-tree', releases.baselineCommit]);
    gitIn(releases.scratch.path, index, ['checkout-index', '--all', `--prefix=${distribution}/`]);
  }
  const init = runSample(sample, process.execPath, [join(distribution, 'scripts/fabraik.mjs'), 'init', '--target', target, '--answers', answersPath, '--yes'], { env: sample.initEnv });
  assert.equal(init.status, 0, init.diagnostic);

  for (const path of starterPages(target)) {
    const full = join(target, path);
    writeFileSync(full, readFileSync(full, 'utf8').split('\n').filter((line) => line !== STARTER_MARKER).join('\n'));
  }
  runSampleGit(sample, 'add', '--all');
  runSampleGit(sample, 'commit', '--quiet', '--no-verify', '-m', 'Install the baseline release');
  runSampleGit(sample, 'remote', 'set-url', 'origin', CUSTOMER_ORIGIN);
  return { ...sample, clone };
}

// The files of root outside .git/, which Git's own reads may refresh.
const treeFiles = (root) => Object.fromEntries(Object.entries(snapshot(root, { withGit: false })).filter(([path]) => !path.endsWith('/')));
// Those files outside the manifest and every path in `managed`.
const customerFiles = (root, managed) => Object.fromEntries(Object.entries(treeFiles(root))
  .filter(([path]) => path !== MANIFEST_PATH && !managed.has(path)));

function manualOutside(text) {
  const lines = text.split('\n');
  return { before: lines.slice(0, lines.indexOf(REGION_START)), after: lines.slice(lines.indexOf(REGION_END) + 1) };
}

/**
 * Installs the case's baseline, updates it in process to the candidate and holds the result to the release upgrade
 * contract: the recorded release, unchanged customer files, the settings' documentation site layout, a healthy check,
 * the installed pins and lint, and a refused later update over an edited shared file.
 * @param {import('node:test').TestContext} t
 * @param {{ name: string, releases: ReturnType<typeof upgradeReleases>, herdr: boolean, docsSite?: string, home: boolean, suite: boolean, contaminate?: boolean, notices?: boolean }} kase
 */
export async function assertReleaseUpgrade(t, kase) {
  const { releases } = kase;
  if (kase.contaminate) {
    // Isolation witness: Git under the outer environment ignores every path, so an affected path reads as ignored.
    const folder = realpathSync(mkdtempSync(join(tmpdir(), 'fabraik-upgrade-contamination-')));
    const excludes = join(folder, 'excludes').replace(/\\/g, '/');
    writeFileSync(excludes, '*\n');
    writeFileSync(join(folder, 'gitconfig'), `[core]\n\texcludesFile = "${excludes}"\n`);
    const saved = process.env.GIT_CONFIG_GLOBAL;
    process.env.GIT_CONFIG_GLOBAL = join(folder, 'gitconfig');
    t.after(() => {
      if (saved === undefined) delete process.env.GIT_CONFIG_GLOBAL;
      else process.env.GIT_CONFIG_GLOBAL = saved;
      rmSync(folder, { recursive: true, force: true });
    });
  }
  t.diagnostic(JSON.stringify({ baseline: releases.baseline, baselineCommit: releases.baselineCommit, candidate: CANDIDATE, candidateCommit: releases.candidateCommit, recorded: releases.recorded }));
  const noticeEntries = kase.notices ? NOTICE_PATHS.map((path) => {
    const entry = releases.candidateManifest.entries.find((entry) => entry.path === path);
    assert.ok(entry, `missing candidate notice manifest entry: ${path}`);
    return entry;
  }) : [];
  const sample = installBaseline(t, kase);
  const { target } = sample;
  const exec = t.mock.fn(releaseExec(releases.replies));
  const publicFetch = t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = String(input);
    assert.equal(options?.method, 'GET', url);
    assert.ok(Object.hasOwn(releases.replies.publicFetch, url), `unexpected fetch invocation: ${url}`);
    return new Response(releases.replies.publicFetch[url].body);
  });
  const candidatePaths = [`/tags/${CANDIDATE}`, '/assets/101'];
  const assertPublicRequests = (paths) => {
    assert.deepEqual(publicFetch.mock.calls.map(({ arguments: [url] }) => url), paths.map((path) => PUBLIC_RELEASES + path));
    publicFetch.mock.resetCalls();
  };
  const deliveryState = emptyDeliveryState(sample);
  const lines = [];
  const log = (line) => lines.push(line);

  const baselineManifest = readManifest(target);
  assert.deepEqual({ canonical: baselineManifest.canonical, entries: baselineManifest.entries }, releases.baselineManifest);
  assert.deepEqual(baselineManifest.release, releases.recorded ? releases.baselineReceipt : undefined);
  const settings = JSON.parse(readFileSync(join(target, '.agents/factory-settings.json'), 'utf8'));
  assert.equal(settings.herdr, kase.herdr);
  assert.equal(settings.docsSite ?? 'off', kase.docsSite ?? 'off');

  const managed = new Set([...releases.baselineManifest.entries, ...releases.candidateManifest.entries].map(({ path }) => path));
  const before = customerFiles(target, managed);
  const git = (...args) => runSampleGit(sample, ...args);
  const customerIndex = () => git('ls-files', '--stage', '--', ...Object.keys(before));
  const indexedBefore = customerIndex();
  const manual = readFileSync(join(target, 'AGENTS.md'), 'utf8');
  const updateOptions = { target, source: releases.source, canonical: releases.candidateManifest.canonical, tag: CANDIDATE, exec, log, deliveryState };
  if (kase.notices) {
    for (const path of NOTICE_PATHS) {
      assert.ok(!baselineManifest.entries.some((entry) => entry.path === path), `predecessor already lists ${path}`);
      assert.ok(!existsSync(join(target, path)), `predecessor already installed ${path}`);
    }
    const occupied = NOTICE_ROOT + 'LICENSE';
    write(target, occupied, 'Adopter bytes at the new notice path.\n');
    assert.equal(git('ls-files', '--stage', '--', occupied), '', 'the occupant is untracked');
    const occupiedFiles = treeFiles(target);
    const occupiedIndex = git('ls-files', '--stage');
    assert.equal(await withSampleEnv(sample, () => runUpdate(updateOptions)), 1, lines.join('\n'));
    const refusal = lines.join('\n');
    assert.match(refusal, /\.agents\/licenses\/fabraik\/LICENSE: new path is occupied/);
    assert.match(refusal, /nothing was written to the installed workflow/);
    assertPublicRequests(candidatePaths);
    assert.deepEqual(treeFiles(target), occupiedFiles);
    assert.equal(git('ls-files', '--stage'), occupiedIndex);
    rmSync(join(target, occupied));
    lines.length = 0;
  }
  const update = await withSampleEnv(sample, () => runUpdate({
    ...updateOptions, from: releases.recorded ? undefined : releases.baseline,
  }));
  assert.equal(update, 0, lines.join('\n'));
  assertPublicRequests(candidatePaths);
  // A move between repositories crosses no catalog, so the list is unavailable and only the candidate's own list follows.
  assert.deepEqual(lines.filter((line) => line.startsWith('adopt:')), [
    `adopt: unavailable (${quote(`the installed release is on ${CANONICAL} and the new one on ${PUBLIC_CANONICAL}`)}); read the notes of each release in between`,
    `adopt: ${CANDIDATE}: none`,
  ], lines.join('\n'));
  assert.equal(exec.mock.calls.some(({ arguments: [args] }) => isDeepStrictEqual(args, REPO_VIEW)), kase.herdr);
  const upgraded = readManifest(target);
  assert.deepEqual(upgraded.release, releases.candidateReceipt);
  assert.deepEqual({ canonical: upgraded.canonical, entries: upgraded.entries }, releases.candidateManifest);
  const after = customerFiles(target, managed);
  if (kase.home) {
    assert.ok(Object.hasOwn(after, LANE_POLICY), 'the update writes the absent Home lane policy');
    delete after[LANE_POLICY];
  }
  assert.deepEqual(after, before);
  assert.equal(customerIndex(), indexedBefore);
  assert.deepEqual(manualOutside(readFileSync(join(target, 'AGENTS.md'), 'utf8')), manualOutside(manual));

  if (kase.notices) {
    const { path: scratch, env } = releases.scratch;
    for (const { path, sha256 } of noticeEntries) {
      const bytes = readFileSync(join(target, path));
      assert.equal(digest(bytes), sha256, path);
      const canonical = execFileSync('git', ['show', `${releases.candidateCommit}:${sourcePath(path)}`], { cwd: scratch, env });
      assert.deepEqual(bytes, canonical, path);
    }
    for (const [path, text] of Object.entries(CUSTOMER_NOTICES)) assert.deepEqual(readFileSync(join(target, path)), Buffer.from(text), path);
  }

  const site = kase.docsSite ?? 'off';
  assert.equal(existsSync(join(target, 'docs-site')), site !== 'off', 'docs-site/');
  if (site !== 'off') assert.ok(existsSync(join(target, 'docs-site/build.mjs')), 'docs-site/build.mjs');
  assert.equal(existsSync(join(target, DOCS_SITE_WORKFLOW)), site === 'online', DOCS_SITE_WORKFLOW);

  if (kase.home) {
    const { localHomeProject } = await import(pathToFileURL(join(target, 'scripts/lib/home-project.mjs')).href);
    const project = await withSampleEnv(sample, () => localHomeProject({ home: target, name: 'widgets' }));
    assert.equal(project.root, realpathSync(sample.clone));
    assert.equal(project.repository, 'octocat/widgets');
    assert.equal(project.repositoryId, 'R_kgDOwidgets');
    const gh = (args) => {
      assert.deepEqual(args, ['api', 'users/octocat', '--jq', '.type']);
      return 'Organization';
    };
    assert.deepEqual(project.readBoard(gh), { owner: 'octocat', ownerType: 'organization', project: 17, repository: 'widgets' });
  }

  runSampleGit(sample, 'add', '--all');
  runSampleGit(sample, 'commit', '--quiet', '--no-verify', '-m', 'Update to the candidate release');
  lines.length = 0;
  assert.equal(await withSampleEnv(sample, () => runCheck({ target, exec, log })), 0, lines.join('\n'));
  assertPublicRequests([...candidatePaths, '?per_page=100&page=1']);
  const commit = runSampleGit(sample, 'rev-parse', 'HEAD');
  const { workflowDrift } = await import(pathToFileURL(join(target, 'scripts/lib/workflow-pin.mjs')).href);
  assert.deepEqual(await withSampleEnv(sample, () => workflowDrift({ cwd: target, commit, root: target })),
    kase.herdr ? [] : ['scripts/lib/delivery-lane-contract.test.mjs']);
  assert.deepEqual(await withSampleEnv(sample, () => workflowDrift({ cwd: target, commit, root: target, runtime: 'codex' })),
    kase.herdr ? [] : ['scripts/lib/delivery-lane-contract.test.mjs']);

  assertHostileLint(sample);

  writeFileSync(join(target, SHARED_EDIT), `${readFileSync(join(target, SHARED_EDIT), 'utf8')}Customer edit.\n`);
  runSampleGit(sample, 'commit', '--quiet', '--no-verify', '--all', '-m', 'Edit a shared file');
  const edited = treeFiles(target);
  const editedIndex = git('ls-files', '--stage');
  const head = git('rev-parse', 'HEAD');
  lines.length = 0;
  const refused = await withSampleEnv(sample, () => runUpdate(updateOptions));
  assert.equal(refused, 1, lines.join('\n'));
  assertPublicRequests([...candidatePaths, ...candidatePaths]);
  assert.match(lines.join('\n'), /edited shared bytes/);
  assert.match(lines.join('\n'), /nothing was written to the installed workflow/);
  assert.ok(lines.join('\n').includes(SHARED_EDIT), lines.join('\n'));
  assert.deepEqual(treeFiles(target), edited);
  assert.equal(git('ls-files', '--stage'), editedIndex);
  assert.equal(git('rev-parse', 'HEAD'), head);
  runSampleGit(sample, 'reset', '--quiet', '--hard', 'HEAD~1');

  if (kase.suite) {
    const stdout = assertInstalledSuite(t, sample, kase.name);
    if (kase.home && stdout !== undefined) {
      const outcomes = childSuiteOutcomes(stdout, (title) => HOME_SUITE_TITLES.includes(title)).sort((a, b) => a.title.localeCompare(b.title));
      assert.deepEqual(outcomes, [...HOME_SUITE_TITLES].sort().map((title) => ({ title, result: 'pass' })));
    }
  }
}
