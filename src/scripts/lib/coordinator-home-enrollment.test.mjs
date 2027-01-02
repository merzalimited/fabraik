// coordinator-home-enrollment.test.mjs: the Home enrollment check, its Herdr warnings, the card kinds a project declares, the worker check and worker preparation.
// Fixtures shared with the other coordinator test files are in coordinator-fixtures.mjs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendFileSync, chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { deflateSync } from 'node:zlib';
import { KIND_LABELS } from './board-config.mjs';
import { classifyJob } from './closeout-cleanup.mjs';
import * as coordinatorModule from './coordinator.mjs';
import { gitEnvironment } from './factory-sync.mjs';
import { writeProgramPreload } from './fake-gh.mjs';
import { readSettingsHeader } from './runtimes.mjs';
import { secureHomeGit } from './worker-home.mjs';
import * as workerHomeModule from './worker-home.mjs';
import { prepareWorkerJob } from './worker-preparation.mjs';
import { CAP_LOCK_URL, OFF_LINUX, OID, settingsText, gitFor, space, withCoordinator, committedRoot, keptLabels, keptTerminal, pinGit, WORKFLOW_CAPABILITIES,
  BOUND_CAPABILITIES, liveRecord, wireFixture, WIRE_COORDINATOR_GET, ENROLLED_OWNER, HOME_KIND_LABELS, homeListing, projectFolder, writeHomeList,
  NO_TERMINALS, NO_EXTENSIONLESS_FAKES, issue, codexExecutable, CODEX_PREFLIGHT_FIXTURE, codex, nativeArgv, addKept, launchesReplacement, resumeOptions, workflowLabels, KEPT_SESSION, enrolledRepository, enrolledHome, homeJobFixture,
  changingCalls, enrolledIssue, enrolledBoardPage, TYPE_EPIC_LABELS, WAKE_PARENT, wakeCoordinatorTab, writable, forwardWatcherRecord, reconciliationFile, wakeHash } from './coordinator-fixtures.mjs';

// The repository ID GitHub gives the enrollment candidate's origin.
const CANDIDATE_ID = 'R_kgDOCandidate';

// A Home and product that both turn Herdr on, with the entry recording the candidate's repository ID.
/** @type {EnrollmentHome} */
const ENROLLED_HOME = { herdr: true, productHerdr: true, repositoryId: CANDIDATE_ID, cardKinds: { labels: HOME_KIND_LABELS } };

/** @typedef {{ herdr: boolean, productHerdr: boolean, name?: string, folder?: string, slug?: string, repositoryId?: string, cardKinds?: object }} EnrollmentHome */
// With `home`, the Home's fetched main sets `herdr` and names `mainRuntimes`, Claude Code unless given, the product's GitHub main
// sets `productHerdr`, and
// the entry `name`, candidate unless given, records `repositoryId` and `cardKinds` where given, for the clone of `<owner>/<slug>` at the Home's
// projects/<folder>, the name and slug unless given. `productConfig` is the source of the clone's scripts/lib/board-config.mjs,
// none unless given, `fetchedKinds` the card-kinds file committed on the clone's fetched main, none unless given, and
// `ownerType` is the account type GitHub gives the board's owner, User unless given.
/** @param {{ listBoardProject?: number, boardClosed?: boolean, mainRuntimes?: string[], rewriteOrigin?: boolean, unreadableInventory?: 'herdr-app' | 'hc', home?: EnrollmentHome, productConfig?: string, fetchedKinds?: string, ownerType?: 'User' | 'Organization' }} [overrides] */
function enrollmentFixture(t, blocked = false, overrides = {}) {
  const { listBoardProject = 8, boardClosed, mainRuntimes, rewriteOrigin = false, unreadableInventory, home, productConfig, fetchedKinds, ownerType = 'User' } = overrides;
  const ownerKey = ownerType.toLowerCase();
  const name = home?.name ?? 'candidate';
  const folder = home ? home.folder ?? name : 'candidate.name';
  const slug = home?.slug ?? folder;
  const repository = `${ENROLLED_OWNER}/${slug}`;
  const board = { tracker: 'github', owner: ENROLLED_OWNER, project: 8 };
  const otherFolder = 'CANDIDATE-NAME';
  const cloneOf = (homeRoot) => (home ? join(homeRoot, 'projects', folder) : join(dirname(homeRoot), folder));
  const { root, calls, run, fake, git } = wireFixture(t, {
    projects: blocked ? [...(home ? [] : [folder]), otherFolder] : home ? [] : [folder], useRealGit: true, privateCommands: true, recordGitCwd: Boolean(home),
    listing: (_name, homeRoot) => ({ spaces: unreadableInventory === 'herdr-app' ? null : blocked ? [] : [withCoordinator(
      space('spcandidate', 'Candidate', [['tbjob5', 'job 5']], null, cloneOf(homeRoot)), ['t10'])] }),
  });
  const clone = cloneOf(root);
  if (home) {
    committedRoot(clone, git);
    git(clone, 'remote', 'add', 'origin', `https://github.com/${repository}.git`);
    mkdirSync(join(root, '.agents'), { recursive: true });
    writeFileSync(join(root, '.agents', 'factory-settings.json'), settingsText({ herdr: home.herdr, runtimes: mainRuntimes ?? ['claude'] }));
    git(root, 'add', '.agents/factory-settings.json');
    git(root, 'commit', '-m', 'Home settings');
    git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    if (productConfig !== undefined) {
      mkdirSync(join(clone, 'scripts', 'lib'), { recursive: true });
      writeFileSync(join(clone, 'scripts', 'lib', 'board-config.mjs'), productConfig);
    }
    if (fetchedKinds !== undefined) commitFetchedKinds(clone, fetchedKinds);
  }
  const listPath = join(root, '.agents', 'home-projects.json');
  const projects = [{ name, path: clone, repository, board: { ...board, project: listBoardProject }, coordinated: false,
    ...(home?.repositoryId === undefined ? {} : { repositoryId: home.repositoryId }),
    ...(home?.cardKinds === undefined ? {} : { cardKinds: home.cardKinds }) }];
  const otherOrigin = `https://github.com/${ENROLLED_OWNER}/other-repository.git`;
  if (blocked) {
    projects.push({ name: 'other', path: join(dirname(root), otherFolder), repository: `${ENROLLED_OWNER}/${otherFolder}`,
      board: { ...board, project: 9 }, coordinated: true });
    git(clone, 'remote', 'set-url', 'origin', otherOrigin);
  }
  if (rewriteOrigin) {
    const storedOrigin = git(clone, 'config', '--get', 'remote.origin.url');
    git(clone, 'config', '--local', `url.${otherOrigin}.insteadOf`, storedOrigin);
  }
  mkdirSync(dirname(listPath), { recursive: true });
  const list = JSON.stringify({ projects });
  writeFileSync(listPath, list);

  const { id, closed, fields } = enrolledBoardPage([]).data.user.projectV2;
  if (blocked) {
    const replaced = fields.nodes.find(({ name }) => name === 'Status')?.options?.find(({ name }) => name === 'Ready');
    assert.ok(replaced, 'the board fixture has a Ready status to replace');
    replaced.name = 'Ready for enrollment';
  }
  const boardReply = { data: { [ownerKey]: { login: board.owner, projectV2: { id, number: board.project, closed: boardClosed ?? closed, fields } } } };
  const settings = settingsText({ herdr: home ? home.productHerdr : !blocked, ...(mainRuntimes ? { runtimes: mainRuntimes } : {}) });
  fake('gh', `
const argValue = (...flags) => args.find((arg, index) => flags.includes(args[index - 1]))
  ?? args.find((arg) => flags.some((flag) => arg.startsWith(flag + '=')))?.split(/=(.*)/s)[1];
const method = argValue('-X', '--method');
const query = args.find((arg) => arg.startsWith('query='))?.slice(6) ?? '';
const endpoint = args.find((arg) => /^(?:\\/?repos\\/|https:\\/\\/api\\.github\\.com\\/repos\\/)/.test(arg));
const url = endpoint && new URL(endpoint, 'https://api.github.com/');
const say = (read, text) => { record({ read }); process.stdout.write(text); };
if (args[0] === 'api' && (!method || method === 'GET')
    && url?.pathname === '/repos/${repository}/contents/.agents/factory-settings.json'
    && (url.searchParams.get('ref') === 'main' || (method === 'GET' && args.includes('ref=main')))) {
  const accept = argValue('-H', '--header');
  const select = argValue('-q', '--jq');
  const settings = ${JSON.stringify(settings)};
  const content = Buffer.from(settings).toString('base64');
  say('settings', accept?.includes('raw') || select?.includes('@base64d') ? settings
    : select === '.content' ? content : JSON.stringify({ encoding: 'base64', content }));
} else if (args.slice(0, 6).join(' ') === ${JSON.stringify(`repo view --json id,nameWithOwner,defaultBranchRef -- https://github.com/${repository}.git`)}) {
  say('repository id', ${JSON.stringify(JSON.stringify({ id: CANDIDATE_ID, nameWithOwner: repository, defaultBranchRef: { name: 'main' } }))});
} else if (args[0] === 'api' && args.includes('users/${board.owner}') && (!method || method === 'GET')) {
  say('owner', argValue('-q', '--jq') === '.type' ? '${ownerType}' : JSON.stringify({ type: '${ownerType}' }));
} else if (args[0] === 'api' && args.includes('graphql') && (!method || method === 'POST')
    && !/\\b(?:mutation|items)\\b/.test(query) && /\\bfields\\s*\\(/.test(query)
    && /\\b${ownerKey}\\s*\\(\\s*login\\s*:\\s*"${board.owner}"/.test(query)
    && /\\bprojectV2\\s*\\(\\s*number\\s*:\\s*${board.project}\\s*\\)/.test(query)) {
  say('board fields', ${JSON.stringify(JSON.stringify(boardReply))});
} else {
  process.stderr.write('unexpected GitHub request in enrollment fixture');
  process.exitCode = 1;
}`);
  fake('claude', `
if (args.length !== 1 || args[0] !== '--version') process.exit(1);
${blocked ? "process.stderr.write('Claude version probe failed\\n'); process.exitCode = 9;" : "process.stdout.write('2.1.0 (Claude Code)\\n');"}`);

  const retained = keptTerminal('t15', 5, 'finished', {
    ...keptLabels(5), 'fabraik.space': 'spcandidate', 'herdr.space': 'spcandidate',
    'fabraik.runtime': 'codex', 'fabraik.stopped': 'overload',
  });
  const terminals = [{ ...retained.entry, agent: 'codex', cwd: clone }];
  fake('hc', `
if (${unreadableInventory === 'hc'} && args[0] === 'get') process.exit(1);
if (args[0] === 'ls') process.stdout.write(args.includes('--all') ? ${JSON.stringify(JSON.stringify({
    ...JSON.parse(NO_TERMINALS), terminals: blocked ? [] : terminals,
  }))} : ${JSON.stringify(NO_TERMINALS)});
else if (args[0] === 'get' && args.includes('t10')) process.stdout.write(${JSON.stringify(JSON.stringify({
    ...liveRecord(), address: 't10', cwd: clone,
  }))});
else if (args[0] === 'get' && args.includes('t15')) process.stdout.write(${JSON.stringify(JSON.stringify({
    ...retained.record, cwd: clone, argv: ['codex'], status: { app: 'codex', state: 'done' },
  }))});
else process.exitCode = 1;`);

  const gitState = () => [root, ...projects.map(({ path }) => path)].map((path) => [
    git(path, 'rev-parse', 'HEAD'), git(path, 'show-ref'), git(path, 'status', '--porcelain=v1', '--untracked-files=all'),
    readFileSync(join(path, '.git', 'config'), 'utf8'),
  ]);
  const before = gitState();
  return (status) => {
    const fixtureSecret = 'enrollment-fixture-secret';
    const result = run(['check-enrollment', '--project', name], { GH_TOKEN: fixtureSecret, CLAUDE_CODE_OAUTH_TOKEN: fixtureSecret });
    const said = result.stdout + result.stderr;
    assert.equal(said.includes(fixtureSecret), false, 'enrollment output does not expose credentials');
    assert.equal(result.status, status, said);
    assert.equal(readFileSync(listPath, 'utf8'), list);
    assert.deepEqual(gitState(), before);
    const history = calls();
    const reads = history.flatMap(({ read }) => read ? [read] : []);
    if (listBoardProject === 0) {
      assert.deepEqual(history.filter(({ tool }) => ['gh', 'herdr-app', 'hc'].includes(tool)), [], 'an invalid list prevents GitHub and Herdr reads');
    } else if (home) {
      assert.ok(!reads.includes('settings') && reads.includes('board fields'), 'reads no settings from GitHub and the listed board fields');
      // Where each Git call runs, after its leading -C, -c and --no-optional-locks options, and its verb.
      const homeReads = history.filter(({ tool }) => tool === 'git').filter(({ args, cwd }) => {
        let at = cwd;
        let gitArgs = args;
        while (['-C', '-c', '--no-optional-locks'].includes(gitArgs[0])) {
          if (gitArgs[0] === '-C') at = gitArgs[1];
          gitArgs = gitArgs.slice(gitArgs[0] === '--no-optional-locks' ? 1 : 2);
        }
        return at === root && ['show', 'cat-file'].includes(gitArgs[0]);
      });
      assert.notEqual(homeReads.length, 0, 'the Home\'s main is read by a local show or cat-file');
    } else {
      assert.ok(reads.includes('settings') && reads.includes('board fields'), 'reads the listed repository at main and the listed board fields');
    }
    assert.equal(history.filter(({ tool }) => tool === 'gh').length, reads.length, 'GitHub receives only enrollment reads');
    if (mainRuntimes) assert.deepEqual(reads.sort(), ['board fields', 'owner', home ? 'repository id' : 'settings']);
    assert.deepEqual(history.filter(({ tool }) => tool === 'claude').map(({ args }) => args), [['--version']]);
    for (const { tool, args } of history) {
      if (tool === 'git') {
        let gitArgs = args;
        while (['-C', '-c', '--no-optional-locks'].includes(gitArgs[0])) {
          gitArgs = gitArgs.slice(gitArgs[0] === '--no-optional-locks' ? 1 : 2);
        }
        const [verb, operation] = gitArgs;
        assert.ok(['rev-parse', 'status', 'show', 'show-ref', 'ls-tree', 'for-each-ref', 'cat-file'].includes(verb)
          || (verb === 'config' && ['--get', '--get-all', 'get'].includes(operation))
          || (verb === 'remote' && ['get-url', '-v', '--verbose'].includes(operation))
          || (verb === 'worktree' && operation === 'list'), `unexpected Git call: ${args.join(' ')}`);
      }
      if (tool === 'herdr-app') assert.equal(args[0], 'ls');
      if (tool === 'hc') assert.ok(['ls', 'get'].includes(args[0]), `unexpected Herdr call: ${args.join(' ')}`);
    }
    return said;
  };
}

// new behaviour
test('Home enrollment passes with both read-only Herdr warnings', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const said = enrollmentFixture(t, false, { home: ENROLLED_HOME })(0);
  for (const result of [/^PASS Home list entry\b/m, /^PASS Clone origin\b/m, /^PASS Claude Code\b/m,
    /^PASS Main Herdr setting\b/m, /^PASS Board schema\b/m, /^PASS Folder key\b/m]) assert.match(said, result);
  const warnings = said.match(/^WARN\b.*$/gm) ?? [];
  assert.equal(warnings.length, 2, said);
  assert.ok(warnings.some((line) => /\bCoordinator\b/.test(line)), said);
  assert.ok(warnings.some((line) => /\bretained Codex job\b/i.test(line)), said);
});

// new behaviour: the Home, not the product, decides Herdr; a launch needs the clone at the Home's projects/<name> under a
// portable name; and the entry must record the repository ID GitHub gives its origin, which enrollment prints to record.
test("ANTI-REGRESSION: Home enrollment reads Herdr from the Home's main, refuses a clone outside projects/<name> or a non-portable name, and prints the origin's repositoryId for a legacy or mismatched entry", { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const failures = (said) => said.match(/^FAIL [^.]+(?=\.)/gm);
  const recorded = { repositoryId: CANDIDATE_ID, cardKinds: { labels: HOME_KIND_LABELS } };

  const homeOn = enrollmentFixture(t, false, { home: { herdr: true, productHerdr: false, ...recorded } })(0);
  for (const result of [/^PASS Main Herdr setting\b/m, /^PASS Repository ID\b/m, /^PASS Folder key\b/m]) assert.match(homeOn, result);
  const homeOff = enrollmentFixture(t, false, { home: { herdr: false, productHerdr: true, ...recorded } })(1);
  assert.deepEqual(failures(homeOff), ['FAIL Main Herdr setting'], homeOff);

  const service = enrollmentFixture(t, false, { home: { herdr: true, productHerdr: true, folder: 'candidate-service', ...recorded } })(1);
  assert.deepEqual(failures(service), ['FAIL Folder key'], service);
  const spaced = enrollmentFixture(t, false, { home: { herdr: true, productHerdr: true, name: 'Example Project', slug: 'example-project', ...recorded } })(1);
  assert.deepEqual(failures(spaced), ['FAIL Folder key'], spaced);

  for (const [row, home] of /** @type {[string, EnrollmentHome][]} */ ([
    ['a legacy entry', { herdr: true, productHerdr: true, cardKinds: { labels: HOME_KIND_LABELS } }],
    ['the right slug with the wrong ID', { herdr: true, productHerdr: true, repositoryId: 'R_kgDOOther', cardKinds: { labels: HOME_KIND_LABELS } }],
  ])) {
    const said = enrollmentFixture(t, false, { home })(1);
    assert.deepEqual(failures(said), ['FAIL Repository ID'], `${row}: ${said}`);
    assert.ok(said.includes(CANDIDATE_ID), `${row}: the origin's ID is printed; ${said}`);
  }
});

// existing behaviour
test('ANTI-REGRESSION: Home enrollment discloses unreadable Herdr inventory without failing', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  for (const unreadableInventory of /** @type {const} */ (['herdr-app', 'hc'])) {
    const said = enrollmentFixture(t, false, { unreadableInventory, home: ENROLLED_HOME })(0);
    assert.match(said, /^WARN Herdr warnings unavailable\b/m);
    assert.doesNotMatch(said, /^WARN\b.*\b(?:Coordinator|retained Codex job)\b/im);
  }
});

// new behaviour
test('Home enrollment names unmet prerequisites and exits nonzero', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  // The name's folder shares its project key, candidate-name, with the other coordinated entry's.
  const said = enrollmentFixture(t, true, { home: { ...ENROLLED_HOME, herdr: false, name: 'candidate.name' } })(1);
  for (const result of [/^PASS Home list entry\b/m, /^FAIL Clone origin\b.*enrolled-owner\/other-repository\b/m,
    /^FAIL Claude Code\b.*(?:--version|version probe)/im, /^FAIL Main Herdr setting\b.*\bfalse\b/m,
    /^FAIL Board schema\b.*\bReady for enrollment\b/m, /^FAIL Folder key\b.*\bcandidate-name\b/m]) assert.match(said, result);
});

// new behaviour
test('Home enrollment reports the invalid list entry cause', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const said = enrollmentFixture(t, false, { listBoardProject: 0 })(1);
  assert.match(said, /^WARN\b.*unavailable.*verified Home list entry\b/im);
  assert.match(said, /^FAIL Home list entry\b.*\bcandidate\b.*\bboard\b.*\bproject number\b.*\b1 or more\b/im);
});

// new behaviour
test('Home enrollment names the closed board', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const said = enrollmentFixture(t, false, { boardClosed: true, mainRuntimes: ['claude', 'codex'], home: ENROLLED_HOME })(1);
  assert.deepEqual(said.match(/^FAIL [^.]+(?=\.)/gm), ['FAIL Board schema'], said);
  assert.match(said, /^FAIL Board schema\b.*\bproject 8 is closed\b/im);
});

// new behaviour
test('Home enrollment refuses Codex-only main settings', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const said = enrollmentFixture(t, false, { mainRuntimes: ['codex'], home: ENROLLED_HOME })(1);
  assert.match(said, /^FAIL Main Herdr setting\b(?=.*\bcodex\b)(?=.*\bclaude\b)(?=.*\brequir(?:es?|ed)\b)/im);
});

// The card kinds the issue-types install guide gives an organization board, written by hand.
const ORG_KIND_TYPES = { epic: 'Epic', feature: 'Feature', task: 'Task', bug: 'Bug', docs: 'Documentation' };

const productKinds = (labels) => `export const TRACKER = 'github';
export const KIND_LABELS = ${JSON.stringify(labels)};`;

const cardKindsFailures = (said) => said.match(/^FAIL [^.]+(?=\.)/gm);

// The host's own labels with the task label replaced by one longer than every label it joins, so it is unique and the
// map differs from the Home's labels whatever the host's board configuration declares.
const NOT_HOME_KIND_LABELS = { ...KIND_LABELS, task: Object.values(KIND_LABELS).join('-') };

// The warning enrollment prints where both the clone's fetched main and the entry declare card kinds, the cause it fails with
// where neither does, and the value-to-record lines it never prints, as card #442's plan fixes them.
const BOTH_KINDS_WARNING = "WARN The entry's cardKinds is ignored: the clone's fetched main declares .agents/card-kinds.json. Remove cardKinds from the entry.";

const NO_KINDS_CAUSE = 'project "candidate" declares no card kinds: its clone\'s fetched main has no .agents/card-kinds.json and its entry records no cardKinds';

const recordLines = (said) => said.split('\n').filter((line) => line.startsWith('Record "cardKinds":'));

// new behaviour: card #442. Oracle: the card's words, that enrollment reads a project's card kinds from its clone's fetched main
// and never runs the clone's code. The clone's board-config.mjs writes a marker when imported, and the fetched-main file labels
// the task kind unlike that configuration and the entry, so a pass where the entry records none can come only from the file.
test("ANTI-REGRESSION: Home enrollment never imports a verified clone's board-config.mjs and reads card kinds from its fetched main", { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const marker = join(realpathSync(mkdtempSync(join(tmpdir(), 'enrollment-marker-'))), 'evaluated');
  t.after(() => rmSync(dirname(marker), { recursive: true, force: true }));
  const productConfig = `import { writeFileSync } from 'node:fs';
writeFileSync(${JSON.stringify(marker)}, 'evaluated');
${productKinds(HOME_KIND_LABELS)}`;
  const fetchedKinds = JSON.stringify({ labels: NOT_HOME_KIND_LABELS });
  for (const [row, cardKinds, warned] of /** @type {[string, object | undefined, boolean][]} */ ([
    ['the entry also records cardKinds', { labels: HOME_KIND_LABELS }, true],
    ['the entry records none', undefined, false],
  ])) {
    const said = enrollmentFixture(t, false, { productConfig, fetchedKinds, home: { ...ENROLLED_HOME, cardKinds } })(0);
    assert.match(said, /^PASS Card kinds\b/m, `${row}: ${said}`);
    assert.equal(existsSync(marker), false, `${row}: the clone's board-config.mjs was imported`);
    assert.equal(said.split('\n').includes(BOTH_KINDS_WARNING), warned, `${row}: ${said}`);
  }
});

// new behaviour: card #442. Oracle: the card's words, that the clone's fetched-main card-kinds file declares the project's card
// kinds, types only where an organization owns the board. The entry records none, so only the file can pass the check.
test("Home enrollment checks the card kinds the clone's fetched main declares, types only on an organization board", { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const home = { ...ENROLLED_HOME, cardKinds: undefined };
  const labelsOnly = enrollmentFixture(t, false, { fetchedKinds: JSON.stringify({ labels: NOT_HOME_KIND_LABELS }), home })(0);
  assert.match(labelsOnly, /^PASS Card kinds\b/m, labelsOnly);

  const fetchedKinds = JSON.stringify({ labels: HOME_KIND_LABELS, types: ORG_KIND_TYPES });
  const organization = enrollmentFixture(t, false, { ownerType: 'Organization', fetchedKinds, home })(0);
  assert.match(organization, /^PASS Card kinds\b/m, organization);
});

// new behaviour: card #442. Oracle: the plan's missing-source cause, for a clone whose fetched main has no card-kinds file and
// whose entry records no cardKinds; enrollment prints no value to record.
test('Home enrollment fails card kinds for a clone declaring none in its fetched main or entry', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const said = enrollmentFixture(t, false, { home: { ...ENROLLED_HOME, cardKinds: undefined } })(1);
  assert.deepEqual(cardKindsFailures(said), ['FAIL Card kinds'], said);
  assert.ok(said.split('\n').some((line) => line.startsWith('FAIL Card kinds') && line.includes(NO_KINDS_CAUSE)), said);
  assert.deepEqual(recordLines(said), [], said);
});

// new behaviour: card #442. Oracle: the card's words, that an unusable fetched-main card-kinds file fails its project with no
// fallback to the entry, and that types need an organization's board. The entry keeps valid card kinds, so a fallback passes.
test('Home enrollment fails card kinds for a fetched-main file that is malformed or declares types on a user-owned board', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const malformed = enrollmentFixture(t, false, { fetchedKinds: '{"labels":', home: ENROLLED_HOME })(1);
  assert.deepEqual(cardKindsFailures(malformed), ['FAIL Card kinds'], malformed);
  assert.match(malformed, /^FAIL Card kinds\b.*\.agents\/card-kinds\.json/m, malformed);

  const fetchedKinds = JSON.stringify({ labels: HOME_KIND_LABELS, types: ORG_KIND_TYPES });
  const typed = enrollmentFixture(t, false, { fetchedKinds, home: ENROLLED_HOME })(1);
  assert.deepEqual(cardKindsFailures(typed), ['FAIL Card kinds'], typed);
  assert.match(typed, /^FAIL Card kinds\b(?=.*\btypes\b)(?=.*\borganization\b)/im, typed);
});

// new behaviour: a clone whose origin did not verify is never asked for its code
test('Home enrollment never imports the product configuration of a clone whose origin did not verify', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const marker = join(realpathSync(mkdtempSync(join(tmpdir(), 'enrollment-marker-'))), 'evaluated');
  t.after(() => rmSync(dirname(marker), { recursive: true, force: true }));
  const productConfig = `import { writeFileSync } from 'node:fs';
writeFileSync(${JSON.stringify(marker)}, 'evaluated');
${productKinds(HOME_KIND_LABELS)}`;
  const said = enrollmentFixture(t, false, { rewriteOrigin: true, productConfig, home: ENROLLED_HOME })(1);
  assert.match(said, /^FAIL Clone origin\b/m, said);
  assert.match(said, /^FAIL Card kinds\b.*Unavailable without a verified clone origin\./m, said);
  assert.equal(existsSync(marker), false, 'the product configuration was evaluated');
});

// new behaviour: a script-free clone's entry may declare its own labels, and types only where the board is an organization's
test("Home enrollment accepts a script-free clone's declared card kinds, types only on an organization board", { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const labelsOnly = enrollmentFixture(t, false, { home: { ...ENROLLED_HOME, cardKinds: { labels: NOT_HOME_KIND_LABELS } } })(0);
  assert.match(labelsOnly, /^PASS Card kinds\b/m, labelsOnly);

  const typed = { labels: HOME_KIND_LABELS, types: ORG_KIND_TYPES };
  const organization = enrollmentFixture(t, false, { ownerType: 'Organization', home: { ...ENROLLED_HOME, cardKinds: typed } })(0);
  assert.match(organization, /^PASS Card kinds\b/m, organization);

  const user = enrollmentFixture(t, false, { home: { ...ENROLLED_HOME, cardKinds: typed } })(1);
  assert.deepEqual(cardKindsFailures(user), ['FAIL Card kinds'], user);
  assert.match(user, /^FAIL Card kinds\b(?=.*\btypes\b)(?=.*\borganization\b)/im, user);
});

// new behaviour: card #442. Oracle: the card's words, that enrollment prints no value to record, so a script-free clone's entry
// that declares types on a personal board fails with its cause alone.
test("Home enrollment fails a script-free clone's entry that declares types on a personal board, printing no value to record", { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const said = enrollmentFixture(t, false, { home: { ...ENROLLED_HOME, cardKinds: { labels: NOT_HOME_KIND_LABELS, types: ORG_KIND_TYPES } } })(1);
  assert.deepEqual(cardKindsFailures(said), ['FAIL Card kinds'], said);
  assert.match(said, /^FAIL Card kinds\b(?=.*\btypes\b)(?=.*\borganization\b)/im, said);
  assert.deepEqual(recordLines(said), [], said);
});

// new behaviour: a recorded value that is not a card-kind declaration is named, with its problem
test('Home enrollment fails card kinds that are malformed, naming cardKinds', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const said = enrollmentFixture(t, false, { home: { ...ENROLLED_HOME, cardKinds: { labels: { epic: 'epic' } } } })(1);
  assert.match(said, /^PASS Home list entry\b/m, said);
  assert.deepEqual(cardKindsFailures(said), ['FAIL Card kinds'], said);
  assert.match(said, /^FAIL Card kinds\b(?=.*\bcardKinds\b)(?=.*needs labels mapping exactly the kinds)/m, said);
});

// new behaviour
test('Home enrollment checks the effective clone origin', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const said = enrollmentFixture(t, false, { rewriteOrigin: true, home: ENROLLED_HOME })(1);
  assert.match(said, /^FAIL Clone origin\b.*\benrolled-owner\/other-repository\b/m);
});

// new behaviour
test('coordinator home: start --project refuses a name the home does not coordinate, before any Herdr call', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, calls, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'],
    hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, run: JSON.stringify({ address: 't10' }) } });
  writeHomeList(root);
  const refused = run(['start', '--project', 'idle', '5', '--login', 'owner'], { HC_TERMINAL_ID: 't0' });
  const said = refused.stdout + refused.stderr;
  assert.notEqual(refused.status, 0, said);
  assert.ok(said.includes(`${join(root, '.agents', 'home-projects.json')}: project "idle" is not marked "coordinated": true`), said);
  assert.deepEqual(calls().filter(({ tool }) => tool === 'hc' || tool === 'herdr-app'), []);
});

