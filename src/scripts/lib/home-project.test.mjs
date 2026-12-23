// home-project.test.mjs: the home resolves a project only from its own project list.
// Run: node --test scripts/lib/home-project.test.mjs
//
// The home's board tools read and move for a project only when the home's own `.agents/home-projects.json`
// holds one unique entry for it whose clone's origin is that entry's repository; a home coordinator starts
// for it only when that entry is also marked `"coordinated": true`. Every expectation below is written by hand from the list format
// in the shared-files skill, the home marker rule of the verify-green hook and the job-under-a-home
// contract, on real folders and a real clone; only GitHub's answer to the owner's account type is faked.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { coordinatedHomeProjects, homeProject, localHomeProject, projectsFromListBytes } from './home-project.mjs';
// The launch rule's exports are read through the module, so a build without them fails inside its test, not at load.
import * as homeProjectModule from './home-project.mjs';
import { cardKindsProblem } from './tracker.mjs';

const base = realpathSync(mkdtempSync(join(tmpdir(), 'home-project-')));
after(() => rmSync(base, { recursive: true, force: true }));

function git(args) {
  const result = spawnSync('git', args, { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
}

// A real clone of an empty repository at `<under>/projects/<folder>`, its origin then pointed at the GitHub address the entry names.
const source = join(base, 'source');
git(['init', '-q', source]);
function clone(folder, repository, under = base) {
  const path = join(under, 'projects', folder);
  git(['clone', '-q', source, path]);
  git(['-C', path, 'remote', 'set-url', 'origin', `https://github.com/${repository}.git`]);
  return path;
}
const enrolledClone = clone('enrolled', 'enrolled-owner/enrolled-repo');
const otherOriginClone = clone('other-origin', 'enrolled-owner/other-repo');
// Lowercased with every other character as `-` and cut to 16, both folder names give the key `enrolled-project`.
const firstKeyClone = clone('Enrolled.Project.One', 'enrolled-owner/project-one');
const secondKeyClone = clone('enrolled-project-two', 'enrolled-owner/project-two');
const idleFolder = join(base, 'projects', 'idle');
mkdirSync(idleFolder);
const plainFile = join(base, 'projects', 'not-a-folder');
writeFileSync(plainFile, 'not a folder\n');
const enrolledAlias = join(base, 'enrolled-alias');
symlinkSync(enrolledClone, enrolledAlias, 'junction');

// Whether this machine lets a test make a file symbolic link, which Windows allows only under Developer Mode or
// administrator rights. A local copy of factory-sync.test.mjs's probe, since the test files share no helper for it.
function fileSymlinksAvailable() {
  const dir = mkdtempSync(join(tmpdir(), 'home-project-probe-'));
  try {
    writeFileSync(join(dir, 'target'), '');
    symlinkSync('target', join(dir, 'link'), 'file');
    return true;
  } catch (error) {
    if (process.platform === 'win32' && /** @type {NodeJS.ErrnoException} */ (error).code === 'EPERM') return false;
    throw error;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const FILE_SYMLINKS = fileSymlinksAvailable();

const entry = (overrides = {}) => ({
  name: 'enrolled',
  path: enrolledClone,
  repository: 'enrolled-owner/enrolled-repo',
  board: { tracker: 'github', owner: 'enrolled-owner', project: 7 },
  coordinated: true,
  ...overrides,
});
const idleEntry = { name: 'idle', path: idleFolder, repository: 'enrolled-owner/idle-repo', board: { tracker: 'github', owner: 'enrolled-owner', project: 3 } };

let homes = 0;
// A home folder, `root` where given, whose `.agents/home-projects.json` holds `list`, written as JSON unless it is already text.
function home(list, { agents = 'folder', listFile = 'file', root = join(base, `home-${(homes += 1)}`) } = {}) {
  mkdirSync(root, { recursive: true });
  if (agents === 'absent') return root;
  const text = typeof list === 'string' ? list : JSON.stringify(list);
  const agentsFolder = agents === 'link' ? join(base, `agents-target-${homes}`) : join(root, '.agents');
  mkdirSync(agentsFolder);
  if (agents === 'link') symlinkSync(agentsFolder, join(root, '.agents'), 'junction');
  if (listFile === 'link') {
    const target = join(base, `list-target-${homes}.json`);
    writeFileSync(target, text);
    symlinkSync(target, join(agentsFolder, 'home-projects.json'), 'file');
  } else {
    writeFileSync(join(agentsFolder, 'home-projects.json'), text);
  }
  return root;
}

// GitHub's answer to the owner's account type: the only call the resolver may make to `gh`.
function fakeGh(type = 'User') {
  const calls = [];
  const gh = (args) => {
    calls.push(args);
    if (JSON.stringify(args) !== JSON.stringify(['api', 'users/enrolled-owner', '--jq', '.type'])) {
      throw new Error(`unexpected gh call: ${args.join(' ')}`);
    }
    return `${type}\n`;
  };
  return { gh, calls };
}

test('home project: only a unique coordinated entry whose clone is its repository resolves', (t) => {
  const good = fakeGh();
  assert.deepEqual(homeProject({ home: home({ projects: [entry(), idleEntry] }), name: 'enrolled', gh: good.gh }), {
    root: enrolledClone,
    repository: 'enrolled-owner/enrolled-repo',
    key: 'enrolled',
    board: { owner: 'enrolled-owner', ownerType: 'user', project: 7, repository: 'enrolled-repo' },
  });
  assert.deepEqual(good.calls, [['api', 'users/enrolled-owner', '--jq', '.type']]);

  /** @type {[string, string, string, RegExp][]} */
  const refused = [
    ['root not a home', home(null, { agents: 'absent' }), 'enrolled', /not a home/],
    ['.agents a symbolic link', home({ projects: [entry()] }, { agents: 'link' }), 'enrolled', /symbolic link/],
    ...(FILE_SYMLINKS ? /** @type {[string, string, string, RegExp][]} */ ([['the list a symbolic link', home({ projects: [entry()] }, { listFile: 'link' }), 'enrolled', /symbolic link/]]) : []),
    ['the list not JSON', home('{ "projects": ['), 'enrolled', /JSON/],
    ['the list of the wrong shape', home({ projects: {} }), 'enrolled', /array/],
    ['a non-boolean coordinated', home({ projects: [entry({ coordinated: 'true' })] }), 'enrolled', /boolean/],
    ['a duplicate name', home({ projects: [entry(), entry({ path: idleFolder, coordinated: false })] }), 'enrolled', /twice|duplicate|more than once/i],
    ['a duplicate real path', home({ projects: [entry(), { ...idleEntry, name: 'alias', path: enrolledAlias }] }), 'enrolled', /twice|duplicate|more than once/i],
    ['the name absent', home({ projects: [entry(), idleEntry] }), 'absent-project', /absent-project/],
    ['a relative path', home({ projects: [entry({ path: 'projects/other' })] }), 'enrolled', /absolute/],
    ['a path not a folder', home({ projects: [entry({ path: plainFile })] }), 'enrolled', /folder|directory/],
    ['an origin not the entry\'s repository', home({ projects: [entry({ path: otherOriginClone })] }), 'enrolled', /origin/],
    ['two coordinated entries with one key', home({
      projects: [
        entry({ name: 'one', path: firstKeyClone, repository: 'enrolled-owner/project-one' }),
        entry({ name: 'two', path: secondKeyClone, repository: 'enrolled-owner/project-two' }),
      ],
    }), 'one', /enrolled-project(?![-\w])/],
  ];
  if (!FILE_SYMLINKS) t.diagnostic('the list-a-symbolic-link row is unavailable: Windows requires Developer Mode or administrator rights');
  for (const [row, root, name, cause] of refused) {
    assert.throws(() => homeProject({ home: root, name, gh: fakeGh().gh }), (error) => {
      const { message } = /** @type {Error} */ (error);
      assert.ok(message.includes('home-projects.json'), `${row}: ${message}`);
      assert.match(message, cause, row);
      return true;
    }, row);
  }
  const uncoordinated = home({ projects: [entry(), idleEntry] });
  assert.throws(() => localHomeProject({ home: uncoordinated, name: 'idle' }), (error) => {
    const { message } = /** @type {Error} */ (error);
    assert.ok(message.includes('home-projects.json'), message);
    assert.match(message, /coordinated/);
    return true;
  }, 'an existing uncoordinated entry, at the coordinator default');

  assert.throws(() => homeProject({ home: home({ projects: [entry()] }), name: 'enrolled', gh: fakeGh('Bot').gh }), (error) => {
    const { message } = /** @type {Error} */ (error);
    assert.ok(message.includes('home-projects.json'), message);
    assert.match(message, /Bot/);
    return true;
  }, 'an owner type other than User or Organization');
});

// The board tools read an enrolled board's issues in the board owner's repository, so an entry whose repository
// another account owns would have its cards read from the wrong repository. The clone's origin is the entry's
// repository here, so only the owner comparison can refuse it.
test('home project: an entry whose repository owner is not its board owner is refused', () => {
  const otherOwnerClone = clone('other-owner', 'other-owner/enrolled-repo');
  const root = home({ projects: [entry({ path: otherOwnerClone, repository: 'other-owner/enrolled-repo' })] });
  assert.throws(() => homeProject({ home: root, name: 'enrolled', gh: fakeGh().gh }), (error) => {
    const { message } = /** @type {Error} */ (error);
    assert.ok(message.includes('home-projects.json'), message);
    assert.ok(message.includes('other-owner'), message);
    assert.ok(message.includes('enrolled-owner'), message);
    return true;
  });
});

test('home project: a board number below one is refused, the origin compares without case, and an organization owner resolves', () => {
  assert.throws(() => homeProject({
    home: home({ projects: [entry({ board: { tracker: 'github', owner: 'enrolled-owner', project: 0 } })] }),
    name: 'enrolled',
    gh: fakeGh().gh,
  }), (error) => {
    assert.ok(/** @type {Error} */ (error).message.includes('home-projects.json'));
    return true;
  }, 'a board project number of 0');

  const mixedCaseClone = clone('mixed-case', 'Enrolled-Owner/Enrolled-Repo');
  assert.equal(
    homeProject({ home: home({ projects: [entry({ path: mixedCaseClone })] }), name: 'enrolled', gh: fakeGh().gh }).repository,
    'enrolled-owner/enrolled-repo',
    'an origin that differs from the entry only in letter case',
  );

  const organizationClone = clone('organization', 'enrolled-org/enrolled-repo');
  /** @type {string[][]} */
  const calls = [];
  const gh = (/** @type {string[]} */ args) => {
    calls.push(args);
    return 'Organization\n';
  };
  const organization = homeProject({
    home: home({
      projects: [entry({
        path: organizationClone,
        repository: 'enrolled-org/enrolled-repo',
        board: { tracker: 'github', owner: 'enrolled-org', project: 7 },
      })],
    }),
    name: 'enrolled',
    gh,
  });
  assert.equal(organization.board.ownerType, 'organization');
  assert.deepEqual(calls, [['api', 'users/enrolled-org', '--jq', '.type']]);
});

// The board tools serve every project the owner's list names, while the coordinator starts only for an enrolled one,
// so one listed entry with `coordinated` omitted resolves for the first and is refused by the second.
test('home project: a listed entry not marked coordinated resolves for the board tools and is refused for the coordinator', () => {
  const listedClone = clone('listed', 'enrolled-owner/listed-repo');
  const listed = { name: 'listed', path: listedClone, repository: 'enrolled-owner/listed-repo', board: { tracker: 'github', owner: 'enrolled-owner', project: 5 } };
  const root = home({ projects: [entry(), listed] });

  const board = fakeGh();
  assert.deepEqual(homeProject({ home: root, name: 'listed', gh: board.gh }), {
    root: listedClone,
    repository: 'enrolled-owner/listed-repo',
    key: 'listed',
    board: { owner: 'enrolled-owner', ownerType: 'user', project: 5, repository: 'listed-repo' },
  });
  assert.deepEqual(board.calls, [['api', 'users/enrolled-owner', '--jq', '.type']]);

  assert.throws(() => localHomeProject({ home: root, name: 'listed' }), (error) => {
    const { message } = /** @type {Error} */ (error);
    assert.ok(message.includes(`${join(root, '.agents', 'home-projects.json')}: project "listed" is not marked "coordinated": true`), message);
    return true;
  });
});

// new behaviour: a list written before entries recorded a repository ID stays readable, while a launch needs the entry bound to
// one repository ID, its clone in the home's own projects folder under its name, and a name a Claude Code startup accepts.
test('ANTI-REGRESSION: home project: inventory and lookup read a legacy entry, and only an entry with a unique repositoryId, its clone at projects/<name> and a portable name is launchable', () => {
  const launchHome = join(base, 'launch-home');
  const launchedId = 'R_kgDOLaunched';
  const launched = entry({ name: 'launched', path: clone('launched', 'enrolled-owner/launched-repo', launchHome),
    repository: 'enrolled-owner/launched-repo', repositoryId: launchedId });
  const legacy = entry({ name: 'legacy', path: clone('legacy', 'enrolled-owner/legacy-repo', launchHome), repository: 'enrolled-owner/legacy-repo' });
  const root = home({ projects: [launched, legacy] }, { root: launchHome });

  assert.deepEqual(coordinatedHomeProjects(root), [{ name: 'launched', root: launched.path }, { name: 'legacy', root: legacy.path }]);
  assert.equal(localHomeProject({ home: root, name: 'legacy' }).root, legacy.path);

  // The same two entries read with distinct IDs, so only the shared ID can refuse the second list.
  const refuse = (cause) => new Error(cause);
  const recorded = { ...legacy, repositoryId: 'R_kgDOLegacy' };
  assert.equal(projectsFromListBytes(JSON.stringify({ projects: [launched, recorded] }), refuse, root).length, 2);
  assert.throws(() => projectsFromListBytes(JSON.stringify({ projects: [launched, { ...recorded, repositoryId: launchedId }] }), refuse, root),
    (error) => !(error instanceof TypeError), 'two entries sharing one repositoryId');

  // A refusal may be thrown or returned; a TypeError is a defect, never a refusal.
  const launchable = (candidate) => {
    try {
      return Boolean(homeProjectModule.launchableEntry(candidate, launchHome, ['claude']));
    } catch (error) {
      if (error instanceof TypeError) throw error;
      return false;
    }
  };
  assert.equal(launchable(launched), true, 'an entry with its ID, at projects/<name>, under a portable name');
  assert.equal(launchable(legacy), false, 'a legacy entry without a repositoryId');
  const service = entry({ name: 'launched', path: clone('launched-service', 'enrolled-owner/launched-repo', launchHome),
    repository: 'enrolled-owner/launched-repo', repositoryId: launchedId });
  assert.equal(launchable(service), false, 'a clone at projects/<name>-service');
  const elsewhere = entry({ name: 'launched', path: clone('launched', 'enrolled-owner/launched-repo', join(base, 'elsewhere-home')),
    repository: 'enrolled-owner/launched-repo', repositoryId: launchedId });
  assert.equal(launchable(elsewhere), false, 'a clone named launched under another folder\'s projects');
  const spaced = entry({ name: 'Example Project', path: clone('Example Project', 'enrolled-owner/example-repo', launchHome),
    repository: 'enrolled-owner/example-repo', repositoryId: 'R_kgDOExample' });
  assert.equal(launchable(spaced), false, 'a name a Claude Code startup refuses, under a home naming Claude Code');
});

// new behaviour: one committed list serves homes in different folders, so `projects/<name>` names the entry's own clone
// under the home reading it, and every other relative path is refused.
test('ANTI-REGRESSION: home project: a projects/<name> path resolves under the home that reads it, and no other relative path is accepted', () => {
  const relative = entry({ path: 'projects/enrolled', repositoryId: 'R_kgDORelative' });
  const bytes = JSON.stringify({ projects: [relative, idleEntry] });
  const refuse = (cause) => new Error(cause);
  const homes = ['relative-one', 'relative-two'].map((folder) => {
    const root = join(base, folder);
    clone('enrolled', 'enrolled-owner/enrolled-repo', root);
    return home(bytes, { root });
  });
  for (const root of homes) {
    const own = join(root, 'projects', 'enrolled');
    assert.deepEqual(coordinatedHomeProjects(root), [{ name: 'enrolled', root: own }]);
    assert.equal(localHomeProject({ home: root, name: 'enrolled' }).root, own);
    const [resolved, absolute] = projectsFromListBytes(bytes, refuse, root);
    assert.deepEqual([resolved.path, absolute.path], [own, idleFolder]);
    assert.ok(homeProjectModule.launchableEntry(resolved, root, ['claude']), 'the resolved entry is launchable');
  }

  const [root] = homes;
  for (const [name, path] of [
    ['enrolled', 'projects/other'],
    ['enrolled', './projects/enrolled'],
    ['enrolled', 'projects/enrolled/'],
    ['enrolled', 'projects/../enrolled'],
    ['enrolled', '../enrolled'],
    ['enrolled', 'projects\\enrolled'],
    ['enrolled', ''],
    ['..', 'projects/..'],
  ]) {
    assert.throws(() => projectsFromListBytes(JSON.stringify({ projects: [{ ...relative, name, path }] }), refuse, root),
      /absolute/, `name ${name}, path ${JSON.stringify(path)}`);
  }

  // A local-only entry never reaches the project-key check, so only the real-path check can refuse the second entry.
  const alias = entry({ name: 'alias', path: join(root, 'projects', 'enrolled'), coordinated: false });
  assert.throws(() => projectsFromListBytes(JSON.stringify({ projects: [relative, alias] }), refuse, root),
    /the real path .* is listed more than once/);
});

// new behaviour: an entry may record its card kinds as `{ labels, types? }` mirroring KIND_LABELS and KIND_TYPES
// (the issue-types install guide); a missing value stays valid and a malformed one refuses the list naming the field.
const CARD_KIND_LABELS = { epic: 'epic', feature: 'enhancement', task: 'chore', bug: 'bug', docs: 'documentation' };
const CARD_KIND_TYPES = { epic: 'Epic', feature: 'Feature', task: 'Task', bug: 'Bug', docs: 'Documentation' };
const withCardKinds = (cardKinds) => JSON.stringify({ projects: [entry({ cardKinds })] });
const refuseCause = (cause) => new Error(cause);

// new behaviour: a labels map giving two kinds the same label cannot tell the kinds apart, so it is refused.
test('ANTI-REGRESSION: cardKindsProblem refuses a labels map that gives two kinds the same label', () => {
  const problem = 'has labels that do not map the kinds epic, feature, task, bug, docs to unique labels';
  assert.equal(cardKindsProblem({ labels: { epic: 'task', feature: 'enhancement', task: 'task', bug: 'bug', docs: 'documentation' } }), problem);
  assert.equal(cardKindsProblem({ labels: { epic: 'task', feature: 'enhancement', task: 'task', bug: 'bug', docs: 'documentation' }, types: CARD_KIND_TYPES }), problem);
  assert.equal(cardKindsProblem({ labels: CARD_KIND_LABELS }), undefined);
});

test('home project: a list accepts an entry recording card kinds as labels, labels and types, or nothing', () => {
  for (const cardKinds of [{ labels: CARD_KIND_LABELS }, { labels: CARD_KIND_LABELS, types: CARD_KIND_TYPES }]) {
    const [listed] = projectsFromListBytes(withCardKinds(cardKinds), refuseCause, base);
    assert.deepEqual(/** @type {{ cardKinds?: unknown }} */ (listed).cardKinds, cardKinds);
  }
  const [bare] = projectsFromListBytes(JSON.stringify({ projects: [entry()] }), refuseCause, base);
  assert.equal(/** @type {{ cardKinds?: unknown }} */ (bare).cardKinds, undefined, 'an entry without card kinds stays valid');
});

test('home project: a list whose entry records malformed card kinds still reads, and its valid sibling\'s guard reads are unchanged', () => {
  const fourKinds = { feature: 'enhancement', task: 'chore', bug: 'bug', docs: 'documentation' };
  for (const [row, cardKinds] of /** @type {[string, unknown][]} */ ([
    ['a string', 'epic'],
    ['an array', []],
    ['null', null],
    ['no labels', {}],
    ['labels missing a kind', { labels: fourKinds }],
    ['labels with an extra kind', { labels: { ...CARD_KIND_LABELS, spike: 'spike' } }],
    ['an empty label', { labels: { ...CARD_KIND_LABELS, bug: '' } }],
    ['a non-string label', { labels: { ...CARD_KIND_LABELS, bug: 5 } }],
    ['types that are not an object', { labels: CARD_KIND_LABELS, types: 'Epic' }],
    ['types missing a kind', { labels: CARD_KIND_LABELS, types: { ...CARD_KIND_TYPES, docs: undefined } }],
    ['an empty type', { labels: CARD_KIND_LABELS, types: { ...CARD_KIND_TYPES, bug: '' } }],
    ['an untrimmed type', { labels: CARD_KIND_LABELS, types: { ...CARD_KIND_TYPES, bug: ' Bug' } }],
    ['two kinds sharing a type', { labels: CARD_KIND_LABELS, types: { ...CARD_KIND_TYPES, bug: 'Task' } }],
  ])) {
    const root = join(base, `card-kinds-${(homes += 1)}`);
    const sibling = clone('sibling', 'enrolled-owner/sibling-repo', root);
    const malformed = clone('malformed', 'enrolled-owner/malformed-repo', root);
    const listed = (extra) => [
      entry({ name: 'sibling', path: sibling, repository: 'enrolled-owner/sibling-repo', repositoryId: 'R_kgDOSibling' }),
      entry({ name: 'malformed', path: malformed, repository: 'enrolled-owner/malformed-repo', repositoryId: 'R_kgDOMalformed', ...extra }),
    ];
    const bytes = JSON.stringify({ projects: listed({ cardKinds }) });
    assert.deepEqual(projectsFromListBytes(bytes, refuseCause, root), JSON.parse(bytes).projects, `${row}: the list reads, both entries intact`);
    const withField = home({ projects: listed({ cardKinds }) }, { root });
    const without = home({ projects: listed({}) }, { root: join(base, `card-kinds-${(homes += 1)}`) });
    const siblingWithout = clone('sibling', 'enrolled-owner/sibling-repo', without);
    clone('malformed', 'enrolled-owner/malformed-repo', without);
    writeFileSync(join(without, '.agents', 'home-projects.json'), JSON.stringify({ projects: listed({}).map((each) => ({ ...each, path: join(without, 'projects', each.name) })) }));
    assert.deepEqual(homeProjectModule.homeRepositories(withField), homeProjectModule.homeRepositories(without), `${row}: the repositories read as without the field`);
    assert.equal(homeProjectModule.enrolledClone(sibling, () => ['claude']), true, `${row}: the valid sibling's clone is enrolled`);
    assert.equal(homeProjectModule.enrolledClone(siblingWithout, () => ['claude']), true, 'as for the list without the field');
  }
});

// new behaviour: `enrollingHome(folder, homes)` names the one home among the candidates whose list marks `folder` as an
// enrolled (coordinated) project; two claims are an error, and a home whose list cannot be read is an error only for a
// folder under its own projects/.
const enrollingHome = (/** @type {string} */ folder, /** @type {string[]} */ homes) => {
  const exported = /** @type {Record<string, unknown>} */ (homeProjectModule).enrollingHome;
  assert.equal(typeof exported, 'function', 'home-project.mjs exports enrollingHome');
  return /** @type {(folder: string, homes: string[]) => unknown} */ (exported)(folder, homes);
};

// A refusal the function made, not a failed check of the test or a crash of its own.
const refusal = (error) => error instanceof Error && error.name === 'Error';

test('home project home data: enrollingHome names the one home that lists the folder as enrolled, or null', () => {
  const claiming = home({ projects: [entry(), idleEntry] });
  const bystander = home({ projects: [idleEntry, entry({ name: 'uncoordinated', coordinated: false })] });
  const found = enrollingHome(enrolledAlias, [bystander, claiming]);
  assert.deepEqual(found, { home: claiming, entry: entry() });
  assert.equal(enrollingHome(enrolledClone, [bystander, home({ projects: [] }, { agents: 'absent' })]), null, 'a folder no list marks coordinated');
  assert.equal(enrollingHome(otherOriginClone, [claiming]), null, 'a folder the list does not hold');
});

test('home project home data: enrollingHome throws where two homes list the same clone', () => {
  const first = home({ projects: [entry()] });
  const second = home({ projects: [entry({ name: 'again' })] });
  assert.throws(() => enrollingHome(enrolledClone, [first, second]), refusal);
});

test('home project home data: enrollingHome fails on an unreadable list only for a folder under that home\'s projects', () => {
  const broken = home('{ not json');
  const claiming = home({ projects: [entry()] });
  const under = join(broken, 'projects', 'anything');
  assert.throws(() => enrollingHome(under, [claiming, broken]), refusal);
  assert.deepEqual(enrollingHome(enrolledClone, [broken, claiming]), { home: claiming, entry: entry() }, 'a folder elsewhere ignores the broken home');
});
