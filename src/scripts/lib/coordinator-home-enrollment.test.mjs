// coordinator-home-enrollment.test.mjs: the Home enrollment check, its Herdr warnings and the card kinds a project declares.
// Fixtures shared with the other coordinator test files are in coordinator-fixtures.mjs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { KIND_LABELS } from './board-config.mjs';
import { gitEnvironment } from './factory-sync.mjs';
import { OFF_LINUX, settingsText, gitFor, space, withCoordinator, committedRoot, keptLabels, keptTerminal, pinGit, WORKFLOW_CAPABILITIES,
  BOUND_CAPABILITIES, liveRecord, wireFixture, WIRE_COORDINATOR_GET, ENROLLED_OWNER, HOME_KIND_LABELS, homeListing, projectFolder, writeHomeList,
  NO_TERMINALS, NO_EXTENSIONLESS_FAKES, issue, codexExecutable, CODEX_PREFLIGHT_FIXTURE, codex, enrolledRepository, enrolledHome, homeJobFixture,
  changingCalls, enrolledIssue, enrolledBoardPage, TYPE_EPIC_LABELS } from './coordinator-fixtures.mjs';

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
  assert.equal(listed.stdout, '#7 Enrolled card 7\n#8 Enrolled card 8\n');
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
  assert.equal(listed.stdout, '#7 Enrolled card 7\n');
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
  assert.equal(listed.stdout, '#7 Enrolled card 7\n');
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