// new behaviour
test("coordinator home: start --project starts only on the project's own Ready state", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  for (const { label, enrolled, configured, started } of [
    { label: "the project's card 5 is Ready and the home's is absent", enrolled: [enrolledIssue(5)], configured: [], started: true },
    { label: "the home's card 5 is Ready and the project's is in Backlog", enrolled: [enrolledIssue(5, 'Backlog')], configured: [issue(5)], started: false },
  ]) {
    const { root, calls, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], enrolled: true,
      hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, run: JSON.stringify({ address: 't10' }) },
      tracker: { nodes: configured, comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage(enrolled) } } });
    writeHomeList(root, true);
    // The home owns the job's workflow version, which declares project-bound publication on its fetched main.
    mkdirSync(dirname(join(root, WORKFLOW_CAPABILITIES)), { recursive: true });
    writeFileSync(join(root, WORKFLOW_CAPABILITIES), BOUND_CAPABILITIES);
    pinGit(root, 'add', WORKFLOW_CAPABILITIES);
    pinGit(root, 'commit', '-m', 'Workflow capabilities');
    pinGit(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    const ran = run(['start', '--project', 'enrolled', '5', '--login', 'owner'], { HC_TERMINAL_ID: 't0' });
    const said = `${label}: ${ran.stdout}${ran.stderr}`;
    const launches = calls().filter(({ tool, args }) => tool === 'hc' && args[0] === 'run');
    if (started) {
      assert.equal(ran.status, 0, said);
      assert.equal(launches.length, 1, said);
      assert.ok(launches[0].args.includes('PRE_APPROVED_RUN_REPO=R_enrolled'), `${said}\n${launches[0].args.join(' ')}`);
    } else {
      assert.equal(ran.status, 1, said);
      assert.ok(ran.stdout.split('\n').includes('Card 5 is not a startable Ready card.'), said);
      assert.deepEqual(launches, [], said);
    }
    const boardQueries = calls().filter(({ tool }) => tool === 'gh')
      .flatMap(({ args }) => args.filter((arg) => arg.startsWith('query=') && /\bprojectV2\(/.test(arg)));
    assert.ok(boardQueries.length > 0, `${label}: the board is read`);
    for (const query of boardQueries) {
      assert.match(query, /\buser\(login:"enrolled-owner"\)/, label);
      assert.match(query, /\bprojectV2\(number:7\)/, label);
    }
  }
});

// new behaviour
test("coordinator home: unfinished --project reads the project's issues", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Card 5 has a job branch and worktree but is not on the enrolled board read, so its issue is read: it is closed.
  const { root, calls, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], hc: { ls: NO_TERMINALS },
    repository: { branches: [5], worktrees: [5] },
    tracker: { nodes: [], comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage([]) }, issues: { 5: 'CLOSED' } } });
  writeHomeList(root);
  const listed = run(['unfinished', '--project', 'enrolled', '--login', 'owner']);
  assert.equal(listed.status, 0, listed.stdout + listed.stderr);
  assert.equal(listed.stdout.trim(), '#5 held: its card is closed, sweep class unknown');
  const views = calls().filter(({ tool, args }) => tool === 'gh' && args[0] === 'issue' && args[1] === 'view');
  assert.ok(views.length > 0, 'the card missing from the board read is read from its issue');
  for (const { args } of views) assert.equal(args[args.indexOf('--repo') + 1], `${ENROLLED_OWNER}/enrolled`, args.join(' '));
});

// new behaviour
test("ANTI-REGRESSION: coordinator home unfinished displays the enrolled project's proven closed-card sweep class", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, calls, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], hc: { ls: NO_TERMINALS },
    useRealGit: true, tracker: { nodes: [], comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage([]) },
      issues: { 5: 'CLOSED' }, emptyMergedHead: 'job/5' } });
  writeHomeList(root);
  const enrolled = join(dirname(root), 'enrolled');
  pinGit(enrolled, 'commit', '--allow-empty', '-m', 'Enrolled job tip');
  const tip = pinGit(enrolled, 'rev-parse', 'HEAD');
  pinGit(enrolled, 'update-ref', 'refs/heads/job/5', tip);
  pinGit(enrolled, 'update-ref', 'refs/remotes/origin/main', tip);

  const listed = run(['unfinished', '--project', 'enrolled', '--login', 'owner'], { GIT_ALLOW_PROTOCOL: 'file' });
  assert.equal(listed.status, 0, listed.stdout + listed.stderr);
  assert.equal(listed.stdout, '#5 held: its card is closed, sweep class nothing-own\n');
  const trace = calls();
  const repo = `${ENROLLED_OWNER}/enrolled`;
  const views = trace.filter(({ tool, args }) => tool === 'gh' && args[0] === 'issue' && args[1] === 'view');
  assert.ok(views.length > 0, 'the closed card is read from its issue');
  for (const { args } of views) assert.equal(args[args.indexOf('--repo') + 1]?.replace(/^github\.com\//, ''), repo, args.join(' '));
  const merged = trace.filter(({ tool, args }) => tool === 'gh' && args[0] === 'pr' && args[1] === 'list' &&
    args[args.indexOf('--state') + 1] === 'merged');
  assert.ok(merged.length > 0, 'the merged pull requests are read');
  for (const { args } of merged) {
    assert.equal(args[args.indexOf('--head') + 1], 'job/5', args.join(' '));
    assert.equal(args[args.indexOf('--repo') + 1], `github.com/${repo}`, args.join(' '));
  }
  assert.deepEqual(trace.filter(({ tool, args }) => (tool === 'hc' && !['ls', 'get'].includes(args[0])) ||
    (tool === 'herdr-app' && args[0] !== 'ls')), []);
});

// new behaviour
test('coordinator home: a Codex default runtime for an enrolled project is refused before any label, send or run', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const enrolled = enrolledRepository(t, 'enrolled');
  const home = enrolledHome([enrolled]);
  const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled) });
  // The home's Coordinator runs Codex, so a fresh job with no override, choice or record defaults to Codex.
  job.details.t0 = { ...codex, status: { app: 'codex', state: 'working' }, address: 't0', cwd: home };
  const hooks = [];
  const status = await job.start(5, { coordinatorRoot: home,
    git: gitFor(settingsText({ runtimes: ['claude', 'codex'] }), [], { root: enrolled, branches: [] }),
    checkCodexHooks: async () => {
      hooks.push('checked');
      return { status: 'ready', ...CODEX_PREFLIGHT_FIXTURE, executable: codexExecutable, verifyExecutable: () => {} };
    },
    readCodexBinding: () => null, platform: 'win32' });
  assert.equal(status, 1, job.lines.join('\n'));
  assert.equal(job.lines.at(-1),
    'Card 5 not started: a Codex job in a project the home coordinates cannot bind to its coordinator; start it as a Claude Code job.');
  assert.deepEqual(changingCalls(job), []);
  assert.deepEqual(hooks, [], 'no Codex hooks are checked');
});

// new behaviour
test("776 an enrolled project's job follows the Home's default runtime, not its clone's, and off Linux only a fresh Codex job is refused", async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const settings = (defaultJobRuntime) => settingsText({ runtimes: ['claude', 'codex'], defaultJobRuntime, coordinator: { model: 'sonnet', effort: 'high' } });
  // Card 5's start from a Home and a clone that each save their own default, recording each Codex hook check.
  const world = (homeDefault, cloneDefault, live = liveRecord({ foregroundPid: 100 }), branches = []) => {
    const enrolled = enrolledRepository(t, 'enrolled');
    const home = enrolledHome([enrolled], settings(homeDefault));
    const job = homeJobFixture({ root: enrolled, home, project: space('spenrolled', 'enrolled', [['tbprojjob5', 'job 5']], null, enrolled), branches });
    job.details.t0 = { ...live, address: 't0', cwd: home };
    const hooks = [];
    const start = (options) => job.start(5, { coordinatorRoot: home, repository: `${ENROLLED_OWNER}/enrolled`,
      git: gitFor(settings(cloneDefault), [], { root: enrolled, branches, origin: `https://github.com/${ENROLLED_OWNER}/enrolled.git` }),
      checkCodexHooks: async () => {
        hooks.push('checked');
        return { status: 'ready', ...CODEX_PREFLIGHT_FIXTURE, executable: codexExecutable, verifyExecutable: () => {} };
      },
      readCodexBinding: () => null, ...options });
    return { enrolled, home, job, hooks, start };
  };
  const programOf = (run) => nativeArgv(run).slice(1).find((word) => !/^\w+=/.test(word));

  const launched = {};
  for (const [homeDefault, cloneDefault, live] of /** @type {const} */ ([
    ['codex', 'claude', undefined],
    ['claude', 'codex', { ...codex, status: { app: 'codex', state: 'working' } }],
  ])) {
    const { job, start } = world(homeDefault, cloneDefault, live);
    assert.equal(await start({ platform: 'linux' }), 0, `Home ${homeDefault}: ${job.lines.join('\n')}`);
    launched[homeDefault] = job.runs().map(programOf);
  }
  assert.deepEqual(launched, { codex: [codexExecutable], claude: ['claude'] }, "the Home's default decides");

  const fresh = world('codex', 'claude');
  assert.equal(await fresh.start({ platform: 'win32' }), 1, fresh.job.lines.join('\n'));
  assert.equal(fresh.job.lines.at(-1),
    'Card 5 not started: a Codex job in a project the home coordinates cannot bind to its coordinator; start it as a Claude Code job.');
  assert.deepEqual(changingCalls(fresh.job), []);
  assert.deepEqual(fresh.hooks, [], 'no Codex hooks are checked');

  const kept = world('codex', 'claude', undefined, [5]);
  const scope = { 'fabraik.space': 'spenrolled', 'herdr.space': 'spenrolled', 'herdr.tab': 'tbprojjob5', 'fabraik.repository': 'R_enrolled' };
  addKept(kept.job, 't11', 5, 'finished', { ...keptLabels(5), ...scope });
  Object.assign(kept.job.terminals[0], { cwd: kept.enrolled, name: 'enrolled-job-5' });
  Object.assign(kept.job.details.t11, { cwd: kept.enrolled, name: 'enrolled-job-5' });
  launchesReplacement(kept.job, 't20', { ...workflowLabels(pinGit(kept.home, 'rev-parse', 'refs/heads/main')), ...scope });
  assert.equal(await kept.start({ platform: 'win32', ...resumeOptions('file') }), 0, kept.job.lines.join('\n'));
  assert.equal(kept.job.runs().length, 1);
  const [run] = kept.job.runs();
  assert.ok(run.includes('claude') && run.includes('--resume') && run.includes(KEPT_SESSION), run.join(' '));
  assert.deepEqual(kept.hooks, []);
});

// new behaviour
test("coordinator home: cards --project lists the project's Ready cards from its own board", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // The configured board holds Ready card 5 and the enrolled board Ready card 6. The run inherits a Git directory naming the
  // `idle` clone, whose origin is another repository, so the enrolled clone's origin is read only with that variable removed.
  const { root, calls, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled', 'idle'], hc: { ls: NO_TERMINALS },
    tracker: { nodes: [issue(5)], comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage([enrolledIssue(6)]) } } });
  writeHomeList(root);
  const listed = run(['cards', '--project', 'enrolled', '--login', 'owner'], { GIT_DIR: join(dirname(root), 'idle', '.git') });
  assert.equal(listed.status, 0, listed.stdout + listed.stderr);
  assert.equal(listed.stdout.trim(), '#6 Enrolled card 6');
  const queries = calls().filter(({ tool }) => tool === 'gh')
    .flatMap(({ args }) => args.filter((arg) => arg.startsWith('query=') && /\bprojectV2\(/.test(arg)));
  assert.ok(queries.length > 0, 'the board is read');
  for (const query of queries) {
    assert.match(query, /\buser\(login:"enrolled-owner"\)/);
    assert.match(query, /\bprojectV2\(number:7\)/);
  }
});

// The wire home's list with its `enrolled` entry recording `cardKinds`, in place of the labels writeHomeList records.
/** @param {string} root @param {object | undefined} cardKinds */
function recordCardKinds(root, cardKinds) {
  const listPath = join(root, '.agents', 'home-projects.json');
  const list = JSON.parse(readFileSync(listPath, 'utf8'));
  list.projects[0].cardKinds = cardKinds;
  writeFileSync(listPath, JSON.stringify(list));
  return listPath;
}

// An organization project's recorded card kinds, whose epic is the native type Initiative.
const INITIATIVE_KINDS = { labels: HOME_KIND_LABELS, types: { epic: 'Initiative', feature: 'Feature', task: 'Task', bug: 'Bug', docs: 'Documentation' } };

// new behaviour
test("coordinator home: cards --project leaves out the project's epics by the epic label its Home records, not the Home's own", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], hc: { ls: NO_TERMINALS },
    tracker: { nodes: [], comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage([
      enrolledIssue(6, 'Ready', { labels: ['type: epic'] }), enrolledIssue(7, 'Ready', { labels: ['epic'] }), enrolledIssue(8)]) } } });
  writeHomeList(root);
  recordCardKinds(root, { labels: TYPE_EPIC_LABELS });
  const listed = run(['cards', '--project', 'enrolled', '--login', 'owner']);
  assert.equal(listed.status, 0, listed.stdout + listed.stderr);
  assert.equal(listed.stdout, '#7 Enrolled card 7\n#8 Enrolled card 8\nOmitted #6 (epic)\n');
});

// new behaviour
test('coordinator home: a fresh start --project of a Ready card its Home records as an epic launches nothing', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, calls, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], enrolled: true,
    hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, run: JSON.stringify({ address: 't10' }) },
    tracker: { nodes: [], comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage([enrolledIssue(5, 'Ready', { labels: ['type: epic'] })]) } } });
  writeHomeList(root, true);
  recordCardKinds(root, { labels: TYPE_EPIC_LABELS });
  mkdirSync(dirname(join(root, WORKFLOW_CAPABILITIES)), { recursive: true });
  writeFileSync(join(root, WORKFLOW_CAPABILITIES), BOUND_CAPABILITIES);
  pinGit(root, 'add', WORKFLOW_CAPABILITIES);
  pinGit(root, 'commit', '-m', 'Workflow capabilities');
  pinGit(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const ran = run(['start', '--project', 'enrolled', '5', '--login', 'owner'], { HC_TERMINAL_ID: 't0' });
  const said = `${ran.stdout}${ran.stderr}`;
  assert.equal(ran.status, 1, said);
  assert.ok(ran.stdout.split('\n').includes('Card 5 is not a startable Ready card.'), said);
  assert.deepEqual(calls().filter(({ tool, args }) => tool === 'hc' && args[0] === 'run'), [], said);
});

// new behaviour: card #609. Oracle: its criterion that a project whose machine is remote or misconfigured starts nothing here, and
// the plan's file shape and refusals. Wire proof: two launches of the real command on one fixture.
test("609 coordinator home: the start command reads placement from the machine's lead file and refuses a misconfigured one", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, calls, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], enrolled: true,
    hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, run: JSON.stringify({ address: 't10' }),
      'ls:--label:fabraik.role=job:--all:--json': JSON.stringify({ hidden_finished: 0, machines: [{ name: 'worker', state: 'connected' }], terminals: [] }) },
    tracker: { nodes: [], comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage([enrolledIssue(5)]) } } });
  writeHomeList(root, true);
  mkdirSync(dirname(join(root, WORKFLOW_CAPABILITIES)), { recursive: true });
  writeFileSync(join(root, WORKFLOW_CAPABILITIES), BOUND_CAPABILITIES);
  pinGit(root, 'add', WORKFLOW_CAPABILITIES);
  pinGit(root, 'commit', '-m', 'Workflow capabilities');
  pinGit(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const leadFile = join(dirname(root), '.config', 'fabraik', 'lead.json');
  mkdirSync(dirname(leadFile), { recursive: true });
  const NO_HOME = 'Card 5 not started: worker worker has no home in lead.json; set workers.worker.home.';
  const worker = { cap: 2 };
  // Each row's file, the text its refusal holds and the tools it must not reach.
  /** @type {Record<string, { lead: object, names: string, untouched: string[] }>} */
  const rows = {
    'placed on a worker': { lead: { workers: { worker }, placement: { enrolled: 'worker' } }, names: NO_HOME, untouched: ['gh', 'herdr-app'] },
    'a project the Home does not list': { lead: { workers: { worker }, placement: { unlisted: 'worker' } }, names: leadFile, untouched: ['hc'] },
  };
  const outcomes = {};
  const expected = {};
  for (const [row, { lead, names, untouched }] of Object.entries(rows)) {
    writeFileSync(leadFile, JSON.stringify(lead));
    const before = calls().length;
    const ran = run(['start', '--project', 'enrolled', '5', '--login', 'owner'], { HC_TERMINAL_ID: 't0' });
    const made = calls().slice(before);
    const said = `${ran.stdout}${ran.stderr}`;
    outcomes[row] = { status: ran.status, said: said.includes(names) ? names : said,
      reached: untouched.filter((name) => made.some(({ tool }) => tool === name)),
      launches: made.filter(({ tool, args }) => tool === 'hc' && args[0] === 'run').length };
    expected[row] = { status: 1, said: names, reached: [], launches: 0 };
  }
  assert.deepEqual(outcomes, expected);
});

// new behaviour
test('coordinator home: cards for an enrolled organization project reads issue types and leaves out the cards of its recorded epic type', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, calls, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], hc: { ls: NO_TERMINALS }, ownerType: 'Organization',
    tracker: { nodes: [], comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage([
      enrolledIssue(5, 'Ready', { issueType: 'Initiative' }), enrolledIssue(6, 'Ready', { labels: ['epic'], issueType: 'Task' }), enrolledIssue(7, 'Ready', { issueType: 'Task' })], 'organization') } } });
  writeHomeList(root);
  recordCardKinds(root, INITIATIVE_KINDS);
  const listed = run(['cards', '--project', 'enrolled', '--login', 'owner']);
  assert.equal(listed.status, 0, listed.stdout + listed.stderr);
  assert.equal(listed.stdout, '#7 Enrolled card 7\nOmitted #5 (epic)\nOmitted #6 (epic)\n');
  const queries = calls().filter(({ tool }) => tool === 'gh')
    .flatMap(({ args }) => args.filter((arg) => arg.startsWith('query=') && /\bprojectV2\(/.test(arg)));
  assert.ok(queries.length > 0, 'the board is read');
  for (const query of queries) assert.ok(query.includes('issueType { name }'), query);
});

// The refusal's cause, shown after the home list's path, for the enrolled entry.
const KINDS_TAIL = ', so its epics cannot be told; run check-enrollment for it and act on what it reports';

// new behaviour
test('ANTI-REGRESSION: coordinator home: cards --project refuses, naming cardKinds, a coordinated project whose card kinds are malformed, before any GitHub read of it', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, calls, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], hc: { ls: NO_TERMINALS },
    tracker: { nodes: [], comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage([enrolledIssue(6)]) } } });
  writeHomeList(root);
  const listPath = recordCardKinds(root, { labels: {} });
  const listed = run(['cards', '--project', 'enrolled', '--login', 'owner']);
  const said = `${listed.stdout}${listed.stderr}`;
  assert.equal(listed.status, 1, said);
  assert.equal(listed.stdout, `The startable Ready cards are unknown: ${listPath}: project "enrolled" records a cardKinds that needs labels mapping exactly the kinds epic, feature, task, bug, docs to non-empty strings${KINDS_TAIL}\n`);
  const reads = calls().filter(({ tool, args }) => tool === 'gh' && (args.some((arg) => arg.includes('users/enrolled-owner')) || args.some((arg) => /\bprojectV2\(/.test(arg))));
  assert.deepEqual(reads, [], said);
});

// new behaviour
test('ANTI-REGRESSION: coordinator home: a fresh start --project refuses, naming cardKinds, a coordinated project recording issue types on a personal board', (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, calls, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], enrolled: true,
    hc: { ...WIRE_COORDINATOR_GET, ls: NO_TERMINALS, run: JSON.stringify({ address: 't10' }) },
    tracker: { nodes: [], comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage([enrolledIssue(5)]) } } });
  writeHomeList(root, true);
  const listPath = recordCardKinds(root, INITIATIVE_KINDS);
  mkdirSync(dirname(join(root, WORKFLOW_CAPABILITIES)), { recursive: true });
  writeFileSync(join(root, WORKFLOW_CAPABILITIES), BOUND_CAPABILITIES);
  pinGit(root, 'add', WORKFLOW_CAPABILITIES);
  pinGit(root, 'commit', '-m', 'Workflow capabilities');
  pinGit(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const ran = run(['start', '--project', 'enrolled', '5', '--login', 'owner'], { HC_TERMINAL_ID: 't0' });
  const said = `${ran.stdout}${ran.stderr}`;
  assert.equal(ran.status, 1, said);
  assert.ok(ran.stdout.split('\n').includes(`Card 5 not started: ${listPath}: project "enrolled" records a cardKinds with types, which only an organization's board has, but its board owner enrolled-owner is a User${KINDS_TAIL}`), said);
  assert.deepEqual(calls().filter(({ tool, args }) => tool === 'hc' && args[0] === 'run'), [], said);
});

const CARD_KINDS_FILE = '.agents/card-kinds.json';

// Commits `content` as the clone's card-kinds file, a symbolic link to `link` where given, and moves its fetched main there.
/** @param {string} clone @param {string | Buffer | { link: string }} content */
function commitFetchedKinds(clone, content) {
  const file = join(clone, CARD_KINDS_FILE);
  mkdirSync(dirname(file), { recursive: true });
  if (typeof content === 'object' && !Buffer.isBuffer(content)) symlinkSync(content.link, file);
  else writeFileSync(file, content);
  pinGit(clone, 'add', '--', CARD_KINDS_FILE);
  pinGit(clone, 'commit', '-m', 'Card kinds');
  pinGit(clone, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
}

const projectBoardReads = (calls) => calls().filter(({ tool, args }) => tool === 'gh' && args.some((arg) => /\bprojectV2\(/.test(arg)));

// new behaviour: card #442. Oracle: the card's words, that Home reads a project's card kinds from its clone's fetched main and
// nowhere else. Fetched main types the epic Initiative and labels it `epic`; the entry, a local commit, the checkout and a
// replace ref each tell another set of cards as epics, so only the fetched-main file lists card 7 alone.
test("ANTI-REGRESSION: coordinator home: cards --project tells epics by the clone's fetched-main card-kinds file, not its checkout or the Home entry", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const { root, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], hc: { ls: NO_TERMINALS }, ownerType: 'Organization',
    tracker: { nodes: [], comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage([
      enrolledIssue(5, 'Ready', { issueType: 'Initiative' }), enrolledIssue(6, 'Ready', { labels: ['epic'], issueType: 'Task' }), enrolledIssue(7, 'Ready', { issueType: 'Task' })], 'organization') } } });
  // The entry records labels only, whose epic label is `epic`.
  writeHomeList(root);
  const clone = projectFolder(root, 'enrolled');
  commitFetchedKinds(clone, JSON.stringify(INITIATIVE_KINDS));
  // A replace ref swaps the fetched file's blob for one whose epic type is Task.
  const swapped = join(dirname(root), 'swapped-card-kinds.json');
  writeFileSync(swapped, JSON.stringify({ labels: HOME_KIND_LABELS, types: { ...INITIATIVE_KINDS.types, epic: 'Task', task: 'Initiative' } }));
  pinGit(clone, 'replace', pinGit(clone, 'rev-parse', `refs/remotes/origin/main:${CARD_KINDS_FILE}`), pinGit(clone, 'hash-object', '-w', '--', swapped));
  // Labels only, whose epic label is `other`: committed on the local branch alone, then changed again in the checkout.
  const otherKinds = { labels: { ...HOME_KIND_LABELS, epic: 'other' } };
  writeFileSync(join(clone, CARD_KINDS_FILE), JSON.stringify(otherKinds));
  pinGit(clone, 'commit', '-am', 'Local card kinds');
  writeFileSync(join(clone, CARD_KINDS_FILE), JSON.stringify(otherKinds, null, 2));
  const plain = spawnSync('git', ['show', `refs/remotes/origin/main:${CARD_KINDS_FILE}`], { cwd: clone, encoding: 'utf8', env: gitEnvironment() });
  assert.match(plain.stdout, /"epic":"Task"/, `the replace ref is followed by a plain read: ${plain.stderr}`);

  const listed = run(['cards', '--project', 'enrolled', '--login', 'owner']);
  assert.equal(listed.status, 0, listed.stdout + listed.stderr);
  assert.equal(listed.stdout, '#7 Enrolled card 7\nOmitted #5 (epic)\nOmitted #6 (epic)\n');
});

// new behaviour: card #442. Oracle: the card's words, that an unusable fetched-main card-kinds file refuses its project, naming
// the file, rather than falling back, and never shows what the file holds. The entry keeps valid card kinds in every row, so a
// fallback lists card 6, and each row's file holds the marker.
test('ANTI-REGRESSION: coordinator home: cards --project refuses a project whose fetched-main card-kinds file is unusable, and never falls back', async (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const marker = 'MARKER_442_FILE_BYTES';
  const validWith = (epic) => JSON.stringify({ labels: { ...HOME_KIND_LABELS, epic } });
  /** @type {[string, (clone: string, scratch: string) => void][]} */
  const rows = [
    ['not JSON', (clone) => commitFetchedKinds(clone, `{"labels":{"epic":"${marker}`)],
    ['the wrong shape', (clone) => commitFetchedKinds(clone, JSON.stringify({ labels: { epic: marker } }))],
    ['a symbolic link', (clone) => commitFetchedKinds(clone, { link: validWith(marker) })],
    ['a control character in a name', (clone) => commitFetchedKinds(clone, validWith(`${marker}\u0007`))],
    ['invalid UTF-8', (clone) => commitFetchedKinds(clone, Buffer.concat([Buffer.from(`{"labels":{"epic":"${marker}`), Buffer.from([0xff]),
      Buffer.from('","feature":"enhancement","task":"task","bug":"bug","docs":"documentation"}}')]))],
    ['types on a User board', (clone) => commitFetchedKinds(clone, JSON.stringify({ ...INITIATIVE_KINDS, types: { ...INITIATIVE_KINDS.types, epic: marker } }))],
    ['origin/main naming a blob, not a commit', (clone) => {
      commitFetchedKinds(clone, validWith(marker));
      pinGit(clone, 'update-ref', '--no-deref', 'refs/remotes/origin/main', pinGit(clone, 'rev-parse', `HEAD:${CARD_KINDS_FILE}`));
    }],
    ['a missing promisor object', (clone, scratch) => {
      // A blob-filtered clone, with no checkout, of a source whose main holds the file, so the clone has its tree but not its blob.
      const source = committedRoot(join(scratch, 'kinds-source'), pinGit, { [CARD_KINDS_FILE]: validWith(marker) });
      const bare = join(scratch, 'kinds-source.git');
      pinGit(scratch, 'clone', '--quiet', '--bare', source, bare);
      pinGit(bare, 'config', 'uploadpack.allowFilter', 'true');
      rmSync(clone, { recursive: true, force: true });
      pinGit(scratch, 'clone', '--quiet', '--no-checkout', '--filter=blob:none', '--origin', 'source', pathToFileURL(bare).href, clone);
      pinGit(clone, 'remote', 'add', 'origin', `https://github.com/${ENROLLED_OWNER}/enrolled.git`);
      pinGit(clone, 'update-ref', 'refs/remotes/origin/main', 'refs/remotes/source/main');
      const held = spawnSync('git', ['cat-file', '-e', `refs/remotes/origin/main:${CARD_KINDS_FILE}`], { cwd: clone, env: { ...gitEnvironment(), GIT_NO_LAZY_FETCH: '1' } });
      assert.notEqual(held.status, 0, 'the clone already holds the blob its fetched main names');
    }],
  ];
  for (const [row, build] of rows) {
    await t.test(row, (st) => {
      const { root, calls, run } = wireFixture(st, { listing: homeListing, projects: ['enrolled'], hc: { ls: NO_TERMINALS },
        tracker: { nodes: [], comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage([enrolledIssue(6)]) } } });
      writeHomeList(root);
      build(projectFolder(root, 'enrolled'), dirname(root));
      const listed = run(['cards', '--project', 'enrolled', '--login', 'owner']);
      const said = `${listed.stdout}${listed.stderr}`;
      assert.equal(listed.status, 1, said);
      assert.ok(listed.stdout.includes(CARD_KINDS_FILE), said);
      assert.ok(!said.includes(marker), said);
      assert.deepEqual(projectBoardReads(calls), [], said);
    });
  }
});

// new behaviour
test("coordinator home: unfinished --project reads card details from the project's board", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  // Card 5 has a job branch and worktree; the configured board holds card 9 and the enrolled board no card.
  const { root, calls, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], hc: { ls: NO_TERMINALS },
    repository: { branches: [5], worktrees: [5] },
    tracker: { nodes: [issue(9)], comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage([]) }, issues: { 5: 'CLOSED' } } });
  writeHomeList(root);
  const listed = run(['unfinished', '--project', 'enrolled', '--login', 'owner']);
  assert.equal(listed.status, 0, listed.stdout + listed.stderr);
  assert.equal(listed.stdout.trim(), '#5 held: its card is closed, sweep class unknown');
  const reads = calls().filter(({ tool }) => tool === 'gh')
    .flatMap(({ args }) => args.filter((arg) => arg.startsWith('query=') && arg.includes('fragment CardDetails')));
  assert.ok(reads.length > 0, 'the card details are read');
  for (const query of reads) assert.ok(query.includes(`repository(owner:"${ENROLLED_OWNER}" name:"enrolled")`), query);
});

// A connected worker machine as `hc machine ls --json` lists it, and what its tools print, as a macOS machine printed them.
const WORKER_MACHINE = { host: 'worker-host', id: 'fixture-machine', keeps_running_after_logout: null, logout_linger_user: null, name: 'worker', session: null,
  state: 'connected', target: 'worker-target', temporary: false, version: '0.1.23', via: false };
const WORKER_TOOLS = {
  'git --version': 'git version 2.54.0 (Apple Git-157)\n',
  'node --version': 'v26.15.1\n',
  'gh --version': 'gh version 2.108.0 (2026-12-16)\nhttps://github.com/cli/cli/releases/tag/v2.108.0\n',
  'claude --version': '2.1.357 (Claude Code)\n',
  'gh api user --jq .login --hostname github.com': 'octocat\n',
};
const WORKER_EXEC = ['exec', '--on', 'worker', '--json', '--timeout', '30', '--'];
// The call that runs a reviewed text on the worker, to check its Home or to prepare a card there, up to that text.
const PREPARE_EXEC = ['exec', '--on', 'worker', '--json', '--timeout', '90',
  '--env', 'NODE_NO_WARNINGS=1', '--env', 'NODE_OPTIONS=', '--env', 'NODE_PATH=', '--env', 'NODE_COMPILE_CACHE=',
  '--env', 'NODE_V8_COVERAGE=', '--env', 'NODE_REDIRECT_WARNINGS=',
  '--', 'node', '--input-type=module', '--eval'];
const REQUEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ENROLLED_ORIGIN = `https://github.com/${ENROLLED_OWNER}/enrolled.git`;
// The origin of the Coordinator Home that prepares a card.
const HOME_ORIGIN = `https://github.com/${ENROLLED_OWNER}/home.git`;
const FETCHED_MAIN = 'refs/remotes/origin/main';
const ENROLLED_IDENTITY = { id: 'R_enrolled', nameWithOwner: `${ENROLLED_OWNER}/enrolled`, defaultBranchRef: { name: 'main' } };
const REPOSITORY_LOOKUP = ['repo', 'view', '--json', 'id,nameWithOwner,defaultBranchRef', '--'];
// The reads check-worker may make in the product folder on a worker, as command lines.
const inFolder = (folder, read) => `git -C ${folder} --no-lazy-fetch --no-optional-locks ${read}`;
const FOLDER_PROBE = 'rev-parse --path-format=absolute --show-toplevel --git-dir --git-common-dir';
const productReads = (home) => [FOLDER_PROBE, 'remote get-url --push --all origin', 'remote get-url origin'].map((read) => inFolder(`${home}/projects/enrolled`, read));

// This tree's own worker-home.mjs, which a Home whose text a worker really runs commits under this path.
const WORKER_HOME_MODULE = 'scripts/lib/worker-home.mjs';
const WORKER_HOME_TEXT = readFileSync(new URL('./worker-home.mjs', import.meta.url), 'utf8');
// The request ID and the other arguments a Home check's command words, or those of another `call`, give `reviewedText`, or undefined
// for any other words.
/** @param {string[]} words @param {string} [reviewedText] @param {string} [call] */
function homeCheckOf(words, reviewedText = WORKER_HOME_TEXT, call = 'reportHome') {
  const [node, type, flag, text, request, ...given] = words;
  const program = reviewedText.trimEnd();
  if ([node, type, flag].join(' ') !== PREPARE_EXEC.slice(-3).join(' ') || !text?.startsWith(program) || !REQUEST_ID.test(request)) return undefined;
  return text.slice(program.length).includes(`${call}(...process.argv.slice(1))`) ? { request, given } : undefined;
}

const hcRun = (stdout, status = 0, stderr = '') => ({ status, stdout, stderr });
// The finished hc run of a worker command that printed `stdout`; `reply` replaces fields of its JSON.
/** @param {string} stdout @param {{ stderr?: string, code?: number | null, signal?: string, timed_out?: boolean, truncated?: boolean, stdout?: string }} [reply] */
const workerReply = (stdout, { stderr = '', ...reply } = {}) => hcRun(JSON.stringify({ code: 0, ms: 120, signal: null, stderr: Buffer.from(stderr).toString('base64'),
  stdout: Buffer.from(stdout).toString('base64'), timed_out: false, truncated: false, ...reply }));
// An `hc` listing `machines`, whose worker answers a command's words with the finished run `answer` gives.
const workerHc = (answer, machines = [WORKER_MACHINE]) => (args) => {
  if (args.join(' ') === 'machine ls --json') return hcRun(JSON.stringify({ machines }));
  const exec = args.includes('--eval') ? PREPARE_EXEC.slice(0, PREPARE_EXEC.indexOf('node')) : WORKER_EXEC;
  assert.deepEqual(args.slice(0, exec.length), exec);
  return answer(args.slice(exec.length));
};
// The coordinator's own `gh`: signed in as `login`, or unreadable where null, with every repository lookup answered `repository` and kept in `lookups`.
const localGh = ({ login = 'octocat', repository = JSON.stringify(ENROLLED_IDENTITY) } = /** @type {{ login?: string | null, repository?: string }} */ ({}), lookups = /** @type {string[][]} */ ([])) => (args) => {
  if (args.slice(0, 4).join(' ') === 'api user --jq .login') {
    if (login === null) throw new Error('the fixture login is unreadable');
    return `${login}\n`;
  }
  assert.deepEqual(args.slice(0, -1), REPOSITORY_LOOKUP);
  lookups.push(args);
  return repository;
};

const { checkWorker } = /** @type {{ checkWorker: (options: object) => number }} */ (/** @type {unknown} */ (coordinatorModule));

// `printed` is check-worker's one line refusing `project` at `check`; its cause.
function workerRefusal(printed, check, row, project = 'enrolled') {
  assert.equal(printed.length, 1, `${row}: ${printed.join('\n')}`);
  const { cause, ...verdict } = JSON.parse(printed[0]);
  assert.deepEqual(verdict, { machine: 'worker', project, runtime: 'claude', ready: false, check }, `${row}: ${printed[0]}`);
  assert.ok(typeof cause === 'string' && cause !== '', `${row}: ${printed[0]}`);
  return cause;
}

// new behaviour: card #608. Oracle: the plan's literal verdicts and command allowlist. The command names `Worker Home`, a look-alike here
// whose two listed projects are one folder, while the fake hc reads `worker-disk`, so a worker path resolved on this machine
// refuses the list. The Home's list blob has an empty replacement, so a read that honours replacements finds no entry.
test('ANTI-REGRESSION: check-worker reports a verified worker ready and a drifted one not ready through the real command', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const { root, calls, run, fake, git, realGit } = wireFixture(t, { listing: () => ({ spaces: [] }), useRealGit: true, privateCommands: true });
  const entry = (name, project) => ({ name, path: `projects/${name}`, repository: `${ENROLLED_OWNER}/${name}`, repositoryId: `R_${name}`,
    board: { tracker: 'github', owner: ENROLLED_OWNER, project }, coordinated: true });
  mkdirSync(join(root, '.agents'));
  mkdirSync(dirname(join(root, WORKER_HOME_MODULE)), { recursive: true });
  writeFileSync(join(root, WORKER_HOME_MODULE), WORKER_HOME_TEXT);
  writeFileSync(join(root, '.gitignore'), 'projects/\nworktrees/\n');
  writeFileSync(join(root, '.agents', 'factory-settings.json'), settingsText({ runtimes: ['claude'] }));
  writeFileSync(join(root, '.agents', 'home-projects.json'), JSON.stringify({ projects: [entry('enrolled', 7), entry('alias', 8)] }));
  git(root, 'add', '.gitignore', '.agents', 'scripts');
  git(root, 'commit', '-m', 'Home');
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const commit = git(root, 'rev-parse', 'HEAD');

  const disk = join(dirname(root), 'worker-disk');
  git(dirname(root), 'clone', '--quiet', root, disk);
  git(committedRoot(join(disk, 'projects', 'enrolled'), git), 'remote', 'add', 'origin', ENROLLED_ORIGIN);
  const workerHome = join(dirname(root), 'Worker Home');
  mkdirSync(join(workerHome, 'projects', 'enrolled'), { recursive: true });
  symlinkSync(join(workerHome, 'projects', 'enrolled'), join(workerHome, 'projects', 'alias'));
  const account = join(dirname(root), 'worker-account');
  mkdirSync(account);
  const emptyList = join(dirname(root), 'empty-list.json');
  writeFileSync(emptyList, JSON.stringify({ projects: [] }));
  git(root, 'replace', 'HEAD:.agents/home-projects.json', git(root, 'hash-object', '-w', emptyList));

  fake('gh', `const line = args.join(' ');
if (line === 'api user --jq .login --hostname github.com') process.stdout.write('octocat\\n');
else if (line === ${JSON.stringify([...REPOSITORY_LOOKUP, ENROLLED_ORIGIN].join(' '))}) process.stdout.write(${JSON.stringify(JSON.stringify(ENROLLED_IDENTITY))});
else { process.stderr.write('unexpected GitHub request: ' + line); process.exit(1); }`);
  // The reply is built as workerReply builds it, since the fake runs in its own process.
  fake('hc', `const [disk, workerHome, tools, exec, program, env] = ${JSON.stringify([disk, workerHome, WORKER_TOOLS, WORKER_EXEC, PREPARE_EXEC, ownEnvironment(account)])};
const { spawnSync } = require('node:child_process');
const encoded = (text) => Buffer.from(text).toString('base64');
const say = (stdout, stderr = '', code = 0) => process.stdout.write(JSON.stringify({ code, ms: 120, signal: null, stderr: encoded(stderr), stdout: encoded(stdout), timed_out: false, truncated: false }));
const words = args.slice(exec.length);
const onDisk = (given) => given.map((word) => word.replaceAll(workerHome, disk));
if (args.join(' ') === 'machine ls --json') process.stdout.write(${JSON.stringify(JSON.stringify({ machines: [WORKER_MACHINE] }))});
else if (args.slice(0, program.length).join(' ') === program.join(' ')) {
  const done = spawnSync(process.execPath, onDisk(args.slice(program.indexOf('node') + 1)), { encoding: 'utf8', env });
  say(done.stdout, done.stderr, done.status);
}
else if (args.slice(0, exec.length).join(' ') !== exec.join(' ')) process.exit(1);
else if (tools[words.join(' ')] !== undefined) say(tools[words.join(' ')]);
else if (words[0] !== 'git') process.exit(1);
else {
  const done = spawnSync(${JSON.stringify(realGit)}, onDisk(words.slice(1)), { encoding: 'utf8' });
  say(done.stdout.replaceAll(disk, workerHome), done.stderr, done.status);
}`);

  const command = ['check-worker', '--project', 'enrolled', '--machine', 'worker', '--home', workerHome];
  // A Home check is shown by what it gives its program, without the program's text and the request ID.
  const shown = (args) => {
    const homeCheck = homeCheckOf(args.slice(PREPARE_EXEC.indexOf('node')));
    return homeCheck ? [...args.slice(0, PREPARE_EXEC.length), ...homeCheck.given].join(' ') : args.join(' ');
  };
  const hcCalls = () => calls().filter(({ tool }) => tool === 'hc').map(({ args }) => shown(args));
  const onWorker = (line) => [...WORKER_EXEC, line].join(' ');
  const { 'gh api user --jq .login --hostname github.com': _login, ...versions } = WORKER_TOOLS;
  const allowed = ['machine ls --json', ...Object.keys(versions).map(onWorker), [...PREPARE_EXEC, workerHome, commit].join(' '),
    ...[...productReads(workerHome), 'gh api user --jq .login --hostname github.com'].map(onWorker)];

  const ready = run(command);
  assert.equal(ready.status, 0, ready.stdout + ready.stderr);
  assert.deepEqual(ready.stdout.trimEnd().split('\n').map((line) => JSON.parse(line)), [{ machine: 'worker', project: 'enrolled', runtime: 'claude', ready: true, commit }]);
  assert.deepEqual([...new Set(hcCalls())], allowed, 'every fact is read on the worker, in order, and nothing else is run there');

  const readyCalls = hcCalls().length;
  const elsewhere = run(command, {}, join(root, '.agents'));
  assert.equal(elsewhere.status, 1, elsewhere.stdout + elsewhere.stderr);
  workerRefusal(elsewhere.stdout.trimEnd().split('\n'), 'home', 'a folder inside the Home');
  assert.equal(hcCalls().length, readyCalls, 'a wrong folder reaches no worker');

  git(disk, 'commit', '--allow-empty', '-m', 'Drift');
  const drifted = run(command);
  assert.equal(drifted.status, 1, drifted.stdout + drifted.stderr);
  workerRefusal(drifted.stdout.trimEnd().split('\n'), 'checkout', 'a worker one commit ahead');

  // The worker clone holds each removed object, so a read allowed to fetch would add it and pass this check.
  git(root, 'remote', 'add', 'origin', disk);
  git(root, 'config', 'core.repositoryFormatVersion', '1');
  git(root, 'config', 'extensions.partialClone', 'origin');
  git(root, 'config', 'remote.origin.promisor', 'true');
  const store = join(root, '.git', 'objects');
  const stored = () => readdirSync(store, { recursive: true }).sort();
  const driftedCalls = hcCalls().length;
  // Stands in for a Git older than 2.45, such as 2.44, on the coordinator: it refuses --no-lazy-fetch and does not read
  // GIT_NO_LAZY_FETCH, so whatever else it is asked may fetch. The worker's side runs the real Git by its path.
  const oldGit = () => fake('git', `if (args.includes('--no-lazy-fetch')) { process.stderr.write('unknown option: --no-lazy-fetch\\n'); process.exit(129); }
const { GIT_NO_LAZY_FETCH: _unread, ...env } = process.env;
process.exit(require('node:child_process').spawnSync(${JSON.stringify(realGit)}, args, { env, stdio: 'inherit' }).status ?? 1);`);
  /** @type {[string, string, (() => void)?, RegExp?][]} */
  const incompleteHomes = [
    ['the project list missing from a partial clone', git(root, 'rev-parse', 'HEAD:.agents/home-projects.json')],
    ['the reviewed commit missing from a partial clone', commit],
    ['a coordinator whose Git is older than 2.45', commit, oldGit, /Git 2\.45/],
  ];
  for (const [row, object, arrange, cause] of incompleteHomes) {
    arrange?.();
    const file = join(store, object.slice(0, 2), object.slice(2));
    const held = join(dirname(root), 'held-object');
    renameSync(file, held);
    const before = stored();
    const incomplete = run(command);
    // A fetched object arrives in a pack, so the whole store is compared.
    assert.deepEqual(stored(), before, `${row}: the check fetched an object into the coordinator's Home`);
    assert.ok(!existsSync(file), row);
    assert.equal(incomplete.status, 1, `${row}: ${incomplete.stdout}${incomplete.stderr}`);
    const refused = workerRefusal(incomplete.stdout.trimEnd().split('\n'), 'home', row);
    if (cause) assert.match(refused, cause, row);
    assert.equal(hcCalls().length, driftedCalls, `${row}: an incomplete Home reaches no worker`);
    renameSync(held, file);
  }

  assert.deepEqual(hcCalls().filter((line) => !allowed.includes(line)), []);
  assert.deepEqual(calls().filter(({ tool }) => tool === 'herdr-app'), []);
  assert.deepEqual([...new Set(calls().filter(({ tool }) => tool === 'gh').map(({ args }) => args.join(' ')))].sort(),
    ['api user --jq .login --hostname github.com', [...REPOSITORY_LOOKUP, ENROLLED_ORIGIN].join(' ')], 'GitHub gets no board query');
});

/** @typedef {{ folder: string, home: string, worker: string, product: string }} CheckedWorker */
const GUARD_HOOK = '.claude/hooks/owner-menu.mjs';

// One sound Coordinator Home and worker, whose `workerCopy` gives each case its own copy. `check` runs check-worker on a copy, its worker
// running real Git and the sent text in processes of their own, each with the variables of `workerEnv` added. The text's
// process has an empty account folder, because it drops the variables that hide this machine's own Git configuration.
/** @param {import('node:test').TestContext} t */
function checkedWorkers(t) {
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'check-worker-')));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  /** @returns {CheckedWorker} */
  const placed = (folder) => ({ folder, home: join(folder, 'home'), worker: join(folder, 'worker'), product: join(folder, 'worker', 'projects', 'enrolled') });
  const sound = placed(join(scratch, 'sound'));
  committedRoot(sound.home, pinGit, { '.gitignore': 'projects/\nworktrees/\n', 'notes.md': 'reviewed\n', [WORKER_HOME_MODULE]: WORKER_HOME_TEXT,
    [GUARD_HOOK]: 'export const refuses = true;\n',
    '.agents/factory-settings.json': settingsText({ runtimes: ['claude'] }),
    '.agents/home-projects.json': JSON.stringify({ projects: [{ name: 'enrolled', path: 'projects/enrolled', repository: `${ENROLLED_OWNER}/enrolled`,
      repositoryId: 'R_enrolled', board: { tracker: 'github', owner: ENROLLED_OWNER, project: 7 }, coordinated: true }] }) });
  const commit = pinGit(sound.home, 'rev-parse', 'HEAD');
  pinGit(scratch, 'clone', '--quiet', sound.home, sound.worker);
  pinGit(committedRoot(sound.product), 'remote', 'add', 'origin', ENROLLED_ORIGIN);
  const account = join(scratch, 'account');
  mkdirSync(account);
  const gitEnv = { ...gitEnvironment(), GIT_CONFIG_GLOBAL: join(scratch, 'no-global-config'), GIT_CONFIG_NOSYSTEM: '1' };
  let copies = 0;
  const workerCopy = () => {
    const world = placed(join(scratch, `copy-${copies++}`));
    cpSync(sound.folder, world.folder, { recursive: true });
    return world;
  };
  /** @param {CheckedWorker} world @param {NodeJS.ProcessEnv} [workerEnv] */
  const check = (world, workerEnv = {}) => {
    const hc = workerHc((words) => {
      const scripted = WORKER_TOOLS[words.join(' ')];
      if (scripted !== undefined) return workerReply(scripted);
      assert.ok(words[0] === 'git' || homeCheckOf(words), 'the worker runs only Git and the Home check');
      const [file, env] = words[0] === 'git' ? ['git', gitEnv] : [process.execPath, ownEnvironment(account)];
      const done = spawnSync(file, words.slice(1), { cwd: scratch, encoding: 'utf8', env: { ...env, ...workerEnv } });
      return workerReply(done.stdout, { stderr: done.stderr, code: done.status });
    });
    /** @type {string[]} */
    const printed = [];
    const git = (args) => pinGit(world.home, ...args);
    const status = checkWorker({ project: 'enrolled', machine: 'worker', workerHome: world.worker, home: world.home, git, hc, gh: localGh(), platform: 'linux',
      readHome: () => coordinatorModule.readReviewedHome({ git, home: world.home, workerHome: world.worker }),
      print: (line) => printed.push(line) });
    return { status, printed };
  };
  return { commit, workerCopy, check };
}

// The file of the loose object `id` in the repository at `home`.
const looseObject = (home, id) => join(home, '.git', 'objects', id.slice(0, 2), id.slice(2));

// new behaviour: card #608. Oracle: the plan's literal check names, and the worker's Git files as this test reads them. Each row changes its own
// copy of one sound Home and worker, whose Git is real.
test('ANTI-REGRESSION: check-worker refuses a worker checkout that real Git does not show as the reviewed Home, and leaves an ordinary one unchanged',
  { skip: process.platform === 'win32' && 'check-worker refuses to run on Windows' }, (t) => {
    assert.equal(typeof coordinatorModule.checkWorker, 'function');
    const { commit, workerCopy, check: checkCopy } = checkedWorkers(t);
    const gitFiles = ({ worker, product }) => Object.fromEntries([worker, product].flatMap((folder) =>
      readdirSync(join(folder, '.git'), { recursive: true, withFileTypes: true }).filter((file) => file.isFile())
        .map((file) => join(file.parentPath, file.name)).sort().map((path) => [path, readFileSync(path, 'hex')])));

    // Each row's change, which returns any variables every command on the worker sees.
    /** @type {[string, string, (world: CheckedWorker) => NodeJS.ProcessEnv | void][]} */
    const rows = [
      ['an ordinary worker whose tracked file has an old timestamp', 'ready', ({ worker }) => utimesSync(join(worker, 'notes.md'), 1e9, 1e9)],
      ['a Home and worker one commit ahead of the reviewed main', 'home', ({ home, worker }) => {
        pinGit(home, 'commit', '--allow-empty', '-m', 'Unreviewed');
        pinGit(worker, 'fetch', '--quiet', home, 'main');
        pinGit(worker, 'merge', '--quiet', '--ff-only', 'FETCH_HEAD');
      }],
      ['an entry the reviewed list keeps local', 'entry', ({ home }) => {
        const list = join(home, '.agents', 'home-projects.json');
        const { projects: [entry] } = JSON.parse(readFileSync(list, 'utf8'));
        writeFileSync(list, JSON.stringify({ projects: [{ ...entry, coordinated: false }] }));
        pinGit(home, 'commit', '--quiet', '-m', 'Local only', '--', '.agents/home-projects.json');
        pinGit(home, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
      }],
      ['the reviewed commit on another branch', 'checkout', ({ worker }) => { pinGit(worker, 'switch', '--quiet', '-c', 'other'); }],
      ['a common directory elsewhere', 'checkout', ({ folder, worker }) => {
        cpSync(join(worker, '.git'), join(folder, 'common'), { recursive: true });
        writeFileSync(join(worker, '.git', 'commondir'), `${join(folder, 'common')}\n`);
      }],
      // The Home check drops the variable, and the read of the product clone still sees it.
      ['GIT_DIR naming a linked worktree on main', 'clone', ({ folder, worker }) => {
        pinGit(worker, 'worktree', 'add', '--quiet', '--detach', join(folder, 'linked'));
        const admin = join(worker, '.git', 'worktrees', 'linked');
        writeFileSync(join(admin, 'HEAD'), 'ref: refs/heads/main\n');
        return { GIT_DIR: admin };
      }],
      // The clone's origin holds the commit, so a read allowed to fetch would add it and pass.
      ['the reviewed commit missing from a partial clone', 'checkout', ({ worker }) => {
        pinGit(worker, 'config', 'core.repositoryFormatVersion', '1');
        pinGit(worker, 'config', 'extensions.partialClone', 'origin');
        pinGit(worker, 'config', 'remote.origin.promisor', 'true');
        rmSync(join(worker, '.git', 'objects', commit.slice(0, 2), commit.slice(2)));
      }],
      ['a tracked file edited', 'clean', ({ worker }) => writeFileSync(join(worker, 'notes.md'), 'edited\n')],
      ['an edit staged and the file restored', 'clean', ({ worker }) => {
        writeFileSync(join(worker, 'notes.md'), 'edited\n');
        pinGit(worker, 'add', 'notes.md');
        writeFileSync(join(worker, 'notes.md'), 'reviewed\n');
      }],
      ['an edit staged and left in place', 'clean', ({ worker }) => {
        writeFileSync(join(worker, 'notes.md'), 'edited\n');
        pinGit(worker, 'add', 'notes.md');
      }],
      ['a new file', 'clean', ({ worker }) => writeFileSync(join(worker, 'new.md'), 'new\n')],
      ['a product clone symlinked out of the Home', 'clone', ({ folder, product }) => {
        renameSync(product, join(folder, 'outside'));
        symlinkSync(join(folder, 'outside'), product);
      }],
      ['a product clone whose working tree is its parent folder', 'clone', ({ product }) => { pinGit(product, 'config', 'core.worktree', dirname(product)); }],
    ];
    for (const [row, check, change] of rows) {
      const world = workerCopy();
      const workerEnv = change(world) ?? {};
      const before = gitFiles(world);
      const { status, printed } = checkCopy(world, workerEnv);
      const after = gitFiles(world);
      if (check === 'ready') {
        assert.equal(status, 0, `${row}: ${printed.join('\n')}`);
        assert.deepEqual(printed.map((line) => JSON.parse(line)), [{ machine: 'worker', project: 'enrolled', runtime: 'claude', ready: true, commit }], row);
        assert.ok(isDeepStrictEqual(after, before), `${row}: the check changed a file under .git`);
      } else {
        workerRefusal(printed, check, row);
        assert.equal(status, 1, row);
        assert.deepEqual(Object.keys(after), Object.keys(before), `${row}: the check added a file, such as a fetched object, under .git`);
      }
    }
  });

// new behaviour: card #817. Oracle: the card's tolerated drift, the plan's literal check names, and the worker's disk before and after. The worker's
// origin is a Home that can answer a fetch, which would leave its own file behind.
test('ANTI-REGRESSION: 817 check-worker: an equivalent worker Home is ready once the lead has its commit, and nothing on the worker is fetched or written',
  { skip: process.platform === 'win32' && 'check-worker refuses to run on Windows' }, (t) => {
    const { commit, workerCopy, check } = checkedWorkers(t);
    const addWikiPage = (home) => {
      mkdirSync(join(home, 'wiki'));
      writeFileSync(join(home, 'wiki', 'index.md'), '# Wiki\n');
      pinGit(home, 'add', 'wiki/index.md');
      pinGit(home, 'commit', '--quiet', '-m', 'Wiki page');
      pinGit(home, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    };
    /** @param {CheckedWorker} world @param {string} row */
    const checkUntouched = (world, row) => {
      const before = diskState(world.worker);
      const verdict = check(world);
      assert.deepEqual(differences(before, diskState(world.worker)), [], `${row}: the check changed the worker`);
      return verdict;
    };
    /** @param {CheckedWorker} world @param {string} row @param {string} reviewed the lead's reviewed commit */
    const ready = (world, row, reviewed) => {
      const { status, printed } = checkUntouched(world, row);
      assert.deepEqual(printed.map((line) => JSON.parse(line)), [{ machine: 'worker', project: 'enrolled', runtime: 'claude', ready: true, commit: reviewed }], row);
      assert.equal(status, 0, row);
    };
    /** @param {CheckedWorker} world @param {string} row */
    const refused = (world, row) => {
      const { status, printed } = checkUntouched(world, row);
      workerRefusal(printed, 'checkout', row);
      assert.equal(status, 1, row);
    };

    const ahead = workerCopy();
    addWikiPage(ahead.worker);
    refused(ahead, 'a worker at a wiki commit the lead lacks');
    pinGit(ahead.home, 'fetch', '--quiet', ahead.worker, 'main:refs/remotes/origin/main');
    ready(ahead, 'the same worker once the lead has fetched its commit', commit);

    const behind = workerCopy();
    addWikiPage(behind.home);
    pinGit(behind.worker, 'fetch', '--quiet', behind.home, 'main:refs/remotes/origin/main');
    ready(behind, 'a worker one wiki commit behind', pinGit(behind.home, 'rev-parse', 'HEAD'));

    const incomplete = workerCopy();
    rmSync(looseObject(incomplete.worker, pinGit(incomplete.worker, 'rev-parse', `HEAD:${GUARD_HOOK}`)));
    refused(incomplete, 'a worker at the reviewed commit missing the blob of a guard file');
  });

// new behaviour: card #608. Oracle: the plan's literal check names. Every row changes one fact of a worker the first row proves ready at the
// lowest accepted versions, with GitHub names in another letter case, so nothing else can refuse it.
test('ANTI-REGRESSION: check-worker refuses every worker reply it cannot verify and prints none of its text', (t) => {
  assert.equal(typeof coordinatorModule.checkWorker, 'function');
  const WORKER_HOME = '/Users/worker/Home';
  const CLONE = `${WORKER_HOME}/projects/enrolled`;
  const [cloneProbe, pushOrigin, fetchOrigin] = productReads(WORKER_HOME);
  const LOGIN = 'gh api user --jq .login --hostname github.com';
  // A JSON parse error quotes only the first ten characters, so they hold the control character and a word no credential redaction removes.
  const HOSTILE = '\u001bwire-leak ghp_fixture';
  const NODE = 'v26.15.1\n';
  const listed = { name: 'enrolled', path: CLONE, repository: `${ENROLLED_OWNER}/enrolled`, repositoryId: 'R_enrolled',
    board: { tracker: 'github', owner: ENROLLED_OWNER, project: 7 }, coordinated: true };
  const { repositoryId: _id, ...unidentified } = listed;
  const soundReplies = {
    ...Object.fromEntries(Object.entries(WORKER_TOOLS).map(([line, stdout]) => [line, workerReply(stdout)])),
    'git --version': workerReply('git version 2.45.0\n'),
    'node --version': workerReply(NODE),
    [cloneProbe]: workerReply(`${CLONE}\n${CLONE}/.git\n${CLONE}/.git\n`),
    [pushOrigin]: workerReply('https://github.com/Enrolled-Owner/enrolled.git\n'),
    [fetchOrigin]: workerReply('https://github.com/Enrolled-Owner/enrolled.git\n'),
    [LOGIN]: workerReply('OctoCat\n'),
  };
  const otherOrigin = workerReply(`https://github.com/${ENROLLED_OWNER}/wire-leak.git\n`);

  // A local link to the right folder: the same place on this machine, but not the path the worker is asked about.
  const scratch = mkdtempSync(join(tmpdir(), 'check-worker-link-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  mkdirSync(join(scratch, 'projects', 'enrolled'), { recursive: true });
  symlinkSync(join(scratch, 'projects', 'enrolled'), join(scratch, 'link'), 'junction');

  const REVIEWED_TEXT = '// the reviewed text\n';
  const lead = committedRoot(join(scratch, 'lead'), pinGit, { [WORKER_HOME_MODULE]: REVIEWED_TEXT });
  const reviewed = pinGit(lead, 'rev-parse', 'HEAD');
  // A commit this machine holds and has not fetched as its origin's main.
  const unreviewed = pinGit(lead, 'commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'Unreviewed');
  /** @param {{ request?: string, code?: string | null, head?: string | null }} reply @param {Parameters<typeof workerReply>[1]} [run] */
  const homeReply = (reply, run) => workerReply(`${JSON.stringify({ code: null, head: reviewed, ...reply })}\n`, run);

  /** @typedef {{ projects?: import('./home-project.mjs').HomeProjectEntry[], project?: string, workerHome?: string, settings?: object, machines?: (typeof WORKER_MACHINE)[], replies?: Record<string, ReturnType<typeof hcRun>>, home?: (request: string) => ReturnType<typeof hcRun>, local?: Parameters<typeof localGh>[0], platform?: NodeJS.Platform }} WorkerFacts */
  /** @param {WorkerFacts} facts */
  const judge = ({ projects = [listed], project = 'enrolled', workerHome = WORKER_HOME, settings = {}, machines, replies = {}, home = (request) => homeReply({ request }), local, platform = 'linux' }) => {
    const answers = { ...soundReplies, ...replies };
    const printed = [];
    const lookups = [];
    /** @type {string[][]} */
    const homeChecks = [];
    const status = checkWorker({ project, machine: 'worker', workerHome, platform, gh: localGh(local, lookups), print: (line) => printed.push(line),
      home: lead, git: (args) => pinGit(lead, ...args),
      readHome: () => ({ commit: reviewed, projects, settings: readSettingsHeader(settingsText({ runtimes: ['claude'], ...settings }), 'the reviewed settings') }),
      hc: workerHc((words) => {
        const homeCheck = homeCheckOf(words, REVIEWED_TEXT);
        if (!homeCheck) return answers[words.join(' ')] ?? hcRun('', 1, 'the fixture worker has no such command');
        homeChecks.push(homeCheck.given);
        return home(homeCheck.request);
      }, machines) });
    return { status, printed, lookups, homeChecks };
  };

  const ready = judge({ local: { repository: JSON.stringify({ ...ENROLLED_IDENTITY, nameWithOwner: 'Enrolled-Owner/Enrolled' }) } });
  assert.deepEqual(ready.printed.map((line) => JSON.parse(line)), [{ machine: 'worker', project: 'enrolled', runtime: 'claude', ready: true, commit: reviewed }]);
  assert.equal(ready.status, 0);
  assert.deepEqual(ready.homeChecks, [[WORKER_HOME, reviewed]]);

  const sshOrigin = workerReply('ssh://ghp_fixture@github.com/Enrolled-Owner/enrolled.git\n');
  const overSsh = judge({ replies: { [pushOrigin]: sshOrigin, [fetchOrigin]: sshOrigin } });
  assert.equal(overSsh.status, 0, overSsh.printed.join('\n'));
  assert.deepEqual(overSsh.lookups, [[...REPOSITORY_LOOKUP, ENROLLED_ORIGIN]], "the worker's own origin text never reaches the local gh");

  // The Home asked for holds a literal replacement character where the worker's Git prints the byte 0xff, which is not UTF-8.
  const UNDECODABLE_HOME = '/Users/worker/Home\ufffd';
  const UNDECODABLE_CLONE = `${UNDECODABLE_HOME}/projects/enrolled`;
  const [undecodableProbe, undecodablePush, undecodableFetch] = productReads(UNDECODABLE_HOME);
  const undecodableReply = (text) => workerReply('', { stdout: Buffer.from(text.replaceAll('\ufffd', '\xff'), 'latin1').toString('base64') });

  const nodeReply = (reply) => ({ replies: { 'node --version': workerReply(NODE, reply) } });
  /** @type {[string, string, WorkerFacts][]} */
  const rows = [
    ['a Windows coordinator', 'home', { platform: 'win32' }],
    ['a project the reviewed list does not coordinate', 'entry', { projects: [{ ...listed, name: 'alias', path: `${WORKER_HOME}/projects/alias` }] }],
    ['an entry with no repositoryId', 'entry', { projects: [unidentified] }],
    ['a name that is not portable', 'entry', { project: 'Example Project', projects: [{ ...listed, name: 'Example Project', path: `${WORKER_HOME}/projects/Example Project` }] }],
    ['an absolute path for another machine', 'entry', { projects: [{ ...listed, path: '/home/owner/clones/enrolled' }] }],
    ['a local link to the right path', 'entry', { workerHome: scratch, projects: [{ ...listed, path: join(scratch, 'link') }] }],
    ['settings without Claude Code', 'settings', { settings: { runtimes: ['codex'] } }],
    ['settings with Herdr off', 'settings', { settings: { herdr: false } }],
    ['a machine that is not listed', 'machine', { machines: [] }],
    ['a machine listed twice', 'machine', { machines: [WORKER_MACHINE, WORKER_MACHINE] }],
    ['a machine that is not connected', 'machine', { machines: [{ ...WORKER_MACHINE, state: 'needs_login' }] }],
    ['no Claude Code', 'claude', { replies: { 'claude --version': hcRun('', 1, HOSTILE) } }],
    ['Git 2.44', 'git', { replies: { 'git --version': workerReply('git version 2.44.4\n') } }],
    ['Node.js 26.15.0', 'node', { replies: { 'node --version': workerReply('v26.15.0\n') } }],
    ['a prerelease of the lowest Node.js', 'node', { replies: { 'node --version': workerReply('v26.15.1-pre\n') } }],
    ['a release candidate of the lowest Git', 'git', { replies: { 'git --version': workerReply('git version 2.45.0.rc1\n') } }],
    ['a version reply that names no version', 'node', { replies: { 'node --version': workerReply(HOSTILE) } }],
    // Each of these replies carries an acceptable version, so only the named field can refuse it.
    ['hc exit 1', 'node', { replies: { 'node --version': { ...workerReply(NODE), status: 1, stderr: HOSTILE } } }],
    ['a reply that is not JSON', 'node', { replies: { 'node --version': hcRun(HOSTILE) } }],
    ['a command that failed', 'node', nodeReply({ code: 1, stderr: HOSTILE })],
    ['a command a signal ended', 'node', nodeReply({ signal: 'SIGTERM', stderr: HOSTILE })],
    ['a command that timed out', 'node', nodeReply({ timed_out: true, stderr: HOSTILE })],
    ['truncated output', 'node', nodeReply({ truncated: true, stderr: HOSTILE })],
    ['output that is not base64', 'node', nodeReply({ stdout: `!${Buffer.from(NODE).toString('base64')}` })],
    ['a platform the Home check does not run on', 'git', { home: (request) => homeReply({ request, code: 'platform', head: null }) }],
    ['a Home off the reviewed main', 'checkout', { home: (request) => homeReply({ request, code: 'home-commit' }) }],
    ['a Home that differs in a compared file', 'checkout', { home: (request) => homeReply({ request, code: 'home-differs' }) }],
    ['a Home check that threw', 'checkout', { home: (request) => homeReply({ request, code: 'internal', head: null }) }],
    ['a changed file', 'clean', { home: (request) => homeReply({ request, code: 'home-changed' }) }],
    ['an unknown Home code', 'checkout', { home: (request) => homeReply({ request, code: HOSTILE }) }],
    ['a Home reply to another request', 'checkout', { home: () => homeReply({ request: '00000000-0000-4000-8000-000000000817' }) }],
    ['a Home reply that is not JSON', 'checkout', { home: () => workerReply(HOSTILE) }],
    ['a sound Home reply beside error output', 'checkout', { home: (request) => homeReply({ request }, { stderr: HOSTILE }) }],
    ['a malformed Home head', 'checkout', { home: (request) => homeReply({ request, head: `${reviewed} ${HOSTILE}` }) }],
    ['a Home head this machine does not hold', 'checkout', { home: (request) => homeReply({ request, head: OID }) }],
    ["a Home head this machine holds off its origin's main", 'checkout', { home: (request) => homeReply({ request, head: unreviewed }) }],
    ['a Home path that is not UTF-8', 'clone', { workerHome: UNDECODABLE_HOME, projects: [{ ...listed, path: UNDECODABLE_CLONE }], replies: {
      [undecodableProbe]: undecodableReply(`${UNDECODABLE_CLONE}\n${UNDECODABLE_CLONE}/.git\n${UNDECODABLE_CLONE}/.git\n`),
      [undecodablePush]: soundReplies[pushOrigin],
      [undecodableFetch]: soundReplies[fetchOrigin],
    } }],
    ['another origin', 'repository', { replies: { [pushOrigin]: otherOrigin, [fetchOrigin]: otherOrigin } }],
    ['unusable repository metadata', 'repository', { local: { repository: '{}' } }],
    ['another repository name with the right ID', 'repository', { local: { repository: JSON.stringify({ ...ENROLLED_IDENTITY, nameWithOwner: `${ENROLLED_OWNER}/renamed` }) } }],
    ['another repository ID with the right name', 'repository', { local: { repository: JSON.stringify({ ...ENROLLED_IDENTITY, id: 'R_other' }) } }],
    ['another account', 'account', { replies: { [LOGIN]: workerReply('wire-leak\n') } }],
    ['an unreadable worker account', 'account', { replies: { [LOGIN]: workerReply('', { code: 1, stderr: HOSTILE }) } }],
    ['an unreadable local account', 'account', { local: { login: null } }],
  ];
  for (const [row, check, facts] of rows) {
    const { status, printed, lookups } = judge(facts);
    const cause = workerRefusal(printed, check, row, facts.project);
    assert.equal(status, 1, row);
    assert.doesNotMatch(cause, /Cannot read properties|is not a function/, `${row}: a crash is not a verdict`);
    for (const text of ['wire-leak', 'ghp_fixture', '\u001b']) assert.ok(!cause.includes(text), `${row}: the cause prints the worker's text; ${printed[0]}`);
    if (row === 'another origin') assert.deepEqual(lookups, [], 'an origin that does not match is never looked up on GitHub');
  }
});

// new behaviour: card #608. Oracle: the command's documented usage. Each malformed shape changes one thing in a valid one.
test('check-worker arguments: only the documented order, valid names and a normalized absolute Home are accepted', () => {
  assert.equal(typeof coordinatorModule.parseWorkerCheck, 'function');
  const words = (project, machine, home) => ['--project', project, '--machine', machine, '--home', home];
  assert.deepEqual(coordinatorModule.parseWorkerCheck(words('enrolled', 'worker', '/Users/worker/Worker Home')),
    { project: 'enrolled', machine: 'worker', workerHome: '/Users/worker/Worker Home' });
  for (const malformed of [
    ['--project', 'enrolled', '--machine', 'worker'],
    ['--machine', 'worker', '--project', 'enrolled', '--home', '/srv/home'],
    [...words('enrolled', 'worker', '/srv/home'), 'extra'],
    words('enrolled\nother', 'worker', '/srv/home'),
    ...['a/b', '-x'].map((machine) => words('enrolled', machine, '/srv/home')),
    ...['relative', '/', '/a/../b', '/a/', '/a\nb'].map((home) => words('enrolled', 'worker', home)),
  ]) assert.equal(coordinatorModule.parseWorkerCheck(malformed), undefined, JSON.stringify(malformed));
});

// new behaviour: card #676. Oracle: the command's documented usage. Each malformed shape changes one thing in a valid one.
test('676 prepare-worker arguments: only the documented order, a valid name and a safe whole card number are accepted', () => {
  assert.equal(typeof coordinatorModule.parseWorkerPreparation, 'function');
  const words = (project, card) => ['--project', project, card];
  assert.deepEqual(coordinatorModule.parseWorkerPreparation(words('enrolled', '676')), { project: 'enrolled', card: 676 });
  for (const malformed of [
    ...['0', '-5', '6.5', 'five', '9007199254740993'].map((card) => words('enrolled', card)),
    ['--project', 'enrolled'],
    [...words('enrolled', '676'), 'extra'],
    ['676'],
    ['--project', '676'],
    ...['', '-x', 'enrolled\nother'].map((project) => words(project, '676')),
    ['676', '--project', 'enrolled'],
  ]) assert.equal(coordinatorModule.parseWorkerPreparation(malformed), undefined, JSON.stringify(malformed));
});

// What the reviewed Home of the preparation tests holds.
const PREPARED_HOME = '/Users/worker/Home';
const PREPARED_ENTRY = { name: 'enrolled', path: `${PREPARED_HOME}/projects/enrolled`, repository: `${ENROLLED_OWNER}/enrolled`, repositoryId: 'R_enrolled',
  board: { tracker: 'github', owner: ENROLLED_OWNER, project: 7 }, coordinated: true };
const CLONE_MAIN = 'c'.repeat(40);

/** @typedef {{ request?: string, ready: boolean, code?: string, commit?: string, homeMain?: string, cloneMain?: string, cause?: string }} PreparationReply */
/** @typedef {{ platform?: NodeJS.Platform, project?: string, commit?: string, projects?: object[], settings?: object, origin?: string, readFleet?: () => object, readHome?: () => object, answer?: (request: string | undefined) => ReturnType<typeof hcRun> }} PreparationFacts */

// A real Coordinator Home whose reviewed commit declares `worker-job` and whose `earlier` commit does not. `unmerged` is a commit it holds on no
// branch. `prepare` runs one preparation of card 676 that is sound but for `facts`, the Home's address being `origin` and its worker answering
// `answer`, a sound ready reply unless given, and returns what it printed and called.
function preparationFixture(t) {
  const { prepareWorker } = /** @type {{ prepareWorker: (options: object) => number }} */ (/** @type {unknown} */ (coordinatorModule));
  const scratch = mkdtempSync(join(tmpdir(), 'prepare-worker-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const home = committedRoot(join(scratch, 'home'), pinGit, { [WORKFLOW_CAPABILITIES]: BOUND_CAPABILITIES, 'scripts/lib/worker-home.mjs': '// the reviewed text\n' });
  const earlier = pinGit(home, 'rev-parse', 'HEAD');
  writeFileSync(join(home, WORKFLOW_CAPABILITIES), '{"capabilities":["settled-root-advance","project-bound-publish","worker-job"]}\n');
  pinGit(home, 'commit', '-am', 'Declare worker jobs');
  const reviewed = pinGit(home, 'rev-parse', 'HEAD');
  pinGit(home, 'update-ref', FETCHED_MAIN, reviewed);
  pinGit(home, 'remote', 'add', 'origin', HOME_ORIGIN);
  const unmerged = pinGit(home, 'commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'Unmerged');

  /** @param {PreparationReply} reply */
  const replying = (reply) => workerReply(`${JSON.stringify(reply)}\n`);
  /** @param {string | undefined} request @returns {PreparationReply} */
  const ready = (request) => ({ request, ready: true, commit: reviewed, homeMain: reviewed, cloneMain: CLONE_MAIN });
  /** @param {PreparationFacts} [facts] */
  const prepare = ({ platform = 'linux', project = 'enrolled', commit = reviewed, projects = [PREPARED_ENTRY], settings = {}, origin = HOME_ORIGIN,
    readFleet = () => ({ workers: new Map([['worker', 2]]), placement: new Map([[project, 'worker']]), homes: new Map([['worker', PREPARED_HOME]]) }),
    readHome = () => ({ commit, projects, settings: readSettingsHeader(settingsText({ runtimes: ['claude'], ...settings }), 'the reviewed settings') }),
    answer = (request) => replying(ready(request)) } = {}) => {
    /** @type {string[]} */
    const printed = [];
    /** @type {string[][]} */
    const hcCalls = [];
    /** @type {string[][]} */
    const gitCalls = [];
    pinGit(home, 'remote', 'set-url', 'origin', origin);
    const requestOf = (args) => args.slice(PREPARE_EXEC.length + 1).find((word) => REQUEST_ID.test(word));
    const status = prepareWorker({ readFleet, readHome, home, project, card: 676, platform, print: (line) => printed.push(line),
      git: (args) => {
        gitCalls.push(args);
        return pinGit(home, ...args);
      },
      hc: (args) => {
        hcCalls.push(args);
        return answer(requestOf(args));
      } });
    return { status, printed, hcCalls, gitCalls, requests: hcCalls.map(requestOf) };
  };
  return { earlier, reviewed, unmerged, replying, ready, prepare };
}

// The one line that refuses card 676 with `code`.
const preparationRefusal = (code, { machine = /** @type {string | null} */ ('worker'), project = 'enrolled' } = {}) =>
  JSON.stringify({ machine, project, runtime: 'claude', card: 676, ready: false, code });

// new behaviour: card #676. Oracle: the plan's refusal codes and printed line. The first call proves the setup sound, so each row is refused for the
// one thing it breaks. readReviewedHome leaves a project that is not coordinated out of its list, so that row lists only another project.
test('ANTI-REGRESSION: 676 prepare-worker: each refusal the Coordinator makes itself has its own code and reaches no worker', (t) => {
  assert.equal(typeof /** @type {{ prepareWorker?: unknown }} */ (coordinatorModule).prepareWorker, 'function');
  const { earlier, prepare } = preparationFixture(t);
  const sound = prepare();
  assert.equal(sound.status, 0, sound.printed.join('\n'));
  assert.equal(sound.hcCalls.length, 1);

  const { repositoryId: _id, ...unidentified } = PREPARED_ENTRY;
  const UNPORTABLE = 'Example Project';
  const workers = new Map([['worker', 2]]);
  const placement = new Map([['enrolled', 'worker']]);
  const homes = new Map([['worker', PREPARED_HOME]]);
  /** @type {[string, string, PreparationFacts, { machine?: string | null, project?: string }?][]} */
  const rows = [
    ['a Windows coordinator', 'platform', { platform: 'win32' }, { machine: null }],
    ['an unreadable lead file', 'lead', { readFleet: () => { throw new Error('the fixture lead file is unreadable'); } }, { machine: null }],
    ['a project placed on no worker', 'lead', { readFleet: () => ({ workers, placement: new Map(), homes }) }, { machine: null }],
    ['a worker with no Home path', 'lead', { readFleet: () => ({ workers, placement, homes: new Map() }) }],
    ['a reviewed commit that cannot be read', 'reviewed-home', { readHome: () => { throw new Error('wire-leak'); } }],
    ['a project the reviewed list does not hold', 'reviewed-home', { projects: [] }],
    ['a project the reviewed list does not coordinate', 'reviewed-home', { projects: [{ ...PREPARED_ENTRY, name: 'alias', path: `${PREPARED_HOME}/projects/alias` }] }],
    ['an entry with no repositoryId', 'reviewed-home', { projects: [unidentified] }],
    ['a name that is not portable', 'reviewed-home',
      { project: UNPORTABLE, projects: [{ ...PREPARED_ENTRY, name: UNPORTABLE, path: `${PREPARED_HOME}/projects/${UNPORTABLE}` }] }, { project: UNPORTABLE }],
    ['an entry at another path', 'reviewed-home', { projects: [{ ...PREPARED_ENTRY, path: '/home/owner/clones/enrolled' }] }],
    ['settings with Herdr off', 'reviewed-home', { settings: { herdr: false } }],
    ['settings without Claude Code', 'reviewed-home', { settings: { runtimes: ['codex'] } }],
    ['a Home address that holds a token', 'reviewed-home', { origin: `https://x-access-token:wire-leak@github.com/${ENROLLED_OWNER}/home.git` }],
    ['a Home address that holds a token after the path', 'reviewed-home', { origin: `https://github.com/${ENROLLED_OWNER}/home.git?access_token=wire-leak` }],
    ['a Home address on another host', 'reviewed-home', { origin: `https://github.example.com/${ENROLLED_OWNER}/home.git` }],
    ['a Home address over plain HTTP', 'reviewed-home', { origin: `http://github.com/${ENROLLED_OWNER}/home.git` }],
    ['a reviewed commit that declares no worker jobs', 'capability', { commit: earlier }],
  ];
  const observed = {};
  const expected = {};
  for (const [row, code, facts, subject] of rows) {
    const { status, printed, hcCalls } = prepare(facts);
    observed[row] = { status, printed, workerCalls: hcCalls.length };
    expected[row] = { status: 1, printed: [preparationRefusal(code, subject)], workerCalls: 0 };
  }
  assert.deepEqual(observed, expected);
});

// new behaviour: card #676. Oracle: the plan's literal call words, acceptance list and printed lines. Each refused reply breaks one thing in a
// sound one. The calls are compared after the command returns, because a throw inside the fake would read as the refusal expected here.
test('ANTI-REGRESSION: 676 prepare-worker: a worker reply that fails a check is refused and none of its text is printed', (t) => {
  assert.equal(typeof /** @type {{ prepareWorker?: unknown }} */ (coordinatorModule).prepareWorker, 'function');
  const { earlier, reviewed, unmerged, replying, ready, prepare } = preparationFixture(t);
  const SENTINEL = 'wire-leak';
  const OTHER_REQUEST = '00000000-0000-4000-8000-000000000676';
  const READY_LINE = JSON.stringify({ machine: 'worker', project: 'enrolled', runtime: 'claude', card: 676, ready: true,
    commit: reviewed, homeMain: reviewed, cloneMain: CLONE_MAIN });
  const REFUSED = preparationRefusal('worker');
  // A sound ready reply that also holds the sentinel, with `changes` made to it.
  /** @param {string | undefined} request @param {Partial<PreparationReply>} [changes] */
  const leaking = (request, changes) => ({ ...ready(request), cause: SENTINEL, ...changes });
  /** @type {ReturnType<typeof hcRun> | undefined} */
  let previous;

  /** @type {[string, string, NonNullable<PreparationFacts['answer']>][]} */
  const rows = [
    ['a sound ready reply', READY_LINE, (request) => (previous = replying(ready(request)))],
    ["the previous call's ready reply", REFUSED, () => {
      assert.ok(previous);
      return previous;
    }],
    ['a sound ready reply with an extra field', READY_LINE, (request) => replying(leaking(request))],
    ['a sound refused reply with an extra field', preparationRefusal('pin-damaged'), (request) => replying({ request, ready: false, code: 'pin-damaged', cause: SENTINEL })],
    ['a reply that is not JSON', REFUSED, () => workerReply(SENTINEL)],
    ['a sound reply beside error output', REFUSED, (request) => workerReply(JSON.stringify(ready(request)), { stderr: SENTINEL })],
    ['a refused reply to another request', REFUSED, () => replying({ request: OTHER_REQUEST, ready: false, code: 'pin-damaged', cause: SENTINEL })],
    ['another commit', REFUSED, (request) => replying(leaking(request, { commit: earlier }))],
    ['a malformed Home main', REFUSED, (request) => replying(leaking(request, { homeMain: `${reviewed} ${SENTINEL}` }))],
    ['a Home main on no branch of this Home', preparationRefusal('home-commit'), (request) => replying(leaking(request, { homeMain: unmerged }))],
    ['a malformed clone main', REFUSED, (request) => replying(leaking(request, { cloneMain: `${CLONE_MAIN} ${SENTINEL}` }))],
    ['an unknown code', REFUSED, (request) => replying({ request, ready: false, code: SENTINEL })],
    ['a code only the Coordinator may give', REFUSED, (request) => replying({ request, ready: false, code: 'lead', cause: SENTINEL })],
    ['a failed run', REFUSED, (request) => workerReply(JSON.stringify(leaking(request)), { code: 1 })],
  ];
  const observed = {};
  const expected = {};
  for (const [row, line, answer] of rows) {
    const { status, printed, hcCalls, gitCalls, requests } = prepare({ answer });
    assert.match(String(requests[0]), REQUEST_ID, `${row}: the worker is given a request identifier`);
    // The word between the two parts is the program text.
    observed[row] = { status, printed, leaks: printed.join('\n').includes(SENTINEL), gitCalls,
      calls: hcCalls.map((args) => args.slice(0, PREPARE_EXEC.length)), given: hcCalls.map((args) => args.slice(PREPARE_EXEC.length + 1)) };
    expected[row] = { status: line === READY_LINE ? 0 : 1, printed: [line], leaks: false,
      gitCalls: [['remote', 'get-url', '--push', '--all', 'origin'], ['remote', 'get-url', 'origin'], ['cat-file', 'blob', `${reviewed}:scripts/lib/worker-home.mjs`]],
      calls: [PREPARE_EXEC], given: [[requests[0], HOME_ORIGIN, PREPARED_HOME, 'enrolled', '676', reviewed]] };
  }
  assert.deepEqual(observed, expected);
});

// A bare copy of the repository `from`, made at `at`, whose path it returns.
function bareCopy(git, from, at) {
  git(dirname(at), 'clone', '--quiet', '--bare', from, at);
  return at;
}

// Pushes a tagged commit that adds the file `path` to main of the bare repository `remote`, and returns the commit.
function pushCommit(git, remote, path) {
  const checkout = mkdtempSync(join(dirname(remote), 'push-'));
  git(checkout, 'clone', '--quiet', remote, '.');
  const pushed = commitFile(git, checkout, path, 'pushed\n');
  git(checkout, 'tag', `pushed-${pushed}`);
  git(checkout, 'push', '--quiet', '--tags', 'origin', 'main');
  return pushed;
}

// Commits the file `path` with the contents `text` in the checkout `folder`, and returns the commit.
function commitFile(git, folder, path, text) {
  mkdirSync(dirname(join(folder, path)), { recursive: true });
  writeFileSync(join(folder, path), text);
  git(folder, 'add', '--', path);
  git(folder, 'commit', '--quiet', '-m', `Add ${path}`);
  return git(folder, 'rev-parse', 'HEAD');
}

// Brings the worker Home at `home`, and its fetched main, to main of the repository `from`.
function fastForwardHome(git, home, from) {
  git(home, 'fetch', '--quiet', from, `+refs/heads/main:${FETCHED_MAIN}`);
  git(home, 'merge', '--quiet', '--ff-only', FETCHED_MAIN);
}

// What a worker is given to run and what it holds, for the tests that prepare a card with the real command and a real worker process.
// The Coordinator Home commits this tree's own scripts, a note under a clean filter attribute and marker-writing programs in `bin`, each
// writing a file of its own name in `marks`, outside every Home. `workerCopy` gives a new copy of one worker: a clone of that Home,
// ready to take card 676, with an empty account folder and the folder `work` its commands start in. `prepare` runs the command once, its
// lead file placing the project on the worker at `path`, the worker starting from the environment `env` adds to, and the other
// options being writeProgramPreload's. Its one `gh` answers `--version` alone, for the worker and the Coordinator. Unless given other `routes`, a
// worker's fetch of the Home's address reads that Home, and one of the clone's address a bare copy of the clone.
// With `placed` the Home also holds a clone of enrolled and a board with card 5 Ready, `gh` answers the tracker reads, and `hc` and
// `herdr-app` keep the spaces and jobs a start opens on the connected worker, their ids there starting `worker/`; `start` then starts
// card 5 once, on the worker `prepare` would use, and `reconcile` runs one automatic round of the project beside the live note forwarder
// `hc` lists, its clone fetching from a bare copy. Retirement also runs the worker's copy of hc on its own bare addresses. On a worker
// `gh` also answers card 5's claim, keeping its column, assignees and comments in the file `cardState`, which a new launch removes. Where the
// file `afterHomeCheck` holds a command's words, `hc` runs them once, right after the worker has answered a Home check.
/** @param {import('node:test').TestContext} t @param {{ placed?: boolean }} [options] */
function workerFixture(t, { placed = false } = {}) {
  const { root, calls, run, fake, git, realGit, trackerAnswer } = wireFixture(t, { listing: () => ({ spaces: [] }), useRealGit: true, privateCommands: true,
    ...(placed && { listing: homeListing, projects: ['enrolled'], enrolled: true,
      tracker: { nodes: [], comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage([enrolledIssue(5)]) } } }) });
  const scratch = dirname(root);
  const marks = join(scratch, 'marks');
  mkdirSync(marks);

  const scripts = fileURLToPath(new URL('..', import.meta.url));
  for (const name of readdirSync(scripts).filter((entry) => entry === 'lib' || entry.endsWith('.mjs'))) {
    cpSync(join(scripts, name), join(root, 'scripts', name), { recursive: true, filter: (source) => !source.endsWith('.test.mjs') });
  }
  for (const [path, text] of Object.entries({
    '.gitignore': 'projects/\nworktrees/\n',
    '.gitattributes': 'notes.md filter=mark\n',
    'notes.md': 'reviewed\n',
    '.claude/settings.json': JSON.stringify({ env: { npm_config_ignore_scripts: 'true' } }),
    '.agents/factory-settings.json': settingsText({ runtimes: ['claude'], ...(placed && { coordinator: { model: 'sonnet', effort: 'high' } }) }),
    '.agents/home-projects.json': JSON.stringify({ projects: [{ ...PREPARED_ENTRY, path: 'projects/enrolled', ...(placed && { cardKinds: { labels: HOME_KIND_LABELS } }) }] }),
    [WORKFLOW_CAPABILITIES]: '{"capabilities":["settled-root-advance","project-bound-publish","worker-job"]}\n',
  })) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  // The raw src tree only re-exports the root's board configuration. The installed scripts already have it.
  const sourceRoot = join(scripts, '..');
  const raw = basename(sourceRoot) === 'src' && existsSync(join(sourceRoot, '..', 'scripts', 'lib', 'board-config.mjs'));
  const configuration = raw ? join(sourceRoot, '..') : sourceRoot;
  if (raw) cpSync(join(configuration, 'scripts', 'lib', 'board-config.mjs'), join(root, 'scripts', 'lib', 'board-config.mjs'));
  const kinds = join(configuration, '.agents', 'card-kinds.json');
  if (existsSync(kinds)) cpSync(kinds, join(root, '.agents', 'card-kinds.json'));
  mkdirSync(join(root, 'bin'));
  // The monitor fails so that Git still reads every file itself.
  for (const [name, then] of [['git', ''], ['gh-planted', 'exit 1\n'], ['monitor', 'exit 1\n'], ['filter', 'exec cat\n']]) {
    writeFileSync(join(root, 'bin', name), `#!/bin/sh\n: > '${join(marks, name)}'\n${then}`, { mode: 0o755 });
  }
  git(root, 'add', '-A');
  git(root, 'commit', '--quiet', '-m', 'Reviewed');
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const commit = git(root, 'rev-parse', 'HEAD');
  git(root, 'remote', 'add', 'origin', HOME_ORIGIN);

  const template = join(scratch, 'worker');
  const templateHome = join(template, 'home');
  git(scratch, 'clone', '--quiet', root, templateHome);
  const templateClone = committedRoot(join(templateHome, 'projects', 'enrolled'), git, { 'README.md': 'enrolled\n' });
  git(templateClone, 'remote', 'add', 'origin', ENROLLED_ORIGIN);
  const cloneMain = git(templateClone, 'rev-parse', 'HEAD');
  const routes = { [HOME_ORIGIN]: root, [ENROLLED_ORIGIN]: bareCopy(git, templateClone, join(scratch, 'enrolled-remote.git')) };
  for (const name of ['account', 'work']) mkdirSync(join(template, name));
  let copies = 0;
  const workerCopy = () => {
    const folder = join(scratch, `worker-${copies++}`);
    cpSync(template, folder, { recursive: true });
    const home = join(folder, 'home');
    const store = join(home, '.git', 'fabraik-workflow');
    return { folder, home, store, pin: join(store, commit), account: join(folder, 'account'), work: join(folder, 'work') };
  };

  const delivery = join(scratch, 'delivery.json');
  const cardState = join(scratch, 'card-state.json');
  // The tracker's fake matches a call by its exact words, which name no host.
  fake('gh', `if (args.join(' ') === '--version') process.stdout.write('gh version 2.108.0 (2026-12-16)\\n');
else ${placed ? `{
const fs = require('node:fs');
if (args[0] === 'pr' && args[1] === 'list' && args[args.indexOf('--state') + 1] === 'open' && !args.includes('--draft')) {
  process.stdout.write('[]');
  process.exit(0);
}
if (fs.existsSync(${JSON.stringify(delivery)}) && process.env.HOME !== ${JSON.stringify(scratch)}) {
  const { repository, issue, pulls } = JSON.parse(fs.readFileSync(${JSON.stringify(delivery)}, 'utf8'));
  const query = args.find((word) => word.startsWith('query='));
  const reply = (value) => { process.stdout.write(JSON.stringify(value)); process.exit(0); };
  if (args.includes('graphql') && query && !query.includes('mutation')) {
    const pageInfo = { hasNextPage: false, hasPreviousPage: false, endCursor: null, startCursor: null };
    const page = (nodes) => ({ nodes, totalCount: nodes.length, pageInfo });
    reply({ data: { viewer: { login: 'octocat' }, repository: { ...repository,
      issue: { ...issue, comments: page(issue.comments) }, pullRequests: page(pulls) } } });
  }
}
if (args.join(' ').endsWith(' --hostname github.com')) args.splice(-2);
if (process.env.HOME !== ${JSON.stringify(scratch)}) {
  const cardState = ${JSON.stringify(cardState)};
  const card = fs.existsSync(cardState) ? JSON.parse(fs.readFileSync(cardState, 'utf8')) : { column: 'Ready', assignees: [], comments: [] };
  const reply = (text) => { process.stdout.write(text); process.exit(0); };
  const save = (text) => { fs.writeFileSync(cardState, JSON.stringify(card)); reply(text); };
  const command = args.join(' ');
  const project = { number: ${PREPARED_ENTRY.board.project}, owner: { login: '${ENROLLED_OWNER}' } };
  const items = (node) => reply(JSON.stringify({ data: { repository: { issue: { id: 'I_5', parent: null, projectItems: { totalCount: 1, nodes: [{ project, ...node }] } } } } }));
  if (command === 'issue view 5 --repo ${PREPARED_ENTRY.repository} --json state,assignees,comments') {
    reply(JSON.stringify({ state: 'OPEN', assignees: card.assignees, comments: card.comments }));
  }
  if (command.startsWith('api graphql ') && !command.includes('mutation')) {
    if (command.includes('projectV2(number:${PREPARED_ENTRY.board.project}) { id field(name:"Status")')) {
      reply(JSON.stringify({ data: { user: { projectV2: { id: 'PVT_7', field: { id: 'PVTSSF_7', options: [{ id: 'opt-ready', name: 'Ready' }, { id: 'opt-progress', name: 'In progress' }] } } } } }));
    }
    if (command.includes('issue(number:5)') && command.includes('isArchived')) items({ id: 'PVTI_5', isArchived: false, value: { name: card.column } });
    if (args.includes('issue=5') && command.includes('projectItems')) items({ fieldValueByName: { name: card.column } });
  }
  if (command === 'project item-edit --id PVTI_5 --project-id PVT_7 --field-id PVTSSF_7 --single-select-option-id opt-progress') {
    card.column = 'In progress';
    save('');
  }
  if (command === 'issue edit 5 --repo ${PREPARED_ENTRY.repository} --add-assignee @me') {
    card.assignees.push({ login: 'octocat' });
    save('https://github.com/${PREPARED_ENTRY.repository}/issues/5\\n');
  }
  if (command.startsWith('api -X POST repos/${PREPARED_ENTRY.repository}/issues/5/comments -f body=') && args.length === 6) {
    const url = 'https://github.com/${PREPARED_ENTRY.repository}/issues/5#issuecomment-57';
    const createdAt = new Date().toISOString().replace(/\\.\\d{3}Z$/, 'Z');
    const body = args[5].slice('body='.length);
    card.comments.push({ id: 'IC_57', url, author: { login: 'octocat' }, createdAt, body });
    save(JSON.stringify({ id: 57, html_url: url, created_at: createdAt, body }));
  }
}
${trackerAnswer}
}` : 'process.exit(1);'}`);
  const spaces = join(scratch, 'spaces.json');
  if (placed) {
    const listing = homeListing(basename(root), root, true);
    listing.spaces[0].tabs = [wakeCoordinatorTab('tbc')];
    writeFileSync(spaces, JSON.stringify(listing));
    fake('herdr-app', `const fs = require('node:fs');
const listing = JSON.parse(fs.readFileSync(${JSON.stringify(spaces)}, 'utf8'));
const flag = (name) => args[args.indexOf(name) + 1];
if (args[0] === 'ls') process.stdout.write(JSON.stringify(listing));
else if (args[1] === 'space.new') {
  const [space, tab, terminal] = ['spnew', 'tbnew', 't89'].map((id) => flag('--machine') + '/' + id);
  listing.spaces.push({ id: space, name: flag('--name'), folder: flag('--folder'), machine: flag('--machine'), active: false, tabs: [{ id: tab, name: flag('--tab'), terminals: [{ terminal, pane: flag('--machine') + '/pnew' }] }] });
  fs.writeFileSync(${JSON.stringify(spaces)}, JSON.stringify(listing));
  process.stdout.write(JSON.stringify({ space, tab, terminal }));
} else process.exit(1);`);
  }
  // The reply is built as workerReply builds it, since the fake runs in its own process.
  const setup = join(scratch, 'worker-setup.json');
  const jobsFile = join(scratch, 'jobs.json');
  const offline = join(scratch, 'offline');
  const afterHomeCheck = join(scratch, 'after-home-check.json');
  // What the worker's Herdr and its two tools answer a placed start; a job is recorded in the shapes a real one was captured in.
  const placedReplies = `const fs = require('node:fs');
const jobsFile = ${JSON.stringify(jobsFile)};
const jobs = fs.existsSync(jobsFile) ? JSON.parse(fs.readFileSync(jobsFile, 'utf8')) : [];
const answer = (reply) => {
  process.stdout.write(typeof reply === 'string' ? reply : JSON.stringify(reply));
  process.exit(0);
};
const pairsOf = (words) => words.flatMap((word, at) => (words[at - 1] === '--label' ? [[word.slice(0, word.indexOf('=')), word.slice(word.indexOf('=') + 1)]] : []));
const pairs = pairsOf(args.slice(0, args.includes('--') ? args.indexOf('--') : undefined));
const matching = (wanted) => jobs.filter(({ labels }) => wanted.every(([key, value]) => labels[key] === value)).map(row);
const row = ({ address, cwd, name, parent, state }) => ({ address, agent: 'claude', cwd, name, parent, state, turn: 0 });
const coordinator = { ...${WIRE_COORDINATOR_GET['get:t0:--json']}, address: '${WAKE_PARENT}', cwd: ${JSON.stringify(root)}, created_ms: 1795089982000 };
const forwarder = ${JSON.stringify({ ...forwardWatcherRecord('t8', WAKE_PARENT, root, 'spenrolled', ['forward-watch', '--project', 'enrolled', '--coordinator', WAKE_PARENT, '--space', 'spenrolled']),
    name: `watch-${wakeHash('spenrolled').slice(0, 26)}` })};
const own = (job) => ({ ...job, address: job.address.slice(job.address.indexOf('/') + 1) });
if (process.env.HOME !== ${JSON.stringify(scratch)}) {
  if (args[0] === 'ls') answer({ hidden_finished: 0, machines: [], terminals: matching(pairs).map(own) });
  const job = jobs.find((entry) => own(entry).address === args[1]);
  if (!job) process.exit(1);
  if (args[0] === 'get') answer(own(job));
  if (args[0] === 'kill' && job.state === 'live') {
    Object.assign(job, { state: 'finished', exit_code: 143, signal: 15, reason: 'killed', finished_ms: Date.now(), status: null });
    delete job.foreground;
  } else if (args[0] === 'rm' && job.state === 'finished') jobs.splice(jobs.indexOf(job), 1);
  else process.exit(1);
  fs.writeFileSync(jobsFile, JSON.stringify(jobs));
  answer({});
}
if (args[0] === 'ls') answer({ hidden_finished: 0, machines: [{ name: 'worker', state: fs.existsSync(${JSON.stringify(offline)}) ? 'disconnected' : 'connected' }],
  terminals: [...(pairs.length ? [] : [row(coordinator)]), ...matching(pairs)] });
if (args[0] === 'read' && args[1] === forwarder.address) answer('forward-ready\\n');
if (args[0] === 'get') {
  if ([forwarder.name, forwarder.address].includes(args[1])) answer(forwarder);
  const job = jobs.find(({ address }) => address === args[1]);
  if (args[1] !== coordinator.address && !job) process.exit(1);
  answer(job ?? coordinator);
}
if (args[0] === 'run') {
  const flag = (name) => args[args.indexOf(name) + 1];
  const job = { address: flag('--on') + '/t91', argv: args.slice(args.indexOf('--') + 1), created_ms: Date.now(), cwd: flag('--cwd'), exit_code: null, finished_ms: null, foreground: { name: 'claude', pid: 91 },
    keep: false, labels: Object.fromEntries(pairs), name: flag('--name'), parent: coordinator.address, pid: 91, reason: null, rm: false, signal: null, state: 'live', status: { app: 'claude-code', state: 'working' }, turn: 0 };
  fs.writeFileSync(jobsFile, JSON.stringify([...jobs, job]));
  answer(row(job));
}
const tool = args.slice(args.indexOf('--') + 1);
// The worker lists its own jobs by their bare addresses.
const ownList = () => JSON.stringify({ hidden_finished: 0, machines: [], terminals: matching(pairsOf(tool)).map(own) });
const printed = tool[0] === 'hc' && tool[1] === 'ls' ? ownList() : tool.join(' ') === 'claude --version' ? '2.1.357 (Claude Code)\\n' : tool[0] === '/usr/bin/env' && tool.includes('gh') ? 'octocat\\n' : undefined;
if (args[0] === 'exec' && printed) answer({ code: 0, ms: 120, signal: null, stderr: '', stdout: Buffer.from(printed).toString('base64'), timed_out: false, truncated: false });
`;
  fake('hc', `${placed ? placedReplies : ''}const { cwd, env, preload } = JSON.parse(require('node:fs').readFileSync(${JSON.stringify(setup)}, 'utf8'));
const end = args.indexOf('--');
const [program, ...words] = args.slice(end + 1);
if (args[0] !== 'exec' || program !== 'node') process.exit(1);
const given = args.slice(0, end).filter((word, index, before) => before[index - 1] === '--env').map((word) => [word.slice(0, word.indexOf('=')), word.slice(word.indexOf('=') + 1)]);
const done = require('node:child_process').spawnSync(process.execPath, ['--import', preload, ...words], { cwd, env: { ...env, ...Object.fromEntries(given) } });
const files = require('node:fs');
if (files.existsSync(${JSON.stringify(afterHomeCheck)}) && words[2]?.trimEnd().endsWith('reportHome(...process.argv.slice(1));')) {
  const [file, ...rest] = JSON.parse(files.readFileSync(${JSON.stringify(afterHomeCheck)}, 'utf8'));
  files.rmSync(${JSON.stringify(afterHomeCheck)});
  require('node:child_process').execFileSync(file, rest);
}
process.stdout.write(JSON.stringify({ code: done.status, ms: 120, signal: done.signal, stderr: done.stderr.toString('base64'), stdout: done.stdout.toString('base64'), timed_out: false, truncated: false }));`);
  const leadFile = join(scratch, '.config', 'fabraik', 'lead.json');
  mkdirSync(dirname(leadFile), { recursive: true });
  /** @typedef {{ path?: string, env?: Record<string, string> } & Partial<Parameters<typeof writeProgramPreload>[1]>} WorkerStage */
  // Writes the lead file and the worker's own setup, and returns the preload that setup names.
  /** @param {ReturnType<typeof workerCopy>} world @param {WorkerStage} [options] */
  const setWorker = ({ home, account, work }, { path = home, env = {}, ...stage } = {}) => {
    writeFileSync(leadFile, JSON.stringify({ workers: { worker: { cap: 2, home: path } }, placement: { enrolled: 'worker' } }));
    const preload = writeProgramPreload(mkdtempSync(join(scratch, 'preload-')), { gh: [join(scratch, 'bin', 'gh')], routes, ...stage });
    writeFileSync(setup, JSON.stringify({ cwd: work, env: { ...ownEnvironment(account), ...env }, preload: preload.url }));
    return preload;
  };
  /** @param {ReturnType<typeof workerCopy>} world @param {WorkerStage} [options] */
  const prepare = (world, options) => {
    const preload = setWorker(world, options);
    const before = calls().length;
    const { status, stdout, stderr } = run(['prepare-worker', '--project', 'enrolled', '676']);
    const made = calls().slice(before);
    return {
      // The command's own usage text is long, and its start names it.
      outcome: { status, stdout, stderr: stderr.slice(0, 60), workerCalls: made.filter(({ tool }) => tool === 'hc').length },
      ghCalls: made.filter(({ tool }) => tool === 'gh').map(({ args }) => args),
      programs: preload.programs(),
    };
  };
  // The account's state folder does not exist before the start.
  const stateHome = join(scratch, 'state-home');
  /** @param {ReturnType<typeof workerCopy>} world @param {WorkerStage} [options] */
  const start = (world, options) => {
    setWorker(world, options);
    const { status, stdout, stderr } = run(['start', '--project', 'enrolled', '5', '--login', 'octocat'], { HC_TERMINAL_ID: WAKE_PARENT, XDG_STATE_HOME: stateHome });
    return { status, said: `${stdout}${stderr}`, made: calls() };
  };
  /** @param {ReturnType<typeof workerCopy>} world */
  const reconcile = (world) => {
    setWorker(world);
    const temporary = join(scratch, 'reconcile-tmp');
    if (!existsSync(temporary)) {
      mkdirSync(temporary);
      // The clone's origin must read as GitHub's, so only a fetch is sent to the bare copy.
      const bare = join(scratch, 'enrolled.git');
      git(scratch, 'clone', '--quiet', '--bare', projectFolder(root, 'enrolled', true), bare);
      fake('git', `const forward = args.includes('fetch') ? ['-c', ${JSON.stringify(`url.${bare}.insteadOf=${ENROLLED_ORIGIN}`)}, ...args] : args;
const done = require('node:child_process').spawnSync(${JSON.stringify(realGit)}, forward, { input: require('node:fs').readFileSync(0), maxBuffer: 64 * 1024 * 1024 });
process.stdout.write(done.stdout);
process.stderr.write(done.stderr);
process.exitCode = done.status ?? 1;`);
      // An empty tab job 5 is a leftover the round's sweep would hold on.
      const listing = JSON.parse(readFileSync(spaces, 'utf8'));
      listing.spaces[1].tabs = [];
      writeFileSync(spaces, JSON.stringify(listing));
    }
    const before = calls().length;
    // The round refuses a heartbeat 30 seconds old, so each run gets a new one.
    reconciliationFile(root, stateHome, { address: WAKE_PARENT, space: 'sphome' }).write();
    const { status, stdout, stderr } = run(['reconcile', '--project', 'enrolled', '--login', 'octocat'],
      { HC_TERMINAL_ID: WAKE_PARENT, XDG_STATE_HOME: stateHome, TMPDIR: temporary }, root, undefined, 30_000);
    return { status, said: `${stdout}${stderr}`, made: calls().slice(before) };
  };
  return { root, git, marks, commit, cloneMain, routes, workerCopy, prepare, start, reconcile, stateHome,
    calls, run, realGit, setWorker, spaces, jobsFile, delivery, cardState, offline, afterHomeCheck, setup };
}

// A worker's own environment before anything is planted in it.
const ownEnvironment = (account) => ({ PATH: String(process.env.PATH), HOME: account });

// What `prepare` gives of the command where it prints `line`.
const preparationOutcome = (status, line) => ({ status, stdout: `${line}\n`, stderr: '', workerCalls: 1 });

// Each entry under `folder` by its path: its kind and mode, its inode, its bytes and, but for a folder, its modification time. A folder's
// own time also moves where an entry came and went again, which its names do not show.
function diskState(folder) {
  /** @type {Record<string, string>} */
  const state = {};
  const visit = (path) => {
    const stat = lstatSync(join(folder, path), { bigint: true });
    const entry = [stat.mode.toString(8), stat.ino];
    if (stat.isDirectory()) for (const name of readdirSync(join(folder, path))) visit(join(path, name));
    else entry.push(stat.mtimeNs, stat.isSymbolicLink() ? readlinkSync(join(folder, path)) : createHash('sha256').update(readFileSync(join(folder, path))).digest('hex'));
    state[path] = entry.join(' ');
  };
  visit('.');
  return state;
}

// The paths two records of path and state differ at, the first ten where there are more.
const differences = (before, after) => [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((path) => before[path] !== after[path]).sort().slice(0, 10);

// Takes every write bit off `path` and all it holds.
function readOnly(path) {
  const stat = lstatSync(path);
  if (stat.isSymbolicLink()) return;
  if (stat.isDirectory()) for (const name of readdirSync(path)) readOnly(join(path, name));
  chmodSync(path, stat.mode & 0o7555);
}

// An intact read-only copy of the commit checked out in `home`, made by Git at `at`.
function intactCopy(git, home, at) {
  git(dirname(home), 'clone', '--quiet', home, at);
  rmSync(join(at, '.git'), { recursive: true });
  readOnly(at);
}

const storeNames = (store) => (existsSync(store) ? readdirSync(store).sort() : []);
const inodeOf = (path) => lstatSync(path, { throwIfNoEntry: false })?.ino;
const PROGRAM_FOLDERS = ['/usr/bin', '/bin', '/usr/local/bin', '/opt/homebrew/bin'];

// new behaviour: card #676. Oracle: Git's own object IDs, the disk before and after, the marker files, and the plan's printed line and PATH.
test('676 prepare-worker: the first run builds a read-only copy of the reviewed commit, a second reuses it untouched, and nothing else changes', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const { git, marks, commit, cloneMain, workerCopy, prepare } = workerFixture(t);
  const world = workerCopy();
  const { folder, home, store, pin, account, work } = world;
  // Every way the Home, or a value the worker starts with, could supply a program or a place to write is set.
  git(home, 'config', 'core.fsmonitor', join(home, 'bin', 'monitor'));
  git(home, 'config', 'filter.mark.clean', join(home, 'bin', 'filter'));
  const linkedBin = join(folder, 'linked-bin');
  symlinkSync(join(home, 'bin'), linkedBin);
  mkdirSync(join(home, 'developer'));
  const plantedGh = join(home, 'bin', 'gh-planted');
  const nodeFolders = { NODE_V8_COVERAGE: join(folder, 'coverage'), NODE_COMPILE_CACHE: join(folder, 'compile-cache') };
  const env = { PATH: `${linkedBin}:${process.env.PATH}`, BOARD_TOOLKIT_GH: JSON.stringify([plantedGh]), DEVELOPER_DIR: join(home, 'developer'), ...nodeFolders };
  // An old timestamp makes Git read the note's bytes again, which runs the filter, and write the index where it may.
  const staleNote = () => utimesSync(join(home, 'notes.md'), 1e9, 1e9);
  staleNote();

  const before = diskState(folder);
  const first = prepare(world, { env });
  const built = diskState(folder);
  const pinTime = () => lstatSync(pin, { throwIfNoEntry: false })?.mtimeMs;
  const builtAt = pinTime();
  // In the second run only the last folder has a Git that is new enough.
  const second = prepare(world, { env, tooOld: PROGRAM_FOLDERS.slice(0, 3), passing: PROGRAM_FOLDERS.slice(3) });
  const reused = diskState(folder);
  const reusedAt = pinTime();
  const ran = readdirSync(marks);
  const nodeWrote = Object.values(nodeFolders).filter((path) => existsSync(path));

  // The copy against the commit's tree: each path's Git mode and object ID, a folder's ID left out, and what can be written.
  const tree = Object.fromEntries(git(home, 'ls-tree', '-r', '-t', '-z', commit).split('\0').filter(Boolean).map((line) => {
    const [, mode, type, object, path] = /** @type {RegExpExecArray} */ (/^(\d+) (\w+) (\w+)\t(.+)$/s.exec(line));
    return [path, type === 'tree' ? mode : `${mode} ${object}`];
  }));
  /** @type {Record<string, string>} */
  const copy = {};
  const writableEntries = [];
  if (existsSync(pin)) {
    const entries = readdirSync(pin, { recursive: true, encoding: 'utf8' }).map((path) => ({ path, stat: lstatSync(join(pin, path)) }));
    const files = entries.filter(({ stat }) => stat.isFile());
    const objects = git(home, 'hash-object', '--no-filters', '--', ...files.map(({ path }) => join(pin, path))).split('\n');
    files.forEach(({ path, stat }, index) => { copy[path] = `${stat.mode & 0o100 ? '100755' : '100644'} ${objects[index]}`; });
    for (const { path, stat } of entries) {
      if (!stat.isFile()) copy[path] = stat.isDirectory() ? '040000' : 'neither a file nor a folder';
      if (stat.mode & 0o222) writableEntries.push(path);
    }
    if (lstatSync(pin).mode & 0o222) writableEntries.push('.');
  }

  // Each planted trap is then sprung by the test itself, which proves it could have run or been written.
  for (const name of ran) rmSync(join(marks, name));
  staleNote();
  spawnSync('git', ['status', '--porcelain'], { cwd: home, env: ownEnvironment(account) });
  spawnSync('git', ['--version'], { cwd: work, env });
  spawnSync(plantedGh, [], { cwd: work });
  const live = readdirSync(marks).sort();
  const nodeWrites = Object.entries(nodeFolders).map(([name, path]) => {
    spawnSync(process.execPath, ['--eval', ''], { cwd: work, env: { ...ownEnvironment(account), [name]: path } });
    return existsSync(path);
  });

  const ready = preparationOutcome(0, JSON.stringify({ machine: 'worker', project: 'enrolled', runtime: 'claude', card: 676, ready: true, commit, homeMain: commit, cloneMain }));
  assert.deepEqual({
    first: first.outcome,
    changedOutsideTheStore: differences(before, Object.fromEntries(Object.entries(built).filter(([path]) => path !== 'home/.git/fabraik-workflow' && !path.startsWith('home/.git/fabraik-workflow/')))),
    unlikeTheTree: differences(tree, copy),
    writableEntries,
    second: second.outcome,
    changedByTheSecondRun: differences(built, reused),
    pinTimeKept: builtAt !== undefined && reusedAt === builtAt,
    store: storeNames(store),
    ghCalls: [first.ghCalls, second.ghCalls],
    probes: second.programs.slice(0, 4).map(({ file, args }) => [file, ...args].join(' ')),
    laterPaths: [...new Set(second.programs.slice(4).map((program) => program.env.PATH))],
    ran,
    nodeWrote,
    live,
    nodeWrites,
  }, {
    first: ready,
    changedOutsideTheStore: [],
    unlikeTheTree: [],
    writableEntries: [],
    second: ready,
    changedByTheSecondRun: [],
    pinTimeKept: true,
    store: [commit],
    ghCalls: [[['--version']], [['--version']]],
    probes: ['/usr/bin/git', '/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'].map((file) => `${file} --no-lazy-fetch version`),
    laterPaths: ['/opt/homebrew/bin:/usr/bin:/bin:/usr/local/bin'],
    ran: [],
    nodeWrote: [],
    live: ['filter', 'gh-planted', 'git', 'monitor'],
    nodeWrites: [true, true],
  });
});

// new behaviour: card #676. Oracle: the plan's codes, and the marker files. The Home changes right after the copy's builder reads its status, the
// last read before preparation starts, so only the copy's own code, which reads origin/main, can find the change. The case above is
// the sound control.
test('ANTI-REGRESSION: 676 prepare-worker: a Home changed after its check never supplies the code that runs', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const { git, marks, commit, workerCopy, prepare } = workerFixture(t);
  // The outcome, and whether the log shows a read of origin/main after the first status.
  const prepared = (world, run) => {
    const { outcome, programs } = prepare(world, { after: { word: 'status', run } });
    const checked = programs.findIndex(({ args }) => args.includes('status'));
    return { ...outcome, readMainAfterwards: checked >= 0 && programs.slice(checked + 1).some(({ args }) => args.some((arg) => arg.includes('origin/main'))), store: storeNames(world.store) };
  };

  const rewritten = workerCopy();
  const replacement = join(rewritten.folder, 'replacement');
  const live = ['worker-preparation', 'worker-home'];
  const emptyList = JSON.stringify({ projects: [] });
  mkdirSync(join(replacement, 'scripts', 'lib'), { recursive: true });
  mkdirSync(join(replacement, '.agents'));
  writeFileSync(join(replacement, '.agents', 'home-projects.json'), emptyList);
  for (const name of live) {
    writeFileSync(join(replacement, 'scripts', 'lib', `${name}.mjs`), `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(join(marks, name))}, '');\n`);
  }
  const afterRewrite = prepared(rewritten, ['cp', '-R', `${replacement}/.`, rewritten.home]);
  const ran = readdirSync(marks);
  const listLeft = readFileSync(join(rewritten.home, '.agents', 'home-projects.json'), 'utf8');
  // Each planted module is then run by the test itself, which proves it could have run.
  for (const name of live) spawnSync(process.execPath, [join(replacement, 'scripts', 'lib', `${name}.mjs`)]);
  const ranByTheTest = readdirSync(marks).sort();

  const moved = workerCopy();
  const afterMove = prepared(moved, ['git', '-C', moved.home, 'switch', '--quiet', '-c', 'other']);

  assert.deepEqual({
    'the code and list are rewritten': { ...afterRewrite, ran, listLeft, ranByTheTest },
    'HEAD moves to another branch': { ...afterMove, branch: git(moved.home, 'symbolic-ref', 'HEAD'), head: git(moved.home, 'rev-parse', 'HEAD') },
  }, {
    'the code and list are rewritten': { ...preparationOutcome(1, preparationRefusal('home-changed')), readMainAfterwards: true, store: [commit],
      ran: [], listLeft: emptyList, ranByTheTest: ['worker-home', 'worker-preparation'] },
    'HEAD moves to another branch': { ...preparationOutcome(1, preparationRefusal('home-commit')), readMainAfterwards: true, store: [commit],
      branch: 'refs/heads/other', head: commit },
  });
});

// What `prepare-worker` prints for a worker that is ready, `homeMain` being the worker Home's own HEAD.
const readyLine = (commit, homeMain, cloneMain) => JSON.stringify({ machine: 'worker', project: 'enrolled', runtime: 'claude', card: 676, ready: true, commit, homeMain, cloneMain });
const headAndFetched = (git, folder) => git(folder, 'rev-parse', 'HEAD', FETCHED_MAIN).split('\n');

// new behaviour: card #817. Oracle: the commits made here on each remote, and the plan's codes. In the second case the worker's own main is ahead,
// and only the address it fetches from vouches for it, until this Home has fetched the same commit.
test("ANTI-REGRESSION: 817 prepare-worker: a Home and a clone behind their remotes are fetched and ready with the clone's fresh main, and a Home the lead has not fetched is refused", { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const { root, git, commit, cloneMain, routes, workerCopy, prepare } = workerFixture(t);
  const scratch = dirname(root);

  const behind = workerCopy();
  const behindClone = join(behind.home, 'projects', 'enrolled');
  const reviewed = commitFile(git, root, 'wiki/first.md', 'first\n');
  git(root, 'update-ref', FETCHED_MAIN, 'HEAD');
  const cloneAhead = pushCommit(git, routes[ENROLLED_ORIGIN], 'ahead.md');
  const afterBehind = prepare(behind).outcome;

  const vouched = workerCopy();
  const other = bareCopy(git, root, join(scratch, 'vouching.git'));
  const unfetched = pushCommit(git, other, 'wiki/second.md');
  fastForwardHome(git, vouched.home, other);
  const vouching = { routes: { ...routes, [HOME_ORIGIN]: other } };
  const beforeTheLead = prepare(vouched, vouching).outcome;
  git(root, 'fetch', '--quiet', other, `+refs/heads/main:${FETCHED_MAIN}`);
  const afterTheLead = prepare(vouched, vouching).outcome;

  // A clean Home at the reviewed commit that has no record of origin/main until preparation fetches it.
  const unrecorded = workerCopy();
  git(unrecorded.home, 'update-ref', '-d', FETCHED_MAIN);
  const recorded = () => git(unrecorded.home, 'for-each-ref', '--format=%(objectname)', FETCHED_MAIN);
  assert.equal(recorded(), '', 'the Home has no origin/main before preparation');
  const afterUnrecorded = prepare(unrecorded).outcome;

  assert.deepEqual({
    'both behind': { ...afterBehind, home: headAndFetched(git, behind.home), clone: headAndFetched(git, behindClone), store: storeNames(behind.store) },
    'a Home only its own remote vouches for': { ...beforeTheLead, home: headAndFetched(git, vouched.home) },
    'the same Home once the lead has fetched its commit': afterTheLead,
    'a Home with no origin/main': { ...afterUnrecorded, home: [git(unrecorded.home, 'rev-parse', 'HEAD'), recorded()] },
  }, {
    'both behind': { ...preparationOutcome(0, readyLine(reviewed, commit, cloneAhead)), home: [commit, reviewed], clone: [cloneMain, cloneAhead], store: [reviewed] },
    'a Home only its own remote vouches for': { ...preparationOutcome(1, preparationRefusal('home-commit')), home: [unfetched, unfetched] },
    'the same Home once the lead has fetched its commit': preparationOutcome(0, readyLine(reviewed, unfetched, cloneAhead)),
    'a Home with no origin/main': { ...preparationOutcome(0, readyLine(reviewed, commit, cloneAhead)), home: [commit, reviewed] },
  });
});

// new behaviour: card #817. Oracle: the plan's codes and the sentinel in the missing path, which ordinary Git prints. The first row is the sound control.
test("ANTI-REGRESSION: 817 prepare-worker: a failed Home or clone fetch is refused with its own code and prints none of Git's text", { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const { root, git, commit, cloneMain, routes, workerCopy, prepare } = workerFixture(t);
  const SENTINEL = 'fetch-leak';
  const missing = join(dirname(root), SENTINEL, 'missing.git');
  /** @type {[string, Record<string, string>, ReturnType<typeof preparationOutcome>][]} */
  const rows = [
    ['two sound remotes', {}, preparationOutcome(0, readyLine(commit, commit, cloneMain))],
    ["the Home's remote missing", { [HOME_ORIGIN]: missing }, preparationOutcome(1, preparationRefusal('home-fetch'))],
    ["the clone's remote missing", { [ENROLLED_ORIGIN]: missing }, preparationOutcome(1, preparationRefusal('clone-fetch'))],
  ];
  const observed = {};
  const expected = {};
  for (const [row, changed, outcome] of rows) {
    const world = workerCopy();
    const prepared = prepare(world, { routes: { ...routes, ...changed } }).outcome;
    observed[row] = { ...prepared, leaks: `${prepared.stdout}${prepared.stderr}`.includes(SENTINEL),
      home: headAndFetched(git, world.home), clone: headAndFetched(git, join(world.home, 'projects', 'enrolled')) };
    expected[row] = { ...outcome, leaks: false, home: [commit, commit], clone: [cloneMain, cloneMain] };
  }
  const { stderr } = spawnSync('git', ['ls-remote', missing], { encoding: 'utf8' });
  assert.ok(stderr.includes(SENTINEL), `ordinary Git names the missing remote: ${stderr}`);
  assert.deepEqual(observed, expected);
});

const markingProgram = (path, mark, then = '') => writeFileSync(path, `#!/bin/sh\n: > '${mark}'\n${then}`, { mode: 0o755 });
// The Git configuration that runs the program `command` on each ref transaction.
const configuredHook = (command) => `[hook "planted"]\n\tevent = reference-transaction\n\tcommand = ${command}\n`;
const refsOf = (git, folder) => Object.fromEntries(git(folder, 'for-each-ref', '--format=%(refname) %(if)%(symref)%(then)%(symref)%(else)%(objectname)%(end)').split('\n').map((line) => line.split(' ')));
// Puts the folder `path` of a worker in its `outside` folder and leaves a link to it in its place.
function moveOutside(path, outside) {
  mkdirSync(path, { recursive: true });
  mkdirSync(outside);
  renameSync(path, join(outside, 'moved'));
  symlinkSync(join(outside, 'moved'), path);
}

// new behaviour: card #817. Oracle: the commits pushed here, the plan's codes, the files the planted programs write, and the disk before and after.
// Each remote is one commit ahead. The first case is the sound control. After each case the test springs the trap with ordinary Git in the
// same repository, or, for the hook of the private fetch folder alone, in a folder of that name, where no HTTPS address may be reached. For the
// account that allows a bare repository only where it is named, it shows ordinary Git refused in one.
test('ANTI-REGRESSION: 817 prepare-worker: the fetches use no address, program, hook or storage the Home or the clone redirects, and move no branch, tag or file', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const { root, git, marks, commit, cloneMain, routes, workerCopy, prepare } = workerFixture(t);
  const scratch = dirname(root);
  const homeRemote = bareCopy(git, root, join(scratch, 'home-ahead.git'));
  const pushed = pushCommit(git, homeRemote, 'wiki/pushed.md');
  const clonePushed = pushCommit(git, routes[ENROLLED_ORIGIN], 'pushed.md');
  const stage = { routes: { ...routes, [HOME_ORIGIN]: homeRemote } };
  const cloneOf = ({ home }) => join(home, 'projects', 'enrolled');
  // Git's background maintenance would change a folder while the test reads it.
  const ordinary = ({ account }, folder, ...args) => spawnSync('git', ['-c', 'protocol.https.allow=never', '-c', 'maintenance.auto=false', ...args], { cwd: folder, encoding: 'utf8', env: ownEnvironment(account) });
  const moveARef = (world, folder = world.home) => ordinary(world, folder, 'update-ref', 'refs/heads/sprung', 'HEAD');
  // The names of the planted programs that ran since the last call, or while `spring` ran.
  const ran = () => {
    const names = readdirSync(marks).sort();
    for (const name of names) rmSync(join(marks, name));
    return names;
  };
  const ranBy = (spring) => {
    spring();
    return ran();
  };
  const plantHook = (repository) => {
    mkdirSync(join(repository, '.git', 'hooks'), { recursive: true });
    markingProgram(join(repository, '.git', 'hooks', 'reference-transaction'), join(marks, 'hook-file'));
  };
  // What a fetch may change in a worker: each repository's objects, its fetched refs and their log, and the Home's pin store.
  const MAY_CHANGE = ['home/.git/fabraik-workflow', ...['home', 'home/projects/enrolled'].flatMap((repository) =>
    ['objects', 'refs/remotes', 'logs/refs/remotes'].map((path) => `${repository}/.git/${path}`))];
  const besideTheFetch = (state) => Object.fromEntries(Object.entries(state).filter(([path]) => !MAY_CHANGE.some((allowed) => path === allowed || path.startsWith(`${allowed}/`))));

  const observed = {};
  const expected = {};

  /** @type {[string, (world: WorkerWorld) => void, (world: WorkerWorld) => void, string[]][]} */
  const ready = [
    ['nothing planted', () => {}, () => {}, []],
    ["the Home rewrites its origin's address", ({ folder, home }) => {
      const script = join(folder, 'address');
      markingProgram(script, join(marks, 'address'), 'exit 1\n');
      git(home, 'remote', 'set-url', 'origin', HOME_ORIGIN);
      appendFileSync(join(home, '.git', 'config'), `[url "ext::${script}"]\n\tinsteadOf = ${HOME_ORIGIN}\n[protocol "ext"]\n\tallow = always\n`);
    }, (world) => { ordinary(world, world.home, 'fetch', 'origin'); }, ['address']],
    ['the Home names a program and two hooks', ({ folder, home }) => {
      const wrapper = join(folder, 'upload-pack');
      markingProgram(wrapper, join(marks, 'upload-pack'), 'exec git upload-pack "$@"\n');
      const hook = join(folder, 'configured-hook');
      markingProgram(hook, join(marks, 'configured-hook'));
      plantHook(home);
      appendFileSync(join(home, '.git', 'config'), `[remote "origin"]\n\tuploadpack = ${wrapper}\n${configuredHook(hook)}`);
    }, (world) => {
      ordinary(world, world.home, 'fetch', 'origin');
      moveARef(world);
    }, ['configured-hook', 'hook-file', 'upload-pack']],
    // Git allows a carriage return in a name, and a plain `.` in a JavaScript pattern does not match one.
    ['the Home names a hook whose name holds a carriage return', ({ folder, home }) => {
      const hook = join(folder, 'carriage-return-hook');
      markingProgram(hook, join(marks, 'carriage-return'));
      appendFileSync(join(home, '.git', 'config'), configuredHook(hook).replace('planted', 'plan\rted'));
    }, (world) => { moveARef(world); }, ['carriage-return']],
    ['the account allows a bare repository only where it is named', ({ account }) => writeFileSync(join(account, '.gitconfig'), '[safe]\n\tbareRepository = explicit\n'),
      (world) => assert.match(ordinary(world, homeRemote, 'rev-parse', 'HEAD').stderr, /safe\.bareRepository/, 'ordinary Git is refused in a bare repository it is not told of'), []],
  ];
  for (const [row, plant, spring, traps] of ready) {
    const world = workerCopy();
    plant(world);
    const refs = [world.home, cloneOf(world)].map((folder) => refsOf(git, folder));
    const before = diskState(world.folder);
    const { outcome } = prepare(world, stage);
    const planted = ran();
    const after = diskState(world.folder);
    observed[row] = { ...outcome, planted, movedRefs: [world.home, cloneOf(world)].map((folder, at) => differences(refs[at], refsOf(git, folder))),
      fetched: [world.home, cloneOf(world)].map((folder) => git(folder, 'rev-parse', FETCHED_MAIN)), changed: differences(besideTheFetch(before), besideTheFetch(after)),
      sprung: ranBy(() => spring(world)) };
    expected[row] = { ...preparationOutcome(0, readyLine(commit, commit, clonePushed)), planted: [], movedRefs: [[FETCHED_MAIN], [FETCHED_MAIN]],
      fetched: [pushed, clonePushed], changed: [], sprung: traps };
  }

  // The preflight of the clone may refuse an account hook path, so this case reads no verdict.
  const ofAccount = workerCopy();
  const accountHooks = join(ofAccount.home, '.git', 'account-hooks');
  mkdirSync(accountHooks);
  markingProgram(join(accountHooks, 'reference-transaction'), join(marks, 'account-path'));
  const accountHook = join(ofAccount.folder, 'account-hook');
  markingProgram(accountHook, join(marks, 'account-configured'));
  writeFileSync(join(ofAccount.account, '.gitconfig'), `[core]\n\thooksPath = ${accountHooks}\n${configuredHook(accountHook)}`);
  prepare(ofAccount, stage);
  observed['the account names two hooks'] = { planted: ran(), fetched: git(ofAccount.home, 'rev-parse', FETCHED_MAIN), sprung: ranBy(() => moveARef(ofAccount)) };
  expected['the account names two hooks'] = { planted: [], fetched: pushed, sprung: ['account-configured', 'account-path'] };

  // Git reads the included file only in a Git folder of that name, so the hook is in force there and not in the worker Home. Where the account
  // allows a bare repository only where it is named, Git skips a folder it is not told of without an error, so the trap names its own.
  for (const [row, setting] of [
    ['the account names a hook for the fetch folder alone', ''],
    ['the account names a hook for the fetch folder alone and allows a bare repository only where it is named', '[safe]\n\tbareRepository = explicit\n'],
  ]) {
    const world = workerCopy();
    const hook = join(world.folder, 'fetch-folder-hook');
    markingProgram(hook, join(marks, 'fetch-folder'));
    const included = join(world.account, 'fetch-folder.gitconfig');
    writeFileSync(included, configuredHook(hook));
    writeFileSync(join(world.account, '.gitconfig'), `[includeIf "gitdir:fabraik-fetch-*"]\n\tpath = ${included}\n${setting}`);
    prepare(world, stage);
    const planted = ran();
    const likeFetchFolder = bareCopy(git, world.home, join(world.folder, 'fabraik-fetch-trap'));
    observed[row] = { planted, fetched: git(world.home, 'rev-parse', FETCHED_MAIN), sprungInHome: ranBy(() => moveARef(world)),
      sprung: ranBy(() => ordinary(world, world.folder, `--git-dir=${likeFetchFolder}`, 'update-ref', 'refs/heads/sprung', 'HEAD')) };
    expected[row] = { planted: [], fetched: pushed, sprungInHome: [], sprung: ['fetch-folder'] };
  }

  // Each form of storage, how it is set up with the folder `outside`, and whether ordinary Git then reads or writes there.
  const fetchWritesOutside = (world, outside) => {
    const before = diskState(outside);
    ordinary(world, world.home, '-c', 'fetch.unpackLimit=1', 'fetch', '--quiet', homeRemote, `+refs/heads/main:${FETCHED_MAIN}`);
    return differences(before, diskState(outside)).length > 0;
  };
  const linked = (path) => /** @type {[string, (world: WorkerWorld, outside: string) => void, typeof fetchWritesOutside]} */ ([
    `a link at .git/${path}`, ({ home }, outside) => moveOutside(join(home, '.git', path), outside), fetchWritesOutside]);
  const refStorage = (value) => `[core]\n\trepositoryFormatVersion = 1\n[extensions]\n\trefStorage = ${value}\n`;
  /** @type {ReturnType<typeof linked>[]} */
  const storage = [
    ...['objects', 'objects/pack', 'refs/remotes', 'logs/refs/remotes'].map(linked),
    ['an alternates file', ({ home }, outside) => {
      bareCopy(git, homeRemote, outside);
      mkdirSync(join(home, '.git', 'objects', 'info'), { recursive: true });
      writeFileSync(join(home, '.git', 'objects', 'info', 'alternates'), `${join(outside, 'objects')}\n`);
    }, (world) => ordinary(world, world.home, 'cat-file', '-e', pushed).status === 0],
    // The value refused names the ordinary store, so the trap is sprung by naming the outside one in its place.
    ['a ref storage setting', ({ home }, outside) => {
      bareCopy(git, root, outside);
      appendFileSync(join(home, '.git', 'config'), refStorage('files'));
    }, (world, outside) => {
      const before = diskState(outside);
      appendFileSync(join(world.home, '.git', 'config'), refStorage(`files://${outside}`));
      moveARef(world);
      return differences(before, diskState(outside)).length > 0;
    }],
  ];
  for (const [row, plant, spring] of storage) {
    const world = workerCopy();
    const outside = join(world.folder, 'outside');
    plant(world, outside);
    const before = diskState(world.folder);
    const { outcome } = prepare(world, stage);
    observed[row] = { ...outcome, changed: differences(before, diskState(world.folder)), fetched: git(world.home, 'rev-parse', FETCHED_MAIN), sprung: spring(world, outside) };
    expected[row] = { ...preparationOutcome(1, preparationRefusal('home-fetch')), changed: [], fetched: commit, sprung: true };
  }

  // The byte 0xFF is never valid UTF-8. In a UTF-8 locale Git's listing of the configured hooks leaves such a name out and reports none; in the
  // C locale it gives the name, which is altered once read as text.
  const ofByteName = workerCopy();
  const byteNameHook = join(ofByteName.folder, 'byte-name-hook');
  markingProgram(byteNameHook, join(marks, 'byte-name'));
  appendFileSync(join(ofByteName.home, '.git', 'config'), Buffer.from(configuredHook(byteNameHook).replace('planted', 'planted\xff'), 'latin1'));
  const beforeByteName = diskState(ofByteName.folder);
  const { outcome: byteNameOutcome } = prepare(ofByteName, { ...stage, env: { LC_ALL: 'C.UTF-8' } });
  observed['the Home names a hook whose name is not valid text'] = { ...byteNameOutcome, planted: ran(), changed: differences(beforeByteName, diskState(ofByteName.folder)),
    fetched: git(ofByteName.home, 'rev-parse', FETCHED_MAIN), sprung: ranBy(() => moveARef(ofByteName)) };
  expected['the Home names a hook whose name is not valid text'] = { ...preparationOutcome(1, preparationRefusal('home-fetch')), planted: [], changed: [], fetched: commit,
    sprung: ['byte-name'] };

  const hooked = workerCopy();
  const clone = cloneOf(hooked);
  plantHook(clone);
  const { outcome } = prepare(hooked, stage);
  observed['a hook file in the clone'] = { ...outcome, planted: ran(), fetched: git(clone, 'rev-parse', FETCHED_MAIN), sprung: ranBy(() => moveARef(hooked, clone)) };
  expected['a hook file in the clone'] = { ...preparationOutcome(1, preparationRefusal('clone')), planted: [], fetched: cloneMain, sprung: ['hook-file'] };

  assert.deepEqual(observed, expected);
});

/** @typedef {ReturnType<typeof workerFixture>} WorkerFixture */
/** @typedef {ReturnType<WorkerFixture['workerCopy']>} WorkerWorld */

// A row that puts an intact copy at the pin path and then makes `change` to it, leaving every other write bit off.
/** @param {(pin: string) => void} change @returns {(world: WorkerWorld, fixture: WorkerFixture) => void} */
const changedPin = (change) => ({ home, pin }, { git }) => {
  intactCopy(git, home, pin);
  writable(pin);
  change(pin);
  readOnly(pin);
};

// Each row breaks one thing in an otherwise sound worker whose store folder exists, so only the check of that thing refuses it. The sound
// control is the first 676 prepare-worker process case above, which prepares the same worker. A row proves its own trap live where Git
// would otherwise report the Home sound. `startsNothing` marks the rows refused before any program is started.
/** @type {[string, string, (world: WorkerWorld, fixture: WorkerFixture) => (Parameters<WorkerFixture['prepare']>[1] & { startsNothing?: boolean }) | void][]} */
const REFUSED_PREPARATIONS = [
  ['another platform', 'platform', () => ({ platform: 'freebsd' })],
  ['all four Git version probes too old', 'platform', () => ({ tooOld: PROGRAM_FOLDERS })],
  ['no gh', 'github-cli', () => ({ gh: undefined })],
  ['a Home path that is a link to the Home', 'home-commit', ({ folder, home }) => {
    symlinkSync(home, join(folder, 'home-link'));
    return { path: join(folder, 'home-link'), startsNothing: true };
  }],
  ['a .git that is a link to a folder', 'home-commit', ({ folder, home }) => {
    renameSync(join(home, '.git'), join(folder, 'git-folder'));
    symlinkSync(join(folder, 'git-folder'), join(home, '.git'));
    return { startsNothing: true };
  }],
  ['an edited Home whose core.worktree names a clean clone', 'home-commit', ({ folder, home }, { git }) => {
    const clone = join(folder, 'clean-clone');
    git(folder, 'clone', '--quiet', home, clone);
    writeFileSync(join(home, 'notes.md'), 'edited\n');
    git(home, 'config', 'core.worktree', clone);
    assert.equal(git(home, 'rev-parse', '--show-toplevel'), clone);
    assert.equal(git(home, 'status', '--porcelain'), '', 'plain Git reports the redirected Home clean');
  }],
  ["a .git/commondir naming a clone's store", 'home-commit', ({ folder, home }, { git, commit }) => {
    const store = join(folder, 'clean-clone', '.git');
    git(folder, 'clone', '--quiet', home, dirname(store));
    writeFileSync(join(home, '.git', 'commondir'), `${store}\n`);
    assert.equal(git(home, 'rev-parse', '--path-format=absolute', '--git-common-dir'), store);
    assert.equal(git(home, 'rev-parse', 'HEAD', '--symbolic-full-name', 'HEAD'), `${commit}\nrefs/heads/main`);
    assert.equal(git(home, 'status', '--porcelain'), '', "plain Git reports the Home clean on the clone's store");
  }],
  ['another branch at the reviewed commit', 'home-commit', ({ home }, { git }) => { git(home, 'switch', '--quiet', '-c', 'other'); }],
  ['one commit ahead on main', 'home-commit', ({ home }, { git }) => { git(home, 'commit', '--quiet', '--allow-empty', '-m', 'Ahead'); }],
  ['a tracked edit', 'home-changed', ({ home }) => writeFileSync(join(home, 'notes.md'), 'edited\n')],
  ['a pin with a changed byte', 'pin-damaged', changedPin((pin) => {
    chmodSync(join(pin, 'notes.md'), 0o644);
    writeFileSync(join(pin, 'notes.md'), 'Reviewed\n');
  })],
  ['a pin with an extra empty read-only folder', 'pin-damaged', changedPin((pin) => { mkdirSync(join(pin, 'stray')); })],
  ['a pin with a writable file', 'pin-damaged', ({ home, pin }, { git }) => {
    intactCopy(git, home, pin);
    chmodSync(join(pin, 'notes.md'), 0o644);
  }],
  ['an intact pin whose top folder alone is still writable', 'pin-damaged', ({ home, pin }, { git }) => {
    intactCopy(git, home, pin);
    chmodSync(pin, 0o700);
  }],
  ['a pin that is a link to an intact read-only copy', 'pin-damaged', ({ folder, home, pin }, { git }) => {
    intactCopy(git, home, join(folder, 'elsewhere'));
    symlinkSync(join(folder, 'elsewhere'), pin);
  }],
  ['a store that is a link to an empty folder', 'pin-damaged', ({ folder, store }) => {
    rmdirSync(store);
    mkdirSync(join(folder, 'other-store'));
    symlinkSync(join(folder, 'other-store'), store);
  }],
  ['a pin that is a plain file', 'pin-damaged', ({ pin }) => writeFileSync(pin, '')],
  // The clone's origin holds the blob, so a read allowed to fetch would add it and go on.
  ['a partial clone missing one blob', 'pin-failed', ({ home }, { git }) => {
    const object = git(home, 'rev-parse', 'HEAD:notes.md');
    git(home, 'config', 'core.repositoryFormatVersion', '1');
    git(home, 'config', 'extensions.partialClone', 'origin');
    git(home, 'config', 'remote.origin.promisor', 'true');
    rmSync(join(home, '.git', 'objects', object.slice(0, 2), object.slice(2)));
  }],
  // Git reads an object file without checking it against its name, so the builder's own check is what keeps these bytes, which
  // stand in for the copy's verifier, from being run.
  ['a stored object holding other bytes under its ID', 'pin-failed', ({ folder, home }, { git, marks }) => {
    const id = git(home, 'rev-parse', 'HEAD:scripts/lib/workflow-pin.mjs');
    const mark = join(marks, 'planted-object');
    const planted = `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(mark)}, '');`;
    const object = join(home, '.git', 'objects', id.slice(0, 2), id.slice(2));
    rmSync(object);
    writeFileSync(object, deflateSync(`blob ${Buffer.byteLength(planted)}\0${planted}`));
    assert.equal(git(home, 'cat-file', 'blob', id), planted);
    assert.equal(git(home, 'status', '--porcelain'), '', 'plain Git reports the Home clean');
    writeFileSync(join(folder, 'planted.mjs'), planted);
    spawnSync(process.execPath, [join(folder, 'planted.mjs')]);
    assert.ok(existsSync(mark), 'the planted module writes its file when it runs');
    rmSync(mark);
  }],
  // The last row, since it moves the Coordinator Home. The intact copy of its commit is there already, so this run too leaves all as it was.
  ['a reviewed preparation module that throws', 'internal', ({ home, store }, { root, git }) => {
    writeFileSync(join(root, 'scripts', 'lib', 'worker-preparation.mjs'), "throw new Error('wire-leak');\n");
    git(root, 'add', '-A');
    git(root, 'commit', '--quiet', '-m', 'Throwing preparation');
    git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    git(home, 'pull', '--quiet', '--ff-only', 'origin', 'main');
    intactCopy(git, home, join(store, git(home, 'rev-parse', 'HEAD')));
  }],
];

// new behaviour: card #676. Oracle: the plan's refusal codes, written out above, and the worker's disk before and after. The whole printed line is
// compared, so it holds none of the worker's text, and an unchanged disk holds no staging folder and no fetched object. No marker
// file means nothing planted ran.
test('ANTI-REGRESSION: 676 prepare-worker: an unready worker, Home or pin is refused with its own code and left as it was', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const fixture = workerFixture(t);
  const observed = {};
  const expected = {};
  for (const [row, code, arrange] of REFUSED_PREPARATIONS) {
    const world = fixture.workerCopy();
    mkdirSync(world.store);
    const { startsNothing, ...options } = arrange(world, fixture) ?? {};
    const before = diskState(world.folder);
    const { outcome, programs } = fixture.prepare(world, options);
    observed[row] = { ...outcome, changed: differences(before, diskState(world.folder)), ran: readdirSync(fixture.marks),
      ...(startsNothing && { started: programs.map(({ file }) => file) }) };
    expected[row] = { ...preparationOutcome(1, preparationRefusal(code)), changed: [], ran: [], ...(startsNothing && { started: [] }) };
  }
  assert.deepEqual(observed, expected);
});

// new behaviour: card #676. Oracle: the plan's code and printed line, and the inode and state of what arrives. It arrives by a rename right after the
// copy's builder reads the Home's status, which follows staging, so the pin path was free when that run began.
test('ANTI-REGRESSION: 676 prepare-worker: a pin path taken while the copy is being built is never replaced', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const { git, commit, cloneMain, workerCopy, prepare } = workerFixture(t);
  // One run in which what `make` makes arrives at the pin path.
  const taken = (make) => {
    const world = workerCopy();
    const arriving = join(world.store, 'arriving');
    mkdirSync(world.store);
    make(world.home, arriving);
    const inode = inodeOf(arriving);
    const before = diskState(arriving);
    const { outcome } = prepare(world, { after: { word: 'status', run: ['mv', arriving, world.pin] } });
    const kept = inodeOf(world.pin) === inode;
    return { ...outcome, kept, changed: kept ? differences(before, diskState(world.pin)) : undefined, store: storeNames(world.store) };
  };
  const untouched = { kept: true, changed: [], store: [commit] };

  const observed = { 'an empty folder': taken((_home, arriving) => mkdirSync(arriving)) };
  const expected = { 'an empty folder': { ...preparationOutcome(1, preparationRefusal('pin-damaged')), ...untouched } };
  if (process.getuid?.() === 0) t.diagnostic('case "an intact copy" skipped: root deletes a read-only staging folder without restoring its write access');
  else {
    observed['an intact copy'] = taken((home, arriving) => intactCopy(git, home, arriving));
    expected['an intact copy'] = { ...preparationOutcome(0, JSON.stringify({ machine: 'worker', project: 'enrolled', runtime: 'claude', card: 676, ready: true,
      commit, homeMain: commit, cloneMain })), ...untouched };
  }
  assert.deepEqual(observed, expected);
});

/** @typedef {{ folder: string, home: string, clone: string, remote: string, pin: string, config: string, worktrees: string }} ReadyWorker */

const npmSwitch = (value) => JSON.stringify({ env: { npm_config_ignore_scripts: value } });
const projectList = (repository) => JSON.stringify({ projects: [{ ...PREPARED_ENTRY, path: 'projects/enrolled', repository }] });

// Each row breaks one precondition of an otherwise ready worker, and only the edited live list also changes the Home, so with its own check
// gone a row reads ready, and home-changed for that one.
/** @type {[string, string, (worker: ReadyWorker) => void][]} */
const UNREADY_PRECONDITIONS = [
  ['a projects folder that is a link to a folder elsewhere holding a sound clone', 'clone', ({ folder, home }) => {
    renameSync(join(home, 'projects'), join(folder, 'other-projects'));
    symlinkSync(join(folder, 'other-projects'), join(home, 'projects'));
  }],
  ['a clone of another repository that only the live list names', 'clone', ({ home, clone }) => {
    pinGit(clone, 'remote', 'set-url', 'origin', `https://github.com/${ENROLLED_OWNER}/other.git`);
    writeFileSync(join(home, '.agents', 'home-projects.json'), projectList(`${ENROLLED_OWNER}/other`));
  }],
  ['an occupied destination', 'destination', ({ worktrees }) => { mkdirSync(join(worktrees, 'job-676')); }],
  ['a destination whose parent is a link', 'destination', ({ folder, worktrees }) => {
    renameSync(worktrees, join(folder, 'other-worktrees'));
    symlinkSync(join(folder, 'other-worktrees'), worktrees);
  }],
  ["the job's own branch", 'branch', ({ clone }) => { pinGit(clone, 'branch', 'job/676'); }],
  ["a branch below the job's own", 'branch', ({ clone }) => { pinGit(clone, 'branch', 'job/676/x'); }],
  ['a branch named job', 'branch', ({ clone }) => {
    // Git holds no branch `job` beside one below it.
    pinGit(clone, 'branch', '-D', 'job/6760');
    pinGit(clone, 'branch', 'job');
  }],
  ['no npm setting', 'npm-scripts', ({ config }) => writeFileSync(join(config, 'settings.json'), '{"env":{}}')],
  ["a local file that turns the user's npm setting off", 'npm-scripts', ({ home }) => writeFileSync(join(home, '.claude', 'settings.local.json'), npmSwitch('false'))],
  ['a malformed local file', 'npm-scripts', ({ home }) => writeFileSync(join(home, '.claude', 'settings.local.json'), '{"env":')],
  ['a clone whose remote is gone', 'clone-fetch', ({ remote }) => { rmSync(remote, { recursive: true }); }],
  // Where this file exists, the test's own `git` fails the listing of the clone's settings and nothing else.
  ['a clone whose configured hooks cannot be listed', 'clone-fetch', ({ folder }) => writeFileSync(join(folder, 'unlisted'), '')],
];

// new behaviour: card #676. Oracle: the plan's refusal codes, written out above, the commits made here and the worker's disk before and after. Each case
// has its own copy of one ready worker, which already holds the branch and folder of another job, 6760, that must not count as this one's. The first
// `git` on PATH is the real one but that it fetches the clone's address from that worker's own `remote`, and fails the listing of the clone's
// settings for the row that asks it to. The origin that changes after the clone's preflight runs through the real command instead, whose worker can be
// changed between two Git runs.
test('ANTI-REGRESSION: 676 prepare-worker: every precondition preparation checks refuses with its own code', { skip: NO_EXTENSIONLESS_FAKES }, async (t) => {
  // Run before this process's environment and working folder change, which the command would inherit.
  const wire = workerFixture(t);
  const changing = wire.workerCopy();
  const otherOrigin = `https://github.com/${ENROLLED_OWNER}/other.git`;
  // The other address can be fetched, so with its check gone this case reads ready.
  const { outcome: originChanged, programs } = wire.prepare(changing, { routes: { ...wire.routes, [otherOrigin]: wire.routes[ENROLLED_ORIGIN] },
    after: { word: 'get-url', run: ['git', '-C', join(changing.home, 'projects', 'enrolled'), 'remote', 'set-url', 'origin', otherOrigin] } });
  const originReads = programs.filter(({ args }) => args.includes('get-url')).map(({ args }) => args.slice(args.indexOf('get-url')).join(' '));

  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'prepare-preconditions-')));
  const cwd = process.cwd();
  const env = { ...process.env };
  t.after(() => {
    process.chdir(cwd);
    for (const name of Object.keys(process.env)) if (!Object.hasOwn(env, name)) delete process.env[name];
    Object.assign(process.env, env);
    rmSync(scratch, { recursive: true, force: true });
  });
  // The account folder is left empty but for one case: each other worker's user settings are in its own CLAUDE_CONFIG_DIR.
  const account = join(scratch, 'account');
  mkdirSync(account);
  process.env.HOME = account;
  delete process.env.XDG_CONFIG_HOME;
  process.chdir(account);

  /** @returns {ReadyWorker} */
  const workerAt = (folder) => {
    const home = join(folder, 'home');
    return { folder, home, clone: join(home, 'projects', 'enrolled'), remote: join(folder, 'remote.git'), pin: join(folder, 'pin'), config: join(folder, 'config'), worktrees: join(home, 'worktrees', 'enrolled') };
  };
  const template = workerAt(join(scratch, 'worker'));
  const reviewedList = projectList(PREPARED_ENTRY.repository);
  committedRoot(template.home, pinGit, { '.gitignore': '/projects\n/worktrees\n/.claude/settings.local.json\n', '.claude/settings.json': '{}', '.agents/home-projects.json': reviewedList });
  committedRoot(template.clone, pinGit, { 'README.md': 'enrolled\n' });
  bareCopy(pinGit, template.clone, template.remote);
  pinGit(template.clone, 'remote', 'add', 'origin', ENROLLED_ORIGIN);
  pinGit(template.clone, 'branch', 'job/6760');
  for (const folder of [join(template.worktrees, 'job-6760'), join(template.pin, '.agents'), template.config]) mkdirSync(folder, { recursive: true });
  writeFileSync(join(template.pin, '.agents', 'home-projects.json'), reviewedList);
  writeFileSync(join(template.config, 'settings.json'), npmSwitch('true'));
  const commit = pinGit(template.home, 'rev-parse', 'HEAD');
  const cloneMain = pinGit(template.clone, 'rev-parse', 'HEAD');
  // As on a worker, where it runs before preparation and so sets the environment preparation runs in.
  assert.equal(secureHomeGit(template.home), undefined);
  const routing = join(scratch, 'routing');
  mkdirSync(routing);
  const realGit = join(String(process.env.PATH).split(':')[0], 'git');
  process.env.PATH = `${routing}:${process.env.PATH}`;
  const routeGitFor = ({ folder, clone, remote }) => writeFileSync(join(routing, 'git'), `#!/bin/sh
[ -e '${folder}/unlisted' ] && [ "$1 $2 $3 $4" = '-C ${clone} config --list' ] && exit 1
for word; do
  [ "$word" = fetch ] && exec '${realGit}' -c 'url.${remote}.insteadOf=${ENROLLED_ORIGIN}' "$@"
done
exec '${realGit}' "$@"
`, { mode: 0o755 });

  let copies = 0;
  // With `namedConfig` false, CLAUDE_CONFIG_DIR is unset, so the user settings are the account folder's.
  /** @param {(worker: ReadyWorker) => void} [arrange] */
  const prepared = async (arrange, namedConfig = true) => {
    const worker = workerAt(join(scratch, `worker-${copies++}`));
    cpSync(template.folder, worker.folder, { recursive: true });
    arrange?.(worker);
    routeGitFor(worker);
    if (namedConfig) process.env.CLAUDE_CONFIG_DIR = worker.config;
    else delete process.env.CLAUDE_CONFIG_DIR;
    const before = diskState(worker.folder);
    let verdict;
    try {
      verdict = await prepareWorkerJob({ home: worker.home, pin: worker.pin, project: 'enrolled', card: '676', commit });
    } catch (error) {
      verdict = { threw: /** @type {Error} */ (error).message };
    }
    return { verdict, changed: differences(before, diskState(worker.folder)) };
  };

  const observed = { 'a ready worker': await prepared() };
  const expected = { 'a ready worker': { verdict: { ready: true, commit, homeMain: commit, cloneMain }, changed: [] } };
  const accountSettings = join(account, '.claude');
  mkdirSync(accountSettings);
  writeFileSync(join(accountSettings, 'settings.json'), npmSwitch('true'));
  observed['a ready worker with its user setting in the account folder'] = await prepared(undefined, false);
  expected['a ready worker with its user setting in the account folder'] = expected['a ready worker'];
  rmSync(accountSettings, { recursive: true });
  for (const [row, code, arrange] of UNREADY_PRECONDITIONS) {
    observed[row] = await prepared(arrange);
    expected[row] = { verdict: { ready: false, code }, changed: [] };
  }
  // The origin changes right after the first read, the preflight's only one, so the second belongs to the check of the address to fetch.
  observed["an origin that changes after the clone's preflight"] = { ...originChanged, firstReads: originReads.slice(0, 2) };
  expected["an origin that changes after the clone's preflight"] = { ...preparationOutcome(1, preparationRefusal('clone')),
    firstReads: ['get-url origin', 'get-url --push --all origin'] };
  assert.deepEqual(observed, expected);
  assert.deepEqual([...new Set(UNREADY_PRECONDITIONS.map(([, code]) => code))], ['clone', 'destination', 'branch', 'npm-scripts', 'clone-fetch']);
});

/** @typedef {{ code: string | null, head?: string }} HomeVerdict */
const { judgeReviewedHome } = /** @type {{ judgeReviewedHome: (home: string, commit: string, head?: string) => HomeVerdict }} */ (/** @type {unknown} */ (workerHomeModule));

const HOME_SETTINGS = '.agents/factory-settings.json';
const SEAT_FILE = '.codex/agents/explorer.toml';
// The lines of the shipped explorer seat, its charter cut to one paragraph.
const seatText = (model = 'gpt-6-luna', effort = 'medium') => ['name = "explorer"',
  'description = "Fast, read-only code DISCOVERY — locate files, \\"where is X\\", list usages, trace a definition; reads whose result you can eyeball for completeness. It LOCATES code and does not judge it — audits that turn on judgment belong to `reviewer`."',
  `model = "${model}"`,
  `model_reasoning_effort = "${effort}"`,
  'sandbox_mode = "read-only"',
  'developer_instructions = """',
  'You are a codebase explorer for this repository: quickly find and summarize relevant code, keeping file dumps out of the',
  'main thread.',
  '"""',
  ''].join('\n');
const seatManifest = (seat, overridden) => JSON.stringify({ entries: [{ path: SEAT_FILE, sha256: createHash('sha256').update(seat).digest('hex') }],
  ...(overridden && { seatDefaults: { codex: { explorer: { model: 'gpt-6-luna', model_reasoning_effort: 'medium' } } } }) });
const homeSettings = (extra = {}) => settingsText({ runtimes: ['claude', 'codex'], ...extra });
const REVIEWED_HOME = {
  'wiki/index.md': '# Wiki\n',
  'scripts/tool.mjs': 'export const limit = 1;\n',
  'scripts/lib/workflow-pin.mjs': 'export const contract = 1;\n',
  'scripts/lib/delivery-lane-contract.test.mjs': 'export const contract = 1;\n',
  [WORKFLOW_CAPABILITIES]: BOUND_CAPABILITIES,
  '.claude/settings.json': '{"permissions":{"deny":["Bash(rm *)"]},"hooks":{"Stop":["node gate.mjs"]}}\n',
  '.claude/settings.local.json': '{"permissions":{"deny":["Bash(rm *)"]}}\n',
  [GUARD_HOOK]: 'export const refuses = true;\n',
  '.claude/agents/explorer.md': '---\nname: explorer\nmodel: haiku\ntools: Read, Grep\n---\nYou are a codebase explorer.\n',
  '.codex/config.toml': 'approval_policy = "on-request"\n',
  '.codex/hooks/owner-menu.mjs': 'export const refuses = true;\n',
  [SEAT_FILE]: seatText(),
  '.agents/plugins/fabraik-guard/hooks.json': '{"fabraik-git-guard":{"PreToolUse":["node guard.mjs"]}}\n',
  '.githooks/pre-commit': '#!/bin/sh\nexit 1\n',
  '.agents/home-projects.json': JSON.stringify({ projects: [{ ...PREPARED_ENTRY, path: 'projects/enrolled' }] }),
  [HOME_SETTINGS]: homeSettings(),
  '.agents/factory-manifest.json': seatManifest(seatText(), false),
};

// Copies of one reviewed Home, each with its fetched main at its HEAD, in a process secured as the one that judges a worker's Home is, until the
// test ends. The 676 preconditions test keeps its own form of that, which also moves the working folder.
/** @param {import('node:test').TestContext} t */
function reviewedHomes(t) {
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'reviewed-home-')));
  const env = { ...process.env };
  t.after(() => {
    for (const name of Object.keys(process.env)) if (!Object.hasOwn(env, name)) delete process.env[name];
    Object.assign(process.env, env);
    rmSync(scratch, { recursive: true, force: true });
  });
  process.env.HOME = join(scratch, 'account');
  delete process.env.XDG_CONFIG_HOME;
  mkdirSync(process.env.HOME);
  const sound = committedRoot(join(scratch, 'sound'), pinGit, REVIEWED_HOME);
  assert.equal(secureHomeGit(sound), undefined);
  let copies = 0;
  const homeCopy = () => {
    const home = join(scratch, `home-${copies++}`);
    cpSync(sound, home, { recursive: true });
    return home;
  };
  return { base: pinGit(sound, 'rev-parse', 'HEAD'), homeCopy };
}

// Commits what `change` does to the Home, moves its fetched main there too, and returns the commit.
/** @param {string} home @param {(home: string) => void} change */
function commitChange(home, change) {
  change(home);
  pinGit(home, 'add', '-A');
  pinGit(home, 'commit', '--quiet', '-m', 'Change');
  pinGit(home, 'update-ref', FETCHED_MAIN, 'HEAD');
  return pinGit(home, 'rev-parse', 'HEAD');
}

// A change that replaces `from` in the file at `path`.
const replaced = (path, from, to) => (/** @type {string} */ home) => {
  const text = readFileSync(join(home, path), 'utf8');
  assert.ok(text.includes(from), `${path} holds ${from}`);
  writeFileSync(join(home, path), text.replace(from, to));
};
const withSettings = (extra) => (/** @type {string} */ home) => writeFileSync(join(home, HOME_SETTINGS), homeSettings(extra));
const addWikiText = replaced('wiki/index.md', '# Wiki\n', '# Wiki\n\nA new page.\n');
// The three files a save of the seat writes. A model's hyphen is a JSON escape in the settings, another spelling of the same value.
/** @param {{ model?: string, model_reasoning_effort?: string }} [override] */
const savedSeat = (override) => (/** @type {string} */ home) => {
  const seat = seatText(override?.model, override?.model_reasoning_effort);
  const settings = homeSettings({ seats: override ? { codex: { explorer: override } } : {} });
  writeFileSync(join(home, HOME_SETTINGS), settings.replace('gpt-6-sol', 'gpt-6\\u002dsol'));
  writeFileSync(join(home, SEAT_FILE), seat);
  writeFileSync(join(home, '.agents', 'factory-manifest.json'), seatManifest(seat, override !== undefined));
};

// Each row: the commits between the two compared states, and what makes the first state from the reviewed Home where that is not it.
/** @type {[string, ((home: string) => void)[], ((home: string) => void)?][]} */
const EQUIVALENT_DRIFTS = [
  ['a wiki commit', [addWikiText]],
  ['a first model override, written as a JSON escape', [savedSeat({ model: 'gpt-6-sol' })]],
  ['a changed model_reasoning_effort', [savedSeat({ model_reasoning_effort: 'high' })], savedSeat({ model_reasoning_effort: 'low' })],
  ['the last override removed, leaving empty seats against none', [savedSeat({ model: 'gpt-6-sol' }), savedSeat()]],
];

// new behaviour: card #817, which fails first because its export does not exist. Oracle: the card's list of tolerated drift and the commits made here.
test('ANTI-REGRESSION: 817 worker Home: a wiki commit or a Codex seat save, ahead or behind, is equivalent',
  { skip: process.platform === 'win32' && 'a worker Home is never on Windows' }, (t) => {
    assert.equal(typeof judgeReviewedHome, 'function');
    const { base, homeCopy } = reviewedHomes(t);
    const observed = {};
    const expected = {};
    for (const [row, changes, start] of EQUIVALENT_DRIFTS) {
      const home = homeCopy();
      const first = start ? commitChange(home, start) : base;
      const last = changes.map((change) => commitChange(home, change)).at(-1);
      const ahead = judgeReviewedHome(home, first);
      pinGit(home, 'reset', '--quiet', '--hard', first);
      observed[row] = { ahead, behind: judgeReviewedHome(home, /** @type {string} */ (last)) };
      expected[row] = { ahead: { code: null, head: last }, behind: { code: null, head: first } };
    }
    assert.deepEqual(observed, expected);
  });

// Puts the settings in the Home as a symbolic link whose target is `text`.
const linkedSettings = (text) => (/** @type {string} */ home) => {
  rmSync(join(home, HOME_SETTINGS));
  symlinkSync(text, join(home, HOME_SETTINGS));
};

// A change that adds `line` to the file at `path`, which need not exist.
const withLine = (path, line) => (/** @type {string} */ home) => appendFileSync(join(home, path), `${line}\n`);
const ATTRIBUTE_LINE = 'scripts/none.mjs working-tree-encoding=UTF-16LE';
const IGNORE_LINE = 'settings.local.json';

// Each row: one change to a compared file, and what makes the state it changes from the reviewed Home where that is not it.
/** @type {[string, (home: string) => void, ((home: string) => void)?][]} */
const REFUSED_DRIFTS = [
  ['a Claude Code hook', replaced(GUARD_HOOK, 'true', 'false')],
  ['a Codex hook', replaced('.codex/hooks/owner-menu.mjs', 'true', 'false')],
  ['a Git hook', replaced('.githooks/pre-commit', 'exit 1', 'exit 0')],
  ["the guard plug-in's hooks", replaced('.agents/plugins/fabraik-guard/hooks.json', 'guard.mjs', 'other.mjs')],
  ['permissions in settings.json', replaced('.claude/settings.json', '"Bash(rm *)"', '')],
  ['hooks in settings.json', replaced('.claude/settings.json', '"node gate.mjs"', '')],
  ['permissions in a tracked settings.local.json', replaced('.claude/settings.local.json', '"Bash(rm *)"', '')],
  ["a Claude seat's tools", replaced('.claude/agents/explorer.md', 'Read, Grep', 'Read, Grep, Bash')],
  ["a Codex seat's sandbox_mode", replaced(SEAT_FILE, '"read-only"', '"workspace-write"')],
  ["a model line inside a Codex seat's developer_instructions", replaced(SEAT_FILE, '"charter-one"', '"charter-two"'),
    // The charter's line is the only one: with a line before the charter, the rule against a second one would refuse the change first.
    (home) => {
      replaced(SEAT_FILE, 'model = "gpt-6-luna"\n', '')(home);
      replaced(SEAT_FILE, 'main thread.\n', 'main thread.\nmodel = "charter-one"\n')(home);
    }],
  // Both states hold two lines, so only the rule against a second one refuses the change.
  ["a second model line before a Codex seat's developer_instructions", replaced(SEAT_FILE, '"second-one"', '"second-two"'),
    replaced(SEAT_FILE, 'sandbox_mode', 'model = "second-one"\nsandbox_mode')],
  ["a script's content", replaced('scripts/tool.mjs', '1', '2')],
  ["a script's mode", (home) => chmodSync(join(home, 'scripts', 'tool.mjs'), 0o755)],
  ['the contract workflow-pin.mjs', replaced('scripts/lib/workflow-pin.mjs', '1', '2')],
  ['the contract delivery-lane-contract.test.mjs', replaced('scripts/lib/delivery-lane-contract.test.mjs', '1', '2')],
  ['the contract workflow-capabilities.json', replaced(WORKFLOW_CAPABILITIES, ',"project-bound-publish"', '')],
  ['the project list', replaced('.agents/home-projects.json', '"project":7', '"project":8')],
  ['herdr', withSettings({ herdr: false })],
  ['securityProfiles added', withSettings({ securityProfiles: { R_enrolled: 'personal-tool' } })],
  ['seats.claude', withSettings({ seats: { claude: { explorer: { model: 'opus' } } } })],
  ['maxTurns of a Codex seat', withSettings({ seats: { codex: { explorer: { maxTurns: 5 } } } })],
  ['effort of a Codex seat', withSettings({ seats: { codex: { explorer: { effort: 'high' } } } })],
  ['a model that is not a string', withSettings({ seats: { codex: { explorer: { model: 5 } } } })],
  ['malformed JSON settings', (home) => writeFileSync(join(home, HOME_SETTINGS), homeSettings().slice(0, -1))],
  // Decoding turns the byte into the character, so the two texts read alike.
  ['an invalid UTF-8 byte against a literal U+FFFD', (home) => {
    const bytes = readFileSync(join(home, HOME_SETTINGS), 'latin1');
    writeFileSync(join(home, HOME_SETTINGS), bytes.replace('\xef\xbf\xbd', '\xff'), 'latin1');
  }, withSettings({ waitForOwner: 'on-screen\ufffd' })],
  ['a compared path on one side only', (home) => rmSync(join(home, '.codex', 'config.toml'))],
  // The link's target is the settings text itself, so the entry keeps its object and only its mode differs.
  ['settings that are a symbolic link', linkedSettings(homeSettings())],
  // These files decide what a checkout writes and which files Git's status reports.
  ['the root .gitattributes', withLine('.gitattributes', ATTRIBUTE_LINE)],
  ['the root .gitignore', withLine('.gitignore', IGNORE_LINE)],
  ['.claude/.gitignore', withLine('.claude/.gitignore', IGNORE_LINE)],
  ['.codex/.gitattributes', withLine('.codex/.gitattributes', ATTRIBUTE_LINE)],
  ['.agents/.gitattributes', withLine('.agents/.gitattributes', ATTRIBUTE_LINE)],
];

const assertPlainStatusClean = (home) => assert.equal(pinGit(home, 'status', '--porcelain'), '', 'plain Git reports the Home clean');
const commitUnpushed = (home) => {
  pinGit(home, 'commit', '--quiet', '--allow-empty', '-m', 'Unpushed');
  return pinGit(home, 'rev-parse', 'HEAD');
};
// Commits `change` as the one commit that is HEAD, on origin/main and named.
const atOneCommit = (/** @type {(home: string) => void} */ change) => (/** @type {string} */ home) => ({ commit: commitChange(home, change) });
// Each row: its code, and one change to a copy of the reviewed Home at `base`, which returns the commit to name and the `head` to give where
// those are not `base` and none.
/** @type {[string, string, (home: string, base: string) => { commit?: string, head?: string } | void][]} */
const REFUSED_HOMES = [
  ['an edited file', 'home-changed', addWikiText],
  ['an untracked file', 'home-changed', (home) => writeFileSync(join(home, 'wiki', 'new.md'), 'new\n')],
  ['an edited file marked assume-unchanged', 'home-changed', (home) => {
    pinGit(home, 'update-index', '--assume-unchanged', GUARD_HOOK);
    replaced(GUARD_HOOK, 'true', 'false')(home);
    assertPlainStatusClean(home);
  }],
  ['an unpushed HEAD', 'home-commit', (home) => { commitUnpushed(home); }],
  ['an unpushed HEAD that is also the named commit', 'home-commit', (home) => ({ commit: commitUnpushed(home) })],
  ['a named commit that is not on origin/main', 'home-commit', (home) => ({ commit: pinGit(home, 'commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'Unpushed') })],
  ['no origin/main', 'home-commit', (home) => { pinGit(home, 'update-ref', '-d', FETCHED_MAIN); }],
  ['a given head that is not HEAD', 'home-commit', (home, base) => {
    commitChange(home, addWikiText);
    return { head: base };
  }],
  ["a compared hook's stored object deleted", 'home-differs', (home) => {
    rmSync(looseObject(home, pinGit(home, 'rev-parse', `HEAD:${GUARD_HOOK}`)));
    assertPlainStatusClean(home);
  }],
  ["a compared hook's stored object holding other bytes under its ID", 'home-differs', (home) => {
    const id = pinGit(home, 'rev-parse', `HEAD:${GUARD_HOOK}`);
    const planted = 'export const refuses = false;';
    rmSync(looseObject(home, id));
    writeFileSync(looseObject(home, id), deflateSync(`blob ${Buffer.byteLength(planted)}\0${planted}`));
    assert.equal(pinGit(home, 'cat-file', 'blob', id), planted);
    assertPlainStatusClean(home);
  }],
  ['settings.json a symbolic link to a tracked file of sound settings, at one commit', 'home-differs', atOneCommit((home) => {
    renameSync(join(home, '.claude', 'settings.json'), join(home, 'wiki', 'settings.json'));
    symlinkSync('../wiki/settings.json', join(home, '.claude', 'settings.json'));
  })],
  ...['.claude/settings.json', '.codex/config.toml'].map((path) => /** @type {[string, string, ReturnType<typeof atOneCommit>]} */ ([
    `${path} a folder holding one regular file, at one commit`, 'home-differs', atOneCommit((home) => {
      rmSync(join(home, path));
      mkdirSync(join(home, path));
      writeFileSync(join(home, path, 'entry'), 'inside\n');
    })])),
  ['malformed settings.json, at one commit', 'home-differs', atOneCommit((home) => writeFileSync(join(home, '.claude', 'settings.json'), '{'))],
  ['settings.json that is valid JSON but no object, at one commit', 'home-differs', atOneCommit((home) => writeFileSync(join(home, '.claude', 'settings.json'), '[]'))],
  ['factory settings that are a symbolic link, at one commit', 'home-differs', atOneCommit(linkedSettings(homeSettings()))],
  ['an edited file inside a submodule at its recorded commit', 'home-changed', (home) => {
    const submodule = join(home, 'wiki', 'submodule');
    const commit = commitChange(home, () => { committedRoot(submodule, pinGit, { 'page.md': 'recorded\n' }); });
    writeFileSync(join(submodule, 'page.md'), 'edited\n');
    assert.equal(pinGit(home, 'status', '--porcelain', '--ignore-submodules=dirty'), '');
    assert.equal(pinGit(home, 'status', '--porcelain'), 'M wiki/submodule');
    return { commit };
  }],
];

// new behaviour: card #817, which fails first because its export does not exist. Oracle: the card's list of refused drift and the plan's literal codes. The
// first case proves the unchanged Home sound, and each drift's first state is judged against itself, so only the row's own change refuses it.
test('ANTI-REGRESSION: 817 worker Home: a hook, permission, script, project-list, other setting, hidden edit or unpushed commit is refused with its own code',
  { skip: process.platform === 'win32' && 'a worker Home is never on Windows' }, (t) => {
    assert.equal(typeof judgeReviewedHome, 'function');
    const { base, homeCopy } = reviewedHomes(t);
    const unchanged = homeCopy();
    const observed = { 'the unchanged Home': [judgeReviewedHome(unchanged, base), judgeReviewedHome(unchanged, base, base)] };
    const expected = { 'the unchanged Home': [{ code: null, head: base }, { code: null, head: base }] };
    for (const [row, change, start] of REFUSED_DRIFTS) {
      const home = homeCopy();
      const first = start ? commitChange(home, start) : base;
      const sound = judgeReviewedHome(home, first).code;
      const last = commitChange(home, change);
      const ahead = judgeReviewedHome(home, first).code;
      pinGit(home, 'reset', '--quiet', '--hard', first);
      observed[row] = { sound, ahead, behind: judgeReviewedHome(home, last).code };
      expected[row] = { sound: null, ahead: 'home-differs', behind: 'home-differs' };
    }
    for (const [row, code, arrange] of REFUSED_HOMES) {
      const home = homeCopy();
      const { commit = base, head } = arrange(home, base) ?? {};
      observed[row] = judgeReviewedHome(home, commit, head).code;
      expected[row] = code;
    }
    assert.deepEqual(observed, expected);
  });

// new behaviour: card #675, criterion 3. Oracle: the plan's lead file placement, its output line and its unknown cause. Wire proof:
// three launches of the real command on one fixture.
test("675 coordinator home: unfinished reads placement from the machine's lead file", (t) => {
  if (OFF_LINUX) return t.skip(OFF_LINUX);
  const listing = (state) => JSON.stringify({ hidden_finished: 0, machines: [{ name: 'worker', state }], terminals: [{ address: 'worker/t21', state: 'live' }] });
  const { root, calls, run } = wireFixture(t, { listing: homeListing, projects: ['enrolled'], enrolled: true,
    hc: { ls: NO_TERMINALS,
      // The first worker listing shows the worker connected, the second that it needs a login.
      'ls:--label:fabraik.role=job:--all:--json': [listing('connected'), listing('needs_login')],
      'get:worker/t21:--json': JSON.stringify({ ...liveRecord({ status: { app: 'claude-code', state: 'working' } }), address: 'worker/t21',
        labels: { 'fabraik.role': 'job', 'fabraik.space': 'spworker', 'fabraik.card': '5', 'fabraik.repository': 'R_enrolled' } }) },
    tracker: { nodes: [], comments: {}, drafts: [], boards: { [ENROLLED_OWNER]: enrolledBoardPage([enrolledIssue(5)]) } } });
  // With `enrolled`, the entry records repositoryId R_enrolled.
  writeHomeList(root, true);
  const leadFile = join(dirname(root), '.config', 'fabraik', 'lead.json');
  mkdirSync(dirname(leadFile), { recursive: true });
  writeFileSync(leadFile, JSON.stringify({ workers: { worker: { cap: 2 } }, placement: { enrolled: 'worker' } }));
  const outcomes = {};
  for (const [row, args] of Object.entries({
    'a live job on the worker': ['unfinished', '--project', 'enrolled', '--login', 'owner'],
    'a worker needing a login': ['unfinished', '--project', 'enrolled', '--login', 'owner'],
    'no project': ['unfinished', '--login', 'owner'],
  })) {
    const before = calls().length;
    const ran = run(args, { HC_TERMINAL_ID: 't0' });
    outcomes[row] = { status: ran.status, stdout: ran.stdout, stderr: ran.stderr,
      workerListings: calls().slice(before).filter(({ tool, args: made }) => tool === 'hc' && made[0] === 'ls' && made.includes('--all')).length };
  }
  assert.deepEqual(outcomes, {
    'a live job on the worker': { status: 0, stdout: '#5 running: terminal worker/t21\n', stderr: '', workerListings: 1 },
    'a worker needing a login': { status: 1, stdout: 'Unfinished jobs unknown: worker worker is unknown: Herdr does not show it connected\n',
      stderr: '', workerListings: 1 },
    'no project': { status: 0, stdout: 'There is no unfinished job.\n', stderr: '', workerListings: 0 },
  }, JSON.stringify(outcomes));
});

// new behaviour, wire proof: card #577. Oracle: the fixture's own commit id, #676's refusal codes and the literal host github.com. The real
// command prepares a real worker folder; Herdr, GitHub and the worker's two tools are fakes on PATH.
test('577 coordinator home: the start command prepares and launches a placed job from the Home', { skip: NO_EXTENSIONLESS_FAKES }, async (t) => {
  const callsOf = (made, tool, ...words) => made.filter((call) => call.tool === tool && words.every((word, at) => call.args[at] === word)).map(({ args }) => args);
  const isPreparation = (args) => args.includes('node');

  await t.test('accepted: one job, from the pinned copy, with no program of the worker Home run', () => {
    const { git, marks, commit, workerCopy, start, stateHome } = workerFixture(t, { placed: true });
    const world = workerCopy();
    const { home, store, account } = world;
    git(home, 'config', 'core.fsmonitor', join(home, 'bin', 'monitor'));
    git(home, 'config', 'filter.mark.clean', join(home, 'bin', 'filter'));
    // An old timestamp makes Git read the note's bytes again, which runs the filter.
    const staleNote = () => utimesSync(join(home, 'notes.md'), 1e9, 1e9);
    staleNote();
    const { status, said, made } = start(world);
    // Only checkWorker makes this call, and no fake answers it.
    assert.deepEqual(callsOf(made, 'hc', 'machine'), [], said);
    const ran = readdirSync(marks);
    // The cap lock makes the folder the journal is written in.
    const states = readdirSync(join(stateHome, 'fabraik-lead'));
    // The test then springs both traps itself, which proves they could have run.
    staleNote();
    spawnSync('git', ['status', '--porcelain'], { cwd: home, env: ownEnvironment(account) });
    const api = callsOf(made, 'gh', 'api');
    assert.deepEqual({
      status, said,
      preparations: callsOf(made, 'hc', 'exec').filter(isPreparation).length,
      ownLists: callsOf(made, 'hc', 'exec').filter((args) => args.includes('hc')).map((args) => args.join(' ')),
      launches: callsOf(made, 'hc', 'run').map((args) => args.slice(0, 3)),
      store: storeNames(store), ran, live: readdirSync(marks).sort(),
      journals: states.filter((name) => name.startsWith('launch-')),
      withoutHost: api.filter((args) => args.slice(-2).join(' ') !== '--hostname github.com'),
      reads: { owner: api.some((args) => args[1] === `users/${ENROLLED_OWNER}`), board: api.some((args) => args.some((arg) => /\bprojectV2\(/.test(arg))), comments: api.some((args) => args.some((arg) => arg.includes('CardDetails'))) },
      drafts: callsOf(made, 'gh', 'pr', 'list').filter((args) => args.includes('--draft')).map((args) => args[args.indexOf('--repo') + 1]),
    }, {
      status: 0, said: "Card 5's job session enrolled-job-5 is running in tab job 5 on worker worker at worker/t91, requesting model sonnet at effort high.\n",
      preparations: 1,
      ownLists: ['exec --on worker --json --timeout 2 -- hc ls --all --json --label fabraik.role=job'],
      launches: [['run', '--on', 'worker']], store: [commit], ran: [], live: ['filter', 'monitor'], journals: [], withoutHost: [],
      reads: { owner: true, board: true, comments: true }, drafts: [`github.com/${ENROLLED_OWNER}/enrolled`],
    });
  });

  await t.test('refused: a tracked file of the worker Home is edited', () => {
    const { workerCopy, start } = workerFixture(t, { placed: true });
    const world = workerCopy();
    writeFileSync(join(world.home, 'notes.md'), 'edited\n');
    const { status, said, made } = start(world);
    assert.deepEqual({ status, said, preparations: callsOf(made, 'hc', 'exec').filter(isPreparation).length, launches: callsOf(made, 'hc', 'run'),
      opened: callsOf(made, 'herdr-app', 'do') },
    { status: 1, said: 'Card 5 not started: worker worker could not prepare the job: home-changed.\n', preparations: 1, launches: [], opened: [] });
  });
});

// A child process that holds the cap lock in the folder `state` until 6 seconds after the call log `log`, past its first `from` bytes, shows a
// worker's preparation. `launched` gives what it saw just before freeing the lock: 'true' where that part of the log already held an `hc run`.
// `stop` ends it at any time.
async function lockUntilPrepared(state, log, from) {
  const code = `import { readFileSync } from 'node:fs';
    import { setTimeout as delay } from 'node:timers/promises';
    import { capLock } from ${JSON.stringify(CAP_LOCK_URL)};
    const made = () => readFileSync(${JSON.stringify(log)}).subarray(${from}).toString('utf8').split('\\n').slice(0, -1).map((line) => JSON.parse(line));
    const prepared = () => made().some(({ tool, args }) => tool === 'hc' && args[0] === 'exec' && args.includes('node'));
    await capLock(${JSON.stringify(state)}, async () => {
      console.log('held');
      while (!prepared()) await delay(50);
      await delay(6000);
      console.log(String(made().some(({ tool, args }) => tool === 'hc' && args[0] === 'run')));
    });`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
  const closed = once(child, 'close');
  const first = await Promise.race([once(child.stdout, 'data').then(([chunk]) => String(chunk).trim()), closed.then(() => 'ended before holding the lock')]);
  assert.equal(first, 'held');
  // Listened for now, since the caller's synchronous round leaves no turn to start listening in.
  const launched = Promise.race([once(child.stdout, 'data').then(([chunk]) => String(chunk).trim()), closed.then(() => 'ended without a report')]);
  return { launched, stop: async () => { child.kill('SIGKILL'); await closed; } };
}

// new behaviour, wire proof: card #784, criterion 1. Oracle: the criterion's one first job, and #676's refusal code. The real command and its
// verifier process run one round of the project from the Home, against the fakes of the start above. In the accepted round another process
// holds the real cap lock, as another project's start does. Recurring cost: one Home, two rounds, and the 6 seconds that lock stays held.
test('ANTI-REGRESSION: 784 the reconcile command prepares and launches a placed card from the Home', { skip: NO_EXTENSIONLESS_FAKES }, async (t) => {
  const { root, workerCopy, reconcile, stateHome } = workerFixture(t, { placed: true });
  const outcome = ({ status, said, made }, line) => {
    const hcCalls = made.filter(({ tool }) => tool === 'hc').map(({ args }) => args);
    return { status, said: said.includes(line),
      // A preparation's command ends with its project, card and Home commit.
      preparations: hcCalls.filter((args) => args[0] === 'exec' && args.includes('node')).map((args) => args.slice(-3, -1)),
      launches: hcCalls.filter(([verb]) => verb === 'run').map((args) => args.slice(0, 3)),
      journals: readdirSync(join(stateHome, 'fabraik-lead')).filter((name) => name.startsWith('launch-')) };
  };

  // It goes first, since the accepted round leaves a job and a space behind.
  await t.test('refused: a tracked file of the worker Home is edited', () => {
    const world = workerCopy();
    writeFileSync(join(world.home, 'notes.md'), 'edited\n');
    const round = reconcile(world);
    assert.deepEqual(outcome(round, 'Card 5 not started: worker worker could not prepare the job: home-changed.'),
      { status: 4, said: true, preparations: [['enrolled', '5']], launches: [], journals: [] }, round.said);
  });

  await t.test('accepted: one preparation and one launch on the worker, after another start frees the lock it held for 6 seconds', async () => {
    const world = workerCopy();
    const log = join(dirname(root), 'calls.jsonl');
    const holder = await lockUntilPrepared(join(stateHome, 'fabraik-lead'), log, statSync(log).size);
    try {
      const round = reconcile(world);
      assert.deepEqual(outcome(round, "Card 5's job session enrolled-job-5 is running in tab job 5 on worker worker at worker/t91"),
        { status: 0, said: true, preparations: [['enrolled', '5']], launches: [['run', '--on', 'worker']], journals: [] }, round.said);
      assert.equal(await holder.launched, 'false', 'no launch while the other start held the lock');
    } finally {
      await holder.stop();
    }
  });
});

const macForeground = { name: '2.1.357', pid: 91, argv: ['/Users/op/.local/bin/claude'] };

// new behaviour: card #579. The publication uses GitHub's seconds, while board-claim writes the minute of the claim.
const workerClaim = (host, createdAt) => ({
  id: 'IC_57', url: `https://github.com/${PREPARED_ENTRY.repository}/issues/5#issuecomment-57`, author: { login: 'octocat' },
  createdAt, body: `Claim: ${host}, Claude Code, ${createdAt.slice(0, 16)}Z`,
});
const workerPull = (headRefOid, oid, mergedAt) => ({
  url: `https://github.com/${PREPARED_ENTRY.repository}/pull/27`, number: 27, state: 'MERGED', isCrossRepository: false,
  headRefName: 'job/5', baseRefName: 'main', headRefOid, mergeCommit: { oid }, mergedAt, body: 'Closes #5',
});

test('ANTI-REGRESSION: 579 worker retirement requires exact merged job evidence', () => {
  const runStart = '2026-11-19T12:06:15Z';
  const claim = workerClaim('studio.local', '2026-11-19T12:06:27Z');
  const pull = workerPull(OID, CLONE_MAIN, '2026-11-19T12:11:00Z');
  const { repository, repositoryId } = PREPARED_ENTRY;
  const facts = { repository, repositoryId, issue: '5', job: 'job/5', head: OID, tip: OID, card: 'CLOSED', pulls: [pull], main: null };
  const labels = { ...keptLabels(5, { runStart }), 'fabraik.repository': repositoryId };
  const expected = { address: 't91', created_ms: Date.parse(runStart) + 300, labels };
  const terminal = { ...expected, state: 'finished', status: null };
  const live = (state) => ({ ...expected, state: 'live', foreground: { name: 'claude', pid: 91 }, status: { app: 'claude-code', state } });
  const mac = { ...live('done'), foreground: macForeground };
  const evidence = { platform: 'linux', login: 'octocat', hostname: 'studio.local', repositoryId, claim, comments: [claim], expected, terminal,
    status: '', index: 'H README.md\0' };
  // The local interface still requires fetched main, even for a matching closed card and squash merge.
  assert.deepEqual(classifyJob(facts), { cls: 'unknown', reason: 'fetched main is unavailable' });
  const classify = /** @type {(facts: object, worker: object) => ReturnType<typeof classifyJob>} */ (classifyJob);
  for (const platform of ['linux', 'darwin']) {
    for (const current of [terminal, live('done'), live('idle')]) {
      const approved = classify(facts, { ...evidence, terminal: current, platform });
      assert.equal(approved.cls, 'merged-pr', JSON.stringify(approved));
    }
  }
  const refused = (change, proof = {}) => {
    const result = classify({ ...facts, ...change }, { ...evidence, ...proof });
    assert.ok('reason' in result && result.reason, JSON.stringify({ change, proof, result }));
  };
  for (const change of [
    { repository: 'other/enrolled' }, { repositoryId: 'R_other' }, { issue: '6' }, { job: 'job/6' }, { card: 'OPEN' },
    { card: undefined }, { head: CLONE_MAIN }, { tip: CLONE_MAIN }, { head: null }, { tip: null }, { pulls: undefined },
    { pulls: [pull, { ...pull, number: 28, url: pull.url.replace('/27', '/28') }] },
    { main: CLONE_MAIN, pulls: [], reach: { [OID]: 'yes' }, closes: true, direct: OID },
  ]) refused(change);
  for (const change of [
    { state: 'OPEN' }, { isCrossRepository: true }, { headRefName: 'job/6' }, { headRefOid: CLONE_MAIN }, { baseRefName: 'release' },
    { url: 'https://github.com/other/enrolled/pull/27' }, { mergeCommit: null }, { mergedAt: null },
  ]) refused({ pulls: [{ ...pull, ...change }] });
  for (const proof of [
    { login: 'someone' }, { hostname: 'worker' }, { platform: 'win32' }, { claim: undefined }, { comments: undefined }, { comments: [] },
    { comments: [claim, { ...claim, id: 'IC_58', url: claim.url.slice(0, -1) + '8' }] },
    { comments: [{ ...claim, id: 'IC_58' }] }, { expected: undefined }, { terminal: undefined },
    { terminal: { ...terminal, created_ms: expected.created_ms + 1 } }, { terminal: { ...terminal, address: 't92' } },
    { terminal: { ...terminal, labels: { ...labels, 'fabraik.session': '12345678-1234-4123-8123-123456789abc' } } },
    { terminal: { ...terminal, labels: { ...labels, 'fabraik.runtime': 'codex' } } },
    { platform: 'darwin', terminal: { ...mac, foreground: { ...macForeground, argv: ['/Users/op/.local/bin/other'] } } },
    { platform: 'linux', terminal: mac },
    ...['working', 'blocked', 'error', 'unknown'].map((state) => ({ terminal: live(state) })),
    { terminal: { ...live('done'), foreground: null } }, { terminal: { ...live('done'), status: { app: 'other', state: 'done' } } },
    ...[' M README.md\0', 'M  README.md\0', '?? notes\0', '!! .env\0', '!! nested/node_modules/\0', '!! node_modules\0', '?? truncated'].map((status) => ({ status })),
    { index: 'h README.md\0' }, { index: 'S README.md\0' }, { index: undefined }, { status: undefined },
  ]) refused({}, proof);
  for (const change of [
    { author: { login: 'someone' } }, { id: '' }, { url: claim.url.replace('/5#', '/6#') },
    { body: claim.body.replace('Claude Code', 'Codex') }, { body: claim.body + '\nextra' },
    workerClaim('studio.local', '2026-11-19T12:06:01Z'), { body: claim.body.replace('12:06', '11:06') },
    { createdAt: '2026-11-19T12:08:01Z' }, { body: claim.body.replace('12:06', '12:07') },
  ]) {
    const wrong = { ...claim, ...change };
    refused({}, { claim: wrong, comments: [wrong] });
  }
  const delayed = { ...claim, createdAt: '2026-11-19T12:07:01Z' };
  const earlier = { ...expected, created_ms: Date.parse(runStart) - 1000 };
  const outcome = (proof) => classify(facts, { ...evidence, ...proof }).cls;
  assert.deepEqual({
    delayedPublication: outcome({ claim: delayed, comments: [delayed] }),
    workerClockLag: outcome({ expected: earlier, terminal: { ...terminal, ...earlier } }),
    nativeClaude: outcome({ platform: 'darwin', terminal: mac }),
    seenTurn: outcome({ terminal: { ...terminal, labels: { ...labels, 'herdr.seen': '1' } } }),
  }, { delayedPublication: 'merged-pr', workerClockLag: 'merged-pr', nativeClaude: 'merged-pr', seenTurn: 'merged-pr' });
});

// Run the same project sweep with the recheck supplied by automatic reconciliation. The monitor itself is outside this claim.
const reconciliationSweep = `
import { execFileSync, spawnSync } from 'node:child_process';
import { herdrCommand, sweepCoordinator } from './scripts/lib/coordinator.mjs';
import { readFleet } from './scripts/lib/settings-state.mjs';
const hc = (ms) => herdrCommand('hc', ms);
process.exitCode = await sweepCoordinator({
  root: process.cwd(), project: 'enrolled', parent: '${WAKE_PARENT}', print: console.log, recheck: async () => {},
  git: (args) => execFileSync('git', args, { encoding: 'utf8' }), herdrApp: herdrCommand('herdr-app'), hc: hc(5000),
  fleet: () => readFleet(process.env.HOME + '/.config/fabraik/lead.json'),
  workerReads: { hc, clock: () => performance.now() }, workerExec: (args) => spawnSync('hc', args, { encoding: 'utf8' }),
});`;

// The worker secures PATH before starting programs. Route only external hc and gh calls to the fixture, and put Git
// effects in their ordered call log. A worker must never contact a remote during retirement.
function workerPrograms(fixture, world, platform, interrupt = false) {
  const scratch = dirname(fixture.root);
  const lock = join(world.home, 'projects', 'enrolled', '.git', 'refs', 'heads', 'job', '5.lock');
  const after = interrupt ? { word: 'remove', run: [process.execPath, '--eval', `require('node:fs').writeFileSync(${JSON.stringify(lock)}, '', { flag: 'wx' })`] } : undefined;
  const { url } = fixture.setWorker(world, { platform, after });
  const preload = `import ${JSON.stringify(url)};
import child from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { syncBuiltinESMExports } from 'node:module';
const scratch = ${JSON.stringify(scratch)};
for (const method of ['execFile', 'spawn', 'execFileSync', 'spawnSync']) {
  const run = child[method];
  child[method] = (file, args, ...options) => {
    if (${platform === 'darwin' && process.platform !== 'darwin'} && method === 'execFileSync' && file === '/bin/ls' &&
        args.length === 2 && args[0] === '-lde' && options[0]?.encoding === 'utf8') {
      return 'drwx------  2 worker  staff  64 Jan  1 00:00 ' + args[1] + '\\n';
    }
    if (${platform === 'linux' && process.platform === 'darwin'} && method === 'spawnSync' && file === 'cat' &&
        args.length === 1 && args[0] === '/proc/self/mountinfo' && options[0]?.encoding === 'utf8') {
      return { status: 0, signal: null, stdout: '36 35 98:0 / / rw,relatime shared:1 - ext4 /dev/sda1 rw\\n', stderr: '' };
    }
    const tool = basename(file);
    if (tool === 'hc' || tool === 'gh') file = join(scratch, 'bin', tool);
    if (tool === 'git') {
      if (args.includes('fetch') && !args.some((arg) => arg.startsWith('url.file://'))) throw new Error('unexpected worker fetch');
      if (args.includes('update-ref') || args.includes('remove') || args.includes('branch')) {
        appendFileSync(join(scratch, 'calls.jsonl'), JSON.stringify({ tool: 'worker-git', args }) + '\\n');
      }
    }
    return run(file, args, ...options);
  };
}
syncBuiltinESMExports();`;
  const setup = JSON.parse(readFileSync(fixture.setup, 'utf8'));
  setup.preload = 'data:text/javascript,' + encodeURIComponent(preload);
  writeFileSync(fixture.setup, JSON.stringify(setup));
  return { preload: setup.preload, lock };
}

// The board intake the claim of card 5 reads, in the lines `node scripts/board-intake.mjs` prints for a free card.
function retirementIntake() {
  const lines = [`Board ${ENROLLED_OWNER}/enrolled project 7 — 1 open card(s)`, '', 'Card summaries: 1 pickable card(s), then 0 claimed card(s) with no closing pull request.', '',
    '=== #5 [Ready] Card 5', 'assignees: none', 'claim: none in 0 comment(s)', ''];
  return `${[...lines, `board intake: end of document, ${lines.length + 1} line(s).`].join('\n')}\n`;
}

// Launches card 5 on the worker, claims it with the real command and starts it, both under the launch's own marks, then delivers it, leaving
// its terminal working. `witness` holds what the startup said of a checkout witness it did not record.
/** @param {ReturnType<typeof workerFixture>} fixture @param {ReturnType<ReturnType<typeof workerFixture>['workerCopy']>} world
 * @param {'darwin' | 'linux'} platform @param {Parameters<ReturnType<typeof workerFixture>['start']>[1]} [options] */
function startRetirementJob(fixture, world, platform, options) {
  const { git, root, spaces, jobsFile, delivery, cardState, realGit } = fixture;
  const { home, account } = world;
  const clone = join(home, 'projects', 'enrolled');
  const worktree = join(home, 'worktrees', 'enrolled', 'job-5');
  const listing = homeListing(basename(root), root, true);
  // No unrelated local job tab. Every local terminal in the sweep must have a pane and a confirmed launch folder.
  listing.spaces[1].tabs = [];
  listing.spaces[0].tabs = [wakeCoordinatorTab('tbc')];
  writeFileSync(spaces, JSON.stringify(listing));
  for (const recorded of [delivery, cardState]) rmSync(recorded, { force: true });
  const started = fixture.start(world, options);
  assert.equal(started.status, 0, started.said);
  const jobs = JSON.parse(readFileSync(jobsFile, 'utf8'));
  const job = jobs.find(({ address }) => address === 'worker/t91');
  assert.equal(job.address, 'worker/t91');
  job.parent = null;
  if (platform === 'darwin') job.foreground = macForeground;
  const sibling = jobs.find(({ address }) => address === 'worker/t92') ??
    { ...job, address: 'worker/t92', name: 'other-job-6', labels: { ...job.labels, 'fabraik.repository': 'R_other', 'fabraik.card': '6' } };
  const save = () => writeFileSync(jobsFile, JSON.stringify([job, sibling]));
  save();
  const { preload } = workerPrograms(fixture, world, platform);
  const marks = Object.fromEntries(job.argv.slice(1, job.argv.indexOf('claude')).map((word) => word.split(/=(.*)/s)));
  const env = { ...ownEnvironment(account), PATH: dirname(realGit), ...marks, HC_TERMINAL_ID: 't91' };
  const intake = join(world.folder, 'board-intake.txt');
  writeFileSync(intake, retirementIntake());
  const claimed = spawnSync(process.execPath, ['--import', preload, 'scripts/board-claim.mjs', '5', '--project', 'enrolled', '--intake', intake, '--runtime', 'Claude Code'],
    { cwd: home, encoding: 'utf8', env });
  assert.equal(claimed.status, 0, claimed.stdout + claimed.stderr);
  const repository = { id: PREPARED_ENTRY.repositoryId, nameWithOwner: PREPARED_ENTRY.repository };
  const issue = { state: 'OPEN', number: 5, comments: JSON.parse(readFileSync(cardState, 'utf8')).comments };
  writeFileSync(delivery, JSON.stringify({ repository, issue, pulls: [] }));
  // Only the startup fetch uses a local transport. Origin reads still see the enrolled GitHub repository.
  const startup = `
import { spawnSync } from 'node:child_process';
import { main } from './scripts/lib/resume-start.mjs';
const run = (file, args, options) => spawnSync(file, args.includes('fetch')
  ? ['-c', ${JSON.stringify(`url.file://${clone}.insteadOf=${ENROLLED_ORIGIN}`)}, ...args] : args, options);
process.exitCode = await main(['--home-job', 'enrolled', '5', 'claude'], { home: { listHome: ${JSON.stringify(marks.FABRAIK_WORKFLOW_ROOT)}, spawnSync: run } });`;
  const ready = spawnSync(process.execPath, ['--import', preload, '--input-type=module', '--eval', startup], {
    cwd: home, encoding: 'utf8', env: { ...env, GIT_ALLOW_PROTOCOL: 'file', npm_config_ignore_scripts: 'true' },
  });
  assert.equal(ready.status, 0, ready.stderr);
  assert.equal(git(worktree, 'symbolic-ref', 'HEAD'), 'refs/heads/job/5');
  assert.equal(git(worktree, 'rev-parse', 'HEAD'), fixture.cloneMain);
  const admin = git(worktree, 'rev-parse', '--absolute-git-dir');
  writeFileSync(join(worktree, '.gitignore'), '/node_modules/\n');
  writeFileSync(join(worktree, 'package.json'), '{}\n');
  git(worktree, 'add', '.gitignore', 'package.json');
  git(worktree, 'commit', '-qm', 'Add the package');
  const head = git(worktree, 'rev-parse', 'HEAD');
  const merge = git(clone, 'commit-tree', `${head}^{tree}`, '-p', fixture.cloneMain, '-m', 'Squash #5');
  assert.notEqual(merge, head);
  const modules = join(worktree, 'node_modules');
  mkdirSync(modules);
  writeFileSync(join(modules, 'installed'), 'package');
  assert.equal(git(worktree, 'status', '--porcelain', '--ignored'), '!! node_modules/');
  const merged = workerPull(head, merge, new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'));
  const delivered = { repository, issue: { ...issue, state: 'CLOSED', stateReason: 'COMPLETED' }, pulls: [merged] };
  writeFileSync(delivery, JSON.stringify(delivered));
  const witness = ready.stderr.split('\n').filter((line) => line.includes('checkout witness'));
  return { job, sibling, save, clone, worktree, admin, head, delivered, marks, witness };
}

// Runs the project sweep as the user's command, or as automatic reconciliation does, and reads what it left. Of each run, `effects` are the
// writes, `lines` what it printed of worker jobs and `sent` the Home check and retirement calls the worker got, each with its arguments and
// the address and launch label of a retirement's expected record.
/** @param {ReturnType<typeof workerFixture>} fixture */
function projectSweeps({ root, git, calls, run, realGit, jobsFile, stateHome }) {
  const scratch = dirname(root);
  const temporary = join(scratch, 'tmp');
  const tools = join(scratch, 'sweep-bin');
  mkdirSync(temporary);
  mkdirSync(tools);
  symlinkSync(realGit, join(tools, 'git'));
  const env = { HC_TERMINAL_ID: WAKE_PARENT, XDG_STATE_HOME: stateHome, TMPDIR: temporary, PATH: `${tools}:${join(scratch, 'bin')}` };
  const jobs = () => JSON.parse(readFileSync(jobsFile, 'utf8'));
  const sentCall = (/** @type {string[]} */ words) => {
    const check = homeCheckOf(words);
    if (check) return [['reportHome', ...check.given]];
    const retirement = homeCheckOf(words, WORKER_HOME_TEXT, 'reportRetirement');
    if (!retirement) return [];
    const { address, labels } = JSON.parse(String(retirement.given.at(-1)));
    return [['reportRetirement', ...retirement.given.slice(0, -1), address, labels['fabraik.workflow']]];
  };
  const sweep = (automatic = false) => {
    const before = calls().length;
    const result = automatic ? run(['--eval', reconciliationSweep], env, root, '--input-type=module')
      : run(['sweep', '--project', 'enrolled'], env);
    const said = result.stdout + result.stderr;
    const made = calls().slice(before);
    const effects = made.flatMap(({ tool, args }) => {
      if (tool === 'hc' && ['kill', 'rm', 'send'].includes(args[0])) return [[tool, ...args.filter((arg) => arg !== '--json')]];
      if (tool === 'herdr-app' && args[0] !== 'ls') return [[tool, ...args]];
      if (tool !== 'worker-git') return [];
      const update = args.indexOf('update-ref');
      const remove = args.indexOf('worktree');
      if (update >= 0) return [args.slice(update)];
      if (remove >= 0 && args[remove + 1] === 'remove') return [args.slice(remove).filter((arg) => arg !== '--')];
      return args.includes('branch') && args.some((arg) => ['-D', '-d', '--delete'].includes(arg)) ? [args] : [];
    });
    return { status: result.status, said, effects, lines: said.split('\n').filter((line) => line.startsWith('cleanup sweep: worker ')),
      sent: made.flatMap(({ tool, args }) => (tool === 'hc' ? sentCall(args.slice(args.indexOf('--') + 1)) : [])) };
  };
  const targets = ({ clone, worktree, admin }) => ({
    checkout: existsSync(worktree), admin: existsSync(admin), tip: git(clone, 'for-each-ref', '--format=%(objectname)', 'refs/heads/job/5'),
    terminals: jobs().map(({ address }) => address),
  });
  return { jobs, sweep, targets };
}

// new behaviour, wire proof: card #579. One placed worker, two actual startup generations, only the native commands and
// GitHub doubled. A launch or local sweep failure must never count as evidence of a missing remote effect.
test('ANTI-REGRESSION: 579 project sweep retires only the verified worker job', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const fixture = workerFixture(t, { placed: true });
  const { git, delivery, offline } = fixture;
  const world = fixture.workerCopy();
  const { jobs, sweep, targets: left } = projectSweeps(fixture);
  const branch = 'refs/heads/job/5';
  const mac = startRetirementJob(fixture, world, 'darwin');
  const { clone, worktree, head, job, sibling, save } = mac;
  const other = join(world.home, 'worktrees', 'enrolled', 'job-6');
  git(clone, 'worktree', 'add', '-q', '-b', 'job/6', other, 'main');
  const targets = (admin) => left({ clone, worktree, admin });
  const untouched = { checkout: true, admin: true, tip: head, terminals: ['worker/t91', 'worker/t92'] };
  const removed = { checkout: false, admin: false, tip: '', terminals: ['worker/t92'] };
  assert.deepEqual(targets(mac.admin), untouched);
  const working = sweep();
  assert.equal(working.status, 0, working.said);
  assert.deepEqual(working.effects, [], working.said);
  assert.deepEqual(jobs(), [job, sibling]);
  assert.deepEqual(targets(mac.admin), untouched);
  job.status.state = 'done';
  job.labels['herdr.seen'] = '1';
  save();
  const first = sweep();
  assert.equal(first.status, 0, first.said);
  assert.deepEqual(targets(mac.admin), removed, `verified merged job must be retired: ${first.said}`);
  const remove = ['worktree', 'remove', worktree];
  const drop = (oid) => ['update-ref', '--no-deref', '-d', branch, oid];
  assert.deepEqual(first.effects, [['hc', 'kill', 't91'], remove, drop(head), ['hc', 'rm', 't91']], first.said);
  assert.deepEqual(jobs(), [sibling]);
  assert.equal(git(other, 'rev-parse', 'HEAD'), fixture.cloneMain);

  const linux = startRetirementJob(fixture, world, 'linux');
  Object.assign(linux.job, { state: 'finished', status: null, reason: 'exited', exit_code: 0, finished_ms: Date.now() });
  delete linux.job.foreground;
  linux.save();
  const held = (automatic = false) => {
    const observed = sweep(automatic);
    assert.equal(observed.status, automatic ? 0 : 4, observed.said);
    assert.match(observed.said, /\bworker\b/i);
    assert.deepEqual(observed.effects, [], observed.said);
    assert.deepEqual(targets(linux.admin), { ...untouched, tip: linux.head });
    assert.deepEqual(jobs(), [linux.job, linux.sibling]);
  };
  writeFileSync(offline, '');
  held();
  rmSync(offline);
  const dirty = join(worktree, 'notes');
  writeFileSync(dirty, 'uncommitted');
  held();
  held(true);
  assert.equal(readFileSync(dirty, 'utf8'), 'uncommitted');
  rmSync(dirty);
  git(worktree, 'update-index', '--assume-unchanged', 'README.md');
  held();
  git(worktree, 'update-index', '--no-assume-unchanged', 'README.md');
  const original = join(world.folder, 'original');
  renameSync(worktree, original);
  cpSync(original, worktree, { recursive: true });
  held();
  renameSync(worktree, join(world.folder, 'replacement'));
  renameSync(original, worktree);

  const { lock } = workerPrograms(fixture, world, 'linux', true);
  const interrupted = sweep();
  assert.equal(interrupted.status, 4, interrupted.said);
  assert.match(interrupted.said, /\bworker\b/i);
  assert.deepEqual(targets(linux.admin), { ...untouched, checkout: false, admin: false, tip: linux.head }, interrupted.said);
  assert.deepEqual(interrupted.effects, [remove, drop(linux.head)], interrupted.said);
  rmSync(lock);
  workerPrograms(fixture, world, 'linux');
  // A checkpoint cannot authorize a retry after the delivery evidence changes.
  writeFileSync(delivery, JSON.stringify({ ...linux.delivered, pulls: [] }));
  const lost = sweep();
  assert.equal(lost.status, 4, lost.said);
  assert.match(lost.said, /\bworker\b/i);
  assert.deepEqual(lost.effects, []);
  assert.deepEqual(targets(linux.admin), { ...untouched, checkout: false, admin: false, tip: linux.head });
  writeFileSync(delivery, JSON.stringify(linux.delivered));
  const retried = sweep();
  assert.equal(retried.status, 0, retried.said);
  assert.deepEqual(retried.effects, [drop(linux.head), ['hc', 'rm', 't91']], retried.said);
  assert.deepEqual(targets(linux.admin), removed);
  assert.deepEqual(jobs(), [linux.sibling]);
  assert.equal(git(other, 'symbolic-ref', 'HEAD'), 'refs/heads/job/6');
  assert.equal(git(other, 'rev-parse', 'HEAD'), fixture.cloneMain);
});

// Commits to the lead Home the files the drifts below change.
const addDriftFiles = (/** @type {string} */ home) => {
  for (const path of ['wiki/index.md', GUARD_HOOK, SEAT_FILE]) {
    mkdirSync(dirname(join(home, path)), { recursive: true });
    writeFileSync(join(home, path), REVIEWED_HOME[path]);
  }
  savedSeat()(home);
};

// Prepares and launches card 5 on a new worker with the lead Home's main and the worker Home on either side of `change`, the worker `ahead`
// of the lead or behind it, or both at one commit without a change. Then the lead's main moves once more and the job is ready to retire.
/** @param {ReturnType<typeof workerFixture>} fixture @param {{ change?: (home: string) => void, ahead?: boolean }} [drift] */
function launchAcross(fixture, { change, ahead = false } = {}) {
  const { root, git, jobsFile, routes } = fixture;
  const world = fixture.workerCopy();
  const before = git(root, 'rev-parse', 'HEAD');
  if (!ahead) fastForwardHome(git, world.home, root);
  const after = change ? commitChange(root, change) : before;
  let stage = {};
  if (ahead) {
    const remote = bareCopy(git, root, join(world.folder, 'home-remote.git'));
    fastForwardHome(git, world.home, remote);
    git(root, 'reset', '--quiet', '--hard', before);
    stage = { routes: { ...routes, [HOME_ORIGIN]: remote } };
  }
  // A job an earlier row left held would stop this launch.
  rmSync(jobsFile, { force: true });
  const started = startRetirementJob(fixture, world, 'linux', stage);
  if (ahead) git(root, 'merge', '--quiet', '--ff-only', FETCHED_MAIN);
  commitChange(root, addWikiText);
  started.job.status.state = 'done';
  started.job.labels['herdr.seen'] = '1';
  started.save();
  const [launch, homeHead] = ahead ? [before, after] : [after, before];
  return { ...started, home: world.home, launch, homeHead };
}

// What one sweep shows of a launched job, and what it shows of one that retires on the Home commit `homeHead` or is held for `reason`.
const observedSweep = ({ sweep, targets }, launched) => {
  const { status, lines, sent } = sweep();
  return { status, lines, sent, left: targets(launched) };
};
const retiredSweep = ({ home, launch, homeHead }) => ({
  status: 0, lines: ['cleanup sweep: worker worker #5: retired.'],
  sent: [['reportHome', home, launch], ['reportRetirement', home, 'enrolled', '5', launch, homeHead, 't91', launch]],
  left: { checkout: false, admin: false, tip: '', terminals: ['worker/t92'] },
});
const heldSweep = ({ head }, reason, sent) => ({
  status: 4, lines: [`cleanup sweep: worker worker #5: held: ${reason}.`], sent,
  left: { checkout: true, admin: true, tip: head, terminals: ['worker/t91', 'worker/t92'] },
});
const HOME_COMMIT_HOLD = 'the worker Home or the launch commit is not on reviewed main';

// The first row is a launch in the old shape, its two commits equal. Each later row changes one value of the Home the row before it left.
/** @type {[string, Parameters<typeof launchAcross>[1]][]} */
const RETIRED_LAUNCHES = [
  ['a launch with both commits equal', {}],
  ['a wiki commit, the worker behind', { change: addWikiText }],
  ['a wiki commit, the worker ahead', { change: addWikiText, ahead: true }],
  ['a saved seat model, the worker behind', { change: savedSeat({ model: 'gpt-6-sol' }) }],
  ['a saved seat effort, the worker ahead', { change: savedSeat({ model: 'gpt-6-sol', model_reasoning_effort: 'high' }), ahead: true }],
];

// new behaviour: card #817. Oracle: the lead's main and the worker's HEAD this test recorded at launch, and the plan's printed line.
test('ANTI-REGRESSION: 817 a worker job prepared, claimed and launched across a wiki commit or a Codex seat save retires, with the worker ahead or behind', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const fixture = workerFixture(t, { placed: true });
  commitChange(fixture.root, addDriftFiles);
  const sweeps = projectSweeps(fixture);
  const observed = {};
  const expected = {};
  for (const [row, drift] of RETIRED_LAUNCHES) {
    const launched = launchAcross(fixture, drift);
    const { marks, job, witness, home, launch, homeHead } = launched;
    observed[row] = { named: [marks.FABRAIK_WORKFLOW_ROOT, job.labels['fabraik.workflow'], marks.FABRAIK_ADMITTED_HOME_COMMIT], witness,
      ...observedSweep(sweeps, launched) };
    expected[row] = { named: [join(home, '.git', 'fabraik-workflow', launch), launch, homeHead], witness: [], ...retiredSweep(launched) };
  }
  assert.deepEqual(observed, expected);
});

// new behaviour: card #817. Oracle: the commits this test made and the plan's texts. Each row changes one fact of a launch that
// retires in the test above.
test('ANTI-REGRESSION: 817 worker retirement refuses a launch label that is missing, malformed or not on reviewed main, and sends no retirement to the worker', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const fixture = workerFixture(t, { placed: true });
  const { root, git } = fixture;
  commitChange(root, addDriftFiles);
  const undeclared = commitChange(root, replaced(WORKFLOW_CAPABILITIES, ',"worker-job"', ''));
  commitChange(root, replaced(WORKFLOW_CAPABILITIES, ',"project-bound-publish"', ',"project-bound-publish","worker-job"'));
  const sweeps = projectSweeps(fixture);
  const observed = {};
  const expected = {};

  const launched = launchAcross(fixture, { change: addWikiText });
  const { job, save, launch } = launched;
  const { argv, labels } = job;
  const offMain = git(root, 'commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'Off main');
  const short = launch.slice(0, 12);
  const naming = (/** @type {string} */ commit) => ({ workflow: commit, argv: argv.map((word) => word.replaceAll(launch, commit)) });
  /** @type {[string, { argv?: string[], workflow?: string }][]} */
  const rows = [
    ['no label', {}],
    ['a malformed label', { workflow: short }],
    ['a label and launch words naming a commit off main', naming(offMain)],
    ['a label and launch words naming a shortened commit', naming(short)],
    ['a label and launch words naming a reviewed commit that declares no worker jobs', naming(undeclared)],
  ];
  for (const [row, { workflow, argv: words = argv }] of rows) {
    // JSON leaves out a label whose value is undefined.
    Object.assign(job, { argv: words, labels: { ...labels, 'fabraik.workflow': workflow } });
    save();
    const { sent, ...rest } = observedSweep(sweeps, launched);
    observed[row] = { ...rest, sent: sent.filter(([call]) => call === 'reportRetirement') };
    expected[row] = heldSweep(launched, 'the job inventory or launch is ambiguous', []);
  }
  assert.deepEqual(observed, expected);
});

// new behaviour: card #817. Oracle: the commits this test put the worker Home and the lead's main at, and the plan's texts.
test('ANTI-REGRESSION: 817 worker retirement holds on a worker Home whose hook differs or whose HEAD the lead does not hold, removes nothing, and retires once it is sound again', { skip: NO_EXTENSIONLESS_FAKES }, (t) => {
  const fixture = workerFixture(t, { placed: true });
  const { root, git, realGit, afterHomeCheck } = fixture;
  commitChange(root, addDriftFiles);
  const otherHook = commitChange(root, replaced(GUARD_HOOK, 'refuses = true', 'refuses = false'));
  commitChange(root, replaced(GUARD_HOOK, 'refuses = false', 'refuses = true'));
  const sweeps = projectSweeps(fixture);
  const observed = {};
  const expected = {};

  const launched = launchAcross(fixture, { change: addWikiText });
  const { home, launch, homeHead } = launched;
  const checked = ['reportHome', home, launch];
  git(home, 'reset', '--quiet', '--hard', otherHook);
  observed['another hook'] = observedSweep(sweeps, launched);
  expected['another hook'] = heldSweep(launched, 'a guard file of the worker Home could not be verified', [checked]);
  git(home, 'reset', '--quiet', '--hard', homeHead);
  const remote = bareCopy(git, root, join(dirname(home), 'unheld.git'));
  pushCommit(git, remote, 'wiki/unheld.md');
  fastForwardHome(git, home, remote);
  observed['a HEAD the lead does not hold'] = observedSweep(sweeps, launched);
  expected['a HEAD the lead does not hold'] = heldSweep(launched, HOME_COMMIT_HOLD, [checked]);
  git(home, 'reset', '--quiet', '--hard', homeHead);
  observed['sound again'] = observedSweep(sweeps, launched);
  expected['sound again'] = retiredSweep(launched);

  // This launch and its worker Home hold a program text the sweep helper does not recognise, and the lead's main holds the recognised one
  // again before the sweeps, so a call sent in the launch's text is missing from `sent`. The added line comes first because the helper
  // ignores what follows the text.
  const otherProgram = '// Another text of the same program.\n';
  commitChange(root, (folder) => writeFileSync(join(folder, WORKER_HOME_MODULE), otherProgram + WORKER_HOME_TEXT));
  const moving = launchAcross(fixture, { change: addWikiText });
  commitChange(root, replaced(WORKER_HOME_MODULE, otherProgram, ''));
  // The worker Home moves to the launch commit, which the lead holds and which differs only in the wiki, between the two calls.
  writeFileSync(afterHomeCheck, JSON.stringify([realGit, '-C', moving.home, 'reset', '--quiet', '--hard', moving.launch]));
  observed['moved after its check'] = observedSweep(sweeps, moving);
  expected['moved after its check'] = heldSweep(moving, HOME_COMMIT_HOLD, retiredSweep(moving).sent);
  // The lead's main moves to a later reviewed commit between the two calls.
  const later = commitChange(root, addWikiText);
  git(root, 'reset', '--quiet', '--hard', 'HEAD^');
  writeFileSync(afterHomeCheck, JSON.stringify([realGit, '-C', root, 'merge', '--quiet', '--ff-only', later]));
  observed['the lead moved after the check'] = observedSweep(sweeps, moving);
  expected['the lead moved after the check'] = heldSweep(moving, 'the Coordinator or placement changed before retirement',
    [['reportHome', moving.home, moving.launch]]);
  observed['the next sweep'] = observedSweep(sweeps, moving);
  expected['the next sweep'] = retiredSweep({ ...moving, homeHead: moving.launch });
  assert.deepEqual(observed, expected);
});
